import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { getTrustedClientIp as realGetTrustedClientIp } from "@/lib/security/rate-limit";

const LISTING_ID = "11111111-1111-4111-8111-111111111111";

let requestHeaders = new Headers({
  "x-vercel-forwarded-for": "198.51.100.7",
  "x-forwarded-for": "203.0.113.99",
});
let verifyCalls: Array<[string, string | undefined]> = [];
let quotaCalls: Array<Record<string, unknown>> = [];
let sessionUser: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "student@vsu.edu.ph",
};
let serviceClientCreations = 0;

mock.module("next/cache", {
  namedExports: {
    revalidatePath() {},
  },
});

mock.module("next/headers", {
  namedExports: {
    async headers() {
      return requestHeaders;
    },
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async getAuthorizedSession() {
      return sessionUser ? { user: sessionUser } : null;
    },
  },
});

mock.module("@/lib/notifications/service", {
  namedExports: {
    async notifyAdmins() {},
  },
});

mock.module("@/lib/security/rate-limit", {
  namedExports: {
    getTrustedClientIp: realGetTrustedClientIp,
    async consumeRateLimit(input: Record<string, unknown>) {
      quotaCalls.push(input);
      return { allowed: false, retryAfterSeconds: 60 };
    },
  },
});

mock.module("@/lib/turnstile", {
  namedExports: {
    async verifyTurnstileToken(token: string, idempotencyKey?: string) {
      verifyCalls.push([token, idempotencyKey]);
      return { success: true };
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      serviceClientCreations += 1;
      throw new Error("service client should not be reached in rate-limit tests");
    },
  },
});

const actionsModule = import("./actions.ts");

function makeReportForm() {
  const formData = new FormData();
  formData.set("listingId", LISTING_ID);
  formData.set("reason", "Outdated price");
  formData.set("details", "Listed monthly rent does not match posted signage.");
  formData.set("turnstileToken", "turnstile-report-token");
  formData.set("turnstileIdempotencyKey", "client-idem-report");
  return formData;
}

function makeReviewForm() {
  const formData = new FormData();
  formData.set("listingId", LISTING_ID);
  formData.set("rating", "5");
  formData.set("body", "Clean and quiet place near campus.");
  formData.set("slug", "sample-boarding-house");
  formData.set("turnstileToken", "turnstile-review-token");
  formData.set("turnstileIdempotencyKey", "client-idem-review");
  return formData;
}

const originalNodeEnv = process.env.NODE_ENV;
const mutableEnv = process.env as Record<string, string | undefined>;

test.afterEach(() => {
  if (originalNodeEnv === undefined) delete mutableEnv.NODE_ENV;
  else mutableEnv.NODE_ENV = originalNodeEnv;
  verifyCalls = [];
  quotaCalls = [];
  serviceClientCreations = 0;
  requestHeaders = new Headers({
    "x-vercel-forwarded-for": "198.51.100.7",
    "x-forwarded-for": "203.0.113.99",
  });
});

test("boarding-house report uses x-vercel-forwarded-for and does not forward client idempotencyKey", async () => {
  const { submitBoardingHouseReport } = await actionsModule;
  const result = await submitBoardingHouseReport(makeReportForm());

  assert.ok(result.error);
  assert.deepEqual(verifyCalls, [["turnstile-report-token", undefined]]);
  assert.equal(quotaCalls.length, 1);
  assert.equal(quotaCalls[0]?.scope, "public:boarding-house-report");
  assert.equal(quotaCalls[0]?.subject, "198.51.100.7");
  assert.equal(serviceClientCreations, 0);
});

test("boarding-house review uses x-vercel-forwarded-for and does not forward client idempotencyKey", async () => {
  const { submitReviewAction } = await actionsModule;
  const result = await submitReviewAction(makeReviewForm());

  assert.ok(result.error);
  assert.deepEqual(verifyCalls, [["turnstile-review-token", undefined]]);
  assert.equal(quotaCalls.length, 1);
  assert.equal(quotaCalls[0]?.scope, "public:boarding-house-review");
  assert.equal(quotaCalls[0]?.subject, "198.51.100.7");
  assert.equal(serviceClientCreations, 0);
});

test("boarding-house report and review fail closed in production when trusted IP headers are absent", async () => {
  mutableEnv.NODE_ENV = "production";
  requestHeaders = new Headers();

  const { submitBoardingHouseReport, submitReviewAction } = await actionsModule;
  const reportResult = await submitBoardingHouseReport(makeReportForm());
  const reviewResult = await submitReviewAction(makeReviewForm());

  assert.ok(reportResult.error);
  assert.ok(reviewResult.error);
  assert.equal(quotaCalls.length, 0);
  assert.equal(serviceClientCreations, 0);
});
