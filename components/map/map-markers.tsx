"use client";

import { memo } from "react";
import type { MapItem } from "@/lib/types/map";
import { MapMarker, type MapMarkerActivationHandler } from "./map-marker";

type MapMarkersProps = {
  items: readonly MapItem[];
  selectedId?: string | null;
  confirmedMarkerChoice?: { itemId: string; activationId: string } | null;
  routeDestinationId?: string | null;
  minimizeNonDestinationMarkers?: boolean;
  zoom: number;
  onSelect?: (item: MapItem) => void;
  onMarkerTapOverride?: (item: MapItem) => void;
  onMarkerActivate?: MapMarkerActivationHandler;
  onDeselect?: () => void;
  onDirections?: (item: MapItem) => number | null;
};

export const MapMarkers = memo(function MapMarkers({
  items,
  selectedId,
  confirmedMarkerChoice,
  routeDestinationId,
  minimizeNonDestinationMarkers = false,
  zoom,
  onSelect,
  onMarkerTapOverride,
  onMarkerActivate,
  onDeselect,
  onDirections,
}: MapMarkersProps) {
  return (
    <>
      {items.map((item) => (
        <MapMarker
          key={item.id}
          item={item}
          onSelect={onSelect}
          onMarkerTapOverride={onMarkerTapOverride}
          onMarkerActivate={onMarkerActivate}
          onDeselect={onDeselect}
          onDirections={onDirections}
          isSelected={item.id === selectedId}
          confirmedChoiceId={confirmedMarkerChoice?.itemId === item.id ? confirmedMarkerChoice.activationId : undefined}
          isRouteDestination={item.id === routeDestinationId}
          forceMinimized={minimizeNonDestinationMarkers && item.id !== routeDestinationId}
          zoom={zoom}
        />
      ))}
    </>
  );
});
