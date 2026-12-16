import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { Profiler, act, createElement } from "react";
import { MAP_DEFAULT_CENTER, MAP_MAX_ZOOM, MAP_MIN_ZOOM } from "@/lib/constants/map";
import type { Facility } from "@/lib/types/facility";
import {
  MAX_CAMPUS_GPS_ACCURACY_METERS,
  MAX_CAMPUS_GPS_AGE_MS,
  isPointInside3dCampus,
  metersPerPixelToZoom,
  resolve3dStartView,
  resolveLeafletSyncView,
  shouldHandleCampus3dEscape,
  validateCampusGpsFix,
  zoomToMetersPerPixel,
  type ViscaMapCameraDetail,
  type ViscaMapFocusPlaceInput,
  type ViscaMapGpsFix,
  type ViscaMapStartOptions,
} from "./campus-3d-utils";
import {
  CAMPUS_CAMERA_STORAGE_KEY,
  readCampusCamera,
  saveCampusCamera,
  type CampusCamera,
} from "./campus-camera";
import {
  buildFlatCameraFromView,
  createCampusCameraPersistence,
  hasExplicitMapDeepLink,
  hasStoredNavigationRoute,
  resolveInitialRestoreDecision,
  shouldRestore3dCamera,
} from "./use-campus-camera";
import {
  FLAT_TILT_EPSILON,
  KEYBOARD_ENTRY_TILT,
  MAX_TILT_RADIANS,
  clampTilt,
  classifyTwoFingerGesture,
  classifyVerticalUpDrag,
  TILT_BLEND_RADIANS,
  TILT_SETTLE_SPLIT_RADIANS,
  computeCampus3dOpacity,
  dragDeltaToTilt,
  isFlatTilt,
  resolveTiltGripKeyAction,
  resolveTiltSettleTarget,
  shouldHandleCampusTiltShortcut,
  wheelEventToTiltDelta,
} from "./campus-tilt";

type DomGlobals =
  | "window"
  | "document"
  | "navigator"
  | "HTMLElement"
  | "SVGElement"
  | "Element"
  | "Node"
  | "Event"
  | "CustomEvent"
  | "KeyboardEvent"
  | "MouseEvent"
  | "WheelEvent"
  | "AbortController"
  | "AbortSignal"
  | "customElements";

const DOM_GLOBAL_KEYS: readonly DomGlobals[] = [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "SVGElement",
  "Element",
  "Node",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "MouseEvent",
  "WheelEvent",
  "AbortController",
  "AbortSignal",
  "customElements",
];

const TEST_FACILITIES: readonly Facility[] = [
  {
    id: "lib",
    slug: "university-library",
    name: "University Library",
    code: "LIB",
    category: "academic",
    hasRooms: false,
    coordinates: { lat: 10.74377, lng: 124.79468 },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "gym",
    slug: "vsu-gymnasium",
    name: "VSU Gymnasium",
    code: "GYM",
    category: "sports",
    hasRooms: false,
    coordinates: { lat: 10.7445, lng: 124.7932 },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

const OFF_CAMPUS_FACILITY: Facility = {
  id: "off-campus",
  slug: "baybay-plaza",
  name: "Baybay City Plaza",
  code: "BAY",
  category: "other",
  hasRooms: false,
  coordinates: { lat: 10.678, lng: 124.801 },
  createdAt: "2026-01-01T00:00:00.000Z",
};

function makePosition(
  lat: number,
  lng: number,
  accuracy = 12,
  timestamp = Date.now(),
  heading: number | null = null,
): GeolocationPosition {
  return {
    coords: {
      latitude: lat,
      longitude: lng,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp,
    toJSON: () => ({}),
  };
}

interface SyntheticTouchPoint {
  identifier: number;
  clientX: number;
  clientY: number;
  target: EventTarget;
}

function makeTouchList(points: readonly SyntheticTouchPoint[]): TouchList {
  const list = [...points] as unknown as TouchList & {
    item: (index: number) => Touch | null;
  };
  list.item = (index: number) => (points[index] as unknown as Touch) ?? null;
  return list;
}

function dispatchTouch(
  win: Window & typeof globalThis,
  target: EventTarget,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  touches: readonly SyntheticTouchPoint[],
  changedTouches: readonly SyntheticTouchPoint[] = touches,
) {
  const event = new win.Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(event, "touches", { value: makeTouchList(touches), configurable: true });
  Object.defineProperty(event, "targetTouches", {
    value: makeTouchList(touches),
    configurable: true,
  });
  Object.defineProperty(event, "changedTouches", {
    value: makeTouchList(changedTouches),
    configurable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test("3D scale math, out-of-campus guards, GPS fix validation, Escape, and tilt gesture classifiers", () => {
  const lat = 10.7445;
  const zoom = 17.5;
  const mpp = zoomToMetersPerPixel(lat, zoom);
  const expectedMpp = (156543.033928 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
  assert.ok(Math.abs(mpp - expectedMpp) < 1e-9);
  assert.ok(Math.abs(metersPerPixelToZoom(lat, mpp) - zoom) < 1e-9);

  // Clamping at zoom limits
  assert.equal(metersPerPixelToZoom(lat, 1000), MAP_MIN_ZOOM);
  assert.equal(metersPerPixelToZoom(lat, 0.001), MAP_MAX_ZOOM);

  // Out-of-campus guards
  assert.equal(isPointInside3dCampus({ lat: 10.7445, lng: 124.79194 }), true);
  assert.equal(isPointInside3dCampus({ lat: 10.678, lng: 124.801 }), false);
  assert.equal(isPointInside3dCampus({ lat: 14.5995, lng: 120.9842 }), false);

  const inCampusStart = resolve3dStartView({ lat: 10.74377, lng: 124.79468 }, 18);
  assert.equal(inCampusStart.clampedToCampus, false);
  assert.equal(inCampusStart.lat, 10.74377);
  assert.equal(inCampusStart.lng, 124.79468);

  const offCampusStart = resolve3dStartView({ lat: 10.678, lng: 124.801 }, 15);
  assert.equal(offCampusStart.clampedToCampus, true);
  assert.equal(offCampusStart.lat, MAP_DEFAULT_CENTER.lat);
  assert.equal(offCampusStart.lng, MAP_DEFAULT_CENTER.lng);

  assert.equal(resolveLeafletSyncView({ lat: 14.5995, lng: 120.9842, mpp: 1.2 }), null);
  const synced = resolveLeafletSyncView({ lat, lng: 124.792, mpp });
  assert(synced);
  assert.ok(Math.abs(synced.zoom - zoom) < 1e-6);

  // GPS validation
  const now = 1_700_000_000_000;
  const good = validateCampusGpsFix(makePosition(10.7442, 124.793, 15, now - 2000, 92), { now });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.deepEqual(good.fix, { lat: 10.7442, lng: 124.793, accuracy: 15, heading: 92 });
  }

  const poor = validateCampusGpsFix(
    makePosition(10.7442, 124.793, MAX_CAMPUS_GPS_ACCURACY_METERS + 5, now - 1000),
    { now },
  );
  assert.deepEqual(poor, { ok: false, reason: "poor-accuracy" });

  const stale = validateCampusGpsFix(
    makePosition(10.7442, 124.793, 10, now - MAX_CAMPUS_GPS_AGE_MS - 1000),
    { now },
  );
  assert.deepEqual(stale, { ok: false, reason: "stale" });

  const outside = validateCampusGpsFix(makePosition(10.678, 124.801, 10, now - 1000), { now });
  assert.deepEqual(outside, { ok: false, reason: "outside-campus" });

  // Escape rules
  assert.equal(shouldHandleCampus3dEscape({ key: "Escape", defaultPrevented: false }), true);
  assert.equal(shouldHandleCampus3dEscape({ key: "Escape", defaultPrevented: true }), false);
  assert.equal(
    shouldHandleCampus3dEscape({ key: "Escape", defaultPrevented: false, isComposing: true }),
    false,
  );
  assert.equal(
    shouldHandleCampus3dEscape({ key: "Escape", defaultPrevented: false, targetTagName: "INPUT" }),
    false,
  );
  assert.equal(
    shouldHandleCampus3dEscape({ key: "Escape", defaultPrevented: false, hasOpenModal: true }),
    false,
  );

  // Tilt clamping, flat threshold, single-map handoff (no angle-based blending)
  assert.equal(clampTilt(-0.5), 0);
  assert.equal(clampTilt(2.5), MAX_TILT_RADIANS);
  assert.equal(clampTilt(Number.NaN), 0);
  assert.equal(isFlatTilt(0), true);
  assert.equal(isFlatTilt(FLAT_TILT_EPSILON), true);
  assert.equal(isFlatTilt(FLAT_TILT_EPSILON + 0.01), false);
  assert.equal(computeCampus3dOpacity({ ready: false, phase: "loading", tilt: 0.5 }), 0);
  assert.equal(computeCampus3dOpacity({ ready: false, phase: "active", tilt: 0.5 }), 0);
  assert.equal(computeCampus3dOpacity({ ready: true, phase: "active", tilt: 0.5 }), 1);
  assert.equal(computeCampus3dOpacity({ ready: true, phase: "exiting", tilt: 0.5 }), 0);
  assert.equal(computeCampus3dOpacity({ ready: true, phase: "idle", tilt: 0.5 }), 0);
  assert.equal(computeCampus3dOpacity({ ready: true, phase: "active", tilt: 0 }), 0);
  assert.equal(
    computeCampus3dOpacity({ ready: true, phase: "active", tilt: TILT_SETTLE_SPLIT_RADIANS }),
    0.5,
  );
  assert.equal(
    computeCampus3dOpacity({ ready: true, phase: "active", tilt: TILT_BLEND_RADIANS }),
    1,
  );
  assert.equal(computeCampus3dOpacity({ ready: true, phase: "active", tilt: Number.NaN }), 0);
  assert.equal(resolveTiltSettleTarget(0), 0);
  assert.equal(resolveTiltSettleTarget(TILT_SETTLE_SPLIT_RADIANS - 1e-6), 0);
  assert.equal(resolveTiltSettleTarget(TILT_SETTLE_SPLIT_RADIANS), TILT_BLEND_RADIANS);
  assert.equal(resolveTiltSettleTarget(TILT_BLEND_RADIANS - 1e-6), TILT_BLEND_RADIANS);
  assert.equal(resolveTiltSettleTarget(TILT_BLEND_RADIANS), null);
  assert.equal(resolveTiltSettleTarget(MAX_TILT_RADIANS), null);

  // Two-finger parallel swipe vs pinch / rotate / pan / down
  const startA = { x: 100, y: 300 };
  const startB = { x: 200, y: 300 };
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 101, y: 276 }, { x: 201, y: 278 }),
    "commit",
  );
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 80, y: 300 }, { x: 220, y: 300 }),
    "reject",
  );
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 100, y: 280 }, { x: 200, y: 320 }),
    "reject",
  );
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 100, y: 320 }, { x: 200, y: 320 }),
    "reject",
  );
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 130, y: 298 }, { x: 230, y: 298 }),
    "reject",
  );
  assert.equal(
    classifyTwoFingerGesture(startA, startB, { x: 100, y: 296 }, { x: 200, y: 296 }),
    "undecided",
  );

  // Vertical drag classifier & wheel tilt delta
  assert.equal(classifyVerticalUpDrag(100, 200, 102, 185, 10), "commit");
  assert.equal(classifyVerticalUpDrag(100, 200, 100, 220, 10), "reject");
  assert.equal(classifyVerticalUpDrag(100, 200, 130, 198, 10), "reject");
  assert.ok(dragDeltaToTilt(300, 200) > 0.5);
  assert.equal(dragDeltaToTilt(300, 320), 0);
  assert.ok(wheelEventToTiltDelta(-120, 0, 0) > 0);
  assert.ok(wheelEventToTiltDelta(0, -120, 0) > 0, "supports macOS Shift+wheel deltaX");
  assert.ok(wheelEventToTiltDelta(120, 0, 0) < 0);

  // Keyboard shortcut & tilt grip slider keys
  assert.equal(
    shouldHandleCampusTiltShortcut({ key: "ArrowUp", shiftKey: true, phase: "idle" }),
    "up",
  );
  assert.equal(
    shouldHandleCampusTiltShortcut({
      key: "ArrowUp",
      shiftKey: true,
      targetTagName: "INPUT",
      phase: "idle",
    }),
    null,
  );
  assert.equal(
    shouldHandleCampusTiltShortcut({ key: "ArrowUp", shiftKey: true, phase: "active" }),
    null,
  );
  assert.deepEqual(resolveTiltGripKeyAction("ArrowUp", 0), {
    handled: true,
    nextTilt: KEYBOARD_ENTRY_TILT,
    shouldExit: false,
  });
  assert.deepEqual(resolveTiltGripKeyAction("Home", 0.5), {
    handled: true,
    nextTilt: 0,
    shouldExit: true,
  });
});

