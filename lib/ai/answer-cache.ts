import { createHash } from "node:crypto";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import type { EventMatch } from "@/lib/types/chat";
import { formatManilaCivilDate } from "@/lib/schedule/time";
import { AI_RELEASE_ID } from "@/lib/ai/ops/release";

export type CachedFacilityRef = {
  facilityId: string;
  name: string;
  factHash?: string;
};

export type CachedPromptFacilityDep = {
  facilityId: string;
  factHash: string;
};

export type FacilityFactRoomInput = {
  roomCode?: string | null;
  name?: string | null;
  floor?: number | null;
};

export type FacilityFactHashInput = {
  id: string;
  code?: string | null;
  name: string;
  slug?: string | null;
  category?: string | null;
  description?: string | null;
  coordinates?: { lat?: number | null; lng?: number | null } | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
  website?: string | null;
  facebook?: string | null;
  updatedAt?: string | null;
  rooms?: readonly FacilityFactRoomInput[] | null;
};

export type CachedEventRef = EventMatch & {
  factHash?: string;
};

export type EventFactHashInput = {
  id?: string;
  eventId?: string;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  locationId?: string | null;
  locationText?: string | null;
  category: string;
};

export type CachedBoardingHouseRef = {
  listingId: string;
  name: string;
};

export type ChatAnswerCachePayload = {
  question: string;
  content: string;
  facilities?: CachedFacilityRef[];
  promptFacilityDeps?: CachedPromptFacilityDep[];
  events?: CachedEventRef[];
  eventSetHash?: string;
  boardingHouses?: CachedBoardingHouseRef[];
  model?: string;
};

type CachedPromptFacilityDepsMeta = {
  __kind: "prompt_facility_deps";
  refs: CachedPromptFacilityDep[];
};

type StoredCachedFacilityEntry = CachedFacilityRef | CachedPromptFacilityDepsMeta;

type CachedEventSetMeta = {
  __kind: "prompt_event_set";
  eventSetHash: string;
};

type StoredCachedEventEntry = CachedEventRef | CachedEventSetMeta;

export type ChatAnswerCacheHit = ChatAnswerCachePayload & {
  questionHash: string;
  followUp?: string | null;
  followUps?: string[];
};

export type ChatAnswerCacheClient = ReturnType<typeof getSupabaseServiceRoleClient>;

type ChatAnswerCacheRow = {
  question_hash: string;
  question: string;
  content: string;
  facilities: StoredCachedFacilityEntry[] | null;
  events: StoredCachedEventEntry[] | null;
  boarding_houses: CachedBoardingHouseRef[] | null;
  model: string | null;
};

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const UNSAFE_CACHE_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

export function normalizeChatQuestion(question: string): string {
  return question
    .replace(/\r\n?/g, "\n")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[?.!,;:]+$/g, "")
    .trim();
}

// Bump when prompt/behavior changes make previously cached answers wrong;
// old rows simply stop matching and expire on their own TTL.
export const CHAT_ANSWER_CACHE_BEHAVIOR_VERSION = "v8";

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeFacilityCode(code?: string | null): string | null {
  const trimmed = code?.trim();
  return trimmed ? trimmed : null;
}

function canonicalizeFacilityRooms(
  rooms: readonly FacilityFactRoomInput[] | null | undefined,
) {
  if (!Array.isArray(rooms)) return [];
  return rooms
    .map((room) => ({
      roomCode: room.roomCode ?? null,
      name: room.name ?? null,
      floor: room.floor ?? null,
    }))
    .sort(
      (a, b) =>
        compareStrings(a.roomCode ?? "", b.roomCode ?? "") ||
        compareStrings(a.name ?? "", b.name ?? "") ||
        (a.floor ?? Number.NEGATIVE_INFINITY) -
          (b.floor ?? Number.NEGATIVE_INFINITY),
    );
}

function computeFacilityRoomsHash(
  rooms: readonly FacilityFactRoomInput[],
): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeFacilityRooms(rooms)))
    .digest("hex");
}

export type PromptFacilitySnapshot = {
  factHash: string;
  slug?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string | null;
  website?: string | null;
  facebook?: string | null;
  updatedAt?: string | null;
  roomsHash?: string;
};

