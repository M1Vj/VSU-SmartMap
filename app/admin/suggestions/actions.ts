"use server";

import { revalidatePath } from "next/cache";
import { baseFacilitySchema, unifiedFacilitySchema } from "@/lib/validation/facility";
import { z } from "zod";
import { roomSchema } from "@/lib/validation/room";
import { getSuggestionById } from "@/lib/supabase/queries/suggestions";
import type { FacilityCategory, FacilityInsert, FacilityUpdate } from "@/lib/types/facility";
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
  if (input.facilityId !== undefined) patch.facility_id = input.facilityId;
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

export type ExpectedSuggestionTarget = {
  expectedTargetId?: string | null;
  expectedRoomId?: string | null;
};

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveExpectedTargetBinding(
  overridePayload: unknown,
  expectedTarget?: ExpectedSuggestionTarget,
):
  | { ok: true; expectedTargetId: string | null; expectedRoomId: string | null }
  | { ok: false; error: string } {
  const overrideObj =
    overridePayload && typeof overridePayload === "object" && !Array.isArray(overridePayload)
      ? (overridePayload as Record<string, unknown>)
      : {};

  const argTargetId = readNonEmptyString(expectedTarget?.expectedTargetId);
  const payloadTargetId = readNonEmptyString(overrideObj.expectedTargetId);
  if (
    expectedTarget?.expectedTargetId !== undefined &&
    expectedTarget?.expectedTargetId !== null &&
    !argTargetId
  ) {
    return { ok: false, error: "Invalid target binding." };
  }
  if (
    overrideObj.expectedTargetId !== undefined &&
    overrideObj.expectedTargetId !== null &&
    !payloadTargetId
  ) {
    return { ok: false, error: "Invalid target binding." };
  }
  if (argTargetId && payloadTargetId && argTargetId !== payloadTargetId) {
    return {
      ok: false,
      error: "Target does not match this suggestion. Please reload and review again.",
    };
  }

  const argRoomId = readNonEmptyString(expectedTarget?.expectedRoomId);
  const payloadRoomId = readNonEmptyString(overrideObj.expectedRoomId);
  if (
    expectedTarget?.expectedRoomId !== undefined &&
    expectedTarget?.expectedRoomId !== null &&
    !argRoomId
  ) {
    return { ok: false, error: "Invalid room target binding." };
  }
  if (
    overrideObj.expectedRoomId !== undefined &&
    overrideObj.expectedRoomId !== null &&
    !payloadRoomId
  ) {
    return { ok: false, error: "Invalid room target binding." };
  }
  if (argRoomId && payloadRoomId && argRoomId !== payloadRoomId) {
    return {
      ok: false,
      error: "Target room does not match this suggestion. Please reload and review again.",
    };
  }

  return {
    ok: true,
    expectedTargetId: argTargetId ?? payloadTargetId,
    expectedRoomId: argRoomId ?? payloadRoomId,
  };
}

