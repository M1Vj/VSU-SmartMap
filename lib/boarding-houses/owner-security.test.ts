import test, { mock } from "node:test";
import assert from "node:assert/strict";

import {
  OWNER_SUBMITTABLE_LISTING_STATUSES,
  canOwnerEditListingStatus,
  canOwnerSubmitListingStatus,
  computeListingRequiresReview,
  hasPdfMagicBytes,
  isValidKeptOfferingImagePath,
  normalizeVerificationDocumentFilename,
  resolveListingAmenityFlags,
} from "./owner-security.ts";

const LISTING_UUID = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_UUID = "999e4567-e89b-12d3-a456-426614174999";
const VALID_ROOM_PATH = `${LISTING_UUID}/rooms/abcdef01-2345-4678-9abc-def012345678.webp`;

test("isValidKeptOfferingImagePath requires both DB ownership Set AND strict rooms/*.webp regex", () => {
  const allowed = new Set([VALID_ROOM_PATH]);

  assert.equal(isValidKeptOfferingImagePath(LISTING_UUID, VALID_ROOM_PATH, allowed), true);

  // Path traversal attempts must fail even if someone somehow injected them or tested prefixes.
  assert.equal(
    isValidKeptOfferingImagePath(
      LISTING_UUID,
      `${LISTING_UUID}/rooms/../../${OTHER_UUID}/rooms/abcd.webp`,
      new Set([`${LISTING_UUID}/rooms/../../${OTHER_UUID}/rooms/abcd.webp`]),
    ),
    false,
  );

  // Valid format but NOT in the DB-loaded oldOfferings set must fail.
  assert.equal(
    isValidKeptOfferingImagePath(
      LISTING_UUID,
      `${LISTING_UUID}/rooms/deadbeef-0000-4000-8000-000000000000.webp`,
      allowed,
    ),
    false,
  );

  // Gallery photo (missing /rooms/ subfolder) must fail even if present in set.
  const galleryPath = `${LISTING_UUID}/abcdef01.webp`;
  assert.equal(
    isValidKeptOfferingImagePath(LISTING_UUID, galleryPath, new Set([galleryPath])),
    false,
  );

  // Non-webp extension must fail.
  const jpgPath = `${LISTING_UUID}/rooms/abcdef01.jpg`;
  assert.equal(
    isValidKeptOfferingImagePath(LISTING_UUID, jpgPath, new Set([jpgPath])),
    false,
  );

  // Non-UUID listingId (e.g. regex metacharacters) must fail closed.
  assert.equal(
    isValidKeptOfferingImagePath(
      ".*",
      `${LISTING_UUID}/rooms/abcd.webp`,
      new Set([`${LISTING_UUID}/rooms/abcd.webp`]),
    ),
    false,
  );
});

test("hasPdfMagicBytes verifies %PDF- header bytes rather than trusting MIME type", () => {
  const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  assert.equal(hasPdfMagicBytes(validPdf), true);

  // HTML or script spoofed as application/pdf must fail.
  const spoofedHtml = new TextEncoder().encode("<html><script>alert(1)</script></html>");
  assert.equal(hasPdfMagicBytes(spoofedHtml), false);

  // Truncated / empty buffers must fail.
  assert.equal(hasPdfMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46])), false);
  assert.equal(hasPdfMagicBytes(new Uint8Array()), false);
});

test("canOwnerEditListingStatus blocks suspended listings and allows non-suspended statuses", () => {
  assert.equal(canOwnerEditListingStatus("suspended"), false);
  assert.equal(canOwnerEditListingStatus("draft"), true);
  assert.equal(canOwnerEditListingStatus("published"), true);
  assert.equal(canOwnerEditListingStatus("rejected"), true);
  assert.equal(canOwnerEditListingStatus("unpublished"), true);
});

