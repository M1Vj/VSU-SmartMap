import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import type { Layer, Map as LeafletMap } from "leaflet";
import {
  Fragment,
  Suspense,
  act,
  createElement,
  startTransition,
  useLayoutEffect,
} from "react";

test("Leaflet cleanup uses the latest committed callback", async (t) => {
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
  // Leaflet detects SVG via createSVGRect, which JSDOM does not implement.
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", { value: () => ({}) });

  const { createRoot } = await import("react-dom/client");
  const { divIcon } = await import("leaflet");
  const { MapContainer, Marker, Polyline, useMap } = await import("./leaflet-react");
  const rootElement = document.querySelector("main");
  assert(rootElement);
  const option = divIcon();

  for (const kind of ["marker", "polyline"] as const) {
    for (const mode of ["committed", "suspended"] as const) {
      await t.test(`${kind}: ${mode} callback`, async () => {
        const root = createRoot(rootElement);
        const calls: Array<[string, Layer | null]> = [];
        const never = new Promise<never>(() => {});
        let attempts = 0;
        let map: LeafletMap | undefined;
        let removed = 0;
        const callback = (name: string) => (layer: Layer | null) => calls.push([name, layer]);
        const first = callback("first");
        const next = callback("next");

        function ObserveMap() {
          const value = useMap();
          useLayoutEffect(() => { map = value; }, [value]);
          return null;
        }
        function Block({ blocked }: { blocked: boolean }) {
          if (blocked) {
            attempts += 1;
            throw never;
          }
          return createElement("output", null, "committed");
        }
        function render(onReady: typeof first, visible = true, blocked = false) {
          const layer = kind === "marker"
            ? createElement(Marker, { position: [0, 0], icon: option, onReady })
            : createElement(Polyline, { positions: [[0, 0], [0, 1]], onReady });
          root.render(createElement(MapContainer, { center: [0, 0], zoom: 12 },
            createElement(ObserveMap),
            createElement(Suspense, { fallback: createElement("output", null, "fallback") },
              createElement(Fragment, null, visible ? layer : null, createElement(Block, { blocked }))),
          ));
        }

        try {
          await act(async () => render(first));
          assert.equal(calls.length, 1);
          const [[who, native]] = calls;
          assert.equal(who, "first");
          const mountedMap = map;
          assert(mountedMap);
          assert(native && mountedMap.hasLayer(native));
          native.on("remove", () => { removed += 1; });

          await act(async () => {
            if (mode === "suspended") startTransition(() => render(next, true, true));
            else render(next);
          });
          assert.equal(attempts > 0, mode === "suspended");
          assert.equal(rootElement.querySelector("output")?.textContent, "committed");
          assert.equal(calls.length, 1, "changing the callback must not recreate the layer");
          assert.equal(removed, 0);
          assert(mountedMap.hasLayer(native));

          // Remove only the layer. Reverting the props while removing it must
          // not give the pending callback a chance to commit.
          await act(async () => render(first, false));
          assert.equal(map, mountedMap);
          assert(!mountedMap.hasLayer(native));
          assert.equal(removed, 1);
          assert.deepEqual(calls.slice(1), [[mode === "suspended" ? "first" : "next", null]]);
        } finally {
          await act(async () => root.unmount());
        }
      });
    }
  }
});

test("Marker keeps event listeners stable across re-renders and skips redundant setLatLng calls", async (t) => {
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
  const { divIcon } = await import("leaflet");
  const { MapContainer, Marker } = await import("./leaflet-react");
  const rootElement = document.querySelector("main");
  assert(rootElement);
  const root = createRoot(rootElement);
  const icon = divIcon();
  let marker: import("leaflet").Marker | null = null;
  const clicks: string[] = [];

  function renderMarker(tag: string, coords: [number, number]) {
    root.render(
      createElement(
        MapContainer,
        { center: [10.744, 124.79], zoom: 16 },
        createElement(Marker, {
          position: coords,
          icon,
          onReady: (instance) => {
            if (instance) marker = instance;
          },
          eventHandlers: {
            click: () => {
              clicks.push(tag);
            },
          },
        }),
      ),
    );
  }

  try {
    await act(async () => renderMarker("v1", [10.744, 124.79]));
    assert(marker);
    const nativeMarker = marker as import("leaflet").Marker;

    let onCalls = 0;
    let offCalls = 0;
    let setLatLngCalls = 0;
    const origOn = nativeMarker.on.bind(nativeMarker);
    const origOff = nativeMarker.off.bind(nativeMarker);
    const origSetLatLng = nativeMarker.setLatLng.bind(nativeMarker);
    nativeMarker.on = ((...args: Parameters<typeof origOn>) => {
      onCalls += 1;
      return origOn(...args);
    }) as typeof nativeMarker.on;
    nativeMarker.off = ((...args: Parameters<typeof origOff>) => {
      offCalls += 1;
      return origOff(...args);
    }) as typeof nativeMarker.off;
    nativeMarker.setLatLng = ((...args: Parameters<typeof origSetLatLng>) => {
      setLatLngCalls += 1;
      return origSetLatLng(...args);
    }) as typeof nativeMarker.setLatLng;

    // Re-render with fresh inline eventHandlers and fresh array with same numeric coordinates
    await act(async () => renderMarker("v2", [10.744, 124.79]));
    assert.equal(onCalls, 0, "re-render must not rebind event handlers");
    assert.equal(offCalls, 0, "re-render must not unbind event handlers");
    assert.equal(setLatLngCalls, 0, "unchanged numeric lat/lng must not call setLatLng");

    // Triggering click must invoke the latest v2 closure
    nativeMarker.fire("click");
    assert.deepEqual(clicks, ["v2"]);

    // Changing coordinates must call setLatLng once
    await act(async () => renderMarker("v3", [10.745, 124.791]));
    assert.equal(setLatLngCalls, 1);
  } finally {
    await act(async () => root.unmount());
  }
});
