import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import type L from "leaflet";

interface LatLng {
  lat: number;
  lng: number;
}

interface Point2D {
  x: number;
  y: number;
}

const CAMPUS_ANCHORS: ReadonlyArray<{ name: string; pos: LatLng }> = [
  { name: "VSU Main Library", pos: { lat: 10.7452, lng: 124.7932 } },
  { name: "VSU Upper Campus", pos: { lat: 10.7463, lng: 124.7958 } },
  { name: "VSU Lower Gate", pos: { lat: 10.7436, lng: 124.7914 } },
];

const DEG_TO_RAD = Math.PI / 180;

// Independent Web Mercator oracle (512px world tile size, matching MapLibre GL JS).
function mercatorWorldPoint(lat: number, lng: number, mapLibreZoom: number): Point2D {
  const worldSize = 512 * 2 ** mapLibreZoom;
  const sinLat = Math.sin(lat * DEG_TO_RAD);
  const x = ((lng + 180) / 360) * worldSize;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize;
  return { x, y };
}

function parsePx(value: string | undefined | null): number {
  if (!value) return 0;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseCssTranslate(value: string | undefined | null): Point2D {
  if (!value || value === "none") return { x: 0, y: 0 };
  const parts = value.trim().split(/\s+/);
  return {
    x: parsePx(parts[0]),
    y: parts.length > 1 ? parsePx(parts[1]) : 0,
  };
}

function parseTransform2d(value: string | undefined | null): { x: number; y: number; scale: number } {
  if (!value || value === "none") return { x: 0, y: 0, scale: 1 };
  let x = 0;
  let y = 0;
  let scale = 1;
  const translate3d = value.match(
    /translate3d\(\s*([-\d.eE]+)px,\s*([-\d.eE]+)px,\s*[-\d.eE]+(?:px)?\s*\)/,
  );
  if (translate3d) {
    x = Number(translate3d[1]);
    y = Number(translate3d[2]);
  } else {
    const translate = value.match(
      /translate\(\s*([-\d.eE]+)px(?:,\s*([-\d.eE]+)px)?\s*\)/,
    );
    if (translate) {
      x = Number(translate[1]);
      y = translate[2] ? Number(translate[2]) : 0;
    }
  }
  const scaleMatch = value.match(/scale\(\s*([-\d.eE]+)\s*\)/);
  if (scaleMatch) {
    scale = Number(scaleMatch[1]);
  }
  return { x, y, scale };
}

function parseTransformOrigin(value: string | undefined | null): Point2D {
  if (!value) return { x: 0, y: 0 };
  const parts = value.trim().split(/\s+/);
  return {
    x: parsePx(parts[0]),
    y: parts.length > 1 ? parsePx(parts[1]) : 0,
  };
}

function parseRotateRad(value: string | undefined | null): number {
  if (!value || value === "none") return 0;
  const trimmed = value.trim();
  const numeric = Number.parseFloat(trimmed);
  if (!Number.isFinite(numeric)) return 0;
  if (trimmed.endsWith("deg")) return numeric * DEG_TO_RAD;
  return numeric;
}

function rotate2d(x: number, y: number, rad: number): Point2D {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: c * x - s * y, y: s * x + c * y };
}

function renderedBoxSize(el: HTMLElement): { width: number; height: number } {
  return {
    width: Math.max(parsePx(el.style.width), parsePx(el.style.minWidth)),
    height: Math.max(parsePx(el.style.height), parsePx(el.style.minHeight)),
  };
}

function readElementDomOffset(LModule: typeof L, el: HTMLElement): Point2D {
  const leafletPos = LModule.DomUtil.getPosition(el);
  let x = 0;
  let y = 0;
  if (el.style.transform && el.style.transform !== "none") {
    const parsed = parseTransform2d(el.style.transform);
    x = parsed.x;
    y = parsed.y;
  } else if (el.style.left || el.style.top) {
    x = parsePx(el.style.left);
    y = parsePx(el.style.top);
  }
  assert.ok(
    Math.abs(x - leafletPos.x) < 1e-6 && Math.abs(y - leafletPos.y) < 1e-6,
    `DOM transform offset (${x}, ${y}) must match Leaflet position (${leafletPos.x}, ${leafletPos.y})`,
  );
  const extraTranslate = parseCssTranslate(
    el.style.translate || el.style.getPropertyValue("translate"),
  );
  return { x: x + extraTranslate.x, y: y + extraTranslate.y };
}

