import { db, type CacheMetaKey, type VSUDatabase } from "@/lib/db";

const TILE_CACHE_PREFIXES = ["map-tiles-", "map-assets-"] as const;
const PAGE_CACHE_PREFIXES = ["vsu-smartmap-", "api-cache-"] as const;
export const VISCA_BUNDLE_PATH = "/visca-play/game.js" as const;
export const VISCA_BUNDLE_CACHE_PREFIX = "vsu-smartmap-visca-" as const;
export const VISCA_BUNDLE_INSPECT_MESSAGE_TYPE = "INSPECT_VISCA_BUNDLE_CACHE" as const;
export const VISCA_BUNDLE_STATUS_RESPONSE_TYPE = "VISCA_BUNDLE_CACHE_STATUS" as const;
export const DEFAULT_VISCA_INSPECT_TIMEOUT_MS = 3_000;
const VISCA_BUNDLE_CACHE_PATTERN = /^vsu-smartmap-visca-[0-9a-f]{64}$/;
const LOCALHOST_HOSTNAMES = new Set(["localhost", "127.0.0.1", "0.0.0.0"]);

export interface ServiceWorkerControllerLike {
  state?: string;
  scriptURL?: string;
  postMessage?: (message: unknown, transfer?: Transferable[]) => void;
}

export interface InspectViscaBundleCacheOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ViscaBundleCacheInspection {
  hasCachedViscaBundle: boolean;
  viscaBundleCacheEntries: number;
}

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
  hasCachedViscaBundle: boolean;
  viscaBundleCacheEntries: number;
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
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
  };
}

function matchesPrefix(name: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => name.startsWith(prefix));
}

export function isViscaBundleCacheName(name: string): boolean {
  return VISCA_BUNDLE_CACHE_PATTERN.test(name);
}

function emptyViscaInspection(): ViscaBundleCacheInspection {
  return {
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
  };
}

function isLocalDevPassThroughWorker(scriptURL: string | undefined): boolean {
  if (!scriptURL) return false;
  try {
    const baseOrigin =
      typeof window !== "undefined" &&
      window.location &&
      typeof window.location.origin === "string" &&
      window.location.origin.startsWith("http")
        ? window.location.origin
        : "https://smartmap.invalid";
    const parsed = new URL(scriptURL, baseOrigin);
    return (
      LOCALHOST_HOSTNAMES.has(parsed.hostname) &&
      parsed.searchParams.get("offline") !== "1"
    );
  } catch {
    return false;
  }
}

export function getActiveOfflineServiceWorkerController(): ServiceWorkerControllerLike | null {
  if (
    typeof window === "undefined" ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator) ||
    !navigator.serviceWorker
  ) {
    return null;
  }

  const controller = navigator.serviceWorker.controller as
    | ServiceWorkerControllerLike
    | null
    | undefined;
  if (!controller) return null;
  if (typeof controller.state === "string" && controller.state === "redundant") {
    return null;
  }
  if (isLocalDevPassThroughWorker(controller.scriptURL)) {
    return null;
  }
  return controller;
}

function parseSwViscaInspectionReply(data: unknown): ViscaBundleCacheInspection {
  if (!data || typeof data !== "object") {
    return emptyViscaInspection();
  }
  const record = data as Record<string, unknown>;
  if (
    record.type !== VISCA_BUNDLE_STATUS_RESPONSE_TYPE ||
    record.ok !== true ||
    record.hasCachedViscaBundle !== true ||
    typeof record.viscaBundleCacheEntries !== "number" ||
    !Number.isInteger(record.viscaBundleCacheEntries) ||
    record.viscaBundleCacheEntries <= 0
  ) {
    return emptyViscaInspection();
  }
  return {
    hasCachedViscaBundle: true,
    viscaBundleCacheEntries: record.viscaBundleCacheEntries,
  };
}

/**
 * Inspects the active controlling service worker's current digest-keyed Visca
 * bundle cache via a bounded MessageChannel request without re-fetching or
 * mutating caches. Fails closed if no active worker is controlling the page,
 * if an older worker ignores the request, or if validation fails.
 */
