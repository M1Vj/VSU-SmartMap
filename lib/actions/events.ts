"use server";

import { revalidatePath, unstable_cache, updateTag } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { assertAdminAction } from "@/lib/auth/server";
import {
  consumeRateLimit,
  getTrustedClientIp,
  hashRateLimitSubject,
} from "@/lib/security/rate-limit";
import { safeHttpUrlSchema } from "@/lib/validation/facility";
import {
  getSupabasePublicClient,
  getSupabaseServiceRoleClient,
} from "@/lib/supabase/server-client";
import {
  buildEventSearchFilter,
  normalizeEventFilters,
  type EventQueryFilters,
  type NormalizedEventFilters,
} from "@/lib/events/filters";
import type { PostgrestError } from "@supabase/supabase-js";
import {
  EVENT_CATEGORIES,
  type Event,
  type EventRow,
  type EventSuggestion,
  type EventSuggestionRow,
  type SuggestionStatus,
} from "@/lib/types/events";

type SerializablePostgrestError = {
  message: string;
  details?: string;
  hint?: string;
  code?: string;
};

type BaseResult<T> = { data: T | null; error: SerializablePostgrestError | null };

const normalizeError = (error: PostgrestError | Error | null): SerializablePostgrestError | null => {
  if (!error) return null;
  
  const message = error.message || "An unknown error occurred";
  
  if (message.includes("public.event_suggestions") || message.includes("public.events")) {
    return {
      message: `${message}. Please ensure the database migrations for the events system have been applied.`,
      code: 'code' in error ? (error as any).code : undefined,
    };
  }

  if (message.toLowerCase().includes("bucket not found")) {
    return {
      message: `${message}. Storage bucket is missing. Consolidating to smartmap-bucket.`,
      code: 'code' in error ? (error as any).code : undefined,
    };
  }

  return {
    message,
    details: 'details' in error ? (error as any).details : undefined,
    hint: 'hint' in error ? (error as any).hint : undefined,
    code: 'code' in error ? (error as any).code : undefined,
  };
};

const normalizeUnknownError = (error: unknown) => {
  if (error && typeof error === "object" && "message" in error) {
    return normalizeError(error as PostgrestError | Error);
  }
  return normalizeError(new Error("Failed to fetch events"));
};

const toEvent = (row: EventRow): Event => ({
  id: row.id,
  title: row.title,
  description: row.description,
  startTime: row.start_time,
  endTime: row.end_time,
  locationText: row.location_text,
  locationId: row.location_id,
  category: row.category,
  imageUrl: row.image_url,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toEventSuggestion = (row: EventSuggestionRow): EventSuggestion => ({
  id: row.id,
  title: row.title,
  description: row.description,
  startTime: row.start_time,
  endTime: row.end_time,
  locationText: row.location_text,
  category: row.category,
  proofAvailable: Boolean(
    !row.proof_deleted_at && (row.proof_object_path || row.proof_file_url),
  ),
  status: row.status,
  submittedBy: row.submitted_by,
  createdAt: row.created_at,
});

const eventSelectBase =
  "id, title, description, start_time, end_time, location_text, location_id, category, image_url, created_at, updated_at";

const suggestionSelectBase =
  "id, title, description, start_time, end_time, location_text, category, proof_file_url, proof_object_path, decided_at, proof_retain_until, proof_deleted_at, status, submitted_by, created_at";

const EVENTS_CACHE_TAG = "events";
const EVENTS_CACHE_SECONDS = 5 * 60;

const isTransientNetworkError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|network|econnreset|etimedout|socket hang up/i.test(message);
};

async function loadNormalizedEvents(filters: NormalizedEventFilters): Promise<Event[]> {
  const execute = async () => {
    const supabase = getSupabasePublicClient();
    let query = supabase.from("events").select(eventSelectBase);

    const nowIso = new Date().toISOString();
    if (filters.timeframe === "upcoming") {
      query = query.gte("end_time", nowIso);
    } else if (filters.timeframe === "past") {
      query = query.lt("end_time", nowIso);
    }

    if (filters.category && filters.category.length > 0) {
      query =
        filters.category.length === 1
          ? query.eq("category", filters.category[0])
          : query.in("category", filters.category);
    }

    if (filters.locationId) {
      query = query.eq("location_id", filters.locationId);
    }

    if (filters.query) {
      query = query.or(buildEventSearchFilter(filters.query));
    }

    // Overlap range semantics: return every event intersecting [startDate, endDate]
    // (`end_time >= startDate AND start_time <= endDate`). Both columns are NOT NULL in Postgres.
    if (filters.startDateIso) {
      query = query.gte("end_time", filters.startDateIso);
    }

    if (filters.endDateIso) {
      query = query.lte("start_time", filters.endDateIso);
    }

    const sortAscending = filters.timeframe !== "past";
    const { data, error } = await query.order("start_time", { ascending: sortAscending });
    if (error) throw error;
    return (data as EventRow[] | null)?.map(toEvent) ?? [];
  };

  try {
    return await execute();
  } catch (error) {
    if (!isTransientNetworkError(error)) throw error;
    return execute();
  }
}

export async function getEvents(
  filters?: EventQueryFilters
): Promise<BaseResult<Event[]>> {
  try {
    const normalized = normalizeEventFilters(filters, { bucketDates: false });
    return {
      data: await loadNormalizedEvents(normalized),
      error: null,
    };
  } catch (err) {
    return {
      data: [],
      error: normalizeUnknownError(err),
    };
  }
}

const getEventsDataCached = unstable_cache(
  loadNormalizedEvents,
  ["events"],
  {
    revalidate: EVENTS_CACHE_SECONDS,
    tags: [EVENTS_CACHE_TAG],
  }
);

export async function getEventsCached(
  filters?: EventQueryFilters
): Promise<BaseResult<Event[]>> {
  try {
    const normalized = normalizeEventFilters(filters, { bucketDates: true });
    return { data: await getEventsDataCached(normalized), error: null };
  } catch (err) {
    return {
      data: [],
      error: normalizeUnknownError(err),
    };
  }
}

const isoDatetimeSchema = z.string().datetime({ offset: true });

const eventBaseSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  description: z.string().optional().nullable(),
  startTime: isoDatetimeSchema,
  endTime: isoDatetimeSchema,
  locationText: z.string().optional().nullable(),
  locationId: z.string().uuid().optional().nullable(),
  category: z.enum(EVENT_CATEGORIES),
  imageUrl: safeHttpUrlSchema,
});

