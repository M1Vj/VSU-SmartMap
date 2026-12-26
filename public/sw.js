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
<nav aria-label="Other pages">Open the offline guide<br>
<a href="/">Campus landmarks</a><a href="/schedule">Guest schedule</a>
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

// This function runs in the fallback document. Keep it self-contained so the
// installed worker and its guide change together, even without Cache Storage.
function startOfflineGuide() {
  const byId = (id) => document.getElementById(id);
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  window.addEventListener('online', () => { byId('retry').textContent = 'Reconnect'; });
  window.addEventListener('offline', () => { byId('retry').textContent = 'Try again'; });

  const schedule = location.pathname === '/schedule';
  byId(schedule ? 'schedule-link' : 'map-link').setAttribute('aria-current', 'page');
  if (schedule) {
    document.title = 'Guest schedule · Campus SmartMap';
    byId('schedule').hidden = false;
    const toggle = byId('toggle');
    const classes = byId('classes');
    const status = byId('status');
    let generation = 0;
    function hide() {
      generation++;
      classes.replaceChildren();
      status.textContent = '';
      toggle.textContent = 'Show guest classes';
      toggle.setAttribute('aria-expanded', 'false');
    }
    window.addEventListener('pagehide', hide);
    toggle.onclick = async () => {
      if (toggle.getAttribute('aria-expanded') === 'true') return hide();
      const attempt = ++generation;
      toggle.textContent = 'Hide classes';
      toggle.setAttribute('aria-expanded', 'true');
      status.textContent = 'Checking this browser…';
      try {
        const rows = await guestRows();
        if (attempt !== generation) return;
        const week = guestWeek(rows);
        status.textContent = week.length ? 'Weekly timetable · Local copy' :
          'No guest classes found. Reconnect to add classes or open an account schedule.';
        for (const { day, startMinute, endMinute, code, title, locationLabel } of week) {
          const item = document.createElement('li');
          item.append(text('strong', day + ' · ' + time(startMinute) + ' – ' + time(endMinute)),
            text('div', code + ' · ' + title), text('small', locationLabel || 'Location unavailable'));
          classes.append(item);
        }
      } catch {
        if (attempt !== generation) return;
        status.textContent = 'Guest classes could not be read safely. Reconnect and open Schedule.';
      }
    };
    return;
  }

  // VSU_WALK_PRESETS (lib/boarding-houses/walk-presets.ts), checked in sw-runtime.test.ts.
  const landmarks = [
    ['Main Gate', 'VSU Main Gate', 10.7445449580544, 124.792301058769],
    ['CAS', 'College of Arts and Sciences', 10.74661, 124.79708],
    ['CET', 'College of Engineering & Technology', 10.74702, 124.79497],
    ['CFNR', 'College of Forestry & Natural Resources', 10.74715, 124.7975],
    ['Library', 'VSU Library', 10.74386, 124.79471],
    ['Lower Campus', 'Lower Campus (Lower Oval)', 10.74159, 124.79028],
    ['VSU Market', 'VSU Market Complex', 10.74211, 124.79472],
  ];
  byId('locator').hidden = false;
  const search = byId('search');
  const selection = byId('selection');
  const places = landmarks.map(([label, name, lat, lng], index) => {
    // Local tangent plane in metres, north up, centred on the Main Gate.
    const east = (lng - landmarks[0][3]) * 109250;
    const north = (lat - landmarks[0][2]) * 111195;
    const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][
      (Math.round(Math.atan2(east, north) * 4 / Math.PI) + 8) % 8];
    const distance = Math.round(Math.hypot(east, north) / 10) * 10;
    const detail = index ? 'About ' + distance + ' m ' + direction + ' of Main Gate' : 'Campus reference point';
    const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const pin = svg('g');
    pin.setAttribute('transform', 'translate(' + (358 + east) + ' ' + (372 - north) + ')');
    const dot = svg('circle');
    dot.setAttribute('r', '19');
    const caption = svg('text');
    caption.textContent = label;
    caption.setAttribute('y', label === 'CAS' || label === 'CET' ? '60' : '-36');
    if (label === 'Lower Campus') caption.setAttribute('x', '42');
    pin.append(dot, caption);
    byId('pins').append(pin);
    const button = text('button', name);
    button.append(text('small', index ? label + ' · ' + detail : detail));
    byId('places').append(button);
    pin.onclick = () => {
      if (button.hidden) {
        search.value = '';
        search.oninput();
      }
      select(index);
    };
    button.onclick = () => {
      select(index);
      byId('diagram').scrollIntoView({ block: 'nearest' });
    };
    return { pin, button, name, detail, lat, lng, keywords: (label + ' ' + name).toLowerCase() };
  });
  function select(index) {
    places.forEach(({ pin, button }, i) => {
      pin.classList.toggle('chosen', index === i);
      button.setAttribute('aria-pressed', String(index === i));
    });
    if (index < 0) {
      selection.textContent = 'No landmark matches. Try “Library” or clear the search.';
      return;
    }
    const { name, detail, lat, lng } = places[index];
    selection.replaceChildren(text('strong', name), text('div', detail),
      text('small', lat.toFixed(5) + '° N, ' + lng.toFixed(5) + '° E'));
  }
  search.oninput = () => {
    const terms = search.value.trim().toLowerCase().split(/\s+/);
    for (const { button, keywords } of places) {
      button.hidden = !terms.every((term) => keywords.includes(term));
    }
    select(places.findIndex(({ button }) => !button.hidden));
  };
  select(0);

  function time(minutes) {
    return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  }

  // Dexie v11 (native version 110). Abort creation and never request an upgrade.
  function guestRows() {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('VSUSmartMapDB');
      open.onupgradeneeded = () => open.transaction.abort();
      open.onerror = open.onblocked = () => reject();
      open.onsuccess = () => {
        const db = open.result;
        try {
          if (db.version !== 110) return reject();
          const store = db.transaction('schedule_scoped_courses', 'readonly').objectStore('schedule_scoped_courses');
          const scope = store.index('scope');
          if (store.keyPath !== 'key' || scope.keyPath !== 'scope' || scope.multiEntry) return reject();
          const query = scope.getAll('guest', 201);
          store.transaction.onabort = () => reject();
          store.transaction.oncomplete = () => resolve(query.result);
        } catch {
          reject();
        } finally {
          db.close();
        }
      };
    });
  }

  // Fail closed on ambiguous identity, sync metadata or unknown row shapes.
  // Only project display fields. Never return notes or instructor names.
  function guestWeek(rows) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const only = (value, keys) => value && Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).every((key) => keys.includes(key));
    const validText = (value, size) => typeof value === 'string' && value.trim() && value.length <= size;
    const timestamp = (value) => typeof value === 'string' && new Date(value).toISOString() === value;
    const week = [];
    if (rows.length > 200) throw Error();
    for (const row of rows) {
      const { id, course } = row;
      if (!only(row, ['scope', 'id', 'course', 'key']) || row.scope !== 'guest' || row.key !== 'guest|' + id ||
          typeof id !== 'string' || !uuid.test(id) || course.id !== id ||
          !only(course, ['id', 'code', 'title', 'color', 'createdAt', 'updatedAt', 'meetings', 'notes', 'instructor']) ||
          (course.notes !== undefined && !validText(course.notes, 500)) ||
          (course.instructor !== undefined && !validText(course.instructor, 100)) ||
          !timestamp(course.createdAt) || !timestamp(course.updatedAt) ||
          !['blue', 'green', 'violet', 'amber', 'rose', 'cyan', 'slate'].includes(course.color) ||
          !validText(course.code, 24) || !validText(course.title, 120) ||
          !Array.isArray(course.meetings) || !course.meetings.length || course.meetings.length > 8) throw Error();
      const ids = new Set();
      for (const meeting of course.meetings) {
        const { days, startMinute, endMinute, locationLabel } = meeting;
        if (!only(meeting, ['id', 'days', 'startMinute', 'endMinute', 'locationLabel', 'facilityId']) ||
            typeof meeting.id !== 'string' || !uuid.test(meeting.id) ||
            (meeting.facilityId !== undefined && (typeof meeting.facilityId !== 'string' || !uuid.test(meeting.facilityId))) ||
            ids.has(meeting.id) || !Array.isArray(days) || !days.length || days.length > 7 ||
            new Set(days).size !== days.length ||
            !Number.isInteger(startMinute) || !Number.isInteger(endMinute) ||
            startMinute < 0 || endMinute > 1440 || startMinute >= endMinute ||
            (locationLabel !== undefined && !validText(locationLabel, 160))) throw Error();
        ids.add(meeting.id);
        for (const day of days) {
          if (!Number.isInteger(day) || day < 1 || day > 7) throw Error();
          week.push({ day, startMinute, endMinute, locationLabel, code: course.code, title: course.title });
        }
      }
    }
    return week.sort((a, b) => a.day - b.day || a.startMinute - b.startMinute)
      .map((item) => ({ ...item, day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][item.day - 1] }));
  }
}

