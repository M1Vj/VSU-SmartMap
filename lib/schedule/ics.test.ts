import assert from "node:assert/strict";
import test from "node:test";

import {
  countScheduleIcsEvents,
  defaultScheduleTermEnd,
  exportScheduleIcs,
  parseScheduleIcs,
} from "./ics";
import type { ScheduleCourse, ScheduleMeeting } from "./types";

const BASE: ScheduleCourse = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  code: "CS,101",
  title: "Intro; Computing",
  instructor: "Ada\\Lovelace",
  notes: "Line one\nLine two",
  color: "blue" as const,
  meetings: [{
    id: "123e4567-e89b-42d3-a456-426614174001",
    days: [1, 3],
    startMinute: 8 * 60,
    endMinute: 9 * 60 + 30,
    locationLabel: "Room, 1",
  }],
  createdAt: "2026-07-01T00:00:00.000Z",
  updatedAt: "2026-07-02T00:00:00.000Z",
};
const OPTIONS = {
  termStart: "2026-07-28",
  termEnd: "2026-08-10",
  generatedAt: new Date("2026-07-28T01:02:03.000Z"),
};

test("emits required calendar, Manila timezone, recurrence, and term fields", () => {
  const ics = exportScheduleIcs([BASE], OPTIONS);
  const unfolded = ics.replaceAll("\r\n ", "");
  assert.match(ics, /BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:/);
  assert.match(ics, /CALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-TIMEZONE:Asia\/Manila/);
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Asia\/Manila/);
  assert.match(ics, /TZOFFSETFROM:\+0800\r\nTZOFFSETTO:\+0800/);
  assert.match(ics, /DTSTAMP:20260728T010203Z/);
  assert.match(ics, /DTSTART;TZID=Asia\/Manila:20260729T080000/);
  assert.match(ics, /DTEND;TZID=Asia\/Manila:20260729T093000/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260810T155959Z/);
  assert.match(
    unfolded,
    /UID:123e4567-e89b-42d3-a456-426614174000-123e4567-e89b-42d3-a456-426614174001@vsu-smartmap/,
  );
});

test("formats DTSTAMP at whole UTC seconds", () => {
  const ics = exportScheduleIcs([BASE], {
    ...OPTIONS,
    generatedAt: new Date("2026-07-28T01:02:03.987Z"),
  });
  assert.match(ics, /DTSTAMP:20260728T010203Z/);
  assert.doesNotMatch(ics, /DTSTAMP:[^\r\n]*\./);
});

test("accepts four-digit DTSTAMP boundary years and rejects unsafe years", () => {
  for (const generatedAt of [
    new Date("1970-01-01T00:00:00.000Z"),
    new Date("9999-12-31T23:59:59.999Z"),
  ]) {
    assert.doesNotThrow(() =>
      exportScheduleIcs([BASE], { ...OPTIONS, generatedAt }),
    );
  }
  for (const generatedAt of [
    new Date("1969-12-31T23:59:59.999Z"),
    new Date("+010000-01-01T00:00:00.000Z"),
  ]) {
    assert.throws(
      () => exportScheduleIcs([BASE], { ...OPTIONS, generatedAt }),
      RangeError,
    );
  }
});

test("rolls a 1440 end minute to midnight on the next civil date", () => {
  const course: ScheduleCourse = {
    ...BASE,
    meetings: [{ ...BASE.meetings[0], days: [4], endMinute: 1440 }],
  };
  const ics = exportScheduleIcs([course], {
    termStart: "2026-12-31",
    termEnd: "2026-12-31",
    generatedAt: OPTIONS.generatedAt,
  });
  assert.match(ics, /DTSTART;TZID=Asia\/Manila:20261231T080000/);
  assert.match(ics, /DTEND;TZID=Asia\/Manila:20270101T000000/);
  assert.doesNotMatch(ics, /T240000/);
});

