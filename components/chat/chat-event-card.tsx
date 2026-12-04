"use client";

import Link from "next/link";
import { Calendar, ExternalLink, Map as MapIcon, MapPin } from "lucide-react";
import { formatManilaCivilDate } from "@/lib/schedule/time";
import type { EventMatch } from "@/lib/types/chat";

interface ChatEventCardProps {
  event: EventMatch;
}

const EVENT_CATEGORY_COLORS: Record<string, string> = {
  academic: "#3b82f6",
  sports: "#10b981",
  cultural: "#f59e0b",
  religious: "#8b5cf6",
  other: "#6b7280",
};

const MANILA_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const MANILA_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
});

export function formatChatEventTime(
  startTime: string,
  endTime: string,
  now: Date = new Date(),
): string {
  const start = new Date(startTime);
  if (!Number.isFinite(start.getTime())) {
    return "Schedule TBA";
  }

  const end = new Date(endTime);
  const startCivilDate = formatManilaCivilDate(start);
  const todayCivilDate = formatManilaCivilDate(now);
  const tomorrowCivilDate = formatManilaCivilDate(
    new Date(now.getTime() + 24 * 60 * 60 * 1000),
  );

  const dayLabel =
    startCivilDate === todayCivilDate
      ? "Today"
      : startCivilDate === tomorrowCivilDate
        ? "Tomorrow"
        : MANILA_SHORT_DATE_FORMATTER.format(start);

  const startTimeStr = MANILA_TIME_FORMATTER.format(start);
  if (!Number.isFinite(end.getTime())) {
    return `${dayLabel}, ${startTimeStr}`;
  }

  const endTimeStr = MANILA_TIME_FORMATTER.format(end);
  return `${dayLabel}, ${startTimeStr} - ${endTimeStr}`;
}

export function ChatEventCard({ event }: ChatEventCardProps) {
  const categoryColor =
    EVENT_CATEGORY_COLORS[event.category] || EVENT_CATEGORY_COLORS.other;
  const eventHref = event.title.trim()
    ? `/events?q=${encodeURIComponent(event.title.trim())}`
    : "/events";
  const mapHref = event.locationId
    ? `/?facility=${encodeURIComponent(event.locationId)}`
    : null;

  return (
    <div className="flex w-64 shrink-0 flex-col justify-between gap-3 rounded-lg border bg-card/90 p-3 transition hover:border-primary/20">
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: `${categoryColor}1a`, color: categoryColor }}
        >
          <Calendar className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <h4 className="truncate text-sm font-medium">{event.title}</h4>
          <p className="text-xs font-medium text-muted-foreground capitalize">
            {event.category}
          </p>
          <p className="line-clamp-1 text-xs text-muted-foreground">
            {formatChatEventTime(event.startTime, event.endTime)}
          </p>
          {event.locationText && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="line-clamp-1">{event.locationText}</span>
            </p>
          )}
        </div>
      </div>

      <div className={`grid gap-1.5 ${mapHref ? "grid-cols-2" : "grid-cols-1"}`}>
        <Link
          href={eventHref}
          className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">View Event</span>
        </Link>
        {mapHref && (
          <Link
            href={mapHref}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">View on Map</span>
          </Link>
        )}
      </div>
    </div>
  );
}
