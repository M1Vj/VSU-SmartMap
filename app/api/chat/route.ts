import {
  executeFindLocation,
  type FindLocationOperations,
  type FindLocationPromptFacts,
} from "@/lib/ai/flows/find-location";
import { findFallbackFacilityRefs } from "@/lib/ai/facility-fallback-match";
import {
  computeEventFactHash,
  computeEventSetHash,
  computeFacilityFactHash,
  computeFacilityPromptFactHash,
  getCachedChatAnswer,
  getChatQuestionHash,
  hasFacilityPromptDrift,
  isChatAnswerCacheEligible,
  shouldBypassAnswerCacheForPayload,
  upsertCachedChatAnswer,
  type CachedEventRef,
  type CachedFacilityRef,
  type CachedPromptFacilityDep,
  type ChatAnswerCacheHit,
} from "@/lib/ai/answer-cache";
import {
  consumeDurableChatRateLimit,
  rateLimitedTurnAuditGate,
} from "@/lib/ai/rate-limit";
import {
  ChatRequestError,
  getTrustedClientIp,
  parseChatRequest,
} from "@/lib/ai/ops/request";
import { detectPromptInjectionSignals } from "@/lib/ai/ops/safety";
import { createChatTurnSession, type ChatTurnSession } from "@/lib/ai/ops/trace";
import { notifyChatOpsAlert } from "@/lib/ai/ops/alerts";
import { AI_RELEASE_ID } from "@/lib/ai/ops/release";
import type { ChatOutcome, ChatValidationStatus } from "@/lib/ai/ops/types";
import { getFacilitiesByIds } from "@/lib/supabase/queries/facilities";
import { getFacilitiesForChatCached } from "@/lib/supabase/queries/facilities.server";
import { getBoardingHousesForChatCached } from "@/lib/supabase/queries/boarding-houses.server";
import { getEventsCached } from "@/lib/actions/events";
import { NextResponse } from "next/server";
import { CHAT_HISTORY } from "@/lib/constants/chat";
import { CHAT_MODEL_ID } from "@/lib/ai/gemini";
import type { BoardingHouseMatch, FacilityMatch, EventMatch } from "@/lib/types/chat";
import {
  buildChatFallbackContent,
  getFallbackCampusNotice,
  getGenerationErrorMetadata,
  getProviderErrorStatus,
  IncompleteChatGenerationError,
  shouldFallbackForChatError,
  type GenerationRunMetadata,
} from "@/lib/ai/chat-fallback";

type HistoryEntry = { role: "user" | "assistant"; content: string };
type ChatContext = {
  previousQueries: string[];
  conversationHistory: HistoryEntry[];
  summary?: string;
};
type BoardingHouseRef = { listingId: string; name: string };
type FinalChatPayload = {
  content: string;
  facilities?: FacilityMatch[];
  events?: EventMatch[];
  boardingHouses?: BoardingHouseMatch[];
  followUp?: string | null;
  followUps?: string[];
  cacheRefs?: {
    facilities?: CachedFacilityRef[];
    promptFacilityDeps?: CachedPromptFacilityDep[];
    events?: CachedEventRef[];
    eventSetHash?: string;
    boardingHouses?: BoardingHouseRef[];
  };
  cacheEligible?: boolean;
  operations?: FindLocationOperations;
  cachedModel?: string;
  requestTime?: Date;
  turnId?: string;
  feedbackToken?: string;
  requestId?: string;
};
const encoder = new TextEncoder();

class GroundingValidationError extends Error {
  constructor(readonly operations: FindLocationOperations) {
    super("Grounding validation failed");
    this.name = "GroundingValidationError";
  }
}

function normalizeFollowUps(
  followUp?: string | null,
  followUps?: readonly string[],
): { followUp?: string | null; followUps?: string[] } {
  const normalized: string[] = [];
  const seen = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    const trimmed = value.trim().slice(0, 120);
    if (trimmed.length < 2) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    normalized.push(trimmed);
  };
  for (const item of followUps ?? []) add(item);
  add(followUp);
  const bounded = normalized.slice(0, 3);
  if (bounded.length === 0) return {};
  return {
    followUp: bounded[0],
    followUps: bounded,
  };
}

function attachTurnCredential(
  payload: FinalChatPayload,
  session: ChatTurnSession,
): FinalChatPayload {
  return {
    ...payload,
    turnId: session.identity.turnId,
    feedbackToken: session.identity.feedbackToken,
    requestId: session.identity.requestId,
  };
}

function clientPayload(payload: FinalChatPayload) {
  return {
    content: payload.content,
    facilities: payload.facilities,
    events: payload.events,
    boardingHouses: payload.boardingHouses,
    ...(payload.followUp !== undefined ? { followUp: payload.followUp } : {}),
    ...(payload.followUps !== undefined ? { followUps: payload.followUps } : {}),
    turnId: payload.turnId,
    feedbackToken: payload.feedbackToken,
    requestId: payload.requestId,
  };
}

function payloadRecordIds(payload: FinalChatPayload): string[] {
  return [
    ...(payload.cacheRefs?.facilities ?? []).map(({ facilityId }) => `facility:${facilityId}`),
    ...(payload.cacheRefs?.events ?? []).map(({ eventId }) => `event:${eventId}`),
    ...(payload.cacheRefs?.boardingHouses ?? []).map(({ listingId }) => `boarding:${listingId}`),
  ];
}