test("computeListingRequiresReview triggers on offering label and offering image changes for live listings", () => {
  const baseCurrent = {
    name: "Green Gate Residence",
    address_line: "Pangasugan Road",
    latitude: 10.7445,
    longitude: 124.7921,
    description: "Clean student rooms.",
    safety_features: ["cctv"],
  };

  const baseNext = {
    name: "Green Gate Residence",
    addressLine: "Pangasugan Road",
    latitude: 10.7445,
    longitude: 124.7921,
    description: "Clean student rooms.",
    safetyFeatures: ["cctv"],
    offerings: [
      {
        label: "Standard Bedspace",
        image: { t: "keep" as const },
        imagePath: VALID_ROOM_PATH,
      },
    ],
  };

  const oldOfferings = [
    { label: "Standard Bedspace", image_path: VALID_ROOM_PATH },
  ];

  // Safe edit (no substantive/gallery/offering-label/offering-image changes) stays live.
  assert.equal(
    computeListingRequiresReview({
      isLive: true,
      current: baseCurrent,
      next: baseNext,
      galleryPhotosAdded: 0,
      galleryPhotosRemoved: 0,
      oldOfferings,
      offeringImagesUploaded: 0,
    }),
    false,
  );

  // Changing an offering label on a live listing MUST require re-review.
  assert.equal(
    computeListingRequiresReview({
      isLive: true,
      current: baseCurrent,
      next: {
        ...baseNext,
        offerings: [
          {
            label: "Promo Luxury Suite (DM on Telegram)",
            image: { t: "keep" },
            imagePath: VALID_ROOM_PATH,
          },
        ],
      },
      galleryPhotosAdded: 0,
      galleryPhotosRemoved: 0,
      oldOfferings,
      offeringImagesUploaded: 0,
    }),
    true,
  );

  // Uploading a new room offering image MUST require re-review.
  assert.equal(
    computeListingRequiresReview({
      isLive: true,
      current: baseCurrent,
      next: {
        ...baseNext,
        offerings: [
          {
            label: "Standard Bedspace",
            image: { t: "new" },
            imagePath: null,
          },
        ],
      },
      galleryPhotosAdded: 0,
      galleryPhotosRemoved: 0,
      oldOfferings,
      offeringImagesUploaded: 1,
    }),
    true,
  );

  // Removing a room offering image MUST require re-review.
  assert.equal(
    computeListingRequiresReview({
      isLive: true,
      current: baseCurrent,
      next: {
        ...baseNext,
        offerings: [
          {
            label: "Standard Bedspace",
            image: { t: "none" },
            imagePath: null,
          },
        ],
      },
      galleryPhotosAdded: 0,
      galleryPhotosRemoved: 0,
      oldOfferings,
      offeringImagesUploaded: 0,
    }),
    true,
  );

  // Draft (non-live) listings do not trigger re-review.
  assert.equal(
    computeListingRequiresReview({
      isLive: false,
      current: baseCurrent,
      next: {
        ...baseNext,
        name: "Renamed Draft",
      },
      galleryPhotosAdded: 1,
      galleryPhotosRemoved: 0,
      oldOfferings,
      offeringImagesUploaded: 1,
    }),
    false,
  );
});

test("resolveListingAmenityFlags clears airConditioning/privateBathroom instead of sticking on stale OR flags", () => {
  // When previous offering had aircon & private bath, and owner unchecks them on all offerings,
  // stale previous listing flags must NOT keep them stuck true.
  const cleared = resolveListingAmenityFlags({
    formAirConditioning: true,
    formPrivateBathroom: true,
    offerings: [{ hasAircon: false, privateBathroom: false }],
    previousOfferings: [{ has_aircon: true, private_bathroom: true }],
    previousListingAirConditioning: true,
    previousListingPrivateBathroom: true,
  });
  assert.deepEqual(cleared, { airConditioning: false, privateBathroom: false });

  // When an offering explicitly enables aircon/private bath, listing reflects true.
  const enabledFromOffering = resolveListingAmenityFlags({
    formAirConditioning: false,
    formPrivateBathroom: false,
    offerings: [{ hasAircon: true, privateBathroom: true }],
    previousOfferings: [{ has_aircon: false, private_bathroom: false }],
    previousListingAirConditioning: false,
    previousListingPrivateBathroom: false,
  });
  assert.deepEqual(enabledFromOffering, { airConditioning: true, privateBathroom: true });

  // When no offering ever had aircon, owner's explicit listing-level toggle is respected.
  const explicitListingToggle = resolveListingAmenityFlags({
    formAirConditioning: true,
    formPrivateBathroom: false,
    offerings: [{ hasAircon: false, privateBathroom: false }],
    previousOfferings: [{ has_aircon: false, private_bathroom: false }],
    previousListingAirConditioning: false,
    previousListingPrivateBathroom: false,
  });
  assert.deepEqual(explicitListingToggle, { airConditioning: true, privateBathroom: false });
});

