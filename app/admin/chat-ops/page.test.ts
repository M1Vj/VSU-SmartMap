import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatOpsDashboard } from "@/components/admin/chat-ops-dashboard";

test("chat operations page requires admin authorization before querying", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");
  const authorization = source.indexOf("await requireAdminSession()")
  const query = source.indexOf("getChatOpsDashboard(");
  assert.ok(authorization >= 0);
  assert.ok(query > authorization);
  assert.match(source, /session\.serviceClient/);
  assert.match(source, /<ChatOpsDashboard data=/);
});

test("admin navigation exposes Chat Operations", async () => {
  const source = await readFile(
    new URL("../../../components/admin/admin-sidebar.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /href: ['"]\/admin\/chat-ops['"], label: ['"]Chat Operations['"]/);
});

test("ChatOpsDashboard keeps filters and pagination visible on empty filtered pages and prefills reviewNote", () => {
  const emptyFilteredHtml = renderToStaticMarkup(
    React.createElement(ChatOpsDashboard, {
      data: {
        summary: {
          totalTurns: 0, userTurns: 0, syntheticTurns: 0, outcomes: {},
          latencyP50Ms: null, latencyP95Ms: null, ttftP50Ms: null, ttftP95Ms: null,
          fallbackRate: 0, errorRate: 0, negativeFeedbackRate: 0, cacheHits: 0,
          groundedTurns: 0, validationWarnings: 0, injectionSignals: {}, models: {},
          positiveFeedback: 0, negativeFeedback: 0,
        },
        turns: [],
        feedback: [],
        page: { limit: 50, offset: 50, hasMoreTurns: false, hasMoreFeedback: false },
        retention: { turnsDays: 90, feedbackDays: 90, alertClaimsDays: 30, alertWindowMinutes: 15 },
      },
      filters: { outcome: "error", windowHours: 24, since: "2026-07-31T00:00:00.000Z" },
    }),
  );

  assert.match(emptyFilteredHtml, /name="outcome"/);
  assert.match(emptyFilteredHtml, /Reset filters/);
  assert.match(emptyFilteredHtml, /Previous page/);
  assert.match(emptyFilteredHtml, /No matching chat operations/);

  const populatedHtml = renderToStaticMarkup(
    React.createElement(ChatOpsDashboard, {
      data: {
        summary: {
          totalTurns: 1, userTurns: 1, syntheticTurns: 0, outcomes: { live: 1 },
          latencyP50Ms: 120, latencyP95Ms: 120, ttftP50Ms: 50, ttftP95Ms: 50,
          fallbackRate: 0, errorRate: 0, negativeFeedbackRate: 0, cacheHits: 0,
          groundedTurns: 1, validationWarnings: 0, injectionSignals: {}, models: { "model-a": 1 },
          positiveFeedback: 1, negativeFeedback: 0,
        },
        turns: [{
          id: "turn-1", createdAt: "2026-08-01T01:00:00.000Z", releaseId: "rel-1",
          requestId: "req-1", userMessage: "Where is registrar?", assistantMessage: "Main admin building.",
          outcome: "live", requestedModel: "model-a", selectedModel: "model-a",
          latencyMs: 120, timeToFirstTokenMs: 50, cacheState: "miss", retrievedRecordIds: ["f-1"],
          grounded: true, validationStatus: "pass", validationReasons: [], injectionSignals: [],
          errorClass: null, reviewStatus: "resolved", reviewNote: "Verified registrar location",
        }],
        feedback: [{
          id: "fb-1", turnId: "turn-1", rating: "positive", reason: null, comment: "Helpful!",
          reviewStatus: "resolved", reviewNote: "Reviewed positive feedback", createdAt: "2026-08-01T01:05:00.000Z",
        }],
        page: { limit: 50, offset: 0, hasMoreTurns: false, hasMoreFeedback: false },
        retention: { turnsDays: 90, feedbackDays: 90, alertClaimsDays: 30, alertWindowMinutes: 15 },
      },
    }),
  );

  assert.match(populatedHtml, /value="Verified registrar location"/);
  assert.match(populatedHtml, /name="previousNote" value="Verified registrar location"/);
  assert.match(populatedHtml, /value="Reviewed positive feedback"/);
});
