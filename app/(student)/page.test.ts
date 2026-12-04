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