export function computeFacilityPromptFactHash(
  facility: FacilityFactHashInput,
): string {
  const canonical = {
    id: facility.id,
    code: normalizeFacilityCode(facility.code),
    name: facility.name,
    category: facility.category ?? null,
    description: facility.description ?? null,
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function createPromptFacilitySnapshot(
  facility: FacilityFactHashInput,
): PromptFacilitySnapshot {
  const snapshot: PromptFacilitySnapshot = {
    factHash: computeFacilityPromptFactHash(facility),
  };

  if (facility.slug !== undefined) {
    snapshot.slug = facility.slug ?? null;
  }
  const latitude = facility.coordinates?.lat ?? facility.latitude;
  const longitude = facility.coordinates?.lng ?? facility.longitude;
  if (latitude !== undefined) {
    snapshot.latitude = latitude ?? null;
  }
  if (longitude !== undefined) {
    snapshot.longitude = longitude ?? null;
  }
  if (facility.phone !== undefined) {
    snapshot.phone = facility.phone ?? null;
  }
  if (facility.website !== undefined) {
    snapshot.website = facility.website ?? null;
  }
  if (facility.facebook !== undefined) {
    snapshot.facebook = facility.facebook ?? null;
  }
  if (facility.updatedAt !== undefined) {
    snapshot.updatedAt = facility.updatedAt ?? null;
  }
  if (Array.isArray(facility.rooms)) {
    snapshot.roomsHash = computeFacilityRoomsHash(facility.rooms);
  }

  return snapshot;
}

export function hasFacilityPromptDrift(
  snapshot: PromptFacilitySnapshot,
  hydrated: FacilityFactHashInput,
): boolean {
  if (snapshot.factHash !== computeFacilityPromptFactHash(hydrated)) {
    return true;
  }
  if (snapshot.slug !== undefined && snapshot.slug !== (hydrated.slug ?? null)) {
    return true;
  }
  if (snapshot.latitude !== undefined) {
    const hydratedLat = hydrated.coordinates?.lat ?? hydrated.latitude ?? null;
    if (snapshot.latitude !== hydratedLat) return true;
  }
  if (snapshot.longitude !== undefined) {
    const hydratedLng = hydrated.coordinates?.lng ?? hydrated.longitude ?? null;
    if (snapshot.longitude !== hydratedLng) return true;
  }
  if (snapshot.phone !== undefined && snapshot.phone !== (hydrated.phone ?? null)) {
    return true;
  }
  if (snapshot.website !== undefined && snapshot.website !== (hydrated.website ?? null)) {
    return true;
  }
  if (snapshot.facebook !== undefined && snapshot.facebook !== (hydrated.facebook ?? null)) {
    return true;
  }
  if (snapshot.updatedAt !== undefined && snapshot.updatedAt !== (hydrated.updatedAt ?? null)) {
    return true;
  }
  if (
    snapshot.roomsHash !== undefined &&
    Array.isArray(hydrated.rooms) &&
    snapshot.roomsHash !== computeFacilityRoomsHash(hydrated.rooms)
  ) {
    return true;
  }
  return false;
}

export function computeFacilityFactHash(facility: FacilityFactHashInput): string {
  const canonical = {
    id: facility.id,
    code: normalizeFacilityCode(facility.code),
    name: facility.name,
    slug: facility.slug ?? null,
    category: facility.category ?? null,
    description: facility.description ?? null,
    latitude: facility.coordinates?.lat ?? facility.latitude ?? null,
    longitude: facility.coordinates?.lng ?? facility.longitude ?? null,
    phone: facility.phone ?? null,
    website: facility.website ?? null,
    facebook: facility.facebook ?? null,
    updatedAt: facility.updatedAt ?? null,
    rooms: canonicalizeFacilityRooms(facility.rooms),
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function computeEventFactHash(event: EventFactHashInput): string {
  const canonical = {
    id: event.id ?? event.eventId ?? "",
    title: event.title.trim(),
    description: event.description?.trim() ?? "",
    startTime: event.startTime,
    endTime: event.endTime,
    locationId: event.locationId ?? "",
    locationText: event.locationText?.trim() ?? "",
    category: event.category,
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function computeEventSetHash(
  events: readonly EventFactHashInput[] | null | undefined,
): string {
  const hashes = (events ?? [])
    .map((event) => computeEventFactHash(event))
    .sort(compareStrings);
  return createHash("sha256").update(JSON.stringify(hashes)).digest("hex");
}

function isAnySentinelEntry(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { __kind?: unknown }).__kind === "string"
  );
}

function normalizePromptFacilityDeps(
  deps: readonly CachedPromptFacilityDep[] | undefined,
): CachedPromptFacilityDep[] {
  if (!Array.isArray(deps) || deps.length === 0) {
    return [];
  }
  const byId = new Map<string, string>();
  for (const dep of deps) {
    if (
      typeof dep?.facilityId === "string" &&
      dep.facilityId.length > 0 &&
      typeof dep?.factHash === "string" &&
      dep.factHash.length > 0
    ) {
      byId.set(dep.facilityId, dep.factHash);
    }
  }
  return Array.from(byId.entries())
    .sort(([a], [b]) => compareStrings(a, b))
    .map(([facilityId, factHash]) => ({ facilityId, factHash }));
}

function isCachedPromptFacilityDepsMeta(
  value: unknown,
): value is CachedPromptFacilityDepsMeta {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __kind?: unknown }).__kind === "prompt_facility_deps" &&
    Array.isArray((value as { refs?: unknown }).refs)
  );
}

function serializeCachedFacilitiesColumn(
  facilities: readonly CachedFacilityRef[] | undefined,
  promptFacilityDeps: readonly CachedPromptFacilityDep[] | undefined,
): StoredCachedFacilityEntry[] | null {
  const entries: StoredCachedFacilityEntry[] = [...(facilities ?? [])];
  const normalizedDeps = normalizePromptFacilityDeps(promptFacilityDeps);
  if (normalizedDeps.length > 0) {
    entries.push({ __kind: "prompt_facility_deps", refs: normalizedDeps });
  }
  return entries.length > 0 ? entries : null;
}

function deserializeCachedFacilitiesColumn(
  raw: readonly StoredCachedFacilityEntry[] | null | undefined,
): {
  facilities?: CachedFacilityRef[];
  promptFacilityDeps?: CachedPromptFacilityDep[];
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {};
  }
  const facilities: CachedFacilityRef[] = [];
  const rawDeps: CachedPromptFacilityDep[] = [];
  for (const entry of raw) {
    if (isCachedPromptFacilityDepsMeta(entry)) {
      rawDeps.push(...entry.refs);
      continue;
    }
    if (isAnySentinelEntry(entry)) {
      continue;
    }
    facilities.push(entry);
  }
  const promptFacilityDeps = normalizePromptFacilityDeps(rawDeps);
  return {
    ...(facilities.length > 0 ? { facilities } : {}),
    ...(promptFacilityDeps.length > 0 ? { promptFacilityDeps } : {}),
  };
}