function normalizeCenterInput(input: [number, number] | LatLng): LatLng {
  if (Array.isArray(input)) {
    return { lng: input[0], lat: input[1] };
  }
  return { lng: input.lng, lat: input.lat };
}

function attachRenderedSizeGetters(el: HTMLElement) {
  if (Object.getOwnPropertyDescriptor(el, "clientWidth")?.get) return;
  for (const prop of ["clientWidth", "offsetWidth"] as const) {
    Object.defineProperty(el, prop, {
      get: () => renderedBoxSize(el).width,
      configurable: true,
    });
  }
  for (const prop of ["clientHeight", "offsetHeight"] as const) {
    Object.defineProperty(el, prop, {
      get: () => renderedBoxSize(el).height,
      configurable: true,
    });
  }
}

class FakeMapLibreMap {
  readonly container: HTMLElement;
  readonly _canvas: HTMLCanvasElement;
  center: LatLng;
  zoom: number;
  viewportWidth = 0;
  viewportHeight = 0;
  resizeCount = 0;
  removed = false;
  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  private onceListeners = new Map<string, Set<(...args: unknown[]) => void>>();

  constructor(options: {
    container: HTMLElement;
    center: [number, number] | LatLng;
    zoom: number;
  }) {
    this.container = options.container;
    attachRenderedSizeGetters(this.container);
    this._canvas = this.container.ownerDocument.createElement("canvas");
    this.container.appendChild(this._canvas);
    this.center = normalizeCenterInput(options.center);
    this.zoom = options.zoom;
    this.syncCanvasSize();
  }

  private syncCanvasSize() {
    this.viewportWidth = this.container.clientWidth;
    this.viewportHeight = this.container.clientHeight;
    this._canvas.style.width = `${this.viewportWidth}px`;
    this._canvas.style.height = `${this.viewportHeight}px`;
    this._canvas.width = Math.round(this.viewportWidth);
    this._canvas.height = Math.round(this.viewportHeight);
  }

  getCanvas() {
    return this._canvas;
  }

  getStyle() {
    return { sources: {} };
  }

  setTransformConstrain(_fn: unknown) {
    // Bridge relaxes Web Mercator latitude clamp via this hook.
  }

  on(event: string, fn: (...args: unknown[]) => void) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return this;
  }

  once(event: string, fn: (...args: unknown[]) => void) {
    let set = this.onceListeners.get(event);
    if (!set) {
      set = new Set();
      this.onceListeners.set(event, set);
    }
    set.add(fn);
    return this;
  }

  off(event: string, fn: (...args: unknown[]) => void) {
    this.listeners.get(event)?.delete(fn);
    this.onceListeners.get(event)?.delete(fn);
    return this;
  }

  private emit(event: string) {
    for (const fn of this.listeners.get(event) ?? []) fn();
    const onces = this.onceListeners.get(event);
    if (onces && onces.size > 0) {
      this.onceListeners.delete(event);
      for (const fn of onces) fn();
    }
  }

  jumpTo(options: { center?: [number, number] | LatLng; zoom?: number }) {
    if (options.center !== undefined) {
      this.center = normalizeCenterInput(options.center);
    }
    if (options.zoom !== undefined) {
      this.zoom = options.zoom;
    }
    this.emit("moveend");
    return this;
  }

  resize() {
    this.resizeCount += 1;
    this.syncCanvasSize();
    return this;
  }

  // Simulates MapLibre GL JS's default trackResize ResizeObserver at frame paint.
  notifyResizeObserverIfChanged() {
    if (this.removed) return;
    if (
      Math.abs(this.container.clientWidth - this.viewportWidth) > 1e-6 ||
      Math.abs(this.container.clientHeight - this.viewportHeight) > 1e-6
    ) {
      this.resize();
    }
  }

  remove() {
    this.removed = true;
    this._canvas.remove();
    this.listeners.clear();
    this.onceListeners.clear();
  }

  project(pos: LatLng): Point2D {
    const worldCenter = mercatorWorldPoint(this.center.lat, this.center.lng, this.zoom);
    const worldPoint = mercatorWorldPoint(pos.lat, pos.lng, this.zoom);
    return {
      x: this.viewportWidth / 2 + (worldPoint.x - worldCenter.x),
      y: this.viewportHeight / 2 + (worldPoint.y - worldCenter.y),
    };
  }
}

