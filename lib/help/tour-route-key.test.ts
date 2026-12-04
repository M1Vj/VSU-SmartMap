import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { getGuideForPath, getTourRouteKey as reExportedGetTourRouteKey } from "./guides";
import { getTourRouteKey, TOUR_ROUTE_ENTRIES } from "./tour-route-key";

test("tour-route-key stays pure and free of React, JSX, lucide, or guides.tsx imports", async () => {
  const source = await readFile(new URL("./tour-route-key.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bimport\s+/);
  assert.doesNotMatch(source, /\brequire\s*\(/);
});

test("guides.tsx re-exports the exact getTourRouteKey implementation", () => {
  assert.equal(reExportedGetTourRouteKey, getTourRouteKey);
});

test("getTourRouteKey stays in 100% parity with guides.tsx tourSteps for every route", () => {
  for (const entry of TOUR_ROUTE_ENTRIES) {
    const guide = getGuideForPath(entry.path);
    const expectedHasTour = Boolean(guide.tourSteps && guide.tourSteps.length > 0);
    assert.equal(
      entry.hasTour,
      expectedHasTour,
      `TOUR_ROUTE_ENTRIES[${entry.path}].hasTour must match guides.tsx`,
    );
    assert.equal(
      getTourRouteKey(entry.path),
      expectedHasTour ? entry.path : null,
      `getTourRouteKey(${entry.path}) mismatch`,
    );
  }
});

test("getTourRouteKey handles trailing slashes, nested subpaths, non-tour login/info routes, and unknown routes", () => {
  assert.equal(getTourRouteKey("/"), "/");
  assert.equal(getTourRouteKey("/directory/"), "/directory");
  assert.equal(getTourRouteKey("/boarding-houses/vsu-dorm-1"), "/boarding-houses");
  assert.equal(getTourRouteKey("/owner/listings/abc-123"), "/owner/listings");
  assert.equal(getTourRouteKey("/admin/facilities/xyz/rooms"), "/admin/facilities");

  // Routes without tours must NOT fall back to a parent route's tour key.
  assert.equal(getTourRouteKey("/info"), null);
  assert.equal(getTourRouteKey("/owner/login"), null);
  assert.equal(getTourRouteKey("/owner/login/reset"), null);
  assert.equal(getTourRouteKey("/admin/login"), null);
  assert.equal(getTourRouteKey("/admin/login/callback"), null);

  // Unknown or empty paths return null.
  assert.equal(getTourRouteKey("/nonexistent-route"), null);
  assert.equal(getTourRouteKey(""), null);
  assert.equal(getTourRouteKey(null), null);
  assert.equal(getTourRouteKey(undefined), null);
});

test("TourNudge avoids static import of guides.tsx and loads it dynamically only after localStorage miss", async () => {
  const source = await readFile(
    new URL("../../components/help/tour-nudge.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /from\s+["']@\/lib\/help\/tour-route-key["']/);
  assert.doesNotMatch(source, /import\s+[\s\S]*from\s+["']@\/lib\/help\/guides["']/);
  assert.match(source, /localStorage\.getItem\(storageKey\)/);
  assert.match(source, /import\(["']@\/lib\/help\/guides["']\)/);
  assert.ok(
    source.indexOf("localStorage.getItem(storageKey)") <
      source.indexOf('import("@/lib/help/guides")'),
    "TourNudge must check localStorage before scheduling dynamic guides import",
  );
});
