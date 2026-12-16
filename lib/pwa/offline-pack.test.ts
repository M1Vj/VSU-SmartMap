import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { mock } from "node:test";
import vm from "node:vm";

import {
  getOfflineViscaBundleStatus,
  hasActiveOfflineServiceWorker,
  warmOfflineViscaBundle,
} from "./offline-pack";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const SW_SOURCE = readFileSync(path.join(REPO_ROOT, "public/sw.js"), "utf8");

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function withViscaBundleDigest(swCode: string, digest: string): string {
  const replaced = swCode.replace(
    /const VISCA_BUNDLE_SHA256 = ['"][a-f0-9]{64}['"];/,
    `const VISCA_BUNDLE_SHA256 = '${digest}';`,
  );
  assert.notEqual(replaced, swCode, "expected VISCA_BUNDLE_SHA256 in public/sw.js");
  return replaced;
}

type CacheRecord = Map<string, Response>;

function createFakeCacheStorage(origin: string) {
  const store = new Map<string, CacheRecord>();
  let putCalls = 0;
  let deleteCalls = 0;

  const open = async (name: string) => {
    let entries = store.get(name);
    if (!entries) {
      entries = new Map();
      store.set(name, entries);
    }
    const cacheEntries = entries;
    return {
      async match(
        request: Request | string,
        options?: { ignoreSearch?: boolean; ignoreVary?: boolean },
      ) {
        const raw = typeof request === "string" ? request : request.url;
        const target = new URL(raw, origin);
        const exact = cacheEntries.get(target.toString());
        if (exact) return exact.clone();
        if (options?.ignoreSearch) {
          for (const [storedKey, response] of cacheEntries.entries()) {
            const parsed = new URL(storedKey);
            if (parsed.origin === target.origin && parsed.pathname === target.pathname) {
              return response.clone();
            }
          }
        }
        return undefined;
      },
      async put(request: Request | string, response: Response) {
        putCalls += 1;
        const raw = typeof request === "string" ? request : request.url;
        cacheEntries.set(new URL(raw, origin).toString(), response.clone());
      },
      async delete(request: Request | string) {
        deleteCalls += 1;
        const raw = typeof request === "string" ? request : request.url;
        return cacheEntries.delete(new URL(raw, origin).toString());
      },
      async keys() {
        return [...cacheEntries.keys()].map((url) => new Request(url));
      },
    };
  };

  return {
    store,
    getPutCalls: () => putCalls,
    getDeleteCalls: () => deleteCalls,
    caches: {
      open,
      keys: async () => [...store.keys()],
      delete: async (name: string) => store.delete(name),
    },
  };
}

function createSwVm(options: {
  workerUrl: string;
  bundleDigest: string;
  caches: ReturnType<typeof createFakeCacheStorage>["caches"];
  networkFetch: (request: Request) => Promise<Response>;
}) {
  const workerUrl = new URL(options.workerUrl);
  const listeners = new Map<string, (event: unknown) => void>();

  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(
        typeof input === "string" ? new URL(input, workerUrl.origin) : input,
        init,
      );
    }
  }

  const context = vm.createContext({
    URL,
    Request: WorkerRequest,
    Response,
    Headers,
    AbortController,
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    console: { warn: () => undefined, error: () => undefined },
    fetch: (request: Request) => options.networkFetch(request),
    caches: options.caches,
    self: {
      location: workerUrl,
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
      registration: { unregister: async () => true },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners.set(type, handler);
      },
    },
  });

  vm.runInContext(
    withViscaBundleDigest(SW_SOURCE, options.bundleDigest),
    context,
    { filename: "public/sw.js" },
  );

  return {
    createController(state = "activated") {
      return {
        state,
        scriptURL: workerUrl.toString(),
        postMessage(data: unknown, transfer?: Transferable[]) {
          const handler = listeners.get("message");
          if (!handler) return;
          handler({
            data,
            origin: workerUrl.origin,
            ports: (transfer ?? []) as unknown as MessagePort[],
            waitUntil() {
              // no-op for focused message test
            },
          });
        },
      };
    },
    async dispatchFetch(url: string, init?: RequestInit): Promise<Response> {
      const handler = listeners.get("fetch");
      assert.ok(handler, "expected fetch listener in public/sw.js");
      let responsePromise: Promise<Response> | null = null;
      const request = {
        url: new URL(url, workerUrl.origin).toString(),
        method: (init?.method ?? "GET").toUpperCase(),
        mode: init?.mode ?? "same-origin",
        destination: "",
        headers: new Headers(init?.headers),
      };
      handler({
        request,
        respondWith(promise: Promise<Response>) {
          responsePromise = Promise.resolve(promise);
        },
        waitUntil() {
          // no-op for focused fetch test
        },
      });
      assert.ok(responsePromise, "expected active SW to intercept /visca-play/game.js");
      return responsePromise;
    },
  };
}

