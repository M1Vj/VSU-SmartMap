"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  ownerApplicationSchema,
  ownerListingDraftSchema,
  slugifyListingName,
  type OwnerOfferingInput,
} from "@/lib/boarding-houses/owner-validation";
import {
  OWNER_SUBMITTABLE_LISTING_STATUSES,
  canOwnerEditListingStatus,
  canOwnerSubmitListingStatus,
  computeListingRequiresReview,
  hasPdfMagicBytes,
  isValidKeptOfferingImagePath,
  isValidListingPhotoNamespacePath,
  normalizeVerificationDocumentFilename,
  resolveListingAmenityFlags,
  type ExistingOfferingSnapshot,
} from "@/lib/boarding-houses/owner-security";
import { filterSafeRetiredListingPaths } from "@/lib/boarding-houses/listing-write-recovery";
import {
  assertOwnerAction,
  getAuthorizedSession,
} from "@/lib/auth/server";
import { notifyAdmins } from "@/lib/notifications/service";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import { revalidateBoardingHousesCache } from "@/lib/supabase/queries/boarding-houses.server";
import { STORAGE_LIMITS } from "@/lib/constants/storage";
import {
  VERIFICATION_DOCUMENT_BUCKET,
  buildVerificationDocumentPath,
  isValidOwnerVerificationDocumentBinding,
  type VerificationDocumentLabel,
} from "@/lib/storage/verification-document-path";
import {
  inspectSuggestionImage,
  UploadPolicyError,
} from "@/lib/uploads/policy";

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

const PHOTO_BUCKET = "boarding-house-photos";
const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = STORAGE_LIMITS.compressedMaxMB * 1024 * 1024;
const NORMALIZED_PHOTO_MIME = "image/webp";
const NORMALIZED_PHOTO_EXT = "webp";

type ActionResult = {
  error?: string;
  message?: string;
};

type ValidatedDocument = {
  bytes: Buffer;
  contentType: "application/pdf" | "image/webp";
  originalFilename: string;
};

type ValidatedPhoto = {
  bytes: Buffer;
  contentType: "image/webp";
};

const GENERIC_SAVE_ERROR =
  "Could not save your listing. Please check your details and try again.";

const UNCERTAIN_SAVE_ERROR =
  "We could not confirm whether your listing changes finished saving. Please refresh the page to check the latest state before trying again.";

const DEFINITIVE_PG_ROLLBACK_CODES = new Set([
  "P0001",
  "P0002",
  "PT409",
  "22023",
  "23502",
  "23503",
  "23505",
  "23514",
  "40001",
  "42501",
]);

const DEFINITIVE_LISTING_RPC_ERROR_TOKENS = [
  "listing_suspended",
  "listing_conflict",
  "listing_not_found",
  "listing_operation_not_staged",
  "missing_listing_operation_id",
  "invalid_listing_update_parameters",
  "invalid_photo_path",
] as const;

type RpcErrorLike = {
  code?: string | null;
  message?: string | null;
};

function isDefinitiveListingRpcRejection(error: RpcErrorLike | null): boolean {
  if (!error) return false;
  if (typeof error.code === "string" && DEFINITIVE_PG_ROLLBACK_CODES.has(error.code)) {
    return true;
  }
  const message = error.message ?? "";
  return DEFINITIVE_LISTING_RPC_ERROR_TOKENS.some((token) =>
    message.includes(token),
  );
}

type ListingWriteOperationRow = {
  operation_id: string;
  commit_outcome: string;
  cleanup_status: string;
  staged_paths?: string[] | null;
  retired_paths?: string[] | null;
};

async function lookupListingWriteOperation(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  operationId: string,
): Promise<{ ok: true; operation: ListingWriteOperationRow | null } | { ok: false }> {
  try {
    const { data, error } = await serviceClient
      .from("owner_listing_write_operations")
      .select("operation_id, commit_outcome, cleanup_status, staged_paths, retired_paths")
      .eq("operation_id", operationId)
      .maybeSingle();
    if (error) {
      console.error("lookupListingWriteOperation failed", error);
      return { ok: false };
    }
    return {
      ok: true,
      operation: (data as ListingWriteOperationRow | null) ?? null,
    };
  } catch (lookupError) {
    console.error("lookupListingWriteOperation threw", lookupError);
    return { ok: false };
  }
}

const DETERMINISTIC_STORAGE_REJECTION_STATUSES = new Set([
  400,
  401,
  403,
  409,
  413,
  415,
  422,
]);

function isDeterministicStorageUploadRejection(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { status?: unknown; statusCode?: unknown };
  const status =
    typeof record.statusCode === "number"
      ? record.statusCode
      : typeof record.status === "number"
        ? record.status
        : typeof record.statusCode === "string" && /^\d+$/.test(record.statusCode)
          ? Number(record.statusCode)
          : typeof record.status === "string" && /^\d+$/.test(record.status)
            ? Number(record.status)
            : null;
  return status !== null && DETERMINISTIC_STORAGE_REJECTION_STATUSES.has(status);
}

type ClaimedListingCleanupRow = {
  operation_id: string;
  listing_id: string;
  commit_outcome: string;
  staged_paths?: string[] | null;
  retired_paths?: string[] | null;
};

async function claimSingleListingOperationCleanup(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  operationId: string,
  claimToken: string,
  abortIfPending: boolean,
): Promise<ClaimedListingCleanupRow | null> {
  try {
    const { data, error } = await serviceClient.rpc(
      "claim_single_owner_listing_operation_cleanup",
      {
        p_operation_id: operationId,
        p_claim_token: claimToken,
        p_abort_if_pending: abortIfPending,
        p_now: new Date().toISOString(),
      },
    );
    if (error) {
      console.error("claim_single_owner_listing_operation_cleanup failed", error);
      return null;
    }
    const rows = Array.isArray(data)
      ? (data as ClaimedListingCleanupRow[])
      : data
        ? [data as ClaimedListingCleanupRow]
        : [];
    return rows[0] ?? null;
  } catch (claimThrown) {
    console.error("claim_single_owner_listing_operation_cleanup threw", claimThrown);
    return null;
  }
}

async function releaseSingleListingOperationCleanup(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  operationId: string,
  claimToken: string,
): Promise<void> {
  try {
    const { error } = await serviceClient.rpc(
      "release_owner_listing_write_operation_cleanup",
      {
        p_operation_id: operationId,
        p_claim_token: claimToken,
      },
    );
    if (error) {
      console.error("release_owner_listing_write_operation_cleanup failed", error);
    }
  } catch (releaseThrown) {
    console.error("release_owner_listing_write_operation_cleanup threw", releaseThrown);
  }
}

async function completeSingleListingOperationCleanup(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  operationId: string,
  claimToken: string,
): Promise<void> {
  try {
    const { error } = await serviceClient.rpc(
      "complete_owner_listing_write_operation_cleanup",
      {
        p_operation_id: operationId,
        p_claim_token: claimToken,
        p_now: new Date().toISOString(),
      },
    );
    if (error) {
      console.error("complete_owner_listing_write_operation_cleanup failed", error);
    }
  } catch (completeThrown) {
    console.error("complete_owner_listing_write_operation_cleanup threw", completeThrown);
  }
}

async function abortAndCleanupStagedListingOperation(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  operationId: string,
  uploadedPaths: string[],
): Promise<void> {
  const claimToken = randomUUID();
  // Acquire the exclusive cleanup claim and fence commit_outcome -> 'aborted'
  // under the operation row lock BEFORE deleting any staged Storage object.
  const claimed = await claimSingleListingOperationCleanup(
    serviceClient,
    operationId,
    claimToken,
    true,
  );
  if (!claimed || claimed.commit_outcome !== "aborted") {
    return;
  }

  let cleanupSucceeded = true;
  if (uploadedPaths.length > 0) {
    try {
      const { error: cleanupError } = await serviceClient.storage
        .from(PHOTO_BUCKET)
        .remove(uploadedPaths);
      if (cleanupError) {
        cleanupSucceeded = false;
        console.error("updateOwnerListing upload rollback failed", cleanupError);
      }
    } catch (cleanupThrown) {
      cleanupSucceeded = false;
      console.error("updateOwnerListing upload rollback threw", cleanupThrown);
    }
  }

  if (cleanupSucceeded) {
    await completeSingleListingOperationCleanup(serviceClient, operationId, claimToken);
  } else {
    await releaseSingleListingOperationCleanup(serviceClient, operationId, claimToken);
  }
}

