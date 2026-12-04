import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEventIcs,
  buildIcsFilename,
  escapeIcsText,
  formatIcsUtcDate,
} from "./ics.ts";

test("escapeIcsText escapes backslashes, newlines, semicolons, and commas per RFC 5545", () => {
  assert.equal(
    escapeIcsText("Line 1; with, comma\\slash\nLine 2\r\nLine 3"),
    "Line 1\\; with\\, comma\\\\slash\\nLine 2\\nLine 3",
  );
});

test("formatIcsUtcDate produces UTC YYYYMMDDTHHMMSSZ strings", () => {
  assert.equal(formatIcsUtcDate("2026-08-10T08:05:09+08:00"), "20260810T000509Z");
  assert.equal(formatIcsUtcDate(new Date("2026-12-01T23:59:59.000Z")), "20261201T235959Z");
  assert.throws(() => formatIcsUtcDate("not-a-date"), /Invalid event timestamp/);
});

test("buildEventIcs produces valid RFC 5545 VCALENDAR with 30-minute VALARM and escaped fields", () => {
  const ics = buildEventIcs(
    {
      id: "evt-123",
      title: "Founders Day; Parade, Main",
      description: "Bring water\\umbrella\nAssembly at 7 AM",
      startTime: "2026-08-10T01:00:00.000Z",
      endTime: "2026-08-10T04:00:00.000Z",
      locationText: "VSU Oval, Baybay City; Leyte",
    },
    {
      now: new Date("2026-08-01T00:00:00.000Z"),
      url: "https://smartmap.vsu.edu.ph/?facility=fac-1",
    },
  );

  // Uses CRLF line endings throughout
  assert.ok(ics.endsWith("\r\n"));
  assert.equal(ics.replace(/\r\n/g, "").includes("\n"), false);

  // Unfold lines per RFC 5545 to assert logical properties cleanly
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /BEGIN:VCALENDAR\r\n/);
  assert.match(unfolded, /VERSION:2\.0\r\n/);
  assert.match(unfolded, /BEGIN:VEVENT\r\n/);
  assert.match(unfolded, /UID:evt-123@vsu-smartmap\r\n/);
  assert.match(unfolded, /DTSTAMP:20260801T000000Z\r\n/);
  assert.match(unfolded, /DTSTART:20260810T010000Z\r\n/);
  assert.match(unfolded, /DTEND:20260810T040000Z\r\n/);
  assert.match(unfolded, /SUMMARY:Founders Day\\; Parade\\, Main\r\n/);
  assert.match(unfolded, /DESCRIPTION:Bring water\\\\umbrella\\nAssembly at 7 AM\r\n/);
  assert.match(unfolded, /LOCATION:VSU Oval\\, Baybay City\\; Leyte\r\n/);
  assert.match(unfolded, /URL:https:\/\/smartmap\.vsu\.edu\.ph\/\?facility=fac-1\r\n/);
  assert.match(unfolded, /BEGIN:VALARM\r\nTRIGGER:-PT30M\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder: Founders Day\\; Parade\\, Main\r\nEND:VALARM\r\n/);
  assert.match(unfolded, /END:VEVENT\r\nEND:VCALENDAR\r\n$/);
});

test("buildEventIcs folds content lines exceeding 75 UTF-8 octets", () => {
  const ics = buildEventIcs(
    {
      id: "evt-long",
      title: "Long Event",
      description: "A".repeat(160),
      startTime: "2026-08-10T01:00:00.000Z",
      endTime: "2026-08-10T02:00:00.000Z",
      locationText: null,
    },
    { now: new Date("2026-08-01T00:00:00.000Z") },
  );

  const lines = ics.split("\r\n").filter(Boolean);
  for (const line of lines) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75, `Line exceeded 75 octets: ${line}`);
  }
  assert.match(ics, /\r\n /);
});

test("buildIcsFilename creates safe .ics filenames", () => {
  assert.equal(buildIcsFilename("VSU Founders' Day 2026!"), "vsu-founders-day-2026.ics");
  assert.equal(buildIcsFilename("!!!"), "vsu-event.ics");
});
