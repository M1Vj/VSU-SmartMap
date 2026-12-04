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
  actor_id?: string;
  staged_paths?: string[];
  retired_paths: string[];
  created_at: string;
  commit_outcome: "pending" | "committed" | "aborted";
  cleanup_status: "pending" | "claimed" | "reconciled";
  cleanup_claim_token?: string | null;
  cleanup_claimed_at?: string | null;
  reconciled_at?: string | null;
};

function parseMinutes(intervalText: string): number {
  const match = /^(\d+)\s+minutes?$/i.exec(intervalText.trim());
  return match ? Number(match[1]) : 0;
}

function makeRecoveryClient({
  operations,
  referencedThumbnails = [],
  referencedPhotos = [],
  referencedOfferings = [],
  refError = null,
  storageError = null,
  claimError = null,
  completeError = null,
}: {
  operations: MockOp[];
  referencedThumbnails?: string[];
  referencedPhotos?: string[];
  referencedOfferings?: string[];
  refError?: { message: string } | null;
  storageError?: { message: string; statusCode?: number; code?: string } | null;
  claimError?: { message: string } | null;
  completeError?: { message: string } | null;
}) {
  const removedPaths: string[] = [];
  const actions: string[] = [];

  return {
    removedPaths,
    actions,
    operations,
    async rpc(name: string, args: Record<string, unknown>) {
      if (name === "claim_owner_listing_write_operation_cleanup") {
        actions.push(`claim:${String(args.p_claim_token)}`);
        if (claimError) return { data: null, error: claimError };
        const nowMs = Date.parse(String(args.p_now));
        const graceMs = parseMinutes(String(args.p_grace_interval ?? "5 minutes")) * 60_000;
        const stagedGraceMs =
          parseMinutes(String(args.p_staged_grace_interval ?? "15 minutes")) * 60_000;
        const claimToken = String(args.p_claim_token);
        const limit = Number(args.p_limit ?? 25);

        const claimed: Array<Record<string, unknown>> = [];
        for (const row of operations) {
          if (claimed.length >= limit) break;
          const claimableStatus =
            row.cleanup_status === "pending"
            || (row.cleanup_status === "claimed"
              && row.cleanup_claimed_at != null
              && Date.parse(row.cleanup_claimed_at) < nowMs - 15 * 60_000);
          if (!claimableStatus) continue;

          const createdMs = Date.parse(row.created_at);
          const eligibleByAge =
            (row.commit_outcome === "committed" && createdMs < nowMs - graceMs)
            || ((row.commit_outcome === "pending" || row.commit_outcome === "aborted")
              && createdMs < nowMs - stagedGraceMs);
          if (!eligibleByAge) continue;

          if (row.commit_outcome === "pending") {
            row.commit_outcome = "aborted";
          }
          row.cleanup_status = "claimed";
          row.cleanup_claim_token = claimToken;
          row.cleanup_claimed_at = String(args.p_now);
          claimed.push({
            operation_id: row.operation_id,
            listing_id: row.listing_id,
            actor_id: row.actor_id ?? "actor-1",
            commit_outcome: row.commit_outcome,
            staged_paths: row.staged_paths ?? [],
            retired_paths: row.retired_paths ?? [],
            created_at: row.created_at,
          });
        }
        return { data: claimed, error: null };
      }

      if (name === "complete_owner_listing_write_operation_cleanup") {
        actions.push(`complete:${String(args.p_operation_id)}`);
        if (completeError) return { data: false, error: completeError };
        const target = operations.find(
          (row) =>
            row.operation_id === args.p_operation_id
            && row.cleanup_status === "claimed"
            && row.cleanup_claim_token === args.p_claim_token,
        );
        if (!target) return { data: false, error: null };
        target.cleanup_status = "reconciled";
        target.cleanup_claim_token = null;
        target.cleanup_claimed_at = null;
        target.reconciled_at = String(args.p_now);
        return { data: true, error: null };
      }

      if (name === "release_owner_listing_write_operation_cleanup") {
        actions.push(`release:${String(args.p_operation_id)}`);
        const target = operations.find(
          (row) =>
            row.operation_id === args.p_operation_id
            && row.cleanup_status === "claimed"
            && row.cleanup_claim_token === args.p_claim_token,
        );
        if (!target) return { data: false, error: null };
        target.cleanup_status = "pending";
        target.cleanup_claim_token = null;
        target.cleanup_claimed_at = null;
        return { data: true, error: null };
      }

      throw new Error(`Unexpected RPC: ${name}`);
    },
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
      const inFilters: Record<string, unknown[]> = {};

      const execute = () => {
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
        in(col: string, values: unknown[]) {
          inFilters[col] = values;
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

test("reconcilePendingOwnerListingWriteOperations claims FIRST before any storage removal and completes without altering commit_outcome", async () => {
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
        commit_outcome: "committed",
        cleanup_status: "pending",
      },
      {
        operation_id: "too-fresh-op",
        listing_id: LISTING_ID,
        retired_paths: [`${LISTING_ID}/fresh.webp`],
        created_at: "2026-12-04T11:58:00.000Z", // < 5 minutes old
        commit_outcome: "committed",
        cleanup_status: "pending",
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
  // Claim strictly precedes storage removal, which strictly precedes completion!
  const claimIdx = client.actions.findIndex((a) => a.startsWith("claim:"));
  const removeIdx = client.actions.findIndex((a) => a.startsWith("remove:"));
  const completeIdx = client.actions.indexOf(`complete:${OP_ID}`);
  assert.ok(claimIdx === 0 && removeIdx > claimIdx && completeIdx > removeIdx);

  assert.equal(client.operations[0]?.commit_outcome, "committed");
  assert.equal(client.operations[0]?.cleanup_status, "reconciled");
  assert.equal(client.operations[1]?.commit_outcome, "committed");
  assert.equal(client.operations[1]?.cleanup_status, "pending");
});

test("reconcilePendingOwnerListingWriteOperations releases claim on DB reference check or storage removal failure", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const safePath = `${LISTING_ID}/old.webp`;

  const refFailClient = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [safePath],
        created_at: "2026-12-04T11:00:00.000Z",
        commit_outcome: "committed",
        cleanup_status: "pending",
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
  assert.equal(refFailClient.operations[0]?.commit_outcome, "committed");
  assert.equal(refFailClient.operations[0]?.cleanup_status, "pending");
  assert.ok(refFailClient.actions.includes(`release:${OP_ID}`));

  const storageFailClient = makeRecoveryClient({
    operations: [
      {
        operation_id: OP_ID,
        listing_id: LISTING_ID,
        retired_paths: [safePath],
        created_at: "2026-12-04T11:00:00.000Z",
        commit_outcome: "committed",
        cleanup_status: "pending",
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
  assert.equal(storageFailClient.operations[0]?.commit_outcome, "committed");
  assert.equal(storageFailClient.operations[0]?.cleanup_status, "pending");
  assert.ok(storageFailClient.actions.includes(`release:${OP_ID}`));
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
        commit_outcome: "committed",
        cleanup_status: "pending",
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
  assert.equal(client.operations[0]?.commit_outcome, "committed");
  assert.equal(client.operations[0]?.cleanup_status, "reconciled");
});

test("reconcilePendingOwnerListingWriteOperations fences abandoned pending ops to aborted BEFORE deleting staged paths and preserves live references", async () => {
  const { reconcilePendingOwnerListingWriteOperations } = await recoveryModule;
  const orphanedStagedGallery = `${LISTING_ID}/abandoned-stage.webp`;
  const lateCommittedStagedRoom = `${LISTING_ID}/rooms/live-room.webp`;
  const abortedUpload = `${LISTING_ID}/aborted-upload.webp`;
  const foreignStaged = `${OTHER_LISTING_ID}/foreign-staged.webp`;

  const client = makeRecoveryClient({
    operations: [
      {
        operation_id: "op-abandoned-pending",
        listing_id: LISTING_ID,
        staged_paths: [orphanedStagedGallery, lateCommittedStagedRoom, foreignStaged],
        retired_paths: [`${LISTING_ID}/must-not-touch-retired.webp`],
        created_at: "2026-12-04T11:30:00.000Z", // > 15m staged grace
        commit_outcome: "pending",
        cleanup_status: "pending",
      },
      {
        operation_id: "op-aborted",
        listing_id: LISTING_ID,
        staged_paths: [abortedUpload],
        retired_paths: [],
        created_at: "2026-12-04T11:31:00.000Z",
        commit_outcome: "aborted",
        cleanup_status: "pending",
      },
      {
        operation_id: "op-fresh-pending",
        listing_id: LISTING_ID,
        staged_paths: [`${LISTING_ID}/in-flight.webp`],
        retired_paths: [],
        created_at: "2026-12-04T11:50:00.000Z", // inside 15-min staged grace window
        commit_outcome: "pending",
        cleanup_status: "pending",
      },
      {
        operation_id: "op-already-claimed",
        listing_id: LISTING_ID,
        staged_paths: [`${LISTING_ID}/already-claimed.webp`],
        retired_paths: [],
        created_at: "2026-12-04T11:00:00.000Z",
        commit_outcome: "aborted",
        cleanup_status: "claimed",
        cleanup_claim_token: "other-worker-token",
        cleanup_claimed_at: "2026-12-04T11:55:00.000Z", // active lease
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
  assert.equal(client.operations[0]?.commit_outcome, "aborted");
  assert.equal(client.operations[0]?.cleanup_status, "reconciled");
  assert.equal(client.operations[1]?.commit_outcome, "aborted");
  assert.equal(client.operations[1]?.cleanup_status, "reconciled");
  assert.equal(client.operations[2]?.commit_outcome, "pending");
  assert.equal(client.operations[2]?.cleanup_status, "pending");
  assert.equal(client.operations[3]?.cleanup_status, "claimed");
});
