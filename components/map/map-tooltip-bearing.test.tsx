import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import type L from "leaflet";
import { act, createElement, useLayoutEffect } from "react";
import type { MapItem } from "@/lib/types/map";

const FACILITY_ITEM: MapItem = {
  kind: "facility",
  id: "fac-library",
  name: "VSU Main Library",
  code: "LIB",
  category: "library",
  coordinates: { lat: 10.7452, lng: 124.7932 },
};

const BOARDING_HOUSE_ITEM: MapItem = {
  kind: "boarding_house",
  id: "bh-sample",
  slug: "green-dorm",
  name: "Green Dorm",
  coordinates: { lat: 10.7448, lng: 124.7941 },
  summary: {
    id: "bh-sample",
    slug: "green-dorm",
    name: "Green Dorm",
    status: "published",
    verificationStatus: "verified",
    addressLine: "VSU Upper",
    coordinates: { lat: 10.7448, lng: 124.7941 },
    thumbnailUrl: null,
    coverPhotoBucket: null,
    coverPhotoPath: null,
    priceMin: 2500,
    priceMax: 3500,
    priceChangedAt: null,
    availableSlots: 4,
    roomTypes: ["bedspace"],
    occupancyPolicies: ["any_gender"],
    amenities: {
      wifi: true,
      cookingAllowed: false,
      furnished: true,
      airConditioning: false,
      laundryArea: true,
      dryingArea: true,
      parking: false,
      studyArea: true,
    },
    rules: {
      hasCurfew: false,
      curfewTime: null,
      allowsVisitors: true,
      allowsPets: false,
      smokingAllowed: false,
    },
    walkingMinutesToCampusGate: 5,
    ownerDisplayName: "Owner",
    averageRating: 4.5,
    reviewCount: 2,
    safetyFeatures: [],
    applianceFee: null,
    mobileCarriers: [],
    publishedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
};

function readLeafletTooltipPosition(
  LModule: typeof L,
  el: HTMLElement,
): { x: number; y: number } {
  const pos = LModule.DomUtil.getPosition(el);
  if (el.style.transform) {
    const match = el.style.transform.match(
      /translate3d\(\s*([-\d.]+)px,\s*([-\d.]+)px,\s*0(?:px)?\s*\)/,
    );
    assert.ok(match, `expected translate3d(...) in "${el.style.transform}"`);
    assert.equal(Number(match[1]), pos.x);
    assert.equal(Number(match[2]), pos.y);
  } else {
    assert.equal(Number.parseFloat(el.style.left), pos.x);
    assert.equal(Number.parseFloat(el.style.top), pos.y);
  }
  return { x: pos.x, y: pos.y };
}

function rotatePoint(x: number, y: number, angleRad: number): { x: number; y: number } {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return { x: c * x - s * y, y: s * x + c * y };
}

function projectTooltipPointToScreenOffset(params: {
  markerLayerPos: { x: number; y: number };
  tooltipTranslate: { x: number; y: number };
  tooltipMarginTop: number;
  tooltipSize: { w: number; h: number };
  anchorY: number;
  localPoint: { x: number; y: number };
  bearingRad: number;
}): { x: number; y: number } {
  const {
    markerLayerPos,
    tooltipTranslate,
    tooltipMarginTop,
    tooltipSize,
    anchorY,
    localPoint,
    bearingRad,
  } = params;
  const originLocal = { x: tooltipSize.w / 2, y: tooltipSize.h + anchorY };
  const rotatedLocal = rotatePoint(
    localPoint.x - originLocal.x,
    localPoint.y - originLocal.y,
    bearingRad,
  );
  const inMapPane = {
    x: tooltipTranslate.x + originLocal.x + rotatedLocal.x,
    y: tooltipTranslate.y + tooltipMarginTop + originLocal.y + rotatedLocal.y,
  };
  return rotatePoint(
    inMapPane.x - markerLayerPos.x,
    inMapPane.y - markerLayerPos.y,
    -bearingRad,
  );
}

test("globals.css counter-rotates only the inner tooltip box and preserves translate3d", async () => {
  const css = await readFile(new URL("../../app/globals.css", import.meta.url), "utf8");

  const outerRule = css.match(
    /\.leaflet-container\[data-campus-bearing\]\s+\.leaflet-tooltip\s*\{([^}]*)\}/,
  );
  assert.ok(outerRule, "expected rotated outer .leaflet-tooltip reset rule");
  assert.doesNotMatch(outerRule[1], /\brotate\s*:/);
  assert.doesNotMatch(outerRule[1], /\btransform(?:-origin)?\s*:/);
  assert.doesNotMatch(outerRule[1], /\bdisplay\s*:/);
  assert.match(outerRule[1], /background-color:\s*transparent/);
  assert.match(outerRule[1], /padding:\s*0/);

  assert.match(
    css,
    /\.leaflet-container\[data-campus-bearing\]\s+\.leaflet-tooltip::before\s*\{[^}]*display:\s*none/,
  );

  const innerRule = css.match(
    /\.leaflet-container\[data-campus-bearing\]\s+\.leaflet-tooltip\s*>\s*div\s*\{([^}]*)\}/,
  );
  assert.ok(innerRule, "expected rotated inner .leaflet-tooltip > div rule");
  assert.match(innerRule[1], /rotate:\s*var\(--campus-bearing\)/);
  assert.match(innerRule[1], /background-color:\s*#fff/);

  assert.match(
    css,
    /\.leaflet-container\[data-campus-bearing\]\s+\.leaflet-tooltip-top\s*>\s*div\s*\{[^}]*transform-origin:\s*50%\s+calc\(100%\s*\+\s*var\(--vsu-tooltip-anchor-y,\s*16px\)\)/,
  );
  assert.match(
    css,
    /\.leaflet-container\[data-campus-bearing\]\s+\.leaflet-tooltip-top\s*>\s*div::before\s*\{[^}]*border-top-color:\s*#fff/,
  );
  assert.doesNotMatch(css, /\.leaflet-container\[data-campus-bearing\][^{]*\.leaflet-popup/);
  assert.doesNotMatch(css, /\.leaflet-container\[data-campus-bearing\][^{]*\.leaflet-marker/);
});

test("MapMarker tooltips stay upright, ground-anchored across bearings, and aligned across zoom", async (t) => {
  const require = createRequire(__filename);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { pretendToBeVisual: boolean }) => {
      window: Window & typeof globalThis;
    };
  };
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const savedGlobals = new Map<string, PropertyDescriptor | undefined>();
  const globalKeys = [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "SVGElement",
    "Element",
    "IS_REACT_ACT_ENVIRONMENT",
  ] as const;
  for (const key of globalKeys) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  for (const key of ["window", "document", "navigator", "HTMLElement", "SVGElement", "Element"] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", { value: () => ({}) });

  const appContextMock = t.mock.module("@/lib/context/app-context", {
    namedExports: {
      useApp: () => ({ setFacilitySheetOpen: () => {} }),
    },
  });

  t.after(() => {
    appContextMock.restore();
    for (const [key, descriptor] of savedGlobals.entries()) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.window.close();
  });

  const { createRoot } = await import("react-dom/client");
  const leafletModule = await import("leaflet");
  const LModule = (leafletModule.default ?? leafletModule) as typeof L;
  const { MapContainer, useMap } = await import("./leaflet-react");
  const { attachCampusBearing } = await import("./campus-bearing");
  const { MapMarker } = await import("./map-marker");

  const rootElement = document.querySelector("main");
  assert.ok(rootElement);
  const root = createRoot(rootElement);

  let activeMap: L.Map | null = null;
  function CaptureMap() {
    const map = useMap();
    useLayoutEffect(() => {
      activeMap = map;
    }, [map]);
    return null;
  }

  function renderMarkers(zoom: number) {
    root.render(
      createElement(
        MapContainer,
        { center: [10.745, 124.7935], zoom },
        createElement(CaptureMap),
        createElement(MapMarker, { item: FACILITY_ITEM, zoom }),
        createElement(MapMarker, { item: BOARDING_HOUSE_ITEM, zoom }),
      ),
    );
  }

  const getMarkersByItemId = (map: L.Map) => {
    const result = new Map<string, L.Marker>();
    map.eachLayer((layer) => {
      const candidate = layer as L.Marker;
      const id = candidate.getElement?.()?.dataset?.mapItemId;
      if (id) result.set(id, candidate);
    });
    return result;
  };

  try {
    await act(async () => {
      renderMarkers(17);
    });
    assert.ok(activeMap);
    const map = activeMap as L.Map;
    const bearing = attachCampusBearing(map);
    t.after(() => bearing.dispose());

    const markersAt17 = getMarkersByItemId(map);
    const facilityMarker = markersAt17.get(FACILITY_ITEM.id);
    const boardingMarker = markersAt17.get(BOARDING_HOUSE_ITEM.id);
    assert.ok(facilityMarker);
    assert.ok(boardingMarker);

    // Open both tooltips and configure realistic dimensions on the tooltip boxes.
    const tooltipSize = { w: 120, h: 30 };
    for (const [marker, expectedAnchorY] of [
      [facilityMarker, 60],
      [boardingMarker, 48],
    ] as const) {
      marker.openTooltip();
      const tooltip = marker.getTooltip();
      assert.ok(tooltip);
      const el = tooltip.getElement();
      assert.ok(el);
      Object.defineProperty(el, "offsetWidth", { value: tooltipSize.w, configurable: true });
      Object.defineProperty(el, "offsetHeight", { value: tooltipSize.h, configurable: true });
      tooltip.update();

      const content = tooltip.getContent();
      assert.ok(content && typeof content === "object" && "style" in content);
      assert.equal(content.style.getPropertyValue("--vsu-tooltip-anchor-y"), `${expectedAnchorY}px`);
      assert.equal(el.style.getPropertyValue("--vsu-tooltip-anchor-y"), `${expectedAnchorY}px`);
      assert.equal(el.style.rotate, "");
    }

    // Verify geometry across bearings: screen-space corners and upright orientation stay identical.
    const container = map.getContainer();
    const mapPane = map.getPane("mapPane")!;
    const facilityTooltip = facilityMarker.getTooltip()!;
    const facilityTooltipEl = facilityTooltip.getElement()!;
    const markerLayerPos = map.latLngToLayerPoint(facilityMarker.getLatLng());
    const tooltipTranslate = readLeafletTooltipPosition(LModule, facilityTooltipEl);

    const bearings = [0, Math.PI / 4, Math.PI / 2, Math.PI, -2.1];
    for (const angle of bearings) {
      bearing.set(angle);
      if (angle === 0) {
        assert.equal(container.dataset.campusBearing, undefined);
        assert.equal(mapPane.style.rotate, "");
      } else {
        assert.ok(container.dataset.campusBearing);
        const appliedBearing = Number.parseFloat(container.style.getPropertyValue("--campus-bearing"));
        const appliedPaneRotate = Number.parseFloat(mapPane.style.rotate);
        assert.ok(Math.abs(appliedBearing + appliedPaneRotate) < 1e-9, "pane and tooltip rotations must cancel");
      }

      const appliedAngle = Number(container.dataset.campusBearing) || 0;
      const bottomCenter = projectTooltipPointToScreenOffset({
        markerLayerPos,
        tooltipTranslate,
        tooltipMarginTop: -6,
        tooltipSize,
        anchorY: 60,
        localPoint: { x: tooltipSize.w / 2, y: tooltipSize.h },
        bearingRad: appliedAngle,
      });
      const topLeft = projectTooltipPointToScreenOffset({
        markerLayerPos,
        tooltipTranslate,
        tooltipMarginTop: -6,
        tooltipSize,
        anchorY: 60,
        localPoint: { x: 0, y: 0 },
        bearingRad: appliedAngle,
      });
      const topRight = projectTooltipPointToScreenOffset({
        markerLayerPos,
        tooltipTranslate,
        tooltipMarginTop: -6,
        tooltipSize,
        anchorY: 60,
        localPoint: { x: tooltipSize.w, y: 0 },
        bearingRad: appliedAngle,
      });

      assert.ok(Math.abs(bottomCenter.x - 0) < 1e-6);
      assert.ok(Math.abs(bottomCenter.y - -60) < 1e-6);
      assert.ok(Math.abs(topLeft.x - -60) < 1e-6);
      assert.ok(Math.abs(topLeft.y - -90) < 1e-6);
      assert.ok(Math.abs(topRight.x - 60) < 1e-6);
      assert.ok(Math.abs(topRight.y - -90) < 1e-6);
      assert.ok(Math.abs(topRight.y - topLeft.y) < 1e-6, "tooltip top edge must remain horizontal");
    }

    // Verify animated zoom preserves unrotated translate3d and ground anchoring at high bearing.
    bearing.set(2.2);
    const appliedZoomBearing = Number(container.dataset.campusBearing);
    const zoomTargetCenter = map.getCenter();
    const zoomTargetLevel = 18;
    const zoomedMarkerPos = (
      map as unknown as {
        _latLngToNewLayerPoint: (latlng: L.LatLng, zoom: number, center: L.LatLng) => L.Point;
      }
    )._latLngToNewLayerPoint(facilityMarker.getLatLng(), zoomTargetLevel, zoomTargetCenter);
    (
      facilityTooltip as unknown as {
        _animateZoom: (e: { zoom: number; center: L.LatLng }) => void;
      }
    )._animateZoom({ zoom: zoomTargetLevel, center: zoomTargetCenter });
    assert.equal(facilityTooltipEl.style.rotate, "");
    const zoomedTranslate = readLeafletTooltipPosition(LModule, facilityTooltipEl);
    const zoomedBottomCenter = projectTooltipPointToScreenOffset({
      markerLayerPos: zoomedMarkerPos,
      tooltipTranslate: zoomedTranslate,
      tooltipMarginTop: -6,
      tooltipSize,
      anchorY: 60,
      localPoint: { x: tooltipSize.w / 2, y: tooltipSize.h },
      bearingRad: appliedZoomBearing,
    });
    assert.ok(Math.abs(zoomedBottomCenter.x) < 1e-6);
    assert.ok(Math.abs(zoomedBottomCenter.y - -60) < 1e-6);

    // Zooming below 16 switches markers to minimized dots and updates --vsu-tooltip-anchor-y + open tooltip position.
    await act(async () => {
      renderMarkers(15);
    });
    const minimizedFacilityContent = facilityMarker.getTooltip()!.getContent();
    const minimizedBoardingContent = boardingMarker.getTooltip()!.getContent();
    assert.ok(
      minimizedFacilityContent &&
        typeof minimizedFacilityContent === "object" &&
        "style" in minimizedFacilityContent,
    );
    assert.ok(
      minimizedBoardingContent &&
        typeof minimizedBoardingContent === "object" &&
        "style" in minimizedBoardingContent,
    );
    assert.equal(minimizedFacilityContent.style.getPropertyValue("--vsu-tooltip-anchor-y"), "24px");
    assert.equal(minimizedBoardingContent.style.getPropertyValue("--vsu-tooltip-anchor-y"), "25px");

    const minimizedTranslate = readLeafletTooltipPosition(LModule, facilityTooltipEl);
    const minimizedBottomCenter = projectTooltipPointToScreenOffset({
      markerLayerPos,
      tooltipTranslate: minimizedTranslate,
      tooltipMarginTop: -6,
      tooltipSize,
      anchorY: 24,
      localPoint: { x: tooltipSize.w / 2, y: tooltipSize.h },
      bearingRad: appliedZoomBearing,
    });
    assert.ok(Math.abs(minimizedBottomCenter.x) < 1e-6);
    assert.ok(Math.abs(minimizedBottomCenter.y - -24) < 1e-6);
  } finally {
    await act(async () => root.unmount());
  }
});
