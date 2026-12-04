"use server";

import { revalidatePath } from "next/cache";
import { baseFacilitySchema, unifiedFacilitySchema } from "@/lib/validation/facility";
import { z } from "zod";
import { roomSchema } from "@/lib/validation/room";
import { getSuggestionById } from "@/lib/supabase/queries/suggestions";
import type { FacilityCategory, FacilityInsert, FacilityUpdate } from "@/lib/types/facility";
import { SUGGESTION_TYPES, type SuggestionType } from "@/lib/types/suggestion";
import { deleteImage } from "@/lib/supabase/storage";
import { getFacilityById } from "@/lib/supabase/queries/facilities";
import { getRoomById } from "@/lib/supabase/queries/rooms";
import { revalidateFacilitiesCache } from "@/lib/supabase/queries/facilities.server";
import { assertAdminAction } from "@/lib/auth/server";

const GENERIC_ERROR = "Unable to process suggestion. Please try again.";

const mapFacilityInsertPayload = (input: FacilityInsert, auditPayload: unknown) => ({
  code: input.code ?? null,
  name: input.name,
  slug: input.slug ?? input.name.toLowerCase().replace(/\s+/g, "-"),
  description: input.description ?? null,
  category: input.category as FacilityCategory,
  has_rooms: input.hasRooms,
  latitude: input.coordinates.lat,
  longitude: input.coordinates.lng,
  image_url: input.imageUrl ?? null,
  image_credit: input.imageCredit ?? null,
  website: input.website ?? null,
  facebook: input.facebook ?? null,
  phone: input.phone ?? null,
  audit_payload: auditPayload,
});

const mapFacilityUpdatePayload = (input: FacilityUpdate, auditPayload: unknown) => {
  const patch: Record<string, unknown> = {
    audit_payload: auditPayload,
  };
  if (input.code !== undefined) patch.code = input.code ?? null;
  if (input.name !== undefined) patch.name = input.name;
  if (input.slug !== undefined) patch.slug = input.slug;
  if (input.description !== undefined) patch.description = input.description ?? null;
  if (input.category !== undefined) patch.category = input.category as FacilityCategory;
  if (input.hasRooms !== undefined) patch.has_rooms = input.hasRooms;
  if (input.coordinates) {
    patch.latitude = input.coordinates.lat;
    patch.longitude = input.coordinates.lng;
  }
  if (input.imageUrl !== undefined) patch.image_url = input.imageUrl ?? null;
  if (input.imageCredit !== undefined) patch.image_credit = input.imageCredit ?? null;
  if (input.website !== undefined) patch.website = input.website ?? null;
  if (input.facebook !== undefined) patch.facebook = input.facebook ?? null;
  if (input.phone !== undefined) patch.phone = input.phone ?? null;
  return patch;
};

const mapRoomInsertPayload = (
  input: z.infer<typeof roomSchema>,
  auditPayload: unknown,
) => ({
  facility_id: input.facilityId,
  room_code: input.roomCode,
  name: input.name || null,
  description: input.description || null,
  floor: input.floor ?? null,
  image_url: input.imageUrl || null,
  image_credit: input.imageCredit || null,
  audit_payload: auditPayload,
});

const mapRoomUpdatePayload = (
  input: Partial<z.infer<typeof roomSchema>>,
  auditPayload: unknown,
) => {
  const patch: Record<string, unknown> = {
    audit_payload: auditPayload,
  };
  // Never allow EDIT_ROOM payloads to reassign a room's parent facility_id.
  if (input.roomCode !== undefined) patch.room_code = input.roomCode;
  if (input.name !== undefined) patch.name = input.name || null;
  if (input.description !== undefined) patch.description = input.description || null;
  if (input.floor !== undefined) patch.floor = input.floor;
  if (input.imageUrl !== undefined) patch.image_url = input.imageUrl || null;
  if (input.imageCredit !== undefined) patch.image_credit = input.imageCredit || null;
  return patch;
};

type SupabaseAdminClient = Exclude<
  Awaited<ReturnType<typeof assertAdminAction>>,
  { error: string }
>["serviceClient"];

