const CAMPUS_UTC_OFFSET = "+08:00";
const CAMPUS_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const DATE_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convert a `<input type="date">` value (`YYYY-MM-DD`) into an ISO-8601 timestamp
 * anchored at the start of that campus day (`T00:00:00+08:00`).
 */
export function toClosureStartTimestamp(dateInput: string): string | undefined {
  const trimmed = dateInput.trim();
  if (!DATE_INPUT_PATTERN.test(trimmed)) return undefined;
  return `${trimmed}T00:00:00${CAMPUS_UTC_OFFSET}`;
}

/**
 * Convert a `<input type="date">` value (`YYYY-MM-DD`) into an ISO-8601 timestamp
 * anchored at the end of that campus day (`T23:59:59+08:00`), preventing same-day
 * closures from expiring 16 hours early when interpreted as UTC midnight.
 */
export function toClosureEndTimestamp(dateInput: string): string | undefined {
  const trimmed = dateInput.trim();
  if (!DATE_INPUT_PATTERN.test(trimmed)) return undefined;
  return `${trimmed}T23:59:59${CAMPUS_UTC_OFFSET}`;
}

/**
 * Format a stored closure ISO timestamp back to a `YYYY-MM-DD` string in the
 * campus timezone (+08:00) for `<input type="date">` controls.
 */
export function formatClosureDateInputValue(isoTimestamp: string | undefined): string {
  if (!isoTimestamp) return "";
  const parsed = new Date(isoTimestamp);
  if (!Number.isFinite(parsed.getTime())) return "";
  const shifted = new Date(parsed.getTime() + CAMPUS_UTC_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
