import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, webcrypto } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const BUNDLE_SCRIPT = path.join(REPO_ROOT, "visca", "visca-play", "bundle-smartmap.mjs");
const source = readFileSync(new URL("./sw.js", import.meta.url), "utf8");

test("the schedule application shell remains available for offline precaching", () => {
  assert.match(source, /PUBLIC_SHELLS = new Set\(\[[^\]]*'\/schedule'/);
  assert.match(source, /STATIC_ASSETS = \[\s*\.\.\.PUBLIC_SHELLS/);
});

test("schedule, auth, API, and Supabase request payloads are never cached", () => {
  assert.match(source, /request\.method\s*!==\s*["']GET["']/);
  assert.match(source, /url\.pathname\.startsWith\(["']\/auth\/["']\)/);
  assert.match(source, /url\.pathname\.startsWith\(["']\/api\/["']\)/);
  assert.match(source, /\/rest\/v1\/|\/rpc\//);
  assert.doesNotMatch(source, /student_schedule_courses/);
});

test("private requests are handled network-only before cache strategies", () => {
  assert.match(
    source,
    /if\s*\(isNetworkOnlyRequest\(url,\s*request\)\)\s*\{\s*event\.respondWith\(fetch\(request\)\);\s*return;\s*\}/,
  );
});

test("map tiles never cache or synthesize empty 204 responses", () => {
  assert.match(source, /const TILE_CACHE_NAME = ['"]map-tiles-v2['"]/);
  assert.match(source, /const PREVIOUS_TILE_CACHE_NAME = ['"]map-tiles-v1['"]/);
  assert.match(source, /async function migratePreviousTileCache/);
  assert.match(source, /response\.status !== 204/);
  const mapTileStart = source.indexOf("async function cacheMapAssetRequest");
  const mapTileEnd = source.indexOf("async function migratePreviousTileCache", mapTileStart);
  assert.ok(mapTileStart >= 0 && mapTileEnd > mapTileStart);
  assert.doesNotMatch(source.slice(mapTileStart, mapTileEnd), /status: 204/);
  assert.match(source.slice(mapTileStart, mapTileEnd), /Response\.error\(\)/);
});

test("ArcGIS tile failures stay network errors for the MapWrapper fallback", () => {
  assert.doesNotMatch(source, /CARTO_LIGHT_TILE_HOST/);
  assert.doesNotMatch(source, /TRANSPARENT_TILE/);
  assert.doesNotMatch(source, /fallbackArcGisTile|getCartoFallbackTileUrl|satelliteFallbackBaseAvailable/);
  assert.match(source, /Response\.error\(\)/);
});

test("OpenFreeMap style dependencies use the approved map asset cache", () => {
  assert.match(source, /function isMapAssetRequest/);
  assert.match(source, /styles/);
  assert.match(source, /sprites/);
  assert.match(source, /fonts/);

  assert.match(source, /const MAP_ASSET_CACHE_NAME = ['"]map-assets-v1['"]/);
  assert.match(source, /const MAP_ASSET_CACHE_MAX_ENTRIES = 128/);
  assert.match(source, /const keepCaches = \[[\s\S]*CACHE_NAME[\s\S]*HTML_CACHE_NAME[\s\S]*RSC_CACHE_NAME[\s\S]*TILE_CACHE_NAME[\s\S]*MAP_ASSET_CACHE_NAME[\s\S]*\]/);
  const mapTileBranchStart = source.indexOf("if (isMapTileRequest(url))");
  const mapAssetBranchStart = source.indexOf("if (isMapAssetRequest(url))");
  const mapBranchEnd = source.indexOf("if (isNextRscRequest(url, request))");
  assert.ok(mapTileBranchStart >= 0 && mapAssetBranchStart > mapTileBranchStart);
  assert.ok(mapBranchEnd > mapAssetBranchStart);
  const mapTileBranch = source.slice(mapTileBranchStart, mapAssetBranchStart);
  const mapAssetBranch = source.slice(mapAssetBranchStart, mapBranchEnd);
  assert.match(mapTileBranch, /cacheMapAssetRequest\(\s*request,\s*TILE_CACHE_NAME/);
  assert.match(mapAssetBranch, /cacheMapAssetRequest\(\s*request,\s*MAP_ASSET_CACHE_NAME/);
  assert.match(source, /async function cacheMapAssetRequest[\s\S]*caches\.open\(cacheName\)/);
  assert.match(source, /async function cacheMapAssetRequest[\s\S]*cache\.match\(request\)/);
  assert.match(source, /async function cacheMapAssetRequest[\s\S]*cache[\s\S]*\.put\(request/);
});

test("static asset cache writes settle before response and tolerate write failures", () => {
  const staticStart = source.indexOf("url.pathname.startsWith('/_next/static/')");
  const staticEnd = source.indexOf("if (isMapTileRequest(url))", staticStart);
  assert.ok(staticStart >= 0 && staticEnd > staticStart);
  const staticBranch = source.slice(staticStart, staticEnd);
  assert.match(staticBranch, /fetchAndCacheStaticAsset\(request, cache\)/);

  const staticHelperStart = source.indexOf("async function fetchAndCacheStaticAsset");
  const staticHelperEnd = source.indexOf("async function migratePreviousTileCache", staticHelperStart);
  assert.ok(staticHelperStart >= 0 && staticHelperEnd > staticHelperStart);
  const staticHelper = source.slice(staticHelperStart, staticHelperEnd);
  assert.match(staticHelper, /await cache\.put\(request, response\.clone\(\)\)/);
  assert.match(staticHelper, /try[\s\S]*await cache\.put[\s\S]*catch/);
});

test("cached modified HTML responses strip body-dependent headers", () => {
  const start = source.indexOf("async function cachePageResponse");
  const end = source.indexOf("async function matchCachedHtml", start);
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  assert.match(helper, /headers\.delete\(['"]Content-Length['"]\)/);
  assert.match(helper, /headers\.delete\(['"]Content-Encoding['"]\)/);
  assert.match(helper, /headers\.delete\(['"]ETag['"]\)/);
});

test("RSC cache canonicalizes only _rsc and bounds anonymous entries", () => {
  assert.match(source, /const RSC_CACHE_MAX_ENTRIES = 40/);
  assert.match(source, /canonicalUrl\.searchParams\.delete\(['"]_rsc['"]\)/);
  const rscStart = source.indexOf("if (isNextRscRequest(url, request))");
  const rscEnd = source.indexOf("if (request.mode === 'navigate')", rscStart);
  assert.ok(rscStart >= 0 && rscEnd > rscStart);
  const rscBranch = source.slice(rscStart, rscEnd);
  assert.match(rscBranch, /getCanonicalRscCacheKey\(url\)/);
  assert.doesNotMatch(rscBranch, /ignoreSearch|ignoreVary/);
  assert.match(rscBranch, /warmRsc\(cacheKey\)/);
  assert.match(source, /trimCache\(cache,\s*RSC_CACHE_MAX_ENTRIES\)/);
});

type FakeRequest = {
  url: string;
  method: string;
  mode: string;
  destination: string;
  headers: Headers;
};

type FakeCache = {
  entries: Map<string, Response>;
  match: (
    request: Request | FakeRequest | string,
    options?: { ignoreSearch?: boolean; ignoreVary?: boolean },
  ) => Promise<Response | undefined>;
  put: (request: Request | FakeRequest | string, response: Response) => Promise<void>;
  delete: (request: Request | FakeRequest | string) => Promise<boolean>;
  keys: () => Promise<Request[]>;
};

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function withViscaBundleDigest(swCode: string, digest: string): string {
  const replaced = swCode.replace(
    /(const VISCA_BUNDLE_SHA256 = ['"])([^'"]+)(['"];)/,
    `$1${digest}$3`,
  );
  assert.notEqual(replaced, "", "expected VISCA_BUNDLE_SHA256 marker in sw.js");
  return replaced;
}

function createViscaSwHarness(options: {
  swCode?: string;
  workerUrl?: string;
  fetchImpl: (request: Request | FakeRequest) => Promise<Response>;
  openOverride?: (name: string, defaultOpen: (n: string) => Promise<FakeCache>) => Promise<FakeCache>;
  initialCacheNames?: string[];
  hasActiveWorker?: boolean;
}) {
  const workerUrl = new URL(options.workerUrl ?? "https://smartmap.test/sw.js");
  const listeners = new Map<string, (event: unknown) => void>();
  const cacheMap = new Map<string, FakeCache>();
  const deletedCaches: string[] = [];
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];

  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(
        typeof input === "string" ? new URL(input, workerUrl.origin) : input,
        init,
      );
    }
  }

  const normalizeKey = (input: Request | FakeRequest | string) =>
    new URL(typeof input === "string" ? input : input.url, workerUrl.origin).toString();

  const createFakeCache = (): FakeCache => {
    const entries = new Map<string, Response>();
    return {
      entries,
      async match(request, matchOptions) {
        const key = normalizeKey(request);
        const stored = entries.get(key);
        if (!stored) return undefined;
        // Simulate Vary mismatch unless ignoreVary is set
        const vary = stored.headers?.get?.("Vary") || "";
        if (!matchOptions?.ignoreVary && vary) {
          return undefined;
        }
        return typeof stored.clone === "function" ? stored.clone() : stored;
      },
      async put(request, response) {
        entries.set(
          normalizeKey(request),
          typeof response.clone === "function" ? response.clone() : response,
        );
      },
      async delete(request) {
        return entries.delete(normalizeKey(request));
      },
      async keys() {
        return [...entries.keys()].map((url) => new Request(url));
      },
    };
  };

  for (const name of options.initialCacheNames ?? []) {
    cacheMap.set(name, createFakeCache());
  }

  const defaultOpen = async (name: string) => {
    let cache = cacheMap.get(name);
    if (!cache) {
      cache = createFakeCache();
      cacheMap.set(name, cache);
    }
    return cache;
  };

  const context = vm.createContext({
    URL,
    Request: WorkerRequest,
    Response,
    Headers,
    EventTarget,
    AbortController,
    crypto: webcrypto,
    setTimeout: (callback: () => void, timeout: number) =>
      setTimeout(callback, Math.min(timeout, 10)),
    clearTimeout,
    console: {
      warn: (...args: unknown[]) => warnings.push(args),
      error: (...args: unknown[]) => errors.push(args),
    },
    fetch: (request: Request | FakeRequest) => options.fetchImpl(request),
    caches: {
      open: (name: string) =>
        options.openOverride ? options.openOverride(name, defaultOpen) : defaultOpen(name),
      match: async (request: Request | FakeRequest | string) => {
        for (const cache of cacheMap.values()) {
          const hit = await cache.match(request);
          if (hit) return hit;
        }
        return undefined;
      },
      keys: async () => [...cacheMap.keys()],
      delete: async (name: string) => {
        deletedCaches.push(name);
        return cacheMap.delete(name);
      },
    },
    self: {
      location: workerUrl,
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        listeners.set(type, listener);
      },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
      registration: {
        unregister: () => Promise.resolve(true),
        active: options.hasActiveWorker ? { state: "activated" } : null,
      },
    },
  });

  vm.runInContext(options.swCode ?? source, context);

  const runInstall = async () => {
    let waitPromise: Promise<unknown> | undefined;
    listeners.get("install")?.({
      waitUntil: (promise: Promise<unknown>) => {
        waitPromise = promise;
      },
    });
    assert.ok(waitPromise, "install listener must call event.waitUntil");
    await waitPromise;
  };

  const runActivate = async () => {
    let waitPromise: Promise<unknown> | undefined;
    listeners.get("activate")?.({
      waitUntil: (promise: Promise<unknown>) => {
        waitPromise = promise;
      },
    });
    assert.ok(waitPromise, "activate listener must call event.waitUntil");
    await waitPromise;
  };

  const dispatchFetch = async (request: Request | FakeRequest) => {
    let responsePromise: Promise<Response> | undefined;
    const waitUntilPromises: Promise<unknown>[] = [];
    listeners.get("fetch")?.({
      request,
      respondWith: (promise: Promise<Response>) => {
        responsePromise = promise;
      },
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilPromises.push(promise);
      },
    });
    const response = responsePromise ? await responsePromise : undefined;
    await Promise.all(waitUntilPromises);
    return { intercepted: Boolean(responsePromise), response };
  };

  const dispatchMessage = async (
    data: unknown,
    messageOptions: { origin?: string; ports?: MessagePort[] } = {},
  ) => {
    const waitUntilPromises: Promise<unknown>[] = [];
    listeners.get("message")?.({
      data,
      origin: messageOptions.origin ?? workerUrl.origin,
      ports: messageOptions.ports ?? [],
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilPromises.push(promise);
      },
    });
    await Promise.all(waitUntilPromises);
  };

  return {
    cacheMap,
    deletedCaches,
    warnings,
    errors,
    openCache: defaultOpen,
    runInstall,
    runActivate,
    dispatchFetch,
    dispatchMessage,
  };
}

function makeFakeRequest(
  url: string,
  overrides: Partial<FakeRequest> = {},
): FakeRequest {
  return {
    url,
    method: "GET",
    mode: "cors",
    destination: "",
    headers: new Headers(),
    ...overrides,
  };
}

function makeShellFetchMock(
  viscaHandler: (request: Request | FakeRequest) => Promise<Response>,
) {
  return async (request: Request | FakeRequest) => {
    const url = new URL(request.url);
    if (url.pathname === "/visca-play/game.js") {
      return viscaHandler(request);
    }
    if (url.pathname === "/manifest.json" || url.pathname.startsWith("/icons/")) {
      return new Response("asset", { status: 200 });
    }
    return new Response("<html><head></head><body>Shell</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  };
}

test("sw.js keys the dedicated Visca bundle cache to the actual public/visca-play/game.js SHA-256", () => {
  const actualDigest = sha256(readFileSync(path.join(REPO_ROOT, "public/visca-play/game.js")));
  assert.match(source, /const VISCA_BUNDLE_PATH = ['"]\/visca-play\/game\.js['"];/);
  assert.match(source, new RegExp(`const VISCA_BUNDLE_SHA256 = ['"]${actualDigest}['"];`));
  assert.match(
    source,
    /const VISCA_BUNDLE_CACHE_NAME = `vsu-smartmap-visca-\$\{VISCA_BUNDLE_SHA256\}`;/,
  );
  assert.match(source, /const keepCaches = \[[\s\S]*VISCA_BUNDLE_CACHE_NAME[\s\S]*\]/);
});

test("Visca bundle precaches optionally during install and serves cache-first offline for main script and Worker", async () => {
  const bundleBody = "/*! Visca 3D Map */\nself.__viscaLoaded = true;";
  const bundleDigest = sha256(bundleBody);
  const expectedCacheName = `vsu-smartmap-visca-${bundleDigest}`;
  let online = true;
  const viscaRequests: Array<{ url: string; cache?: string }> = [];

  const harness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, bundleDigest),
    fetchImpl: makeShellFetchMock(async (request) => {
      if (!online) throw new Error("offline");
      viscaRequests.push({
        url: request.url,
        cache: "cache" in request ? request.cache : undefined,
      });
      return new Response(bundleBody, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          Vary: "Accept-Encoding",
        },
      });
    }),
  });

  await harness.runInstall();
  assert.equal(viscaRequests.length, 1);
  assert.equal(viscaRequests[0].cache, "no-cache");

  const viscaCache = await harness.openCache(expectedCacheName);
  assert.equal(viscaCache.entries.size, 1);
  assert.equal(
    (await harness.openCache("vsu-smartmap-v18")).entries.has("https://smartmap.test/visca-play/game.js"),
    false,
  );

  // Cache-first while online (no extra network fetch)
  const onlineMain = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      mode: "no-cors",
      destination: "script",
    }),
  );
  assert.equal(onlineMain.intercepted, true);
  assert.equal(onlineMain.response?.status, 200);
  assert.equal(await onlineMain.response!.text(), bundleBody);
  assert.equal(viscaRequests.length, 1);

  // Go offline: both main <script> and Worker hit the same cached entry even with Vary: Accept-Encoding
  online = false;
  const offlineMain = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      mode: "no-cors",
      destination: "script",
    }),
  );
  assert.equal(offlineMain.response?.status, 200);
  assert.equal(await offlineMain.response!.text(), bundleBody);

  const offlineWorker = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      mode: "same-origin",
      destination: "worker",
    }),
  );
  assert.equal(offlineWorker.response?.status, 200);
  assert.equal(await offlineWorker.response!.text(), bundleBody);
  assert.equal(viscaRequests.length, 1);
});

test("Visca bundle install failures never block app shell installation", async () => {
  const expectedBody = "/*! Visca 3D Map */\nconsole.log('expected');";
  const expectedDigest = sha256(expectedBody);
  const expectedCacheName = `vsu-smartmap-visca-${expectedDigest}`;

  const failureModes: Array<{
    name: string;
    handler: () => Promise<Response>;
    openOverride?: (
      name: string,
      defaultOpen: (n: string) => Promise<FakeCache>,
    ) => Promise<FakeCache>;
  }> = [
    {
      name: "network offline error",
      handler: async () => {
        throw new Error("network down");
      },
    },
    {
      name: "HTTP 500 error",
      handler: async () => new Response("Internal Server Error", { status: 500 }),
    },
    {
      name: "HTML fallback 200",
      handler: async () =>
        new Response("<!doctype html><html><body>Error</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    },
    {
      name: "stale rolling deploy digest mismatch",
      handler: async () =>
        new Response("/*! old bundle */", {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
    },
    {
      name: "hung request times out",
      handler: () => new Promise<Response>(() => undefined),
    },
    {
      name: "quota failure opening dedicated cache",
      handler: async () =>
        new Response(expectedBody, {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
      openOverride: async (name, defaultOpen) => {
        if (name === expectedCacheName) {
          throw new Error("QuotaExceededError");
        }
        return defaultOpen(name);
      },
    },
  ];

  for (const scenario of failureModes) {
    const harness = createViscaSwHarness({
      swCode: withViscaBundleDigest(source, expectedDigest),
      fetchImpl: makeShellFetchMock(scenario.handler),
      openOverride: scenario.openOverride,
    });

    await harness.runInstall();

    const htmlCache = await harness.openCache("vsu-smartmap-html-v18");
    assert.ok(
      htmlCache.entries.has("https://smartmap.test/"),
      `shell root must still precache when visca fails (${scenario.name})`,
    );
    assert.ok(
      htmlCache.entries.has("https://smartmap.test/offline"),
      `offline shell must still precache when visca fails (${scenario.name})`,
    );
    const viscaCache = harness.cacheMap.get(expectedCacheName);
    assert.equal(
      viscaCache?.entries.size ?? 0,
      0,
      `failed visca install must not populate cache (${scenario.name})`,
    );
    assert.equal(
      harness.errors.length,
      0,
      `optional visca failure must warn, not error (${scenario.name})`,
    );
    assert.ok(
      harness.warnings.length >= 1,
      `optional visca failure must log a warning (${scenario.name})`,
    );
  }
});

test("only exact same-origin GET /visca-play/game.js uses the Visca bundle cache", async () => {
  const bundleBody = "/*! Visca 3D Map */\nself.__exact = 1;";
  const bundleDigest = sha256(bundleBody);
  const expectedCacheName = `vsu-smartmap-visca-${bundleDigest}`;
  let fetchCalls = 0;

  const harness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, bundleDigest),
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(bundleBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    },
  });

  // Pre-seed valid cache entry
  const viscaCache = await harness.openCache(expectedCacheName);
  await viscaCache.put(
    "https://smartmap.test/visca-play/game.js",
    new Response(bundleBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );

  // Cross-origin passes through unintercepted
  const crossOrigin = await harness.dispatchFetch(
    makeFakeRequest("https://cdn.example/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(crossOrigin.intercepted, false);

  // Query string, subpath, POST, Authorization, Range, and navigate must bypass Visca cache
  const bypassedRequests: FakeRequest[] = [
    makeFakeRequest("https://smartmap.test/visca-play/game.js?v=2", { destination: "script" }),
    makeFakeRequest("https://smartmap.test/visca-play/game.js.map"),
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { method: "POST" }),
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      destination: "script",
      headers: new Headers({ Authorization: "Bearer secret-token" }),
    }),
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      destination: "script",
      headers: new Headers({ Range: "bytes=0-100" }),
    }),
    makeFakeRequest("https://smartmap.test/visca-play/game.js", {
      mode: "navigate",
      destination: "document",
    }),
  ];

  for (const request of bypassedRequests) {
    const beforeCalls = fetchCalls;
    const result = await harness.dispatchFetch(request);
    assert.equal(result.intercepted, true);
    assert.equal(
      fetchCalls,
      beforeCalls + 1,
      `request ${request.method} ${request.url} (mode=${request.mode}) must bypass Visca cache`,
    );
  }
});

test("rejects error, HTML, opaque, redirected, empty, and sensitive responses and evicts poisoned cache entries", async () => {
  const validBody = "/*! Visca 3D Map */\nself.__valid = 1;";
  const validDigest = sha256(validBody);
  const expectedCacheName = `vsu-smartmap-visca-${validDigest}`;

  const redirectedResponse = new Response(validBody, {
    status: 200,
    headers: { "Content-Type": "application/javascript; charset=utf-8" },
  });
  Object.defineProperty(redirectedResponse, "redirected", { value: true });

  const opaqueResponse = {
    status: 0,
    ok: false,
    type: "opaque",
    redirected: false,
    headers: new Headers(),
    clone() {
      return this;
    },
  } as unknown as Response;

  const rejectedResponses: Array<{ label: string; make: () => Response }> = [
    { label: "404 error", make: () => new Response("Not Found", { status: 404 }) },
    { label: "500 error", make: () => new Response("Server Error", { status: 500 }) },
    { label: "204 no content", make: () => new Response(null, { status: 204 }) },
    {
      label: "206 partial content",
      make: () =>
        new Response(validBody, {
          status: 206,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
    },
    {
      label: "200 HTML Content-Type",
      make: () =>
        new Response("<!doctype html><html><body>Login</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    },
    {
      label: "200 text/plain Content-Type",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        }),
    },
    {
      label: "200 missing Content-Type",
      make: () => new Response(validBody, { status: 200 }),
    },
    {
      label: "200 JS Content-Type with HTML body",
      make: () =>
        new Response("  <!doctype html><html><body>Captive portal</body></html>", {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
    },
    {
      label: "200 JS Content-Type with empty body",
      make: () =>
        new Response("   \n\t ", {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        }),
    },
    { label: "redirected 200", make: () => redirectedResponse },
    { label: "opaque response", make: () => opaqueResponse },
    {
      label: "Set-Cookie sensitive header",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Set-Cookie": "sid=secret; HttpOnly",
          },
        }),
    },
    {
      label: "Cache-Control: private",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "private, max-age=300",
          },
        }),
    },
    {
      label: "Cache-Control: no-store",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "no-store",
          },
        }),
    },
    {
      label: "Vary: Cookie",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            Vary: "Cookie",
          },
        }),
    },
    {
      label: "Vary: Authorization",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            Vary: "Authorization",
          },
        }),
    },
    {
      label: "Vary: *",
      make: () =>
        new Response(validBody, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            Vary: "*",
          },
        }),
    },
  ];

  for (const item of rejectedResponses) {
    const harness = createViscaSwHarness({
      swCode: withViscaBundleDigest(source, validDigest),
      fetchImpl: async () => item.make(),
    });
    await harness.dispatchFetch(
      makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "script" }),
    );
    const viscaCache = await harness.openCache(expectedCacheName);
    assert.equal(
      viscaCache.entries.size,
      0,
      `must not cache rejected response: ${item.label}`,
    );
  }

  // Poisoned entry already present in dedicated cache must be evicted and replaced from network
  let networkHits = 0;
  const poisonedHarness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, validDigest),
    fetchImpl: async () => {
      networkHits += 1;
      return new Response(validBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    },
  });
  const poisonedCache = await poisonedHarness.openCache(expectedCacheName);
  await poisonedCache.put(
    "https://smartmap.test/visca-play/game.js",
    new Response("<html>poisoned</html>", {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );

  const recovered = await poisonedHarness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "worker" }),
  );
  assert.equal(networkHits, 1);
  assert.equal(recovered.response?.status, 200);
  assert.equal(await recovered.response!.text(), validBody);
});