async function finalizeTurn(
  session: ChatTurnSession,
  payload: FinalChatPayload | undefined,
  outcome: ChatOutcome,
  options: {
    validationStatus?: ChatValidationStatus;
    validationReasons?: string[];
    cacheState?: string;
    errorClass?: string;
    generation?: GenerationRunMetadata;
  } = {},
) {
  const operations = payload?.operations;
  const generation = operations?.generation ?? options.generation;
  const usage = generation?.usageMetadata;
  const metadata =
    usage?.totalTokenCount !== undefined
      ? { totalTokens: usage.totalTokenCount }
      : undefined;

  await session.finalize({
    assistantMessage: payload?.content,
    outcome,
    selectedModel: generation?.selectedModel ?? payload?.cachedModel,
    attemptCount: generation?.attemptCount ?? 0,
    inputTokens: usage?.promptTokenCount,
    outputTokens: usage?.candidatesTokenCount,
    validationStatus: options.validationStatus ?? operations?.grounding.outcome ?? "pass",
    validationReasons: options.validationReasons ?? operations?.grounding.reasonCodes ?? [],
    retrievedRecordIds: operations?.retrievedRecordIds ?? (payload ? payloadRecordIds(payload) : []),
    cacheState: options.cacheState,
    errorClass: options.errorClass,
    ...(metadata ? { metadata } : {}),
  });
}

function classifyChatError(error: unknown) {
  if (error instanceof GroundingValidationError) return "validation_error";
  if (error instanceof IncompleteChatGenerationError) return "provider_incomplete";
  const status = getProviderErrorStatus(error);
  if (status === 429) return "provider_quota";
  if (status === 504 || status === 408) return "provider_timeout";
  if (status === 502 || status === 503) return "provider_unavailable";
  if (status === 500) return "provider_error";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("grounding") || message.includes("validation")) return "validation_error";
  if (message.includes("timeout") || message.includes("timed out") || message.includes("etimedout")) {
    return "provider_timeout";
  }
  if (message.includes("429") || message.includes("quota")) return "provider_quota";
  if (message.includes("rate limit")) return "provider_rate_limit";
  if (
    message.includes("network") ||
    message.includes("unavailable") ||
    message.includes("overloaded") ||
    message.includes("bad gateway") ||
    message.includes("econnrefused") ||
    message.includes("econnreset") ||
    message.includes("fetch failed")
  ) {
    return "provider_unavailable";
  }
  return "provider_error";
}

type ChatFailureDecision =
  | { kind: "validation_failed"; errorClass: string }
  | { kind: "static_fallback"; errorClass: string }
  | { kind: "error"; errorClass: string; userMessage: string; statusCode: number };

function classifyChatFailure(error: unknown): ChatFailureDecision {
  const errorClass = classifyChatError(error);
  if (error instanceof GroundingValidationError) {
    return { kind: "validation_failed", errorClass: "validation_error" };
  }
  if (shouldFallbackForChatError(error)) {
    return { kind: "static_fallback", errorClass };
  }

  const errorMessage = error instanceof Error ? error.message : "Unknown error";
  let userMessage = "Sorry, I encountered an error. Please try again.";
  let statusCode = 500;

  if (errorMessage.includes("429") || errorMessage.includes("quota") || errorMessage.includes("Too Many Requests")) {
    userMessage = "I'm currently experiencing high traffic. Please wait a moment and try again.";
    statusCode = 429;
  } else if (errorMessage.includes("rate limit") || errorMessage.includes("Max retries")) {
    userMessage = "Too many requests right now. Please try again in a few seconds.";
    statusCode = 429;
  } else if (errorMessage.includes("timeout") || errorMessage.includes("ETIMEDOUT")) {
    userMessage = "The request timed out. Please try again.";
    statusCode = 504;
  } else if (errorMessage.includes("network") || errorMessage.includes("ECONNREFUSED")) {
    userMessage = "Network connection issue. Please check your connection and try again.";
    statusCode = 503;
  }

  return { kind: "error", errorClass, userMessage, statusCode };
}

type SseStreamState = { closed: boolean; signal: AbortSignal };
const sseStreamStates = new WeakMap<ReadableStreamDefaultController<Uint8Array>, SseStreamState>();

function createSseResponse(
  start: (
    controller: ReadableStreamDefaultController<Uint8Array>,
    streamSignal: AbortSignal,
  ) => Promise<void> | void,
  requestSignal?: AbortSignal,
) {
  const streamAbort = new AbortController();
  const abortStream = () => {
    if (!streamAbort.signal.aborted) {
      streamAbort.abort(
        requestSignal?.reason ?? new DOMException("Stream cancelled", "AbortError"),
      );
    }
  };
  if (requestSignal) {
    if (requestSignal.aborted) {
      abortStream();
    } else {
      requestSignal.addEventListener("abort", abortStream, { once: true });
    }
  }
  const cleanup = () => {
    requestSignal?.removeEventListener("abort", abortStream);
  };
  const state: SseStreamState = { closed: false, signal: streamAbort.signal };
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      sseStreamStates.set(controller, state);
      try {
        await start(controller, streamAbort.signal);
      } finally {
        cleanup();
      }
    },
    cancel() {
      state.closed = true;
      abortStream();
      cleanup();
    },
  });

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

function enqueueSse(
  controller: ReadableStreamDefaultController<Uint8Array>,
  data: unknown,
  signal?: AbortSignal,
): boolean {
  const state = sseStreamStates.get(controller);
  if (state?.closed || state?.signal.aborted || signal?.aborted) return false;
  try {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
    if (state?.closed || state?.signal.aborted || signal?.aborted) return false;
    return true;
  } catch {
    if (state) state.closed = true;
    return false;
  }
}

function closeSse(controller: ReadableStreamDefaultController<Uint8Array>) {
  const state = sseStreamStates.get(controller);
  if (state?.closed) {
    return;
  }
  try {
    if (!state?.signal.aborted) {
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
    }
    controller.close();
  } catch {
    // A disconnected client may already have canceled or closed the stream.
  } finally {
    if (state) state.closed = true;
  }
}

