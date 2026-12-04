import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

let insertedRows: Array<Record<string, unknown>> = [];
let updatedRows: Array<{ id: string; payload: Record<string, unknown> }> = [];

mock.module("next/cache", {
  namedExports: { revalidatePath() {} },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      return {
        user: { id: "admin-1" },
        serviceClient: {
          from(table: string) {
            assert.equal(table, "notification_recipients");
            return {
              async insert(row: Record<string, unknown>) {
                insertedRows.push(row);
                return { error: null };
              },
              update(payload: Record<string, unknown>) {
                return {
                  async eq(_col: string, id: string) {
                    updatedRows.push({ id, payload });
                    return { error: null };
                  },
                };
              },
              delete() {
                return {
                  async eq() {
                    return { error: null };
                  },
                };
              },
            };
          },
        },
      };
    },
  },
});

const actionsModule = import("./actions.ts");

test.beforeEach(() => {
  insertedRows = [];
  updatedRows = [];
});

test("updateNotificationRecipient saves an empty event_types array when all checkboxes are unchecked", async () => {
  const { updateNotificationRecipient } = await actionsModule;
  const formData = new FormData();
  formData.set("id", "rec-1");
  formData.set("label", "Quiet desk");
  formData.set("eventTypesSubmitted", "1");
  formData.set("enabled", "on");

  const result = await updateNotificationRecipient(formData);
  assert.equal(result.error, undefined);
  assert.equal(updatedRows.length, 1);
  assert.deepEqual(updatedRows[0]?.payload.event_types, []);
});

test("addNotificationRecipient saves empty event_types when form submitted with all checkboxes unchecked", async () => {
  const { addNotificationRecipient } = await actionsModule;
  const formData = new FormData();
  formData.set("email", "quiet@example.com");
  formData.set("label", "Quiet desk");
  formData.set("eventTypesSubmitted", "1");
  formData.set("enabled", "on");

  const result = await addNotificationRecipient(formData);
  assert.equal(result.error, undefined);
  assert.equal(insertedRows.length, 1);
  assert.deepEqual(insertedRows[0]?.event_types, []);
});

test("AdminNotificationsPage enforces requireAdminSession before loading service-role data", async () => {
  const source = await readFile(new URL("./page.tsx", import.meta.url), "utf8");
  const authIndex = source.indexOf("await requireAdminSession()");
  const queryIndex = source.indexOf("listNotificationRecipients(client)");
  assert.ok(authIndex > -1, "AdminNotificationsPage must call await requireAdminSession()");
  assert.ok(queryIndex > -1, "AdminNotificationsPage must load recipients via listNotificationRecipients");
  assert.ok(
    authIndex < queryIndex,
    "requireAdminSession() must execute before fetching admin data",
  );
});