test("handles online cache misses, cache write failures, and offline misses for script and Worker", async () => {
  const validBody = "/*! Visca 3D Map */\nself.__miss = 1;";
  const validDigest = sha256(validBody);
  const expectedCacheName = `vsu-smartmap-visca-${validDigest}`;
  let online = false;

  const offlineHarness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, validDigest),
    fetchImpl: async () => {
      if (!online) throw new Error("offline");
      return new Response(validBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    },
  });

  // Offline misses for both main script and Worker return executable 503 JS (never 204/HTML)
  for (const destination of ["script", "worker"] as const) {
    const miss = await offlineHarness.dispatchFetch(
      makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination }),
    );
    assert.equal(miss.intercepted, true);
    assert.equal(miss.response?.status, 503);
    assert.equal(
      miss.response?.headers.get("Content-Type"),
      "application/javascript; charset=utf-8",
    );
    assert.equal(miss.response?.headers.get("Cache-Control"), "no-store");
    const body = await miss.response!.text();
    assert.doesNotThrow(() => new Function(body));
    assert.throws(() => new Function(body)(), /offline/i);
  }

  // Online miss warms the dedicated cache so subsequent offline Worker fetch succeeds
  online = true;
  const warmed = await offlineHarness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(warmed.response?.status, 200);
  assert.equal(await warmed.response!.text(), validBody);

  online = false;
  const workerHit = await offlineHarness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "worker" }),
  );
  assert.equal(workerHit.response?.status, 200);
  assert.equal(await workerHit.response!.text(), validBody);

  // Cache write failure during online miss still returns live 200 JS
  const quotaHarness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, validDigest),
    fetchImpl: async () =>
      new Response(validBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      }),
    openOverride: async (name, defaultOpen) => {
      const cache = await defaultOpen(name);
      if (name === expectedCacheName) {
        return {
          ...cache,
          put: async () => {
            throw new Error("QuotaExceededError");
          },
        };
      }
      return cache;
    },
  });
  const liveAfterQuota = await quotaHarness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(liveAfterQuota.response?.status, 200);
  assert.equal(await liveAfterQuota.response!.text(), validBody);
});

