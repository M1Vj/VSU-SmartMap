"use client";

import * as React from "react";
import { LayoutList, Calendar as CalendarIcon } from "lucide-react";
import { SuggestEventDialog } from "@/components/events/suggest-event-dialog";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EventCard } from "@/components/events/event-card";
import { EventCalendar } from "@/components/events/event-calendar";
import { EventFilters } from "@/components/events/event-filters";
import type { EventTimeframeTab } from "@/lib/events/filters";
import { getUpcomingEvents } from "@/lib/events/upcoming";
import type { Event } from "@/lib/types/events";

interface EventsViewProps {
  events: Event[];
  timeframe?: EventTimeframeTab;
}

const EMPTY_CALENDAR_MESSAGES: Record<EventTimeframeTab, string> = {
  upcoming: "No upcoming events yet — check back soon or suggest one.",
  today: "No events scheduled for today.",
  week: "No events scheduled for this week.",
  past: "No past events found for the selected filter.",
};

export function EventsView({ events, timeframe = "upcoming" }: EventsViewProps) {
  const [activeTab, setActiveTab] = React.useState<"calendar" | "list">("calendar");

  const [upcomingNow, setUpcomingNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    if (timeframe !== "upcoming") return;

    const refresh = () => setUpcomingNow(new Date());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, [timeframe]);

  const visibleEvents = React.useMemo(
    () => (timeframe === "upcoming" && upcomingNow ? getUpcomingEvents(events, upcomingNow) : events),
    [events, timeframe, upcomingNow],
  );
  const visibleCount = visibleEvents.length;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-4 px-1 sm:px-0">
        <EventFilters />
      </div>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as "calendar" | "list")} className="w-full">
        <div className="mb-4 flex flex-col gap-3 px-1 sm:flex-row sm:items-center sm:justify-between sm:px-0">
          <h2 className="min-w-0 truncate text-lg font-semibold tracking-tight sm:text-xl">
            {visibleCount} {visibleCount === 1 ? "Event" : "Events"} Found
          </h2>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <TabsList className="grid h-11 w-full grid-cols-2 sm:w-[240px]">
              <TabsTrigger value="calendar" className="h-9 text-xs sm:text-sm">
                <CalendarIcon className="mr-1.5 h-3.5 w-3.5 sm:mr-2" />
                Calendar
              </TabsTrigger>
              <TabsTrigger value="list" className="h-9 text-xs sm:text-sm">
                <LayoutList className="mr-1.5 h-3.5 w-3.5 sm:mr-2" />
                List
              </TabsTrigger>
            </TabsList>
            <SuggestEventDialog />
          </div>
        </div>

        <TabsContent value="list" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {visibleEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
            {visibleEvents.length === 0 && (
              <div className="col-span-full text-center py-12 text-muted-foreground bg-muted/30 rounded-lg">
                No events match your criteria.
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="calendar" className="space-y-4">
          {visibleEvents.length === 0 && (
            <div className="rounded-lg bg-muted/30 py-6 text-center text-muted-foreground">
              {EMPTY_CALENDAR_MESSAGES[timeframe]}
            </div>
          )}
          <EventCalendar events={visibleEvents} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
