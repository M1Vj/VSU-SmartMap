import assert from "node:assert/strict";
import test, { mock } from "node:test";

const VALID_BUG_ID = "550e8400-e29b-41d4-a716-446655440000";
const OTHER_BUG_ID = "770e8400-e29b-41d4-a716-446655440099";
const VALID_UPLOAD_ID = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

let isAdmin = true;
let revalidatedPaths: string[] = [];
let serviceClientCreations = 0;
let updateResult: { data: { id: string } | null; error: { message: string } | null } = {
  data: { id: VALID_BUG_ID },
  error: null,
};
let updateCalls: Array<{ values: Record<string, unknown>; id: string }> = [];
let fetchReportResult: {
  data: {
    id: string;
    screenshot_object_path?: string | null;
    screenshot_url: string | null;
  } | null;
  error: { message: string } | null;
} = {
  data: {
    id: VALID_BUG_ID,
    screenshot_object_path: null,
    screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
  },
  error: null,
};
let otherLegacyRows: Array<{ id: string; screenshot_url: string | null }> = [];
let refCheckError: { message: string } | null = null;
let deleteError: { message: string } | null = null;
let deletedIds: string[] = [];
let removedPaths: Array<{ bucket: string; paths: string[] }> = [];
let removeErrorsByBucket: Record<
  string,
  { status?: number; statusCode?: number | string; code?: string; message: string } | Error | null
> = {};
let events: string[] = [];

mock.module("next/cache", {
  namedExports: {
    revalidatePath(path: string) {
      revalidatedPaths.push(path);
    },
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async requireAdminSession() {
      if (!isAdmin) {
        throw new Error("NEXT_REDIRECT:/admin/login");
      }
      return {
        user: { id: "admin-1" },
        roles: ["admin"],
      };
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      serviceClientCreations += 1;
      return {
        from(table: string) {
          assert.equal(table, "bug_reports");
          return {
            update(values: Record<string, unknown>) {
              return {
                eq(_column: string, id: string) {
                  updateCalls.push({ values, id });
                  return {
                    select(columns: string) {
                      assert.equal(columns, "id");
                      return {
                        async maybeSingle() {
                          return updateResult;
                        },
                      };
                    },
                  };
                },
              };
            },
            select() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      events.push("db:fetch");
                      return fetchReportResult;
                    },
                  };
                },
                neq(_col: string, excludeId: string) {
                  return {
                    not(_col2: string, _op: string, _val: unknown) {
                      return {
                        order(_orderCol: string, _opts: { ascending: boolean }) {
                          return {
                            async range(from: number, to: number) {
                              events.push("db:ref-check");
                              if (refCheckError) {
                                return { data: null, error: refCheckError };
                              }
                              const filtered = otherLegacyRows.filter(
                                (r) => r.id !== excludeId && r.screenshot_url !== null,
                              );
                              return {
                                data: filtered.slice(from, to + 1),
                                error: null,
                              };
                            },
                          };
                        },
                      };
                    },
                  };
                },
              };
            },
            delete() {
              return {
                async eq(_column: string, id: string) {
                  events.push(`db:delete:${id}`);
                  deletedIds.push(id);
                  return { error: deleteError };
                },
              };
            },
          };
        },
        storage: {
          from(bucket: string) {
            return {
              async remove(paths: string[]) {
                events.push(`storage:remove:${bucket}:${paths.join(",")}`);
                removedPaths.push({ bucket, paths });
                const configuredError = removeErrorsByBucket[bucket];
                if (configuredError instanceof Error) {
                  throw configuredError;
                }
                if (configuredError) {
                  return { data: null, error: configuredError };
                }
                return { data: [], error: null };
              },
            };
          },
        },
      };
    },
  },
});

const actionsModule = import("./actions.ts");
const screenshotPathModule = import("./screenshot-path.ts");

function reset() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  isAdmin = true;
  revalidatedPaths = [];
  serviceClientCreations = 0;
  updateResult = { data: { id: VALID_BUG_ID }, error: null };
  updateCalls = [];
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: null,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
    },
    error: null,
  };
  otherLegacyRows = [];
  refCheckError = null;
  deleteError = null;
  deletedIds = [];
  removedPaths = [];
  removeErrorsByBucket = {};
  events = [];
}

test.beforeEach(reset);

test("getBugScreenshotStoragePath accepts valid Supabase public URLs and relative paths", async () => {
  const { getBugScreenshotStoragePath } = await screenshotPathModule;
  const expectedPath = `bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`;

  assert.equal(
    getBugScreenshotStoragePath(
      `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/${expectedPath}`,
    ),
    expectedPath,
  );
  assert.equal(
    getBugScreenshotStoragePath(
      `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/${expectedPath}?download=1`,
    ),
    expectedPath,
  );
  assert.equal(getBugScreenshotStoragePath(expectedPath), expectedPath);
});

