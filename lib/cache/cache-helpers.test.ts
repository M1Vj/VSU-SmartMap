import assert from "node:assert/strict";
import test, { mock } from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

import { VSUDatabase } from "../db";
import type { RoomRowWithFacility } from "../supabase/queries/rooms";
import type { Facility } from "../types";
import type { MapEdge, MapNode } from "../types/graph";

Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;

const facility = (id: string, name: string): Facility => ({
  id,
  name,
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  category: "academic",
  hasRooms: true,
  coordinates: { lat: 10.746, lng: 124.794 },
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
});

const room = (
  id: string,
  facilityId: string,
  code: string,
): RoomRowWithFacility => ({
  id,
  facility_id: facilityId,
  room_code: code,
  name: `Room ${code}`,
  description: null,
  floor: 1,
  image_url: null,
  image_credit: null,
  created_at: "2026-07-01T00:00:00.000Z",
  updated_at: "2026-07-01T00:00:00.000Z",
  facility: { id: facilityId, name: "DCS", slug: "dcs" },
});

test("cache helpers use bulkPut safely, filter rooms by facility, and record navigation cache_meta", async (t) => {
  await Dexie.delete("VSUSmartMapDB");
  const testDb = new VSUDatabase();

  mock.module("@/lib/db", {
    namedExports: {
      db: testDb,
      VSUDatabase,
    },
  });

  const { getCachedFacilities, setCachedFacilities } = await import(
    "./facilities-cache"
  );
  const { getCachedRoomsByFacility, setCachedRooms } = await import(
    "./rooms-cache"
  );
  const {
    getCachedNavigationGraph,
    getNavigationCacheMeta,
    setCachedNavigationGraph,
  } = await import("./navigation-cache");

  const globalAny = globalThis as unknown as { window?: unknown };
  const previousWindow = globalAny.window;
  globalAny.window = {};

  t.after(async () => {
    await testDb.facilities.clear();
    await testDb.rooms.clear();
    await testDb.map_nodes.clear();
    await testDb.map_edges.clear();
    await testDb.cache_meta.clear();
    testDb.close();
    await Dexie.delete("VSUSmartMapDB");
    globalAny.window = previousWindow;
  });

  // Duplicate IDs in facilities input should succeed via bulkPut (not throw ConstraintError)
  await setCachedFacilities([
    facility("f-1", "Library Old"),
    facility("f-1", "Library Fresh"),
  ]);
  const cachedFacilities = await getCachedFacilities();
  assert.equal(cachedFacilities?.length, 1);
  assert.equal(cachedFacilities?.[0]?.name, "Library Fresh");

  // Duplicate room IDs succeed via bulkPut and getCachedRoomsByFacility filters by facility_id
  await setCachedRooms([
    room("r-1", "f-1", "101"),
    room("r-1", "f-1", "101A"),
    room("r-2", "f-1", "102"),
    room("r-3", "f-2", "201"),
  ]);
  const f1Rooms = await getCachedRoomsByFacility("f-1");
  assert.deepEqual(
    f1Rooms?.map((r) => r.room_code).sort(),
    ["101A", "102"],
  );
  assert.equal(await getCachedRoomsByFacility("missing-facility"), null);
  assert.equal(await getCachedRoomsByFacility(""), null);

  // Navigation graph uses bulkPut and records "navigation" in cache_meta
  const nodes: MapNode[] = [
    { id: "n-1", lat: 10.746, lng: 124.794, type: "node" },
    { id: "n-1", lat: 10.7465, lng: 124.7945, type: "node" },
  ];
  const edges: MapEdge[] = [
    {
      id: "e-1",
      source_id: "n-1",
      target_id: "n-1",
      weight: 10,
      bidirectional: true,
      type: "walkway",
      access: ["walking"],
    },
  ];
  await setCachedNavigationGraph(nodes, edges);
  const graph = await getCachedNavigationGraph();
  assert.equal(graph?.nodes.length, 1);
  assert.equal(graph?.nodes[0]?.lat, 10.7465);
  const navMeta = await getNavigationCacheMeta();
  assert.equal(navMeta?.key, "navigation");
  assert.equal(typeof navMeta?.updatedAt, "number");
});