function applyMapPaneTransform(map: L.Map, unrotatedContainerPt: Point2D): Point2D {
  const mapPane = map.getPane("mapPane")!;
  const rotateRad = parseRotateRad(mapPane.style.rotate);
  if (rotateRad === 0) return unrotatedContainerPt;
  const origin = parseTransformOrigin(mapPane.style.transformOrigin);
  const rotated = rotate2d(
    unrotatedContainerPt.x - origin.x,
    unrotatedContainerPt.y - origin.y,
    rotateRad,
  );
  return { x: origin.x + rotated.x, y: origin.y + rotated.y };
}

function glPointToViewportScreen(
  LModule: typeof L,
  map: L.Map,
  layerContainer: HTMLElement,
  glMap: FakeMapLibreMap,
  pos: LatLng,
): Point2D {
  const canvas = glMap.getCanvas();
  const pCanvas = glMap.project(pos);
  const canvasTransform = parseTransform2d(canvas.style.transform);
  const canvasOrigin = parseTransformOrigin(canvas.style.transformOrigin);
  const pContainer = {
    x: canvasOrigin.x + (pCanvas.x - canvasOrigin.x) * canvasTransform.scale + canvasTransform.x,
    y: canvasOrigin.y + (pCanvas.y - canvasOrigin.y) * canvasTransform.scale + canvasTransform.y,
  };
  const layerOffset = readElementDomOffset(LModule, layerContainer);
  const mapPaneOffset = readElementDomOffset(LModule, map.getPane("mapPane")!);
  const pUnrotated = {
    x: pContainer.x + layerOffset.x + mapPaneOffset.x,
    y: pContainer.y + layerOffset.y + mapPaneOffset.y,
  };
  return applyMapPaneTransform(map, pUnrotated);
}

function leafletExactPointToViewportScreen(map: L.Map, pos: LatLng): Point2D {
  const centerWorld = map.project(map.getCenter(), map.getZoom());
  const pointWorld = map.project([pos.lat, pos.lng], map.getZoom());
  const half = map.getSize().divideBy(2);
  return applyMapPaneTransform(map, {
    x: half.x + (pointWorld.x - centerWorld.x),
    y: half.y + (pointWorld.y - centerWorld.y),
  });
}

function leafletContainerPointToViewportScreen(map: L.Map, pos: LatLng): Point2D {
  const pt = map.latLngToContainerPoint([pos.lat, pos.lng]);
  return applyMapPaneTransform(map, { x: pt.x, y: pt.y });
}

function markerDomToViewportScreen(LModule: typeof L, map: L.Map, marker: L.Marker): Point2D {
  const el = marker.getElement();
  assert.ok(el, "marker element must exist");
  const markerOffset = readElementDomOffset(LModule, el);
  const mapPaneOffset = readElementDomOffset(LModule, map.getPane("mapPane")!);
  return applyMapPaneTransform(map, {
    x: markerOffset.x + mapPaneOffset.x,
    y: markerOffset.y + mapPaneOffset.y,
  });
}

