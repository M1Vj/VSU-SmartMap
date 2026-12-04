import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { Facility } from "@/lib/types/facility";
import type { RoomRow } from "@/lib/supabase/queries/rooms";

const FACILITY_ID = "11111111-1111-4111-8111-111111111111";
const ROOM_ID = "22222222-2222-4222-8222-222222222222";

let authorized = true;
let facilitiesById = new Map<string, Facility>();
let roomsById = new Map<string, RoomRow>();
let roomsByFacility = new Map<string, RoomRow[]>();
let callOrder: string[] = [];
let deletedImages: string[] = [];
let createdSuggestions: Array<Record<string, unknown>> = [];
let directRoomUpdates: Array<{ id: string; patch: Record<string, unknown> }> = [];
let updateFacilityError: { message: string } | null = null;
let deleteFacilityError: { message: string } | null = null;
let updateRoomError: { message: string } | null = null;
let deleteRoomError: { message: string } | null = null;
let referenceLookupError: { message: string } | null = null;
let revalidatedFacilitiesCache = 0;

function makeServiceClient() {
  return {
    from(table: string) {
      return {
        select(_cols: string) {
          return {
            eq(col: string, val: string) {
              assert.equal(col, "image_url");
              return {
                async limit(_count: number) {
                  if (referenceLookupError) {
                    return { data: null, error: referenceLookupError };
                  }
                  if (table === "facilities") {
                    const matches = Array.from(facilitiesById.values())
                      .filter((f) => f.imageUrl === val)
                      .map((f) => ({ id: f.id }));
                    return { data: matches.slice(0, 1), error: null };
                  }
                  if (table === "rooms") {
                    const matches = Array.from(roomsById.values())
                      .filter((r) => r.image_url === val)
                      .map((r) => ({ id: r.id }));
                    return { data: matches.slice(0, 1), error: null };
                  }
                  return { data: [], error: null };
                },
              };
            },
          };
        },
        update(patch: Record<string, unknown>) {
          assert.equal(table, "rooms");
          return {
            eq(_col: string, id: string) {
              return {
                select(_cols: string) {
                  return {
                    async single() {
                      callOrder.push("directUpdateRoom");
                      directRoomUpdates.push({ id, patch });
                      if (updateRoomError) return { data: null, error: updateRoomError };
                      const existing = roomsById.get(id)!;
                      const updated: RoomRow = {
                        ...existing,
                        room_code: (patch.room_code as string) ?? existing.room_code,
                        name: patch.name !== undefined ? (patch.name as string | null) : existing.name,
                        description: patch.description !== undefined ? (patch.description as string | null) : existing.description,
                        floor: patch.floor !== undefined ? (patch.floor as number | null) : existing.floor,
                        image_url: patch.image_url !== undefined ? (patch.image_url as string | null) : existing.image_url,
                        image_credit: patch.image_credit !== undefined ? (patch.image_credit as string | null) : existing.image_credit,
                      };
                      roomsById.set(id, updated);
                      return { data: updated, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

mock.module("next/cache", {
  namedExports: {
    revalidatePath() {},
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      if (!authorized) return { error: "Unauthorized" };
      return {
        user: { id: "admin-1" },
        roles: ["admin"],
        serviceClient: makeServiceClient(),
      };
    },
  },
});

mock.module("@/lib/supabase/queries/facilities", {
  namedExports: {
    async getFacilityById({ id }: { id: string }) {
      return { data: facilitiesById.get(id) ?? null, error: null };
    },
    async createFacility(input: Record<string, unknown>) {
      callOrder.push("createFacility");
      return { data: { id: FACILITY_ID, ...input }, error: null };
    },
    async updateFacility(id: string, input: Record<string, unknown>) {
      callOrder.push("updateFacility");
      if (updateFacilityError) return { data: null, error: updateFacilityError };
      const existing = facilitiesById.get(id);
      const updated = { ...existing, ...input, id } as Facility;
      facilitiesById.set(id, updated);
      return { data: updated, error: null };
    },
    async deleteFacility(id: string) {
      callOrder.push("deleteFacility");
      if (deleteFacilityError) return { data: null, error: deleteFacilityError };
      const existing = facilitiesById.get(id) ?? null;
      facilitiesById.delete(id);
      for (const [roomId, room] of Array.from(roomsById.entries())) {
        if (room.facility_id === id) roomsById.delete(roomId);
      }
      return { data: existing, error: null };
    },
  },
});

mock.module("@/lib/supabase/queries/facilities.server", {
  namedExports: {
    async revalidateFacilitiesCache() {
      revalidatedFacilitiesCache += 1;
    },
  },
});

mock.module("@/lib/supabase/queries/suggestions", {
  namedExports: {
    async getSuggestions() {
      return { data: [], error: null };
    },
    async createSuggestion(input: Record<string, unknown>) {
      createdSuggestions.push(input);
      return { data: { id: "sug-1", ...input }, error: null };
    },
    async pruneHistory() {},
  },
});

mock.module("@/lib/supabase/queries/rooms", {
  namedExports: {
    async getRoomById({ id }: { id: string }) {
      return { data: roomsById.get(id) ?? null, error: null };
    },
    async getRoomsByFacility({ facilityId }: { facilityId: string }) {
      return { data: roomsByFacility.get(facilityId) ?? [], error: null };
    },
    async createRoom(input: Record<string, unknown>) {
      callOrder.push("createRoom");
      const created: RoomRow = {
        id: ROOM_ID,
        facility_id: String(input.facilityId),
        room_code: String(input.roomCode),
        name: (input.name as string | null) ?? null,
        description: (input.description as string | null) ?? null,
        floor: (input.floor as number | null) ?? null,
        image_url: (input.imageUrl as string | null) ?? null,
        image_credit: (input.imageCredit as string | null) ?? null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      };
      return { data: created, error: null };
    },
    async updateRoom(input: Record<string, unknown>) {
      callOrder.push("updateRoom");
      if (updateRoomError) return { data: null, error: updateRoomError };
      const id = String(input.id);
      const existing = roomsById.get(id)!;
      const updated: RoomRow = {
        ...existing,
        room_code: (input.roomCode as string) ?? existing.room_code,
        name: input.name !== undefined ? ((input.name as string | null) || null) : existing.name,
        description: input.description !== undefined ? ((input.description as string | null) || null) : existing.description,
        floor: input.floor !== undefined ? (input.floor as number | null) : existing.floor,
        image_url: input.imageUrl !== undefined ? ((input.imageUrl as string | null) || null) : existing.image_url,
        image_credit: input.imageCredit !== undefined ? ((input.imageCredit as string | null) || null) : existing.image_credit,
      };
      roomsById.set(id, updated);
      return { data: updated, error: null };
    },
    async deleteRoom(id: string) {
      callOrder.push("deleteRoom");
      if (deleteRoomError) return { data: null, error: deleteRoomError };
      const existing = roomsById.get(id) ?? null;
      roomsById.delete(id);
      return { data: existing, error: null };
    },
  },
});

mock.module("@/lib/supabase/storage", {
  namedExports: {
    async deleteImage(path: string) {
      callOrder.push(`deleteImage:${path}`);
      deletedImages.push(path);
      return { data: { success: true }, error: null };
    },
  },
});

const actions = import("./actions.ts");

function makeFacility(overrides?: Partial<Facility>): Facility {
  return {
    id: FACILITY_ID,
    slug: "ict-building",
    name: "Old Building Name",
    category: "academic",
    hasRooms: true,
    coordinates: { lat: 10.745, lng: 124.795 },
    imageUrl: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/facilities/hero.webp",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  } as Facility;
}

function makeRoom(overrides?: Partial<RoomRow>): RoomRow {
  return {
    id: ROOM_ID,
    facility_id: FACILITY_ID,
    room_code: "ICT 101",
    name: "Lab 1",
    description: "Main lab",
    floor: 2,
    image_url: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/room1.webp",
    image_credit: "Photographer A",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

test.beforeEach(() => {
  authorized = true;
  facilitiesById = new Map();
  roomsById = new Map();
  roomsByFacility = new Map();
  callOrder = [];
  deletedImages = [];
  createdSuggestions = [];
  directRoomUpdates = [];
  updateFacilityError = null;
  deleteFacilityError = null;
  updateRoomError = null;
  deleteRoomError = null;
  referenceLookupError = null;
  revalidatedFacilitiesCache = 0;
});

test("updateFacilityAction deletes old image AFTER DB update succeeds and preserves rename diff", async () => {
  const { updateFacilityAction } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());

  const res = await updateFacilityAction(FACILITY_ID, {
    name: "Renamed Building",
    imageUrl: null,
  });

  assert.ok("data" in res && res.data);
  const updateIdx = callOrder.indexOf("updateFacility");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(updateIdx >= 0 && deleteIdx > updateIdx, `Expected deleteImage after updateFacility: ${callOrder.join(" -> ")}`);

  const historyPayload = createdSuggestions[0]?.payload as Record<string, unknown>;
  assert.deepEqual(historyPayload.name, {
    from: "Old Building Name",
    to: "Renamed Building",
  });
});

test("updateFacilityAction does NOT delete old image when DB update fails", async () => {
  const { updateFacilityAction } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  updateFacilityError = { message: "Update failed" };

  const res = await updateFacilityAction(FACILITY_ID, { imageUrl: null });
  assert.deepEqual(res, { error: "Update failed" });
  assert.equal(deletedImages.length, 0);
});

test("deleteFacilityAction cleans up facility hero and room images AFTER DB delete succeeds", async () => {
  const { deleteFacilityAction } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  roomsByFacility.set(FACILITY_ID, [
    makeRoom({ id: "r1", image_url: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/r1.webp" }),
    makeRoom({ id: "r2", image_url: null }),
    makeRoom({ id: "r3", image_url: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/r3.webp" }),
  ]);

  const res = await deleteFacilityAction(FACILITY_ID);
  assert.deepEqual(res, { data: true });
  assert.equal(revalidatedFacilitiesCache, 1);

  const deleteDbIdx = callOrder.indexOf("deleteFacility");
  const firstImageDeleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(deleteDbIdx >= 0 && firstImageDeleteIdx > deleteDbIdx);
  assert.deepEqual(deletedImages.sort(), [
    "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/facilities/hero.webp",
    "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/r1.webp",
    "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/r3.webp",
  ]);
});

test("deleteFacilityAction does NOT delete images when DB delete fails", async () => {
  const { deleteFacilityAction } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  roomsByFacility.set(FACILITY_ID, [makeRoom()]);
  deleteFacilityError = { message: "Delete failed" };

  const res = await deleteFacilityAction(FACILITY_ID);
  assert.deepEqual(res, { error: "Delete failed" });
  assert.equal(deletedImages.length, 0);
});

test("createRoomAction revalidates facilities cache", async () => {
  const { createRoomAction } = await actions;
  const res = await createRoomAction({
    facilityId: FACILITY_ID,
    roomCode: "ICT 201",
    name: "Lecture Room",
    floor: null,
    imageCredit: "Photographer B",
  });

  assert.ok("data" in res && res.data);
  assert.equal(revalidatedFacilitiesCache, 1);
});

test("updateRoomAction fixes snake_case/camelCase diffing, allows clearing floor, deletes old image AFTER DB update, and revalidates cache", async () => {
  const { updateRoomAction } = await actions;
  roomsById.set(ROOM_ID, makeRoom());

  const res = await updateRoomAction(ROOM_ID, {
    facilityId: FACILITY_ID,
    roomCode: "ICT 101",
    name: "Lab 1",
    description: "Main lab",
    floor: null,
    imageUrl: null,
    imageCredit: "Photographer A",
  });

  assert.ok("data" in res && res.data);
  assert.equal(revalidatedFacilitiesCache, 1);
  assert.equal(directRoomUpdates.length, 1);
  assert.equal(directRoomUpdates[0]?.patch.floor, null);

  const dbIdx = callOrder.indexOf("directUpdateRoom");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(dbIdx >= 0 && deleteIdx > dbIdx);

  const historyPayload = createdSuggestions[0]?.payload as Record<string, unknown>;
  assert.deepEqual(historyPayload.floor, { from: 2, to: null });
  assert.deepEqual(historyPayload.imageUrl, {
    from: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/room1.webp",
    to: null,
  });
  // Unchanged camelCase/snake_case fields must NOT be falsely marked as changed
  assert.equal(historyPayload.facilityId, undefined);
  assert.equal(historyPayload.imageCredit, undefined);
  assert.equal(historyPayload.roomCode, "ICT 101");
});

test("deleteRoomAction cleans up room image AFTER DB delete succeeds and revalidates cache", async () => {
  const { deleteRoomAction } = await actions;
  roomsById.set(ROOM_ID, makeRoom());

  const res = await deleteRoomAction(ROOM_ID);
  assert.deepEqual(res, { data: true });
  assert.equal(revalidatedFacilitiesCache, 1);
  assert.deepEqual(deletedImages, [
    "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/room1.webp",
  ]);
  assert.ok(callOrder.indexOf("deleteRoom") < callOrder.findIndex((c) => c.startsWith("deleteImage:")));
});

test("deleteRoomAction does NOT delete room image when DB delete fails", async () => {
  const { deleteRoomAction } = await actions;
  roomsById.set(ROOM_ID, makeRoom());
  deleteRoomError = { message: "Delete room failed" };

  const res = await deleteRoomAction(ROOM_ID);
  assert.deepEqual(res, { error: "Delete room failed" });
  assert.equal(deletedImages.length, 0);
});

test("skips deleteImage when another facility or room still references the same image URL", async () => {
  const { updateFacilityAction, deleteRoomAction } = await actions;
  const sharedUrl =
    "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/facilities/shared.webp";
  const otherFacilityId = "33333333-3333-4333-8333-333333333333";
  const otherRoomId = "44444444-4444-4444-8444-444444444444";

  // Another facility shares the URL -> updateFacilityAction must not delete it
  facilitiesById.set(FACILITY_ID, makeFacility({ imageUrl: sharedUrl }));
  facilitiesById.set(otherFacilityId, makeFacility({ id: otherFacilityId, imageUrl: sharedUrl }));

  const facRes = await updateFacilityAction(FACILITY_ID, { imageUrl: null });
  assert.ok("data" in facRes && facRes.data);
  assert.equal(deletedImages.length, 0);

  // Another room shares the URL -> deleteRoomAction must not delete it
  roomsById.set(ROOM_ID, makeRoom({ image_url: sharedUrl }));
  roomsById.set(otherRoomId, makeRoom({ id: otherRoomId, image_url: sharedUrl }));

  const roomRes = await deleteRoomAction(ROOM_ID);
  assert.deepEqual(roomRes, { data: true });
  assert.equal(deletedImages.length, 0);
});

test("skips deleteImage safely when reference check fails", async () => {
  const { deleteRoomAction } = await actions;
  roomsById.set(ROOM_ID, makeRoom());
  referenceLookupError = { message: "transient DB error" };

  const res = await deleteRoomAction(ROOM_ID);
  assert.deepEqual(res, { data: true });
  assert.equal(deletedImages.length, 0);
});
