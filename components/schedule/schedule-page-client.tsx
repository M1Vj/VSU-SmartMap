"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { liveQuery } from "dexie";
import { useRouter } from "next/navigation";
import { CalendarDays, Database, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { useFacilitySearchData } from "@/components/facility/use-facility-search-data";
import { ScheduleRepository } from "@/lib/schedule/repository";
import type { ScheduleScope } from "@/lib/schedule/scope";
import { canRunScheduleScopeAction } from "@/lib/schedule/scope-bound-action";
import { isScheduleAccountSyncEnabled } from "@/lib/schedule/sync/feature-flag";
import { createReconciliationFocusRestoreController } from "@/lib/schedule/sync/reconciliation-focus";
import {
  MAX_SCHEDULE_COURSES,
  type IsoWeekday,
  type ScheduleCourse,
} from "@/lib/schedule/types";
import { getManilaWeekPosition } from "@/lib/schedule/time";
import type { ScheduleBackupDocument } from "@/lib/schedule/backup";
import {
  buildScheduleFacilitySearchOptions,
  reconcileKnownFacilityIds,
  transitionRestoreDialogs,
} from "@/lib/schedule/ui";
import { CourseDialog } from "./course-dialog";
import { NextClassCard } from "./next-class-card";
import { ScheduleAgenda } from "./schedule-agenda";
import { ScheduleWeekGrid } from "./schedule-week-grid";
import {
  ScheduleTransferDialog,
  type ScheduleTransferImportSource,
} from "./schedule-transfer-dialog";
import { ScheduleAccountPanel } from "./schedule-account-panel";
import { ScheduleReconciliationDialog } from "./schedule-reconciliation-dialog";
import { useScheduleAccount } from "./use-schedule-account";
import { useScheduleReconciliation } from "./use-schedule-reconciliation";
import { useScheduleSync } from "./use-schedule-sync";
import { ScheduleOngoingReviewDialog } from "./schedule-ongoing-review-dialog";

type Confirmation =
  | { kind: "delete"; course: ScheduleCourse; scope: ScheduleScope }
  | { kind: "clear"; scope: ScheduleScope }
  | {
      kind: "restore";
      backup: ScheduleBackupDocument;
      source: ScheduleTransferImportSource;
      scope: ScheduleScope;
    }
  | { kind: "remove-local-account"; scope: ScheduleScope };

export function SchedulePageClient() {
  const router = useRouter();
  const accountSyncEnabled = isScheduleAccountSyncEnabled();
  const scheduleAccount = useScheduleAccount(accountSyncEnabled);
  const [loadedCourses, setLoadedCourses] = useState<{
    scope: ScheduleScope;
    courses: ScheduleCourse[];
  } | null>(null);
  const currentScopeRef = useRef(scheduleAccount.scope);
  const loadedScopeRef = useRef<ScheduleScope | undefined>(undefined);
  const actionGeneration = useRef(0);
  const privateSyncFocusRef = useRef<HTMLHeadingElement>(null);
  const reconciliationFocusRestore = useRef(
    createReconciliationFocusRestoreController(),
  );
  useLayoutEffect(() => {
    if (currentScopeRef.current !== scheduleAccount.scope) {
      currentScopeRef.current = scheduleAccount.scope;
      loadedScopeRef.current = undefined;
      actionGeneration.current += 1;
    }
  }, [scheduleAccount.scope]);
  const courses = useMemo(
    () =>
      loadedCourses?.scope === scheduleAccount.scope
        ? loadedCourses.courses
        : [],
    [loadedCourses, scheduleAccount.scope],
  );
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState("");
  const [facilityQuery, setFacilityQuery] = useState("");
  const [deferredFacilityQuery, setDeferredFacilityQuery] = useState("");
  const {
    facilities,
    rooms,
    optionsQuery: facilityOptionsQuery,
    source: facilitySource,
    loading: facilitiesLoading,
    error: facilitiesError,
  } = useFacilitySearchData({
    enabled: true,
    query: deferredFacilityQuery,
  });
  const [selectedDay, setSelectedDay] = useState<IsoWeekday>(() => getManilaWeekPosition(new Date()).weekday);
  const [mobileView, setMobileView] = useState<"agenda" | "week">("agenda");
  const [cachedFacilityIds, setCachedFacilityIds] = useState<string[]>([]);
  const [liveFacilityIds, setLiveFacilityIds] = useState<string[] | undefined>(
    undefined,
  );
  const [editing, setEditing] = useState<
    { scope: ScheduleScope; course: ScheduleCourse | null } | undefined
  >();
  const [transferScope, setTransferScope] = useState<ScheduleScope>();
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reconciliationApplied = useCallback(
    () => setReloadKey((key) => key + 1),
    [],
  );
  const scheduleReconciliation = useScheduleReconciliation({
    enabled: accountSyncEnabled,
    scope: scheduleAccount.scope,
    accountVerified:
      scheduleAccount.account.kind === "authenticated" &&
      scheduleAccount.account.offlineVerified,
    consentEnabled: scheduleAccount.consentEnabled,
    onApplied: reconciliationApplied,
  });
  const scheduleSync = useScheduleSync({
    enabled: accountSyncEnabled,
    scope: scheduleAccount.scope,
    authenticated: scheduleAccount.account.kind === "authenticated",
    offlineVerified:
      scheduleAccount.account.kind === "authenticated" &&
      scheduleAccount.account.offlineVerified,
    consentEnabled: scheduleAccount.consentEnabled,
    reconciliationVersion: reloadKey,
  });
  const scheduleRepository = useMemo(
    () => new ScheduleRepository(
      scheduleAccount.scope,
      undefined,
      undefined,
      scheduleSync.requestSync,
    ),
    [scheduleAccount.scope, scheduleSync.requestSync],
  );

  useEffect(() => {
    const timeout = setTimeout(() => setDeferredFacilityQuery(facilityQuery), 250);
    return () => clearTimeout(timeout);
  }, [facilityQuery]);

  useEffect(() => {
    setEditing(undefined);
    setConfirmation(undefined);
    setTransferScope(undefined);
    setFacilityQuery("");
    setDeferredFacilityQuery("");
    setBusy(false);
  }, [scheduleAccount.scope]);

  useEffect(() => {
    loadedScopeRef.current = undefined;
    setLoading(true);
    setStorageError("");
    setLoadedCourses(null);
    const subscribedScope = scheduleAccount.scope;
    const subscription = liveQuery(() => scheduleRepository.list()).subscribe({
      next(value) {
        if (currentScopeRef.current !== subscribedScope) return;
        loadedScopeRef.current = subscribedScope;
        setLoadedCourses({ scope: subscribedScope, courses: value });
        setLoading(false);
      },
      error(error) {
        if (currentScopeRef.current !== subscribedScope) return;
        loadedScopeRef.current = undefined;
        setLoadedCourses(null);
        setTransferScope(undefined);
        setConfirmation(undefined);
        setStorageError(error instanceof Error && error.message ? error.message : "The schedule could not be loaded.");
        setLoading(false);
      },
    });
    return () => subscription.unsubscribe();
  }, [reloadKey, scheduleAccount.scope, scheduleRepository]);

  useEffect(() => {
    const ids = facilities.map((facility) => facility.id);
    if (facilitySource === "remote") {
      setLiveFacilityIds(ids);
    } else if (ids.length > 0) {
      setCachedFacilityIds(ids);
    }
  }, [facilities, facilitySource]);

  const facilitiesById = useMemo(
    () => new Map(facilities.map((facility) => [facility.id, facility])),
    [facilities],
  );
  const knownFacilityIds = useMemo(() => {
    const currentIds = facilities.map((facility) => facility.id);
    const effectiveCached = currentIds.length > 0 ? currentIds : cachedFacilityIds;
    const effectiveLive =
      facilitySource === "remote" ? currentIds : liveFacilityIds;
    return reconcileKnownFacilityIds(effectiveCached, effectiveLive);
  }, [cachedFacilityIds, facilities, facilitySource, liveFacilityIds]);
  const isLiveFacility = useCallback(
    (facilityId: string) => knownFacilityIds.has(facilityId),
    [knownFacilityIds],
  );
  const openFacilityOnMap = useCallback(
    (facilityId: string) => router.push(`/?facility=${encodeURIComponent(facilityId)}`),
    [router],
  );
  const handleEditCourse = useCallback(
    (course: ScheduleCourse) =>
      setEditing({ scope: scheduleAccount.scope, course }),
    [scheduleAccount.scope],
  );
  const handleDeleteCourse = useCallback(
    (course: ScheduleCourse) =>
      setConfirmation({ kind: "delete", course, scope: scheduleAccount.scope }),
    [scheduleAccount.scope],
  );
  const handleSyncNow = useCallback(() => {
    scheduleReconciliation.resume?.();
    scheduleSync.syncNow();
  }, [scheduleReconciliation, scheduleSync]);
  const facilitySearchOptions = useMemo(
    () =>
      buildScheduleFacilitySearchOptions({
        facilities,
        rooms,
        query: facilityOptionsQuery,
      }),
    [facilities, facilityOptionsQuery, rooms],
  );
  const atCourseLimit = courses.length >= MAX_SCHEDULE_COURSES;
  const scheduleReady =
    !loading &&
    !storageError &&
    loadedCourses?.scope === scheduleAccount.scope;
  const save = useCallback(async (value: unknown) => {
    const origin = editing?.scope;
    const operation = actionGeneration.current;
    if (
      !origin ||
      !canRunScheduleScopeAction(
        origin,
        currentScopeRef.current,
        loadedScopeRef.current,
      )
    ) {
      toast.error("The account changed. Reopen the schedule action and try again.");
      return "superseded" as const;
    }
    setBusy(true);
    try {
      await scheduleRepository.put(value);
      if (operation !== actionGeneration.current || origin !== currentScopeRef.current) return "superseded" as const;
      toast.success(
        scheduleAccount.scope === "guest"
          ? editing.course ? "Course updated on this device" : "Course added on this device"
          : "Saved on this device; sync queued",
      );
      setEditing(undefined);
      return "saved" as const;
    } catch (error) {
      if (operation !== actionGeneration.current || origin !== currentScopeRef.current) return "superseded" as const;
      toast.error(error instanceof Error ? error.message : "Unable to save the course.");
      throw error;
    } finally {
      if (operation === actionGeneration.current) setBusy(false);
    }
  }, [editing, scheduleAccount.scope, scheduleRepository]);

  const confirmAction = async () => {
    if (!confirmation) return;
    const origin = confirmation.scope;
    const operation = actionGeneration.current;
    if (
      !canRunScheduleScopeAction(
        origin,
        currentScopeRef.current,
        loadedScopeRef.current,
      )
    ) {
      toast.error("The account changed. Reopen the schedule action and try again.");
      return;
    }
    setBusy(true);
    try {
      if (confirmation.kind === "delete") {
        await scheduleRepository.remove(confirmation.course.id);
      } else if (confirmation.kind === "clear") {
        await scheduleRepository.clear();
      } else if (confirmation.kind === "restore") {
        await scheduleRepository.replaceAll(confirmation.backup.courses);
      } else {
        await scheduleSync.stopAndDrain(confirmation.scope);
        await scheduleAccount.removeLocalData(confirmation.scope);
      }
      if (
        operation !== actionGeneration.current ||
        origin !== currentScopeRef.current
      ) return;
      toast.success(
        confirmation.kind === "remove-local-account"
          ? "Local account schedule removed"
          : scheduleAccount.scope !== "guest"
            ? "Saved on this device; sync queued"
          : confirmation.kind === "delete"
            ? "Course deleted"
            : confirmation.kind === "clear"
              ? "Schedule cleared"
              : confirmation.source === "ics"
                ? `Imported ${confirmation.backup.courses.length} ${confirmation.backup.courses.length === 1 ? "course" : "courses"} from calendar`
                : `Restored ${confirmation.backup.courses.length} ${confirmation.backup.courses.length === 1 ? "course" : "courses"}`,
      );
      setConfirmation(undefined);
      setTransferScope(
        confirmation.kind === "restore"
          ? transitionRestoreDialogs("confirm", "confirmed") === "transfer"
            ? origin
            : undefined
          : undefined,
      );
    } catch (error) {
      if (operation === actionGeneration.current) {
        toast.error(
          confirmation.kind === "remove-local-account"
            ? "Local account data could not be removed. Try again."
            : error instanceof Error
              ? error.message
              : "The schedule could not be changed.",
        );
      }
    } finally {
      if (operation === actionGeneration.current) setBusy(false);
    }
  };

  return (
    <div
      className="h-full min-w-0 overflow-y-auto bg-background [&_button]:min-h-11 [&_button]:min-w-11"
      aria-labelledby="schedule-page-heading"
    >
      <div className="mx-auto w-full max-w-7xl space-y-6 px-3 py-5 pb-28 sm:px-6 md:pb-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div><h1 id="schedule-page-heading" className="text-2xl font-bold md:text-3xl">My Schedule</h1><p className="mt-1 text-muted-foreground">A private, offline-first weekly planner stored on this device.</p></div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => scheduleReady && setTransferScope(scheduleAccount.scope)} disabled={!scheduleReady}><Database className="mr-2 h-4 w-4" />Backup & export</Button>{courses.length > 0 ? <Button variant="outline" onClick={() => setConfirmation({ kind: "clear", scope: scheduleAccount.scope })}><Trash2 className="mr-2 h-4 w-4" />Clear</Button> : null}<Button onClick={() => setEditing({ scope: scheduleAccount.scope, course: null })} disabled={atCourseLimit} aria-describedby={atCourseLimit ? "schedule-course-limit" : undefined}><Plus className="mr-2 h-4 w-4" />Add course</Button></div>
            {atCourseLimit ? <p id="schedule-course-limit" role="status" className="max-w-sm text-xs text-muted-foreground">This device has reached the {MAX_SCHEDULE_COURSES}-course schedule limit. Edit or delete a course before adding another.</p> : null}
          </div>
        </header>

        {storageError ? <Card className="border-destructive"><CardHeader><CardTitle>Schedule storage unavailable</CardTitle></CardHeader><CardContent className="space-y-3"><p role="alert">{storageError}</p><Button variant="outline" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button></CardContent></Card> : loading || scheduleAccount.account.kind === "loading" || loadedCourses?.scope !== scheduleAccount.scope ? <Card><CardContent className="flex min-h-40 items-center justify-center p-6"><p aria-live="polite">Loading your schedule…</p></CardContent></Card> : (
          <>
            <NextClassCard
              courses={courses}
              facilitiesById={facilitiesById}
              knownFacilityIds={knownFacilityIds}
              onOpenOnMap={openFacilityOnMap}
            />
            {courses.length === 0 ? <Card className="border-dashed"><CardContent className="flex min-h-52 flex-col items-center justify-center p-6 text-center"><CalendarDays className="mb-3 h-9 w-9 text-muted-foreground" /><h2 className="text-lg font-semibold">Build your weekly plan</h2><p className="mt-1 max-w-md text-sm text-muted-foreground">Add courses, recurring times, campus facilities, free-text rooms, or TBA meetings.</p><Button className="mt-4" onClick={() => setEditing({ scope: scheduleAccount.scope, course: null })}>Add your first course</Button></CardContent></Card> : null}
            {courses.length > 0 ? (
              <div
                role="group"
                aria-label="Schedule view"
                className="inline-flex rounded-lg border bg-muted/40 p-1 lg:hidden"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={mobileView === "agenda" ? "default" : "ghost"}
                  aria-pressed={mobileView === "agenda"}
                  onClick={() => setMobileView("agenda")}
                >
                  Agenda
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={mobileView === "week" ? "default" : "ghost"}
                  aria-pressed={mobileView === "week"}
                  onClick={() => setMobileView("week")}
                >
                  Week
                </Button>
              </div>
            ) : null}
            <ScheduleAgenda
              courses={courses}
              selectedDay={selectedDay}
              onDayChange={setSelectedDay}
              onEdit={handleEditCourse}
              onDelete={handleDeleteCourse}
              onMap={openFacilityOnMap}
              isLiveFacility={isLiveFacility}
              className={
                courses.length > 0 && mobileView === "week"
                  ? "hidden lg:block"
                  : undefined
              }
            />
            {courses.length > 0 ? (
              <ScheduleWeekGrid
                courses={courses}
                onEditCourse={handleEditCourse}
                className={
                  mobileView === "week" ? "block" : "hidden lg:block"
                }
              />
            ) : null}
          </>
        )}
        <ScheduleAccountPanel
          enabled={accountSyncEnabled}
          account={scheduleAccount.account}
          consentEnabled={scheduleAccount.consentEnabled}
          authError={scheduleAccount.authError}
          syncStatus={scheduleSync.status}
          onContinue={() => { void scheduleAccount.startGoogleSignIn(); }}
          onEnable={() => { void scheduleAccount.enableConsent(); }}
          onSyncNow={handleSyncNow}
          onReview={scheduleSync.openReview}
          onSignOut={() => { void scheduleAccount.signOut(); }}
          onRemoveLocalData={() => setConfirmation({ kind: "remove-local-account", scope: scheduleAccount.scope })}
          privateSyncFocusRef={privateSyncFocusRef}
        />
        {scheduleReconciliation.error ? (
          <p role="alert" className="text-sm text-destructive">
            {scheduleReconciliation.error}
          </p>
        ) : null}
        {scheduleSync.error ? (
          <p role="alert" className="text-sm text-destructive">
            {scheduleSync.error}
          </p>
        ) : null}
      </div>
      <CourseDialog
        open={editing?.scope === scheduleAccount.scope}
        course={editing?.course ?? undefined}
        existingCourses={courses}
        facilities={facilities}
        facilityOptions={facilitySearchOptions}
        facilityOptionsQuery={facilityOptionsQuery}
        facilitySource={facilitySource}
        facilitiesLoading={facilitiesLoading}
        facilitiesError={facilitiesError}
        saving={busy}
        onFacilityQueryChange={setFacilityQuery}
        onClose={() => {
          setFacilityQuery("");
          setEditing(undefined);
        }}
        onSave={save}
      />
      <ScheduleTransferDialog open={transferScope === scheduleAccount.scope && scheduleReady} courses={courses} busy={busy} onClose={() => setTransferScope(undefined)} onRestoreReady={(backup, source = "json") => { const origin = transferScope; if (!origin || !scheduleReady || !canRunScheduleScopeAction(origin, currentScopeRef.current, loadedScopeRef.current)) { toast.error("The schedule is no longer current. Reload it before exporting or importing."); setTransferScope(undefined); return; } setTransferScope(transitionRestoreDialogs("transfer", "restore-ready") === "transfer" ? origin : undefined); setConfirmation({ kind: "restore", backup, source, scope: origin }); }} />
      <ConfirmDialog
        contentClassName="[&_button]:min-h-11 [&_button]:min-w-11"
        open={confirmation?.scope === scheduleAccount.scope}
        title={
          confirmation?.kind === "delete"
            ? `Delete ${confirmation.course.code}?`
            : confirmation?.kind === "restore"
              ? confirmation.source === "ics"
                ? "Import calendar and replace schedule?"
                : "Replace current schedule?"
              : confirmation?.kind === "remove-local-account"
                ? "Remove this account schedule from this device?"
                : "Clear the entire schedule?"
        }
        description={
          confirmation?.kind === "restore"
            ? (() => {
                const count = confirmation.backup.courses.length;
                const unit = count === 1 ? "course" : "courses";
                const syncActive =
                  scheduleAccount.scope !== "guest" ||
                  (accountSyncEnabled &&
                    scheduleAccount.account.kind === "authenticated" &&
                    scheduleAccount.consentEnabled);
                if (syncActive) {
                  return confirmation.source === "ics"
                    ? `This calendar (.ics) file contains ${count} ${unit}. Importing is atomic and will replace your current schedule, and because account sync is active, this replacement will also sync across your signed-in devices. Export a JSON backup first if you want a copy of your current schedule.`
                    : `This validated backup contains ${count} ${unit}. Replacing is atomic and will overwrite your current schedule, and because account sync is active, this replacement will also sync across your signed-in devices. Export a JSON backup first if you want a copy of your current schedule.`;
                }
                return confirmation.source === "ics"
                  ? `This calendar (.ics) file contains ${count} ${unit}. Importing is atomic, and it will replace the current local schedule.`
                  : `This validated backup contains ${count} ${unit}. Replacing is atomic, but it will overwrite the current local schedule.`;
              })()
            : confirmation?.kind === "remove-local-account"
              ? "This removes only this signed-in account’s local courses, pending changes, sync consent, and review items. It does not remove guest, other-account, or cloud data."
              : "This action changes only the schedule stored on this device."
        }
        confirmLabel={
          confirmation?.kind === "restore"
            ? confirmation.source === "ics"
              ? "Import calendar"
              : "Replace schedule"
            : confirmation?.kind === "delete"
              ? "Delete course"
              : confirmation?.kind === "remove-local-account"
                ? "Remove local account data"
                : "Clear schedule"
        }
        loading={busy}
        onCancel={() => {
          const reopen = confirmation?.kind === "restore" && transitionRestoreDialogs("confirm", "cancel") === "transfer";
          const origin = confirmation?.scope;
          setConfirmation(undefined);
          setTransferScope(reopen ? origin : undefined);
        }}
        onConfirm={() => { void confirmAction(); }}
      />
      {scheduleReconciliation.snapshot ? (
        <ScheduleReconciliationDialog
          open
          scope={scheduleAccount.scope}
          activeScope={scheduleAccount.scope}
          snapshot={scheduleReconciliation.snapshot}
          busy={scheduleReconciliation.busy}
          returnFocusRef={privateSyncFocusRef}
          shouldRestoreFocusOnClose={() =>
            reconciliationFocusRestore.current.consume(currentScopeRef.current)
          }
          onCancel={() => {
            reconciliationFocusRestore.current.request(scheduleAccount.scope);
            scheduleReconciliation.cancel();
          }}
          onChoice={(choice) => {
            if (!scheduleReconciliation.busy) {
              const choiceScope = scheduleAccount.scope;
              reconciliationFocusRestore.current.request(choiceScope);
              void scheduleReconciliation.choose(choice).then((applied) => {
                if (!applied) {
                  reconciliationFocusRestore.current.clear(choiceScope);
                }
              });
            }
          }}
        />
      ) : null}
      <ScheduleOngoingReviewDialog
        review={scheduleSync.review}
        scope={scheduleAccount.scope}
        busy={scheduleSync.reviewBusy}
        onCancel={scheduleSync.closeReview}
        onResolve={(choice, expectedServerRevision) => {
          void scheduleSync.resolveReview(choice, expectedServerRevision).then((outcome) => {
            if (outcome === "stale-review") {
              toast.warning(
                "This schedule conflict changed during a newer sync. Review the updated version before choosing.",
              );
            }
          });
        }}
      />
    </div>
  );
}
