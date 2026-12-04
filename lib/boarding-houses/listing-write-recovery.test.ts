import assert from "node:assert/strict";
import test, { mock } from "node:test";

const LISTING_ID = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_LISTING_ID = "999e4567-e89b-12d3-a456-426614174999";
const OP_ID = "333e4567-e89b-12d3-a456-426614174333";
const NOW = new Date("2026-12-04T12:00:00.000Z");

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      throw new Error("should not call default client in unit tests");
    },
  },
});

const recoveryModule = import("./listing-write-recovery.ts");

type MockOp = {
  operation_id: string;
  listing_id: string;
  staged_paths?: string[];
  retired_paths: string[];
  created_at: string;
  status: "staged" | "committed" | "aborted" | "reconciled";
  reconciled_at?: string | null;
};

function makeRecoveryClient({
  operations,
  referencedThumbnails = [],
  referencedPhotos = [],
  referencedOfferings = [],
  refError = null,
  storageError = null,
}: {
  operations: MockOp[];
  referencedThumbnails?: string[];
  referencedPhotos?: string[];
  referencedOfferings?: string[];
  refError?: { message: string } | null;
  storageError?: { message: string; statusCode?: number; code?: string } | null;
}) {
  const removedPaths: string[] = [];
  const actions: string[] = [];

  return {
    removedPaths,
    actions,
    operations,
    storage: {
      from(bucket: string) {
        return {
          async remove(paths: string[]) {
            actions.push(`remove:${bucket}:${paths.join(",")}`);
            if (storageError) return { data: null, error: storageError };
            removedPaths.push(...paths);
            return { data: null, error: null };
          },
        };
      },
    },
    from(table: string) {
      let op: "select" | "update" = "select";
      let patch: Record<string, unknown> | null = null;
      const eqFilters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      let ltCutoff: string | null = null;

      const execute = () => {
        if (table === "owner_listing_write_operations") {
          if (op === "select") {
            const allowedStatuses = Array.isArray(inFilters.status)
              ? inFilters.status
              : eqFilters.status !== undefined
                ? [eqFilters.status]
                : [];
            const matched = operations.filter(
              (row) =>
                (allowedStatuses.length === 0 || allowedStatuses.includes(row.status))
                && (!ltCutoff || row.created_at < ltCutoff),
            );
            return { data: matched, error: null };
          }
          if (op === "update" && patch) {
            const target = operations.find(
              (row) =>
                row.operation_id === eqFilters.operation_id
                && row.status === eqFilters.status,
            );
            if (target) {
              target.status = patch.status as MockOp["status"];
              target.reconciled_at = (patch.reconciled_at as string) ?? null;
              actions.push(`reconciled:${target.operation_id}`);
            }
            return { data: null, error: null };
          }
        }
        if (refError) return { data: null, error: refError };
        if (table === "boarding_house_listings") {
          const candidates = (inFilters.thumbnail_url ?? []) as string[];
          return {
            data: referencedThumbnails
              .filter((p) => candidates.includes(p))
              .map((thumbnail_url) => ({ thumbnail_url })),
            error: null,
          };
        }
        if (table === "boarding_house_photos") {
          const candidates = (inFilters.storage_path ?? []) as string[];
          return {
            data: referencedPhotos
              .filter((p) => candidates.includes(p))
              .map((storage_path) => ({ storage_path })),
            error: null,
          };
        }
        if (table === "boarding_house_offerings") {
          const candidates = (inFilters.image_path ?? []) as string[];
          return {
            data: referencedOfferings
              .filter((p) => candidates.includes(p))
              .map((image_path) => ({ image_path })),
            error: null,
          };
        }
        return { data: [], error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        update(value: Record<string, unknown>) {
          op = "update";
          patch = value;
          return builder;
        },
        eq(col: string, value: unknown) {
          eqFilters[col] = value;
          return builder;
        },
        in(col: string, values: unknown[]) {
          inFilters[col] = values;
          return builder;
        },
        lt(_col: string, value: string) {
          ltCutoff = value;
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        then<T1 = unknown, T2 = never>(
          onFulfilled?: ((value: unknown) => T1 | PromiseLike<T1>) | null,
          onRejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
        ) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };
}

test("reconcilePendingOwnerListingWriteOperations removes only in-namespace unreferenced paths and marks operation reconciled", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const safeGallery = `${LISTING_ID}/old-gallery.webp`;
  const safeRoom = `${LISTING_ID}/rooms/old-room.webp`;
  const stillReferenced = `${LISTING_ID}/still-live.webp`;
  const foreignPath = `${OTHER_LISTING_ID}/foreign.webp`;
  const traversalPath = `${LISTING_ID}/../escape.webp`;

  const client = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [safeGallery, safeRoom, stillReferenced, foreignPath, traversalPath],
        created_at: "2026-12-04T11:50:00.000Z",
        status: "committed",
      },
      {
        operation_id: "too-fresh-op",
        listing_id: LISTING_ID,
        retired_paths: [`${LISTING_ID}/fresh.webp`],
        created_at: "2026-12-04T11:58:00.000Z", // < 5 minutes old
        status: "committed",
      },
    ],
    referencedPhotos: [stillReferenced],
  });

  const result = await reconcilePendingOwnerListingWriteOperations({
    client: client as never,
    now: NOW,
  });

  assert.deepEqual(result, {
    scanned: 1,
    reclaimed: 1,
    reconciled: 1,
    retry: 0,
    quarantinedPaths: 2,
  });
  assert.deepEqual(client.removedPaths.sort(), [safeGallery, safeRoom].sort());
  assert.equal(client.operations[0]?.status, "reconciled");
  assert.equal(client.operations[1]?.status, "committed");
});

