"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DialogScaffoldBody, DialogScaffoldContent, DialogScaffoldFooter, DialogScaffoldHeader } from "@/components/ui/dialog-scaffold";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { assertScheduleFileSize } from "@/lib/schedule/ui";
import { exportScheduleBackup, parseScheduleBackup, type ScheduleBackupDocument } from "@/lib/schedule/backup";
import {
  countScheduleIcsEvents,
  DEFAULT_ICS_TERM_DAYS,
  defaultScheduleTermEnd,
  exportScheduleIcs,
  parseScheduleIcs,
  type ScheduleIcsImportResult,
} from "@/lib/schedule/ics";
import { formatManilaCivilDate } from "@/lib/schedule/time";
import type { ScheduleCourse } from "@/lib/schedule/types";

function download(contents: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export type ScheduleTransferImportSource = "json" | "ics";
type TransferErrorSource = "json" | "ics" | "export";

export function ScheduleTransferDialog({
  open,
  courses,
  busy,
  onClose,
  onRestoreReady,
}: {
  open: boolean;
  courses: readonly ScheduleCourse[];
  busy: boolean;
  onClose: () => void;
  onRestoreReady: (
    backup: ScheduleBackupDocument,
    source?: ScheduleTransferImportSource,
  ) => void;
}) {
  const [termStart, setTermStart] = useState(() => formatManilaCivilDate(new Date()));
  const [termEnd, setTermEnd] = useState(() =>
    defaultScheduleTermEnd(formatManilaCivilDate(new Date()), DEFAULT_ICS_TERM_DAYS),
  );
  const [error, setError] = useState<{ source: TransferErrorSource; message: string } | null>(null);
  const [icsImportPreview, setIcsImportPreview] = useState<ScheduleIcsImportResult | null>(null);
  const readVersion = useRef(0);

  useLayoutEffect(() => {
    return () => { readVersion.current += 1; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const currentManilaDate = formatManilaCivilDate(new Date());
    setTermStart(currentManilaDate);
    setTermEnd(defaultScheduleTermEnd(currentManilaDate, DEFAULT_ICS_TERM_DAYS));
    setError(null);
    setIcsImportPreview(null);
  }, [open]);

  const icsPreview = useMemo(
    () => countScheduleIcsEvents(courses, { termStart, termEnd }),
    [courses, termStart, termEnd],
  );

  const selectJsonFile = async (file?: File) => {
    if (!file) return;
    const version = ++readVersion.current;
    setError(null);
    setIcsImportPreview(null);
    try {
      assertScheduleFileSize(file.size);
      const contents = await file.text();
      if (readVersion.current !== version) return;
      onRestoreReady(parseScheduleBackup(contents), "json");
    } catch (cause) {
      if (readVersion.current !== version) return;
      setError({ source: "json", message: cause instanceof Error ? cause.message : "Unable to read this backup." });
    }
  };

  const selectIcsFile = async (file?: File) => {
    if (!file) return;
    const version = ++readVersion.current;
    setError(null);
    setIcsImportPreview(null);
    try {
      assertScheduleFileSize(file.size);
      const contents = await file.text();
      if (readVersion.current !== version) return;
      const parsed = parseScheduleIcs(contents);
      if (parsed.courses.length === 0) {
        setError({
          source: "ics",
          message: parsed.warnings[0] ?? "No timed class events were found in this calendar file.",
        });
        return;
      }
      setIcsImportPreview(parsed);
    } catch (cause) {
      if (readVersion.current !== version) return;
      setError({ source: "ics", message: cause instanceof Error ? cause.message : "Unable to read this calendar file." });
    }
  };

  const downloadJson = () => {
    setError(null);
    try {
      download(
        exportScheduleBackup(courses),
        "vsu-smartmap-schedule.json",
        "application/json",
      );
    } catch (cause) {
      setError({ source: "json", message: cause instanceof Error ? cause.message : "Unable to create this schedule backup." });
    }
  };

  const downloadIcs = () => {
    setError(null);
    try {
      download(
        exportScheduleIcs(courses, {
          termStart,
          termEnd,
          generatedAt: new Date(),
        }),
        "vsu-smartmap-schedule.ics",
        "text/calendar;charset=utf-8",
      );
    } catch (cause) {
      setError({ source: "export", message: cause instanceof Error ? cause.message : "Unable to export calendar." });
    }
  };

  const confirmIcsImport = () => {
    if (!icsImportPreview || icsImportPreview.courses.length === 0) return;
    const importedCourses = icsImportPreview.courses;
    setIcsImportPreview(null);
    onRestoreReady({
      version: 1,
      exportedAt: new Date().toISOString(),
      courses: importedCourses,
    }, "ics");
  };

  const icsExportDisabled =
    busy || Boolean(icsPreview.error) || icsPreview.eventCount === 0;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogScaffoldContent
        className="w-[calc(100%-1rem)] motion-reduce:animate-none motion-reduce:transition-none sm:max-w-lg [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11"
        overlayClassName="motion-reduce:animate-none motion-reduce:transition-none"
      >
        <DialogScaffoldHeader>
          <DialogTitle>Backup and calendar</DialogTitle>
          <DialogDescription>
            JSON backups are created and read only on this device.
          </DialogDescription>
        </DialogScaffoldHeader>
        <DialogScaffoldBody className="space-y-6 px-4 sm:px-6">
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            JSON and ICS files contain private schedule details, including
            subjects, times, and locations. Store and share them carefully.
          </p>
          <section className="space-y-2">
            <h3 className="font-semibold">JSON backup</h3>
            <p className="text-sm text-muted-foreground">
              Download a private copy or choose a backup to replace this schedule after confirmation.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={downloadJson} disabled={busy}>
                Download JSON
              </Button>
              <Label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                Choose backup
                <Input
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(event) => {
                    void selectJsonFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </Label>
            </div>
            {error?.source === "json" ? <p id="schedule-json-error" role="alert" className="text-sm text-destructive">{error.message}</p> : null}
          </section>
          <section className="space-y-3">
            <h3 className="font-semibold">Calendar (.ics) export &amp; import</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="term-start">Term start</Label>
                <Input
                  id="term-start"
                  type="date"
                  value={termStart}
                  onChange={(event) => setTermStart(event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="term-end">Term end</Label>
                <Input
                  id="term-end"
                  type="date"
                  value={termEnd}
                  onChange={(event) => setTermEnd(event.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={icsExportDisabled}
                onClick={downloadIcs}
              >
                Download ICS
              </Button>
              <Label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                Import ICS
                <Input
                  type="file"
                  accept="text/calendar,.ics"
                  aria-describedby="schedule-ics-error"
                  className="sr-only"
                  onChange={(event) => {
                    void selectIcsFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </Label>
            </div>
            {error?.source === "ics" || error?.source === "export" ? (
              <p id="schedule-ics-error" role="alert" className="text-sm text-destructive">{error.message}</p>
            ) : null}
            {icsPreview.error ? (
              <p role="status" className="text-xs text-destructive">
                {icsPreview.error}
              </p>
            ) : icsPreview.eventCount === 0 ? (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                No timed meetings with locations fall within this date range (0 events). Add a located meeting or widen the term dates before exporting.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {icsPreview.eventCount} recurring calendar{" "}
                {icsPreview.eventCount === 1 ? "event" : "events"} ready to export. TBA-only meetings are not included as timed calendar events.
              </p>
            )}
            {icsImportPreview ? (
              <div className="space-y-3 rounded-md border bg-muted/30 p-3 text-sm" role="status">
                <div>
                  <p className="font-medium">
                    Ready to import {icsImportPreview.courses.length}{" "}
                    {icsImportPreview.courses.length === 1 ? "course" : "courses"} from ICS
                  </p>
                  {icsImportPreview.warnings.slice(0, 3).map((warning, index) => (
                    <p key={index} className="break-words text-sm">{warning}</p>
                  ))}
                  {icsImportPreview.cutoffNotices.map((notice, index) => (
                    <p key={`cutoff-${index}`} role="alert" className="break-words text-sm text-amber-700 dark:text-amber-400">{notice}</p>
                  ))}
                  {icsImportPreview.skippedCount > 0 ? (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      Skipped {icsImportPreview.skippedCount}{" "}
                      {icsImportPreview.skippedCount === 1 ? "event" : "events"} (all-day or unsupported).
                    </p>
                  ) : null}
                </div>
                <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {icsImportPreview.courses.slice(0, 8).map((course) => (
                    <li key={course.id} className="truncate">
                      <span className="font-medium text-foreground">{course.code}</span> · {course.title} ({course.meetings.length}{" "}
                      {course.meetings.length === 1 ? "meeting" : "meetings"})
                    </li>
                  ))}
                  {icsImportPreview.courses.length > 8 ? (
                    <li>Plus {icsImportPreview.courses.length - 8} more courses…</li>
                  ) : null}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={confirmIcsImport} disabled={busy}>
                    Import {icsImportPreview.courses.length}{" "}
                    {icsImportPreview.courses.length === 1 ? "course" : "courses"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setIcsImportPreview(null)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </DialogScaffoldBody>
        <DialogScaffoldFooter className="px-4 sm:px-6">
          <Button type="button" onClick={onClose} disabled={busy}>Close</Button>
        </DialogScaffoldFooter>
      </DialogScaffoldContent>
    </Dialog>
  );
}
