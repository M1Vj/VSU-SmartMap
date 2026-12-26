const CACHE_NAME = 'vsu-smartmap-v18';
const HTML_CACHE_NAME = 'vsu-smartmap-html-v18';
const RSC_CACHE_NAME = 'vsu-smartmap-rsc-v18';
const PREVIOUS_TILE_CACHE_NAME = 'map-tiles-v1';
const TILE_CACHE_NAME = 'map-tiles-v2';
const MAP_ASSET_CACHE_NAME = 'map-assets-v1';
const VISCA_BUNDLE_PATH = '/visca-play/game.js';
const VISCA_BUNDLE_SHA256 = 'd639b107506b977f36a94000ae6da8bf35b0efb7c034142dce8f710eb7f492f6';
const VISCA_BUNDLE_CACHE_NAME = `vsu-smartmap-visca-${VISCA_BUNDLE_SHA256}`;
const VISCA_BUNDLE_CACHE_NAME_PATTERN = /^vsu-smartmap-visca-([0-9a-f]{64})$/;
const MAX_LEGACY_VISCA_BUNDLE_CACHE_CHECKS = 4;
const VISCA_BUNDLE_CACHE_STATUS_REQUEST_TYPE = 'INSPECT_VISCA_BUNDLE_CACHE';
const VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE = 'VISCA_BUNDLE_CACHE_STATUS';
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

const PUBLIC_SHELLS = new Set([
  '/',
  '/directory',
  '/boarding-houses',
  '/chat',
  '/events',
  '/info',
  '/schedule',
  '/offline',
]);

const PUBLIC_QUERY_KEYS = new Set([
  '_rsc', 'q', 'category', 'timeframe', 'facility', 'room', 'navigate',
  'boarding', 'boardingHouse', 'guide',
]);

const STATIC_FILES = [
  '/manifest.json',
  '/icons/icon-192x192.png?v=20260709',
  '/icons/icon-512x512.png?v=20260709',
];

const STATIC_ASSETS = [...PUBLIC_SHELLS, ...STATIC_FILES];

// Older workers cached credentialed responses, even on public routes.
const ANONYMOUS_SHELL_HEADER = 'X-SmartMap-Anonymous-Shell';
const OFFLINE_CACHE_META_TAG = '<meta name="vsu-offline-cache" content="1">';

