import assert from "node:assert/strict";
import test, { mock } from "node:test";

const VALID_BUG_ID = "550e8400-e29b-41d4-a716-446655440000";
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
let deleteError: { message: string } | null = null;
let deletedIds: string[] = [];
let removedPaths: Array<{ bucket: string; paths: string[] }> = [];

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
                      return fetchReportResult;
                    },
                  };
                },
              };
            },
            delete() {
              return {
                async eq(_column: string, id: string) {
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
                removedPaths.push({ bucket, paths });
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
  deleteError = null;
  deletedIds = [];
  removedPaths = [];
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

test("deleteBugReportAction enforces auth, removes valid screenshot, and ignores unsafe URLs", async () => {
  const { deleteBugReportAction } = await actionsModule;

  isAdmin = false;
  await assert.rejects(
    () => deleteBugReportAction(VALID_BUG_ID),
    /NEXT_REDIRECT:\/admin\/login/,
  );
  assert.equal(serviceClientCreations, 0);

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

  // Unsafe foreign URL must not trigger storage removal
  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: null,
      screenshot_url:
        "https://evil.example/storage/v1/object/public/smartmap-bucket/facilities/123/hero.webp",
    },
    error: null,
  };
  const safeSkipResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(safeSkipResult, { success: true });
  assert.equal(removedPaths.length, 0);

  // Private screenshot_object_path removes from bug-report-screenshots bucket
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

  // Malformed private screenshot_object_path is ignored safely
  reset();
  fetchReportResult = {
    data: {
      id: VALID_BUG_ID,
      screenshot_object_path: `../${VALID_UPLOAD_ID}.webp`,
      screenshot_url: null,
    },
    error: null,
  };
  const malformedPrivateResult = await deleteBugReportAction(VALID_BUG_ID);
  assert.deepEqual(malformedPrivateResult, { success: true });
  assert.equal(removedPaths.length, 0);
});
