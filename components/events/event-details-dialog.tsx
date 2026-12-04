"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Clock, MapPin, Navigation } from "lucide-react";

import type { Event } from "@/lib/types/events";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DialogScaffoldBody,
  DialogScaffoldContent,
  DialogScaffoldFooter,
  DialogScaffoldHeader,
} from "@/components/ui/dialog-scaffold";
import { useApp } from "@/lib/context/app-context";
import { getCachedFacilities } from "@/lib/cache/facilities-cache";
import { downloadEventIcs } from "@/lib/events/ics";
import { formatManilaEventRange, getEventLiveStatus } from "@/lib/events/time";
import { sanitizeExternalHttpUrl } from "@/components/facility/facility-helpers";

interface EventDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: Event | null;
}

const CATEGORY_BADGE: Record<Event["category"], string> = {
  academic: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
  sports: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
  cultural: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300",
  religious: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
  other: "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300",
};

export function EventDetailsDialog({ open, onOpenChange, event }: EventDetailsDialogProps) {
  const router = useRouter();
  const { startFacilityNavigation } = useApp();
  const [now, setNow] = React.useState<Date | null>(null);
  const [isNavigating, setIsNavigating] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  const liveStatus = React.useMemo(
    () => (event && now ? getEventLiveStatus(event, now) : null),
    [event, now],
  );

  const locationHref = React.useMemo(() => {
    if (!event) return null;
    if (event.locationId) return `/?facility=${encodeURIComponent(event.locationId)}`;
    if (event.locationText) return `/?q=${encodeURIComponent(event.locationText)}`;
    return null;
  }, [event]);

  const handleNavigate = async () => {
    if (!event?.locationId) return;
    setIsNavigating(true);
    try {
      const { getFacilityById } = await import("@/lib/supabase/queries/facilities");
      const { data } = await getFacilityById({ id: event.locationId });
      if (data) {
        onOpenChange(false);
        startFacilityNavigation(data);
        return;
      }

      const cached = await getCachedFacilities();
      const cachedMatch = cached?.find((facility) => facility.id === event.locationId);
      if (cachedMatch) {
        onOpenChange(false);
        startFacilityNavigation(cachedMatch);
        return;
      }

      onOpenChange(false);
      router.push(`/?facility=${encodeURIComponent(event.locationId)}&navigate=1`, { scroll: false });
    } catch {
      const cached = await getCachedFacilities();
      const cachedMatch = cached?.find((facility) => facility.id === event.locationId);
      onOpenChange(false);
      if (cachedMatch) {
        startFacilityNavigation(cachedMatch);
      } else {
        router.push(`/?facility=${encodeURIComponent(event.locationId)}&navigate=1`, { scroll: false });
      }
    } finally {
      setIsNavigating(false);
    }
  };

  const handleAddToCalendar = () => {
    if (!event) return;
    const url =
      typeof window !== "undefined" && locationHref
        ? new URL(locationHref, window.location.origin).toString()
        : undefined;
    downloadEventIcs(event, { url });
  };

  const safeImageUrl = sanitizeExternalHttpUrl(event?.imageUrl);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogScaffoldContent className="sm:max-w-[560px]">
        <DialogScaffoldHeader>
          <DialogTitle className="flex items-start justify-between gap-3">
            <span className="min-w-0 truncate">{event?.title ?? "Event"}</span>
            {event && (
              <Badge className={CATEGORY_BADGE[event.category] ?? CATEGORY_BADGE.other}>
                {event.category.charAt(0).toUpperCase() + event.category.slice(1)}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <span>Event details</span>
            {liveStatus && (
              <>
                {liveStatus.kind === "live" && (
                  <Badge className="gap-1.5 border-0 bg-emerald-600 text-white hover:bg-emerald-600">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden />
                    {liveStatus.label}
                  </Badge>
                )}
                {liveStatus.kind === "soon" && (
                  <Badge variant="secondary" className="text-xs font-medium text-amber-800 bg-amber-100 dark:bg-amber-950 dark:text-amber-200">
                    {liveStatus.label}
                  </Badge>
                )}
                {liveStatus.kind === "upcoming" && (
                  <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
                    {liveStatus.label}
                  </Badge>
                )}
                {liveStatus.kind === "ended" && (
                  <Badge variant="secondary" className="text-xs font-normal text-muted-foreground">
                    {liveStatus.label}
                  </Badge>
                )}
              </>
            )}
          </DialogDescription>
        </DialogScaffoldHeader>

        <DialogScaffoldBody>
          {!event ? (
            <div className="text-sm text-muted-foreground">No event selected.</div>
          ) : (
            <div className="space-y-4">
              {safeImageUrl && (
                <div className="relative aspect-video w-full overflow-hidden rounded-md border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={safeImageUrl}
                    alt={event.title}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>
                    {formatManilaEventRange(event.startTime, event.endTime, { includeYear: true })}
                  </span>
                </div>

                {(event.locationText || event.locationId) && (
                  <div className="flex items-start gap-2 text-muted-foreground">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                    {locationHref ? (
                      <Link href={locationHref} className="break-words text-primary hover:underline">
                        {event.locationText || "View location"}
                      </Link>
                    ) : (
                      <span className="break-words">{event.locationText || "See map for location"}</span>
                    )}
                  </div>
                )}
              </div>

              {event.description && (
                <div className="rounded-md border bg-background p-3 text-sm leading-relaxed">
                  {event.description}
                </div>
              )}
            </div>
          )}
        </DialogScaffoldBody>

        <DialogScaffoldFooter className="flex flex-wrap items-center justify-end gap-2">
          {event && (
            <Button type="button" variant="outline" className="gap-1.5" onClick={handleAddToCalendar}>
              <CalendarPlus className="h-4 w-4" aria-hidden />
              Add to Calendar (.ics)
            </Button>
          )}
          {event?.locationId && (
            <Button type="button" className="gap-1.5" onClick={handleNavigate} loading={isNavigating}>
              <Navigation className="h-4 w-4" aria-hidden />
              Navigate
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogScaffoldFooter>
      </DialogScaffoldContent>
    </Dialog>
  );
}