async function finalizeCommittedListingMedia(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  listingId: string,
  operationId: string,
  retiredPaths: string[],
): Promise<void> {
  const claimToken = randomUUID();
  // Acquire the exclusive cleanup claim BEFORE removing retired Storage objects
  // so inline cleanup and the background recovery worker can never race.
  const claimed = await claimSingleListingOperationCleanup(
    serviceClient,
    operationId,
    claimToken,
    false,
  );
  if (!claimed || claimed.commit_outcome !== "committed") {
    return;
  }

  let retiredCleanupSucceeded = true;
  if (retiredPaths.length > 0) {
    const filtered = await filterSafeRetiredListingPaths({
      serviceClient,
      listingId,
      candidatePaths: retiredPaths,
    });
    if (!filtered.ok) {
      retiredCleanupSucceeded = false;
      console.error(
        "updateOwnerListing post-commit reference validation failed",
      );
    } else if (filtered.safeToDelete.length > 0) {
      try {
        const { error: storageCleanupError } = await serviceClient.storage
          .from(PHOTO_BUCKET)
          .remove(filtered.safeToDelete);
        if (storageCleanupError) {
          retiredCleanupSucceeded = false;
          console.error(
            "updateOwnerListing post-commit storage cleanup failed",
            storageCleanupError,
          );
        }
      } catch (cleanupThrown) {
        retiredCleanupSucceeded = false;
        console.error(
          "updateOwnerListing post-commit storage cleanup threw",
          cleanupThrown,
        );
      }
    }
  }

  if (retiredCleanupSucceeded) {
    await completeSingleListingOperationCleanup(serviceClient, operationId, claimToken);
  } else {
    await releaseSingleListingOperationCleanup(serviceClient, operationId, claimToken);
  }
}

type CancelledDocumentRow = {
  id?: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  upload_state?: string | null;
  can_delete_immediately?: boolean | null;
};

async function cancelAndCleanupPendingOwnerApplication(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  applicationId: string,
  userId: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; code?: string; error: string }> {
  let cancelData: unknown = null;
  let cancelError: RpcErrorLike | null = null;
  try {
    const result = await serviceClient.rpc(
      "cancel_pending_owner_application_atomic",
      {
        p_application_id: applicationId,
        p_user_id: userId,
        p_reason: reason,
      },
    );
    cancelData = result.data;
    cancelError = result.error;
  } catch (thrownError) {
    console.error("cancel_pending_owner_application_atomic threw", thrownError);
    return {
      ok: false,
      error: "Could not cancel the pending application right now. Please try again.",
    };
  }

  if (cancelError) {
    console.error("cancel_pending_owner_application_atomic failed", cancelError);
    const message = cancelError.message ?? "";
    if (
      message.includes("application_not_pending") ||
      message.includes("application_not_found")
    ) {
      return {
        ok: false,
        code: "not_pending",
        error: "This application is no longer pending. Refresh the page to see its latest status.",
      };
    }
    return {
      ok: false,
      error: "Could not cancel the pending application right now. Please try again.",
    };
  }

  const cancelledRows = Array.isArray(cancelData)
    ? (cancelData as CancelledDocumentRow[])
    : [];

  const quarantineDocIds: string[] = [];
  const immediateDocIds: string[] = [];
  const immediatePaths: string[] = [];

  for (const row of cancelledRows) {
    const docId = typeof row.id === "string" && row.id.length > 0 ? row.id : null;
    const bucket = row.storage_bucket ?? VERIFICATION_DOCUMENT_BUCKET;
    const path = row.storage_path ?? null;

    if (
      !isValidOwnerVerificationDocumentBinding({
        storageBucket: bucket,
        storagePath: path,
        userId,
        applicationId,
      })
    ) {
      // Quarantine unmatched historical paths without ever deleting Storage objects.
      if (docId) quarantineDocIds.push(docId);
      continue;
    }

    // Cancellation must NEVER finalize/delete metadata for an unresolved upload
    // (`upload_state = 'uploading'`). Retain it with expedited delete_after for
    // the scheduled retention purger once external Storage work has settled.
    const isTerminalUploadState =
      row.can_delete_immediately === true
      && (row.upload_state === "confirmed" || row.upload_state === "upload_failed");
    if (!isTerminalUploadState) {
      continue;
    }

    if (docId) immediateDocIds.push(docId);
    if (path) immediatePaths.push(path);
  }

  if (quarantineDocIds.length > 0) {
    try {
      await serviceClient
        .from("owner_verification_documents")
        .update({ upload_state: "quarantined", uploaded_at: null })
        .eq("application_id", applicationId)
        .in("id", Array.from(new Set(quarantineDocIds)));
    } catch {
      console.error("cancelAndCleanupPendingOwnerApplication quarantine update threw");
    }
  }

  const uniqueImmediateDocIds = Array.from(new Set(immediateDocIds));
  const uniqueImmediatePaths = Array.from(new Set(immediatePaths));

  if (uniqueImmediatePaths.length > 0) {
    let storageRemoved = false;
    try {
      const { error: storageCleanupError } = await serviceClient.storage
        .from(VERIFICATION_DOCUMENT_BUCKET)
        .remove(uniqueImmediatePaths);
      if (storageCleanupError) {
        console.error(
          "cancelAndCleanupPendingOwnerApplication storage cleanup failed",
          storageCleanupError,
        );
      } else {
        storageRemoved = true;
      }
    } catch (storageThrown) {
      console.error(
        "cancelAndCleanupPendingOwnerApplication storage cleanup threw",
        storageThrown,
      );
    }

    // Retain owner_verification_documents rows (with expedited delete_after)
    // whenever Storage removal fails or is uncertain so the retention purger
    // finishes cleaning up the private bytes.
    if (storageRemoved && uniqueImmediateDocIds.length > 0) {
      try {
        const { error: confirmDeleteError } = await serviceClient
          .from("owner_verification_documents")
          .delete()
          .eq("application_id", applicationId)
          .eq("user_id", userId)
          .in("id", uniqueImmediateDocIds)
          .in("upload_state", ["confirmed", "upload_failed"])
          .is("uploaded_at", null)
          .is("deletion_started_at", null);
        if (confirmDeleteError) {
          console.error(
            "cancelAndCleanupPendingOwnerApplication document metadata cleanup failed",
            confirmDeleteError,
          );
        }
      } catch (deleteThrown) {
        console.error(
          "cancelAndCleanupPendingOwnerApplication document metadata cleanup threw",
          deleteThrown,
        );
      }
    }
  }

  return { ok: true };
}

async function revalidateListingSurfaces(
  listingId?: string,
  slug?: string | null,
): Promise<void> {
  revalidatePath("/owner");
  if (listingId) {
    revalidatePath(`/owner/listings/${listingId}/edit`);
  }
  revalidatePath("/boarding-houses");
  if (slug) {
    revalidatePath(`/boarding-houses/${slug}`);
  }
  await revalidateBoardingHousesCache();
}

async function inspectOwnerPhoto(file: File): Promise<ValidatedPhoto | { error: string }> {
  try {
    const inspected = await inspectSuggestionImage(file);
    if (inspected.bytes.byteLength > MAX_PHOTO_BYTES) {
      return {
        error: `Each photo must be ${STORAGE_LIMITS.compressedMaxMB} MB or smaller after compression.`,
      };
    }
    return {
      bytes: inspected.bytes,
      contentType: NORMALIZED_PHOTO_MIME,
    };
  } catch (error) {
    if (error instanceof UploadPolicyError) {
      return { error: error.message };
    }
    return { error: "Could not validate the uploaded photo. Please choose a valid image." };
  }
}

async function inspectVerificationDocument(
  file: File,
): Promise<ValidatedDocument | { error: string }> {
  if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
    return { error: "Each document must be 10MB or smaller." };
  }

  const rawBytes = Buffer.from(await file.arrayBuffer());
  if (rawBytes.byteLength <= 0 || rawBytes.byteLength > MAX_DOCUMENT_BYTES) {
    return { error: "Each document must be 10MB or smaller." };
  }

  if (hasPdfMagicBytes(rawBytes)) {
    return {
      bytes: rawBytes,
      contentType: "application/pdf",
      originalFilename: file.name,
    };
  }

  try {
    const inspected = await inspectSuggestionImage(file);
    return {
      bytes: inspected.bytes,
      contentType: "image/webp",
      originalFilename: file.name,
    };
  } catch (error) {
    if (error instanceof UploadPolicyError) {
      return { error: error.message };
    }
    return { error: "Documents must be a valid image (PNG, JPG, WebP, HEIC) or PDF file." };
  }
}

