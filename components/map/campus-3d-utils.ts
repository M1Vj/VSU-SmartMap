import {
  MAP_DEFAULT_CENTER,
  MAP_DEFAULT_ZOOM,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
} from "@/lib/constants/map";
import { FACILITY_CATEGORY_META } from "@/lib/constants/facilities";
import { BOARDING_HOUSE_PILL_COLOR } from "@/lib/map/pins";
import { isPointInsideVsuCampus } from "@/lib/map/vsu-campus-boundary";
import type { FacilityCategory } from "@/lib/types/facility";
import type { MapItem } from "@/lib/types/map";

export const EARTH_METERS_PER_PIXEL_AT_ZOOM_0 = 156543.033928;
export const MAX_CAMPUS_GPS_ACCURACY_METERS = 75;
export const MAX_CAMPUS_GPS_AGE_MS = 30_000;
export const BOARDING_HOUSE_PIN_COLOR = BOARDING_HOUSE_PILL_COLOR;
/** Exact 2D fallback color when a facility has no recognized category (`MapMarker` defaults to `"academic"`). */
export const DEFAULT_FACILITY_PIN_COLOR = FACILITY_CATEGORY_META.academic.color;

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Geographic envelope covering VSU Visca campus facilities and the 3D terrain
 * extent (with buffer), strictly inside `VSU_CAMPUS_BOUNDS`.
 */
export const VSU_3D_CAMPUS_BOUNDS = Object.freeze({
  minLat: 10.73,
  maxLat: 10.756,
  minLng: 124.78,
  maxLng: 124.812,
});

export interface ViscaMapFacilityInput {
  id: string;
  name: string;
  lat: number;
  lng: number;
  color?: string;
}

export interface ViscaMapStartOptions {
  lat: number;
  lng: number;
  mpp: number;
  facilities: ViscaMapFacilityInput[];
  selectedId: string | null;
  reducedMotion: boolean;
  initialTilt: number;
  initialBearing?: number;
}

export interface ViscaMapFocusPlaceInput {
  lat: number;
  lng: number;
  id?: string;
}

export interface ViscaMapGpsFix {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
}

export interface ViscaMapViewDetail {
  bearing?: number;
  lat: number;
  lng: number;
  mpp: number;
}

export interface ViscaMapTiltDetail {
  tilt: number;
}

export interface ViscaMapCameraDetail {
  lat: number;
  lng: number;
  mpp: number;
  bearing: number;
  tilt: number;
}

export type ViscaMapElement = HTMLElement & {
  start: (options: ViscaMapStartOptions) => void;
  setTilt?: (radians: number) => void;
  setBearing?: (radians: number) => void;
  setFacilities?: (items: ViscaMapFacilityInput[], selectedId: string | null) => void;
  focusPlace?: (place: ViscaMapFocusPlaceInput) => void;
  setGPS?: (fix: ViscaMapGpsFix | null) => void;
  exit?: (options?: { preserveBearing?: boolean }) => void;
};

export type LatLngPoint = {
  lat: number;
  lng: number;
};

export function isFiniteLatLng<T extends Partial<LatLngPoint>>(
  point: T | null | undefined,
): point is T & LatLngPoint {
  return Boolean(
    point &&
      typeof point.lat === "number" &&
      typeof point.lng === "number" &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      Math.abs(point.lat) <= 90 &&
      Math.abs(point.lng) <= 180,
  );
}

export function isPointInside3dCampus<T extends Partial<LatLngPoint>>(
  point: T | null | undefined,
): point is T & LatLngPoint {
  if (!isFiniteLatLng(point)) return false;
  if (!isPointInsideVsuCampus(point)) return false;
  return (
    point.lat >= VSU_3D_CAMPUS_BOUNDS.minLat &&
    point.lat <= VSU_3D_CAMPUS_BOUNDS.maxLat &&
    point.lng >= VSU_3D_CAMPUS_BOUNDS.minLng &&
    point.lng <= VSU_3D_CAMPUS_BOUNDS.maxLng
  );
}