function patchGlobals(
  t: test.TestContext,
  overrides: {
    window?: unknown;
    navigator?: unknown;
    caches?: unknown;
    fetch?: unknown;
  },
) {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const prevFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");

  const apply = (key: string, value: unknown) => {
    if (value === undefined) {
      delete (globalThis as Record<string, unknown>)[key];
    } else {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value,
      });
    }
  };

  if ("window" in overrides) apply("window", overrides.window);
  if ("navigator" in overrides) apply("navigator", overrides.navigator);
  if ("caches" in overrides) apply("caches", overrides.caches);
  if ("fetch" in overrides) apply("fetch", overrides.fetch);

  t.after(() => {
    const restore = (key: string, desc: PropertyDescriptor | undefined) => {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    };
    restore("window", prevWindow);
    restore("navigator", prevNavigator);
    restore("caches", prevCaches);
    restore("fetch", prevFetch);
  });
}

test("getOfflineViscaBundleStatus prevents dev and inactive-SW false positives", async (t) => {
  const bundleBody = "/*! Visca 3D */\nself.__ok = true;";
  const digest = sha256(bundleBody);
  const cacheStorage = createFakeCacheStorage("http://localhost:3000");

  // Seed a real cache entry to prove dev/inactive SW still never claims availableOffline
  const cache = await cacheStorage.caches.open(`vsu-smartmap-visca-${digest}`);
  await cache.put(
    "http://localhost:3000/visca-play/game.js",
    new Response(bundleBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );

  // 1. Local dev without controlling SW -> sw-inactive, availableOffline=false, fails closed
  patchGlobals(t, {
    window: { location: { origin: "http://localhost:3000" } },
    navigator: { serviceWorker: { controller: null } },
    caches: cacheStorage.caches,
  });
  assert.equal(hasActiveOfflineServiceWorker(), false);
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "sw-inactive",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: false,
    cacheEntries: 0,
  });

  // 2. Localhost dev pass-through SW (/sw.js without ?offline=1) -> sw-inactive
  const devSwVm = createSwVm({
    workerUrl: "http://localhost:3000/sw.js",
    bundleDigest: digest,
    caches: cacheStorage.caches,
    networkFetch: async () => {
      throw new Error("status check must not fetch");
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        controller: devSwVm.createController("activated"),
      },
    },
  });
  assert.equal(hasActiveOfflineServiceWorker(), false);
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "sw-inactive",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: false,
    cacheEntries: 0,
  });

  // 3. Local offline preview SW (/sw.js?offline=1) -> active & validated cached
  const previewSwVm = createSwVm({
    workerUrl: "http://localhost:3000/sw.js?offline=1",
    bundleDigest: digest,
    caches: cacheStorage.caches,
    networkFetch: async () => {
      throw new Error("status check must not fetch");
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        controller: previewSwVm.createController("activated"),
      },
    },
  });
  assert.equal(hasActiveOfflineServiceWorker(), true);
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "cached",
    availableOffline: true,
    cachedInStorage: true,
    hasActiveServiceWorker: true,
    cacheEntries: 1,
  });

  // 4. Redundant controller -> inactive
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        controller: {
          state: "redundant",
          scriptURL: "https://smartmap.test/sw.js",
        },
      },
    },
  });
  assert.equal(hasActiveOfflineServiceWorker(), false);
});

