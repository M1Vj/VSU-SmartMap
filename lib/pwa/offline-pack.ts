import { getFacilitiesLite } from "@/lib/supabase/queries/facilities";
import { searchRooms } from "@/lib/supabase/queries/rooms";
import { getMapEdges, getMapNodes } from "@/lib/supabase/queries/navigation";
import { getPublicBoardingHouseSummaries } from "@/lib/boarding-houses/public-client";
import { setCachedFacilities } from "@/lib/cache/facilities-cache";
import { setCachedRooms } from "@/lib/cache/rooms-cache";
import { setCachedNavigationGraph } from "@/lib/cache/navigation-cache";
import { setCachedBoardingHouses } from "@/lib/cache/boarding-houses-cache";

export {
  clearOfflineMapCaches,
  getOfflineCacheSummary,
  type OfflineCacheSummary,
} from "@/lib/cache/offline-cache-summary";

export interface PersistentStorageResult {
  supported: boolean;
  persisted: boolean;
}

export interface OfflineStorageEstimate {
  supported: boolean;
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number | null;
  persisted: boolean | null;
}

export interface WarmOfflineCampusDataResult {
  facilities: number;
  rooms: number;
  navigationNodes: number;
  navigationEdges: number;
  boardingHouses: number;
  errors: string[];
}

export async function requestPersistentStorage(): Promise<PersistentStorageResult> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.persist !== "function"
  ) {
    return { supported: false, persisted: false };
  }

  try {
    if (typeof navigator.storage.persisted === "function") {
      const alreadyPersisted = await navigator.storage.persisted();
      if (alreadyPersisted) {
        return { supported: true, persisted: true };
      }
    }

    const granted = await navigator.storage.persist();
    return { supported: true, persisted: Boolean(granted) };
  } catch {
    return { supported: true, persisted: false };
  }
}

export async function getOfflineStorageEstimate(): Promise<OfflineStorageEstimate> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== "function"
  ) {
    return {
      supported: false,
      usageBytes: 0,
      quotaBytes: 0,
      percentUsed: null,
      persisted: null,
    };
  }

  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      typeof navigator.storage.persisted === "function"
        ? navigator.storage.persisted().catch(() => null)
        : Promise.resolve(null),
    ]);

    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const percentUsed =
      quotaBytes > 0
        ? Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10)
        : null;

    return {
      supported: true,
      usageBytes,
      quotaBytes,
      percentUsed,
      persisted,
    };
  } catch {
    return {
      supported: true,
      usageBytes: 0,
      quotaBytes: 0,
      percentUsed: null,
      persisted: null,
    };
  }
}

export async function warmOfflineCampusData(): Promise<WarmOfflineCampusDataResult> {
  const result: WarmOfflineCampusDataResult = {
    facilities: 0,
    rooms: 0,
    navigationNodes: 0,
    navigationEdges: 0,
    boardingHouses: 0,
    errors: [],
  };

  if (typeof window === "undefined") {
    return result;
  }

  const tasks = await Promise.allSettled([
    (async () => {
      const { data, error } = await getFacilitiesLite();
      if (error || !data) {
        throw error ?? new Error("Unable to load facilities");
      }
      await setCachedFacilities(data);
      result.facilities = data.length;
    })(),
    (async () => {
      const { data, error } = await searchRooms({ term: "", includeFacility: true });
      if (error || !data) {
        throw error ?? new Error("Unable to load rooms");
      }
      await setCachedRooms(data);
      result.rooms = data.length;
    })(),
    (async () => {
      const [nodesRes, edgesRes] = await Promise.all([
        getMapNodes(),
        getMapEdges(),
      ]);
      if (nodesRes.error || edgesRes.error || !nodesRes.data || !edgesRes.data) {
        throw nodesRes.error ?? edgesRes.error ?? new Error("Unable to load navigation graph");
      }
      await setCachedNavigationGraph(nodesRes.data, edgesRes.data);
      result.navigationNodes = nodesRes.data.length;
      result.navigationEdges = edgesRes.data.length;
    })(),
    (async () => {
      const listings = await getPublicBoardingHouseSummaries();
      await setCachedBoardingHouses(listings);
      result.boardingHouses = listings.length;
    })(),
  ]);

  const labels = ["facilities", "rooms", "navigation", "boarding_houses"];
  tasks.forEach((outcome, index) => {
    if (outcome.status === "rejected") {
      const reason =
        outcome.reason instanceof Error
          ? outcome.reason.message
          : String(outcome.reason);
      result.errors.push(`${labels[index]}: ${reason}`);
    }
  });

  return result;
}
