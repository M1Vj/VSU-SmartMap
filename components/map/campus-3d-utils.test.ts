import assert from "node:assert/strict";
import test from "node:test";
import { FACILITY_CATEGORY_META } from "@/lib/constants/facilities";
import { MAP_DEFAULT_CENTER } from "@/lib/constants/map";
import {
  getBoardingHousePinAsset,
  getPinAssetForCategory,
} from "@/lib/map/pins";
import {
  FACILITY_CATEGORIES,
  type FacilityCategory,
} from "@/lib/types/facility";
import type { BoardingHouseMapItem, FacilityMapItem, MapItem } from "@/lib/types/map";
import {
  BOARDING_HOUSE_PIN_COLOR,
  DEFAULT_FACILITY_PIN_COLOR,
  resolveFacilityPinColor,
  sanitizePinColor,
  toViscaMapFacilities,
} from "./campus-3d-utils";

const CAMPUS_COORD = {
  lat: MAP_DEFAULT_CENTER.lat,
  lng: MAP_DEFAULT_CENTER.lng,
};

function makeFacility(
  id: string,
  category?: FacilityCategory,
): FacilityMapItem {
  return {
    id,
    name: `Facility ${id}`,
    category,
    coordinates: CAMPUS_COORD,
  };
}

function makeBoardingHouse(id: string): BoardingHouseMapItem {
  return {
    kind: "boarding_house",
    id,
    slug: id,
    name: `Boarding House ${id}`,
    coordinates: CAMPUS_COORD,
    summary: {
      id,
      slug: id,
      name: `Boarding House ${id}`,
      priceMin: 2500,
    } as BoardingHouseMapItem["summary"],
  };
}

test("toViscaMapFacilities matches exact 2D category pin colors for every facility category", () => {
  const items: MapItem[] = FACILITY_CATEGORIES.map((category) =>
    makeFacility(`fac-${category}`, category),
  );
  const converted = toViscaMapFacilities(items);
  assert.equal(converted.length, FACILITY_CATEGORIES.length);

  for (const [index, category] of FACILITY_CATEGORIES.entries()) {
    const expected = FACILITY_CATEGORY_META[category].color;
    assert.equal(
      converted[index].color,
      expected,
      `3D color for category ${category} must match FACILITY_CATEGORY_META`,
    );

    const minimized2d = getPinAssetForCategory(category, { minimized: true });
    const full2d = getPinAssetForCategory(category);
    assert.ok(
      minimized2d.html.includes(`fill="${expected}"`),
      `2D minimized dot for ${category} should use ${expected}`,
    );
    assert.ok(
      full2d.html.includes(`fill="${expected}"`),
      `2D full pin for ${category} should use ${expected}`,
    );
  }
});

test("toViscaMapFacilities matches exact 2D boarding-house color and category fallbacks", () => {
  const boardingHouse = makeBoardingHouse("bh-1");
  const missingCategory = makeFacility("fac-missing", undefined);
  const unknownCategory = {
    ...makeFacility("fac-unknown"),
    category: "nonexistent" as unknown as FacilityCategory,
  };
  const protoCategory = {
    ...makeFacility("fac-proto"),
    category: "constructor" as unknown as FacilityCategory,
  };

  const converted = toViscaMapFacilities([
    boardingHouse,
    missingCategory,
    unknownCategory,
    protoCategory,
  ]);
  const byId = new Map(converted.map((item) => [item.id, item]));

  assert.equal(byId.get("bh-1")?.color, BOARDING_HOUSE_PIN_COLOR);
  const bh2dDot = getBoardingHousePinAsset({ priceMin: 2500, minimized: true });
  const bh2dPill = getBoardingHousePinAsset({ priceMin: 2500 });
  assert.ok(bh2dDot.html.includes(`fill="${BOARDING_HOUSE_PIN_COLOR}"`));
  assert.ok(bh2dPill.html.includes(`background:${BOARDING_HOUSE_PIN_COLOR}`));

  // Missing and unrecognized categories match MapMarker's `item.category ?? "academic"` fallback.
  assert.equal(byId.get("fac-missing")?.color, DEFAULT_FACILITY_PIN_COLOR);
  assert.equal(byId.get("fac-unknown")?.color, DEFAULT_FACILITY_PIN_COLOR);
  assert.equal(byId.get("fac-proto")?.color, DEFAULT_FACILITY_PIN_COLOR);
  assert.equal(resolveFacilityPinColor(missingCategory), FACILITY_CATEGORY_META.academic.color);
});

test("sanitizePinColor accepts only safe 3/6-digit hex strings and rejects CSS injection payloads", () => {
  assert.equal(sanitizePinColor("#10B981"), "#10b981");
  assert.equal(sanitizePinColor("  #059669  "), "#059669");
  assert.equal(sanitizePinColor("#AbC"), "#abc");

  for (const unsafe of [
    "",
    "   ",
    "emerald",
    "red",
    "rgb(16, 185, 129)",
    "var(--vm-ink)",
    "#10b981; background: url(https://evil.example)",
    "#10b98100",
    "#1234",
    "#12",
    "#gggggg",
    null,
    undefined,
    123456,
    {},
  ]) {
    assert.equal(sanitizePinColor(unsafe), null, `should reject ${String(unsafe)}`);
  }
});

test("toViscaMapFacilities filters invalid or off-campus items and deduplicates by id", () => {
  const valid = makeFacility("dup", "medical");
  const duplicate = makeFacility("dup", "dining");
  const offCampus: FacilityMapItem = {
    id: "far",
    name: "Off Campus",
    category: "landmark",
    coordinates: { lat: 14.5995, lng: 120.9842 },
  };
  const blankName: FacilityMapItem = {
    id: "blank",
    name: "   ",
    category: "office",
    coordinates: CAMPUS_COORD,
  };

  const result = toViscaMapFacilities([valid, duplicate, offCampus, blankName]);
  assert.deepEqual(result, [
    {
      id: "dup",
      name: "Facility dup",
      lat: CAMPUS_COORD.lat,
      lng: CAMPUS_COORD.lng,
      color: FACILITY_CATEGORY_META.medical.color,
    },
  ]);
});
