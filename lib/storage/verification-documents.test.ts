import assert from "node:assert/strict";
import test, { mock } from "node:test";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const APPLICATION_ID = "22222222-2222-4222-8222-222222222222";
const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
const CLAIM_TOKEN = "44444444-4444-4444-8444-444444444444";
const PATH = `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-card.pdf`;
const NOW = new Date("2026-07-29T00:00:00.000Z");

const originalEnvironment = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
};

let defaultClientCalls = 0;
mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      defaultClientCalls += 1;
      return retentionClient([]);
    },
  },
});

const cleanupModule = import("./verification-documents.ts");

type ClaimRow = {
  id: string;
  user_id?: string | null;
  application_id?: string | null;
  storage_bucket: string;
  storage_path: string;
  claim_token: string;
  upload_state?: string | null;
  cleanup_absence_checks?: number | null;
  cleanup_last_checked_at?: string | null;
  upload_started_at?: string | null;
  created_at?: string | null;
};

function retentionClient(
  rows: ClaimRow[],
  options?: {
    claimError?: boolean;
    storageError?: { message?: string; statusCode?: number; code?: string };
    storageThrows?: Error;
    removedData?: unknown;
    completeResult?: boolean;
    completeError?: boolean;
  },
) {
  const actions: string[] = [];
  return {
    actions,
    async rpc(name: string, parameters: Record<string, unknown>) {
      if (name === "claim_expired_verification_documents") {
        actions.push(`claim:${parameters.p_now}:${parameters.p_limit}:${parameters.p_lease_seconds}`);
        return {
          data: options?.claimError ? null : rows.slice(0, Number(parameters.p_limit)),
          error: options?.claimError ? { message: "private claim detail" } : null,
        };
      }
      if (name === "complete_verification_document_deletion") {
        const suffix =
          "p_object_confirmed_removed" in parameters
            ? `:${String(parameters.p_object_confirmed_removed)}`
            : "";
        actions.push(`complete:${parameters.p_document_id}:${parameters.p_claim_token}${suffix}`);
        return {
          data: options?.completeResult ?? true,
          error: options?.completeError ? { message: "private completion detail" } : null,
        };
      }
      if (name === "record_verification_document_absence_check") {
        actions.push(`absence:${parameters.p_document_id}:${parameters.p_claim_token}:${parameters.p_now}`);
        return { data: true, error: null };
      }
      if (name === "release_verification_document_deletion") {
        actions.push(`release:${parameters.p_document_id}:${parameters.p_claim_token}`);
        return { data: true, error: null };
      }
      throw new Error(`unexpected RPC ${name}`);
    },
    from(table: string) {
      return {
        update(patch: Record<string, unknown>) {
          return {
            async eq(col: string, value: unknown) {
              actions.push(`update:${table}:${col}=${String(value)}:${String(patch.upload_state)}`);
              return { error: null };
            },
            async in(col: string, values: unknown[]) {
              actions.push(`update:${table}:${col}=${values.join(",")}:${String(patch.upload_state)}`);
              return { error: null };
            },
          };
        },
      };
    },
    storage: {
      from(bucket: string) {
        return {
          async remove(paths: string[]) {
            actions.push(`remove:${bucket}/${paths[0]}`);
            if (options?.storageThrows) throw options.storageThrows;
            return {
              data: options?.removedData ?? null,
              error: options?.storageError ?? null,
            };
          },
        };
      },
    },
  };
}

function row(overrides: Partial<ClaimRow> = {}): ClaimRow {
  return {
    id: DOCUMENT_ID,
    user_id: USER_ID,
    application_id: APPLICATION_ID,
    storage_bucket: "boarding-house-verification",
    storage_path: PATH,
    claim_token: CLAIM_TOKEN,
    ...overrides,
  };
}

function reset() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project-ref.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  defaultClientCalls = 0;
}

test.beforeEach(reset);
test.after(() => {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test("fails closed before client creation when service credentials or time are invalid", async () => {
  const { reclaimExpiredVerificationDocuments, VerificationDocumentCleanupError } =
    await cleanupModule;
  for (const missing of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    reset();
    delete process.env[missing];
    await assert.rejects(reclaimExpiredVerificationDocuments(), VerificationDocumentCleanupError);
    assert.equal(defaultClientCalls, 0);
  }
  await assert.rejects(
    reclaimExpiredVerificationDocuments({ now: new Date("invalid") }),
    VerificationDocumentCleanupError,
  );
});

test("bounds claims at 100 and removes storage before completing the exact claim", async () => {
  const client = retentionClient([row()]);
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  const result = await reclaimExpiredVerificationDocuments({
    client: client as never,
    now: NOW,
    batchSize: 10_000,
  });
  assert.deepEqual(result, { scanned: 1, reclaimed: 1, retry: 0, quarantined: 0 });
  assert.deepEqual(client.actions, [
    `claim:${NOW.toISOString()}:100:900`,
    `remove:boarding-house-verification/${PATH}`,
    `complete:${DOCUMENT_ID}:${CLAIM_TOKEN}`,
  ]);
  assert.equal(client.actions.some((action) => action.includes("delete_expired_verification_documents")), false);
});

test("treats a confirmed missing object as removed before completing", async () => {
  const client = retentionClient([row()], {
    storageError: { message: "Object not found", statusCode: 404 },
  });
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    { scanned: 1, reclaimed: 1, retry: 0, quarantined: 0 },
  );
  assert.match(client.actions.at(-1) ?? "", /^complete:/);
});

test("releases the exact claim when storage removal fails", async () => {
  const client = retentionClient([row()], {
    storageError: { message: "storage unavailable" },
  });
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 },
  );
  assert.match(client.actions.at(-1) ?? "", /^release:/);
});