test("invalidates stale Visca bundle caches on digest change and protects against stale deployment races", async () => {
  const oldBody = "/*! Visca 3D Map v1 */\nself.__v = 1;";
  const newBody = "/*! Visca 3D Map v2 */\nself.__v = 2;";
  const oldDigest = sha256(oldBody);
  const newDigest = sha256(newBody);
  const oldCacheName = `vsu-smartmap-visca-${oldDigest}`;
  const newCacheName = `vsu-smartmap-visca-${newDigest}`;

  let cdnConverged = false;
  const harness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, newDigest),
    initialCacheNames: [
      "vsu-smartmap-v18",
      "vsu-smartmap-html-v18",
      "vsu-smartmap-rsc-v18",
      "map-tiles-v2",
      "map-assets-v1",
      oldCacheName,
      newCacheName,
    ],
    fetchImpl: async () =>
      new Response(cdnConverged ? newBody : oldBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      }),
  });

  // 1. Activate deletes the superseded old Visca bundle cache while retaining the new one
  await harness.runActivate();
  assert.deepEqual(harness.deletedCaches, [oldCacheName]);
  assert.equal(harness.cacheMap.has(oldCacheName), false);
  assert.equal(harness.cacheMap.has(newCacheName), true);

  // 2. Stale deployment race on miss: CDN still serves v1 while SW expects v2.
  //    SW serves live v1 online so page doesn't break, but refuses to poison v2's cache!
  const skewed = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(skewed.response?.status, 200);
  assert.equal(await skewed.response!.text(), oldBody);
  assert.equal((await harness.openCache(newCacheName)).entries.size, 0);

  // 3. Once CDN converges to v2, next fetch verifies SHA-256 and caches v2 cleanly
  cdnConverged = true;
  const converged = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(converged.response?.status, 200);
  assert.equal(await converged.response!.text(), newBody);
  assert.equal((await harness.openCache(newCacheName)).entries.size, 1);
});

