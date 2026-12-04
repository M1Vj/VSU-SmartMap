"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Clock, MapPin, Navigation } from "lucide-react";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApp } from "@/lib/context/app-context";
import { getCachedFacilities } from "@/lib/cache/facilities-cache";
import { downloadEventIcs } from "@/lib/events/ics";
import { formatManilaEventRange, getEventLiveStatus } from "@/lib/events/time";
import { sanitizeExternalHttpUrl } from "@/components/facility/facility-helpers";
import type { Event } from "@/lib/types/events";
import { cn } from "@/lib/utils";

interface EventCardProps {
  event: Event;
  className?: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  academic: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
  sports: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
  cultural: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300",
  religious: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300",
  other: "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300",
};

export function EventCard({ event, className }: EventCardProps) {
  const router = useRouter();
  const { startFacilityNavigation } = useApp();
  const [now, setNow] = React.useState<Date | null>(null);
  const [isNavigating, setIsNavigating] = React.useState(false);

  React.useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const liveStatus = React.useMemo(
    () => (now ? getEventLiveStatus(event, now) : null),
    [event, now],
  );

  const locationHref = event.locationId
    ? `/?facility=${encodeURIComponent(event.locationId)}`
    : event.locationText
      ? `/?q=${encodeURIComponent(event.locationText)}`
      : null;

  const handleNavigate = async () => {
    if (!event.locationId) return;
    setIsNavigating(true);
    try {
      const { getFacilityById } = await import("@/lib/supabase/queries/facilities");
      const { data } = await getFacilityById({ id: event.locationId });
      if (data) {
        startFacilityNavigation(data);
        return;
      }

      const cached = await getCachedFacilities();
      const cachedMatch = cached?.find((facility) => facility.id === event.locationId);
      if (cachedMatch) {
        startFacilityNavigation(cachedMatch);
        return;
      }

      router.push(`/?facility=${encodeURIComponent(event.locationId)}&navigate=1`, { scroll: false });
    } catch {
      const cached = await getCachedFacilities();
      const cachedMatch = cached?.find((facility) => facility.id === event.locationId);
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
    const url =
      typeof window !== "undefined" && locationHref
        ? new URL(locationHref, window.location.origin).toString()
        : undefined;
    downloadEventIcs(event, { url });
  };

  const safeImageUrl = sanitizeExternalHttpUrl(event.imageUrl);

  return (
    <Card className={cn("overflow-hidden flex flex-col h-full hover:shadow-md transition-shadow", className)}>
      {safeImageUrl && (
        <div className="relative aspect-video w-full bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={safeImageUrl}
            alt={event.title}
            className="absolute inset-0 w-full h-full object-cover"
          />
        </div>
      )}
      
      <CardHeader className="p-4 pb-2 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-semibold text-lg line-clamp-2 leading-tight tracking-tight">
            {event.title}
          </h3>
          <Badge className={cn("hover:bg-opacity-80 border-0 shrink-0", CATEGORY_COLORS[event.category] || CATEGORY_COLORS.other)}>
            {event.category.charAt(0).toUpperCase() + event.category.slice(1)}
          </Badge>
        </div>

        {liveStatus && (
          <div className="flex items-center gap-1.5">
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
          </div>
        )}
      </CardHeader>
      
      <CardContent className="p-4 py-2 flex-grow space-y-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" />
          <span>
            {formatManilaEventRange(event.startTime, event.endTime)}
          </span>
        </div>
        
        {(event.locationText || event.locationId) && (
          <div className="flex items-start gap-2">
            <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
            {locationHref ? (
              <Link href={locationHref} className="line-clamp-2 text-primary hover:underline">
                {event.locationText || "View location"}
              </Link>
            ) : (
              <span className="line-clamp-2">
                {event.locationText || "See map for location"}
              </span>
            )}
          </div>
        )}
        
        {event.description && (
          <p className="mt-2 line-clamp-3 text-sm text-foreground/80">
            {event.description}
          </p>
        )}
      </CardContent>

      <CardFooter className="p-4 pt-2 flex flex-wrap items-center gap-2 border-t bg-muted/10">
        {event.locationId && (
          <Button
            type="button"
            size="sm"
            className="gap-1.5 h-8 text-xs"
            onClick={handleNavigate}
            loading={isNavigating}
          >
            <Navigation className="h-3.5 w-3.5" aria-hidden />
            Navigate
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 h-8 text-xs"
          onClick={handleAddToCalendar}
        >
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden />
          Add to Calendar
        </Button>
      </CardFooter>
    </Card>
  );
}