test("retains the claimed row for stale-lease retry when completion fails", async () => {
  const client = retentionClient([row()], { completeResult: false });
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 },
  );
  assert.equal(client.actions.some((action) => action.startsWith("release:")), false);
});

test("releases and quarantines invalid bucket, unsafe path, or cross-user claims without touching storage", async () => {
  const client = retentionClient([
    row({ storage_bucket: "smartmap-bucket" }),
    row({
      id: "55555555-5555-4555-8555-555555555555",
      claim_token: "66666666-6666-4666-8666-666666666666",
      storage_path: `${USER_ID}/${APPLICATION_ID}/../private.pdf`,
    }),
    row({
      id: "77777777-7777-4777-8777-777777777777",
      claim_token: "88888888-8888-4888-8888-888888888888",
      user_id: "99999999-9999-4999-8999-999999999999",
    }),
  ]);
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    { scanned: 3, reclaimed: 0, retry: 3, quarantined: 3 },
  );
  assert.equal(client.actions.some((action) => action.startsWith("remove:")), false);
  assert.equal(client.actions.filter((action) => action.startsWith("release:")).length, 3);
  assert.equal(client.actions.filter((action) => action.endsWith(":quarantined")).length, 3);
});

test("preserves durable tombstone via record_verification_document_absence_check when an uploading row is absent on first probe", async () => {
  const client = retentionClient(
    [
      row({
        upload_state: "uploading",
        cleanup_absence_checks: 0,
        cleanup_last_checked_at: null,
        upload_started_at: "2026-07-28T23:00:00.000Z",
      }),
    ],
    { removedData: [] },
  );
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  const result = await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW });
  assert.deepEqual(result, { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 });
  assert.ok(client.actions.some((a) => a.startsWith(`absence:${DOCUMENT_ID}:${CLAIM_TOKEN}:`)));
  assert.equal(client.actions.some((a) => a.startsWith("complete:")), false);
});

test("finalizes an uploading row immediately when Storage confirms an object was actually removed", async () => {
  const client = retentionClient(
    [
      row({
        upload_state: "uploading",
        cleanup_absence_checks: 0,
        upload_started_at: "2026-07-28T23:00:00.000Z",
      }),
    ],
    { removedData: [{ name: PATH }] },
  );
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  const result = await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW });
  assert.deepEqual(result, { scanned: 1, reclaimed: 1, retry: 0, quarantined: 0 });
  assert.ok(client.actions.includes(`complete:${DOCUMENT_ID}:${CLAIM_TOKEN}:true`));
});

test("NEVER ages out or finalizes an unresolved uploading row on absence even after many checks and >24h", async () => {
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;

  // Even with 10 absence checks and >72h elapsed since upload_started_at (or created_at fallback),
  // Storage reporting absent/404 MUST preserve the tombstone via record_verification_document_absence_check
  // and NEVER call complete_verification_document_deletion!
  const agedClient = retentionClient(
    [
      row({
        upload_state: "uploading",
        cleanup_absence_checks: 10,
        cleanup_last_checked_at: "2026-07-28T00:00:00.000Z",
        upload_started_at: null,
        created_at: "2026-07-25T00:00:00.000Z", // 96h old via created_at fallback
      }),
    ],
    { storageError: { message: "Not found", statusCode: 404 } },
  );
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: agedClient as never, now: NOW }),
    { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 },
  );
  assert.ok(agedClient.actions.some((a) => a.startsWith(`absence:${DOCUMENT_ID}:${CLAIM_TOKEN}:`)));
  assert.equal(agedClient.actions.some((a) => a.startsWith("complete:")), false);

  // Legacy missing upload_started_at falls back to created_at for the 10-minute active-upload grace window.
  const freshLegacyClient = retentionClient(
    [
      row({
        upload_state: "uploading",
        upload_started_at: null,
        created_at: "2026-07-28T23:55:00.000Z", // 5m old (< 10m grace)
      }),
    ],
    { removedData: [{ name: PATH }] },
  );
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: freshLegacyClient as never, now: NOW }),
    { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 },
  );
  assert.equal(freshLegacyClient.actions.some((a) => a.startsWith("remove:")), false);
  assert.ok(freshLegacyClient.actions.includes(`release:${DOCUMENT_ID}:${CLAIM_TOKEN}`));
});

