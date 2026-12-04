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
let rpcError: { message: string } | null = null;
let rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
let committedCount = 0;
let deletedImages: Array<{ path: string; useServiceRole: boolean | undefined }> = [];
let revalidatedFacilitiesCache = 0;

function makeServiceClient() {
  return {
    async rpc(name: string, args: Record<string, unknown>) {
      assert.equal(name, "approve_map_suggestion_atomic");
      rpcCalls.push({ name, args });
      const id = String(args.p_suggestion_id);
      const existing = suggestionStore.get(id);
      if (!existing || existing.status !== "PENDING") {
        return { data: null, error: { message: "suggestion_already_processed" } };
      }
      callOrder.push(`rpc:${name}`);
      if (rpcError) {
        return { data: null, error: rpcError };
      }
      committedCount += 1;
      const targetId =
        existing.type === "ADD_FACILITY" ? FACILITY_ID : existing.targetId;
      suggestionStore.set(id, {
        ...existing,
        status: "APPROVED",
        targetId,
      });
      return {
        data: [
          {
            suggestion_id: id,
            suggestion_type: existing.type,
            target_id: targetId,
            created_room_id: existing.type === "ADD_ROOM" ? ROOM_ID : null,
          },
        ],
        error: null,
      };
    },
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
  },
});

mock.module("@/lib/supabase/queries/facilities", {
  namedExports: {
    async getFacilityById({ id }: { id: string }) {
      return { data: facilitiesById.get(id) ?? null, error: null };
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
  rpcError = null;
  rpcCalls = [];
  committedCount = 0;
  deletedImages = [];
  revalidatedFacilitiesCache = 0;
});

test("approveSuggestion EDIT_ROOM invokes approve_map_suggestion_atomic and deletes old image strictly AFTER commit", async () => {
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
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0]?.args.p_suggestion_id, SUGGESTION_ID);
  assert.equal(rpcCalls[0]?.args.p_reviewer_id, "admin-1");
  assert.equal(rpcCalls[0]?.args.p_target_room_id, ROOM_ID);
  const roomPayload = rpcCalls[0]?.args.p_room_payload as Record<string, unknown>;
  assert.equal(roomPayload.room_code, "ICT 101A");
  assert.equal(roomPayload.image_url, newUrl);
  assert.equal(revalidatedFacilitiesCache, 1);

  const rpcIdx = callOrder.indexOf("rpc:approve_map_suggestion_atomic");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(rpcIdx >= 0 && deleteIdx > rpcIdx, `Expected deleteImage after RPC commit, got: ${callOrder.join(" -> ")}`);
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
  assert.equal(rpcCalls[0]?.args.p_target_room_id, ROOM_ID);
  const roomPayload = rpcCalls[0]?.args.p_room_payload as Record<string, unknown>;
  assert.equal(roomPayload.name, "Admin Edited Name");
});

test("approveSuggestion prevents double-approval race via atomic RPC and commits only once", async () => {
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
  assert.equal(committedCount, 1);
});

test("approveSuggestion leaves status PENDING and skips deleteImage when atomic RPC fails", async () => {
  const { approveSuggestion } = await actions;
  facilitiesById.set(FACILITY_ID, makeFacility());
  rpcError = { message: "DB write failed" };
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
  const facilityPayload = rpcCalls[0]?.args.p_facility_payload as Record<string, unknown>;
  assert.equal(facilityPayload.image_url, null);
});

test("approveSuggestion EDIT_FACILITY persists image_url: null and deletes old image after atomic RPC succeeds", async () => {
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
  const facilityPayload = rpcCalls[0]?.args.p_facility_payload as Record<string, unknown>;
  assert.equal(facilityPayload.image_url, null);
  const rpcIdx = callOrder.indexOf("rpc:approve_map_suggestion_atomic");
  const deleteIdx = callOrder.findIndex((c) => c.startsWith("deleteImage:"));
  assert.ok(rpcIdx >= 0 && deleteIdx > rpcIdx);
});

