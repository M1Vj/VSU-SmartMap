"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { TriangleAlert } from "lucide-react";
import type { IsoWeekday, ScheduleCourse } from "@/lib/schedule/types";
import {
  DAY_SHORT_LABELS,
  formatMinuteOfDay,
  getManilaWeekPosition,
  type ManilaWeekPosition,
} from "@/lib/schedule/time";
import {
  buildWeekGridModel,
  COURSE_COLOR_STYLES,
  getSafeWeekGridBlockRect,
  WEEK_GRID_HEIGHT_PX,
  WEEK_GRID_MIN_BLOCK_HEIGHT_PX,
} from "@/lib/schedule/ui";


function ManilaCurrentTimeLine({
  day,
  position,
}: {
  day: IsoWeekday;
  position: ManilaWeekPosition;
}) {
  if (position.weekday !== day) return null;
  const topPercent = Math.min(99.8, Math.max(0, (position.minuteOfDay / 1440) * 100));

  return (
    <div
      aria-label={`Current Manila time: ${formatMinuteOfDay(position.minuteOfDay)}`}
      className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
      style={{ top: `${topPercent}%` }}
    >
      <span className="-ml-1 h-2.5 w-2.5 shrink-0 rounded-full bg-destructive shadow-sm" />
      <span className="h-0.5 w-full bg-destructive/90" />
    </div>
  );
}

