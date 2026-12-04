import type { OwnerOfferingInput } from "@/lib/boarding-houses/owner-validation";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// PDF files always start with the 5-byte ASCII signature "%PDF-".
const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Validates that a kept offering room-image path:
 * 1. Belongs to a valid UUID listingId,
 * 2. Matches the exact DB-loaded `oldOfferings` image_path Set for that listing, AND
 * 3. Strictly conforms to `<listingId>/rooms/<uuid-or-hex>.webp` (preventing path traversal
 *    or cross-listing/gallery object references).
 */
export function isValidKeptOfferingImagePath(
  listingId: string,
  candidate: string | null | undefined,
  allowedExistingPaths: ReadonlySet<string>,
): candidate is string {
  if (!candidate || !isUuid(listingId)) return false;
  if (!allowedExistingPaths.has(candidate)) return false;
  const pattern = new RegExp(`^${listingId}/rooms/[0-9a-f-]+\\.webp$`, "i");
  return pattern.test(candidate);
}

/**
 * Validates that a listing photo or room-offering photo path strictly resides
 * inside `<listingId>/` (or `<listingId>/rooms/`) with a safe image filename,
 * rejecting path traversal, backslashes, URL-encoding tricks, and cross-listing paths.
 */
export function isValidListingPhotoNamespacePath(
  path: string | null | undefined,
  listingId: string,
): path is string {
  if (!path || !isUuid(listingId)) return false;
  if (path.includes("..") || path.includes("\\") || path.includes("%")) {
    return false;
  }
  const pattern = new RegExp(
    `^${listingId}/(?:rooms/)?[a-z0-9._-]+\\.(?:webp|png|jpe?g)$`,
    "i",
  );
  return pattern.test(path);
}

/**
 * Verifies the `%PDF-` magic header bytes (0x25 0x50 0x44 0x46 0x2D) rather than
 * trusting the client-supplied MIME type.
 */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_MAGIC_BYTES.length) return false;
  for (let i = 0; i < PDF_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== PDF_MAGIC_BYTES[i]) return false;
  }
  return true;
}

/**
 * Suspended listings cannot be edited or have slots mutated by owners until
 * an administrator resolves the suspension.
 */
export function canOwnerEditListingStatus(status: string): boolean {
  return status !== "suspended";
}

export const OWNER_SUBMITTABLE_LISTING_STATUSES = [
  "draft",
  "rejected",
  "unpublished",
] as const;

/**
 * Only listings in draft, rejected, or unpublished states may be submitted for
 * review by an owner. Live ("published"), already-queued ("pending_review"),
 * and "suspended" listings cannot be pushed back through submitListingForReview.
 */
export function canOwnerSubmitListingStatus(status: string): boolean {
  return (OWNER_SUBMITTABLE_LISTING_STATUSES as readonly string[]).includes(status);
}

/**
 * Normalizes a verification document filename extension to match the validated
 * content type (`.webp` for normalized images, `.pdf` for magic-byte PDFs).
 */
export function normalizeVerificationDocumentFilename(
  originalFilename: string,
  contentType: "application/pdf" | "image/webp",
): string {
  const targetExtension = contentType === "image/webp" ? ".webp" : ".pdf";
  const trimmed = originalFilename.trim();
  const stem = trimmed.replace(/\.[^.]+$/, "");
  return `${stem || "document"}${targetExtension}`;
}

export type ExistingOfferingSnapshot = {
  readonly id?: string | null;
  readonly label: string;
  readonly image_path: string | null;
  readonly has_aircon?: boolean | null;
  readonly private_bathroom?: boolean | null;
};

export type NextOfferingReviewInput = Pick<
  OwnerOfferingInput,
  "label" | "image" | "imagePath"
> & {
  readonly id?: string | null;
};

export type ListingReviewCheckInput = {
  readonly isLive: boolean;
  readonly current: {
    readonly name: string;
    readonly address_line: string;
    readonly latitude: number;
    readonly longitude: number;
    readonly description: string | null;
    readonly safety_features: readonly string[] | null;
  };
  readonly next: {
    readonly name: string;
    readonly addressLine: string;
    readonly latitude: number;
    readonly longitude: number;
    readonly description: string;
    readonly safetyFeatures: readonly string[];
    readonly offerings: readonly NextOfferingReviewInput[];
  };
  readonly galleryPhotosAdded: number;
  readonly galleryPhotosRemoved: number;
  readonly oldOfferings: readonly ExistingOfferingSnapshot[];
  readonly offeringImagesUploaded: number;
};

function sameSortedStrings(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((value, index) => value === sortedB[index]);
}

/**
 * Compares each offering's `(id, label, image_path)` as a bound tuple (or
 * `(label, image_path)` when the caller omits offering IDs) so swapping labels
 * or images between offerings on a live listing cannot bypass admin re-review.
 */