function isCachedEventSetMeta(value: unknown): value is CachedEventSetMeta {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { __kind?: unknown }).__kind === "prompt_event_set" &&
    typeof (value as { eventSetHash?: unknown }).eventSetHash === "string"
  );
}

function serializeCachedEventsColumn(
  events: readonly CachedEventRef[] | undefined,
  eventSetHash: string | undefined,
): StoredCachedEventEntry[] | null {
  const entries: StoredCachedEventEntry[] = [...(events ?? [])];
  if (typeof eventSetHash === "string" && eventSetHash.length > 0) {
    entries.push({ __kind: "prompt_event_set", eventSetHash });
  }
  return entries.length > 0 ? entries : null;
}

function deserializeCachedEventsColumn(
  raw: readonly StoredCachedEventEntry[] | null | undefined,
): { events?: CachedEventRef[]; eventSetHash?: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {};
  }
  const events: CachedEventRef[] = [];
  let eventSetHash: string | undefined;
  for (const entry of raw) {
    if (isCachedEventSetMeta(entry)) {
      if (entry.eventSetHash.length > 0) {
        eventSetHash = entry.eventSetHash;
      }
      continue;
    }
    events.push(entry);
  }
  return {
    ...(events.length > 0 ? { events } : {}),
    ...(eventSetHash ? { eventSetHash } : {}),
  };
}

export function shouldBypassAnswerCacheForPayload(payload: {
  boardingHouses?: readonly unknown[] | null;
  retrievedRecordIds?: readonly string[] | null;
  hasBoardingHouseContext?: boolean;
}): boolean {
  if ((payload.boardingHouses?.length ?? 0) > 0) return true;
  if (payload.hasBoardingHouseContext === true) return true;
  if (payload.retrievedRecordIds?.some((id) => id.startsWith("boarding:"))) {
    return true;
  }
  return false;
}

const SENSITIVE_CACHE_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /(?:\+?\d[\s().-]*){8,}\d/,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*\b/i,
  /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/,
  /\b(?:api[_-]?key|secret|client[_-]?secret|access[_-]?token|private[_-]?key)\b\s*[:=]\s*\S+/i,
  /\bsk-(?:live|test|proj)-[A-Za-z0-9_-]{8,}\b/i,
] as const;