export function ScheduleWeekGrid({
  courses,
  onEditCourse,
  className,
}: {
  courses: readonly ScheduleCourse[];
  onEditCourse?: (course: ScheduleCourse) => void;
  className?: string;
}) {
  const model = useMemo(() => buildWeekGridModel(courses), [courses]);
  const [manilaPosition, setManilaPosition] = useState<ManilaWeekPosition>(() =>
    getManilaWeekPosition(new Date()),
  );

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      setManilaPosition(getManilaWeekPosition(new Date()));
      interval = setInterval(
        () => setManilaPosition(getManilaWeekPosition(new Date())),
        60_000,
      );
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  const todayWeekday = manilaPosition.weekday;
  const sectionClass = className ?? "hidden lg:block";

  if (model.kind === "fallback") {
    return (
      <section
        aria-labelledby="week-heading"
        className={`${sectionClass} rounded-lg border border-dashed p-5`}
      >
        <h2 id="week-heading" className="text-xl font-semibold">
          Weekly timetable simplified
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          This schedule has {model.occurrenceCount.toLocaleString()} weekly
          meeting occurrences, so the visual grid is unavailable to keep the
          planner responsive. The complete semantic agenda above remains
          available for every day.
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="week-heading" className={sectionClass}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="week-heading" className="text-xl font-semibold">
          Weekly timetable
        </h2>
        {onEditCourse ? (
          <p className="text-xs text-muted-foreground">
            Click a class block to edit
          </p>
        ) : null}
      </div>
      <p className="sr-only">
        Meetings that overlap are displayed in separate columns and include conflict text in the agenda.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <div className="grid min-w-[900px] grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] bg-card">
          <div className="border-b p-2" />
          {model.days.map(({ day, conflictMeetingIds }) => {
            const isToday = day === todayWeekday;
            const hasDayConflict = conflictMeetingIds.size > 0;
            return (
              <div
                key={day}
                className={`flex items-center justify-center gap-1.5 border-b border-l p-2 text-center text-sm font-semibold ${
                  isToday ? "bg-primary/10 text-primary" : ""
                }`}
              >
                <span>{DAY_SHORT_LABELS[day]}</span>
                {hasDayConflict ? (
                  <>
                    <span
                      className="inline-block h-2 w-2 rounded-full bg-destructive"
                      aria-hidden="true"
                    />
                    <span className="sr-only"> (has conflicts)</span>
                  </>
                ) : null}
              </div>
            );
          })}
          <div className="relative border-r" style={{ height: WEEK_GRID_HEIGHT_PX }}>
            {Array.from({ length: 24 }, (_, index) => index * 60).map((minute) => (
              <span
                key={minute}
                className="absolute right-2 text-xs text-muted-foreground"
                style={{ top: `${(minute / 1440) * 100}%` }}
              >
                {formatMinuteOfDay(minute)}
              </span>
            ))}
          </div>
          {model.days.map(({ day, conflictMeetingIds, blocks }) => {
            const isToday = day === todayWeekday;
            return (
              <div
                key={day}
                style={{ height: WEEK_GRID_HEIGHT_PX }}
                className={`relative overflow-hidden border-l ${
                  isToday ? "bg-primary/[0.02]" : ""
                }`}
              >
                {Array.from({ length: 23 }, (_, index) => (index + 1) * 60).map(
                  (minute) => (
                    <div
                      key={minute}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 border-t border-border/40"
                      style={{ top: `${(minute / 1440) * 100}%` }}
                    />
                  ),
                )}
                <ManilaCurrentTimeLine day={day} position={manilaPosition} />
                {blocks.map(({ course, meeting, column, columnCount }) => {
                  const rect = getSafeWeekGridBlockRect(
                    meeting.startMinute,
                    meeting.endMinute,
                    WEEK_GRID_HEIGHT_PX,
                    WEEK_GRID_MIN_BLOCK_HEIGHT_PX,
                  );
                  const hasConflict = conflictMeetingIds.has(
                    `${course.id}:${meeting.id}`,
                  );
                  const colorStyle = COURSE_COLOR_STYLES[course.color];
                  const durationMinutes =
                    meeting.endMinute - meeting.startMinute;
                  const style = {
                    top: `${rect.topPercent}%`,
                    height: `${rect.heightPercent}%`,
                    left: `${(column / columnCount) * 100}%`,
                    width: `${100 / columnCount}%`,
                    ...(columnCount > 1 ? { minWidth: 0 } : {}),
                  } satisfies CSSProperties;

                  const tooltipParts = [
                    `${course.code} — ${course.title}`,
                    `${formatMinuteOfDay(meeting.startMinute)} to ${formatMinuteOfDay(meeting.endMinute)}`,
                    meeting.locationLabel || "TBA",
                    ...(course.instructor ? [`Instructor: ${course.instructor}`] : []),
                    ...(course.notes ? [`Notes: ${course.notes}`] : []),
                    ...(hasConflict ? ["Conflict"] : []),
                  ];
                  const tooltip = tooltipParts.join(" · ");
                  const blockClasses = `absolute z-10 flex flex-col items-start justify-start overflow-hidden rounded-sm border border-l-4 px-1.5 py-1 text-left text-xs transition-colors focus-visible:z-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${colorStyle.block} ${
                    hasConflict ? "ring-1 ring-inset ring-destructive" : ""
                  }`;

                  const blockContent = (
                    <>
                      <div className="flex w-full items-center justify-between gap-1">
                        <strong className="truncate font-semibold">
                          {course.code}
                        </strong>
                        {hasConflict ? (
                          <span
                            className="inline-flex shrink-0 items-center rounded bg-destructive px-1 py-0.5 text-[10px] font-semibold leading-none text-destructive-foreground"
                            aria-hidden="true"
                          >
                            <TriangleAlert className="h-2.5 w-2.5" />
                          </span>
                        ) : null}
                      </div>
                      <span className="block w-full truncate text-[11px] opacity-90">
                        {meeting.locationLabel || "TBA"}
                      </span>
                      {durationMinutes >= 60 && course.instructor ? (
                        <span className="block w-full truncate text-[10px] opacity-75">
                          {course.instructor}
                        </span>
                      ) : null}
                      {hasConflict ? (
                        <span className="sr-only">Conflict</span>
                      ) : null}
                    </>
                  );

                  if (onEditCourse) {
                    return (
                      <button
                        key={`${course.id}-${meeting.id}`}
                        type="button"
                        className={`${blockClasses} cursor-pointer`}
                        style={style}
                        title={tooltip}
                        aria-label={`Edit ${course.code} — ${course.title}, ${formatMinuteOfDay(meeting.startMinute)} to ${formatMinuteOfDay(meeting.endMinute)}${hasConflict ? ", conflict" : ""}`}
                        onClick={() => onEditCourse(course)}
                      >
                        {blockContent}
                      </button>
                    );
                  }

                  return (
                    <article
                      key={`${course.id}-${meeting.id}`}
                      className={blockClasses}
                      style={style}
                      title={tooltip}
                    >
                      {blockContent}
                    </article>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