/**
 * Exact 256px Web Mercator tile scale conversion:
 * `mpp = 156543.033928 * cos(lat radians) / 2^zoom`
 */
export function zoomToMetersPerPixel(lat: number, zoom: number): number {
  const safeLat = Number.isFinite(lat) ? lat : MAP_DEFAULT_CENTER.lat;
  const safeZoom = Number.isFinite(zoom)
    ? Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, zoom))
    : MAP_DEFAULT_ZOOM;
  const cosLat = Math.max(0.01, Math.cos((safeLat * Math.PI) / 180));
  return (EARTH_METERS_PER_PIXEL_AT_ZOOM_0 * cosLat) / Math.pow(2, safeZoom);
}

/**
 * Inverse of `zoomToMetersPerPixel`, clamped to Leaflet's configured zoom bounds.
 */
export function metersPerPixelToZoom(
  lat: number,
  mpp: number,
  minZoom = MAP_MIN_ZOOM,
  maxZoom = MAP_MAX_ZOOM,
): number {
  if (!Number.isFinite(lat) || !Number.isFinite(mpp) || mpp <= 0) {
    return MAP_DEFAULT_ZOOM;
  }
  const cosLat = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  const rawZoom = Math.log2((EARTH_METERS_PER_PIXEL_AT_ZOOM_0 * cosLat) / mpp);
  if (!Number.isFinite(rawZoom)) {
    return MAP_DEFAULT_ZOOM;
  }
  return Math.max(minZoom, Math.min(maxZoom, rawZoom));
}

export function resolve3dStartView(
  center: Partial<LatLngPoint> | null | undefined,
  zoom: number,
): { lat: number; lng: number; mpp: number; clampedToCampus: boolean } {
  const safeZoom = Number.isFinite(zoom)
    ? Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, zoom))
    : MAP_DEFAULT_ZOOM;

  if (isPointInside3dCampus(center)) {
    return {
      lat: center.lat,
      lng: center.lng,
      mpp: zoomToMetersPerPixel(center.lat, safeZoom),
      clampedToCampus: false,
    };
  }

  const campusZoom = Math.max(safeZoom, MAP_DEFAULT_ZOOM);
  return {
    lat: MAP_DEFAULT_CENTER.lat,
    lng: MAP_DEFAULT_CENTER.lng,
    mpp: zoomToMetersPerPixel(MAP_DEFAULT_CENTER.lat, campusZoom),
    clampedToCampus: true,
  };
}

export function resolveLeafletSyncView(
  detail: Partial<ViscaMapViewDetail> | null | undefined,
  fallbackZoom = MAP_DEFAULT_ZOOM,
): { lat: number; lng: number; zoom: number } | null {
  if (!detail || !isFiniteLatLng(detail)) return null;
  if (!isPointInsideVsuCampus(detail)) return null;

  const zoom =
    typeof detail.mpp === "number" && Number.isFinite(detail.mpp) && detail.mpp > 0
      ? metersPerPixelToZoom(detail.lat, detail.mpp)
      : Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, fallbackZoom));

  return { lat: detail.lat, lng: detail.lng, zoom };
}