const eventInsertSchema = eventBaseSchema.refine(
  (value) => new Date(value.endTime).getTime() > new Date(value.startTime).getTime(),
  { message: "End time must follow start time." },
);

const eventUpdateSchema = eventBaseSchema.partial().refine(
  (value) =>
    !value.startTime ||
    !value.endTime ||
    new Date(value.endTime).getTime() > new Date(value.startTime).getTime(),
  { message: "End time must follow start time." },
);

export async function createEvent(
  data: unknown
): Promise<BaseResult<Event>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: null, error: normalizeError(new Error(session.error)) };
    }

    const parsed = eventInsertSchema.safeParse(data);
    if (!parsed.success) {
      return {
        data: null,
        error: normalizeError(new Error(`Invalid event data: ${parsed.error.message}`)),
      };
    }

    const insertData = {
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      start_time: parsed.data.startTime,
      end_time: parsed.data.endTime,
      location_text: parsed.data.locationText ?? null,
      location_id: parsed.data.locationId ?? null,
      category: parsed.data.category,
      image_url: parsed.data.imageUrl ?? null,
    };

    const adminClient = session.serviceClient;
    const { data: eventData, error } = await adminClient
      .from("events")
      .insert(insertData)
      .select(eventSelectBase)
      .single();

    if (error) return { data: null, error: normalizeError(error) };

    const row = eventData as EventRow | null;
    
    if (row) {
      updateTag(EVENTS_CACHE_TAG);
      revalidatePath("/events");
      revalidatePath("/admin/events");
    }

    return {
      data: row ? toEvent(row) : null,
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(err instanceof Error ? err : new Error("Failed to create event")),
    };
  }
}

export async function updateEvent(
  id: string,
  data: unknown
): Promise<BaseResult<Event>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: null, error: normalizeError(new Error(session.error)) };
    }

    const parsed = eventUpdateSchema.safeParse(data);
    if (!parsed.success) {
      return {
        data: null,
        error: normalizeError(new Error(`Invalid event data: ${parsed.error.message}`)),
      };
    }

    const updateData: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
    if (parsed.data.startTime !== undefined) updateData.start_time = parsed.data.startTime;
    if (parsed.data.endTime !== undefined) updateData.end_time = parsed.data.endTime;
    if (parsed.data.locationText !== undefined) updateData.location_text = parsed.data.locationText;
    if (parsed.data.locationId !== undefined) updateData.location_id = parsed.data.locationId;
    if (parsed.data.category !== undefined) updateData.category = parsed.data.category;
    if (parsed.data.imageUrl !== undefined) updateData.image_url = parsed.data.imageUrl;

    const adminClient = session.serviceClient;
    const { data: eventData, error } = await adminClient
      .from("events")
      .update(updateData)
      .eq("id", id)
      .select(eventSelectBase)
      .single();

    const row = eventData as EventRow | null;
    
    if (row) {
      updateTag(EVENTS_CACHE_TAG);
      revalidatePath("/events");
      revalidatePath("/admin/events");
    }

    return {
      data: row ? toEvent(row) : null,
      error: normalizeError(error),
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(err instanceof Error ? err : new Error("Failed to update event")),
    };
  }
}