test("canOwnerSubmitListingStatus restricts submission to draft, rejected, and unpublished listings", () => {
  assert.deepEqual(OWNER_SUBMITTABLE_LISTING_STATUSES, ["draft", "rejected", "unpublished"]);
  assert.equal(canOwnerSubmitListingStatus("draft"), true);
  assert.equal(canOwnerSubmitListingStatus("rejected"), true);
  assert.equal(canOwnerSubmitListingStatus("unpublished"), true);

  assert.equal(canOwnerSubmitListingStatus("published"), false);
  assert.equal(canOwnerSubmitListingStatus("pending_review"), false);
  assert.equal(canOwnerSubmitListingStatus("suspended"), false);
  assert.equal(canOwnerSubmitListingStatus("unknown"), false);
});

test("normalizeVerificationDocumentFilename normalizes both PDF and WebP extensions identically", () => {
  assert.equal(normalizeVerificationDocumentFilename("id-card.png", "image/webp"), "id-card.webp");
  assert.equal(normalizeVerificationDocumentFilename("id-card.jpeg", "image/webp"), "id-card.webp");
  assert.equal(normalizeVerificationDocumentFilename("permit.html", "application/pdf"), "permit.pdf");
  assert.equal(normalizeVerificationDocumentFilename("permit.pdf", "application/pdf"), "permit.pdf");
  assert.equal(normalizeVerificationDocumentFilename("my.permit.doc", "application/pdf"), "my.permit.pdf");
  assert.equal(normalizeVerificationDocumentFilename("document-no-ext", "application/pdf"), "document-no-ext.pdf");
  assert.equal(normalizeVerificationDocumentFilename(".pdf", "application/pdf"), "document.pdf");
  assert.equal(normalizeVerificationDocumentFilename("   ", "image/webp"), "document.webp");
});

// Integration tests for two-phase photo sync & submitListingForReview status restriction
type MockActionState = {
  listingStatus: string;
  verificationStatus: string;
  failListingUpdate: boolean;
  failOfferingInsert: boolean;
  failOfferingDelete: boolean;
  existingPhotos: Array<{ id: string; storage_bucket: string; storage_path: string }>;
  existingOfferings: Array<{
    id: string;
    label: string;
    image_path: string | null;
    has_aircon: boolean;
    private_bathroom: boolean;
  }>;
  events: string[];
  listingUpdates: Array<Record<string, unknown>>;
  photoDeletes: unknown[];
  photoUpdates: Array<{ id: unknown; value: Record<string, unknown> }>;
  photoInserts: unknown[];
  uploadedPaths: string[];
  removedPaths: string[];
  notifications: number;
};

const actionState: MockActionState = {
  listingStatus: "published",
  verificationStatus: "verified",
  failListingUpdate: false,
  failOfferingInsert: false,
  failOfferingDelete: false,
  existingPhotos: [],
  existingOfferings: [],
  events: [],
  listingUpdates: [],
  photoDeletes: [],
  photoUpdates: [],
  photoInserts: [],
  uploadedPaths: [],
  removedPaths: [],
  notifications: 0,
};

