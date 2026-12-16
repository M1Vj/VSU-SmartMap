// Offline Playwright QA & UX verification for <visca-map> 3D campus mode with the real
// React Leaflet map, Campus3dControl, and bundled /visca-play/game.js.
// No fake control fallback, no obsolete 3D/2D buttons, no external network, tile servers,
// real geolocation, credentials, or hosted writes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const BUNDLE_PATH = resolve("public/visca-play/game.js");
const campusBundle = readFileSync(BUNDLE_PATH);
console.log("SmartMap bundle SHA-256", createHash("sha256").update(campusBundle).digest("hex"));
const LEAFLET_CSS_PATH = resolve("node_modules/leaflet/dist/leaflet.css");
const TIMEOUT_MS = Number(process.env.CAMPUS_3D_TIMEOUT_MS) || 35_000;

const START_CENTER = { lat: 10.744, lng: 124.7946 };
const START_ZOOM = 17;
const CAMERA_STORAGE_KEY = "vsu-smartmap-campus-camera-v1";

const MOCK_FACILITIES = [
  {
    id: "lib",
    code: "LIB",
    slug: "university-library",
    name: "University Library",
    category: "library",
    coordinates: { lat: 10.74377, lng: 124.79468 },
  },
  {
    id: "eco",
    code: "ECO",
    slug: "vsu-eco-park",
    name: "VSU Eco-Park",
    category: "landmark",
    coordinates: { lat: 10.74556, lng: 124.79395 },
  },
  {
    id: "admin",
    code: "ADMIN",
    slug: "administration-building",
    name: "Administration Building",
    category: "administrative",
    coordinates: { lat: 10.74687, lng: 124.79604 },
  },
  {
    id: "gate",
    code: "GATE",
    slug: "vsu-upper-main-gate",
    name: "VSU Upper Main Gate",
    category: "landmark",
    coordinates: { lat: 10.744545, lng: 124.792301 },
  },
  {
    id: "oval",
    code: "OVAL",
    slug: "vsu-athletic-oval",
    name: "VSU Athletic Oval",
    category: "sports",
    coordinates: { lat: 10.743204, lng: 124.79674 },
  },
  {
    id: "offcampus",
    code: "OFF",
    slug: "off-campus-control",
    name: "Off-Campus Control",
    category: "other",
    coordinates: { lat: 10.678, lng: 124.801 },
  },
];

