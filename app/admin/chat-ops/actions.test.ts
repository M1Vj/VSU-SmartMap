import assert from "node:assert/strict";
import test, { mock } from "node:test";

let authorized = true;
let updates: Array<{ table: string; values: Record<string, unknown>; id?: string }> = [];

mock.module("@/lib/auth/server", { namedExports: {
  async assertAdminAction() {
    if (!authorized) return { error: "Unauthorized" };
    return { user: { id: "admin-1" }, serviceClient: {
      from(table: string) {
        const update: { table: string; values: Record<string, unknown>; id?: string } = { table, values: {} };
        updates.push(update);
        return { update(values: Record<string, unknown>) {
          update.values = values;
          return { async eq(_column: string, id: string) { update.id = id; return { error: null }; } };
        } };
      },
    } };
  },
} });
mock.module("next/cache", { namedExports: { revalidatePath() {} } });

const actions = import("./actions.ts");

test.beforeEach(() => { authorized = true; updates = []; });

test("reviewChatOpsRecordAction writes only allowlisted review fields", async () => {
  const { reviewChatOpsRecordAction } = await actions;
  const result = await reviewChatOpsRecordAction({ target: "turn", id: "turn-1", status: "resolved", note: "Checked against campus data." });
  assert.deepEqual(result, {});
  assert.equal(updates[0]?.table, "ai_chat_turns");
  assert.equal(updates[0]?.id, "turn-1");
  assert.deepEqual(Object.keys(updates[0]?.values ?? {}).sort(), ["review_note", "review_status", "reviewed_at", "reviewed_by"]);
});

test("reviewChatOpsRecordAction rejects unauthorized and invalid writes", async () => {
  const { reviewChatOpsRecordAction } = await actions;
  assert.deepEqual(await reviewChatOpsRecordAction({ target: "feedback", id: "feedback-1", status: "invalid", note: "x" }), { error: "Invalid review update." });
  assert.deepEqual(await reviewChatOpsRecordAction({ target: "feedback", id: "feedback-1", status: "resolved", note: "x".repeat(2001) }), { error: "Invalid review update." });
  authorized = false;
  assert.deepEqual(await reviewChatOpsRecordAction({ target: "feedback", id: "feedback-1", status: "resolved", note: "ok" }), { error: "Unauthorized" });
  assert.equal(updates.length, 0);
});

test("reviewChatOpsRecordAction preserves existing review_note when omitted or unchanged", async () => {
  const { reviewChatOpsRecordAction, reviewChatOpsRecordFormAction } = await actions;

  assert.deepEqual(
    await reviewChatOpsRecordAction({ target: "turn", id: "turn-2", status: "reviewing" }),
    {},
  );
  assert.equal("review_note" in (updates[0]?.values ?? {}), false);

  assert.deepEqual(
    await reviewChatOpsRecordAction({ target: "turn", id: "turn-2", status: "resolved", note: "   " }),
    {},
  );
  assert.equal("review_note" in (updates[1]?.values ?? {}), false);

  // Unchanged prefilled form note must not overwrite review_note
  const unchangedForm = new FormData();
  unchangedForm.set("target", "turn");
  unchangedForm.set("id", "turn-3");
  unchangedForm.set("status", "resolved");
  unchangedForm.set("previousNote", "Existing admin note");
  unchangedForm.set("note", "Existing admin note");
  await reviewChatOpsRecordFormAction(unchangedForm);
  assert.equal("review_note" in (updates[2]?.values ?? {}), false);

  // Explicitly edited form note updates review_note
  const editedForm = new FormData();
  editedForm.set("target", "turn");
  editedForm.set("id", "turn-3");
  editedForm.set("status", "resolved");
  editedForm.set("previousNote", "Existing admin note");
  editedForm.set("note", "Updated admin note");
  await reviewChatOpsRecordFormAction(editedForm);
  assert.equal(updates[3]?.values.review_note, "Updated admin note");

  // Explicitly clearing a previously populated form note sets review_note to null
  const clearedForm = new FormData();
  clearedForm.set("target", "turn");
  clearedForm.set("id", "turn-3");
  clearedForm.set("status", "dismissed");
  clearedForm.set("previousNote", "Updated admin note");
  clearedForm.set("note", "");
  await reviewChatOpsRecordFormAction(clearedForm);
  assert.equal(updates[4]?.values.review_note, null);
});
