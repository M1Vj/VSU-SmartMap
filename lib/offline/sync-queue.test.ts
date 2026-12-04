import assert from "node:assert/strict";
import test from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";

import { VSUDatabase } from "../db";
import { MAX_SYNC_RETRIES, processSyncQueue } from "./sync-queue";

Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;

const noopNotifier = {
  loading: () => "sync-toast",
  dismiss: () => undefined,
  success: () => "",
  error: () => "",
  info: () => "",
};

function installOnlineWindow() {
  const globalAny = globalThis as unknown as {
    window?: unknown;
    navigator?: { onLine: boolean };
  };
  const previousWindow = globalAny.window;
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  globalAny.window = {};
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { onLine: true },
  });

  return () => {
    globalAny.window = previousWindow;
    if (previousNavigator) {
      Object.defineProperty(globalThis, "navigator", previousNavigator);
    } else {
      delete globalAny.navigator;
    }
  };
}

test("processSyncQueue enforces an in-flight mutex so concurrent runs do not duplicate work", async (t) => {
  const restore = installOnlineWindow();
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();
  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
    restore();
  });

  await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { title: "New Lab" },
    timestamp: 1000,
    retries: 0,
  });

  let callCount = 0;
  let releaseFirst!: () => void;
  const firstInFlight = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const handleCreateSuggestion = async () => {
    callCount += 1;
    await firstInFlight;
    return {};
  };

  const runA = processSyncQueue({
    database,
    handleCreateSuggestion,
    notifier: noopNotifier,
  });
  const runB = processSyncQueue({
    database,
    handleCreateSuggestion,
    notifier: noopNotifier,
  });

  assert.equal(runA, runB, "second call must reuse the in-flight promise");
  releaseFirst();
  await Promise.all([runA, runB]);

  assert.equal(callCount, 1);
  assert.equal(await database.offline_queue.count(), 0);
});

test("processSyncQueue isolates per-item exceptions and drops poison items after MAX_SYNC_RETRIES", async (t) => {
  const restore = installOnlineWindow();
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();
  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
    restore();
  });

  const poisonId = await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { kind: "poison" },
    timestamp: 1000,
    retries: 0,
  });
  await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { kind: "valid" },
    timestamp: 2000,
    retries: 0,
  });
  await database.offline_queue.add({
    action: "UNKNOWN_ACTION",
    payload: {},
    timestamp: 3000,
    retries: 0,
  });

  let validSynced = 0;
  const handleCreateSuggestion = async (payload: unknown) => {
    const record = payload as { kind?: string };
    if (record.kind === "poison") {
      throw new Error("persistent validation failure");
    }
    validSynced += 1;
    return {};
  };

  // Run 1: poison fails (retries -> 1), valid succeeds, unknown is dropped
  await processSyncQueue({ database, handleCreateSuggestion, notifier: noopNotifier });
  assert.equal(validSynced, 1);
  assert.equal(await database.offline_queue.count(), 1);
  assert.equal((await database.offline_queue.get(poisonId))?.retries, 1);

  // Run 2: poison fails (retries -> 2)
  await processSyncQueue({ database, handleCreateSuggestion, notifier: noopNotifier });
  assert.equal((await database.offline_queue.get(poisonId))?.retries, 2);

  // Run 3: poison hits MAX_SYNC_RETRIES (3) and is dropped so queue is unblocked
  assert.equal(MAX_SYNC_RETRIES, 3);
  await processSyncQueue({ database, handleCreateSuggestion, notifier: noopNotifier });
  assert.equal(await database.offline_queue.count(), 0);
});

test("processSyncQueue breaks out of the batch without burning retries when navigator goes offline", async (t) => {
  const restore = installOnlineWindow();
  await Dexie.delete("VSUSmartMapDB");
  const database = new VSUDatabase();
  t.after(async () => {
    database.close();
    await Dexie.delete("VSUSmartMapDB");
    restore();
  });

  const firstId = await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { kind: "first" },
    timestamp: 1000,
    retries: 0,
  });
  const secondId = await database.offline_queue.add({
    action: "CREATE_SUGGESTION",
    payload: { kind: "second" },
    timestamp: 2000,
    retries: 0,
  });

  const attempted: string[] = [];
  const handleCreateSuggestion = async (payload: unknown) => {
    const record = payload as { kind: string };
    attempted.push(record.kind);
    // Simulate connection dropping mid-request
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: false },
    });
    throw new TypeError("Failed to fetch");
  };

  await processSyncQueue({ database, handleCreateSuggestion, notifier: noopNotifier });

  assert.deepEqual(attempted, ["first"]);
  assert.equal(await database.offline_queue.count(), 2);
  assert.equal((await database.offline_queue.get(firstId))?.retries, 0);
  assert.equal((await database.offline_queue.get(secondId))?.retries, 0);
});
