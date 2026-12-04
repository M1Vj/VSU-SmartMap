import { randomUUID } from "node:crypto";

import { isValidListingPhotoNamespacePath } from "@/lib/boarding-houses/owner-security";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";

const LISTING_PHOTO_BUCKET = "boarding-house-photos";
const DEFAULT_BATCH_SIZE = 25;
const MAX_BATCH_SIZE = 100;
const DEFAULT_MIN_AGE_MINUTES = 5;
const DEFAULT_STAGED_MIN_AGE_MINUTES = 15;

type ServiceClient = ReturnType<typeof getSupabaseServiceRoleClient>;

type StorageRemovalError = {
  message?: string;
  status?: number;
  statusCode?: number;
  code?: string;
};

type ClaimedWriteOperationRow = {
  operation_id: string;
  listing_id: string;
  actor_id?: string | null;
  commit_outcome: "committed" | "aborted" | string;
  staged_paths: string[] | null;
  retired_paths: string[] | null;
  created_at: string;
};

export class ListingWriteRecoveryError extends Error {
  constructor() {
    super("Unable to reconcile owner listing write operations.");
    this.name = "ListingWriteRecoveryError";
  }
}

function boundedBatchSize(value?: number) {
  if (!Number.isInteger(value) || !value || value < 1) return DEFAULT_BATCH_SIZE;
  return Math.min(value, MAX_BATCH_SIZE);
}

function isMissingObjectError(error: StorageRemovalError) {
  return (
    error.status === 404
    || error.statusCode === 404
    || error.code?.toLowerCase() === "not_found"
    || error.message?.toLowerCase().includes("not found") === true
  );
}

/**
 * Validates candidate retired listing photo paths against both:
 * 1. Strict `<listingId>/(rooms/)?<safe-image-name>` namespace ownership, AND
 * 2. Live DB reference checks across `boarding_house_listings`,
 *    `boarding_house_photos`, and `boarding_house_offerings`.
 *
 * Out-of-namespace paths are quarantined (never deleted), and any DB reference
 * query error fails closed so live media cannot be destroyed.
 */
export async function filterSafeRetiredListingPaths({
  serviceClient,
  listingId,
  candidatePaths,
}: {
  serviceClient: ServiceClient;
  listingId: string;
  candidatePaths: readonly (string | null | undefined)[];
}): Promise<
  | {
      ok: true;
      safeToDelete: string[];
      quarantined: string[];
      stillReferenced: string[];
    }
  | {
      ok: false;
      safeToDelete: [];
      quarantined: string[];
      stillReferenced: [];
    }
> {
  const uniqueCandidates = Array.from(
    new Set(
      candidatePaths.filter(
        (path): path is string => typeof path === "string" && path.length > 0,
      ),
    ),
  );

  const inNamespace: string[] = [];
  const quarantined: string[] = [];
  for (const path of uniqueCandidates) {
    if (isValidListingPhotoNamespacePath(path, listingId)) {
      inNamespace.push(path);
    } else {
      quarantined.push(path);
    }
  }

  if (inNamespace.length === 0) {
    return { ok: true, safeToDelete: [], quarantined, stillReferenced: [] };
  }

  try {
    const [listingsRef, photosRef, offeringsRef] = await Promise.all([
      serviceClient
        .from("boarding_house_listings")
        .select("thumbnail_url")
        .in("thumbnail_url", inNamespace),
      serviceClient
        .from("boarding_house_photos")
        .select("storage_path")
        .in("storage_path", inNamespace),
      serviceClient
        .from("boarding_house_offerings")
        .select("image_path")
        .in("image_path", inNamespace),
    ]);

    if (listingsRef.error || photosRef.error || offeringsRef.error) {
      return { ok: false, safeToDelete: [], quarantined, stillReferenced: [] };
    }

    const referenced = new Set<string>();
    const listingRows = Array.isArray(listingsRef.data)
      ? listingsRef.data
      : listingsRef.data
        ? [listingsRef.data]
        : [];
    for (const row of listingRows as Array<{ thumbnail_url?: string | null }>) {
      if (typeof row?.thumbnail_url === "string" && row.thumbnail_url.length > 0) {
        referenced.add(row.thumbnail_url);
      }
    }

    const photoRows = Array.isArray(photosRef.data) ? photosRef.data : [];
    for (const row of photoRows as Array<{ storage_path?: string | null }>) {
      if (typeof row?.storage_path === "string" && row.storage_path.length > 0) {
        referenced.add(row.storage_path);
      }
    }

    const offeringRows = Array.isArray(offeringsRef.data) ? offeringsRef.data : [];
    for (const row of offeringRows as Array<{ image_path?: string | null }>) {
      if (typeof row?.image_path === "string" && row.image_path.length > 0) {
        referenced.add(row.image_path);
      }
    }

    const safeToDelete: string[] = [];
    const stillReferenced: string[] = [];
    for (const path of inNamespace) {
      if (referenced.has(path)) {
        stillReferenced.push(path);
      } else {
        safeToDelete.push(path);
      }
    }

    return { ok: true, safeToDelete, quarantined, stillReferenced };
  } catch {
    return { ok: false, safeToDelete: [], quarantined, stillReferenced: [] };
  }
}