async function setup3dFixture(
  t: TestContext,
  options: {
    registerElementUpfront?: boolean;
    reducedMotion?: boolean;
    center?: [number, number];
    zoom?: number;
    zoomSnap?: number;
    url?: string;
    initialStorage?: Record<string, string>;
    initialProps?: Partial<{
      facilities: readonly Facility[];
      selectedFacility: Facility | null;
      geo: {
        position: GeolocationPosition | null;
        heading: number | null;
        error: GeolocationPositionError | null;
        isTracking: boolean;
        isSupported: boolean;
      };
      disabled: boolean;
      hasOpenAppModal: boolean;
    }>;
  } = {},
) {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      opts: { pretendToBeVisual: boolean; url: string },
    ) => { window: Window & typeof globalThis };
  };

  const dom = new JSDOM("<!doctype html><body><main></main></body>", {
    pretendToBeVisual: true,
    url: options.url ?? "https://smartmap.local/",
  });

  // The first-use dialog has its own timer tests and runs in the Chromium flow.
  dom.window.localStorage.setItem("vsu-smartmap-3d-notice-v1", "1");
  if (options.initialStorage) {
    for (const [key, value] of Object.entries(options.initialStorage)) {
      dom.window.localStorage.setItem(key, value);
    }
  }

  const previousDescriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const key of [...DOM_GLOBAL_KEYS, "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previousDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  for (const key of DOM_GLOBAL_KEYS) {
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(dom.window, "isSecureContext", {
    value: true,
    configurable: true,
  });
  Object.defineProperty(dom.window, "scrollTo", {
    value: () => {},
    configurable: true,
  });
  let reducedMotion = Boolean(options.reducedMotion);
  const motionListeners = new Set<() => void>();
  Object.defineProperty(dom.window, "matchMedia", {
    value: (query: string) => {
      const isMotion = query.includes("prefers-reduced-motion");
      const add = (_type: string, listener: () => void) => {
        if (isMotion) motionListeners.add(listener);
      };
      const remove = (_type: string, listener: () => void) => motionListeners.delete(listener);
      return {
        get matches() {
          return isMotion && reducedMotion;
        },
        media: query,
        addEventListener: add,
        removeEventListener: remove,
        addListener: (listener: () => void) => add("change", listener),
        removeListener: (listener: () => void) => remove("change", listener),
      };
    },
    configurable: true,
  });
  const setReducedMotion = async (value: boolean) => {
    reducedMotion = value;
    await act(async () => {
      for (const listener of motionListeners) listener();
    });
  };
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", {
    value: () => ({}),
    configurable: true,
  });

  const watchCallbacks = new Map<
    number,
    { success: PositionCallback; error?: PositionErrorCallback }
  >();
  let nextWatchId = 1;
  const clearedWatchIds: number[] = [];
  Object.defineProperty(dom.window.navigator, "geolocation", {
    configurable: true,
    value: {
      watchPosition: (success: PositionCallback, error?: PositionErrorCallback) => {
        const id = nextWatchId++;
        watchCallbacks.set(id, { success, error });
        return id;
      },
      clearWatch: (id: number) => {
        clearedWatchIds.push(id);
        watchCallbacks.delete(id);
      },
    },
  });

  const startCalls: Array<{ connectedAtStart: boolean; options: ViscaMapStartOptions }> = [];
  const setTiltCalls: number[] = [];
  const setBearingCalls: number[] = [];
  const setFacilitiesCalls: Array<{ ids: string[]; selectedId: string | null }> = [];
  const focusCalls: ViscaMapFocusPlaceInput[] = [];
  const gpsCalls: Array<ViscaMapGpsFix | null> = [];
  const setFollowCalls: boolean[] = [];
  let exitCalls = 0;

  class FakeViscaMap extends dom.window.HTMLElement {
    start(startOptions: ViscaMapStartOptions) {
      startCalls.push({ connectedAtStart: this.isConnected, options: startOptions });
    }
    setTilt(radians: number) {
      setTiltCalls.push(radians);
    }
    setBearing(radians: number) {
      setBearingCalls.push(radians);
    }
    setFacilities(items: Array<{ id: string }>, selectedId: string | null) {
      setFacilitiesCalls.push({ ids: items.map((item) => item.id), selectedId });
    }
    focusPlace(place: ViscaMapFocusPlaceInput) {
      focusCalls.push(place);
    }
    setGPS(fix: ViscaMapGpsFix | null) {
      gpsCalls.push(fix);
    }
    setFollow(enabled: boolean) {
      setFollowCalls.push(enabled);
    }
    exit() {
      exitCalls += 1;
    }
  }

  const registerViscaMap = () => {
    if (!dom.window.customElements.get("visca-map")) {
      dom.window.customElements.define("visca-map", FakeViscaMap);
    }
  };
  if (options.registerElementUpfront) {
    registerViscaMap();
  }

  const { createRoot } = await import("react-dom/client");
  const { MapContainer, useMap } = await import("./leaflet-react");
  const { Campus3dControl } = await import("./campus-3d-control");

  let leafletMap: import("leaflet").Map | null = null;
  function MapCapture() {
    leafletMap = useMap();
    return null;
  }

  const selectedIds: string[] = [];
  const visibilityChanges: boolean[] = [];
  let controlRenderCount = 0;

  const rootElement = dom.window.document.querySelector("main");
  assert(rootElement);
  const root = createRoot(rootElement);

  const defaultGeo = {
    position: null as GeolocationPosition | null,
    heading: null as number | null,
    error: null as GeolocationPositionError | null,
    isTracking: false,
    isSupported: true,
  };

  let currentProps = {
    facilities: options.initialProps?.facilities ?? TEST_FACILITIES,
    selectedFacility: options.initialProps?.selectedFacility ?? (null as Facility | null),
    geo: options.initialProps?.geo ?? defaultGeo,
    disabled: options.initialProps?.disabled ?? false,
    hasOpenAppModal: options.initialProps?.hasOpenAppModal ?? false,
  };

  const renderControl = async (patch: Partial<typeof currentProps> = {}) => {
    currentProps = { ...currentProps, ...patch };
    await act(async () => {
      root.render(
        createElement(
          MapContainer,
          {
            center: options.center ?? [10.744, 124.792],
            zoom: options.zoom ?? 18,
            zoomAnimation: false,
            ...(options.zoomSnap !== undefined ? { zoomSnap: options.zoomSnap } : {}),
          },
          createElement(MapCapture),
          createElement(
            Profiler,
            {
              id: "campus-3d-control",
              onRender: () => {
                controlRenderCount += 1;
              },
            },
            createElement(Campus3dControl, {
              ...currentProps,
              onSelectFacility: (id: string) => selectedIds.push(id),
              onVisibilityChange: (visible: boolean) => visibilityChanges.push(visible),
            }),
          ),
        ),
      );
    });
  };

  const unmountControl = async () => {
    await act(async () => {
      root.render(null);
    });
  };

  let cleanedUp = false;
  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previousDescriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  };

  t.after(cleanup);

  await renderControl();
  assert(leafletMap, "Leaflet map should initialize");

  return {
    dom,
    getMap: () => leafletMap!,
    renderControl,
    unmountControl,
    cleanup,
    registerViscaMap,
    startCalls,
    setTiltCalls,
    setBearingCalls,
    setFacilitiesCalls,
    focusCalls,
    gpsCalls,
    setFollowCalls,
    getExitCalls: () => exitCalls,
    setReducedMotion,
    getControlRenderCount: () => controlRenderCount,
    selectedIds,
    visibilityChanges,
    watchCallbacks,
    clearedWatchIds,
  };
}

test("no 3D button exists; two-finger swipe up enters with exact Leaflet center/mpp, consumes gesture across async load, and preserves normal pinch/pan", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: false,
    reducedMotion: false,
    center: [10.744, 124.792],
    zoom: 18,
  });
  const {
    dom,
    getMap,
    renderControl,
    registerViscaMap,
    startCalls,
    setTiltCalls,
    focusCalls,
    selectedIds,
    visibilityChanges,
  } = fixture;
  const container = getMap().getContainer();

  // No 3D mode button anywhere
  assert.equal(dom.window.document.querySelector('button[data-map-control="campus-3d"]'), null);
  const allButtons = [...dom.window.document.querySelectorAll("button")];
  assert.equal(
    allButtons.some((btn) => /\b3d\b/i.test(btn.textContent ?? "")),
    false,
    "must not render a 3D mode button",
  );

  // Subtle tilt grip is a slider (not a button) and clicking it does NOT enter 3D
  const grip = dom.window.document.querySelector(
    '[data-map-control="campus-tilt-grip"]',
  ) as HTMLElement | null;
  assert(grip, "subtle draggable tilt grip should be rendered");
  assert.equal(grip.tagName, "DIV");
  assert.equal(grip.getAttribute("role"), "slider");
  assert.equal(grip.getAttribute("aria-orientation"), "vertical");
  await act(async () => {
    grip.click();
  });
  assert.equal(dom.window.document.querySelector('script[src="/visca-play/game.js"]'), null);

  // Normal single-finger touch pan and two-finger pinch-out MUST NOT enter 3D and must reach Leaflet
  let containerTouchMoves = 0;
  container.addEventListener("touchmove", () => {
    containerTouchMoves += 1;
  });

  await act(async () => {
    dispatchTouch(dom.window, container, "touchstart", [
      { identifier: 1, clientX: 150, clientY: 300, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchmove", [
      { identifier: 1, clientX: 150, clientY: 240, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchend", []);
  });
  assert.equal(containerTouchMoves, 1, "normal single-finger pan should reach Leaflet");
  assert.equal(dom.window.document.querySelector('script[src="/visca-play/game.js"]'), null);

  // Two-finger pinch-out rejects cleanly to Leaflet touchZoom
  await act(async () => {
    dispatchTouch(dom.window, container, "touchstart", [
      { identifier: 10, clientX: 140, clientY: 300, target: container },
      { identifier: 11, clientX: 200, clientY: 300, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchmove", [
      { identifier: 10, clientX: 110, clientY: 300, target: container },
      { identifier: 11, clientX: 230, clientY: 300, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchend", []);
  });
  assert.equal(containerTouchMoves, 2, "two-finger pinch should propagate to Leaflet");
  assert.equal(dom.window.document.querySelector('script[src="/visca-play/game.js"]'), null);

  // Two parallel fingers swipe UP anywhere in map -> commits entry & lazy loads bundle
  // Capture exact Leaflet center & zoom right before entry (after prior pan/pinch).
  const expectedCenter = getMap().getCenter();
  const expectedZoom = getMap().getZoom();
  await act(async () => {
    dispatchTouch(dom.window, container, "touchstart", [
      { identifier: 20, clientX: 120, clientY: 340, target: container },
      { identifier: 21, clientX: 220, clientY: 340, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchmove", [
      { identifier: 20, clientX: 120, clientY: 316, target: container },
      { identifier: 21, clientX: 220, clientY: 316, target: container },
    ]);
  });

  const script = dom.window.document.querySelector(
    'script[src="/visca-play/game.js"]',
  ) as HTMLScriptElement | null;
  assert(script, "two-finger swipe up should lazy-load /visca-play/game.js");
  assert.equal(getMap().dragging.enabled(), false, "Leaflet dragging should be isolated during load");
  assert.equal(getMap().touchZoom.enabled(), false, "Leaflet touchZoom should be isolated during load");

  // Continuing gesture while STILL async loading updates live tilt before start()!
  await act(async () => {
    dispatchTouch(dom.window, container, "touchmove", [
      { identifier: 20, clientX: 120, clientY: 260, target: container },
      { identifier: 21, clientX: 220, clientY: 260, target: container },
    ]);
  });

  // Bundle finishes loading mid-gesture
  await act(async () => {
    registerViscaMap();
    script.onload?.(new dom.window.Event("load"));
    await Promise.resolve();
  });

  const viscaMap = container.querySelector("visca-map");
  assert(viscaMap, "<visca-map> should mount inside Leaflet container portal");
  assert.equal(startCalls.length, 1);
  assert.equal(startCalls[0].connectedAtStart, true, "must append host BEFORE calling start()");
  assert.equal(startCalls[0].options.reducedMotion, false);
  assert.equal(startCalls[0].options.selectedId, null);
  assert.equal(startCalls[0].options.facilities.length, 2);
  assert.ok(Math.abs(startCalls[0].options.lat - expectedCenter.lat) < 1e-6);
  assert.ok(Math.abs(startCalls[0].options.lng - expectedCenter.lng) < 1e-6);
  assert.ok(
    Math.abs(
      startCalls[0].options.mpp -
        zoomToMetersPerPixel(expectedCenter.lat, expectedZoom),
    ) < 1e-6,
    "must pass exact Leaflet mpp at entry",
  );
  // 80px upward travel (340 -> 260) * 0.0055 = 0.44 rad
  assert.ok(
    Math.abs(startCalls[0].options.initialTilt - 0.44) < 1e-6,
    `initialTilt should reflect continuing drag across async load, got ${startCalls[0].options.initialTilt}`,
  );

  // Continuing drag AFTER start() calls element.setTilt(radians)
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });
  assert.equal(container.dataset.campus3dActive, "true");
  assert.equal(visibilityChanges.at(-1), true);

  await act(async () => {
    dispatchTouch(dom.window, container, "touchmove", [
      { identifier: 20, clientX: 120, clientY: 220, target: container },
      { identifier: 21, clientX: 220, clientY: 220, target: container },
    ]);
    dispatchTouch(dom.window, container, "touchend", []);
  });
  assert.equal(setTiltCalls.length, 1);
  assert.ok(Math.abs(setTiltCalls[0] - 0.66) < 1e-6);

  // Tilt below the blend band crossfades continuously; returning above it is opaque.
  const hostWrapper = viscaMap.parentElement as HTMLElement;
  assert.equal(hostWrapper.style.opacity, "1");

  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0.11 } }),
    );
  });
  assert.equal(hostWrapper.style.opacity, "0.5");
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0.66 } }),
    );
  });
  assert.equal(hostWrapper.style.opacity, "1");

  // Wheel events inside 3D overlay still do not leak to Leaflet
  let leakedWheel = 0;
  container.addEventListener("wheel", () => {
    leakedWheel += 1;
  });
  viscaMap.dispatchEvent(new dom.window.WheelEvent("wheel", { bubbles: true, cancelable: true }));
  assert.equal(leakedWheel, 0, "wheel events inside 3D overlay must not leak to Leaflet");

  // Keyboard walk events (WASD / Arrows / Shift / keyup) MUST propagate to window!
  const windowWalkKeysDown: string[] = [];
  const windowWalkKeysUp: string[] = [];
  const onWinDown = (e: KeyboardEvent) => windowWalkKeysDown.push(e.key);
  const onWinUp = (e: KeyboardEvent) => windowWalkKeysUp.push(e.key);
  dom.window.addEventListener("keydown", onWinDown);
  dom.window.addEventListener("keyup", onWinUp);
  viscaMap.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "w", bubbles: true }));
  viscaMap.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  viscaMap.dispatchEvent(new dom.window.KeyboardEvent("keyup", { key: "w", bubbles: true }));
  dom.window.removeEventListener("keydown", onWinDown);
  dom.window.removeEventListener("keyup", onWinUp);
  assert.deepEqual(windowWalkKeysDown, ["w", "ArrowUp"]);
  assert.deepEqual(windowWalkKeysUp, ["w"]);

  // Projected label click & search selection sync
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-select", { detail: { id: "does-not-exist" } }),
    );
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-select", { detail: { id: "lib" } }),
    );
  });
  assert.deepEqual(selectedIds, ["lib"]);

  await renderControl({ selectedFacility: TEST_FACILITIES[0] });
  assert.equal(focusCalls.length, 0);

  await renderControl({ selectedFacility: TEST_FACILITIES[1] });
  assert.deepEqual(focusCalls, [{ lat: 10.7445, lng: 124.7932, id: "gym" }]);

  await renderControl({ selectedFacility: OFF_CAMPUS_FACILITY });
  assert.equal(focusCalls.length, 1);

  // Refilter without remounting the renderer. Removed pins must no longer be selectable.
  const pinUpdates: string[][] = [];
  Object.assign(viscaMap, {
    setFacilities: (items: { id: string }[]) => pinUpdates.push(items.map(item => item.id)),
  });
  await renderControl({ facilities: [TEST_FACILITIES[1]], selectedFacility: null });
  await act(async () => {
    for (const id of ["lib", "gym"]) {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-select", { detail: { id } }));
    }
  });
  assert.deepEqual(selectedIds, ["lib", "gym"]);
  await renderControl({ facilities: [] });
  assert.deepEqual(pinUpdates, [["gym"], []]);
  assert.equal(startCalls.length, 1);

  // Element auto-exit when tilted flat: aligns Leaflet and exits immediately
  const exitMpp = zoomToMetersPerPixel(10.7445, 17);
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-align", {
        detail: { lat: 10.7445, lng: 124.7932, mpp: exitMpp },
      }),
    );
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0 } }),
    );
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-exit", {
        detail: { lat: 10.7445, lng: 124.7932, mpp: exitMpp },
      }),
    );
  });
  assert.equal(container.querySelector("visca-map"), null);
  assert.equal(container.dataset.campus3dActive, undefined);
  assert.equal(getMap().dragging.enabled(), true);
  assert.equal(getMap().touchZoom.enabled(), true);
  assert.equal(getMap().keyboard.enabled(), true);
  assert.equal(visibilityChanges.at(-1), false);
  assert.ok(Math.abs(getMap().getCenter().lat - 10.7445) < 1e-4);
  assert.ok(Math.abs(getMap().getZoom() - 17) < 0.05);
});

