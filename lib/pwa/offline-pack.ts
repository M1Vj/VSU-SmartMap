import { getFacilitiesLite } from "@/lib/supabase/queries/facilities";
import { searchRooms } from "@/lib/supabase/queries/rooms";
import { getMapEdges, getMapNodes } from "@/lib/supabase/queries/navigation";
import { getPublicBoardingHouseSummaries } from "@/lib/boarding-houses/public-client";
import { setCachedFacilities } from "@/lib/cache/facilities-cache";
import { setCachedRooms } from "@/lib/cache/rooms-cache";
import { setCachedNavigationGraph } from "@/lib/cache/navigation-cache";
import { setCachedBoardingHouses } from "@/lib/cache/boarding-houses-cache";
import {
  DEFAULT_VISCA_INSPECT_TIMEOUT_MS,
  getActiveOfflineServiceWorkerController,
  inspectViscaBundleCache,
  VISCA_BUNDLE_PATH,
  type InspectViscaBundleCacheOptions,
} from "@/lib/cache/offline-cache-summary";

export {
  clearOfflineMapCaches,
  getOfflineCacheSummary,
  inspectViscaBundleCache,
  VISCA_BUNDLE_PATH,
  type InspectViscaBundleCacheOptions,
  type OfflineCacheSummary,
  type ViscaBundleCacheInspection,
} from "@/lib/cache/offline-cache-summary";

const DEFAULT_VISCA_WARM_TIMEOUT_MS = 15_000;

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

export type ViscaBundleOfflineState =
  | "cached"
  | "not-cached"
  | "sw-inactive"
  | "unsupported";

export interface OfflineViscaBundleStatus {
  state: ViscaBundleOfflineState;
  availableOffline: boolean;
  cachedInStorage: boolean;
  hasActiveServiceWorker: boolean;
  cacheEntries: number;
}

export type WarmViscaBundleStatus =
  | "cached"
  | "already-cached"
  | "skipped-no-service-worker"
  | "skipped-optional"
  | "not-cached"
  | "failed";

export interface WarmOfflineViscaBundleOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface WarmOfflineViscaBundleResult {
  status: WarmViscaBundleStatus;
  cached: boolean;
  error?: string;
}

export interface WarmOfflineCampusDataOptions {
  includeViscaBundle?: boolean;
  signal?: AbortSignal;
}

export interface WarmOfflineCampusDataResult {
  facilities: number;
  rooms: number;
  navigationNodes: number;
  navigationEdges: number;
  boardingHouses: number;
  viscaBundleCached: boolean;
  viscaBundleStatus: WarmViscaBundleStatus;
  viscaBundleError?: string;
  errors: string[];
}

export function hasActiveOfflineServiceWorker(): boolean {
  return getActiveOfflineServiceWorkerController() !== null;
}

export async function getOfflineViscaBundleStatus(
  options?: InspectViscaBundleCacheOptions,
): Promise<OfflineViscaBundleStatus> {
  if (
    typeof window === "undefined" ||
    typeof caches === "undefined" ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return {
      state: "unsupported",
      availableOffline: false,
      cachedInStorage: false,
      hasActiveServiceWorker: false,
      cacheEntries: 0,
    };
  }

  const hasActiveServiceWorker = hasActiveOfflineServiceWorker();
  if (!hasActiveServiceWorker) {
    return {
      state: "sw-inactive",
      availableOffline: false,
      cachedInStorage: false,
      hasActiveServiceWorker: false,
      cacheEntries: 0,
    };
  }

  const inspection = await inspectViscaBundleCache(options);
  if (inspection.hasCachedViscaBundle) {
    return {
      state: "cached",
      availableOffline: true,
      cachedInStorage: true,
      hasActiveServiceWorker: true,
      cacheEntries: inspection.viscaBundleCacheEntries,
    };
  }

  return {
    state: "not-cached",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: true,
    cacheEntries: 0,
  };
}

/**
 * Optionally warms `/visca-play/game.js` through the active controlling service
 * worker via a plain same-origin GET request without duplicating cache writes.
 * Availability is always verified with the active controlling service worker afterward.
 */
export async function warmOfflineViscaBundle(
  options: WarmOfflineViscaBundleOptions = {},
): Promise<WarmOfflineViscaBundleResult> {
  if (
    typeof window === "undefined" ||
    typeof fetch !== "function" ||
    !hasActiveOfflineServiceWorker()
  ) {
    return {
      status: "skipped-no-service-worker",
      cached: false,
    };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_VISCA_WARM_TIMEOUT_MS;
  const inspectTimeoutMs =
    typeof options.timeoutMs === "number" &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? Math.min(options.timeoutMs, DEFAULT_VISCA_INSPECT_TIMEOUT_MS)
      : undefined;

  const before = await inspectViscaBundleCache({
    signal: options.signal,
    timeoutMs: inspectTimeoutMs,
  });
  if (options.signal?.aborted) {
    return {
      status: "failed",
      cached: before.hasCachedViscaBundle,
      error: "Request aborted",
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch(VISCA_BUNDLE_PATH, {
      method: "GET",
      mode: "same-origin",
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (response.body && typeof response.body.cancel === "function") {
      // A cloned stream can wait for its sibling to finish. The worker owns
      // the cache write, so releasing our branch must not block the UI.
      void response.body.cancel().catch(() => undefined);
    }

    const after = await inspectViscaBundleCache({ timeoutMs: inspectTimeoutMs });
    if (!response.ok) {
      return {
        status: "failed",
        cached: after.hasCachedViscaBundle,
        error: `HTTP ${response.status}`,
      };
    }

    if (after.hasCachedViscaBundle) {
      return {
        status: before.hasCachedViscaBundle ? "already-cached" : "cached",
        cached: true,
      };
    }

    return {
      status: "not-cached",
      cached: false,
    };
  } catch (error) {
    const after = await inspectViscaBundleCache({ timeoutMs: inspectTimeoutMs });
    const message = timedOut
      ? "Request timed out"
      : error instanceof Error && error.name === "AbortError"
        ? "Request aborted"
        : error instanceof Error && error.message
          ? error.message
          : "Unable to warm 3D campus map bundle";
    return {
      status: "failed",
      cached: after.hasCachedViscaBundle,
      error: message,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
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

export async function warmOfflineCampusData(
  options: WarmOfflineCampusDataOptions = {},
): Promise<WarmOfflineCampusDataResult> {
  const includeViscaBundle = options.includeViscaBundle ?? true;
  const result: WarmOfflineCampusDataResult = {
    facilities: 0,
    rooms: 0,
    navigationNodes: 0,
    navigationEdges: 0,
    boardingHouses: 0,
    viscaBundleCached: false,
    viscaBundleStatus: includeViscaBundle
      ? "skipped-no-service-worker"
      : "skipped-optional",
    errors: [],
  };

  if (typeof window === "undefined") {
    return result;
  }

  const viscaTask = includeViscaBundle
    ? warmOfflineViscaBundle({ signal: options.signal })
    : getOfflineViscaBundleStatus().then<WarmOfflineViscaBundleResult>((status) => ({
        status: "skipped-optional",
        cached: status.availableOffline,
      }));

  const [tasks, viscaResult] = await Promise.all([
    Promise.allSettled([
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
    ]),
    viscaTask.catch<WarmOfflineViscaBundleResult>((error) => ({
      status: "failed",
      cached: false,
      error: error instanceof Error ? error.message : String(error),
    })),
  ]);

  result.viscaBundleCached = viscaResult.cached;
  result.viscaBundleStatus = viscaResult.status;
  if (viscaResult.error) {
    result.viscaBundleError = viscaResult.error;
  }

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