async function releaseListingWriteOperationClaim(
  client: ServiceClient,
  operationId: string,
  claimToken: string,
): Promise<void> {
  try {
    await client.rpc("release_owner_listing_write_operation_cleanup", {
      p_operation_id: operationId,
      p_claim_token: claimToken,
    });
  } catch {
    // Best-effort release; 15-minute lease expires safely if release fails.
  }
}

/**
 * Durable recovery consumer for `owner_listing_write_operations`:
 * 1. Acquires mutually exclusive cleanup claims FIRST via
 *    `claim_owner_listing_write_operation_cleanup` (which atomically fences
 *    abandoned `'pending'` operations to `'aborted'` under the exact same row
 *    lock used by `update_owner_listing_atomic`) BEFORE any Storage side effect.
 * 2. `committed`: validates `<listingId>/` namespace & live DB references and
 *    removes unreferenced `retired_paths`.
 * 3. `aborted`: validates `<listingId>/` namespace & live DB references and
 *    removes unreferenced `staged_paths`.
 * 4. Calls `complete_owner_listing_write_operation_cleanup` on clean removal or
 *    `release_owner_listing_write_operation_cleanup` on any failure so another
 *    worker can safely retry.
 */
export async function reconcilePendingOwnerListingWriteOperations(options?: {
  client?: ServiceClient;
  now?: Date;
  minAgeMinutes?: number;
  stagedMinAgeMinutes?: number;
  batchSize?: number;
}) {
  const now = options?.now ?? new Date();
  if (Number.isNaN(now.getTime())) throw new ListingWriteRecoveryError();
  if (
    !options?.client
    && (
      !process.env.NEXT_PUBLIC_SUPABASE_URL
      || !process.env.SUPABASE_SERVICE_ROLE_KEY
    )
  ) {
    throw new ListingWriteRecoveryError();
  }

  const client = options?.client ?? getSupabaseServiceRoleClient();
  const graceMinutes =
    typeof options?.minAgeMinutes === "number" && options.minAgeMinutes >= 0
      ? options.minAgeMinutes
      : DEFAULT_MIN_AGE_MINUTES;
  const stagedGraceMinutes =
    typeof options?.stagedMinAgeMinutes === "number" && options.stagedMinAgeMinutes >= 0
      ? options.stagedMinAgeMinutes
      : DEFAULT_STAGED_MIN_AGE_MINUTES;
  const nowIso = now.toISOString();
  const limit = boundedBatchSize(options?.batchSize);
  const claimToken = randomUUID();

  const { data, error } = await client.rpc(
    "claim_owner_listing_write_operation_cleanup",
    {
      p_now: nowIso,
      p_grace_interval: `${graceMinutes} minutes`,
      p_staged_grace_interval: `${stagedGraceMinutes} minutes`,
      p_claim_token: claimToken,
      p_limit: limit,
    },
  );

  if (error) throw new ListingWriteRecoveryError();

  const rows = ((data ?? []) as ClaimedWriteOperationRow[]).slice(0, MAX_BATCH_SIZE);
  let reconciled = 0;
  let retry = 0;
  let quarantinedPaths = 0;

  for (const op of rows) {
    if (op.commit_outcome !== "committed" && op.commit_outcome !== "aborted") {
      await releaseListingWriteOperationClaim(client, op.operation_id, claimToken);
      retry += 1;
      continue;
    }

    const candidatePaths =
      op.commit_outcome === "committed"
        ? (op.retired_paths ?? [])
        : (op.staged_paths ?? []);

    const filtered = await filterSafeRetiredListingPaths({
      serviceClient: client,
      listingId: op.listing_id,
      candidatePaths,
    });
    quarantinedPaths += filtered.quarantined.length;

    if (!filtered.ok) {
      await releaseListingWriteOperationClaim(client, op.operation_id, claimToken);
      retry += 1;
      continue;
    }

    if (filtered.safeToDelete.length > 0) {
      let removeError: StorageRemovalError | null = null;
      try {
        const result = await client.storage
          .from(LISTING_PHOTO_BUCKET)
          .remove(filtered.safeToDelete);
        removeError = result.error as StorageRemovalError | null;
      } catch {
        removeError = { message: "storage removal threw" };
      }

      if (removeError && !isMissingObjectError(removeError)) {
        await releaseListingWriteOperationClaim(client, op.operation_id, claimToken);
        retry += 1;
        continue;
      }
    }

    let completeError: unknown = null;
    let completed = false;
    try {
      const completeResult = await client.rpc(
        "complete_owner_listing_write_operation_cleanup",
        {
          p_operation_id: op.operation_id,
          p_claim_token: claimToken,
          p_now: nowIso,
        },
      );
      completeError = completeResult.error;
      completed = completeResult.data === true;
    } catch (thrown) {
      completeError = thrown;
      completed = false;
    }

    if (completeError || !completed) {
      await releaseListingWriteOperationClaim(client, op.operation_id, claimToken);
      retry += 1;
      continue;
    }

    reconciled += 1;
  }

  return {
    scanned: rows.length,
    reclaimed: reconciled,
    reconciled,
    retry,
    quarantinedPaths,
  };
}
