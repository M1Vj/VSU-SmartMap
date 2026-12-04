import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createGenerationRunMetadata } from "./gemini.ts";

test("generation metadata reports the selected model, bounded attempt count, and optional usage", () => {
  assert.deepEqual(createGenerationRunMetadata("gemini-test", 4), {
    selectedModel: "gemini-test",
    attemptCount: 2,
  });
  assert.deepEqual(createGenerationRunMetadata("gemini-test", -10), {
    selectedModel: "gemini-test",
    attemptCount: 6,
  });
  assert.deepEqual(
    createGenerationRunMetadata("gemini-test", 5, {
      promptTokenCount: 120,
      candidatesTokenCount: 45,
      totalTokenCount: 165,
    }),
    {
      selectedModel: "gemini-test",
      attemptCount: 1,
      usageMetadata: {
        promptTokenCount: 120,
        candidatesTokenCount: 45,
        totalTokenCount: 165,
      },
    },
  );
});

test("provider retry logs never include API-key fragments", () => {
  const source = readFileSync(new URL("./gemini.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /currentKey\.slice|key ending/i);
});