export function sanitizePinColor(color: unknown): string | null {
  if (typeof color !== "string") return null;
  const trimmed = color.trim();
  if (!SAFE_HEX_COLOR_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function resolveFacilityPinColor(item: MapItem): string {
  if (item.kind === "boarding_house") {
    return BOARDING_HOUSE_PIN_COLOR;
  }
  const category = item.category;
  if (
    typeof category === "string" &&
    Object.hasOwn(FACILITY_CATEGORY_META, category)
  ) {
    const color = sanitizePinColor(
      FACILITY_CATEGORY_META[category as FacilityCategory].color,
    );
    if (color) return color;
  }
  return DEFAULT_FACILITY_PIN_COLOR;
}

export function toViscaMapFacilities(
  facilities: readonly MapItem[],
): ViscaMapFacilityInput[] {
  const seen = new Set<string>();
  const result: ViscaMapFacilityInput[] = [];

  for (const facility of facilities) {
    if (!facility || typeof facility.id !== "string" || !facility.id.trim()) continue;
    if (seen.has(facility.id)) continue;
    if (typeof facility.name !== "string" || !facility.name.trim()) continue;
    if (!isPointInside3dCampus(facility.coordinates)) continue;

    seen.add(facility.id);
    result.push({
      id: facility.id,
      name: facility.name,
      lat: facility.coordinates.lat,
      lng: facility.coordinates.lng,
      color: resolveFacilityPinColor(facility),
    });
  }

  return result;
}

export function resolveRealFacilityById(
  id: unknown,
  facilities: readonly MapItem[],
): MapItem | null {
  if (typeof id !== "string" || !id.trim()) return null;
  return facilities.find((facility) => facility.id === id) ?? null;
}

export type CampusGpsRejectReason =
  | "invalid"
  | "poor-accuracy"
  | "stale"
  | "outside-campus";

export type CampusGpsValidationResult =
  | { ok: true; fix: ViscaMapGpsFix }
  | { ok: false; reason: CampusGpsRejectReason };

export function sanitizeHeading(heading: unknown): number | undefined {
  if (typeof heading !== "number" || !Number.isFinite(heading)) return undefined;
  if (heading < 0 || heading > 360) return undefined;
  return ((heading % 360) + 360) % 360;
}

export function validateCampusGpsFix(
  position: Pick<GeolocationPosition, "coords" | "timestamp"> | null | undefined,
  options: {
    heading?: number | null;
    now?: number;
    maxAccuracyMeters?: number;
    maxAgeMs?: number;
  } = {},
): CampusGpsValidationResult {
  if (!position?.coords) {
    return { ok: false, reason: "invalid" };
  }

  const { latitude: lat, longitude: lng, accuracy } = position.coords;
  if (!isFiniteLatLng({ lat, lng })) {
    return { ok: false, reason: "invalid" };
  }

  const maxAccuracy = options.maxAccuracyMeters ?? MAX_CAMPUS_GPS_ACCURACY_METERS;
  if (typeof accuracy !== "number" || !Number.isFinite(accuracy) || accuracy <= 0) {
    return { ok: false, reason: "poor-accuracy" };
  }
  if (accuracy > maxAccuracy) {
    return { ok: false, reason: "poor-accuracy" };
  }

  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? MAX_CAMPUS_GPS_AGE_MS;
  const timestamp = position.timestamp;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) {
    return { ok: false, reason: "stale" };
  }
  if (now - timestamp > maxAgeMs) {
    return { ok: false, reason: "stale" };
  }

  if (!isPointInside3dCampus({ lat, lng })) {
    return { ok: false, reason: "outside-campus" };
  }

  const resolvedHeading =
    sanitizeHeading(options.heading) ?? sanitizeHeading(position.coords.heading);

  const fix: ViscaMapGpsFix =
    resolvedHeading !== undefined
      ? { lat, lng, accuracy, heading: resolvedHeading }
      : { lat, lng, accuracy };

  return { ok: true, fix };
}

const EDITABLE_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function shouldHandleCampus3dEscape(input: {
  key: string;
  defaultPrevented: boolean;
  isComposing?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean;
  hasOpenModal?: boolean;
}): boolean {
  if (input.key !== "Escape") return false;
  if (input.defaultPrevented) return false;
  if (input.isComposing) return false;
  if (input.altKey || input.ctrlKey || input.metaKey || input.shiftKey) return false;
  if (input.hasOpenModal) return false;
  if (input.targetIsContentEditable) return false;
  if (input.targetTagName && EDITABLE_TAG_NAMES.has(input.targetTagName.toUpperCase())) {
    return false;
  }
  return true;
}
