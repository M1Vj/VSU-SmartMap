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
  overridePayload: unknown,
  client: SupabaseAdminClient,
) {
  const originalPayload =
    suggestion.payload && typeof suggestion.payload === "object"
      ? suggestion.payload
      : {};
  const overrideObj =
    overridePayload && typeof overridePayload === "object"
      ? (overridePayload as Record<string, unknown>)
      : {};

  const payloadRoomId =
    (typeof originalPayload.roomId === "string" && originalPayload.roomId.trim()) ||
    (typeof overrideObj.roomId === "string" && overrideObj.roomId.trim()) ||
    null;

  const primaryId = payloadRoomId ?? suggestion.targetId;
  if (!primaryId) {
    return { roomId: null, currentRoom: null };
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

  return { roomId: resolvedId, currentRoom };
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
  return message ?? GENERIC_ERROR;
}

export async function approveSuggestion(id: string, overridePayload?: unknown) {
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

  const payloadToUse = overridePayload ?? suggestion.payload;
  let facilityPayload: Record<string, unknown> | null = null;
  let roomPayload: Record<string, unknown> | null = null;
  let targetRoomId: string | null = null;
  let oldImageUrlToDelete: string | null = null;

  switch (suggestion.type) {
    case "ADD_FACILITY": {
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
      const roomInput =
        payloadToUse &&
        typeof payloadToUse === "object" &&
        !("facilityId" in payloadToUse) &&
        suggestion.targetId
          ? { ...(payloadToUse as Record<string, unknown>), facilityId: suggestion.targetId }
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

      const { roomId: resolvedRoomId, currentRoom } = await resolveEditRoomTarget(
        suggestion,
        overridePayload,
        client,
      );
      if (!resolvedRoomId) {
        return { error: "Missing target room for edit." };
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
      const { currentRoom } = await resolveEditRoomTarget(suggestion, undefined, client);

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
