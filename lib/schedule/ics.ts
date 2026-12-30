import { MAX_SCHEDULE_BACKUP_BYTES } from "./backup";
import {
  MAX_SCHEDULE_COURSES,
  type IsoWeekday,
  type ScheduleColor,
  type ScheduleCourse,
} from "./types";
import { getManilaWeekPosition, isMeetingTba } from "./time";
import {
  normalizeScheduleCourse,
  parseStoredScheduleCourse,
  SCHEDULE_LIMITS,
} from "./validation";

export interface ScheduleIcsOptions {
  termStart: string;
  termEnd: string;
  generatedAt: Date;
}

export interface ScheduleIcsEventPreview {
  eventCount: number;
  error?: string;
}

export interface ScheduleIcsImportResult {
  courses: ScheduleCourse[];
  warnings: string[];
  cutoffNotices: string[];
  skippedCount: number;
  totalEvents: number;
}

const ICS_CODE_PROPERTY = "X-VSU-SMARTMAP-CODE";
const ICS_TITLE_PROPERTY = "X-VSU-SMARTMAP-TITLE";

const DAY_CODES: Readonly<Record<IsoWeekday, string>> = {
  1: "MO",
  2: "TU",
  3: "WE",
  4: "TH",
  5: "FR",
  6: "SA",
  7: "SU",
};

const CODE_TO_DAY: Readonly<Record<string, IsoWeekday>> = {
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
  SU: 7,
};

const IMPORT_COLOR_CYCLE: readonly ScheduleColor[] = [
  "blue",
  "green",
  "violet",
  "amber",
  "rose",
  "cyan",
  "slate",
];

export const DEFAULT_ICS_TERM_DAYS = 120;

export function defaultScheduleTermEnd(
  termStart: string,
  days = DEFAULT_ICS_TERM_DAYS,
): string {
  const start = parseDate(termStart);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + days);
  return end.toISOString().slice(0, 10);
}

function parseDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError("Use a valid term date.");
  const [year, month, day] = value.split("-").map(Number);
  if (year! < 1970 || year! > 9998) {
    throw new RangeError("Use a supported term year.");
  }
  const date = new Date(Date.UTC(year!, month! - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month! - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError("Use a valid term date.");
  }
  return date;
}

function compactDate(date: Date): string {
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

function utcTimestamp(date: Date): string {
  if (!Number.isFinite(date.getTime())) throw new RangeError("Use a valid generated date.");
  const year = date.getUTCFullYear();
  if (year < 1970 || year > 9999) {
    throw new RangeError("Use a generated date with a four-digit UTC year.");
  }
  return `${date.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;
}

function localTime(minute: number): string {
  const normalized = minute % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}${String(minutes).padStart(2, "0")}00`;
}

function escapeText(value: string): string {
  let sanitized = "";
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    const isForbiddenControl =
      (codePoint < 0x20 &&
        codePoint !== 0x09 &&
        codePoint !== 0x0a &&
        codePoint !== 0x0d) ||
      codePoint === 0x7f;
    const isLoneSurrogate = codePoint >= 0xd800 && codePoint <= 0xdfff;
    sanitized += isForbiddenControl || isLoneSurrogate ? "\uFFFD" : character;
  }
  return sanitized
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\r", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function foldLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let limit = 75;
  for (const character of line) {
    const next = current + character;
    if (new TextEncoder().encode(next).byteLength > limit) {
      result.push(current);
      current = ` ${character}`;
      limit = 75;
    } else {
      current = next;
    }
  }
  result.push(current);
  return result;
}

function firstMatchingDate(start: Date, days: readonly IsoWeekday[]): Date {
  const startIsoDay = ((start.getUTCDay() + 6) % 7) + 1;
  const offset = Math.min(...days.map((day) => (day - startIsoDay + 7) % 7));
  const result = new Date(start);
  result.setUTCDate(result.getUTCDate() + offset);
  return result;
}