test("right-drag orbits from 2D and follows the same pointer after startup", async (t) => {
  const { dom, getMap, startCalls, setTiltCalls } = await setup3dFixture(t, {
    registerElementUpfront: true, reducedMotion: true,
  });
  const container = getMap().getContainer();
  const drag = (name: string, x: number, y: number) => new dom.window.MouseEvent(name, {
    button: 2, bubbles: true, cancelable: true, clientX: x, clientY: y,
  });
  await act(async () => {
    container.dispatchEvent(drag("mousedown", 100, 250));
    dom.window.dispatchEvent(drag("mousemove", 150, 200));
  });
  assert.equal(startCalls.length, 1);
  assert.ok(Math.abs((startCalls[0].options.initialBearing ?? 0) - 0.325) < 1e-6);
  assert.ok(Math.abs(startCalls[0].options.initialTilt - 0.275) < 1e-6);
  const el = container.querySelector("visca-map")!;
  const bearings: number[] = [];
  Object.assign(el, { setBearing: (angle: number) => bearings.push(angle) });
  await act(async () => {
    el.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    dom.window.dispatchEvent(drag("mousemove", 200, 150));
    dom.window.dispatchEvent(drag("mouseup", 200, 150));
  });
  assert.ok(Math.abs(bearings[0] - 0.65) < 1e-6);
  assert.ok(Math.abs(setTiltCalls[0] - 0.55) < 1e-6);
});

const settleWait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function pointerEvent(win: Window & typeof globalThis, type: string, pointerId: number) {
  const event = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  return event;
}

async function enterActive3d(
  t: TestContext,
  reducedMotion: boolean,
  move: { x: number; y: number } = { x: 140, y: 220 },
) {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion,
    center: [10.744, 124.792],
    zoom: 18,
    zoomSnap: 0,
  });
  const { dom, getMap } = fixture;
  const container = getMap().getContainer();
  const rightDrag = (type: string, x: number, y: number) =>
    new dom.window.MouseEvent(type, { button: 2, bubbles: true, cancelable: true, clientX: x, clientY: y });
  await act(async () => {
    container.dispatchEvent(rightDrag("mousedown", 100, 260));
    dom.window.dispatchEvent(rightDrag("mousemove", move.x, move.y));
    await Promise.resolve();
  });
  const viscaMap = container.querySelector("visca-map")!;
  assert(viscaMap);
  const hostWrapper = viscaMap.parentElement as HTMLElement;
  const tilt = (value: number) =>
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: value } }));
  const camera = (detail: ViscaMapCameraDetail) =>
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-camera", { detail }));
  return { ...fixture, container, viscaMap, hostWrapper, rightDrag, tilt, camera };
}

test("a grip key arriving as the first frame becomes ready cannot strand the fade", async (t) => {
  const { dom, getMap, setTiltCalls } = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
  });
  const grip = dom.window.document.querySelector('[data-map-control="campus-tilt-grip"]')!;
  const press = (key: string) =>
    grip.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  await act(async () => { press("ArrowUp"); });
  const view = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    view.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    press("ArrowDown");
  });
  assert.equal(setTiltCalls.at(-1), 0.18);
  await settleWait(260);
  assert.equal(setTiltCalls.at(-1), TILT_BLEND_RADIANS);
  assert.equal(view.parentElement?.style.opacity, "1");
});

test("a paused partial tilt crossfades with a synced Leaflet map, then settles up to full 3D or exits flat", async (t) => {
  const { dom, getMap, container, viscaMap, hostWrapper, rightDrag, tilt, camera, setTiltCalls, getExitCalls } =
    await enterActive3d(t, false);
  assert.equal(hostWrapper.style.opacity, "0", "Leaflet stays the only visible map until the first 3D frame");

  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    dom.window.dispatchEvent(rightDrag("mouseup", 140, 220));
  });
  assert.equal(hostWrapper.style.opacity, "1");
  assert.equal(hostWrapper.style.transitionDuration, "180ms", "first 3D frame fades in");

  await act(async () => tilt(0.11));
  assert.equal(hostWrapper.style.opacity, "0.5", "tilt drives a continuous crossfade");
  assert.equal(hostWrapper.style.transitionDuration, "0ms", "angle-driven blend never lags behind tilt");

  for (let i = 0; i < 4; i += 1) {
    const pose = { lat: 10.7442 + i * 1e-4, lng: 124.7931 + i * 1e-4, mpp: 0.4, bearing: 0.2 * (i + 1), tilt: 0.11 };
    await act(async () => camera(pose));
    assert.ok(
      Math.abs(Number(container.dataset.campusBearing) - pose.bearing) < 1e-6,
      `frame ${i}: visible Leaflet turns with the 3D view`,
    );
    assert.ok(Math.abs(getMap().getCenter().lat - pose.lat) < 1e-6, `frame ${i}: Leaflet pans with 3D`);
    assert.ok(Math.abs(getMap().getCenter().lng - pose.lng) < 1e-6);
  }
  const callsBeforeSettle = setTiltCalls.length;
  await settleWait(520);
  assert.ok(setTiltCalls.length > callsBeforeSettle + 1, "settle eases over several frames");
  assert.equal(setTiltCalls.at(-1), TILT_BLEND_RADIANS);
  for (let i = callsBeforeSettle + 1; i < setTiltCalls.length; i += 1) {
    assert.ok(setTiltCalls[i] >= setTiltCalls[i - 1], "settle eases monotonically toward 3D");
  }
  assert.equal(hostWrapper.style.opacity, "1");
  assert.equal(getExitCalls(), 0);

  await act(async () => tilt(0.08));
  assert.ok(Number(hostWrapper.style.opacity) > 0 && Number(hostWrapper.style.opacity) < 0.5);
  await settleWait(220);
  assert.equal(getExitCalls(), 1, "a low paused tilt uses the normal flat exit");
  assert.equal(setTiltCalls.at(-1), TILT_BLEND_RADIANS, "flat exit leaves tilt to the renderer");

  const finalPose = { lat: 10.7446, lng: 124.7936, mpp: zoomToMetersPerPixel(10.7446, 17), bearing: 0.7 };
  await act(async () => {
    tilt(0);
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-exit", { detail: finalPose }));
  });
  assert.equal(container.querySelector("visca-map"), null, "flat exit hands off immediately without a fade");
  assert.equal(container.dataset.campus3dActive, undefined);
  assert.ok(Math.abs(Number(container.dataset.campusBearing) - 0.7) < 1e-6);
  assert.ok(Math.abs(getMap().getCenter().lat - finalPose.lat) < 1e-6);
  assert.ok(Math.abs(getMap().getCenter().lng - finalPose.lng) < 1e-6);
  assert.ok(Math.abs(getMap().getZoom() - 17) < 0.05);
});

test("held pointers block settling, release settles at once, and new input interrupts an easing settle", async (t) => {
  const { dom, viscaMap, hostWrapper, rightDrag, tilt, setTiltCalls, getExitCalls, getControlRenderCount } =
    await enterActive3d(t, false);
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    dom.window.dispatchEvent(rightDrag("mouseup", 140, 220));
  });

  const renders = getControlRenderCount();
  await act(async () => {
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 7));
    tilt(0.15);
  });
  await settleWait(260);
  const callsWhileHeld = setTiltCalls.length;
  assert.equal(getExitCalls(), 0);
  assert.notEqual(setTiltCalls.at(-1), TILT_BLEND_RADIANS, "continuous tilt is never hijacked while held");
  assert.equal(hostWrapper.style.opacity, String(computeCampus3dOpacity({ ready: true, phase: "active", tilt: 0.15 })));

  dom.window.dispatchEvent(pointerEvent(dom.window, "pointerup", 7));
  await settleWait(60);
  assert.ok(setTiltCalls.length > callsWhileHeld, "release starts the settle without the idle delay");
  const lastEased = setTiltCalls.at(-1)!;
  assert.ok(lastEased > 0.15 && lastEased < TILT_BLEND_RADIANS);

  await act(async () => tilt(0.5));
  const callsAfterInterrupt = setTiltCalls.length;
  await settleWait(320);
  assert.equal(setTiltCalls.length, callsAfterInterrupt, "a new tilt above the band cancels the settle");
  assert.equal(hostWrapper.style.opacity, "1");

  await act(async () => {
    tilt(0.17);
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 8));
  });
  await settleWait(260);
  assert.equal(setTiltCalls.length, callsAfterInterrupt, "a new grab on the 3D view cancels the pending settle");
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await settleWait(320);
  assert.equal(setTiltCalls.at(-1), TILT_BLEND_RADIANS, "window blur releases stuck pointers and settles");
  assert.equal(getControlRenderCount(), renders, "settling never rerenders React");
});