async function resolveEditRoomTarget(
  suggestion: { targetId: string | null; payload: Record<string, unknown> },
  client: SupabaseAdminClient,
) {
  const originalPayload =
    suggestion.payload && typeof suggestion.payload === "object"
      ? suggestion.payload
      : {};

  const payloadRoomId =
    typeof originalPayload.roomId === "string" && originalPayload.roomId.trim()
      ? originalPayload.roomId.trim()
      : null;

  const primaryId = payloadRoomId ?? suggestion.targetId;
  if (!primaryId) {
    return { roomId: null, currentRoom: null, payloadRoomId };
  }

  let { data: currentRoom } = await getRoomById({ id: primaryId, client });
  let resolvedId = primaryId;

  if (!currentRoom && payloadRoomId && suggestion.targetId && suggestion.targetId !== payloadRoomId) {
    const fallback = await getRoomById({ id: suggestion.targetId, client });
    if (fallback.data) {
      currentRoom = fallback.data;
      resolvedId = suggestion.targetId;
    }
  }

  return { roomId: resolvedId, currentRoom, payloadRoomId };
}

export type SuggestionReviewBinding = {
  expectedSuggestionType: SuggestionType;
  expectedSuggestionRevision: string;
  expectedParentFacilityId?: string | null;
  expectedRoomId?: string | null;
  expectedTargetUpdatedAt?: string | null;
};

const FORBIDDEN_PAYLOAD_BINDING_KEYS = [
  "expectedTargetId",
  "expectedRoomId",
  "expectedParentFacilityId",
  "expectedSuggestionRevision",
  "expectedTargetUpdatedAt",
  "expectedSuggestionType",
] as const;

const STALE_REVIEW_ERROR =
  "This suggestion or its target changed while your review was open. Reload the suggestions queue to review the latest version before approving.";
const MISSING_REVIEW_BINDING_ERROR =
  "Missing review binding details. Reload the suggestions queue to review the latest version before approving.";
const SEPARATE_BINDING_ERROR =
  "Review binding fields must be supplied separately from the editable payload. Reload the suggestions queue and try again.";

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readValidTimestamp(value: unknown): string | null {
  const trimmed = readNonEmptyString(value);
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return null;
  return trimmed;
}

function hasSmuggledReviewBindingKey(overridePayload: unknown): boolean {
  if (
    !overridePayload ||
    typeof overridePayload !== "object" ||
    Array.isArray(overridePayload)
  ) {
    return false;
  }
  const record = overridePayload as Record<string, unknown>;
  return FORBIDDEN_PAYLOAD_BINDING_KEYS.some(
    (key) => Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined,
  );
}

function validateReviewBindingEnvelope(
  reviewBinding: unknown,
):
  | {
      ok: true;
      expectedSuggestionType: SuggestionType;
      expectedSuggestionRevision: string;
      expectedParentFacilityId: string | null;
      expectedRoomId: string | null;
      expectedTargetUpdatedAt: string | null;
    }
  | { ok: false; error: string } {
  if (
    !reviewBinding ||
    typeof reviewBinding !== "object" ||
    Array.isArray(reviewBinding)
  ) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  const raw = reviewBinding as Record<string, unknown>;
  const expectedSuggestionType = readNonEmptyString(raw.expectedSuggestionType);
  if (
    !expectedSuggestionType ||
    !(SUGGESTION_TYPES as readonly string[]).includes(expectedSuggestionType)
  ) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  const expectedSuggestionRevision = readValidTimestamp(raw.expectedSuggestionRevision);
  if (!expectedSuggestionRevision) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  const expectedParentFacilityId = readNonEmptyString(raw.expectedParentFacilityId);
  if (
    raw.expectedParentFacilityId !== undefined &&
    raw.expectedParentFacilityId !== null &&
    !expectedParentFacilityId
  ) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  const expectedRoomId = readNonEmptyString(raw.expectedRoomId);
  if (
    raw.expectedRoomId !== undefined &&
    raw.expectedRoomId !== null &&
    !expectedRoomId
  ) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  const expectedTargetUpdatedAt = readValidTimestamp(raw.expectedTargetUpdatedAt);
  if (
    raw.expectedTargetUpdatedAt !== undefined &&
    raw.expectedTargetUpdatedAt !== null &&
    !expectedTargetUpdatedAt
  ) {
    return { ok: false, error: MISSING_REVIEW_BINDING_ERROR };
  }

  return {
    ok: true,
    expectedSuggestionType: expectedSuggestionType as SuggestionType,
    expectedSuggestionRevision,
    expectedParentFacilityId,
    expectedRoomId,
    expectedTargetUpdatedAt,
  };
}