export function exportScheduleIcs(
  courses: readonly ScheduleCourse[],
  options: ScheduleIcsOptions,
): string {
  const start = parseDate(options.termStart);
  const end = parseDate(options.termEnd);
  const durationDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (durationDays < 0 || durationDays > 370) {
    throw new RangeError("The term must span no more than 370 days.");
  }
  const dtstamp = utcTimestamp(options.generatedAt);
  const until = `${compactDate(end)}T155959Z`;
  const validated = courses.map((course) => parseStoredScheduleCourse(course));

  const events = validated
    .flatMap((course) =>
      course.meetings
        .filter((meeting) => !isMeetingTba(meeting))
        .map((meeting) => ({ course, meeting })),
    )
    .sort(
      (a, b) =>
        (a.course.code < b.course.code ? -1 : a.course.code > b.course.code ? 1 : 0) ||
        (a.course.title < b.course.title ? -1 : a.course.title > b.course.title ? 1 : 0) ||
        a.course.id.localeCompare(b.course.id) ||
        a.meeting.id.localeCompare(b.meeting.id),
    );

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VSU SmartMap//Student Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-TIMEZONE:Asia/Manila",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Manila",
    "X-LIC-LOCATION:Asia/Manila",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:PST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];

  for (const { course, meeting } of events) {
    const first = firstMatchingDate(start, meeting.days);
    if (first > end) continue;
    const meetingEndDate = new Date(first);
    if (meeting.endMinute === 1440) {
      meetingEndDate.setUTCDate(meetingEndDate.getUTCDate() + 1);
    }
    const description = [
      course.instructor ? `Instructor: ${course.instructor}` : "",
      course.notes ? `Notes: ${course.notes}` : "",
    ].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${course.id}-${meeting.id}@vsu-smartmap`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;TZID=Asia/Manila:${compactDate(first)}T${localTime(meeting.startMinute)}`,
      `DTEND;TZID=Asia/Manila:${compactDate(meetingEndDate)}T${localTime(meeting.endMinute)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${meeting.days.map((day) => DAY_CODES[day]).join(",")};UNTIL=${until}`,
      `SUMMARY:${escapeText(`${course.code} - ${course.title}`)}`,
      `${ICS_CODE_PROPERTY}:${escapeText(course.code)}`,
      `${ICS_TITLE_PROPERTY}:${escapeText(course.title)}`,
      ...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
      `LOCATION:${escapeText(meeting.locationLabel?.trim() || "Campus facility")}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.flatMap(foldLine).join("\r\n")}\r\n`;
}

export function countScheduleIcsEvents(
  courses: readonly ScheduleCourse[],
  options: Pick<ScheduleIcsOptions, "termStart" | "termEnd">,
): ScheduleIcsEventPreview {
  try {
    const start = parseDate(options.termStart);
    const end = parseDate(options.termEnd);
    const durationDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
    if (durationDays < 0) {
      return { eventCount: 0, error: "Term end must be on or after term start." };
    }
    if (durationDays > 370) {
      return { eventCount: 0, error: "The term must span no more than 370 days." };
    }
    let eventCount = 0;
    for (const course of courses) {
      for (const meeting of course.meetings) {
        if (isMeetingTba(meeting)) continue;
        const first = firstMatchingDate(start, meeting.days);
        if (first <= end) eventCount += 1;
      }
    }
    return { eventCount };
  } catch (cause) {
    return {
      eventCount: 0,
      error: cause instanceof Error ? cause.message : "Use valid term dates.",
    };
  }
}

function unescapeIcsText(value: string): string {
  let result = "";
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i]!;
    if (ch === "\\" && i + 1 < value.length) {
      const next = value[i + 1]!;
      i += 1;
      if (next === "n" || next === "N") result += "\n";
      else result += next;
    } else {
      result += ch;
    }
  }
  return result;
}

interface ParsedIcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

