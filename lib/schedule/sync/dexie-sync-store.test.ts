import assert from "node:assert/strict";
import test from "node:test";
import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { VSUDatabase } from "../../db";
import { scopedCourseKey } from "../local-types";
import { createDexieScopedScheduleStore, ScheduleRepository } from "../repository";
import { accountScheduleScope } from "../scope";
import type { ScheduleCourse } from "../types";
import {
  createDexieScheduleSyncLocalStore,
  getLocalConflictFingerprint,
  resolveDexieScheduleReview,
} from "./dexie-sync-store";
import { resolvePulledRow } from "./reconcile";

Dexie.dependencies.indexedDB = indexedDB;
Dexie.dependencies.IDBKeyRange = IDBKeyRange;

const scope = accountScheduleScope("33333333-3333-4333-8333-333333333333");
const id = "11111111-1111-4111-8111-111111111111";
const mutationId = "22222222-2222-4222-8222-222222222222";

function course(title: string): ScheduleCourse {
  return {
    id, code: "TEST", title, color: "blue",
    meetings: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", days: [1], startMinute: 480, endMinute: 540 }],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

test("acknowledge rebases a newer local mutation without replacing its payload", async () => {
  const database = new VSUDatabase();
  const sent = {
    scope, courseId: id, mutationId, expectedRevision: 0,
    operation: "upsert" as const, course: course("Sent"),
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id), scope, id, course: course("Newer"),
  });
  await database.schedule_outbox.add({
    ...sent,
    mutationId: "44444444-4444-4444-8444-444444444444",
    course: course("Newer"),
  });
  await createDexieScheduleSyncLocalStore(database).acknowledge(scope, sent, {
    kind: "accepted",
    status: "upserted",
    row: {
      id, payload: course("Sent"), revision: 7, serverVersion: 7,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  });
  assert.equal((await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)))?.course.title, "Newer");
  const pending = await database.schedule_outbox.where("[scope+courseId]").equals([scope, id]).first();
  assert.equal(pending?.course?.title, "Newer");
  assert.equal(pending?.expectedRevision, 7);
  await database.delete();
});

test("applyPull quarantines invalid payload metadata and advances cursor atomically", async () => {
  const database = new VSUDatabase();
  const store = createDexieScheduleSyncLocalStore(database);
  const result = await store.applyPull(scope, [{
    id, payload: { title: "private malformed payload" }, revision: 2, serverVersion: 9,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }], 9, resolvePulledRow);
  assert.deepEqual(result, { conflicts: 0, quarantined: 1 });
  assert.equal(await store.cursorFor(scope), 9);
  assert.equal(await database.schedule_scoped_courses.where("scope").equals(scope).count(), 0);
  assert.equal((await store.reviewCounts(scope)).quarantined, 1);
  await database.delete();
});

test("applyPull rolls back rows and cursor when the course limit would be exceeded", async () => {
  const database = new VSUDatabase();
  const store = createDexieScheduleSyncLocalStore(database);
  await database.schedule_sync_state.put({ scope, cursor: 3 });
  const rows = Array.from({ length: 201 }, (_, index) => {
    const suffix = index.toString(16).padStart(12, "0");
    const courseId = `00000000-0000-4000-8000-${suffix}`;
    return {
      id: courseId,
      payload: { ...course("Remote"), id: courseId },
      revision: 1, serverVersion: index + 4,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
  });
  await assert.rejects(store.applyPull(scope, rows, 204, resolvePulledRow));
  assert.equal(await store.cursorFor(scope), 3);
  assert.equal(await database.schedule_scoped_courses.where("scope").equals(scope).count(), 0);
  await database.delete();
});

test("ongoing local conflict resolution clears review and queues one rebased upsert", async () => {
  const database = new VSUDatabase();
  await database.schedule_conflicts.put({
    key: scopedCourseKey(scope, id), scope, courseId: id,
    local: course("Chosen local"), remote: course("Remote"), serverRevision: 8,
    reviewKind: "conflict",
  });
  const resolution = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "local",
    8,
    undefined,
    {
      mutationId: () => "55555555-5555-4555-8555-555555555555",
      now: () => new Date("2026-02-01T00:00:00.000Z"),
    },
  );
  assert.deepEqual(resolution, { resolved: true });
  assert.equal(await database.schedule_conflicts.count(), 0);
  const mutation = await database.schedule_outbox.where("scope").equals(scope).first();
  assert.equal(mutation?.expectedRevision, 8);
  assert.equal(mutation?.course?.title, "Chosen local");
  await database.delete();
});

