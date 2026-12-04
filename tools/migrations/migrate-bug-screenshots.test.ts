import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createFileReceiptStore,
  createFileWriteFence,
  createMemoryReceiptStore,
  extractLegacySourceRef,
  parseCliArgs,
  parseLegacyBugScreenshotUrl,
  runBugScreenshotMigration,
  runCli,
  verifyAndRetireLegacySource,
} from "./migrate-bug-screenshots.mjs";

const PROJECT_URL = "https://project.supabase.co";
const OTHER_PROJECT_URL = "https://staging.supabase.co";
const REPORT_ID = "11111111-1111-4111-8111-111111111111";
const REPORT_ID_2 = "22222222-2222-4222-8222-222222222222";
const REPORT_ID_3 = "33333333-3333-4333-8333-333333333333";
const UPLOAD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UPLOAD_ID_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type BugRow = {
  id: string;
  screenshot_url: string | null;
  screenshot_object_path: string | null;
  screenshot_migration_claim_token?: string | null;
};

type ListOptions = {
  limit?: number;
  offset?: number;
};

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function withTempReceiptFile<T>(
  fn: (receiptFile: string) => Promise<T>,
): Promise<T> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "smartmap-receipt-test-"));
  const receiptFile = path.join(tempDir, "receipts.jsonl");
  try {
    return await fn(receiptFile);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

function createMockClient(
  initialRows: BugRow[],
  initialBuckets: Record<string, Map<string, Buffer>>,
) {
  const rows: BugRow[] = initialRows.map((row) => ({
    screenshot_migration_claim_token: null,
    ...row,
  }));
  const buckets = new Map<string, Map<string, Buffer>>(
    Object.entries(initialBuckets).map(([name, files]) => [name, new Map(files)]),
  );
  const events: string[] = [];
  const blockedClaimBugIds = new Set<string>();
  let corruptPrivateDownload = false;
  let failRemove = false;
  let silentNoopRemove = false;
  let failClearUrl = false;
  let failListBucket: string | null = null;
  let onBeforeLiveRefCheck: (() => void) | null = null;
  let onBeforePostRunRescan: (() => void) | null = null;
  let selectCallCount = 0;

  const client = {
    async rpc(fnName: string, params: Record<string, unknown>) {
      if (fnName === "claim_bug_screenshot_migration") {
        const bugId = String(params.p_bug_id ?? "");
        const claimToken = String(params.p_claim_token ?? "");
        events.push(`rpc:claim:${bugId}`);
        if (blockedClaimBugIds.has(bugId) || blockedClaimBugIds.has(bugId.toLowerCase())) {
          return { data: false, error: null };
        }
        const row = rows.find((r) => r.id.toLowerCase() === bugId.toLowerCase());
        if (!row || row.screenshot_migration_claim_token !== null) {
          return { data: false, error: null };
        }
        row.screenshot_migration_claim_token = claimToken;
        return { data: true, error: null };
      }
      if (fnName === "release_bug_screenshot_migration") {
        const bugId = String(params.p_bug_id ?? "");
        const claimToken = String(params.p_claim_token ?? "");
        events.push(`rpc:release:${bugId}`);
        const row = rows.find((r) => r.id.toLowerCase() === bugId.toLowerCase());
        if (!row || row.screenshot_migration_claim_token !== claimToken) {
          return { data: false, error: null };
        }
        row.screenshot_migration_claim_token = null;
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC call: ${fnName}`);
    },
    storage: {
      from(bucket: string) {
        const store = buckets.get(bucket) ?? new Map<string, Buffer>();
        buckets.set(bucket, store);
        return {
          async list(prefix = "", options: ListOptions = {}) {
            events.push(`list:${bucket}/${prefix}`);
            if (failListBucket === bucket) {
              return { data: null, error: { message: "Storage list failed" } };
            }
            const normalizedPrefix = prefix ? `${prefix.replace(/\/+$/, "")}/` : "";
            const entries = new Map<
              string,
              { name: string; id: string | null; metadata: { size: number } | null }
            >();

            for (const [key, bytes] of store.entries()) {
              if (normalizedPrefix && !key.startsWith(normalizedPrefix)) continue;
              const rest = normalizedPrefix ? key.slice(normalizedPrefix.length) : key;
              if (!rest) continue;
              const slashIdx = rest.indexOf("/");
              if (slashIdx === -1) {
                entries.set(`file:${rest}`, {
                  name: rest,
                  id: `id:${key}`,
                  metadata: { size: bytes.length },
                });
              } else {
                const folderName = rest.slice(0, slashIdx);
                if (!entries.has(`dir:${folderName}`)) {
                  entries.set(`dir:${folderName}`, {
                    name: folderName,
                    id: null,
                    metadata: null,
                  });
                }
              }
            }

            const sorted = Array.from(entries.values()).sort((a, b) =>
              a.name.localeCompare(b.name),
            );
            const offset = options.offset ?? 0;
            const limit = options.limit ?? 100;
            return {
              data: sorted.slice(offset, offset + limit),
              error: null,
            };
          },
          async download(objectPath: string) {
            events.push(`download:${bucket}/${objectPath}`);
            const bytes = store.get(objectPath);
            if (!bytes) return { data: null, error: { status: 404, message: "Not found" } };
            const payload =
              corruptPrivateDownload && bucket === "bug-report-screenshots"
                ? Buffer.from("corrupted-bytes")
                : bytes;
            return {
              data: new Blob([new Uint8Array(payload)], { type: "image/webp" }),
              error: null,
            };
          },
          async upload(objectPath: string, bytes: Buffer) {
            events.push(`upload:${bucket}/${objectPath}`);
            if (store.has(objectPath)) {
              return { error: { status: 409, message: "The resource already exists" } };
            }
            store.set(objectPath, Buffer.from(bytes));
            return { error: null };
          },
          async remove(paths: string[]) {
            events.push(`remove:${bucket}/${paths.join(",")}`);
            if (failRemove) {
              return { error: { status: 500, message: "Internal storage error" } };
            }
            if (!silentNoopRemove) {
              for (const p of paths) {
                store.delete(p);
              }
            }
            return { error: null };
          },
        };
      },
    },
    from(table: string) {
      assert.equal(table, "bug_reports");
      return {
        select(_columns: string) {
          return {
            order(_col: string, _opts: { ascending: boolean }) {
              return {
                async range(from: number, to: number) {
                  selectCallCount += 1;
                  if (selectCallCount > 1 && onBeforeLiveRefCheck) {
                    const hook = onBeforeLiveRefCheck;
                    onBeforeLiveRefCheck = null;
                    hook();
                  } else if (selectCallCount > 2 && onBeforePostRunRescan) {
                    const hook = onBeforePostRunRescan;
                    onBeforePostRunRescan = null;
                    hook();
                  }
                  events.push(`select:${from}-${to}`);
                  return {
                    data: rows.slice(from, to + 1).map((row) => ({ ...row })),
                    error: null,
                  };
                },
              };
            },
          };
        },
        update(patch: Partial<BugRow>, _opts?: { count?: string }) {
          const filters: Array<(row: BugRow) => boolean> = [];
          const applyUpdate = () => {
            if (failClearUrl && "screenshot_url" in patch && patch.screenshot_url === null) {
              events.push(`update-failed:${JSON.stringify(patch)}`);
              return { error: { message: "Simulated DB failure" }, count: 0 };
            }
            let count = 0;
            for (const row of rows) {
              if (filters.every((fn) => fn(row))) {
                Object.assign(row, patch);
                count += 1;
              }
            }
            events.push(`update:${JSON.stringify(patch)}:count=${count}`);
            return { error: null, count };
          };
          const builder = {
            eq(col: keyof BugRow, val: unknown) {
              filters.push((row) => row[col] === val);
              return builder;
            },
            is(col: keyof BugRow, val: unknown) {
              filters.push((row) => row[col] === val);
              return builder;
            },
            then<TResult1 = unknown, TResult2 = never>(
              onFulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
              onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) {
              return Promise.resolve(applyUpdate()).then(onFulfilled, onRejected);
            },
          };
          return builder;
        },
      };
    },
  };

  return {
    client,
    rows,
    buckets,
    events,
    setCorruptPrivateDownload(value: boolean) {
      corruptPrivateDownload = value;
    },
    setFailRemove(value: boolean) {
      failRemove = value;
    },
    setSilentNoopRemove(value: boolean) {
      silentNoopRemove = value;
    },
    setFailClearUrl(value: boolean) {
      failClearUrl = value;
    },
    setFailListBucket(bucket: string | null) {
      failListBucket = bucket;
    },
    setOnBeforeLiveRefCheck(fn: (() => void) | null) {
      onBeforeLiveRefCheck = fn;
    },
    setOnBeforePostRunRescan(fn: (() => void) | null) {
      onBeforePostRunRescan = fn;
    },
    setClaimBlocked(bugId: string, blocked = true) {
      if (blocked) {
        blockedClaimBugIds.add(bugId);
      } else {
        blockedClaimBugIds.delete(bugId);
      }
    },
  };
}

const silentLogger = { info() {}, error() {} } as unknown as Console;

test("parseLegacyBugScreenshotUrl enforces exact report-folder ownership and rejects unsafe or cross-report paths", () => {
  const validUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  assert.deepEqual(parseLegacyBugScreenshotUrl(validUrl, PROJECT_URL, REPORT_ID), {
    bucket: "smartmap-bucket",
    objectPath: `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
    destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
  });

  // Relative path inside exact owned report folder is accepted.
  assert.deepEqual(
    parseLegacyBugScreenshotUrl(`bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`, PROJECT_URL, REPORT_ID),
    {
      bucket: "smartmap-bucket",
      objectPath: `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
      destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
    },
  );

  // Legacy non-UUID filename inside exact owned report folder deterministically maps to <reportId>/<derived-uuid>.webp.
  const legacyNamed = parseLegacyBugScreenshotUrl(
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/screenshot-1.webp`,
    PROJECT_URL,
    REPORT_ID,
  );
  assert.ok(legacyNamed);
  assert.equal(legacyNamed.objectPath, `bug-reports/${REPORT_ID}/screenshot-1.webp`);
  assert.match(
    legacyNamed.destinationPath,
    new RegExp(`^${REPORT_ID}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}\\.webp$`),
  );

  // Already-private URL owned by the same reportId is accepted.
  assert.deepEqual(
    parseLegacyBugScreenshotUrl(
      `${PROJECT_URL}/storage/v1/object/public/bug-report-screenshots/${REPORT_ID}/${UPLOAD_ID}.webp`,
      PROJECT_URL,
      REPORT_ID,
    ),
    {
      bucket: "bug-report-screenshots",
      objectPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
      destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
    },
  );

  // Cross-report, broad legacy hex folder, nested depth, unsafe filename, cross-origin, traversal, and non-webp URLs are rejected.
  for (const badUrl of [
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/screenshot-1.webp`,
    `bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    `bug-reports/${REPORT_ID_2}/screenshot-1.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/deadbeef/screenshot-1.webp`,
    `bug-reports/deadbeef/screenshot-1.webp`,
    `${PROJECT_URL}/storage/v1/object/public/bug-report-screenshots/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/nested/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/bad name.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/facilities/hero.webp`,
    `https://evil.example/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/../hero.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/%2e%2e/hero.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp?token=1`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.png`,
    `bug-reports/${REPORT_ID}/../secret.webp`,
  ]) {
    assert.equal(parseLegacyBugScreenshotUrl(badUrl, PROJECT_URL, REPORT_ID), null, badUrl);
  }
});

test("extractLegacySourceRef captures legacy bucket references even from quarantined or query-bearing URLs", () => {
  assert.deepEqual(
    extractLegacySourceRef(
      `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp?v=1`,
      PROJECT_URL,
    ),
    {
      bucket: "smartmap-bucket",
      objectPath: `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
    },
  );
  assert.deepEqual(
    extractLegacySourceRef(`bug-reports/${REPORT_ID}/legacy.png`, PROJECT_URL),
    {
      bucket: "smartmap-bucket",
      objectPath: `bug-reports/${REPORT_ID}/legacy.png`,
    },
  );
  assert.equal(extractLegacySourceRef("https://evil.example/a.webp", PROJECT_URL), null);
  assert.equal(
    extractLegacySourceRef(
      `${PROJECT_URL}/storage/v1/object/public/bug-report-screenshots/${REPORT_ID}/${UPLOAD_ID}.webp`,
      PROJECT_URL,
    ),
    null,
  );
});

test("runBugScreenshotMigration and CLI refuse execute mode without a durable receipt store/file", async () => {
  const mock = createMockClient([], {
    "smartmap-bucket": new Map(),
    "bug-report-screenshots": new Map(),
  });

  await assert.rejects(
    () =>
      runBugScreenshotMigration({
        client: mock.client,
        projectUrl: PROJECT_URL,
        execute: true,
        logger: silentLogger,
      }),
    /--execute requires a durable --receipt-file <path>\./,
  );

  await assert.rejects(
    () =>
      runBugScreenshotMigration({
        client: mock.client,
        projectUrl: PROJECT_URL,
        execute: true,
        logger: silentLogger,
        receiptStore: createMemoryReceiptStore(),
      }),
    /--execute requires a durable --receipt-file <path>\./,
  );

  assert.equal(mock.events.length, 0);

  // CLI refuses --execute without --receipt-file BEFORE touching env, DB, or Storage.
  const errors: string[] = [];
  let clientFactoryCalls = 0;
  const cliResult = await runCli(
    ["--execute"],
    {},
    {
      info() {},
      error(msg: string) {
        errors.push(msg);
      },
    } as unknown as Console,
    (() => {
      clientFactoryCalls += 1;
      return mock.client;
    }) as never,
  );
  assert.equal(cliResult.exitCode, 1);
  assert.equal(cliResult.result, null);
  assert.equal(clientFactoryCalls, 0);
  assert.match(errors[0] ?? "", /--execute requires a durable --receipt-file <path>\./);
});

test("runBugScreenshotMigration rejects receipts bound to a different projectOrigin", async () => {
  const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
  const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
  const payload = Buffer.from("RIFFxxxxWEBPVP8 staging-bytes");

  const stagingReceipt = {
    projectOrigin: OTHER_PROJECT_URL,
    reportId: REPORT_ID,
    sourceBucket: "smartmap-bucket",
    sourcePath: legacyPath,
    destinationPath: privatePath,
    sha256: sha256(payload),
    byteLength: payload.length,
    verifiedAt: "2026-12-04T08:00:00.000Z",
  };

  // Case 1: File receipt store containing a staging receipt fails closed before touching DB or Storage.
  await withTempReceiptFile(async (receiptFile) => {
    await writeFile(receiptFile, `${JSON.stringify(stagingReceipt)}\n`, "utf8");
    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map(),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );

    await assert.rejects(
      () =>
        runBugScreenshotMigration({
          client: mock.client,
          projectUrl: PROJECT_URL,
          execute: true,
          logger: silentLogger,
          receiptStore: createFileReceiptStore(receiptFile),
        }),
      /different Supabase project origin/,
    );
    assert.equal(mock.events.length, 0);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  });

  // Case 2: Defense-in-depth — even a custom durable store without assertProjectOrigin returning a foreign receipt is rejected.
  const foreignStoreMock = {
    durable: true,
    writeFence: {
      async acquire() {
        return async () => {};
      },
    },
    async get() {
      return { ...stagingReceipt };
    },
    async set() {},
    async findBySource() {
      return [{ ...stagingReceipt }];
    },
  };
  const resumeMock = createMockClient(
    [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
    {
      "smartmap-bucket": new Map(),
      "bug-report-screenshots": new Map([[privatePath, payload]]),
    },
  );
  const resumeResult = await runBugScreenshotMigration({
    client: resumeMock.client,
    projectUrl: PROJECT_URL,
    execute: true,
    logger: silentLogger,
    receiptStore: foreignStoreMock,
  });
  assert.equal(resumeResult.complete, false);
  assert.equal(resumeResult.migrated, 0);
  assert.equal(resumeResult.unresolved.unverifiedResume, 1);
  assert.equal(resumeMock.rows[0]?.screenshot_url, legacyUrl);
});

test("runBugScreenshotMigration defaults to dry-run, performs zero writes/deletes, and reports full inventory & unresolved counts", async () => {
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const mock = createMockClient(
    [
      { id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null },
      { id: REPORT_ID_2, screenshot_url: null, screenshot_object_path: `${REPORT_ID_2}/${UPLOAD_ID}.webp` },
      { id: REPORT_ID_3, screenshot_url: "https://evil.example/a.webp", screenshot_object_path: null },
    ],
    {
      "smartmap-bucket": new Map([
        [`bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`, Buffer.from("RIFFxxxxWEBPVP8 ")],
        [`bug-reports/${REPORT_ID_3}/orphan.webp`, Buffer.from("RIFFxxxxWEBPVP8 orphan")],
      ]),
      "bug-report-screenshots": new Map([
        [`${REPORT_ID_2}/${UPLOAD_ID}.webp`, Buffer.from("RIFFxxxxWEBPVP8 private")],
      ]),
    },
  );

  const result = await runBugScreenshotMigration({
    client: mock.client,
    projectUrl: PROJECT_URL,
    logger: silentLogger,
  });

  assert.deepEqual(result, {
    execute: false,
    complete: false,
    candidates: 1,
    migrated: 0,
    retiredSources: 0,
    alreadyPrivate: 1,
    invalidScreenshotUrls: 1,
    quarantined: 1,
    ambiguousReferences: 0,
    unreconciledLegacyObjects: 1,
    remainingLegacyObjects: 2,
    publicPrefixEmpty: false,
    verifiedPrivateRows: 1,
    unverifiedPrivateRows: 0,
    contention: 0,
    liveUnresolvedRows: 2,
    retry: 0,
    inventory: {
      totalRows: 3,
      legacyObjects: 2,
      privateObjects: 1,
    },
    inventoryEvidence: {
      scope: "public_prefix_inventory_only",
      publicPrefixEmpty: false,
      remainingLegacyObjects: 2,
      totalRows: 3,
      privateObjects: 1,
    },
    retentionVerification: {
      verifiedMigratedRows: 0,
      verifiedPrivateRows: 1,
      unverifiedPrivateRows: 0,
      unverifiedRows: 0,
    },
    unresolved: {
      quarantined: 1,
      ambiguousReferences: 0,
      unreconciledLegacyObjects: 1,
      unverifiedResume: 0,
      contention: 0,
      retry: 0,
      liveUnresolvedRows: 2,
      total: 4,
    },
  });
  assert.equal(mock.events.some((e) => e.startsWith("upload:") || e.startsWith("remove:") || e.startsWith("update:")), false);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  assert.equal(mock.rows[0]?.screenshot_object_path, null);
  assert.equal(mock.buckets.get("smartmap-bucket")?.size, 2);
});

test("runBugScreenshotMigration --execute runs crash-safe order (copy, set path, live ref-check, remove public, clear URL, final re-list)", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyUrl1 = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyPath1 = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const privatePath1 = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload1 = Buffer.from("RIFFxxxxWEBPVP8 valid-webp-bytes-1");

    const legacyUrl2 = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/shot-1.webp`;
    const legacyPath2 = `bug-reports/${REPORT_ID_2}/shot-1.webp`;
    const parsed2 = parseLegacyBugScreenshotUrl(legacyUrl2, PROJECT_URL, REPORT_ID_2);
    assert.ok(parsed2);
    const payload2 = Buffer.from("RIFFxxxxWEBPVP8 valid-webp-bytes-2");

    const mock = createMockClient(
      [
        { id: REPORT_ID, screenshot_url: legacyUrl1, screenshot_object_path: null },
        { id: REPORT_ID_2, screenshot_url: legacyUrl2, screenshot_object_path: null },
      ],
      {
        "smartmap-bucket": new Map([
          [legacyPath1, payload1],
          [legacyPath2, payload2],
        ]),
        "bug-report-screenshots": new Map(),
      },
    );
    const receiptStore = createFileReceiptStore(receiptFile);

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore,
    });

    assert.equal(result.execute, true);
    assert.equal(result.complete, true);
    assert.equal(result.candidates, 2);
    assert.equal(result.migrated, 2);
    assert.equal(result.retiredSources, 2);
    assert.equal(result.remainingLegacyObjects, 0);
    assert.equal(result.unresolved.total, 0);

    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath1);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.rows[1]?.screenshot_object_path, parsed2.destinationPath);
    assert.equal(mock.rows[1]?.screenshot_url, null);

    assert.deepEqual(mock.buckets.get("bug-report-screenshots")?.get(privatePath1), payload1);
    assert.deepEqual(
      mock.buckets.get("bug-report-screenshots")?.get(parsed2.destinationPath),
      payload2,
    );
    assert.equal(mock.buckets.get("smartmap-bucket")?.size, 0);

    // Verify strict crash-safe ordering for report 1:
    // claim -> upload -> verify readback -> set screenshot_object_path -> remove public -> clear screenshot_url -> release -> final re-list
    const claim1Idx = mock.events.indexOf(`rpc:claim:${REPORT_ID}`);
    const upload1Idx = mock.events.indexOf(`upload:bug-report-screenshots/${privatePath1}`);
    const setPath1Idx = mock.events.findIndex((e) => e.includes(`"screenshot_object_path":"${privatePath1}"`));
    const remove1Idx = mock.events.indexOf(`remove:smartmap-bucket/${legacyPath1}`);
    const firstClearUrlIdx = mock.events.findIndex((e) => e.includes('"screenshot_url":null'));
    const release1Idx = mock.events.indexOf(`rpc:release:${REPORT_ID}`);
    const finalRelistIdx = mock.events.lastIndexOf("list:smartmap-bucket/bug-reports");
    assert.ok(claim1Idx >= 0);
    assert.ok(upload1Idx > claim1Idx, "must acquire shared Postgres row claim before upload");
    assert.ok(setPath1Idx > upload1Idx);
    assert.ok(remove1Idx > setPath1Idx);
    assert.ok(firstClearUrlIdx > remove1Idx, "screenshot_url must NEVER be cleared before public delete");
    assert.ok(release1Idx > firstClearUrlIdx, "must release shared Postgres row claim after clear");
    assert.ok(finalRelistIdx > release1Idx, "must re-list public source prefix after retirement");
    assert.equal(mock.rows[0]?.screenshot_migration_claim_token, null);
    assert.equal(mock.rows[1]?.screenshot_migration_claim_token, null);

    // Durable project-bound receipt recorded on disk with projectOrigin, sha256, byteLength, verifiedAt, retiredAt.
    const rawLines = (await readFile(receiptFile, "utf8")).trim().split("\n");
    assert.ok(rawLines.length >= 4);
    const receipt1 = await createFileReceiptStore(receiptFile).get({
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath1,
      destinationPath: privatePath1,
    });
    assert.ok(receipt1);
    assert.equal(receipt1.projectOrigin, PROJECT_URL);
    assert.equal(receipt1.sha256, sha256(payload1));
    assert.equal(receipt1.byteLength, payload1.length);
    assert.equal(typeof receipt1.retiredAt, "string");
  });
});

test("runBugScreenshotMigration quarantines cross-report legacy URLs and never copies or deletes them", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const crossReportUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`;
    const legacyPath = `bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 owned-by-report-2");
    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: crossReportUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.candidates, 0);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.invalidScreenshotUrls, 1);
    assert.equal(result.quarantined, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(result.unresolved.quarantined, 1);
    assert.equal(mock.rows[0]?.screenshot_url, crossReportUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, null);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.buckets.get("bug-report-screenshots")?.size, 0);
    assert.equal(mock.events.some((e) => e.startsWith("upload:") || e.startsWith("remove:")), false);
  });
});

test("runBugScreenshotMigration refuses to retire a legacy source referenced by multiple rows (shared/ambiguous reference)", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const sharedPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const ownerUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${sharedPath}`;
    const crossRowUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${sharedPath}?shared=1`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 shared-payload");

    const mock = createMockClient(
      [
        { id: REPORT_ID, screenshot_url: ownerUrl, screenshot_object_path: null },
        { id: REPORT_ID_2, screenshot_url: crossRowUrl, screenshot_object_path: null },
      ],
      {
        "smartmap-bucket": new Map([[sharedPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.candidates, 0);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.ambiguousReferences, 1);
    assert.equal(result.quarantined, 1);
    assert.equal(result.unresolved.ambiguousReferences, 1);
    assert.equal(result.unresolved.quarantined, 1);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(sharedPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
  });
});

test("live DB reference re-check at retirement blocks deletion and preserves screenshot_url if another row references the source", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 concurrent-ref-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Simulate another row concurrently appearing with a reference to the same legacy URL right before retirement!
    mock.setOnBeforeLiveRefCheck(() => {
      mock.rows.push({
        id: REPORT_ID_2,
        screenshot_url: `${legacyUrl}?concurrent=1`,
        screenshot_object_path: null,
      });
    });

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.ambiguousReferences, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
  });
});

test("crash AFTER screenshot_object_path update and BEFORE public delete keeps screenshot_url intact and completes cleanly on resume", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 crash-before-delete-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    // Simulate public delete failure/crash after screenshot_object_path update.
    mock.setFailRemove(true);

    const run1 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(run1.complete, false);
    assert.equal(run1.migrated, 0);
    assert.equal(run1.retiredSources, 0);
    assert.equal(run1.retry, 1);
    assert.equal(run1.remainingLegacyObjects, 1);
    // Recoverable row pointer MUST remain intact while public object still exists!
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.deepEqual(mock.buckets.get("bug-report-screenshots")?.get(privatePath), payload);

    // Resume after transient failure clears.
    mock.setFailRemove(false);
    const run2 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(run2.complete, true);
    assert.equal(run2.candidates, 1);
    assert.equal(run2.migrated, 1);
    assert.equal(run2.retiredSources, 1);
    assert.equal(run2.remainingLegacyObjects, 0);
    assert.equal(run2.unresolved.total, 0);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);
  });
});

test("crash AFTER public delete and BEFORE screenshot_url = null completes safely on resume using project-bound receipt + live SHA-256", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 crash-after-delete-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    // Simulate DB failure when clearing screenshot_url AFTER public object was deleted.
    mock.setFailClearUrl(true);

    const run1 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(run1.complete, false);
    assert.equal(run1.migrated, 0);
    assert.equal(run1.retiredSources, 1);
    assert.equal(run1.retry, 1);
    assert.equal(run1.remainingLegacyObjects, 0);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);

    // Resumed run sees 404 on legacy source, verifies durable project-bound receipt + live destination SHA-256, clears screenshot_url.
    mock.setFailClearUrl(false);
    const run2 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(run2.complete, true);
    assert.equal(run2.candidates, 1);
    assert.equal(run2.migrated, 1);
    assert.equal(run2.retiredSources, 0);
    assert.equal(run2.remainingLegacyObjects, 0);
    assert.equal(run2.unresolved.total, 0);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);

    const persistedReceipt = await createFileReceiptStore(receiptFile).get({
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
    });
    assert.ok(persistedReceipt?.retiredAt);
  });
});

test("live final re-list finding a leftover public object marks complete: false even if all DB rows migrated", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 silent-noop-remove");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    // Simulate a broken/silent storage remove where remove() returns error: null but object remains in bucket.
    mock.setSilentNoopRemove(true);

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(result.unreconciledLegacyObjects, 1);
    assert.equal(result.complete, false);
  });
});

test("runBugScreenshotMigration preserves legacy public object and DB row if private copy verification fails", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 valid-webp-bytes");
    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    mock.setCorruptPrivateDownload(true);

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.retry, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, null);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
  });
});

test("runBugScreenshotMigration on resume refuses source retirement when pre-existing destination bytes do not match source", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map([[legacyPath, Buffer.from("RIFFxxxxWEBPVP8 original-source")]]),
        "bug-report-screenshots": new Map([[privatePath, Buffer.from("RIFFxxxxWEBPVP8 DIFFERENT-DEST")]]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.unresolved.unverifiedResume, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
  });
});

test("runBugScreenshotMigration on resume refuses clearing screenshot_url when source is missing and no durable receipt exists", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map(),
        "bug-report-screenshots": new Map([[privatePath, Buffer.from("RIFFxxxxWEBPVP8 unverified-dest")]]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.unresolved.unverifiedResume, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  });
});

test("runBugScreenshotMigration on resume with missing source succeeds ONLY when durable project-bound receipt matches live destination SHA-256", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const validPayload = Buffer.from("RIFFxxxxWEBPVP8 verified-resume-bytes");

    const validReceipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(validPayload),
      byteLength: validPayload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await writeFile(receiptFile, `${JSON.stringify(validReceipt)}\n`, "utf8");

    // Case A: Destination bytes mismatch durable receipt -> fail closed.
    const mismatchMock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map(),
        "bug-report-screenshots": new Map([[privatePath, Buffer.from("RIFFxxxxWEBPVP8 tampered")]]),
      },
    );
    const mismatchResult = await runBugScreenshotMigration({
      client: mismatchMock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(mismatchResult.complete, false);
    assert.equal(mismatchResult.migrated, 0);
    assert.equal(mismatchResult.unresolved.unverifiedResume, 1);
    assert.equal(mismatchMock.rows[0]?.screenshot_url, legacyUrl);

    // Case B: Destination bytes match durable receipt -> completes safely.
    const matchMock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map(),
        "bug-report-screenshots": new Map([[privatePath, validPayload]]),
      },
    );
    const matchResult = await runBugScreenshotMigration({
      client: matchMock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(matchResult.complete, true);
    assert.equal(matchResult.migrated, 1);
    assert.equal(matchResult.remainingLegacyObjects, 0);
    assert.equal(matchResult.unresolved.total, 0);
    assert.equal(matchMock.rows[0]?.screenshot_url, null);
    assert.equal(matchMock.rows[0]?.screenshot_object_path, privatePath);
  });
});

test("runBugScreenshotMigration on resume with matching source and destination SHA-256 completes and retires legacy source", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 identical-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, true);
    assert.equal(result.migrated, 1);
    assert.equal(result.retiredSources, 1);
    assert.equal(result.remainingLegacyObjects, 0);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);
  });
});

test("runBugScreenshotMigration retires leftover legacy object when DB row already cleared and durable project-bound receipt verifies", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 leftover-receipt-bytes");

    const receipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(payload),
      byteLength: payload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await writeFile(receiptFile, `${JSON.stringify(receipt)}\n`, "utf8");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: null, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, true);
    assert.equal(result.candidates, 0);
    assert.equal(result.alreadyPrivate, 1);
    assert.equal(result.retiredSources, 1);
    assert.equal(result.remainingLegacyObjects, 0);
    assert.equal(result.unreconciledLegacyObjects, 0);
    assert.equal(result.unresolved.total, 0);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);
  });
});

test("runBugScreenshotMigration detects unreconciled legacy storage objects and marks run incomplete", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const orphanPath = `bug-reports/${REPORT_ID_3}/${UPLOAD_ID_2}.webp`;
    const mock = createMockClient(
      [{ id: REPORT_ID_2, screenshot_url: null, screenshot_object_path: `${REPORT_ID_2}/${UPLOAD_ID}.webp` }],
      {
        "smartmap-bucket": new Map([[orphanPath, Buffer.from("RIFFxxxxWEBPVP8 orphan-bytes")]]),
        "bug-report-screenshots": new Map([
          [`${REPORT_ID_2}/${UPLOAD_ID}.webp`, Buffer.from("RIFFxxxxWEBPVP8 private-bytes")],
        ]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.unreconciledLegacyObjects, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(result.unresolved.unreconciledLegacyObjects, 1);
    assert.equal(result.unresolved.total, 1);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(orphanPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
  });
});

test("runBugScreenshotMigration fails closed if storage inventory listing fails", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, Buffer.from("RIFFxxxxWEBPVP8 valid")]]),
        "bug-report-screenshots": new Map(),
      },
    );
    mock.setFailListBucket("smartmap-bucket");

    await assert.rejects(
      () =>
        runBugScreenshotMigration({
          client: mock.client,
          projectUrl: PROJECT_URL,
          execute: true,
          logger: silentLogger,
          receiptStore: createFileReceiptStore(receiptFile),
        }),
      /Unable to inventory storage objects/,
    );
    assert.equal(mock.events.some((e) => e.startsWith("upload:") || e.startsWith("remove:")), false);
  });
});

test("parseCliArgs defaults to dry-run and parses optional --execute and --receipt-file flags", () => {
  assert.deepEqual(parseCliArgs([]), { execute: false, receiptFile: null });
  assert.deepEqual(parseCliArgs(["--execute"]), { execute: true, receiptFile: null });
  assert.deepEqual(parseCliArgs(["--receipt-file=/tmp/r.jsonl"]), {
    execute: false,
    receiptFile: "/tmp/r.jsonl",
  });
  assert.deepEqual(parseCliArgs(["--execute", "--receipt-file", "/tmp/r.jsonl"]), {
    execute: true,
    receiptFile: "/tmp/r.jsonl",
  });

  assert.throws(() => parseCliArgs(["--unknown"]), /Usage:/);
  assert.throws(() => parseCliArgs(["--receipt-file"]), /Usage:/);
  assert.throws(() => parseCliArgs(["--receipt-file="]), /Usage:/);
});

test("runBugScreenshotMigration quarantines rows with conflicting screenshot_object_path and fails closed on corrupt receipt files", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const mock = createMockClient(
      [
        {
          id: REPORT_ID,
          screenshot_url: legacyUrl,
          screenshot_object_path: `${REPORT_ID}/${UPLOAD_ID_2}.webp`,
        },
      ],
      {
        "smartmap-bucket": new Map([[legacyPath, Buffer.from("RIFFxxxxWEBPVP8 valid")]]),
        "bug-report-screenshots": new Map([
          [`${REPORT_ID}/${UPLOAD_ID_2}.webp`, Buffer.from("RIFFxxxxWEBPVP8 other")],
        ]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(result.complete, false);
    assert.equal(result.candidates, 0);
    assert.equal(result.quarantined, 1);
    assert.equal(result.unresolved.quarantined, 1);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.events.some((e) => e.startsWith("upload:") || e.startsWith("remove:")), false);
  });

  await withTempReceiptFile(async (corruptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    await writeFile(corruptFile, "{not-valid-json\n", "utf8");
    const store = createFileReceiptStore(corruptFile);
    await assert.rejects(
      () =>
        store.get({
          projectOrigin: PROJECT_URL,
          reportId: REPORT_ID,
          sourceBucket: "smartmap-bucket",
          sourcePath: legacyPath,
          destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
        }),
      /Corrupt receipt entry/,
    );
  });
});

test("runBugScreenshotMigration dry-run reports complete: true only when zero candidates, zero unresolved items, and zero legacy objects remain", async () => {
  const mock = createMockClient(
    [{ id: REPORT_ID, screenshot_url: null, screenshot_object_path: `${REPORT_ID}/${UPLOAD_ID}.webp` }],
    {
      "smartmap-bucket": new Map(),
      "bug-report-screenshots": new Map([
        [`${REPORT_ID}/${UPLOAD_ID}.webp`, Buffer.from("RIFFxxxxWEBPVP8 private")],
      ]),
    },
  );

  const result = await runBugScreenshotMigration({
    client: mock.client,
    projectUrl: PROJECT_URL,
    logger: silentLogger,
  });
  assert.equal(result.execute, false);
  assert.equal(result.complete, true);
  assert.equal(result.alreadyPrivate, 1);
  assert.equal(result.remainingLegacyObjects, 0);
  assert.equal(result.publicPrefixEmpty, true);
  assert.equal(result.inventoryEvidence.publicPrefixEmpty, true);
  assert.equal(result.retentionVerification.verifiedPrivateRows, 1);
  assert.equal(result.retentionVerification.unverifiedRows, 0);
  assert.equal(result.unresolved.total, 0);
});

test("resumed orphan retirement quarantines with ZERO deletes when current public bytes differ from receipt/private bytes", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const originalPayload = Buffer.from("RIFFxxxxWEBPVP8 original-verified-bytes");
    const overwrittenPublicPayload = Buffer.from("RIFFxxxxWEBPVP8 NEW-OVERWRITTEN-PUBLIC-BYTES");

    const receipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(originalPayload),
      byteLength: originalPayload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await writeFile(receiptFile, `${JSON.stringify(receipt)}\n`, "utf8");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: null, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map([[legacyPath, overwrittenPublicPayload]]),
        "bug-report-screenshots": new Map([[privatePath, originalPayload]]),
      },
    );

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.quarantined, 1);
    assert.equal(result.unresolved.quarantined, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(result.publicPrefixEmpty, false);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
    assert.deepEqual(mock.buckets.get("smartmap-bucket")?.get(legacyPath), overwrittenPublicPayload);
    assert.deepEqual(mock.buckets.get("bug-report-screenshots")?.get(privatePath), originalPayload);
  });
});

test("normal retirement quarantines with ZERO deletes and preserves screenshot_url when public bytes mutate between copy and retirement", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const originalPayload = Buffer.from("RIFFxxxxWEBPVP8 copy-time-bytes");
    const mutatedPublicPayload = Buffer.from("RIFFxxxxWEBPVP8 mutated-before-retire");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, originalPayload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Mutate the public object right before verifyAndRetireLegacySource runs!
    mock.setOnBeforeLiveRefCheck(() => {
      mock.buckets.get("smartmap-bucket")?.set(legacyPath, mutatedPublicPayload);
    });

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.quarantined, 1);
    assert.equal(result.unresolved.quarantined, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
    assert.deepEqual(mock.buckets.get("smartmap-bucket")?.get(legacyPath), mutatedPublicPayload);
    assert.deepEqual(mock.buckets.get("bug-report-screenshots")?.get(privatePath), originalPayload);
  });
});

test("verifyAndRetireLegacySource quarantines immediately if live DB row drifted before retirement", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 row-drift-bytes");

    const receiptStore = createFileReceiptStore(receiptFile);
    const receipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(payload),
      byteLength: payload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await receiptStore.set(receipt);

    // Row drifted: screenshot_object_path changed to a different object!
    const mock = createMockClient(
      [
        {
          id: REPORT_ID,
          screenshot_url: legacyUrl,
          screenshot_object_path: `${REPORT_ID}/${UPLOAD_ID_2}.webp`,
        },
      ],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );

    const outcome = await verifyAndRetireLegacySource({
      client: mock.client,
      projectOrigin: PROJECT_URL,
      receipt,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      reportId: REPORT_ID,
      expectedRowState: {
        screenshotObjectPath: privatePath,
        screenshotUrl: legacyUrl,
      },
      receiptStore,
    });

    assert.equal(outcome.outcome, "quarantined");
    assert.equal(outcome.reason, "row_drifted");
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  });
});

test("active write fence lockfile prevents concurrent --execute run and cleans up on completion", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const lockPath = `${receiptFile}.lock`;
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 lock-fence-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Simulate another active execute run holding the exclusive wx lockfile.
    const heldFence = createFileWriteFence(lockPath);
    const releaseHeldFence = await heldFence.acquire({ projectOrigin: PROJECT_URL });
    try {
      await assert.rejects(
        () =>
          runBugScreenshotMigration({
            client: mock.client,
            projectUrl: PROJECT_URL,
            execute: true,
            logger: silentLogger,
            receiptStore: createFileReceiptStore(receiptFile),
          }),
        /write fence is already held/,
      );
      assert.equal(mock.events.length, 0);
      assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
      assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    } finally {
      await releaseHeldFence();
    }

    // Also verify execute mode fails closed if custom durable store omits writeFence.
    await assert.rejects(
      () =>
        runBugScreenshotMigration({
          client: mock.client,
          projectUrl: PROJECT_URL,
          execute: true,
          logger: silentLogger,
          receiptStore: {
            durable: true,
            async get() {
              return null;
            },
            async set() {},
            async findBySource() {
              return [];
            },
          },
        }),
      /controlled write fence/,
    );

    // Once released, execute succeeds and removes the lockfile in finally.
    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(result.complete, true);
    assert.equal(result.migrated, 1);
    await assert.rejects(() => access(lockPath), { code: "ENOENT" });
  });
});

test("empty public prefix is inventory evidence only and never proves private retention when a DB row points to missing private bytes", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: null, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map(),
        "bug-report-screenshots": new Map(),
      },
    );

    const dryRun = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: false,
      logger: silentLogger,
    });
    assert.equal(dryRun.publicPrefixEmpty, true);
    assert.equal(dryRun.inventoryEvidence.publicPrefixEmpty, true);
    assert.equal(dryRun.inventoryEvidence.remainingLegacyObjects, 0);
    assert.equal(dryRun.retentionVerification.verifiedPrivateRows, 0);
    assert.equal(dryRun.retentionVerification.unverifiedRows, 1);
    assert.equal(dryRun.unverifiedPrivateRows, 1);
    assert.equal(dryRun.complete, false);

    const execRun = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(execRun.publicPrefixEmpty, true);
    assert.equal(execRun.inventoryEvidence.publicPrefixEmpty, true);
    assert.equal(execRun.retentionVerification.verifiedPrivateRows, 0);
    assert.equal(execRun.retentionVerification.unverifiedRows, 1);
    assert.equal(execRun.complete, false);
  });
});

test("full interrupted, resumed, and idempotent repeat run rehearsal with real file receipt store and lockfile", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const lockPath = `${receiptFile}.lock`;
    const legacyPath1 = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl1 = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath1}`;
    const privatePath1 = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload1 = Buffer.from("RIFFxxxxWEBPVP8 rehearsal-object-1");

    const legacyPath2 = `bug-reports/${REPORT_ID_2}/${UPLOAD_ID_2}.webp`;
    const legacyUrl2 = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath2}`;
    const privatePath2 = `${REPORT_ID_2}/${UPLOAD_ID_2}.webp`;
    const payload2 = Buffer.from("RIFFxxxxWEBPVP8 rehearsal-object-2");

    const mock = createMockClient(
      [
        { id: REPORT_ID, screenshot_url: legacyUrl1, screenshot_object_path: null },
        { id: REPORT_ID_2, screenshot_url: legacyUrl2, screenshot_object_path: null },
      ],
      {
        "smartmap-bucket": new Map([
          [legacyPath1, payload1],
          [legacyPath2, payload2],
        ]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Stage 1: Interrupted before public delete.
    mock.setFailRemove(true);
    const run1 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run1.complete, false);
    assert.equal(run1.migrated, 0);
    assert.equal(run1.retry, 2);
    assert.equal(run1.remainingLegacyObjects, 2);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl1);
    assert.equal(mock.rows[1]?.screenshot_url, legacyUrl2);
    await assert.rejects(() => access(lockPath), { code: "ENOENT" });

    // Stage 2: Resumed, public delete succeeds, interrupted before clearing screenshot_url.
    mock.setFailRemove(false);
    mock.setFailClearUrl(true);
    const run2 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run2.complete, false);
    assert.equal(run2.retiredSources, 2);
    assert.equal(run2.migrated, 0);
    assert.equal(run2.retry, 2);
    assert.equal(run2.remainingLegacyObjects, 0);
    assert.equal(run2.inventoryEvidence.publicPrefixEmpty, true);
    await assert.rejects(() => access(lockPath), { code: "ENOENT" });

    // Stage 3: Resumed completion clears URLs after verifying durable receipt + live private bytes.
    mock.setFailClearUrl(false);
    const run3 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run3.complete, true);
    assert.equal(run3.candidates, 2);
    assert.equal(run3.migrated, 2);
    assert.equal(run3.retiredSources, 0);
    assert.equal(run3.inventoryEvidence.publicPrefixEmpty, true);
    assert.equal(run3.retentionVerification.verifiedMigratedRows, 2);
    assert.equal(run3.retentionVerification.verifiedPrivateRows, 2);
    assert.equal(run3.retentionVerification.unverifiedRows, 0);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath1);
    assert.equal(mock.rows[1]?.screenshot_url, null);
    assert.equal(mock.rows[1]?.screenshot_object_path, privatePath2);
    await assert.rejects(() => access(lockPath), { code: "ENOENT" });

    // Stage 4: Idempotent repeat run verifies already-private rows with zero writes/deletes.
    const eventsBeforeRepeat = mock.events.length;
    const run4 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    const repeatEvents = mock.events.slice(eventsBeforeRepeat);
    assert.equal(run4.complete, true);
    assert.equal(run4.candidates, 0);
    assert.equal(run4.migrated, 0);
    assert.equal(run4.alreadyPrivate, 2);
    assert.equal(run4.inventoryEvidence.publicPrefixEmpty, true);
    assert.equal(run4.retentionVerification.verifiedPrivateRows, 2);
    assert.equal(run4.retentionVerification.unverifiedRows, 0);
    assert.equal(
      repeatEvents.some((e) => e.startsWith("upload:") || e.startsWith("remove:") || e.startsWith("update:")),
      false,
    );
    await assert.rejects(() => access(lockPath), { code: "ENOENT" });
  });
});

test("shared Postgres row-scoped claim contention skips candidate and leftover rows with ZERO Storage/DB mutations and marks complete: false", async () => {
  // Case 1: Candidate row held by another host/operator or in-flight admin delete.
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 contended-candidate-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    mock.setClaimBlocked(REPORT_ID, true);

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.migrated, 0);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.contention, 1);
    assert.equal(result.unresolved.contention, 1);
    assert.ok(result.unresolved.total >= 1);
    assert.equal(result.liveUnresolvedRows, 1);
    assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
    assert.equal(mock.rows[0]?.screenshot_object_path, null);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(mock.buckets.get("bug-report-screenshots")?.size, 0);
    assert.equal(
      mock.events.some(
        (e) =>
          e.startsWith("upload:") ||
          e.startsWith("remove:") ||
          e.startsWith("update:") ||
          e.startsWith("rpc:release:"),
      ),
      false,
      "Must perform ZERO Storage/DB mutations or releases when claim is held elsewhere",
    );
  });

  // Case 2: Resumed leftover orphan row held by another worker or admin delete.
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 contended-leftover-bytes");

    const receipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(payload),
      byteLength: payload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await writeFile(receiptFile, `${JSON.stringify(receipt)}\n`, "utf8");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: null, screenshot_object_path: privatePath }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );
    mock.setClaimBlocked(REPORT_ID, true);

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.complete, false);
    assert.equal(result.retiredSources, 0);
    assert.equal(result.contention, 1);
    assert.equal(result.unresolved.contention, 1);
    assert.equal(result.remainingLegacyObjects, 1);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
    assert.equal(
      mock.events.some((e) => e.startsWith("remove:") || e.startsWith("rpc:release:")),
      false,
    );
  });
});

test("verifyAndRetireLegacySource refuses deletion when live row claim token no longer matches", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 claim-lost-bytes");
    const ourToken = "44444444-4444-4444-8444-444444444444";
    const otherToken = "55555555-5555-4555-8555-555555555555";

    const receiptStore = createFileReceiptStore(receiptFile);
    const receipt = {
      projectOrigin: PROJECT_URL,
      reportId: REPORT_ID,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      sha256: sha256(payload),
      byteLength: payload.length,
      verifiedAt: "2026-12-04T08:00:00.000Z",
    };
    await receiptStore.set(receipt);

    const mock = createMockClient(
      [
        {
          id: REPORT_ID,
          screenshot_url: legacyUrl,
          screenshot_object_path: privatePath,
          screenshot_migration_claim_token: otherToken,
        },
      ],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map([[privatePath, payload]]),
      },
    );

    const outcome = await verifyAndRetireLegacySource({
      client: mock.client,
      projectOrigin: PROJECT_URL,
      receipt,
      sourceBucket: "smartmap-bucket",
      sourcePath: legacyPath,
      destinationPath: privatePath,
      reportId: REPORT_ID,
      claimToken: ourToken,
      expectedRowState: {
        screenshotObjectPath: privatePath,
        screenshotUrl: legacyUrl,
      },
      receiptStore,
    });

    assert.equal(outcome.outcome, "contention");
    assert.equal(outcome.reason, "claim_lost");
    assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  });
});

test("rerun live private-retention verification detects private object byte drift against persisted receipt and marks complete: false", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const originalPayload = Buffer.from("RIFFxxxxWEBPVP8 original-verified-bytes");
    const driftedPrivatePayload = Buffer.from("RIFFxxxxWEBPVP8 DRIFTED-PRIVATE-BYTES");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, originalPayload]]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Run 1: Clean migration persists project-bound receipt on disk.
    const run1 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run1.complete, true);
    assert.equal(run1.retentionVerification.unverifiedRows, 0);

    // Mutate private destination bytes before rerun!
    mock.buckets.get("bug-report-screenshots")?.set(privatePath, driftedPrivatePayload);

    // Run 2 (rerun): Public prefix is empty and candidates === 0, yet persisted receipt
    // verification detects the drifted private object bytes and fails completion!
    const run2 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run2.candidates, 0);
    assert.equal(run2.remainingLegacyObjects, 0);
    assert.equal(run2.inventoryEvidence.publicPrefixEmpty, true);
    assert.equal(run2.retentionVerification.unverifiedRows, 1);
    assert.equal(run2.unverifiedPrivateRows, 1);
    assert.equal(run2.complete, false);
  });
});

test("live post-run rescan catches a newly inserted or remaining row with non-null screenshot_url and marks complete: false", async () => {
  await withTempReceiptFile(async (receiptFile) => {
    const legacyPath1 = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl1 = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath1}`;
    const payload1 = Buffer.from("RIFFxxxxWEBPVP8 first-row-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl1, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath1, payload1]]),
        "bug-report-screenshots": new Map(),
      },
    );

    // Right before post-run live rescan, a new row with non-null screenshot_url appears!
    mock.setOnBeforePostRunRescan(() => {
      mock.rows.push({
        id: REPORT_ID_2,
        screenshot_url: `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/${UPLOAD_ID_2}.webp`,
        screenshot_object_path: null,
        screenshot_migration_claim_token: null,
      });
    });

    const result = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });

    assert.equal(result.migrated, 1);
    assert.equal(result.remainingLegacyObjects, 0);
    assert.equal(result.retentionVerification.unverifiedRows, 0);
    assert.equal(result.liveUnresolvedRows, 1);
    assert.equal(result.unresolved.liveUnresolvedRows, 1);
    assert.equal(result.unresolved.total, 1);
    assert.equal(result.complete, false);
  });
});
