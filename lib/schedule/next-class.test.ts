import assert from "node:assert/strict";
import test from "node:test";
import {
  computeNextClassDisplay,
  formatRemainingDuration,
  getUpcomingClassOccurrence,
} from "./next-class";
import type { ScheduleCourse, ScheduleMeeting } from "./types";

function makeCourse(
  id: string,
  code: string,
  meetings: ScheduleMeeting[],
): ScheduleCourse {
  return {
    id,
    code,
    title: `${code} Title`,
    color: "blue",
    meetings,
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
  };
}

// 2026-07-28T00:30:00.000Z = Tuesday (weekday 2) 08:30 AM Asia/Manila (minute 510)
const TUE_0830_MANILA = new Date("2026-07-28T00:30:00.000Z");

test("returns null when schedule has no courses", () => {
  assert.equal(computeNextClassDisplay([], TUE_0830_MANILA), null);
});

test("formats active class with remaining minutes countdown", () => {
  const active = makeCourse("c1", "CS101", [
    { id: "m1", days: [2], startMinute: 480, endMinute: 532, locationLabel: "CS Building · Rm 101" },
  ]);
  const display = computeNextClassDisplay([active], TUE_0830_MANILA);
  assert(display);
  assert.equal(display.eyebrow, "Current class");
  assert.equal(display.urgency, "active");
  assert.equal(display.countdownText, "In class · 22 min left");
  assert.equal(display.locationText, "CS Building · Rm 101");
  assert.equal(display.isTba, false);
});

test("shows Leave now cue when class starts within 15 minutes", () => {
  const soon = makeCourse("c1", "CS102", [
    { id: "m1", days: [2], startMinute: 524, endMinute: 600, locationLabel: "Main Hall" },
  ]);
  const display = computeNextClassDisplay([soon], TUE_0830_MANILA);
  assert(display);
  assert.equal(display.eyebrow, "Leave now");
  assert.equal(display.urgency, "leave-now");
  assert.equal(display.countdownText, "Starts in 14 min");
});

test("shows Starts at time when class is more than an hour away", () => {
  const afternoon = makeCourse("c1", "MATH101", [
    { id: "m1", days: [2], startMinute: 13 * 60, endMinute: 14 * 60, locationLabel: "Math Bldg" },
  ]);
  const display = computeNextClassDisplay([afternoon], TUE_0830_MANILA);
  assert(display);
  assert.equal(display.eyebrow, "Next class");
  assert.equal(display.urgency, "today");
  assert.equal(display.countdownText, "Starts at 1:00 PM");
  assert.equal(display.dayLabel, "Today");
});

test("handles TBA-location timed classes gracefully instead of returning empty", () => {
  const tbaCourse = makeCourse("c-tba", "PE101", [
    { id: "m-tba", days: [2], startMinute: 540, endMinute: 600, locationLabel: "TBA" },
  ]);
  const occurrence = getUpcomingClassOccurrence([tbaCourse], TUE_0830_MANILA);
  assert.equal(occurrence?.course.code, "PE101");

  const display = computeNextClassDisplay([tbaCourse], TUE_0830_MANILA);
  assert(display);
  assert.equal(display.isTba, true);
  assert.equal(display.locationText, "Room TBA");
  assert.equal(display.countdownText, "Starts in 30 min");
});

test("formats multi-hour remaining durations cleanly", () => {
  assert.equal(formatRemainingDuration(22), "22 min left");
  assert.equal(formatRemainingDuration(60), "1 hr left");
  assert.equal(formatRemainingDuration(75), "1 hr 15 min left");
});
