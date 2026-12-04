import type { BoardingHouseChatContext } from "@/lib/supabase/queries/boarding-houses.server";

const BOARDING_QUERY_PATTERN =
  /\b(boarding|board house|bh|bed\s*space|bedspace|dorm|rent|rental|room for rent|apartment|studio|pad|stay|live off campus|ladies|male only|female only|air\s*-?\s*con(?:dition(?:ed|ing)?)?|curfew|php|pesos?)\b|₱/i;

export type CompactBoardingHouse = {
  listingId: string;
  slug: string;
  name: string;
  priceMin: number | null;
  priceMax: number | null;
  slots: number | null;
  walkMinutes: number | null;
  flags: string[];
  occupancy: readonly string[];
  roomTypes: readonly string[];
};

const flagKeys: Array<[keyof BoardingHouseChatContext, string]> = [
  ["wifi", "wifi"],
  ["cookingAllowed", "cookingAllowed"],
  ["furnished", "furnished"],
  ["airConditioning", "airConditioning"],
  ["laundryArea", "laundryArea"],
  ["dryingArea", "dryingArea"],
  ["waterIncluded", "waterIncluded"],
  ["electricityIncluded", "electricityIncluded"],
  ["privateBathroom", "privateBathroom"],
  ["hasCurfew", "hasCurfew"],
  ["smokingAllowed", "smokingAllowed"],
  ["cctv", "cctv"],
];

const BOARDING_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "any",
  "are",
  "at",
  "below",
  "boarding",
  "board",
  "campus",
  "for",
  "house",
  "houses",
  "in",
  "is",
  "less",
  "looking",
  "may",
  "na",
  "near",
  "of",
  "or",
  "php",
  "rent",
  "rental",
  "room",
  "rooms",
  "sa",
  "than",
  "the",
  "to",
  "under",
  "vsu",
  "with",
]);

type ParsedBoardingCriteria = {
  priceCap: number | null;
  preferCheap: boolean;
  maxWalkMinutes: number | null;
  preferNearCampus: boolean;
  gender: "female" | "male" | "any_gender" | "family_only" | null;
  strictGenderOnly: boolean;
  amenities: Partial<Record<keyof BoardingHouseChatContext, boolean>>;
  noCurfew: boolean;
  roomTypes: string[];
  tokens: string[];
};

function parseAmount(rawNumber: string, suffix?: string): number | null {
  const numeric = Number(rawNumber.replace(/,/g, ""));
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const amount = suffix ? numeric * 1000 : numeric;
  return amount >= 200 ? Math.round(amount) : null;
}