test("reduced motion settles without easing; first load and restore settle out of the blend band", async (t) => {
  {
    const { dom, viscaMap, hostWrapper, rightDrag, tilt, setTiltCalls, getExitCalls, cleanup } =
      await enterActive3d(t, true);
    await act(async () => {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
      dom.window.dispatchEvent(rightDrag("mouseup", 140, 220));
    });
    assert.equal(hostWrapper.style.transitionDuration, "0ms");
    const before = setTiltCalls.length;
    await act(async () => tilt(0.15));
    await settleWait(200);
    assert.deepEqual(setTiltCalls.slice(before), [TILT_BLEND_RADIANS], "one jump, no easing frames");
    assert.equal(hostWrapper.style.opacity, "1");
    assert.equal(getExitCalls(), 0);
    await cleanup();
  }

  {
    // Released at a low tilt before the renderer was ready: the first frame exits flat.
    const { dom, viscaMap, rightDrag, startCalls, getExitCalls, cleanup } =
      await enterActive3d(t, false, { x: 112, y: 245 });
    assert.ok(startCalls[0].options.initialTilt < TILT_SETTLE_SPLIT_RADIANS);
    await act(async () => {
      dom.window.dispatchEvent(rightDrag("mouseup", 112, 245));
    });
    assert.equal(getExitCalls(), 0, "nothing to settle before the first frame");
    await act(async () => {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    });
    assert.equal(getExitCalls(), 1, "first ready frame exits a low paused tilt");
    await cleanup();
  }

  {
    const entries = new Map<string, string>();
    saveCampusCamera(
      { lat: 10.7452, lng: 124.7948, mpp: 0.4, bearing: 0.9, tilt: 0.15 },
      {
        getItem: (k: string) => entries.get(k) ?? null,
        setItem: (k: string, v: string) => void entries.set(k, v),
        removeItem: (k: string) => void entries.delete(k),
      },
    );
    const restored = await setup3dFixture(t, {
      registerElementUpfront: true,
      reducedMotion: true,
      center: [10.744, 124.792],
      zoom: 18,
      zoomSnap: 0,
      initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: entries.get(CAMPUS_CAMERA_STORAGE_KEY)! },
    });
    await act(async () => {
      await Promise.resolve();
    });
    const viscaMap = restored.getMap().getContainer().querySelector("visca-map");
    assert(viscaMap, "saved tilted camera restores 3D");
    assert.ok(Math.abs(restored.startCalls[0].options.initialTilt - 0.15) < 1e-6);
    assert.ok(Math.abs((restored.startCalls[0].options.initialBearing ?? 0) - 0.9) < 1e-6);
    await act(async () => {
      viscaMap.dispatchEvent(new restored.dom.window.CustomEvent("visca-map-ready"));
    });
    assert.deepEqual(restored.setTiltCalls, [TILT_BLEND_RADIANS], "restored blend tilt settles up, heading kept");
    assert.equal(restored.setBearingCalls.length, 0);
  }
});

test("reduced motion turned on inside 3D settles a low tilt flat at once and keeps the heading", async (t) => {
  const { dom, container, viscaMap, rightDrag, tilt, camera, setReducedMotion, getExitCalls, startCalls } =
    await enterActive3d(t, false);
  assert.equal(startCalls[0].options.reducedMotion, false);
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    dom.window.dispatchEvent(rightDrag("mouseup", 140, 220));
  });
  await setReducedMotion(true);
  await act(async () => {
    camera({ lat: 10.7443, lng: 124.7932, mpp: 0.4, bearing: 0.6, tilt: 0.08 });
    tilt(0.08);
  });
  await settleWait(220);
  assert.equal(getExitCalls(), 0, "no animated renderer exit");
  assert.equal(container.querySelector("visca-map"), null, "flat Leaflet takes over at once");
  assert.equal(container.dataset.campus3dActive, undefined);
  assert.ok(Math.abs(Number(container.dataset.campusBearing) - 0.6) < 1e-6, "heading kept");
});

async function enterGpsFollowing3d(t: TestContext) {
  const fixture = await enterActive3d(t, false);
  const { dom, getMap, viscaMap, rightDrag, camera, watchCallbacks } = fixture;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    dom.window.dispatchEvent(rightDrag("mouseup", 140, 220));
  });
  const safePose = { lat: 10.7443, lng: 124.7932, mpp: 0.4, bearing: 0.6, tilt: 0.6 };
  await act(async () => camera(safePose));
  const views: Array<[number, number]> = [];
  const map = getMap();
  const originalSetView = map.setView.bind(map);
  map.setView = ((...args: Parameters<typeof map.setView>) => {
    const [lat, lng] = args[0] as [number, number];
    views.push([lat, lng]);
    return originalSetView(...args);
  }) as typeof map.setView;
  const gps = { lat: 10.7464, lng: 124.7962 };
  const startFollow = async () => {
    await act(async () => {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }));
    });
    const [, watch] = [...watchCallbacks.entries()].at(-1)!;
    await act(async () => watch.success(makePosition(gps.lat, gps.lng, 8, Date.now(), 90)));
  };
  const leakedGps = () =>
    views.some(([lat, lng]) => Math.abs(lat - gps.lat) < 1e-6 && Math.abs(lng - gps.lng) < 1e-6);
  const storedGps = () => {
    const stored = readCampusCamera(dom.window.localStorage);
    return Boolean(stored && Math.abs(stored.lat - gps.lat) < 1e-6 && Math.abs(stored.lng - gps.lng) < 1e-6);
  };
  return { ...fixture, safePose, gps, views, startFollow, leakedGps, storedGps };
}

test("GPS follow keeps a partial tilt opaque and a low release returns flat to the last safe camera", async (t) => {
  const { dom, container, getMap, viscaMap, hostWrapper, tilt, getExitCalls, safePose, views, startFollow, leakedGps, storedGps } =
    await enterGpsFollowing3d(t);
  await startFollow();
  await act(async () => {
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 7));
    tilt(0.11);
  });
  assert.equal(hostWrapper.style.opacity, "1", "stale Leaflet never shows under GPS-followed 3D");
  await act(async () => tilt(0.08));
  assert.equal(hostWrapper.style.opacity, "1");
  dom.window.dispatchEvent(pointerEvent(dom.window, "pointerup", 7));
  await settleWait(260);
  assert.equal(getExitCalls(), 0, "no renderer GPS align/exit on automatic flat return");
  assert.equal(container.querySelector("visca-map"), null, "auto flat return hands off to Leaflet");
  assert.equal(leakedGps(), false, "Leaflet never centers on GPS");
  assert.equal(storedGps(), false, "GPS center never persisted");
  assert.ok(views.length > 0);
  assert.ok(Math.abs(getMap().getCenter().lat - safePose.lat) < 1e-6, "flat Leaflet uses the safe camera");
  assert.ok(Math.abs(getMap().getCenter().lng - safePose.lng) < 1e-6);
});

test("GPS follow high release settles up opaque; follow starting mid-blend turns opaque; user input restores the fade", async (t) => {
  const { dom, viscaMap, hostWrapper, tilt, camera, setTiltCalls, getExitCalls, startFollow, leakedGps, storedGps } =
    await enterGpsFollowing3d(t);
  await act(async () => {
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 7));
    tilt(0.11);
  });
  assert.equal(hostWrapper.style.opacity, "0.5", "normal angle fade before GPS");
  await startFollow();
  assert.equal(hostWrapper.style.opacity, "1", "follow starting mid-blend hides stale Leaflet");
  await act(async () => tilt(0.15));
  dom.window.dispatchEvent(pointerEvent(dom.window, "pointerup", 7));
  await settleWait(320);
  assert.equal(setTiltCalls.at(-1), TILT_BLEND_RADIANS, "high release still settles up");
  assert.equal(hostWrapper.style.opacity, "1");
  assert.equal(getExitCalls(), 0);
  assert.equal(leakedGps(), false);

  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: false, reason: "gesture" } }),
    );
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 8));
    tilt(0.11);
  });
  assert.equal(hostWrapper.style.opacity, "1", "still GPS-placed after follow stops");
  await act(async () => camera({ lat: 10.7445, lng: 124.7934, mpp: 0.4, bearing: 0.6, tilt: 0.11 }));
  assert.equal(hostWrapper.style.opacity, "0.5", "user camera input restores the normal fade");

  await act(async () => {
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerup", 8));
  });
  await startFollow();
  await act(async () => {
    viscaMap.dispatchEvent(pointerEvent(dom.window, "pointerdown", 9));
    tilt(0.08);
    dom.window.dispatchEvent(new dom.window.Event("pagehide"));
  });
  await settleWait(260);
  assert.equal(getExitCalls(), 0, "hidden page never runs a GPS exit");
  assert.equal(leakedGps(), false);
  assert.equal(storedGps(), false, "pagehide never persists the GPS pose");
});

test("Shift+drag up isolates Leaflet BoxZoom, streams setTilt, and calls el.exit() on release at flat", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    center: [10.7442, 124.7935],
    zoom: 17.5,
  });
  const { dom, getMap, startCalls, setTiltCalls, getExitCalls } = fixture;
  const container = getMap().getContainer();

  // Normal drag without Shift must NOT trigger 3D
  let plainMouseDownReached = 0;
  container.addEventListener("mousedown", () => {
    plainMouseDownReached += 1;
  });
  await act(async () => {
    container.dispatchEvent(
      new dom.window.MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 200,
        clientY: 300,
        shiftKey: false,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        clientX: 200,
        clientY: 220,
        shiftKey: false,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mouseup", { bubbles: true, clientX: 200, clientY: 220 }),
    );
  });
  assert.equal(plainMouseDownReached, 1);
  assert.equal(startCalls.length, 0);

  // Shift+drag DOWN does NOT enter 3D and isolates BoxZoom (no .leaflet-zoom-box)
  await act(async () => {
    container.dispatchEvent(
      new dom.window.MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 200,
        clientY: 300,
        shiftKey: true,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        clientX: 200,
        clientY: 340,
        shiftKey: true,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mouseup", { bubbles: true, clientX: 200, clientY: 340 }),
    );
  });
  assert.equal(startCalls.length, 0);
  assert.equal(container.querySelector(".leaflet-zoom-box"), null);

  // Shift+drag UP enters 3D, calls setTilt while dragging, then dragging back to flat & releasing calls el.exit()
  await act(async () => {
    container.dispatchEvent(
      new dom.window.MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 200,
        clientY: 300,
        shiftKey: true,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 250,
        shiftKey: true,
      }),
    );
    await Promise.resolve();
  });
  assert.equal(container.querySelector(".leaflet-zoom-box"), null);
  assert.equal(startCalls.length, 1);
  assert.ok(Math.abs(startCalls[0].options.initialTilt - 50 * 0.0055) < 1e-6);

  const viscaMap = container.querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // Drag higher -> setTilt increases; drag back down to flat (startY) -> setTilt(0); release -> el.exit()
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 200,
        shiftKey: true,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 300,
        shiftKey: true,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.MouseEvent("mouseup", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 300,
        shiftKey: true,
      }),
    );
  });

  assert.equal(setTiltCalls.length, 2);
  assert.ok(Math.abs(setTiltCalls[0] - 100 * 0.0055) < 1e-6);
  assert.equal(setTiltCalls[1], 0);
  assert.equal(getExitCalls(), 1, "releasing initial gesture at flat must call el.exit()");
});

test("a flat touch twist releases Leaflet's pinch before consuming touchend", async (t) => {
  const { dom, getMap, startCalls } = await setup3dFixture(t, {
    registerElementUpfront: true, reducedMotion: true,
  });
  const map = getMap();
  const target = map.getContainer();
  const zoom = map.touchZoom as typeof map.touchZoom & { _zooming?: boolean };
  const pair = (delta: number) => [
    { identifier: 1, clientX: 120, clientY: 250 - delta, target },
    { identifier: 2, clientX: 240, clientY: 250 + delta, target },
  ];
  await act(async () => {
    dispatchTouch(dom.window, target, "touchstart", pair(0));
    assert.equal(zoom._zooming, true);
    dispatchTouch(dom.window, target, "touchmove", pair(15));
    dispatchTouch(dom.window, target, "touchend", []);
  });
  assert.ok(Math.abs(Number(target.dataset.campusBearing)) > 0.1);
  assert.equal(zoom._zooming, false);
  assert.equal(map.dragging.enabled(), true);
  assert.equal(startCalls.length, 0);
});

