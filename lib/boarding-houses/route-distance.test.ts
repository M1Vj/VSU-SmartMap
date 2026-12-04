import test, { mock } from "node:test";
import assert from "node:assert/strict";

type MockRouteResult = {
  estimatedTime: number;
  totalDistance: number;
} | null;

let externalHandler: (
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode: string,
  signal?: AbortSignal,
) => Promise<MockRouteResult> = async () => ({
  estimatedTime: 6,
  totalDistance: 450,
});

const externalCalls: Array<{
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  abortedAtStart: boolean;
}> = [];

mock.module("@/lib/pathfinding/external", {
  namedExports: {
    ROUTING_BUDGET: {
      minIntervalMs: 120,
      concurrency: 1,
    },
    async getExternalPath(
      from: { lat: number; lng: number },
      to: { lat: number; lng: number },
      mode: string,
      signal?: AbortSignal,
    ) {
      externalCalls.push({
        from,
        to,
        abortedAtStart: Boolean(signal?.aborted),
      });
      return externalHandler(from, to, mode, signal);
    },
  },
});

const routeDistanceModule = import("./route-distance.ts");

test.beforeEach(async () => {
  const mod = await routeDistanceModule;
  mod._resetRouteDistanceStateForTest();
  externalCalls.length = 0;
  externalHandler = async () => ({
    estimatedTime: 6,
    totalDistance: 450,
  });
});

test("straightLineEstimate returns a labelled approximate walk estimate", async () => {
  const { straightLineEstimate } = await routeDistanceModule;
  const estimate = straightLineEstimate(
    { lat: 10.744, lng: 124.792 },
    { lat: 10.745, lng: 124.792 },
  );

  assert.equal(estimate.approximate, true);
  assert.ok(estimate.meters > 100 && estimate.meters < 125, `meters ${estimate.meters}`);
  assert.ok(estimate.minutes >= 1);
});

test("detaches shared inflight promise so one caller aborting does not cancel another caller", async () => {
  const { getWalkEstimate } = await routeDistanceModule;

  let resolveExternal!: (value: MockRouteResult) => void;
  let sharedSignalAborted = false;

  externalHandler = (_from, _to, _mode, signal) =>
    new Promise<MockRouteResult>((resolve) => {
      signal?.addEventListener("abort", () => {
        sharedSignalAborted = true;
        resolve(null);
      });
      resolveExternal = resolve;
    });

  const from = { lat: 10.7445, lng: 124.7923 };
  const to = { lat: 10.7466, lng: 124.7971 };

  const controllerA = new AbortController();
  const controllerB = new AbortController();

  const promiseA = getWalkEstimate(from, to, controllerA.signal);
  const promiseB = getWalkEstimate(from, to, controllerB.signal);

  // Only one upstream request should be dispatched for the deduplicated key.
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(externalCalls.length, 1);

  // Caller A aborts; Caller B is still awaiting the same key.
  controllerA.abort();
  const resultA = await promiseA;
  assert.equal(resultA.approximate, true);
  assert.equal(sharedSignalAborted, false, "underlying request must not abort while Caller B waits");

  // Upstream completes -> Caller B gets the real routed estimate.
  resolveExternal({ estimatedTime: 8, totalDistance: 620 });
  const resultB = await promiseB;
  assert.equal(resultB.approximate, false);
  assert.equal(resultB.minutes, 8);
  assert.equal(resultB.meters, 620);
});

test("skips already-aborted queued jobs in pump() with zero delay", async () => {
  const { getWalkEstimate } = await routeDistanceModule;

  let releaseFirst!: () => void;
  let callIndex = 0;

  externalHandler = async (_from, to) => {
    callIndex += 1;
    if (callIndex === 1) {
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
    }
    return { estimatedTime: Math.round(to.lat * 10), totalDistance: 300 };
  };

  const from = { lat: 10.7445, lng: 124.7923 };
  const p1 = getWalkEstimate(from, { lat: 10.745, lng: 124.793 });

  // Enqueue 5 jobs that will be aborted before pump() reaches them, plus 1 live job.
  const abortedControllers = Array.from({ length: 5 }, () => new AbortController());
  const abortedPromises = abortedControllers.map((controller, idx) =>
    getWalkEstimate(
      from,
      { lat: 10.746 + idx * 0.001, lng: 124.794 },
      controller.signal,
    ),
  );
  const livePromise = getWalkEstimate(from, { lat: 10.755, lng: 124.799 });

  // Abort all 5 queued jobs before releasing the first in-flight job.
  for (const controller of abortedControllers) {
    controller.abort();
  }
  const abortedResults = await Promise.all(abortedPromises);
  assert.ok(abortedResults.every((r) => r.approximate === true));

  const startedAt = Date.now();
  releaseFirst();

  const [firstResult, liveResult] = await Promise.all([p1, livePromise]);
  const elapsedMs = Date.now() - startedAt;

  assert.equal(firstResult.approximate, false);
  assert.equal(liveResult.approximate, false);
  // Only the 1st and live jobs hit the external router — the 5 aborted jobs never ran.
  assert.equal(externalCalls.length, 2);
  // If the 5 aborted jobs had slept 120ms each, elapsed would be >= 600ms.
  assert.ok(
    elapsedMs < 400,
    `Expected aborted queued jobs to skip with 0 delay, took ${elapsedMs}ms`,
  );
});