test("escapes TEXT values", () => {
  const ics = exportScheduleIcs([BASE], OPTIONS);
  assert.match(ics, /SUMMARY:CS\\,101 - Intro\\; Computing/);
  assert.match(ics, /DESCRIPTION:Instructor: Ada\\\\Lovelace\\nNotes: Line one\\nLine two/);
  assert.match(ics, /LOCATION:Room\\, 1/);
});

test("sanitizes controls and ill-formed UTF-16 across ICS text fields", () => {
  const dirty = "\u0000\u0007\u007f\uD800😀";
  const ics = exportScheduleIcs([{
    ...BASE,
    code: `C${dirty}`,
    title: `T${dirty}`,
    instructor: `I${dirty}`,
    notes: `N${dirty}`,
    meetings: [{ ...BASE.meetings[0], locationLabel: `L${dirty}` }],
  }], OPTIONS);
  assert.equal(/[\u0000\u0007\u007f\uD800]/u.test(ics), false);
  assert.match(ics, /SUMMARY:C����😀 - T����😀/);
  assert.match(ics, /DESCRIPTION:Instructor: I����😀\\nNotes: N����😀/);
  assert.match(ics, /LOCATION:L����😀/);
});

test("omits canonical TBA meetings but includes facility-backed meetings", () => {
  const meetings: ScheduleMeeting[] = [
    { ...BASE.meetings[0], id: "123e4567-e89b-42d3-a456-426614174002", locationLabel: "TBA" },
    { ...BASE.meetings[0], id: "123e4567-e89b-42d3-a456-426614174003", locationLabel: undefined },
    {
      ...BASE.meetings[0],
      id: "123e4567-e89b-42d3-a456-426614174004",
      locationLabel: undefined,
      facilityId: "123e4567-e89b-42d3-a456-426614174005",
    },
  ];
  const ics = exportScheduleIcs([{ ...BASE, meetings }], OPTIONS);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  assert.match(ics, /LOCATION:Campus facility/);
});

test("sorts events stably independent of input order", () => {
  const second: ScheduleCourse = {
    ...BASE,
    id: "123e4567-e89b-42d3-a456-426614174020",
    code: "AA",
    meetings: [{ ...BASE.meetings[0], id: "123e4567-e89b-42d3-a456-426614174021", days: [2] }],
  };
  assert.equal(
    exportScheduleIcs([BASE, second], OPTIONS),
    exportScheduleIcs([second, BASE], OPTIONS),
  );
});

test("uses unique deterministic UIDs when courses reuse a meeting ID", () => {
  const second = {
    ...BASE,
    id: "123e4567-e89b-42d3-a456-426614174020",
    code: "AA",
  };
  const uids = exportScheduleIcs([BASE, second], OPTIONS)
    .replaceAll("\r\n ", "")
    .split("\r\n")
    .filter((line) => line.startsWith("UID:"));
  assert.equal(new Set(uids).size, 2);
});

test("folds Unicode lines to at most 75 UTF-8 octets without splitting code points", () => {
  const ics = exportScheduleIcs([{
    ...BASE,
    meetings: [{ ...BASE.meetings[0], locationLabel: "😀".repeat(60) }],
  }], OPTIONS);
  for (const line of ics.split("\r\n")) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75, `${Buffer.byteLength(line)}: ${line}`);
    assert.equal(line.includes("\uFFFD"), false);
  }
  assert.match(ics, /\r\n /);
});

test("uses CRLF only and includes a final CRLF", () => {
  const ics = exportScheduleIcs([BASE], OPTIONS);
  assert.equal(ics.endsWith("\r\n"), true);
  assert.equal(ics.replaceAll("\r\n", "").includes("\n"), false);
});

