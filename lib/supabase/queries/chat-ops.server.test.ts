import assert from "node:assert/strict";
import test from "node:test";

import {
  getChatOpsDashboard,
  parseChatOpsFilters,
  serializeChatOpsCsv,
} from "./chat-ops.server.ts";

test("parseChatOpsFilters allowlists filters and defaults to a 24 hour window", () => {
  const now = new Date("2026-08-01T12:00:00.000Z");
  assert.deepEqual(parseChatOpsFilters({
    outcome: "error",
    model: "gemini-3.5-flash",
    validation: "warn",
    reviewStatus: "reviewing",
    windowHours: "999",
  }, now), {
    outcome: "error",
    model: "gemini-3.5-flash",
    validation: "warn",
    reviewStatus: "reviewing",
    windowHours: 24,
    since: "2026-07-31T12:00:00.000Z",
  });
  assert.deepEqual(parseChatOpsFilters({ outcome: "invented", model: "bad model!" }, now), {
    windowHours: 24,
    since: "2026-07-31T12:00:00.000Z",
  });
});

test("the model filter accepts current and historical persisted IDs, not provider aliases or arbitrary strings", () => {
  for (const model of [
    "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite",
    "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash", "gemini-2.5-flash",
  ]) {
    assert.equal(parseChatOpsFilters({ model }).model, model);
  }
  for (const model of ["gemini-4-neon", "gemini-3.5-flash-lite-preview", "models/gemini-3.5-flash-lite"]) {
    assert.equal(parseChatOpsFilters({ model }).model, undefined);
  }
});

