import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FACILITY_CATEGORY_META } from "@/lib/constants/facilities";
import {
  isFacilityFilterRoute,
  resolveFacilityQueryHydration,
  resolveInitialSelectedCategories,
  shouldTriggerTabNavigation,
} from "./app-context";

const ALL_CATEGORIES = Object.keys(FACILITY_CATEGORY_META);

test("isFacilityFilterRoute limits facility filter sync strictly to / and /directory", () => {
  assert.equal(isFacilityFilterRoute("/"), true);
  assert.equal(isFacilityFilterRoute("/directory"), true);
  assert.equal(isFacilityFilterRoute("/events"), false);
  assert.equal(isFacilityFilterRoute("/schedule"), false);
  assert.equal(isFacilityFilterRoute("/boarding-houses"), false);
  assert.equal(isFacilityFilterRoute("/chat"), false);
  assert.equal(isFacilityFilterRoute("/info"), false);
  assert.equal(isFacilityFilterRoute(null), false);
});

test("resolveInitialSelectedCategories ignores /events?category=... so map filters are not wiped", () => {
  assert.deepEqual(
    resolveInitialSelectedCategories("/events", "workshop"),
    ALL_CATEGORIES,
  );
  assert.deepEqual(
    resolveInitialSelectedCategories("/events", "academic"),
    ALL_CATEGORIES,
  );
  assert.deepEqual(
    resolveInitialSelectedCategories("/", "academic,dining"),
    ["academic", "dining"],
  );
  assert.deepEqual(
    resolveInitialSelectedCategories("/directory", "research"),
    ["research"],
  );
});

test("resolveFacilityQueryHydration hydrates ?q= on / and /directory when URL changes externally", () => {
  assert.equal(
    resolveFacilityQueryHydration({
      pathname: "/",
      urlQuery: "Engineering Hall",
      lastSyncedSearch: "",
    }),
    "Engineering Hall",
  );
  assert.equal(
    resolveFacilityQueryHydration({
      pathname: "/directory",
      urlQuery: "ICT101",
      lastSyncedSearch: "",
    }),
    "ICT101",
  );
  assert.equal(
    resolveFacilityQueryHydration({
      pathname: "/",
      urlQuery: "Engineering Hall",
      lastSyncedSearch: "Engineering Hall",
    }),
    null,
  );
  assert.equal(
    resolveFacilityQueryHydration({
      pathname: "/events",
      urlQuery: "Orientation",
      lastSyncedSearch: "",
    }),
    null,
  );
});

test("shouldTriggerTabNavigation skips navigation when clicking the already-active tab", () => {
  assert.equal(shouldTriggerTabNavigation("/", "/"), false);
  assert.equal(shouldTriggerTabNavigation("/directory", "/directory"), false);
  assert.equal(shouldTriggerTabNavigation("/events", "/"), true);
  assert.equal(shouldTriggerTabNavigation("/", "/schedule"), true);
});

test("contexts use safe-local-storage and useIsMobile uses useSyncExternalStore", () => {
  const appContextSource = readFileSync(
    new URL("./app-context.tsx", import.meta.url),
    "utf8",
  );
  const mapStyleSource = readFileSync(
    new URL("./map-style-context.tsx", import.meta.url),
    "utf8",
  );
  const isMobileSource = readFileSync(
    new URL("../hooks/use-is-mobile.ts", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(
    appContextSource,
    /\blocalStorage\.(getItem|setItem|removeItem)\b/,
  );
  assert.match(appContextSource, /safe-local-storage/);

  assert.doesNotMatch(
    mapStyleSource,
    /\blocalStorage\.(getItem|setItem|removeItem)\b/,
  );
  assert.match(mapStyleSource, /safe-local-storage/);

  assert.match(isMobileSource, /useSyncExternalStore/);
  assert.match(isMobileSource, /return false;/);
});
