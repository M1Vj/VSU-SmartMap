import test from "node:test";
import assert from "node:assert/strict";

import {
  compactBoardingHousesForPrompt,
  selectBoardingHousesForChatContext,
  shouldIncludeBoardingHouseContext,
} from "./boarding-context.ts";
import { SUGGESTED_QUESTIONS } from "@/lib/constants/chat";
import type { BoardingHouseChatContext } from "@/lib/supabase/queries/boarding-houses.server.ts";

const listing: BoardingHouseChatContext = {
  id: "listing-1",
  slug: "green-gate",
  name: "Green Gate Residence",
  addressLine: "Pangasugan Road",
  priceMin: 2500,
  priceMax: 3200,
  availableSlots: 3,
  roomTypes: ["bedspace"],
  occupancyPolicies: ["female_only"],
  wifi: true,
  cookingAllowed: false,
  furnished: true,
  airConditioning: true,
  laundryArea: false,
  dryingArea: true,
  waterIncluded: true,
  electricityIncluded: false,
  privateBathroom: false,
  advanceMonths: 1,
  depositMonths: 1,
  hasCurfew: true,
  curfewTime: "21:00:00",
  smokingAllowed: false,
  cctv: true,
  walkingMinutesToCampusGate: 7,
};

test("shouldIncludeBoardingHouseContext gates boarding-house retrieval to relevant queries", () => {
  assert.equal(shouldIncludeBoardingHouseContext("Ladies-only boarding houses under ₱3,000?"), true);
  assert.equal(shouldIncludeBoardingHouseContext("Rooms with aircon near campus?"), true);
  for (const query of [
    "Air-con room near VSU",
    "Any bh near the gate?",
    "Looking for a pad or studio",
    "Bed space with no curfew",
    "Under 2500 php",
    "Below 3000 pesos",
  ]) {
    assert.equal(shouldIncludeBoardingHouseContext(query), true, query);
  }
  assert.equal(shouldIncludeBoardingHouseContext("Where is the library?"), false);

  const boardingSuggested = SUGGESTED_QUESTIONS.filter((q) =>
    /boarding|aircon/i.test(q),
  );
  assert.ok(boardingSuggested.length >= 3);
  for (const question of boardingSuggested) {
    assert.equal(
      shouldIncludeBoardingHouseContext(question),
      true,
      `Expected boarding SUGGESTED_QUESTION to match: ${question}`,
    );
  }
});

test("compactBoardingHousesForPrompt keeps compact listing data and true flags only", () => {
  const compact = compactBoardingHousesForPrompt([listing]);

  assert.deepEqual(JSON.parse(compact), [
    {
      listingId: "listing-1",
      slug: "green-gate",
      name: "Green Gate Residence",
      priceMin: 2500,
      priceMax: 3200,
      slots: 3,
      walkMinutes: 7,
      flags: [
        "wifi",
        "furnished",
        "airConditioning",
        "dryingArea",
        "waterIncluded",
        "hasCurfew",
        "cctv",
      ],
      occupancy: ["female_only"],
      roomTypes: ["bedspace"],
    },
  ]);
});

test("selectBoardingHousesForChatContext filters and ranks by price, gender, amenities, walking distance, and name before budget cap", () => {
  const expensiveMale: BoardingHouseChatContext = {
    ...listing,
    id: "listing-male-expensive",
    slug: "pine-boys",
    name: "Pine Boys Lodge",
    addressLine: "Upper Baybay",
    priceMin: 5500,
    priceMax: 6000,
    occupancyPolicies: ["male_only"],
    wifi: false,
    airConditioning: false,
    cookingAllowed: false,
    laundryArea: false,
    walkingMinutesToCampusGate: 20,
  };
  const coedBudgetKitchen: BoardingHouseChatContext = {
    ...listing,
    id: "listing-coed-kitchen",
    slug: "sunny-coed",
    name: "Sunny Coed Pad",
    addressLine: "Lower Campus Gate",
    priceMin: 2200,
    priceMax: 2600,
    occupancyPolicies: ["any_gender"],
    wifi: true,
    cookingAllowed: true,
    airConditioning: false,
    laundryArea: true,
    hasCurfew: false,
    walkingMinutesToCampusGate: 4,
  };
  const femaleAirconBudget: BoardingHouseChatContext = {
    ...listing,
    id: "listing-ladies-ac",
    slug: "green-gate",
    name: "Green Gate Residence",
    priceMin: 2400,
    priceMax: 2900,
    occupancyPolicies: ["female_only"],
    wifi: true,
    airConditioning: true,
    walkingMinutesToCampusGate: 6,
  };

  const all = [expensiveMale, coedBudgetKitchen, femaleAirconBudget];

  const ladiesCap = selectBoardingHousesForChatContext(
    all,
    "Ladies-only boarding house under ₱3,000 with wifi and aircon",
  );
  assert.deepEqual(
    ladiesCap.map((item) => item.listingId),
    ["listing-ladies-ac"],
  );

  const kitchenNoCurfew = selectBoardingHousesForChatContext(
    all,
    "boarding house below 2,500 with kitchen, laundry, no curfew, walking distance",
  );
  assert.equal(kitchenNoCurfew[0]?.listingId, "listing-coed-kitchen");
  assert.equal(
    kitchenNoCurfew.some((item) => item.listingId === "listing-male-expensive"),
    false,
  );

  const byName = selectBoardingHousesForChatContext(all, "Tell me about Sunny Coed Pad");
  assert.equal(byName[0]?.listingId, "listing-coed-kitchen");

  // Budget cap must select the highest-scoring listing even if it appeared last in the input array.
  const tightlyBudgeted = selectBoardingHousesForChatContext(
    [expensiveMale, femaleAirconBudget],
    "Ladies boarding house under 3000",
    320,
  );
  assert.deepEqual(
    tightlyBudgeted.map((item) => item.listingId),
    ["listing-ladies-ac"],
  );
});
