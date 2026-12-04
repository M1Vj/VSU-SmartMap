import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import {
  VERIFICATION_DOCUMENT_BUCKET,
  isValidOwnerVerificationDocumentBinding,
} from "@/lib/storage/verification-document-path";

const MAX_BATCH_SIZE = 100;

type ServiceClient = ReturnType<typeof getSupabaseServiceRoleClient>;
type StorageRemovalError = {
  message?: string;
  status?: number;
  statusCode?: number;
  code?: string;
};

type VerificationDocumentClaim = {
  id: string;
  user_id?: string | null;
  application_id?: string | null;
  storage_bucket: string;
  storage_path: string;
  claim_token: string;
};

export type SignableVerificationDocumentRow = {
  id: string;
  application_id: string;
  user_id: string;
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
  size_bytes: number;
  upload_state?: string | null;
};

export type SignedVerificationDocument = {
  id: string;
  filename: string;
  sizeBytes: number;
  url: string | null;
};

export class VerificationDocumentCleanupError extends Error {
  constructor() {
    super("Unable to reclaim verification documents.");
    this.name = "VerificationDocumentCleanupError";
  }
}

function boundedBatchSize(value?: number) {
  if (!Number.isInteger(value) || !value || value < 1) return MAX_BATCH_SIZE;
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

export async function reclaimExpiredVerificationDocuments(options?: {
  client?: ServiceClient;
  now?: Date;
  batchSize?: number;
}) {
  const now = options?.now ?? new Date();
  if (Number.isNaN(now.getTime())) throw new VerificationDocumentCleanupError();
  if (
    !options?.client
    && (
      !process.env.NEXT_PUBLIC_SUPABASE_URL
      || !process.env.SUPABASE_SERVICE_ROLE_KEY
    )
  ) {
    throw new VerificationDocumentCleanupError();
  }

  const client = options?.client ?? getSupabaseServiceRoleClient();
  const nowIso = now.toISOString();
  const limit = boundedBatchSize(options?.batchSize);
  const { data, error } = await client.rpc("claim_expired_verification_documents", {
    p_now: nowIso,
    p_limit: limit,
    p_lease_seconds: 15 * 60,
  });
  if (error) throw new VerificationDocumentCleanupError();

  const rows = (data ?? []) as VerificationDocumentClaim[];
  let reclaimed = 0;
  let retry = 0;
  let quarantined = 0;

  for (const row of rows.slice(0, MAX_BATCH_SIZE)) {
    if (
      !isValidOwnerVerificationDocumentBinding({
        storageBucket: row.storage_bucket,
        storagePath: row.storage_path,
        userId: row.user_id,
        applicationId: row.application_id,
      })
    ) {
      await client.rpc("release_verification_document_deletion", {
        p_document_id: row.id,
        p_claim_token: row.claim_token,
      });
      if (typeof client.from === "function") {
        try {
          await client
            .from("owner_verification_documents")
            .update({ upload_state: "quarantined", uploaded_at: null })
            .eq("id", row.id);
        } catch {
          // Best-effort quarantine update; Storage object was never touched.
        }
      }
      quarantined += 1;
      retry += 1;
      continue;
    }

    const { error: storageError } = await client.storage
      .from(VERIFICATION_DOCUMENT_BUCKET)
      .remove([row.storage_path]);
    if (storageError && !isMissingObjectError(storageError)) {
      await client.rpc("release_verification_document_deletion", {
        p_document_id: row.id,
        p_claim_token: row.claim_token,
      });
      retry += 1;
      continue;
    }

    const { data: completed, error: completeError } = await client.rpc(
      "complete_verification_document_deletion",
      {
        p_document_id: row.id,
        p_claim_token: row.claim_token,
      },
    );
    if (completeError || completed !== true) {
      retry += 1;
      continue;
    }
    reclaimed += 1;
  }

  return {
    scanned: Math.min(rows.length, MAX_BATCH_SIZE),
    reclaimed,
    retry,
    quarantined,
  };
}

/**
 * Signs verification documents strictly under the single bucket/user/application/path
 * contract. Any row violating the contract is never signed (url = null) and is
 * quarantined in metadata without deleting any underlying Storage object.
 */
export async function signBoundVerificationDocuments({
  rows,
  applicationUserById,
  signPaths,
  serviceClient,
}: {
  rows: readonly SignableVerificationDocumentRow[];
  applicationUserById: ReadonlyMap<string, string>;
  signPaths: (bucket: string, paths: string[]) => Promise<Array<string | null>>;
  serviceClient?: Pick<ServiceClient, "from">;
}): Promise<Map<string, SignedVerificationDocument[]>> {
  const validRows: SignableVerificationDocumentRow[] = [];
  const invalidRowIdsToQuarantine: string[] = [];
  const result = new Map<string, SignedVerificationDocument[]>();

  for (const row of rows) {
    const expectedUserId = applicationUserById.get(row.application_id);
    const matchesContract =
      Boolean(expectedUserId)
      && row.user_id === expectedUserId
      && row.upload_state !== "quarantined"
      && isValidOwnerVerificationDocumentBinding({
        storageBucket: row.storage_bucket,
        storagePath: row.storage_path,
        userId: expectedUserId,
        applicationId: row.application_id,
      });

    if (!matchesContract) {
      if (row.upload_state !== "quarantined") {
        invalidRowIdsToQuarantine.push(row.id);
      }
      const list = result.get(row.application_id) ?? [];
      list.push({
        id: row.id,
        filename: row.original_filename,
        sizeBytes: row.size_bytes,
        url: null,
      });
      result.set(row.application_id, list);
      continue;
    }

    validRows.push(row);
  }

  if (invalidRowIdsToQuarantine.length > 0 && serviceClient) {
    try {
      await serviceClient
        .from("owner_verification_documents")
        .update({ upload_state: "quarantined", uploaded_at: null })
        .in("id", invalidRowIdsToQuarantine);
    } catch {
      // Best-effort quarantine; unmatched rows were never signed or deleted.
    }
  }

  if (validRows.length > 0) {
    const signedUrls = await signPaths(
      VERIFICATION_DOCUMENT_BUCKET,
      validRows.map((row) => row.storage_path),
    );
    validRows.forEach((row, index) => {
      const list = result.get(row.application_id) ?? [];
      list.push({
        id: row.id,
        filename: row.original_filename,
        sizeBytes: row.size_bytes,
        url: signedUrls[index] ?? null,
      });
      result.set(row.application_id, list);
    });
  }

  return result;
}