test("push conflict pauses the mutation while later pull preserves local review data", async () => {
  const database = new VSUDatabase();
  const laterId = "99999999-9999-4999-8999-999999999999";
  const local = course("Unsynced local");
  const mutation = {
    scope, courseId: id, mutationId, expectedRevision: 2,
    operation: "upsert" as const, course: local,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id), scope, id, course: local, serverRevision: 2,
  });
  await database.schedule_outbox.add(mutation);
  await database.schedule_outbox.add({
    ...mutation,
    sequence: undefined,
    courseId: laterId,
    mutationId: "88888888-8888-4888-8888-888888888888",
    course: { ...local, id: laterId, title: "Later course" },
  });
  const store = createDexieScheduleSyncLocalStore(database);
  await store.recordPushConflict(scope, mutation, {
    kind: "conflict", courseId: id, remote: {
      id, payload: course("Remote"), revision: 3, serverVersion: 3,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  });
  await store.applyPull(scope, [{
    id, payload: course("Remote"), revision: 3, serverVersion: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }], 3, resolvePulledRow);
  assert.equal(await store.pendingCount(scope), 1);
  assert.deepEqual(
    (await store.listOutbox(scope)).map(({ courseId }) => courseId),
    [laterId],
  );
  assert.equal((await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)))?.course.title, "Unsynced local");
  assert.equal((await store.reviewCounts(scope)).conflicts, 1);
  assert.equal(
    (await database.schedule_conflicts.get(scopedCourseKey(scope, id)))?.remote?.title,
    "Remote",
  );
  await database.delete();
});

test("stale pull cannot regress an advanced cursor or apply its rows", async () => {
  const database = new VSUDatabase();
  await database.schedule_sync_state.put({ scope, cursor: 10 });
  const store = createDexieScheduleSyncLocalStore(database);
  await assert.rejects(store.applyPull(scope, [{
    id, payload: course("Stale"), revision: 1, serverVersion: 5,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }], 5, resolvePulledRow), /stale/i);
  assert.equal(await store.cursorFor(scope), 10);
  assert.equal(await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)), undefined);
  await database.delete();
});

test("a repaired valid row clears its prior quarantine metadata", async () => {
  const database = new VSUDatabase();
  const store = createDexieScheduleSyncLocalStore(database);
  await store.applyPull(scope, [{
    id, payload: { malformed: true }, revision: 1, serverVersion: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }], 1, resolvePulledRow);
  await store.applyPull(scope, [{
    id, payload: course("Repaired"), revision: 2, serverVersion: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }], 2, resolvePulledRow);
  assert.deepEqual(await store.reviewCounts(scope), { conflicts: 0, quarantined: 0 });
  await database.delete();
});

test("choosing local after a repository edit keeps the newer canonical edit", async () => {
  const database = new VSUDatabase();
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id), scope, id,
    course: course("Old local"), serverRevision: 2,
  });
  await database.schedule_conflicts.put({
    key: scopedCourseKey(scope, id), scope, courseId: id,
    local: course("Old local"), remote: course("Remote V2"),
    serverRevision: 2, reviewKind: "conflict",
  });
  const repository = new ScheduleRepository(
    scope,
    () => createDexieScopedScheduleStore(database),
    {
      mutationId: () => "77777777-7777-4777-8777-777777777777",
      now: () => new Date("2026-02-01T00:00:00.000Z"),
    },
  );
  await repository.put(course("Newer local edit"));
  const resolution = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "local",
    2,
    undefined,
    {
      mutationId: () => "88888888-8888-4888-8888-888888888888",
      now: () => new Date("2026-02-02T00:00:00.000Z"),
    },
  );
  assert.deepEqual(resolution, { resolved: true });
  const row = await database.schedule_scoped_courses.get(scopedCourseKey(scope, id));
  const pending = await database.schedule_outbox.where("scope").equals(scope).first();
  assert.equal(row?.course.title, "Newer local edit");
  assert.equal(pending?.course?.title, "Newer local edit");
  assert.equal(pending?.expectedRevision, 2);
  await database.delete();
});

