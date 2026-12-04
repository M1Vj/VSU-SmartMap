import test, { mock } from "node:test";
import assert from "node:assert/strict";

import { selectAiKnowledgeForQuery } from "../supabase/queries/ai-knowledge.ts";
import type { AiKnowledgeChatContext, AiKnowledgeEntryRow } from "../types/ai-knowledge.ts";

mock.module("@/lib/supabase/queries/facilities.server", {
  namedExports: { getFacilitiesForChatCached: async () => ({ data: [] }) },
});
mock.module("@/lib/supabase/queries/ai-knowledge.server", {
  namedExports: { getAiKnowledgeForChatCached: async () => ({ data: [] }) },
});
mock.module("@/lib/supabase/queries/boarding-houses.server", {
  namedExports: { getBoardingHousesForChatCached: async () => ({ data: [] }) },
});
mock.module("@/lib/actions/events", {
  namedExports: { getEventsCached: async () => ({ data: [] }) },
});

const flowModule = import("./flows/find-location.ts");

const makeRow = (overrides: Partial<AiKnowledgeEntryRow>): AiKnowledgeEntryRow => ({
  id: overrides.id ?? "entry-1",
  title: overrides.title ?? "Sample Entry",
  category: overrides.category,
  content: overrides.content ?? "Sample content",
  keywords: overrides.keywords ?? [],
  source: overrides.source ?? null,
  is_active: overrides.is_active ?? true,
  priority: overrides.priority ?? 0,
  created_at: overrides.created_at ?? "2026-05-30T00:00:00.000Z",
  updated_at: overrides.updated_at ?? "2026-05-30T00:00:00.000Z",
});

test("selectAiKnowledgeForQuery ranks matching active entries and excludes inactive rows", () => {
  const entries = [
    makeRow({
      id: "registrar",
      title: "Registrar Office",
      category: "registrar",
      content: "Transcript requests, enrollment records, and academic documents.",
      keywords: ["records", "transcript"],
      priority: 1,
    }),
    makeRow({
      id: "inactive",
      title: "Inactive Transcript Process",
      category: "registrar",
      content: "Old transcript instructions.",
      keywords: ["transcript"],
      is_active: false,
      priority: 100,
    }),
    makeRow({
      id: "library",
      title: "Library Hours",
      category: "facilities",
      content: "Open reading areas and book borrowing.",
      keywords: ["books"],
      priority: 10,
    }),
  ];

  const selected = selectAiKnowledgeForQuery(entries, "How do I request transcript records?");

  assert.deepEqual(
    selected.map((entry) => entry.id),
    ["registrar"]
  );
  assert.equal(selected[0].category, "registrar");
});

test("selectAiKnowledgeForQuery expands local campus aliases", () => {
  const entries = [
    makeRow({
      id: "style",
      title: "Assistant Style",
      content: "Answer in Taglish when the user writes in Tagalog.",
      keywords: ["tone"],
      priority: 100,
    }),
    makeRow({
      id: "restroom",
      title: "Comfort Room Guidance",
      category: "facilities",
      content: "CR, restroom, bathroom, and toilet questions should return nearby utility facilities.",
      keywords: ["comfort room", "restroom", "toilet"],
      priority: 1,
    }),
  ];

  const selected = selectAiKnowledgeForQuery(entries, "Saan may CR?");

  assert.equal(selected[0].id, "restroom");
  assert.equal(selected[0].category, "facilities");
});

test("selectAiKnowledgeForQuery boosts category matches without false-boosting unrelated general rows", () => {
  const entries = [
    makeRow({
      id: "wifi-general",
      title: "VSU Wi-Fi Access",
      category: "general",
      content: "Log in with your VSU account.",
      keywords: ["wifi"],
      priority: 50,
    }),
    makeRow({
      id: "baybay-commute",
      title: "Getting to Baybay Proper",
      category: "housing",
      content: "Multicabs and habal-habal leave from the lower gate.",
      keywords: ["baybay", "multicab"],
      priority: 5,
    }),
    makeRow({
      id: "curfew-rules",
      title: "Night Gate Hours",
      category: "policies",
      content: "Present your student ID at the main gate after 10 PM.",
      keywords: ["gate"],
      priority: 5,
    }),
  ];

  const transportResults = selectAiKnowledgeForQuery(entries, "campus transport information");
  assert.deepEqual(
    transportResults.map((entry) => entry.id),
    ["baybay-commute"]
  );
  assert.equal(transportResults[0].category, "housing");

  const policyResults = selectAiKnowledgeForQuery(entries, "What is the campus safety policy?");
  assert.equal(policyResults[0]?.id, "curfew-rules");
  assert.equal(policyResults[0]?.category, "policies");
  assert.equal(
    policyResults.some((entry) => entry.id === "wifi-general"),
    false,
    "generic words like 'campus' must not pull unrelated general rows"
  );
});

test("selectAiKnowledgeForQuery normalizes legacy rows without a category to general", () => {
  const legacyRow = makeRow({
    id: "legacy-faq",
    title: "VSU Hotline",
    content: "General campus trunkline details.",
    keywords: ["hotline"],
  });

  const [selected] = selectAiKnowledgeForQuery([legacyRow], "hotline");
  assert.equal(selected.category, "general");
});

test("formatKnowledgeContext includes [Category: <Label>] formatting, metadata, and respects budget", async () => {
  const { formatKnowledgeContext } = await flowModule;
  const input: AiKnowledgeChatContext[] = [
    {
      id: "k-1",
      title: "Transcript Requests",
      category: "registrar",
      content: "Request official TOR copies at the Office of the Registrar.",
      keywords: ["registrar", "tor"],
      source: "Registrar Memo",
      priority: 15,
    },
    {
      id: "k-2",
      title: "Long Policy Notice",
      category: "invalid-legacy" as AiKnowledgeChatContext["category"],
      content: "x".repeat(1200),
      keywords: ["notice"],
      source: null,
      priority: 1,
    },
  ];

  const formatted = formatKnowledgeContext(input);

  assert.equal(formatted[0]?.category, "registrar");
  assert.equal(formatted[0]?.categoryLabel, "Registrar & Records");
  assert.equal(formatted[0]?.title, "[Category: Registrar & Records] Transcript Requests");
  assert.equal(formatted[0]?.content, "Request official TOR copies at the Office of the Registrar.");

  assert.equal(formatted[1]?.category, "general");
  assert.equal(formatted[1]?.categoryLabel, "General & Campus Info");
  assert.equal(formatted[1]?.title, "[Category: General & Campus Info] Long Policy Notice");
  assert.equal(formatted[1]?.content.length, 900);
});
