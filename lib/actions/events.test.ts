import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

type QueryResult = {
  data: unknown;
  error: { message: string; code?: string } | null;
};

const eventRow = {
  id: "event-1",
  title: "Founders Day",
  description: null,
  start_time: "2026-08-01T08:00:00.000Z",
  end_time: "2026-08-01T10:00:00.000Z",
  location_text: "Main Campus",
  location_id: null,
  category: "cultural",
  image_url: null,
  created_at: "2026-07-16T00:00:00.000Z",
  updated_at: "2026-07-16T00:00:00.000Z",
};

const suggestionRow = {
  id: "suggestion-1",
  title: "Founders Day",
  description: null,
  start_time: "2026-08-01T08:00:00.000Z",
  end_time: "2026-08-01T10:00:00.000Z",
  location_text: "Main Campus",
  category: "cultural",
  proof_file_url: "https://example.com/proof.webp",
  proof_object_path: "6ba7b810-9dad-11d1-80b4-00c04fd430c8/7ba7b810-9dad-11d1-80b4-00c04fd430c9.webp",
  decided_at: null,
  proof_retain_until: null,
  proof_deleted_at: null,
  status: "pending",
  submitted_by: null,
  created_at: "2026-07-16T00:00:00.000Z",
};

function createQuery(table: string) {
  let operation = "select";

  const query = {
    select() {
      return query;
    },
    insert(value: Record<string, unknown>) {
      operation = "insert";
      inserts.push({ table, value });
      return query;
    },
    update(value: Record<string, unknown>) {
      operation = "update";
      updates.push({ table, value });
      return query;
    },
    delete() {
      operation = "delete";
      return query;
    },
    eq() {
      return query;
    },
    order() {
      return query;
    },
    single() {
      return Promise.resolve(result(false));
    },
    then<TResult1 = QueryResult, TResult2 = never>(
      onFulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(result(true)).then(onFulfilled, onRejected);
    },
  };

  function result(isCollection: boolean): QueryResult {
    if (operation === "delete") return { data: null, error: null };
    if (table === "events") return { data: eventRow, error: null };
    if (operation === "select" && isCollection) {
      return { data: [suggestionRow], error: null };
    }
    return { data: suggestionRow, error: null };
  }

  return query;
}

let adminSession: { error: string } | {
  serviceClient: { from: (table: string) => ReturnType<typeof createQuery> };
} = { error: "Unauthorized" };
let adminAssertionCalls = 0;
let protectedServiceQueries = 0;
let legacyServerClientCalls = 0;
let legacyServiceClientCalls = 0;
let publicClientCalls = 0;
let publicReadAttempts = 0;
let publicReadOutcomes: Array<QueryResult | Error> = [];
let recordedPublicQueries: Array<{ method: string; args: unknown[] }> = [];
let cachedCalls: unknown[][] = [];
let submissionRpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];
let submissionRpcError: { message: string } | null = null;
let submissionQuotaAllowed = true;
let trustedClientIp: string | null = "203.0.113.15";
let hashSubjectCalls = 0;
let consumeRateLimitCalls = 0;
let inserts: Array<{ table: string; value: Record<string, unknown> }> = [];
let updates: Array<{ table: string; value: Record<string, unknown> }> = [];
let adminRpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];
let adminRpcError: { message: string } | null = null;

const sessionServiceClient = {
  from(table: string) {
    protectedServiceQueries += 1;
    return createQuery(table);
  },
  async rpc(name: string, params: Record<string, unknown>) {
    adminRpcCalls.push({ name, params });
    return {
      data: adminRpcError ? null : name === "reject_event_suggestion" ? {
        ...suggestionRow,
        status: "rejected",
        decided_at: "2026-07-16T00:00:00.000Z",
        proof_retain_until: "2026-08-15T00:00:00.000Z",
      } : eventRow,
      error: adminRpcError,
    };
  },
};

