import {
  boundSearchQuery,
  matchesMainLibraryAlias,
  normalizeSearchCode,
  roomMatchesSearch,
  type RoomSearchSource,
} from "@/lib/map/search-suggestions";
import {
  FACILITY_CATEGORIES,
  type Facility,
  type FacilityCategory,
} from "@/lib/types/facility";

export interface MatchedRoomChip {
  id: string;
  roomCode: string;
  name?: string | null;
}

export interface DirectoryRoomSearchResult {
  query: string;
  matches: ReadonlyMap<string, readonly MatchedRoomChip[]>;
}

const EMPTY_ROOM_MATCHES: ReadonlyMap<string, readonly MatchedRoomChip[]> = new Map();

/** Ignore a delayed response when it belongs to a query that is no longer active. */
export function roomMatchesForActiveQuery(
  result: DirectoryRoomSearchResult | null,
  query: string,
): ReadonlyMap<string, readonly MatchedRoomChip[]> {
  return result?.query === query.trim() ? result.matches : EMPTY_ROOM_MATCHES;
}

export function hasActiveDirectoryFilters(
  searchQuery: string,
  selectedCategories: readonly FacilityCategory[],
): boolean {
  return (
    searchQuery.trim() !== "" ||
    selectedCategories.length !== FACILITY_CATEGORIES.length
  );
}

export function facilityMatchesDirectorySearch(
  facility: Pick<Facility, "name" | "code" | "description"> &
    Partial<Pick<Facility, "category" | "slug">>,
  searchQuery: string,
): boolean {
  const trimmed = searchQuery.trim();
  if (!trimmed) return true;

  const searchLower = trimmed.toLowerCase();
  if (
    facility.name.toLowerCase().includes(searchLower) ||
    facility.code?.toLowerCase().includes(searchLower) ||
    facility.description?.toLowerCase().includes(searchLower) ||
    matchesMainLibraryAlias(facility, boundSearchQuery(trimmed).toLowerCase())
  ) {
    return true;
  }

  const normalizedQueryCode = normalizeSearchCode(trimmed);
  if (normalizedQueryCode.length === 0) return false;

  const normalizedFacilityCode = normalizeSearchCode(facility.code);
  return normalizedFacilityCode.length > 0 && normalizedFacilityCode.includes(normalizedQueryCode);
}

type DirectoryRoomRecord = RoomSearchSource & {
  id?: string;
};

export function groupMatchedRoomsByFacility(
  rooms: readonly DirectoryRoomRecord[],
  query: string,
): Map<string, MatchedRoomChip[]> {
  const matched = new Map<string, MatchedRoomChip[]>();
  const trimmed = query.trim();
  if (trimmed.length < 2) return matched;

  const seenPerFacility = new Map<string, Set<string>>();

  for (const room of rooms) {
    if (!roomMatchesSearch(room, trimmed)) continue;

    const facilityId = room.facility?.id ?? room.facility_id ?? room.facilityId ?? null;
    const roomCode = (room.room_code ?? room.roomCode ?? "").trim();
    if (!facilityId || !roomCode) continue;

    const dedupeKey = normalizeSearchCode(roomCode) || roomCode.toLowerCase();
    let seen = seenPerFacility.get(facilityId);
    if (!seen) {
      seen = new Set<string>();
      seenPerFacility.set(facilityId, seen);
    }
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const bucket = matched.get(facilityId) ?? [];
    bucket.push({
      id: room.id ?? `${facilityId}:${roomCode}`,
      roomCode,
      name: room.name ?? null,
    });
    matched.set(facilityId, bucket);
  }

  return matched;
}
