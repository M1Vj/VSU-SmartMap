import assert from "node:assert/strict";
import test from "node:test";

import { NOTIFICATION_EVENTS } from "./routing.ts";
import { listNotificationRecipients, notifyAdmins } from "./service.ts";

function createFakeClient({
  recipients = [],
}: {
  recipients?: Array<{
    id: string;
    email: string;
    label: string | null;
    event_types: string[] | null;
    enabled: boolean | null;
    created_at: string;
    updated_at: string;
  }>;
}) {
  const insertedLogs: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === "notification_recipients") {
        return {
          select() {
            return {
              async order() {
                return { data: recipients, error: null };
              },
            };
          },
        };
      }
      if (table === "notification_delivery_logs") {
        return {
          async insert(payload: Record<string, unknown>) {
            insertedLogs.push(payload);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  return { client: client as never, insertedLogs };
}

test("listNotificationRecipients preserves explicit empty event_types without re-subscribing to defaults", async () => {
  const { client } = createFakeClient({
    recipients: [
      {
        id: "r-empty",
        email: "muted@example.com",
        label: "Muted",
        event_types: [],
        enabled: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "r-null",
        email: "default@example.com",
        label: "Default",
        event_types: null,
        enabled: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
  });

  const recipients = await listNotificationRecipients(client);
  assert.deepEqual(recipients[0]?.eventTypes, []);
  assert.deepEqual(
    recipients[1]?.eventTypes,
    NOTIFICATION_EVENTS.map((event) => event.value),
  );
});

test("notifyAdmins skips recipients with empty event_types and logs resend provider when EMAIL_PROVIDER=resend", async () => {
  const prior = {
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
    GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
    GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
    GMAIL_REFRESH_TOKEN: process.env.GMAIL_REFRESH_TOKEN,
    GMAIL_FROM: process.env.GMAIL_FROM,
  };

  process.env.EMAIL_PROVIDER = "resend";
  process.env.GMAIL_CLIENT_ID = "cid";
  process.env.GMAIL_CLIENT_SECRET = "csecret";
  process.env.GMAIL_REFRESH_TOKEN = "rtoken";
  process.env.GMAIL_FROM = "gmail@example.com";

  try {
    const { client, insertedLogs } = createFakeClient({
      recipients: [
        {
          id: "r-empty",
          email: "muted@example.com",
          label: "Muted",
          event_types: [],
          enabled: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    await notifyAdmins({
      eventType: "suggestion_submitted",
      subject: "Suggestion",
      text: "Body",
      client,
    });

    assert.equal(insertedLogs.length, 1);
    assert.equal(insertedLogs[0]?.status, "skipped");
    assert.equal(insertedLogs[0]?.recipient_email, "admin-notifications-unconfigured");
    assert.equal(insertedLogs[0]?.provider, "resend");
  } finally {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