function parseIcsLine(line: string): ParsedIcsProperty | null {
  let colonIndex = -1;
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\"") inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colonIndex = i;
      break;
    }
  }
  if (colonIndex <= 0) return null;
  const header = line.slice(0, colonIndex);
  const value = line.slice(colonIndex + 1);
  const segments: string[] = [];
  let current = "";
  inQuotes = false;
  for (let i = 0; i < header.length; i += 1) {
    const ch = header[i]!;
    if (ch === "\"") inQuotes = !inQuotes;
    else if (ch === ";" && !inQuotes) {
      segments.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  segments.push(current);
  const name = segments[0]?.trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const eq = seg.indexOf("=");
    if (eq <= 0) continue;
    const key = seg.slice(0, eq).trim().toUpperCase();
    const rawVal = seg.slice(eq + 1).trim();
    params[key] = rawVal.replace(/^"|"$/g, "");
  }
  return { name, params, value };
}

interface ParsedIcsDateTime {
  utcMs: number;
  isUtc: boolean;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  tzid?: string;
}

function parseIcsDateTime(
  prop: ParsedIcsProperty,
): { kind: "timed"; value: ParsedIcsDateTime } | { kind: "date-only" } | null {
  const raw = prop.value.trim();
  if (prop.params.VALUE?.toUpperCase() === "DATE" || /^\d{8}$/.test(raw)) {
    return { kind: "date-only" };
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const isUtc = Boolean(match[7]);
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour > 23 || minute > 59 || second > 59
  ) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    kind: "timed",
    value: {
      utcMs: date.getTime(),
      isUtc,
      year,
      month,
      day,
      hour,
      minute,
      tzid: prop.params.TZID,
    },
  };
}

function parseRruleCadence(rruleValue: string): {
  supported: boolean;
  days: IsoWeekday[];
  reason?: string;
  until?: string;
  untilError?: string;
} {
  const parts = rruleValue.split(";");
  let frequency: string | undefined;
  let interval = 1;
  let days: IsoWeekday[] = [];
  let unsupportedPart: string | undefined;
  let until: string | undefined;
  let untilError: string | undefined;
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim().toUpperCase();
    const value = part.slice(eq + 1).trim().toUpperCase();
    if (key === "FREQ") {
      frequency = value;
    } else if (key === "INTERVAL") {
      interval = Number(value);
    } else if (key === "BYDAY") {
      const parsed: IsoWeekday[] = [];
      for (const token of value.split(",")) {
        const normalizedToken = token.trim();
        const day = /^[A-Z]{2}$/.test(normalizedToken)
          ? CODE_TO_DAY[normalizedToken]
          : undefined;
        if (day) parsed.push(day);
        else unsupportedPart = `BYDAY=${value}`;
      }
      days = [...new Set(parsed)].sort((a, b) => a - b);
    } else if (key === "UNTIL") {
      if (until !== undefined) {
        untilError = value;
      } else {
        until = value;
      }
    } else if (key === "WKST") {
      if (!Object.prototype.hasOwnProperty.call(CODE_TO_DAY, value)) {
        unsupportedPart = `WKST=${value}`;
      }
    } else {
      unsupportedPart = `${key}=${value}`;
    }
  }
  if (unsupportedPart) {
    return { supported: false, days, reason: unsupportedPart, until, untilError };
  }
  if (frequency !== "WEEKLY") {
    return { supported: false, days, reason: `FREQ=${frequency ?? "(missing)"}`, until, untilError };
  }
  if (!Number.isInteger(interval) || interval !== 1) {
    return { supported: false, days, reason: `INTERVAL=${String(interval)}`, until, untilError };
  }
  return { supported: true, days, until, untilError };
}

interface ParsedRruleUntil {
  raw: string;
  dateOnly: boolean;
  isUtc: boolean;
  utcMs: number;
  year: number;
  month: number;
  day: number;
}

function parseRruleUntil(value: string): ParsedRruleUntil | null {
  const raw = value.trim().toUpperCase();
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  const dateTimeMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(raw);
  if (!dateOnlyMatch && !dateTimeMatch) return null;
  const year = Number((dateOnlyMatch ?? dateTimeMatch)![1]);
  const month = Number((dateOnlyMatch ?? dateTimeMatch)![2]);
  const day = Number((dateOnlyMatch ?? dateTimeMatch)![3]);
  const hour = dateTimeMatch ? Number(dateTimeMatch[4]) : 0;
  const minute = dateTimeMatch ? Number(dateTimeMatch[5]) : 0;
  const second = dateTimeMatch ? Number(dateTimeMatch[6]) : 0;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null;
  return {
    raw,
    dateOnly: Boolean(dateOnlyMatch),
    isUtc: Boolean(dateTimeMatch?.[7]),
    utcMs: date.getTime(),
    year,
    month,
    day,
  };
}

