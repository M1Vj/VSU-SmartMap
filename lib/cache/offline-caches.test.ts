import assert from "node:assert/strict";
import test from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

import { VSUDatabase } from "../db";
import {
  clearOfflineMapCaches,
  getOfflineCacheSummary,
} from "./offline-cache-summary";
import {
  getOfflineStorageEstimate,
  requestPersistentStorage,
} from "../pwa/offline-pack";
import { scopedCourseKey } from "../schedule/local-types";
import { GUEST_SCHEDULE_SCOPE } from "../schedule/scope";
import type { ScheduleCourse } from "../schedule/types";
import type { RoomRowWithFacility } from "../supabase/queries/rooms";
import type { Facility } from "../types";
import type { MapEdge, MapNode } from "../types/graph";

Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;

const sampleFacility = (id: string, name: string): Facility => ({
  id,
  name,
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  category: "academic",
  hasRooms: true,
  coordinates: { lat: 10.746, lng: 124.794 },
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
});

const sampleRoom = (id: string, facilityId: string, code: string): RoomRowWithFacility => ({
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

const sampleCourse = (id: string): ScheduleCourse => ({
  id,
  code: "CSCI 101",
  title: "Algorithms",
  color: "green",
  meetings: [],
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-01T00:00:00.000Z",
});

test("bulkPut caches, getCachedRoomsByFacility, navigation cache_meta, and clearOfflineMapCaches preserve schedules", async (t) => {
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();

  // Stub window and Cache Storage for summary + clear checks
  const globalAny = globalThis as unknown as {
    window?: unknown;
    caches?: unknown;
  };
  const previousWindow = globalAny.window;
  const previousCaches = globalAny.caches;
  const fakeCacheStore = new Map<string, string[]>([
    ["map-tiles-v2", ["https://tiles.openfreemap.org/planet/14/0/1.pbf", "https://tiles.openfreemap.org/planet/14/0/2.pbf"]],
    ["vsu-smartmap-html-v18", ["https://smartmap.test/"]],
    ["unrelated-cache", ["https://example.test/keep"]],
  ]);
  globalAny.window = {};
  globalAny.caches = {
    keys: async () => [...fakeCacheStore.keys()],
    open: async (name: string) => ({
      keys: async () => (fakeCacheStore.get(name) ?? []).map((url) => new Request(url)),
    }),
    delete: async (name: string) => fakeCacheStore.delete(name),
  };

  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
    globalAny.window = previousWindow;
    globalAny.caches = previousCaches;
  });

  // Verify duplicate IDs succeed with bulkPut
  const facA = sampleFacility("fac-1", "DCS Building");
  await database.facilities.bulkPut([facA, { ...facA, name: "DCS Updated" }]);
  assert.equal((await database.facilities.get("fac-1"))?.name, "DCS Updated");

  // Populate rooms across two facilities and query by facility_id
  await database.rooms.bulkPut([
    sampleRoom("r-1", "fac-1", "101"),
    sampleRoom("r-2", "fac-1", "102"),
    sampleRoom("r-3", "fac-2", "201"),
  ]);
  const fac1Rooms = await database.rooms.where("facility_id").equals("fac-1").toArray();
  assert.deepEqual(
    fac1Rooms.map((room) => room.id).sort(),
    ["r-1", "r-2"],
  );

  // Populate navigation graph + cache_meta
  const nodes: MapNode[] = [
    { id: "n-1", lat: 10.746, lng: 124.794, type: "node" },
    { id: "n-2", lat: 10.747, lng: 124.795, type: "node" },
  ];
  const edges: MapEdge[] = [
    {
      id: "e-1",
      source_id: "n-1",
      target_id: "n-2",
      weight: 50,
      bidirectional: true,
      type: "walkway",
      access: ["walking"],
    },
  ];
  await database.transaction("rw", database.map_nodes, database.map_edges, database.cache_meta, async () => {
    await database.map_nodes.bulkPut(nodes);
    await database.map_edges.bulkPut(edges);
    await database.cache_meta.put({ key: "navigation", updatedAt: 1700000000000 });
  });

  // Seed student schedule tables that MUST survive clearOfflineMapCaches()
  const courseId = "00000000-0000-4000-8000-000000000099";
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(GUEST_SCHEDULE_SCOPE, courseId),
    scope: GUEST_SCHEDULE_SCOPE,
    id: courseId,
    course: sampleCourse(courseId),
  });
  await database.schedule_outbox.add({
    scope: GUEST_SCHEDULE_SCOPE,
    courseId,
    mutationId: courseId,
    expectedRevision: 0,
    operation: "upsert",
    course: sampleCourse(courseId),
    createdAt: "2026-07-01T00:00:00.000Z",
  });
  await database.schedule_sync_state.put({
    scope: GUEST_SCHEDULE_SCOPE,
    consentEnabled: true,
  });
  await database.schedule_conflicts.put({
    key: scopedCourseKey(GUEST_SCHEDULE_SCOPE, courseId),
    scope: GUEST_SCHEDULE_SCOPE,
    courseId,
    local: sampleCourse(courseId),
    serverRevision: 1,
  });
  await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { name: "Pending" },
    timestamp: Date.now(),
    retries: 0,
  });

  const summary = await getOfflineCacheSummary(database);
  assert.equal(summary.facilitiesCount, 1);
  assert.equal(summary.roomsCount, 3);
  assert.equal(summary.mapNodesCount, 2);
  assert.equal(summary.mapEdgesCount, 1);
  assert.equal(summary.updatedAt.navigation, 1700000000000);
  assert.equal(summary.lastUpdatedAt, 1700000000000);
  assert.equal(summary.hasCachedMapData, true);
  assert.equal(summary.tileCacheEntries, 2);
  assert.equal(summary.pageCacheEntries, 1);

  // Clear offline map caches
  await clearOfflineMapCaches(database);

  const afterSummary = await getOfflineCacheSummary(database);
  assert.equal(afterSummary.facilitiesCount, 0);
  assert.equal(afterSummary.roomsCount, 0);
  assert.equal(afterSummary.mapNodesCount, 0);
  assert.equal(afterSummary.mapEdgesCount, 0);
  assert.equal(afterSummary.updatedAt.navigation, null);
  assert.equal(afterSummary.tileCacheEntries, 0);
  assert.equal(afterSummary.pageCacheEntries, 0);
  assert.ok(fakeCacheStore.has("unrelated-cache"));

  // Verify ALL student schedule tables and offline_queue are untouched!
  assert.equal(await database.schedule_scoped_courses.count(), 1);
  assert.equal(await database.schedule_outbox.count(), 1);
  assert.equal(await database.schedule_sync_state.count(), 1);
  assert.equal(await database.schedule_conflicts.count(), 1);
  assert.equal(await database.offline_queue.count(), 1);
});