export async function submitOwnerApplication(formData: FormData): Promise<ActionResult> {
  const session = await getAuthorizedSession();
  if (!session) return { error: "Please sign in before applying." };

  const parsed = ownerApplicationSchema.safeParse({
    displayName: formData.get("displayName"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    authorityNotes: formData.get("authorityNotes"),
  });

  if (!parsed.success) {
    return { error: "Please complete the application details correctly." };
  }

  const identityDocument = readFile(formData.get("identityDocument"));
  const authorityDocument = readFile(formData.get("authorityDocument"));
  if (!identityDocument || !authorityDocument) {
    return { error: "Upload both an identity document and proof of listing authority." };
  }

  const [inspectedIdentity, inspectedAuthority] = await Promise.all([
    inspectVerificationDocument(identityDocument),
    inspectVerificationDocument(authorityDocument),
  ]);
  if ("error" in inspectedIdentity) return { error: inspectedIdentity.error };
  if ("error" in inspectedAuthority) return { error: inspectedAuthority.error };

  const serviceClient = getSupabaseServiceRoleClient();
  const { data: existingApplication, error: existingAppError } = await serviceClient
    .from("owner_applications")
    .select("id")
    .eq("user_id", session.user.id)
    .in("status", ["pending", "approved"])
    .maybeSingle();
  if (existingAppError) {
    console.error("submitOwnerApplication existing application lookup failed", existingAppError);
    return { error: "Could not verify your application status right now. Please try again." };
  }
  if (existingApplication) {
    return { error: "You already have an application in progress." };
  }

  const { data: application, error: insertError } = await serviceClient
    .from("owner_applications")
    .insert({
      user_id: session.user.id,
      display_name: parsed.data.displayName,
      phone: parsed.data.phone,
      email: parsed.data.email,
      authority_notes: parsed.data.authorityNotes,
      status: "pending",
    })
    .select("id")
    .maybeSingle();

  if (insertError || !application) {
    console.error("submitOwnerApplication insert failed", insertError);
    return { error: "Could not submit your application. Please try again." };
  }

  const rollbackApplication = async () => {
    await cancelAndCleanupPendingOwnerApplication(
      serviceClient,
      application.id,
      session.user.id,
      "Submission rolled back after document upload or confirmation error",
    );
  };

  const uploadResult = await uploadVerificationDocument({
    applicationId: application.id,
    userId: session.user.id,
    label: "identity",
    document: inspectedIdentity,
  });
  if ("error" in uploadResult) {
    await rollbackApplication();
    return { error: uploadResult.error };
  }

  const authorityUploadResult = await uploadVerificationDocument({
    applicationId: application.id,
    userId: session.user.id,
    label: "authority",
    document: inspectedAuthority,
  });
  if ("error" in authorityUploadResult) {
    await rollbackApplication();
    return { error: authorityUploadResult.error };
  }

  await notifyAdmins({
    eventType: "owner_application_submitted",
    subject: `Owner application submitted: ${parsed.data.displayName}`,
    text: [
      `A boarding-house owner application was submitted by ${parsed.data.displayName}.`,
      `Email: ${parsed.data.email}`,
      `Phone: ${parsed.data.phone}`,
      "Review it in the admin Boarding Houses page.",
    ].join("\n"),
    metadata: {
      applicationId: application.id,
      ownerUserId: session.user.id,
      ownerEmail: parsed.data.email,
    },
    client: serviceClient,
  });

  revalidatePath("/owner/apply");
  revalidatePath("/admin/boarding-houses");
  revalidatePath("/admin/notifications");
  return { message: "Application submitted. An admin will review it before listings can go live." };
}

export async function withdrawPendingOwnerApplication(
  formData?: FormData,
): Promise<ActionResult> {
  const session = await getAuthorizedSession();
  if (!session) return { error: "Please sign in first." };

  const serviceClient = getSupabaseServiceRoleClient();
  const requestedId =
    typeof formData?.get("applicationId") === "string"
      ? String(formData.get("applicationId")).trim()
      : "";

  let targetApplicationId = requestedId;
  if (!targetApplicationId) {
    const { data: pendingApp, error: lookupError } = await serviceClient
      .from("owner_applications")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupError) {
      console.error("withdrawPendingOwnerApplication lookup failed", lookupError);
      return { error: "Could not locate your pending application. Please try again." };
    }
    if (!pendingApp?.id) {
      return {
        error: "No pending application was found. Refresh the page to see your latest status.",
      };
    }
    targetApplicationId = pendingApp.id;
  }

  const cancelled = await cancelAndCleanupPendingOwnerApplication(
    serviceClient,
    targetApplicationId,
    session.user.id,
    "Withdrawn by applicant to re-submit verification documents",
  );
  if (!cancelled.ok) {
    return { error: cancelled.error };
  }

  revalidatePath("/owner/apply");
  revalidatePath("/owner");
  revalidatePath("/admin/boarding-houses");
  return {
    message:
      "Pending application cancelled. You can now submit a new application with fresh verification documents.",
  };
}

export async function createOwnerListing(formData: FormData): Promise<ActionResult> {
  const owner = await assertOwnerAction();
  if ("error" in owner) return { error: owner.error };

  const parsed = ownerListingDraftSchema.safeParse(parseListingForm(formData));

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) };
  }

  const aggregates = deriveListingAggregates(parsed.data.offerings);
  const amenityFlags = resolveListingAmenityFlags({
    formAirConditioning: parsed.data.airConditioning,
    formPrivateBathroom: parsed.data.privateBathroom,
    offerings: parsed.data.offerings,
  });

  const serviceClient = getSupabaseServiceRoleClient();
  const { data: ownerProfile, error: ownerError } = await serviceClient
    .from("owner_profiles")
    .select("id")
    .eq("user_id", owner.user.id)
    .maybeSingle();

  if (ownerError || !ownerProfile) {
    if (ownerError) console.error("createOwnerListing owner lookup failed", ownerError);
    return { error: "Owner profile was not found. Please wait for admin approval." };
  }

  const slug = `${slugifyListingName(parsed.data.name)}-${Date.now().toString(36)}`;
  const { data: listing, error: listingError } = await serviceClient
    .from("boarding_house_listings")
    .insert({
      owner_id: ownerProfile.id,
      slug,
      name: parsed.data.name,
      description: parsed.data.description,
      address_line: parsed.data.addressLine,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      status: "draft",
      verification_status: "unverified",
      contact_phone: parsed.data.contactPhone,
      contact_facebook: parsed.data.contactFacebook,
      contact_email: parsed.data.contactEmail,
      price_min: aggregates.priceMin,
      price_max: aggregates.priceMax,
      price_changed_at: new Date().toISOString(),
      available_slots: aggregates.availableSlots,
      room_types: aggregates.roomTypes,
      occupancy_policies: parsed.data.occupancyPolicies,
      wifi: parsed.data.wifi,
      cooking_allowed: parsed.data.cookingAllowed,
      furnished: parsed.data.furnished,
      water_included: parsed.data.waterIncluded,
      electricity_included: parsed.data.electricityIncluded,
      private_bathroom: amenityFlags.privateBathroom,
      advance_months: parsed.data.advanceMonths,
      deposit_months: parsed.data.depositMonths,
      air_conditioning: amenityFlags.airConditioning,
      laundry_area: parsed.data.laundryArea,
      drying_area: parsed.data.dryingArea,
      parking: parsed.data.parking,
      study_area: parsed.data.studyArea,
      safety_features: parsed.data.safetyFeatures,
      appliance_fee: parsed.data.applianceFee,
      mobile_carriers: parsed.data.mobileCarriers,
      has_curfew: parsed.data.hasCurfew,
      curfew_time: parsed.data.curfewTime,
      allows_visitors: parsed.data.allowsVisitors,
      allows_pets: parsed.data.allowsPets,
      smoking_allowed: parsed.data.smokingAllowed,
      walking_minutes_to_campus_gate: parsed.data.walkingMinutesToCampusGate,
    })
    .select("id")
    .maybeSingle();

  if (listingError || !listing) {
    console.error("createOwnerListing listing insert failed", listingError);
    return { error: GENERIC_SAVE_ERROR };
  }

  const rollbackCreatedListing = async (
    uploadedPaths: string[],
    fallbackError: string,
    failureReason = "Photos could not be saved",
  ): Promise<ActionResult> => {
    let draftDeleted = false;
    try {
      const { data: deletedRow, error: deleteError } = await serviceClient
        .from("boarding_house_listings")
        .delete()
        .eq("id", listing.id)
        .eq("owner_id", ownerProfile.id)
        .eq("status", "draft")
        .select("id")
        .maybeSingle();
      if (deleteError) {
        console.error("createOwnerListing orphan cleanup failed", deleteError);
      } else if (deletedRow?.id === listing.id) {
        draftDeleted = true;
      } else {
        console.error(
          "createOwnerListing orphan cleanup did not confirm draft deletion",
          { listingId: listing.id },
        );
      }
    } catch (cleanupThrown) {
      console.error("createOwnerListing orphan cleanup threw", cleanupThrown);
    }

    if (!draftDeleted) {
      revalidatePath("/owner");
      return {
        error: `${failureReason} and automatic draft cleanup did not complete. Your draft listing "${parsed.data.name}" (ID: ${listing.id}) was kept in your owner dashboard—open it from /owner to finish uploading photos or delete it before trying again.`,
      };
    }

    const uniqueUploadedPaths = Array.from(new Set(uploadedPaths));
    if (uniqueUploadedPaths.length > 0) {
      try {
        const { error: storageCleanupError } = await serviceClient.storage
          .from(PHOTO_BUCKET)
          .remove(uniqueUploadedPaths);
        if (storageCleanupError) {
          console.error(
            "createOwnerListing storage rollback failed",
            storageCleanupError,
          );
        }
      } catch (storageCleanupThrown) {
        console.error(
          "createOwnerListing storage rollback threw",
          storageCleanupThrown,
        );
      }
    }

    return { error: fallbackError };
  };

  // New listing has zero existing offering photos in DB.
  const offeringBuild = await buildOfferingRowsWithImages(
    serviceClient,
    listing.id,
    parsed.data.offerings,
    parsed.data.occupancyPolicies[0],
    formData,
    new Set<string>(),
  );
  if ("error" in offeringBuild) {
    return rollbackCreatedListing(
      offeringBuild.uploadedPaths ?? [],
      offeringBuild.error,
    );
  }

  const { error: offeringError } = await serviceClient
    .from("boarding_house_offerings")
    .insert(offeringBuild.rows);

  if (offeringError) {
    console.error("createOwnerListing offering insert failed", offeringError);
    return rollbackCreatedListing(
      offeringBuild.uploadedPaths,
      GENERIC_SAVE_ERROR,
      "Listing details could not be saved",
    );
  }

  const photoPlan = await prepareListingPhotoSync(
    serviceClient,
    listing.id,
    formData,
  );
  if ("error" in photoPlan) {
    console.error("createOwnerListing photo prepare failed", photoPlan.error);
    return rollbackCreatedListing(
      [...offeringBuild.uploadedPaths, ...(photoPlan.uploadedPaths ?? [])],
      photoPlan.error,
    );
  }

  const commitResult = await commitListingPhotoSync(
    serviceClient,
    listing.id,
    parsed.data.name,
    photoPlan,
  );
  if ("error" in commitResult) {
    console.error("createOwnerListing photo commit failed", commitResult.error);
    return rollbackCreatedListing(
      [...offeringBuild.uploadedPaths, ...photoPlan.uploadedPaths],
      commitResult.error,
    );
  }

  if (photoPlan.thumbnailPath) {
    const { error: thumbError } = await serviceClient
      .from("boarding_house_listings")
      .update({ thumbnail_url: photoPlan.thumbnailPath })
      .eq("id", listing.id);
    if (thumbError) {
      console.error("createOwnerListing thumbnail sync failed", thumbError);
      return rollbackCreatedListing(
        [...offeringBuild.uploadedPaths, ...photoPlan.uploadedPaths],
        GENERIC_SAVE_ERROR,
      );
    }
  }

  await revalidateListingSurfaces(listing.id, slug);
  redirect("/owner");
}