test("getBugScreenshotStoragePath rejects foreign origins, traversal, malformed encoding, and non-bug-report paths", async () => {
  const { getBugScreenshotStoragePath } = await screenshotPathModule;
  const validSuffix = `bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`;

  const rejectedInputs: Array<string | null> = [
    null,
    "",
    `https://evil.example/storage/v1/object/public/smartmap-bucket/${validSuffix}`,
    `https://project.supabase.co.evil.example/storage/v1/object/public/smartmap-bucket/${validSuffix}`,
    `http://project.supabase.co/storage/v1/object/public/smartmap-bucket/${validSuffix}`,
    `//project.supabase.co/storage/v1/object/public/smartmap-bucket/${validSuffix}`,
    `https://project.supabase.co/storage/v1/object/public/other-bucket/${validSuffix}`,
    `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/facilities/${VALID_BUG_ID}/hero.webp`,
    `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/%2e%2e/%2e%2e/facilities/hero.webp`,
    `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/%E0%A4%A.webp`,
    `bug-reports/${VALID_BUG_ID}/../facilities/hero.webp`,
    `bug-reports/${VALID_BUG_ID}/%E0%A4%A.webp`,
    `bug-reports/${VALID_BUG_ID}/shot%2fextra.webp`,
    `bug-reports/${VALID_BUG_ID}/shot%00.webp`,
    `bug-reports/${VALID_BUG_ID}/shot\0.webp`,
    `bug-reports/${VALID_BUG_ID}\\shot.webp`,
    `bug-reports/not-hex-xyz/shot.webp`,
    `bug-reports/---/shot.webp`,
    `facilities/${VALID_BUG_ID}/hero.webp`,
    `/bug-reports/${VALID_BUG_ID}/shot.webp`,
  ];

  for (const candidate of rejectedInputs) {
    assert.equal(
      getBugScreenshotStoragePath(candidate),
      null,
      `Expected null for ${String(candidate)}`,
    );
  }

  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.equal(
    getBugScreenshotStoragePath(
      `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/${validSuffix}`,
    ),
    null,
  );
});

test("updateBugReportStatusAction enforces admin auth before touching DB", async () => {
  isAdmin = false;
  const { updateBugReportStatusAction } = await actionsModule;

  await assert.rejects(
    () => updateBugReportStatusAction(VALID_BUG_ID, "RESOLVED"),
    /NEXT_REDIRECT:\/admin\/login/,
  );
  assert.equal(serviceClientCreations, 0);
});

test("updateBugReportStatusAction validates bugId and status with Zod", async () => {
  const { updateBugReportStatusAction } = await actionsModule;

  assert.deepEqual(
    await updateBugReportStatusAction("not-a-uuid", "RESOLVED"),
    { error: "Invalid bug report status update." },
  );
  assert.deepEqual(
    await updateBugReportStatusAction(VALID_BUG_ID, "INVALID" as never),
    { error: "Invalid bug report status update." },
  );
  assert.equal(serviceClientCreations, 0);
});

test("updateBugReportStatusAction updates status via service role and revalidates admin routes", async () => {
  const { updateBugReportStatusAction } = await actionsModule;

  const result = await updateBugReportStatusAction(VALID_BUG_ID, "IN_PROGRESS");

  assert.deepEqual(result, { success: true });
  assert.equal(serviceClientCreations, 1);
  assert.deepEqual(updateCalls, [
    { id: VALID_BUG_ID, values: { status: "IN_PROGRESS" } },
  ]);
  assert.deepEqual(revalidatedPaths, ["/admin/bugs", "/admin"]);
});

test("updateBugReportStatusAction handles not-found and DB errors safely", async () => {
  const { updateBugReportStatusAction } = await actionsModule;

  updateResult = { data: null, error: null };
  assert.deepEqual(
    await updateBugReportStatusAction(VALID_BUG_ID, "CLOSED"),
    { error: "Bug report not found." },
  );
  assert.equal(revalidatedPaths.length, 0);

  updateResult = { data: null, error: { message: "pg internal timeout" } };
  const errResult = await updateBugReportStatusAction(VALID_BUG_ID, "CLOSED");
  assert.deepEqual(errResult, { error: "Failed to update bug report status." });
});