function getPreviousQueries(history: unknown): string[] {
  if (!Array.isArray(history)) return [];

  return history
    .filter(
      (entry): entry is HistoryEntry =>
        entry?.role === "user" && typeof entry.content === "string"
    )
    .map((entry) => entry.content)
    .filter(Boolean)
    .slice(-CHAT_HISTORY.MAX_CONTEXT_MESSAGES);
}

function getConversationHistory(history: unknown): HistoryEntry[] {
  if (!Array.isArray(history)) return [];

  return history
    .filter(
      (entry): entry is HistoryEntry =>
        (entry?.role === "user" || entry?.role === "assistant") &&
        typeof entry.content === "string" &&
        entry.content.trim().length > 0
    )
    .slice(-CHAT_HISTORY.MAX_CONTEXT_MESSAGES);
}

function getConversationSummary(summary: unknown): string | undefined {
  if (typeof summary !== "string") return undefined;
  const normalized = summary.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.slice(0, CHAT_HISTORY.MAX_CONTEXT_SUMMARY_CHARS);
}

async function resolveFacilityMatchesWithLive(
  facilities: Array<{ facilityId: string; name: string }> | undefined,
  extraIds: readonly string[] = [],
): Promise<{
  matches: FacilityMatch[];
  liveById: Map<string, FacilityMatch["facility"]>;
  lookupAvailable: boolean;
}> {
  const ids = Array.from(
    new Set([
      ...(facilities ?? []).map((f) => f.facilityId),
      ...extraIds,
    ]),
  );
  if (ids.length === 0) {
    return { matches: [], liveById: new Map(), lookupAvailable: true };
  }

  let result: Awaited<ReturnType<typeof getFacilitiesByIds>>;
  try {
    result = await getFacilitiesByIds({ ids });
  } catch {
    return { matches: [], liveById: new Map(), lookupAvailable: false };
  }

  if (result.error || !Array.isArray(result.data)) {
    return { matches: [], liveById: new Map(), lookupAvailable: false };
  }

  const liveById = new Map(result.data.map((item) => [item.id, item]));
  const matches = (facilities ?? [])
    .map((facility) => {
      const fullFacility = liveById.get(facility.facilityId);
      if (!fullFacility) return null;

      return {
        facility: fullFacility,
        matchReason: "",
        confidence: 1,
      };
    })
    .filter(Boolean) as FacilityMatch[];

  return { matches, liveById, lookupAvailable: true };
}

async function resolveFacilityMatches(
  facilities: Array<{ facilityId: string; name: string }> | undefined
): Promise<FacilityMatch[]> {
  const { matches } = await resolveFacilityMatchesWithLive(facilities);
  return matches;
}

type CanonicalEventSnapshot = {
  id: string;
  title: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  locationId?: string | null;
  locationText?: string | null;
  category: string;
};

async function resolveEventMatchesWithCanonical(
  events: Array<{
    eventId: string;
    title: string;
    startTime: string;
    endTime: string;
    locationId?: string;
    locationText?: string;
    category: string;
  }> | undefined,
  requestTime: Date,
  options: { loadCanonicalWhenEmpty?: boolean } = {},
): Promise<{
  matches: EventMatch[];
  canonicalById: Map<string, CanonicalEventSnapshot>;
  canonicalAvailable: boolean;
}> {
  const hasEvents = Boolean(events?.length);
  if (!hasEvents && !options.loadCanonicalWhenEmpty) {
    return { matches: [], canonicalById: new Map(), canonicalAvailable: false };
  }
  const nextWeek = new Date(requestTime.getTime() + 7 * 24 * 60 * 60 * 1000);
  let result: Awaited<ReturnType<typeof getEventsCached>>;
  try {
    result = await getEventsCached({ startDate: requestTime, endDate: nextWeek });
  } catch {
    return { matches: [], canonicalById: new Map(), canonicalAvailable: false };
  }

  if (result.error || !Array.isArray(result.data)) {
    return { matches: [], canonicalById: new Map(), canonicalAvailable: false };
  }

  const canonicalById = new Map<string, CanonicalEventSnapshot>(
    result.data.map((event) => [event.id, event]),
  );

  if (!hasEvents || !events) {
    return { matches: [], canonicalById, canonicalAvailable: true };
  }

  const matches = events.flatMap((event) => {
    const current = canonicalById.get(event.eventId);
    if (
      !current ||
      current.title !== event.title ||
      current.startTime !== event.startTime ||
      current.endTime !== event.endTime ||
      (event.locationId !== undefined &&
        (current.locationId ?? undefined) !== (event.locationId ?? undefined)) ||
      (current.locationText ?? undefined) !== (event.locationText ?? undefined) ||
      current.category !== event.category
    ) {
      return [];
    }
    return [{
      eventId: current.id,
      title: current.title,
      startTime: current.startTime,
      endTime: current.endTime,
      ...(current.locationId ? { locationId: current.locationId } : {}),
      locationText: current.locationText ?? undefined,
      category: current.category,
    }];
  });

  return { matches, canonicalById, canonicalAvailable: true };
}

async function resolveBoardingHouseMatches(
  boardingHouses: BoardingHouseRef[] | undefined
): Promise<BoardingHouseMatch[]> {
  if (!boardingHouses?.length) return [];

  const { data } = await getBoardingHousesForChatCached();
  if (!data) return [];

  const byId = new Map(data.map((listing) => [listing.id, listing]));
  const seen = new Set<string>();
  const resolved: BoardingHouseMatch[] = [];

  for (const ref of boardingHouses) {
    if (seen.has(ref.listingId)) continue;
    const listing = byId.get(ref.listingId);
    if (!listing) continue;
    seen.add(ref.listingId);
    resolved.push({
      listingId: listing.id,
      name: listing.name,
      slug: listing.slug,
      priceMin: listing.priceMin,
      priceMax: listing.priceMax,
      availableSlots: listing.availableSlots,
      walkingMinutesToCampusGate: listing.walkingMinutesToCampusGate,
    });
  }

  return resolved;
}

