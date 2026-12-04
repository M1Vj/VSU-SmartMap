import type { Event } from "@/lib/types/events";

export type IcsEventInput = Pick<
  Event,
  "id" | "title" | "description" | "startTime" | "endTime" | "locationText"
>;

const DEFAULT_PROD_ID = "-//VSU SmartMap//Campus Events//EN";
const MAX_LINE_OCTETS = 75;

/**
 * Escapes RFC 5545 TEXT values: backslashes, semicolons, commas, and newlines.
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/**
 * Formats a Date or ISO timestamp into an RFC 5545 UTC DATE-TIME string (YYYYMMDDTHHMMSSZ).
 */
export function formatIcsUtcDate(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid event timestamp for ICS export");
  }

  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const seconds = String(date.getUTCSeconds()).padStart(2, "0");

  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

/**
 * Folds a single content line at 75 UTF-8 octets per RFC 5545 section 3.1.
 */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) {
    return line;
  }

  const chunks: string[] = [];
  let current = "";
  let currentOctets = 0;

  for (const char of line) {
    const charOctets = encoder.encode(char).length;
    const limit = chunks.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentOctets + charOctets > limit && current.length > 0) {
      chunks.push(current);
      current = char;
      currentOctets = charOctets;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join("\r\n ");
}

function sanitizeUid(id: string): string {
  const cleaned = id.trim().replace(/[^a-zA-Z0-9._-]/g, "");
  return cleaned || "event";
}

export function buildIcsFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return `${slug || "vsu-event"}.ics`;
}

export function buildEventIcs(
  event: IcsEventInput,
  options?: { now?: Date; prodId?: string; url?: string },
): string {
  const now = options?.now ?? new Date();
  const prodId = options?.prodId ?? DEFAULT_PROD_ID;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${sanitizeUid(event.id)}@vsu-smartmap`,
    `DTSTAMP:${formatIcsUtcDate(now)}`,
    `DTSTART:${formatIcsUtcDate(event.startTime)}`,
    `DTEND:${formatIcsUtcDate(event.endTime)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
  ];

  if (event.description?.trim()) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description.trim())}`);
  }

  if (event.locationText?.trim()) {
    lines.push(`LOCATION:${escapeIcsText(event.locationText.trim())}`);
  }

  if (options?.url?.trim()) {
    lines.push(`URL:${options.url.trim()}`);
  }

  lines.push(
    "BEGIN:VALARM",
    "TRIGGER:-PT30M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`Reminder: ${event.title}`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  );

  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function downloadEventIcs(
  event: IcsEventInput,
  options?: { url?: string },
): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const content = buildEventIcs(event, { url: options?.url });
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = buildIcsFilename(event.title);
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 0);
}