function hasContentType(response, expectedMime) {
  if (!response || !response.headers) return false;
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
  return contentType.split(';', 1)[0].trim() === expectedMime;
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

// Available even when every Next document is private or no-store. No scripts,
// cached data or request values are needed to retry the original URL.
function offlineRetryPage() {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page unavailable offline · Campus SmartMap</title>
<style>
body{margin:0;background:#f1f6f2;color:#18332b;font:1rem/1.55 system-ui,sans-serif}
main{max-width:27rem;margin:10vh auto;padding:1.5rem}
strong{color:#166534}
h1{font-size:1.75rem;line-height:1.2;margin:.75rem 0}
a{display:inline-block;padding:.75rem 0;margin-right:1rem;color:#155c35;font-weight:600}
a:focus-visible{outline:3px solid #1d4ed8;outline-offset:4px}
a[href=""]{background:#166534;color:white;text-decoration:none;padding:.75rem 1.5rem;border-radius:2rem}
nav{margin-top:2rem;border-top:1px solid #bbcec2;padding-top:1rem}
</style>
</head>
<body><main id="main-content">
<strong>Campus SmartMap</strong>
<h1>This page isn’t available offline</h1>
<p>Check your connection, then try again. If your map or schedule is open in another tab, keep it open.</p>
<a href="">Try again</a>
<nav aria-label="Other pages">More pages to try after reconnecting<br>
<a href="/">Campus map</a><a href="/schedule">My schedule</a>
</nav>
</main></body></html>`;
  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'sha256-AUzGwIAJpFHImh8jGGaMbcZF6YNLKjSzfFwnTn5LYYc='",
    },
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
  if (!isPublicStaticAsset(response)) return response;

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

function isPublicShell(url) {
  return url.origin === self.location.origin && PUBLIC_SHELLS.has(url.pathname);
}

function isPublicResponse(response) {
  return response?.status === 200 && !response.redirected && !hasSensitiveCacheHeaders(response);
}

function isPublicStaticAsset(response) {
  return isPublicResponse(response) && !isHtmlResponse(response) && !isRscResponse(response);
}

// FetchEvent hides Cookie, including HttpOnly sessions. Only store a fresh,
// credential-free representation, never a clone of a user's navigation.
function anonymousRequest(url, headers) {
  return new Request(url, { credentials: 'omit', cache: 'no-store', redirect: 'error', headers });
}

function isAnonymousShell(response, matchesType) {
  return isPublicResponse(response) && matchesType(response) &&
    response.headers.get(ANONYMOUS_SHELL_HEADER) === '1';
}

function isNextRscRequest(url, request) {
  const accept = request.headers.get('Accept') || '';
  if (!isSameOriginGet(url, request)) return false;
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

// Chromium limits concurrent install fetches until their bodies are released.
function discardPrecacheResponse(response) {
  if (response.body) void response.body.cancel().catch(() => undefined);
}

async function cacheOptionalStaticAsset(assetUrl, cache) {
  const request = anonymousRequest(assetUrl);
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/_next/static/')) return;
  const cached = await matchForPrecache(cache, request);
  if (isPublicStaticAsset(cached)) return;

  const response = await fetchForPrecache(request);
  if (!isPublicStaticAsset(response)) {
    discardPrecacheResponse(response);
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
  if (request.credentials !== 'omit' || !isPublicShell(new URL(request.url)) ||
      !isPublicResponse(response) || !isHtmlResponse(response)) {
    discardPrecacheResponse(response);
    return;
  }
  const htmlCache = htmlCacheArg || await caches.open(HTML_CACHE_NAME);
  const staticCache = staticCacheArg || await caches.open(CACHE_NAME);

  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');
  headers.set('X-SmartMap-Offline-Cache', '1');
  headers.set(ANONYMOUS_SHELL_HEADER, '1');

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

async function matchCachedHtml(path) {
  return matchAnonymousShell(HTML_CACHE_NAME, path, isHtmlResponse);
}

async function matchAnonymousShell(name, key, matchesType) {
  try {
    const cache = await caches.open(name);
    const cached = await cache.match(key);
    if (isAnonymousShell(cached, matchesType)) return cached;
  } catch {
    // Treat unavailable Cache Storage as an offline miss.
  }
  return undefined;
}

async function precacheStaticAsset(asset, htmlCache, staticCache, optionalAssetTasks) {
  const request = anonymousRequest(asset);
  const response = await fetchForPrecache(request);

  if (!response.ok) {
    discardPrecacheResponse(response);
    throw new Error(`Failed to precache ${asset}: ${response.status}`);
  }

  if (PUBLIC_SHELLS.has(asset)) {
    await cachePageResponse(request, response, htmlCache, staticCache, optionalAssetTasks);
  } else if (isPublicStaticAsset(response)) {
    await putForPrecache(staticCache, request, response);
  } else {
    discardPrecacheResponse(response);
  }
}

async function warmRsc(cacheKey) {
  // A standalone Flight request has no router state or prefetch headers.
  // Next validates the corresponding empty _rsc value.
  const url = new URL(cacheKey.url);
  url.searchParams.set('_rsc', '');
  const response = await fetchForPrecache(anonymousRequest(url, { RSC: '1' }));
  if (!isPublicResponse(response) || !isRscResponse(response)) {
    discardPrecacheResponse(response);
    return;
  }
  const headers = new Headers(response.headers);
  headers.set(ANONYMOUS_SHELL_HEADER, '1');
  headers.delete('Content-Encoding');
  headers.delete('Content-Length');
  const cache = await caches.open(RSC_CACHE_NAME);
  await putForPrecache(cache, cacheKey, new Response(response.body, { headers }));
  await trimCache(cache, RSC_CACHE_MAX_ENTRIES);
}

const JAVASCRIPT_MIME_TYPES = new Set([
  'application/javascript',
  'text/javascript',
  'application/ecmascript',
  'text/ecmascript',
  'application/x-javascript',
  'text/x-javascript',
]);

function isJavaScriptResponse(response) {
  if (!response || !response.headers) return false;
  const contentType = (response.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
  return JAVASCRIPT_MIME_TYPES.has(contentType);
}

function hasSensitiveCacheHeaders(response) {
  if (!response || !response.headers) return true;
  if (response.headers.has('Set-Cookie')) return true;
  const cacheControl = response.headers.get('Cache-Control') || '';
  if (/\b(?:no-store|private)\b/i.test(cacheControl)) return true;
  const vary = response.headers.get('Vary') || '';
  if (/\b(?:cookie|authorization)\b/i.test(vary) || vary.trim() === '*') return true;
  return false;
}

function hasValidViscaBundleHeaders(response) {
  if (!response || response.status !== 200) return false;
  if (response.redirected) return false;
  if (response.type === 'opaque' || response.type === 'opaqueredirect' || response.type === 'error') {
    return false;
  }
  if (!isJavaScriptResponse(response)) return false;
  if (hasSensitiveCacheHeaders(response)) return false;
  return true;
}

function isViscaBundleRequest(url, request) {
  if (!isSameOriginGet(url, request)) return false;
  if (url.pathname !== VISCA_BUNDLE_PATH || url.search !== '') return false;
  if (request.mode === 'navigate') return false;
  const destination = request.destination || '';
  if (destination && destination !== 'script' && destination !== 'worker') return false;
  return true;
}

function getCanonicalViscaBundleCacheKey() {
  return new Request(new URL(VISCA_BUNDLE_PATH, self.location.origin).toString(), {
    method: 'GET',
  });
}

function createOfflineViscaBundleResponse() {
  return new Response(
    'throw new Error("VSU SmartMap cannot load the 3D map bundle while offline.");',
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

function isExecutableJsBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  let index = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    index = 3;
  }
  while (
    index < bytes.length &&
    (bytes[index] === 0x20 || bytes[index] === 0x09 || bytes[index] === 0x0a || bytes[index] === 0x0d)
  ) {
    index += 1;
  }
  if (index >= bytes.length) return false;
  // Reject HTML/XML error or fallback payloads masquerading with a JS Content-Type.
  if (bytes[index] === 0x3c) return false;
  return true;
}

async function computeSha256Hex(buffer) {
  if (typeof crypto === 'undefined' || !crypto.subtle || typeof crypto.subtle.digest !== 'function') {
    return null;
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let index = 0; index < bytes.length; index += 1) {
    hex += bytes[index].toString(16).padStart(2, '0');
  }
  return hex;
}

async function validateViscaBundleResponse(response, options = {}) {
  if (!hasValidViscaBundleHeaders(response)) {
    return { cacheable: false, reason: 'invalid-headers' };
  }
  const readBuffer = () => response.arrayBuffer();
  const buffer = options.bounded
    ? await runBoundedPrecacheOperation(`read ${VISCA_BUNDLE_PATH} response body`, readBuffer)
    : await readBuffer();
  if (!isExecutableJsBuffer(buffer)) {
    return { cacheable: false, reason: 'non-js-body' };
  }
  const expectedDigest = options.expectedDigest || VISCA_BUNDLE_SHA256;
  const digest = await computeSha256Hex(buffer);
  if (!digest || digest !== expectedDigest) {
    return { cacheable: false, reason: 'digest-mismatch' };
  }
  return { cacheable: true, reason: 'ok' };
}

async function precacheViscaBundle() {
  const viscaCache = await runBoundedPrecacheOperation(
    `open ${VISCA_BUNDLE_CACHE_NAME}`,
    () => caches.open(VISCA_BUNDLE_CACHE_NAME)
  );
  const cacheKey = getCanonicalViscaBundleCacheKey();
  const cached = await runBoundedPrecacheOperation(
    `read ${cacheKey.url} from the precache`,
    () => viscaCache.match(cacheKey, { ignoreVary: true })
  );
  if (cached) {
    const cachedValidation = await validateViscaBundleResponse(cached.clone(), { bounded: true });
    if (cachedValidation.cacheable) {
      return;
    }
    if (typeof viscaCache.delete === 'function') {
      await viscaCache.delete(cacheKey).catch(() => undefined);
    }
  }

  const networkRequest = new Request(cacheKey.url, {
    method: 'GET',
    cache: 'no-cache',
  });
  const response = await fetchForPrecache(networkRequest);
  const validation = await validateViscaBundleResponse(response.clone(), { bounded: true });
  if (!validation.cacheable) {
    throw new Error(`Rejected ${VISCA_BUNDLE_PATH} precache response (${validation.reason})`);
  }
  await putForPrecache(viscaCache, cacheKey, response);
}

async function hasVerifiedLegacyViscaBundle() {
  const cacheNames = await runBoundedPrecacheOperation(
    'list caches for previous 3D map bundle',
    () => caches.keys()
  );
  if (!Array.isArray(cacheNames)) return false;

  const legacyCaches = cacheNames
    .filter((name) => name !== VISCA_BUNDLE_CACHE_NAME)
    .map((name) => ({ name, match: VISCA_BUNDLE_CACHE_NAME_PATTERN.exec(name) }))
    .filter(({ match }) => match)
    .slice(0, MAX_LEGACY_VISCA_BUNDLE_CACHE_CHECKS);
  const cacheKey = getCanonicalViscaBundleCacheKey();

  for (const { name, match } of legacyCaches) {
    const legacyCache = await runBoundedPrecacheOperation(
      `open ${name} for upgrade check`,
      () => caches.open(name)
    );
    const cached = await runBoundedPrecacheOperation(
      `read ${cacheKey.url} from ${name}`,
      () => legacyCache.match(cacheKey, { ignoreVary: true })
    );
    if (!cached) continue;
    const validation = await validateViscaBundleResponse(cached, {
      bounded: true,
      expectedDigest: match[1],
    });
    if (validation.cacheable) return true;
  }
  return false;
}

async function shouldPreservePreviousViscaBundle() {
  if (!self.registration || !self.registration.active) return false;
  try {
    return await hasVerifiedLegacyViscaBundle();
  } catch (error) {
    console.warn('[service-worker] Previous 3D map bundle check failed.', error);
    return false;
  }
}

async function handleViscaBundleRequest(request, url) {
  if (request.headers && (request.headers.has('Authorization') || request.headers.has('Range'))) {
    return fetch(request);
  }

  const cacheKey = getCanonicalViscaBundleCacheKey();
  let viscaCache = null;

  try {
    viscaCache = await caches.open(VISCA_BUNDLE_CACHE_NAME);
    const cachedResponse = await viscaCache.match(cacheKey, { ignoreVary: true });
    if (cachedResponse) {
      const cachedValidation = await validateViscaBundleResponse(cachedResponse.clone());
      if (cachedValidation.cacheable) {
        return cachedResponse;
      }
      if (typeof viscaCache.delete === 'function') {
        await viscaCache.delete(cacheKey).catch(() => undefined);
      }
    }
  } catch {
    viscaCache = null;
  }

  let networkResponse;
  try {
    const networkRequest = new Request(url.toString(), {
      method: 'GET',
      cache: 'no-cache',
    });
    networkResponse = await fetch(networkRequest);
  } catch {
    return createOfflineViscaBundleResponse();
  }

  if (viscaCache && hasValidViscaBundleHeaders(networkResponse)) {
    try {
      const validation = await validateViscaBundleResponse(networkResponse.clone());
      if (validation.cacheable) {
        await viscaCache.put(cacheKey, networkResponse.clone());
      } else if (validation.reason === 'digest-mismatch') {
        console.warn('[service-worker] Skipping 3D map bundle cache write due to digest mismatch.');
      }
    } catch {
      // Cache verification/write failures must not discard a live network response.
    }
  }

  return networkResponse;
}

async function inspectViscaBundleCacheStatus() {
  if (IS_LOCAL_DEVELOPMENT) {
    return {
      type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
      ok: true,
      hasCachedViscaBundle: false,
      viscaBundleCacheEntries: 0,
      reason: 'local-development',
    };
  }

  try {
    const cacheNames = await runBoundedPrecacheOperation(
      'list caches for 3D map bundle inspection',
      () => caches.keys()
    );
    if (!Array.isArray(cacheNames) || !cacheNames.includes(VISCA_BUNDLE_CACHE_NAME)) {
      return {
        type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
        ok: true,
        hasCachedViscaBundle: false,
        viscaBundleCacheEntries: 0,
        reason: 'cache-missing',
      };
    }

    const viscaCache = await runBoundedPrecacheOperation(
      `open ${VISCA_BUNDLE_CACHE_NAME} for inspection`,
      () => caches.open(VISCA_BUNDLE_CACHE_NAME)
    );
    const cacheKey = getCanonicalViscaBundleCacheKey();
    const cachedResponse = await runBoundedPrecacheOperation(
      `read ${cacheKey.url} for inspection`,
      () => viscaCache.match(cacheKey, { ignoreVary: true })
    );
    if (!cachedResponse) {
      return {
        type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
        ok: true,
        hasCachedViscaBundle: false,
        viscaBundleCacheEntries: 0,
        reason: 'entry-missing',
      };
    }

    const responseToValidate = typeof cachedResponse.clone === 'function'
      ? cachedResponse.clone()
      : cachedResponse;
    const validation = await validateViscaBundleResponse(responseToValidate, { bounded: true });
    if (!validation.cacheable) {
      return {
        type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
        ok: true,
        hasCachedViscaBundle: false,
        viscaBundleCacheEntries: 0,
        reason: validation.reason,
      };
    }

    return {
      type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
      ok: true,
      hasCachedViscaBundle: true,
      viscaBundleCacheEntries: 1,
      reason: 'ok',
    };
  } catch {
    return {
      type: VISCA_BUNDLE_CACHE_STATUS_RESPONSE_TYPE,
      ok: false,
      hasCachedViscaBundle: false,
      viscaBundleCacheEntries: 0,
      reason: 'inspection-error',
    };
  }
}

async function precacheStaticAssets() {
  const viscaBundleTask = precacheViscaBundle().then(() => true, (error) => {
    console.warn(`[service-worker] Optional 3D map bundle skipped: ${VISCA_BUNDLE_PATH}`, error);
    return false;
  });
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
  const viscaBundleCached = await viscaBundleTask;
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

  if (!viscaBundleCached && await shouldPreservePreviousViscaBundle()) {
    throw new Error('Keeping the active worker because the new 3D map bundle could not be cached');
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(IS_LOCAL_DEVELOPMENT ? Promise.resolve() : precacheStaticAssets());
});

self.addEventListener('message', (event) => {
  if (!event || !event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data.type !== VISCA_BUNDLE_CACHE_STATUS_REQUEST_TYPE) {
    return;
  }
  if (event.origin && event.origin !== self.location.origin) {
    return;
  }
  const replyPort = event.ports && event.ports[0];
  if (!replyPort || typeof replyPort.postMessage !== 'function') {
    return;
  }

  const respond = inspectViscaBundleCacheStatus().then((status) => {
    try {
      replyPort.postMessage(status);
    } catch {
      // Ignore closed or detached MessageChannel ports.
    } finally {
      try {
        if (typeof replyPort.close === 'function') {
          replyPort.close();
        }
      } catch {
        // Ignore port close failures.
      }
    }
  });
  if (typeof event.waitUntil === 'function') {
    event.waitUntil(respond);
  }
});

// Retire unmarked v18 pages without disturbing the static or map caches.
// Reads also validate every hit in case an older worker finishes a late write.
async function retireLegacyPages(name, matchesType) {
  const cache = await caches.open(name);
  for (const key of await cache.keys()) {
    const url = new URL(key.url);
    if (url.origin !== self.location.origin) continue;
    if (!isPublicShell(url) || !isAnonymousShell(await cache.match(key), matchesType)) {
      await cache.delete(key);
    }
  }
}

function isManagedCache(name) {
  return /^vsu-smartmap-(?:(?:html|rsc)-)?v\d+$/.test(name) ||
    VISCA_BUNDLE_CACHE_NAME_PATTERN.test(name) || name === PREVIOUS_TILE_CACHE_NAME ||
    name === TILE_CACHE_NAME || name === MAP_ASSET_CACHE_NAME || name === 'api-cache-v2';
}

self.addEventListener('activate', (event) => {
  const keepCaches = [
    CACHE_NAME,
    HTML_CACHE_NAME,
    RSC_CACHE_NAME,
    TILE_CACHE_NAME,
    MAP_ASSET_CACHE_NAME,
    VISCA_BUNDLE_CACHE_NAME,
  ];
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      const managed = cacheNames.filter(isManagedCache);
      if (!IS_LOCAL_DEVELOPMENT) {
        return Promise.all([
          migratePreviousTileCache(cacheNames),
          cacheNames.includes(HTML_CACHE_NAME) && retireLegacyPages(HTML_CACHE_NAME, isHtmlResponse),
          cacheNames.includes(RSC_CACHE_NAME) && retireLegacyPages(RSC_CACHE_NAME, isRscResponse),
        ]).then(() => Promise.all(
          managed.filter((name) => !keepCaches.includes(name)).map((name) => caches.delete(name))
        )).then(() => self.clients.claim());
      }

      return Promise.all([
        ...managed.map((name) => caches.delete(name)),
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

  // Dedicated hash-keyed cache-first offline support for the 3D campus bundle (main + Worker).
  if (isViscaBundleRequest(url, request)) {
    event.respondWith(handleViscaBundleRequest(request, url));
    return;
  }

  if (isSameOriginGet(url, request) && (
    request.headers.has('Authorization') || request.headers.has('Cookie') ||
    request.cache === 'no-store' || /\bno-store\b/i.test(request.headers.get('Cache-Control') || '')
  )) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Cache-first for Next.js static assets (versioned/immutable)
  if (isSameOriginGet(url, request) && url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) =>
          isPublicStaticAsset(cached) ? cached : fetchAndCacheStaticAsset(request, cache).catch(() => {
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

  // Bypass the browser HTTP cache too. A mislabelled signed-in response
  // there can otherwise satisfy fetch() after logout, even when offline.
  // Network-first for Next.js Flight. Only _rsc is disposable. Never match
  // another query's data, or keep callback parameters in Cache Storage.
  if (isNextRscRequest(url, request)) {
    const cacheKey = getCanonicalRscCacheKey(url);
    const cacheable = isPublicShell(url) &&
      [...url.searchParams.keys()].every((key) => PUBLIC_QUERY_KEYS.has(key));
    event.respondWith(
      fetch(request, { cache: 'no-store' }).then((response) => {
        if (cacheable && isPublicResponse(response) && isRscResponse(response)) {
          event.waitUntil(warmRsc(cacheKey).catch(() => undefined));
        }
        return response;
      }).catch(async () => {
        const cached = cacheable && await matchAnonymousShell(RSC_CACHE_NAME, cacheKey, isRscResponse);
        return cached || createOfflineUnavailableResponse();
      })
    );
    return;
  }

  if (request.mode === 'navigate') {
    // Client-side filters can use the bare shell. Events are filtered on the server.
    const cacheable = isPublicShell(url) && !(url.pathname === '/events' && url.search);
    event.respondWith(
      fetch(request, { cache: 'no-store' }).then((response) => {
        if (cacheable && isPublicResponse(response) && isHtmlResponse(response)) {
          event.waitUntil(precacheStaticAsset(url.pathname).catch(() => undefined));
        }
        return response;
      }).catch(async () => {
        const page = cacheable && await matchCachedHtml(url.pathname);
        return page || await matchCachedHtml('/offline') || offlineRetryPage();
      })
    );
    return;
  }

  // Only the manifest and versioned icons are precached outside /_next/static.
  // A plain fetch of a page must not find a legacy entry in the static cache.
  if (!STATIC_FILES.includes(url.pathname + url.search)) {
    const options = request.destination === '' ? { cache: 'no-store' } : undefined;
    event.respondWith(fetch(request, options).catch(() => createOfflineUnavailableResponse()));
    return;
  }
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cachedResponse) => {
        if (isPublicStaticAsset(cachedResponse)) {
          return cachedResponse;
        }
        return fetch(request).catch(() => createOfflineUnavailableResponse());
      })
    )
  );
});
