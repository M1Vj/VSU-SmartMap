import assert from "node:assert/strict";
import test, { mock } from "node:test";

import sharp from "sharp";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let requestHeaders = new Headers({ "x-forwarded-for": "203.0.113.42" });
let trustedIp: string | null = "203.0.113.42";
let verifyCalls: Array<[string, string | undefined]> = [];
let verifyResult: { success: boolean; error?: string } = { success: true };
let quotaCalls: Array<Record<string, unknown>> = [];
let quotaResult = { allowed: true, retryAfterSeconds: 0 };
let revalidatedPaths: string[] = [];
let serviceClientCreations = 0;
let uploadedObjects: Array<{
  bucket: string;
  path: string;
  body: Buffer;
  options: Record<string, unknown>;
}> = [];
let removedObjects: Array<{ bucket: string; paths: string[] }> = [];
let insertedRows: Array<{ table: string; payload: Record<string, unknown> }> = [];
let uploadError: { message: string } | null = null;
let insertError: { message: string } | null = null;

mock.module("next/cache", {
  namedExports: {
    revalidatePath(path: string) {
      revalidatedPaths.push(path);
    },
  },
});

mock.module("next/headers", {
  namedExports: {
    async headers() {
      return requestHeaders;
    },
  },
});

mock.module("@/lib/turnstile", {
  namedExports: {
    async verifyTurnstileToken(token: string, idempotencyKey?: string) {
      verifyCalls.push([token, idempotencyKey]);
      return verifyResult;
    },
  },
});

mock.module("@/lib/security/rate-limit", {
  namedExports: {
    getTrustedClientIp() {
      return trustedIp;
    },
    async consumeRateLimit(input: Record<string, unknown>) {
      quotaCalls.push(input);
      return quotaResult;
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      serviceClientCreations += 1;
      return {
        storage: {
          from(bucket: string) {
            return {
              async upload(
                path: string,
                body: Buffer,
                options: Record<string, unknown>,
              ) {
                uploadedObjects.push({ bucket, path, body, options });
                return { error: uploadError };
              },
              getPublicUrl(path: string) {
                return {
                  data: {
                    publicUrl: `https://project.supabase.co/storage/v1/object/public/${bucket}/${path}`,
                  },
                };
              },
              async remove(paths: string[]) {
                removedObjects.push({ bucket, paths });
                return { data: [], error: null };
              },
            };
          },
        },
        from(table: string) {
          return {
            async insert(payload: Record<string, unknown>) {
              insertedRows.push({ table, payload });
              return { error: insertError };
            },
          };
        },
      };
    },
  },
});

const bugReportsModule = import("./bug-reports.ts");

function buildValidFormData(overrides: Record<string, string | File | null> = {}) {
  const formData = new FormData();
  formData.set("title", "Map marker overlaps building label");
  formData.set("description", "When zooming to level 17 near the Library, two markers overlap.");
  formData.set("severity", "HIGH");
  formData.set("turnstileToken", "valid-turnstile-token");
  formData.set("turnstileIdempotencyKey", "idem-123");

  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) {
      formData.delete(key);
    } else {
      formData.set(key, value);
    }
  }
  return formData;
}