test("getOfflineViscaBundleStatus rejects stale-only, corrupt, and unresponsive SW caches and repairs on warm", async (t) => {
  const origin = "https://smartmap.test";
  const currentBody = "/*! Visca 3D v2 */\nself.__v = 2;";
  const currentDigest = sha256(currentBody);
  const currentCacheName = `vsu-smartmap-visca-${currentDigest}`;
  const staleBody = "/*! Visca 3D v1 */\nself.__v = 1;";
  const staleDigest = sha256(staleBody);
  const staleCacheName = `vsu-smartmap-visca-${staleDigest}`;

  const cacheStorage = createFakeCacheStorage(origin);
  let networkHits = 0;
  const swVm = createSwVm({
    workerUrl: `${origin}/sw.js`,
    bundleDigest: currentDigest,
    caches: cacheStorage.caches,
    networkFetch: async () => {
      networkHits += 1;
      return new Response(currentBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    },
  });

  // Seed ONLY a stale digest cache
  const staleCache = await cacheStorage.caches.open(staleCacheName);
  await staleCache.put(
    `${origin}/visca-play/game.js`,
    new Response(staleBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  const putsBeforeInspect = cacheStorage.getPutCalls();
  const deletesBeforeInspect = cacheStorage.getDeleteCalls();

  patchGlobals(t, {
    window: { location: { origin } },
    navigator: {
      serviceWorker: {
        controller: swVm.createController("activated"),
      },
    },
    caches: cacheStorage.caches,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) =>
      swVm.dispatchFetch(String(input), init),
  });

  // 1. Stale-only cache -> not-cached (never Ready offline), no fetch/write/creation
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "not-cached",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: true,
    cacheEntries: 0,
  });
  assert.equal(cacheStorage.store.has(currentCacheName), false);
  assert.equal(networkHits, 0);
  assert.equal(cacheStorage.getPutCalls(), putsBeforeInspect);
  assert.equal(cacheStorage.getDeleteCalls(), deletesBeforeInspect);

  // 2. Corrupt entry in current cache -> not-cached, no fetch/write/eviction during status check
  const currentCache = await cacheStorage.caches.open(currentCacheName);
  await currentCache.put(
    `${origin}/visca-play/game.js`,
    new Response("/*! corrupt payload */", {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  const putsAfterCorruptSeed = cacheStorage.getPutCalls();
  const deletesAfterCorruptSeed = cacheStorage.getDeleteCalls();
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "not-cached",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: true,
    cacheEntries: 0,
  });
  assert.equal(networkHits, 0);
  assert.equal(cacheStorage.getPutCalls(), putsAfterCorruptSeed);
  assert.equal(cacheStorage.getDeleteCalls(), deletesAfterCorruptSeed);

  // 3. Warming over corrupt entry repairs it through SW fetch and reports cached (not already-cached)
  const warmRepair = await warmOfflineViscaBundle();
  assert.deepEqual(warmRepair, { status: "cached", cached: true });
  assert.equal(networkHits, 1);
  assert.deepEqual(await getOfflineViscaBundleStatus(), {
    state: "cached",
    availableOffline: true,
    cachedInStorage: true,
    hasActiveServiceWorker: true,
    cacheEntries: 1,
  });

  // 4. Old/unresponsive controlling SW times out cleanly and fails closed even with valid cache
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        controller: {
          state: "activated",
          scriptURL: `${origin}/sw.js`,
          postMessage() {
            // Simulates older SW that does not handle INSPECT_VISCA_BUNDLE_CACHE.
          },
        },
      },
    },
  });
  assert.deepEqual(await getOfflineViscaBundleStatus({ timeoutMs: 20 }), {
    state: "not-cached",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: true,
    cacheEntries: 0,
  });
});

test("warmOfflineViscaBundle warms via same-origin GET through real public/sw.js without duplicate writes", async (t) => {
  const bundleBody = "/*! Visca 3D Map */\nself.__warmed = true;";
  const digest = sha256(bundleBody);
  const origin = "https://smartmap.test";
  const cacheStorage = createFakeCacheStorage(origin);

  let networkHits = 0;
  let capturedInput: RequestInfo | URL | undefined;
  let capturedInit: RequestInit | undefined;

  const swVm = createSwVm({
    workerUrl: `${origin}/sw.js`,
    bundleDigest: digest,
    caches: cacheStorage.caches,
    networkFetch: async () => {
      networkHits += 1;
      return new Response(bundleBody, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          Vary: "Accept-Encoding",
        },
      });
    },
  });

  patchGlobals(t, {
    window: { location: { origin } },
    navigator: {
      serviceWorker: {
        controller: swVm.createController("activated"),
      },
    },
    caches: cacheStorage.caches,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedInput = input;
      capturedInit = init;
      return swVm.dispatchFetch(String(input), init);
    },
  });

  // Before warming, real cache reports not-cached
  assert.equal((await getOfflineViscaBundleStatus()).state, "not-cached");

  // First warm goes through active SW, validates SHA-256, writes once inside SW
  const first = await warmOfflineViscaBundle();
  assert.deepEqual(first, { status: "cached", cached: true });
  assert.equal(capturedInput, "/visca-play/game.js");
  assert.equal(capturedInit?.method, "GET");
  assert.equal(capturedInit?.mode, "same-origin");
  assert.equal(capturedInit?.credentials, "same-origin");
  assert.equal(capturedInit?.headers, undefined);
  assert.equal(networkHits, 1);
  assert.equal(cacheStorage.getPutCalls(), 1);
  assert.equal(cacheStorage.store.has(`vsu-smartmap-visca-${digest}`), true);

  // Real cache status is now cached
  assert.equal((await getOfflineViscaBundleStatus()).availableOffline, true);

  // Second warm hits SW cache-first (0 extra network calls, 0 extra cache puts)
  const second = await warmOfflineViscaBundle();
  assert.deepEqual(second, { status: "already-cached", cached: true });
  assert.equal(networkHits, 1);
  assert.equal(cacheStorage.getPutCalls(), 1);
});

