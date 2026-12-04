"use server";

import { revalidatePath } from "next/cache";
import { baseFacilitySchema, unifiedFacilitySchema } from "@/lib/validation/facility";
import { z } from "zod";
import { roomSchema } from "@/lib/validation/room";
import { createFacility, updateFacility } from "@/lib/supabase/queries/facilities";
import { createRoom, updateRoom } from "@/lib/supabase/queries/rooms";
import { getSuggestionById, updateSuggestion } from "@/lib/supabase/queries/suggestions";
import type { FacilityCategory, FacilityInsert, FacilityUpdate } from "@/lib/types/facility";
import { deleteImage } from "@/lib/supabase/storage";
import { getFacilityById } from "@/lib/supabase/queries/facilities";
import { getRoomById } from "@/lib/supabase/queries/rooms";
import { revalidateFacilitiesCache } from "@/lib/supabase/queries/facilities.server";
import { assertAdminAction } from "@/lib/auth/server";

const GENERIC_ERROR = "Unable to process suggestion. Please try again.";

const mapFacilityInsert = (input: FacilityInsert): FacilityInsert => ({
  code: input.code ?? undefined,
  name: input.name,
  description: input.description ?? undefined,
  category: input.category as FacilityCategory,
  hasRooms: input.hasRooms,
  coordinates: input.coordinates,
  imageUrl: input.imageUrl ?? undefined,
  imageCredit: input.imageCredit ?? undefined,
  website: input.website ?? undefined,
  facebook: input.facebook ?? undefined,
  phone: input.phone ?? undefined,
  slug: input.slug,
});

const mapFacilityUpdate = (input: FacilityUpdate): FacilityUpdate => {
  const update: FacilityUpdate = {};
  if (input.code !== undefined) update.code = input.code;
  if (input.name !== undefined) update.name = input.name;
  if (input.description !== undefined) update.description = input.description;
  if (input.category !== undefined) update.category = input.category as FacilityCategory;
  if (input.hasRooms !== undefined) update.hasRooms = input.hasRooms;
  if (input.coordinates) update.coordinates = input.coordinates;
  if (input.imageUrl !== undefined) update.imageUrl = input.imageUrl;
  if (input.imageCredit !== undefined) update.imageCredit = input.imageCredit;
  if (input.website !== undefined) update.website = input.website;
  if (input.facebook !== undefined) update.facebook = input.facebook;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.slug !== undefined) update.slug = input.slug;
  return update;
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

async function rollbackApprovedClaim(client: SupabaseAdminClient, id: string) {
  await client
    .from("suggestions")
    .update({ status: "PENDING" })
    .eq("id", id)
    .eq("status", "APPROVED");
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

  switch (suggestion.type) {
    case "ADD_FACILITY": {
      const parsed = unifiedFacilitySchema.safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Suggestion payload is invalid." };
      }

      const claim = await claimPendingSuggestion(client, id, "APPROVED");
      if (!claim.ok) {
        return { error: claim.error };
      }

      const payload = mapFacilityInsert(parsed.data);
      const { data, error: createError } = await createFacility(payload, client);
      if (createError || !data) {
        await rollbackApprovedClaim(client, id);
        return { error: createError?.message ?? GENERIC_ERROR };
      }

      await updateSuggestion(id, { status: "APPROVED", targetId: data.id, payload: parsed.data }, client);
      await revalidateFacilitiesCache();
      break;
    }

    case "EDIT_FACILITY": {
      if (!suggestion.targetId) {
        return { error: "Missing target facility for edit." };
      }

      const partialSchema = baseFacilitySchema.extend({ hasRooms: z.boolean().optional() }).partial();
      const parsed = partialSchema.safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Suggestion payload is invalid." };
      }

      const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
      const isReplacing = typeof parsed.data.imageUrl === "string" && Boolean(parsed.data.imageUrl);
      let oldImageUrlToDelete: string | null = null;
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

      const claim = await claimPendingSuggestion(client, id, "APPROVED");
      if (!claim.ok) {
        return { error: claim.error };
      }

      const updatePayload = mapFacilityUpdate(parsed.data);
      const { error: updateError } = await updateFacility(suggestion.targetId, updatePayload, client);
      if (updateError) {
        await rollbackApprovedClaim(client, id);
        return { error: updateError.message ?? GENERIC_ERROR };
      }

      if (oldImageUrlToDelete) {
        await deleteImage(oldImageUrlToDelete, true);
      }

      await updateSuggestion(id, { status: "APPROVED", payload: parsed.data }, client);
      await revalidateFacilitiesCache();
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

      const claim = await claimPendingSuggestion(client, id, "APPROVED");
      if (!claim.ok) {
        return { error: claim.error };
      }

      const { data: createdRoom, error: addRoomError } = await createRoom(parsed.data, client);
      if (addRoomError) {
        await rollbackApprovedClaim(client, id);
        return { error: addRoomError.message ?? GENERIC_ERROR };
      }

      await updateSuggestion(
        id,
        {
          status: "APPROVED",
          payload: {
            ...parsed.data,
            ...(createdRoom?.id ? { roomId: createdRoom.id } : {}),
          },
        },
        client,
      );
      await revalidateFacilitiesCache();
      break;
    }

    case "EDIT_ROOM": {
      const parsed = roomSchema.partial().safeParse(payloadToUse);
      if (!parsed.success) {
        return { error: "Room payload is invalid." };
      }

      const { roomId: targetRoomId, currentRoom } = await resolveEditRoomTarget(
        suggestion,
        overridePayload,
        client,
      );
      if (!targetRoomId) {
        return { error: "Missing target room for edit." };
      }

      const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
      const isReplacing = typeof parsed.data.imageUrl === "string" && Boolean(parsed.data.imageUrl);
      let oldRoomImageUrlToDelete: string | null = null;
      if (
        (isClearing || isReplacing) &&
        currentRoom &&
        "image_url" in currentRoom &&
        currentRoom.image_url &&
        (isClearing || currentRoom.image_url !== parsed.data.imageUrl)
      ) {
        oldRoomImageUrlToDelete = currentRoom.image_url;
      }

      const claim = await claimPendingSuggestion(client, id, "APPROVED");
      if (!claim.ok) {
        return { error: claim.error };
      }

      const { error: editRoomError } = await updateRoom(
        { id: targetRoomId, ...parsed.data },
        client,
      );
      if (editRoomError) {
        await rollbackApprovedClaim(client, id);
        return { error: editRoomError.message ?? GENERIC_ERROR };
      }

      if (oldRoomImageUrlToDelete) {
        await deleteImage(oldRoomImageUrlToDelete, true);
      }

      await updateSuggestion(
        id,
        {
          status: "APPROVED",
          payload: { ...parsed.data, roomId: targetRoomId },
        },
        client,
      );
      await revalidateFacilitiesCache();
      break;
    }

    default:
      return { error: "Unsupported suggestion type." };
  }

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