test("VSUDatabase closes cleanly on versionchange event", async (t) => {
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();
  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
  });

  await database.open();
  assert.equal(database.isOpen(), true);
  database.on.versionchange.fire({} as IDBVersionChangeEvent);
  assert.equal(database.isOpen(), false);
});

test("requestPersistentStorage and getOfflineStorageEstimate handle supported and unsupported StorageManager", async (t) => {
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => {
    if (previousNavigator) {
      Object.defineProperty(globalThis, "navigator", previousNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  });

  // Unsupported browser
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {},
  });
  assert.deepEqual(await requestPersistentStorage(), {
    supported: false,
    persisted: false,
  });
  assert.deepEqual(await getOfflineStorageEstimate(), {
    supported: false,
    usageBytes: 0,
    quotaBytes: 0,
    percentUsed: null,
    persisted: null,
  });

  // Supported browser
  let persistCalls = 0;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      storage: {
        persisted: async () => false,
        persist: async () => {
          persistCalls += 1;
          return true;
        },
        estimate: async () => ({
          usage: 5 * 1024 * 1024,
          quota: 100 * 1024 * 1024,
        }),
      },
    },
  });

  assert.deepEqual(await requestPersistentStorage(), {
    supported: true,
    persisted: true,
  });
  assert.equal(persistCalls, 1);

  assert.deepEqual(await getOfflineStorageEstimate(), {
    supported: true,
    usageBytes: 5 * 1024 * 1024,
    quotaBytes: 100 * 1024 * 1024,
    percentUsed: 5,
    persisted: false,
  });
});