test("a slow wide touch twist still rotates after the tilt classifier rejects it", async (t) => {
  const { dom, getMap, startCalls } = await setup3dFixture(t, {
    registerElementUpfront: true, reducedMotion: true,
  });
  const map = getMap();
  const target = map.getContainer();
  const pair = (delta: number) => [
    { identifier: 1, clientX: 90, clientY: 250 - delta, target },
    { identifier: 2, clientX: 270, clientY: 250 + delta, target },
  ];
  const point = (touch: { clientX: number; clientY: number }) => ({ x: touch.clientX, y: touch.clientY });
  const [startA, startB] = pair(0).map(point);
  const [rejectA, rejectB] = pair(8).map(point);
  assert.equal(classifyTwoFingerGesture(startA, startB, rejectA, rejectB), "reject");
  assert.ok(Math.atan2(rejectB.y - rejectA.y, rejectB.x - rejectA.x) < 0.11, "tilt rejects before the twist threshold");
  const zoom = map.getZoom();
  await act(async () => {
    dispatchTouch(dom.window, target, "touchstart", pair(0));
    for (let delta = 2; delta <= 24; delta += 2) {
      dispatchTouch(dom.window, target, "touchmove", pair(delta));
    }
    dispatchTouch(dom.window, target, "touchend", []);
  });
  await settleWait(40);
  assert.ok(Math.abs(Number(target.dataset.campusBearing)) > 0.1);
  assert.equal(map.getZoom(), zoom, "a pinch frame queued before the twist never lands");
  assert.equal(map.dragging.enabled(), true);
  assert.equal(startCalls.length, 0);
});

test("flat rotation keeps Leaflet interactive, ordinary scrolling stays flat and Shift-scroll cancels before ready", async (t) => {
  const { dom, getMap, startCalls } = await setup3dFixture(t, {
    registerElementUpfront: true, reducedMotion: true,
  });
  const map = getMap();
  const container = map.getContainer();
  const wheel = (x: number, y: number) => container.dispatchEvent(
    new dom.window.WheelEvent("wheel", { deltaX: x, deltaY: y, cancelable: true, bubbles: true }),
  );
  await act(async () => {
    wheel(-23.5, 0); wheel(0.25, 12.75); wheel(0.5, 17.5);
  });
  assert.equal(startCalls.length, 0);
  assert.equal(container.dataset.campusBearing, undefined);
  const key = (key: string, shiftKey = false) =>
    container.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
  await act(async () => { key("ArrowLeft", true); });
  assert.ok(Math.abs(Number(container.dataset.campusBearing) + Math.PI / 12) < 1e-7);
  await act(async () => { key("n"); });
  assert.equal(container.dataset.campusBearing, undefined);
  await act(async () => {
    // Slight vertical drift during a horizontal orbit must not start a 3D load.
    for (const [type, x, y] of [["mousedown", 100, 200], ["mousemove", 130, 198], ["mousemove", 180, 184], ["mouseup", 180, 184]] as const) {
      (type === "mousedown" ? container : dom.window).dispatchEvent(
        new dom.window.MouseEvent(type, { clientX: x, clientY: y, button: 2, cancelable: true, bubbles: true }),
      );
    }
  });
  const heading = Number(container.dataset.campusBearing);
  assert.ok(heading > 0);
  assert.equal(startCalls.length, 0);
  assert.ok(map.dragging.enabled());
  await act(async () => {
    container.dispatchEvent(new dom.window.WheelEvent("wheel", { ctrlKey: true, deltaY: 2 }));
    container.dispatchEvent(new dom.window.WheelEvent("wheel", { shiftKey: true, deltaY: -100 }));
  });
  const el = container.querySelector("visca-map")!;
  assert.equal(startCalls[0].options.initialBearing, heading);
  await act(async () => { container.dispatchEvent(new dom.window.WheelEvent("wheel", { shiftKey: true, deltaY: 150 })); });
  await act(async () => { el.dispatchEvent(new dom.window.CustomEvent("visca-map-ready")); });
  assert.equal(container.querySelector("visca-map"), null);
  assert.equal(map.dragging.enabled(), true);
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-map-control="campus-north"]')!.click(); });
  assert.equal(container.dataset.campusBearing, undefined);
});

test("Shift+wheel up blocks ContinuousZoomControl, consumes continuing wheel ticks during async load, and preserves normal wheel zoom", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: false,
    reducedMotion: true,
    center: [10.744, 124.792],
    zoom: 18,
  });
  const { dom, getMap, registerViscaMap, startCalls } = fixture;
  const container = getMap().getContainer();

  let bubbleWheelCount = 0;
  container.addEventListener("wheel", () => {
    bubbleWheelCount += 1;
  });

  // Normal wheel (no Shift) passes straight through to ContinuousZoomControl
  await act(async () => {
    container.dispatchEvent(
      new dom.window.WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: -100,
        shiftKey: false,
      }),
    );
  });
  assert.equal(bubbleWheelCount, 1);
  assert.equal(dom.window.document.querySelector('script[src="/visca-play/game.js"]'), null);

  // Shift+wheel DOWN while flat is isolated (does not zoom) and stays in 2D
  await act(async () => {
    container.dispatchEvent(
      new dom.window.WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: 120,
        shiftKey: true,
      }),
    );
  });
  assert.equal(bubbleWheelCount, 1, "Shift+wheel must not leak to ContinuousZoomControl");
  assert.equal(dom.window.document.querySelector('script[src="/visca-play/game.js"]'), null);

  // Shift+wheel UP starts async load; another Shift+wheel UP while loading accumulates initialTilt
  await act(async () => {
    container.dispatchEvent(
      new dom.window.WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: -100,
        shiftKey: true,
      }),
    );
    container.dispatchEvent(
      new dom.window.WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: -100,
        shiftKey: true,
      }),
    );
  });
  assert.equal(bubbleWheelCount, 1, "Shift+wheel ticks must not reach Leaflet zoom");

  const script = dom.window.document.querySelector(
    'script[src="/visca-play/game.js"]',
  ) as HTMLScriptElement;
  assert(script);

  await act(async () => {
    registerViscaMap();
    script.onload?.(new dom.window.Event("load"));
    await Promise.resolve();
  });
  assert.equal(startCalls.length, 1);
  assert.ok(
    Math.abs(startCalls[0].options.initialTilt - 0.44) < 1e-6,
    `expected accumulated Shift+wheel initialTilt 0.44, got ${startCalls[0].options.initialTilt}`,
  );
});

test("subtle tilt grip supports one-finger touch drag up, flat release cancel during load, and accessible keyboard control", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: false,
    reducedMotion: true,
  });
  const { dom, getMap, registerViscaMap, startCalls } = fixture;
  const container = getMap().getContainer();
  const grip = dom.window.document.querySelector(
    '[data-map-control="campus-tilt-grip"]',
  ) as HTMLElement;
  assert(grip);

  // One-finger touch drag UP on grip starts loading, then dragging back to flat & releasing cancels load
  await act(async () => {
    dispatchTouch(dom.window, grip, "touchstart", [
      { identifier: 1, clientX: 380, clientY: 300, target: grip },
    ]);
    dispatchTouch(dom.window, dom.window, "touchmove", [
      { identifier: 1, clientX: 380, clientY: 260, target: grip },
    ]);
  });

  const script = dom.window.document.querySelector(
    'script[src="/visca-play/game.js"]',
  ) as HTMLScriptElement;
  assert(script, "dragging tilt grip up should begin loading bundle");

  // Drag back down to flat and release BEFORE bundle loads -> cancels cleanly
  await act(async () => {
    dispatchTouch(dom.window, dom.window, "touchmove", [
      { identifier: 1, clientX: 380, clientY: 300, target: grip },
    ]);
    dispatchTouch(dom.window, dom.window, "touchend", []);
  });

  // Late script load after flat-release cancellation must not mount or start <visca-map>
  await act(async () => {
    registerViscaMap();
    script.onload?.(new dom.window.Event("load"));
    await Promise.resolve();
  });
  assert.equal(startCalls.length, 0);
  assert.equal(container.querySelector("visca-map"), null);
  assert.equal(getMap().dragging.enabled(), true);

  // Keyboard ArrowUp on focused tilt grip enters 3D cleanly
  await act(async () => {
    grip.focus();
    grip.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  assert.equal(startCalls.length, 1);
  assert.equal(startCalls[0].options.initialTilt, KEYBOARD_ENTRY_TILT);

  // WebGL error fallback keeps 2D and tilt grip usable
  const viscaMap = container.querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-error"));
  });
  assert.equal(container.querySelector("visca-map"), null);
  assert.equal(getMap().dragging.enabled(), true);
  assert(
    dom.window.document.querySelector('[data-map-control="campus-tilt-grip"]'),
    "tilt grip remains usable after WebGL failure",
  );
});

test("a new pan or zoom takes back the flat map before the worker presents a frame", async (t) => {
  const { dom, getMap } = await setup3dFixture(t, { registerElementUpfront: true });
  const map = getMap();
  const container = map.getContainer();
  for (const input of [
    new dom.window.MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true }),
    new dom.window.WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }),
    new dom.window.MouseEvent("pointerdown", { button: 2, bubbles: true, cancelable: true }),
  ]) {
    await act(async () => {
      container.dispatchEvent(new dom.window.WheelEvent("wheel", { shiftKey: true, deltaY: -120 }));
    });
    const pending = container.querySelector("visca-map")!;
    assert.ok(pending);
    await act(async () => { container.dispatchEvent(input); });
    assert.equal(map.dragging.enabled(), true);
    assert.equal(pending.isConnected, false);
    await act(async () => { pending.dispatchEvent(new dom.window.CustomEvent("visca-map-ready")); });
    assert.equal(container.dataset.campus3dActive, undefined);
  }
});

test("loading Cancel button aborts late load cleanly", async (t) => {
  const fixture = await setup3dFixture(t, { registerElementUpfront: false });
  const { dom, getMap, registerViscaMap, startCalls } = fixture;

  // Trigger via global accessible shortcut Shift+ArrowUp
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

  const script = dom.window.document.querySelector(
    'script[src="/visca-play/game.js"]',
  ) as HTMLScriptElement;
  assert(script);

  const cancelButton = dom.window.document.querySelector(
    '[data-map-control="campus-3d-loading"] button',
  ) as HTMLButtonElement | null;
  assert(cancelButton, "Cancel button should be visible while loading");

  await act(async () => {
    cancelButton.click();
  });

  await act(async () => {
    registerViscaMap();
    script.onload?.(new dom.window.Event("load"));
    await Promise.resolve();
  });
  assert.equal(startCalls.length, 0);
  assert.equal(getMap().getContainer().querySelector("visca-map"), null);
});

test("GPS follow validates fixes, handles denial, reuses active geo, and prevents leaks", async (t) => {
  const fixture = await setup3dFixture(t, { registerElementUpfront: true, reducedMotion: true });
  const { dom, getMap, renderControl, gpsCalls, watchCallbacks, clearedWatchIds } = fixture;

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // No watchPosition before explicit Follow tap
  assert.equal(watchCallbacks.size, 0);

  // Explicit Follow tap with inactive geo -> opens own watchPosition
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  assert.equal(watchCallbacks.size, 1);
  const [watchId, watch] = [...watchCallbacks.entries()][0];

  // Poor accuracy & stale fixes are rejected; valid in-campus fix is forwarded
  await act(async () => {
    watch.success(makePosition(10.7442, 124.793, 250, Date.now()));
    watch.success(makePosition(10.7442, 124.793, 12, Date.now() - 120_000));
    watch.success(makePosition(10.7442, 124.793, 12, Date.now(), 45));
  });
  assert.deepEqual(gpsCalls, [{ lat: 10.7442, lng: 124.793, accuracy: 12, heading: 45 }]);

  // Permission denial stops follow and clears watch cleanly
  await act(async () => {
    watch.error?.({
      code: 1,
      message: "denied",
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    } as GeolocationPositionError);
  });
  assert.deepEqual(clearedWatchIds, [watchId]);
  assert.equal(gpsCalls.at(-1), null);

  // When geo.isTracking is already active, Follow reuses geo without opening a duplicate watch
  const sharedPos = makePosition(10.7438, 124.7945, 9, Date.now());
  await renderControl({
    geo: {
      position: sharedPos,
      heading: 180,
      error: null,
      isTracking: true,
      isSupported: true,
    },
  });
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  assert.equal(watchCallbacks.size, 0, "should reuse existing opt-in geo without duplicate watch");
  assert.deepEqual(gpsCalls.at(-1), {
    lat: 10.7438,
    lng: 124.7945,
    accuracy: 9,
    heading: 180,
  });

  // Visibility hidden tears down 3D immediately so nothing runs in background
  Object.defineProperty(dom.window.document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
  });
  assert.equal(getMap().getContainer().querySelector("visca-map"), null);
});