mock.module("next/cache", {
  namedExports: {
    revalidatePath() {},
    updateTag() {},
    unstable_cache<T extends (...args: never[]) => unknown>(fn: T) {
      return (...args: Parameters<T>) => {
        cachedCalls.push(args);
        return fn(...args);
      };
    },
  },
});

mock.module("next/headers", {
  namedExports: {
    async headers() {
      return new Headers({ "x-forwarded-for": "203.0.113.15" });
    },
  },
});

mock.module("@/lib/security/rate-limit", {
  namedExports: {
    getTrustedClientIp() {
      return trustedClientIp;
    },
    hashRateLimitSubject(subject: string) {
      hashSubjectCalls += 1;
      assert.equal(subject, "203.0.113.15");
      return "c".repeat(64);
    },
    async consumeRateLimit() {
      consumeRateLimitCalls += 1;
      return { allowed: submissionQuotaAllowed, retryAfterSeconds: 60 };
    },
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      adminAssertionCalls += 1;
      return adminSession;
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    async getSupabaseServerClient() {
      legacyServerClientCalls += 1;
      throw new Error("protected action constructed the legacy server client");
    },
    getSupabaseServiceRoleClient() {
      legacyServiceClientCalls += 1;
      return {
        from() {
          throw new Error("event submissions must not use generic table writes");
        },
        async rpc(name: string, params: Record<string, unknown>) {
          submissionRpcCalls.push({ name, params });
          return {
            data: submissionRpcError ? null : suggestionRow,
            error: submissionRpcError,
          };
        },
      };
    },
    getSupabasePublicClient() {
      publicClientCalls += 1;
      return {
        from() {
          const query = {
            select(...args: unknown[]) { recordedPublicQueries.push({ method: "select", args }); return query; },
            gte(...args: unknown[]) { recordedPublicQueries.push({ method: "gte", args }); return query; },
            lt(...args: unknown[]) { recordedPublicQueries.push({ method: "lt", args }); return query; },
            in(...args: unknown[]) { recordedPublicQueries.push({ method: "in", args }); return query; },
            eq(...args: unknown[]) { recordedPublicQueries.push({ method: "eq", args }); return query; },
            or(...args: unknown[]) { recordedPublicQueries.push({ method: "or", args }); return query; },
            lte(...args: unknown[]) { recordedPublicQueries.push({ method: "lte", args }); return query; },
            order(...args: unknown[]) {
              recordedPublicQueries.push({ method: "order", args });
              publicReadAttempts += 1;
              const outcome = publicReadOutcomes.shift() ?? { data: [eventRow], error: null };
              return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
            },
          };
          return query;
        },
      };
    },
  },
});

const eventsModule = import("./events.ts");

async function getProtectedCalls() {
  const {
    approveEventSuggestion,
    createEvent,
    deleteEvent,
    getEventSuggestions,
    rejectEventSuggestion,
    updateEvent,
  } = await eventsModule;

  return [
    ["createEvent", () => createEvent(null)],
    ["updateEvent", () => updateEvent("event-1", null)],
    ["deleteEvent", () => deleteEvent("event-1")],
    ["getEventSuggestions", () => getEventSuggestions("pending")],
    ["approveEventSuggestion", () => approveEventSuggestion("suggestion-1")],
    ["rejectEventSuggestion", () => rejectEventSuggestion("suggestion-1")],
  ] as const;
}

async function assertProtectedCallsAreDenied() {
  const protectedCalls = await getProtectedCalls();
  for (const [name, call] of protectedCalls) {
    const result = await call();
    assert.equal(result.error?.message, "Unauthorized", name);
    if (name === "getEventSuggestions") {
      assert.deepEqual(result.data, [], name);
    } else {
      assert.equal(result.data, null, name);
    }
  }
}