async function claimPendingSuggestion(
  client: SupabaseAdminClient,
  id: string,
  status: "APPROVED" | "REJECTED",
  adminNote?: string | null,
) {
  const patch: Record<string, unknown> = { status };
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

function mapAtomicApprovalError(message?: string | null): string {
  if (message?.includes("suggestion_already_processed")) {
    return "Suggestion already processed.";
  }
  if (message?.includes("target_facility_mismatch")) {
    return "Target facility does not match this suggestion. Please reload and review again.";
  }
  return message ?? GENERIC_ERROR;
}

export async function approveSuggestion(
  id: string,
  overridePayload?: unknown,
  expectedTarget?: ExpectedSuggestionTarget,
) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;

  const binding = resolveExpectedTargetBinding(overridePayload, expectedTarget);
  if (!binding.ok) {
    return { error: binding.error };
  }
  const { expectedTargetId, expectedRoomId } = binding;

  const { data: suggestion, error } = await getSuggestionById(id, client);

  if (error || !suggestion) {
    return { error: error?.message ?? GENERIC_ERROR };
  }

  if (suggestion.status !== "PENDING") {
    return { error: "Suggestion already processed." };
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
      if (expectedTargetId !== null || expectedRoomId !== null) {
        return {
          error: "Target does not match this suggestion. Please reload and review again.",
        };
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
        return { error: "Unexpected room target for facility edit." };
      }
      if (expectedTargetId !== null && expectedTargetId !== suggestion.targetId) {
        return {
          error: "Target facility does not match this suggestion. Please reload and review again.",
        };
      }

      const partialSchema = baseFacilitySchema
        .extend({ hasRooms: z.boolean().optional() })
        .partial();
      const parsed = partialSchema.safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Suggestion payload is invalid." };
      }

      const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
      const isReplacing =
        typeof parsed.data.imageUrl === "string" && Boolean(parsed.data.imageUrl);
      if (isClearing || isReplacing) {
        const { data: currentFacility } = await getFacilityById({
          id: suggestion.targetId,
          client,
        });
        if (
          currentFacility?.imageUrl &&
          (isClearing || currentFacility.imageUrl !== parsed.data.imageUrl)
        ) {
          oldImageUrlToDelete = currentFacility.imageUrl;
        }
      }

      facilityPayload = mapFacilityUpdatePayload(parsed.data, parsed.data);
      break;
    }

    case "ADD_ROOM": {
      if (expectedRoomId !== null) {
        return { error: "Unexpected room target for room addition." };
      }
      const originalFacilityId = readNonEmptyString(originalPayloadObj.facilityId);
      const canonicalFacilityId = suggestion.targetId ?? originalFacilityId;
      if (!canonicalFacilityId) {
        return { error: "Missing target facility for room." };
      }
      if (expectedTargetId !== null && expectedTargetId !== canonicalFacilityId) {
        return {
          error: "Target facility does not match this suggestion. Please reload and review again.",
        };
      }
      const overrideFacilityId = readNonEmptyString(overrideObj.facilityId);
      if (overrideFacilityId !== null && overrideFacilityId !== canonicalFacilityId) {
        return {
          error: "Target facility does not match this suggestion. Please reload and review again.",
        };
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

      const {
        roomId: resolvedRoomId,
        currentRoom,
        payloadRoomId: originalPayloadRoomId,
      } = await resolveEditRoomTarget(suggestion, client);
      if (!resolvedRoomId) {
        return { error: "Missing target room for edit." };
      }

      if (expectedRoomId !== null && expectedRoomId !== resolvedRoomId) {
        return {
          error: "Target room does not match this suggestion. Please reload and review again.",
        };
      }
      const overrideRoomId = readNonEmptyString(overrideObj.roomId);
      if (overrideRoomId !== null && overrideRoomId !== resolvedRoomId) {
        return {
          error: "Target room does not match this suggestion. Please reload and review again.",
        };
      }

      const originalFacilityId = readNonEmptyString(originalPayloadObj.facilityId);
      const canonicalFacilityId =
        currentRoom?.facility_id ??
        originalFacilityId ??
        (originalPayloadRoomId ? suggestion.targetId : null);

      if (
        expectedTargetId !== null &&
        canonicalFacilityId !== null &&
        expectedTargetId !== canonicalFacilityId
      ) {
        return {
          error: "Target facility does not match this suggestion. Please reload and review again.",
        };
      }
      if (
        parsed.data.facilityId !== undefined &&
        canonicalFacilityId !== null &&
        parsed.data.facilityId !== canonicalFacilityId
      ) {
        return {
          error: "Target facility does not match this suggestion. Please reload and review again.",
        };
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
  });

  if (rpcError) {
    return { error: mapAtomicApprovalError(rpcError.message) };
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

  const claim = await claimPendingSuggestion(client, id, "REJECTED", reason ?? null);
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