test("Shift+ArrowUp and Escape respect open modals/inputs, and disabled priority (navigation/loading/error) tears down 3D", async (t) => {
  const fixture = await setup3dFixture(t, { registerElementUpfront: true, reducedMotion: true });
  const { dom, getMap, renderControl, startCalls, getExitCalls } = fixture;

  // Shift+ArrowUp inside input or with open modal must NOT enter 3D
  const input = dom.window.document.createElement("input");
  dom.window.document.body.append(input);
  await act(async () => {
    input.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(startCalls.length, 0);

  await renderControl({ hasOpenAppModal: true });
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(startCalls.length, 0);

  // Enter via Shift+ArrowUp when no modal/input is active
  await renderControl({ hasOpenAppModal: false });
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  assert(viscaMap);
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // Escape while an app modal/sheet is open must NOT exit 3D
  await renderControl({ hasOpenAppModal: true });
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(getExitCalls(), 0);

  // Escape inside an input must NOT exit 3D
  await renderControl({ hasOpenAppModal: false });
  await act(async () => {
    input.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(getExitCalls(), 0);

  // Escape when no modal/input is active calls element.exit() without leaking to document
  let docEscapeLeaked = 0;
  const onDocEsc = (e: KeyboardEvent) => {
    if (e.key === "Escape") docEscapeLeaked += 1;
  };
  dom.window.document.addEventListener("keydown", onDocEsc);
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  dom.window.document.removeEventListener("keydown", onDocEsc);
  assert.equal(getExitCalls(), 1);
  assert.equal(docEscapeLeaked, 0, "handled Escape on 3D overlay should not leak to document");

  // Navigation / loading / error taking priority (`disabled: true`) tears down 3D immediately and hides tilt grip
  await renderControl({ disabled: true });
  assert.equal(getMap().getContainer().querySelector("visca-map"), null);
  assert.equal(dom.window.document.querySelector('[data-map-control="campus-tilt-grip"]'), null);
});

test("home page wires Campus3dControl with navigation priority and visibility sync", async () => {
  const pageSource = await readFile(
    new URL("../../app/(student)/page.tsx", import.meta.url),
    "utf8",
  );

  assert.match(pageSource, /Campus3dControl = dynamic/);
  assert.match(pageSource, /<Campus3dControl[\s\S]*disabled=\{navigationOwnsViewport/);
  assert.match(pageSource, /data-map-control="submit-location"/);
   assert.doesNotMatch(pageSource, /is3dVisible && "hidden"/);
   assert.match(pageSource, /<Campus3dControl\s+facilities=\{filtered\}/);
});

test("camera persistence helpers enforce deep-link/route guards, debounce, flush, and cancel", () => {
  assert.equal(hasExplicitMapDeepLink(""), false);
  assert.equal(hasExplicitMapDeepLink("?category=academic&q=lib&boarding=1&guide=1"), false);
  assert.equal(hasExplicitMapDeepLink("?facility=lib"), true);
  assert.equal(hasExplicitMapDeepLink("?boardingHouse=bh-1"), true);
  assert.equal(hasExplicitMapDeepLink("?navigate=1"), true);

  assert.equal(
    shouldRestore3dCamera({
      lat: 10.744,
      lng: 124.794,
      mpp: 0.5,
      bearing: 0.4,
      tilt: 0,
    }),
    false,
  );
  assert.equal(
    shouldRestore3dCamera({
      lat: 10.744,
      lng: 124.794,
      mpp: 0.5,
      bearing: 0.4,
      tilt: 0.5,
    }),
    true,
  );

  const mem = new Map<string, string>();
  const storage = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => {
      mem.set(key, value);
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
  };

  assert.equal(hasStoredNavigationRoute(storage, 1_700_000_000_000), false);
  storage.setItem(
    "vsu-smartmap-navigation",
    JSON.stringify({
      navStart: { lat: 10.744, lng: 124.792 },
      navEnd: { lat: 10.745, lng: 124.794 },
      destinationId: "lib",
      mode: "walking",
      origin: "manual",
      routeStartTime: 1_700_000_000_000 - 1_000,
    }),
  );
  assert.equal(hasStoredNavigationRoute(storage, 1_700_000_000_000), true);
  assert.equal(hasStoredNavigationRoute(storage, 1_700_000_000_000 + 3 * 60 * 60 * 1000), false);

  assert.equal(
    resolveInitialRestoreDecision({
      disabled: true,
      facilitiesCount: 0,
      selectedFacility: null,
      search: "",
      hasStoredRoute: false,
    }),
    "wait",
  );
  assert.equal(
    resolveInitialRestoreDecision({
      disabled: true,
      facilitiesCount: 2,
      selectedFacility: null,
      search: "",
      hasStoredRoute: false,
    }),
    "skip",
  );
  assert.equal(
    resolveInitialRestoreDecision({
      disabled: false,
      facilitiesCount: 2,
      selectedFacility: null,
      search: "?facility=lib",
      hasStoredRoute: false,
    }),
    "skip",
  );
  assert.equal(
    resolveInitialRestoreDecision({
      disabled: false,
      facilitiesCount: 2,
      selectedFacility: null,
      search: "",
      hasStoredRoute: true,
    }),
    "skip",
  );
  assert.equal(
    resolveInitialRestoreDecision({
      disabled: false,
      facilitiesCount: 2,
      selectedFacility: null,
      search: "",
      hasStoredRoute: false,
    }),
    "restore",
  );

  // Debounce coalesces rapid writes, flush writes immediately, saveNow cancels stale debounce
  const scheduled: Array<{ id: number; cb: () => void }> = [];
  const cleared: number[] = [];
  let nextTimerId = 1;
  let setItemCount = 0;
  const countingStorage = {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => {
      setItemCount += 1;
      mem.set(key, value);
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
  };

  const persistence = createCampusCameraPersistence({
    debounceMs: 250,
    storage: countingStorage,
    setTimer: (cb) => {
      const id = nextTimerId++;
      scheduled.push({ id, cb });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (handle) => {
      cleared.push(handle as unknown as number);
    },
  });

  const frame1: CampusCamera = {
    lat: 10.7441,
    lng: 124.7931,
    mpp: 0.52,
    bearing: 0.35,
    tilt: 0.55,
  };
  const frame2: CampusCamera = {
    lat: 10.7448,
    lng: 124.7942,
    mpp: 0.38,
    bearing: -1.24,
    tilt: 0.82,
  };

  assert.equal(persistence.schedule(frame1), true);
  assert.equal(persistence.schedule(frame2), true);
  assert.equal(setItemCount, 0, "rapid camera frames must be debounced");
  assert.equal(cleared.length, 1, "subsequent schedule must clear previous timer");
  assert.equal(persistence.hasPending(), true);

  // Invalid off-campus frame does not overwrite pending valid camera
  assert.equal(persistence.schedule({ ...frame2, lat: 10.678, lng: 124.801 }), false);
  assert.equal(persistence.flush(), true);
  assert.equal(setItemCount, 1);
  assert.deepEqual(readCampusCamera(countingStorage), frame2);

  // saveNow cancels pending debounced frame so stale 3D never overwrites flat exit
  assert.equal(persistence.schedule(frame2), true);
  const flat = buildFlatCameraFromView({ lat: 10.7448, lng: 124.7942, mpp: 0.38 });
  assert(flat);
  assert.equal(persistence.saveNow(flat), true);
  assert.equal(persistence.hasPending(), false);
  assert.deepEqual(readCampusCamera(countingStorage), {
    lat: 10.7448,
    lng: 124.7942,
    mpp: 0.38,
    bearing: 0,
    tilt: 0,
  });
});

test("visca-map-camera debounces, flushes on pagehide, and reload restores exact center, scale, tilt, and initialBearing even after initial loading", async (t) => {
  const savedCamera: ViscaMapCameraDetail = {
    lat: 10.7451,
    lng: 124.7944,
    mpp: 0.41,
    bearing: -1.37,
    tilt: 0.81,
  };

  let persistedRaw: string | null = null;
  {
    const fixture = await setup3dFixture(t, {
      registerElementUpfront: true,
      reducedMotion: true,
      center: [10.744, 124.792],
      zoom: 18,
      zoomSnap: 0,
    });
    const { dom, getMap } = fixture;

    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "ArrowUp",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });

    const viscaMap = getMap().getContainer().querySelector("visca-map")!;
    assert(viscaMap);
    await act(async () => {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    });

    // Rapid per-frame visca-map-camera events are debounced (not immediately written)
    await act(async () => {
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-camera", {
          detail: { lat: 10.7442, lng: 124.7931, mpp: 0.55, bearing: 0.2, tilt: 0.45 },
        }),
      );
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-camera", { detail: savedCamera }),
      );
    });
    assert.equal(
      dom.window.localStorage.getItem(CAMPUS_CAMERA_STORAGE_KEY),
      null,
      "camera save should be debounced until timer or lifecycle flush",
    );

    // pagehide flushes pending camera synchronously and tears down 3D
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.Event("pagehide"));
    });
    persistedRaw = dom.window.localStorage.getItem(CAMPUS_CAMERA_STORAGE_KEY);
    assert(persistedRaw, "pagehide must flush pending camera");
    assert.deepEqual(readCampusCamera(dom.window.localStorage), savedCamera);
    assert.equal(getMap().getContainer().querySelector("visca-map"), null);
    await fixture.cleanup();
  }

  // Simulate full reload: page starts with disabled=true & facilities=[] while loading, then finishes loading
  const reloaded = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    center: [MAP_DEFAULT_CENTER.lat, MAP_DEFAULT_CENTER.lng],
    zoom: 17,
    zoomSnap: 0,
    initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: persistedRaw! },
    initialProps: { disabled: true, facilities: [] },
  });

  // Still waiting during initial loading
  assert.equal(reloaded.startCalls.length, 0);

  // Facilities finish loading -> disabled flips false -> restores exact 3D camera
  await reloaded.renderControl({ disabled: false, facilities: TEST_FACILITIES });
  await act(async () => {
    await Promise.resolve();
  });

  assert.equal(reloaded.startCalls.length, 1);
  const startOpts = reloaded.startCalls[0].options;
  assert.equal(startOpts.lat, savedCamera.lat);
  assert.equal(startOpts.lng, savedCamera.lng);
  assert.equal(startOpts.mpp, savedCamera.mpp);
  assert.equal(startOpts.initialTilt, savedCamera.tilt);
  assert.equal(startOpts.initialBearing, savedCamera.bearing);

  // Underlying Leaflet map also matches center and scale (JSDOM snaps Leaflet zoom to integer since Browser.any3d=false)
  const restoredCenter = reloaded.getMap().getCenter();
  assert.ok(Math.abs(restoredCenter.lat - savedCamera.lat) < 1e-6);
  assert.ok(Math.abs(restoredCenter.lng - savedCamera.lng) < 1e-6);
  assert.ok(
    Math.abs(
      reloaded.getMap().getZoom() - metersPerPixelToZoom(savedCamera.lat, savedCamera.mpp),
    ) <= 0.5,
  );
  assert.equal(reloaded.watchCallbacks.size, 0, "restore must never start GPS follow");
});

test("unmount flushes pending 3D camera and navigating back restores exact pose without flattening", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    zoomSnap: 0,
  });
  const { dom, getMap, unmountControl, renderControl, startCalls } = fixture;

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });

  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", {
        detail: { lat: 10.7439, lng: 124.7951, mpp: 0.34, bearing: 2.15, tilt: 0.64 },
      }),
    );
  });

  // Unmount before debounce expires (simulates navigating away to another tab)
  await unmountControl();
  assert.deepEqual(readCampusCamera(dom.window.localStorage), {
    lat: 10.7439,
    lng: 124.7951,
    mpp: 0.34,
    bearing: 2.15,
    tilt: 0.64,
  });

  // Navigate back (remount fresh Campus3dControl)
  await renderControl();
  await act(async () => {
    await Promise.resolve();
  });

  assert.equal(startCalls.length, 2);
  const restored = startCalls[1].options;
  assert.equal(restored.lat, 10.7439);
  assert.equal(restored.lng, 124.7951);
  assert.equal(restored.mpp, 0.34);
  assert.equal(restored.initialTilt, 0.64);
  assert.equal(restored.initialBearing, 2.15);
});

test("visibility hide tears down 3D after flushing and returning to visible restores exact 3D camera", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    zoomSnap: 0,
  });
  const { dom, getMap, startCalls, watchCallbacks } = fixture;

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", {
        detail: { lat: 10.7453, lng: 124.7938, mpp: 0.47, bearing: -0.92, tilt: 0.58 },
      }),
    );
  });

  // Hide tab before debounce timer fires -> flushes and tears down WebGL
  Object.defineProperty(dom.window.document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
  });
  assert.equal(getMap().getContainer().querySelector("visca-map"), null);
  assert.deepEqual(readCampusCamera(dom.window.localStorage), {
    lat: 10.7453,
    lng: 124.7938,
    mpp: 0.47,
    bearing: -0.92,
    tilt: 0.58,
  });

  // Return to visible -> restores exact center, scale, tilt, bearing without GPS
  Object.defineProperty(dom.window.document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
    await Promise.resolve();
  });

  assert.equal(startCalls.length, 2);
  const resumed = startCalls[1].options;
  assert.equal(resumed.lat, 10.7453);
  assert.equal(resumed.lng, 124.7938);
  assert.equal(resumed.mpp, 0.47);
  assert.equal(resumed.initialTilt, 0.58);
  assert.equal(resumed.initialBearing, -0.92);
  assert.equal(watchCallbacks.size, 0);
});