test("warmOfflineViscaBundle skips without active SW, rejects uncached 200 false positives, and tolerates failures", async (t) => {
  const origin = "https://smartmap.test";
  const cacheStorage = createFakeCacheStorage(origin);
  let fetchCalls = 0;

  // 1. No active SW -> skips cleanly with 0 network calls
  patchGlobals(t, {
    window: { location: { origin } },
    navigator: { serviceWorker: { controller: null } },
    caches: cacheStorage.caches,
    fetch: async () => {
      fetchCalls += 1;
      return new Response("ok", { status: 200 });
    },
  });
  assert.deepEqual(await warmOfflineViscaBundle(), {
    status: "skipped-no-service-worker",
    cached: false,
  });
  assert.equal(fetchCalls, 0);

  // 2. Active SW + 200 response that SW did NOT cache (e.g. digest mismatch / quota error) -> not-cached (no false positive)
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        controller: { state: "activated", scriptURL: `${origin}/sw.js` },
      },
    },
  });
  assert.deepEqual(await warmOfflineViscaBundle(), {
    status: "not-cached",
    cached: false,
  });
  assert.equal(fetchCalls, 1);
  assert.equal(cacheStorage.getPutCalls(), 0);

  // 3. Offline 503 response -> failed, cached=false, no throw
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async () =>
      new Response('throw new Error("offline");', {
        status: 503,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }),
  });
  assert.deepEqual(await warmOfflineViscaBundle(), {
    status: "failed",
    cached: false,
    error: "HTTP 503",
  });

  // 4. Network throw -> failed, cached=false, no throw
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async () => {
      throw new Error("network down");
    },
  });
  assert.deepEqual(await warmOfflineViscaBundle(), {
    status: "failed",
    cached: false,
    error: "network down",
  });
});

test("warmOfflineCampusData keeps 3D bundle optional and fault tolerant without polluting core errors", async (t) => {
  mock.module("@/lib/supabase/queries/facilities", {
    namedExports: {
      getFacilitiesLite: async () => ({
        data: [{ id: "f-1", name: "Library" }],
        error: null,
      }),
    },
  });
  mock.module("@/lib/supabase/queries/rooms", {
    namedExports: {
      searchRooms: async () => ({
        data: [{ id: "r-1" }, { id: "r-2" }],
        error: null,
      }),
    },
  });
  mock.module("@/lib/supabase/queries/navigation", {
    namedExports: {
      getMapNodes: async () => ({ data: [{ id: "n-1" }], error: null }),
      getMapEdges: async () => ({ data: [{ id: "e-1" }], error: null }),
    },
  });
  mock.module("@/lib/boarding-houses/public-client", {
    namedExports: {
      getPublicBoardingHouseSummaries: async () => [{ id: "bh-1" }],
    },
  });
  mock.module("@/lib/cache/facilities-cache", {
    namedExports: { setCachedFacilities: async () => undefined },
  });
  mock.module("@/lib/cache/rooms-cache", {
    namedExports: { setCachedRooms: async () => undefined },
  });
  mock.module("@/lib/cache/navigation-cache", {
    namedExports: { setCachedNavigationGraph: async () => undefined },
  });
  mock.module("@/lib/cache/boarding-houses-cache", {
    namedExports: { setCachedBoardingHouses: async () => undefined },
  });

  const isolated = "./offline-pack.ts?isolated=1";
  const { warmOfflineCampusData }: typeof import("./offline-pack") = await import(isolated);
  const cacheStorage = createFakeCacheStorage("https://smartmap.test");
  let fetchCalls = 0;

  patchGlobals(t, {
    window: { location: { origin: "https://smartmap.test" } },
    navigator: {
      serviceWorker: {
        controller: {
          state: "activated",
          scriptURL: "https://smartmap.test/sw.js",
        },
      },
    },
    caches: cacheStorage.caches,
    fetch: async () => {
      fetchCalls += 1;
      throw new Error("bundle offline");
    },
  });

  // Failing optional bundle does NOT fail core campus data or push into errors[]
  const resFailedBundle = await warmOfflineCampusData();
  assert.equal(resFailedBundle.facilities, 1);
  assert.equal(resFailedBundle.rooms, 2);
  assert.equal(resFailedBundle.navigationNodes, 1);
  assert.equal(resFailedBundle.navigationEdges, 1);
  assert.equal(resFailedBundle.boardingHouses, 1);
  assert.deepEqual(resFailedBundle.errors, []);
  assert.equal(resFailedBundle.viscaBundleCached, false);
  assert.equal(resFailedBundle.viscaBundleStatus, "failed");
  assert.equal(fetchCalls, 1);

  // Explicit opt-out skips bundle fetch completely
  const resOptOut = await warmOfflineCampusData({ includeViscaBundle: false });
  assert.deepEqual(resOptOut.errors, []);
  assert.equal(resOptOut.viscaBundleStatus, "skipped-optional");
  assert.equal(resOptOut.viscaBundleCached, false);
  assert.equal(fetchCalls, 1);
});
