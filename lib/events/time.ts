export const MANILA_TIME_ZONE = "Asia/Manila";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toValidDate(input: Date | string): Date | null {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

const manilaDatePartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const manilaDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  month: "short",
  day: "numeric",
});

const manilaDateWithYearFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
});

const manilaWeekdayDateWithYearFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  weekday: "long",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const manilaShortWeekdayDateWithYearFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const manilaTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const manilaHourFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA_TIME_ZONE,
  hour: "numeric",
  hour12: true,
});

function getManilaParts(date: Date): { year: string; month: string; day: string } {
  const parts = manilaDatePartsFormatter.formatToParts(date);
  let year = "";
  let month = "";
  let day = "";
  for (const part of parts) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return { year, month, day };
}

export function getManilaDateKey(input: Date | string): string {
  const date = toValidDate(input);
  if (!date) return "";
  const { year, month, day } = getManilaParts(date);
  return `${year}-${month}-${day}`;
}

export function isSameManilaDay(a: Date | string, b: Date | string): boolean {
  const keyA = getManilaDateKey(a);
  const keyB = getManilaDateKey(b);
  return keyA.length > 0 && keyA === keyB;
}

export function formatManilaDate(
  input: Date | string,
  options?: { includeYear?: boolean; weekday?: "short" | "long" },
): string {
  const date = toValidDate(input);
  if (!date) return "";

  if (options?.weekday === "long") {
    return manilaWeekdayDateWithYearFormatter.format(date);
  }
  if (options?.weekday === "short") {
    return manilaShortWeekdayDateWithYearFormatter.format(date);
  }
  return options?.includeYear
    ? manilaDateWithYearFormatter.format(date)
    : manilaDateFormatter.format(date);
}

export function formatManilaTime(input: Date | string): string {
  const date = toValidDate(input);
  if (!date) return "";
  return manilaTimeFormatter.format(date);
}

export function formatManilaHour(input: Date | string): string {
  const date = toValidDate(input);
  if (!date) return "";
  return manilaHourFormatter.format(date);
}

export function formatManilaDateTime(
  input: Date | string,
  options?: { includeYear?: boolean },
): string {
  const date = toValidDate(input);
  if (!date) return "";
  const dateLabel = formatManilaDate(date, { includeYear: options?.includeYear });
  const timeLabel = formatManilaTime(date);
  return options?.includeYear ? `${dateLabel} · ${timeLabel}` : `${dateLabel}, ${timeLabel}`;
}

export function formatManilaEventRange(
  startTime: Date | string,
  endTime: Date | string,
  options?: { includeYear?: boolean },
): string {
  const start = toValidDate(startTime);
  const end = toValidDate(endTime);
  if (!start || !end) return "";

  const startParts = getManilaParts(start);
  const endParts = getManilaParts(end);
  const sameDay =
    startParts.year === endParts.year &&
    startParts.month === endParts.month &&
    startParts.day === endParts.day;
  const includeYear = Boolean(options?.includeYear || startParts.year !== endParts.year);

  const startTimeLabel = formatManilaTime(start);
  const endTimeLabel = formatManilaTime(end);

  if (sameDay) {
    const startDateLabel = formatManilaDate(start, { includeYear });
    return includeYear
      ? `${startDateLabel} · ${startTimeLabel} - ${endTimeLabel}`
      : `${startDateLabel}, ${startTimeLabel} - ${endTimeLabel}`;
  }

  const startDateLabel = formatManilaDate(start, { includeYear });
  const endDateLabel = formatManilaDate(end, { includeYear });
  return `${startDateLabel}, ${startTimeLabel} - ${endDateLabel}, ${endTimeLabel}`;
}

export type EventLiveStatusKind = "live" | "soon" | "upcoming" | "ended";

export interface EventLiveStatus {
  kind: EventLiveStatusKind;
  label: string;
}

export function getEventLiveStatus(
  event: { startTime: string | Date; endTime: string | Date },
  now: Date = new Date(),
): EventLiveStatus | null {
  const start = toValidDate(event.startTime);
  const end = toValidDate(event.endTime);
  const current = toValidDate(now);
  if (!start || !end || !current) return null;

  const nowMs = current.getTime();
  const startMs = start.getTime();
  const endMs = end.getTime();

  if (nowMs >= endMs) {
    return { kind: "ended", label: "Ended" };
  }

  if (nowMs >= startMs) {
    return { kind: "live", label: "Happening Now" };
  }

  const diffMs = startMs - nowMs;
  const diffMinutes = Math.max(1, Math.round(diffMs / MS_PER_MINUTE));

  if (diffMinutes < 60) {
    return { kind: "soon", label: `Starts in ${diffMinutes}m` };
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return { kind: "soon", label: `Starts in ${diffHours}h` };
  }

  const diffDays = Math.floor(diffHours / 24);
  return { kind: "upcoming", label: `Starts in ${diffDays}d` };
}

export function getManilaDayBounds(now: Date = new Date()): { startDate: Date; endDate: Date } {
  const dateKey = getManilaDateKey(now);
  const startDate = new Date(`${dateKey}T00:00:00.000+08:00`);
  const endDate = new Date(startDate.getTime() + MS_PER_DAY - 1);
  return { startDate, endDate };
}

export function getManilaWeekBounds(now: Date = new Date()): { startDate: Date; endDate: Date } {
  const { startDate } = getManilaDayBounds(now);
  const endDate = new Date(startDate.getTime() + 7 * MS_PER_DAY - 1);
  return { startDate, endDate };
}