test("intentional exit saves flat 2D, 2D user moves persist flat, and programmatic auto-centering is skipped", async (t) => {
  let flatRaw: string | null = null;
  {
    const fixture = await setup3dFixture(t, {
      registerElementUpfront: true,
      reducedMotion: true,
      center: [10.744, 124.792],
      zoom: 18,
      zoomSnap: 0,
    });
    const { dom, getMap } = fixture;

    // Enter 3D and emit an oblique rotated camera (pending in debounce)
    await act(async () => {
      dom.window.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          key: "ArrowUp",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });
    const viscaMap = getMap().getContainer().querySelector("visca-map")!;
    await act(async () => {
      viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-camera", {
          detail: { lat: 10.7446, lng: 124.7937, mpp: 0.44, bearing: 1.05, tilt: 0.72 },
        }),
      );
    });

    // Intentional exit immediately saves flat (tilt=0, bearing=0) and cancels pending 3D debounce
    const exitMpp = zoomToMetersPerPixel(10.7446, 17.5);
    await act(async () => {
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-exit", {
          detail: { lat: 10.7446, lng: 124.7937, mpp: exitMpp },
        }),
      );
    });
    assert.deepEqual(readCampusCamera(dom.window.localStorage), {
      lat: 10.7446,
      lng: 124.7937,
      mpp: exitMpp,
      bearing: 0,
      tilt: 0,
    });

    // Programmatic auto-centering in 2D (e.g. marker selection / GPS locate / route fit) must be skipped
    await act(async () => {
      getMap().setView([10.7462, 124.7961], 19, { animate: false });
      dom.window.dispatchEvent(new dom.window.Event("pagehide"));
    });
    assert.deepEqual(
      readCampusCamera(dom.window.localStorage),
      {
        lat: 10.7446,
        lng: 124.7937,
        mpp: exitMpp,
        bearing: 0,
        tilt: 0,
      },
      "programmatic map.setView must not overwrite saved camera",
    );

    // Genuine 2D user drag saves flat camera
    await act(async () => {
      getMap().fire("dragstart");
      getMap().setView([10.7454, 124.7948], 17, { animate: false });
      getMap().fire("dragend");
      dom.window.dispatchEvent(new dom.window.Event("pagehide"));
    });
    const afterDrag = readCampusCamera(dom.window.localStorage);
    assert(afterDrag);
    assert.ok(Math.abs(afterDrag.lat - 10.7454) < 1e-6);
    assert.ok(Math.abs(afterDrag.lng - 124.7948) < 1e-6);
    assert.ok(Math.abs(afterDrag.mpp - zoomToMetersPerPixel(10.7454, 17)) < 1e-6);
    assert.equal(afterDrag.bearing, 0);
    assert.equal(afterDrag.tilt, 0);

    // Genuine 2D ContinuousZoom move saves flat camera
    await act(async () => {
      getMap().setView([10.7458, 124.7952], 19, { animate: false });
      // Simulate ContinuousZoomControl move with { continuousZoom: true }
      getMap().fire("movestart");
      getMap().fire("move", { continuousZoom: true });
      getMap().fire("moveend");
      dom.window.dispatchEvent(new dom.window.Event("pagehide"));
    });
    const afterZoom = readCampusCamera(dom.window.localStorage);
    assert(afterZoom);
    assert.ok(Math.abs(afterZoom.lat - 10.7458) < 1e-6);
    assert.ok(Math.abs(afterZoom.lng - 124.7952) < 1e-6);
    assert.ok(Math.abs(afterZoom.mpp - zoomToMetersPerPixel(10.7458, 19)) < 1e-6);
    assert.equal(afterZoom.bearing, 0);
    assert.equal(afterZoom.tilt, 0);

    flatRaw = dom.window.localStorage.getItem(CAMPUS_CAMERA_STORAGE_KEY);
    await fixture.cleanup();
  }

  // Reloading a flat 2D saved camera restores exact 2D center/scale and does NOT load 3D
  const reloaded2d = await setup3dFixture(t, {
    registerElementUpfront: false,
    reducedMotion: true,
    center: [MAP_DEFAULT_CENTER.lat, MAP_DEFAULT_CENTER.lng],
    zoom: 16,
    zoomSnap: 0,
    initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: flatRaw! },
  });

  assert.equal(reloaded2d.startCalls.length, 0);
  assert.equal(
    reloaded2d.dom.window.document.querySelector('script[src="/visca-play/game.js"]'),
    null,
    "flat 2D restore must not lazy-load 3D bundle",
  );
  assert.ok(Math.abs(reloaded2d.getMap().getCenter().lat - 10.7458) < 1e-6);
  assert.ok(Math.abs(reloaded2d.getMap().getCenter().lng - 124.7952) < 1e-6);
  assert.ok(Math.abs(reloaded2d.getMap().getZoom() - 19) < 1e-4);
});

test("GPS follow never writes GPS coordinates and never restores follow on hide/return or exit", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    zoomSnap: 0,
  });
  const { dom, getMap, startCalls, watchCallbacks } = fixture;

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  const nonGpsPose: CampusCamera = {
    lat: 10.7438,
    lng: 124.7946,
    mpp: 0.45,
    bearing: 0.65,
    tilt: 0.62,
  };
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", { detail: nonGpsPose }),
    );
  });

  // Enable GPS follow and receive a distinct live GPS fix
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  assert.equal(watchCallbacks.size, 1);
  const [, watch] = [...watchCallbacks.entries()][0];
  await act(async () => {
    watch.success(makePosition(10.7464, 124.7962, 10, Date.now(), 90));
    // Even if a camera event arrives while follow is active, it must be ignored
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", {
        detail: { lat: 10.7464, lng: 124.7962, mpp: 0.28, bearing: 1.5, tilt: 0.85 },
      }),
    );
  });

  // Hide and return -> restores pre-GPS pose, NOT GPS coordinates, and does NOT re-enable follow
  Object.defineProperty(dom.window.document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
  });
  assert.deepEqual(readCampusCamera(dom.window.localStorage), nonGpsPose);

  Object.defineProperty(dom.window.document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
    await Promise.resolve();
  });
  assert.equal(startCalls.length, 2);
  assert.equal(startCalls[1].options.lat, nonGpsPose.lat);
  assert.equal(startCalls[1].options.lng, nonGpsPose.lng);
  assert.equal(startCalls[1].options.initialBearing, nonGpsPose.bearing);
  assert.equal(startCalls[1].options.initialTilt, nonGpsPose.tilt);
  assert.equal(watchCallbacks.size, 0, "must never restore GPS follow watch");

  // Re-enable GPS follow, get GPS fix, then exit intentionally -> flattens pre-GPS pose without writing GPS coords
  const resumedMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    resumedMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
    resumedMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  const [, watch2] = [...watchCallbacks.entries()][0];
  await act(async () => {
    watch2.success(makePosition(10.7465, 124.7963, 8, Date.now(), 120));
    resumedMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-exit", {
        detail: { lat: 10.7465, lng: 124.7963, mpp: 0.28 },
      }),
    );
  });
  assert.deepEqual(readCampusCamera(dom.window.localStorage), {
    lat: nonGpsPose.lat,
    lng: nonGpsPose.lng,
    mpp: nonGpsPose.mpp,
    bearing: nonGpsPose.bearing,
    tilt: 0,
  });
});

test("saved camera restore never overrides explicit deep links, selected facilities, or active/stored routes", async (t) => {
  const savedTilted: CampusCamera = {
    lat: 10.7455,
    lng: 124.7955,
    mpp: 0.39,
    bearing: 1.1,
    tilt: 0.75,
  };
  const storageEntries = new Map<string, string>();
  const memStorage = {
    getItem: (k: string) => storageEntries.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storageEntries.set(k, v);
    },
    removeItem: (k: string) => {
      storageEntries.delete(k);
    },
  };
  saveCampusCamera(savedTilted, memStorage);
  const savedRaw = storageEntries.get(CAMPUS_CAMERA_STORAGE_KEY)!;

  const deepLinkUrls = [
    "https://smartmap.local/?facility=lib",
    "https://smartmap.local/?boardingHouse=bh-1",
    "https://smartmap.local/?navigate=1",
  ];

  for (const url of deepLinkUrls) {
    const fixture = await setup3dFixture(t, {
      registerElementUpfront: true,
      reducedMotion: true,
      center: [10.744, 124.792],
      zoom: 17,
      url,
      initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: savedRaw },
    });
    assert.equal(fixture.startCalls.length, 0, `${url} must not auto-start 3D`);
    assert.ok(
      Math.abs(fixture.getMap().getCenter().lat - 10.744) < 1e-6,
      `${url} must not override Leaflet center`,
    );
    await fixture.cleanup();
  }

  // Persisted navigation route in localStorage
  const storedRouteFixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    center: [10.744, 124.792],
    zoom: 17,
    initialStorage: {
      [CAMPUS_CAMERA_STORAGE_KEY]: savedRaw,
      "vsu-smartmap-navigation": JSON.stringify({
        navStart: { lat: 10.744, lng: 124.792 },
        navEnd: { lat: 10.745, lng: 124.794 },
        destinationId: "lib",
        mode: "walking",
        origin: "manual",
        routeStartTime: Date.now() - 5_000,
      }),
    },
  });
  assert.equal(storedRouteFixture.startCalls.length, 0);
  assert.ok(Math.abs(storedRouteFixture.getMap().getCenter().lat - 10.744) < 1e-6);
  await storedRouteFixture.cleanup();

  // Active selected facility on mount
  const selectedFixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    center: [10.744, 124.792],
    zoom: 17,
    initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: savedRaw },
    initialProps: { selectedFacility: TEST_FACILITIES[0] },
  });
  assert.equal(selectedFixture.startCalls.length, 0);
  assert.ok(Math.abs(selectedFixture.getMap().getCenter().lat - 10.744) < 1e-6);
  await selectedFixture.cleanup();

  // Active route owning viewport (`disabled: true` with loaded facilities) stays skipped even after route clears
  const activeRouteFixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    center: [10.744, 124.792],
    zoom: 17,
    initialStorage: { [CAMPUS_CAMERA_STORAGE_KEY]: savedRaw },
    initialProps: { disabled: true, facilities: TEST_FACILITIES },
  });
  assert.equal(activeRouteFixture.startCalls.length, 0);
  await activeRouteFixture.renderControl({ disabled: false });
  assert.equal(
    activeRouteFixture.startCalls.length,
    0,
    "clearing an active route must not unexpectedly jump back into a prior saved 3D view",
  );
  await activeRouteFixture.cleanup();
});

test("continuous visca-map-tilt, visca-map-camera, and drag gestures avoid hot-path React rerenders while preserving opacity, rotated plan, grip ARIA, persistence, and filters", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: false,
    center: [10.744, 124.792],
    zoom: 18,
    zoomSnap: 0,
  });
  const {
    dom,
    getMap,
    renderControl,
    setTiltCalls,
    setBearingCalls,
    setFacilitiesCalls,
    getControlRenderCount,
  } = fixture;
  const container = getMap().getContainer();

  // Start via right-drag so host drag continuation is active across ready.
  const rightDrag = (type: string, x: number, y: number) =>
    new dom.window.MouseEvent(type, {
      button: 2,
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    });

  await act(async () => {
    container.dispatchEvent(rightDrag("mousedown", 100, 260));
    dom.window.dispatchEvent(rightDrag("mousemove", 140, 220));
    await Promise.resolve();
  });

  const viscaMap = container.querySelector("visca-map")!;
  assert(viscaMap);
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // Initial ready must NOT redundantly call setFacilities when facilities/selection match start().
  assert.equal(setFacilitiesCalls.length, 0, "ready should not duplicate initial setFacilities");

  // 1. Continuous right-drag move stream across separate event turns: zero React rerenders.
  const rendersBeforeDrag = getControlRenderCount();
  for (let i = 1; i <= 10; i += 1) {
    await act(async () => {
      dom.window.dispatchEvent(rightDrag("mousemove", 140 + i * 6, 220 - i * 4));
    });
  }
  assert.equal(
    getControlRenderCount(),
    rendersBeforeDrag,
    "continuous right-drag move frames must not trigger React rerenders",
  );
  assert.equal(setBearingCalls.length, 10);
  assert.equal(setTiltCalls.length, 10);

  await act(async () => {
    dom.window.dispatchEvent(rightDrag("mouseup", 200, 180));
  });

  // 2. Continuous visca-map-tilt events across separate frames: zero React rerenders.
  const hostWrapper = viscaMap.parentElement as HTMLElement;
  const rendersBeforeTilt = getControlRenderCount();
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      const nextTilt = 0.2 + i * 0.06;
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: nextTilt } }),
      );
    });
  }
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0.11 } }),
    );
  });
  assert.equal(
    getControlRenderCount(),
    rendersBeforeTilt,
    "per-frame visca-map-tilt events must not trigger React rerenders",
  );
  assert.equal(hostWrapper.style.opacity, "0.5", "a partial tilt crossfades imperatively");

  // 3. Continuous visca-map-camera events (including rotated flat plan toggle): zero React rerenders.
  const finalCamera: ViscaMapCameraDetail = {
    lat: 10.7449,
    lng: 124.7941,
    mpp: 0.42,
    bearing: 0.65,
    tilt: 0,
  };
  const rendersBeforeCamera = getControlRenderCount();
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      viscaMap.dispatchEvent(
        new dom.window.CustomEvent("visca-map-camera", {
          detail: {
            lat: 10.744 + i * 0.00005,
            lng: 124.793 + i * 0.00005,
            mpp: 0.5 - i * 0.005,
            bearing: i % 2 === 0 ? 0.5 : 0.6,
            tilt: i % 2 === 0 ? 0 : 0.4,
          },
        }),
      );
    });
  }
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0 } }),
    );
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", { detail: finalCamera }),
    );
    // The underlying Leaflet map can now display the same heading.
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-tilt", { detail: { tilt: 0 } }),
    );
  });
  assert.equal(
    getControlRenderCount(),
    rendersBeforeCamera,
    "per-frame visca-map-camera events must not trigger React rerenders",
  );
  assert.equal(hostWrapper.style.opacity, "0", "a flat 3D view has fully handed off to Leaflet");
  assert.ok(
    Math.abs(Number(container.dataset.campusBearing) - finalCamera.bearing) < 1e-6,
    "the visible Leaflet map mirrors the rotated flat pose",
  );
  assert.ok(Math.abs(getMap().getCenter().lat - finalCamera.lat) < 1e-6);

  // Filter updates while active still update pins immediately.
  await renderControl({ facilities: [TEST_FACILITIES[0]] });
  assert.deepEqual(setFacilitiesCalls, [{ ids: ["lib"], selectedId: null }]);

  // Pagehide still flushes the exact latest camera pose.
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("pagehide"));
  });
  assert.deepEqual(readCampusCamera(dom.window.localStorage), finalCamera);
});