test("failed Visca upgrade never retires a verified previous offline 3D bundle", async () => {
  const oldBody = "/*! Visca 3D Map v1 */\nself.__v = 1;";
  const newBody = "/*! Visca 3D Map v2 */\nself.__v = 2;";
  const oldDigest = sha256(oldBody);
  const newDigest = sha256(newBody);
  const oldCacheName = `vsu-smartmap-visca-${oldDigest}`;
  const newCacheName = `vsu-smartmap-visca-${newDigest}`;
  const bundleKey = "https://smartmap.test/visca-play/game.js";
  const jsHeaders = { "Content-Type": "application/javascript; charset=utf-8" };

  const failures: Array<{ name: string; handler: () => Promise<Response> }> = [
    { name: "network error", handler: async () => { throw new Error("offline"); } },
    { name: "HTTP 503", handler: async () => new Response("down", { status: 503 }) },
    {
      name: "stale deploy digest mismatch",
      handler: async () => new Response(oldBody, { status: 200, headers: jsHeaders }),
    },
    { name: "hung request", handler: () => new Promise<Response>(() => undefined) },
  ];

  const seedLegacy = async (
    harness: ReturnType<typeof createViscaSwHarness>,
    body: string,
    cacheName = oldCacheName,
  ) => {
    const legacy = await harness.openCache(cacheName);
    await legacy.put(bundleKey, new Response(body, { status: 200, headers: jsHeaders }));
    return legacy;
  };

  for (const scenario of failures) {
    const harness = createViscaSwHarness({
      swCode: withViscaBundleDigest(source, newDigest),
      hasActiveWorker: true,
      fetchImpl: makeShellFetchMock(scenario.handler),
    });
    const legacy = await seedLegacy(harness, oldBody);

    await assert.rejects(
      harness.runInstall(),
      /3D map bundle/,
      `upgrade must reject when new bundle is uncached and a verified previous bundle exists (${scenario.name})`,
    );
    assert.equal(harness.cacheMap.has(oldCacheName), true, scenario.name);
    assert.equal(legacy.entries.size, 1, scenario.name);
    assert.equal(harness.deletedCaches.includes(oldCacheName), false, scenario.name);
    assert.equal((await harness.openCache(newCacheName)).entries.size, 0, scenario.name);
  }

  const succeeding = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, newDigest),
    hasActiveWorker: true,
    fetchImpl: makeShellFetchMock(async () =>
      new Response(newBody, { status: 200, headers: jsHeaders })),
  });
  await seedLegacy(succeeding, oldBody);
  await succeeding.runInstall();
  assert.equal((await succeeding.openCache(newCacheName)).entries.size, 1);
  await succeeding.runActivate();
  assert.deepEqual(succeeding.deletedCaches, [oldCacheName]);

  const tolerated: Array<{
    name: string;
    hasActiveWorker: boolean;
    seed?: (harness: ReturnType<typeof createViscaSwHarness>) => Promise<unknown>;
  }> = [
    { name: "initial install with leftover verified bundle", hasActiveWorker: false, seed: (h) => seedLegacy(h, oldBody) },
    { name: "upgrade without previous 3D cache", hasActiveWorker: true },
    {
      name: "upgrade with corrupt previous bundle",
      hasActiveWorker: true,
      seed: (h) => seedLegacy(h, "/*! tampered */"),
    },
    {
      name: "upgrade with HTML previous bundle",
      hasActiveWorker: true,
      seed: async (h) => {
        const legacy = await h.openCache(oldCacheName);
        await legacy.put(bundleKey, new Response("<html></html>", { status: 200, headers: jsHeaders }));
      },
    },
    {
      name: "upgrade with non-digest-named cache",
      hasActiveWorker: true,
      seed: (h) => seedLegacy(h, oldBody, "vsu-smartmap-visca-legacy"),
    },
  ];

  for (const scenario of tolerated) {
    const harness = createViscaSwHarness({
      swCode: withViscaBundleDigest(source, newDigest),
      hasActiveWorker: scenario.hasActiveWorker,
      fetchImpl: makeShellFetchMock(async () => { throw new Error("offline"); }),
    });
    await scenario.seed?.(harness);
    await harness.runInstall();
    const htmlCache = await harness.openCache("vsu-smartmap-html-v18");
    assert.ok(htmlCache.entries.has("https://smartmap.test/"), scenario.name);
    assert.equal((await harness.openCache(newCacheName)).entries.size, 0, scenario.name);
  }
});

