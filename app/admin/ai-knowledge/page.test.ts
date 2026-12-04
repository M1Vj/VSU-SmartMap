import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

let authShouldRedirect = false;
let queryCalls = 0;

mock.module("@/lib/auth/server", {
  namedExports: {
    async requireAdminSession() {
      if (authShouldRedirect) {
        throw new Error("NEXT_REDIRECT:/admin/login");
      }
      return {
        user: { id: "admin-1" },
        roles: ["admin"],
        client: {},
        serviceClient: { tag: "service-client" },
      };
    },
  },
});

mock.module("@/lib/supabase/queries/ai-knowledge", {
  namedExports: {
    async getAiKnowledgeEntries(params: { client?: unknown }) {
      queryCalls += 1;
      assert.deepEqual(params.client, { tag: "service-client" });
      return { data: [], error: null };
    },
  },
});

mock.module("@/components/admin/admin-breadcrumbs", {
  namedExports: {
    AdminBreadcrumbs() {
      return null;
    },
  },
});

mock.module("@/components/admin/ai-knowledge-manager", {
  namedExports: {
    AiKnowledgeManager() {
      return null;
    },
  },
});

const pageModule = import("./page.tsx");

test.beforeEach(() => {
  authShouldRedirect = false;
  queryCalls = 0;
});

test("ai-knowledge page requires admin session before querying service-role data", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");
  const authIndex = source.indexOf("await requireAdminSession()");
  const queryIndex = source.indexOf("getAiKnowledgeEntries(");

  assert.ok(authIndex >= 0, "requireAdminSession() must be called");
  assert.ok(queryIndex > authIndex, "requireAdminSession() must precede DB query");
  assert.match(source, /session\.serviceClient/);
  assert.doesNotMatch(source, /getSupabaseServiceRoleClient/);
});

test("ai-knowledge page blocks unauthorized access before querying entries", async () => {
  authShouldRedirect = true;
  const { default: AiKnowledgePage } = await pageModule;

  await assert.rejects(() => AiKnowledgePage(), /NEXT_REDIRECT:\/admin\/login/);
  assert.equal(queryCalls, 0);
});

test("ai-knowledge page queries entries with authorized session serviceClient", async () => {
  const { default: AiKnowledgePage } = await pageModule;
  const element = await AiKnowledgePage();

  assert.ok(element);
  assert.equal(queryCalls, 1);
});