function resetActionState(overrides?: Partial<MockActionState>) {
  actionState.listingStatus = "published";
  actionState.verificationStatus = "verified";
  actionState.failListingUpdate = false;
  actionState.failOfferingInsert = false;
  actionState.failOfferingDelete = false;
  actionState.existingPhotos = [
    {
      id: "photo-approved-1",
      storage_bucket: "boarding-house-photos",
      storage_path: `${LISTING_UUID}/approved-old-1.webp`,
    },
    {
      id: "photo-approved-2",
      storage_bucket: "boarding-house-photos",
      storage_path: `${LISTING_UUID}/approved-old-2.webp`,
    },
  ];
  actionState.existingOfferings = [
    {
      id: "offering-old-1",
      label: "Standard Bedspace",
      image_path: VALID_ROOM_PATH,
      has_aircon: false,
      private_bathroom: false,
    },
  ];
  actionState.events = [];
  actionState.listingUpdates = [];
  actionState.photoDeletes = [];
  actionState.photoUpdates = [];
  actionState.photoInserts = [];
  actionState.uploadedPaths = [];
  actionState.removedPaths = [];
  actionState.notifications = 0;
  if (overrides) Object.assign(actionState, overrides);
}

function createMockServiceClient() {
  return {
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string) {
            actionState.events.push(`storage:upload:${path}`);
            actionState.uploadedPaths.push(path);
            return { error: null };
          },
          async remove(paths: string[]) {
            actionState.events.push(`storage:remove:${paths.join(",")}`);
            actionState.removedPaths.push(...paths);
            return { error: null };
          },
        };
      },
    },
    from(table: string) {
      let op: "select" | "update" | "insert" | "delete" = "select";
      let payload: unknown = null;
      let eqFilters: Record<string, unknown> = {};
      let inFilters: Record<string, unknown[]> = {};

      const execute = () => {
        if (table === "owner_profiles") {
          return { data: { id: "owner-profile-1" }, error: null };
        }
        if (table === "boarding_house_listings") {
          if (op === "select") {
            return {
              data: {
                id: LISTING_UUID,
                slug: "green-gate-residence",
                name: "Green Gate Residence",
                description: "Clean student rooms.",
                address_line: "Pangasugan Road",
                latitude: 10.7445,
                longitude: 124.7921,
                status: actionState.listingStatus,
                verification_status: actionState.verificationStatus,
                price_min: 1500,
                price_max: 1500,
                safety_features: ["cctv"],
                air_conditioning: false,
                private_bathroom: false,
                owner_id: "owner-profile-1",
              },
              error: null,
            };
          }
          if (op === "update") {
            actionState.events.push("db:listings:update");
            actionState.listingUpdates.push(payload as Record<string, unknown>);
            if (actionState.failListingUpdate) {
              return { data: null, error: { message: "listing update failed" } };
            }
            if (
              inFilters.status &&
              !inFilters.status.includes(actionState.listingStatus)
            ) {
              return { data: null, error: null };
            }
            return { data: { id: LISTING_UUID }, error: null };
          }
        }
        if (table === "boarding_house_offerings") {
          if (op === "select") {
            return { data: actionState.existingOfferings, error: null };
          }
          if (op === "insert") {
            actionState.events.push("db:offerings:insert");
            if (actionState.failOfferingInsert) {
              return { data: null, error: { message: "offering insert failed" } };
            }
            return { data: [{ id: "offering-new-1" }], error: null };
          }
          if (op === "delete") {
            actionState.events.push(`db:offerings:delete:${(inFilters.id ?? []).join(",")}`);
            if (actionState.failOfferingDelete && (inFilters.id ?? []).includes("offering-old-1")) {
              return { data: null, error: { message: "offering delete failed" } };
            }
            return { data: null, error: null };
          }
        }
        if (table === "boarding_house_photos") {
          if (op === "select") {
            return { data: actionState.existingPhotos, error: null };
          }
          if (op === "delete") {
            actionState.events.push("db:photos:delete");
            actionState.photoDeletes.push(inFilters.id);
            return { data: null, error: null };
          }
          if (op === "update") {
            actionState.events.push("db:photos:update");
            actionState.photoUpdates.push({
              id: eqFilters.id,
              value: payload as Record<string, unknown>,
            });
            return { data: null, error: null };
          }
          if (op === "insert") {
            actionState.events.push("db:photos:insert");
            actionState.photoInserts.push(payload);
            return { data: null, error: null };
          }
        }
        if (table === "boarding_house_moderation_events") {
          actionState.events.push("db:moderation_events:insert");
          return { data: null, error: null };
        }
        return { data: null, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        update(value: Record<string, unknown>) {
          op = "update";
          payload = value;
          return builder;
        },
        insert(value: unknown) {
          op = "insert";
          payload = value;
          return builder;
        },
        delete() {
          op = "delete";
          return builder;
        },
        eq(column: string, value: unknown) {
          eqFilters[column] = value;
          return builder;
        },
        in(column: string, values: unknown[]) {
          inFilters[column] = values;
          return builder;
        },
        order() {
          return builder;
        },
        maybeSingle() {
          return Promise.resolve(execute());
        },
        then<TResult1 = unknown, TResult2 = never>(
          onFulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
          onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  };
}

mock.module("next/cache", {
  namedExports: {
    revalidatePath() {},
  },
});

mock.module("next/navigation", {
  namedExports: {
    redirect() {},
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertOwnerAction() {
      return { user: { id: "owner-user-1" } };
    },
    async getAuthorizedSession() {
      return { user: { id: "owner-user-1" } };
    },
  },
});

mock.module("@/lib/notifications/service", {
  namedExports: {
    async notifyAdmins() {
      actionState.notifications += 1;
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      return createMockServiceClient();
    },
  },
});

mock.module("@/lib/supabase/queries/boarding-houses.server", {
  namedExports: {
    async revalidateBoardingHousesCache() {},
  },
});

mock.module("@/lib/uploads/policy", {
  namedExports: {
    UploadPolicyError: class UploadPolicyError extends Error {},
    async inspectSuggestionImage() {
      return { bytes: Buffer.from("RIFFxxxxWEBPVP8 ", "ascii") };
    },
  },
});

const ownerActionsModule = import("../../app/owner/actions.ts");

function createListingUpdateFormData(): FormData {
  const formData = new FormData();
  formData.set("name", "Green Gate Residence");
  formData.set("description", "Clean student rooms.");
  formData.set("addressLine", "Pangasugan Road");
  formData.set("latitude", "10.7445");
  formData.set("longitude", "124.7921");
  formData.set("contactPhone", "09171234567");
  formData.append("occupancyPolicies", "any_gender");
  formData.append("safetyFeatures", "cctv");
  formData.set(
    "offerings",
    JSON.stringify([
      {
        label: "Standard Bedspace",
        roomType: "bedspace",
        monthlyPrice: 1500,
        availableSlots: 4,
        hasAircon: false,
        privateBathroom: false,
        image: { t: "new" },
        imagePath: null,
      },
    ]),
  );
  formData.append(
    "offeringImages",
    new File([new Uint8Array([1, 2, 3, 4])], "room-new.png", { type: "image/png" }),
  );
  // Keep photo-approved-1, drop photo-approved-2, and upload one new gallery photo.
  formData.set(
    "photoManifest",
    JSON.stringify([{ t: "e", id: "photo-approved-1" }, { t: "n" }]),
  );
  formData.append(
    "photos",
    new File([new Uint8Array([5, 6, 7, 8])], "gallery-new.png", { type: "image/png" }),
  );
  return formData;
}

test("updateOwnerListing rolls back all uploaded photos and leaves approved photos intact when listing update fails", async () => {
  resetActionState({ failListingUpdate: true });
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());

  assert.ok(result.error);
  assert.equal(actionState.uploadedPaths.length, 2);
  // Zero approved photos deleted or modified, zero unreviewed photos inserted.
  assert.equal(actionState.photoDeletes.length, 0);
  assert.equal(actionState.photoUpdates.length, 0);
  assert.equal(actionState.photoInserts.length, 0);
  // Every newly uploaded gallery & offering object was cleaned up; old approved objects untouched.
  assert.deepEqual([...actionState.removedPaths].sort(), [...actionState.uploadedPaths].sort());
  assert.equal(
    actionState.removedPaths.includes(`${LISTING_UUID}/approved-old-2.webp`),
    false,
  );
});

test("updateOwnerListing rolls back all uploaded photos and leaves approved photos intact when offering insert fails", async () => {
  resetActionState({ failOfferingInsert: true });
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());

  assert.ok(result.error);
  assert.equal(actionState.uploadedPaths.length, 2);
  assert.equal(actionState.photoDeletes.length, 0);
  assert.equal(actionState.photoUpdates.length, 0);
  assert.equal(actionState.photoInserts.length, 0);
  assert.deepEqual([...actionState.removedPaths].sort(), [...actionState.uploadedPaths].sort());
  assert.equal(
    actionState.removedPaths.includes(`${LISTING_UUID}/approved-old-2.webp`),
    false,
  );
});