test("stale conflict resolution is rejected without applying when a newer cloud revision arrives underneath", async () => {
  const database = new VSUDatabase();
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id), scope, id,
    course: course("Local"), serverRevision: 1,
  });
  await database.schedule_conflicts.put({
    key: scopedCourseKey(scope, id), scope, courseId: id,
    local: course("Local"), remote: course("Remote V2"),
    serverRevision: 2, reviewKind: "conflict",
  });
  const store = createDexieScheduleSyncLocalStore(database);
  await store.applyPull(scope, [{
    id, payload: course("Remote V3"), revision: 3, serverVersion: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
  }], 3, resolvePulledRow);

  // Attempting to resolve against the stale revision 2 shown earlier must be rejected.
  const stale = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "remote",
    2,
  );
  assert.deepEqual(stale, { resolved: false, reason: "stale-review" });
  assert.equal((await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)))?.course.title, "Local");
  assert.equal((await database.schedule_conflicts.get(scopedCourseKey(scope, id)))?.serverRevision, 3);

  // Re-resolving against the refreshed revision 3 succeeds cleanly.
  const fresh = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "remote",
    3,
  );
  assert.deepEqual(fresh, { resolved: true });
  const row = await database.schedule_scoped_courses.get(scopedCourseKey(scope, id));
  assert.equal(row?.course.title, "Remote V3");
  assert.equal(row?.serverRevision, 3);
  assert.equal(await store.cursorFor(scope), 3);
  assert.equal(await database.schedule_outbox.where("scope").equals(scope).count(), 0);

  // Attempting to resolve after the review is gone also returns stale-review.
  const missing = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "remote",
    3,
  );
  assert.deepEqual(missing, { resolved: false, reason: "stale-review" });
  await database.delete();
});

test("poison pull cannot replace an existing valid conflict snapshot", async () => {
  for (const payload of [
    { ...course("Wrong identity"), id: "99999999-9999-4999-8999-999999999999" },
    { ...course("Invalid semantics"), meetings: [] },
  ]) {
    const database = new VSUDatabase();
    await database.schedule_scoped_courses.put({
      key: scopedCourseKey(scope, id), scope, id,
      course: course("Local"), serverRevision: 1,
    });
    await database.schedule_conflicts.put({
      key: scopedCourseKey(scope, id), scope, courseId: id,
      local: course("Local"), remote: course("Valid remote V2"),
      serverRevision: 2, reviewKind: "conflict",
    });
    const store = createDexieScheduleSyncLocalStore(database);
    await store.applyPull(scope, [{
      id, payload, revision: 3, serverVersion: 3,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
    }], 3, resolvePulledRow);
    const review = await database.schedule_conflicts.get(scopedCourseKey(scope, id));
    assert.equal(review?.remote?.title, "Valid remote V2");
    assert.equal(review?.serverRevision, 2);
    assert.equal((await store.reviewCounts(scope)).quarantined, 1);
    assert.equal(
      (await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)))?.course.title,
      "Local",
    );
    await resolveDexieScheduleReview(
      database,
      scope,
      scopedCourseKey(scope, id),
      "remote",
      2,
    );
    const selected = await database.schedule_scoped_courses.get(scopedCourseKey(scope, id));
    assert.equal(selected?.id, id);
    assert.equal(selected?.course.id, id);
    assert.equal(selected?.course.title, "Valid remote V2");
    await database.delete();
  }
});