async function claimPendingSuggestion(
  client: SupabaseAdminClient,
  id: string,
  status: "APPROVED" | "REJECTED",
  reviewerId: string,
  adminNote?: string | null,
) {
  const patch: Record<string, unknown> = {
    status,
    reviewed_by: reviewerId,
    reviewed_at: new Date().toISOString(),
  };
  if (adminNote !== undefined) {
    patch.admin_note = adminNote;
  }

  const { data, error } = await client
    .from("suggestions")
    .update(patch)
    .eq("id", id)
    .eq("status", "PENDING")
    .select("id")
    .maybeSingle();

  if (error) {
    return { ok: false as const, error: error.message ?? GENERIC_ERROR };
  }
  if (!data) {
    return { ok: false as const, error: "Suggestion already processed." };
  }
  return { ok: true as const };
}

function mapAtomicApprovalError(error?: { code?: string | null; message?: string | null } | null): string {
  const message = error?.message ?? "";
  if (message.includes("suggestion_already_processed")) {
    return "Suggestion already processed. Reload the suggestions queue to see its latest status.";
  }
  if (
    error?.code === "PT409" ||
    error?.code === "40001" ||
    message.includes("suggestion_stale_review") ||
    message.includes("target_modified_since_review") ||
    message.includes("target_facility_mismatch") ||
    message.includes("target_room_mismatch") ||
    message.includes("target_binding_mismatch")
  ) {
    return STALE_REVIEW_ERROR;
  }
  if (message.includes("missing_review_binding")) {
    return MISSING_REVIEW_BINDING_ERROR;
  }
  return message || GENERIC_ERROR;
}

