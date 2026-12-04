import { isValidListingPhotoNamespacePath } from "@/lib/boarding-houses/owner-security";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";

const LISTING_PHOTO_BUCKET = "boarding-house-photos";
const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 100;
const DEFAULT_MIN_AGE_MINUTES = 5;

type ServiceClient = ReturnType<typeof getSupabaseServiceRoleClient>;

type StorageRemovalError = {
  message?: string;
  status?: number;
  statusCode?: number;
  code?: string;
};

type PendingWriteOperationStatus = "staged" | "committed" | "aborted";

type PendingWriteOperationRow = {
  operation_id: string;
  listing_id: string;
  status: PendingWriteOperationStatus;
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

/**
 * Durable recovery consumer for pending `owner_listing_write_operations`:
 * - `committed`: verifies `<listingId>/` namespace & live DB references, removes
 *   unreferenced `retired_paths`, and marks `'reconciled'`.
 * - `staged` / `aborted`: verifies `<listingId>/` namespace & live DB references
 *   for `staged_paths` (preserving any path that is live in DB), removes only
 *   confirmed-unreferenced staged objects, and marks `'reconciled'`.
 */
export async function reconcilePendingOwnerListingWriteOperations(options?: {
  client?: ServiceClient;
  now?: Date;
  minAgeMinutes?: number;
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
  const minAgeMinutes =
    typeof options?.minAgeMinutes === "number" && options.minAgeMinutes >= 0
      ? options.minAgeMinutes
      : DEFAULT_MIN_AGE_MINUTES;
  const cutoffIso = new Date(now.getTime() - minAgeMinutes * 60_000).toISOString();
  const nowIso = now.toISOString();
  const limit = boundedBatchSize(options?.batchSize);

  const { data, error } = await client
    .from("owner_listing_write_operations")
    .select("operation_id, listing_id, status, staged_paths, retired_paths, created_at")
    .in("status", ["committed", "staged", "aborted"])
    .lt("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) throw new ListingWriteRecoveryError();

  const rows = ((data ?? []) as PendingWriteOperationRow[]).slice(0, MAX_BATCH_SIZE);
  let reconciled = 0;
  let retry = 0;
  let quarantinedPaths = 0;

  for (const op of rows) {
    const expectedStatus: PendingWriteOperationStatus =
      op.status === "staged" || op.status === "aborted" ? op.status : "committed";
    const candidatePaths =
      expectedStatus === "committed"
        ? (op.retired_paths ?? [])
        : (op.staged_paths ?? []);

    const filtered = await filterSafeRetiredListingPaths({
      serviceClient: client,
      listingId: op.listing_id,
      candidatePaths,
    });
    quarantinedPaths += filtered.quarantined.length;

    if (!filtered.ok) {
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
        retry += 1;
        continue;
      }
    }

    const { error: reconcileError } = await client
      .from("owner_listing_write_operations")
      .update({
        status: "reconciled",
        reconciled_at: nowIso,
      })
      .eq("operation_id", op.operation_id)
      .eq("status", expectedStatus);

    if (reconcileError) {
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
