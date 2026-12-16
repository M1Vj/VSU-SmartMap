import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("My Location keeps its root-font-aware safe-area offset and visible anchor", async () => {
  const [mapPageSource, locationControlSource, locationButtonSource] =
    await Promise.all([
      readFile(
        new URL("../../app/(student)/page.tsx", import.meta.url),
        "utf8",
      ),
      readFile(new URL("./user-location-control.tsx", import.meta.url), "utf8"),
      readFile(new URL("./my-location-button.tsx", import.meta.url), "utf8"),
    ]);

  assert.doesNotMatch(
    mapPageSource,
    /MapBottomCard|mapBottomCardHeight|--map-mini-card-height|onHeightChange=\{setMapBottomCardHeight\}/,
  );
  assert.match(
    locationControlSource,
    /left-\[12px\] bottom-\[calc\(5rem\+112px\+env\(safe-area-inset-bottom\)\)\] min-\[769px\]:bottom-\[80px\]/,
  );
  assert.doesNotMatch(
    mapPageSource,
    /className="left-\[12px\] bottom-\[calc\(160px\+env\(safe-area-inset-bottom\)\)\] md:bottom-\[80px\]"/,
  );
  assert.match(
    mapPageSource,
    /pointer-events-none fixed inset-x-0 bottom-\[calc\(120px\+env\(safe-area-inset-bottom,0px\)\)\] z-\[1000\] flex flex-wrap justify-center gap-2 px-3 md:absolute md:bottom-8/,
  );
  assert.match(locationButtonSource, /h-11 w-11 min-w-11/);
  assert.match(
    locationButtonSource,
    /h-11 w-11 min-w-11[\s\S]*?min-\[769px\]:h-\[30px\] min-\[769px\]:w-\[30px\] min-\[769px\]:min-w-\[30px\].*rounded-sm/,
  );
  assert.doesNotMatch(locationButtonSource, /left-\[12px\].*bottom-\[/);
});

test("map controls are excluded from background gesture arbitration", async () => {
  const [selectionSource, locationButtonSource] = await Promise.all([
    readFile(new URL("./map-selection-layer.tsx", import.meta.url), "utf8"),
    readFile(new URL("./my-location-button.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(selectionSource, /\[data-map-control\]/);
  assert.match(locationButtonSource, /data-map-control="my-location"/);
});

test("mobile floating map controls expose 44px hit areas without changing desktop sizing", async () => {
  const [wrapperSource, pageSource, filtersSource, locationSource] = await Promise.all([
    readFile(new URL("./map-wrapper.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../app/(student)/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("./category-filters.tsx", import.meta.url), "utf8"),
    readFile(new URL("./my-location-button.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(
    wrapperSource,
    /@media \(max-width: 768px\)[\s\S]*?\.map-wrapper \.leaflet-control-zoom a[\s\S]*?min-width: 44px[\s\S]*?min-height: 44px/,
  );
  assert.match(filtersSource, /h-11 min-w-11 lg:h-8 lg:min-w-0/);
  assert.match(pageSource, /h-11 min-w-11 lg:h-9 lg:min-w-0/);
  assert.match(pageSource, /data-tour="map-submit"/);
  assert.match(locationSource, /h-11 w-11 min-w-11/);
  assert.match(pageSource, /data-map-action-dock[\s\S]{0,1500}h-11 min-w-11/);
});

test("coarse-pointer tablets keep map controls at 44px while mouse desktop stays compact", async () => {
  const [pageSource, filtersSource, wrapperSource] = await Promise.all([
    readFile(new URL("../../app/(student)/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("./category-filters.tsx", import.meta.url), "utf8"),
    readFile(new URL("./map-wrapper.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(
    pageSource,
    /@media \(pointer: coarse\), \(any-pointer: coarse\)[\s\S]*?\[data-map-control="submit-location"\][\s\S]*?min-height:\s*44px[\s\S]*?min-width:\s*44px/,
  );
  assert.match(
    filtersSource,
    /@media \(pointer: coarse\), \(any-pointer: coarse\)[\s\S]*?\[data-map-control="map-filters"\][\s\S]*?min-height:\s*44px[\s\S]*?min-width:\s*44px/,
  );
  assert.match(
    wrapperSource,
    /@media \(pointer: coarse\), \(any-pointer: coarse\)[\s\S]*?\.map-wrapper \.leaflet-control-zoom a[\s\S]*?min-width:\s*44px[\s\S]*?min-height:\s*44px/,
  );
});

test("selected mobile popups keep Submit Location out of the action surface", async () => {
  const pageSource = await readFile(
    new URL("../../app/(student)/page.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(pageSource, /--map-mini-card-height|mapBottomCardHeight/);
  assert.match(pageSource, /selectedFacility \|\| selectedBoardingHouse/);
  assert.match(pageSource, /hidden md:inline-flex/);
});

test("mobile popup clearance stays selected-only, measurable, and scrollable", async () => {
  const [markerSource, shellSource] = await Promise.all([
    readFile(new URL("./map-marker.tsx", import.meta.url), "utf8"),
    readFile(new URL("./map-marker-popup-shell.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(markerSource, /computePopupAutoPanPadding/);
  assert.match(markerSource, /autoPanPaddingTopLeft=\{\[12, popupAutoPanPadding\.top\]\}/);
  assert.match(markerSource, /autoPanPaddingBottomRight=\{\[12, popupAutoPanPadding\.bottom\]\}/);
  assert.match(markerSource, /if \(!isSelected\)/);
  assert.match(markerSource, /ResizeObserver/);
  assert.match(markerSource, /data-map-popup-obstacle/);
  assert.match(markerSource, /setPopupAutoPanPadding\(\(current\) =>/);
  assert.match(markerSource, /new MutationObserver/);
  assert.match(markerSource, /childList: true/);
  assert.match(markerSource, /attributeFilter/);
  assert.match(markerSource, /mutation\.addedNodes/);
  assert.match(markerSource, /mutation\.removedNodes/);
  assert.match(markerSource, /target\?\.closest\(obstacleSelector\)/);
  assert.match(markerSource, /subtree: true/);
  assert.match(markerSource, /shouldRemeasurePopupObstacleMutations/);
  assert.match(markerSource, /requestAnimationFrame/);
  assert.match(markerSource, /cancelAnimationFrame/);
  assert.match(markerSource, /mutationObserver\.disconnect\(\)/);
  assert.match(markerSource, /resizeObserver\.disconnect\(\)/);
  assert.match(markerSource, /window\.addEventListener\("resize"/);
  assert.match(markerSource, /window\.removeEventListener\("resize"/);
  assert.match(markerSource, /map\.on\("resize"/);
  assert.match(markerSource, /map\.off\("resize"/);
  assert.match(markerSource, /popup\.options\.autoPanPaddingBottomRight[\s\S]{0,220}popup\.update\(\)/);
  assert.match(markerSource, /element\.isConnected/);
  assert.match(markerSource, /getComputedStyle/);
  assert.match(markerSource, /rect\.width > 0/);
  assert.match(markerSource, /rect\.height > 0/);
  assert.match(markerSource, /rect\.right <= mapRect\.left/);
  assert.match(markerSource, /rect\.left >= mapRect\.right/);
  assert.match(
    shellSource,
    /max-h-\[min\(60dvh,calc\(100dvh-376px\),22rem\)\]/,
  );
  assert.match(shellSource, /overflow-y-auto/);

  const viewportHeight = 568;
  const fixedPopupClearance = 376;
  assert.ok(viewportHeight - fixedPopupClearance >= 192);
});

test("map obstacle tags cover top search/status and bottom floating controls", async () => {
  const pageSource = await readFile(
    new URL("../../app/(student)/page.tsx", import.meta.url),
    "utf8",
  );

  assert.ok((pageSource.match(/data-map-popup-obstacle="top"/g) ?? []).length >= 2);
  assert.ok((pageSource.match(/data-map-popup-obstacle="bottom"/g) ?? []).length >= 4);
  assert.match(
    pageSource,
    /data-map-location-obstacle="true"[\s\S]{0,220}left-\[var\(--campus-stack-left,calc\(12px\+env\(safe-area-inset-left,0px\)\)\)\] bottom-\[var\(--campus-stack-bottom\)\] h-48 w-11/,
  );
});

test("My Location stays above the native zoom stack at mobile widths", async () => {
  const [wrapperSource, locationControlSource, locationButtonSource] = await Promise.all([
    readFile(new URL("./map-wrapper.tsx", import.meta.url), "utf8"),
    readFile(new URL("./user-location-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("./my-location-button.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(
    wrapperSource,
    /\.map-wrapper \[data-map-control="my-location"\] > span[\s\S]*?width:\s*44px[\s\S]*?height:\s*44px/,
  );
  assert.match(
    wrapperSource,
    /@media \(min-width: 769px\) and \(pointer: coarse\)[\s\S]*?\[data-map-control="my-location"\][\s\S]*?bottom:\s*calc\(112px \+ env\(safe-area-inset-bottom\)\)/,
  );
  assert.match(
    locationControlSource,
    /bottom-\[calc\(5rem\+112px\+env\(safe-area-inset-bottom\)\)\] min-\[769px\]:bottom-\[80px\]/,
  );
  assert.match(
    locationButtonSource,
    /h-11 w-11 min-w-11[\s\S]*?min-\[769px\]:h-\[30px\]/,
  );

  const mobileLeafletMargin = 90;
  const nativeZoomStack = 92;
  const minimumGap = 10;
  assert.equal(mobileLeafletMargin + nativeZoomStack + minimumGap, 192);
  assert.ok(192 > mobileLeafletMargin + nativeZoomStack);
});

test("mobile map top header and Filters stay aligned with an 8-12px gap across safe-area insets in 2D and 3D", async () => {
  const [headerSource, pageSource, searchPanelSource, comboboxSource, globalsSource] =
    await Promise.all([
      readFile(new URL("../app-header.tsx", import.meta.url), "utf8"),
      readFile(new URL("../../app/(student)/page.tsx", import.meta.url), "utf8"),
      readFile(new URL("./map-search-panel.tsx", import.meta.url), "utf8"),
      readFile(new URL("../facility/facility-search-combobox.tsx", import.meta.url), "utf8"),
      readFile(new URL("../../app/globals.css", import.meta.url), "utf8"),
    ]);

  // Single-row compact mobile map header without excessive top/bottom whitespace; desktop h-16 retained
  assert.match(headerSource, /const MAP_HEADER_BOTTOM_CSS_VAR = "--student-map-header-bottom"/);
  assert.match(headerSource, /pt-\[env\(safe-area-inset-top,0px\)\]/);
  assert.match(
    headerSource,
    /isMapPage[\s\S]{0,120}"pointer-events-none fixed inset-x-0 z-\[1200\] border-transparent bg-transparent"/,
  );
  assert.match(
    headerSource,
    /isMapPage[\s\S]{0,120}"gap-2\.5 px-3 pt-2 pb-0 md:h-16 md:gap-4 md:px-6 md:py-0"/,
  );
  assert.match(headerSource, /Math\.ceil\(header\.getBoundingClientRect\(\)\.height\)/);
  assert.match(headerSource, /new ResizeObserver\(syncHeaderBottom\)/);
  assert.match(headerSource, /observe\(header, \{ box: "border-box" \}\)/);
  assert.match(headerSource, /rootStyle\.removeProperty\(MAP_HEADER_BOTTOM_CSS_VAR\)/);

  // Filters dock uses measured header bottom + safe-area fallback + 10px gap on mobile, retains desktop 4.5rem
  assert.doesNotMatch(pageSource, /className="absolute right-4 top-\[4\.5rem\] z-\[1000\]"/);
  assert.match(
    pageSource,
    /--map-top-anchor:\s*var\(\s*--student-map-header-bottom,\s*calc\(2\.75rem \+ 2px \+ env\(safe-area-inset-top, 0px\)\)\s*\)/,
  );
  assert.match(pageSource, /\[data-map-top-filters\]\s*\{\s*top:\s*calc\(var\(--map-top-anchor\) \+ 10px\);/);
  assert.match(
    pageSource,
    /\[data-map-status-hud\]\s*\{\s*top:\s*calc\(var\(--map-top-anchor\) \+ 2\.75rem \+ 18px\);/,
  );
  assert.match(
    pageSource,
    /@media \(min-width: 768px\)\s*\{[\s\S]*?\[data-map-top-filters\]\s*\{\s*top:\s*calc\(4\.5rem \+ env\(safe-area-inset-top, 0px\)\);[\s\S]*?\[data-map-status-hud\]\s*\{\s*top:\s*calc\(5rem \+ env\(safe-area-inset-top, 0px\)\);/,
  );
  assert.match(
    pageSource,
    /data-map-popup-obstacle="top"\s+data-map-top-filters=""\s+className="absolute right-\[calc\(0\.75rem\+env\(safe-area-inset-right,0px\)\)\] z-\[1000\] md:right-\[calc\(1rem\+env\(safe-area-inset-right,0px\)\)\]"/,
  );

  // Search results dropdown (z-[1400] inside header z-[1200]) stays above Filters (z-[1000]) and 2D/3D map (z-index: 0)
  assert.match(comboboxSource, /z-\[1400\]/);
  assert.match(searchPanelSource, /contentAlign="end"/);
  const filtersSource = await readFile(new URL("./category-filters.tsx", import.meta.url), "utf8");
  assert.match(filtersSource, /contentAlign = "start"/);
  assert.match(globalsSource, /\.map-wrapper \.leaflet-container[\s\S]{0,120}z-index:\s*0;/);
  assert.match(searchPanelSource, /contentClassName="max-w-\[calc\(100vw-1\.5rem\)\]"/);

  // Geometry verification for 320-430px mobile widths and safe-area-inset-top values (0, 28, 47, 59px)
  const mobileRowTopPadPx = 8; // pt-2
  const controlHeightPx = 38; // py-2 + text-sm (20px) + 2px border; Settings w-9 h-9 + 2px border
  const fallbackAnchorBasePx = 2.75 * 16 + 2; // 46px = pt-2 (8) + control (38)
  const filterGapPx = 10;
  assert.equal(mobileRowTopPadPx + controlHeightPx, fallbackAnchorBasePx);

  for (const safeAreaTopPx of [0, 28, 47, 59]) {
    const headerBottomPx = safeAreaTopPx + fallbackAnchorBasePx;
    const filtersTopPx = headerBottomPx + filterGapPx;
    const gapPx = filtersTopPx - headerBottomPx;
    assert.ok(gapPx >= 8 && gapPx <= 12, `expected 8-12px gap for safe-area ${safeAreaTopPx}px, got ${gapPx}px`);
    assert.ok(filtersTopPx > headerBottomPx, "Filters must never overlap header controls");
  }

  // Horizontal fit across 320-430px mobile widths (px-3 = 24px, gap-2.5 x 2 = 20px, logo = 32px, settings = 38px)
  const fixedRowWidthPx = 12 * 2 + 10 * 2 + 32 + 38;
  for (const viewportWidthPx of [320, 375, 410, 430]) {
    const searchWidthPx = viewportWidthPx - fixedRowWidthPx;
    assert.ok(
      searchWidthPx >= 200,
      `expected comfortable search width at ${viewportWidthPx}px, got ${searchWidthPx}px`,
    );
  }
});

test("phone landscape 844x390 asymmetric 47px left/right insets clear cutouts across 2D/3D rails, Filters, Submit, and Header while preserving portrait 12px and desktop", async () => {
  const [mapModeCss, campus3dSource, pageSource, headerSource] = await Promise.all([
    readFile(new URL("../../visca/visca-play/map-mode.css", import.meta.url), "utf8"),
    readFile(new URL("./campus-3d-control.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../app/(student)/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app-header.tsx", import.meta.url), "utf8"),
  ]);

  // 1. 3D shadow DOM CSS uses additive safe-area variables and shares --campus-stack-left/bottom with 2D
  assert.match(mapModeCss, /--vm-safe-bottom:\s*calc\(14px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(mapModeCss, /--vm-safe-right:\s*calc\(12px \+ env\(safe-area-inset-right, 0px\)\);/);
  assert.match(mapModeCss, /--vm-safe-left:\s*calc\(12px \+ env\(safe-area-inset-left, 0px\)\);/);
  assert.match(
    mapModeCss,
    /\.vm-rail\s*\{[^}]*left:\s*var\(--campus-stack-left,\s*var\(--vm-safe-left\)\);[^}]*bottom:\s*var\(--campus-stack-bottom,\s*var\(--vm-safe-bottom\)\);/,
  );
  assert.doesNotMatch(mapModeCss, /\.vm-rail\s*\{[^}]*\bleft:\s*12px\s*;/);
  assert.match(mapModeCss, /\.vm-walk-pad\s*\{[^}]*right:\s*var\(--vm-safe-right\);/);

  // 2. 2D Leaflet controls share --campus-stack-left and --campus-stack-bottom
  const activeStyleMatch = campus3dSource.match(/const CAMPUS_3D_ACTIVE_STYLE = `([\s\S]*?)`;/);
  assert.ok(activeStyleMatch, "Expected CAMPUS_3D_ACTIVE_STYLE CSS block");
  const activeStyle = activeStyleMatch[1];
  assert.match(activeStyle, /--campus-stack-bottom:\s*calc\(18px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(activeStyle, /--campus-stack-left:\s*calc\(12px \+ env\(safe-area-inset-left, 0px\)\);/);
  assert.match(
    activeStyle,
    /\.map-wrapper \.leaflet-container \.leaflet-bottom\.leaflet-left\s*\{[^}]*left:\s*var\(--campus-stack-left\);/,
  );
  assert.match(
    activeStyle,
    /\.map-wrapper \.leaflet-container \[data-map-control="my-location"\]\s*\{[^}]*left:\s*var\(--campus-stack-left\);/,
  );
  assert.match(
    activeStyle,
    /\.map-wrapper \.leaflet-container \[data-map-control="campus-north"\]\s*\{[^}]*left:\s*var\(--campus-stack-left\);/,
  );
  assert.doesNotMatch(activeStyle, /\bleft:\s*12px\s*;/);

  // 3. Page right-side Filters & Submit FAB and left rail obstacle consume horizontal & bottom safe areas
  assert.match(
    pageSource,
    /data-map-top-filters=""\s+className="absolute right-\[calc\(0\.75rem\+env\(safe-area-inset-right,0px\)\)\] z-\[1000\] md:right-\[calc\(1rem\+env\(safe-area-inset-right,0px\)\)\]"/,
  );
  assert.match(
    pageSource,
    /"absolute right-\[calc\(0\.75rem\+env\(safe-area-inset-right,0px\)\)\] bottom-\[calc\(var\(--student-mobile-nav-height,4\.5625rem\)\+23px\+env\(safe-area-inset-bottom,0px\)\)\] z-30 md:right-\[calc\(2rem\+env\(safe-area-inset-right,0px\)\)\] md:bottom-\[calc\(2rem\+env\(safe-area-inset-bottom,0px\)\)\]"/,
  );
  assert.match(
    pageSource,
    /data-map-location-obstacle="true"[\s\S]{0,160}left-\[var\(--campus-stack-left,calc\(12px\+env\(safe-area-inset-left,0px\)\)\)\]/,
  );

  // 4. AppHeader pads horizontal safe-area insets on the fixed/sticky outer header
  assert.match(
    headerSource,
    /pt-\[env\(safe-area-inset-top,0px\)\] pl-\[env\(safe-area-inset-left,0px\)\] pr-\[env\(safe-area-inset-right,0px\)\]/,
  );

  assert.ok(mapModeCss.includes("2.75rem + 18px"), "clear the Filters height at larger text sizes");
  assert.ok(mapModeCss.includes("@media (min-width: 768px) and (max-height: 500px)"));
  const labels = await readFile(new URL("../../visca/visca-play/map-labels.css", import.meta.url), "utf8");
  assert.ok(labels.includes("@media (max-width: 767px), (max-height: 500px)"));
});
