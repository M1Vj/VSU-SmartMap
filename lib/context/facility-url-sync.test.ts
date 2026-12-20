import assert from "node:assert/strict";
import test from "node:test";
import { scheduleFacilityUrlSync } from "./facility-url-sync.ts";

test("queued map URL sync does not override a later tab push", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let navigating = false;
  const routerCalls: string[] = [];
  scheduleFacilityUrlSync(
    () => routerCalls.push("replace:/?q=VSU+Library"),
    () => navigating,
    300,
  );
  t.mock.timers.tick(299);
  navigating = true;
  routerCalls.push("push:/directory?q=VSU+Library");
  t.mock.timers.tick(1);
  assert.deepEqual(routerCalls, ["push:/directory?q=VSU+Library"]);
});

test("idle URL sync still commits after the debounce", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const routerCalls: string[] = [];
  scheduleFacilityUrlSync(
    () => routerCalls.push("replace:/directory?q=VSU+Library"),
    () => false,
    300,
  );
  t.mock.timers.tick(299);
  assert.deepEqual(routerCalls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(routerCalls, ["replace:/directory?q=VSU+Library"]);
});

test("effect cleanup cancels a pending URL sync", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const routerCalls: string[] = [];
  const cancel = scheduleFacilityUrlSync(
    () => routerCalls.push("replace:/"),
    () => false,
    300,
  );
  cancel();
  t.mock.timers.tick(300);
  assert.deepEqual(routerCalls, []);
});