test("validates Gregorian term dates, ordering, and maximum range", () => {
  for (const options of [
    { termStart: "2026-02-29", termEnd: "2026-03-01", generatedAt: OPTIONS.generatedAt },
    { termStart: "2026-7-01", termEnd: "2026-08-01", generatedAt: OPTIONS.generatedAt },
    { termStart: "2026-08-01", termEnd: "2026-07-01", generatedAt: OPTIONS.generatedAt },
    { termStart: "2026-01-01", termEnd: "2027-01-07", generatedAt: OPTIONS.generatedAt },
  ]) {
    assert.throws(() => exportScheduleIcs([BASE], options), RangeError);
  }
  assert.doesNotThrow(() => exportScheduleIcs([BASE], {
    termStart: "2026-01-01", termEnd: "2027-01-06", generatedAt: OPTIONS.generatedAt,
  }));
});

test("accepts rollover-safe term years and rejects unsupported years", () => {
  assert.doesNotThrow(() => exportScheduleIcs([BASE], {
    termStart: "1970-01-01",
    termEnd: "1970-01-01",
    generatedAt: OPTIONS.generatedAt,
  }));
  const rollover = exportScheduleIcs([{
    ...BASE,
    meetings: [{ ...BASE.meetings[0], days: [4], endMinute: 1440 }],
  }], {
    termStart: "9998-12-31",
    termEnd: "9998-12-31",
    generatedAt: OPTIONS.generatedAt,
  });
  assert.match(rollover, /DTEND;TZID=Asia\/Manila:99990101T000000/);
  for (const year of ["1969", "9999"]) {
    assert.throws(() => exportScheduleIcs([BASE], {
      termStart: `${year}-01-01`,
      termEnd: `${year}-01-01`,
      generatedAt: OPTIONS.generatedAt,
    }), RangeError);
  }
});

test("defaultScheduleTermEnd advances civil dates by 120 days accurately", () => {
  assert.equal(defaultScheduleTermEnd("2026-08-01"), "2026-11-29");
  assert.equal(defaultScheduleTermEnd("2026-11-01"), "2027-03-01");
  assert.equal(defaultScheduleTermEnd("2024-01-01", 60), "2024-03-01");
});

test("countScheduleIcsEvents counts located events in range and flags invalid/empty ranges", () => {
  const located = countScheduleIcsEvents([BASE], OPTIONS);
  assert.deepEqual(located, { eventCount: 1 });

  // 2026-07-28 is a Tuesday; BASE only meets Mon/Wed so a 1-day Tuesday range produces 0 events
  const singleDayMiss = countScheduleIcsEvents([BASE], {
    termStart: "2026-07-28",
    termEnd: "2026-07-28",
  });
  assert.deepEqual(singleDayMiss, { eventCount: 0 });

  // TBA-only meetings produce 0 events
  const tbaOnly = countScheduleIcsEvents(
    [{
      ...BASE,
      meetings: [{ ...BASE.meetings[0], locationLabel: "TBA" }],
    }],
    OPTIONS,
  );
  assert.deepEqual(tbaOnly, { eventCount: 0 });

  // Reversed range produces error
  const reversed = countScheduleIcsEvents([BASE], {
    termStart: "2026-08-10",
    termEnd: "2026-07-28",
  });
  assert.equal(reversed.eventCount, 0);
  assert.ok(reversed.error);
});