function shiftWeekdays(days: readonly IsoWeekday[], offset: number): IsoWeekday[] {
  return [...new Set(days.map((day) => (((day - 1 + offset) % 7 + 7) % 7 + 1) as IsoWeekday))]
    .sort((a, b) => a - b);
}

function splitSummary(summary: string): { code: string; title: string } {
  const trimmed = summary.trim();
  for (const separator of [" - ", " – ", " — ", ": "]) {
    const index = trimmed.indexOf(separator);
    if (index > 0) {
      const left = trimmed.slice(0, index).trim();
      const right = trimmed.slice(index + separator.length).trim();
      if (left.length > 0 && right.length > 0) {
        return {
          code: left.slice(0, SCHEDULE_LIMITS.code).trim() || "COURSE",
          title: right.slice(0, SCHEDULE_LIMITS.title).trim(),
        };
      }
    }
  }
  const firstToken = trimmed.split(/\s+/)[0] ?? trimmed;
  return {
    code: (firstToken.slice(0, SCHEDULE_LIMITS.code).trim() || "COURSE"),
    title: trimmed.slice(0, SCHEDULE_LIMITS.title).trim(),
  };
}

function explicitIdentity(
  code: string | undefined,
  title: string | undefined,
): { code: string; title: string } | undefined {
  const normalizedCode = code?.trim() ?? "";
  const normalizedTitle = title?.trim() ?? "";
  if (
    normalizedCode.length === 0 ||
    normalizedTitle.length === 0 ||
    normalizedCode.length > SCHEDULE_LIMITS.code ||
    normalizedTitle.length > SCHEDULE_LIMITS.title
  ) return undefined;
  return { code: normalizedCode, title: normalizedTitle };
}

function parseDescription(description: string): {
  instructor?: string;
  notes?: string;
} {
  const lines = description.split("\n");
  let instructor: string | undefined;
  const noteLines: string[] = [];
  let inNotes = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!inNotes && /^instructor:\s*/i.test(trimmed)) {
      const value = trimmed.replace(/^instructor:\s*/i, "").trim();
      if (value && !instructor) {
        instructor = value.slice(0, SCHEDULE_LIMITS.instructor);
      }
      continue;
    }
    if (!inNotes && /^notes:\s*/i.test(trimmed)) {
      inNotes = true;
      const value = trimmed.replace(/^notes:\s*/i, "").trim();
      if (value) noteLines.push(value);
      continue;
    }
    if (trimmed || noteLines.length > 0) {
      noteLines.push(rawLine);
    }
  }
  const notes = noteLines.join("\n").trim();
  return {
    ...(instructor ? { instructor } : {}),
    ...(notes ? { notes: notes.slice(0, SCHEDULE_LIMITS.notes) } : {}),
  };
}