test("serializeChatOpsCsv neutralizes formulas (including leading whitespace/tabs) and excludes restricted fields", () => {
  const csv = serializeChatOpsCsv([{
    id: "turn-1", createdAt: "2026-08-01T01:00:00.000Z", releaseId: "ai_release",
    requestId: "  =HYPERLINK(\"bad\")", userMessage: "\t+SUM(1,1)", assistantMessage: " -cmd",
    outcome: "error", requestedModel: "model-a", selectedModel: null, latencyMs: 400,
    timeToFirstTokenMs: null, cacheState: "miss", retrievedRecordIds: ["facility-1"],
    grounded: true, validationStatus: "fail", validationReasons: ["@SUM(A1)"],
    injectionSignals: ["\r=1+1"], errorClass: "provider", reviewStatus: "unreviewed",
    reviewNote: null,
  }]);
  assert.match(csv, /"'  =HYPERLINK/);
  assert.match(csv, /"'\t\+SUM/);
  assert.match(csv, /"' -cmd/);
  assert.match(csv, /"'@SUM\(A1\)"/);
  assert.match(csv, /"'\r=1\+1"/);
  assert.match(csv, /"traffic_type"/);
  assert.match(csv, /"retrieved_count"/);
  assert.match(csv, /"user"/);
  assert.doesNotMatch(csv, /feedback_token_hash|metadata|input_tokens/i);
});

test("getChatOpsDashboard uses bounded whitelisted queries and sanitizes excerpts", async () => {
  const calls: Array<{ table: string; selection?: string; range?: [number, number]; gte?: string }> = [];
  const client = {
    from(table: string) {
      const call = { table } as (typeof calls)[number];
      calls.push(call);
      const builder = {
        select(selection: string) {
          call.selection = selection;
          return builder;
        },
        order() {
          return builder;
        },
        gte(_column: string, value: string) {
          call.gte = value;
          return builder;
        },
        eq() { return builder; },
        range(from: number, to: number) {
          call.range = [from, to];
          return Promise.resolve({
            data: table === "ai_chat_turns" ? [{
              id: "turn-1",
              created_at: "2026-08-01T01:00:00.000Z",
              release_id: "ai_release",
              request_id: "request-1",
              user_message: "Email student@example.edu or call +63 917 123 4567",
              assistant_message: "Bearer secret-token-value",
              outcome: "live",
              requested_model: "model-a",
              selected_model: "model-b",
              latency_ms: 240,
              time_to_first_token_ms: 80,
              cache_state: "miss",
              retrieved_record_ids: ["facility-1"],
              validation_status: "pass",
              validation_reasons: [],
              injection_signals: ["direct_override"],
              error_class: null,
              review_status: "unreviewed",
              review_note: "Verified answer with registrar",
            }] : [{
              id: "feedback-1",
              turn_id: "turn-1",
              rating: "negative",
              reason: "incorrect",
              comment: "My email is student@example.edu",
              review_status: "unreviewed",
              review_note: "Follow up on hours",
              created_at: "2026-08-01T01:01:00.000Z",
            }],
            error: null,
          });
        },
      };
      return builder;
    },
  };

  const result = await getChatOpsDashboard(client as never, { limit: 500, offset: -3 });

  assert.deepEqual(calls.map(({ table, range }) => ({ table, range })), [
    { table: "ai_chat_turns", range: [0, 100] },
    { table: "ai_chat_feedback", range: [0, 100] },
  ]);
  for (const call of calls) {
    assert.doesNotMatch(call.selection ?? "", /feedback_token_hash|metadata|input_tokens|output_tokens/);
    assert.match(call.selection ?? "", /review_note/);
  }
  assert.equal(result.turns[0]?.userMessage, "Email [email] or call [phone]");
  assert.equal(result.turns[0]?.assistantMessage, "[credential]");
  assert.equal(result.turns[0]?.reviewNote, "Verified answer with registrar");
  assert.equal(result.feedback[0]?.comment, "My email is [email]");
  assert.equal(result.feedback[0]?.reviewNote, "Follow up on hours");
  assert.deepEqual(result.summary.outcomes, { live: 1 });
  assert.equal(result.summary.latencyP50Ms, 240);
  assert.equal(result.summary.latencyP95Ms, 240);
  assert.equal(result.summary.negativeFeedbackRate, 1);
  assert.equal(result.summary.groundedTurns, 1);
  assert.deepEqual(result.summary.injectionSignals, { direct_override: 1 });
});

test("getChatOpsDashboard returns an empty read model when queries fail", async () => {
  const client = {
    from() {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        gte() { return builder; },
        eq() { return builder; },
        range() { return Promise.resolve({ data: null, error: { message: "private detail" } }); },
      };
      return builder;
    },
  };

  const result = await getChatOpsDashboard(client as never);
  assert.equal(result.turns.length, 0);
  assert.equal(result.feedback.length, 0);
  assert.equal(result.summary.totalTurns, 0);
  assert.equal(result.summary.userTurns, 0);
  assert.equal(result.summary.syntheticTurns, 0);
});

test("getChatOpsDashboard excludes synthetic checks from user quality metrics", async () => {
  const userTurn = {
    id: "user-turn", created_at: "2026-08-01T01:00:00.000Z", release_id: "release",
    request_id: "request-user", user_message: "Where is the room?", assistant_message: "Unavailable",
    outcome: "static_fallback", requested_model: "model-a", selected_model: "model-a",
    latency_ms: 900, time_to_first_token_ms: 900, cache_state: "miss", retrieved_record_ids: [],
    validation_status: "warn", validation_reasons: ["provider_fallback"], injection_signals: [],
    error_class: "provider_error", review_status: "unreviewed",
  };
  const syntheticTurn = {
    ...userTurn,
    id: "synthetic-turn", request_id: "request-synthetic", user_message: "synthetic_chat_health_check",
    outcome: "synthetic", latency_ms: 10, time_to_first_token_ms: 10, cache_state: "synthetic_direct",
    validation_status: "pass", validation_reasons: [], error_class: null,
  };
  const client = {
    from(table: string) {
      const builder = {
        select() { return builder; }, order() { return builder; }, gte() { return builder; },
        eq() { return builder; },
        range() {
          return Promise.resolve({
            data: table === "ai_chat_turns" ? [syntheticTurn, userTurn] : [],
            error: null,
          });
        },
      };
      return builder;
    },
  };

  const result = await getChatOpsDashboard(client as never);
  assert.equal(result.summary.totalTurns, 2);
  assert.equal(result.summary.userTurns, 1);
  assert.equal(result.summary.syntheticTurns, 1);
  assert.equal(result.summary.fallbackRate, 1);
  assert.equal(result.summary.latencyP50Ms, 900);
  assert.equal(result.summary.ttftP50Ms, 900);
  assert.equal(result.summary.validationWarnings, 1);
  assert.deepEqual(result.summary.models, { "model-a": 1 });
  assert.deepEqual(result.summary.outcomes, { synthetic: 1, static_fallback: 1 });
});

test("getChatOpsDashboard uses limit+1 fetch for accurate hasMoreTurns and hasMoreFeedback", async () => {
  const makeTurn = (id: string) => ({
    id, created_at: "2026-08-01T01:00:00.000Z", release_id: "release",
    request_id: `req-${id}`, user_message: "Hi", assistant_message: "Hello",
    outcome: "live", requested_model: "model-a", selected_model: "model-a",
    latency_ms: 100, time_to_first_token_ms: 50, cache_state: "miss", retrieved_record_ids: [],
    validation_status: "pass", validation_reasons: [], injection_signals: [],
    error_class: null, review_status: "unreviewed", review_note: null,
  });

  let turnCountToReturn = 2;
  const client = {
    from(table: string) {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        gte() { return builder; },
        eq() { return builder; },
        range() {
          return Promise.resolve({
            data: table === "ai_chat_turns"
              ? Array.from({ length: turnCountToReturn }, (_, i) => makeTurn(`t-${i}`))
              : [],
            error: null,
          });
        },
      };
      return builder;
    },
  };

  // Exact page size (2 rows for limit=2) -> hasMoreTurns must be false
  turnCountToReturn = 2;
  const exact = await getChatOpsDashboard(client as never, { limit: 2, offset: 0 });
  assert.equal(exact.turns.length, 2);
  assert.equal(exact.page.hasMoreTurns, false);

  // Limit + 1 rows (3 rows for limit=2) -> sliced to 2 and hasMoreTurns is true
  turnCountToReturn = 3;
  const overflow = await getChatOpsDashboard(client as never, { limit: 2, offset: 0 });
  assert.equal(overflow.turns.length, 2);
  assert.equal(overflow.page.hasMoreTurns, true);
});

test("getChatOpsDashboard excludes synthetic probe failures from student user errorRate", async () => {
  const liveUserTurn = {
    id: "user-1", created_at: "2026-08-01T01:00:00.000Z", release_id: "release",
    request_id: "req-u1", user_message: "Where is the library?", assistant_message: "Near the main gate.",
    outcome: "live", requested_model: "model-a", selected_model: "model-a",
    latency_ms: 200, time_to_first_token_ms: 80, cache_state: "miss", retrieved_record_ids: ["f-1"],
    validation_status: "pass", validation_reasons: [], injection_signals: [],
    error_class: null, review_status: "unreviewed", review_note: null,
  };
  const failedSyntheticTurn = {
    ...liveUserTurn,
    id: "syn-fail-1", request_id: "req-s1", outcome: "synthetic",
    validation_status: "fail", error_class: "provider_error", cache_state: "synthetic_direct",
  };
  const legacyFailedSyntheticTurn = {
    ...liveUserTurn,
    id: "syn-fail-legacy", request_id: "req-s2", outcome: "error",
    validation_status: "fail", error_class: "provider_error", cache_state: "synthetic_direct",
  };
  const metadataSyntheticTurn = {
    ...liveUserTurn,
    id: "syn-fail-meta", request_id: "req-s3", outcome: "error",
    validation_status: "fail", error_class: "validation_error", cache_state: null,
    metadata: { synthetic: true, probeFailed: true },
  };

  const client = {
    from(table: string) {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        gte() { return builder; },
        eq() { return builder; },
        range() {
          return Promise.resolve({
            data: table === "ai_chat_turns"
              ? [liveUserTurn, failedSyntheticTurn, legacyFailedSyntheticTurn, metadataSyntheticTurn]
              : [],
            error: null,
          });
        },
      };
      return builder;
    },
  };

  const result = await getChatOpsDashboard(client as never);
  assert.equal(result.summary.totalTurns, 4);
  assert.equal(result.summary.userTurns, 1);
  assert.equal(result.summary.syntheticTurns, 3);
  assert.equal(result.summary.errorRate, 0);
  assert.equal(result.summary.validationWarnings, 0);
});

test("getChatOpsDashboard throws when throwOnError is true and a query fails", async () => {
  const client = {
    from() {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        gte() { return builder; },
        eq() { return builder; },
        range() { return Promise.resolve({ data: null, error: { message: "db error" } }); },
      };
      return builder;
    },
  };

  await assert.rejects(
    () => getChatOpsDashboard(client as never, { throwOnError: true }),
    /Failed to load chat operations data/,
  );
});