export function isChatAnswerCacheEligible(question: string): boolean {
  if (UNSAFE_CACHE_CONTROL_CHARS.test(question)) return false;
  return !SENSITIVE_CACHE_PATTERNS.some((pattern) => pattern.test(question));
}

// Scope recognized relative-day questions to their campus calendar day.
// Keep the previous key for ordinary questions, including campus directions.
const RELATIVE_DAY =
  /\b(?:today|tomorrow|tonight|yesterday|ngayon|ngayong\s+araw|bukas|kahapon|karon|karong\s+adlawa|ugma|gahapon|upcoming\s+events?|this\s+week(?:end)?|next\s+week)\b/iu;

export function getChatQuestionHash(
  question: string,
  releaseId = AI_RELEASE_ID,
  now = new Date(),
): string {
  const normalized = normalizeChatQuestion(question);
  const dateScope = RELATIVE_DAY.test(normalized)
    ? `|manila-day:${formatManilaCivilDate(now)}`
    : "";
  return createHash("sha256")
    .update(
      `${CHAT_ANSWER_CACHE_BEHAVIOR_VERSION}|${releaseId}${dateScope}|${normalized}`
    )
    .digest("hex");
}

export function computeChatAnswerCacheExpiresAt(
  events: readonly (EventMatch | StoredCachedEventEntry)[] | undefined,
  now = new Date(),
): Date | null {
  const nowMs = now.getTime();
  let expiresAtMs = nowMs + DEFAULT_CACHE_TTL_MS;

  if (events && events.length > 0) {
    for (const event of events) {
      if (isCachedEventSetMeta(event)) continue;
      const endMs = Date.parse(event.endTime);
      if (Number.isNaN(endMs) || endMs <= nowMs) {
        return null;
      }
      if (endMs < expiresAtMs) {
        expiresAtMs = endMs;
      }
    }
  }

  return new Date(expiresAtMs);
}

export async function getCachedChatAnswer(
  questionHash: string,
  client?: ChatAnswerCacheClient,
): Promise<ChatAnswerCacheHit | null> {
  try {
    const supabase = client ?? getSupabaseServiceRoleClient();
    const { data, error } = await supabase
      .from("chat_answer_cache")
      .select("question_hash, question, content, facilities, events, boarding_houses, model")
      .eq("question_hash", questionHash)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (error || !data) return null;

    const row = data as ChatAnswerCacheRow;
    if (!row.content.trim()) return null;
    if (shouldBypassAnswerCacheForPayload({ boardingHouses: row.boarding_houses })) {
      return null;
    }
    const { facilities, promptFacilityDeps } = deserializeCachedFacilitiesColumn(
      row.facilities,
    );
    const { events, eventSetHash } = deserializeCachedEventsColumn(row.events);
    return {
      questionHash: row.question_hash,
      question: row.question,
      content: row.content,
      facilities,
      ...(promptFacilityDeps ? { promptFacilityDeps } : {}),
      events,
      ...(eventSetHash ? { eventSetHash } : {}),
      boardingHouses: row.boarding_houses ?? undefined,
      model: row.model ?? undefined,
    };
  } catch {
    console.warn("Failed to read chat answer cache");
    return null;
  }
}

export async function upsertCachedChatAnswer(
  questionHash: string,
  payload: ChatAnswerCachePayload,
  now = new Date(),
  client?: ChatAnswerCacheClient,
): Promise<void> {
  if (!payload.content.trim()) return;
  if (shouldBypassAnswerCacheForPayload(payload)) return;
  const expiresAt = computeChatAnswerCacheExpiresAt(payload.events, now);
  if (!expiresAt) return;

  try {
    const supabase = client ?? getSupabaseServiceRoleClient();

    const { error } = await supabase.from("chat_answer_cache").upsert(
      {
        question_hash: questionHash,
        question: payload.question,
        content: payload.content,
        facilities: serializeCachedFacilitiesColumn(
          payload.facilities,
          payload.promptFacilityDeps,
        ),
        events: serializeCachedEventsColumn(payload.events, payload.eventSetHash),
        boarding_houses: payload.boardingHouses ?? null,
        model: payload.model ?? null,
        expires_at: expiresAt.toISOString(),
      },
      { onConflict: "question_hash" }
    );

    if (error) {
      console.warn("Failed to upsert chat answer cache", error.message);
    }
  } catch {
    console.warn("Failed to upsert chat answer cache");
  }
}
