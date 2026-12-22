import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

import { VSUDatabase } from "../db";
import {
  clearOfflineMapCaches,
  getOfflineCacheSummary,
  inspectViscaBundleCache,
  isViscaBundleCacheName,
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
  assert.equal(summary.hasCachedViscaBundle, false);
  assert.equal(summary.viscaBundleCacheEntries, 0);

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
  assert.equal(afterSummary.hasCachedViscaBundle, false);
  assert.equal(afterSummary.viscaBundleCacheEntries, 0);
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

test("digest-keyed Visca bundle cache is validated via controlling SW across stale-only, corrupt, timeout/no-controller, and valid states", async (t) => {
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();

  const swSource = readFileSync(
    path.resolve(import.meta.dirname, "../../public/sw.js"),
    "utf8",
  );
  const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
  const withDigest = (digest: string) =>
    swSource.replace(
      /const VISCA_BUNDLE_SHA256 = ['"][a-f0-9]{64}['"];/,
      `const VISCA_BUNDLE_SHA256 = '${digest}';`,
    );

  const origin = "https://smartmap.test";
  const validBody = "/*! visca v2 */\nself.__bundle = 2;";
  const validDigest = sha256(validBody);
  const viscaCacheName = `vsu-smartmap-visca-${validDigest}`;
  const staleBody = "/*! visca v1 */\nself.__bundle = 1;";
  const staleDigest = sha256(staleBody);
  const staleCacheName = `vsu-smartmap-visca-${staleDigest}`;

  assert.equal(isViscaBundleCacheName(viscaCacheName), true);
  assert.equal(isViscaBundleCacheName("vsu-smartmap-visca-dev"), false);
  assert.equal(isViscaBundleCacheName("vsu-smartmap-v18"), false);

  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const setGlobal = (key: string, value: unknown) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  };

  const store = new Map<string, Map<string, Response>>();
  let swFetchCalls = 0;
  let cachePutCalls = 0;
  let cacheDeleteCalls = 0;
  const seedEntry = (cacheName: string, url: string, response: Response) => {
    let entries = store.get(cacheName);
    if (!entries) {
      entries = new Map();
      store.set(cacheName, entries);
    }
    entries.set(url, response);
  };

  const fakeCaches = {
    keys: async () => [...store.keys()],
    open: async (name: string) => {
      let entries = store.get(name);
      if (!entries) {
        entries = new Map();
        store.set(name, entries);
      }
      const cacheEntries = entries;
      return {
        keys: async () => [...cacheEntries.keys()].map((url) => new Request(url)),
        match: async (request: Request | string) => {
          const key = typeof request === "string" ? request : request.url;
          const found = cacheEntries.get(new URL(key, origin).toString());
          return found ? found.clone() : undefined;
        },
        put: async (request: Request | string, response: Response) => {
          cachePutCalls += 1;
          const key = typeof request === "string" ? request : request.url;
          cacheEntries.set(new URL(key, origin).toString(), response.clone());
        },
        delete: async (request: Request | string) => {
          cacheDeleteCalls += 1;
          const key = typeof request === "string" ? request : request.url;
          return cacheEntries.delete(new URL(key, origin).toString());
        },
      };
    },
    delete: async (name: string) => store.delete(name),
  };

  const workerUrl = new URL(`${origin}/sw.js`);
  const listeners = new Map<string, (event: unknown) => void>();
  class WorkerRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(
        typeof input === "string" ? new URL(input, workerUrl.origin) : input,
        init,
      );
    }
  }
  const swContext = vm.createContext({
    URL,
    Request: WorkerRequest,
    Response,
    Headers,
    AbortController,
    crypto: globalThis.crypto,
    setTimeout,
    clearTimeout,
    console: { warn: () => undefined, error: () => undefined },
    fetch: async () => {
      swFetchCalls += 1;
      throw new Error("summary inspection must never fetch");
    },
    caches: fakeCaches,
    self: {
      location: workerUrl,
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
      registration: { unregister: async () => true },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners.set(type, handler);
      },
    },
  });
  vm.runInContext(withDigest(validDigest), swContext, { filename: "public/sw.js" });

  const activeController = {
    state: "activated",
    scriptURL: `${origin}/sw.js`,
    postMessage(data: unknown, transfer?: Transferable[]) {
      listeners.get("message")?.({
        data,
        origin,
        ports: (transfer ?? []) as unknown as MessagePort[],
        waitUntil: () => undefined,
      });
    },
  };

  setGlobal("window", { location: { origin } });
  setGlobal("caches", fakeCaches);
  setGlobal("navigator", { serviceWorker: { controller: activeController } });

  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
    const restore = (key: string, desc: PropertyDescriptor | undefined) => {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    };
    restore("window", prevWindow);
    restore("navigator", prevNavigator);
    restore("caches", prevCaches);
  });

  // 1. Stale-only cache fails closed without creating current cache or fetching
  seedEntry(
    staleCacheName,
    `${origin}/visca-play/game.js`,
    new Response(staleBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  assert.deepEqual(await inspectViscaBundleCache(), {
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
  });
  assert.equal(store.has(viscaCacheName), false);
  assert.equal(swFetchCalls, 0);
  assert.equal(cachePutCalls, 0);
  assert.equal(cacheDeleteCalls, 0);

  // 2. Rejects empty cache, non-canonical URLs, cross-origin, 503, HTML, sensitive headers, and corrupt bodies
  store.set(viscaCacheName, new Map());
  assert.deepEqual(await inspectViscaBundleCache(), {
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
  });

  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js?v=2`,
    new Response(validBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  seedEntry(
    viscaCacheName,
    "https://other.example/visca-play/game.js",
    new Response(validBody, {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js`,
    new Response("throw new Error('offline');", {
      status: 503,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }),
  );
  assert.deepEqual(await inspectViscaBundleCache(), {
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
  });

  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js`,
    new Response("<html>login</html>", {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  assert.equal((await inspectViscaBundleCache()).hasCachedViscaBundle, false);

  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js`,
    new Response("/*! corrupt digest */", {
      status: 200,
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    }),
  );
  assert.equal((await inspectViscaBundleCache()).hasCachedViscaBundle, false);

  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js`,
    new Response(validBody, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "private, max-age=60",
      },
    }),
  );
  assert.equal((await inspectViscaBundleCache()).hasCachedViscaBundle, false);
  assert.equal(swFetchCalls, 0);
  assert.equal(cachePutCalls, 0);
  assert.equal(cacheDeleteCalls, 0);

  // 3. Valid 200 JS bundle matching SHA-256 is reported separately from pageCacheEntries
  seedEntry(
    viscaCacheName,
    `${origin}/visca-play/game.js`,
    new Response(validBody, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        Vary: "Accept-Encoding",
      },
    }),
  );
  seedEntry(
    "vsu-smartmap-html-v18",
    `${origin}/`,
    new Response("<html></html>", {
      status: 200,
      headers: { "Content-Type": "text/html" },
    }),
  );
  seedEntry(
    "unrelated-cache",
    "https://example.test/keep",
    new Response("ok", { status: 200 }),
  );

  const summary = await getOfflineCacheSummary(database);
  assert.equal(summary.hasCachedViscaBundle, true);
  assert.equal(summary.viscaBundleCacheEntries, 1);
  assert.equal(summary.pageCacheEntries, 1);
  assert.equal(swFetchCalls, 0);
  assert.equal(cachePutCalls, 0);
  assert.equal(cacheDeleteCalls, 0);

  // 4. Old/unresponsive SW times out cleanly and fails closed even with valid cache present
  let unresponsiveMessages = 0;
  setGlobal("navigator", {
    serviceWorker: {
      controller: {
        state: "activated",
        scriptURL: `${origin}/sw.js`,
        postMessage() {
          unresponsiveMessages += 1;
          // Old SW ignores unknown message type and never replies.
        },
      },
    },
  });
  const timedOutSummary = await getOfflineCacheSummary(database, { timeoutMs: 20 });
  assert.equal(unresponsiveMessages, 1);
  assert.equal(timedOutSummary.hasCachedViscaBundle, false);
  assert.equal(timedOutSummary.viscaBundleCacheEntries, 0);

  // 5. Missing controller fails closed immediately even with valid cache present
  setGlobal("navigator", { serviceWorker: { controller: null } });
  const noControllerSummary = await getOfflineCacheSummary(database);
  assert.equal(noControllerSummary.hasCachedViscaBundle, false);
  assert.equal(noControllerSummary.viscaBundleCacheEntries, 0);

  // 6. clearOfflineMapCaches removes both current and stale Visca caches while keeping unrelated caches
  setGlobal("navigator", { serviceWorker: { controller: activeController } });
  await clearOfflineMapCaches(database);
  const after = await getOfflineCacheSummary(database);
  assert.equal(after.hasCachedViscaBundle, false);
  assert.equal(after.viscaBundleCacheEntries, 0);
  assert.equal(after.pageCacheEntries, 0);
  assert.equal(store.has(viscaCacheName), false);
  assert.equal(store.has(staleCacheName), false);
  assert.equal(store.has("unrelated-cache"), true);
});