export async function updateOfferingSlots(
  listingId: string,
  offeringId: string,
  nextSlots: number,
  expectedUpdatedAt?: string,
): Promise<ActionResult> {
  const owner = await assertOwnerAction();
  if ("error" in owner) return { error: owner.error };

  if (!Number.isInteger(nextSlots) || nextSlots < 0 || nextSlots > 999) {
    return { error: "Enter a valid number of available slots." };
  }

  const serviceClient = getSupabaseServiceRoleClient();
  const ownership = await loadOwnedListing(serviceClient, owner.user.id, listingId);
  if ("error" in ownership) return { error: ownership.error };

  if (!canOwnerEditListingStatus(ownership.listing.status)) {
    return {
      error:
        "This listing was suspended by an admin and cannot be modified. Please contact the administrators.",
    };
  }

  const revisionUpdatedAt = expectedUpdatedAt?.trim() || ownership.listing.updated_at;
  if (expectedUpdatedAt && ownership.listing.updated_at !== revisionUpdatedAt) {
    return {
      error: "This listing was updated elsewhere. Please refresh and try again.",
    };
  }

  const { data: offeringRows, error: offeringsError } = await serviceClient
    .from("boarding_house_offerings")
    .select("id, listing_id, available_slots")
    .eq("listing_id", ownership.listing.id);
  if (offeringsError) {
    console.error("updateOfferingSlots lookup failed", offeringsError);
    return { error: GENERIC_SAVE_ERROR };
  }

  const rows = (offeringRows ?? []) as Array<{
    id: string;
    listing_id?: string;
    available_slots?: number | null;
  }>;
  const offering = rows.find((row) => row.id === offeringId);
  if (!offering) {
    return { error: "Room offering was not found." };
  }

  const totalSlots = rows.reduce(
    (sum, row) => sum + (row.id === offering.id ? nextSlots : (row.available_slots ?? 0)),
    0,
  );

  // Enforce parent listing ownership, non-suspended status, and optimistic
  // concurrency on updated_at before mutating the child offering row.
  const { data: updatedListing, error: listingError } = await serviceClient
    .from("boarding_house_listings")
    .update({ available_slots: totalSlots })
    .eq("id", ownership.listing.id)
    .eq("owner_id", ownership.listing.owner_id)
    .neq("status", "suspended")
    .eq("updated_at", revisionUpdatedAt)
    .select("id")
    .maybeSingle();
  if (listingError) {
    console.error("updateOfferingSlots listing sync failed", listingError);
    return { error: GENERIC_SAVE_ERROR };
  }
  if (!updatedListing) {
    return {
      error:
        "This listing was updated or suspended while saving availability. Please refresh and try again.",
    };
  }

  const { data: updatedOffering, error: updateError } = await serviceClient
    .from("boarding_house_offerings")
    .update({ available_slots: nextSlots })
    .eq("id", offering.id)
    .eq("listing_id", ownership.listing.id)
    .select("id")
    .maybeSingle();
  if (updateError || !updatedOffering) {
    if (updateError) console.error("updateOfferingSlots update failed", updateError);
    return { error: GENERIC_SAVE_ERROR };
  }

  await revalidateListingSurfaces(ownership.listing.id, ownership.listing.slug);
  return { message: "Availability updated." };
}

export async function submitListingForReview(listingId: string): Promise<ActionResult> {
  const owner = await assertOwnerAction();
  if ("error" in owner) return { error: owner.error };

  const serviceClient = getSupabaseServiceRoleClient();
  const ownership = await loadOwnedListing(serviceClient, owner.user.id, listingId);
  if ("error" in ownership) return { error: ownership.error };

  if (!canOwnerEditListingStatus(ownership.listing.status)) {
    return {
      error:
        "This listing was suspended by an admin. Please resolve the issue with the administrators before resubmitting.",
    };
  }

  if (!canOwnerSubmitListingStatus(ownership.listing.status)) {
    return {
      error:
        "Only draft, rejected, or unpublished listings can be submitted for review.",
    };
  }

  const { data: updatedListing, error: updateError } = await serviceClient
    .from("boarding_house_listings")
    .update({
      status: "pending_review",
      submitted_at: new Date().toISOString(),
      moderation_note: null,
    })
    .eq("id", ownership.listing.id)
    .in("status", [...OWNER_SUBMITTABLE_LISTING_STATUSES])
    .select("id")
    .maybeSingle();

  if (updateError) {
    console.error("submitListingForReview update failed", updateError);
    return { error: GENERIC_SAVE_ERROR };
  }
  if (!updatedListing) {
    return {
      error:
        "Only draft, rejected, or unpublished listings can be submitted for review.",
    };
  }

  await notifyAdmins({
    eventType: "boarding_house_listing_submitted",
    subject: `Boarding-house listing submitted: ${ownership.listing.name}`,
    text: [
      `A boarding-house listing was submitted for review: ${ownership.listing.name}.`,
      `Listing ID: ${ownership.listing.id}`,
      "Review it in the admin Boarding Houses page.",
    ].join("\n"),
    metadata: {
      listingId: ownership.listing.id,
      ownerUserId: owner.user.id,
    },
    client: serviceClient,
  });

  await revalidateListingSurfaces(ownership.listing.id, ownership.listing.slug);
  revalidatePath("/admin/boarding-houses");
  revalidatePath("/admin/notifications");
  return { message: "Listing submitted for review." };
}

