"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, MapPin, Navigation } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useApp } from "@/lib/context/app-context";
import { computeNextClassDisplay } from "@/lib/schedule/next-class";
import { COURSE_COLOR_STYLES } from "@/lib/schedule/ui";
import type { ScheduleCourse } from "@/lib/schedule/types";
import type { Facility } from "@/lib/types/facility";

export interface NextClassCardProps {
  courses: readonly ScheduleCourse[];
  facilitiesById: ReadonlyMap<string, Facility>;
  knownFacilityIds: ReadonlySet<string>;
  onOpenOnMap: (facilityId: string) => void;
  onWalkThere?: (facility: Facility) => void;
}

export function NextClassCard({
  courses,
  facilitiesById,
  knownFacilityIds,
  onOpenOnMap,
  onWalkThere,
}: NextClassCardProps) {
  const { startFacilityNavigation } = useApp();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      setNow(new Date());
      interval = setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  const display = useMemo(
    () => computeNextClassDisplay(courses, now),
    [courses, now],
  );

  if (!display) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-2 p-5">
          <p className="text-sm font-medium text-muted-foreground">Next class</p>
          <h2 className="text-xl font-semibold">Nothing scheduled yet</h2>
          <p className="text-sm text-muted-foreground">
            Add a meeting with a recurring time to see live countdowns and quick walking directions here.
          </p>
        </CardContent>
      </Card>
    );
  }

  const { occurrence } = display;
  const colorStyle = COURSE_COLOR_STYLES[occurrence.course.color];
  const facilityId = occurrence.meeting.facilityId;
  const facility = facilityId ? facilitiesById.get(facilityId) : undefined;
  const hasKnownFacility = Boolean(facilityId && knownFacilityIds.has(facilityId));
  const walkHandler = onWalkThere ?? startFacilityNavigation;

  return (
    <Card
      className={`border-l-4 ${colorStyle.accentBorder} ${colorStyle.cardTint}`}
    >
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${colorStyle.dot}`}
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-muted-foreground">
              {display.eyebrow}
            </span>
            <Badge
              variant={
                display.urgency === "leave-now"
                  ? "default"
                  : display.urgency === "active"
                    ? "secondary"
                    : "outline"
              }
              className="gap-1 font-medium"
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              {display.countdownText}
            </Badge>
          </div>
          <h2 className="truncate text-xl font-semibold">
            {occurrence.course.code} · {occurrence.course.title}
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {display.dayLabel}, {display.timeRangeText}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{display.locationText}</span>
              {display.isTba ? (
                <Badge variant="secondary" className="ml-1 text-[11px]">
                  TBA
                </Badge>
              ) : null}
            </span>
          </p>
        </div>
        {hasKnownFacility && facility ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => walkHandler(facility)}
            >
              <Navigation className="mr-2 h-4 w-4" aria-hidden="true" />
              Walk there
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenOnMap(facility.id)}
            >
              <MapPin className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Map
            </Button>
          </div>
        ) : hasKnownFacility && facilityId ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenOnMap(facilityId)}
          >
            Open facility on map
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
