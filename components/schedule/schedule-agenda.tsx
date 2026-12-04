"use client";

import { useMemo } from "react";
import { MapPin, Pencil, Trash2, TriangleAlert, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { IsoWeekday, ScheduleCourse } from "@/lib/schedule/types";
import { DAY_LABELS, formatMinuteOfDay, isMeetingTba } from "@/lib/schedule/time";
import {
  analyzeDayConflicts,
  COURSE_COLOR_STYLES,
  getConflictDays,
  getDayAgendaData,
} from "@/lib/schedule/ui";

const DAYS: IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

export function ScheduleAgenda({
  courses,
  selectedDay,
  onDayChange,
  onEdit,
  onDelete,
  onMap,
  isLiveFacility,
  className,
}: {
  courses: readonly ScheduleCourse[];
  selectedDay: IsoWeekday;
  onDayChange: (day: IsoWeekday) => void;
  onEdit: (course: ScheduleCourse) => void;
  onDelete: (course: ScheduleCourse) => void;
  onMap: (facilityId: string) => void;
  isLiveFacility: (facilityId: string) => boolean;
  className?: string;
}) {
  const { entries, tbaCount } = useMemo(
    () => getDayAgendaData(courses, selectedDay),
    [courses, selectedDay],
  );
  const conflictAnalysis = useMemo(
    () => analyzeDayConflicts(courses, selectedDay),
    [courses, selectedDay],
  );
  const conflictDays = useMemo(() => getConflictDays(courses), [courses]);

  return (
    <section
      aria-labelledby="agenda-heading"
      className={className ? `space-y-4 ${className}` : "space-y-4"}
    >
      <div className="flex items-center justify-between">
        <h2 id="agenda-heading" className="text-xl font-semibold">Agenda</h2>
        <span className="text-sm text-muted-foreground">{DAY_LABELS[selectedDay]}</span>
      </div>
      <div className="flex snap-x gap-2 overflow-x-auto pb-1" aria-label="Agenda weekday">
        {DAYS.map((day) => {
          const dayHasConflict = conflictDays.has(day);
          return (
            <Button
              key={day}
              type="button"
              size="sm"
              variant={day === selectedDay ? "default" : "outline"}
              aria-pressed={day === selectedDay}
              onClick={() => onDayChange(day)}
              className="shrink-0 snap-start"
            >
              <span>{DAY_LABELS[day].slice(0, 3)}</span>
              {dayHasConflict ? (
                <>
                  <span
                    className="ml-1.5 inline-block h-2 w-2 rounded-full bg-destructive"
                    aria-hidden="true"
                  />
                  <span className="sr-only"> (has conflicts)</span>
                </>
              ) : null}
            </Button>
          );
        })}
      </div>
      {conflictAnalysis.totalPairCount > 0 ? (
        <section
          aria-labelledby="conflicts-heading"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4"
        >
          <h3 id="conflicts-heading" className="flex items-center gap-2 font-semibold text-destructive">
            <TriangleAlert className="h-4 w-4" aria-hidden="true" />
            Schedule conflicts
          </h3>
          <ul className="mt-2 space-y-1 text-sm">
            {conflictAnalysis.notices.map((notice) => (
              <li key={notice.key}>{notice.label}</li>
            ))}
          </ul>
          {conflictAnalysis.remainingPairCount > 0 ? (
            <p className="mt-2 text-sm font-medium">
              Plus {conflictAnalysis.remainingPairCount.toLocaleString()} more conflicts on {DAY_LABELS[selectedDay]}.
            </p>
          ) : null}
        </section>
      ) : null}
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No scheduled meetings for {DAY_LABELS[selectedDay]}.
        </p>
      ) : (
        <ol className="space-y-3">
          {entries.map(({ course, meeting }) => {
            const colorStyle = COURSE_COLOR_STYLES[course.color];
            const hasConflict = conflictAnalysis.conflictMeetingIds.has(
              `${course.id}:${meeting.id}`,
            );
            return (
              <li
                key={`${course.id}-${meeting.id}`}
                className={`rounded-lg border border-l-4 bg-card p-4 ${colorStyle.accentBorder} ${colorStyle.cardTint} ${
                  hasConflict ? "ring-1 ring-destructive/50" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${colorStyle.dot}`}
                        aria-hidden="true"
                      />
                      <p className="font-semibold">
                        {course.code}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {course.title}
                        </span>
                      </p>
                      {hasConflict ? (
                        <Badge variant="destructive" className="gap-1 text-xs">
                          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
                          Conflict
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-sm font-medium">
                      {formatMinuteOfDay(meeting.startMinute)}–{formatMinuteOfDay(meeting.endMinute)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {meeting.locationLabel || "TBA"}
                      {isMeetingTba(meeting) ? (
                        <Badge variant="secondary" className="ml-2">
                          TBA
                        </Badge>
                      ) : null}
                    </p>
                    {course.instructor ? (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{course.instructor}</span>
                      </p>
                    ) : null}
                    {course.notes ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {course.notes}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex gap-1">
                    {meeting.facilityId && isLiveFacility(meeting.facilityId) ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onMap(meeting.facilityId!)}
                      >
                        <MapPin className="mr-1 h-4 w-4" aria-hidden="true" />
                        Map
                      </Button>
                    ) : null}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${course.code}`}
                      onClick={() => onEdit(course)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${course.code}`}
                      onClick={() => onDelete(course)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {tbaCount > 0 ? (
        <p className="rounded-lg border px-4 py-3 text-sm text-muted-foreground">
          {tbaCount} timed {tbaCount === 1 ? "meeting has" : "meetings have"} a TBA location.{" "}
          {tbaCount === 1 ? "It remains" : "They remain"} in the agenda above.
        </p>
      ) : null}
    </section>
  );
}
