"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { unifiedFacilitySchema, partialFacilitySchema } from "@/lib/validation/facility";
import { roomSchema } from "@/lib/validation/room";
import { calculateChanges } from "@/lib/logic/change-tracking";
import {
  createFacility,
  deleteFacility as deleteFacilityQuery,
  updateFacility,
  getFacilityById,
} from "@/lib/supabase/queries/facilities";
import { revalidateFacilitiesCache } from "@/lib/supabase/queries/facilities.server";
import { getSuggestions, createSuggestion, pruneHistory } from "@/lib/supabase/queries/suggestions";
import {
  createRoom,
  deleteRoom as deleteRoomQuery,
  updateRoom,
  getRoomById,
  getRoomsByFacility,
  type RoomRow,
} from "@/lib/supabase/queries/rooms";
import { deleteImage } from "@/lib/supabase/storage";
import { assertAdminAction } from "@/lib/auth/server";

const MAX_HISTORY_ITEMS = 5;
const ROOM_SELECT =
  "id, facility_id, room_code, name, description, floor, image_url, image_credit, created_at, updated_at";

const adminRoomCreateSchema = roomSchema.extend({
  floor: z.preprocess(
    (val) => (val === "" || val === null ? undefined : val),
    z.number().int().min(-10).max(100).optional(),
  ),
});

const adminRoomUpdateSchema = roomSchema
  .extend({
    floor: z.preprocess(
      (val) => (val === "" ? null : val),
      z.number().int().min(-10).max(100).nullable().optional(),
    ),
  })
  .partial();

type AdminRoomUpdateInput = z.infer<typeof adminRoomUpdateSchema>;

function buildRoomUpdatePatch(parsed: AdminRoomUpdateInput) {
  const patch: Record<string, unknown> = {};
  if (parsed.facilityId !== undefined) patch.facility_id = parsed.facilityId;
  if (parsed.roomCode !== undefined) patch.room_code = parsed.roomCode;
  if (parsed.name !== undefined) patch.name = parsed.name || null;
  if (parsed.description !== undefined) patch.description = parsed.description || null;
  if (parsed.floor !== undefined) patch.floor = parsed.floor;
  if (parsed.imageUrl !== undefined) patch.image_url = parsed.imageUrl || null;
  if (parsed.imageCredit !== undefined) patch.image_credit = parsed.imageCredit || null;
  return patch;
}

function normalizeRoomRowForDiff(row: RoomRow): Record<string, unknown> {
  return {
    facilityId: row.facility_id,
    roomCode: row.room_code,
    name: row.name,
    description: row.description,
    floor: row.floor,
    imageUrl: row.image_url,
    imageCredit: row.image_credit,
  };
}



type SupabaseAdminClient = Exclude<
  Awaited<ReturnType<typeof assertAdminAction>>,
  { error: string }
>["serviceClient"];

async function isImageReferencedElsewhere(
  client: SupabaseAdminClient,
  imageUrl: string,
): Promise<boolean> {
  const [facilitiesRes, roomsRes] = await Promise.all([
    client.from("facilities").select("id").eq("image_url", imageUrl).limit(1),
    client.from("rooms").select("id").eq("image_url", imageUrl).limit(1),
  ]);

  if (facilitiesRes.error || roomsRes.error) {
    // Fail safe: avoid deleting an asset when reference checks cannot complete.
    return true;
  }

  return (
    (facilitiesRes.data?.length ?? 0) > 0 ||
    (roomsRes.data?.length ?? 0) > 0
  );
}

async function deleteImageIfUnreferenced(
  client: SupabaseAdminClient,
  imageUrl: string,
): Promise<void> {
  const referenced = await isImageReferencedElsewhere(client, imageUrl);
  if (!referenced) {
    await deleteImage(imageUrl, true);
  }
}

export async function getFacilityHistory(facilityId: string) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;
  const { data, error } = await getSuggestions({
    targetId: facilityId,
    status: "APPROVED",
    client,
  });

  if (error) {
    return { error: error.message };
  }

  return { data };
}

