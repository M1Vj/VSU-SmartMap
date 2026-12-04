"use client";

import { Info, Map as MapIcon, MapPin, Navigation } from "lucide-react";
import { getCategoryMeta } from "@/lib/constants/facilities";
import type { FacilityMatch } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { useApp } from "@/lib/context/app-context";
import { createFacilitySelectionRequest } from "@/lib/navigation/facility-navigation";

interface ChatFacilityCardProps {
  match: FacilityMatch;
}

export function ChatFacilityCard({ match }: ChatFacilityCardProps) {
  const { facility, matchReason } = match;
  const meta = getCategoryMeta(facility.category);
  const { selectFacility, setActiveTab, startFacilityNavigation } = useApp();

  const handleNavigate = () => {
    startFacilityNavigation(facility);
  };

  const handleViewOnMap = () => {
    const request = createFacilitySelectionRequest(facility);
    setActiveTab(request.tab, request.options);
  };

  const handleMoreInfo = () => {
    selectFacility(facility);
    setActiveTab("directory", { selectFacilityAfter: facility });
  };

  return (
    <div className="flex w-64 shrink-0 flex-col justify-between gap-3 rounded-lg border bg-card/90 p-3 transition hover:border-primary/20">
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: `${meta.color}1a`, color: meta.color }}
        >
          <MapPin className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <h4 className="truncate text-sm font-medium">{facility.name}</h4>
          <p className="text-xs font-medium text-muted-foreground">
            {meta.label}
          </p>
          {matchReason && (
            <p className="line-clamp-2 text-xs text-muted-foreground">
              {matchReason}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="sm"
          className="w-full gap-1.5 text-xs"
          onClick={handleNavigate}
        >
          <Navigation className="h-3.5 w-3.5" />
          Navigate
        </Button>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1 px-2 text-xs"
            onClick={handleViewOnMap}
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">View on Map</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1 px-2 text-xs"
            onClick={handleMoreInfo}
          >
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">More Info</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
