"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CalendarDays, Camera, Gamepad2, MapPinned, Pencil } from "lucide-react";
import { usePinLaunch } from "@/components/map/play-from-pin";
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
  const launch = usePinLaunch();
  const open = !!selectedFacility && (!isMapPage || facilitySheetOpen);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const [fullFacility, setFullFacility] = useState<Facility | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [eventDialogOpen, setEventDialogOpen] = useState(false);

  const selectedFacilityId = selectedFacility?.id ?? null;
  const [uploadRequest, setUploadRequest] = useState(0);
  const requestUpload = () => setUploadRequest(n => n + 1);
  useEffect(() => {
    setUploadRequest(0);
  }, [open, selectedFacilityId]);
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
          className="flex h-[85dvh] max-h-[85dvh] w-[90vw] max-w-lg flex-col gap-0 p-0 sm:h-[90dvh] sm:max-h-[90dvh]"
        >
          <VisuallyHidden>
            <DialogTitle>{displayFacility?.name ?? "Facility Details"}</DialogTitle>
            <DialogDescription>Details for {displayFacility?.name ?? "selected facility"}</DialogDescription>
          </VisuallyHidden>

          {displayFacility && (
            <>
              <div className="flex shrink-0 flex-wrap items-center gap-2 pl-6 pr-12 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={handleSeeInMap}
                >
                  <MapPinned className="h-4 w-4" aria-hidden />
                  See in map
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="gap-2"
                  onClick={() => setSuggestOpen(true)}
                >
                  <Pencil className="h-4 w-4" aria-hidden />
                  Suggest Edit
                </Button>
                <Button type="button" className="min-h-11 w-full gap-2 bg-emerald-900 font-bold text-white hover:bg-emerald-800"
                  aria-label={`Upload photo for ${displayFacility.name}`} onClick={requestUpload}>
                  <Camera aria-hidden="true" /> Upload photo
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
                <div className="space-y-6 pb-6 pt-4">
                  <FacilityHeader
                    facility={displayFacility}
                    onAddPhoto={requestUpload}
                    parentOpen={open}
                  />
                  {loadingDetails && !displayFacility.description && (
                    <div className="space-y-2 px-1">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                      <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
                    </div>
                  )}
                  <ActionButtons facility={displayFacility} />
                  {isMapPage && launch && (
                    <Button type="button" variant="outline" className="w-full gap-2"
                      onClick={() => {
                        setFacilitySheetOpen(false);
                        launch(displayFacility);
                      }}>
                      <Gamepad2 aria-hidden="true" /> Explore here in Play mode
                    </Button>
                  )}
                  <div id="pin-photos" tabIndex={-1} className="scroll-m-4 rounded-xl">
                    <CampusPhotos facility={displayFacility} source="map" uploadRequest={uploadRequest} />
                  </div>
                  <ContactInfo
                    address="Visayas State University, Baybay City, Leyte"
                    contact={{
                      website: displayFacility.website,
                      facebook: displayFacility.facebook,
                      phone: displayFacility.phone,
                    }}
                  />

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
                </div>
              </div>
            </>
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
