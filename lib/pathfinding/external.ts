import type { PathResult, TransportMode } from "@/lib/types/graph";
import {
  isValidPathResult,
  normalizePathResultEndpoints,
  type RouteEndpoint,
} from "./route-validation";

type Point = { lat: number; lng: number };

// Optional keyed providers (both fully free, no credit card, OSM-based, foot
// profile, browser-CORS). Precedence: Geoapify -> OpenRouteService -> keyless
// OSRM-DE. Set whichever key you prefer.
//   - Geoapify: key is restrictable to your domain (safest for a NEXT_PUBLIC
//     key), production allowed, 3000/day, 5 req/s.
//   - OpenRouteService (HeiGIT): 2000/day, 40/min, cleanest self-host path; key
//     cannot be domain-locked, so prefer it for non-commercial / lower traffic.
const GEOAPIFY_KEY = process.env.NEXT_PUBLIC_GEOAPIFY_KEY;
const ORS_KEY = process.env.NEXT_PUBLIC_ORS_KEY;

/** Per-provider client-side request budget for the routing scheduler. */
export const ROUTING_BUDGET = GEOAPIFY_KEY
  ? { minIntervalMs: 220, concurrency: 4 } // Geoapify ~5 req/s
  : ORS_KEY
    ? { minIntervalMs: 1600, concurrency: 1 } // ORS 40/min
    : { minIntervalMs: 1100, concurrency: 1 }; // keyless OSRM-DE demo ~1 req/s

const REQUEST_TIMEOUT_MS = 8000;
type ExternalRouteProvider = () => Promise<PathResult | null>;

export async function resolveExternalRouteProviders(
  providers: readonly ExternalRouteProvider[],
  signal?: AbortSignal,
  expectedStart?: RouteEndpoint,
  expectedEnd?: RouteEndpoint,
): Promise<PathResult | null> {
  for (const provider of providers) {
    if (signal?.aborted) return null;
    const route = await provider();
    if (signal?.aborted) return null;
    if (expectedStart && expectedEnd) {
      const normalized = normalizePathResultEndpoints(route, expectedStart, expectedEnd);
      if (normalized) return normalized;
    } else if (isValidPathResult(route)) {
      return route;
    }
  }
  return null;
}

