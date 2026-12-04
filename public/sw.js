const CACHE_NAME = 'vsu-smartmap-v18';
const HTML_CACHE_NAME = 'vsu-smartmap-html-v18';
const RSC_CACHE_NAME = 'vsu-smartmap-rsc-v18';
const PREVIOUS_TILE_CACHE_NAME = 'map-tiles-v1';
const TILE_CACHE_NAME = 'map-tiles-v2';
const MAP_ASSET_CACHE_NAME = 'map-assets-v1';
const TILE_CACHE_MAX_ENTRIES = 400;
const MAP_ASSET_CACHE_MAX_ENTRIES = 128;
const RSC_CACHE_MAX_ENTRIES = 40;
const PRECACHE_OPERATION_TIMEOUT_MS = 10000;
const ENABLE_LOCAL_OFFLINE_PREVIEW = new URL(self.location.href).searchParams.get('offline') === '1';
const IS_LOCAL_DEVELOPMENT = ['localhost', '127.0.0.1', '0.0.0.0'].includes(self.location.hostname) &&
  !ENABLE_LOCAL_OFFLINE_PREVIEW;

const REQUIRED_STATIC_ASSETS = new Set([
  '/',
  '/offline',
  '/manifest.json',
  '/icons/icon-192x192.png?v=20260709',
  '/icons/icon-512x512.png?v=20260709',
]);

const STATIC_ASSETS = [
  '/',
  '/directory',
  '/boarding-houses',
  '/chat',
  '/events',
  '/info',
  '/schedule',
  '/offline',
  '/manifest.json',
  '/icons/icon-192x192.png?v=20260709',
  '/icons/icon-512x512.png?v=20260709',
];

const OFFLINE_CACHE_META_TAG = '<meta name="vsu-offline-cache" content="1">';

function hasContentType(response, expectedMime) {
  if (!response || !response.headers) return false;
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  return contentType.includes(expectedMime);
}

function isHtmlResponse(response) {
  return hasContentType(response, 'text/html');
}

function isRscResponse(response) {
  return hasContentType(response, 'text/x-component');
}

function createOfflineUnavailableResponse(contentType) {
  const headers = { 'Cache-Control': 'no-store' };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  return new Response('', {
    status: 503,
    statusText: 'Service Unavailable',
    headers,
  });
}

function isMapTileRequest(url) {
  if (url.hostname === 'server.arcgisonline.com') {
    return /\/MapServer\/tile\/\d+\/\d+\/\d+(?:\.[a-z0-9]+)?$/i.test(url.pathname);
  }
  if (url.hostname === 'tiles.openfreemap.org') {
    return /(?:^|\/)\d+\/\d+\/\d+(?:\.(?:pbf|mvt|png|jpg|webp))?$/i.test(url.pathname);
  }
  if (url.hostname === 'basemaps.cartocdn.com' || url.hostname.endsWith('.basemaps.cartocdn.com')) {
    return /^\/(?:light_all|dark_all|voyager|rastertiles)\/\d+\/\d+\/\d+(?:@[a-z0-9]+)?(?:\.[a-z0-9]+)?$/i.test(url.pathname);
  }
  return false;
}

function isMapAssetRequest(url) {
  return url.hostname === 'tiles.openfreemap.org' &&
    /^\/(?:styles\/[^/]+|planet(?:\/|$)|sprites\/|fonts\/)/i.test(url.pathname);
}

function isStaleWhileRevalidateMapAsset(url) {
  return url.hostname === 'tiles.openfreemap.org' &&
    /^\/(?:styles\/[^/]+|planet(?:\/|$))/i.test(url.pathname);
}

function isUsableTileResponse(response) {
  // Opaque image responses may render online, but their status/body cannot be verified for caching.
  return Boolean(
    response &&
    response.status !== 204 &&
    response.ok
  );
}

function isServableTileResponse(response) {
  return Boolean(
    response &&
    response.status !== 204 &&
    (response.ok || response.type === 'opaque')
  );
}

// Cache API keys are ordered by insertion time, so trimming evicts the oldest
// stored entries (first-stored order, not a strict least-recently-used policy).
async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;

  await Promise.all(
    keys
      .slice(0, keys.length - maxEntries)
      .map((request) => cache.delete(request))
  );
}

async function trimTileCache(cache) {
  return trimCache(cache, TILE_CACHE_MAX_ENTRIES);
}

