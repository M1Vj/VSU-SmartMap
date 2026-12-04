import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { Suggestion } from "@/lib/types/suggestion";
import type { Facility } from "@/lib/types/facility";
import type { RoomRow } from "@/lib/supabase/queries/rooms";

const FACILITY_ID = "11111111-1111-4111-8111-111111111111";
const ROOM_ID = "22222222-2222-4222-8222-222222222222";
const SUGGESTION_ID = "33333333-3333-4333-8333-333333333333";

let authorized = true;
let suggestionStore = new Map<string, Suggestion>();
let facilitiesById = new Map<string, Facility>();
let roomsById = new Map<string, RoomRow>();
let callOrder: string[] = [];
let createFacilityError: { message: string } | null = null;
let updateFacilityError: { message: string } | null = null;
let createRoomError: { message: string } | null = null;
let updateRoomError: { message: string } | null = null;
let lastFacilityUpdate: { id: string; input: Record<string, unknown> } | null = null;
let lastRoomUpdate: Record<string, unknown> | null = null;
let lastSuggestionUpdate: { id: string; input: Record<string, unknown> } | null = null;
let deletedImages: Array<{ path: string; useServiceRole: boolean | undefined }> = [];
let revalidatedFacilitiesCache = 0;
let createFacilityCount = 0;

function makeServiceClient() {
  return {
    from(table: string) {
      assert.equal(table, "suggestions");
      return {
        update(patch: Record<string, unknown>) {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            select(_cols: string) {
              return {
                async maybeSingle() {
                  const id = String(filters.id);
                  const expectedStatus = filters.status;
                  const existing = suggestionStore.get(id);
                  if (!existing || (expectedStatus && existing.status !== expectedStatus)) {
                    return { data: null, error: null };
                  }
                  callOrder.push(`claim:${String(patch.status)}`);
                  suggestionStore.set(id, {
                    ...existing,
                    status: patch.status as Suggestion["status"],
                    adminNote:
                      patch.admin_note !== undefined
                        ? (patch.admin_note as string | null)
                        : existing.adminNote,
                  });
                  return { data: { id }, error: null };
                },
              };
            },
            then<TResult1 = unknown, TResult2 = never>(
              onfulfilled?: ((value: { error: null }) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) {
              const id = String(filters.id);
              const expectedStatus = filters.status;
              const existing = suggestionStore.get(id);
              if (existing && (!expectedStatus || existing.status === expectedStatus)) {
                callOrder.push(`rollback:${String(patch.status)}`);
                suggestionStore.set(id, {
                  ...existing,
                  status: patch.status as Suggestion["status"],
                });
              }
              return Promise.resolve({ error: null }).then(onfulfilled, onrejected);
            },
          };
          return builder;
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
        user: { id: "admin-1", email: "admin@vsu.edu.ph" },
        roles: ["admin"],
        serviceClient: makeServiceClient(),
      };
    },
  },
});

