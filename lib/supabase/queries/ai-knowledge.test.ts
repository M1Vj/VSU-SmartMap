import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Module from "node:module";
import test, { mock } from "node:test";
import {
  AI_KNOWLEDGE_CATEGORIES,
  AI_KNOWLEDGE_CATEGORY_VALUES,
  DEFAULT_AI_KNOWLEDGE_CATEGORY,
  getAiKnowledgeCategoryMeta,
  normalizeAiKnowledgeCategory,
  type AiKnowledgeEntryRow,
} from "@/lib/types/ai-knowledge";

const cacheStore = new Map<string, unknown>();
let updateTagCalls: string[] = [];
let revalidateTagCalls: Array<[string, unknown]> = [];
let updateTagShouldThrow = false;
let dbShouldFail = false;
let dbCallCount = 0;
let deleteFilters: Array<{ table: string; column: string; value: string }> = [];
let deleteShouldFail = false;

mock.module("next/cache", {
  namedExports: {
    unstable_cache<T extends (...args: unknown[]) => Promise<unknown>>(
      fn: T,
      keyParts: string[],
    ) {
      return async (...args: Parameters<T>) => {
        const key = JSON.stringify([keyParts, args]);
        if (cacheStore.has(key)) {
          return cacheStore.get(key);
        }
        const result = await fn(...args);
        cacheStore.set(key, result);
        return result;
      };
    },
    updateTag(tag: string) {
      updateTagCalls.push(tag);
      if (updateTagShouldThrow) {
        throw new Error("updateTag can only be called from within a Server Action");
      }
    },
    revalidateTag(tag: string, profile?: unknown) {
      revalidateTagCalls.push([tag, profile]);
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      return {
        async rpc() {
          dbCallCount += 1;
          if (dbShouldFail) {
            return { data: null, error: { message: "rpc unavailable" } };
          }
          return {
            data: [
              {
                id: "entry-1",
                title: "Registrar",
                category: "registrar",
                content: "Registrar office hours",
                keywords: ["registrar"],
                source: "handbook",
                is_active: true,
                priority: 10,
                created_at: "2026-08-01T00:00:00.000Z",
                updated_at: "2026-08-01T00:00:00.000Z",
              },
            ],
            error: null,
          };
        },
        from(table: string) {
          return {
            select() {
              const chain = {
                eq() { return chain; },
                order() { return chain; },
                async limit() {
                  if (dbShouldFail) {
                    return { data: null, error: { message: "connection timeout", code: "57014" } };
                  }
                  return { data: [], error: null };
                },
              };
              return chain;
            },
            delete() {
              return {
                async neq(column: string, value: string) {
                  deleteFilters.push({ table, column, value });
                  if (deleteShouldFail) {
                    return { error: { message: "purge error" } };
                  }
                  return { error: null };
                },
              };
            },
          };
        },
      };
    },
  },
});

const moduleInternal = Module as unknown as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};
const cjsLoad = moduleInternal._load;
moduleInternal._load = function interceptServerOnly(
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === "server-only") return {};
  return cjsLoad.call(this, request, parent, isMain);
};

const queryModule = import("./ai-knowledge.ts");
const serverModule = import("./ai-knowledge.server.ts");

function makeRow(index: number): AiKnowledgeEntryRow {
  return {
    id: `entry-${index}`,
    title: `Registrar Guide ${index}`,
    content: `Registrar info ${index}`,
    keywords: ["registrar"],
    source: null,
    is_active: true,
    priority: index,
    created_at: "2026-08-01T00:00:00.000Z",
    updated_at: "2026-08-01T00:00:00.000Z",
  };
}

test.beforeEach(() => {
  cacheStore.clear();
  updateTagCalls = [];
  revalidateTagCalls = [];
  updateTagShouldThrow = false;
  dbShouldFail = false;
  dbCallCount = 0;
  deleteFilters = [];
  deleteShouldFail = false;
});