function parseBoardingQueryCriteria(query: string): ParsedBoardingCriteria {
  const normalized = query.toLowerCase();

  let priceCap: number | null = null;
  const capPatterns = [
    /(?:under|below|less\s+than|max(?:imum)?|at\s+most|within|up\s+to|budget(?:\s+of)?|<=)\s*(?:₱|php|p)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b(?!\s*(?:min|mins|minutes?|meters?|m|km|slots?|rooms?|months?)\b)/i,
    /(?:₱|php)\s*([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:or\s+less|and\s+below|below|under|max)\b/i,
    /\b([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:pesos?\s+)?(?:or\s+less|and\s+below)\b/i,
  ];
  for (const pattern of capPatterns) {
    const match = query.match(pattern);
    if (match) {
      const parsed = parseAmount(match[1], match[2]);
      if (parsed !== null) {
        priceCap = parsed;
        break;
      }
    }
  }

  const walkMatch = query.match(
    /(?:within|under|less\s+than|max|<=)\s*(\d{1,2})\s*(?:min|mins|minutes?)\b/i,
  );
  const maxWalkMinutes = walkMatch ? Number(walkMatch[1]) : null;
  const preferNearCampus =
    maxWalkMinutes !== null ||
    /\b(walk(?:ing|able)?|near\s+(?:campus|gate|vsu)|close\s+to\s+(?:campus|gate|vsu)|malapit|duol)\b/i.test(
      query,
    );

  const preferCheap = /\b(cheap|affordable|budget|mura|barato)\b/i.test(query);

  let gender: ParsedBoardingCriteria["gender"] = null;
  let strictGenderOnly = false;
  if (/\b(ladies|lady|female|girls?|women|babae)\b/i.test(query)) {
    gender = "female";
    strictGenderOnly = /\b(ladies|female|girls?)\s*[-]?\s*only\b/i.test(query);
  } else if (/\b(boys?|male|men|lalaki)\b/i.test(query)) {
    gender = "male";
    strictGenderOnly = /\b(boys?|male|men)\s*[-]?\s*only\b/i.test(query);
  } else if (/\b(co-?ed|mixed|any\s+gender)\b/i.test(query)) {
    gender = "any_gender";
  } else if (/\b(family|families)\b/i.test(query)) {
    gender = "family_only";
  }

  const noCurfew = /\b(no\s+curfew|without\s+curfew|walang\s+curfew|walay\s+curfew)\b/i.test(query);
  const amenities: ParsedBoardingCriteria["amenities"] = {};
  if (/\b(wi-?fi|internet)\b/i.test(query)) amenities.wifi = true;
  if (/\b(air\s*-?\s*con(?:dition(?:ed|ing)?)?|ac)\b/i.test(query)) amenities.airConditioning = true;
  if (/\b(cook(?:ing)?|kitchen)\b/i.test(query)) amenities.cookingAllowed = true;
  if (/\b(laundry|washing)\b/i.test(query)) amenities.laundryArea = true;
  if (/\b(drying|sampayan)\b/i.test(query)) amenities.dryingArea = true;
  if (/\bfurnished\b/i.test(query)) amenities.furnished = true;
  if (/\b(private\s+(?:cr|bath(?:room)?|toilet)|own\s+(?:cr|bath(?:room)?|toilet)|solo\s+cr)\b/i.test(query)) {
    amenities.privateBathroom = true;
  }
  if (/\b((?:free|included)\s+water|water\s+included)\b/i.test(query)) amenities.waterIncluded = true;
  if (/\b((?:free|included)\s+(?:electricity|power|kuryente)|(?:electricity|power)\s+included)\b/i.test(query)) {
    amenities.electricityIncluded = true;
  }
  if (/\b(cctv|security\s+camera)\b/i.test(query)) amenities.cctv = true;
  if (!noCurfew && /\bcurfew\b/i.test(query)) amenities.hasCurfew = true;

  const roomTypes: string[] = [];
  if (/\bbed\s*space\b/i.test(query)) roomTypes.push("bedspace");
  if (/\b(private\s+room|solo\s+room|single\s+room)\b/i.test(query)) roomTypes.push("private_room");
  if (/\b(shared\s+room|sharing)\b/i.test(query)) roomTypes.push("shared_room");
  if (/\bstudio\b/i.test(query)) roomTypes.push("studio");
  if (/\b(whole\s+unit|apartment)\b/i.test(query)) roomTypes.push("whole_unit");

  const tokens = normalized
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !BOARDING_STOP_WORDS.has(token) && !/^\d+$/.test(token));

  return {
    priceCap,
    preferCheap,
    maxWalkMinutes,
    preferNearCampus,
    gender,
    strictGenderOnly,
    amenities,
    noCurfew,
    roomTypes,
    tokens: Array.from(new Set(tokens)),
  };
}

function matchesHardFilters(
  listing: BoardingHouseChatContext,
  criteria: ParsedBoardingCriteria,
): boolean {
  if (criteria.priceCap !== null) {
    const effectiveMin = listing.priceMin ?? listing.priceMax;
    if (effectiveMin !== null && effectiveMin > criteria.priceCap) {
      return false;
    }
  }

  if (criteria.maxWalkMinutes !== null && listing.walkingMinutesToCampusGate !== null) {
    if (listing.walkingMinutesToCampusGate > criteria.maxWalkMinutes) {
      return false;
    }
  }

  if (criteria.gender === "female") {
    if (criteria.strictGenderOnly) {
      if (!listing.occupancyPolicies.includes("female_only")) return false;
    } else if (
      listing.occupancyPolicies.length > 0 &&
      !listing.occupancyPolicies.includes("female_only") &&
      !listing.occupancyPolicies.includes("any_gender")
    ) {
      return false;
    }
  } else if (criteria.gender === "male") {
    if (criteria.strictGenderOnly) {
      if (!listing.occupancyPolicies.includes("male_only")) return false;
    } else if (
      listing.occupancyPolicies.length > 0 &&
      !listing.occupancyPolicies.includes("male_only") &&
      !listing.occupancyPolicies.includes("any_gender")
    ) {
      return false;
    }
  } else if (criteria.gender === "any_gender") {
    if (
      listing.occupancyPolicies.length > 0 &&
      !listing.occupancyPolicies.includes("any_gender")
    ) {
      return false;
    }
  } else if (criteria.gender === "family_only") {
    if (
      listing.occupancyPolicies.length > 0 &&
      !listing.occupancyPolicies.includes("family_only")
    ) {
      return false;
    }
  }

  return true;
}

function scoreBoardingListing(
  listing: BoardingHouseChatContext,
  criteria: ParsedBoardingCriteria,
): number {
  let score = 0;

  if (criteria.priceCap !== null) {
    const effectiveMin = listing.priceMin ?? listing.priceMax;
    if (effectiveMin !== null && effectiveMin <= criteria.priceCap) {
      score += 30;
    }
  }

  if (criteria.preferCheap && listing.priceMin !== null) {
    score += Math.max(0, Math.round((5000 - listing.priceMin) / 250));
  }

  if (criteria.gender === "female") {
    if (listing.occupancyPolicies.includes("female_only")) score += 40;
    else if (listing.occupancyPolicies.includes("any_gender")) score += 10;
  } else if (criteria.gender === "male") {
    if (listing.occupancyPolicies.includes("male_only")) score += 40;
    else if (listing.occupancyPolicies.includes("any_gender")) score += 10;
  } else if (criteria.gender === "any_gender" && listing.occupancyPolicies.includes("any_gender")) {
    score += 30;
  } else if (criteria.gender === "family_only" && listing.occupancyPolicies.includes("family_only")) {
    score += 30;
  }

  for (const [key, desired] of Object.entries(criteria.amenities) as Array<
    [keyof BoardingHouseChatContext, boolean]
  >) {
    if (Boolean(listing[key]) === desired) {
      score += 25;
    } else {
      score -= 10;
    }
  }

  if (criteria.noCurfew) {
    score += listing.hasCurfew ? -15 : 25;
  }

  if (criteria.preferNearCampus && listing.walkingMinutesToCampusGate !== null) {
    score += Math.max(0, 20 - listing.walkingMinutesToCampusGate);
  }

  for (const roomType of criteria.roomTypes) {
    if (listing.roomTypes.includes(roomType as BoardingHouseChatContext["roomTypes"][number])) {
      score += 20;
    }
  }

  const name = listing.name.toLowerCase();
  const address = listing.addressLine.toLowerCase();
  const slug = listing.slug.toLowerCase();
  for (const token of criteria.tokens) {
    if (name.includes(token)) score += 35;
    else if (slug.includes(token)) score += 25;
    else if (address.includes(token)) score += 18;
  }

  if ((listing.availableSlots ?? 0) > 0) {
    score += 4;
  }

  return score;
}

export function shouldIncludeBoardingHouseContext(query: string): boolean {
  return BOARDING_QUERY_PATTERN.test(query);
}

export function selectBoardingHousesForChatContext(
  listings: readonly BoardingHouseChatContext[],
  query?: string,
  maxChars = 2000,
): CompactBoardingHouse[] {
  const trimmedQuery = query?.trim();
  let ordered: readonly BoardingHouseChatContext[] = listings;

  if (trimmedQuery) {
    const criteria = parseBoardingQueryCriteria(trimmedQuery);
    ordered = listings
      .map((listing, index) => ({
        listing,
        index,
        matches: matchesHardFilters(listing, criteria),
        score: scoreBoardingListing(listing, criteria),
      }))
      .filter(({ matches }) => matches)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const aPrice = a.listing.priceMin ?? Number.POSITIVE_INFINITY;
        const bPrice = b.listing.priceMin ?? Number.POSITIVE_INFINITY;
        if (aPrice !== bPrice) return aPrice - bPrice;
        const aWalk = a.listing.walkingMinutesToCampusGate ?? Number.POSITIVE_INFINITY;
        const bWalk = b.listing.walkingMinutesToCampusGate ?? Number.POSITIVE_INFINITY;
        if (aWalk !== bWalk) return aWalk - bWalk;
        return a.index - b.index;
      })
      .map(({ listing }) => listing);
  }

  const selected: CompactBoardingHouse[] = [];
  let totalChars = 2; // "[]"

  for (const listing of ordered) {
    const compact = toCompactBoardingHouse(listing);
    const entryLength = JSON.stringify(compact).length + (selected.length > 0 ? 1 : 0);
    if (totalChars + entryLength > maxChars) {
      break;
    }
    selected.push(compact);
    totalChars += entryLength;
  }

  return selected;
}

export function compactBoardingHousesForPrompt(
  listings: readonly BoardingHouseChatContext[],
  maxChars = 2000,
  query?: string,
): string {
  return JSON.stringify(selectBoardingHousesForChatContext(listings, query, maxChars));
}

function toCompactBoardingHouse(listing: BoardingHouseChatContext): CompactBoardingHouse {
  return {
    listingId: listing.id,
    slug: listing.slug,
    name: listing.name,
    priceMin: listing.priceMin,
    priceMax: listing.priceMax,
    slots: listing.availableSlots,
    walkMinutes: listing.walkingMinutesToCampusGate,
    flags: flagKeys
      .filter(([key]) => Boolean(listing[key]))
      .map(([, label]) => label),
    occupancy: listing.occupancyPolicies,
    roomTypes: listing.roomTypes,
  };
}