function deriveContextualFollowUps(input: {
  facilities?: readonly FacilityMatch[];
  events?: readonly EventMatch[];
  boardingHouses?: readonly BoardingHouseMatch[];
}): string[] {
  const suggestions: string[] = [];
  const primaryFacility = input.facilities?.[0]?.facility;
  const secondFacility = input.facilities?.[1]?.facility;
  const primaryEvent = input.events?.[0];
  const primaryBoarding = input.boardingHouses?.[0];
  const secondBoarding = input.boardingHouses?.[1];

  if (primaryFacility?.name) {
    suggestions.push(`How do I walk to ${primaryFacility.name}?`);
    if (secondFacility?.name && secondFacility.name !== primaryFacility.name) {
      suggestions.push(`How do I get from ${primaryFacility.name} to ${secondFacility.name}?`);
    } else {
      suggestions.push(`Are there comfort rooms or food stalls near ${primaryFacility.name}?`);
    }
  }

  if (primaryEvent) {
    if (primaryEvent.locationText) {
      suggestions.push(`Where is ${primaryEvent.locationText}?`);
    }
    suggestions.push("What other campus events are coming up this week?");
  }

  if (primaryBoarding?.name) {
    suggestions.push(`How far is ${primaryBoarding.name} from the VSU Main Gate?`);
    if (secondBoarding?.name && secondBoarding.name !== primaryBoarding.name) {
      suggestions.push(`Compare ${primaryBoarding.name} and ${secondBoarding.name}`);
    } else {
      suggestions.push("Show more boarding houses near VSU campus");
    }
  }

  if (suggestions.length === 0) {
    suggestions.push(
      "Where is the Registrar's Office?",
      "What campus events are coming up this week?",
      "Boarding houses under ₱3,000?",
    );
  }

  return normalizeFollowUps(undefined, suggestions).followUps ?? [];
}

async function buildCachedFinalPayload(
  cacheHit: ChatAnswerCacheHit,
  requestTime: Date,
): Promise<FinalChatPayload | null> {
  if (shouldBypassAnswerCacheForPayload(cacheHit)) {
    return null;
  }

  const promptFacilityDeps = cacheHit.promptFacilityDeps ?? [];
  const promptFacilityDepIds = promptFacilityDeps.map((dep) => dep.facilityId);
  const needsFacilityCheck =
    (cacheHit.facilities?.length ?? 0) > 0 || promptFacilityDeps.length > 0;

  const [
    {
      matches: facilities,
      liveById: liveFacilitiesById,
      lookupAvailable: facilitiesLookupAvailable,
    },
    {
      matches: events,
      canonicalById: canonicalEventsById,
      canonicalAvailable: eventsCanonicalAvailable,
    },
  ] = await Promise.all([
    resolveFacilityMatchesWithLive(cacheHit.facilities, promptFacilityDepIds),
    resolveEventMatchesWithCanonical(cacheHit.events, requestTime, {
      loadCanonicalWhenEmpty: true,
    }),
  ]);

  if (
    !eventsCanonicalAvailable ||
    (needsFacilityCheck && !facilitiesLookupAvailable)
  ) {
    return null;
  }

  const liveEventSetHash = computeEventSetHash(
    Array.from(canonicalEventsById.values()),
  );
  if (
    typeof cacheHit.eventSetHash !== "string" ||
    cacheHit.eventSetHash.length === 0 ||
    cacheHit.eventSetHash !== liveEventSetHash
  ) {
    return null;
  }

  if (
    (cacheHit.facilities ?? []).some((ref) => {
      const liveFacility = liveFacilitiesById.get(ref.facilityId);
      if (!liveFacility) return true;
      if (typeof ref.factHash !== "string" || ref.factHash.length === 0) {
        return true;
      }
      return ref.factHash !== computeFacilityFactHash(liveFacility);
    })
  ) {
    return null;
  }

  if (
    promptFacilityDeps.some((dep) => {
      const liveFacility = liveFacilitiesById.get(dep.facilityId);
      if (!liveFacility) return true;
      if (typeof dep.factHash !== "string" || dep.factHash.length === 0) {
        return true;
      }
      return dep.factHash !== computeFacilityFactHash(liveFacility);
    })
  ) {
    return null;
  }

  const resolvedEventIds = new Set(events.map((match) => match.eventId));
  if (
    (cacheHit.events ?? []).some((ref) => {
      if (!resolvedEventIds.has(ref.eventId)) return true;
      const liveEvent = canonicalEventsById.get(ref.eventId);
      if (!liveEvent) return true;
      if (typeof ref.factHash !== "string" || ref.factHash.length === 0) {
        return true;
      }
      return ref.factHash !== computeEventFactHash(liveEvent);
    })
  ) {
    return null;
  }

  const storedFollowUps = normalizeFollowUps(cacheHit.followUp, cacheHit.followUps);
  const followUpFields = storedFollowUps.followUps?.length
    ? storedFollowUps
    : normalizeFollowUps(
        undefined,
        deriveContextualFollowUps({ facilities, events }),
      );

  return {
    content: cacheHit.content,
    facilities: facilities.length > 0 ? facilities : undefined,
    events: events.length > 0 ? events : undefined,
    boardingHouses: undefined,
    ...followUpFields,
    cacheRefs: {
      facilities: cacheHit.facilities,
      ...(promptFacilityDeps.length > 0 ? { promptFacilityDeps } : {}),
      events: cacheHit.events,
      eventSetHash: cacheHit.eventSetHash,
      boardingHouses: undefined,
    },
    cachedModel: cacheHit.model,
    requestTime,
  };
}

