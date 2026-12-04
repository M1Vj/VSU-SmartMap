import { VSU_MAIN_GATE } from "@/lib/constants/map";
import { haversineMeters, type LatLngPoint } from "./distance";

export const WALK_PRESET_IDS = [
  "main_gate",
  "cas",
  "cet",
  "cfnr",
  "library",
  "lower_campus",
  "vsu_market",
] as const;

export type WalkPresetId = (typeof WALK_PRESET_IDS)[number];

export type WalkPreset = {
  readonly id: WalkPresetId;
  readonly shortLabel: string;
  readonly label: string;
  readonly coordinates: LatLngPoint;
};

export const DEFAULT_WALK_PRESET_ID: WalkPresetId = "main_gate";

/**
 * Real VSU Baybay Main Campus landmark coordinates sourced from
 * `lib/constants/map.ts` (Main Gate) and `supabase/seed.sql` facilities.
 */
export const VSU_WALK_PRESETS: readonly WalkPreset[] = [
  {
    id: "main_gate",
    shortLabel: "Main Gate",
    label: "VSU Main Gate",
    coordinates: { lat: VSU_MAIN_GATE.lat, lng: VSU_MAIN_GATE.lng },
  },
  {
    id: "cas",
    shortLabel: "CAS",
    label: "College of Arts and Sciences",
    coordinates: { lat: 10.74661, lng: 124.79708 },
  },
  {
    id: "cet",
    shortLabel: "CET",
    label: "College of Engineering & Technology",
    coordinates: { lat: 10.74702, lng: 124.79497 },
  },
  {
    id: "cfnr",
    shortLabel: "CFNR",
    label: "College of Forestry & Natural Resources",
    coordinates: { lat: 10.74715, lng: 124.7975 },
  },
  {
    id: "library",
    shortLabel: "Library",
    label: "VSU Library",
    coordinates: { lat: 10.74386, lng: 124.79471 },
  },
  {
    id: "lower_campus",
    shortLabel: "Lower Campus",
    label: "Lower Campus (Lower Oval)",
    coordinates: { lat: 10.74159, lng: 124.79028 },
  },
  {
    id: "vsu_market",
    shortLabel: "VSU Market",
    label: "VSU Market Complex",
    coordinates: { lat: 10.74211, lng: 124.79472 },
  },
] as const;

const PRESET_BY_ID = new Map<WalkPresetId, WalkPreset>(
  VSU_WALK_PRESETS.map((preset) => [preset.id, preset]),
);

export function getWalkPresetById(id: string | null | undefined): WalkPreset | null {
  if (!id) return null;
  return PRESET_BY_ID.get(id as WalkPresetId) ?? null;
}

export function findMatchingWalkPreset(
  point: LatLngPoint,
  toleranceMeters: number = 25,
): WalkPreset | null {
  let closest: WalkPreset | null = null;
  let closestMeters = Number.POSITIVE_INFINITY;

  for (const preset of VSU_WALK_PRESETS) {
    const distance = haversineMeters(point, preset.coordinates);
    if (distance <= toleranceMeters && distance < closestMeters) {
      closest = preset;
      closestMeters = distance;
    }
  }

  return closest;
}
