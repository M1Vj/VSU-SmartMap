import test from "node:test";
import assert from "node:assert/strict";

import {
  buildChatFallbackContent,
  getFallbackCampusNotice,
  IncompleteChatGenerationError,
  isTransientProviderStatus,
  shouldFallbackForChatError,
  shouldUseChatFallback,
} from "./chat-fallback.ts";

test("shouldUseChatFallback detects model and API availability failures", () => {
  assert.equal(shouldUseChatFallback("No API keys configured"), true);
  assert.equal(shouldUseChatFallback("404 model gemini-3.1-flash-lite is not found"), true);
  assert.equal(shouldUseChatFallback("ETIMEDOUT"), true);
  assert.equal(shouldUseChatFallback("502 Bad Gateway"), true);
  assert.equal(shouldUseChatFallback("503 Service Unavailable"), true);
  assert.equal(shouldUseChatFallback("504 Gateway Timeout"), true);
  assert.equal(shouldUseChatFallback("500 Internal Server Error"), true);
  assert.equal(shouldUseChatFallback("Invalid request payload"), false);
});

test("shouldFallbackForChatError handles transient HTTP statuses, incomplete replies, and timeouts", () => {
  for (const status of [429, 500, 502, 503, 504]) {
    assert.equal(isTransientProviderStatus(status), true, `status ${status}`);
    assert.equal(shouldFallbackForChatError({ status }), true, `status ${status}`);
  }
  assert.equal(isTransientProviderStatus(400), false);
  assert.equal(shouldFallbackForChatError({ status: 404 }), true);
  assert.equal(shouldFallbackForChatError(new IncompleteChatGenerationError()), true);
  assert.equal(shouldFallbackForChatError(new Error("Request timed out")), true);
  assert.equal(shouldFallbackForChatError(new Error("Synthetic terminal failure")), false);
});

test("buildChatFallbackContent returns a non-error assistant response", () => {
  const content = buildChatFallbackContent("Where is the library?");

  assert.match(content, /library/i);
  assert.match(content, /VSU/i);
  assert.doesNotMatch(content, /Sorry, I encountered an error/i);
});

test("fallback distinguishes named VSU campuses from ordinary names", () => {
  for (const campus of ["Alangalang", "Isabel", "Tolosa", "Villaba"]) {
    assert.match(getFallbackCampusNotice(`Registrar at VSU-${campus}`) ?? "", /only.*Main Campus in Baybay/i);
  }
  assert.match(getFallbackCampusNotice("Registrar at Visayas State University Tolosa") ?? "", /only.*Main Campus in Baybay/i);
  for (const message of [
    "Where is the Registrar in VSU Visca?",
    "VSU Baybay or Main Campus Registrar",
    "Where is Isabel Hall?",
    "Where is VSU Tolosaville Hall?",
    "Where is VSU (Tolosaville) Hall?",
    "Where is VSU: Tolosaville Hall?",
  ]) {
    assert.equal(getFallbackCampusNotice(message), undefined, message);
  }
});