async function cacheMapAssetRequest(
  request,
  cacheName,
  maxEntries,
  scheduleCacheWrite,
  options = {}
) {
  const { staleWhileRevalidate = false } = options;
  const cache = await caches.open(cacheName);
  const cachedResponse = await cache.match(request);

  const fetchAndUpdate = async () => {
    const networkResponse = await fetch(request);
    if (!isServableTileResponse(networkResponse)) return Response.error();

    if (isUsableTileResponse(networkResponse)) {
      scheduleCacheWrite(
        cache
          .put(request, networkResponse.clone())
          .then(() => trimCache(cache, maxEntries))
      );
    }
    return networkResponse;
  };

  if (cachedResponse && isUsableTileResponse(cachedResponse)) {
    if (staleWhileRevalidate) {
      scheduleCacheWrite(fetchAndUpdate().catch(() => undefined));
    }
    return cachedResponse;
  }

  if (cachedResponse) await cache.delete(request);

  try {
    return await fetchAndUpdate();
  } catch {
    return Response.error();
  }
}

async function fetchAndCacheStaticAsset(request, cache) {
  const response = await fetch(request);
  if (!response.ok) return response;

  try {
    await cache.put(request, response.clone());
  } catch {
    // Cache writes are an optimization; keep the online response usable.
  }
  return response;
}

async function migratePreviousTileCache(cacheNames) {
  if (!cacheNames.includes(PREVIOUS_TILE_CACHE_NAME)) return;

  const [previousCache, tileCache] = await Promise.all([
    caches.open(PREVIOUS_TILE_CACHE_NAME),
    caches.open(TILE_CACHE_NAME),
  ]);
  const requests = await previousCache.keys();

  await Promise.all(requests.map(async (request) => {
    let requestUrl;
    try {
      requestUrl = new URL(request.url);
    } catch {
      return;
    }
    if (!isMapTileRequest(requestUrl)) return;

    const response = await previousCache.match(request);
    if (!isUsableTileResponse(response)) return;

    const currentResponse = await tileCache.match(request);
    if (isUsableTileResponse(currentResponse)) return;

    await tileCache.put(request, response.clone());
  }));
  await trimTileCache(tileCache);
}

function isNetworkOnlyRequest(url, request) {
  if (request.method !== 'GET') return true;
  if (url.origin === self.location.origin) {
    return url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/');
  }
  const isSupabaseProjectHost = url.hostname !== 'supabase.co' &&
    url.hostname.endsWith('.supabase.co');
  if (isSupabaseProjectHost && url.pathname.startsWith('/auth/v1/')) return true;
  return url.pathname.includes('/rest/v1/') || url.pathname.includes('/rpc/');
}

function isSameOriginGet(url, request) {
  return url.origin === self.location.origin && request.method === 'GET';
}

function isAdminRoute(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/admin');
}

function isOwnerRoute(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/owner');
}

function isCacheablePage(url, request) {
  if (!isSameOriginGet(url, request)) return false;
  if (isAdminRoute(url)) return false;
  if (isOwnerRoute(url)) return false;
  if (url.pathname.startsWith('/api/')) return false;
  if (url.pathname.startsWith('/_next/')) return false;
  return request.mode === 'navigate';
}

function isNextRscRequest(url, request) {
  const accept = request.headers.get('Accept') || '';
  if (!isSameOriginGet(url, request)) return false;
  if (isAdminRoute(url)) return false;
  if (isOwnerRoute(url)) return false;
  return request.headers.get('RSC') === '1' ||
    url.searchParams.has('_rsc') ||
    accept.includes('text/x-component');
}

function getCanonicalRscCacheKey(url) {
  const canonicalUrl = new URL(url.toString());
  canonicalUrl.searchParams.delete('_rsc');
  return new Request(canonicalUrl.toString(), { method: 'GET' });
}

function getStaticAssetUrlsFromHtml(html) {
  const matches = html.match(/\/_next\/static\/[^"'\\<>\s)]+/g) || [];
  return [...new Set(matches)].map((assetPath) => new URL(assetPath, self.location.origin).toString());
}

function runBoundedPrecacheOperation(label, operation, onTimeout) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (onTimeout) onTimeout();
      reject(new Error(`Timed out while attempting to ${label}`));
    }, PRECACHE_OPERATION_TIMEOUT_MS);

    Promise.resolve()
      .then(operation)
      .then(resolve, reject)
      .finally(() => clearTimeout(timeout));
  });
}

function fetchForPrecache(request) {
  const controller = new AbortController();
  return runBoundedPrecacheOperation(
    `fetch ${request.url}`,
    () => fetch(request, { signal: controller.signal }),
    () => controller.abort()
  );
}

function matchForPrecache(cache, request) {
  return runBoundedPrecacheOperation(
    `read ${request.url} from the precache`,
    () => cache.match(request)
  );
}

function putForPrecache(cache, request, response) {
  return runBoundedPrecacheOperation(
    `write ${request.url} to the precache`,
    () => cache.put(request, response)
  );
}