// Hash only the literal CSS and function invocation below. The worker runtime
// test recomputes both digests and checks the landmark coordinates for drift.
function offlineGuide() {
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Campus landmarks · Campus SmartMap</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f7f2;color:#153930;font:1rem/1.45 system-ui,sans-serif}
main{max-width:66rem;margin:auto;padding:1rem}
header,nav{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}
header{border-bottom:1px solid #cedcd2;padding-bottom:.8rem}
header strong{letter-spacing:-.03em;font-size:1.15rem}
a,button{color:#12543d;font-weight:650;cursor:pointer}
a{padding:.7rem .2rem;text-underline-offset:.2em}
:focus-visible{outline:3px solid #1d4ed8;outline-offset:3px}
#retry,#toggle{border-radius:2rem;padding:.7rem 1.1rem;background:#15583f;color:white;text-decoration:none}
nav{justify-content:flex-end;font-size:.95rem}
nav [aria-current]{color:#153930;text-decoration:none}
nav span{margin-right:auto;color:#775010;background:#fff0c8;border-radius:2rem;padding:.3rem .8rem;font-weight:650;font-size:.875rem}
h1{font-size:clamp(1.65rem,4vw,2.3rem);letter-spacing:-.045em;line-height:1.15;margin:.6rem 0}
p{margin:.5rem 0 1.2rem;color:#476158}
input,button{font:inherit;border:1px solid #99b3a6;background:white;padding:.75rem 1rem;border-radius:.85rem}
input{width:100%;margin-bottom:1rem}
button{font-weight:650}
#places button{display:block;width:100%;text-align:left;border-color:#d6e1d9;margin-bottom:.4rem}
#places [aria-pressed=true]{border-color:#166344;background:#e0f1e6;box-shadow:inset 4px 0 #166344}
[hidden],#places button[hidden]{display:none}
small{display:block;color:#425d53;font-weight:450;font-size:.875rem}
figure{margin:0 0 1rem;border-radius:1rem;overflow:hidden;border:1px solid #cddcd2;background:white}
svg{display:block;width:100%;background:#e1efe5;fill:#255044;font:bold 36px system-ui;text-anchor:middle}
#pins g{cursor:pointer}
circle{fill:#25634f;stroke:white;stroke-width:6}
.chosen circle{fill:#f8b835;stroke:#153930;stroke-width:9}
.chosen text{fill:#092c20;text-decoration:underline}
figcaption,li{padding:1rem}
figcaption strong{font-size:1.1rem}
#schedule{max-width:38rem;margin:2rem auto;overflow-wrap:anywhere}
#status{margin-top:1.25rem}
ul{padding:0;list-style:none;border-radius:1rem;overflow:hidden}
li{background:white}
li+li{border-top:1px solid #cddcd2}
li strong{display:block;color:#166344;margin-bottom:.3rem}
@media(min-width:48rem){
#locator{display:grid;grid-template-columns:1.2fr 1fr;column-gap:1.5rem;align-items:start}
#locator[hidden]{display:none}
#locator h1,#locator p{grid-column:1/-1}
figure{grid-column:1;grid-row:3/5;position:sticky;top:1rem}
}
</style></head>
<body><main>
<header><strong>Campus SmartMap</strong><a id="retry" href="">Try again</a></header>
<nav aria-label="Offline guide"><span>Offline</span><a id="map-link" href="/">Map</a><a id="schedule-link" href="/schedule">Guest schedule</a></nav>
<noscript>Enable JavaScript for the offline guide or reconnect and try again.</noscript>
<section id="locator" hidden>
<h1>VSU Baybay landmarks</h1>
<p>Explore seven landmarks. Distances are straight lines. Reconnect for walking routes.</p>
<input id="search" type="search" aria-label="Search landmarks" placeholder="Search by name or initials" autocomplete="off">
<figure id="diagram">
<svg viewBox="0 0 1060 800" role="img" aria-label="North-up campus diagram. Choose a landmark in the list for coordinates and direction.">
<defs><pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse" x="58" y="72">
<path d="M0 100V0H100" stroke="#b9d5c6" stroke-width="3" fill="none"/></pattern></defs>
<rect width="1060" height="800" fill="url(#grid)"/>
<path d="M70 32l24 70-24-14-24 14Z"/><text x="70" y="148">N</text>
<path d="M902 728v14h100v-14" stroke="#255044" stroke-width="6" fill="none"/>
<text x="952" y="710">100 m</text><g id="pins"></g></svg>
<figcaption id="selection" aria-live="polite"></figcaption>
</figure>
<div id="places"></div>
</section>
<section id="schedule" hidden>
<h1>Guest schedule</h1>
<p>Read-only classes saved as a guest in this browser. Anyone sharing this browser can view them. Reconnect for account classes and edits.</p>
<button id="toggle" aria-expanded="false" aria-controls="classes">Show guest classes</button>
<p id="status" role="status"></p><ul id="classes"></ul>
</section>
</main><script>(${startOfflineGuide})();</script></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'sha256-jebNLt0JTdcG4STDdy0fdjNUDiPOQ753pi0b5voh944='; script-src 'sha256-rBjU5KEVjbRYJ75aHXqQcFn56cKXQoRrBaT5+IudrkQ='",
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

// v1 anonymous copies predate nonce checks. Retire them on activation and
// reject late writes from a previous controller.
const ANONYMOUS_SHELL_VERSION = '2';

function hasNoncePolicy(response) {
  return ['Content-Security-Policy', 'Content-Security-Policy-Report-Only']
    .some((name) => /'nonce-/i.test(response.headers.get(name) || ''));
}

function containsNonce(body) {
  // Conservatively skip even escaped inline Flight attributes.
  return /\bnonce\b/i.test(body);
}

async function hasNonceBody(response) {
  const body = await runBoundedPrecacheOperation('check shell body', () => response.clone().text());
  return containsNonce(body);
}

function isAnonymousShell(response, matchesType) {
  return isPublicResponse(response) && matchesType(response) &&
    !hasNoncePolicy(response) && response.headers.get(ANONYMOUS_SHELL_HEADER) === ANONYMOUS_SHELL_VERSION;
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
      !isPublicResponse(response) || !isHtmlResponse(response) || hasNoncePolicy(response)) {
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
  headers.set(ANONYMOUS_SHELL_HEADER, ANONYMOUS_SHELL_VERSION);

  const html = await runBoundedPrecacheOperation(
    `read ${request.url} response body`,
    () => response.text()
  );
  if (containsNonce(html)) return;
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
    if (isAnonymousShell(cached, matchesType) && !await hasNonceBody(cached)) return cached;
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
  if (!isPublicResponse(response) || !isRscResponse(response) || hasNoncePolicy(response) ||
      await hasNonceBody(response)) {
    discardPrecacheResponse(response);
    return;
  }
  const headers = new Headers(response.headers);
  headers.set(ANONYMOUS_SHELL_HEADER, ANONYMOUS_SHELL_VERSION);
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
        if (page) return page;
        // Never substitute an interactive document for Flight, a callback,
        // filtered URL or a privileged page.
        if (!url.search && ['/', '/schedule', '/offline'].includes(url.pathname)) return offlineGuide();
        return await matchCachedHtml('/offline') || offlineRetryPage();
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