function assertViewportCoveredByCanvas(
  LModule: typeof L,
  map: L.Map,
  layerContainer: HTMLElement,
  glMap: FakeMapLibreMap,
  label: string,
) {
  const domBox = renderedBoxSize(layerContainer);
  assert.ok(
    Math.abs(glMap.viewportWidth - domBox.width) < 1e-6 &&
      Math.abs(glMap.viewportHeight - domBox.height) < 1e-6,
    `${label}: GL viewport (${glMap.viewportWidth}x${glMap.viewportHeight}) out of sync with DOM box (${domBox.width}x${domBox.height})`,
  );

  const size = map.getSize();
  const mapPane = map.getPane("mapPane")!;
  const rotateRad = parseRotateRad(mapPane.style.rotate);
  const origin = parseTransformOrigin(mapPane.style.transformOrigin);
  const mapPaneOffset = readElementDomOffset(LModule, mapPane);
  const layerOffset = readElementDomOffset(LModule, layerContainer);
  const canvas = glMap.getCanvas();
  const canvasTransform = parseTransform2d(canvas.style.transform);
  const canvasOrigin = parseTransformOrigin(canvas.style.transformOrigin);

  const corners: Point2D[] = [
    { x: 0, y: 0 },
    { x: size.x, y: 0 },
    { x: size.x, y: size.y },
    { x: 0, y: size.y },
  ];

  for (const corner of corners) {
    const unrotated =
      rotateRad === 0
        ? corner
        : (() => {
            const inv = rotate2d(corner.x - origin.x, corner.y - origin.y, -rotateRad);
            return { x: origin.x + inv.x, y: origin.y + inv.y };
          })();
    const pContainer = {
      x: unrotated.x - mapPaneOffset.x - layerOffset.x,
      y: unrotated.y - mapPaneOffset.y - layerOffset.y,
    };
    const pCanvas = {
      x:
        canvasOrigin.x +
        (pContainer.x - canvasTransform.x - canvasOrigin.x) / canvasTransform.scale,
      y:
        canvasOrigin.y +
        (pContainer.y - canvasTransform.y - canvasOrigin.y) / canvasTransform.scale,
    };
    assert.ok(
      pCanvas.x >= -1e-3 &&
        pCanvas.x <= glMap.viewportWidth + 1e-3 &&
        pCanvas.y >= -1e-3 &&
        pCanvas.y <= glMap.viewportHeight + 1e-3,
      `${label}: viewport corner (${corner.x},${corner.y}) maps outside GL canvas (${pCanvas.x.toFixed(2)},${pCanvas.y.toFixed(2)}) vs [0..${glMap.viewportWidth}]x[0..${glMap.viewportHeight}]`,
    );
  }
}