// Fetches JSON with a single timeout & caller-abort budget covering BOTH the
// initial fetch() handshake AND reading/parsing the response body (response.json()).
export async function fetchJsonWithTimeout<T>(
  url: string,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<T | null> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;

  const abortOrTimeout = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      controller.abort();
      reject(new DOMException("External route request was cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      reject(new DOMException("External route request timed out", "TimeoutError"));
    }, timeoutMs);
  });

  const readJson = async (): Promise<T | null> => {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  };

  try {
    return await Promise.race([readJson(), abortOrTimeout]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
    if (onAbort) {
      signal?.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * Keyless OSRM foot/car router hosted by OpenStreetMap-DE. CORS-enabled and
 * returns realistic on-foot durations. It is a community demo service (≈1 req/s,
 * no SLA, non-commercial) used as the default + fallback. The response is the
 * standard OSRM shape, which this module already parses.
 */
export function buildExternalRoutingUrl(
  start: Point,
  end: Point,
  mode: TransportMode,
) {
  const profile = mode === "driving" ? "car" : "foot";
  const params = new URLSearchParams({
    alternatives: "false",
    geometries: "geojson",
    overview: "full",
    steps: "false",
  });

  return `https://routing.openstreetmap.de/routed-${profile}/route/v1/${profile}/${start.lng},${start.lat};${end.lng},${end.lat}?${params.toString()}`;
}

export function buildGeoapifyRoutingUrl(
  start: Point,
  end: Point,
  mode: TransportMode,
  apiKey: string,
) {
  const params = new URLSearchParams({
    waypoints: `${start.lat},${start.lng}|${end.lat},${end.lng}`,
    mode: mode === "driving" ? "drive" : "walk",
    apiKey,
  });

  return `https://api.geoapify.com/v1/routing?${params.toString()}`;
}

export function buildOrsRoutingUrl(
  start: Point,
  end: Point,
  mode: TransportMode,
  apiKey: string,
) {
  const profile = mode === "driving" ? "driving-car" : "foot-walking";
  const params = new URLSearchParams({
    api_key: apiKey,
    start: `${start.lng},${start.lat}`,
    end: `${end.lng},${end.lat}`,
  });

  return `https://api.openrouteservice.org/v2/directions/${profile}?${params.toString()}`;
}

// Graph fallback speeds (m/min) — only used if the provider omits a duration.
const FALLBACK_SPEEDS: Record<TransportMode, number> = { walking: 80, driving: 500 };

function toMinutes(
  seconds: number | undefined,
  distanceMeters: number,
  mode: TransportMode,
): number {
  if (typeof seconds === "number" && Number.isFinite(seconds)) {
    return Math.max(1, Math.round(seconds / 60));
  }
  return Math.max(1, Math.ceil(distanceMeters / FALLBACK_SPEEDS[mode]));
}

interface OsrmRouteResponse {
  routes?: Array<{
    geometry?: {
      type?: string;
      coordinates: Array<[number, number]>;
    };
    distance: number;
    duration?: number;
  }>;
}

interface GeoapifyRouteResponse {
  features?: Array<{
    geometry?:
      | { type: "LineString"; coordinates: Array<[number, number]> }
      | { type: "MultiLineString"; coordinates: Array<Array<[number, number]>> };
    properties?: {
      distance?: number;
      time?: number;
    };
  }>;
}

interface OrsRouteResponse {
  features?: Array<{
    geometry?: {
      type?: string;
      coordinates: Array<[number, number]>;
    };
    properties?: {
      summary?: {
        distance?: number;
        duration?: number;
      };
    };
  }>;
}

async function fetchOsrm(
  start: Point,
  end: Point,
  mode: TransportMode,
  signal?: AbortSignal,
): Promise<PathResult | null> {
  const data = await fetchJsonWithTimeout<OsrmRouteResponse>(
    buildExternalRoutingUrl(start, end, mode),
    signal,
  );
  const route = data?.routes?.[0];
  if (!route?.geometry || route.geometry.type !== "LineString") return null;

  const path = route.geometry.coordinates.map(
    (coords: [number, number], index: number) => ({
      id: `ext-${index}`,
      lat: coords[1],
      lng: coords[0],
      type: "node" as const,
    }),
  );

  return {
    path,
    totalDistance: route.distance,
    estimatedTime: toMinutes(route.duration, route.distance, mode),
  };
}

async function fetchGeoapify(
  start: Point,
  end: Point,
  mode: TransportMode,
  apiKey: string,
  signal?: AbortSignal,
): Promise<PathResult | null> {
  const data = await fetchJsonWithTimeout<GeoapifyRouteResponse>(
    buildGeoapifyRoutingUrl(start, end, mode, apiKey),
    signal,
  );
  const feature = data?.features?.[0];
  const geometry = feature?.geometry;
  if (
    !geometry ||
    (geometry.type !== "LineString" && geometry.type !== "MultiLineString") ||
    !Array.isArray(geometry.coordinates)
  ) {
    return null;
  }

  // Geoapify returns LineString or MultiLineString; coordinates are [lng, lat].
  const rings: Array<Array<[number, number]>> =
    geometry.type === "MultiLineString" ? geometry.coordinates : [geometry.coordinates];
  const path = rings.flat().map((coords, index) => ({
    id: `ext-${index}`,
    lat: coords[1],
    lng: coords[0],
    type: "node" as const,
  }));
  if (path.length === 0) return null;

  const distance =
    typeof feature.properties?.distance === "number" ? feature.properties.distance : 0;

  return {
    path,
    totalDistance: distance,
    estimatedTime: toMinutes(feature.properties?.time, distance, mode),
  };
}

async function fetchOrs(
  start: Point,
  end: Point,
  mode: TransportMode,
  apiKey: string,
  signal?: AbortSignal,
): Promise<PathResult | null> {
  const data = await fetchJsonWithTimeout<OrsRouteResponse>(
    buildOrsRoutingUrl(start, end, mode, apiKey),
    signal,
  );
  const feature = data?.features?.[0];
  const geometry = feature?.geometry;
  if (!geometry || geometry.type !== "LineString") return null;

  const path = geometry.coordinates.map((coords: [number, number], index: number) => ({
    id: `ext-${index}`,
    lat: coords[1],
    lng: coords[0],
    type: "node" as const,
  }));
  if (path.length === 0) return null;

  const summary = feature.properties?.summary ?? {};
  const distance = typeof summary.distance === "number" ? summary.distance : 0;

  return {
    path,
    totalDistance: distance,
    estimatedTime: toMinutes(summary.duration, distance, mode),
  };
}

export async function getExternalPath(
  start: Point,
  end: Point,
  mode: TransportMode = "walking",
  signal?: AbortSignal,
): Promise<PathResult | null> {
  if (signal?.aborted) return null;
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;

  const providers: ExternalRouteProvider[] = [];

  if (GEOAPIFY_KEY) {
    providers.push(async () => {
      try {
        return await fetchGeoapify(start, end, mode, GEOAPIFY_KEY, signal);
      } catch (error) {
        if (!signal?.aborted) console.error("Geoapify routing failed, falling back:", error);
        return null;
      }
    });
  }

  if (ORS_KEY) {
    providers.push(async () => {
      try {
        return await fetchOrs(start, end, mode, ORS_KEY, signal);
      } catch (error) {
        if (!signal?.aborted) {
          console.error("OpenRouteService routing failed, falling back to OSRM:", error);
        }
        return null;
      }
    });
  }

  providers.push(async () => {
    try {
      return await fetchOsrm(start, end, mode, signal);
    } catch (error) {
      if (!signal?.aborted) console.error("External routing failed:", error);
      return null;
    }
  });

  return resolveExternalRouteProviders(providers, signal, start, end);
}