test("grip drag updates ARIA and thumb transform imperatively without hot-path React rerenders", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: false,
    reducedMotion: true,
  });
  const { dom, getControlRenderCount } = fixture;
  const grip = dom.window.document.querySelector(
    '[data-map-control="campus-tilt-grip"]',
  ) as HTMLElement;
  assert(grip);

  await act(async () => {
    dispatchTouch(dom.window, grip, "touchstart", [
      { identifier: 1, clientX: 360, clientY: 320, target: grip },
    ]);
    dispatchTouch(dom.window, dom.window, "touchmove", [
      { identifier: 1, clientX: 360, clientY: 280, target: grip },
    ]);
  });

  const rendersAfterCommit = getControlRenderCount();
  for (let i = 1; i <= 10; i += 1) {
    await act(async () => {
      dispatchTouch(dom.window, dom.window, "touchmove", [
        { identifier: 1, clientX: 360, clientY: 280 - i * 8, target: grip },
      ]);
    });
  }

  assert.equal(
    getControlRenderCount(),
    rendersAfterCommit,
    "continuing grip drag moves must not rerender React on each frame",
  );
  assert.equal(grip.getAttribute("aria-valuenow"), "38");
  assert.equal(grip.getAttribute("aria-valuetext"), "38 degrees tilt");
  const thumb = grip.querySelector("span span:last-child") as HTMLElement | null;
  assert(thumb);
  assert.equal(thumb.style.transform, "translateY(-13px)");

  await act(async () => {
    dispatchTouch(dom.window, dom.window, "touchend", []);
  });
});

test("createCampusCameraPersistence deduplicates identical pending frames without timer churn", () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };
  let scheduledCount = 0;
  let clearedCount = 0;
  let nextId = 1;
  const persistence = createCampusCameraPersistence({
    debounceMs: 250,
    storage,
    setTimer: () => {
      scheduledCount += 1;
      return nextId++ as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => {
      clearedCount += 1;
    },
  });

  const pose: CampusCamera = {
    lat: 10.7445,
    lng: 124.7935,
    mpp: 0.45,
    bearing: 0.2,
    tilt: 0.5,
  };
  assert.equal(persistence.schedule(pose), true);
  assert.equal(persistence.schedule({ ...pose }), true);
  assert.equal(persistence.schedule({ ...pose }), true);
  assert.equal(scheduledCount, 1, "identical pending frames should not churn timers");
  assert.equal(clearedCount, 0);

  // Distinct frame resets debounce normally.
  assert.equal(persistence.schedule({ ...pose, bearing: 0.35 }), true);
  assert.equal(scheduledCount, 2);
  assert.equal(clearedCount, 1);
  assert.equal(persistence.flush(), true);
  assert.deepEqual(readCampusCamera(storage), { ...pose, bearing: 0.35 });
});

test("host GPS continuity: shows validated shared opt-in geo on 3D entry & after pan without moving camera or creating watches, respects consent", async (t) => {
  const initialSharedPos = makePosition(10.7441, 124.7934, 10, Date.now(), 120);
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    zoomSnap: 0,
    initialProps: {
      geo: {
        position: initialSharedPos,
        heading: 120,
        error: null,
        isTracking: true,
        isSupported: true,
      },
    },
  });
  const { dom, getMap, renderControl, gpsCalls, watchCallbacks } = fixture;

  // Enter 3D without tapping Follow.
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // Validated shared opt-in geo is shown immediately without opening a watch.
  assert.equal(watchCallbacks.size, 0, "must not open unsolicited watch when reusing shared geo");
  assert.deepEqual(gpsCalls, [{ lat: 10.7441, lng: 124.7934, accuracy: 10, heading: 120 }]);

  // Passive shared-geo display must NOT mark camera as GPS-driven: manual pose persists cleanly.
  const manualPose: ViscaMapCameraDetail = {
    lat: 10.7439,
    lng: 124.7948,
    mpp: 0.44,
    bearing: 0.3,
    tilt: 0.55,
  };
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", { detail: manualPose }),
    );
  });

  // Subsequent shared opt-in geo updates continue passively while not following.
  const updatedSharedPos = makePosition(10.7443, 124.7936, 8, Date.now(), 135);
  await renderControl({
    geo: {
      position: updatedSharedPos,
      heading: 135,
      error: null,
      isTracking: true,
      isSupported: true,
    },
  });
  assert.equal(watchCallbacks.size, 0);
  assert.deepEqual(gpsCalls.at(-1), {
    lat: 10.7443,
    lng: 124.7936,
    accuracy: 8,
    heading: 135,
  });

  // Transient timeout error on shared geo must NOT erase the fresh displayed fix.
  const callsBeforeTimeout = gpsCalls.length;
  await renderControl({
    geo: {
      position: updatedSharedPos,
      heading: 135,
      error: {
        code: 3,
        message: "timeout",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError,
      isTracking: true,
      isSupported: true,
    },
  });
  assert.equal(
    gpsCalls.slice(callsBeforeTimeout).some((fix) => fix === null),
    false,
    "transient timeout on shared geo must not erase fresh fix",
  );

  // Enable Follow, then auto-stop via gesture { enabled: false, reason: "gesture" } ->
  // must keep marker visible and keep receiving passive shared-geo updates.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", {
        detail: { enabled: false, reason: "gesture" },
      }),
    );
  });
  assert.equal(watchCallbacks.size, 0);
  assert.notEqual(gpsCalls.at(-1), null, "gesture auto-stop must not clear shared-geo dot");

  const afterPanPos = makePosition(10.7444, 124.7937, 9, Date.now(), 150);
  await renderControl({
    geo: {
      position: afterPanPos,
      heading: 150,
      error: null,
      isTracking: true,
      isSupported: true,
    },
  });
  assert.deepEqual(gpsCalls.at(-1), {
    lat: 10.7444,
    lng: 124.7937,
    accuracy: 9,
    heading: 150,
  });

  // Off-campus shared fix clears immediately.
  await renderControl({
    geo: {
      position: makePosition(10.678, 124.801, 10, Date.now(), 90),
      heading: 90,
      error: null,
      isTracking: true,
      isSupported: true,
    },
  });
  assert.equal(gpsCalls.at(-1), null, "off-campus fix must clear immediately");

  // Turning off camera following must not turn off the shared location layer.
  await renderControl({
    geo: {
      position: makePosition(10.7445, 124.7938, 10, Date.now(), 90),
      heading: 90,
      error: null,
      isTracking: true,
      isSupported: true,
    },
  });
  assert.notEqual(gpsCalls.at(-1), null);
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: false } }),
    );
  });
  assert.notEqual(gpsCalls.at(-1), null, "shared location remains visible after unfollow");
  await renderControl({
    geo: { position: null, heading: null, error: null, isTracking: false, isSupported: true },
  });
  assert.equal(gpsCalls.at(-1), null, "disabling shared location clears immediately");

  // Manual camera pose (NOT GPS coords) is persisted on pagehide after manual pan.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-camera", { detail: manualPose }),
    );
    dom.window.dispatchEvent(new dom.window.Event("pagehide"));
  });
  assert.deepEqual(readCampusCamera(dom.window.localStorage), manualPose);
  assert.equal(watchCallbacks.size, 0);
});

test("host GPS continuity: pan preserves position updates, expiry stops stale watch, transient timeout preserves fresh fix, disable clears", async (t) => {
  const fixture = await setup3dFixture(t, {
    registerElementUpfront: true,
    reducedMotion: true,
    initialProps: {
      // Inactive tracking with leftover position must NOT show marker or start watch.
      geo: {
        position: makePosition(10.7441, 124.7934, 10, Date.now(), 45),
        heading: 45,
        error: null,
        isTracking: false,
        isSupported: true,
      },
    },
  });
  const { dom, getMap, gpsCalls, setFollowCalls, watchCallbacks, clearedWatchIds } = fixture;

  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowUp",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
  });
  const viscaMap = getMap().getContainer().querySelector("visca-map")!;
  await act(async () => {
    viscaMap.dispatchEvent(new dom.window.CustomEvent("visca-map-ready"));
  });

  // Consent guard: isTracking=false must never display leftover position or create watch.
  assert.equal(gpsCalls.length, 0);
  assert.equal(watchCallbacks.size, 0);

  // Tap Follow -> starts own watch -> deliver valid fix near expiry window (~45ms remaining).
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  assert.equal(watchCallbacks.size, 1);
  const [watchId1, watch1] = [...watchCallbacks.entries()][0];
  await act(async () => {
    watch1.success(
      makePosition(10.7442, 124.7931, 11, Date.now() - (MAX_CAMPUS_GPS_AGE_MS - 45), 60),
    );
  });
  assert.deepEqual(gpsCalls.at(-1), { lat: 10.7442, lng: 124.7931, accuracy: 11, heading: 60 });

  // Panning stops camera following without switching off the location dot.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", {
        detail: { enabled: false, reason: "gesture" },
      }),
    );
  });
  assert.deepEqual(clearedWatchIds, []);
  assert.equal(watchCallbacks.size, 1);
  assert.notEqual(gpsCalls.at(-1), null, "gesture auto-stop must retain fresh own fix");
  await act(async () => {
    watch1.success(makePosition(10.7445, 124.7932, 9, Date.now() - (MAX_CAMPUS_GPS_AGE_MS - 45), 80));
  });
  assert.equal(gpsCalls.at(-1)?.heading, 80, "post-pan fixes still update the dot");

  // ...and automatically expires it once MAX_CAMPUS_GPS_AGE_MS elapses.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 75));
  });
  assert.equal(gpsCalls.at(-1), null, "retained own fix must expire after MAX_CAMPUS_GPS_AGE_MS");
  assert.deepEqual(clearedWatchIds, [watchId1]);

  // Tap Follow again -> deliver fresh fix -> transient timeout must NOT erase fresh fix.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  const [watchId2, watch2] = [...watchCallbacks.entries()][0];
  await act(async () => {
    watch2.success(makePosition(10.7444, 124.7935, 10, Date.now(), 90));
  });
  const callsBeforeTransient = gpsCalls.length;
  await act(async () => {
    watch2.error?.({
      code: 3,
      message: "timeout",
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    } as GeolocationPositionError);
  });
  assert.deepEqual(clearedWatchIds, [watchId1, watchId2]);
  assert.equal(
    gpsCalls.slice(callsBeforeTransient).includes(null),
    false,
    "transient timeout must not erase a fresh fix",
  );
  assert.deepEqual(setFollowCalls, [false]);

  // Explicit disable clears immediately.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: false } }),
    );
  });
  assert.equal(gpsCalls.at(-1), null, "explicit disable must clear retained fix immediately");

  // Transient timeout with NO fresh fix clears cleanly.
  await act(async () => {
    viscaMap.dispatchEvent(
      new dom.window.CustomEvent("visca-map-follow", { detail: { enabled: true } }),
    );
  });
  const [, watch3] = [...watchCallbacks.entries()][0];
  const callsBeforeEmptyTimeout = gpsCalls.length;
  await act(async () => {
    watch3.error?.({
      code: 3,
      message: "timeout",
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    } as GeolocationPositionError);
  });
  assert.equal(gpsCalls.length, callsBeforeEmptyTimeout + 1);
  assert.equal(gpsCalls.at(-1), null);
});