test("review resolution permits the 200th active course but atomically rejects the 201st", async () => {
  for (const existingCount of [199, 200]) {
    const database = new VSUDatabase();
    const rows = Array.from({ length: existingCount }, (_, index) => {
      const courseId = `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
      return {
        key: scopedCourseKey(scope, courseId),
        scope,
        id: courseId,
        course: { ...course("Existing"), id: courseId },
      };
    });
    await database.schedule_scoped_courses.bulkAdd(rows);
    await database.schedule_conflicts.put({
      key: scopedCourseKey(scope, id), scope, courseId: id,
      remote: course("Reviewed remote"), serverRevision: 4,
      reviewKind: "conflict",
    });
    const resolution = resolveDexieScheduleReview(
      database,
      scope,
      scopedCourseKey(scope, id),
      "remote",
      4,
    );
    if (existingCount === 199) {
      await resolution;
      assert.equal(
        await database.schedule_scoped_courses.where("scope").equals(scope).count(),
        200,
      );
      assert.equal(await database.schedule_conflicts.count(), 0);
    } else {
      await assert.rejects(resolution, /course limit/i);
      assert.equal(
        await database.schedule_scoped_courses.where("scope").equals(scope).count(),
        200,
      );
      assert.equal(await database.schedule_conflicts.count(), 1);
      assert.equal(
        await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)),
        undefined,
      );
    }
    await database.delete();
  }
});

test("push conflict without confirmed cloud record never fabricates remoteDeleted or drops outbox", async () => {
  const database = new VSUDatabase();
  const local = course("Local edit preserved");
  const mutation = {
    scope,
    courseId: id,
    mutationId,
    expectedRevision: 4,
    operation: "upsert" as const,
    course: local,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id),
    scope,
    id,
    course: local,
    serverRevision: 4,
  });
  await database.schedule_outbox.add(mutation);
  const store = createDexieScheduleSyncLocalStore(database);
  await store.recordPushConflict(scope, mutation, {
    kind: "conflict",
    courseId: id,
    remote: undefined,
  });

  // No conflict row should be fabricated, local course and outbox stay intact.
  assert.equal(await database.schedule_conflicts.get(scopedCourseKey(scope, id)), undefined);
  assert.equal(await database.schedule_outbox.where("scope").equals(scope).count(), 1);
  assert.equal(
    (await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)))?.course.title,
    "Local edit preserved",
  );
  await database.delete();
});

test("push conflict with confirmed server tombstone records remoteDeleted: true and is resolvable", async () => {
  const database = new VSUDatabase();
  const local = course("Local edit on deleted remote");
  const mutation = {
    scope,
    courseId: id,
    mutationId,
    expectedRevision: 4,
    operation: "upsert" as const,
    course: local,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await database.schedule_scoped_courses.put({
    key: scopedCourseKey(scope, id),
    scope,
    id,
    course: local,
    serverRevision: 4,
  });
  await database.schedule_outbox.add(mutation);
  const store = createDexieScheduleSyncLocalStore(database);
  await store.recordPushConflict(scope, mutation, {
    kind: "conflict",
    courseId: id,
    remote: {
      id,
      payload: null,
      revision: 5,
      serverVersion: 5,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      deletedAt: "2026-01-02T00:00:00.000Z",
    },
  });

  const stored = await database.schedule_conflicts.get(scopedCourseKey(scope, id));
  assert.equal(stored?.remote, undefined);
  assert.equal(stored?.remoteDeleted, true);
  assert.equal(stored?.serverRevision, 5);
  assert.equal(stored?.local?.title, "Local edit on deleted remote");
  assert.equal(await database.schedule_outbox.where("scope").equals(scope).count(), 0);

  // Resolving as "remote" with matching expectedServerRevision honors the cloud deletion
  const resolution = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "remote",
    5,
  );
  assert.deepEqual(resolution, { resolved: true });
  assert.equal(await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)), undefined);
  assert.equal(await database.schedule_conflicts.count(), 0);
  await database.delete();
});

test("local deletion vs remote edit records localDeleted, preserves it across pull, and resolves local deletion", async () => {
  const database = new VSUDatabase();
  const deleteMutation = {
    scope,
    courseId: id,
    mutationId,
    expectedRevision: 4,
    operation: "delete" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  await database.schedule_outbox.add(deleteMutation);
  const store = createDexieScheduleSyncLocalStore(database);

  await store.recordPushConflict(scope, deleteMutation, {
    kind: "conflict",
    courseId: id,
    remote: {
      id,
      payload: course("Remote edit V5"),
      revision: 5,
      serverVersion: 5,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    },
  });

  // Outbox mutation was cleared on push conflict; conflict row must record localDeleted: true
  assert.equal(await database.schedule_outbox.where("scope").equals(scope).count(), 0);
  const storedAfterPush = await database.schedule_conflicts.get(scopedCourseKey(scope, id));
  assert.equal(storedAfterPush?.local, undefined);
  assert.equal(storedAfterPush?.localDeleted, true);
  assert.equal(storedAfterPush?.remote?.title, "Remote edit V5");
  assert.equal(storedAfterPush?.serverRevision, 5);

  // Subsequent pull updating the existing conflict preserves localDeleted: true and advances serverRevision
  await store.applyPull(scope, [{
    id,
    payload: course("Remote edit V6"),
    revision: 6,
    serverVersion: 6,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
  }], 6, resolvePulledRow);

  const storedAfterPull = await database.schedule_conflicts.get(scopedCourseKey(scope, id));
  assert.equal(storedAfterPull?.localDeleted, true);
  assert.equal(storedAfterPull?.remote?.title, "Remote edit V6");
  assert.equal(storedAfterPull?.serverRevision, 6);

  // Resolving as "local" deletes courseKey and queues a rebased delete mutation
  const resolution = await resolveDexieScheduleReview(
    database,
    scope,
    scopedCourseKey(scope, id),
    "local",
    6,
    undefined,
    {
      mutationId: () => "66666666-6666-4666-8666-666666666666",
      now: () => new Date("2026-02-05T00:00:00.000Z"),
    },
  );
  assert.deepEqual(resolution, { resolved: true });

  assert.equal(await database.schedule_conflicts.count(), 0);
  assert.equal(await database.schedule_scoped_courses.get(scopedCourseKey(scope, id)), undefined);
  const queued = await database.schedule_outbox.where("scope").equals(scope).first();
  assert.equal(queued?.operation, "delete");
  assert.equal(queued?.courseId, id);
  assert.equal(queued?.expectedRevision, 6);
  assert.equal(queued?.course, undefined);
  await database.delete();
});

test("getLocalConflictFingerprint is deterministic across key insertion order", () => {
  const first = course("Same");
  const reordered: ScheduleCourse = {
    updatedAt: first.updatedAt,
    createdAt: first.createdAt,
    meetings: first.meetings,
    color: first.color,
    title: first.title,
    code: first.code,
    id: first.id,
  };
  assert.equal(
    getLocalConflictFingerprint({ local: first, localDeleted: false }),
    getLocalConflictFingerprint({ local: reordered }),
  );
  assert.notEqual(
    getLocalConflictFingerprint({ local: first }),
    getLocalConflictFingerprint({ localDeleted: true }),
  );
});

test("concurrent local edit from another tab is never silently discarded when resolving conflict", async () => {
  const database = new VSUDatabase();
  const key = scopedCourseKey(scope, id);
  const originalLocal = course("Original local");
  const remoteCourse = course("Remote V2");

  await database.schedule_scoped_courses.put({
    key,
    scope,
    id,
    course: originalLocal,
    serverRevision: 1,
  });
  await database.schedule_conflicts.put({
    key,
    scope,
    courseId: id,
    local: originalLocal,
    remote: remoteCourse,
    serverRevision: 2,
    reviewKind: "conflict",
  });

  // Tab 1 opens the conflict dialog and captures the fingerprint of the displayed local state.
  const openedReview = await database.schedule_conflicts.get(key);
  assert(openedReview);
  const staleFingerprint = getLocalConflictFingerprint(openedReview);

  // Tab 2 edits the same course in IndexedDB before Tab 1 confirms "Keep cloud version".
  const tab2Repository = new ScheduleRepository(
    scope,
    () => createDexieScopedScheduleStore(database),
    {
      mutationId: () => "77777777-7777-4777-8777-777777777777",
      now: () => new Date("2026-02-03T00:00:00.000Z"),
    },
  );
  await tab2Repository.put(course("Tab 2 newer edit"));

  // Tab 1 attempts to choose "remote" using its stale dialog fingerprint -> must reject!
  const staleRemoteOutcome = await resolveDexieScheduleReview(
    database,
    scope,
    key,
    "remote",
    2,
    staleFingerprint,
  );
  assert.deepEqual(staleRemoteOutcome, { resolved: false, reason: "stale-review" });

  // Tab 2's newer local edit and outbox mutation MUST remain completely intact.
  const survivingRow = await database.schedule_scoped_courses.get(key);
  const survivingOutbox = await database.schedule_outbox
    .where("[scope+courseId]")
    .equals([scope, id])
    .first();
  assert.equal(survivingRow?.course.title, "Tab 2 newer edit");
  assert.equal(survivingOutbox?.operation, "upsert");
  assert.equal(survivingOutbox?.course?.title, "Tab 2 newer edit");

  // Stored conflict snapshot is refreshed with Tab 2's edit so the user can review and decide again.
  const refreshedReview = await database.schedule_conflicts.get(key);
  assert.equal(refreshedReview?.local?.title, "Tab 2 newer edit");
  assert.equal(refreshedReview?.localDeleted, undefined);

  // Re-confirming "remote" against the refreshed fingerprint now resolves cleanly.
  assert(refreshedReview);
  const freshOutcome = await resolveDexieScheduleReview(
    database,
    scope,
    key,
    "remote",
    2,
    getLocalConflictFingerprint(refreshedReview),
  );
  assert.deepEqual(freshOutcome, { resolved: true });
  assert.equal((await database.schedule_scoped_courses.get(key))?.course.title, "Remote V2");
  assert.equal(await database.schedule_conflicts.count(), 0);
  await database.delete();
});

test("concurrent local deletion from another tab triggers stale-review and refreshes conflict to localDeleted", async () => {
  const database = new VSUDatabase();
  const key = scopedCourseKey(scope, id);
  const originalLocal = course("Original local");
  const remoteCourse = course("Remote V2");

  await database.schedule_scoped_courses.put({
    key,
    scope,
    id,
    course: originalLocal,
    serverRevision: 1,
  });
  await database.schedule_conflicts.put({
    key,
    scope,
    courseId: id,
    local: originalLocal,
    remote: remoteCourse,
    serverRevision: 2,
    reviewKind: "conflict",
  });

  const openedReview = await database.schedule_conflicts.get(key);
  assert(openedReview);
  const staleFingerprint = getLocalConflictFingerprint(openedReview);

  // Tab 2 deletes the course after Tab 1 opened the dialog.
  const tab2Repository = new ScheduleRepository(
    scope,
    () => createDexieScopedScheduleStore(database),
    {
      mutationId: () => "88888888-8888-4888-8888-888888888888",
      now: () => new Date("2026-02-04T00:00:00.000Z"),
    },
  );
  await tab2Repository.remove(id);

  // Tab 1 attempts to resolve using stale fingerprint -> must reject without resurrecting.
  const staleOutcome = await resolveDexieScheduleReview(
    database,
    scope,
    key,
    "local",
    2,
    staleFingerprint,
  );
  assert.deepEqual(staleOutcome, { resolved: false, reason: "stale-review" });
  assert.equal(await database.schedule_scoped_courses.get(key), undefined);

  const refreshedReview = await database.schedule_conflicts.get(key);
  assert.equal(refreshedReview?.local, undefined);
  assert.equal(refreshedReview?.localDeleted, true);

  // Re-confirming "local" against refreshed deletion fingerprint queues a rebased delete.
  assert(refreshedReview);
  const freshOutcome = await resolveDexieScheduleReview(
    database,
    scope,
    key,
    "local",
    2,
    getLocalConflictFingerprint(refreshedReview),
    {
      mutationId: () => "99999999-9999-4999-8999-999999999999",
      now: () => new Date("2026-02-05T00:00:00.000Z"),
    },
  );
  assert.deepEqual(freshOutcome, { resolved: true });
  assert.equal(await database.schedule_scoped_courses.get(key), undefined);
  const queued = await database.schedule_outbox.where("scope").equals(scope).first();
  assert.equal(queued?.operation, "delete");
  assert.equal(queued?.expectedRevision, 2);
  await database.delete();
});
