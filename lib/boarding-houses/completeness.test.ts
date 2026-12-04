import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateListingCompleteness,
  type ListingCompletenessInput,
} from "./completeness.ts";

const emptyListing: ListingCompletenessInput = {
  photoCount: 0,
  description: "",
  offeringCount: 0,
  hasPricedOffering: false,
  contactPhone: null,
  contactFacebook: null,
  contactEmail: null,
  latitude: null,
  longitude: null,
  walkingMinutesToCampusGate: null,
  amenities: {},
  occupancyPolicies: [],
  advanceMonths: null,
  depositMonths: null,
  hasCurfew: false,
  curfewTime: null,
  safetyFeatures: [],
};

const completeListing: ListingCompletenessInput = {
  photoCount: 4,
  description:
    "Quiet student-friendly boarding house 5 minutes from VSU main gate with clean rooms and steady water supply.",
  offeringCount: 2,
  hasPricedOffering: true,
  contactPhone: "09171234567",
  contactFacebook: null,
  contactEmail: "owner@example.com",
  latitude: 10.7445,
  longitude: 124.7921,
  walkingMinutesToCampusGate: 5,
  amenities: {
    wifi: true,
    waterIncluded: true,
    laundryArea: true,
  },
  occupancyPolicies: ["female_only"],
  advanceMonths: 1,
  depositMonths: 0,
  hasCurfew: true,
  curfewTime: "22:00",
  safetyFeatures: ["cctv", "fenced_property"],
};

test("returns 0/100 and all checklist items missing for an empty draft", () => {
  const result = calculateListingCompleteness(emptyListing);
  assert.equal(result.score, 0);
  assert.equal(result.tier, "needs_work");
  assert.equal(result.completedCount, 0);
  assert.equal(result.missingItems.length, result.totalCount);

  const totalWeight = result.items.reduce((sum, item) => sum + item.weight, 0);
  assert.equal(totalWeight, 100);
});

test("returns 100/100 and zero missing items for a fully detailed listing", () => {
  const result = calculateListingCompleteness(completeListing);
  assert.equal(result.score, 100);
  assert.equal(result.tier, "great");
  assert.equal(result.completedCount, result.totalCount);
  assert.equal(result.missingItems.length, 0);
});

test("deducts specific weights and surfaces actionable tips when items are missing", () => {
  const result = calculateListingCompleteness({
    ...completeListing,
    photoCount: 0, // -20
    safetyFeatures: [], // -5
  });
  assert.equal(result.score, 75);
  assert.equal(result.tier, "good");
  assert.deepEqual(
    result.missingItems.map((item) => item.id),
    ["photos", "safety"],
  );
});

test("marks rules incomplete if curfew is enabled without a curfew time", () => {
  const result = calculateListingCompleteness({
    ...completeListing,
    hasCurfew: true,
    curfewTime: "",
  });
  assert.equal(result.score, 90);
  assert.deepEqual(
    result.missingItems.map((item) => item.id),
    ["rules"],
  );
});
