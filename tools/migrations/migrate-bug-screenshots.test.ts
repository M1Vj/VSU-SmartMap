import assert from "node:assert/strict";
import test from "node:test";

import {
  parseLegacyBugScreenshotUrl,
  runBugScreenshotMigration,
} from "./migrate-bug-screenshots.mjs";

const PROJECT_URL = "https://project.supabase.co";
const REPORT_ID = "11111111-1111-4111-8111-111111111111";
const REPORT_ID_2 = "22222222-2222-4222-8222-222222222222";
const UPLOAD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

type BugRow = {
  id: string;
  screenshot_url: string | null;
  screenshot_object_path: string | null;
};

function createMockClient(initialRows: BugRow[], initialBuckets: Record<string, Map<string, Buffer>>) {
  const rows = initialRows.map((row) => ({ ...row }));
  const buckets = new Map<string, Map<string, Buffer>>(
    Object.entries(initialBuckets).map(([name, files]) => [name, new Map(files)]),
  );
  const events: string[] = [];
  let corruptPrivateDownload = false;

  const client = {
    storage: {
      from(bucket: string) {
        const store = buckets.get(bucket) ?? new Map<string, Buffer>();
        buckets.set(bucket, store);
        return {
          async download(path: string) {
            events.push(`download:${bucket}/${path}`);
            const bytes = store.get(path);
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
          async upload(path: string, bytes: Buffer) {
            events.push(`upload:${bucket}/${path}`);
            if (store.has(path)) {
              return { error: { message: "The resource already exists" } };
            }
            store.set(path, Buffer.from(bytes));
            return { error: null };
          },
          async remove(paths: string[]) {
            events.push(`remove:${bucket}/${paths.join(",")}`);
            for (const path of paths) {
              store.delete(path);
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
  };
}

const silentLogger = { info() {}, error() {} } as unknown as Console;

test("parseLegacyBugScreenshotUrl parses valid smartmap-bucket bug-reports URLs and rejects unsafe inputs", () => {
  const validUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  assert.deepEqual(parseLegacyBugScreenshotUrl(validUrl, PROJECT_URL, REPORT_ID), {
    bucket: "smartmap-bucket",
    objectPath: `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
    destinationPath: `${REPORT_ID}/${UPLOAD_ID}.webp`,
  });

  // Legacy non-UUID filename deterministically maps to <reportId>/<derived-uuid>.webp.
  const legacyNamed = parseLegacyBugScreenshotUrl(
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/screenshot-1.webp`,
    PROJECT_URL,
    REPORT_ID,
  );
  assert.ok(legacyNamed);
  assert.match(
    legacyNamed.destinationPath,
    new RegExp(`^${REPORT_ID}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}\\.webp$`),
  );

  // Unsafe / cross-origin / traversal / wrong-bucket / non-webp URLs are rejected.
  for (const badUrl of [
    `https://evil.example/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/facilities/hero.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/../hero.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/%2e%2e/hero.webp`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp?token=1`,
    `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.png`,
    `bug-reports/${REPORT_ID}/../secret.webp`,
  ]) {
    assert.equal(parseLegacyBugScreenshotUrl(badUrl, PROJECT_URL, REPORT_ID), null, badUrl);
  }
});

test("runBugScreenshotMigration defaults to dry-run and performs zero storage or DB writes", async () => {
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const mock = createMockClient(
    [
      { id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null },
      { id: REPORT_ID_2, screenshot_url: null, screenshot_object_path: `${REPORT_ID_2}/${UPLOAD_ID}.webp` },
      { id: "33333333-3333-4333-8333-333333333333", screenshot_url: "https://evil.example/a.webp", screenshot_object_path: null },
    ],
    {
      "smartmap-bucket": new Map([[`bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`, Buffer.from("RIFFxxxxWEBPVP8 ")]]),
      "bug-report-screenshots": new Map(),
    },
  );

  const result = await runBugScreenshotMigration({
    client: mock.client,
    projectUrl: PROJECT_URL,
    logger: silentLogger,
  });

  assert.deepEqual(result, {
    execute: false,
    candidates: 1,
    migrated: 0,
    alreadyPrivate: 1,
    invalidScreenshotUrls: 1,
    retry: 0,
  });
  assert.equal(mock.events.length, 0);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  assert.equal(mock.rows[0]?.screenshot_object_path, null);
  assert.equal(mock.buckets.get("bug-report-screenshots")?.size, 0);
});

test("runBugScreenshotMigration --execute copies, verifies, updates DB, removes legacy object, and clears screenshot_url", async () => {
  const legacyUrl = `${PROJECT_URL}/storage/v1/object/public/smartmap-bucket/bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const legacyPath = `bug-reports/${REPORT_ID}/${UPLOAD_ID}.webp`;
  const privatePath = `${REPORT_ID}/${UPLOAD_ID}.webp`;
  const payload = Buffer.from("RIFFxxxxWEBPVP8 valid-webp-bytes");
  const mock = createMockClient(
    [{ id: REPORT_ID, screenshot_url: legacyUrl, screenshot_object_path: null }],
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

  assert.deepEqual(result, {
    execute: true,
    candidates: 1,
    migrated: 1,
    alreadyPrivate: 0,
    invalidScreenshotUrls: 0,
    retry: 0,
  });
  assert.equal(mock.rows[0]?.screenshot_object_path, privatePath);
  assert.equal(mock.rows[0]?.screenshot_url, null);
  assert.deepEqual(mock.buckets.get("bug-report-screenshots")?.get(privatePath), payload);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), false);

  // Verify strict ordering: upload -> readback verify -> DB path update -> legacy remove -> clear URL.
  const uploadIdx = mock.events.indexOf(`upload:bug-report-screenshots/${privatePath}`);
  const verifyIdx = mock.events.indexOf(`download:bug-report-screenshots/${privatePath}`);
  const setPathIdx = mock.events.findIndex((e) => e.includes("screenshot_object_path"));
  const removeIdx = mock.events.indexOf(`remove:smartmap-bucket/${legacyPath}`);
  const clearUrlIdx = mock.events.findIndex((e) => e.includes('"screenshot_url":null'));
  assert.ok(uploadIdx >= 0 && verifyIdx > uploadIdx);
  assert.ok(setPathIdx > verifyIdx);
  assert.ok(removeIdx > setPathIdx);
  assert.ok(clearUrlIdx > removeIdx);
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

  assert.equal(result.migrated, 0);
  assert.equal(result.retry, 1);
  assert.equal(mock.rows[0]?.screenshot_url, legacyUrl);
  assert.equal(mock.rows[0]?.screenshot_object_path, null);
  assert.equal(mock.buckets.get("smartmap-bucket")?.has(legacyPath), true);
  assert.equal(mock.events.some((e) => e.startsWith("remove:")), false);
});