function resetCounters() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  adminAssertionCalls = 0;
  protectedServiceQueries = 0;
  legacyServerClientCalls = 0;
  legacyServiceClientCalls = 0;
  publicClientCalls = 0;
  publicReadAttempts = 0;
  publicReadOutcomes = [];
  recordedPublicQueries = [];
  cachedCalls = [];
  submissionRpcCalls = [];
  submissionRpcError = null;
  submissionQuotaAllowed = true;
  trustedClientIp = "203.0.113.15";
  hashSubjectCalls = 0;
  consumeRateLimitCalls = 0;
  inserts = [];
  updates = [];
  adminRpcCalls = [];
  adminRpcError = null;
}

test("public event reads use the anonymous client and retry one transient network failure", async () => {
  resetCounters();
  publicReadOutcomes = [new TypeError("fetch failed"), { data: [eventRow], error: null }];
  const { getEvents } = await eventsModule;

  const result = await getEvents({ timeframe: "upcoming" });

  assert.equal(result.error, null);
  assert.equal(result.data?.[0]?.id, eventRow.id);
  assert.equal(publicClientCalls, 2);
  assert.equal(publicReadAttempts, 2);
  assert.equal(legacyServiceClientCalls, 0);
});

test("public event reads do not retry database errors", async () => {
  resetCounters();
  publicReadOutcomes = [{
    data: null,
    error: { message: "permission denied", code: "42501" },
  }];
  const { getEvents } = await eventsModule;

  const result = await getEvents();

  assert.equal(result.data?.length, 0);
  assert.equal(result.error?.message, "permission denied");
  assert.equal(publicReadAttempts, 1);
  assert.equal(legacyServiceClientCalls, 0);
});

test("anonymous callers cannot run protected event actions before validation or service access", async () => {
  resetCounters();
  adminSession = { error: "Unauthorized" };

  await assertProtectedCallsAreDenied();

  assert.equal(adminAssertionCalls, (await getProtectedCalls()).length);
  assert.equal(protectedServiceQueries, 0);
  assert.equal(legacyServerClientCalls, 0);
  assert.equal(legacyServiceClientCalls, 0);
});

test("ordinary authenticated callers cannot run protected event actions or service queries", async () => {
  resetCounters();
  adminSession = { error: "Unauthorized" };

  await assertProtectedCallsAreDenied();

  assert.equal(adminAssertionCalls, (await getProtectedCalls()).length);
  assert.equal(protectedServiceQueries, 0);
  assert.equal(legacyServerClientCalls, 0);
  assert.equal(legacyServiceClientCalls, 0);
});

test("authorized event actions use only the service client returned by assertAdminAction", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const {
    approveEventSuggestion,
    createEvent,
    deleteEvent,
    getEventSuggestions,
    rejectEventSuggestion,
    updateEvent,
  } = await eventsModule;

  const input = {
    title: "Founders Day",
    startTime: "2026-08-01T08:00:00.000Z",
    endTime: "2026-08-01T10:00:00.000Z",
    category: "cultural",
  };

  const results = [
    await createEvent(input),
    await updateEvent("event-1", { title: "Updated Founders Day" }),
    await deleteEvent("event-1"),
    await getEventSuggestions("pending"),
    await approveEventSuggestion("suggestion-1"),
    await rejectEventSuggestion("suggestion-1"),
  ];

  assert.ok(results.every((result) => result.error === null));
  assert.equal(adminAssertionCalls, (await getProtectedCalls()).length);
  assert.equal(protectedServiceQueries, 4);
  assert.deepEqual(adminRpcCalls, [
    {
      name: "approve_event_suggestion",
      params: { p_suggestion_id: "suggestion-1" },
    },
    {
      name: "reject_event_suggestion",
      params: { p_suggestion_id: "suggestion-1" },
    },
  ]);
  assert.equal(legacyServerClientCalls, 0);
  assert.equal(legacyServiceClientCalls, 0);
});