async function cacheOptionalStaticAsset(assetUrl, cache) {
  const request = new Request(assetUrl);
  const cached = await matchForPrecache(cache, request);
  if (cached) return;

  const response = await fetchForPrecache(request);
  if (!response.ok) {
    throw new Error(`Failed to precache optional asset ${assetUrl}: ${response.status}`);
  }
  await putForPrecache(cache, request, response);
}

async function cacheStaticAssetsFromHtml(html, cache, optionalAssetTasks = new Map()) {
  const assetUrls = getStaticAssetUrlsFromHtml(html);

  await Promise.all(assetUrls.map((assetUrl) => {
    if (!optionalAssetTasks.has(assetUrl)) {
      const task = cacheOptionalStaticAsset(assetUrl, cache).catch((error) => {
        console.warn(`[service-worker] Optional precache asset skipped: ${assetUrl}`, error);
      });
      optionalAssetTasks.set(assetUrl, task);
    }
    return optionalAssetTasks.get(assetUrl);
  }));
}

async function cachePageResponse(
  request,
  response,
  htmlCacheArg,
  staticCacheArg,
  optionalAssetTasks
) {
  if (!response || !response.ok || !isHtmlResponse(response)) return;
  const htmlCache = htmlCacheArg || await caches.open(HTML_CACHE_NAME);
  const staticCache = staticCacheArg || await caches.open(CACHE_NAME);

  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');
  headers.set('X-SmartMap-Offline-Cache', '1');

  const html = await runBoundedPrecacheOperation(
    `read ${request.url} response body`,
    () => response.text()
  );
  const withOfflineMarker = html.includes('name="vsu-offline-cache"')
    ? html
    : html.includes('<head>')
      ? html.replace('<head>', `<head>${OFFLINE_CACHE_META_TAG}`)
      : `${OFFLINE_CACHE_META_TAG}${html}`;

  await putForPrecache(htmlCache, request, new Response(withOfflineMarker, {
    status: response.status,
    statusText: response.statusText,
    headers,
  }));
  await cacheStaticAssetsFromHtml(html, staticCache, optionalAssetTasks);
}

async function matchCachedHtml(requestOrUrl, options) {
  const htmlCache = await caches.open(HTML_CACHE_NAME);
  const cached = await htmlCache.match(requestOrUrl, options);
  if (cached && isHtmlResponse(cached)) {
    return cached;
  }
  return undefined;
}

async function precacheStaticAsset(asset, htmlCache, staticCache, optionalAssetTasks) {
  const request = new Request(asset);
  const response = await fetchForPrecache(request);

  if (!response.ok) {
    throw new Error(`Failed to precache ${asset}: ${response.status}`);
  }

  if (isHtmlResponse(response)) {
    await cachePageResponse(request, response, htmlCache, staticCache, optionalAssetTasks);
    return;
  }

  await putForPrecache(staticCache, request, response);
}

