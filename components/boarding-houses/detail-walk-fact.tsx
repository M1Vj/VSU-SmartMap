"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";

import { useWalkEstimate } from "@/components/boarding-houses/use-walk-estimate";
import type { LatLngPoint } from "@/lib/boarding-houses/distance";
import { formatWalkEstimateLabel } from "@/lib/boarding-houses/labels";
import {
  DEFAULT_WALK_PRESET_ID,
  getWalkPresetById,
  VSU_WALK_PRESETS,
  type WalkPresetId,
} from "@/lib/boarding-houses/walk-presets";
import { cn } from "@/lib/utils";

type DetailWalkFactProps = {
  coordinates: LatLngPoint;
  ownerMinutes: number | null;
};

export function DetailWalkFact({
  coordinates,
  ownerMinutes,
}: DetailWalkFactProps) {
  const [presetId, setPresetId] = useState<WalkPresetId>(DEFAULT_WALK_PRESET_ID);
  const activePreset = getWalkPresetById(presetId) ?? VSU_WALK_PRESETS[0];

  const { estimate, loading } = useWalkEstimate(coordinates, {
    reference: activePreset.coordinates,
    debounceMs: 150,
  });

  const label = loading
    ? `Measuring walk to ${activePreset.shortLabel}…`
    : estimate
      ? formatWalkEstimateLabel(estimate, activePreset.shortLabel)
      : presetId === DEFAULT_WALK_PRESET_ID && ownerMinutes !== null
        ? `${ownerMinutes} min walk to Main Gate (owner estimate)`
        : `Calculating walk to ${activePreset.shortLabel}…`;

  return (
    <div className="space-y-2 rounded-xl bg-muted/70 p-3">
      <div className="flex items-start gap-2">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="leading-snug">{label}</span>
      </div>
      <div
        className="flex flex-wrap gap-1"
        role="group"
        aria-label="Walk time from VSU college or landmark"
      >
        {VSU_WALK_PRESETS.map((preset) => {
          const active = preset.id === activePreset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => setPresetId(preset.id)}
              title={preset.label}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground"
                  : "border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {preset.shortLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}
