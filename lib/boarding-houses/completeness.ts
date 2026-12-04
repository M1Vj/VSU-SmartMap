export type ListingCompletenessInput = {
  readonly photoCount: number;
  readonly description: string | null | undefined;
  readonly offeringCount: number;
  readonly hasPricedOffering: boolean;
  readonly contactPhone: string | null | undefined;
  readonly contactFacebook: string | null | undefined;
  readonly contactEmail: string | null | undefined;
  readonly latitude: number | null | undefined;
  readonly longitude: number | null | undefined;
  readonly walkingMinutesToCampusGate: number | null | undefined;
  readonly amenities: {
    readonly wifi?: boolean | null;
    readonly cookingAllowed?: boolean | null;
    readonly furnished?: boolean | null;
    readonly waterIncluded?: boolean | null;
    readonly electricityIncluded?: boolean | null;
    readonly airConditioning?: boolean | null;
    readonly laundryArea?: boolean | null;
    readonly dryingArea?: boolean | null;
    readonly parking?: boolean | null;
    readonly studyArea?: boolean | null;
  };
  readonly occupancyPolicies: readonly string[] | null | undefined;
  readonly advanceMonths: number | null | undefined;
  readonly depositMonths: number | null | undefined;
  readonly hasCurfew?: boolean | null;
  readonly curfewTime?: string | null;
  readonly safetyFeatures: readonly string[] | null | undefined;
};

export type CompletenessChecklistItem = {
  readonly id:
    | "photos"
    | "description"
    | "offerings"
    | "contact"
    | "location"
    | "amenities"
    | "rules"
    | "safety";
  readonly label: string;
  readonly tip: string;
  readonly weight: number;
  readonly complete: boolean;
};

export type CompletenessTier = "needs_work" | "good" | "great";

export type ListingCompletenessResult = {
  readonly score: number;
  readonly tier: CompletenessTier;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly items: readonly CompletenessChecklistItem[];
  readonly missingItems: readonly CompletenessChecklistItem[];
};

const MIN_DESCRIPTION_LENGTH = 40;

export function calculateListingCompleteness(
  input: ListingCompletenessInput,
): ListingCompletenessResult {
  const descriptionLength = (input.description ?? "").trim().length;
  const hasContact = Boolean(
    input.contactPhone?.trim() ||
      input.contactFacebook?.trim() ||
      input.contactEmail?.trim(),
  );
  const hasCoordinates =
    typeof input.latitude === "number" &&
    Number.isFinite(input.latitude) &&
    typeof input.longitude === "number" &&
    Number.isFinite(input.longitude);
  const hasWalkTime =
    typeof input.walkingMinutesToCampusGate === "number" &&
    Number.isFinite(input.walkingMinutesToCampusGate) &&
    input.walkingMinutesToCampusGate >= 0;

  const amenityCount = Object.values(input.amenities).filter(Boolean).length;
  const hasOccupancy = (input.occupancyPolicies?.length ?? 0) > 0;
  const hasMoveInTerms =
    input.advanceMonths !== null &&
    input.advanceMonths !== undefined ||
    (input.depositMonths !== null && input.depositMonths !== undefined);
  const hasCurfewDetail = !input.hasCurfew || Boolean(input.curfewTime?.trim());

  const items: CompletenessChecklistItem[] = [
    {
      id: "photos",
      label: "Listing photos",
      tip: "Add at least 1 photo so students can preview the rooms.",
      weight: 20,
      complete: input.photoCount >= 1,
    },
    {
      id: "description",
      label: "Detailed description",
      tip: "Write at least 40 characters describing the place and surroundings.",
      weight: 15,
      complete: descriptionLength >= MIN_DESCRIPTION_LENGTH,
    },
    {
      id: "offerings",
      label: "Room offerings & rent",
      tip: "Add at least 1 room or bedspace offering with monthly pricing.",
      weight: 15,
      complete: input.offeringCount >= 1 && input.hasPricedOffering,
    },
    {
      id: "contact",
      label: "Contact information",
      tip: "Add a phone number, Facebook link, or email for student inquiries.",
      weight: 15,
      complete: hasContact,
    },
    {
      id: "location",
      label: "Map pin & walk time",
      tip: "Drop the map pin and include walking minutes to campus gate.",
      weight: 10,
      complete: hasCoordinates && hasWalkTime,
    },
    {
      id: "amenities",
      label: "Amenities & utilities",
      tip: "Select at least 2 amenities or included utilities.",
      weight: 10,
      complete: amenityCount >= 2,
    },
    {
      id: "rules",
      label: "Policies & move-in terms",
      tip: "Set occupancy policy and advance/deposit months.",
      weight: 10,
      complete: hasOccupancy && hasMoveInTerms && hasCurfewDetail,
    },
    {
      id: "safety",
      label: "Safety features",
      tip: "List at least 1 safety feature (e.g. CCTV, fenced property).",
      weight: 5,
      complete: (input.safetyFeatures?.length ?? 0) >= 1,
    },
  ];

  const score = items.reduce((sum, item) => sum + (item.complete ? item.weight : 0), 0);
  const missingItems = items.filter((item) => !item.complete);
  const completedCount = items.length - missingItems.length;
  const tier: CompletenessTier =
    score >= 85 ? "great" : score >= 60 ? "good" : "needs_work";

  return {
    score,
    tier,
    completedCount,
    totalCount: items.length,
    items,
    missingItems,
  };
}