test("deleteBugReportAction enforces auth and deletes owned Storage objects BEFORE deleting DB row", async () => {
  const { deleteBugReportAction } = await actionsModule;

  isAdmin = false;
  await assert.rejects(
    () => deleteBugReportAction(VALID_BUG_ID),
    /NEXT_REDIRECT:\/admin\/login/,
  );
  assert.equal(serviceClientCreations, 0);

  // Owned legacy screenshot URL: ref check -> storage remove -> DB delete
  reset();
  const okResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(okResult, { success: true });
  assert.deepEqual(deletedIds, [VALID_BUG_ID]);
  assert.deepEqual(removedPaths, [
    {
      bucket: "smartmap-bucket",
      paths: [`bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`],
    },
  ]);
  assert.deepEqual(revalidatedPaths, ["/admin/bugs", "/admin"]);
  const legacyRemoveIdx = events.findIndex((e) => e.startsWith("storage:remove:smartmap-bucket:"));
  const dbDeleteIdx = events.indexOf(`db:delete:${VALID_BUG_ID}`);
  assert.ok(legacyRemoveIdx >= 0 && dbDeleteIdx > legacyRemoveIdx);

  // Owned private screenshot_object_path: storage remove -> DB delete
  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: `${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    error: null,
  };
  const privateResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(privateResult, { success: true });
  assert.deepEqual(removedPaths, [
    {
      bucket: "bug-report-screenshots",
      paths: [`${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`],
    },
  ]);
  assert.ok(
    events.indexOf(`db:delete:${VALID_BUG_ID}`) >
      events.findIndex((e) => e.startsWith("storage:remove:bug-report-screenshots:")),
  );
});

test("deleteBugReportAction rejects and skips deleting any Storage path outside the target bug report's exact <bugId>/ folder", async () => {
  const { deleteBugReportAction } = await actionsModule;

  const unownedCases: Array<{
    label: string;
    screenshot_object_path: string | null;
    screenshot_url: string | null;
  }> = [
    {
      label: "cross-report private screenshot_object_path",
      screenshot_object_path: `${OTHER_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    {
      label: "malformed traversal private screenshot_object_path",
      screenshot_object_path: `../${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    {
      label: "cross-report legacy URL",
      screenshot_object_path: null,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${OTHER_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
    },
    {
      label: "cross-report relative legacy path",
      screenshot_object_path: null,
      screenshot_url: `bug-reports/${OTHER_BUG_ID}/screenshot-1.webp`,
    },
    {
      label: "broad hex folder legacy path",
      screenshot_object_path: null,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/deadbeef/shot.webp`,
    },
    {
      label: "non-webp legacy filename inside report folder",
      screenshot_object_path: null,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/shot.png`,
    },
    {
      label: "foreign origin legacy URL",
      screenshot_object_path: null,
      screenshot_url:
        "https://evil.example/storage/v1/object/public/smartmap-bucket/facilities/123/hero.webp",
    },
  ];

  for (const tc of unownedCases) {
    reset();
    fetchReportResult = {
      data: {
        id: VALID_BUG_ID,
        screenshot_object_path: tc.screenshot_object_path,
        screenshot_url: tc.screenshot_url,
      },
      error: null,
    };
    const result = await deleteBugReportAction(VALID_BUG_ID);
    assert.deepEqual(result, { success: true }, tc.label);
    assert.equal(removedPaths.length, 0, `Must NEVER call storage.remove for: ${tc.label}`);
    assert.deepEqual(deletedIds, [VALID_BUG_ID], tc.label);
  }
});

test("deleteBugReportAction skips legacy object deletion if another bug_reports row still references it", async () => {
  const { deleteBugReportAction } = await actionsModule;
  const sharedUrl = `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`;

  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: null,
      screenshot_url: sharedUrl,
    },
    error: null,
  };
  otherLegacyRows = [
    {
      id: OTHER_BUG_ID,
      screenshot_url: `${sharedUrl}?shared=1`,
    },
  ];

  const result = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(result, { success: true });
  assert.equal(removedPaths.length, 0);
  assert.deepEqual(deletedIds, [VALID_BUG_ID]);
});

test("deleteBugReportAction preserves the bug_reports row and returns retryable error when Storage removal or ref check fails", async () => {
  const { deleteBugReportAction } = await actionsModule;

  // Case 1: Private storage removal returns 500 error -> DB row preserved!
  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: `${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    error: null,
  };
  removeErrorsByBucket["bug-report-screenshots"] = {
    status: 500,
    message: "Storage timeout",
  };
  const privateErr = await deleteBugReportAction(VALID_BUG_ID);
  assert.ok(privateErr.error);
  assert.match(privateErr.error, /retry/i);
  assert.equal(deletedIds.length, 0);
  assert.equal(revalidatedPaths.length, 0);

  // Case 2: Legacy storage removal throws network error -> DB row preserved!
  reset();
  removeErrorsByBucket["smartmap-bucket"] = new Error("Network reset");
  const legacyErr = await deleteBugReportAction(VALID_BUG_ID);
  assert.ok(legacyErr.error);
  assert.match(legacyErr.error, /retry/i);
  assert.equal(deletedIds.length, 0);
  assert.equal(revalidatedPaths.length, 0);

  // Case 3: Reference check query fails -> neither storage nor DB row deleted!
  reset();
  refCheckError = { message: "DB connection error" };
  const refErr = await deleteBugReportAction(VALID_BUG_ID);
  assert.ok(refErr.error);
  assert.match(refErr.error, /retry/i);
  assert.equal(removedPaths.length, 0);
  assert.equal(deletedIds.length, 0);
  assert.equal(revalidatedPaths.length, 0);
});

test("deleteBugReportAction deletes DB row cleanly when Storage removal returns 404 (object already gone)", async () => {
  const { deleteBugReportAction } = await actionsModule;

  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: `${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    error: null,
  };
  removeErrorsByBucket["bug-report-screenshots"] = {
    status: 404,
    message: "Object not found",
  };

  const result = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(result, { success: true });
  assert.deepEqual(deletedIds, [VALID_BUG_ID]);
  assert.deepEqual(revalidatedPaths, ["/admin/bugs", "/admin"]);
});

test("deleteBugReportAction finishes ALL read-only checks (including legacy reference check) strictly BEFORE the first storage.remove", async () => {
  const { deleteBugReportAction } = await actionsModule;

  // Case 1: Normal legacy deletion executes db:fetch -> db:ref-check -> storage:remove -> db:delete.
  reset();
  const okResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(okResult, { success: true });
  const fetchIdx = events.indexOf("db:fetch");
  const refCheckIdx = events.indexOf("db:ref-check");
  const firstStorageRemoveIdx = events.findIndex((e) => e.startsWith("storage:remove:"));
  const dbDeleteIdx = events.indexOf(`db:delete:${VALID_BUG_ID}`);
  assert.ok(fetchIdx >= 0, "Expected db:fetch event");
  assert.ok(refCheckIdx > fetchIdx, "Expected db:ref-check after db:fetch");
  assert.ok(
    firstStorageRemoveIdx > refCheckIdx,
    "Expected all read-only checks (db:ref-check) strictly before the first storage.remove",
  );
  assert.ok(dbDeleteIdx > firstStorageRemoveIdx, "Expected db:delete strictly after storage.remove");

  // Case 2: Unowned private path + valid legacy URL when ref check fails -> ZERO storage.remove and ZERO db:delete.
  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: `${OTHER_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
    },
    error: null,
  };
  refCheckError = { message: "Reference query timed out" };
  const errResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.ok(errResult.error);
  assert.match(errResult.error, /retry/i);
  assert.equal(removedPaths.length, 0);
  assert.equal(deletedIds.length, 0);
  assert.equal(revalidatedPaths.length, 0);
});

test("deleteBugReportAction blocks deletion with retryable error and ZERO mutations when row is mid-migration (both valid screenshot_object_path and non-null screenshot_url)", async () => {
  const { deleteBugReportAction } = await actionsModule;

  const midMigrationCases = [
    {
      label: "valid private path + full legacy URL",
      screenshot_object_path: `${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: `https://project.supabase.co/storage/v1/object/public/smartmap-bucket/bug-reports/${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
    },
    {
      label: "valid private path + relative legacy path",
      screenshot_object_path: `${VALID_BUG_ID}/${VALID_UPLOAD_ID}.webp`,
      screenshot_url: `bug-reports/${VALID_BUG_ID}/legacy-shot.webp`,
    },
  ];

  for (const tc of midMigrationCases) {
    reset();
    fetchReportResult = {
      data: {
        id: VALID_BUG_ID,
        screenshot_object_path: tc.screenshot_object_path,
        screenshot_url: tc.screenshot_url,
      },
      error: null,
    };

    const result = await deleteBugReportAction(VALID_BUG_ID);
    assert.deepEqual(
      result,
      {
        error:
          "This bug report has an active screenshot migration in progress. Wait for migration to finish and retry.",
      },
      tc.label,
    );
    assert.equal(removedPaths.length, 0, `Must perform ZERO storage removals for: ${tc.label}`);
    assert.equal(deletedIds.length, 0, `Must perform ZERO DB deletions for: ${tc.label}`);
    assert.equal(revalidatedPaths.length, 0, `Must not revalidate paths for: ${tc.label}`);
    assert.deepEqual(events, ["db:fetch"], `Must abort before ref-check/storage/delete for: ${tc.label}`);
  }
});