export async function approveSuggestion(
  id: string,
  overridePayload: unknown,
  reviewBinding: SuggestionReviewBinding,
) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;

  if (hasSmuggledReviewBindingKey(overridePayload)) {
    return { error: SEPARATE_BINDING_ERROR };
  }

  const binding = validateReviewBindingEnvelope(reviewBinding);
  if (!binding.ok) {
    return { error: binding.error };
  }
  const {
    expectedSuggestionType,
    expectedSuggestionRevision,
    expectedParentFacilityId,
    expectedRoomId,
    expectedTargetUpdatedAt,
  } = binding;

  const { data: suggestion, error } = await getSuggestionById(id, client);

  if (error || !suggestion) {
    return { error: error?.message ?? GENERIC_ERROR };
  }

  if (suggestion.status !== "PENDING") {
    return {
      error: "Suggestion already processed. Reload the suggestions queue to see its latest status.",
    };
  }

  const currentSuggestionRevision = suggestion.updatedAt || suggestion.createdAt;
  if (
    suggestion.type !== expectedSuggestionType ||
    currentSuggestionRevision !== expectedSuggestionRevision
  ) {
    return { error: STALE_REVIEW_ERROR };
  }

  const originalPayloadObj =
    suggestion.payload && typeof suggestion.payload === "object" && !Array.isArray(suggestion.payload)
      ? (suggestion.payload as Record<string, unknown>)
      : {};
  const overrideObj =
    overridePayload && typeof overridePayload === "object" && !Array.isArray(overridePayload)
      ? (overridePayload as Record<string, unknown>)
      : {};

  const payloadToUse = overridePayload ?? suggestion.payload;
  let facilityPayload: Record<string, unknown> | null = null;
  let roomPayload: Record<string, unknown> | null = null;
  let targetRoomId: string | null = null;
  let oldImageUrlToDelete: string | null = null;

  switch (suggestion.type) {
    case "ADD_FACILITY": {
      if (
        expectedParentFacilityId !== null ||
        expectedRoomId !== null ||
        expectedTargetUpdatedAt !== null
      ) {
        return { error: STALE_REVIEW_ERROR };
      }
      const parsed = unifiedFacilitySchema.safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Suggestion payload is invalid." };
      }
      facilityPayload = mapFacilityInsertPayload(parsed.data, parsed.data);
      break;
    }

    case "EDIT_FACILITY": {
      if (!suggestion.targetId) {
        return { error: "Missing target facility for edit." };
      }
      if (expectedRoomId !== null) {
        return { error: STALE_REVIEW_ERROR };
      }
      if (!expectedParentFacilityId || !expectedTargetUpdatedAt) {
        return { error: MISSING_REVIEW_BINDING_ERROR };
      }
      if (expectedParentFacilityId !== suggestion.targetId) {
        return { error: STALE_REVIEW_ERROR };
      }

      const partialSchema = baseFacilitySchema
        .extend({ hasRooms: z.boolean().optional() })
        .partial();
      const parsed = partialSchema.safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Suggestion payload is invalid." };
      }

      const { data: currentFacility } = await getFacilityById({
        id: suggestion.targetId,
        client,
      });
      if (currentFacility) {
        const currentFacilityRevision =
          currentFacility.updatedAt || currentFacility.createdAt;
        if (currentFacilityRevision !== expectedTargetUpdatedAt) {
          return { error: STALE_REVIEW_ERROR };
        }
      }

      const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
      const isReplacing =
        typeof parsed.data.imageUrl === "string" && Boolean(parsed.data.imageUrl);
      if (
        (isClearing || isReplacing) &&
        currentFacility?.imageUrl &&
        (isClearing || currentFacility.imageUrl !== parsed.data.imageUrl)
      ) {
        oldImageUrlToDelete = currentFacility.imageUrl;
      }

      facilityPayload = mapFacilityUpdatePayload(parsed.data, parsed.data);
      break;
    }

    case "ADD_ROOM": {
      if (expectedRoomId !== null) {
        return { error: STALE_REVIEW_ERROR };
      }
      const originalFacilityId = readNonEmptyString(originalPayloadObj.facilityId);
      const canonicalFacilityId = suggestion.targetId ?? originalFacilityId;
      if (!canonicalFacilityId) {
        return { error: "Missing target facility for room." };
      }
      if (!expectedParentFacilityId || !expectedTargetUpdatedAt) {
        return { error: MISSING_REVIEW_BINDING_ERROR };
      }
      if (expectedParentFacilityId !== canonicalFacilityId) {
        return { error: STALE_REVIEW_ERROR };
      }
      const overrideFacilityId = readNonEmptyString(overrideObj.facilityId);
      if (overrideFacilityId !== null && overrideFacilityId !== canonicalFacilityId) {
        return { error: STALE_REVIEW_ERROR };
      }

      const { data: parentFacility } = await getFacilityById({
        id: canonicalFacilityId,
        client,
      });
      if (!parentFacility) {
        return {
          error:
            "The parent facility could not be loaded. Reload the suggestions queue to verify the target before approving.",
        };
      }
      const parentFacilityRevision =
        parentFacility.updatedAt || parentFacility.createdAt;
      if (!parentFacilityRevision || parentFacilityRevision !== expectedTargetUpdatedAt) {
        return { error: STALE_REVIEW_ERROR };
      }

      const roomInput =
        payloadToUse && typeof payloadToUse === "object" && !Array.isArray(payloadToUse)
          ? { ...(payloadToUse as Record<string, unknown>), facilityId: canonicalFacilityId }
          : payloadToUse;

      const parsed = roomSchema.safeParse(roomInput);
      if (!parsed.success) {
        return { error: "Room payload is invalid." };
      }

      roomPayload = mapRoomInsertPayload(parsed.data, parsed.data);
      break;
    }

    case "EDIT_ROOM": {
      const parsed = roomSchema.partial().safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Room payload is invalid." };
      }

      if (!expectedRoomId || !expectedParentFacilityId || !expectedTargetUpdatedAt) {
        return { error: MISSING_REVIEW_BINDING_ERROR };
      }

      const {
        roomId: resolvedRoomId,
        currentRoom,
        payloadRoomId: originalPayloadRoomId,
      } = await resolveEditRoomTarget(suggestion, client);
      if (!resolvedRoomId) {
        return { error: "Missing target room for edit." };
      }

      if (expectedRoomId !== resolvedRoomId) {
        return { error: STALE_REVIEW_ERROR };
      }
      const overrideRoomId = readNonEmptyString(overrideObj.roomId);
      if (overrideRoomId !== null && overrideRoomId !== resolvedRoomId) {
        return { error: STALE_REVIEW_ERROR };
      }

      const originalFacilityId = readNonEmptyString(originalPayloadObj.facilityId);
      const canonicalFacilityId =
        currentRoom?.facility_id ??
        originalFacilityId ??
        (originalPayloadRoomId ? suggestion.targetId : null);

      if (
        canonicalFacilityId !== null &&
        expectedParentFacilityId !== canonicalFacilityId
      ) {
        return { error: STALE_REVIEW_ERROR };
      }
      if (
        parsed.data.facilityId !== undefined &&
        canonicalFacilityId !== null &&
        parsed.data.facilityId !== canonicalFacilityId
      ) {
        return { error: STALE_REVIEW_ERROR };
      }
      if (currentRoom) {
        const currentRoomRevision = currentRoom.updated_at || currentRoom.created_at;
        if (currentRoomRevision !== expectedTargetUpdatedAt) {
          return { error: STALE_REVIEW_ERROR };
        }
      }

      const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
      const isReplacing =
        typeof parsed.data.imageUrl === "string" && Boolean(parsed.data.imageUrl);
      if (
        (isClearing || isReplacing) &&
        currentRoom &&
        "image_url" in currentRoom &&
        currentRoom.image_url &&
        (isClearing || currentRoom.image_url !== parsed.data.imageUrl)
      ) {
        oldImageUrlToDelete = currentRoom.image_url;
      }

      targetRoomId = resolvedRoomId;
      roomPayload = mapRoomUpdatePayload(parsed.data, {
        ...parsed.data,
        roomId: resolvedRoomId,
      });
      break;
    }

    default:
      return { error: "Unsupported suggestion type." };
  }

  const { error: rpcError } = await client.rpc("approve_map_suggestion_atomic", {
    p_suggestion_id: id,
    p_reviewer_id: admin.user.id,
    p_facility_payload: facilityPayload,
    p_room_payload: roomPayload,
    p_target_room_id: targetRoomId,
    p_expected_suggestion_type: expectedSuggestionType,
    p_expected_suggestion_revision: expectedSuggestionRevision,
    p_expected_parent_facility_id: expectedParentFacilityId,
    p_expected_target_updated_at: expectedTargetUpdatedAt,
  });

  if (rpcError) {
    return { error: mapAtomicApprovalError(rpcError) };
  }

  // Defer image deletion strictly until after the atomic Postgres transaction commits.
  if (oldImageUrlToDelete) {
    await deleteImage(oldImageUrlToDelete, true);
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/suggestions");
  revalidatePath(`/admin/suggestions/${id}`);
  revalidatePath("/admin/facilities");
  revalidatePath("/directory");
  revalidatePath("/");

  return { data: true };
}