test("local development mode leaves /visca-play/game.js uncached and passes through to network", async () => {
  const bundleBody = "/*! dev bundle */";
  const bundleDigest = sha256(bundleBody);
  let networkCalls = 0;

  const devHarness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, bundleDigest),
    workerUrl: "http://localhost:3000/sw.js",
    fetchImpl: async () => {
      networkCalls += 1;
      return new Response(bundleBody, {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    },
  });

  await devHarness.runInstall();
  assert.equal(networkCalls, 0);
  assert.equal(devHarness.cacheMap.size, 0);

  const devFetch = await devHarness.dispatchFetch(
    makeFakeRequest("http://localhost:3000/visca-play/game.js", { destination: "script" }),
  );
  assert.equal(devFetch.response?.status, 200);
  assert.equal(networkCalls, 1);
  assert.equal(devHarness.cacheMap.size, 0);
});

test("MessageChannel Visca inspection validates current digest read-only across stale-only, corrupt, valid, and dev states", async () => {
  const validBody = "/*! Visca 3D Map v2 */\nself.__viscaReady = 2;";
  const validDigest = sha256(validBody);
  const currentCacheName = `vsu-smartmap-visca-${validDigest}`;
  const staleBody = "/*! Visca 3D Map v1 */\nself.__viscaReady = 1;";
  const staleDigest = sha256(staleBody);
  const staleCacheName = `vsu-smartmap-visca-${staleDigest}`;

  let fetchCalls = 0;
  let putCalls = 0;
  let deleteCalls = 0;

  const harness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, validDigest),
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("summary inspection must never fetch");
    },
    openOverride: async (name, defaultOpen) => {
      const cache = await defaultOpen(name);
      return {
        ...cache,
        put: async (request, response) => {
          putCalls += 1;
          return cache.put(request, response);
        },
        delete: async (request) => {
          deleteCalls += 1;
          return cache.delete(request);
        },
      };
    },
  });

  const inspectViaChannel = async (
    targetHarness: ReturnType<typeof createViscaSwHarness>,
    origin?: string,
  ) => {
    const channel = new MessageChannel();
    const replyPromise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for SW reply")), 500);
      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        channel.port1.onmessage = null;
        channel.port1.close();
        resolve(event.data as Record<string, unknown>);
      };
    });
    await targetHarness.dispatchMessage(
      { type: "INSPECT_VISCA_BUNDLE_CACHE" },
      { ports: [channel.port2], origin },
    );
    return replyPromise;
  };

  // 1. Stale-only cache fails closed without creating the current cache or fetching
  const staleCache = await harness.openCache(staleCacheName);
  await staleCache.put(
    "https://smartmap.test/visca-play/game.js",
    new Response(staleBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );

  const staleReply = await inspectViaChannel(harness);
  assert.deepEqual(staleReply, {
    type: "VISCA_BUNDLE_CACHE_STATUS",
    ok: true,
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
    reason: "cache-missing",
  });
  assert.equal(harness.cacheMap.has(currentCacheName), false);
  assert.equal(fetchCalls, 0);
  assert.equal(putCalls, 0);
  assert.equal(deleteCalls, 0);

  // 2. Corrupt entries in current cache fail closed without mutating or deleting them
  const currentCache = await harness.openCache(currentCacheName);
  const corruptCases: Array<{ label: string; response: Response; expectedReason: string }> = [
    {
      label: "digest mismatch",
      response: new Response("/*! tampered */", {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      }),
      expectedReason: "digest-mismatch",
    },
    {
      label: "HTML masquerading as JS",
      response: new Response("<!doctype html><html><body>Captive portal</body></html>", {
        status: 200,
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      }),
      expectedReason: "non-js-body",
    },
    {
      label: "sensitive Cache-Control header",
      response: new Response(validBody, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "private, max-age=60",
        },
      }),
      expectedReason: "invalid-headers",
    },
  ];

  for (const item of corruptCases) {
    await currentCache.put("https://smartmap.test/visca-play/game.js", item.response);
    const corruptReply = await inspectViaChannel(harness);
    assert.deepEqual(
      corruptReply,
      {
        type: "VISCA_BUNDLE_CACHE_STATUS",
        ok: true,
        hasCachedViscaBundle: false,
        viscaBundleCacheEntries: 0,
        reason: item.expectedReason,
      },
      `corrupt case (${item.label}) must fail closed`,
    );
    assert.equal(
      currentCache.entries.has("https://smartmap.test/visca-play/game.js"),
      true,
      `inspection must not delete corrupt entry (${item.label})`,
    );
    assert.equal(fetchCalls, 0);
    assert.equal(putCalls, 0);
    assert.equal(deleteCalls, 0);
  }

  // 3. Valid entry in current cache reports ready without fetching or mutating
  await currentCache.put(
    "https://smartmap.test/visca-play/game.js",
    new Response(validBody, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        Vary: "Accept-Encoding",
      },
    }),
  );
  const validReply = await inspectViaChannel(harness);
  assert.deepEqual(validReply, {
    type: "VISCA_BUNDLE_CACHE_STATUS",
    ok: true,
    hasCachedViscaBundle: true,
    viscaBundleCacheEntries: 1,
    reason: "ok",
  });
  assert.equal(fetchCalls, 0);
  assert.equal(putCalls, 0);
  assert.equal(deleteCalls, 0);

  // 4. Cross-origin and missing-port messages are ignored safely
  const crossOriginChannel = new MessageChannel();
  let crossOriginReplies = 0;
  crossOriginChannel.port1.onmessage = () => {
    crossOriginReplies += 1;
  };
  await harness.dispatchMessage(
    { type: "INSPECT_VISCA_BUNDLE_CACHE" },
    { ports: [crossOriginChannel.port2], origin: "https://evil.example" },
  );
  crossOriginChannel.port1.close();
  crossOriginChannel.port2.close();
  assert.equal(crossOriginReplies, 0);

  await assert.doesNotReject(() =>
    harness.dispatchMessage({ type: "INSPECT_VISCA_BUNDLE_CACHE" }, { ports: [] }),
  );

  // 5. Local dev mode always reports not cached even if current cache is populated
  const devHarness = createViscaSwHarness({
    swCode: withViscaBundleDigest(source, validDigest),
    workerUrl: "http://localhost:3000/sw.js",
    fetchImpl: async () => {
      throw new Error("local dev inspection must not fetch");
    },
  });
  const devCache = await devHarness.openCache(currentCacheName);
  await devCache.put(
    "http://localhost:3000/visca-play/game.js",
    new Response(validBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  const devReply = await inspectViaChannel(devHarness, "http://localhost:3000");
  assert.deepEqual(devReply, {
    type: "VISCA_BUNDLE_CACHE_STATUS",
    ok: true,
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
    reason: "local-development",
  });
});

