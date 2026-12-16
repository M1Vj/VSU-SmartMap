import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the student map warms the navigation chunk while online", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

  assert.match(
    source,
    /const loadNavigationLayer = \(\) => import\("@\/components\/map\/navigation-layer"\)/,
  );
  assert.match(
    source,
    /const loadManualStartPin = \(\) => import\("@\/components\/map\/manual-start-pin"\)/,
  );
  assert.match(source, /void preloadNavigationLayer\(\)/);
});

test("navigation preload waits for service-worker readiness and control", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

  assert.match(source, /function waitForServiceWorkerControl/);
  assert.match(source, /await navigator\.serviceWorker\.ready/);
  assert.match(source, /addEventListener\("controllerchange"/);
  assert.doesNotMatch(source, /serviceWorker\.getRegistration/);
  assert.match(
    source,
    /waitForServiceWorkerControl\(\)[\s\S]*loadNavigationLayer\(\)/,
  );
  assert.match(
    source,
    /Promise\.all\(\[[\s\S]*loadNavigationLayer\(\)[\s\S]*loadManualStartPin\(\)/,
  );
  assert.match(source, /const NavigationLayer = dynamic\([\s\S]*loadNavigationLayer\(\)\.then/);
  assert.match(source, /const ManualStartPin = dynamic\([\s\S]*loadManualStartPin\(\)\.then/);
  assert.doesNotMatch(
    source,
    /const NavigationLayer = dynamic\([\s\S]*waitForServiceWorkerControl\(\)/,
  );
  assert.match(source, /preloadNavigationLayer[\s\S]*catch\(\(\) => undefined\)/);
  assert.match(source, /SW_CONTROL_TIMEOUT_MS = 1500/);
  assert.match(source, /Promise\.race\(\[waitForControl, timeoutPromise\]\)/);
});

test("student map gates live GPS reroutes, protects boarding-house loading/storage, and wires search + HUD upgrades", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

  assert.match(source, /shouldTriggerLiveReroute\(/);
  assert.match(source, /boardingOverlayHydratedRef/);
  assert.match(source, /consumedBoardingHouseParamRef/);
  assert.match(source, /async function loadBoardingHouses\(\)[\s\S]{0,1200}try \{[\s\S]{0,1200}catch[\s\S]{0,400}finally \{[\s\S]{0,200}setIsBoardingLoading\(false\)/);
  assert.match(source, /const searchableItems = useMemo/);
  assert.match(source, /<MapSearchPanel[\s\S]{0,120}items=\{searchableItems\}/);
  assert.match(source, /handleSwitchTransportMode\("walking"\)/);
  assert.match(source, /handleSwitchTransportMode\("driving"\)/);
  assert.match(source, /deriveTurnByTurnSteps/);
  assert.match(source, /Detour around closed path/);
  assert.match(source, /You have arrived at your destination!/);
});

test("floating route action buttons keep WCAG-safe foreground/background pairs across light and dark themes", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

  const dockStart = source.indexOf("data-map-action-dock");
  assert.ok(dockStart >= 0);
  const dockSnippet = source.slice(dockStart, dockStart + 1400);

  // Destructive Clear Route pill must keep destructive background + destructive-foreground text
  // (never overridden by bg-background/95, which leaves white text on an off-white pill).
  assert.match(dockSnippet, /variant=\{hasCommittedOverlay \? "destructive" : "outline"\}/);
  assert.match(
    dockSnippet,
    /hasCommittedOverlay\s*\?\s*"bg-destructive\/95 text-destructive-foreground hover:bg-destructive hover:text-destructive-foreground"\s*:\s*"bg-background\/95 text-foreground hover:bg-background hover:text-foreground"/,
  );
  assert.doesNotMatch(
    dockSnippet,
    /variant=\{hasCommittedOverlay \? "destructive" : "outline"\}[\s\S]{0,200}className="[^"]*bg-background/,
  );

  // Floating outline map pills using bg-background/95 must keep explicit text-foreground + hover:text-foreground.
  for (const label of [
    'aria-label="Use my location as route start"',
    'aria-label="Start route from main gate"',
    'aria-label="Report route"',
  ]) {
    const idx = source.indexOf(label);
    assert.ok(idx >= 0, `expected floating button with ${label}`);
    const buttonBlock = source.slice(Math.max(0, idx - 320), idx + label.length);
    assert.match(buttonBlock, /bg-background\/95/);
    assert.match(buttonBlock, /\btext-foreground\b/);
    assert.match(buttonBlock, /\bhover:text-foreground\b/);
  }
});

test("student map archives Play mode hooks while preserving direct 3D campus map control", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(source, /ViscaPlayControl/);
  assert.doesNotMatch(source, /visca-play-control/);
  assert.doesNotMatch(source, /playModeActive/);
  assert.doesNotMatch(source, /onPlayingChange/);

  assert.match(source, /const Campus3dControl = dynamic/);
  assert.match(
    source,
    /<Campus3dControl[\s\S]*disabled=\{navigationOwnsViewport \|\| isLoading \|\| Boolean\(error\)\}/,
  );
  assert.match(source, /data-map-control="submit-location"/);
  assert.doesNotMatch(source, /is3dVisible && "hidden"/);
  assert.match(source, /data-map-location-obstacle="true"/);
});