async function createValidPngFile(name = "screenshot.png") {
  const pngBuffer = await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 4,
      background: { r: 24, g: 120, b: 84, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  return new File([Uint8Array.from(pngBuffer)], name, { type: "image/png" });
}

function reset() {
  requestHeaders = new Headers({ "x-forwarded-for": "203.0.113.42" });
  trustedIp = "203.0.113.42";
  verifyCalls = [];
  verifyResult = { success: true };
  quotaCalls = [];
  quotaResult = { allowed: true, retryAfterSeconds: 0 };
  revalidatedPaths = [];
  serviceClientCreations = 0;
  uploadedObjects = [];
  removedObjects = [];
  insertedRows = [];
  uploadError = null;
  insertError = null;
}

test.beforeEach(reset);

test("rejects failed Turnstile verification without leaking provider error details", async () => {
  verifyResult = { success: false, error: "Captcha verification failed: secret-internal-code" };
  const { submitBugReportAction } = await bugReportsModule;

  const result = await submitBugReportAction(buildValidFormData());

  assert.equal(result.success, false);
  assert.equal(result.captchaError, true);
  assert.doesNotMatch(result.error, /secret-internal-code/);
  assert.deepEqual(verifyCalls, [["valid-turnstile-token", "idem-123"]]);
  assert.equal(quotaCalls.length, 0);
  assert.equal(serviceClientCreations, 0);
});

test("fails closed when trusted client IP is missing", async () => {
  trustedIp = null;
  const { submitBugReportAction } = await bugReportsModule;

  const result = await submitBugReportAction(buildValidFormData());

  assert.equal(result.success, false);
  assert.equal(result.error, "Unable to submit report. Please try again.");
  assert.equal(quotaCalls.length, 0);
  assert.equal(serviceClientCreations, 0);
});

test("rejects submissions when rate limit is exceeded", async () => {
  quotaResult = { allowed: false, retryAfterSeconds: 120 };
  const { submitBugReportAction } = await bugReportsModule;

  const result = await submitBugReportAction(buildValidFormData());

  assert.equal(result.success, false);
  assert.match(result.error, /too many reports/i);
  assert.equal(quotaCalls.length, 1);
  assert.equal(quotaCalls[0]?.scope, "public:bug-report");
  assert.equal(quotaCalls[0]?.subject, "203.0.113.42");
  assert.equal(serviceClientCreations, 0);
});

test("rejects invalid inputs, malformed JSON, and forged admin/storage fields", async () => {
  const { submitBugReportAction } = await bugReportsModule;

  const invalidCases: FormData[] = [
    buildValidFormData({ title: "Hi" }),
    buildValidFormData({ description: "Short" }),
    buildValidFormData({ severity: "URGENT" }),
    buildValidFormData({ turnstileToken: null }),
    buildValidFormData({ deviceInfo: "{not-json" }),
    buildValidFormData({ deviceInfo: JSON.stringify({ unknownField: "nope" }) }),
    buildValidFormData({ userDetails: JSON.stringify({ mode: "teleport" }) }),
    buildValidFormData({ status: "CLOSED" }),
    buildValidFormData({ screenshot_url: "https://evil.example/a.webp" }),
    buildValidFormData({ screenshot_object_path: "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.webp" }),
    buildValidFormData({ screenshotObjectPath: "forged/path.webp" }),
    buildValidFormData({ screenshot: "not-a-file" }),
  ];

  for (const formData of invalidCases) {
    const result = await submitBugReportAction(formData);
    assert.equal(result.success, false);
  }

  assert.equal(verifyCalls.length, 0);
  assert.equal(serviceClientCreations, 0);
});

test("submits a valid text-only bug report and route metadata", async () => {
  const { submitBugReportAction } = await bugReportsModule;

  const formData = buildValidFormData({
    title: "Navigation: Incorrect route/pathway (Library -> Main Gate)",
    severity: "MEDIUM",
    deviceInfo: JSON.stringify({
      userAgent: "Mozilla/5.0",
      pathname: "/",
      viewport: "1280x720",
      screen: "1920x1080",
      language: "en-US",
      timestamp: "2026-12-04T06:00:00.000Z",
    }),
    userDetails: JSON.stringify({
      report_type: "navigation",
      issue_type: "incorrect_path",
      from_text: "Library",
      to_text: "Main Gate",
      mode: "walking",
      destination_id: "dest-1",
      start: { lat: 10.7445, lng: 124.7919 },
      end: { lat: 10.746, lng: 124.793 },
      route_index: 0,
      route_count: 2,
      total_distance_meters: 420.5,
    }),
  });

  const result = await submitBugReportAction(formData);

  assert.equal(result.success, true);
  assert.match(result.data.id, UUID_REGEX);
  assert.equal(uploadedObjects.length, 0);
  assert.equal(insertedRows.length, 1);
  assert.equal(insertedRows[0]?.table, "bug_reports");
  assert.equal(insertedRows[0]?.payload.id, result.data.id);
  assert.equal(insertedRows[0]?.payload.status, "OPEN");
  assert.equal(insertedRows[0]?.payload.severity, "MEDIUM");
  assert.equal(insertedRows[0]?.payload.screenshot_url, null);
  assert.equal(insertedRows[0]?.payload.screenshot_object_path, null);
  assert.deepEqual(revalidatedPaths, ["/admin/bugs", "/admin"]);
});

test("normalizes valid uploaded screenshot to private bug-report-screenshots bucket as <uuid>/<uuid>.webp", async () => {
  const { submitBugReportAction } = await bugReportsModule;
  const pngFile = await createValidPngFile("capture.png");

  const result = await submitBugReportAction(
    buildValidFormData({ screenshot: pngFile }),
  );

  assert.equal(result.success, true);
  assert.equal(uploadedObjects.length, 1);

  const uploaded = uploadedObjects[0]!;
  assert.equal(uploaded.bucket, "bug-report-screenshots");
  assert.match(
    uploaded.path,
    new RegExp(
      `^${result.data.id}/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.webp$`,
      "i",
    ),
  );
  assert.equal(uploaded.options.contentType, "image/webp");
  assert.equal(uploaded.options.upsert, false);
  // Verify actual WebP magic bytes: RIFF....WEBP
  assert.equal(uploaded.body.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(uploaded.body.subarray(8, 12).toString("ascii"), "WEBP");

  assert.equal(insertedRows.length, 1);
  assert.equal(insertedRows[0]?.payload.screenshot_url, null);
  assert.equal(insertedRows[0]?.payload.screenshot_object_path, uploaded.path);
  assert.equal(quotaCalls[0]?.costBytes, pngFile.size);
});

test("rejects spoofed or invalid image files before touching storage or database", async () => {
  const { submitBugReportAction } = await bugReportsModule;
  const spoofedFile = new File(
    ["<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"],
    "spoofed.png",
    { type: "image/png" },
  );

  const result = await submitBugReportAction(
    buildValidFormData({ screenshot: spoofedFile }),
  );

  assert.equal(result.success, false);
  assert.ok(result.error.length > 0);
  assert.equal(serviceClientCreations, 0);
  assert.equal(uploadedObjects.length, 0);
  assert.equal(insertedRows.length, 0);
});

test("cleans up uploaded screenshot and returns generic error when DB insert fails", async () => {
  insertError = { message: "duplicate key value violates unique constraint internal_pk" };
  const { submitBugReportAction } = await bugReportsModule;
  const pngFile = await createValidPngFile();

  const result = await submitBugReportAction(
    buildValidFormData({ screenshot: pngFile }),
  );

  assert.equal(result.success, false);
  assert.equal(result.error, "Unable to submit report. Please try again.");
  assert.doesNotMatch(result.error, /internal_pk|constraint/i);
  assert.equal(uploadedObjects.length, 1);
  assert.equal(removedObjects.length, 1);
  assert.deepEqual(removedObjects[0], {
    bucket: "bug-report-screenshots",
    paths: [uploadedObjects[0]!.path],
  });
  assert.equal(revalidatedPaths.length, 0);
});

test("returns generic error when screenshot storage upload fails", async () => {
  uploadError = { message: "s3 bucket permission denied internal" };
  const { submitBugReportAction } = await bugReportsModule;
  const pngFile = await createValidPngFile();

  const result = await submitBugReportAction(
    buildValidFormData({ screenshot: pngFile }),
  );

  assert.equal(result.success, false);
  assert.equal(result.error, "Unable to submit report. Please try again.");
  assert.doesNotMatch(result.error, /s3|permission/i);
  assert.equal(insertedRows.length, 0);
});