export async function updateOwnerListing(
  listingId: string,
  formData: FormData,
): Promise<ActionResult> {
  const owner = await assertOwnerAction();
  if ("error" in owner) return { error: owner.error };

  const parsed = ownerListingDraftSchema.safeParse(parseListingForm(formData));
  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) };
  }

  const serviceClient = getSupabaseServiceRoleClient();
  const ownership = await loadOwnedListing(serviceClient, owner.user.id, listingId);
  if ("error" in ownership) return { error: ownership.error };

  const current = ownership.listing;
  if (!canOwnerEditListingStatus(current.status)) {
    return {
      error:
        "This listing was suspended by an admin and cannot be edited. Please resolve the issue with the administrators first.",
    };
  }

  // Load existing offerings before mutating anything so we can:
  // 1) validate kept room image paths against the exact DB set,
  // 2) detect offering label/image changes for `requiresReview`, and
  // 3) recompute non-sticky aircon/private-bathroom flags.
  const { data: oldOfferingsData, error: offeringLoadError } = await serviceClient
    .from("boarding_house_offerings")
    .select("id, label, image_path, has_aircon, private_bathroom")
    .eq("listing_id", current.id);
  if (offeringLoadError) {
    console.error("updateOwnerListing offering load failed", offeringLoadError);
    return { error: GENERIC_SAVE_ERROR };
  }

  const oldOfferings = (oldOfferingsData ?? []) as Array<
    ExistingOfferingSnapshot & { id: string }
  >;
  const allowedExistingImagePaths = new Set(
    oldOfferings
      .map((row) => row.image_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0),
  );

  // Phase 1: validate & inspect ALL offering and gallery photos and pre-compute
  // their Storage paths BEFORE writing any bytes to Storage.
  const offeringPlan = await planOfferingRowsWithImages(
    current.id,
    parsed.data.offerings,
    parsed.data.occupancyPolicies[0],
    formData,
    allowedExistingImagePaths,
  );
  if ("error" in offeringPlan) return { error: offeringPlan.error };

  const photoDraft = await planListingPhotoSync(
    serviceClient,
    current.id,
    formData,
  );
  if ("error" in photoDraft) return { error: photoDraft.error };

  const plannedOfferingPaths = offeringPlan.plannedUploads.map((item) => item.path);
  const plannedGalleryPaths = photoDraft.plannedUploads.map((item) => item.path);
  const plannedStagedPaths = [...plannedOfferingPaths, ...plannedGalleryPaths];

  const removedGalleryPaths = photoDraft.removedPhotos.map(
    (photo) => photo.storage_path,
  );
  const nextImagePaths = new Set(
    offeringPlan.rows
      .map((row) => row.image_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0),
  );
  const orphanOfferingImagePaths = oldOfferings
    .map((row) => row.image_path)
    .filter(
      (path): path is string =>
        typeof path === "string" && path.length > 0 && !nextImagePaths.has(path),
    );
  const pathsToDeleteAfterCommit = Array.from(
    new Set([...removedGalleryPaths, ...orphanOfferingImagePaths]),
  ).filter((path) => isValidListingPhotoNamespacePath(path, current.id));

  // Durable pre-upload reservation: record the pending operation row BEFORE
  // uploading a single byte to Storage so abandoned or uncertain stages can be
  // mutually exclusively claimed and reconciled by the background consumer.
  const operationId = randomUUID();
  let reserveError: unknown = null;
  try {
    const reserveResult = await serviceClient
      .from("owner_listing_write_operations")
      .insert({
        operation_id: operationId,
        listing_id: current.id,
        actor_id: owner.user.id,
        commit_outcome: "pending",
        cleanup_status: "pending",
        staged_paths: plannedStagedPaths,
        retired_paths: pathsToDeleteAfterCommit,
      });
    reserveError = reserveResult.error;
  } catch (reserveThrown) {
    reserveError = reserveThrown;
  }
  if (reserveError) {
    console.error("updateOwnerListing operation reservation failed", reserveError);
    return { error: GENERIC_SAVE_ERROR };
  }

  // Phase 2: upload planned offering & gallery WebP bytes to the reserved paths.
  const uploadedOfferingPaths: string[] = [];
  for (const planned of offeringPlan.plannedUploads) {
    let uploadError: unknown = null;
    let uploadThrew = false;
    try {
      const uploadResult = await serviceClient.storage
        .from(PHOTO_BUCKET)
        .upload(planned.path, planned.photo.bytes, {
          contentType: planned.photo.contentType,
          upsert: false,
        });
      uploadError = uploadResult.error;
    } catch (thrown) {
      uploadThrew = true;
      uploadError = thrown;
    }
    if (uploadError) {
      console.error("updateOwnerListing offering photo upload failed", uploadError);
      if (!uploadThrew && isDeterministicStorageUploadRejection(uploadError)) {
        await abortAndCleanupStagedListingOperation(
          serviceClient,
          operationId,
          uploadedOfferingPaths,
        );
      }
      return { error: "Could not upload your room photos. Please try again." };
    }
    uploadedOfferingPaths.push(planned.path);
  }

  const uploadedGalleryPaths: string[] = [];
  for (const planned of photoDraft.plannedUploads) {
    let uploadError: unknown = null;
    let uploadThrew = false;
    try {
      const uploadResult = await serviceClient.storage
        .from(PHOTO_BUCKET)
        .upload(planned.path, planned.photo.bytes, {
          contentType: planned.photo.contentType,
          upsert: false,
        });
      uploadError = uploadResult.error;
    } catch (thrown) {
      uploadThrew = true;
      uploadError = thrown;
    }
    if (uploadError) {
      console.error("updateOwnerListing gallery photo upload failed", uploadError);
      if (!uploadThrew && isDeterministicStorageUploadRejection(uploadError)) {
        await abortAndCleanupStagedListingOperation(
          serviceClient,
          operationId,
          [...uploadedOfferingPaths, ...uploadedGalleryPaths],
        );
      }
      return { error: "Could not upload your photos. Please try again." };
    }
    uploadedGalleryPaths.push(planned.path);
  }

  const photoPlan: PreparedListingPhotoSync = {
    added: photoDraft.added,
    removed: photoDraft.removed,
    thumbnailPath: photoDraft.thumbnailPath,
    uploadedPaths: uploadedGalleryPaths,
    manifest: photoDraft.manifest,
    currentById: photoDraft.currentById,
    removedPhotos: photoDraft.removedPhotos,
  };
  const allUploadedPaths = [...uploadedOfferingPaths, ...uploadedGalleryPaths];

  const aggregates = deriveListingAggregates(parsed.data.offerings);
  const amenityFlags = resolveListingAmenityFlags({
    formAirConditioning: parsed.data.airConditioning,
    formPrivateBathroom: parsed.data.privateBathroom,
    offerings: parsed.data.offerings,
    previousOfferings: oldOfferings,
    previousListingAirConditioning: current.air_conditioning,
    previousListingPrivateBathroom: current.private_bathroom,
  });

  const isLive =
    current.status === "published" || current.verification_status === "verified";

  const requiresReview = computeListingRequiresReview({
    isLive,
    current,
    next: parsed.data,
    galleryPhotosAdded: photoPlan.added,
    galleryPhotosRemoved: photoPlan.removed,
    oldOfferings,
    offeringImagesUploaded: uploadedOfferingPaths.length,
  });

  const listingPatch = {
    name: parsed.data.name,
    description: parsed.data.description,
    address_line: parsed.data.addressLine,
    latitude: parsed.data.latitude,
    longitude: parsed.data.longitude,
    contact_phone: parsed.data.contactPhone,
    contact_facebook: parsed.data.contactFacebook,
    contact_email: parsed.data.contactEmail,
    price_min: aggregates.priceMin,
    price_max: aggregates.priceMax,
    available_slots: aggregates.availableSlots,
    thumbnail_url: photoPlan.thumbnailPath,
    room_types: aggregates.roomTypes,
    occupancy_policies: parsed.data.occupancyPolicies,
    wifi: parsed.data.wifi,
    cooking_allowed: parsed.data.cookingAllowed,
    furnished: parsed.data.furnished,
    water_included: parsed.data.waterIncluded,
    electricity_included: parsed.data.electricityIncluded,
    private_bathroom: amenityFlags.privateBathroom,
    advance_months: parsed.data.advanceMonths,
    deposit_months: parsed.data.depositMonths,
    air_conditioning: amenityFlags.airConditioning,
    laundry_area: parsed.data.laundryArea,
    drying_area: parsed.data.dryingArea,
    parking: parsed.data.parking,
    study_area: parsed.data.studyArea,
    safety_features: parsed.data.safetyFeatures,
    appliance_fee: parsed.data.applianceFee,
    mobile_carriers: parsed.data.mobileCarriers,
    has_curfew: parsed.data.hasCurfew,
    curfew_time: parsed.data.curfewTime,
    allows_visitors: parsed.data.allowsVisitors,
    allows_pets: parsed.data.allowsPets,
    smoking_allowed: parsed.data.smokingAllowed,
    walking_minutes_to_campus_gate: parsed.data.walkingMinutesToCampusGate,
  };

  const photosPayload = buildAtomicPhotosPayload(parsed.data.name, photoPlan);
  const moderationEventType = requiresReview
    ? "owner_resubmitted_for_review"
    : "owner_edited";

  let rpcError: RpcErrorLike | null = null;
  let rpcThrew = false;
  try {
    const rpcResult = await serviceClient.rpc("update_owner_listing_atomic", {
      p_listing_id: current.id,
      p_owner_id: current.owner_id,
      p_actor_id: owner.user.id,
      p_expected_status: current.status,
      p_expected_updated_at: current.updated_at,
      p_requires_review: requiresReview,
      p_listing_patch: listingPatch,
      p_offerings: offeringPlan.rows,
      p_photos: photosPayload,
      p_moderation_event_type: moderationEventType,
      p_operation_id: operationId,
      p_staged_paths: allUploadedPaths,
      p_retired_paths: pathsToDeleteAfterCommit,
    });
    rpcError = rpcResult.error;
  } catch (thrownError) {
    rpcThrew = true;
    console.error("updateOwnerListing atomic RPC threw", thrownError);
  }

  let committedViaReceipt = false;
  if (rpcThrew || rpcError) {
    if (rpcError) {
      console.error("updateOwnerListing atomic RPC failed", rpcError);
    }

    const receiptLookup = await lookupListingWriteOperation(
      serviceClient,
      operationId,
    );

    if (
      receiptLookup.ok &&
      receiptLookup.operation?.commit_outcome === "committed"
    ) {
      // The durable receipt proves Postgres committed this exact operation
      // (independent of cleanup_status). Preserve staged media and complete
      // post-commit retirement/revalidation.
      committedViaReceipt = true;
    } else if (
      receiptLookup.ok &&
      receiptLookup.operation?.commit_outcome === "aborted"
    ) {
      // Operation was already fenced/aborted (e.g. claimed by recovery worker);
      // NEVER treat cleanup_status = 'reconciled' as proof of commit.
      if (rpcError?.message?.includes("listing_suspended")) {
        return {
          error:
            "This listing was suspended by an admin and cannot be edited. Please resolve the issue with the administrators first.",
        };
      }
      if (rpcError?.message?.includes("listing_conflict")) {
        return {
          error: "This listing was updated elsewhere. Please refresh and try again.",
        };
      }
      return {
        error:
          "This listing save expired or was superseded before finishing. Please refresh and try again.",
      };
    } else if (
      receiptLookup.ok &&
      receiptLookup.operation?.commit_outcome === "pending" &&
      !rpcThrew &&
      isDefinitiveListingRpcRejection(rpcError)
    ) {
      // Postgres returned a definitive rollback rejection and the operation
      // stayed 'pending' (not committed). Claim & abort under row lock BEFORE
      // deleting staged objects, then complete or release the cleanup claim.
      await abortAndCleanupStagedListingOperation(
        serviceClient,
        operationId,
        allUploadedPaths,
      );
      if (rpcError?.message?.includes("listing_suspended")) {
        return {
          error:
            "This listing was suspended by an admin and cannot be edited. Please resolve the issue with the administrators first.",
        };
      }
      if (rpcError?.message?.includes("listing_conflict")) {
        return {
          error: "This listing was updated elsewhere. Please refresh and try again.",
        };
      }
      if (rpcError?.message?.includes("listing_operation_not_staged")) {
        return {
          error:
            "This listing save expired or was superseded before finishing. Please refresh and try again.",
        };
      }
      return { error: GENERIC_SAVE_ERROR };
    } else {
      // Outcome is uncertain (in-flight commit, lost response, gateway timeout,
      // or receipt lookup failure). Leave operation in 'pending' commit_outcome
      // and retain BOTH staged and retired objects so zero media can be lost.
      return { error: UNCERTAIN_SAVE_ERROR };
    }
  }

  // Only after the atomic Postgres transaction is confirmed committed (either
  // directly or via its durable operation receipt), validate namespace and live
  // references, remove retired objects, and mark the operation reconciled once
  // cleanup succeeds.
  await finalizeCommittedListingMedia(
    serviceClient,
    current.id,
    operationId,
    pathsToDeleteAfterCommit,
  );

  if (requiresReview) {
    await notifyAdmins({
      eventType: "boarding_house_listing_updated",
      subject: `Boarding-house listing updated: ${parsed.data.name}`,
      text: [
        `A published boarding-house listing was updated and needs re-review: ${parsed.data.name}.`,
        `Listing ID: ${current.id}`,
        "Review it in the admin Boarding Houses page.",
      ].join("\n"),
      metadata: {
        listingId: current.id,
        ownerUserId: owner.user.id,
        ...(committedViaReceipt ? { reconciledAfterUncertainResponse: true } : {}),
      },
      client: serviceClient,
    });
  }

  await revalidateListingSurfaces(current.id, current.slug);
  if (requiresReview) {
    revalidatePath("/admin/boarding-houses");
    revalidatePath("/admin/notifications");
  }
  return {
    message: requiresReview
      ? "Changes saved and submitted for re-review."
      : "Listing updated.",
  };
}

