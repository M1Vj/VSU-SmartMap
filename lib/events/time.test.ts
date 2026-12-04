import assert from "node:assert/strict";
import test from "node:test";

import {
  formatManilaDate,
  formatManilaDateTime,
  formatManilaEventRange,
  formatManilaHour,
  formatManilaTime,
  getEventLiveStatus,
  getManilaDateKey,
  getManilaDayBounds,
  getManilaWeekBounds,
  isSameManilaDay,
} from "./time.ts";

test("formats UTC timestamps in Asia/Manila (UTC+8) across midnight boundaries", () => {
  // 2026-08-01T17:30:00.000Z === 2026-08-02 01:30 AM Asia/Manila
  const utcEvening = "2026-08-01T17:30:00.000Z";

  assert.equal(getManilaDateKey(utcEvening), "2026-08-02");
  assert.equal(formatManilaDate(utcEvening), "Aug 2");
  assert.equal(formatManilaDate(utcEvening, { includeYear: true }), "Aug 2, 2026");
  assert.equal(formatManilaTime(utcEvening), "1:30 AM");
  assert.equal(formatManilaHour(utcEvening), "1 AM");
  assert.equal(formatManilaDateTime(utcEvening), "Aug 2, 1:30 AM");
  assert.equal(formatManilaDateTime(utcEvening, { includeYear: true }), "Aug 2, 2026 · 1:30 AM");
});

test("formats same-day, multi-day, and cross-year event ranges in Asia/Manila", () => {
  // Same Manila day: Aug 10, 2026 9:00 AM - 11:30 AM PHT
  assert.equal(
    formatManilaEventRange("2026-08-10T01:00:00.000Z", "2026-08-10T03:30:00.000Z"),
    "Aug 10, 9:00 AM - 11:30 AM",
  );
  assert.equal(
    formatManilaEventRange("2026-08-10T01:00:00.000Z", "2026-08-10T03:30:00.000Z", { includeYear: true }),
    "Aug 10, 2026 · 9:00 AM - 11:30 AM",
  );

  // Multi-day same year: Aug 10 9:00 AM - Aug 12 5:00 PM PHT
  assert.equal(
    formatManilaEventRange("2026-08-10T01:00:00.000Z", "2026-08-12T09:00:00.000Z"),
    "Aug 10, 9:00 AM - Aug 12, 5:00 PM",
  );

  // Cross-year event automatically includes years
  assert.equal(
    formatManilaEventRange("2026-12-31T14:00:00.000Z", "2027-01-01T02:00:00.000Z"),
    "Dec 31, 2026, 10:00 PM - Jan 1, 2027, 10:00 AM",
  );

  assert.equal(isSameManilaDay("2026-08-10T01:00:00.000Z", "2026-08-10T15:59:59.000Z"), true);
  assert.equal(isSameManilaDay("2026-08-10T15:59:59.000Z", "2026-08-10T16:00:00.000Z"), false);
});

test("computes deterministic live status and countdown badges", () => {
  const event = {
    startTime: "2026-08-10T02:00:00.000Z", // 10:00 AM PHT
    endTime: "2026-08-10T04:00:00.000Z",   // 12:00 PM PHT
  };

  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-07T02:00:00.000Z")),
    { kind: "upcoming", label: "Starts in 3d" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T00:00:00.000Z")),
    { kind: "soon", label: "Starts in 2h" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T01:35:00.000Z")),
    { kind: "soon", label: "Starts in 25m" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T01:59:40.000Z")),
    { kind: "soon", label: "Starts in 1m" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T02:00:00.000Z")),
    { kind: "live", label: "Happening Now" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T03:30:00.000Z")),
    { kind: "live", label: "Happening Now" },
  );
  assert.deepEqual(
    getEventLiveStatus(event, new Date("2026-08-10T04:00:00.000Z")),
    { kind: "ended", label: "Ended" },
  );
  assert.equal(
    getEventLiveStatus({ startTime: "invalid", endTime: event.endTime }, new Date("2026-08-10T01:00:00.000Z")),
    null,
  );
});

test("computes Asia/Manila day and week bounds accurately", () => {
  // 2026-08-10T17:00:00.000Z is 2026-08-11 01:00:00+08:00
  const instant = new Date("2026-08-10T17:00:00.000Z");

  const day = getManilaDayBounds(instant);
  assert.equal(day.startDate.toISOString(), "2026-08-10T16:00:00.000Z");
  assert.equal(day.endDate.toISOString(), "2026-08-11T15:59:59.999Z");

  const week = getManilaWeekBounds(instant);
  assert.equal(week.startDate.toISOString(), "2026-08-10T16:00:00.000Z");
  assert.equal(week.endDate.toISOString(), "2026-08-17T15:59:59.999Z");
});