mock.module("@/lib/supabase/queries/suggestions", {
  namedExports: {
    async getSuggestionById(id: string) {
      return { data: suggestionStore.get(id) ?? null, error: null };
    },
    async updateSuggestion(id: string, input: Record<string, unknown>) {
      callOrder.push("updateSuggestion");
      lastSuggestionUpdate = { id, input };
      const existing = suggestionStore.get(id);
      if (existing) {
        suggestionStore.set(id, {
          ...existing,
          status: (input.status as Suggestion["status"]) ?? existing.status,
          targetId: input.targetId !== undefined ? (input.targetId as string | null) : existing.targetId,
          payload: (input.payload as Record<string, unknown>) ?? existing.payload,
        });
      }
      return { data: suggestionStore.get(id) ?? null, error: null };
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
      createFacilityCount += 1;
      if (createFacilityError) return { data: null, error: createFacilityError };
      return {
        data: { id: FACILITY_ID, ...input },
        error: null,
      };
    },
    async updateFacility(id: string, input: Record<string, unknown>) {
      callOrder.push("updateFacility");
      lastFacilityUpdate = { id, input };
      if (updateFacilityError) return { data: null, error: updateFacilityError };
      return { data: { id, ...input }, error: null };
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

mock.module("@/lib/supabase/queries/rooms", {
  namedExports: {
    async getRoomById({ id }: { id: string }) {
      return { data: roomsById.get(id) ?? null, error: null };
    },
    async createRoom(input: Record<string, unknown>) {
      callOrder.push("createRoom");
      if (createRoomError) return { data: null, error: createRoomError };
      return { data: { id: ROOM_ID, facility_id: input.facilityId, room_code: input.roomCode }, error: null };
    },
    async updateRoom(input: Record<string, unknown>) {
      callOrder.push("updateRoom");
      lastRoomUpdate = input;
      if (updateRoomError) return { data: null, error: updateRoomError };
      return { data: { id: input.id, facility_id: FACILITY_ID, room_code: input.roomCode ?? "ICT 101" }, error: null };
    },
  },
});

mock.module("@/lib/supabase/storage", {
  namedExports: {
    async deleteImage(path: string, useServiceRole?: boolean) {
      callOrder.push(`deleteImage:${path}`);
      deletedImages.push({ path, useServiceRole });
      return { data: { success: true }, error: null };
    },
  },
});

const actions = import("./actions.ts");

function makeRoomRow(overrides?: Partial<RoomRow>): RoomRow {
  return {
    id: ROOM_ID,
    facility_id: FACILITY_ID,
    room_code: "ICT 101",
    name: "Lab 1",
    description: "Old desc",
    floor: 1,
    image_url: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/old.webp",
    image_credit: "Old Credit",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeFacility(overrides?: Partial<Facility>): Facility {
  return {
    id: FACILITY_ID,
    slug: "ict-building",
    name: "ICT Building",
    category: "academic",
    hasRooms: true,
    coordinates: { lat: 10.745, lng: 124.795 },
    imageUrl: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/facilities/old.webp",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  } as Facility;
}

test.beforeEach(() => {
  authorized = true;
  suggestionStore = new Map();
  facilitiesById = new Map();
  roomsById = new Map();
  callOrder = [];
  createFacilityError = null;
  updateFacilityError = null;
  createRoomError = null;
  updateRoomError = null;
  lastFacilityUpdate = null;
  lastRoomUpdate = null;
  lastSuggestionUpdate = null;
  deletedImages = [];
  revalidatedFacilitiesCache = 0;
  createFacilityCount = 0;
});

test("approveSuggestion EDIT_ROOM resolves targetId as roomId and deletes old image AFTER updateRoom succeeds", async () => {
  const { approveSuggestion } = await actions;
  const newUrl = "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/suggestion-images/new-room.webp";
  roomsById.set(ROOM_ID, makeRoomRow());
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_ROOM",
    status: "PENDING",
    targetId: ROOM_ID,
    payload: {
      facilityId: FACILITY_ID,
      roomCode: "ICT 101A",
      name: "Updated Lab",
      imageUrl: newUrl,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await approveSuggestion(SUGGESTION_ID);
  assert.deepEqual(result, { data: true });
  assert.equal(lastRoomUpdate?.id, ROOM_ID);
  assert.equal(lastRoomUpdate?.roomCode, "ICT 101A");
  assert.equal((lastSuggestionUpdate?.input.payload as Record<string, unknown>)?.roomId, ROOM_ID);
  assert.equal(revalidatedFacilitiesCache, 1);

  const updateIdx = callOrder.indexOf("updateRoom");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(updateIdx >= 0 && deleteIdx > updateIdx, `Expected deleteImage after updateRoom, got: ${callOrder.join(" -> ")}`);
  assert.deepEqual(deletedImages, [
    {
      path: "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/old.webp",
      useServiceRole: true,
    },
  ]);
});

test("approveSuggestion EDIT_ROOM preserves payload.roomId even when targetId is facilityId and overridePayload omits roomId", async () => {
  const { approveSuggestion } = await actions;
  roomsById.set(ROOM_ID, makeRoomRow({ image_url: null }));
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_ROOM",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: {
      roomId: ROOM_ID,
      facilityId: FACILITY_ID,
      roomCode: "ICT 101",
      name: "Original Suggestion",
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await approveSuggestion(SUGGESTION_ID, {
    facilityId: FACILITY_ID,
    roomCode: "ICT 101",
    name: "Admin Edited Name",
  });

  assert.deepEqual(result, { data: true });
  assert.equal(lastRoomUpdate?.id, ROOM_ID);
  assert.equal(lastRoomUpdate?.name, "Admin Edited Name");
});

test("approveSuggestion prevents double-approval race and never creates duplicate facilities", async () => {
  const { approveSuggestion } = await actions;
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "ADD_FACILITY",
    status: "PENDING",
    targetId: null,
    payload: {
      name: "New Annex",
      category: "academic",
      hasRooms: true,
      coordinates: { lat: 10.745, lng: 124.795 },
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const [first, second] = await Promise.all([
    approveSuggestion(SUGGESTION_ID),
    approveSuggestion(SUGGESTION_ID),
  ]);

  const successes = [first, second].filter((res) => "data" in res && res.data === true);
  const failures = [first, second].filter((res) => "error" in res);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.error, "Suggestion already processed.");
  assert.equal(createFacilityCount, 1);
});

test("approveSuggestion rolls back status to PENDING and skips deleteImage when DB update fails", async () => {
  const { approveSuggestion } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  updateFacilityError = { message: "DB write failed" };
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_FACILITY",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: {
      imageUrl: null,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await approveSuggestion(SUGGESTION_ID);
  assert.deepEqual(result, { error: "DB write failed" });
  assert.equal(deletedImages.length, 0);
  assert.equal(suggestionStore.get(SUGGESTION_ID)?.status, "PENDING");
  assert.equal(lastFacilityUpdate?.input.imageUrl, null);
});

test("approveSuggestion EDIT_FACILITY persists imageUrl: null and deletes old image after updateFacility succeeds", async () => {
  const { approveSuggestion } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_FACILITY",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: {
      name: "ICT Building",
      imageUrl: null,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await approveSuggestion(SUGGESTION_ID);
  assert.deepEqual(result, { data: true });
  assert.equal(lastFacilityUpdate?.input.imageUrl, null);
  const updateIdx = callOrder.indexOf("updateFacility");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(updateIdx >= 0 && deleteIdx > updateIdx);
});

test("rejectSuggestion cleans up uploaded image for ADD_ROOM after claiming REJECTED", async () => {
  const { rejectSuggestion } = await actions;
  const uploadedUrl = "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/suggestion-images/add-room.webp";
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "ADD_ROOM",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: {
      facilityId: FACILITY_ID,
      roomCode: "ICT 202",
      imageUrl: uploadedUrl,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await rejectSuggestion(SUGGESTION_ID, "Duplicate room");
  assert.deepEqual(result, { data: true });
  assert.equal(suggestionStore.get(SUGGESTION_ID)?.status, "REJECTED");
  assert.deepEqual(deletedImages, [{ path: uploadedUrl, useServiceRole: true }]);
  assert.ok(callOrder.indexOf("claim:REJECTED") < callOrder.indexOf(`deleteImage:${uploadedUrl}`));
});

test("rejectSuggestion cleans up new uploaded image for EDIT_ROOM but preserves live room image when unchanged", async () => {
  const { rejectSuggestion } = await actions;
  const liveUrl = "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/rooms/live.webp";
  const newUploadedUrl = "https://example.supabase.co/storage/v1/object/public/smartmap-bucket/suggestion-images/new-edit.webp";
  roomsById.set(ROOM_ID, makeRoomRow({ image_url: liveUrl }));

  // Case 1: suggestion uploaded a brand new image -> delete it
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_ROOM",
    status: "PENDING",
    targetId: ROOM_ID,
    payload: {
      facilityId: FACILITY_ID,
      roomCode: "ICT 101",
      imageUrl: newUploadedUrl,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const res1 = await rejectSuggestion(SUGGESTION_ID, "Blurry");
  assert.deepEqual(res1, { data: true });
  assert.deepEqual(deletedImages, [{ path: newUploadedUrl, useServiceRole: true }]);

  // Case 2: suggestion payload contains the existing live room image -> MUST NOT delete it!
  deletedImages = [];
  const secondId = "44444444-4444-4444-8444-444444444444";
  suggestionStore.set(secondId, {
    id: secondId,
    type: "EDIT_ROOM",
    status: "PENDING",
    targetId: ROOM_ID,
    payload: {
      facilityId: FACILITY_ID,
      roomCode: "ICT 101",
      imageUrl: liveUrl,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const res2 = await rejectSuggestion(secondId, "No change");
  assert.deepEqual(res2, { data: true });
  assert.equal(deletedImages.length, 0);
});
