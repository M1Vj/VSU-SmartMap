import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { VSU_WALK_PRESETS } from "../boarding-houses/walk-presets";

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

function createKey(input: Request | FakeRequest | string, origin: string) {
  const raw = typeof input === "string" ? input : input.url;
  return new URL(raw, origin).toString();
}

function createFakeCache(origin: string): FakeCache {
  const entries = new Map<string, Response>();
  return {
    entries,
    async match(request, options) {
      const targetUrl = new URL(createKey(request, origin));
      const exact = entries.get(targetUrl.toString());
      if (exact) return exact.clone();
      if (options?.ignoreSearch) {
        for (const [storedKey, response] of entries.entries()) {
          const storedUrl = new URL(storedKey);
          if (
            storedUrl.origin === targetUrl.origin &&
            storedUrl.pathname === targetUrl.pathname
          ) {
            return response.clone();
          }
        }
      }
      return undefined;
    },
    async put(request, response) {
      entries.set(createKey(request, origin), response.clone());
    },
    async delete(request) {
      return entries.delete(createKey(request, origin));
    },
    async keys() {
      return [...entries.keys()].map((url) => new Request(url));
    },
  };
}

function createSwHarness(options: {
  workerUrl?: string;
  fetchImpl: (request: Request | FakeRequest) => Promise<Response>;
}) {
  const workerUrl = new URL(options.workerUrl ?? "https://smartmap.test/sw.js");
  const listeners = new Map<string, (event: unknown) => void>();
  const cacheMap = new Map<string, FakeCache>();
  const warnings: unknown[][] = [];
  const errors: unknown[][] = [];
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  let claimResolved = false;

  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(
        typeof input === "string" ? new URL(input, workerUrl.origin) : input,
        init,
      );
    }
  }

  const openCache = async (name: string) => {
    let cache = cacheMap.get(name);
    if (!cache) {
      cache = createFakeCache(workerUrl.origin);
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
    setTimeout: (callback: () => void, timeout: number) =>
      setTimeout(callback, Math.min(timeout, 10)),
    clearTimeout,
    console: {
      warn: (...args: unknown[]) => warnings.push(args),
      error: (...args: unknown[]) => errors.push(args),
    },
    fetch: (request: Request | FakeRequest) => options.fetchImpl(request),
    caches: {
      open: openCache,
      match: async (
        request: Request | FakeRequest | string,
        matchOptions?: { ignoreSearch?: boolean },
      ) => {
        for (const cache of cacheMap.values()) {
          const hit = await cache.match(request, matchOptions);
          if (hit) return hit;
        }
        return undefined;
      },
      keys: async () => [...cacheMap.keys()],
      delete: async (name: string) => cacheMap.delete(name),
    },
    self: {
      location: workerUrl,
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        listeners.set(type, listener);
      },
      skipWaiting: () => {
        skipWaitingCalls += 1;
        return Promise.resolve();
      },
      clients: {
        claim: async () => {
          claimCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 1));
          claimResolved = true;
        },
      },
      registration: { unregister: async () => true },
    },
  });

  vm.runInContext(readFileSync("public/sw.js", "utf8"), context);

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

  return {
    listeners,
    cacheMap,
    openCache,
    warnings,
    errors,
    dispatchFetch,
    getSkipWaitingCalls: () => skipWaitingCalls,
    getClaimCalls: () => claimCalls,
    isClaimResolved: () => claimResolved,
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

test("HTML and RSC caches are split and enforce Content-Type before caching and serving", async () => {
  let online = true;
  let serverReturnsWrongRscType = false;

  const harness = createSwHarness({
    fetchImpl: async (request) => {
      if (!online) throw new Error("offline");
      const url = new URL(request.url);
      if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) {
        if (serverReturnsWrongRscType) {
          return new Response("<html>not-rsc</html>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        return new Response("0:{\"rsc\":true}\n", {
          status: 200,
          headers: { "Content-Type": "text/x-component; charset=utf-8" },
        });
      }
      return new Response("<!doctype html><html><head></head><body>Map</body></html>", {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Encoding": "gzip",
          "Content-Length": "62",
          ETag: '"v1-original"',
        },
      });
    },
  });

  // 1. Navigate to /directory -> cached in HTML cache only
  const navReq = makeFakeRequest("https://smartmap.test/directory", {
    mode: "navigate",
    destination: "document",
  });
  const navOnline = await harness.dispatchFetch(navReq);
  assert.equal(navOnline.intercepted, true);
  assert.equal(navOnline.response?.status, 200);

  const htmlCache = await harness.openCache("vsu-smartmap-html-v18");
  const rscCache = await harness.openCache("vsu-smartmap-rsc-v18");
  assert.equal(htmlCache.entries.size, 1);
  assert.equal(rscCache.entries.size, 0);

  // 2. RSC request to /directory?_rsc=abc -> cached in RSC cache only
  const rscReq = makeFakeRequest("https://smartmap.test/directory?_rsc=abc", {
    headers: new Headers({ RSC: "1", Accept: "text/x-component" }),
  });
  const rscOnline = await harness.dispatchFetch(rscReq);
  assert.equal(rscOnline.response?.status, 200);
  assert.equal(rscCache.entries.size, 1);

  // 3. Wrong Content-Type on RSC response must NOT poison RSC cache
  serverReturnsWrongRscType = true;
  const rscPoisonReq = makeFakeRequest("https://smartmap.test/events?_rsc=def", {
    headers: new Headers({ RSC: "1" }),
  });
  await harness.dispatchFetch(rscPoisonReq);
  assert.equal(
    await rscCache.match("https://smartmap.test/events"),
    undefined,
  );

  // 4. Offline: HTML navigation serves HTML from HTML cache, RSC serves Flight from RSC cache
  online = false;
  const navOffline = await harness.dispatchFetch(navReq);
  assert.equal(navOffline.response?.status, 200);
  assert.match(navOffline.response?.headers.get("Content-Type") ?? "", /text\/html/);
  assert.equal(navOffline.response?.headers.get("X-SmartMap-Offline-Cache"), "1");
  assert.equal(navOffline.response?.headers.get("Content-Encoding"), null);
  assert.equal(navOffline.response?.headers.get("Content-Length"), null);
  assert.equal(navOffline.response?.headers.get("ETag"), null);
  const offlineHtml = await navOffline.response!.text();
  assert.match(offlineHtml, /<meta name="vsu-offline-cache" content="1">/);
  assert.doesNotMatch(offlineHtml, /<script>/i, "must not inject un-nonced inline script");

  const rscOffline = await harness.dispatchFetch(rscReq);
  assert.equal(rscOffline.response?.status, 200);
  assert.match(
    rscOffline.response?.headers.get("Content-Type") ?? "",
    /text\/x-component/,
  );

  // 5. Poisoned HTML cache entry with text/x-component must NOT be served for navigate
  await htmlCache.put(
    "https://smartmap.test/directory",
    new Response("0:rsc-payload", {
      status: 200,
      headers: { "Content-Type": "text/x-component", "X-SmartMap-Anonymous-Shell": "2" },
    }),
  );
  await htmlCache.put(
    "https://smartmap.test/offline",
    new Response("<html><head></head><body>Offline Shell</body></html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "X-SmartMap-Anonymous-Shell": "2" },
    }),
  );
  const poisonedNav = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/directory", { mode: "navigate" }),
  );
  assert.match(await poisonedNav.response!.text(), /Offline Shell/);

  // 6. Uncached RSC miss offline returns 503 (never 204)
  const uncachedRsc = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/chat?_rsc=xyz", {
      headers: new Headers({ RSC: "1" }),
    }),
  );
  assert.equal(uncachedRsc.response?.status, 503);
  assert.notEqual(uncachedRsc.response?.status, 204);
});