async function uploadVerificationDocument({
  applicationId,
  userId,
  label,
  document,
}: {
  applicationId: string;
  userId: string;
  label: VerificationDocumentLabel;
  document: ValidatedDocument;
}): Promise<{ storagePath: string; documentId: string } | { error: string; documentId?: string; storagePath?: string }> {
  const serviceClient = getSupabaseServiceRoleClient();
  const documentId = randomUUID();
  const now = Date.now();
  const deleteAfterIso = new Date(now + 90 * 24 * 60 * 60 * 1000).toISOString();
  const normalizedFilename = normalizeVerificationDocumentFilename(
    document.originalFilename,
    document.contentType,
  );
  const storagePath = buildVerificationDocumentPath({
    userId,
    applicationId,
    label,
    timestamp: now,
    filename: normalizedFilename,
  });

  // Durable upload fence: register row under the owner_applications FOR UPDATE
  // lock in upload_state = 'uploading' before starting external Storage work.
  let beginError: unknown = null;
  try {
    const beginResult = await serviceClient.rpc(
      "begin_owner_verification_document_upload_atomic",
      {
        p_application_id: applicationId,
        p_user_id: userId,
        p_document_id: documentId,
        p_storage_path: storagePath,
        p_original_filename: document.originalFilename,
        p_mime_type: document.contentType,
        p_size_bytes: document.bytes.byteLength,
        p_delete_after: deleteAfterIso,
      },
    );
    beginError = beginResult.error;
  } catch {
    beginError = new Error("begin upload rpc threw");
  }

  if (beginError) {
    console.error("uploadVerificationDocument upload fence registration failed");
    return { error: "Could not save your documents. Please try again." };
  }

  let uploadError: unknown = null;
  let isDeterministicRejection = false;
  try {
    const uploadResult = await serviceClient.storage
      .from(VERIFICATION_DOCUMENT_BUCKET)
      .upload(storagePath, document.bytes, {
        contentType: document.contentType,
        upsert: false,
      });
    uploadError = uploadResult.error;
    if (uploadError) {
      isDeterministicRejection = isDeterministicStorageUploadRejection(uploadError);
    }
  } catch {
    uploadError = new Error("storage upload threw");
    isDeterministicRejection = false;
  }

  if (uploadError) {
    console.error("uploadVerificationDocument upload failed");
    // Only explicit deterministic client rejections (400/401/403/409/413/415/422)
    // mark terminal `upload_failed`. Any unknown provider error shape, 5xx,
    // timeout, or thrown exception stays non-terminal `upload_state = 'uploading'`
    // with expedited `delete_after` so cancellation and retention preserve a
    // durable tombstone until external Storage work has settled.
    const updatePatch = isDeterministicRejection
      ? { upload_state: "upload_failed", delete_after: new Date(now).toISOString() }
      : { delete_after: new Date(now).toISOString() };
    const { error: retentionError } = await serviceClient
      .from("owner_verification_documents")
      .update(updatePatch)
      .eq("id", documentId);
    if (retentionError) {
      console.error("uploadVerificationDocument retention expedite failed");
    }
    return {
      error: "Could not upload your documents. Please try again.",
      documentId,
      storagePath,
    };
  }

  let confirmError: unknown = null;
  try {
    const confirmResult = await serviceClient.rpc(
      "confirm_owner_verification_document_atomic",
      {
        p_application_id: applicationId,
        p_user_id: userId,
        p_document_id: documentId,
      },
    );
    confirmError = confirmResult.error;
  } catch {
    confirmError = new Error("confirmation rpc threw");
  }

  if (confirmError) {
    console.error("uploadVerificationDocument confirmation failed");
    return {
      error: "Could not confirm your uploaded documents. Please try again.",
      documentId,
      storagePath,
    };
  }
  return { storagePath, documentId };
}