export async function rejectSuggestion(id: string, reason?: string) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;

  const { data: suggestion, error } = await getSuggestionById(id, client);

  if (error || !suggestion) {
    return { error: error?.message ?? GENERIC_ERROR };
  }

  if (suggestion.status !== "PENDING") {
    return { error: "Suggestion already processed." };
  }

  const claim = await claimPendingSuggestion(
    client,
    id,
    "REJECTED",
    admin.user.id,
    reason ?? null,
  );
  if (!claim.ok) {
    return { error: claim.error };
  }

  const payload =
    suggestion.payload && typeof suggestion.payload === "object"
      ? suggestion.payload
      : {};
  const suggestedImageUrl =
    typeof payload.imageUrl === "string" && payload.imageUrl.trim()
      ? payload.imageUrl
      : null;

  if (suggestedImageUrl) {
    if (suggestion.type === "ADD_FACILITY" || suggestion.type === "ADD_ROOM") {
      await deleteImage(suggestedImageUrl, true);
    } else if (suggestion.type === "EDIT_FACILITY" && suggestion.targetId) {
      const { data: currentFacility } = await getFacilityById({
        id: suggestion.targetId,
        client,
      });

      if (currentFacility && currentFacility.imageUrl !== suggestedImageUrl) {
        await deleteImage(suggestedImageUrl, true);
      }
    } else if (suggestion.type === "EDIT_ROOM") {
      const { currentRoom } = await resolveEditRoomTarget(suggestion, client);

      if (
        currentRoom &&
        "image_url" in currentRoom &&
        currentRoom.image_url !== suggestedImageUrl
      ) {
        await deleteImage(suggestedImageUrl, true);
      }
    }
  }

  revalidatePath("/admin/suggestions");
  revalidatePath(`/admin/suggestions/${id}`);

  return { data: true };
}

export async function bulkRejectSuggestions(ids: string[], reason?: string) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const results = await Promise.allSettled(
    ids.map((id) => rejectSuggestion(id, reason))
  );

  const failed = results.filter(
    (r) => r.status === "rejected" || (r.status === "fulfilled" && r.value.error)
  ).length;

  revalidatePath("/admin/suggestions");

  if (failed > 0) {
    return { data: { processed: ids.length - failed, failed } };
  }

  return { data: { processed: ids.length, failed: 0 } };
}