export function haveOfferingsSubstantivelyChanged(input: {
  readonly oldOfferings: readonly ExistingOfferingSnapshot[];
  readonly nextOfferings: readonly NextOfferingReviewInput[];
  readonly offeringImagesUploaded: number;
}): boolean {
  const hasNewOfferingImages =
    input.offeringImagesUploaded > 0 ||
    input.nextOfferings.some((offering) => offering.image.t === "new");
  if (hasNewOfferingImages) return true;

  if (input.oldOfferings.length !== input.nextOfferings.length) return true;

  const bindById = input.nextOfferings.some(
    (offering) => typeof offering.id === "string" && offering.id.length > 0,
  );

  const oldTuples = input.oldOfferings.map((offering) => {
    const label = offering.label.trim();
    const imagePath =
      typeof offering.image_path === "string" && offering.image_path.length > 0
        ? offering.image_path
        : "";
    return bindById
      ? `${offering.id ?? ""}\0${label}\0${imagePath}`
      : `${label}\0${imagePath}`;
  });

  const nextTuples = input.nextOfferings.map((offering) => {
    const label = offering.label.trim();
    const imagePath =
      offering.image.t === "keep" &&
      typeof offering.imagePath === "string" &&
      offering.imagePath.length > 0
        ? offering.imagePath
        : "";
    return bindById
      ? `${offering.id ?? ""}\0${label}\0${imagePath}`
      : `${label}\0${imagePath}`;
  });

  return !sameSortedStrings(oldTuples, nextTuples);
}

/**
 * Determines whether an owner edit to a listing requires admin re-review.
 * Covers identity, location, description, safety features, gallery photo changes,
 * and bound offering `(id, label, image_path)` tuple changes.
 */
export function computeListingRequiresReview(input: ListingReviewCheckInput): boolean {
  if (!input.isLive) return false;

  const substantiveChanged =
    input.next.name !== input.current.name ||
    input.next.addressLine !== input.current.address_line ||
    input.next.latitude !== input.current.latitude ||
    input.next.longitude !== input.current.longitude ||
    input.next.description !== (input.current.description ?? "") ||
    !sameSortedStrings(input.next.safetyFeatures, input.current.safety_features ?? []);

  const galleryPhotosChanged =
    input.galleryPhotosAdded > 0 || input.galleryPhotosRemoved > 0;

  const offeringsChanged = haveOfferingsSubstantivelyChanged({
    oldOfferings: input.oldOfferings,
    nextOfferings: input.next.offerings,
    offeringImagesUploaded: input.offeringImagesUploaded,
  });

  return substantiveChanged || galleryPhotosChanged || offeringsChanged;
}

/**
 * Recomputes listing-level `airConditioning` and `privateBathroom` flags without
 * sticky OR-aggregation from stale previous offering flags.
 *
 * - If any current offering has the feature, the listing flag is `true`.
 * - If no current offering has the feature, but a previous offering DID have it
 *   (which had auto-enabled the listing checkbox on the prior save), the stale
 *   previous listing value does not keep the flag stuck `true`.
 * - Otherwise, the owner's explicit listing-level toggle is respected.
 */
export function resolveListingAmenityFlags(input: {
  readonly formAirConditioning: boolean;
  readonly formPrivateBathroom: boolean;
  readonly offerings: readonly Pick<OwnerOfferingInput, "hasAircon" | "privateBathroom">[];
  readonly previousOfferings?: readonly Pick<
    ExistingOfferingSnapshot,
    "has_aircon" | "private_bathroom"
  >[];
  readonly previousListingAirConditioning?: boolean | null;
  readonly previousListingPrivateBathroom?: boolean | null;
}): { airConditioning: boolean; privateBathroom: boolean } {
  const currentOfferingsHaveAircon = input.offerings.some((o) => o.hasAircon);
  const currentOfferingsHavePrivateBathroom = input.offerings.some(
    (o) => o.privateBathroom,
  );

  const prevOfferingsHadAircon = Boolean(
    input.previousOfferings?.some((o) => Boolean(o.has_aircon)),
  );
  const prevOfferingsHadPrivateBathroom = Boolean(
    input.previousOfferings?.some((o) => Boolean(o.private_bathroom)),
  );

  const airConditioning = currentOfferingsHaveAircon
    ? true
    : prevOfferingsHadAircon && input.previousListingAirConditioning
      ? false
      : input.formAirConditioning;

  const privateBathroom = currentOfferingsHavePrivateBathroom
    ? true
    : prevOfferingsHadPrivateBathroom && input.previousListingPrivateBathroom
      ? false
      : input.formPrivateBathroom;

  return { airConditioning, privateBathroom };
}