test("treats thrown/unknown provider errors as retryable by releasing the claim", async () => {
  const client = retentionClient(
    [row({ upload_state: "uploading" })],
    { storageThrows: new Error("opaque provider socket error") },
  );
  const { reclaimExpiredVerificationDocuments } = await cleanupModule;
  assert.deepEqual(
    await reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    { scanned: 1, reclaimed: 0, retry: 1, quarantined: 0 },
  );
  assert.match(client.actions.at(-1) ?? "", /^release:/);
});

test("signBoundVerificationDocuments signs only confirmed, retained, non-deleting contract-valid docs and quarantines mismatched rows without deleting objects", async () => {
  const { signBoundVerificationDocuments } = await cleanupModule;
  const client = retentionClient([]);
  const signCalls: Array<{ bucket: string; paths: string[] }> = [];
  const applicationUserById = new Map([[APPLICATION_ID, USER_ID]]);

  const signed = await signBoundVerificationDocuments({
    now: NOW,
    rows: [
      {
        id: "doc-valid",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: PATH,
        original_filename: "card.pdf",
        size_bytes: 2048,
        upload_state: "confirmed",
        uploaded_at: "2026-07-28T00:00:00.000Z",
        deletion_started_at: null,
        delete_after: "2026-10-28T00:00:00.000Z",
      },
      {
        id: "doc-uploading",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/identity-1720000000001-uploading.pdf`,
        original_filename: "uploading.pdf",
        size_bytes: 1024,
        upload_state: "uploading",
        uploaded_at: null,
        deletion_started_at: null,
        delete_after: "2026-10-28T00:00:00.000Z",
      },
      {
        id: "doc-missing-uploaded-at",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/identity-1720000000002-null-ts.pdf`,
        original_filename: "null-ts.pdf",
        size_bytes: 1024,
        upload_state: "confirmed",
        uploaded_at: null,
        deletion_started_at: null,
        delete_after: "2026-10-28T00:00:00.000Z",
      },
      {
        id: "doc-active-deletion",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/identity-1720000000003-deleting.pdf`,
        original_filename: "deleting.pdf",
        size_bytes: 1024,
        upload_state: "confirmed",
        uploaded_at: "2026-07-28T00:00:00.000Z",
        deletion_started_at: "2026-07-28T23:55:00.000Z",
        delete_after: "2026-10-28T00:00:00.000Z",
      },
      {
        id: "doc-expired",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/identity-1720000000004-expired.pdf`,
        original_filename: "expired.pdf",
        size_bytes: 1024,
        upload_state: "confirmed",
        uploaded_at: "2026-07-28T00:00:00.000Z",
        deletion_started_at: null,
        delete_after: "2026-07-28T23:59:59.000Z",
      },
      {
        id: "doc-wrong-bucket",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-photos",
        storage_path: PATH,
        original_filename: "evil.pdf",
        size_bytes: 1024,
        upload_state: "confirmed",
        uploaded_at: "2026-07-28T00:00:00.000Z",
      },
      {
        id: "doc-traversal",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/identity-1-../secret.pdf`,
        original_filename: "secret.pdf",
        size_bytes: 512,
        upload_state: "confirmed",
        uploaded_at: "2026-07-28T00:00:00.000Z",
      },
      {
        id: "doc-already-quarantined",
        application_id: APPLICATION_ID,
        user_id: USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${USER_ID}/${APPLICATION_ID}/authority-1720000000000-permit.pdf`,
        original_filename: "permit.pdf",
        size_bytes: 512,
        upload_state: "quarantined",
        uploaded_at: null,
      },
    ],
    applicationUserById,
    signPaths: async (bucket, paths) => {
      signCalls.push({ bucket, paths });
      return paths.map((p) => `https://signed.test/${bucket}/${p}`);
    },
    serviceClient: client as never,
  });

  assert.deepEqual(signCalls, [
    { bucket: "boarding-house-verification", paths: [PATH] },
  ]);
  const docs = signed.get(APPLICATION_ID) ?? [];
  assert.equal(docs.length, 8);
  assert.equal(docs.find((d) => d.id === "doc-valid")?.url, `https://signed.test/boarding-house-verification/${PATH}`);
  for (const deniedId of [
    "doc-uploading",
    "doc-missing-uploaded-at",
    "doc-active-deletion",
    "doc-expired",
    "doc-wrong-bucket",
    "doc-traversal",
    "doc-already-quarantined",
  ]) {
    assert.equal(docs.find((d) => d.id === deniedId)?.url, null, `${deniedId} must not be signed`);
  }
  assert.ok(
    client.actions.includes("update:owner_verification_documents:id=doc-wrong-bucket,doc-traversal:quarantined"),
    `expected only mismatched-contract rows to be quarantined, got: ${client.actions.join("; ")}`,
  );
  assert.equal(client.actions.some((a) => a.startsWith("remove:")), false);
});

test("claim failures use a generic cleanup error", async () => {
  const client = retentionClient([], { claimError: true });
  const { reclaimExpiredVerificationDocuments, VerificationDocumentCleanupError } =
    await cleanupModule;
  await assert.rejects(
    reclaimExpiredVerificationDocuments({ client: client as never, now: NOW }),
    (error: unknown) =>
      error instanceof VerificationDocumentCleanupError
      && error.message === "Unable to reclaim verification documents."
      && !error.message.includes("private"),
  );
});