type OwnedListing = {
  id: string;
  owner_id: string;
  slug: string;
  name: string;
  description: string | null;
  address_line: string;
  latitude: number;
  longitude: number;
  status: string;
  verification_status: string;
  price_min: number | null;
  price_max: number | null;
  safety_features: string[] | null;
  air_conditioning: boolean | null;
  private_bathroom: boolean | null;
  updated_at: string;
};

async function loadOwnedListing(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  userId: string,
  listingId: string,
): Promise<{ listing: OwnedListing } | { error: string }> {
  if (!listingId) return { error: "Listing was not found." };

  const { data: ownerProfile, error: ownerError } = await serviceClient
    .from("owner_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (ownerError || !ownerProfile) {
    if (ownerError) console.error("loadOwnedListing owner lookup failed", ownerError);
    return { error: "Owner profile was not found. Please wait for admin approval." };
  }

  const { data: listing, error: listingError } = await serviceClient
    .from("boarding_house_listings")
    .select(
      "id, slug, name, description, address_line, latitude, longitude, status, verification_status, price_min, price_max, safety_features, air_conditioning, private_bathroom, owner_id, updated_at",
    )
    .eq("id", listingId)
    .maybeSingle();

  if (listingError) {
    console.error("loadOwnedListing listing lookup failed", listingError);
    return { error: GENERIC_SAVE_ERROR };
  }
  if (!listing || listing.owner_id !== ownerProfile.id) {
    return { error: "Listing was not found." };
  }

  return { listing };
}

// Radix checkboxes submit their field name (or "on") only when checked and are
// absent when unchecked, so detect state by presence rather than a fixed value.
function checkboxOn(formData: FormData, name: string): boolean {
  return formData.get(name) != null;
}

function parseListingForm(formData: FormData) {
  return {
    name: formData.get("name"),
    description: formData.get("description"),
    addressLine: formData.get("addressLine"),
    latitude: formData.get("latitude"),
    longitude: formData.get("longitude"),
    contactPhone: formData.get("contactPhone"),
    contactFacebook: formData.get("contactFacebook"),
    contactEmail: formData.get("contactEmail"),
    occupancyPolicies: formData.getAll("occupancyPolicies"),
    offerings: parseOfferings(formData.get("offerings")),
    wifi: checkboxOn(formData, "wifi"),
    cookingAllowed: checkboxOn(formData, "cookingAllowed"),
    furnished: checkboxOn(formData, "furnished"),
    waterIncluded: checkboxOn(formData, "waterIncluded"),
    electricityIncluded: checkboxOn(formData, "electricityIncluded"),
    privateBathroom: checkboxOn(formData, "privateBathroom"),
    advanceMonths: formData.get("advanceMonths"),
    depositMonths: formData.get("depositMonths"),
    airConditioning: checkboxOn(formData, "airConditioning"),
    laundryArea: checkboxOn(formData, "laundryArea"),
    dryingArea: checkboxOn(formData, "dryingArea"),
    parking: checkboxOn(formData, "parking"),
    studyArea: checkboxOn(formData, "studyArea"),
    safetyFeatures: formData.getAll("safetyFeatures"),
    mobileCarriers: formData.getAll("mobileCarriers"),
    applianceFee: formData.get("applianceFee"),
    hasCurfew: checkboxOn(formData, "hasCurfew"),
    curfewTime: formData.get("curfewTime"),
    allowsVisitors: checkboxOn(formData, "allowsVisitors"),
    allowsPets: checkboxOn(formData, "allowsPets"),
    smokingAllowed: checkboxOn(formData, "smokingAllowed"),
    walkingMinutesToCampusGate: formData.get("walkingMinutesToCampusGate"),
  };
}

type PhotoManifestEntry = { t: "e"; id: string } | { t: "n" };

type ExistingPhotoRow = {
  id: string;
  storage_bucket: string;
  storage_path: string;
};

type PreparedListingPhotoSync = {
  added: number;
  removed: number;
  thumbnailPath: string | null;
  uploadedPaths: string[];
  manifest: PhotoManifestEntry[];
  currentById: Map<string, ExistingPhotoRow>;
  removedPhotos: ExistingPhotoRow[];
};

type PlannedPhotoUpload = {
  path: string;
  photo: ValidatedPhoto;
};

type PlannedListingPhotoSync = {
  added: number;
  removed: number;
  thumbnailPath: string | null;
  plannedUploads: PlannedPhotoUpload[];
  manifest: PhotoManifestEntry[];
  currentById: Map<string, ExistingPhotoRow>;
  removedPhotos: ExistingPhotoRow[];
};

// Pure validation + Sharp inspection + pre-computed Storage paths without
// writing any bytes to Storage so callers can reserve staged paths durably first.
async function planListingPhotoSync(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  listingId: string,
  formData: FormData,
): Promise<PlannedListingPhotoSync | { error: string }> {
  const manifest = parsePhotoManifest(formData.get("photoManifest"));
  if (!manifest) return { error: "Could not read the photo order. Please try again." };

  const newFiles = formData
    .getAll("photos")
    .filter((value): value is File => value instanceof File && value.size > 0);

  if (manifest.length > MAX_PHOTOS) {
    return { error: `You can keep at most ${MAX_PHOTOS} photos per listing.` };
  }

  const expectedNew = manifest.filter((entry) => entry.t === "n").length;
  if (expectedNew !== newFiles.length) {
    return { error: "The photos did not upload correctly. Please try again." };
  }

  const validatedPhotos: ValidatedPhoto[] = [];
  for (const file of newFiles) {
    const inspected = await inspectOwnerPhoto(file);
    if ("error" in inspected) return { error: inspected.error };
    validatedPhotos.push(inspected);
  }

  const { data: currentPhotos, error: loadError } = await serviceClient
    .from("boarding_house_photos")
    .select("id, storage_bucket, storage_path")
    .eq("listing_id", listingId)
    .order("sort_order", { ascending: true });

  if (loadError) {
    console.error("prepareListingPhotoSync load failed", loadError);
    return { error: GENERIC_SAVE_ERROR };
  }

  const existingRows = (currentPhotos ?? []) as ExistingPhotoRow[];
  const currentById = new Map(existingRows.map((photo) => [photo.id, photo]));
  const keptIds = new Set(
    manifest.flatMap((entry) => (entry.t === "e" && currentById.has(entry.id) ? [entry.id] : [])),
  );
  const removedPhotos = existingRows.filter((photo) => !keptIds.has(photo.id));

  const plannedUploads: PlannedPhotoUpload[] = validatedPhotos.map((photo) => ({
    path: `${listingId}/${randomUUID()}.${NORMALIZED_PHOTO_EXT}`,
    photo,
  }));

  let thumbnailPath: string | null = null;
  if (manifest.length > 0) {
    const firstEntry = manifest[0];
    if (firstEntry.t === "e") {
      thumbnailPath = currentById.get(firstEntry.id)?.storage_path ?? null;
    } else {
      thumbnailPath = plannedUploads[0]?.path ?? null;
    }
  }

  return {
    added: validatedPhotos.length,
    removed: removedPhotos.length,
    thumbnailPath,
    plannedUploads,
    manifest,
    currentById,
    removedPhotos,
  };
}

// Phase 1: validate manifest & files, inspect/normalize new photos via Sharp,
// and upload new objects to Storage without mutating existing DB photo rows or
// deleting approved Storage objects. Returns any partial uploadedPaths on
// failure so the caller can remove them strictly AFTER confirming draft cleanup.
async function prepareListingPhotoSync(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  listingId: string,
  formData: FormData,
): Promise<PreparedListingPhotoSync | { error: string; uploadedPaths?: string[] }> {
  const planned = await planListingPhotoSync(serviceClient, listingId, formData);
  if ("error" in planned) return planned;

  const uploadedPaths: string[] = [];
  for (const item of planned.plannedUploads) {
    const { error: uploadError } = await serviceClient.storage
      .from(PHOTO_BUCKET)
      .upload(item.path, item.photo.bytes, { contentType: item.photo.contentType, upsert: false });
    if (uploadError) {
      console.error("prepareListingPhotoSync upload failed", uploadError);
      return {
        error: "Could not upload your photos. Please try again.",
        uploadedPaths,
      };
    }
    uploadedPaths.push(item.path);
  }

  return {
    added: planned.added,
    removed: planned.removed,
    thumbnailPath: planned.thumbnailPath,
    uploadedPaths,
    manifest: planned.manifest,
    currentById: planned.currentById,
    removedPhotos: planned.removedPhotos,
  };
}