const FACILITY_VALIDATION_ERROR =
  "Invalid facility data. Please check your entries and try again.";
const ROOM_VALIDATION_ERROR =
  "Invalid room data. Please check your entries and try again.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

export async function createFacilityAction(input: unknown) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const parsed = unifiedFacilitySchema.safeParse(input);
  if (!parsed.success) {
    return { error: FACILITY_VALIDATION_ERROR };
  }

  const client = admin.serviceClient;
  const { data, error } = await createFacility(parsed.data, client);
  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  if (data) {
    await createSuggestion(
      {
        type: "ADD_FACILITY",
        targetId: data.id,
        status: "APPROVED",
        payload: { ...parsed.data, source: "ADMIN" },
      },
      admin.serviceClient
    );
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data };
}

export async function updateFacilityAction(id: string, input: unknown) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const parsed = partialFacilitySchema.safeParse(input);
  if (!parsed.success) {
    return { error: FACILITY_VALIDATION_ERROR };
  }

  const client = admin.serviceClient;

  const { data: currentFacility } = await getFacilityById({ id, client });

  // Determine whether the existing hero image should be removed after DB update succeeds
  const inputData = parsed.data as Record<string, unknown>;
  const isClearing = inputData.imageUrl === null || inputData.imageUrl === "";
  const isReplacing = Boolean(
    inputData.imageUrl && inputData.imageUrl !== currentFacility?.imageUrl,
  );
  const oldImageUrlToDelete =
    currentFacility?.imageUrl && (isClearing || isReplacing)
      ? currentFacility.imageUrl
      : null;

  const { data, error } = await updateFacility(id, parsed.data, client);
  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  if (oldImageUrlToDelete) {
    await deleteImageIfUnreferenced(client, oldImageUrlToDelete);
  }

  const changes = currentFacility
    ? calculateChanges(currentFacility as unknown as Record<string, unknown>, parsed.data)
    : {};

  if (!currentFacility && !Object.keys(changes).length) {
    Object.assign(changes, parsed.data);
  }

  if (Object.keys(changes).length > 0) {
    await createSuggestion(
      {
        type: "EDIT_FACILITY",
        targetId: id,
        status: "APPROVED",
        payload: {
          ...(currentFacility?.name ? { name: currentFacility.name } : {}),
          ...changes,
          source: "ADMIN",
        },
      },
      admin.serviceClient
    );

    await pruneHistory({
      targetId: id,
      type: "EDIT_FACILITY",
      limit: MAX_HISTORY_ITEMS,
      client: admin.serviceClient,
    });
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data };
}

export async function deleteFacilityAction(id: string) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;

  const [{ data: facility }, { data: rooms }] = await Promise.all([
    getFacilityById({ id, client }),
    getRoomsByFacility({ facilityId: id, client }),
  ]);

  const { error } = await deleteFacilityQuery(id, client);
  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  const imagesToDelete = Array.from(
    new Set(
      [
        facility?.imageUrl,
        ...(rooms ?? []).map((room) => room.image_url),
      ].filter((url): url is string => typeof url === "string" && url.length > 0),
    ),
  );

  if (imagesToDelete.length > 0) {
    await Promise.allSettled(
      imagesToDelete.map((url) => deleteImageIfUnreferenced(client, url)),
    );
  }

  if (facility) {
    await createSuggestion(
      {
        type: "EDIT_FACILITY",
        targetId: id,
        status: "APPROVED",
        payload: { name: facility.name, deleted: true, source: "ADMIN" },
      },
      admin.serviceClient
    );
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data: true };
}

export async function createRoomAction(input: unknown) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const parsed = adminRoomCreateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: ROOM_VALIDATION_ERROR };
  }

  const client = admin.serviceClient;
  const { data, error } = await createRoom(parsed.data, client);
  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  if (data) {
    await createSuggestion(
      {
        type: "ADD_ROOM",
        targetId: data.facility_id,
        status: "APPROVED",
        payload: { ...parsed.data, roomId: data.id, roomCode: data.room_code, source: "ADMIN" },
      },
      admin.serviceClient
    );
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data };
}