test("updateOwnerListing transitions live listing to pending_review and replaces offerings BEFORE committing photo DB/storage changes", async () => {
  resetActionState();
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());

  assert.equal(result.error, undefined);
  assert.equal(actionState.listingUpdates[0]?.status, "pending_review");

  const listingUpdateIndex = actionState.events.indexOf("db:listings:update");
  const offeringInsertIndex = actionState.events.indexOf("db:offerings:insert");
  const offeringDeleteIndex = actionState.events.findIndex((e) =>
    e.startsWith("db:offerings:delete:"),
  );
  const photoDeleteIndex = actionState.events.indexOf("db:photos:delete");
  const photoUpdateIndex = actionState.events.indexOf("db:photos:update");
  const photoInsertIndex = actionState.events.indexOf("db:photos:insert");
  const oldGalleryRemoveIndex = actionState.events.findIndex((e) =>
    e.includes("approved-old-2.webp"),
  );

  assert.ok(listingUpdateIndex >= 0);
  assert.ok(offeringInsertIndex > listingUpdateIndex);
  assert.ok(offeringDeleteIndex > offeringInsertIndex);
  assert.ok(photoDeleteIndex > offeringDeleteIndex);
  assert.ok(photoUpdateIndex > photoDeleteIndex);
  assert.ok(photoInsertIndex > photoUpdateIndex);
  assert.ok(oldGalleryRemoveIndex > photoInsertIndex);
  assert.ok(actionState.removedPaths.includes(`${LISTING_UUID}/approved-old-2.webp`));
  assert.ok(actionState.removedPaths.includes(VALID_ROOM_PATH));
});

test("submitListingForReview only allows draft, rejected, and unpublished source statuses", async () => {
  const { submitListingForReview } = await ownerActionsModule;

  for (const blockedStatus of ["published", "pending_review", "suspended"]) {
    resetActionState({ listingStatus: blockedStatus });
    const result = await submitListingForReview(LISTING_UUID);
    assert.ok(result.error, `Expected ${blockedStatus} to be rejected`);
    assert.equal(actionState.listingUpdates.length, 0);
    assert.equal(actionState.notifications, 0);
  }

  for (const allowedStatus of ["draft", "rejected", "unpublished"]) {
    resetActionState({ listingStatus: allowedStatus });
    const result = await submitListingForReview(LISTING_UUID);
    assert.equal(result.error, undefined, `Expected ${allowedStatus} to be accepted`);
    assert.equal(actionState.listingUpdates.length, 1);
    assert.equal(actionState.listingUpdates[0]?.status, "pending_review");
    assert.equal(actionState.notifications, 1);
  }
});