test("RSC cache rotates _rsc tokens, caps entries at 40 and isolates public filters", async () => {
  let online = true;
  const harness = createSwHarness({
    fetchImpl: async (request) => {
      if (!online) throw new Error("offline");
      return new Response(`0:{"url":${JSON.stringify(request.url)}}\n`, {
        status: 200,
        headers: {
          "Content-Type": "text/x-component; charset=utf-8",
          Vary: "RSC, Next-Router-State-Tree",
        },
      });
    },
  });

  // Rotating _rsc tokens for the same route overwrite one canonical cache key
  await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/directory?_rsc=token1", {
      headers: new Headers({ RSC: "1" }),
    }),
  );
  await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/directory?_rsc=token2", {
      headers: new Headers({ RSC: "1" }),
    }),
  );
  const rscCache = await harness.openCache("vsu-smartmap-rsc-v18");
  assert.equal(rscCache.entries.size, 1);
  assert.deepEqual([...rscCache.entries.keys()], ["https://smartmap.test/directory"]);

  // Cap RSC cache at 40 entries
  for (let index = 0; index < 45; index += 1) {
    await harness.dispatchFetch(
      makeFakeRequest(`https://smartmap.test/events?q=${index}&_rsc=tok-${index}`, {
        headers: new Headers({ RSC: "1" }),
      }),
    );
  }
  assert.equal(rscCache.entries.size, 40);

  online = false;
  const matching = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/events?q=44&_rsc=newtok"),
  );
  assert.equal(matching.response?.status, 200);
  assert.match(await matching.response!.text(), /q=44/);
  const miss = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/events?q=other&_rsc=newtok"),
  );
  assert.equal(miss.response?.status, 503);
});

