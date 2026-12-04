"use client";

import { useState } from "react";
import Image from "next/image";
import { DoorOpen, MapPinned } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCategoryMeta } from "@/lib/constants/facilities";
import type { Facility } from "@/lib/types/facility";
import { cn } from "@/lib/utils";
import { ImageZoomDialog } from "@/components/ui/image-zoom-dialog";
import type { MatchedRoomChip } from "./directory-helpers";

const MAX_VISIBLE_ROOM_CHIPS = 4;

export interface FacilityCardProps {
  facility: Facility;
  matchedRooms?: readonly MatchedRoomChip[];
  onClick?: (facility: Facility) => void;
  onViewOnMap?: (facility: Facility) => void;
  onRoomClick?: (facility: Facility, roomCode: string) => void;
  className?: string;
}

export function FacilityCard({
  facility,
  matchedRooms,
  onClick,
  onViewOnMap,
  onRoomClick,
  className,
}: FacilityCardProps) {
  const meta = getCategoryMeta(facility.category);
  const hasCoordinates = facility.coordinates?.lat && facility.coordinates?.lng;
  const [zoomOpen, setZoomOpen] = useState(false);

  const visibleMatchedRooms = matchedRooms?.slice(0, MAX_VISIBLE_ROOM_CHIPS) ?? [];
  const remainingRoomCount =
    matchedRooms && matchedRooms.length > MAX_VISIBLE_ROOM_CHIPS
      ? matchedRooms.length - MAX_VISIBLE_ROOM_CHIPS
      : 0;

  const handleClick = () => {
    onClick?.(facility);
  };

  const handleViewOnMap = (e: React.MouseEvent) => {
    e.stopPropagation();
    onViewOnMap?.(facility);
  };

  const handleImageClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoomOpen(true);
  };

  return (
    <>
      <Card
        className={cn(
          "group relative overflow-hidden transition-all duration-200",
          "hover:shadow-lg hover:scale-[1.02] focus-within:ring-2 focus-within:ring-primary",
          "flex flex-row items-stretch",
          className
        )}
      >
        {facility.imageUrl && (
          <button
            type="button"
            onClick={handleImageClick}
            className="relative z-10 overflow-hidden bg-muted w-32 sm:w-48 shrink-0 cursor-zoom-in hover:opacity-90 transition-opacity"
            title="Click to zoom"
            aria-label={`Zoom photo of ${facility.name}`}
          >
            <Image
              src={facility.imageUrl}
              alt={facility.name}
              fill
              loading="lazy"
              decoding="async"
              className="object-cover transition-transform duration-300 group-hover:scale-105"
              sizes="(max-width: 639px) 128px, 192px"
            />
          </button>
        )}

        <CardContent className="p-4 flex flex-col justify-center flex-1 min-w-0">
          <div className="mb-2 flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 text-base font-semibold leading-tight text-foreground">
              <button
                type="button"
                onClick={handleClick}
                aria-label={`View details for ${facility.name}`}
                className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:underline"
              >
                {facility.name}
              </button>
            </h3>
            {facility.code && (
              <Badge
                variant="secondary"
                className="shrink-0 font-mono text-[11px] uppercase tracking-wide"
              >
                {facility.code}
              </Badge>
            )}
          </div>

          {visibleMatchedRooms.length > 0 && (
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              {visibleMatchedRooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRoomClick?.(facility, room.roomCode);
                  }}
                  title={room.name ? `${room.roomCode} — ${room.name}` : room.roomCode}
                  className="relative z-10 inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <DoorOpen className="h-3 w-3 shrink-0" aria-hidden />
                  <span className="font-mono">{room.roomCode}</span>
                </button>
              ))}
              {remainingRoomCount > 0 && (
                <span className="text-[11px] text-muted-foreground">
                  +{remainingRoomCount} more
                </span>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <Badge
              className="text-xs"
              style={{
                backgroundColor: meta.color,
                color: "#ffffff",
                borderColor: meta.color
              }}
            >
              {meta.label}
            </Badge>

            {hasCoordinates && onViewOnMap && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleViewOnMap}
                className="relative z-10 h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                aria-label={`View ${facility.name} on map`}
              >
                <MapPinned className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Map</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {zoomOpen && facility.imageUrl && (
        <ImageZoomDialog
          open={zoomOpen}
          onOpenChange={setZoomOpen}
          src={facility.imageUrl}
          alt={facility.name}
        />
      )}
    </>
  );
}
