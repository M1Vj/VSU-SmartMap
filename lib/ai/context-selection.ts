import type { FacilityCategory } from "@/lib/types/facility";
import type { FacilityChatContext } from "@/lib/supabase/queries/facilities";
import type { LocationQuery } from "./schemas/location";

const STOP_WORDS = new Set([
  "a",
  "an",
  "ang",
  "are",
  "as",
  "at",
  "ba",
  "be",
  "building",
  "by",
  "campus",
  "do",
  "does",
  "find",
  "for",
  "from",
  "get",
  "go",
  "he",
  "how",
  "i",
  "if",
  "in",
  "is",
  "it",
  "ko",
  "me",
  "my",
  "near",
  "ng",
  "no",
  "of",
  "on",
  "or",
  "place",
  "rm",
  "room",
  "sa",
  "saan",
  "so",
  "the",
  "there",
  "this",
  "to",
  "up",
  "vsu",
  "we",
  "where",
  "with",
  "yung",
]);

const TERM_ALIASES: Record<string, string[]> = {
  admin: ["administration", "administrative"],
  canteen: ["cafeteria", "dining", "food", "kainan", "stall"],
  cr: ["bathroom", "comfort", "restroom", "toilet", "utility"],
  dorm: ["dormitory", "hall", "residential"],
  gym: ["gymnasium", "sports"],
  lib: ["library"],
  registrar: ["records", "registration", "enrollment"],
  usso: ["student", "services"],
};

const CATEGORY_TERMS: Record<FacilityCategory, string[]> = {
  academic: ["academic", "college", "class", "classroom", "lecture", "lab", "laboratory"],
  administrative: ["admin", "administration", "administrative"],
  research: ["research", "laboratory", "lab"],
  office: ["office", "registrar", "cashier", "usso", "services"],
  residential: ["residential", "housing"],
  dormitory: ["dorm", "dormitory", "hall"],
  lodging: ["guest", "guesthouse", "hostel", "lodging"],
  sports: ["gym", "gymnasium", "oval", "court", "sports"],
  dining: ["canteen", "cafeteria", "dining", "food", "kainan", "stall"],
  library: ["library", "lib", "books", "study"],
  medical: ["clinic", "hospital", "infirmary", "medical"],
  parking: ["parking", "park"],
  landmark: ["landmark", "gate", "entrance", "oval"],
  religious: ["chapel", "church", "religious"],
  utility: ["cr", "comfort", "restroom", "toilet", "bathroom", "utility"],
  commercial: ["print", "printing", "shop", "store", "market"],
  transportation: ["terminal", "transport", "shuttle"],
  atm: ["atm", "bank", "cash"],
  other: ["other"],
};

export function tokenizeForRetrieval(input: string): string[] {
  const baseTokens = input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));

  const expanded = new Set<string>();
  for (const token of baseTokens) {
    expanded.add(token);
    for (const alias of TERM_ALIASES[token] ?? []) {
      expanded.add(alias);
    }
  }

  return Array.from(expanded);
}

type FacilityScore = { score: number; strong: boolean };

function normalizeCode(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function rawQueryTokens(input: string): Set<string> {
  return new Set(
    input
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 2 && !STOP_WORDS.has(token)),
  );
}

