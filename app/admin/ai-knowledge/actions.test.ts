import assert from "node:assert/strict";
import test, { mock } from "node:test";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

let authorized = true;
let authCalls = 0;
let createCalls: Array<{ input: unknown; client: unknown }> = [];
let updateCalls: Array<{ id: string; input: unknown; client: unknown }> = [];
let deleteCalls: Array<{ id: string; client: unknown }> = [];
let revalidateCacheCalls = 0;
let purgeCacheCalls: unknown[] = [];
let revalidatePathCalls: string[] = [];
let nextDbError: { message: string } | null = null;

const fakeServiceClient = { id: "service-role-client" };

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      authCalls += 1;
      if (!authorized) return { error: "Unauthorized" };
      return { user: { id: "admin-1" }, serviceClient: fakeServiceClient };
    },
  },
});

mock.module("next/cache", {
  namedExports: {
    revalidatePath(path: string) {
      revalidatePathCalls.push(path);
    },
  },
});

mock.module("@/lib/supabase/queries/ai-knowledge.server", {
  namedExports: {
    async revalidateAiKnowledgeCache() {
      revalidateCacheCalls += 1;
    },
    async purgeChatAnswerCache(client: unknown) {
      purgeCacheCalls.push(client);
    },
  },
});

mock.module("@/lib/supabase/queries/ai-knowledge", {
  namedExports: {
    async createAiKnowledgeEntry(input: unknown, client: unknown) {
      createCalls.push({ input, client });
      if (nextDbError) return { data: null, error: nextDbError };
      return { data: { id: VALID_UUID, ...(input as object) }, error: null };
    },
    async updateAiKnowledgeEntry(id: string, input: unknown, client: unknown) {
      updateCalls.push({ id, input, client });
      if (nextDbError) return { data: null, error: nextDbError };
      return { data: { id, ...(input as object) }, error: null };
    },
    async deleteAiKnowledgeEntry(id: string, client: unknown) {
      deleteCalls.push({ id, client });
      if (nextDbError) return { data: null, error: nextDbError };
      return { data: undefined, error: null };
    },
  },
});

const actionsModule = import("./actions.ts");

test.beforeEach(() => {
  authorized = true;
  authCalls = 0;
  createCalls = [];
  updateCalls = [];
  deleteCalls = [];
  revalidateCacheCalls = 0;
  purgeCacheCalls = [];
  revalidatePathCalls = [];
  nextDbError = null;
});

test("all AI knowledge actions authenticate BEFORE schema or ID validation", async () => {
  authorized = false;
  const {
    createAiKnowledgeAction,
    updateAiKnowledgeAction,
    deleteAiKnowledgeAction,
  } = await actionsModule;

  assert.deepEqual(await createAiKnowledgeAction({ title: "x" }), { error: "Unauthorized" });
  assert.deepEqual(await updateAiKnowledgeAction("not-a-uuid", { title: "x" }), {
    error: "Unauthorized",
  });
  assert.deepEqual(await deleteAiKnowledgeAction("not-a-uuid"), { error: "Unauthorized" });

  assert.equal(authCalls, 3);
  assert.equal(createCalls.length, 0);
  assert.equal(updateCalls.length, 0);
  assert.equal(deleteCalls.length, 0);
});

test("update and delete actions reject non-UUID IDs", async () => {
  const { updateAiKnowledgeAction, deleteAiKnowledgeAction } = await actionsModule;

  assert.deepEqual(
    await updateAiKnowledgeAction("not-a-uuid", { title: "Valid Title" }),
    { error: "Invalid knowledge entry ID." },
  );
  assert.deepEqual(
    await deleteAiKnowledgeAction("../bad-id"),
    { error: "Invalid knowledge entry ID." },
  );

  assert.equal(updateCalls.length, 0);
  assert.equal(deleteCalls.length, 0);
});

test("create and update actions enforce max bounds on title, content, and keywords", async () => {
  const { createAiKnowledgeAction, updateAiKnowledgeAction } = await actionsModule;

  const base = {
    title: "Registrar Hours",
    content: "The registrar office is open from 8 AM to 5 PM on weekdays.",
    keywords: ["registrar"],
  };

  assert.ok(
    (await createAiKnowledgeAction({ ...base, title: "a".repeat(201) })).error,
  );
  assert.ok(
    (await createAiKnowledgeAction({ ...base, content: "a".repeat(4001) })).error,
  );
  assert.ok(
    (await createAiKnowledgeAction({ ...base, keywords: ["k".repeat(81)] })).error,
  );
  assert.ok(
    (await updateAiKnowledgeAction(VALID_UUID, { keywords: ["k".repeat(81)] })).error,
  );

  assert.equal(createCalls.length, 0);
  assert.equal(updateCalls.length, 0);
});

