import { z } from "zod";
import { EVENT_CATEGORIES, type EventCategory, type EventFilters } from "@/lib/types/events";
import { escapeIlikePattern, quotePostgrestValue } from "@/lib/supabase/queries/rooms";
import { getManilaDayBounds, getManilaWeekBounds } from "./time";

export const MAX_EVENT_SEARCH_QUERY_LENGTH = 120;
export const EVENT_CACHE_BUCKET_MS = 5 * 60 * 1000;

export const EVENT_TIMEFRAME_TABS = ["upcoming", "today", "week", "past"] as const;
export type EventTimeframeTab = (typeof EVENT_TIMEFRAME_TABS)[number];

export interface EventQueryFilters extends EventFilters {
  locationId?: string;
}

export interface NormalizedEventFilters {
  category?: EventCategory[];
  startDateIso?: string;
  endDateIso?: string;
  query?: string;
  timeframe?: "upcoming" | "past" | "all";
  locationId?: string;
}

const eventCategorySchema = z.enum(EVENT_CATEGORIES);

const dateInputSchema = z.union([
  z.date().refine((value) => !Number.isNaN(value.getTime()), {
    message: "Invalid date value",
  }),
  z
    .string()
    .trim()
    .min(1, "Date string cannot be empty")
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Invalid date string",
    })
    .transform((value) => new Date(value)),
]);

export const eventFiltersSchema = z
  .object({
    category: z
      .union([
        eventCategorySchema,
        z.array(eventCategorySchema).min(1).max(EVENT_CATEGORIES.length),
      ])
      .optional(),
    startDate: dateInputSchema.optional(),
    endDate: dateInputSchema.optional(),
    query: z
      .string()
      .transform((value) => value.normalize("NFKC").trim())
      .pipe(z.string().max(MAX_EVENT_SEARCH_QUERY_LENGTH, `Search query must be at most ${MAX_EVENT_SEARCH_QUERY_LENGTH} characters`))
      .optional(),
    timeframe: z.enum(["upcoming", "past", "all"]).optional(),
    locationId: z.string().uuid().optional(),
  })
  .strict();

export function buildEventSearchFilter(term: string): string {
  const normalized = term.normalize("NFKC").trim().slice(0, MAX_EVENT_SEARCH_QUERY_LENGTH);
  const pattern = `%${escapeIlikePattern(normalized)}%`;
  const quoted = quotePostgrestValue(pattern);
  return `title.ilike.${quoted},description.ilike.${quoted}`;
}

export function bucketTimestampToFiveMinutes(
  date: Date,
  mode: "floor" | "ceil" = "floor",
): string {
  const ms = date.getTime();
  const bucketedMs =
    mode === "ceil"
      ? Math.ceil(ms / EVENT_CACHE_BUCKET_MS) * EVENT_CACHE_BUCKET_MS
      : Math.floor(ms / EVENT_CACHE_BUCKET_MS) * EVENT_CACHE_BUCKET_MS;
  return new Date(bucketedMs).toISOString();
}

export function normalizeEventFilters(
  filters?: EventQueryFilters,
  options?: { bucketDates?: boolean },
): NormalizedEventFilters {
  if (!filters) return {};

  const parsed = eventFiltersSchema.parse(filters);
  const normalized: NormalizedEventFilters = {};

  if (parsed.category) {
    const categories = Array.isArray(parsed.category) ? parsed.category : [parsed.category];
    normalized.category = [...new Set(categories)].sort();
  }

  if (parsed.query && parsed.query.length > 0) {
    normalized.query = parsed.query;
  }

  if (parsed.timeframe) {
    normalized.timeframe = parsed.timeframe;
  }

  if (parsed.locationId) {
    normalized.locationId = parsed.locationId;
  }

  if (parsed.startDate) {
    normalized.startDateIso = options?.bucketDates
      ? bucketTimestampToFiveMinutes(parsed.startDate, "floor")
      : parsed.startDate.toISOString();
  }

  if (parsed.endDate) {
    normalized.endDateIso = options?.bucketDates
      ? bucketTimestampToFiveMinutes(parsed.endDate, "ceil")
      : parsed.endDate.toISOString();
  }

  return normalized;
}

function getFirstSearchParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return typeof value === "string" ? value : undefined;
}

export function isValidEventCategory(value: string | undefined): value is EventCategory {
  return Boolean(value && (EVENT_CATEGORIES as readonly string[]).includes(value));
}

export function isValidEventTimeframeTab(value: string | undefined): value is EventTimeframeTab {
  return Boolean(value && (EVENT_TIMEFRAME_TABS as readonly string[]).includes(value));
}

export interface ParsedEventsPageParams {
  query?: string;
  category?: EventCategory;
  timeframe: EventTimeframeTab;
}

export function parseEventsPageSearchParams(
  raw: Record<string, string | string[] | undefined> | null | undefined,
): ParsedEventsPageParams {
  const rawQuery = getFirstSearchParam(raw?.q);
  const normalizedQuery = rawQuery?.normalize("NFKC").trim().slice(0, MAX_EVENT_SEARCH_QUERY_LENGTH);
  const query = normalizedQuery && normalizedQuery.length > 0 ? normalizedQuery : undefined;

  const rawCategory = getFirstSearchParam(raw?.category)?.trim().toLowerCase();
  const category = isValidEventCategory(rawCategory) ? rawCategory : undefined;

  const rawTimeframe = getFirstSearchParam(raw?.timeframe)?.trim().toLowerCase();
  const timeframe: EventTimeframeTab = isValidEventTimeframeTab(rawTimeframe)
    ? rawTimeframe
    : "upcoming";

  return { query, category, timeframe };
}

export function buildEventFiltersForTimeframe(
  params: ParsedEventsPageParams,
  now: Date = new Date(),
): EventQueryFilters {
  const base: EventQueryFilters = {
    ...(params.query ? { query: params.query } : {}),
    ...(params.category ? { category: params.category } : {}),
  };

  if (params.timeframe === "today") {
    return {
      ...base,
      ...getManilaDayBounds(now),
      timeframe: "all",
    };
  }

  if (params.timeframe === "week") {
    return {
      ...base,
      ...getManilaWeekBounds(now),
      timeframe: "all",
    };
  }

  if (params.timeframe === "past") {
    return {
      ...base,
      timeframe: "past",
    };
  }

  return {
    ...base,
    timeframe: "upcoming",
  };
}