function hasPromptFacilityDriftOrMismatch(
  promptFacts: FindLocationPromptFacts,
  facilityId: string,
  liveFacility: FacilityMatch["facility"],
): boolean {
  const snapshot = promptFacts.facilitySnapshots?.[facilityId];
  if (snapshot) {
    return hasFacilityPromptDrift(snapshot, liveFacility);
  }
  const promptHash = promptFacts.facilityFactHashes[facilityId];
  if (!promptHash) {
    return true;
  }
  return (
    promptHash !== computeFacilityPromptFactHash(liveFacility) &&
    promptHash !== computeFacilityFactHash(liveFacility)
  );
}

function isLivePayloadCacheEligible(input: {
  emittedFacilities?: readonly { facilityId: string; name: string }[];
  resolvedFacilitiesById: ReadonlyMap<string, FacilityMatch["facility"]>;
  facilitiesLookupAvailable: boolean;
  emittedEvents?: readonly { eventId: string }[];
  resolvedEvents: readonly EventMatch[];
  canonicalEventsById: ReadonlyMap<string, CanonicalEventSnapshot>;
  eventsCanonicalAvailable: boolean;
  emittedBoardingHouses?: readonly BoardingHouseRef[];
  resolvedBoardingHouses: readonly BoardingHouseMatch[];
  operations: FindLocationOperations;
}): boolean {
  const {
    emittedFacilities,
    resolvedFacilitiesById,
    facilitiesLookupAvailable,
    emittedEvents,
    resolvedEvents,
    canonicalEventsById,
    eventsCanonicalAvailable,
    emittedBoardingHouses,
    resolvedBoardingHouses,
    operations,
  } = input;

  if (!facilitiesLookupAvailable || !eventsCanonicalAvailable) {
    return false;
  }

  if (
    shouldBypassAnswerCacheForPayload({
      boardingHouses: emittedBoardingHouses,
      retrievedRecordIds: operations.retrievedRecordIds,
      hasBoardingHouseContext: operations.promptFacts?.hasBoardingHouseContext,
    }) ||
    shouldBypassAnswerCacheForPayload({ boardingHouses: resolvedBoardingHouses })
  ) {
    return false;
  }

  const promptFacts = operations.promptFacts;
  const promptFacilityIds = promptFacts
    ? Array.from(
        new Set([
          ...Object.keys(promptFacts.facilityFactHashes),
          ...Object.keys(promptFacts.facilitySnapshots ?? {}),
        ]),
      )
    : [];

  // Skip caching cardless prose when mutable facility or event prompt context was supplied,
  // because future cache hits cannot track or invalidate edits without persisted entity refs.
  const hasPromptFacilities =
    promptFacilityIds.length > 0 ||
    operations.retrievedRecordIds.some((id) => id.startsWith("facility:"));
  if (hasPromptFacilities && (emittedFacilities?.length ?? 0) === 0) {
    return false;
  }

  const hasPromptEvents =
    (promptFacts?.events.length ?? 0) > 0 ||
    operations.retrievedRecordIds.some((id) => id.startsWith("event:"));
  if (hasPromptEvents && (emittedEvents?.length ?? 0) === 0) {
    return false;
  }

  for (const ref of emittedFacilities ?? []) {
    const hydrated = resolvedFacilitiesById.get(ref.facilityId);
    if (!hydrated) {
      return false;
    }

    if (promptFacts) {
      if (hasPromptFacilityDriftOrMismatch(promptFacts, ref.facilityId, hydrated)) {
        return false;
      }
    } else if (ref.name !== hydrated.name) {
      return false;
    }
  }

  if (promptFacts) {
    for (const facilityId of promptFacilityIds) {
      const hydrated = resolvedFacilitiesById.get(facilityId);
      if (!hydrated) {
        return false;
      }
      if (hasPromptFacilityDriftOrMismatch(promptFacts, facilityId, hydrated)) {
        return false;
      }
    }
  }

  const resolvedEventIds = new Set(resolvedEvents.map((event) => event.eventId));
  for (const ref of emittedEvents ?? []) {
    if (!resolvedEventIds.has(ref.eventId)) {
      return false;
    }
  }

  if (promptFacts) {
    const promptEventsById = new Map(
      promptFacts.events.map((event) => [event.eventId, event]),
    );
    if (promptEventsById.size !== canonicalEventsById.size) {
      return false;
    }
    for (const ref of emittedEvents ?? []) {
      if (!promptEventsById.has(ref.eventId)) {
        return false;
      }
    }
    for (const [eventId, promptEventHash] of Object.entries(
      promptFacts.eventFactHashes ?? {},
    )) {
      const liveEvent = canonicalEventsById.get(eventId);
      if (!liveEvent || promptEventHash !== computeEventFactHash(liveEvent)) {
        return false;
      }
    }
    for (const promptEvent of promptFacts.events) {
      const liveEvent = canonicalEventsById.get(promptEvent.eventId);
      if (
        !liveEvent ||
        liveEvent.title !== promptEvent.title ||
        liveEvent.startTime !== promptEvent.startTime ||
        liveEvent.endTime !== promptEvent.endTime ||
        (liveEvent.locationId ?? undefined) !== (promptEvent.locationId ?? undefined) ||
        (liveEvent.locationText ?? undefined) !== (promptEvent.locationText ?? undefined) ||
        liveEvent.category !== promptEvent.category
      ) {
        return false;
      }
      if (
        promptFacts.eventDescriptions &&
        Object.prototype.hasOwnProperty.call(
          promptFacts.eventDescriptions,
          promptEvent.eventId,
        )
      ) {
        const promptDescription = promptFacts.eventDescriptions[promptEvent.eventId] ?? null;
        const liveDescription = liveEvent.description ?? null;
        if (promptDescription !== liveDescription) {
          return false;
        }
      }
      const promptEventHash = promptFacts.eventFactHashes?.[promptEvent.eventId];
      if (promptEventHash && promptEventHash !== computeEventFactHash(liveEvent)) {
        return false;
      }
    }
  }

  return true;
}

