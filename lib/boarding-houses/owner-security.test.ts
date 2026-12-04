import test, { mock } from "node:test";
import assert from "node:assert/strict";

import {
  OWNER_SUBMITTABLE_LISTING_STATUSES,
  canOwnerEditListingStatus,
  canOwnerSubmitListingStatus,
  computeListingRequiresReview,
  hasPdfMagicBytes,
  haveOfferingsSubstantivelyChanged,
  isValidKeptOfferingImagePath,
  isValidListingPhotoNamespacePath,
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

test("isValidListingPhotoNamespacePath enforces strict listing UUID namespace and rejects traversal/cross-listing paths", () => {
  assert.equal(isValidListingPhotoNamespacePath(`${LISTING_UUID}/photo-1.webp`, LISTING_UUID), true);
  assert.equal(isValidListingPhotoNamespacePath(VALID_ROOM_PATH, LISTING_UUID), true);
  assert.equal(isValidListingPhotoNamespacePath(`${LISTING_UUID}/legacy_1.jpeg`, LISTING_UUID), true);

  for (const invalid of [
    `${OTHER_UUID}/photo-1.webp`,
    `${LISTING_UUID}/../${OTHER_UUID}/photo-1.webp`,
    `${LISTING_UUID}/rooms/nested/photo.webp`,
    `${LISTING_UUID}/photo%2f1.webp`,
    `${LISTING_UUID}/photo\\1.webp`,
    `${LISTING_UUID}/photo-1.svg`,
    "",
    null,
  ]) {
    assert.equal(
      isValidListingPhotoNamespacePath(invalid, LISTING_UUID),
      false,
      String(invalid),
    );
  }
  assert.equal(isValidListingPhotoNamespacePath(`${LISTING_UUID}/photo-1.webp`, "not-a-uuid"), false);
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

test("haveOfferingsSubstantivelyChanged compares bound (id, label, image_path) tuples to catch cross-offering swaps", () => {
  const roomPathA = `${LISTING_UUID}/rooms/aaaa0000-0000-4000-8000-000000000001.webp`;
  const roomPathB = `${LISTING_UUID}/rooms/bbbb0000-0000-4000-8000-000000000002.webp`;

  const oldOfferings = [
    { id: "off-1", label: "Room A", image_path: roomPathA },
    { id: "off-2", label: "Room B", image_path: roomPathB },
  ];

  // Identical bindings (even reordered) without IDs -> no substantive change.
  assert.equal(
    haveOfferingsSubstantivelyChanged({
      oldOfferings,
      nextOfferings: [
        { label: "Room B", image: { t: "keep" }, imagePath: roomPathB },
        { label: "Room A", image: { t: "keep" }, imagePath: roomPathA },
      ],
      offeringImagesUploaded: 0,
    }),
    false,
  );

  // Swapping images between Room A and Room B MUST trigger re-review even though
  // the sorted label list and sorted image list are independently unchanged!
  assert.equal(
    haveOfferingsSubstantivelyChanged({
      oldOfferings,
      nextOfferings: [
        { label: "Room A", image: { t: "keep" }, imagePath: roomPathB },
        { label: "Room B", image: { t: "keep" }, imagePath: roomPathA },
      ],
      offeringImagesUploaded: 0,
    }),
    true,
  );

  // When offering IDs are supplied, swapping (label, image_path) across IDs MUST trigger re-review.
  assert.equal(
    haveOfferingsSubstantivelyChanged({
      oldOfferings,
      nextOfferings: [
        { id: "off-1", label: "Room B", image: { t: "keep" }, imagePath: roomPathB },
        { id: "off-2", label: "Room A", image: { t: "keep" }, imagePath: roomPathA },
      ],
      offeringImagesUploaded: 0,
    }),
    true,
  );

  // Identical bound (id, label, image_path) tuples -> no substantive change.
  assert.equal(
    haveOfferingsSubstantivelyChanged({
      oldOfferings,
      nextOfferings: [
        { id: "off-2", label: "Room B", image: { t: "keep" }, imagePath: roomPathB },
        { id: "off-1", label: "Room A", image: { t: "keep" }, imagePath: roomPathA },
      ],
      offeringImagesUploaded: 0,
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

// Integration tests for atomic listing update RPC, rollback safety, & submitListingForReview
const LISTING_UPDATED_AT = "2026-12-04T07:00:00.123456+00:00";
const APPLICATION_ID = "777e4567-e89b-12d3-a456-426614174777";
const OWNER_USER_ID = "888e4567-e89b-12d3-a456-426614174888";

type MockActionState = {
  listingStatus: string;
  verificationStatus: string;
  listingThumbnailUrl: string | null;
  listingUpdatedAt: string;
  rpcError: { message: string } | null;
  rpcThrows: Error | null;
  onRpcCall: ((args: Record<string, unknown>) => void) | null;
  readbackError: { message: string } | null;
  failStorageUploadOnIndex: number | null;
  storageUploadAttempts: number;
  existingPhotos: Array<{ id: string; storage_bucket: string; storage_path: string }>;
  existingOfferings: Array<{
    id: string;
    label: string;
    image_path: string | null;
    has_aircon: boolean;
    private_bathroom: boolean;
    available_slots?: number;
  }>;
  events: string[];
  rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
  listingUpdates: Array<{ payload: Record<string, unknown>; eq: Record<string, unknown>; neq: Record<string, unknown> }>;
  offeringUpdates: Array<{ payload: Record<string, unknown>; eq: Record<string, unknown> }>;
  verificationDocInserts: Array<Record<string, unknown>>;
  verificationDocUpdates: Array<{ payload: Record<string, unknown>; eq: Record<string, unknown> }>;
  applicationDeleteFilters: Array<Record<string, unknown>>;
  operations: Map<string, { operation_id: string; listing_id: string; commit_outcome: string; cleanup_status: string; cleanup_claim_token: string | null }>;
  uploadedPaths: string[];
  removedPaths: string[];
  notifications: number;
};

const actionState: MockActionState = {
  listingStatus: "published",
  verificationStatus: "verified",
  listingThumbnailUrl: null,
  listingUpdatedAt: LISTING_UPDATED_AT,
  rpcError: null,
  rpcThrows: null,
  onRpcCall: null,
  readbackError: null,
  failStorageUploadOnIndex: null,
  storageUploadAttempts: 0,
  existingPhotos: [],
  existingOfferings: [],
  events: [],
  rpcCalls: [],
  listingUpdates: [],
  offeringUpdates: [],
  verificationDocInserts: [],
  verificationDocUpdates: [],
  applicationDeleteFilters: [],
  operations: new Map(),
  uploadedPaths: [],
  removedPaths: [],
  notifications: 0,
};

function resetActionState(overrides?: Partial<MockActionState>) {
  actionState.listingStatus = "published";
  actionState.verificationStatus = "verified";
  actionState.listingThumbnailUrl = null;
  actionState.listingUpdatedAt = LISTING_UPDATED_AT;
  actionState.rpcError = null;
  actionState.rpcThrows = null;
  actionState.onRpcCall = null;
  actionState.readbackError = null;
  actionState.failStorageUploadOnIndex = null;
  actionState.storageUploadAttempts = 0;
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
      available_slots: 4,
    },
  ];
  actionState.events = [];
  actionState.rpcCalls = [];
  actionState.listingUpdates = [];
  actionState.offeringUpdates = [];
  actionState.verificationDocInserts = [];
  actionState.verificationDocUpdates = [];
  actionState.applicationDeleteFilters = [];
  actionState.operations = new Map();
  actionState.uploadedPaths = [];
  actionState.removedPaths = [];
  actionState.notifications = 0;
  if (overrides) Object.assign(actionState, overrides);
}

function createMockServiceClient() {
  return {
    async rpc(name: string, args: Record<string, unknown>) {
      actionState.events.push(`rpc:${name}`);
      actionState.rpcCalls.push({ name, args });
      if (name === "begin_owner_verification_document_upload_atomic") {
        actionState.verificationDocInserts.push({
          id: args.p_document_id,
          application_id: args.p_application_id,
          user_id: args.p_user_id,
          storage_bucket: "boarding-house-verification",
          storage_path: args.p_storage_path,
          uploaded_at: null,
          upload_state: "uploading",
        });
        return { data: null, error: null };
      }
      if (name === "cancel_pending_owner_application_atomic") {
        return {
          data: actionState.verificationDocInserts.map((doc) => ({
            id: doc.id,
            storage_bucket: doc.storage_bucket ?? "boarding-house-verification",
            storage_path: doc.storage_path,
            upload_state: doc.upload_state ?? "confirmed",
            can_delete_immediately:
              doc.upload_state === "confirmed" || doc.upload_state === "upload_failed",
          })),
          error: null,
        };
      }
      if (name === "confirm_owner_verification_document_atomic") {
        const doc = actionState.verificationDocInserts.find(
          (row) => row.id === args.p_document_id,
        );
        if (doc) doc.upload_state = "confirmed";
        return { data: null, error: null };
      }
      if (name === "claim_single_owner_listing_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const abortIfPending = args.p_abort_if_pending === true;
        const opRow = actionState.operations.get(opId);
        if (!opRow || opRow.cleanup_status !== "pending") {
          return { data: [], error: null };
        }
        if (abortIfPending) {
          if (opRow.commit_outcome === "committed") return { data: [], error: null };
          opRow.commit_outcome = "aborted";
        } else if (opRow.commit_outcome !== "committed") {
          return { data: [], error: null };
        }
        opRow.cleanup_status = "claimed";
        opRow.cleanup_claim_token = claimToken;
        return {
          data: [
            {
              operation_id: opRow.operation_id,
              listing_id: opRow.listing_id,
              commit_outcome: opRow.commit_outcome,
              staged_paths: [],
              retired_paths: [],
            },
          ],
          error: null,
        };
      }
      if (name === "complete_owner_listing_write_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const opRow = actionState.operations.get(opId);
        if (!opRow || opRow.cleanup_claim_token !== claimToken) {
          return { data: false, error: null };
        }
        opRow.cleanup_status = "reconciled";
        opRow.cleanup_claim_token = null;
        return { data: true, error: null };
      }
      if (name === "release_owner_listing_write_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const opRow = actionState.operations.get(opId);
        if (!opRow || opRow.cleanup_claim_token !== claimToken) {
          return { data: false, error: null };
        }
        opRow.cleanup_status = "pending";
        opRow.cleanup_claim_token = null;
        return { data: true, error: null };
      }
      if (actionState.onRpcCall) {
        actionState.onRpcCall(args);
      }
      if (actionState.rpcThrows) {
        throw actionState.rpcThrows;
      }
      if (actionState.rpcError) {
        return { data: null, error: actionState.rpcError };
      }
      if (name === "update_owner_listing_atomic") {
        const opId = String(args.p_operation_id ?? "");
        const opRow = actionState.operations.get(opId);
        if (opRow) {
          opRow.commit_outcome = "committed";
        }
        const photos = args.p_photos as
          | { delete_ids?: string[]; inserts?: Array<{ storage_path: string }> }
          | undefined;
        const deleteIds = new Set(photos?.delete_ids ?? []);
        actionState.existingPhotos = actionState.existingPhotos.filter(
          (p) => !deleteIds.has(p.id),
        );
        for (const ins of photos?.inserts ?? []) {
          actionState.existingPhotos.push({
            id: `inserted-${ins.storage_path}`,
            storage_bucket: "boarding-house-photos",
            storage_path: ins.storage_path,
          });
        }
        const offerings =
          (args.p_offerings as Array<{ label: string; image_path?: string | null }>) ?? [];
        actionState.existingOfferings = offerings.map((o, idx) => ({
          id: `offering-next-${idx}`,
          label: o.label,
          image_path: o.image_path ?? null,
          has_aircon: false,
          private_bathroom: false,
        }));
      }
      return {
        data: [
          {
            listing_id: LISTING_UUID,
            status: args.p_requires_review ? "pending_review" : actionState.listingStatus,
            updated_at: "2026-12-04T07:01:00.000000+00:00",
          },
        ],
        error: null,
      };
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string) {
            const currentAttempt = actionState.storageUploadAttempts;
            actionState.storageUploadAttempts += 1;
            if (actionState.failStorageUploadOnIndex === currentAttempt) {
              actionState.events.push(`storage:upload-failed:${path}`);
              return { error: { message: "storage upload failed" } };
            }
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
      let selectedCols = "";
      let payload: unknown = null;
      let eqFilters: Record<string, unknown> = {};
      let neqFilters: Record<string, unknown> = {};
      let inFilters: Record<string, unknown[]> = {};

      const execute = () => {
        if (table === "owner_listing_write_operations") {
          if (op === "select") {
            if (actionState.readbackError) {
              return { data: null, error: actionState.readbackError };
            }
            const opId = String(eqFilters.operation_id ?? "");
            return { data: actionState.operations.get(opId) ?? null, error: null };
          }
          if (op === "insert" && payload && typeof payload === "object") {
            const rec = payload as Record<string, unknown>;
            const opId = String(rec.operation_id ?? "");
            actionState.operations.set(opId, {
              operation_id: opId,
              listing_id: String(rec.listing_id ?? LISTING_UUID),
              commit_outcome: String(rec.commit_outcome ?? "pending"),
              cleanup_status: String(rec.cleanup_status ?? "pending"),
              cleanup_claim_token: null,
            });
            actionState.events.push("db:op:reserve");
            return { data: null, error: null };
          }
          return { data: null, error: null };
        }
        if (table === "owner_profiles") {
          return { data: { id: "owner-profile-1" }, error: null };
        }
        if (table === "owner_applications") {
          if (op === "select") {
            return { data: null, error: null };
          }
          if (op === "insert") {
            return { data: { id: APPLICATION_ID }, error: null };
          }
          if (op === "delete") {
            actionState.applicationDeleteFilters.push({ ...eqFilters });
            actionState.events.push("db:owner_applications:delete");
            return { data: null, error: null };
          }
        }
        if (table === "owner_verification_documents") {
          if (op === "insert") {
            actionState.verificationDocInserts.push(payload as Record<string, unknown>);
          } else if (op === "update") {
            const patch = payload as Record<string, unknown>;
            const target = actionState.verificationDocInserts.find(
              (row) => row.id === eqFilters.id,
            );
            if (target && "upload_state" in patch) {
              target.upload_state = patch.upload_state;
            }
            actionState.verificationDocUpdates.push({
              payload: patch,
              eq: { ...eqFilters },
            });
          }
          return { data: null, error: null };
        }
        if (table === "boarding_house_listings") {
          if (op === "select") {
            if (inFilters.thumbnail_url) {
              const candidates = inFilters.thumbnail_url as string[];
              return {
                data:
                  actionState.listingThumbnailUrl
                  && candidates.includes(actionState.listingThumbnailUrl)
                    ? [{ thumbnail_url: actionState.listingThumbnailUrl }]
                    : [],
                error: null,
              };
            }
            if (selectedCols === "thumbnail_url") {
              if (actionState.readbackError) {
                return { data: null, error: actionState.readbackError };
              }
              return { data: { thumbnail_url: actionState.listingThumbnailUrl }, error: null };
            }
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
                updated_at: actionState.listingUpdatedAt,
              },
              error: null,
            };
          }
          if (op === "update") {
            actionState.events.push("db:listings:update");
            actionState.listingUpdates.push({
              payload: payload as Record<string, unknown>,
              eq: { ...eqFilters },
              neq: { ...neqFilters },
            });
            if (
              inFilters.status &&
              !inFilters.status.includes(actionState.listingStatus)
            ) {
              return { data: null, error: null };
            }
            if (
              neqFilters.status !== undefined &&
              actionState.listingStatus === neqFilters.status
            ) {
              return { data: null, error: null };
            }
            if (
              eqFilters.updated_at !== undefined &&
              actionState.listingUpdatedAt !== eqFilters.updated_at
            ) {
              return { data: null, error: null };
            }
            if (
              eqFilters.owner_id !== undefined &&
              eqFilters.owner_id !== "owner-profile-1"
            ) {
              return { data: null, error: null };
            }
            return { data: { id: LISTING_UUID }, error: null };
          }
        }
        if (table === "boarding_house_offerings") {
          if (op === "select") {
            if (inFilters.image_path) {
              const candidates = inFilters.image_path as string[];
              return {
                data: actionState.existingOfferings
                  .filter((o) => o.image_path && candidates.includes(o.image_path))
                  .map((o) => ({ image_path: o.image_path })),
                error: null,
              };
            }
            if (selectedCols === "image_path" && actionState.readbackError) {
              return { data: null, error: actionState.readbackError };
            }
            return { data: actionState.existingOfferings, error: null };
          }
          if (op === "update") {
            actionState.offeringUpdates.push({
              payload: payload as Record<string, unknown>,
              eq: { ...eqFilters },
            });
            return { data: { id: eqFilters.id }, error: null };
          }
        }
        if (table === "boarding_house_photos") {
          if (op === "select") {
            if (inFilters.storage_path) {
              const candidates = inFilters.storage_path as string[];
              return {
                data: actionState.existingPhotos
                  .filter((p) => candidates.includes(p.storage_path))
                  .map((p) => ({ storage_path: p.storage_path })),
                error: null,
              };
            }
            if (selectedCols === "storage_path" && actionState.readbackError) {
              return { data: null, error: actionState.readbackError };
            }
            return { data: actionState.existingPhotos, error: null };
          }
        }
        return { data: null, error: null };
      };

      const builder = {
        select(cols = "") {
          if (op === "select") selectedCols = cols;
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
        neq(column: string, value: unknown) {
          neqFilters[column] = value;
          return builder;
        },
        in(column: string, values: unknown[]) {
          inFilters[column] = values;
          return builder;
        },
        is() {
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
      return { user: { id: OWNER_USER_ID } };
    },
    async getAuthorizedSession() {
      return { user: { id: OWNER_USER_ID } };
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

test("updateOwnerListing rolls back all uploaded photos and leaves approved photos intact when atomic RPC fails", async () => {
  resetActionState({ rpcError: { message: "listing_conflict" } });
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());

  assert.match(result.error ?? "", /updated elsewhere/i);
  const updateCalls = actionState.rpcCalls.filter((c) => c.name === "update_owner_listing_atomic");
  assert.equal(updateCalls.length, 1);
  assert.equal(actionState.uploadedPaths.length, 2);
  // Every newly uploaded gallery & offering object was cleaned up; old approved objects untouched.
  assert.deepEqual([...actionState.removedPaths].sort(), [...actionState.uploadedPaths].sort());
  assert.equal(
    actionState.removedPaths.includes(`${LISTING_UUID}/approved-old-2.webp`),
    false,
  );
  assert.equal(actionState.removedPaths.includes(VALID_ROOM_PATH), false);
});

test("updateOwnerListing invokes update_owner_listing_atomic with optimistic concurrency and deletes removed objects strictly AFTER commit", async () => {
  resetActionState();
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());

  assert.equal(result.error, undefined);
  const updateCalls = actionState.rpcCalls.filter((c) => c.name === "update_owner_listing_atomic");
  assert.equal(updateCalls.length, 1);
  const rpc = updateCalls[0]!;
  assert.equal(rpc.name, "update_owner_listing_atomic");
  assert.equal(rpc.args.p_listing_id, LISTING_UUID);
  assert.equal(rpc.args.p_owner_id, "owner-profile-1");
  assert.equal(rpc.args.p_actor_id, OWNER_USER_ID);
  assert.equal(rpc.args.p_expected_status, "published");
  assert.equal(rpc.args.p_expected_updated_at, LISTING_UPDATED_AT);
  assert.equal(rpc.args.p_requires_review, true);
  assert.equal(rpc.args.p_moderation_event_type, "owner_resubmitted_for_review");

  const patch = rpc.args.p_listing_patch as Record<string, unknown>;
  assert.equal(patch.thumbnail_url, `${LISTING_UUID}/approved-old-1.webp`);

  const photos = rpc.args.p_photos as {
    delete_ids: string[];
    updates: Array<{ id: string; sort_order: number }>;
    inserts: Array<{ storage_path: string; sort_order: number }>;
  };
  assert.deepEqual(photos.delete_ids, ["photo-approved-2"]);
  assert.deepEqual(photos.updates, [{ id: "photo-approved-1", sort_order: 0 }]);
  assert.equal(photos.inserts.length, 1);
  assert.equal(photos.inserts[0]?.sort_order, 1);

  const rpcIndex = actionState.events.indexOf("rpc:update_owner_listing_atomic");
  const removeIndex = actionState.events.findIndex((e) =>
    e.startsWith("storage:remove:"),
  );
  assert.ok(rpcIndex >= 0);
  assert.ok(removeIndex > rpcIndex, "removed objects must be deleted strictly after RPC commits");
  assert.ok(actionState.removedPaths.includes(`${LISTING_UUID}/approved-old-2.webp`));
  assert.ok(actionState.removedPaths.includes(VALID_ROOM_PATH));
});

test("submitOwnerApplication serializes failure rollback via locked cancel_pending_owner_application_atomic before storage cleanup", async () => {
  resetActionState({ failStorageUploadOnIndex: 1 });
  const { submitOwnerApplication } = await ownerActionsModule;

  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const formData = new FormData();
  formData.set("displayName", "Green Gate Owner");
  formData.set("phone", "09171234567");
  formData.set("email", "owner@example.com");
  formData.set("authorityNotes", "Property owner with city business permit.");
  formData.set("identityDocument", new File([pdfBytes], "id.pdf", { type: "application/pdf" }));
  formData.set("authorityDocument", new File([pdfBytes], "permit.pdf", { type: "application/pdf" }));

  const result = await submitOwnerApplication(formData);
  assert.ok(result.error);
  const cancelCall = actionState.rpcCalls.find(
    (call) => call.name === "cancel_pending_owner_application_atomic",
  );
  assert.ok(cancelCall, "Expected cancel_pending_owner_application_atomic RPC call");
  assert.equal(cancelCall.args.p_application_id, APPLICATION_ID);
  assert.equal(cancelCall.args.p_user_id, OWNER_USER_ID);
  const cancelIdx = actionState.events.indexOf("rpc:cancel_pending_owner_application_atomic");
  const removeIdx = actionState.events.findIndex((event) => event.startsWith("storage:remove:"));
  assert.ok(cancelIdx >= 0);
  assert.ok(removeIdx > cancelIdx, "Storage cleanup must happen strictly after locked cancel RPC");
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
    assert.equal(actionState.listingUpdates[0]?.payload.status, "pending_review");
    assert.equal(actionState.notifications, 1);
  }
});

test("updateOwnerListing preserves committed uploaded objects when RPC response is lost after commit", async () => {
  resetActionState({
    rpcThrows: new Error("ECONNRESET after commit"),
    onRpcCall: () => {
      // Simulate that Postgres actually committed the new offering + gallery paths
      // before the network connection dropped.
      const [uploadedOfferingPath, uploadedGalleryPath] = actionState.uploadedPaths;
      assert.ok(uploadedOfferingPath && uploadedGalleryPath);
      actionState.existingOfferings = [
        {
          id: "offering-committed",
          label: "Standard Bedspace",
          image_path: uploadedOfferingPath,
          has_aircon: false,
          private_bathroom: false,
        },
      ];
      actionState.existingPhotos = [
        {
          id: "photo-committed",
          storage_bucket: "boarding-house-photos",
          storage_path: uploadedGalleryPath,
        },
      ];
    },
  });
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());
  assert.ok(result.error);
  assert.equal(actionState.uploadedPaths.length, 2);
  // Both uploaded objects are referenced in DB readback -> neither may be deleted!
  assert.deepEqual(actionState.removedPaths, []);
});

test("updateOwnerListing skips rollback deletion when DB readback fails after uncertain RPC failure", async () => {
  resetActionState({
    rpcError: { message: "gateway timeout" },
    readbackError: { message: "db temporarily unreachable" },
  });
  const { updateOwnerListing } = await ownerActionsModule;

  const result = await updateOwnerListing(LISTING_UUID, createListingUpdateFormData());
  assert.ok(result.error);
  assert.equal(actionState.uploadedPaths.length, 2);
  // Readback failed -> fail safe, delete ZERO uploaded objects.
  assert.deepEqual(actionState.removedPaths, []);
});

test("submitOwnerApplication inserts verification docs with uploaded_at: null and confirms via locked RPC strictly after Storage upload", async () => {
  resetActionState();
  const { submitOwnerApplication } = await ownerActionsModule;

  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const formData = new FormData();
  formData.set("displayName", "Green Gate Owner");
  formData.set("phone", "09171234567");
  formData.set("email", "owner@example.com");
  formData.set("authorityNotes", "Property owner with city business permit.");
  formData.set("identityDocument", new File([pdfBytes], "id.pdf", { type: "application/pdf" }));
  formData.set("authorityDocument", new File([pdfBytes], "permit.pdf", { type: "application/pdf" }));

  const result = await submitOwnerApplication(formData);
  assert.equal(result.error, undefined);
  assert.equal(actionState.verificationDocInserts.length, 2);
  for (const row of actionState.verificationDocInserts) {
    assert.equal(row.uploaded_at, null);
  }
  const confirmCalls = actionState.rpcCalls.filter(
    (call) => call.name === "confirm_owner_verification_document_atomic",
  );
  assert.equal(confirmCalls.length, 2);
  for (let i = 0; i < 2; i += 1) {
    assert.equal(confirmCalls[i]?.args.p_application_id, APPLICATION_ID);
    assert.equal(confirmCalls[i]?.args.p_user_id, OWNER_USER_ID);
    assert.equal(
      confirmCalls[i]?.args.p_document_id,
      actionState.verificationDocInserts[i]?.id,
    );
  }
});

test("updateOfferingSlots enforces parent listing ownership, non-suspended status, and updated_at concurrency", async () => {
  const { updateOfferingSlots } = await ownerActionsModule;

  // Happy path: parent listing CAS update includes owner_id, status != suspended, updated_at.
  resetActionState({ listingStatus: "published" });
  const ok = await updateOfferingSlots(LISTING_UUID, "offering-old-1", 6);
  assert.equal(ok.error, undefined);
  assert.equal(actionState.listingUpdates.length, 1);
  assert.equal(actionState.listingUpdates[0]?.eq.owner_id, "owner-profile-1");
  assert.equal(actionState.listingUpdates[0]?.neq.status, "suspended");
  assert.equal(actionState.listingUpdates[0]?.eq.updated_at, LISTING_UPDATED_AT);
  assert.equal(actionState.offeringUpdates.length, 1);
  assert.equal(actionState.offeringUpdates[0]?.eq.listing_id, LISTING_UUID);

  // Stale expectedUpdatedAt rejects before touching DB.
  resetActionState({ listingStatus: "published" });
  const stale = await updateOfferingSlots(
    LISTING_UUID,
    "offering-old-1",
    2,
    "2026-01-01T00:00:00.000Z",
  );
  assert.match(stale.error ?? "", /updated elsewhere/i);
  assert.equal(actionState.listingUpdates.length, 0);
  assert.equal(actionState.offeringUpdates.length, 0);

  // Suspended listing rejects without mutating offerings.
  resetActionState({ listingStatus: "suspended" });
  const suspended = await updateOfferingSlots(LISTING_UUID, "offering-old-1", 2);
  assert.match(suspended.error ?? "", /suspended/i);
  assert.equal(actionState.listingUpdates.length, 0);
  assert.equal(actionState.offeringUpdates.length, 0);
});