test("event submissions reject proof URL injection and forged moderation fields", async () => {
  resetCounters();
  const { submitEventSuggestion } = await eventsModule;
  const base = {
    title: "Founders Day",
    startTime: "2026-08-01T08:00:00.000Z",
    endTime: "2026-08-01T10:00:00.000Z",
    locationText: "Main Campus",
    category: "cultural",
    uploadId: "550e8400-e29b-41d4-a716-446655440000",
  };

  for (const input of [
    { ...base, proofFileUrl: "https://attacker.test/proof.webp" },
    { ...base, status: "approved" },
    { ...base, submittedBy: "admin-user" },
  ]) {
    const result = await submitEventSuggestion(input);
    assert.equal(result.error?.message, "Unable to submit suggestion. Please try again.");
  }
  assert.equal(legacyServiceClientCalls, 0);
});

test("event submission applies quota and atomically claims only an event-proof upload", async () => {
  resetCounters();
  const { submitEventSuggestion } = await eventsModule;
  const uploadId = "550e8400-e29b-41d4-a716-446655440000";
  const result = await submitEventSuggestion({
    title: "Founders Day",
    description: "Annual celebration",
    startTime: "2026-08-01T08:00:00.000Z",
    endTime: "2026-08-01T10:00:00.000Z",
    locationText: "Main Campus",
    category: "cultural",
    uploadId,
  });

  assert.equal(result.error, null);
  assert.equal(legacyServiceClientCalls, 1);
  assert.equal(submissionRpcCalls[0]?.name, "submit_event_suggestion");
  assert.equal(submissionRpcCalls[0]?.params.p_upload_id, uploadId);
  assert.equal(submissionRpcCalls[0]?.params.p_owner_hash, "c".repeat(64));
  assert.equal("p_public_storage_base_url" in (submissionRpcCalls[0]?.params ?? {}), false);
  assert.equal("p_proof_file_url" in (submissionRpcCalls[0]?.params ?? {}), false);
});

test("admin suggestion results expose only a guarded proof capability", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const { getEventSuggestions } = await eventsModule;
  const result = await getEventSuggestions("pending");
  const suggestion = result.data?.[0] as unknown as Record<string, unknown>;
  assert.equal(suggestion.proofAvailable, true);
  assert.equal("proofFileUrl" in suggestion, false);
  assert.equal("proofObjectPath" in suggestion, false);
});

test("approval uses one atomic RPC and never issues generic event or suggestion writes", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const { approveEventSuggestion } = await eventsModule;
  const result = await approveEventSuggestion("suggestion-1");
  assert.equal(result.error, null);
  assert.deepEqual(adminRpcCalls, [{
    name: "approve_event_suggestion",
    params: { p_suggestion_id: "suggestion-1" },
  }]);
  assert.equal(protectedServiceQueries, 0);
  assert.equal(inserts.length, 0);
  assert.equal(updates.length, 0);
});

test("a failed atomic approval returns no event and one retry cannot duplicate client-side work", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  adminRpcError = { message: "approval failed" };
  const { approveEventSuggestion } = await eventsModule;
  const failed = await approveEventSuggestion("suggestion-1");
  assert.equal(failed.data, null);
  assert.equal(failed.error?.message, "approval failed");
  assert.equal(adminRpcCalls.length, 1);
  assert.equal(protectedServiceQueries, 0);

  adminRpcError = null;
  const retry = await approveEventSuggestion("suggestion-1");
  assert.equal(retry.error, null);
  assert.equal(adminRpcCalls.length, 2);
  assert.equal(protectedServiceQueries, 0);
});

test("rejection uses one pending-only atomic RPC without generic writes or deletion", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const { rejectEventSuggestion } = await eventsModule;
  const result = await rejectEventSuggestion("suggestion-1");
  assert.equal(result.error, null);
  assert.deepEqual(adminRpcCalls, [{
    name: "reject_event_suggestion",
    params: { p_suggestion_id: "suggestion-1" },
  }]);
  assert.equal(protectedServiceQueries, 0);
  assert.equal(updates.length, 0);
});

