import assert from "node:assert/strict";
import test from "node:test";
import {
  applyDarkBasemapEnhancements,
  DARK_3D_BUILDING_COLOR,
  DARK_BASEMAP_PAINT_OVERRIDES,
  DARK_RASTER_TILE_CLASS,
  type DarkBasemapStyleTarget,
} from "./dark-style.ts";

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

test("applyDarkBasemapEnhancements lifts OpenFreeMap dark buildings, roads, and walkways safely", () => {
  const existingLayers = new Set([
    "background",
    "building",
    "highway_path",
    "highway_minor",
    "highway_major_inner",
    "highway_motorway_inner",
    "water",
  ]);
  const calls: Array<[string, string, unknown]> = [];
  const fakeMap: DarkBasemapStyleTarget = {
    getLayer: (id) => (existingLayers.has(id) ? { id } : undefined),
    setPaintProperty: (layerId, name, value) => {
      calls.push([layerId, name, value]);
    },
  };

  const count = applyDarkBasemapEnhancements(fakeMap);
  assert.equal(count, calls.length);
  assert.ok(count >= 8, "expected building, road, walkway, background, and water overrides");

  const byKey = new Map(calls.map(([l, p, v]) => [`${l}:${p}`, v]));
  const bgLum = hexLuminance(String(byKey.get("background:background-color")));
  const buildingLum = hexLuminance(String(byKey.get("building:fill-color")));
  const buildingOutlineLum = hexLuminance(String(byKey.get("building:fill-outline-color")));
  const minorRoadLum = hexLuminance(String(byKey.get("highway_minor:line-color")));
  const majorRoadLum = hexLuminance(String(byKey.get("highway_major_inner:line-color")));
  const motorwayLum = hexLuminance(String(byKey.get("highway_motorway_inner:line-color")));
  const pathLum = hexLuminance(String(byKey.get("highway_path:line-color")));
  const extrusionLum = hexLuminance(DARK_3D_BUILDING_COLOR);

  // Every building, 3D building, road, and campus walkway must be unmistakably lighter than background.
  assert.ok(buildingLum > bgLum * 4, "2D buildings must be clearly lighter than dark ground");
  assert.ok(buildingOutlineLum > buildingLum, "building outlines must be lighter than building fill");
  assert.ok(extrusionLum > buildingLum, "3D buildings must stand out cleanly in dark mode");
  assert.ok(minorRoadLum > bgLum * 6, "minor roads must be clearly legible over dark ground");
  assert.ok(pathLum > bgLum * 8, "campus footpaths must be clearly legible over dark ground");
  assert.ok(majorRoadLum > minorRoadLum, "major roads must be brighter than minor roads");
  assert.ok(motorwayLum > majorRoadLum, "motorways must be brightest in the road hierarchy");

  // Unknown/missing upstream layers are skipped without throwing.
  assert.equal(calls.some(([layerId]) => layerId === "railway"), false);
  assert.equal(DARK_RASTER_TILE_CLASS, "vsu-dark-raster-tiles");
  assert.ok(DARK_BASEMAP_PAINT_OVERRIDES.length >= 20);
});