function scoreFacility(
  facility: FacilityChatContext,
  query: string,
  tokens: readonly string[],
): FacilityScore {
  if (tokens.length === 0) return { score: 0, strong: false };

  const name = facility.name.toLowerCase();
  const code = facility.code?.toLowerCase();
  const normalizedCode = normalizeCode(code);
  const description = facility.description?.toLowerCase();
  const categoryTerms = CATEGORY_TERMS[facility.category] ?? [];
  const roomText = facility.rooms
    ?.map((room) => `${room.roomCode} ${room.name ?? ""}`)
    .join(" ")
    .toLowerCase();
  const queryCode = normalizeCode(query);
  const queryTokens = rawQueryTokens(query);
  const exactRoomCode = facility.rooms?.some((room) => {
    const roomCodes = [room.roomCode, room.roomCode.split("/")[0] ?? ""]
      .map(normalizeCode)
      .filter((roomCode) => roomCode.length >= 4);
    return roomCodes.some((roomCode) => queryCode.includes(roomCode));
  }) ?? false;
  const exactFacilityCode = Boolean(
    normalizedCode.length >= 2 &&
      !STOP_WORDS.has(normalizedCode) &&
      queryTokens.has(normalizedCode),
  );
  const normalizedName = name.replace(/[^a-z0-9]+/g, " ").trim();
  const exactName = normalizedName.length >= 4
    && query.toLowerCase().replace(/[^a-z0-9]+/g, " ").includes(normalizedName);

  const score = tokens.reduce((currentScore, token) => {
    const exactNameToken = name === token;
    const nameMatch = name.includes(token);
    const codeMatch = code === token || code?.includes(token);
    const roomMatch = roomText?.includes(token);
    const descriptionMatch = description?.includes(token);
    const categoryMatch = categoryTerms.includes(token);

    return (
      currentScore +
      (exactNameToken ? 30 : 0) +
      (codeMatch ? 24 : 0) +
      (roomMatch ? 22 : 0) +
      (nameMatch ? 12 : 0) +
      (categoryMatch ? 8 : 0) +
      (descriptionMatch ? 2 : 0)
    );
  }, 0);

  return {
    score: score + (exactRoomCode ? 160 : 0) + (exactFacilityCode ? 100 : 0) + (exactName ? 80 : 0),
    strong: exactRoomCode || exactFacilityCode || exactName,
  };
}

export function buildHistoryContextQuery(context?: LocationQuery["context"]): string {
  const recentUserTurns =
    context?.conversationHistory
      ?.filter((entry) => entry.role === "user")
      .slice(-2)
      .map((entry) => entry.content) ?? [];

  return [...recentUserTurns, context?.summary ?? ""].filter(Boolean).join(" ");
}

export function buildRetrievalQuery(
  query: string,
  context?: LocationQuery["context"]
): string {
  return [query, buildHistoryContextQuery(context)].filter(Boolean).join(" ");
}

type RankedFacility = {
  facility: FacilityChatContext;
  index: number;
  score: number;
  strong: boolean;
};

function compareRankedFacilities(a: RankedFacility, b: RankedFacility): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.facility.name.localeCompare(b.facility.name) || a.index - b.index;
}

function selectWithReservedSlots(ranked: RankedFacility[], limit: number): FacilityChatContext[] {
  if (limit <= 0 || ranked.length === 0) return [];
  const strongMatches = ranked.filter(({ strong }) => strong).sort(compareRankedFacilities);
  const otherMatches = ranked.filter(({ strong }) => !strong).sort(compareRankedFacilities);

  if (strongMatches.length === 0) {
    return otherMatches.slice(0, limit).map(({ facility }) => facility);
  }
  if (otherMatches.length === 0) {
    return strongMatches.slice(0, limit).map(({ facility }) => facility);
  }

  // Reserve slots for non-strong matches so multi-intent queries (e.g., "CR near Main Library")
  // retain both the exact landmark and secondary category/entity matches.
  const reservedOtherSlots =
    strongMatches.length + otherMatches.length <= limit
      ? otherMatches.length
      : limit >= 2
        ? Math.min(otherMatches.length, Math.max(1, Math.floor(limit / 3)))
        : 0;
  const primaryStrong = strongMatches.slice(0, limit - reservedOtherSlots);
  const remainingSlots = Math.max(0, limit - primaryStrong.length);
  const secondaryOther = otherMatches.slice(0, remainingSlots);

  return [...primaryStrong, ...secondaryOther].map(({ facility }) => facility);
}