test("reconcilePendingOwnerListingWriteOperations leaves operation committed when DB reference check or storage removal fails", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const safePath = `${LISTING_ID}/old.webp`;

  const refFailClient = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [safePath],
        created_at: "2026-12-04T11:00:00.000Z",
        status: "committed",
      },
    ],
    refError: { message: "transient db error" },
  });
  const refRes = await reconcilePendingOwnerListingWriteOperations({
    client: refFailClient as never,
    now: NOW,
  });
  assert.equal(refRes.reconciled, 0);
  assert.equal(refRes.retry, 1);
  assert.deepEqual(refFailClient.removedPaths, []);
  assert.equal(refFailClient.operations[0]?.status, "committed");

  const storageFailClient = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [safePath],
        created_at: "2026-12-04T11:00:00.000Z",
        status: "committed",
      },
    ],
    storageError: { message: "503 unavailable", statusCode: 503 },
  });
  const storageRes = await reconcilePendingOwnerListingWriteOperations({
    client: storageFailClient as never,
    now: NOW,
  });
  assert.equal(storageRes.reconciled, 0);
  assert.equal(storageRes.retry, 1);
  assert.equal(storageFailClient.operations[0]?.status, "committed");
});

test("reconcilePendingOwnerListingWriteOperations treats 404 missing objects as already removed and reconciles", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const client = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [`${LISTING_ID}/already-gone.webp`],
        created_at: "2026-12-04T11:00:00.000Z",
        status: "committed",
      },
    ],
    storageError: { message: "Object not found", statusCode: 404 },
  });

  const result = await reconcilePendingOwnerListingWriteOperations({
    client: client as never,
    now: NOW,
  });
  assert.equal(result.reconciled, 1);
  assert.equal(result.retry, 0);
  assert.equal(client.operations[0]?.status, "reconciled");
});

test("reconcilePendingOwnerListingWriteOperations cleans unreferenced staged/aborted uploads while preserving live referenced staged paths", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const orphanedStagedGallery = `${LISTING_ID}/abandoned-stage.webp`;
  const lateCommittedStagedRoom = `${LISTING_ID}/rooms/live-room.webp`;
  const abortedUpload = `${LISTING_ID}/aborted-upload.webp`;
  const foreignStaged = `${OTHER_LISTING_ID}/foreign-staged.webp`;

  const client = makeRecoveryClient({
    operations: [
      {
        operation_id: "op-abandoned-staged",
        listing_id: LISTING_ID,
        staged_paths: [orphanedStagedGallery, lateCommittedStagedRoom, foreignStaged],
        retired_paths: [`${LISTING_ID}/must-not-touch-retired.webp`],
        created_at: "2026-12-04T11:45:00.000Z",
        status: "staged",
      },
      {
        operation_id: "op-aborted",
        listing_id: LISTING_ID,
        staged_paths: [abortedUpload],
        retired_paths: [],
        created_at: "2026-12-04T11:46:00.000Z",
        status: "aborted",
      },
      {
        operation_id: "op-fresh-staged",
        listing_id: LISTING_ID,
        staged_paths: [`${LISTING_ID}/in-flight.webp`],
        retired_paths: [],
        created_at: "2026-12-04T11:58:00.000Z", // inside 5-min grace window
        status: "staged",
      },
    ],
    referencedOfferings: [lateCommittedStagedRoom],
  });

  const result = await reconcilePendingOwnerListingWriteOperations({
    client: client as never,
    now: NOW,
  });

  assert.deepEqual(result, {
    scanned: 2,
    reclaimed: 2,
    reconciled: 2,
    retry: 0,
    quarantinedPaths: 1,
  });
  assert.deepEqual(
    [...client.removedPaths].sort(),
    [abortedUpload, orphanedStagedGallery].sort(),
  );
  assert.equal(client.removedPaths.includes(lateCommittedStagedRoom), false);
  assert.equal(client.removedPaths.includes(foreignStaged), false);
  assert.equal(client.operations[0]?.status, "reconciled");
  assert.equal(client.operations[1]?.status, "reconciled");
  assert.equal(client.operations[2]?.status, "staged");
});