export async function updateRoomAction(id: string, input: unknown) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const parsed = adminRoomUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: ROOM_VALIDATION_ERROR };
  }

  const client = admin.serviceClient;

  const { data: currentRoom } = await getRoomById({ id, client });

  // Determine whether the existing room image should be removed after DB update succeeds
  let oldRoomImageUrlToDelete: string | null = null;
  if (currentRoom && !("facility" in currentRoom) && currentRoom.image_url) {
    const isClearing = parsed.data.imageUrl === null || parsed.data.imageUrl === "";
    const isReplacing = Boolean(
      parsed.data.imageUrl && parsed.data.imageUrl !== currentRoom.image_url,
    );
    if (isClearing || isReplacing) {
      oldRoomImageUrlToDelete = currentRoom.image_url;
    }
  }

  let data: RoomRow | null = null;
  let error: { message?: string } | null = null;

  if (parsed.data.floor === null && !roomSchema.partial().safeParse({ floor: null }).success) {
    const patch = buildRoomUpdatePatch(parsed.data);
    const directResult = await client
      .from("rooms")
      .update(patch)
      .eq("id", id)
      .select(ROOM_SELECT)
      .single();
    data = (directResult.data as RoomRow | null) ?? null;
    error = directResult.error;
  } else {
    const updateResult = await updateRoom({ id, ...parsed.data }, client);
    data = updateResult.data;
    error = updateResult.error;
  }

  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  if (oldRoomImageUrlToDelete) {
    await deleteImageIfUnreferenced(client, oldRoomImageUrlToDelete);
  }

  if (data && currentRoom && !("facility" in currentRoom)) {
    const changes = calculateChanges(normalizeRoomRowForDiff(currentRoom), parsed.data);

    if (Object.keys(changes).length > 0) {
      await createSuggestion(
        {
          type: "EDIT_ROOM",
          targetId: data.facility_id,
          status: "APPROVED",
          payload: {
            roomId: data.id,
            roomCode: data.room_code,
            ...(currentRoom.name ? { name: currentRoom.name } : {}),
            ...changes,
            source: "ADMIN",
          },
        },
        admin.serviceClient
      );

      await pruneHistory({
        targetId: data.facility_id,
        type: "EDIT_ROOM",
        limit: MAX_HISTORY_ITEMS,
        client: admin.serviceClient,
      });
    }
  } else if (data) {
    await createSuggestion(
      {
        type: "EDIT_ROOM",
        targetId: data.facility_id,
        status: "APPROVED",
        payload: { ...parsed.data, roomId: id, roomCode: data.room_code, source: "ADMIN" },
      },
      admin.serviceClient
    );

    await pruneHistory({
      targetId: data.facility_id,
      type: "EDIT_ROOM",
      limit: MAX_HISTORY_ITEMS,
      client: admin.serviceClient,
    });
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data };
}

export async function deleteRoomAction(id: string) {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };
  const client = admin.serviceClient;
  const { data: room } = await getRoomById({ id, client });

  const { error } = await deleteRoomQuery(id, client);
  if (error) {
    return { error: error.message ?? GENERIC_ERROR };
  }

  if (room && !("facility" in room) && room.image_url) {
    await deleteImageIfUnreferenced(client, room.image_url);
  }

  if (room && !("facility" in room)) {
    await createSuggestion(
      {
        type: "EDIT_ROOM",
        targetId: room.facility_id,
        status: "APPROVED",
        payload: { roomCode: room.room_code, name: room.name, deleted: true, source: "ADMIN" },
      },
      admin.serviceClient
    );
  }

  await revalidateFacilitiesCache();
  revalidatePath("/admin/facilities");
  return { data: true };
}