test("actions return generic error messages and never expose raw PostgREST errors", async () => {
  nextDbError = { message: "duplicate key value violates unique constraint ai_knowledge_pkey" };
  const {
    createAiKnowledgeAction,
    updateAiKnowledgeAction,
    deleteAiKnowledgeAction,
  } = await actionsModule;

  const validInput = {
    title: "Library Hours",
    content: "The main library is open Monday through Friday during regular semester hours.",
    keywords: ["library", "hours"],
    priority: 10,
  };

  const createRes = await createAiKnowledgeAction(validInput);
  assert.equal(createRes.error, "Unable to save knowledge entry. Please try again.");
  assert.equal(createRes.error?.includes("duplicate key"), false);

  const updateRes = await updateAiKnowledgeAction(VALID_UUID, { title: "Updated Title" });
  assert.equal(updateRes.error, "Unable to save knowledge entry. Please try again.");
  assert.equal(updateRes.error?.includes("duplicate key"), false);

  const deleteRes = await deleteAiKnowledgeAction(VALID_UUID);
  assert.equal(deleteRes.error, "Unable to delete knowledge entry. Please try again.");
  assert.equal(deleteRes.error?.includes("duplicate key"), false);

  assert.equal(revalidateCacheCalls, 0);
  assert.equal(purgeCacheCalls.length, 0);
});

test("create, update, and delete revalidate AI knowledge cache, purge chat answer cache, and revalidate path", async () => {
  const {
    createAiKnowledgeAction,
    updateAiKnowledgeAction,
    deleteAiKnowledgeAction,
  } = await actionsModule;

  const createRes = await createAiKnowledgeAction({
    title: "Registrar Transcript",
    content: "Students can request official transcripts at the Office of the Registrar.",
    keywords: ["registrar", "transcript"],
    priority: 50,
  });
  assert.equal(createRes.error, undefined);

  const updateRes = await updateAiKnowledgeAction(VALID_UUID, { priority: 75 });
  assert.equal(updateRes.error, undefined);

  const deleteRes = await deleteAiKnowledgeAction(VALID_UUID);
  assert.equal(deleteRes.error, undefined);

  assert.equal(revalidateCacheCalls, 3);
  assert.deepEqual(purgeCacheCalls, [fakeServiceClient, fakeServiceClient, fakeServiceClient]);
  assert.deepEqual(revalidatePathCalls, [
    "/admin/ai-knowledge",
    "/admin/ai-knowledge",
    "/admin/ai-knowledge",
  ]);
});

test("createAiKnowledgeAction defaults category to general and accepts explicit valid categories", async () => {
  const { createAiKnowledgeAction } = await actionsModule;

  const defaultRes = await createAiKnowledgeAction({
    title: "Campus Wi-Fi",
    content: "Connect to the campus Wi-Fi network using your student credentials.",
  });
  assert.equal(defaultRes.error, undefined);
  assert.equal((createCalls[0]?.input as Record<string, unknown>)?.category, "general");

  const explicitRes = await createAiKnowledgeAction({
    title: "Scholarship Renewal",
    category: "student_services",
    content: "Submit scholarship renewal requirements to USSO before the semester cutoff.",
    keywords: ["usso", "scholarship"],
    priority: 20,
  });
  assert.equal(explicitRes.error, undefined);
  assert.equal((createCalls[1]?.input as Record<string, unknown>)?.category, "student_services");
});

test("create and update actions reject invalid category values with category guidance", async () => {
  const { createAiKnowledgeAction, updateAiKnowledgeAction } = await actionsModule;

  const invalidCreate = await createAiKnowledgeAction({
    title: "Campus Policy",
    category: "not_a_real_category",
    content: "Campus policy content with sufficient length to pass content validation.",
  });
  assert.ok(invalidCreate.error);
  assert.match(invalidCreate.error, /category/i);

  const invalidUpdate = await updateAiKnowledgeAction(VALID_UUID, {
    category: "bogus",
  });
  assert.ok(invalidUpdate.error);
  assert.match(invalidUpdate.error, /category/i);

  assert.equal(createCalls.length, 0);
  assert.equal(updateCalls.length, 0);
  assert.equal(revalidateCacheCalls, 0);
});

test("updateAiKnowledgeAction supports partial recategorization and active toggles without clobbering omitted fields", async () => {
  const { updateAiKnowledgeAction } = await actionsModule;

  const recategorizeRes = await updateAiKnowledgeAction(VALID_UUID, {
    category: "registrar",
  });
  assert.equal(recategorizeRes.error, undefined);
  assert.deepEqual(updateCalls[0]?.input, { category: "registrar" });

  const toggleActiveRes = await updateAiKnowledgeAction(VALID_UUID, {
    isActive: false,
  });
  assert.equal(toggleActiveRes.error, undefined);
  assert.deepEqual(updateCalls[1]?.input, { isActive: false });
});