test("offline reads reject unmarked and sensitive HTML, Flight and static entries", async () => {
  const harness = createSwHarness({ fetchImpl: async () => { throw new Error("offline"); } });
  const url = "https://smartmap.test/schedule";
  const html = await harness.openCache("vsu-smartmap-html-v18");
  const rsc = await harness.openCache("vsu-smartmap-rsc-v18");
  const assets = await harness.openCache("vsu-smartmap-v18");
  const marker = { "X-SmartMap-Anonymous-Shell": "2" };
  const cases: Record<string, string>[] = [
    { "X-SmartMap-Offline-Cache": "1" }, // Legacy v18 HTML.
    { "X-SmartMap-Anonymous-Shell": "1" }, // Before nonce checks.
    { ...marker, "Content-Security-Policy": "script-src 'nonce-example'" },
    { ...marker, "Content-Security-Policy-Report-Only": "script-src 'nonce-example'" },
    { ...marker, "Cache-Control": "PRIVATE, max-age=60" },
    { ...marker, "Cache-Control": "public, no-store" },
    { ...marker, Vary: "RSC, Cookie" },
    { ...marker, Vary: "Authorization" },
    { ...marker, "Set-Cookie": "session=test" },
  ];
  for (const headers of cases) {
    const page = new Response("private", { headers: { ...headers, "Content-Type": "text/html" } });
    await html.put(url, page);
    await html.put("/offline", page);
    await assets.put("/_next/static/chunk.js", page);
    await rsc.put(url, new Response("private", {
      headers: { ...headers, "Content-Type": "text/x-component" },
    }));
    for (const request of [
      makeFakeRequest(url, { mode: "navigate" }),
      makeFakeRequest(url + "?_rsc=one"),
      makeFakeRequest("https://smartmap.test/_next/static/chunk.js"),
    ]) {
      const { response } = await harness.dispatchFetch(request);
      assert.equal(response?.status, request.mode === "navigate" ? 200 : 503);
      assert.doesNotMatch(await response!.text(), /private/);
    }
  }
});