test("approveSuggestion ADD_ROOM passes normalized room payload to approve_map_suggestion_atomic", async () => {
  const { approveSuggestion } = await actions;
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "ADD_ROOM",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: {
      roomCode: "ICT 305",
      name: "Systems Lab",
      floor: 3,
    },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });

  const result = await approveSuggestion(SUGGESTION_ID);
  assert.deepEqual(result, { data: true });
  assert.equal(rpcCalls.length, 1);
  const roomPayload = rpcCalls[0]?.args.p_room_payload as Record<string, unknown>;
  assert.equal(roomPayload.facility_id, FACILITY_ID);
  assert.equal(roomPayload.room_code, "ICT 305");
  assert.equal(roomPayload.floor, 3);
  assert.equal(suggestionStore.get(SUGGESTION_ID)?.status, "APPROVED");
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

test("approveSuggestion rejects mismatched expectedTargetId or expectedRoomId before invoking RPC", async () => {
  const { approveSuggestion } = await actions;
  const OTHER_FACILITY_ID = "99999999-9999-4999-8999-999999999999";
  const OTHER_ROOM_ID = "88888888-8888-4888-8888-888888888888";

  // 1. EDIT_FACILITY: expectedTargetId mismatch via overridePayload or 3rd arg
  facilitiesById.set(FACILITY_ID, makeFacility());
  suggestionStore.set(SUGGESTION_ID, {
    id: SUGGESTION_ID,
    type: "EDIT_FACILITY",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: { name: "Updated ICT" },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  const mismatchFacility = await approveSuggestion(
    SUGGESTION_ID,
    { name: "Updated ICT", expectedTargetId: OTHER_FACILITY_ID },
  );
  assert.match(mismatchFacility.error ?? "", /does not match/i);
  assert.equal(rpcCalls.length, 0);

  const matchingFacility = await approveSuggestion(
    SUGGESTION_ID,
    { name: "Updated ICT", expectedTargetId: FACILITY_ID },
  );
  assert.deepEqual(matchingFacility, { data: true });
  assert.equal(rpcCalls.length, 1);

  // 2. ADD_ROOM: spoofed facilityId or mismatched expectedTargetId rejected
  rpcCalls = [];
  const addRoomId = "55555555-5555-4555-8555-555555555555";
  suggestionStore.set(addRoomId, {
    id: addRoomId,
    type: "ADD_ROOM",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: { roomCode: "ICT 401", facilityId: FACILITY_ID },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  const spoofedAddRoom = await approveSuggestion(addRoomId, {
    roomCode: "ICT 401",
    facilityId: OTHER_FACILITY_ID,
  });
  assert.match(spoofedAddRoom.error ?? "", /does not match/i);
  assert.equal(rpcCalls.length, 0);

  const mismatchAddRoomTarget = await approveSuggestion(
    addRoomId,
    { roomCode: "ICT 401" },
    { expectedTargetId: OTHER_FACILITY_ID },
  );
  assert.match(mismatchAddRoomTarget.error ?? "", /does not match/i);
  assert.equal(rpcCalls.length, 0);

  // 3. EDIT_ROOM: mismatched expectedRoomId or spoofed override roomId rejected
  const editRoomId = "66666666-6666-4666-8666-666666666666";
  roomsById.set(ROOM_ID, makeRoomRow({ image_url: null }));
  suggestionStore.set(editRoomId, {
    id: editRoomId,
    type: "EDIT_ROOM",
    status: "PENDING",
    targetId: FACILITY_ID,
    payload: { roomId: ROOM_ID, facilityId: FACILITY_ID, roomCode: "ICT 101" },
    adminNote: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  const mismatchRoom = await approveSuggestion(editRoomId, {
    roomCode: "ICT 101",
    expectedRoomId: OTHER_ROOM_ID,
    expectedTargetId: FACILITY_ID,
  });
  assert.match(mismatchRoom.error ?? "", /does not match/i);
  assert.equal(rpcCalls.length, 0);

  const mismatchRoomFacility = await approveSuggestion(editRoomId, {
    roomCode: "ICT 101",
    expectedRoomId: ROOM_ID,
    expectedTargetId: OTHER_FACILITY_ID,
  });
  assert.match(mismatchRoomFacility.error ?? "", /does not match/i);
  assert.equal(rpcCalls.length, 0);

  const matchingRoom = await approveSuggestion(editRoomId, {
    roomCode: "ICT 101",
    expectedRoomId: ROOM_ID,
    expectedTargetId: FACILITY_ID,
  });
  assert.deepEqual(matchingRoom, { data: true });
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0]?.args.p_target_room_id, ROOM_ID);
});
