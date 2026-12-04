import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createFileReceiptStore,
  createMemoryReceiptStore,
  extractLegacySourceRef,
  parseCliArgs,
  parseLegacyBugScreenshotUrl,
  runBugScreenshotMigration,
} from "./migrate-bug-screenshots.mjs";

const PROJECT_URL = "https://project.supabase.co";
const REPORT_ID = "11111111-1111-4111-8111-111111111111";
const REPORT_ID_2 = "22222222-2222-4222-8222-222222222222";
const REPORT_ID_3 = "33333333-3333-4333-8333-333333333333";
const UPLOAD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UPLOAD_ID_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type BugRow = {
  id: string;
  screenshot_url: string | null;
  screenshot_object_path: string | null;
};

type ListOptions = {
  limit?: number;
  offset?: number;
};

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function createMockClient(
  initialRows: BugRow[],
  initialBuckets: Record<string, Map<string, Buffer>>,
) {
  const rows = initialRows.map((row) => ({ ...row }));
  const buckets = new Map<string, Map<string, Buffer>>(
    Object.entries(initialBuckets).map(([name, files]) => [name, new Map(files)]),
  );
  const events: string[] = [];
  let corruptPrivateDownload = false;
  let failRemove = false;
  let failClearUrl = false;
  let failListBucket: string | null = null;

  const client = {
    storage: {
      from(bucket: string) {
        const store = buckets.get(bucket) ?? new Map<string, Buffer>();
        buckets.set(bucket, store);
        return {
          async list(prefix = "", options: ListOptions = {}) {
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
            for (const p of paths) {
              store.delete(p);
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
    setFailClearUrl(value: boolean) {
      failClearUrl = value;
    },
    setFailListBucket(bucket: string | null) {
      failListBucket = bucket;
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
    // Cross-report ownership violation (UUID filename and non-UUID legacy filename)
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID_2}/screenshot-1.webp`,
    `bug-reports/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    `bug-reports/${REPORT_ID_2}/screenshot-1.webp`,
    // Broad hex folder that previously slipped past PREFIXED_LEGACY_WEBP
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/deadbeef/screenshot-1.webp`,
    `bug-reports/deadbeef/screenshot-1.webp`,
    // Cross-report private bucket URL
    `${PROJECT_URL}/storage/v1/object/public/bug-report-screenshots/${REPORT_ID_2}/${UPLOAD_ID}.webp`,
    // Wrong depth / prefix / filename
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/nested/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/bad name.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/facilities/hero.webp`,
    // Cross-origin, traversal, encoding, query, non-webp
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
    retry: 0,
    inventory: {
      totalRows: 3,
      legacyObjects: 2,
      privateObjects: 1,
    },
    unresolved: {
      quarantined: 1,
      ambiguousReferences: 0,
      unreconciledLegacyObjects: 1,
      unverifiedResume: 0,
      retry: 0,
      total: 2,
    },
  });
  assert.equal(mock.events.length, 0);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  assert.equal(mock.rows[0]?.screenshot_object_path, null);
  assert.equal(mock.buckets.get("smartmap-bucket")?.size, 2);
});

test("runBugScreenshotMigration --execute runs safe two-phase copy, verify, DB update, and Phase 2 retirement", async () => {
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
  const receiptStore = createMemoryReceiptStore();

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

  // Verify strict two-phase ordering: ALL Phase 1 uploads, readbacks, path updates, and URL clears happen BEFORE Phase 2 source removals.
  const upload1Idx = mock.events.indexOf(`upload:bug-report-screenshots/${privatePath1}`);
  const verify1Idx = mock.events.indexOf(`download:bug-report-screenshots/${privatePath1}`);
  const clearUrl2Idx = mock.events.findLastIndex((e) => e.includes('"screenshot_url":null'));
  const firstRemoveIdx = mock.events.findIndex((e) => e.startsWith("remove:"));
  assert.ok(upload1Idx >= 0 && verify1Idx > upload1Idx);
  assert.ok(clearUrl2Idx > verify1Idx);
  assert.ok(firstRemoveIdx > clearUrl2Idx);

  // Durable receipts recorded with exact SHA-256 and byteLength.
  const receipt1 = await receiptStore.get({
    reportId: REPORT_ID,
    sourceBucket: "smartmap-bucket",
    sourcePath: legacyPath1,
    destinationPath: privatePath1,
  });
  assert.ok(receipt1);
  assert.equal(receipt1.sha256, sha256(payload1));
  assert.equal(receipt1.byteLength, payload1.length);
});

test("runBugScreenshotMigration quarantines cross-report legacy URLs and never copies or deletes them", async () => {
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
  });

  assert.equal(result.complete, false);
  assert.equal(result.candidates, 0);
  assert.equal(result.migrated, 0);
  assert.equal(result.retiredSources, 0);
  assert.equal(result.invalidScreenshotUrls, 1);
  assert.equal(result.quarantined, 1);
  assert.equal(result.unresolved.quarantined, 1);
  assert.equal(mock.rows[0]?.screenshot_url, crossReportUrl);
  assert.equal(mock.rows[0]?.screenshot_object_path, null);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  assert.equal(mock.buckets.get("bug-report-screenshots")?.size, 0);
  assert.equal(mock.events.length, 0);
});

test("runBugScreenshotMigration refuses to retire a legacy source referenced by multiple rows (shared/ambiguous reference)", async () => {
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

test("runBugScreenshotMigration preserves legacy object if Phase 1 URL clear fails (remaining references > 0)", async () => {
  const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
  const payload = Buffer.from("RIFFxxxxWEBPVP8 valid-webp-bytes");
  const mock = createMockClient(
    [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
    {
      "smartmap-bucket": new Map([[legacyPath, payload]]),
      "bug-report-screenshots": new Map(),
    },
  );
  mock.setFailClearUrl(true);

  const result = await runBugScreenshotMigration({
    client: mock.client,
    projectUrl: PROJECT_URL,
    execute: true,
    logger: silentLogger,
  });

  assert.equal(result.complete, false);
  assert.equal(result.migrated, 0);
  assert.equal(result.retiredSources, 0);
  assert.equal(result.retry, 1);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
});

test("runBugScreenshotMigration preserves legacy public object and DB row if private copy verification fails", async () => {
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

test("runBugScreenshotMigration on resume refuses source retirement when pre-existing destination bytes do not match source", async () => {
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
  });

  assert.equal(result.complete, false);
  assert.equal(result.migrated, 0);
  assert.equal(result.retiredSources, 0);
  assert.equal(result.unresolved.unverifiedResume, 1);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
});

test("runBugScreenshotMigration on resume refuses clearing screenshot_url when source is missing and no durable receipt exists", async () => {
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
  });

  assert.equal(result.complete, false);
  assert.equal(result.migrated, 0);
  assert.equal(result.unresolved.unverifiedResume, 1);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
});

test("runBugScreenshotMigration on resume with missing source succeeds ONLY when durable receipt matches live destination SHA-256", async () => {
  const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
  const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
  const validPayload = Buffer.from("RIFFxxxxWEBPVP8 verified-resume-bytes");

  const validReceipt = {
    reportId: REPORT_ID,
    sourceBucket: "smartmap-bucket",
    sourcePath: legacyPath,
    destinationPath: privatePath,
    sha256: sha256(validPayload),
    byteLength: validPayload.length,
    verifiedAt: "2026-12-04T08:00:00.000Z",
  };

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
    receiptStore: createMemoryReceiptStore([validReceipt]),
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
    receiptStore: createMemoryReceiptStore([validReceipt]),
  });
  assert.equal(matchResult.complete, true);
  assert.equal(matchResult.migrated, 1);
  assert.equal(matchResult.unresolved.total, 0);
  assert.equal(matchMock.rows[0]?.screenshot_url, null);
  assert.equal(matchMock.rows[0]?.screenshot_object_path, privatePath);
});