test("a current marker cannot authorize nonce-bearing bodies on offline reads", async () => {
  const harness = createSwHarness({ fetchImpl: async () => { throw new Error("offline"); } });
  for (const [kind, type] of [["html", "text/html"], ["rsc", "text/x-component"]]) {
    const cache = await harness.openCache(`vsu-smartmap-${kind}-v18`);
    await cache.put("/", new Response(kind === "html" ? '<style nonce="secret">' : '0:{"nonce":"secret"}', {
      headers: { "Content-Type": type, "X-SmartMap-Anonymous-Shell": "2" },
    }));
    const request = kind === "html" ? makeFakeRequest("https://smartmap.test/", { mode: "navigate" })
      : makeFakeRequest("https://smartmap.test/?_rsc=one");
    const { response } = await harness.dispatchFetch(request);
    assert.equal(response?.status, kind === "html" ? 200 : 503);
    assert.doesNotMatch(await response!.text(), /secret/);
  }
});

test("offline entry points have a self-contained, no-store guide and pinned scripts", async () => {
  const harness = createSwHarness({ fetchImpl: async () => { throw new Error("offline"); } });
  for (const path of ["/", "/schedule", "/offline"]) {
    const { response } = await harness.dispatchFetch(
      makeFakeRequest("https://smartmap.test" + path, { mode: "navigate" }),
    );
    assert.equal(response?.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
    const html = await response.text();
    assert.match(html, /Campus SmartMap/);
    for (const { shortLabel, label, coordinates } of VSU_WALK_PRESETS) {
      assert.ok(html.includes(`['${shortLabel}', '${label}', ${coordinates.lat}, ${coordinates.lng}]`));
    }
    assert.doesNotMatch(html, /\bsrc=|\son\w+=|unsafe-inline|https?:\/\/smartmap/i);
    const hashes = ["style", "script"].map((tag) => {
      const source = html.split("<" + tag + ">")[1]?.split("</" + tag + ">")[0];
      assert.ok(source);
      return tag + "-src 'sha256-" + createHash("sha256").update(source).digest("base64") + "'";
    });
    assert.equal(response.headers.get("Content-Security-Policy"),
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; " + hashes.join("; "));
  }
  for (const path of ["/admin", "/owner", "/schedule?code=secret", "/boarding-houses/listing"]) {
    const { response } = await harness.dispatchFetch(
      makeFakeRequest("https://smartmap.test" + path, { mode: "navigate" }),
    );
    assert.equal(response?.status, 503);
    assert.doesNotMatch(await response.text(), /<script|secret/);
  }
});

test("nonce-bearing anonymous responses cannot warm HTML or Flight even if marked public", async () => {
  for (const policy of ["script-src 'nonce-example'", ""]) {
    const harness = createSwHarness({
      fetchImpl: async (request) => {
        const flight = request.headers.has("RSC");
        return new Response(policy ? "body" : flight ? '0:{"nonce":"example"}' : '<script nonce="example">',
          { headers: {
            "Content-Security-Policy": policy,
            "Content-Type": flight ? "text/x-component" : "text/html",
            "Cache-Control": "public",
          } });
      },
    });
    const url = "https://smartmap.test/";
    await harness.dispatchFetch(makeFakeRequest(url, { mode: "navigate" }));
    await harness.dispatchFetch(makeFakeRequest(url + "?_rsc=one", { headers: new Headers({ RSC: "1" }) }));
    for (const kind of ["html", "rsc"]) {
      assert.equal((await harness.openCache("vsu-smartmap-" + kind + "-v18")).entries.size, 0);
    }
  }
});

test("a query URL offers a script-free, no-store retry without reflecting the URL", async () => {
  const harness = createSwHarness({ fetchImpl: async () => { throw new Error("offline"); } });
  const { response } = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/schedule?private=do-not-echo", { mode: "navigate" }),
  );
  assert.equal(response?.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  const html = await response.text();
  assert.match(html, /<main[ >]/);
  assert.match(html, /<a href="">Try again<\/a>/);
  assert.match(html, /href="\/schedule"/);
  assert.match(html, /href="\/"/);
  assert.doesNotMatch(html, /<script|do-not-echo|http-equiv|\son\w+=/i);
  const css = html.match(/<style>([\s\S]+?)<\/style>/)?.[1];
  assert.ok(css);
  const digest = createHash("sha256").update(css).digest("base64");
  assert.equal(response.headers.get("Content-Security-Policy"),
    `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'sha256-${digest}'`);
});

test("private responses never warm pages or their chunks, including at install", async () => {
  const seen: string[] = [];
  let privateShells = true;
  const harness = createSwHarness({
    fetchImpl: async (request) => {
      const path = new URL(request.url).pathname;
      seen.push(path);
      if (path.startsWith("/icons/") || path === "/manifest.json") return new Response("asset");
      const flight = request.headers.get("RSC") === "1";
      const anonymous = "credentials" in request && request.credentials === "omit";
      return new Response('<script src="/_next/static/hidden.js"></script>', {
        headers: {
          "Content-Type": flight ? "text/x-component" : "text/html",
          "Cache-Control": privateShells || anonymous ? "private, no-store" : "public",
        },
      });
    },
  });
  let installed: Promise<unknown> | undefined;
  harness.listeners.get("install")?.({ waitUntil: (task: Promise<unknown>) => { installed = task; } });
  assert.ok(installed);
  await installed;
  for (privateShells of [true, false]) {
    for (const request of [
      makeFakeRequest("https://smartmap.test/schedule", { mode: "navigate" }),
      makeFakeRequest("https://smartmap.test/schedule", { headers: new Headers({ RSC: "1" }) }),
    ]) {
      const { response } = await harness.dispatchFetch(request);
      assert.equal(response?.status, 200);
    }
  }
  assert.ok(!seen.includes("/_next/static/hidden.js"));
  assert.equal((await harness.openCache("vsu-smartmap-html-v18")).entries.size, 0);
  assert.equal((await harness.openCache("vsu-smartmap-rsc-v18")).entries.size, 0);
});

test("only anonymous copies of public shells survive a session change", async () => {
  let online = true;
  const harness = createSwHarness({
    fetchImpl: async (request) => {
      if (!online) throw new Error("offline");
      const anonymous = "credentials" in request && request.credentials === "omit";
      return new Response(anonymous ? "public" : "signed-in", {
        headers: { "Content-Type": request.headers.has("RSC") ? "text/x-component" : "text/html" },
      });
    },
  });
  const html = await harness.openCache("vsu-smartmap-html-v18");
  const rsc = await harness.openCache("vsu-smartmap-rsc-v18");
  const origin = "https://smartmap.test";
  const detail = "/boarding-houses/green-gate";
  const paths = ["/schedule", "/boarding-houses", detail, "/owner", "/admin", "/unknown"];
  for (const path of paths) {
    for (const request of [
      makeFakeRequest(origin + path, { mode: "navigate" }),
      makeFakeRequest(origin + path + "?_rsc=first", { headers: new Headers({ RSC: "1" }) }),
    ]) {
      const { response } = await harness.dispatchFetch(request);
      assert.equal(await response!.text(), "signed-in");
    }
  }
  await harness.dispatchFetch(makeFakeRequest(origin + "/schedule?code=secret&_rsc=one"));
  for (const cache of [html, rsc]) {
    assert.deepEqual([...cache.entries.keys()], [origin + "/schedule", origin + "/boarding-houses"]);
    for (const entry of cache.entries.values()) assert.doesNotMatch(await entry.clone().text(), /signed-in/);
  }
  online = false;
  for (const path of paths) {
    const expected = path === "/schedule" || path === "/boarding-houses" ? 200 : 503;
    for (const request of [
      makeFakeRequest(origin + path, { mode: "navigate" }),
      makeFakeRequest(origin + path + "?_rsc=second"),
    ]) {
      const { response } = await harness.dispatchFetch(request);
      assert.equal(response?.status, expected, path);
      assert.doesNotMatch(await response!.text(), /signed-in/);
    }
  }
  await assert.rejects(harness.dispatchFetch(makeFakeRequest(origin + "/schedule", {
    headers: new Headers({ RSC: "1", Authorization: "Bearer synthetic" }),
  })), /offline/);
});

test("cross-origin non-tile GETs pass through unintercepted and offline same-origin misses never return 204", async () => {
  const harness = createSwHarness({
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });

  // External OSRM routing API, Turnstile, and Supabase storage must NOT be intercepted
  for (const externalUrl of [
    "https://router.project-osrm.org/route/v1/foot/124.79,10.74;124.80,10.75",
    "https://challenges.cloudflare.com/turnstile/v0/api.js",
    "https://project.supabase.co/storage/v1/object/public/facilities/photo.jpg",
  ]) {
    const result = await harness.dispatchFetch(makeFakeRequest(externalUrl));
    assert.equal(
      result.intercepted,
      false,
      `Expected ${externalUrl} not to be intercepted by SW`,
    );
  }

  // Same-origin non-JS static misses return 503 with accurate or omitted Content-Type (never JS, never 204)
  const cssMiss = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/_next/static/css/app.css", {
      destination: "style",
    }),
  );
  assert.equal(cssMiss.response?.status, 503);
  assert.equal(
    cssMiss.response?.headers.get("Content-Type"),
    "text/css; charset=utf-8",
  );

  const fontMiss = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/_next/static/media/font.woff2", {
      destination: "font",
    }),
  );
  assert.equal(fontMiss.response?.status, 503);
  assert.notEqual(
    fontMiss.response?.headers.get("Content-Type"),
    "application/javascript; charset=utf-8",
  );

  const otherSameOriginMiss = await harness.dispatchFetch(
    makeFakeRequest("https://smartmap.test/og-image.png"),
  );
  assert.equal(otherSameOriginMiss.response?.status, 503);
  assert.notEqual(otherSameOriginMiss.response?.status, 204);
});

