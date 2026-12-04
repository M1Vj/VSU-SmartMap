import { db, type CacheMetaKey, type VSUDatabase } from "@/lib/db";

const TILE_CACHE_PREFIXES = ["map-tiles-", "map-assets-"] as const;
const PAGE_CACHE_PREFIXES = ["vsu-smartmap-", "api-cache-"] as const;

export interface OfflineCacheSummary {
  facilitiesCount: number;
  roomsCount: number;
  boardingHousesCount: number;
  mapNodesCount: number;
  mapEdgesCount: number;
  updatedAt: Record<CacheMetaKey, number | null>;
  lastUpdatedAt: number | null;
  hasCachedMapData: boolean;
  tileCacheEntries: number;
  pageCacheEntries: number;
}

function emptySummary(): OfflineCacheSummary {
  return {
    facilitiesCount: 0,
    roomsCount: 0,
    boardingHousesCount: 0,
    mapNodesCount: 0,
    mapEdgesCount: 0,
    updatedAt: {
      facilities: null,
      rooms: null,
      navigation: null,
      boarding_houses: null,
    },
    lastUpdatedAt: null,
    hasCachedMapData: false,
    tileCacheEntries: 0,
    pageCacheEntries: 0,
  };
}

function matchesPrefix(name: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => name.startsWith(prefix));
}

async function countCacheStorageEntries(
  prefixes: readonly string[],
): Promise<number> {
  if (typeof caches === "undefined") return 0;

  try {
    const names = await caches.keys();
    const matching = names.filter((name) => matchesPrefix(name, prefixes));
    const counts = await Promise.all(
      matching.map(async (name) => {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        return keys.length;
      }),
    );
    return counts.reduce((total, count) => total + count, 0);
  } catch {
    return 0;
  }
}

export async function getOfflineCacheSummary(
  database: VSUDatabase = db,
): Promise<OfflineCacheSummary> {
  if (!database) {
    return emptySummary();
  }

  try {
    const [
      facilitiesCount,
      roomsCount,
      boardingHousesCount,
      mapNodesCount,
      mapEdgesCount,
      metaEntries,
      tileCacheEntries,
      pageCacheEntries,
    ] = await Promise.all([
      database.facilities.count(),
      database.rooms.count(),
      database.boarding_houses.count(),
      database.map_nodes.count(),
      database.map_edges.count(),
      database.cache_meta.toArray(),
      countCacheStorageEntries(TILE_CACHE_PREFIXES),
      countCacheStorageEntries(PAGE_CACHE_PREFIXES),
    ]);

    const updatedAt: Record<CacheMetaKey, number | null> = {
      facilities: null,
      rooms: null,
      navigation: null,
      boarding_houses: null,
    };
    let lastUpdatedAt: number | null = null;

    for (const entry of metaEntries) {
      if (entry.key in updatedAt) {
        updatedAt[entry.key] = entry.updatedAt;
      }
      if (lastUpdatedAt === null || entry.updatedAt > lastUpdatedAt) {
        lastUpdatedAt = entry.updatedAt;
      }
    }

    return {
      facilitiesCount,
      roomsCount,
      boardingHousesCount,
      mapNodesCount,
      mapEdgesCount,
      updatedAt,
      lastUpdatedAt,
      hasCachedMapData:
        facilitiesCount > 0 ||
        mapNodesCount > 0 ||
        tileCacheEntries > 0,
      tileCacheEntries,
      pageCacheEntries,
    };
  } catch (error) {
    console.warn("Failed to read offline cache summary:", error);
    return emptySummary();
  }
}

/**
 * Clears cached campus map/directory/navigation/boarding-house tables and Cache
 * Storage map/page caches while explicitly preserving all student schedule
 * tables (`schedule_courses`, `schedule_scoped_courses`, `schedule_outbox`,
 * `schedule_sync_state`, `schedule_conflicts`) and pending offline actions.
 */
export async function clearOfflineMapCaches(
  database: VSUDatabase = db,
): Promise<void> {
  if (database) {
    try {
      await database.transaction(
        "rw",
        [
          database.facilities,
          database.rooms,
          database.boarding_houses,
          database.map_nodes,
          database.map_edges,
          database.cache_meta,
        ],
        async () => {
          await Promise.all([
            database.facilities.clear(),
            database.rooms.clear(),
            database.boarding_houses.clear(),
            database.map_nodes.clear(),
            database.map_edges.clear(),
            database.cache_meta.clear(),
          ]);
        },
      );
    } catch (error) {
      console.warn("Failed to clear offline IndexedDB map caches:", error);
    }
  }

  if (typeof caches !== "undefined") {
    try {
      const cacheNames = await caches.keys();
      const targetPrefixes = [...TILE_CACHE_PREFIXES, ...PAGE_CACHE_PREFIXES];
      await Promise.all(
        cacheNames
          .filter((name) => matchesPrefix(name, targetPrefixes))
          .map((name) => caches.delete(name)),
      );
    } catch (error) {
      console.warn("Failed to clear Cache Storage offline caches:", error);
    }
  }
}