const GPS_GATE_FIX = {
  latitude: 10.744545,
  longitude: 124.792301,
  accuracy: 8,
  heading: 90,
};
function buildHostSource() {
  const facilitiesLiteral = JSON.stringify(MOCK_FACILITIES);
  const startCenterLiteral = JSON.stringify([START_CENTER.lat, START_CENTER.lng]);

  return `
    import { createRoot } from "react-dom/client";
    import L from "leaflet";
    import { useEffect, useState } from "react";
    import { Toaster } from "sonner";
    import { MapContainer, useMap } from "./components/map/leaflet-react";
    import { Campus3dControl } from "./components/map/campus-3d-control";
    import { zoomToMetersPerPixel } from "./components/map/campus-3d-utils";

    const INITIAL_FACILITIES = ${facilitiesLiteral};

    function HostBridge({
      facilities,
      setFacilities,
      selectedId,
      setSelectedId,
      visibilityLog,
    }) {
      const map = useMap();
      const [disabled, setDisabled] = useState(false);
      const [hasOpenAppModal, setHasOpenAppModal] = useState(false);
      const [geo, setGeo] = useState({
        position: null,
        heading: null,
        error: null,
        isTracking: false,
        isSupported: true,
      });
      const selectedFacility = facilities.find((f) => f.id === selectedId) ?? null;

      useEffect(() => {
        const pin = L.marker(map.getCenter(), {
          icon: L.divIcon({
            className: "vsu-pin",
            iconSize: [42, 44],
            iconAnchor: [21, 44],
            html: '<svg class="pin-svg" width="42" height="44"><circle cx="21" cy="18" r="12"/></svg>',
          }),
        }).addTo(map);
        return () => { pin.remove(); };
      }, [map]);

      useEffect(() => {
        window.__campus3dHost = {
          mode: "campus-3d-control",
          leafletState() {
            const c = map.getCenter();
            const z = map.getZoom();
            const container = map.getContainer();
            const ctrlContainer = container.querySelector(".leaflet-control-container");
            return {
              lat: c.lat,
              lng: c.lng,
              zoom: z,
              mpp: zoomToMetersPerPixel(c.lat, z),
              keyboardEnabled: map.keyboard.enabled(),
              draggingEnabled: map.dragging.enabled(),
              scrollWheelZoomEnabled: map.scrollWheelZoom.enabled(),
              doubleClickZoomEnabled: map.doubleClickZoom.enabled(),
              touchZoomEnabled: map.touchZoom.enabled(),
              pinchInProgress: Boolean(map.touchZoom._zooming),
              boxZoomEnabled: map.boxZoom.enabled(),
              campus3dActive: container.dataset.campus3dActive ?? null,
              leafletControlsVisibility: ctrlContainer
                ? getComputedStyle(ctrlContainer).visibility
                : null,
            };
          },
          selectedId() {
            return selectedId;
          },
          visibilityEvents() {
            return visibilityLog.slice();
          },
          selectFacilityById(id) {
            setSelectedId(id);
          },
          setFacilities(next) {
            setFacilities(next);
          },
          setDisabled(next) {
            setDisabled(Boolean(next));
          },
          setHasOpenAppModal(next) {
            setHasOpenAppModal(Boolean(next));
          },
          setGeo(partial) {
            setGeo((prev) => ({ ...prev, ...partial }));
          },
          readPersistedCamera() {
            try {
              const raw = localStorage.getItem(${JSON.stringify(CAMERA_STORAGE_KEY)});
              return raw ? JSON.parse(raw) : null;
            } catch {
              return null;
            }
          },
          clearPersistedCamera() {
            try {
              localStorage.removeItem(${JSON.stringify(CAMERA_STORAGE_KEY)});
            } catch {
              // ignore
            }
          },
        };
      }, [map, facilities, selectedId, setFacilities, setSelectedId, visibilityLog]);

      return (
        <Campus3dControl
          facilities={facilities}
          selectedFacility={selectedFacility}
          onSelectFacility={(id) => setSelectedId(id)}
          geo={geo}
          disabled={disabled}
          hasOpenAppModal={hasOpenAppModal}
          onVisibilityChange={(visible) => visibilityLog.push(Boolean(visible))}
        />
      );
    }

    function App() {
      const [facilities, setFacilities] = useState(INITIAL_FACILITIES);
      const [selectedId, setSelectedId] = useState(null);
      const [visibilityLog] = useState(() => []);
      return (
        <>
          <div id="host-toolbar">
            <button id="focus-admin" type="button" onClick={() => setSelectedId("admin")}>
              Focus Admin
            </button>
            <button id="clear-selection" type="button" onClick={() => setSelectedId(null)}>
              Clear
            </button>
            <input id="search-input" type="text" placeholder="Search campus..." aria-label="Search campus" />
            <output id="selected-output">{selectedId ?? "none"}</output>
          </div>
          <MapContainer
            center={${startCenterLiteral}}
            zoom={${START_ZOOM}}
            zoomSnap={0}
            style={{ width: "100vw", height: "100dvh", position: "relative" }}
          >
            <HostBridge
              facilities={facilities}
              setFacilities={setFacilities}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              visibilityLog={visibilityLog}
            />
          </MapContainer>
          <Toaster theme="light" position="bottom-right" />
        </>
      );
    }

    createRoot(document.getElementById("mount")).render(<App />);
  `;
}