export async function inspectViscaBundleCache(
  options: InspectViscaBundleCacheOptions = {},
): Promise<ViscaBundleCacheInspection> {
  if (typeof MessageChannel !== "function") {
    return emptyViscaInspection();
  }

  const controller = getActiveOfflineServiceWorkerController();
  const postMessage = controller?.postMessage;
  if (!controller || typeof postMessage !== "function") {
    return emptyViscaInspection();
  }

  if (options.signal?.aborted) {
    return emptyViscaInspection();
  }

  const rawTimeout = options.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === "number" && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? rawTimeout
      : DEFAULT_VISCA_INSPECT_TIMEOUT_MS;

  return new Promise<ViscaBundleCacheInspection>((resolve) => {
    let channel: MessageChannel;
    try {
      channel = new MessageChannel();
    } catch {
      resolve(emptyViscaInspection());
      return;
    }

    const { port1, port2 } = channel;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      options.signal?.removeEventListener("abort", onAbort);
      try {
        port1.onmessage = null;
        port1.onmessageerror = null;
        if (typeof port1.close === "function") {
          port1.close();
        }
      } catch {
        // Ignore port1 cleanup failures.
      }
      try {
        if (typeof port2.close === "function") {
          port2.close();
        }
      } catch {
        // Ignore port2 cleanup failures (already detached after transfer).
      }
    };

    const finish = (result: ViscaBundleCacheInspection) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      finish(emptyViscaInspection());
    };

    port1.onmessage = (event: MessageEvent) => {
      finish(parseSwViscaInspectionReply(event?.data));
    };
    port1.onmessageerror = () => {
      finish(emptyViscaInspection());
    };
    if (typeof port1.start === "function") {
      port1.start();
    }

    options.signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      finish(emptyViscaInspection());
    }, timeoutMs);

    try {
      postMessage.call(
        controller,
        { type: VISCA_BUNDLE_INSPECT_MESSAGE_TYPE },
        [port2],
      );
    } catch {
      finish(emptyViscaInspection());
    }
  });
}

async function countCacheStorageEntries(
  prefixes: readonly string[],
  excludePrefixes: readonly string[] = [],
): Promise<number> {
  if (typeof caches === "undefined") return 0;

  try {
    const names = await caches.keys();
    const matching = names.filter(
      (name) =>
        matchesPrefix(name, prefixes) &&
        !matchesPrefix(name, excludePrefixes),
    );
    const counts = await Promise.all(
      matching.map(async (name) => {
        try {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          return keys.length;
        } catch {
          return 0;
        }
      }),
    );
    return counts.reduce((total, count) => total + count, 0);
  } catch {
    return 0;
  }
}

export async function getOfflineCacheSummary(
  database: VSUDatabase = db,
  options?: InspectViscaBundleCacheOptions,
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
      viscaBundleCache,
    ] = await Promise.all([
      database.facilities.count(),
      database.rooms.count(),
      database.boarding_houses.count(),
      database.map_nodes.count(),
      database.map_edges.count(),
      database.cache_meta.toArray(),
      countCacheStorageEntries(TILE_CACHE_PREFIXES),
      countCacheStorageEntries(PAGE_CACHE_PREFIXES, [VISCA_BUNDLE_CACHE_PREFIX]),
      inspectViscaBundleCache(options),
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
      hasCachedViscaBundle: viscaBundleCache.hasCachedViscaBundle,
      viscaBundleCacheEntries: viscaBundleCache.viscaBundleCacheEntries,
    };
  } catch (error) {
    console.warn("Failed to read offline cache summary:", error);
    return emptySummary();
  }
}

/**
 * Clears cached campus map/directory/navigation/boarding-house tables and Cache
 * Storage map/page/3D-bundle caches while explicitly preserving all student
 * schedule tables (`schedule_courses`, `schedule_scoped_courses`,
 * `schedule_outbox`, `schedule_sync_state`, `schedule_conflicts`) and pending
 * offline actions.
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
      const targetPrefixes = [
        ...TILE_CACHE_PREFIXES,
        ...PAGE_CACHE_PREFIXES,
        VISCA_BUNDLE_CACHE_PREFIX,
      ];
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
