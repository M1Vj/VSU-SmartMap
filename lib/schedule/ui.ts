import { MAX_SCHEDULE_BACKUP_BYTES } from "./backup";
import {
  buildFacilitySearchOptions,
  type FacilitySearchOption,
} from "@/lib/map/facility-search-model";
import type { RoomSearchSource } from "@/lib/map/search-suggestions";
import type { Facility } from "@/lib/types/facility";
import { formatMinuteOfDay, isMeetingTba } from "./time";
import type {
  IsoWeekday,
  ScheduleColor,
  ScheduleCourse,
  ScheduleMeeting,
} from "./types";
import type { ScheduleValidationIssue } from "./validation";

export interface ScheduleColorStyle {
  label: string;
  dot: string;
  accentBorder: string;
  cardTint: string;
  block: string;
  badge: string;
}

export const COURSE_COLOR_STYLES: Readonly<
  Record<ScheduleColor, ScheduleColorStyle>
> = {
  blue: {
    label: "Blue",
    dot: "bg-blue-500",
    accentBorder: "border-l-blue-500",
    cardTint: "bg-blue-500/[0.04] dark:bg-blue-500/10",
    block:
      "border-blue-500/40 border-l-blue-600 bg-blue-100/90 text-blue-950 hover:bg-blue-200/90 dark:border-blue-400/40 dark:border-l-blue-400 dark:bg-blue-950/80 dark:text-blue-50 dark:hover:bg-blue-900/80",
    badge: "bg-blue-500/15 text-blue-800 dark:text-blue-200",
  },
  green: {
    label: "Green",
    dot: "bg-emerald-500",
    accentBorder: "border-l-emerald-500",
    cardTint: "bg-emerald-500/[0.04] dark:bg-emerald-500/10",
    block:
      "border-emerald-500/40 border-l-emerald-600 bg-emerald-100/90 text-emerald-950 hover:bg-emerald-200/90 dark:border-emerald-400/40 dark:border-l-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-50 dark:hover:bg-emerald-900/80",
    badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  },
  violet: {
    label: "Violet",
    dot: "bg-violet-500",
    accentBorder: "border-l-violet-500",
    cardTint: "bg-violet-500/[0.04] dark:bg-violet-500/10",
    block:
      "border-violet-500/40 border-l-violet-600 bg-violet-100/90 text-violet-950 hover:bg-violet-200/90 dark:border-violet-400/40 dark:border-l-violet-400 dark:bg-violet-950/80 dark:text-violet-50 dark:hover:bg-violet-900/80",
    badge: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
  },
  amber: {
    label: "Amber",
    dot: "bg-amber-500",
    accentBorder: "border-l-amber-500",
    cardTint: "bg-amber-500/[0.05] dark:bg-amber-500/10",
    block:
      "border-amber-500/40 border-l-amber-600 bg-amber-100/90 text-amber-950 hover:bg-amber-200/90 dark:border-amber-400/40 dark:border-l-amber-400 dark:bg-amber-950/80 dark:text-amber-50 dark:hover:bg-amber-900/80",
    badge: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
  rose: {
    label: "Rose",
    dot: "bg-rose-500",
    accentBorder: "border-l-rose-500",
    cardTint: "bg-rose-500/[0.04] dark:bg-rose-500/10",
    block:
      "border-rose-500/40 border-l-rose-600 bg-rose-100/90 text-rose-950 hover:bg-rose-200/90 dark:border-rose-400/40 dark:border-l-rose-400 dark:bg-rose-950/80 dark:text-rose-50 dark:hover:bg-rose-900/80",
    badge: "bg-rose-500/15 text-rose-800 dark:text-rose-200",
  },
  cyan: {
    label: "Cyan",
    dot: "bg-cyan-500",
    accentBorder: "border-l-cyan-500",
    cardTint: "bg-cyan-500/[0.04] dark:bg-cyan-500/10",
    block:
      "border-cyan-500/40 border-l-cyan-600 bg-cyan-100/90 text-cyan-950 hover:bg-cyan-200/90 dark:border-cyan-400/40 dark:border-l-cyan-400 dark:bg-cyan-950/80 dark:text-cyan-50 dark:hover:bg-cyan-900/80",
    badge: "bg-cyan-500/15 text-cyan-800 dark:text-cyan-200",
  },
  slate: {
    label: "Slate",
    dot: "bg-slate-500",
    accentBorder: "border-l-slate-500",
    cardTint: "bg-slate-500/[0.04] dark:bg-slate-500/10",
    block:
      "border-slate-500/40 border-l-slate-600 bg-slate-100/90 text-slate-950 hover:bg-slate-200/90 dark:border-slate-400/40 dark:border-l-slate-400 dark:bg-slate-800/85 dark:text-slate-50 dark:hover:bg-slate-700/85",
    badge: "bg-slate-500/15 text-slate-800 dark:text-slate-200",
  },
};

export function extractSavedFacilityName(locationLabel?: string): string {
  if (!locationLabel) return "";
  return locationLabel.split(" · ")[0]?.trim() ?? "";
}

export function buildScheduleFacilitySearchOptions(input: {
  facilities: readonly Facility[];
  rooms: readonly RoomSearchSource[];
  query: string;
}): FacilitySearchOption[] {
  return buildFacilitySearchOptions(input);
}

export function applyFacilitySearchSelection<T extends {
  facilityId: string;
  facilityDetail: string;
}>(meeting: T, facilityId: string): T {
  return { ...meeting, facilityId };
}

export function buildFacilityDisplayQueries(
  meetings: readonly { facilityId: string }[],
  facilities: readonly Facility[],
): string[] {
  const namesById = new Map(
    facilities.map((facility) => [facility.id, facility.name]),
  );
  return meetings.map((meeting) => namesById.get(meeting.facilityId) ?? "");
}

function normalizeFacilityQuery(value: string): string {
  return value.trim().toLowerCase();
}

export function shouldClearFacilitySelection(
  query: string,
  selectedFacilityId: string,
  selectedFacilityName: string | undefined,
): boolean {
  if (!selectedFacilityId) return false;
  if (!selectedFacilityName) return true;
  return normalizeFacilityQuery(query) !==
    normalizeFacilityQuery(selectedFacilityName);
}

export function firstFacilityErrorIndex(
  meetingErrors: unknown,
): number {
  if (!Array.isArray(meetingErrors)) return -1;
  return meetingErrors.findIndex(
    (error) =>
      typeof error === "object" &&
      error !== null &&
      "facilityId" in error &&
      Boolean(error.facilityId),
  );
}

export function getActiveFacilityQuery(
  queries: readonly string[],
  meetingIndex: number,
): string {
  return queries[meetingIndex] ?? "";
}

export function timeValueToMinute(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new RangeError("Choose a valid time.");
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minuteToTimeValue(minute: number): string {
  if (!Number.isInteger(minute) || minute < 0 || minute > 1440) {
    throw new RangeError("Choose a valid time.");
  }
  if (minute === 1440) return "00:00";
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function endTimeValueToMinute(value: string, startMinute: number): number {
  const endMinute = timeValueToMinute(value);
  return endMinute === 0 && startMinute > 0 ? 1440 : endMinute;
}

export function assertScheduleFileSize(size: number): void {
  if (!Number.isFinite(size) || size < 0 || size > MAX_SCHEDULE_BACKUP_BYTES) {
    throw new RangeError("The schedule backup is too large.");
  }
}

export interface MeetingGridBlock {
  course: ScheduleCourse;
  meeting: ScheduleMeeting;
  column: number;
  columnCount: number;
}

// Keep lane allocation and rendered geometry in lockstep. The grid component
// uses these values when clamping very short meetings for legibility.
export const WEEK_GRID_HEIGHT_PX = 1200;
export const WEEK_GRID_MIN_BLOCK_HEIGHT_PX = 44;

export const MAX_WEEK_GRID_OCCURRENCES = 224;
const ISO_WEEKDAYS: IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

export type WeekGridModel =
  | { kind: "fallback"; occurrenceCount: number }
  | {
      kind: "grid";
      occurrenceCount: number;
      days: Array<{
        day: IsoWeekday;
        conflictMeetingIds: Set<string>;
        blocks: MeetingGridBlock[];
      }>;
    };

export function buildWeekGridModel(
  courses: readonly ScheduleCourse[],
  helpers: {
    analyzeDay?: typeof analyzeDayConflicts;
    layoutDay?: typeof assignMeetingColumns;
  } = {},
): WeekGridModel {
  let occurrenceCount = 0;
  for (const course of courses) {
    for (const meeting of course.meetings) {
      occurrenceCount += meeting.days.length;
    }
  }
  if (occurrenceCount > MAX_WEEK_GRID_OCCURRENCES) {
    return { kind: "fallback", occurrenceCount };
  }
  const analyzeDay = helpers.analyzeDay ?? analyzeDayConflicts;
  const layoutDay = helpers.layoutDay ?? assignMeetingColumns;
  return {
    kind: "grid",
    occurrenceCount,
    days: ISO_WEEKDAYS.map((day) => ({
      day,
      conflictMeetingIds: analyzeDay(courses, day).conflictMeetingIds,
      blocks: layoutDay(courses, day),
    })),
  };
}

export function getMeetingGridPosition(
  startMinute: number,
  endMinute: number,
): {
  topPercent: number;
  heightPercent: number;
  anchor: "top" | "bottom";
  bottomPercent?: number;
} {
  if (
    !Number.isInteger(startMinute) ||
    !Number.isInteger(endMinute) ||
    startMinute < 0 ||
    endMinute > 1440 ||
    startMinute >= endMinute
  ) {
    throw new RangeError("Choose a valid meeting time.");
  }
  return {
    topPercent: (startMinute / 1440) * 100,
    heightPercent: ((endMinute - startMinute) / 1440) * 100,
    anchor: endMinute === 1440 ? "bottom" : "top",
    ...(endMinute === 1440 ? { bottomPercent: 0 } : {}),
  };
}

export function getSafeWeekGridBlockRect(
  startMinute: number,
  endMinute: number,
  gridHeightPx = WEEK_GRID_HEIGHT_PX,
  minBlockHeightPx = WEEK_GRID_MIN_BLOCK_HEIGHT_PX,
): {
  topPercent: number;
  heightPercent: number;
} {
  const position = getMeetingGridPosition(startMinute, endMinute);
  const minHeightPercent =
    gridHeightPx > 0
      ? Math.min(100, Math.max(0, (minBlockHeightPx / gridHeightPx) * 100))
      : 0;
  const heightPercent = Math.min(
    100,
    Math.max(position.heightPercent, minHeightPercent),
  );
  const topPercent = Math.max(0, Math.min(position.topPercent, 100 - heightPercent));
  return { topPercent, heightPercent };
}

export interface ScheduleConflictNotice {
  key: string;
  label: string;
}

export interface DayConflictAnalysis {
  conflictMeetingIds: Set<string>;
  totalPairCount: number;
  notices: ScheduleConflictNotice[];
  remainingPairCount: number;
}

const CONFLICT_NOTICE_LIMIT = 100;

export function analyzeDayConflicts(
  courses: readonly ScheduleCourse[],
  day: IsoWeekday,
): DayConflictAnalysis {
  const entries = courses.flatMap((course) =>
    course.meetings
      .filter((meeting) => meeting.days.includes(day))
      .map((meeting) => ({ course, meeting })),
  ).sort(
    (a, b) =>
      a.meeting.startMinute - b.meeting.startMinute ||
      a.meeting.endMinute - b.meeting.endMinute ||
      a.course.id.localeCompare(b.course.id) ||
      a.meeting.id.localeCompare(b.meeting.id),
  );
  const active: typeof entries = [];
  const conflictMeetingIds = new Set<string>();
  const conflictedEntries = new Set<(typeof entries)[number]>();
  const notices: ScheduleConflictNotice[] = [];
  let totalPairCount = 0;
  for (const entry of entries) {
    let write = 0;
    for (const candidate of active) {
      if (candidate.meeting.endMinute > entry.meeting.startMinute) {
        active[write++] = candidate;
        if (
          candidate === entry ||
          (candidate.course.id === entry.course.id &&
            candidate.meeting.id === entry.meeting.id)
        ) {
          continue;
        }
        totalPairCount += 1;
        if (!conflictedEntries.has(candidate)) {
          conflictedEntries.add(candidate);
          conflictMeetingIds.add(
            `${candidate.course.id}:${candidate.meeting.id}`,
          );
        }
        if (!conflictedEntries.has(entry)) {
          conflictedEntries.add(entry);
          conflictMeetingIds.add(`${entry.course.id}:${entry.meeting.id}`);
        }
        if (notices.length < CONFLICT_NOTICE_LIMIT) {
          const start = Math.max(
            candidate.meeting.startMinute,
            entry.meeting.startMinute,
          );
          const end = Math.min(
            candidate.meeting.endMinute,
            entry.meeting.endMinute,
          );
          const isSameCourse = candidate.course.id === entry.course.id;
          notices.push({
            key: `${candidate.course.id}:${candidate.meeting.id}:${entry.course.id}:${entry.meeting.id}`,
            label: isSameCourse
              ? `${candidate.course.code} has overlapping meetings, ${formatMinuteOfDay(start)}–${formatMinuteOfDay(end)}.`
              : `${candidate.course.code} conflicts with ${entry.course.code}, ${formatMinuteOfDay(start)}–${formatMinuteOfDay(end)}.`,
          });
        }
      }
    }
    active.length = write;
    active.push(entry);
  }
  return {
    conflictMeetingIds,
    totalPairCount,
    notices,
    remainingPairCount: Math.max(0, totalPairCount - notices.length),
  };
}

export function selectedDayConflictNotices(
  courses: readonly ScheduleCourse[],
  day: IsoWeekday,
): ScheduleConflictNotice[] {
  return analyzeDayConflicts(courses, day).notices;
}

export function getConflictDays(
  courses: readonly ScheduleCourse[],
): Set<IsoWeekday> {
  const days = new Set<IsoWeekday>();
  for (const day of ISO_WEEKDAYS) {
    if (analyzeDayConflicts(courses, day).totalPairCount > 0) {
      days.add(day);
    }
  }
  return days;
}

export interface DraftMeetingTiming {
  days: readonly IsoWeekday[];
  start: string;
  end: string;
}

export interface DraftConflictPreview {
  key: string;
  label: string;
}

export function findDraftCourseConflicts(
  draft: {
    courseId?: string;
    meetings: readonly DraftMeetingTiming[];
  },
  existingCourses: readonly ScheduleCourse[],
): DraftConflictPreview[] {
  const parsedMeetings: Array<{
    index: number;
    days: readonly IsoWeekday[];
    startMinute: number;
    endMinute: number;
  }> = [];

  for (let index = 0; index < draft.meetings.length; index += 1) {
    const meeting = draft.meetings[index];
    if (!meeting || meeting.days.length === 0 || !meeting.start || !meeting.end) {
      continue;
    }
    try {
      const startMinute = timeValueToMinute(meeting.start);
      const endMinute = endTimeValueToMinute(meeting.end, startMinute);
      if (startMinute >= endMinute) continue;
      parsedMeetings.push({ index, days: meeting.days, startMinute, endMinute });
    } catch {
      continue;
    }
  }

  const previews: DraftConflictPreview[] = [];
  const seen = new Set<string>();
  const dayShort = (day: IsoWeekday) =>
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][day - 1]!;

  // Intra-course overlaps within draft
  for (let i = 0; i < parsedMeetings.length; i += 1) {
    const a = parsedMeetings[i]!;
    for (let j = i + 1; j < parsedMeetings.length; j += 1) {
      const b = parsedMeetings[j]!;
      const sharedDays = a.days.filter((day) => b.days.includes(day));
      if (
        sharedDays.length > 0 &&
        a.startMinute < b.endMinute &&
        b.startMinute < a.endMinute
      ) {
        const start = Math.max(a.startMinute, b.startMinute);
        const end = Math.min(a.endMinute, b.endMinute);
        const key = `self:${a.index}:${b.index}`;
        if (!seen.has(key)) {
          seen.add(key);
          previews.push({
            key,
            label: `Meeting ${a.index + 1} overlaps with Meeting ${b.index + 1} (${sharedDays.map(dayShort).join(", ")}, ${formatMinuteOfDay(start)}–${formatMinuteOfDay(end)}).`,
          });
        }
      }
    }
  }

  // Overlaps with other courses
  for (const existing of existingCourses) {
    if (draft.courseId && existing.id === draft.courseId) continue;
    for (const draftMeeting of parsedMeetings) {
      for (const existingMeeting of existing.meetings) {
        const sharedDays = draftMeeting.days.filter((day) =>
          existingMeeting.days.includes(day),
        );
        if (
          sharedDays.length > 0 &&
          draftMeeting.startMinute < existingMeeting.endMinute &&
          existingMeeting.startMinute < draftMeeting.endMinute
        ) {
          const start = Math.max(
            draftMeeting.startMinute,
            existingMeeting.startMinute,
          );
          const end = Math.min(
            draftMeeting.endMinute,
            existingMeeting.endMinute,
          );
          const key = `${draftMeeting.index}:${existing.id}:${existingMeeting.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            previews.push({
              key,
              label: `Meeting ${draftMeeting.index + 1} overlaps with ${existing.code} (${sharedDays.map(dayShort).join(", ")}, ${formatMinuteOfDay(start)}–${formatMinuteOfDay(end)}).`,
            });
          }
        }
      }
    }
  }

  return previews;
}

export function getDayAgendaData(
  courses: readonly ScheduleCourse[],
  day: IsoWeekday,
) {
  const entries = courses.flatMap((course) =>
    course.meetings
      .filter((meeting) => meeting.days.includes(day))
      .map((meeting) => ({ course, meeting })),
  ).sort(
    (a, b) =>
      a.meeting.startMinute - b.meeting.startMinute ||
      a.course.code.localeCompare(b.course.code),
  );
  return {
    entries,
    tbaCount: entries.filter(({ meeting }) => isMeetingTba(meeting)).length,
  };
}

export function reconcileKnownFacilityIds(
  cachedIds: readonly string[],
  liveIds: readonly string[] | undefined,
): Set<string> {
  return new Set(liveIds ?? cachedIds);
}

export function getFacilityOptionsStatus({
  source,
  loading,
  error,
  facilityCount,
}: {
  source: "cache" | "remote" | "empty";
  loading: boolean;
  error: string | null;
  facilityCount: number;
}): { message: string; tone: "muted" | "warning" } | null {
  if (source === "cache" && facilityCount > 0) {
    if (loading && !error) {
      return {
        message: "Showing saved campus facilities while refreshing…",
        tone: "muted",
      };
    }
    return {
      message: "Showing saved campus facilities while offline.",
      tone: "warning",
    };
  }
  if (error) {
    return {
      message: "Facility search is unavailable. Try again online or choose Other location.",
      tone: "warning",
    };
  }
  if (loading) {
    return { message: "Loading campus facilities…", tone: "muted" };
  }
  return null;
}

export type RestoreDialogState = "closed" | "transfer" | "confirm";
export type RestoreDialogEvent = "restore-ready" | "cancel" | "confirmed";
export function transitionRestoreDialogs(
  state: RestoreDialogState,
  event: RestoreDialogEvent,
): RestoreDialogState {
  if (state === "transfer" && event === "restore-ready") return "confirm";
  if (state === "confirm" && event === "cancel") return "transfer";
  if (state === "confirm" && event === "confirmed") return "closed";
  return state;
}

export function mapScheduleIssuesToFormErrors(
  issues: readonly ScheduleValidationIssue[],
  locationModes: readonly string[] = [],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of issues) {
    if (issue.field.endsWith(".time")) {
      const prefix = issue.field.slice(0, -".time".length);
      result[`${prefix}.start`] ??= issue.message;
      result[`${prefix}.end`] ??= issue.message;
    } else {
      const locationMatch = /^meetings\.(\d+)\.locationLabel$/.exec(issue.field);
      const field =
        locationMatch &&
        locationModes[Number(locationMatch[1])] === "facility"
          ? `meetings.${locationMatch[1]}.facilityDetail`
          : issue.field;
      result[field] ??= issue.message;
    }
  }
  return result;
}

export function buildFacilityLocationLabel(
  facilityName: string,
  detail: string,
): { label: string; error?: string } {
  const trimmedDetail = detail.trim();
  const label = trimmedDetail
    ? `${facilityName} · ${trimmedDetail}`
    : facilityName;
  return label.length <= 160
    ? { label }
    : { label, error: "Facility and room details must use 160 characters or fewer." };
}

export function facilitySelectionError(
  mode: string,
  facilityId: string,
  knownFacilityIds: readonly string[],
  preservedFacilityIds: readonly string[] = [],
): string | undefined {
  if (mode !== "facility") return undefined;
  if (!facilityId) return "Choose a valid campus facility.";
  if (knownFacilityIds.includes(facilityId)) return undefined;
  if (knownFacilityIds.length === 0 && preservedFacilityIds.includes(facilityId)) {
    return undefined;
  }
  return "Choose a valid campus facility.";
}

export function assignMeetingColumns(
  courses: readonly ScheduleCourse[],
  day: IsoWeekday,
): MeetingGridBlock[] {
  const visualRectMinutes = (meeting: ScheduleMeeting) => {
    const minimumMinutes =
      (WEEK_GRID_MIN_BLOCK_HEIGHT_PX / WEEK_GRID_HEIGHT_PX) * 1440;
    const height = Math.min(1440, Math.max(meeting.endMinute - meeting.startMinute, minimumMinutes));
    const start = Math.min(meeting.startMinute, 1440 - height);
    return { start, end: start + height };
  };
  const entries = courses
    .flatMap((course) =>
      course.meetings
        .filter((meeting) => meeting.days.includes(day))
        .map((meeting) => ({ course, meeting })),
    )
    .sort(
      (a, b) =>
        a.meeting.startMinute - b.meeting.startMinute ||
        a.meeting.endMinute - b.meeting.endMinute ||
        a.course.code.localeCompare(b.course.code) ||
        a.course.id.localeCompare(b.course.id) ||
        a.meeting.id.localeCompare(b.meeting.id),
    );

  const result: MeetingGridBlock[] = [];
  let group: Array<Omit<MeetingGridBlock, "columnCount">> = [];
  let groupEnd = -1;
  const flush = () => {
    if (group.length === 0) return;
    const count = Math.max(...group.map((item) => item.column)) + 1;
    result.push(...group.map((item) => ({ ...item, columnCount: count })));
    group = [];
  };

  for (const entry of entries) {
    const entryRect = visualRectMinutes(entry.meeting);
    if (entryRect.start >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    const used = new Set(
      group
        .filter((item) => visualRectMinutes(item.meeting).end > entryRect.start)
        .map((item) => item.column),
    );
    let column = 0;
    while (used.has(column)) column += 1;
    group.push({ ...entry, column });
    groupEnd = Math.max(groupEnd, entryRect.end);
  }
  flush();
  return result;
}