async function buildFinalChatPayload(
  message: string,
  context: ChatContext,
  requestTime: Date,
  abortSignal?: AbortSignal,
): Promise<FinalChatPayload> {
  const { output: result, operations } = await executeFindLocation(
    { query: message, context },
    { abortSignal, requestTime },
  );

  const promptFacilityIds = operations.promptFacts
    ? Array.from(
        new Set([
          ...Object.keys(operations.promptFacts.facilityFactHashes),
          ...Object.keys(operations.promptFacts.facilitySnapshots ?? {}),
        ]),
      )
    : [];

  const {
    matches,
    liveById: resolvedFacilitiesById,
    lookupAvailable: facilitiesLookupAvailable,
  } = await resolveFacilityMatchesWithLive(result.facilities, promptFacilityIds);
  const {
    matches: eventMatches,
    canonicalById: canonicalEventsById,
    canonicalAvailable: eventsCanonicalAvailable,
  } = await resolveEventMatchesWithCanonical(result.events, requestTime, {
    loadCanonicalWhenEmpty: true,
  });
  const liveEventSetHash = eventsCanonicalAvailable
    ? computeEventSetHash(Array.from(canonicalEventsById.values()))
    : undefined;
  const boardingHouseMatches = await resolveBoardingHouseMatches(result.boardingHouses);
  const followUpFields = normalizeFollowUps(result.followUp, result.followUps);
  const facilityCacheRefs: CachedFacilityRef[] | undefined = result.facilities?.map((ref) => {
    const resolvedFacility = resolvedFacilitiesById.get(ref.facilityId);
    if (!resolvedFacility) {
      return { facilityId: ref.facilityId, name: ref.name };
    }
    return {
      facilityId: ref.facilityId,
      name: ref.name,
      factHash: computeFacilityFactHash(resolvedFacility),
    };
  });
  const resolvedPromptFacilityDeps: CachedPromptFacilityDep[] = promptFacilityIds
    .slice()
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap((facilityId) => {
      const resolvedFacility = resolvedFacilitiesById.get(facilityId);
      if (!resolvedFacility) return [];
      return [
        {
          facilityId,
          factHash: computeFacilityFactHash(resolvedFacility),
        },
      ];
    });
  const promptFacilityDeps =
    facilitiesLookupAvailable &&
    resolvedPromptFacilityDeps.length > 0 &&
    resolvedPromptFacilityDeps.length === promptFacilityIds.length
      ? resolvedPromptFacilityDeps
      : undefined;
  const eventCacheRefs: CachedEventRef[] | undefined =
    eventMatches.length > 0
      ? eventMatches.map((match) => {
          const canonical = canonicalEventsById.get(match.eventId);
          return canonical
            ? { ...match, factHash: computeEventFactHash(canonical) }
            : { ...match };
        })
      : undefined;
  const cacheEligible = isLivePayloadCacheEligible({
    emittedFacilities: result.facilities,
    resolvedFacilitiesById,
    facilitiesLookupAvailable,
    emittedEvents: result.events,
    resolvedEvents: eventMatches,
    canonicalEventsById,
    eventsCanonicalAvailable,
    emittedBoardingHouses: result.boardingHouses,
    resolvedBoardingHouses: boardingHouseMatches,
    operations,
  });

  return {
    content: result.response,
    facilities: matches.length > 0 ? matches : undefined,
    events: eventMatches.length > 0 ? eventMatches : undefined,
    boardingHouses: boardingHouseMatches.length > 0 ? boardingHouseMatches : undefined,
    ...followUpFields,
    cacheRefs: {
      facilities: facilityCacheRefs,
      ...(promptFacilityDeps ? { promptFacilityDeps } : {}),
      events: eventCacheRefs,
      eventSetHash: liveEventSetHash,
      boardingHouses: result.boardingHouses,
    },
    cacheEligible,
    operations,
    requestTime,
  };
}

async function buildStaticFallbackPayload(message: string): Promise<FinalChatPayload> {
  const campusNotice = getFallbackCampusNotice(message);
  if (campusNotice) return { content: campusNotice, cacheRefs: { facilities: [] } };

  const { data } = await getFacilitiesForChatCached();
  const facilityRefs = data ? findFallbackFacilityRefs(message, data) : [];
  const facilities = await resolveFacilityMatches(facilityRefs);

  return {
    content: buildChatFallbackContent(message),
    facilities: facilities.length > 0 ? facilities : undefined,
    events: undefined,
    boardingHouses: undefined,
    cacheRefs: { facilities: facilityRefs },
  };
}

function isContextFreeQuestion(context: ChatContext): boolean {
  return context.conversationHistory.length === 0 && !context.summary;
}

async function cacheSuccessfulFinalPayload(
  questionHash: string,
  question: string,
  payload: FinalChatPayload
) {
  if (payload.cacheEligible === false) {
    return;
  }
  if (payload.operations && payload.operations.grounding.outcome !== "pass") {
    return;
  }
  if (
    shouldBypassAnswerCacheForPayload({
      boardingHouses: payload.cacheRefs?.boardingHouses,
      retrievedRecordIds: payload.operations?.retrievedRecordIds,
      hasBoardingHouseContext: payload.operations?.promptFacts?.hasBoardingHouseContext,
    }) ||
    shouldBypassAnswerCacheForPayload({ boardingHouses: payload.boardingHouses })
  ) {
    return;
  }
  await upsertCachedChatAnswer(
    questionHash,
    {
      question,
      content: payload.content,
      facilities: payload.cacheRefs?.facilities,
      ...(payload.cacheRefs?.promptFacilityDeps
        ? { promptFacilityDeps: payload.cacheRefs.promptFacilityDeps }
        : {}),
      events: payload.cacheRefs?.events,
      eventSetHash: payload.cacheRefs?.eventSetHash,
      boardingHouses: payload.cacheRefs?.boardingHouses,
      model: payload.operations?.generation?.selectedModel ?? CHAT_MODEL_ID,
    },
    payload.requestTime ?? new Date(),
  );
}

