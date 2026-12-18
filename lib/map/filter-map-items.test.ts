import assert from "node:assert/strict";
import test from "node:test";

import { filterMapItems } from "./filter-map-items.ts";
import type { FacilityMapItem } from "@/lib/types/map";

const facilities: FacilityMapItem[] = [
  {
    id: "code",
    name: "Code Hall",
    code: "ABC-123",
    category: "academic",
    coordinates: { lat: 10.7, lng: 124.8 },
  },
  {
    id: "prose",
    name: "Room (Annex)",
    code: "ANNEX",
    category: "academic",
    coordinates: { lat: 10.71, lng: 124.81 },
  },
];

test("normalizes facility code separators in the primary map filter path", () => {
  assert.deepEqual(
    filterMapItems(facilities, "abc 123", ["academic"]).results.map((item) => item.id),
    ["code"],
  );
});

test("keeps punctuation-only map filters as literal name or description matches", () => {
  assert.deepEqual(
    filterMapItems(facilities, "(", ["academic"]).results.map((item) => item.id),
    ["prose"],
  );
});

test("bounds oversized map filter terms", () => {
  const query = "a".repeat(200);
  const item: FacilityMapItem = {
    ...facilities[0],
    id: "long",
    name: "a".repeat(128),
  };

  assert.deepEqual(
    filterMapItems([item], query, ["academic"]).results.map((entry) => entry.id),
    ["long"],
  );
});


test("the official alias respects category filters and distinct libraries", () => {
  const places: FacilityMapItem[] = [
    { id: "lib", code: "LIB", name: "VSU Library", category: "library", coordinates: { lat: 10.74, lng: 124.79 } },
    { id: "ihs", code: "IHSLIB", name: "IHS Library", category: "library", coordinates: { lat: 10.73, lng: 124.79 } },
    { id: "lookalike", code: "L-I-B", name: "VSU Library", category: "library", coordinates: { lat: 10.72, lng: 124.79 } },
  ];
  assert.deepEqual(filterMapItems(places, "Learning Commons", ["library"]).results.map((x) => x.id), ["lib"]);
  assert.deepEqual(filterMapItems(places, "Learning Commons", ["academic"]).results, []);
  assert.deepEqual(filterMapItems(places, "IHS Library", ["library"]).results.map((x) => x.id), ["ihs"]);
  assert.deepEqual(filterMapItems(places, "LIB", ["library"]).results.map((x) => x.id), ["lib", "ihs", "lookalike"]);
});

test("full university alias resolves only the eligible map facility", () => {
  const coordinates = { lat: 10.74, lng: 124.79 };
  const places: FacilityMapItem[] = [
    { id: "new-lib", code: "LIB", name: "VSU New Library", category: "library", coordinates },
    { id: "wrong-name", code: "LIB", name: "Other Library", category: "library", coordinates },
    { id: "wrong-category", code: "LIB", name: "VSU Library", category: "academic", coordinates },
    { id: "old", code: "OLDLIB", name: "Old Library", category: "library", coordinates },
  ];
  const categories = ["library", "academic"] as const;
  assert.deepEqual(
    filterMapItems(places, "University Learning Commons", [...categories]).results.map((item) => item.id),
    ["new-lib"],
  );
  assert.deepEqual(
    filterMapItems(places, "Old Library", ["library"]).results.map((item) => item.id),
    ["old"],
  );
});

test("finds uncoded main-library pins without matching a different slug or code", () => {
  const library: FacilityMapItem = {
    id: "uncoded",
    name: "VSU Library",
    slug: "vsu-library",
    category: "library",
    coordinates: { lat: 10.74, lng: 124.79 },
  };
  const rows: FacilityMapItem[] = [
    library,
    { ...library, id: "other-slug", slug: "other-library" },
    { ...library, id: "lookalike", code: "L-I-B" },
    { ...library, id: "old-library", name: "Old Library" },
    { ...library, id: "wrong-category", category: "academic" },
  ];
  for (const query of ["Learning Commons", "University Learning Commons"]) {
    assert.deepEqual(
      filterMapItems(rows, query, ["library", "academic"]).results.map(({ id }) => id),
      ["uncoded"],
    );
    assert.deepEqual(filterMapItems(rows, query, ["academic"]).results, []);
  }
});