test("approval migration is fixed-search-path, service-only, atomic, and never copies proof into image_url", async () => {
  const migration = await readFile(
    new URL("../../supabase/migrations/20260716001100_atomic_event_moderation.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.approve_event_suggestion\(p_suggestion_id UUID\)/i);
  assert.match(migration, /SECURITY DEFINER[\s\S]+SET search_path = ''/i);
  assert.match(migration, /FROM public\.event_suggestions[\s\S]+status = 'pending'[\s\S]+FOR UPDATE/i);
  assert.match(migration, /INSERT INTO public\.events[\s\S]+image_url[\s\S]+NULL/i);
  assert.match(migration, /UPDATE public\.event_suggestions[\s\S]+status = 'approved'[\s\S]+proof_retain_until[\s\S]+interval '90 days'/i);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.approve_event_suggestion\(UUID\)[\s\S]+FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.approve_event_suggestion\(UUID\)[\s\S]+TO service_role/i);
  assert.doesNotMatch(migration, /proof_file_url[\s\S]+INSERT INTO public\.events/i);
});

test("lifecycle migration makes rejection and proof deletion claims service-only and atomic", async () => {
  const migration = await readFile(
    new URL("../../supabase/migrations/20260716001200_event_proof_lifecycle_races.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /ADD COLUMN IF NOT EXISTS proof_deletion_started_at TIMESTAMPTZ/i);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS proof_deletion_claim_token UUID/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.reject_event_suggestion\(p_suggestion_id UUID\)/i);
  assert.match(migration, /status = 'pending'[\s\S]+FOR UPDATE/i);
  assert.match(migration, /status = 'rejected'[\s\S]+interval '30 days'/i);
  for (const name of [
    "reject_event_suggestion",
    "claim_expired_event_proofs",
    "complete_event_proof_deletion",
    "release_event_proof_deletion",
  ]) {
    assert.match(migration, new RegExp(`SECURITY DEFINER[\\s\\S]+SET search_path = ''`, "i"));
    assert.match(migration, new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}`, "i"));
    assert.match(migration, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}[\\s\\S]+TO service_role`, "i"));
  }
  assert.match(migration, /FOR UPDATE SKIP LOCKED/i);
  assert.match(migration, /proof_retain_until < p_now/i);
  assert.match(migration, /proof_deletion_claim_token = p_claim_token/i);
});

test("event submission returns generic errors for quota, cross-owner, expired, replayed, and DB failures", async () => {
  resetCounters();
  const { submitEventSuggestion } = await eventsModule;
  const input = {
    title: "Founders Day",
    startTime: "2026-08-01T08:00:00.000Z",
    endTime: "2026-08-01T10:00:00.000Z",
    locationText: "Main Campus",
    category: "cultural",
    uploadId: "550e8400-e29b-41d4-a716-446655440000",
  };

  submissionQuotaAllowed = false;
  assert.equal((await submitEventSuggestion(input)).error?.message, "Unable to submit suggestion. Please try again.");
  assert.equal(legacyServiceClientCalls, 0);

  for (const message of ["owner mismatch", "expired", "already claimed", "database unavailable"]) {
    resetCounters();
    submissionRpcError = { message };
    assert.equal((await submitEventSuggestion(input)).error?.message, "Unable to submit suggestion. Please try again.");
  }
});

test("event search escapes PostgREST filter injection payloads using shared room escapers", async () => {
  resetCounters();
  const { getEvents } = await eventsModule;

  const payload = 'test,id.neq.0,title.ilike."%"\\(a_b)';
  const result = await getEvents({ query: payload });

  assert.equal(result.error, null);
  const orCall = recordedPublicQueries.find((entry) => entry.method === "or");
  assert.ok(orCall, "expected .or() to be called for query filter");
  const filterExpr = String(orCall.args[0]);
  assert.match(filterExpr, /^title\.ilike\."%.*%",description\.ilike\."%.*%"$/);
  // Quoted and escaped so raw commas/parens cannot inject sibling PostgREST filters
  assert.ok(filterExpr.includes('\\"'));
  assert.ok(filterExpr.includes('\\%'));
  assert.ok(filterExpr.includes('\\_'));
});

test("event reads reject invalid categories, overly long queries, and invalid dates via Zod", async () => {
  resetCounters();
  const { getEvents } = await eventsModule;

  const badCategory = await getEvents({ category: "malicious" as never });
  assert.ok(badCategory.error);
  assert.equal(publicClientCalls, 0);

  const tooLongQuery = await getEvents({ query: "a".repeat(121) });
  assert.ok(tooLongQuery.error);
  assert.equal(publicClientCalls, 0);

  const badDate = await getEvents({ startDate: new Date("not-a-date") });
  assert.ok(badDate.error);
  assert.equal(publicClientCalls, 0);
});

test("getEvents uses interval overlap semantics (end_time >= startDate AND start_time <= endDate)", async () => {
  resetCounters();
  const { getEvents } = await eventsModule;

  const startDate = new Date("2026-08-10T01:00:00.000Z");
  const endDate = new Date("2026-08-10T05:00:00.000Z");
  const result = await getEvents({ startDate, endDate });

  assert.equal(result.error, null);
  assert.deepEqual(
    recordedPublicQueries.filter((q) => q.method === "gte" || q.method === "lte"),
    [
      { method: "gte", args: ["end_time", startDate.toISOString()] },
      { method: "lte", args: ["start_time", endDate.toISOString()] },
    ],
  );
});

test("getEventsCached buckets startDate/endDate to 5-minute boundaries for stable cache keys", async () => {
  resetCounters();
  const { getEventsCached } = await eventsModule;

  await getEventsCached({
    startDate: new Date("2026-08-10T01:01:12.345Z"),
    endDate: new Date("2026-08-10T05:02:44.999Z"),
  });
  await getEventsCached({
    startDate: new Date("2026-08-10T01:04:58.111Z"),
    endDate: new Date("2026-08-10T05:04:01.000Z"),
  });

  assert.equal(cachedCalls.length, 2);
  assert.deepEqual(cachedCalls[0], cachedCalls[1]);
  assert.deepEqual(cachedCalls[0]?.[0], {
    startDateIso: "2026-08-10T01:00:00.000Z",
    endDateIso: "2026-08-10T05:05:00.000Z",
  });
});

test("createEvent and updateEvent enforce ISO datetimes and endTime > startTime", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const { createEvent, updateEvent } = await eventsModule;

  const invalidDatetime = await createEvent({
    title: "Bad Date",
    startTime: "tomorrow morning",
    endTime: "tomorrow afternoon",
    category: "academic",
  });
  assert.ok(invalidDatetime.error);
  assert.equal(inserts.length, 0);

  const invertedRange = await createEvent({
    title: "Inverted Event",
    startTime: "2026-08-10T10:00:00+08:00",
    endTime: "2026-08-10T09:00:00+08:00",
    category: "academic",
  });
  assert.ok(invertedRange.error);
  assert.equal(inserts.length, 0);

  const equalRange = await createEvent({
    title: "Zero Duration Event",
    startTime: "2026-08-10T10:00:00.000Z",
    endTime: "2026-08-10T10:00:00.000Z",
    category: "academic",
  });
  assert.ok(equalRange.error);
  assert.equal(inserts.length, 0);

  const validOffset = await createEvent({
    title: "Manila Offset Event",
    startTime: "2026-08-10T09:00:00+08:00",
    endTime: "2026-08-10T11:00:00+08:00",
    category: "academic",
  });
  assert.equal(validOffset.error, null);
  assert.equal(inserts.length, 1);

  const badUpdateRange = await updateEvent("event-1", {
    startTime: "2026-08-10T12:00:00.000Z",
    endTime: "2026-08-10T11:00:00.000Z",
  });
  assert.ok(badUpdateRange.error);
  assert.equal(updates.length, 0);
});