export async function POST(request: Request) {
  const requestTime = new Date();
  let fallbackQuery = "";
  let turnSession: ChatTurnSession | undefined;

  try {
    const parsed = await parseChatRequest(request);
    const injectionSignals = detectPromptInjectionSignals(parsed.data.message);
    const session = createChatTurnSession({
      conversationId: parsed.data.conversationId,
      requestId: request.headers.get("x-request-id"),
      userMessage: parsed.data.message,
      injectionSignals,
    });
    turnSession = session;
    const clientIp = getTrustedClientIp(request.headers);
    const rateLimit = await consumeDurableChatRateLimit({
      subject: clientIp,
      costBytes: parsed.byteLength,
    });
    if (!rateLimit.allowed) {
      if (rateLimitedTurnAuditGate.shouldRecord(clientIp, rateLimit.retryAfterSeconds)) {
        await finalizeTurn(session, undefined, "rate_limited", {
          validationStatus: "pass",
          cacheState: "skipped",
        });
      }
      return NextResponse.json(
        { error: rateLimit.message },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        },
      );
    }

    const { message, streaming, history, summary: requestedSummary } = parsed.data;
    fallbackQuery = message;

    const previousQueries = getPreviousQueries(history);
    const conversationHistory = getConversationHistory(history);
    const summary = getConversationSummary(requestedSummary);
    const context = { previousQueries, conversationHistory, summary };
    if (process.env.CHAT_LLM_ENABLED?.trim().toLowerCase() === "false") {
      const payload = attachTurnCredential(await buildStaticFallbackPayload(message), session);
      session.markFirstToken();
      await finalizeTurn(session, payload, "disabled_fallback", {
        validationStatus: "pass",
        cacheState: "disabled",
      });
      if (streaming) {
        return createSseResponse((controller, streamSignal) => {
          enqueueSse(controller, { type: "chunk", content: payload.content }, streamSignal);
          enqueueSse(controller, { type: "final", ...clientPayload(payload) }, streamSignal);
          closeSse(controller);
        }, request.signal);
      }
      return NextResponse.json(clientPayload(payload), { headers: { "Cache-Control": "no-store" } });
    }
    const contextFreeQuestion =
      injectionSignals.length === 0 &&
      isContextFreeQuestion(context) &&
      isChatAnswerCacheEligible(message);
    const questionHash = contextFreeQuestion ? getChatQuestionHash(message, AI_RELEASE_ID, requestTime) : "";
    const cacheHit = contextFreeQuestion ? await getCachedChatAnswer(questionHash) : null;

    if (cacheHit) {
      const cachedPayload = await buildCachedFinalPayload(cacheHit, requestTime);
      if (cachedPayload) {
        const payload = attachTurnCredential(cachedPayload, session);
        session.markFirstToken();
        await finalizeTurn(session, payload, "cached", { cacheState: "hit" });

        if (streaming) {
          return createSseResponse((controller, streamSignal) => {
            enqueueSse(controller, { type: "chunk", content: payload.content }, streamSignal);
            enqueueSse(controller, { type: "final", ...clientPayload(payload) }, streamSignal);
            closeSse(controller);
          }, request.signal);
        }

        return NextResponse.json(clientPayload(payload), { headers: { "Cache-Control": "no-store" } });
      }
    }

    if (streaming) {
      return createSseResponse(async (controller, streamSignal) => {
        let deliveredFinal = false;
        try {
          const generatedPayload = await buildFinalChatPayload(message, context, requestTime, streamSignal);
          if (streamSignal.aborted) {
            await finalizeTurn(session, undefined, "error", {
              validationStatus: "warn",
              validationReasons: ["request_aborted"],
              cacheState: "miss",
              errorClass: "request_aborted",
              generation: generatedPayload.operations?.generation,
            });
            return;
          }
          if (generatedPayload.operations?.grounding.outcome === "fail") {
            throw new GroundingValidationError(generatedPayload.operations);
          }
          const payload = attachTurnCredential(generatedPayload, session);

          session.markFirstToken();
          enqueueSse(controller, { type: "chunk", content: payload.content }, streamSignal);
          deliveredFinal = enqueueSse(
            controller,
            { type: "final", ...clientPayload(payload) },
            streamSignal,
          );
          if (!deliveredFinal) {
            await finalizeTurn(session, undefined, "error", {
              validationStatus: "warn",
              validationReasons: ["request_aborted"],
              cacheState: "miss",
              errorClass: "request_aborted",
              generation: payload.operations?.generation,
            });
            return;
          }
          await finalizeTurn(session, payload, "live", { cacheState: "miss" });
          if (contextFreeQuestion) {
            await cacheSuccessfulFinalPayload(questionHash, message, payload);
          }
        } catch (error) {
          if (deliveredFinal) return;
          const failedGeneration = getGenerationErrorMetadata(error);
          if (streamSignal.aborted || request.signal.aborted) {
            await finalizeTurn(session, undefined, "error", {
              validationStatus: "warn",
              validationReasons: ["request_aborted"],
              cacheState: "miss",
              errorClass: "request_aborted",
              generation: failedGeneration,
            });
            return;
          }

          const decision = classifyChatFailure(error);
          if (decision.kind !== "error") {
            const fallback = await buildStaticFallbackPayload(message);
            if (streamSignal.aborted || request.signal.aborted) {
              await finalizeTurn(session, undefined, "error", {
                validationStatus: "warn",
                validationReasons: ["request_aborted"],
                cacheState: "miss",
                errorClass: "request_aborted",
                generation: failedGeneration,
              });
              return;
            }
            const payload = attachTurnCredential(fallback, session);
            if (error instanceof GroundingValidationError) {
              payload.operations = error.operations;
            }
            session.markFirstToken();
            enqueueSse(controller, { type: "chunk", content: payload.content }, streamSignal);
            const deliveredFallback = enqueueSse(
              controller,
              { type: "final", ...clientPayload(payload) },
              streamSignal,
            );
            if (!deliveredFallback) {
              await finalizeTurn(session, undefined, "error", {
                validationStatus: "warn",
                validationReasons: ["request_aborted"],
                cacheState: "miss",
                errorClass: "request_aborted",
                generation: failedGeneration,
              });
              return;
            }
            const isValidationFailed = decision.kind === "validation_failed";
            if (isValidationFailed) {
              await finalizeTurn(session, payload, "validation_failed", {
                cacheState: "miss",
                errorClass: decision.errorClass,
                generation: failedGeneration,
              });
            } else {
              await finalizeTurn(session, payload, "static_fallback", {
                validationStatus: "warn",
                validationReasons: ["provider_fallback"],
                cacheState: "miss",
                errorClass: decision.errorClass,
                generation: failedGeneration,
              });
            }
            await notifyChatOpsAlert({
              outcome: isValidationFailed ? "validation_failed" : "static_fallback",
              errorClass: decision.errorClass,
              releaseId: AI_RELEASE_ID,
              requestId: session.identity.requestId,
            });
            return;
          }

          enqueueSse(controller, { type: "error", error: decision.userMessage }, streamSignal);
          await finalizeTurn(session, undefined, "error", {
            validationStatus: "fail",
            validationReasons: ["request_failed"],
            cacheState: "miss",
            errorClass: decision.errorClass,
            generation: failedGeneration,
          });
          await notifyChatOpsAlert({
            outcome: "error",
            errorClass: decision.errorClass,
            releaseId: AI_RELEASE_ID,
            requestId: session.identity.requestId,
          });
        } finally {
          closeSse(controller);
        }
      }, request.signal);
    }

    const generatedPayload = await buildFinalChatPayload(message, context, requestTime, request.signal);
    if (request.signal.aborted) {
      await finalizeTurn(session, undefined, "error", {
        validationStatus: "warn",
        validationReasons: ["request_aborted"],
        cacheState: "miss",
        errorClass: "request_aborted",
        generation: generatedPayload.operations?.generation,
      });
      return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
    }
    if (generatedPayload.operations?.grounding.outcome === "fail") {
      const fallbackPayload = attachTurnCredential({
        ...(await buildStaticFallbackPayload(message)),
        operations: generatedPayload.operations,
      }, session);
      session.markFirstToken();
      await finalizeTurn(session, fallbackPayload, "validation_failed", {
        cacheState: "miss",
        errorClass: "validation_error",
      });
      await notifyChatOpsAlert({
        outcome: "validation_failed",
        errorClass: "validation_error",
        releaseId: AI_RELEASE_ID,
        requestId: session.identity.requestId,
      });
      return NextResponse.json(clientPayload(fallbackPayload), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    const payload = attachTurnCredential(generatedPayload, session);
    session.markFirstToken();
    await finalizeTurn(session, payload, "live", { cacheState: "miss" });
    if (contextFreeQuestion) {
      await cacheSuccessfulFinalPayload(questionHash, message, payload);
    }

    return NextResponse.json(clientPayload(payload), { headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    if (error instanceof ChatRequestError) {
      return NextResponse.json(
        { error: error.publicMessage },
        {
          status: error.status,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const failedGeneration = getGenerationErrorMetadata(error);
    if (request.signal.aborted) {
      if (turnSession) {
        await finalizeTurn(turnSession, undefined, "error", {
          validationStatus: "warn",
          validationReasons: ["request_aborted"],
          cacheState: "miss",
          errorClass: "request_aborted",
          generation: failedGeneration,
        });
      }
      return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
    }

    console.error("Chat API request failed");

    const decision = classifyChatFailure(error);
    if (decision.kind === "static_fallback" || decision.kind === "validation_failed") {
      const fallbackPayload = turnSession
        ? attachTurnCredential(await buildStaticFallbackPayload(fallbackQuery), turnSession)
        : await buildStaticFallbackPayload(fallbackQuery);
      if (error instanceof GroundingValidationError) {
        fallbackPayload.operations = error.operations;
      }
      if (turnSession) {
        turnSession.markFirstToken();
        const fallbackOutcome = decision.kind === "validation_failed"
          ? "validation_failed"
          : "static_fallback";
        await finalizeTurn(turnSession, fallbackPayload, fallbackOutcome, {
          validationStatus: decision.kind === "validation_failed" ? undefined : "warn",
          validationReasons: decision.kind === "validation_failed"
            ? undefined
            : ["provider_fallback"],
          cacheState: "miss",
          errorClass: decision.errorClass,
          generation: failedGeneration,
        });
        await notifyChatOpsAlert({
          outcome: fallbackOutcome,
          errorClass: decision.errorClass,
          releaseId: AI_RELEASE_ID,
          requestId: turnSession.identity.requestId,
        });
      }
      return NextResponse.json(clientPayload(fallbackPayload), { headers: { "Cache-Control": "no-store" } });
    }

    if (turnSession) {
      await finalizeTurn(turnSession, undefined, "error", {
        validationStatus: "fail",
        validationReasons: ["request_failed"],
        cacheState: "miss",
        errorClass: decision.errorClass,
        generation: failedGeneration,
      });
      await notifyChatOpsAlert({
        outcome: "error",
        errorClass: decision.errorClass,
        releaseId: AI_RELEASE_ID,
        requestId: turnSession.identity.requestId,
      });
    }

    return NextResponse.json(
      { error: decision.userMessage },
      { status: decision.statusCode, headers: { "Cache-Control": "no-store" } }
    );
  }
}