test("OpenFreeMap styles and /planet TileJSON use stale-while-revalidate while tiles and sprites stay cache-first", async () => {
  let styleVersion = 1;
  let spriteFetchCount = 0;
  let tileFetchCount = 0;

  const harness = createSwHarness({
    fetchImpl: async (request) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/styles/") || url.pathname === "/planet") {
        return new Response(JSON.stringify({ version: styleVersion }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname.startsWith("/sprites/")) {
        spriteFetchCount += 1;
        return new Response(`sprite-${spriteFetchCount}`, { status: 200 });
      }
      tileFetchCount += 1;
      return new Response(`tile-${tileFetchCount}`, { status: 200 });
    },
  });

  const styleUrl = "https://tiles.openfreemap.org/styles/liberty";
  const tileJsonUrl = "https://tiles.openfreemap.org/planet";
  const spriteUrl = "https://tiles.openfreemap.org/sprites/ofm/ofm.png";
  const tileUrl = "https://tiles.openfreemap.org/planet/20260816_080001_pt/14/0/1.pbf";

  // Initial fetch primes caches with v1
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(styleUrl))).response!.json()).version,
    1,
  );
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(tileJsonUrl))).response!.json()).version,
    1,
  );
  await harness.dispatchFetch(makeFakeRequest(spriteUrl));
  await harness.dispatchFetch(makeFakeRequest(tileUrl));

  // Server rotates style & TileJSON to v2
  styleVersion = 2;

  // Second request returns cached v1 immediately AND revalidates in background to v2
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(styleUrl))).response!.json()).version,
    1,
  );
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(tileJsonUrl))).response!.json()).version,
    1,
  );

  // Third request serves refreshed v2 from cache!
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(styleUrl))).response!.json()).version,
    2,
  );
  assert.equal(
    (await (await harness.dispatchFetch(makeFakeRequest(tileJsonUrl))).response!.json()).version,
    2,
  );

  // Sprites and versioned tiles remain strictly cache-first (no background re-fetch)
  await harness.dispatchFetch(makeFakeRequest(spriteUrl));
  await harness.dispatchFetch(makeFakeRequest(tileUrl));
  assert.equal(spriteFetchCount, 1);
  assert.equal(tileFetchCount, 1);
});