test("2D vector GL anchors align with Leaflet screen locations across rotation, fractional zoom, 3D exit setView, and cleanup", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<div id=map></div>", { pretendToBeVisual: true });

  const rafQueue = new Map<number, FrameRequestCallback>();
  let nextRafId = 1;
  dom.window.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  dom.window.cancelAnimationFrame = (id: number) => {
    rafQueue.delete(id);
  };
  const activeGlMaps = new Set<FakeMapLibreMap>();
  class TrackedFakeMapLibreMap extends FakeMapLibreMap {
    constructor(options: {
      container: HTMLElement;
      center: [number, number] | LatLng;
      zoom: number;
    }) {
      super(options);
      activeGlMaps.add(this);
    }

    override remove() {
      activeGlMaps.delete(this);
      super.remove();
    }
  }

  const flushThrottle = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

  const flushRaf = () => {
    for (let pass = 0; pass < 4 && rafQueue.size > 0; pass += 1) {
      const batch = [...rafQueue.values()];
      rafQueue.clear();
      for (const cb of batch) cb(performance.now());
      for (const instance of activeGlMaps) {
        instance.notifyResizeObserverIfChanged();
      }
    }
  };

  const globalKeys = [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "Element",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ] as const;
  const savedGlobals = globalKeys.map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const key of globalKeys) {
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
    });
  }

  const maplibreMock = t.mock.module("maplibre-gl", {
    namedExports: { Map: TrackedFakeMapLibreMap },
  });

  t.after(() => {
    rafQueue.clear();
    maplibreMock.restore();
    for (const [key, descriptor] of savedGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  });

  const leaflet = await import("leaflet");
  const LM = (leaflet.default ?? leaflet) as typeof L;
  const { maplibreGL } = await import("@maplibre/maplibre-gl-leaflet");
  const { attachCampusBearing } = await import("./campus-bearing");

  const mapEl = document.getElementById("map")!;
  let width = 932;
  let height = 284;
  Object.defineProperty(mapEl, "clientWidth", { get: () => width, configurable: true });
  Object.defineProperty(mapEl, "clientHeight", { get: () => height, configurable: true });

  const map = LM.map(mapEl, {
    zoomAnimation: false,
    zoomSnap: 0,
    zoomDelta: 0.25,
    attributionControl: false,
  }).setView([10.745, 124.7935], 17.35);

  const markers = CAMPUS_ANCHORS.map((anchor) =>
    LM.marker([anchor.pos.lat, anchor.pos.lng]).addTo(map),
  );

  // updateInterval: 0 avoids timer throttling inside synchronous setView assertions.
  const glOptions = {
    style: "https://example.invalid/style.json",
    attributionControl: false,
    updateInterval: 0,
  } as const;
  const glLayer = maplibreGL(glOptions);
  glLayer.addTo(map);
  const glMap = glLayer.getMaplibreMap() as unknown as FakeMapLibreMap;
  const layerContainer = glLayer.getContainer();
  const bearing = attachCampusBearing(map);

  const expectAligned = (label: string) => {
    assertViewportCoveredByCanvas(LM, map, layerContainer, glMap, label);
    for (let i = 0; i < CAMPUS_ANCHORS.length; i += 1) {
      const anchor = CAMPUS_ANCHORS[i];
      const glScreen = glPointToViewportScreen(LM, map, layerContainer, glMap, anchor.pos);
      const exactLeafletScreen = leafletExactPointToViewportScreen(map, anchor.pos);
      const containerLeafletScreen = leafletContainerPointToViewportScreen(map, anchor.pos);
      const markerScreen = markerDomToViewportScreen(LM, map, markers[i]);

      // @maplibre/maplibre-gl-leaflet rounds layer container top-left via _roundPoint (<= 0.5px/axis),
      // so rotating by arbitrary bearing keeps Euclidean drift within hypot(0.5, 0.5) ~= 0.71px.
      const exactDist = Math.hypot(
        glScreen.x - exactLeafletScreen.x,
        glScreen.y - exactLeafletScreen.y,
      );
      assert.ok(
        exactDist <= 0.75,
        `${label} [${anchor.name}]: GL (${glScreen.x.toFixed(2)},${glScreen.y.toFixed(2)}) vs exact Leaflet (${exactLeafletScreen.x.toFixed(2)},${exactLeafletScreen.y.toFixed(2)}) dist=${exactDist.toFixed(2)}px`,
      );

      // Leaflet's latLngToContainerPoint and DOM markers round both pixelOrigin and layerPoint
      // to whole pixels (+<=1.0px/axis) on top of the bridge's _roundPoint (+<=0.5px/axis).
      const containerDist = Math.hypot(
        glScreen.x - containerLeafletScreen.x,
        glScreen.y - containerLeafletScreen.y,
      );
      assert.ok(
        containerDist <= 2.15,
        `${label} [${anchor.name}]: GL (${glScreen.x.toFixed(2)},${glScreen.y.toFixed(2)}) vs latLngToContainerPoint (${containerLeafletScreen.x.toFixed(2)},${containerLeafletScreen.y.toFixed(2)}) dist=${containerDist.toFixed(2)}px`,
      );

      const markerDist = Math.hypot(
        glScreen.x - markerScreen.x,
        glScreen.y - markerScreen.y,
      );
      assert.ok(
        markerDist <= 2.15,
        `${label} [${anchor.name}]: GL (${glScreen.x.toFixed(2)},${glScreen.y.toFixed(2)}) vs Marker DOM (${markerScreen.x.toFixed(2)},${markerScreen.y.toFixed(2)}) dist=${markerDist.toFixed(2)}px`,
      );
    }
  };

  try {
    expectAligned("initial 932x284 0deg z17.35");

    // 1. Wide landscape phone viewport at 75 deg requires independent Y expansion.
    bearing.set(75 * DEG_TO_RAD);
    expectAligned("932x284 75deg z17.35");

    // Exercise fractional zoom changes while rotated.
    map.setZoom(18.25, { animate: false });
    expectAligned("932x284 75deg zoom-in z18.25");

    map.setZoom(16.6, { animate: false });
    expectAligned("932x284 75deg zoom-out z16.6");

    // 2. Desktop viewport at 8 deg from a clean 0 deg baseline (X wider than diagonal, Y expands).
    bearing.set(0);
    width = 1368;
    height = 798;
    map.invalidateSize();
    flushRaf();
    expectAligned("1368x798 0deg baseline");

    bearing.set(8 * DEG_TO_RAD);
    expectAligned("1368x798 8deg");

    // Also verify resize while already rotated (before and after adapter _transitionEnd rAF).
    width = 932;
    height = 284;
    map.invalidateSize();
    expectAligned("resize-while-rotated 932x284 8deg pre-raf");
    flushRaf();
    expectAligned("resize-while-rotated 932x284 8deg post-raf");

    width = 1368;
    height = 798;
    map.invalidateSize();
    flushRaf();
    expectAligned("resize-back 1368x798 8deg post-raf");

    // 3. 3D-exit style pose sync: update bearing then setView with fractional zoom & shifted center.
    bearing.set(-37 * DEG_TO_RAD);
    map.setView([10.7458, 124.7946], 17.85, { animate: false });
    expectAligned("1368x798 3D-exit -37deg z17.85");

    // Same-zoom center pan via setView while rotated (bridge throttles move via L.Util.throttle).
    map.setView([10.7445, 124.7928], 17.85, { animate: false });
    await flushThrottle();
    expectAligned("1368x798 rotated pan -37deg z17.85");

    // Return pose to north-up with a distinct center and fractional zoom.
    bearing.set(0);
    map.setView([10.745, 124.7935], 17.15, { animate: false });
    await flushThrottle();
    expectAligned("1368x798 return-pose 0deg z17.15");

    assert.equal(mapEl.dataset.campusBearing, undefined, "campusBearing cleared on 0deg return");
    assert.equal(map.getPane("mapPane")!.style.rotate, "", "mapPane rotate cleared on 0deg return");
    assert.equal(
      map.getPane("mapPane")!.style.transformOrigin,
      "",
      "mapPane transformOrigin cleared on 0deg return",
    );
    assert.equal(layerContainer.style.minWidth, "", "layer minWidth restored on 0deg return");
    assert.equal(layerContainer.style.minHeight, "", "layer minHeight restored on 0deg return");
    assert.equal(
      layerContainer.style.translate || layerContainer.style.getPropertyValue("translate"),
      "",
      "layer translate restored on 0deg return",
    );
    assert.equal(
      glMap.getCanvas().style.transformOrigin,
      "",
      "canvas transformOrigin restored on 0deg return",
    );

    // 4. Cleanup while rotated: removing layer restores styles and detaches GL renderer.
    bearing.set(75 * DEG_TO_RAD);
    expectAligned("1368x798 re-rotated 75deg before removal");

    map.removeLayer(glLayer);
    assert.equal(glMap.removed, true, "GL renderer removed on layer removal");
    assert.equal(glMap.getCanvas().isConnected, false, "GL canvas detached from DOM");
    assert.equal(layerContainer.style.minWidth, "", "removed layer minWidth restored");
    assert.equal(layerContainer.style.minHeight, "", "removed layer minHeight restored");
    assert.equal(
      layerContainer.style.translate || layerContainer.style.getPropertyValue("translate"),
      "",
      "removed layer translate restored",
    );

    const resizesAfterRemove = glMap.resizeCount;
    bearing.set(22 * DEG_TO_RAD);
    bearing.dispose();
    assert.equal(glMap.resizeCount, resizesAfterRemove, "detached GL layer not resized after removal");
    assert.equal(mapEl.dataset.campusBearing, undefined, "dispose clears bearing dataset");
    assert.equal(map.getPane("mapPane")!.style.rotate, "", "dispose clears mapPane rotate");
  } finally {
    await flushThrottle();
    flushRaf();
    bearing.dispose();
    map.remove();
  }
});