export async function deleteEvent(id: string): Promise<BaseResult<void>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: null, error: normalizeError(new Error(session.error)) };
    }

    const adminClient = session.serviceClient;
    const { error } = await adminClient
      .from("events")
      .delete()
      .eq("id", id);

    if (!error) {
      updateTag(EVENTS_CACHE_TAG);
      revalidatePath("/events");
      revalidatePath("/admin/events");
    }

    return {
      data: error ? null : undefined as unknown as void,
      error: normalizeError(error),
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(err instanceof Error ? err : new Error("Failed to delete event")),
    };
  }
}

const suggestionInsertSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).optional().nullable(),
  startTime: isoDatetimeSchema,
  endTime: isoDatetimeSchema,
  locationText: z.string().max(300).optional().nullable(),
  locationId: z.string().uuid().optional().nullable(),
  category: z.enum(EVENT_CATEGORIES),
  uploadId: z.string().uuid(),
}).strict().refine(
  (value) => new Date(value.endTime).getTime() > new Date(value.startTime).getTime(),
  { message: "End time must follow start time." },
);

const GENERIC_SUGGESTION_ERROR = "Unable to submit suggestion. Please try again.";

export async function submitEventSuggestion(
  data: unknown
): Promise<BaseResult<EventSuggestion>> {
  try {
    const parsed = suggestionInsertSchema.safeParse(data);
    if (!parsed.success) {
      return {
        data: null,
        error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)),
      };
    }

    const requestHeaders = await headers();
    const ip = getTrustedClientIp(requestHeaders);
    if (!ip) {
      return { data: null, error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)) };
    }
    const ownerHash = hashRateLimitSubject(ip);
    if (!ownerHash) {
      return { data: null, error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)) };
    }

    const quota = await consumeRateLimit({
      scope: "public:event-suggestion",
      subject: ip,
      requestLimit: 6,
      windowSeconds: 60 * 60,
    });
    if (!quota.allowed) {
      return { data: null, error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)) };
    }

    const adminClient = getSupabaseServiceRoleClient();
    const { data: suggestionData, error } = await adminClient
      .rpc("submit_event_suggestion", {
        p_owner_hash: ownerHash,
        p_upload_id: parsed.data.uploadId,
        p_title: parsed.data.title,
        p_description: parsed.data.description ?? null,
        p_start_time: parsed.data.startTime,
        p_end_time: parsed.data.endTime,
        p_location_text: parsed.data.locationText ?? null,
        p_category: parsed.data.category,
      });

    if (error || !suggestionData) {
      return { data: null, error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)) };
    }

    const row = suggestionData as EventSuggestionRow | null;
    
    if (row) {
      revalidatePath("/admin/events");
    }

    return {
      data: row ? toEventSuggestion(row) : null,
      error: normalizeError(error),
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(new Error(GENERIC_SUGGESTION_ERROR)),
    };
  }
}

export async function getEventSuggestions(
  status?: SuggestionStatus
): Promise<BaseResult<EventSuggestion[]>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: [], error: normalizeError(new Error(session.error)) };
    }

    const adminClient = session.serviceClient;
    let query = adminClient
      .from("event_suggestions")
      .select(suggestionSelectBase);

    if (status) {
      query = query.eq("status", status);
    }

    const { data, error } = await query.order("created_at", { ascending: false });
    
    const rows = data as EventSuggestionRow[] | null;
    return {
      data: rows ? rows.map(toEventSuggestion) : [],
      error: normalizeError(error),
    };
  } catch (err) {
    return {
      data: [],
      error: normalizeError(err instanceof Error ? err : new Error("Failed to fetch suggestions")),
    };
  }
}

export async function approveEventSuggestion(
  id: string
): Promise<BaseResult<Event>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: null, error: normalizeError(new Error(session.error)) };
    }

    const adminClient = session.serviceClient;
    const { data: eventData, error } = await adminClient.rpc(
      "approve_event_suggestion",
      { p_suggestion_id: id },
    );
    if (error) return { data: null, error: normalizeError(error) };

    const row = eventData as EventRow | null;
    
    if (row) {
      updateTag(EVENTS_CACHE_TAG);
      revalidatePath("/events");
      revalidatePath("/admin/events");
    }

    return {
      data: row ? toEvent(row) : null,
      error: row ? null : normalizeError(new Error("Unable to approve suggestion")),
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(err instanceof Error ? err : new Error("Failed to approve suggestion")),
    };
  }
}

export async function rejectEventSuggestion(
  id: string
): Promise<BaseResult<EventSuggestion>> {
  try {
    const session = await assertAdminAction();
    if ("error" in session) {
      return { data: null, error: normalizeError(new Error(session.error)) };
    }

    const adminClient = session.serviceClient;
    const { data: suggestionData, error } = await adminClient.rpc(
      "reject_event_suggestion",
      { p_suggestion_id: id },
    );

    const row = suggestionData as EventSuggestionRow | null;
    
    if (row) {
      revalidatePath("/admin/events");
    }

    return {
      data: row ? toEventSuggestion(row) : null,
      error: normalizeError(error),
    };
  } catch (err) {
    return {
      data: null,
      error: normalizeError(err instanceof Error ? err : new Error("Failed to reject suggestion")),
    };
  }
}