function buildAtomicPhotosPayload(
  listingName: string,
  plan: PreparedListingPhotoSync,
) {
  const deleteIds = plan.removedPhotos.map((photo) => photo.id);
  const updates: Array<{ id: string; sort_order: number }> = [];
  const inserts: Array<{
    storage_bucket: string;
    storage_path: string;
    public_url: string;
    alt_text: string;
    sort_order: number;
  }> = [];

  let newPointer = 0;
  for (let index = 0; index < plan.manifest.length; index += 1) {
    const entry = plan.manifest[index];
    if (entry.t === "e") {
      if (!plan.currentById.has(entry.id)) continue;
      updates.push({ id: entry.id, sort_order: index });
    } else {
      const path = plan.uploadedPaths[newPointer];
      newPointer += 1;
      if (!path) continue;
      inserts.push({
        storage_bucket: PHOTO_BUCKET,
        storage_path: path,
        public_url: path,
        alt_text: `${listingName} photo ${index + 1}`,
        sort_order: index,
      });
    }
  }

  return {
    delete_ids: deleteIds,
    updates,
    inserts,
  };
}

// Phase 2: commit boarding_house_photos deletes/updates/inserts and remove
// old deleted gallery objects from Storage after listing & offering updates succeed.
// Leaves new upload cleanup to the caller so Storage objects are removed only
// after DB rollback/draft deletion is confirmed.
async function commitListingPhotoSync(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  listingId: string,
  listingName: string,
  plan: PreparedListingPhotoSync,
): Promise<{ committed: true } | { error: string }> {
  if (plan.removedPhotos.length > 0) {
    const removedIds = plan.removedPhotos.map((photo) => photo.id);
    const { error: deleteRowError } = await serviceClient
      .from("boarding_house_photos")
      .delete()
      .in("id", removedIds);
    if (deleteRowError) {
      console.error("commitListingPhotoSync delete rows failed", deleteRowError);
      return { error: GENERIC_SAVE_ERROR };
    }
  }

  let newPointer = 0;
  const inserts: Array<Record<string, unknown>> = [];

  for (let index = 0; index < plan.manifest.length; index += 1) {
    const entry = plan.manifest[index];
    if (entry.t === "e") {
      const existing = plan.currentById.get(entry.id);
      if (!existing) continue;
      const { error: reorderError } = await serviceClient
        .from("boarding_house_photos")
        .update({ sort_order: index })
        .eq("id", entry.id);
      if (reorderError) {
        console.error("commitListingPhotoSync reorder failed", reorderError);
        return { error: GENERIC_SAVE_ERROR };
      }
    } else {
      const path = plan.uploadedPaths[newPointer];
      newPointer += 1;
      inserts.push({
        listing_id: listingId,
        storage_bucket: PHOTO_BUCKET,
        storage_path: path,
        public_url: path,
        alt_text: `${listingName} photo ${index + 1}`,
        sort_order: index,
      });
    }
  }

  if (inserts.length > 0) {
    const { error: insertError } = await serviceClient
      .from("boarding_house_photos")
      .insert(inserts);
    if (insertError) {
      console.error("commitListingPhotoSync insert failed", insertError);
      return { error: GENERIC_SAVE_ERROR };
    }
  }

  if (plan.removedPhotos.length > 0) {
    const removedPaths = plan.removedPhotos.map((photo) => photo.storage_path);
    const { error: deleteObjectError } = await serviceClient.storage
      .from(PHOTO_BUCKET)
      .remove(removedPaths);
    if (deleteObjectError) {
      console.error("commitListingPhotoSync delete objects failed", deleteObjectError);
    }
  }

  return { committed: true };
}

function parsePhotoManifest(value: FormDataEntryValue | null): PhotoManifestEntry[] | null {
  if (typeof value !== "string" || value.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const entries: PhotoManifestEntry[] = [];
  for (const item of parsed) {
    if (item && typeof item === "object" && "t" in item) {
      const tag = (item as { t: unknown }).t;
      if (tag === "e" && typeof (item as { id?: unknown }).id === "string") {
        entries.push({ t: "e", id: (item as { id: string }).id });
      } else if (tag === "n") {
        entries.push({ t: "n" });
      } else {
        return null;
      }
    } else {
      return null;
    }
  }
  return entries;
}

function parseOfferings(value: FormDataEntryValue | null): unknown[] {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function deriveListingAggregates(offerings: OwnerOfferingInput[]) {
  const prices = offerings.map((offering) => offering.monthlyPrice);
  return {
    priceMin: Math.min(...prices),
    priceMax: Math.max(...prices),
    availableSlots: offerings.reduce((sum, offering) => sum + offering.availableSlots, 0),
    roomTypes: Array.from(new Set(offerings.map((offering) => offering.roomType))),
    hasAircon: offerings.some((offering) => offering.hasAircon),
    privateBathroom: offerings.some((offering) => offering.privateBathroom),
  };
}

const OFFERING_IMAGE_FOLDER = "rooms";

async function planOfferingRowsWithImages(
  listingId: string,
  offerings: OwnerOfferingInput[],
  occupancyPolicy: string,
  formData: FormData,
  allowedExistingImagePaths: ReadonlySet<string>,
): Promise<
  { rows: Array<Record<string, unknown>>; plannedUploads: PlannedPhotoUpload[] } | { error: string }
> {
  const newFiles = formData
    .getAll("offeringImages")
    .filter((value): value is File => value instanceof File && value.size > 0);

  const expectedNew = offerings.filter((offering) => offering.image.t === "new").length;
  if (expectedNew !== newFiles.length) {
    return { error: "The room photos did not upload correctly. Please try again." };
  }

  for (const offering of offerings) {
    if (offering.image.t === "keep") {
      if (
        offering.imagePath &&
        !isValidKeptOfferingImagePath(
          listingId,
          offering.imagePath,
          allowedExistingImagePaths,
        )
      ) {
        return { error: GENERIC_SAVE_ERROR };
      }
    }
  }

  const validatedPhotos: ValidatedPhoto[] = [];
  for (const file of newFiles) {
    const inspected = await inspectOwnerPhoto(file);
    if ("error" in inspected) return { error: inspected.error };
    validatedPhotos.push(inspected);
  }

  const plannedUploads: PlannedPhotoUpload[] = [];
  const rows: Array<Record<string, unknown>> = [];
  let filePointer = 0;

  for (const offering of offerings) {
    let imagePath: string | null = null;

    if (offering.image.t === "keep") {
      const kept = offering.imagePath;
      if (kept) {
        if (
          !isValidKeptOfferingImagePath(listingId, kept, allowedExistingImagePaths)
        ) {
          return { error: GENERIC_SAVE_ERROR };
        }
        imagePath = kept;
      }
    } else if (offering.image.t === "new") {
      const photo = validatedPhotos[filePointer];
      filePointer += 1;
      const path = `${listingId}/${OFFERING_IMAGE_FOLDER}/${randomUUID()}.${NORMALIZED_PHOTO_EXT}`;
      plannedUploads.push({ path, photo });
      imagePath = path;
    }

    rows.push({
      listing_id: listingId,
      room_type: offering.roomType,
      label: offering.label,
      monthly_price: offering.monthlyPrice,
      available_slots: offering.availableSlots,
      occupancy_policy: occupancyPolicy,
      capacity: offering.capacity,
      size_sqm: offering.sizeSqm,
      has_aircon: offering.hasAircon,
      private_bathroom: offering.privateBathroom,
      image_path: imagePath,
    });
  }

  return { rows, plannedUploads };
}

// Build the offering rows for a listing, resolving each row's optional room image:
// "keep" reuses an existing path strictly validated against both the DB set and
// `<listingId>/rooms/<hex>.webp`, "new" inspects/normalizes via Sharp to WebP,
// and "none" clears it. Returns any partial uploadedPaths on failure so the
// caller can remove them strictly AFTER confirming draft cleanup.
async function buildOfferingRowsWithImages(
  serviceClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  listingId: string,
  offerings: OwnerOfferingInput[],
  occupancyPolicy: string,
  formData: FormData,
  allowedExistingImagePaths: ReadonlySet<string>,
): Promise<
  | { rows: Array<Record<string, unknown>>; uploadedPaths: string[] }
  | { error: string; uploadedPaths?: string[] }
> {
  const planned = await planOfferingRowsWithImages(
    listingId,
    offerings,
    occupancyPolicy,
    formData,
    allowedExistingImagePaths,
  );
  if ("error" in planned) return planned;

  const uploadedPaths: string[] = [];
  for (const item of planned.plannedUploads) {
    const { error: uploadError } = await serviceClient.storage
      .from(PHOTO_BUCKET)
      .upload(item.path, item.photo.bytes, {
        contentType: item.photo.contentType,
        upsert: false,
      });
    if (uploadError) {
      console.error("buildOfferingRowsWithImages upload failed", uploadError);
      return {
        error: "Could not upload your room photos. Please try again.",
        uploadedPaths,
      };
    }
    uploadedPaths.push(item.path);
  }

  return { rows: planned.rows, uploadedPaths };
}

function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please complete the listing details correctly.";
}

function readFile(value: FormDataEntryValue | null): File | null {
  if (!(value instanceof File) || value.size === 0) return null;
  return value;
}