async function precacheStaticAssets() {
  const [staticCache, htmlCache] = await Promise.all([
    runBoundedPrecacheOperation(`open ${CACHE_NAME}`, () => caches.open(CACHE_NAME)),
    runBoundedPrecacheOperation(`open ${HTML_CACHE_NAME}`, () => caches.open(HTML_CACHE_NAME)),
  ]);
  const optionalAssetTasks = new Map();
  const results = await Promise.allSettled(
    STATIC_ASSETS.map((asset) =>
      precacheStaticAsset(asset, htmlCache, staticCache, optionalAssetTasks)
    )
  );
  const failures = results
    .map((result, index) => ({ result, asset: STATIC_ASSETS[index] }))
    .filter(({ result }) => result.status === 'rejected');

  const requiredFailures = failures.filter(({ asset }) => REQUIRED_STATIC_ASSETS.has(asset));
  const optionalFailures = failures.filter(({ asset }) => !REQUIRED_STATIC_ASSETS.has(asset));

  optionalFailures.forEach(({ result, asset }) => {
    console.warn(`[service-worker] Secondary precache route skipped: ${asset}`, result.reason);
  });

  if (requiredFailures.length > 0) {
    requiredFailures.forEach(({ result, asset }) => {
      console.error(`[service-worker] Required precache asset failed: ${asset}`, result.reason);
    });
    throw new Error(`Failed to precache ${requiredFailures.length} required static asset(s)`);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(IS_LOCAL_DEVELOPMENT ? Promise.resolve() : precacheStaticAssets());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  const keepCaches = [
    CACHE_NAME,
    HTML_CACHE_NAME,
    RSC_CACHE_NAME,
    TILE_CACHE_NAME,
    MAP_ASSET_CACHE_NAME,
  ];
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      const migration = IS_LOCAL_DEVELOPMENT
        ? Promise.resolve()
        : migratePreviousTileCache(cacheNames);
      const deleteCaches = migration.then(() => Promise.all(
        cacheNames
          .filter((name) => !keepCaches.includes(name))
          .map((name) => caches.delete(name))
      ));
      if (!IS_LOCAL_DEVELOPMENT) {
        return deleteCaches.then(() => self.clients.claim());
      }

      return Promise.all([
        deleteCaches,
        caches.keys().then((names) => Promise.all(names.map((name) => caches.delete(name)))),
        self.registration.unregister(),
      ]);
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // OSM Standard tiles use the browser's HTTP cache, not our offline caches.
  if (url.hostname === 'tile.openstreetmap.org') return;

  if (IS_LOCAL_DEVELOPMENT) {
    event.respondWith(fetch(request));
    return;
  }

  if (isNetworkOnlyRequest(url, request)) {
    event.respondWith(fetch(request));
    return;
  }

  // Cache-first for Next.js static assets (versioned/immutable)
  if (isSameOriginGet(url, request) && url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) =>
          cached || fetchAndCacheStaticAsset(request, cache).catch(() => {
            const isJsAsset = /\.(?:m?js|cjs)$/i.test(url.pathname) || request.destination === 'script';
            if (isJsAsset) {
              return new Response(
                'throw new Error("VSU SmartMap cannot load this uncached code while offline.");',
                {
                  status: 503,
                  statusText: 'Service Unavailable',
                  headers: {
                    'Content-Type': 'application/javascript; charset=utf-8',
                    'Cache-Control': 'no-store',
                  },
                }
              );
            }
            const isCssAsset = /\.css$/i.test(url.pathname) || request.destination === 'style';
            if (isCssAsset) {
              return createOfflineUnavailableResponse('text/css; charset=utf-8');
            }
            return createOfflineUnavailableResponse();
          })
        )
      )
    );
    return;
  }

  // Keep numeric vector/raster tiles separate from small OpenFreeMap essentials.
  if (isMapTileRequest(url)) {
    event.respondWith(
      cacheMapAssetRequest(
        request,
        TILE_CACHE_NAME,
        TILE_CACHE_MAX_ENTRIES,
        event.waitUntil.bind(event),
      ),
    );
    return;
  }

  if (isMapAssetRequest(url)) {
    event.respondWith(
      cacheMapAssetRequest(
        request,
        MAP_ASSET_CACHE_NAME,
        MAP_ASSET_CACHE_MAX_ENTRIES,
        event.waitUntil.bind(event),
        { staleWhileRevalidate: isStaleWhileRevalidateMapAsset(url) },
      ),
    );
    return;
  }

  // Let the browser handle uncached cross-origin non-tile GETs directly
  // (e.g., OSRM routing APIs, Turnstile, Supabase storage).
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-first for warmed Next.js RSC payloads used by client navigation.
  if (isNextRscRequest(url, request)) {
    event.respondWith(
      caches.open(RSC_CACHE_NAME).then(async (cache) => {
        const cacheKey = getCanonicalRscCacheKey(url);
        const cachedCandidate =
          await cache.match(cacheKey, { ignoreVary: true }) ||
          await cache.match(cacheKey, { ignoreSearch: true, ignoreVary: true });
        const cachedResponse = isRscResponse(cachedCandidate) ? cachedCandidate : undefined;

        try {
          const response = await fetch(request);
          if (response.ok && isRscResponse(response)) {
            try {
              await cache.put(cacheKey, response.clone());
              await trimCache(cache, RSC_CACHE_MAX_ENTRIES);
            } catch {
              // Storage quota or cache write failures must not discard a live RSC response.
            }
          }
          return response;
        } catch {
          if (cachedResponse) return cachedResponse;
          return createOfflineUnavailableResponse();
        }
      })
    );
    return;
  }

  // Network-first for navigation with offline fallback
  if (request.mode === 'navigate') {
    if (isAdminRoute(url) || isOwnerRoute(url)) {
      event.respondWith(
        fetch(request).catch(() => matchCachedHtml('/offline').then((offlinePage) => {
          if (offlinePage) return offlinePage;
          return new Response('This page is unavailable offline.', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          });
        }))
      );
      return;
    }

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheablePage(url, request) && response.ok && isHtmlResponse(response)) {
            event.waitUntil(cachePageResponse(request, response.clone()));
          }
          return response;
        })
        .catch(() => {
          return matchCachedHtml(request, { ignoreSearch: true }).then((cachedPage) => {
            if (cachedPage) return cachedPage;
            return matchCachedHtml('/offline').then((offlinePage) => {
              if (offlinePage) return offlinePage;
              return new Response('Offline', {
                status: 503,
                statusText: 'Service Unavailable',
                headers: {
                  'Content-Type': 'text/plain; charset=utf-8',
                  'Cache-Control': 'no-store',
                },
              });
            });
          });
        })
    );
    return;
  }

  // Cache-first with network fallback for other same-origin static assets
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(request).catch(() => createOfflineUnavailableResponse());
      })
    )
  );
});
