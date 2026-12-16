import { MAP_MIN_ZOOM } from "@/lib/constants/map";
import {
  readLocalStorage,
  removeLocalStorage,
  writeLocalStorage,
} from "@/lib/storage/safe-local-storage";
import {
  VSU_3D_CAMPUS_BOUNDS,
  isPointInside3dCampus,
  zoomToMetersPerPixel,
} from "./campus-3d-utils";

export const CAMPUS_CAMERA_STORAGE_KEY = "vsu-smartmap-campus-camera-v1";
export const CAMPUS_CAMERA_VERSION = 1 as const;
export const CAMPUS_CAMERA_MIN_TILT = 0;
export const CAMPUS_CAMERA_MAX_TILT = 1.08;
export const CAMPUS_CAMERA_MIN_MPP = 0.06;
export const CAMPUS_CAMERA_MAX_MPP = Math.max(
  6,
  zoomToMetersPerPixel(VSU_3D_CAMPUS_BOUNDS.minLat, MAP_MIN_ZOOM),
);

const TWO_PI = Math.PI * 2;
const HAS_OWN = Object.prototype.hasOwnProperty;

export interface CampusCamera {
  lat: number;
  lng: number;
  mpp: number;
  bearing: number;
  tilt: number;
}

export type CampusCameraStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

interface StoredCampusCameraV1 extends CampusCamera {
  version: typeof CAMPUS_CAMERA_VERSION;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOwnFiniteNumber(
  record: Record<string, unknown>,
  key: keyof CampusCamera,
): number | null {
  if (!HAS_OWN.call(record, key)) return null;
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  const clamped = value < min ? min : value > max ? max : value;
  return clamped === 0 ? 0 : clamped;
}

/**
 * Normalizes a camera bearing in radians into `[-Math.PI, Math.PI)`.
 */
export function normalizeCampusBearing(bearing: number): number {
  if (typeof bearing !== "number" || !Number.isFinite(bearing)) return 0;
  if (bearing >= -Math.PI && bearing < Math.PI) {
    return bearing === 0 ? 0 : bearing;
  }
  let wrapped = (bearing + Math.PI) % TWO_PI;
  if (wrapped < 0) wrapped += TWO_PI;
  if (wrapped >= TWO_PI) wrapped = 0;
  const normalized = wrapped - Math.PI;
  return normalized === 0 ? 0 : normalized;
}

/**
 * Validates and whitelists a plain `{ lat, lng, mpp, bearing, tilt }` camera
 * snapshot inside VSU 3D campus bounds. Extra fields (GPS, selected IDs, etc.)
 * are never read or retained.
 */
export function sanitizeCampusCamera(value: unknown): CampusCamera | null {
  if (!isPlainRecord(value)) return null;

  const lat = readOwnFiniteNumber(value, "lat");
  const lng = readOwnFiniteNumber(value, "lng");
  const mpp = readOwnFiniteNumber(value, "mpp");
  const bearing = readOwnFiniteNumber(value, "bearing");
  const tilt = readOwnFiniteNumber(value, "tilt");

  if (
    lat === null ||
    lng === null ||
    mpp === null ||
    bearing === null ||
    tilt === null
  ) {
    return null;
  }

  if (mpp <= 0) return null;
  if (!isPointInside3dCampus({ lat, lng })) return null;

  return {
    lat,
    lng,
    mpp: clamp(mpp, CAMPUS_CAMERA_MIN_MPP, CAMPUS_CAMERA_MAX_MPP),
    bearing: normalizeCampusBearing(bearing),
    tilt: clamp(tilt, CAMPUS_CAMERA_MIN_TILT, CAMPUS_CAMERA_MAX_TILT),
  };
}

/**
 * Reads and validates the persisted campus camera from localStorage.
 * Returns `null` during SSR, on storage/privacy errors, on version mismatch,
 * or when stored data is malformed or outside campus bounds.
 */
export function readCampusCamera(
  storage?: CampusCameraStorage | null,
): CampusCamera | null {
  const raw = readLocalStorage(CAMPUS_CAMERA_STORAGE_KEY, storage);
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (
    !isPlainRecord(parsed) ||
    !HAS_OWN.call(parsed, "version") ||
    parsed.version !== CAMPUS_CAMERA_VERSION
  ) {
    return null;
  }

  return sanitizeCampusCamera(parsed);
}

/**
 * Persists a sanitized, versioned plain camera snapshot to localStorage.
 * Whitelists only `{ version, lat, lng, mpp, bearing, tilt }` (never GPS or
 * selected IDs) and returns `false` without writing on invalid input or
 * SSR/privacy/quota errors.
 */
export function saveCampusCamera(
  camera: CampusCamera,
  storage?: CampusCameraStorage | null,
): boolean {
  const sanitized = sanitizeCampusCamera(camera);
  if (!sanitized) return false;

  const payload: StoredCampusCameraV1 = {
    version: CAMPUS_CAMERA_VERSION,
    lat: sanitized.lat,
    lng: sanitized.lng,
    mpp: sanitized.mpp,
    bearing: sanitized.bearing,
    tilt: sanitized.tilt,
  };

  return writeLocalStorage(
    CAMPUS_CAMERA_STORAGE_KEY,
    JSON.stringify(payload),
    storage,
  );
}

/**
 * Clears any persisted campus camera snapshot. Safe during SSR and privacy errors.
 */
export function clearCampusCamera(
  storage?: CampusCameraStorage | null,
): boolean {
  return removeLocalStorage(CAMPUS_CAMERA_STORAGE_KEY, storage);
}