test("runBugScreenshotMigration on resume with matching source and destination SHA-256 completes and retires legacy source", async () => {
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
  });

  assert.equal(result.complete, true);
  assert.equal(result.migrated, 1);
  assert.equal(result.retiredSources, 1);
  assert.equal(mock.rows[0]?.screenshot_url, null);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);
});

test("runBugScreenshotMigration persists durable file receipt and finishes leftover retirement on subsequent run", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "smartmap-receipt-test-"));
  const receiptFile = path.join(tempDir, "receipts.jsonl");

  try {
    const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
    const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/${legacyPath}`;
    const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
    const payload = Buffer.from("RIFFxxxxWEBPVP8 durable-receipt-bytes");

    const mock = createMockClient(
      [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
      {
        "smartmap-bucket": new Map([[legacyPath, payload]]),
        "bug-report-screenshots": new Map(),
      },
    );
    mock.setFailRemove(true);

    // Run 1: Phase 1 succeeds and writes durable receipt to disk, Phase 2 remove fails -> incomplete.
    const run1 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run1.complete, false);
    assert.equal(run1.migrated, 1);
    assert.equal(run1.retiredSources, 0);
    assert.equal(run1.retry, 1);
    assert.equal(mock.rows[0]?.screenshot_url, null);
    assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);

    // Run 2: Reloads durable receipt from disk, verifies destination bytes, retires leftover legacy source -> complete.
    mock.setFailRemove(false);
    const run2 = await runBugScreenshotMigration({
      client: mock.client,
      projectUrl: PROJECT_URL,
      execute: true,
      logger: silentLogger,
      receiptStore: createFileReceiptStore(receiptFile),
    });
    assert.equal(run2.complete, true);
    assert.equal(run2.candidates, 0);
    assert.equal(run2.alreadyPrivate, 1);
    assert.equal(run2.retiredSources, 1);
    assert.equal(run2.unreconciledLegacyObjects, 0);
    assert.equal(run2.unresolved.total, 0);
    assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("runBugScreenshotMigration detects unreconciled legacy storage objects and marks run incomplete", async () => {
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
  });

  assert.equal(result.complete, false);
  assert.equal(result.unreconciledLegacyObjects, 1);
  assert.equal(result.unresolved.unreconciledLegacyObjects, 1);
  assert.equal(result.unresolved.total, 1);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(orphanPath), true);
  assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
});

test("runBugScreenshotMigration fails closed if storage inventory listing fails", async () => {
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
      }),
    /Unable to inventory storage objects/,
  );
  assert.equal(mock.events.length, 0);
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
  });
  assert.equal(result.complete, false);
  assert.equal(result.candidates, 0);
  assert.equal(result.quarantined, 1);
  assert.equal(result.unresolved.quarantined, 1);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  assert.equal(mock.events.length, 0);

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "smartmap-corrupt-receipt-"));
  const corruptFile = path.join(tempDir, "receipts.jsonl");
  try {
    await writeFile(corruptFile, "{not-valid-json\n", "utf8");
    const store = createFileReceiptStore(corruptFile);
    await assert.rejects(
      () =>
        store.get({
          reportId: REPORT_ID,
          sourceBucket: "smartmap-bucket",
          sourcePath: legacyPath,
          destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
        }),
      /Corrupt receipt entry/,
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("runBugScreenshotMigration dry-run reports complete: true only when zero candidates and zero unresolved items remain", async () => {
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
  assert.equal(result.unresolved.total, 0);
});
