import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./leaflet-react.tsx", import.meta.url), "utf8");

test("project adapter is built directly on Leaflet and exposes only the required surface", () => {
  assert.doesNotMatch(source, /react-leaflet/);
  for (const symbol of [
    "MapContainer",
    "TileLayer",
    "CircleMarker",
    "Polyline",
    "Marker",
    "Tooltip",
    "Popup",
    "useMap",
    "useMapEvents",
  ]) {
    assert.match(source, new RegExp(`export (?:const |function )${symbol}`));
  }
});

test("adapter owns native layer cleanup, stable ref-backed event handlers, and overlay portals", () => {
  assert.match(source, /mapInstance\.remove\(\)/);
  assert.match(source, /instance\.removeFrom\(map\)/);
  assert.match(source, /const handlersRef = useRef\(eventHandlers\)/);
  assert.match(source, /target\.off\(boundHandlers\)/);
  assert.match(source, /createPortal\(children, root\)/);
  assert.match(source, /layer\.bindTooltip/);
  assert.match(source, /layer\.bindPopup/);
});

test("tile layers expose Leaflet tile errors to map-level fallbacks and avoid StrictMode double-attachment", async (t) => {
  assert.match(source, /type TileLayerProps = TileLayerOptions & \{[\s\S]*eventHandlers\?: LeafletEventHandlerFnMap/);
  assert.match(source, /const initialAttachedHandlers = new WeakMap<L\.Evented, LeafletEventHandlerFnMap>\(\)/);
  assert.match(source, /const attachedEventHandlers = initialEventHandlers\.current[\s\S]*addLayerToMap\(/);
  assert.match(source, /L\.tileLayer\(initialUrl\.current, initialOptions\.current\)/);
  assert.match(source, /useEventHandlers\(layer, eventHandlers\)/);

  const { createRequire } = await import("node:module");
  const { StrictMode, act, createElement, useEffect } = await import("react");
  const require = createRequire(__filename);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { pretendToBeVisual: boolean }) => {
      window: Window & typeof globalThis;
    };
  };
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  t.after(() => dom.window.close());
  for (const key of ["window", "document", "navigator", "HTMLElement", "SVGElement", "Element"] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", { value: () => ({}) });

  const { createRoot } = await import("react-dom/client");
  const { MapContainer, TileLayer, useMap } = await import("./leaflet-react");
  const rootElement = document.querySelector("main");
  assert(rootElement);
  const root = createRoot(rootElement);
  let activeMap: import("leaflet").Map | null = null;
  let tileErrorCalls = 0;

  function CaptureMap() {
    const map = useMap();
    useEffect(() => {
      activeMap = map;
    }, [map]);
    return null;
  }

  try {
    await act(async () => {
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(
            MapContainer,
            { center: [10.744, 124.79], zoom: 16 },
            createElement(CaptureMap),
            createElement(TileLayer, {
              url: "https://example.test/{z}/{x}/{y}.png",
              eventHandlers: {
                tileerror: () => {
                  tileErrorCalls += 1;
                },
              },
            }),
          ),
        ),
      );
    });

    assert(activeMap);
    const tileLayers: import("leaflet").TileLayer[] = [];
    (activeMap as import("leaflet").Map).eachLayer((layer) => {
      if ("getTileUrl" in layer) {
        tileLayers.push(layer as import("leaflet").TileLayer);
      }
    });
    assert.equal(tileLayers.length, 1);
    tileLayers[0].fire("tileerror");
    assert.equal(
      tileErrorCalls,
      1,
      "StrictMode double-effects must not double-attach TileLayer event handlers",
    );
  } finally {
    await act(async () => root.unmount());
  }
});

test("adapter exposes a native zoom control with cleanup", () => {
  assert.match(source, /export function ZoomControl/);
  assert.match(source, /L\.control\.zoom\(\{ position \}\)\.addTo\(map\)/);
  assert.match(source, /control\.remove\(\)/);
});