const HTML_SHELL = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  html, body, #mount {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border-width: 0;
  }
  .pointer-events-auto { pointer-events: auto; }
  [data-campus-3d-notice] { position: fixed; top: 10%; left: 5%; width: 90%; background: white; z-index: 4000; }
  .leaflet-marker-icon { contain: layout style paint; }
  .pointer-events-none { pointer-events: none; }
  .block { display: block; }
  .relative { position: relative; }
  .absolute { position: absolute; }
  .inset-0 { inset: 0; }
  .h-full { height: 100%; }
  .w-full { width: 100%; }
  .overflow-hidden { overflow: hidden; }
  #host-toolbar {
    position: fixed;
    top: 8px;
    left: 56px;
    z-index: 2500;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid rgba(15, 36, 23, 0.16);
    font-size: 12px;
    max-width: calc(100vw - 68px);
    box-sizing: border-box;
  }
  #host-toolbar button {
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid rgba(15, 36, 23, 0.2);
    background: #f7f9f4;
    color: #0f2417;
    font: 600 12px/1.2 system-ui, sans-serif;
    cursor: pointer;
    white-space: nowrap;
  }
  #host-toolbar input {
    width: 96px;
    padding: 3px 6px;
    border-radius: 6px;
    border: 1px solid rgba(15, 36, 23, 0.2);
    font-size: 12px;
  }
  [data-map-control="campus-3d-overlay"] {
    position: absolute;
    inset: 0;
    z-index: 1050;
    width: 100%;
    height: 100%;
    overflow: hidden;
    box-sizing: border-box;
  }
  [data-map-control="campus-3d-overlay"] > div:first-child {
    position: relative;
    width: 100%;
    height: 100%;
  }
  [data-map-control="campus-3d-loading"] {
    position: absolute;
    left: 0;
    right: 0;
    top: 80px;
    z-index: 10;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }
  visca-map {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
</head>
<body><div id="mount"></div></body>
</html>`;

async function createHarnessPage(
  browser,
  bundleText,
  {
    viewport,
    reducedMotion = "no-preference",
    blockWebGL = false,
    hasTouch = false,
    isMobile = false,
  },
) {
  const context = await browser.newContext({
    viewport,
    reducedMotion,
    hasTouch,
    isMobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT_MS);

  const pageErrors = [];
  const consoleErrors = [];
  const blockedUrls = [];
  let bundleLoads = 0;

  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.addInitScript(
    ({ shouldBlockWebGL }) => {
      if (shouldBlockWebGL) {
        window.OffscreenCanvas = undefined;
        const origGetContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function getContext(type, ...args) {
          if (typeof type === "string" && type.toLowerCase().includes("webgl")) {
            return null;
          }
          return origGetContext.call(this, type, ...args);
        };
      }

      // Deterministic offline geolocation mock: tracks every watch / clear call.
      let nextWatchId = 1;
      let watchCount = 0;
      let clearCount = 0;
      let getCurrentCount = 0;
      const watches = new Map();

      const mockGeolocation = {
        watchPosition(success, error) {
          watchCount += 1;
          const id = nextWatchId;
          nextWatchId += 1;
          watches.set(id, { success, error });
          return id;
        },
        clearWatch(id) {
          if (watches.delete(id)) {
            clearCount += 1;
          }
        },
        getCurrentPosition(_success, error) {
          getCurrentCount += 1;
          error?.({ code: 2, message: "Mocked offline geolocation" });
        },
      };

      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: mockGeolocation,
      });

      window.__mockGeo = {
        stats() {
          return {
            watchCount,
            clearCount,
            getCurrentCount,
            activeWatches: watches.size,
          };
        },
        pushFix(coords, timestamp = Date.now()) {
          const position = {
            coords: {
              latitude: coords.latitude,
              longitude: coords.longitude,
              accuracy: coords.accuracy,
              altitude: null,
              altitudeAccuracy: null,
              heading: coords.heading ?? null,
              speed: coords.speed ?? null,
            },
            timestamp,
          };
          for (const entry of [...watches.values()]) {
            entry.success(position);
          }
        },
        pushError(code = 2, message = "Mock geolocation error") {
          for (const entry of [...watches.values()]) {
            entry.error?.({ code, message });
          }
        },
      };

      // Non-invasive spy on <visca-map> contract methods and CustomEvents.
      window.__viscaMapLog = { events: [], calls: [] };
      const safeClone = (value) => {
        if (value === undefined || value === null) return null;
        try {
          return JSON.parse(JSON.stringify(value));
        } catch {
          return String(value);
        }
      };

      const CONTRACT_EVENTS = [
        "visca-map-ready",
        "visca-map-error",
        "visca-map-select",
        "visca-map-align",
        "visca-map-follow",
        "visca-map-exit",
        "visca-map-tilt",
        "visca-map-camera",
      ];
      const CONTRACT_METHODS = [
        "start",
        "setFacilities",
        "focusPlace",
        "setGPS",
        "setFollow",
        "setBearing",
        "setTilt",
        "exit",
      ];

      const origCreateElement = Document.prototype.createElement;
      Document.prototype.createElement = function createElement(tagName, options) {
        const el = origCreateElement.call(this, tagName, options);
        if (typeof tagName === "string" && tagName.toLowerCase() === "visca-map") {
          for (const type of CONTRACT_EVENTS) {
            el.addEventListener(type, (event) => {
              window.__viscaMapLog.events.push({
                type,
                detail: safeClone(event.detail),
                ts: performance.now(),
              });
            });
          }
          for (const method of CONTRACT_METHODS) {
            const origMethod = el[method];
            if (typeof origMethod === "function") {
              el[method] = function wrappedContractMethod(...args) {
                window.__viscaMapLog.calls.push({
                  method,
                  args: args.map(safeClone),
                  ts: performance.now(),
                });
                return origMethod.apply(this, args);
              };
            }
          }
        }
        return el;
      };
    },
    { shouldBlockWebGL: blockWebGL },
  );

  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url === "http://127.0.0.1/") {
      return route.fulfill({ contentType: "text/html", body: HTML_SHELL });
    }
    if (url === "http://127.0.0.1/visca-play/game.js") {
      bundleLoads += 1;
      return route.fulfill({
        body: campusBundle,
        contentType: "text/javascript",
      });
    }
    blockedUrls.push(url);
    return route.abort();
  });

  await page.goto("http://127.0.0.1/");
  await page.addStyleTag({ path: LEAFLET_CSS_PATH });
  await page.addScriptTag({ content: bundleText });
  await page.waitForFunction(() => Boolean(window.__campus3dHost));

  return {
    context,
    page,
    pageErrors,
    consoleErrors,
    blockedUrls,
    getBundleLoads: () => bundleLoads,
  };
}

async function rightDrag(page, x0, y0, x1, y1, { steps = 8, release = true } = {}) {
  await page.mouse.move(x0, y0);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x1, y1, { steps });
  if (release) {
    await page.mouse.up({ button: "right" });
  }
}

// Real browser-level multi-touch helpers via Chromium CDP Input.dispatchTouchEvent.
async function cdpTwoFingerStart(cdp, a, b) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: Math.round(a.x), y: Math.round(a.y), id: 1, radiusX: 12, radiusY: 12, force: 1 },
      { x: Math.round(b.x), y: Math.round(b.y), id: 2, radiusX: 12, radiusY: 12, force: 1 },
    ],
  });
}

async function cdpTwoFingerMove(cdp, fromA, fromB, toA, toB, steps = 8, stepDelayMs = 18) {
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const ax = Math.round(fromA.x + (toA.x - fromA.x) * t);
    const ay = Math.round(fromA.y + (toA.y - fromA.y) * t);
    const bx = Math.round(fromB.x + (toB.x - fromB.x) * t);
    const by = Math.round(fromB.y + (toB.y - fromB.y) * t);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: ax, y: ay, id: 1, radiusX: 12, radiusY: 12, force: 1 },
        { x: bx, y: by, id: 2, radiusX: 12, radiusY: 12, force: 1 },
      ],
    });
    if (stepDelayMs > 0) {
      await new Promise((r) => setTimeout(r, stepDelayMs));
    }
  }
}

async function cdpTouchEndAll(cdp) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function cdpTwoFingerSwipe(cdp, a0, b0, dy, { steps = 10, release = true } = {}) {
  const a1 = { x: a0.x, y: a0.y + dy };
  const b1 = { x: b0.x, y: b0.y + dy };
  await cdpTwoFingerStart(cdp, a0, b0);
  await cdpTwoFingerMove(cdp, a0, b0, a1, b1, steps);
  if (release) {
    await cdpTouchEndAll(cdp);
  }
  return { a1, b1 };
}

assert.ok(
  existsSync(BUNDLE_PATH),
  `Missing shared Visca bundle at ${BUNDLE_PATH}. Build it with node visca/visca-play/bundle-smartmap.mjs . first.`,
);
assert.ok(
  existsSync(resolve("components/map/campus-3d-control.tsx")),
  "Missing components/map/campus-3d-control.tsx — fake control fallback is disallowed.",
);

const hostBundle = await build({
  stdin: {
    contents: buildHostSource(),
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  define: { "process.env.NODE_ENV": '"production"' },
  bundle: true,
  write: false,
  jsx: "automatic",
});

const bundleText = hostBundle.outputFiles[0].text;
const launchArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu"]
    : [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-webgl",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ];

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
  args: launchArgs,
});
async function exercise(mobile) {
  const viewport = mobile ? { width: 390, height: 730 } : { width: 800, height: 510 };
  const { context, page, pageErrors, blockedUrls } = await createHarnessPage(browser, bundleText, {
    viewport, hasTouch: mobile, isMobile: mobile, reducedMotion: mobile ? "reduce" : "no-preference",
  });
  const tag = mobile ? "touch" : "mouse";
  let firstVisit = true;
  const cdp = mobile && await context.newCDPSession(page);
  const swipe = (y, dy) => cdpTwoFingerSwipe(cdp, { x: 120, y }, { x: 255, y }, dy, { steps: 5 });
  const enter = async () => {
    const t = Date.now();
    if (mobile) await swipe(475, -111);
    else await rightDrag(page, 300, 368, 379, 251, { steps: 3 });
    await page.waitForFunction(() => document.querySelector(".leaflet-container").dataset.campus3dActive === "true");
    const state = await page.evaluate(() => window.__campus3dHost.leafletState());
    assert.equal(state.draggingEnabled, false);
    assert.equal(state.leafletControlsVisibility, "hidden");
    console.log(tag, "entered", Date.now() - t);
    const notice = page.locator("[data-campus-3d-notice]");
    if (firstVisit) {
      await notice.waitFor({ state: "visible" });
      const button = notice.getByRole("button", { name: /got it/i });
      assert.equal(await button.isDisabled(), true);
      await page.keyboard.press("Escape");
      assert.equal(await notice.isVisible(), true);
      await page.waitForFunction(() => document.querySelector("[data-campus-3d-notice] button:enabled"));
      await button.click();
      await notice.waitFor({ state: "detached" });
      firstVisit = false;
      console.log(tag, "first-visit notice locked, Escape blocked, acknowledgement passed");
    } else {
      assert.equal(await notice.count(), 0);
    }
  };
  const flat = async () => {
    await page.waitForFunction(() => !document.querySelector("visca-map"));
    const state = await page.evaluate(() => window.__campus3dHost.leafletState());
    assert.ok(state.draggingEnabled && state.keyboardEnabled);
    assert.equal(state.leafletControlsVisibility, "visible");
    assert.equal(await page.evaluate(() => window.__mockGeo.stats().activeWatches), 0);
    const point = () => page.evaluate(() => {
      const pane = document.querySelector(".leaflet-map-pane");
      const rect = pane.getBoundingClientRect();
      return [rect.x, rect.y];
    });
    const [x, y] = await point();
    const start = { x: 163, y: 216, id: 1 };
    if (mobile) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
      for (const dx of [8, 30, 60]) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...start, x: start.x + dx }] });
      }
      await cdpTouchEndAll(cdp);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 60, start.y, { steps: 4 });
      await page.mouse.up();
    }
    const [afterX, afterY] = await point();
    assert.ok(afterX - x > 25 && Math.abs(afterY - y) < 5, "2D pan follows the pointer at the restored heading");
    console.log(tag, "flat, Leaflet pan verified", Math.round(afterX - x));
  };
  const btn = action => page.locator('[data-action="' + action + '"]');
  try {
    assert.equal(await page.locator('[data-map-control="campus-3d"]').count(), 0);
    assert.equal(await page.evaluate(() => window.__mockGeo.stats().watchCount), 0);
    if (!mobile) {
      // A counter-rotated SVG can have correct bounds but be entirely clipped
      // by the translated Leaflet icon. Exercise the browser's actual hit test.
      for (let i = 0; i < 4; ++i) {
        await rightDrag(page, 200, 300, 442, 280, { steps: 4 });
        assert.equal(await page.locator("visca-map").count(), 0);
        const hit = await page.evaluate(() => {
          const icon = document.querySelector(".vsu-pin > svg");
          const r = icon.getBoundingClientRect();
          return Math.abs(r.left + 21 - innerWidth / 2) < 1 &&
            Math.abs(r.top + 44 - innerHeight / 2) < 1 &&
            icon.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2 - 26));
        });
        assert.ok(hit, "upright marker remains at center and clickable during orbit");
      }
      await page.evaluate(() => document.querySelector('[data-map-control="campus-north"]').click());
      console.log("mouse rotation, no accidental tilt and marker hit testing PASS");
    } else {
      const a = { x: 100, y: 340 }, b = { x: 280, y: 340 };
      await cdpTwoFingerStart(cdp, a, b);
      await cdpTwoFingerMove(cdp, a, b, { x: 105, y: 310 }, { x: 275, y: 370 }, 2);
      await cdpTouchEndAll(cdp);
      const state = await page.evaluate(() => window.__campus3dHost.leafletState());
      assert.equal(state.pinchInProgress, false);
      assert.ok(Math.abs(await page.evaluate(() => Number(document.querySelector(".leaflet-container").dataset.campusBearing))) > 0.1);
      await flat();
      console.log("touch twist released pinch and restored pan");
    }
    await enter();
    for (const name of ["compass", "follow", "zoom-in", "zoom-out"]) {
      const box = await btn(name).boundingBox();
      assert.ok(box && Math.abs(box.x - 12) < 1 && box.width === 44 && box.height === 44, name + JSON.stringify(box));
    }
    if (!mobile) {
      await rightDrag(page, 320, 182, 332, 435, { steps: 1 });
      await flat();
      const heading = await page.evaluate(() => Number(document.querySelector(".leaflet-container").dataset.campusBearing));
      assert.ok(Math.abs(heading) > 0.1, "preserve bearing after diagonal flatten");
      await enter();
    }
    await btn("compass").click();
    await btn("zoom-in").click();
    await btn("zoom-out").click();
    await btn("walk").click();
    assert.equal(await btn("walk").getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".vm-joystick").isVisible(), mobile);
    if (!mobile) {
      await page.keyboard.down("w"); await page.waitForTimeout(140); await page.keyboard.up("w");
    }
    await btn("walk").click();
    await btn("follow").click();
    await page.waitForFunction(() => window.__mockGeo.stats().activeWatches === 1);
    await page.evaluate(fix => window.__mockGeo.pushFix(fix), GPS_GATE_FIX);
    await btn("walk").waitFor({state:"hidden"});
    await page.locator(".vm-location").waitFor({state:"visible"});
    if (!mobile) {
      await page.mouse.move(340, 250);
      await page.mouse.down();
      await page.mouse.move(392, 250, { steps: 3 });
      await page.mouse.up();
      assert.equal(await btn("follow").getAttribute("aria-pressed"), "false");
      assert.equal(await page.evaluate(() => window.__mockGeo.stats().activeWatches), 1);
      await page.evaluate(fix => window.__mockGeo.pushFix({ ...fix, accuracy: 13 }), GPS_GATE_FIX);
      await page.waitForFunction(() => window.__viscaMapLog.calls.some(c => c.method === "setGPS" && c.args[0]?.accuracy === 13));
      assert.equal(await btn("walk").isVisible(), false);
      console.log("post-pan location refresh passed");
    }
    console.log(tag, "zoom, walk, consent and campus GPS passed");
    if (mobile) await swipe(180, 410);
    else await rightDrag(page, 360, 140, 375, 450, { steps: 2 });
    await flat();
    await enter();
    await page.locator("#focus-admin").click();
    await page.waitForFunction(() => window.__viscaMapLog.calls.some(c => c.method === "focusPlace"));
    await page.locator("#clear-selection").click();
    await page.locator(".vm-canvas").focus();
    if (mobile) await page.evaluate(() => window.__campus3dHost.setDisabled(true));
    else await page.keyboard.press("Escape");
    await flat();
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(blockedUrls, []);
    console.log(tag, "PASS");
  } finally { await context.close(); }
}
try {
  for (const mobile of [false, true]) {
    try { await exercise(mobile); } catch (e) { console.error(String(e.stack).slice(0,800)); process.exitCode = 1; }
  }
  const { context, page } = await createHarnessPage(browser, bundleText, { viewport:{width:800,height:510}, blockWebGL:true });
  try {
    await rightDrag(page, 350, 350, 350, 245);
    await page.waitForFunction(() => window.__viscaMapLog.events.some(e => e.type === "visca-map-error"));
    await page.waitForFunction(() => !document.querySelector("visca-map"));
    assert.ok(await page.evaluate(() => window.__campus3dHost.leafletState().draggingEnabled));
    console.log("WebGL fallback PASS");
  } finally { await context.close(); }
} finally { await browser.close(); }