test("parseScheduleIcs round-trips exported ICS with folded lines, escapes, and grouped meetings", () => {
  const multiMeetingCourse: ScheduleCourse = {
    ...BASE,
    meetings: [
      BASE.meetings[0],
      {
        id: "123e4567-e89b-42d3-a456-426614174009",
        days: [5],
        startMinute: 13 * 60,
        endMinute: 15 * 60,
        locationLabel: "Lab Building · Room 204",
      },
    ],
  };
  const ics = exportScheduleIcs([multiMeetingCourse], OPTIONS);
  const parsed = parseScheduleIcs(ics, {
    now: new Date("2026-08-01T00:00:00.000Z"),
  });

  assert.equal(parsed.totalEvents, 2);
  assert.equal(parsed.skippedCount, 0);
  assert.equal(parsed.courses.length, 1);
  const [course] = parsed.courses;
  assert.equal(course.code, "CS,101");
  assert.equal(course.title, "Intro; Computing");
  assert.equal(course.instructor, "Ada\\Lovelace");
  assert.equal(course.notes, "Line one\nLine two");
  assert.equal(course.meetings.length, 2);
  assert.deepEqual(course.meetings[0]?.days, [1, 3]);
  assert.equal(course.meetings[0]?.startMinute, 480);
  assert.equal(course.meetings[0]?.endMinute, 570);
  assert.equal(course.meetings[0]?.locationLabel, "Room, 1");
  assert.deepEqual(course.meetings[1]?.days, [5]);
  assert.equal(course.meetings[1]?.startMinute, 780);
  assert.equal(course.meetings[1]?.endMinute, 900);
  assert.equal(course.meetings[1]?.locationLabel, "Lab Building · Room 204");
});

test("parseScheduleIcs handles UTC timestamps, floating times, midnight rollover, and nested VALARM", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "SUMMARY:MATH 101 - Calculus I",
    // 2026-07-27T16:30:00Z = Tuesday 00:30 Asia/Manila -> 02:00 Asia/Manila
    "DTSTART:20260727T163000Z",
    "DTEND:20260727T180000Z",
    "LOCATION:Science Hall",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "SUMMARY:Alarm Summary Should Be Ignored",
    "DESCRIPTION:Alarm Description Should Be Ignored",
    "END:VALARM",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "SUMMARY:PHYS 201: Late Lab",
    "DTSTART:20261231T220000",
    "DTEND:20270101T000000",
    "RRULE:FREQ=WEEKLY;BYDAY=TH,SA",
    "DESCRIPTION:Bring lab coat",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const parsed = parseScheduleIcs(ics);
  assert.equal(parsed.totalEvents, 2);
  assert.equal(parsed.skippedCount, 0);
  assert.equal(parsed.courses.length, 2);

  assert.equal(parsed.courses[0]?.code, "MATH 101");
  assert.equal(parsed.courses[0]?.title, "Calculus I");
  assert.deepEqual(parsed.courses[0]?.meetings[0]?.days, [2]);
  assert.equal(parsed.courses[0]?.meetings[0]?.startMinute, 30);
  assert.equal(parsed.courses[0]?.meetings[0]?.endMinute, 120);
  assert.equal(parsed.courses[0]?.notes, undefined);

  assert.equal(parsed.courses[1]?.code, "PHYS 201");
  assert.equal(parsed.courses[1]?.title, "Late Lab");
  assert.deepEqual(parsed.courses[1]?.meetings[0]?.days, [4, 6]);
  assert.equal(parsed.courses[1]?.meetings[0]?.startMinute, 22 * 60);
  assert.equal(parsed.courses[1]?.meetings[0]?.endMinute, 1440);
  assert.equal(parsed.courses[1]?.meetings[0]?.locationLabel, "TBA");
  assert.equal(parsed.courses[1]?.notes, "Bring lab coat");
});

test("parseScheduleIcs gracefully handles empty, invalid, and all-day events", () => {
  assert.equal(parseScheduleIcs("").courses.length, 0);
  assert.ok(parseScheduleIcs("").warnings.length > 0);
  assert.equal(parseScheduleIcs("not an ics file").courses.length, 0);

  const mixed = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "SUMMARY:Holiday",
    "DTSTART;VALUE=DATE:20260801",
    "DTEND;VALUE=DATE:20260802",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "SUMMARY:Missing End",
    "DTSTART:20260803T090000",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "SUMMARY:Valid Class",
    "DTSTART;TZID=Asia/Manila:20260803T090000",
    "DTEND;TZID=Asia/Manila:20260803T103000",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const result = parseScheduleIcs(mixed);
  assert.equal(result.totalEvents, 3);
  assert.equal(result.skippedCount, 2);
  assert.equal(result.courses.length, 1);
  assert.equal(result.warnings.length, 2);
});

