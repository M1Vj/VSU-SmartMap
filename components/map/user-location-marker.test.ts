import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";

test("UserLocationMarker mutates cone transform directly without calling setIcon on heading updates", async (t) => {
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
  const L = (await import("leaflet")).default;
  const { MapContainer } = await import("./leaflet-react");
  const { UserLocationMarker } = await import("./user-location-marker");

  const mount = document.querySelector("main");
  assert(mount);
  const root = createRoot(mount);

  let setIconCalls = 0;
  const originalSetIcon = L.Marker.prototype.setIcon;
  L.Marker.prototype.setIcon = function patchedSetIcon(...args) {
    setIconCalls += 1;
    return originalSetIcon.apply(this, args);
  };
  t.after(() => {
    L.Marker.prototype.setIcon = originalSetIcon;
  });

  const makePosition = (lat: number, lng: number, accuracy = 15): GeolocationPosition =>
    ({
      coords: {
        latitude: lat,
        longitude: lng,
        accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    }) as GeolocationPosition;

  const pos1 = makePosition(10.7445, 124.795, 15);
  const pos2 = makePosition(10.7446, 124.7951, 150);

  try {
    await act(async () => {
      root.render(
        createElement(
          MapContainer,
          { center: [10.7445, 124.795], zoom: 17 },
          createElement(UserLocationMarker, { position: pos1, heading: null }),
        ),
      );
    });

    const cone = mount.querySelector<HTMLElement>(".user-location-cone");
    assert(cone, "cone element must exist");
    assert.equal(cone.style.display, "none");
    assert.equal(setIconCalls, 0);

    // Update heading rapidly
    await act(async () => {
      root.render(
        createElement(
          MapContainer,
          { center: [10.7445, 124.795], zoom: 17 },
          createElement(UserLocationMarker, { position: pos1, heading: 90 }),
        ),
      );
    });
    assert.equal(cone.style.display, "");
    assert.equal(cone.style.transform, "rotate(90deg)");
    assert.equal(setIconCalls, 0, "heading update must never call setIcon");

    await act(async () => {
      root.render(
        createElement(
          MapContainer,
          { center: [10.7445, 124.795], zoom: 17 },
          createElement(UserLocationMarker, { position: pos2, heading: 215 }),
        ),
      );
    });
    assert.equal(cone.style.transform, "rotate(215deg)");
    const dot = mount.querySelector<HTMLElement>(".user-location-dot");
    assert.equal(dot?.style.opacity, "0.5");
    assert.equal(setIconCalls, 0, "position & heading updates must never call setIcon");
  } finally {
    await act(async () => root.unmount());
  }
});