test("install gates skipWaiting behind SKIP_WAITING message, tolerates secondary route failures, and activate awaits clients.claim()", async () => {
  const harness = createSwHarness({
    fetchImpl: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/directory" || url.pathname === "/schedule") {
        return new Response("Transient SSR failure", { status: 500 });
      }
      if (url.pathname === "/manifest.json" || url.pathname.startsWith("/icons/")) {
        return new Response("asset", { status: 200 });
      }
      return new Response("<html><head></head><body>OK</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  });

  // Install succeeds despite secondary SSR failures (/directory, /schedule)
  let installPromise: Promise<unknown> | undefined;
  harness.listeners.get("install")?.({
    waitUntil: (promise: Promise<unknown>) => {
      installPromise = promise;
    },
  });
  assert.ok(installPromise);
  await installPromise;

  // Must NOT call skipWaiting unconditionally in install
  assert.equal(harness.getSkipWaitingCalls(), 0);
  assert.ok(harness.warnings.length >= 2);

  // Unrelated messages do not trigger skipWaiting
  harness.listeners.get("message")?.({ data: { type: "OTHER" } });
  assert.equal(harness.getSkipWaitingCalls(), 0);

  // Explicit SKIP_WAITING triggers skipWaiting
  harness.listeners.get("message")?.({ data: { type: "SKIP_WAITING" } });
  assert.equal(harness.getSkipWaitingCalls(), 1);

  // Activate awaits clients.claim() inside waitUntil
  let activatePromise: Promise<unknown> | undefined;
  harness.listeners.get("activate")?.({
    waitUntil: (promise: Promise<unknown>) => {
      activatePromise = promise;
    },
  });
  assert.ok(activatePromise);
  assert.equal(harness.isClaimResolved(), false);
  await activatePromise;
  assert.equal(harness.getClaimCalls(), 1);
  assert.equal(harness.isClaimResolved(), true);
});

test("manifest separates any and maskable icons, removes orientation lock, and defines valid shortcuts", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8")) as {
    orientation?: string;
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts: Array<{ name: string; url: string; icons?: Array<{ src: string }> }>;
  };

  assert.equal(manifest.orientation, undefined, "orientation lock should be removed");
  assert.ok(manifest.icons.length >= 4);

  const purposes = new Set<string>();
  for (const icon of manifest.icons) {
    assert.notEqual(
      icon.purpose,
      "any maskable",
      "must separate any and maskable icon entries",
    );
    assert.ok(icon.purpose === "any" || icon.purpose === "maskable");
    purposes.add(icon.purpose);

    const filePath = path.join("public", icon.src.split("?")[0]);
    assert.ok(existsSync(filePath), `Icon file must exist on disk: ${filePath}`);
    if (filePath.endsWith(".png")) {
      const bytes = readFileSync(filePath);
      const width = bytes.readUInt32BE(16);
      const height = bytes.readUInt32BE(20);
      assert.equal(
        icon.sizes,
        `${width}x${height}`,
        `Manifest sizes for ${icon.src} must match actual PNG pixel dimensions (${width}x${height})`,
      );
    }
  }
  assert.deepEqual([...purposes].sort(), ["any", "maskable"]);

  const shortcutUrls = manifest.shortcuts.map((shortcut) => shortcut.url);
  assert.deepEqual(shortcutUrls, [
    "/schedule",
    "/directory",
    "/boarding-houses",
    "/chat",
  ]);
});
