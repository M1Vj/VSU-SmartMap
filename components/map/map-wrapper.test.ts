import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function readMapWrapperSource() {
  return readFile(new URL("./map-wrapper.tsx", import.meta.url), "utf8");
}

test("the public map places the developer link inside Leaflet attribution", async () => {
  const source = await readMapWrapperSource();

  assert.match(source, /function DeveloperAttribution/);
  assert.match(source, /map\.attributionControl\.addAttribution/);
  assert.match(source, /map\.attributionControl\.removeAttribution/);
  assert.match(source, /href="https:\/\/github\.com\/M1Vj"/);
  assert.match(source, /Developed by Vj F Mabansag/);
  assert.match(source, /<DeveloperAttribution \/>/);
});

test("mobile attribution meets the top edge of the fixed student navigation", async () => {
  const source = await readMapWrapperSource();

  assert.match(
    source,
    /\.leaflet-bottom\.leaflet-left\s*\{[\s\S]*margin-bottom:\s*calc\(5rem \+ env\(safe-area-inset-bottom\)\)/,
  );
  assert.match(
    source,
    /\.leaflet-bottom\.leaflet-right\s*\{[\s\S]*margin-bottom:\s*calc\(var\(--student-mobile-nav-height\) \+ env\(safe-area-inset-bottom, 0px\)\)/,
  );
  assert.doesNotMatch(source, /4\.5625rem/);
});

test("mobile attribution stays compact while retaining the legal links", async () => {
  const source = await readMapWrapperSource();
  const mobileStylesStart = source.indexOf("@media (max-width: 768px)");
  const coarseStylesStart = source.indexOf("@media (pointer: coarse)");
  assert.ok(mobileStylesStart >= 0 && coarseStylesStart > mobileStylesStart);

  const mobileStyles = source.slice(mobileStylesStart, coarseStylesStart);
  assert.match(
    mobileStyles,
    /\.map-wrapper \.leaflet-control-attribution\s*\{[\s\S]*font-size:\s*0\.625rem[\s\S]*line-height:\s*1\.2[\s\S]*padding:\s*0 0\.25rem/,
  );
  assert.match(source, /DEVELOPER_ATTRIBUTION/);
  assert.match(source, /Developed by Vj F Mabansag/);
});

test("the map wrapper does not automatically fit route bounds", async () => {
  const source = await readMapWrapperSource();

  assert.doesNotMatch(source, /function getSafeAreaInsetBottom/);
  assert.doesNotMatch(source, /function MapBoundsHandler/);
  assert.doesNotMatch(source, /\.fitBounds\(/);
});

test("satellite imagery switches once to an attributed Carto raster fallback after base tile errors", async () => {
  const source = await readMapWrapperSource();

  assert.match(source, /createTileFallbackState/);
  assert.match(source, /recordTileError/);
  assert.match(source, /satelliteFallbackActive/);
  assert.match(source, /satelliteFallbackUrl/);
  assert.match(source, /tileerror/);
  assert.match(source, /satelliteFallbackAttribution/);
  assert.match(source, /role="status"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /top-32/);
  assert.match(source, /url=\{MAP_TILES\.satelliteUrl\}/);
  assert.doesNotMatch(
    source,
    /attribution=\{MAP_TILES\.satelliteAttribution\}[\s\S]{0,240}url=\{mapStyleUrl\}/,
  );

  const fallbackBranchStart = source.indexOf("satelliteFallbackActive ?");
  const fallbackBranchEnd = source.indexOf("\n          ) : (", fallbackBranchStart);
  assert.ok(fallbackBranchStart >= 0 && fallbackBranchEnd > fallbackBranchStart);
  const fallbackBranch = source.slice(fallbackBranchStart, fallbackBranchEnd);
  assert.match(fallbackBranch, /key="satellite-raster-fallback"/);
  assert.match(fallbackBranch, /url=\{MAP_TILES\.satelliteFallbackUrl\}/);
  assert.doesNotMatch(fallbackBranch, /satelliteTransportUrl|satelliteLabelsUrl/);
});

test("offline satellite misses keep the selected imagery layer and theme surface", async () => {
  const source = await readMapWrapperSource();

  assert.match(source, /browserOfflineRef = useRef\([\s\S]*typeof navigator !== "undefined"[\s\S]*navigator\.onLine === false/);
  assert.match(source, /browserOfflineRef\.current/);
  assert.match(source, /addEventListener\("offline"/);
  assert.match(source, /addEventListener\("online"/);
  assert.match(source, /removeEventListener\("offline"/);
  assert.match(source, /removeEventListener\("online"/);
  assert.match(source, /const handleOnline = \(\) => \{[\s\S]*browserOfflineRef\.current = false/);
  assert.doesNotMatch(source, /function isBrowserOffline/);
  assert.match(source, /\.map-wrapper \.leaflet-container\s*\{[\s\S]*background:\s*hsl\(var\(--background\)\)/);
});

test("all Leaflet maps share one continuous zoom bridge without timing CSS", async () => {
  const controlSource = await readFile(new URL("./continuous-zoom-control.tsx", import.meta.url), "utf8");
  const surfaces = await Promise.all([
    readFile(new URL("./map-wrapper.tsx", import.meta.url), "utf8"),
    readFile(new URL("./location-picker-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/location-preview-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/navigation/editor-map-content.tsx", import.meta.url), "utf8"),
  ]);
  const [source] = surfaces;
  const css = await readFile(new URL("../../app/globals.css", import.meta.url), "utf8");

  for (const surface of surfaces) {
    assert.doesNotMatch(surface, /SmoothWheelZoom|SmoothZoomControl|smooth-wheel-zoom/);
    assert.match(surface, /zoomControl=\{false\}/);
    assert.match(surface, /<ContinuousZoomControl\b/);
    assert.doesNotMatch(surface, /<ZoomControl\b/);
  }

  assert.match(controlSource, /export function ContinuousZoomControl\(/);
  assert.match(controlSource, /nextZoomTarget\(/);
  assert.match(controlSource, /createLeafletContinuousZoom\(/);
  assert.match(controlSource, /new L\.Control\(\{ position \}\)/);
  assert.match(controlSource, /L\.DomUtil\.create\("a"/);
  assert.match(controlSource, /L\.DomEvent\.disableClickPropagation/);
  assert.match(controlSource, /engine\.zoomBy\(/);
  assert.match(controlSource, /wheelDelta:\s*L\.DomEvent\.getWheelDelta/);
  assert.match(controlSource, /zoomIn\.innerHTML = '<span aria-hidden="true">\+<\/span>'/);
  assert.match(controlSource, /zoomOut\.innerHTML = '<span aria-hidden="true">&#x2212;<\/span>'/);
  assert.match(controlSource, /zoomIn\.title = "Zoom in"/);
  assert.match(controlSource, /zoomOut\.title = "Zoom out"/);
  assert.match(controlSource, /setAttribute\("aria-label", label\)/);
  assert.match(controlSource, /\[zoomIn, "Zoom in"\]/);
  assert.match(controlSource, /\[zoomOut, "Zoom out"\]/);
  assert.match(controlSource, /handleZoomControlKey\(/);
  assert.match(controlSource, /if \(nextZoom === targetZoom\) \{/);
  assert.match(controlSource, /DomEvent\.off\(container, "keydown"/);
  assert.match(controlSource, /DomEvent\.off\(container, "mousedown touchstart dblclick contextmenu"/);
  assert.match(controlSource, /engine\.dispose\(\)/);
  assert.match(controlSource, /DomEvent\.off\(zoomIn, "keydown"/);
  assert.match(controlSource, /DomEvent\.off\(zoomOut, "keydown"/);
  assert.match(controlSource, /map\.on\("dragstart", handleDragStart\)/);
  assert.match(controlSource, /map\.off\("dragstart", handleDragStart\)/);
  assert.doesNotMatch(source, /className="leaflet-bottom leaflet-left"/);
  assert.doesNotMatch(source, /leaflet-control-zoom button/);
  assert.doesNotMatch(source, /\.map-wrapper \.leaflet-zoom-anim \.leaflet-zoom-animated/);
  assert.doesNotMatch(css, /\.map-wrapper \.leaflet-zoom-anim \.leaflet-zoom-animated/);
});

test("the map keeps the vector mirror and tile layers current during live map movement", async () => {
  const source = await readMapWrapperSource();

  assert.match(source, /function MapViewportSync\(/);
  assert.match(source, /new ResizeObserver/);
  assert.match(source, /map\.invalidateSize\(\{ pan: false, debounceMoveend: true \}\)/);
  assert.match(source, /resize:\s*\(\) => mapLibreMapRef\.current\?\.resize\(\)/);
  assert.match(source, /updateWhenIdle=\{false\}/);
});

test("all Leaflet raster tile layers request CORS-readable responses and stream during live zoom", async () => {
  const sources = await Promise.all([
    readMapWrapperSource(),
    readFile(new URL("./location-picker-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/location-preview-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/navigation/editor-map-content.tsx", import.meta.url), "utf8"),
  ]);

  for (const source of sources) {
    const tileLayers = source.match(/<TileLayer\b[\s\S]*?\/>/g) ?? [];
    assert.ok(tileLayers.length > 0);
    for (const tileLayer of tileLayers) {
      assert.match(tileLayer, /crossOrigin="anonymous"/);
      assert.match(tileLayer, /updateWhenIdle=\{false\}/);
    }
  }
});

test("dark mode lifts roads and buildings on vector and raster basemaps", async () => {
  const sources = await Promise.all([
    readMapWrapperSource(),
    readFile(new URL("./location-picker-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/location-preview-map.tsx", import.meta.url), "utf8"),
    readFile(new URL("../admin/navigation/editor-map-content.tsx", import.meta.url), "utf8"),
  ]);
  const css = await readFile(new URL("../../app/globals.css", import.meta.url), "utf8");

  assert.match(sources[0], /applyDarkBasemapEnhancements\(mapLibreMap\)/);
  assert.match(sources[0], /DARK_3D_BUILDING_COLOR/);
  assert.match(sources[0], /mapLibreMap\.once\("style\.load", customizeVectorLayer\)/);
  for (const source of sources) {
    assert.match(source, /DARK_RASTER_TILE_CLASS/);
  }
  assert.match(css, /\.vsu-dark-raster-tiles\s*\{[\s\S]*filter:\s*brightness\(1\.55\)/);
});