test("facilities.server.ts stays server-only without exposing use server actions", async () => {
  const source = await readFile(
    new URL("../supabase/queries/facilities.server.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /['"]use server['"]/);
  assert.match(source, /import\s+['"]server-only['"]/);
});

test("events page searchParams parser safely normalizes arrays, invalid categories, and timeframes", async () => {
  const { parseEventsPageSearchParams, buildEventFiltersForTimeframe } = await import(
    "../events/filters.ts"
  );

  const normalized = parseEventsPageSearchParams({
    q: ["  " + "x".repeat(150), "ignored"],
    category: ["SPORTS", "other"],
    timeframe: ["week", "past"],
  });
  assert.equal(normalized.query?.length, 120);
  assert.equal(normalized.category, "sports");
  assert.equal(normalized.timeframe, "week");

  const fallback = parseEventsPageSearchParams({
    q: "   ",
    category: "invalid-cat",
    timeframe: "never",
  });
  assert.equal(fallback.query, undefined);
  assert.equal(fallback.category, undefined);
  assert.equal(fallback.timeframe, "upcoming");

  const todayFilters = buildEventFiltersForTimeframe(
    { timeframe: "today", category: "academic" },
    new Date("2026-08-10T17:00:00.000Z"),
  );
  assert.equal(todayFilters.timeframe, "all");
  assert.equal(todayFilters.category, "academic");
  assert.equal(todayFilters.startDate?.toISOString(), "2026-08-10T16:00:00.000Z");
  assert.equal(todayFilters.endDate?.toISOString(), "2026-08-11T15:59:59.999Z");
});

test("submitEventSuggestion fails closed when getTrustedClientIp returns null", async () => {
  resetCounters();
  trustedClientIp = null;
  const { submitEventSuggestion } = await eventsModule;

  const result = await submitEventSuggestion({
    title: "Founders Day",
    startTime: "2026-08-01T08:00:00.000Z",
    endTime: "2026-08-01T10:00:00.000Z",
    locationText: "Main Campus",
    category: "cultural",
    uploadId: "550e8400-e29b-41d4-a716-446655440000",
  });

  assert.equal(result.data, null);
  assert.equal(result.error?.message, "Unable to submit suggestion. Please try again.");
  assert.equal(hashSubjectCalls, 0);
  assert.equal(consumeRateLimitCalls, 0);
  assert.equal(legacyServiceClientCalls, 0);
  assert.equal(submissionRpcCalls.length, 0);
});

test("createEvent and updateEvent validate imageUrl via safeHttpUrlSchema", async () => {
  resetCounters();
  adminSession = { serviceClient: sessionServiceClient };
  const { createEvent, updateEvent } = await eventsModule;

  const base = {
    title: "Founders Day",
    startTime: "2026-08-10T09:00:00+08:00",
    endTime: "2026-08-10T11:00:00+08:00",
    category: "academic",
  };

  for (const unsafeUrl of [
    "javascript:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "ftp://example.com/poster.webp",
    "not-a-valid-url",
  ]) {
    const created = await createEvent({ ...base, imageUrl: unsafeUrl });
    assert.ok(created.error, `createEvent should reject ${unsafeUrl}`);
    const updated = await updateEvent("event-1", { imageUrl: unsafeUrl });
    assert.ok(updated.error, `updateEvent should reject ${unsafeUrl}`);
  }
  assert.equal(inserts.length, 0);
  assert.equal(updates.length, 0);

  const validCreate = await createEvent({
    ...base,
    imageUrl: "  https://example.com/poster.webp  ",
  });
  assert.equal(validCreate.error, null);
  assert.equal(inserts[0]?.value.image_url, "https://example.com/poster.webp");

  const clearedUpdate = await updateEvent("event-1", { imageUrl: "   " });
  assert.equal(clearedUpdate.error, null);
  assert.equal(updates[0]?.value.image_url, null);
});