export function parseScheduleIcs(
  icsText: string,
  options: { now?: Date; uuid?: () => string } = {},
): ScheduleIcsImportResult {
  if (typeof icsText !== "string" || !icsText.trim()) {
    return {
      courses: [],
      warnings: ["The selected ICS file is empty."],
      cutoffNotices: [],
      skippedCount: 0,
      totalEvents: 0,
    };
  }
  if (new TextEncoder().encode(icsText).byteLength > MAX_SCHEDULE_BACKUP_BYTES) {
    return {
      courses: [],
      warnings: ["The selected ICS file is too large."],
      cutoffNotices: [],
      skippedCount: 0,
      totalEvents: 0,
    };
  }

  const unfolded = icsText
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replace(/\n[ \t]/g, "");
  const lines = unfolded.split("\n");

  const warnings: string[] = [];
  const cutoffNotices: string[] = [];
  let skippedCount = 0;
  let totalEvents = 0;

  if (!lines.some((line) => line.trim().toUpperCase() === "BEGIN:VCALENDAR")) {
    return {
      courses: [],
      warnings: ["This file does not look like a valid iCalendar (.ics) file."],
      cutoffNotices: [],
      skippedCount: 0,
      totalEvents: 0,
    };
  }

  interface RawEvent {
    uid?: ParsedIcsProperty;
    summary?: ParsedIcsProperty;
    code?: ParsedIcsProperty;
    title?: ParsedIcsProperty;
    dtstart?: ParsedIcsProperty;
    dtend?: ParsedIcsProperty;
    rrule?: ParsedIcsProperty;
    exdate?: ParsedIcsProperty;
    rdate?: ParsedIcsProperty;
    recurrenceId?: ParsedIcsProperty;
    location?: ParsedIcsProperty;
    description?: ParsedIcsProperty;
  }

  const rawEvents: RawEvent[] = [];
  let currentEvent: RawEvent | null = null;
  let nestedDepth = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      currentEvent = {};
      nestedDepth = 0;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (currentEvent) {
        rawEvents.push(currentEvent);
        currentEvent = null;
      }
      nestedDepth = 0;
      continue;
    }
    if (!currentEvent) continue;
    if (upper.startsWith("BEGIN:")) {
      nestedDepth += 1;
      continue;
    }
    if (upper.startsWith("END:")) {
      nestedDepth = Math.max(0, nestedDepth - 1);
      continue;
    }
    if (nestedDepth > 0) continue;

    const prop = parseIcsLine(rawLine);
    if (!prop) continue;
    if (prop.name === "UID") currentEvent.uid = prop;
    else if (prop.name === "SUMMARY") currentEvent.summary = prop;
    else if (prop.name === ICS_CODE_PROPERTY) currentEvent.code = prop;
    else if (prop.name === ICS_TITLE_PROPERTY) currentEvent.title = prop;
    else if (prop.name === "DTSTART") currentEvent.dtstart = prop;
    else if (prop.name === "DTEND") currentEvent.dtend = prop;
    else if (prop.name === "RRULE") currentEvent.rrule = prop;
    else if (prop.name === "EXDATE") currentEvent.exdate = prop;
    else if (prop.name === "RDATE") currentEvent.rdate = prop;
    else if (prop.name === "RECURRENCE-ID") currentEvent.recurrenceId = prop;
    else if (prop.name === "LOCATION") currentEvent.location = prop;
    else if (prop.name === "DESCRIPTION") currentEvent.description = prop;
  }

  totalEvents = rawEvents.length;
  if (totalEvents === 0) {
    return {
      courses: [],
      warnings: ["No calendar events (VEVENT) were found in this file."],
      cutoffNotices: [],
      skippedCount: 0,
      totalEvents: 0,
    };
  }

  interface GroupedCourse {
    cutoffNotices: string[];
    code: string;
    title: string;
    instructor?: string;
    notes?: string;
    meetings: Array<{
      days: IsoWeekday[];
      startMinute: number;
      endMinute: number;
      locationLabel: string;
    }>;
  }

  const grouped: GroupedCourse[] = [];
  const groupIndexByKey = new Map<string, number>();

  // An override can follow its master. Do not silently import that master as
  // an uninterrupted weekly series when an occurrence has moved or vanished.
  const overridden = new Set(rawEvents.flatMap((event) =>
    event.recurrenceId && event.uid?.value ? [event.uid.value] : [],
  ));
  for (const event of rawEvents) {
    const rawSummary = event.summary ? unescapeIcsText(event.summary.value).trim() : "";
    if (!rawSummary) {
      skippedCount += 1;
      warnings.push("Skipped an event without a summary title.");
      continue;
    }
    if (event.exdate || event.rdate || event.recurrenceId || (event.uid && overridden.has(event.uid.value))) {
      skippedCount += 1;
      const kind = event.recurrenceId ? "a dated recurrence override" : "date-specific recurrence exceptions";
      warnings.push(`Skipped "${rawSummary}" because ${kind} cannot be represented in a weekly schedule.`);
      continue;
    }
    const cadence = event.rrule ? parseRruleCadence(event.rrule.value) : undefined;
    if (cadence) {
      if (!cadence.supported) {
        skippedCount += 1;
        warnings.push(`Skipped "${rawSummary}" because recurrence cadence ${cadence.reason} is unsupported. Only weekly events with interval 1 can be represented without changing their schedule.`);
        continue;
      }
    }
    if (!event.dtstart || !event.dtend) {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because start or end time is missing.`);
      continue;
    }
    const parsedStart = parseIcsDateTime(event.dtstart);
    const parsedEnd = parseIcsDateTime(event.dtend);
    if (parsedStart?.kind === "date-only" || parsedEnd?.kind === "date-only") {
      skippedCount += 1;
      warnings.push(`Skipped all-day event "${rawSummary}".`);
      continue;
    }
    if (parsedStart?.kind !== "timed" || parsedEnd?.kind !== "timed") {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because its date/time format is unsupported.`);
      continue;
    }

    const startVal = parsedStart.value;
    const endVal = parsedEnd.value;
    const parsedUntil = cadence?.until !== undefined ? parseRruleUntil(cadence.until) : undefined;
    if (cadence?.untilError !== undefined || (cadence?.until !== undefined && !parsedUntil)) {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because its RRULE UNTIL value is malformed.`);
      continue;
    }
    if (parsedUntil) {
      const startDateOnly = `${startVal.year}${String(startVal.month).padStart(2, "0")}${String(startVal.day).padStart(2, "0")}`;
      const untilDateOnly = `${parsedUntil.year}${String(parsedUntil.month).padStart(2, "0")}${String(parsedUntil.day).padStart(2, "0")}`;
      const untilComparableMs = parsedUntil.isUtc !== startVal.isUtc
        ? parsedUntil.utcMs + (startVal.isUtc ? -8 : 8) * 60 * 60 * 1000
        : parsedUntil.utcMs;
      const expired = parsedUntil.dateOnly
        ? untilDateOnly < startDateOnly
        : untilComparableMs < startVal.utcMs;
      if (expired) {
        skippedCount += 1;
        warnings.push(`Skipped "${rawSummary}" because its RRULE UNTIL cutoff is before DTSTART.`);
        continue;
      }
    }
    const startTz = startVal.tzid?.trim();
    const endTz = endVal.tzid?.trim();
    const supportedManila = (value: string | undefined) =>
      !value || value === "Asia/Manila";
    if (!supportedManila(startTz) || !supportedManila(endTz)) {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because its time zone is unsupported. Use UTC, Asia/Manila, or floating Manila time.`);
      continue;
    }
    if (startVal.isUtc !== endVal.isUtc) {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because its start and end use mixed UTC and local time frames.`);
      continue;
    }
    let startMinute: number;
    let endMinute: number;
    let fallbackWeekday: IsoWeekday;

    if (startVal.isUtc && endVal.isUtc) {
      const durationMinutes = Math.round((endVal.utcMs - startVal.utcMs) / 60_000);
      const manilaStart = getManilaWeekPosition(new Date(startVal.utcMs));
      startMinute = manilaStart.minuteOfDay;
      endMinute = startMinute + durationMinutes;
      fallbackWeekday = manilaStart.weekday;
    } else {
      const durationMinutes = Math.round((endVal.utcMs - startVal.utcMs) / 60_000);
      startMinute = startVal.hour * 60 + startVal.minute;
      endMinute = startMinute + durationMinutes;
      const startDayDate = new Date(Date.UTC(startVal.year, startVal.month - 1, startVal.day));
      fallbackWeekday = (((startDayDate.getUTCDay() + 6) % 7) + 1) as IsoWeekday;
    }

    if (
      !Number.isInteger(startMinute) ||
      !Number.isInteger(endMinute) ||
      startMinute < 0 ||
      endMinute <= startMinute ||
      endMinute > 1440
    ) {
      skippedCount += 1;
      warnings.push(`Skipped "${rawSummary}" because its meeting time spans across days or is invalid.`);
      continue;
    }

    const rruleDays = cadence?.days ?? [];
    const utcWeekday = new Date(startVal.utcMs).getUTCDay() || 7;
    const days = rruleDays.length > 0
      ? startVal.isUtc
        ? shiftWeekdays(rruleDays, fallbackWeekday - utcWeekday)
        : rruleDays
      : [fallbackWeekday];
    const identity = explicitIdentity(
      event.code ? unescapeIcsText(event.code.value) : undefined,
      event.title ? unescapeIcsText(event.title.value) : undefined,
    );
    const { code, title } = identity ?? splitSummary(rawSummary);
    const { instructor, notes } = event.description
      ? parseDescription(unescapeIcsText(event.description.value))
      : {};
    const rawLocation = event.location
      ? unescapeIcsText(event.location.value).trim()
      : "";
    const locationLabel = rawLocation
      ? rawLocation.slice(0, SCHEDULE_LIMITS.location)
      : "TBA";

    const key = `${code.toLowerCase()}\u0000${title.toLowerCase()}`;
    const existingIndex = groupIndexByKey.get(key);
    let targetGroup = existingIndex !== undefined ? grouped[existingIndex] : undefined;

    if (targetGroup && targetGroup.meetings.length >= SCHEDULE_LIMITS.meetingsMax) {
      targetGroup = undefined;
    }

    if (!targetGroup) {
      if (grouped.length >= MAX_SCHEDULE_COURSES) {
        skippedCount += 1;
        warnings.push(`Reached the ${MAX_SCHEDULE_COURSES}-course schedule limit; remaining events were skipped.`);
        continue;
      }
      targetGroup = {
        cutoffNotices: [],
        code,
        title,
        ...(instructor ? { instructor } : {}),
        ...(notes ? { notes } : {}),
        meetings: [],
      };
      groupIndexByKey.set(key, grouped.length);
      grouped.push(targetGroup);
    } else {
      if (!targetGroup.instructor && instructor) targetGroup.instructor = instructor;
      if (!targetGroup.notes && notes) targetGroup.notes = notes;
    }

    if (parsedUntil) {
      targetGroup.cutoffNotices.push(`Imported "${rawSummary}" with RRULE UNTIL=${parsedUntil.raw}; SmartMap stores weekly meeting slots without an end date, so this recurrence cutoff will not be retained.`);
    }
    const duplicateMeeting = targetGroup.meetings.some(
      (m) =>
        m.startMinute === startMinute &&
        m.endMinute === endMinute &&
        m.locationLabel === locationLabel &&
        m.days.length === days.length &&
        m.days.every((d, i) => d === days[i]),
    );
    if (!duplicateMeeting) {
      targetGroup.meetings.push({
        days,
        startMinute,
        endMinute,
        locationLabel,
      });
    }
  }

  const now = options.now ?? new Date();
  const makeUuid = options.uuid ?? (() => crypto.randomUUID());
  const courses: ScheduleCourse[] = [];

  for (let i = 0; i < grouped.length; i += 1) {
    const group = grouped[i]!;
    if (group.meetings.length === 0) continue;
    try {
      courses.push(
        normalizeScheduleCourse(
          {
            id: makeUuid(),
            code: group.code,
            title: group.title,
            ...(group.instructor ? { instructor: group.instructor } : {}),
            ...(group.notes ? { notes: group.notes } : {}),
            color: IMPORT_COLOR_CYCLE[i % IMPORT_COLOR_CYCLE.length],
            meetings: group.meetings.map((meeting) => ({
              id: makeUuid(),
              days: meeting.days,
              startMinute: meeting.startMinute,
              endMinute: meeting.endMinute,
              locationLabel: meeting.locationLabel,
            })),
          },
          now,
        ),
      );
      cutoffNotices.push(...group.cutoffNotices);
    } catch {
      skippedCount += 1;
      warnings.push(`Skipped "${group.code} - ${group.title}" because it failed schedule validation.`);
    }
  }

  return {
    courses,
    warnings,
    cutoffNotices,
    skippedCount,
    totalEvents,
  };
}