test("ai-knowledge.server.ts omits 'use server' directive and keeps server-only", async () => {
  const source = await readFile(new URL("./ai-knowledge.server.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /["']use server["']/);
  assert.match(source, /import\s+["']server-only["']/);
});

test("clampAiKnowledgeLimit and selectAiKnowledgeForQuery clamp invalid, NaN, and oversized limits", async () => {
  const { clampAiKnowledgeLimit, selectAiKnowledgeForQuery } = await queryModule;
  const rows = Array.from({ length: 40 }, (_, i) => makeRow(i + 1));

  assert.equal(clampAiKnowledgeLimit(undefined), 5);
  assert.equal(clampAiKnowledgeLimit(Number.NaN), 5);
  assert.equal(clampAiKnowledgeLimit(Number.POSITIVE_INFINITY), 5);
  assert.equal(clampAiKnowledgeLimit(Number.NEGATIVE_INFINITY), 5);
  assert.equal(clampAiKnowledgeLimit(0), 1);
  assert.equal(clampAiKnowledgeLimit(-10), 1);
  assert.equal(clampAiKnowledgeLimit(3.9), 3);
  assert.equal(clampAiKnowledgeLimit(100), 25);

  assert.equal(selectAiKnowledgeForQuery(rows, "registrar", Number.NaN).length, 5);
  assert.equal(selectAiKnowledgeForQuery(rows, "registrar", -3).length, 1);
  assert.equal(selectAiKnowledgeForQuery(rows, "registrar", 999).length, 25);
});

test("getAiKnowledgeForChat clamps limit before calling RPC and fallback query", async () => {
  const { getAiKnowledgeForChat } = await queryModule;
  const rpcArgs: Array<Record<string, unknown>> = [];
  const client = {
    async rpc(_name: string, args: Record<string, unknown>) {
      rpcArgs.push(args);
      return { data: [], error: null };
    },
  };

  await getAiKnowledgeForChat({ query: "registrar", limit: 999, client: client as never });
  await getAiKnowledgeForChat({ query: "registrar", limit: Number.NaN, client: client as never });
  await getAiKnowledgeForChat({ query: "registrar", limit: 0, client: client as never });

  assert.deepEqual(
    rpcArgs.map((arg) => arg.match_limit),
    [25, 5, 1],
  );
});

test("getAiKnowledgeForChatCached does not cache DB errors and returns data once DB recovers", async () => {
  const { getAiKnowledgeForChatCached } = await serverModule;

  dbShouldFail = true;
  const failed = await getAiKnowledgeForChatCached({ query: "registrar", limit: 5 });
  assert.equal(failed.data, null);
  assert.ok(failed.error);
  assert.equal(cacheStore.size, 0, "DB error must not be cached");

  dbShouldFail = false;
  const recovered = await getAiKnowledgeForChatCached({ query: "registrar", limit: 5 });
  assert.equal(recovered.error, null);
  assert.equal(recovered.data?.length, 1);
  assert.equal(recovered.data?.[0]?.category, "registrar");
  assert.equal(cacheStore.size, 1);
  assert.equal(dbCallCount, 2);

  // Subsequent call hits cache without another DB read
  const cached = await getAiKnowledgeForChatCached({ query: "registrar", limit: 5 });
  assert.equal(cached.data?.length, 1);
  assert.equal(dbCallCount, 2);
});

test("revalidateAiKnowledgeCache calls updateTag and falls back to revalidateTag outside Server Actions", async () => {
  const { revalidateAiKnowledgeCache } = await serverModule;

  await revalidateAiKnowledgeCache();
  assert.deepEqual(updateTagCalls, ["ai-knowledge"]);
  assert.deepEqual(revalidateTagCalls, []);

  updateTagShouldThrow = true;
  await revalidateAiKnowledgeCache();
  assert.deepEqual(updateTagCalls, ["ai-knowledge", "ai-knowledge"]);
  assert.deepEqual(revalidateTagCalls, [["ai-knowledge", "max"]]);
});

test("purgeChatAnswerCache deletes cached answers and never throws on DB error", async () => {
  const { purgeChatAnswerCache } = await serverModule;

  await purgeChatAnswerCache();
  assert.deepEqual(deleteFilters, [
    { table: "chat_answer_cache", column: "question_hash", value: "" },
  ]);

  deleteShouldFail = true;
  await assert.doesNotReject(() => purgeChatAnswerCache());
});

test("canonical AI knowledge categories normalize values and expose metadata", () => {
  assert.equal(DEFAULT_AI_KNOWLEDGE_CATEGORY, "general");
  assert.deepEqual(
    AI_KNOWLEDGE_CATEGORIES.map((item) => item.value),
    [...AI_KNOWLEDGE_CATEGORY_VALUES],
  );
  assert.equal(AI_KNOWLEDGE_CATEGORIES.length, 9);

  for (const meta of AI_KNOWLEDGE_CATEGORIES) {
    assert.ok(meta.label.length > 0);
    assert.ok(meta.description.length > 0);
    assert.ok(meta.badgeClassName.length > 0);
    assert.equal(normalizeAiKnowledgeCategory(meta.value), meta.value);
    assert.deepEqual(getAiKnowledgeCategoryMeta(meta.value), meta);
  }

  assert.equal(normalizeAiKnowledgeCategory("  Student Services "), "student_services");
  assert.equal(normalizeAiKnowledgeCategory("student-services"), "student_services");
  assert.equal(normalizeAiKnowledgeCategory("REGISTRAR"), "registrar");
  assert.equal(normalizeAiKnowledgeCategory("unknown_topic"), "general");
  assert.equal(normalizeAiKnowledgeCategory(null), "general");
  assert.equal(normalizeAiKnowledgeCategory(undefined), "general");
  assert.equal(getAiKnowledgeCategoryMeta("unknown").label, "General & Campus Info");
});

test("toAiKnowledgeEntry normalizes legacy, null, and unknown categories to general", async () => {
  const { toAiKnowledgeEntry } = await queryModule;

  const legacy = toAiKnowledgeEntry(makeRow(1));
  assert.equal(legacy.category, "general");

  const unknown = toAiKnowledgeEntry({ ...makeRow(2), category: "not-a-category" });
  assert.equal(unknown.category, "general");

  const categorized = toAiKnowledgeEntry({ ...makeRow(3), category: "registrar" });
  assert.equal(categorized.category, "registrar");
});

test("getAiKnowledgeEntries selects category and applies optional category filter", async () => {
  const { getAiKnowledgeEntries } = await queryModule;
  const selectCalls: string[] = [];
  const eqCalls: Array<[string, unknown]> = [];

  const client = {
    from() {
      return {
        select(columns: string) {
          selectCalls.push(columns);
          const chain = {
            eq(column: string, value: unknown) {
              eqCalls.push([column, value]);
              return chain;
            },
            order() {
              return chain;
            },
            then(resolve: (value: unknown) => unknown) {
              return Promise.resolve({
                data: [
                  {
                    ...makeRow(1),
                    category: "registrar",
                  },
                ],
                error: null,
              }).then(resolve);
            },
          };
          return chain;
        },
      };
    },
  };

  const unfiltered = await getAiKnowledgeEntries({ client: client as never });
  assert.equal(unfiltered.error, null);
  assert.equal(unfiltered.data?.[0]?.category, "registrar");
  assert.equal(eqCalls.length, 0);
  assert.match(selectCalls[0] ?? "", /\bcategory\b/);

  const filtered = await getAiKnowledgeEntries({
    client: client as never,
    category: "registrar",
  });
  assert.equal(filtered.error, null);
  assert.deepEqual(eqCalls, [["category", "registrar"]]);
});

test("createAiKnowledgeEntry and updateAiKnowledgeEntry persist normalized categories without overwriting omitted fields", async () => {
  const { createAiKnowledgeEntry, updateAiKnowledgeEntry } = await queryModule;
  const insertedPayloads: Array<Record<string, unknown>> = [];
  const updatedPayloads: Array<Record<string, unknown>> = [];

  const client = {
    from() {
      return {
        insert(payload: Record<string, unknown>) {
          insertedPayloads.push(payload);
          return {
            select() {
              return {
                async single() {
                  return {
                    data: {
                      ...makeRow(1),
                      ...payload,
                      id: "created-1",
                    },
                    error: null,
                  };
                },
              };
            },
          };
        },
        update(payload: Record<string, unknown>) {
          updatedPayloads.push(payload);
          return {
            eq() {
              return {
                select() {
                  return {
                    async single() {
                      return {
                        data: {
                          ...makeRow(1),
                          ...payload,
                          id: "entry-1",
                        },
                        error: null,
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  const createdDefault = await createAiKnowledgeEntry(
    { title: "General FAQ", content: "Campus overview details here." },
    client as never,
  );
  assert.equal(createdDefault.data?.category, "general");
  assert.equal(insertedPayloads[0]?.category, "general");

  const createdCategorized = await createAiKnowledgeEntry(
    {
      title: "Admission Guide",
      category: "admissions",
      content: "VSUCAT application steps and enrollment deadlines.",
    },
    client as never,
  );
  assert.equal(createdCategorized.data?.category, "admissions");
  assert.equal(insertedPayloads[1]?.category, "admissions");

  await updateAiKnowledgeEntry("entry-1", { isActive: false }, client as never);
  assert.deepEqual(updatedPayloads[0], { is_active: false });

  await updateAiKnowledgeEntry("entry-1", { category: "policies" }, client as never);
  assert.deepEqual(updatedPayloads[1], { category: "policies" });
});