test("bundle-smartmap refreshes and checks sw.js digest when present and skips when absent", () => {
  const tmpWithSw = mkdtempSync(path.join(os.tmpdir(), "visca-sw-digest-"));
  const tmpWithoutSw = mkdtempSync(path.join(os.tmpdir(), "visca-no-sw-"));
  try {
    // 1. Fixture WITH public/sw.js
    mkdirSync(path.join(tmpWithSw, "components", "map"), { recursive: true });
    mkdirSync(path.join(tmpWithSw, "public"), { recursive: true });
    writeFileSync(path.join(tmpWithSw, "components", "map", "campus-3d-control.tsx"), "");
    writeFileSync(path.join(tmpWithSw, "package.json"), "{}");
    symlinkSync(
      path.join(REPO_ROOT, "node_modules"),
      path.join(tmpWithSw, "node_modules"),
      "junction",
    );

    const tmpSwPath = path.join(tmpWithSw, "public", "sw.js");
    const staleDigest = "0".repeat(64);
    writeFileSync(tmpSwPath, withViscaBundleDigest(source, staleDigest));

    const buildWithSw = spawnSync(process.execPath, [BUNDLE_SCRIPT, tmpWithSw], {
      encoding: "utf8",
    });
    assert.equal(buildWithSw.status, 0, buildWithSw.stderr);

    const builtBundleBytes = readFileSync(path.join(tmpWithSw, "public", "visca-play", "game.js"));
    const builtDigest = sha256(builtBundleBytes);
    const refreshedSw = readFileSync(tmpSwPath, "utf8");
    assert.match(refreshedSw, new RegExp(`const VISCA_BUNDLE_SHA256 = ['"]${builtDigest}['"];`));

    const checkPass = spawnSync(process.execPath, [BUNDLE_SCRIPT, "--check", tmpWithSw], {
      encoding: "utf8",
    });
    assert.equal(checkPass.status, 0, checkPass.stderr);

    // Mutating sw.js digest makes --check fail without modifying sw.js
    writeFileSync(tmpSwPath, withViscaBundleDigest(refreshedSw, staleDigest));
    const swMtimeBeforeCheck = statSync(tmpSwPath).mtimeMs;
    const checkFail = spawnSync(process.execPath, [BUNDLE_SCRIPT, "--check", tmpWithSw], {
      encoding: "utf8",
    });
    assert.notEqual(checkFail.status, 0);
    assert.match(checkFail.stderr, /digest mismatch/i);
    assert.equal(statSync(tmpSwPath).mtimeMs, swMtimeBeforeCheck);
    assert.match(readFileSync(tmpSwPath, "utf8"), new RegExp(staleDigest));

    // 2. Fixture WITHOUT public/sw.js skips sw.js cleanly
    mkdirSync(path.join(tmpWithoutSw, "components", "map"), { recursive: true });
    writeFileSync(path.join(tmpWithoutSw, "components", "map", "campus-3d-control.tsx"), "");
    writeFileSync(path.join(tmpWithoutSw, "package.json"), "{}");
    symlinkSync(
      path.join(REPO_ROOT, "node_modules"),
      path.join(tmpWithoutSw, "node_modules"),
      "junction",
    );

    const buildWithoutSw = spawnSync(process.execPath, [BUNDLE_SCRIPT, tmpWithoutSw], {
      encoding: "utf8",
    });
    assert.equal(buildWithoutSw.status, 0, buildWithoutSw.stderr);
    assert.equal(existsSync(path.join(tmpWithoutSw, "public", "sw.js")), false);

    const checkWithoutSw = spawnSync(process.execPath, [BUNDLE_SCRIPT, "--check", tmpWithoutSw], {
      encoding: "utf8",
    });
    assert.equal(checkWithoutSw.status, 0, checkWithoutSw.stderr);
  } finally {
    rmSync(tmpWithSw, { recursive: true, force: true });
    rmSync(tmpWithoutSw, { recursive: true, force: true });
  }
});