export function selectFacilitiesForChatContext(
  facilities: readonly FacilityChatContext[],
  query: string,
  limit = 12,
  context?: LocationQuery["context"],
): FacilityChatContext[] {
  const currentTokens = tokenizeForRetrieval(query);
  const historyQuery = buildHistoryContextQuery(context);
  const historyTokens = historyQuery ? tokenizeForRetrieval(historyQuery) : [];

  if (currentTokens.length === 0 && historyTokens.length === 0) return [];

  const scored = facilities.map((facility, index) => {
    const current = scoreFacility(facility, query, currentTokens);
    const history =
      historyTokens.length > 0
        ? scoreFacility(facility, historyQuery, historyTokens)
        : { score: 0, strong: false };
    return { facility, index, current, history };
  });

  const currentMatches: RankedFacility[] = scored
    .filter(({ current }) => current.score > 0)
    .map(({ facility, index, current, history }) => ({
      facility,
      index,
      // Current query relevance dominates; history only breaks ties or lightly boosts continuity.
      score: current.score + Math.min(Math.round(history.score * 0.15), 10),
      strong: current.strong,
    }));

  if (currentMatches.length > 0) {
    const primary = selectWithReservedSlots(currentMatches, limit);
    if (primary.length >= limit || historyTokens.length === 0) {
      return primary;
    }

    const includedIds = new Set(primary.map(({ id }) => id));
    const historyCarryover = scored
      .filter(({ facility, current, history }) => current.score === 0 && history.score > 0 && !includedIds.has(facility.id))
      .map(({ facility, index, history }) => ({
        facility,
        index,
        score: history.score,
        strong: false,
      }))
      .sort(compareRankedFacilities)
      .slice(0, Math.min(2, limit - primary.length))
      .map(({ facility }) => facility);

    return [...primary, ...historyCarryover];
  }

  const historyMatches: RankedFacility[] = scored
    .filter(({ history }) => history.score > 0)
    .map(({ facility, index, history }) => ({
      facility,
      index,
      score: history.score,
      strong: history.strong,
    }));

  return selectWithReservedSlots(historyMatches, limit);
}

function scoreRoomMatch(
  room: { roomCode: string; name?: string },
  queryCode: string,
  rawTokens: ReadonlySet<string>,
  tokens: readonly string[],
): number {
  const roomCodes = [room.roomCode, room.roomCode.split("/")[0] ?? ""]
    .map(normalizeCode)
    .filter(Boolean);
  const exactCode = roomCodes.some(
    (code) => (code.length >= 4 && queryCode.includes(code)) || rawTokens.has(code),
  );
  const haystack = `${room.roomCode} ${room.name ?? ""}`.toLowerCase();
  const tokenScore = tokens.reduce(
    (sum, token) => sum + (haystack.includes(token) ? 10 : 0),
    0,
  );
  return (exactCode ? 100 : 0) + tokenScore;
}

export function compactFacilitiesForPrompt(
  facilities: readonly FacilityChatContext[],
  query?: string,
): Array<{
  id: string;
  name: string;
  code?: string;
  category: FacilityCategory;
  description?: string;
  rooms?: Array<{ roomCode: string; name?: string }>;
}> {
  const queryCode = query ? normalizeCode(query) : "";
  const rawTokens = query ? rawQueryTokens(query) : new Set<string>();
  const tokens = query ? tokenizeForRetrieval(query) : [];
  const shouldRankRooms = Boolean(query && (tokens.length > 0 || rawTokens.size > 0 || queryCode.length >= 4));

  return facilities.map((facility) => {
    let rooms = facility.rooms;
    if (rooms && rooms.length > 0) {
      if (shouldRankRooms) {
        rooms = rooms
          .map((room, index) => ({
            room,
            index,
            score: scoreRoomMatch(room, queryCode, rawTokens, tokens),
          }))
          .sort((a, b) => b.score - a.score || a.index - b.index)
          .slice(0, 18)
          .map(({ room }) => room);
      } else {
        rooms = rooms.slice(0, 18);
      }
    }

    return {
      id: facility.id,
      name: facility.name,
      code: facility.code,
      category: facility.category,
      description: facility.description?.slice(0, 180),
      rooms,
    };
  });
}
