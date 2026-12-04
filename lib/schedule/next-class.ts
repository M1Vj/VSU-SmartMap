import {
  DAY_LABELS,
  formatMinuteOfDay,
  getManilaWeekPosition,
  isMeetingTba,
  type NextClassOccurrence,
} from "./time";
import type { ScheduleCourse } from "./types";

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function getUpcomingClassOccurrence(
  courses: readonly ScheduleCourse[],
  now: Date,
): NextClassOccurrence | undefined {
  const current = getManilaWeekPosition(now);
  const candidates: Array<NextClassOccurrence & { isTba: boolean }> = [];

  for (const course of courses) {
    for (const meeting of course.meetings) {
      const tba = isMeetingTba(meeting);
      for (const weekday of meeting.days) {
        const baseOffset = (weekday - current.weekday + 7) % 7;
        const isActive =
          baseOffset === 0 &&
          meeting.startMinute <= current.minuteOfDay &&
          current.minuteOfDay < meeting.endMinute;
        let dayOffset = baseOffset;
        if (
          dayOffset === 0 &&
          !isActive &&
          meeting.startMinute <= current.minuteOfDay
        ) {
          dayOffset = 7;
        }
        candidates.push({
          course,
          meeting,
          dayOffset,
          weekday,
          startMinute: meeting.startMinute,
          endMinute: meeting.endMinute,
          isActive,
          isTba: tba,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.dayOffset !== b.dayOffset) return a.dayOffset - b.dayOffset;
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    if (a.isTba !== b.isTba) return a.isTba ? 1 : -1;
    const courseOrder = compareText(a.course.code, b.course.code);
    if (courseOrder !== 0) return courseOrder;
    const courseIdOrder = compareText(a.course.id, b.course.id);
    if (courseIdOrder !== 0) return courseIdOrder;
    const meetingIdOrder = compareText(a.meeting.id, b.meeting.id);
    if (meetingIdOrder !== 0) return meetingIdOrder;
    if (a.weekday !== b.weekday) return a.weekday - b.weekday;
    return a.endMinute - b.endMinute;
  });

  const best = candidates[0];
  if (!best) return undefined;
  return {
    course: best.course,
    meeting: best.meeting,
    dayOffset: best.dayOffset,
    weekday: best.weekday,
    startMinute: best.startMinute,
    endMinute: best.endMinute,
    isActive: best.isActive,
  };
}

export type NextClassUrgency =
  | "active"
  | "leave-now"
  | "soon"
  | "today"
  | "later";

export interface NextClassDisplay {
  occurrence: NextClassOccurrence;
  eyebrow: "Current class" | "Leave now" | "Next class";
  countdownText: string;
  dayLabel: string;
  timeRangeText: string;
  locationText: string;
  isTba: boolean;
  minutesDelta: number;
  urgency: NextClassUrgency;
}

export function formatRemainingDuration(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) return `${safe} min left`;
  const hours = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hours} hr left` : `${hours} hr ${rem} min left`;
}

export function computeNextClassDisplay(
  courses: readonly ScheduleCourse[],
  now: Date,
): NextClassDisplay | null {
  const occurrence = getUpcomingClassOccurrence(courses, now);
  if (!occurrence) return null;

  const current = getManilaWeekPosition(now);
  const isTba = isMeetingTba(occurrence.meeting);
  const dayLabel =
    occurrence.dayOffset === 0
      ? "Today"
      : occurrence.dayOffset === 1
        ? "Tomorrow"
        : DAY_LABELS[occurrence.weekday];
  const timeRangeText = `${formatMinuteOfDay(occurrence.startMinute)}–${formatMinuteOfDay(occurrence.endMinute)}`;
  const locationText = isTba
    ? "Room TBA"
    : occurrence.meeting.locationLabel?.trim() || "Campus facility";

  if (occurrence.isActive) {
    const minutesRemaining = Math.max(1, occurrence.endMinute - current.minuteOfDay);
    return {
      occurrence,
      eyebrow: "Current class",
      countdownText: `In class · ${formatRemainingDuration(minutesRemaining)}`,
      dayLabel,
      timeRangeText,
      locationText,
      isTba,
      minutesDelta: minutesRemaining,
      urgency: "active",
    };
  }

  if (occurrence.dayOffset === 0) {
    const minutesUntil = Math.max(1, occurrence.startMinute - current.minuteOfDay);
    if (minutesUntil <= 15) {
      return {
        occurrence,
        eyebrow: "Leave now",
        countdownText: `Starts in ${minutesUntil} min`,
        dayLabel,
        timeRangeText,
        locationText,
        isTba,
        minutesDelta: minutesUntil,
        urgency: "leave-now",
      };
    }
    if (minutesUntil < 60) {
      return {
        occurrence,
        eyebrow: "Next class",
        countdownText: `Starts in ${minutesUntil} min`,
        dayLabel,
        timeRangeText,
        locationText,
        isTba,
        minutesDelta: minutesUntil,
        urgency: "soon",
      };
    }
    return {
      occurrence,
      eyebrow: "Next class",
      countdownText: `Starts at ${formatMinuteOfDay(occurrence.startMinute)}`,
      dayLabel,
      timeRangeText,
      locationText,
      isTba,
      minutesDelta: minutesUntil,
      urgency: "today",
    };
  }

  const minutesUntil =
    occurrence.dayOffset * 1440 + occurrence.startMinute - current.minuteOfDay;
  return {
    occurrence,
    eyebrow: "Next class",
    countdownText: `Starts at ${formatMinuteOfDay(occurrence.startMinute)}`,
    dayLabel,
    timeRangeText,
    locationText,
    isTba,
    minutesDelta: Math.max(1, minutesUntil),
    urgency: "later",
  };
}
