import test from "node:test";
import assert from "node:assert/strict";

import {
  NOTIFICATION_EVENTS,
  normalizeRecipientEvents,
  recipientReceivesEvent,
  sanitizeRecipientEmail,
} from "./routing.ts";

test("sanitizeRecipientEmail trims and lowercases valid emails", () => {
  assert.equal(sanitizeRecipientEmail("  Admin@Example.COM "), "admin@example.com");
});

test("sanitizeRecipientEmail rejects malformed emails", () => {
  assert.equal(sanitizeRecipientEmail("not-an-email"), null);
  assert.equal(sanitizeRecipientEmail(""), null);
});

test("normalizeRecipientEvents keeps only known events and removes duplicates", () => {
  assert.deepEqual(
    normalizeRecipientEvents([
      "suggestion_submitted",
      "unknown",
      "suggestion_submitted",
      "boarding_house_report_submitted",
    ]),
    ["suggestion_submitted", "boarding_house_report_submitted"],
  );
});

test("normalizes chat operations alerts as a selectable admin event", () => {
  assert.deepEqual(normalizeRecipientEvents(["chat_ops_alert"]), ["chat_ops_alert"]);
});

test("normalizeRecipientEvents defaults to every event only when unset (null or undefined)", () => {
  const allEvents = NOTIFICATION_EVENTS.map((event) => event.value);
  assert.deepEqual(normalizeRecipientEvents(null), allEvents);
  assert.deepEqual(normalizeRecipientEvents(undefined), allEvents);
});

test("normalizeRecipientEvents preserves explicit empty subscriptions and strips unknown values without resubscribing", () => {
  assert.deepEqual(normalizeRecipientEvents([]), []);
  assert.deepEqual(normalizeRecipientEvents(["unknown"]), []);
  assert.equal(
    recipientReceivesEvent({ enabled: true, eventTypes: [] }, "suggestion_submitted"),
    false,
  );
});

test("recipientReceivesEvent respects enabled status and event subscriptions", () => {
  assert.equal(
    recipientReceivesEvent(
      { enabled: true, eventTypes: ["suggestion_submitted"] },
      "suggestion_submitted",
    ),
    true,
  );
  assert.equal(
    recipientReceivesEvent(
      { enabled: true, eventTypes: ["suggestion_submitted"] },
      "boarding_house_report_submitted",
    ),
    false,
  );
  assert.equal(
    recipientReceivesEvent(
      { enabled: false, eventTypes: ["suggestion_submitted"] },
      "suggestion_submitted",
    ),
    false,
  );
});
