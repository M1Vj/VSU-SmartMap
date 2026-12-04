export const DARK_RASTER_TILE_CLASS = "vsu-dark-raster-tiles";

export const LIGHT_3D_BUILDING_COLOR = "hsl(35, 8%, 82%)";
export const LIGHT_3D_BUILDING_OPACITY = 0.72;

export const DARK_3D_BUILDING_COLOR = "#4f6175";
export const DARK_3D_BUILDING_OPACITY = 0.85;

export interface DarkBasemapStyleTarget {
  getLayer(id: string): unknown;
  setPaintProperty(layerId: string, name: string, value: unknown): unknown;
}

/**
 * High-legibility dark slate paint overrides for OpenFreeMap's `styles/dark`.
 *
 * OpenFreeMap's default dark theme renders buildings (`rgb(10,10,10)`) and roads
 * (`#000`, `#121212`, `#181818`, `rgb(27,27,29)`) nearly pitch-black on a
 * `rgb(12,12,12)` canvas. Lifting the building footprints, walkways, and road
 * hierarchy into distinct cool-slate tones makes campus structures and streets
 * immediately readable while preserving dark-mode comfort and pin contrast.
 */
export const DARK_BASEMAP_PAINT_OVERRIDES: ReadonlyArray<
  readonly [layerId: string, property: string, value: unknown]
> = [
  // Ground & natural features
  ["background", "background-color", "#151b22"],
  ["landuse_residential", "fill-color", "#1b232c"],
  ["landuse_residential", "fill-opacity", 0.65],
  ["landuse_park", "fill-color", "#1b2c23"],
  ["water", "fill-color", "#152c40"],

  // Building footprints (clearly lighter than ground with crisp outline)
  ["building", "fill-color", "#3d4b5c"],
  ["building", "fill-outline-color", "#64778c"],

  // Roads, highways, and campus footpaths
  ["highway_path", "line-color", "#667c91"],
  ["highway_path", "line-opacity", 0.95],
  ["highway_minor", "line-color", "#596c80"],
  ["highway_minor", "line-opacity", 0.95],
  ["highway_major_casing", "line-color", "#2c3744"],
  ["highway_major_inner", "line-color", "#768ba1"],
  ["highway_major_subtle", "line-color", "#5f7387"],
  ["highway_motorway_casing", "line-color", "#344252"],
  ["highway_motorway_inner", "line-color", "#8ca3ba"],
  ["highway_motorway_subtle", "line-color", "#6d8299"],
  ["road_area_pier", "fill-color", "#55677a"],
  ["road_pier", "line-color", "#55677a"],
  ["aeroway-runway-casing", "line-color", "#5e7185"],
  ["railway", "line-color", "#5a6b7d"],
  ["railway_minor", "line-color", "#5a6b7d"],
  ["railway_transit", "line-color", "#5a6b7d"],
];

export function applyDarkBasemapEnhancements(mapLibreMap: DarkBasemapStyleTarget): number {
  let applied = 0;
  for (const [layerId, property, value] of DARK_BASEMAP_PAINT_OVERRIDES) {
    if (!mapLibreMap.getLayer(layerId)) continue;
    mapLibreMap.setPaintProperty(layerId, property, value);
    applied += 1;
  }
  return applied;
}
