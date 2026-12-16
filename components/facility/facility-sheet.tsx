"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarDays, MapPinned, Pencil } from "lucide-react";
import { FacilityHeader } from "./facility-header";
import { ContactInfo } from "./contact-info";
import { RoomList } from "./room-list";
import { ActionButtons } from "./action-buttons";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { useApp } from "@/lib/context/app-context";
import { createFacilitySelectionRequest } from "@/lib/navigation/facility-navigation";
import { getEvents } from "@/lib/actions/events";
import { getUpcomingEvents } from "@/lib/events/upcoming";
import { formatManilaEventRange, getEventLiveStatus } from "@/lib/events/time";
import type { Event } from "@/lib/types/events";
import type { Facility } from "@/lib/types/facility";
import { needsFullFacilityDetails } from "./facility-helpers";

const CampusPhotos = dynamic(
  () => import("./campus-photos").then((module) => module.CampusPhotos),
  { ssr: false }
);

const SuggestEditModal = dynamic(
  () => import("@/components/suggestions/suggest-edit-modal").then((module) => module.SuggestEditModal),
  { ssr: false }
);

const EventDetailsDialog = dynamic(
  () => import("@/components/events/event-details-dialog").then((module) => module.EventDetailsDialog),
  { ssr: false }
);

export function FacilitySheet() {
  const pathname = usePathname();
  const {
    selectedFacility,
    selectFacility,
    facilitySheetOpen,
    setActiveTab,
    setFacilitySheetOpen,
  } = useApp();
  const isMapPage = pathname === "/";
  const open = !!selectedFacility && (!isMapPage || facilitySheetOpen);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const [fullFacility, setFullFacility] = useState<Facility | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [eventDialogOpen, setEventDialogOpen] = useState(false);

  const selectedFacilityId = selectedFacility?.id ?? null;
  const requiresFullDetails = needsFullFacilityDetails(selectedFacility);

  useEffect(() => {
    if (!open || !selectedFacilityId) {
      setSuggestOpen(false);
      setFullFacility(null);
      setLoadingDetails(false);
      return;
    }

    if (!requiresFullDetails || fullFacility?.id === selectedFacilityId) {
      setLoadingDetails(false);
      return;
    }

    let cancelled = false;
    setLoadingDetails(true);

    import("@/lib/supabase/queries/facilities")
      .then(({ getFacilityById }) => getFacilityById({ id: selectedFacilityId }))
      .then(({ data }) => {
        if (!cancelled && data) {
          setFullFacility(data);
        }
      })
      .catch(() => {
        // Keep lite details gracefully when offline or request fails.
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDetails(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedFacilityId, requiresFullDetails, fullFacility?.id]);

  useEffect(() => {
    if (!open || !selectedFacilityId) {
      setUpcomingEvents([]);
      setSelectedEvent(null);
      setEventDialogOpen(false);
      return;
    }

    let cancelled = false;

    getEvents({ timeframe: "upcoming", locationId: selectedFacilityId })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          setUpcomingEvents([]);
          return;
        }
        setUpcomingEvents(getUpcomingEvents(data).slice(0, 3));
      })
      .catch(() => {
        if (!cancelled) {
          setUpcomingEvents([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedFacilityId]);

  // Use full details if available, otherwise fall back to passed facility (Lite)
  const displayFacility = fullFacility?.id === selectedFacility?.id ? fullFacility : selectedFacility;

  const handleSeeInMap = () => {
    if (!displayFacility) return;

    if (isMapPage) {
      setFacilitySheetOpen(false);
      return;
    }

    const request = createFacilitySelectionRequest(displayFacility);
    setActiveTab(request.tab, request.options);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(isOpen) => {
          if (isOpen) return;

          if (isMapPage) {
            setFacilitySheetOpen(false);
            return;
          }

          selectFacility(null);
        }}
      >
        <DialogContent
          data-facility-sheet=""
          className="block max-h-[90dvh] w-[calc(100vw-1rem)] max-w-md overflow-y-auto overscroll-contain rounded-xl p-0 [&>button]:right-2 [&>button]:top-2 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center [&>button]:rounded-full [&>button]:bg-background/95 [&>button]:opacity-100 [&>button]:shadow-sm [&>button:hover]:bg-accent"
          onOpenAutoFocus={(event) => {
            // Keep the title and image at the top. A late-loading room or
            // contributor action should never take initial focus.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <VisuallyHidden>
            <DialogDescription>Details for {displayFacility?.name ?? "selected facility"}</DialogDescription>
          </VisuallyHidden>

          {displayFacility && (
            <div key={displayFacility.id}>
              <FacilityHeader key={displayFacility.imageUrl} facility={displayFacility} />
              <div className="space-y-4 p-4 sm:px-5 sm:pb-5">
                {loadingDetails && !displayFacility.description && (
                  <div className="space-y-2 px-1">
                    <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
                  </div>
                )}
                <ActionButtons facility={displayFacility} />
                <ContactInfo
                  address="Visayas State University, Baybay City, Leyte"
                  contact={{
                    website: displayFacility.website,
                    facebook: displayFacility.facebook,
                    phone: displayFacility.phone,
                  }}
                />

                <div id="pin-photos" tabIndex={-1} className="scroll-m-4">
                  <CampusPhotos facility={displayFacility} source="map" />
                </div>

                {upcomingEvents.length > 0 && (
                  <>
                    <div className="h-px bg-border" />
                    <section className="space-y-2.5" aria-label="Upcoming Events Here">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                          <CalendarDays className="h-4 w-4" aria-hidden />
                          Upcoming Events Here
                        </h3>
                        <Link
                          href="/events"
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          All events
                        </Link>
                      </div>
                      <div className="space-y-2">
                        {upcomingEvents.map((event) => {
                          const status = getEventLiveStatus(event);
                          return (
                            <button
                              key={event.id}
                              type="button"
                              onClick={() => {
                                setSelectedEvent(event);
                                setEventDialogOpen(true);
                              }}
                              className="w-full rounded-md border bg-muted/20 px-3 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="min-w-0 truncate text-sm font-medium text-foreground">
                                  {event.title}
                                </p>
                                {status && (status.kind === "live" || status.kind === "soon") && (
                                  <Badge
                                    variant={status.kind === "live" ? "default" : "secondary"}
                                    className={
                                      status.kind === "live"
                                        ? "shrink-0 bg-emerald-600 text-[10px] text-white hover:bg-emerald-600"
                                        : "shrink-0 text-[10px]"
                                    }
                                  >
                                    {status.label}
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {formatManilaEventRange(event.startTime, event.endTime)}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </>
                )}

                {displayFacility.hasRooms && (
                  <>
                    <div className="h-px bg-border" />
                    <RoomList facilityId={displayFacility.id} facilityName={displayFacility.name} facilityCode={displayFacility.code} />
                  </>
                )}
                <div className="flex flex-wrap items-center justify-between gap-1 border-t pt-2">
                  <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={handleSeeInMap}>
                    <MapPinned aria-hidden />
                    {isMapPage ? "Back to map" : "View on map"}
                  </Button>
                  <Button type="button" variant="ghost" className="min-h-11 px-2 text-muted-foreground" onClick={() => setSuggestOpen(true)}>
                    <Pencil aria-hidden />
                    Suggest edit
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {suggestOpen && displayFacility && (
        <SuggestEditModal
          facility={displayFacility}
          open
          onOpenChange={(isOpen) => setSuggestOpen(isOpen)}
        />
      )}
      {eventDialogOpen && selectedEvent && (
        <EventDetailsDialog
          open={eventDialogOpen}
          onOpenChange={(nextOpen) => {
            setEventDialogOpen(nextOpen);
            if (!nextOpen) setSelectedEvent(null);
          }}
          event={selectedEvent}
        />
      )}
    </>
  );
}
