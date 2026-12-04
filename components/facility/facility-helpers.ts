import { normalizeSearchCode } from "@/lib/map/search-suggestions";
import type { Facility } from "@/lib/types/facility";

/**
 * Allows only explicit http: and https: URLs so javascript:/data: payloads
 * can never be rendered in external anchor hrefs.
 */
export function sanitizeExternalHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * FacilityLite payloads omit audit/contact fields such as createdAt, website,
 * facebook, phone, and imageCredit. Checking `createdAt` accurately detects
 * when full facility details still need to be fetched via `getFacilityById`.
 */
export function needsFullFacilityDetails(facility: Facility | null | undefined): boolean {
  if (!facility) return false;
  return !("createdAt" in facility) || !facility.createdAt;
}

export function buildFacilityShareUrl(options: {
  origin: string;
  facilityId: string;
  room?: string | null;
  navigate?: boolean;
}): string {
  const url = new URL("/", options.origin);
  url.searchParams.set("facility", options.facilityId);

  const trimmedRoom = options.room?.trim();
  if (trimmedRoom) {
    url.searchParams.set("room", trimmedRoom);
  }

  if (options.navigate) {
    url.searchParams.set("navigate", "1");
  }

  return url.toString();
}

export function matchesRoomQueryParam(
  room: { id: string; room_code: string },
  roomParam: string | null | undefined,
): boolean {
  const trimmed = roomParam?.trim();
  if (!trimmed) return false;

  const lowerParam = trimmed.toLowerCase();
  if (room.id.toLowerCase() === lowerParam) return true;
  if (room.room_code.trim().toLowerCase() === lowerParam) return true;

  const normalizedParam = normalizeSearchCode(trimmed);
  if (normalizedParam.length === 0) return false;

  return normalizeSearchCode(room.room_code) === normalizedParam;
}
