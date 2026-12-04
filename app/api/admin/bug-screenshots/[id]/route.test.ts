import assert from "node:assert/strict";
import test, { mock } from "node:test";

const REPORT_ID = "550e8400-e29b-41d4-a716-446655440000";
const UPLOAD_ID = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const VALID_OBJECT_PATH = `${REPORT_ID}/${UPLOAD_ID}.webp`;
const PROJECT_URL = "https://project-ref.supabase.co";

let authorized = false;
let authCalls = 0;
let dbLookupCalls = 0;
let signCalls: Array<{ bucket: string; path: string; ttl: number }> = [];
let dbResult: {
  data: { screenshot_object_path: string | null } | null;
  error: { message: string } | null;
} = {
  data: { screenshot_object_path: VALID_OBJECT_PATH },
  error: null,
};
let signedUrlResult: {
  data: { signedUrl: string } | null;
  error: { message: string } | null;
} = {
  data: {
    signedUrl: `${PROJECT_URL}/storage/v1/object/sign/bug-report-screenshots/${VALID_OBJECT_PATH}?token=opaque`,
  },
  error: null,
};

function makeServiceClient() {
  return {
    from(table: string) {
      assert.equal(table, "bug_reports");
      return {
        select(columns: string) {
          assert.equal(columns, "screenshot_object_path");
          return {
            eq(_col: string, _id: string) {
              return {
                async maybeSingle() {
                  dbLookupCalls += 1;
                  return dbResult;
                },
              };
            },
          };
        },
      };
    },
    storage: {
      from(bucket: string) {
        return {
          async createSignedUrl(path: string, ttl: number) {
            signCalls.push({ bucket, path, ttl });
            return signedUrlResult;
          },
        };
      },
    },
  };
}

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      authCalls += 1;
      return authorized ? { serviceClient: makeServiceClient() } : { error: "Unauthorized" };
    },
  },
});

const routeModule = import("./route.ts");

function reset() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = PROJECT_URL;
  authorized = false;
  authCalls = 0;
  dbLookupCalls = 0;
  signCalls = [];
  dbResult = {
    data: { screenshot_object_path: VALID_OBJECT_PATH },
    error: null,
  };
  signedUrlResult = {
    data: {
      signedUrl: `${PROJECT_URL}/storage/v1/object/sign/bug-report-screenshots/${VALID_OBJECT_PATH}?token=opaque`,
    },
    error: null,
  };
}

test.beforeEach(reset);

test("denies anonymous and non-admin callers before DB or storage lookup", async () => {
  const { GET } = await routeModule;
  const response = await GET(new Request("https://example.test"), {
    params: Promise.resolve({ id: REPORT_ID }),
  });

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: "Screenshot unavailable." });
  assert.equal(authCalls, 1);
  assert.equal(dbLookupCalls, 0);
  assert.equal(signCalls.length, 0);
});

test("rejects non-UUID report IDs before querying DB", async () => {
  authorized = true;
  const { GET } = await routeModule;

  for (const badId of ["not-a-uuid", "../etc/passwd", "12345"]) {
    const response = await GET(new Request("https://example.test"), {
      params: Promise.resolve({ id: badId }),
    });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }

  assert.equal(dbLookupCalls, 0);
  assert.equal(signCalls.length, 0);
});

test("redirects authorized admin to a 60-second signed URL with private, no-store cache-control", async () => {
  authorized = true;
  const { GET } = await routeModule;

  const response = await GET(new Request("https://example.test"), {
    params: Promise.resolve({ id: REPORT_ID }),
  });

  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    `${PROJECT_URL}/storage/v1/object/sign/bug-report-screenshots/${VALID_OBJECT_PATH}?token=opaque`,
  );
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(dbLookupCalls, 1);
  assert.deepEqual(signCalls, [
    {
      bucket: "bug-report-screenshots",
      path: VALID_OBJECT_PATH,
      ttl: 60,
    },
  ]);
});

test("returns generic 404 for missing report, null path, path traversal, or mismatched report prefix", async () => {
  authorized = true;
  const { GET } = await routeModule;

  const cases: Array<typeof dbResult> = [
    { data: null, error: null },
    { data: null, error: { message: "pg internal error" } },
    { data: { screenshot_object_path: null }, error: null },
    { data: { screenshot_object_path: `../${UPLOAD_ID}.webp` }, error: null },
    {
      data: {
        screenshot_object_path: `11111111-1111-4111-8111-111111111111/${UPLOAD_ID}.webp`,
      },
      error: null,
    },
  ];

  for (const candidate of cases) {
    dbResult = candidate;
    const response = await GET(new Request("https://example.test"), {
      params: Promise.resolve({ id: REPORT_ID }),
    });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { error: "Screenshot unavailable." });
  }

  assert.equal(signCalls.length, 0);
});

test("rejects signed URLs pointing to an unexpected origin or bucket path", async () => {
  authorized = true;
  signedUrlResult = {
    data: {
      signedUrl: `https://evil.example/storage/v1/object/sign/bug-report-screenshots/${VALID_OBJECT_PATH}?token=bad`,
    },
    error: null,
  };
  const { GET } = await routeModule;

  const response = await GET(new Request("https://example.test"), {
    params: Promise.resolve({ id: REPORT_ID }),
  });

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: "Screenshot unavailable." });
});