test("preserves delimiter-containing SmartMap course identity", () => {
  const course = { ...BASE, code: "CS - LAB", title: "Intro - Computing" };
  const parsed = parseScheduleIcs(exportScheduleIcs([course], OPTIONS));
  assert.equal(parsed.courses[0]?.code, course.code);
  assert.equal(parsed.courses[0]?.title, course.title);
});

test("rejects unsupported and mixed time zones and skips recurrence exceptions", () => {
  const make = (start: string, end: string, extra = "") => [
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Intro", start, end, extra,
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  for (const input of [
    make("DTSTART;TZID=America/New_York:20260105T090000", "DTEND;TZID=America/New_York:20260105T100000"),
    make("DTSTART:20260105T090000Z", "DTEND:20260105T100000"),
    make("DTSTART:20260105T090000", "DTEND:20260105T100000", "EXDATE:20260112T090000"),
    make("DTSTART:20260105T090000", "DTEND:20260105T100000", "RDATE:20260112T090000"),
    make("DTSTART:20260105T090000", "DTEND:20260105T100000", "RECURRENCE-ID:20260112T090000"),
  ]) {
    const parsed = parseScheduleIcs(input);
    assert.equal(parsed.courses.length, 0);
    assert.equal(parsed.skippedCount, 1);
    assert.equal(parsed.warnings.length, 1);
  }
});

test("shifts UTC BYDAY entries into the Manila weekday", () => {
  const parsed = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Intro",
    "DTSTART:20260105T170000Z", "DTEND:20260105T180000Z",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.deepEqual(parsed.courses[0]?.meetings[0]?.days, [2, 4]);
  assert.equal(parsed.courses[0]?.meetings[0]?.startMinute, 60);
});

test("rejects non-weekly and alternating-week recurrence instead of flattening cadence", () => {
  const make = (rrule: string) => [
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Recurrence",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    `RRULE:${rrule}`, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");

  for (const rrule of [
    "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
    "FREQ=DAILY;BYDAY=MO",
    "FREQ=MONTHLY;BYDAY=MO",
    "FREQ=YEARLY;BYDAY=MO",
    "FREQ=WEEKLY;BYDAY=1MO",
    "FREQ=WEEKLY;BYDAY=MO;BYMONTH=1",
  ]) {
    const parsed = parseScheduleIcs(make(rrule));
    assert.equal(parsed.courses.length, 0);
    assert.equal(parsed.skippedCount, 1);
    assert.match(parsed.warnings[0] ?? "", /recurrence cadence .*unsupported/i);
  }

  const weekly = parseScheduleIcs(make("FREQ=WEEKLY;BYDAY=MO"));
  assert.equal(weekly.skippedCount, 0);
  assert.deepEqual(weekly.courses[0]?.meetings[0]?.days, [1]);
});

test("accepts valid weekly WKST with interval 1 and rejects invalid or alternating WKST", () => {
  const make = (rrule: string) => [
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - WKST",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    `RRULE:${rrule}`, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");

  const accepted = parseScheduleIcs(make("FREQ=WEEKLY;WKST=SU;BYDAY=MO,WE"));
  assert.equal(accepted.courses.length, 1);
  assert.equal(accepted.skippedCount, 0);
  assert.deepEqual(accepted.courses[0]?.meetings[0]?.days, [1, 3]);

  for (const rrule of [
    "FREQ=WEEKLY;WKST=XX;BYDAY=MO",
    "FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=MO",
  ]) {
    const parsed = parseScheduleIcs(make(rrule));
    assert.equal(parsed.courses.length, 0);
    assert.equal(parsed.skippedCount, 1);
    assert.match(parsed.warnings[0] ?? "", /recurrence cadence .*unsupported/i);
  }
});

test("handles weekly RRULE UNTIL without silently discarding its cutoff", () => {
  const make = (until: string) => [
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Weekly",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    `RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=${until}`,
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");

  const valid = parseScheduleIcs(make("20260228"));
  assert.equal(valid.courses.length, 1);
  assert.equal(valid.skippedCount, 0);
  assert.equal(valid.warnings.length, 0);
  assert.equal(valid.cutoffNotices.length, 1);
  assert.match(valid.cutoffNotices[0] ?? "", /UNTIL=20260228/);
  assert.match(valid.cutoffNotices[0] ?? "", /will not be retained/);

  for (const until of ["20251231", "20260104", "20260230", "not-a-date", "20260201T250000Z"]) {
    const parsed = parseScheduleIcs(make(until));
    assert.equal(parsed.courses.length, 0, until);
    assert.equal(parsed.skippedCount, 1, until);
    assert.match(parsed.warnings[0] ?? "", /UNTIL/);
  }

  const utc = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - UTC Weekly",
    "DTSTART:20260105T010000Z", "DTEND:20260105T020000Z",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260228T020000Z",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(utc.courses.length, 1);
  assert.equal(utc.cutoffNotices.length, 1);
  assert.match(utc.cutoffNotices[0] ?? "", /UNTIL=20260228T020000Z/);

  const localStartUtcUntil = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Manila Wall Clock",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260105T013000Z",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(localStartUtcUntil.courses.length, 1);
  assert.equal(localStartUtcUntil.skippedCount, 0);
});


test("rejects a duplicate empty RRULE UNTIL as malformed", () => {
  const result = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Duplicate empty cutoff",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260901;UNTIL=",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(result.courses.length, 0);
  assert.equal(result.skippedCount, 1);
  assert.match(result.warnings[0] ?? "", /UNTIL value is malformed/);
});

test("rejects an empty RRULE UNTIL as malformed", () => {
  const result = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "SUMMARY:CS - Empty cutoff",
    "DTSTART;TZID=Asia/Manila:20260105T090000",
    "DTEND;TZID=Asia/Manila:20260105T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(result.courses.length, 0);
  assert.equal(result.skippedCount, 1);
  assert.match(result.warnings[0] ?? "", /UNTIL value is malformed/);
});

test("keeps cutoff notices visible beyond the three-warning preview cap", () => {
  const result = parseScheduleIcs([
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20260801", "DTEND;VALUE=DATE:20260802", "END:VEVENT",
    "BEGIN:VEVENT", "SUMMARY:Missing End", "DTSTART:20260803T090000", "END:VEVENT",
    "BEGIN:VEVENT", "SUMMARY:Unsupported Zone", "DTSTART;TZID=America/New_York:20260803T090000", "DTEND;TZID=America/New_York:20260803T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260901", "END:VEVENT",
    "BEGIN:VEVENT", "SUMMARY:Valid Cutoff", "DTSTART;TZID=Asia/Manila:20260803T090000", "DTEND;TZID=Asia/Manila:20260803T100000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260901", "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(result.totalEvents, 4);
  assert.equal(result.warnings.length, 3);
  assert.equal(result.cutoffNotices.length, 1);
  assert.match(result.cutoffNotices[0] ?? "", /Valid Cutoff/);
  assert.match(result.cutoffNotices[0] ?? "", /will not be retained/);
});

test("a detached override also excludes the weekly master sharing its UID", () => {
  const result = parseScheduleIcs([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:lab", "SUMMARY:CS Lab",
    "DTSTART:20260105T090000", "DTEND:20260105T100000", "RRULE:FREQ=WEEKLY;BYDAY=MO",
    "END:VEVENT", "BEGIN:VEVENT", "UID:lab", "SUMMARY:Moved lab",
    "RECURRENCE-ID:20260112T090000", "DTSTART:20260113T090000", "DTEND:20260113T100000",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  assert.equal(result.skippedCount, 2);
  assert.deepEqual(result.courses, []);
});
