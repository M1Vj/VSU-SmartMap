"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { db } from "@/lib/db";
import type { StoredScheduleConflict } from "@/lib/schedule/local-types";
import { GUEST_SCHEDULE_SCOPE, type ScheduleScope } from "@/lib/schedule/scope";
import { SupabaseScheduleGateway } from "@/lib/schedule/sync/cloud-gateway";
import { ScheduleSyncCoordinator, type SyncRunResult } from "@/lib/schedule/sync/coordinator";
import {
  createDexieScheduleSyncLocalStore,
  getLocalConflictFingerprint,
  resolveDexieScheduleReview,
} from "@/lib/schedule/sync/dexie-sync-store";
import { createScheduleSyncRuntimeController, type ScheduleSyncRuntimeController } from "@/lib/schedule/sync/runtime-controller";
import {
  initialScheduleSyncState,
  reduceScheduleSyncState,
  scheduleSyncStatus,
} from "@/lib/schedule/sync/state";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";

const GENERIC_SYNC_SETUP_ERROR =
  "Private schedule sync could not start. Select Sync now to retry.";
const GENERIC_REVIEW_ERROR =
  "This schedule review could not be completed. Try again.";
const STALE_REVIEW_NOTICE =
  "This schedule conflict was updated by a newer cloud sync or local edit. Review the updated version before choosing.";
const QUOTA_EXCEEDED_SYNC_ERROR =
  "Cloud schedule course limit reached. Your local changes were kept — remove a course and select Sync now to retry.";

export function useScheduleSync(input: {
  enabled: boolean;
  scope: ScheduleScope;
  authenticated: boolean;
  offlineVerified: boolean;
  consentEnabled: boolean;
  reconciliationVersion: number;
}) {
  const [state, dispatch] = useReducer(reduceScheduleSyncState, initialScheduleSyncState);
  const [quarantined, setQuarantined] = useState(0);
  const [review, setReview] = useState<StoredScheduleConflict>();
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [initializationError, setInitializationError] = useState("");
  const [initializationRetry, setInitializationRetry] = useState(0);
  const runtime = useRef<ScheduleSyncRuntimeController | undefined>(undefined);
  const generationRef = useRef(0);
  const drainGenerationRef = useRef(0);
  const reviewGeneration = useRef(0);
  const scopeRef = useRef(input.scope);
  const stateRef = useRef(state);
  const quarantinedRef = useRef(quarantined);
  useLayoutEffect(() => {
    scopeRef.current = input.scope;
    stateRef.current = state;
    quarantinedRef.current = quarantined;
  }, [input.scope, quarantined, state]);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      dispatch({ type: navigator.onLine ? "ONLINE" : "OFFLINE" });
    }
    if (typeof window === "undefined") return;
    const handleOnline = () => dispatch({ type: "ONLINE" });
    const handleOffline = () => dispatch({ type: "OFFLINE" });
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    runtime.current?.dispose();
    runtime.current = undefined;
    setReview(undefined);
    setReviewBusy(false);
    setReviewError("");
    setSyncError("");
    setInitializationError("");
    let alive = true;
    const generation = ++generationRef.current;
    const initDrainGeneration = drainGenerationRef.current;
    const accountId =
      input.scope === GUEST_SCHEDULE_SCOPE ? undefined : input.scope.slice(5);
    void (async () => {
      const prior = stateRef.current;
      const sameAccount = prior.accountId === accountId;
      const [syncStateResult, pending, review] = accountId
        ? await Promise.all([
            db.schedule_sync_state.get(input.scope)
              .then((value) => ({ ok: true as const, value }))
              .catch(() => ({ ok: false as const })),
            db.schedule_outbox.where("scope").equals(input.scope).count()
              .catch(() => sameAccount ? prior.pending : 0),
            db.schedule_conflicts.where("scope").equals(input.scope).toArray()
              .then((rows) => ({
                conflicts: rows.filter((row) => row.reviewKind !== "quarantine").length,
                quarantined: rows.filter((row) => row.reviewKind === "quarantine").length,
              }))
              .catch(() => ({
                conflicts: sameAccount ? Math.max(0, prior.conflicts - quarantinedRef.current) : 0,
                quarantined: sameAccount ? quarantinedRef.current : 0,
              })),
          ])
        : [{ ok: true as const, value: undefined }, 0, { conflicts: 0, quarantined: 0 }] as const;
      if (!alive || drainGenerationRef.current !== initDrainGeneration) return;
      const syncState = syncStateResult.ok ? syncStateResult.value : undefined;
      dispatch({
        type: "AUTH_CHANGED",
        accountId,
        generation,
        pending,
        conflicts: review.conflicts + review.quarantined,
        ...(syncState?.lastSuccessfulSyncAt
          ? { lastSyncedAt: syncState.lastSuccessfulSyncAt }
          : {}),
      });
      setQuarantined(review.quarantined);
      if (!syncStateResult.ok) {
        setInitializationError(GENERIC_SYNC_SETUP_ERROR);
        return;
      }
      const reconciled = syncState?.reconciliationCompleted === true;
      if (
        !input.enabled ||
        !input.authenticated ||
        !input.offlineVerified ||
        !input.consentEnabled ||
        !reconciled ||
        !accountId
      ) return;
      const localStore = createDexieScheduleSyncLocalStore(db);
      const onResult = (result: SyncRunResult) => {
        if (result.kind === "offline") {
          dispatch({ type: "OFFLINE" });
          return;
        }
        if (
          !("runToken" in result) ||
          typeof result.runToken !== "number" ||
          !accountId
        ) return;
        if (result.kind === "synced" || result.kind === "pending") {
          setSyncError("");
          const now = new Date().toISOString();
          dispatch({
            type: "PULL_APPLIED",
            accountId,
            generation,
            runToken: result.runToken,
            pending: result.pending,
            conflicts: 0,
            lastSyncedAt: now,
          });
          void db.schedule_sync_state.update(input.scope, {
            lastSuccessfulSyncAt: now,
            lastError: undefined,
          });
        } else if (result.kind === "needs-review") {
          setSyncError("");
          setQuarantined(result.quarantined);
          dispatch({
            type: "CONFLICT",
            accountId,
            generation,
            runToken: result.runToken,
            pending: result.pending,
            conflicts: result.conflicts + result.quarantined,
          });
        } else if (result.kind === "auth-required") {
          setSyncError("");
          dispatch({
            type: "AUTH_EXPIRED",
            accountId,
            generation,
            runToken: result.runToken,
            pending: result.pending,
          });
        } else if (result.kind === "quota-exceeded") {
          setSyncError(QUOTA_EXCEEDED_SYNC_ERROR);
          dispatch({
            type: "FAILED",
            accountId,
            generation,
            runToken: result.runToken,
            pending: result.pending,
          });
          void db.schedule_sync_state.update(input.scope, { lastError: "sync-failed" });
        } else if (result.kind === "failed") {
          setSyncError("");
          dispatch({
            type: "FAILED",
            accountId,
            generation,
            runToken: result.runToken,
            pending: result.pending,
          });
          void db.schedule_sync_state.update(input.scope, { lastError: "sync-failed" });
        }
      };
      let next: ScheduleSyncRuntimeController;
      next = createScheduleSyncRuntimeController({
        scope: input.scope,
        enabled: input.enabled,
        authenticated: input.authenticated,
        offlineVerified: input.offlineVerified,
        consent: input.consentEnabled,
        reconciled,
        createCoordinator: () =>
          new ScheduleSyncCoordinator({
            store: localStore,
            gateway: new SupabaseScheduleGateway(
              getSupabaseBrowserClient(),
              accountId,
            ),
            consent: () => input.consentEnabled,
            online: () => navigator.onLine,
            cloudVerified: () => input.offlineVerified,
            onRunStarted: (_scope, runToken) => {
              dispatch({
                type: "PUSH_STARTED",
                accountId,
                generation,
                runToken,
              });
            },
          }),
        onResult,
        onOnlineChanged: (online) =>
          dispatch({ type: online ? "ONLINE" : "OFFLINE" }),
        onSynchronousError: () => {
          next.dispose();
          if (runtime.current === next) runtime.current = undefined;
          setInitializationError(GENERIC_SYNC_SETUP_ERROR);
        },
        eventTarget: window,
        documentTarget: document,
      });
      if (!alive || drainGenerationRef.current !== initDrainGeneration) {
        next.dispose();
        return;
      }
      if (!next.start()) {
        next.dispose();
        setInitializationError(GENERIC_SYNC_SETUP_ERROR);
        return;
      }
      runtime.current = next;
    })().catch(() => {
      if (alive) setInitializationError(GENERIC_SYNC_SETUP_ERROR);
    });
    return () => {
      alive = false;
      runtime.current?.dispose();
      runtime.current = undefined;
    };
  }, [
    input.authenticated,
    input.consentEnabled,
    input.enabled,
    input.offlineVerified,
    input.reconciliationVersion,
    input.scope,
    initializationRetry,
  ]);

  const triggerRuntimeSync = useCallback((mode: "requestSync" | "syncNow") => {
    const current = runtime.current;
    if (current?.isDisposed()) {
      if (current.hasActiveRuns()) return;
      runtime.current = undefined;
      setInitializationRetry((value) => value + 1);
      return;
    }
    if (current) {
      if (mode === "syncNow") current.syncNow();
      else current.requestSync();
    } else if (mode === "syncNow") {
      setInitializationRetry((value) => value + 1);
    }
  }, []);

  const requestSync = useCallback((scope: ScheduleScope) => {
    if (scope === input.scope && scope !== GUEST_SCHEDULE_SCOPE) {
      const generation = generationRef.current;
      const accountId = scope.slice(5);
      void db.schedule_outbox
        .where("scope")
        .equals(scope)
        .count()
        .then((pending) => {
          if (
            generationRef.current !== generation ||
            scopeRef.current !== scope
          ) {
            return;
          }
          dispatch({
            type: "PENDING_COUNT_UPDATED",
            accountId,
            generation,
            pending,
          });
        })
        .catch(() => {
          // Keep the last visible pending count when local outbox read fails.
        });
      triggerRuntimeSync("requestSync");
    }
  }, [input.scope, triggerRuntimeSync]);
  const stopAndDrain = useCallback(async (scope: ScheduleScope) => {
    if (scope !== input.scope || scope === GUEST_SCHEDULE_SCOPE) {
      throw new Error("Schedule sync scope changed.");
    }
    drainGenerationRef.current += 1;
    const active = runtime.current;
    if (active) {
      await active.stopAndDrain();
      if (runtime.current === active) runtime.current = undefined;
    }
  }, [input.scope]);
  const syncNow = useCallback(() => {
    triggerRuntimeSync("syncNow");
  }, [triggerRuntimeSync]);
  const openReview = useCallback(() => {
    const generation = generationRef.current;
    const scope = input.scope;
    reviewGeneration.current = generation;
    setReviewError("");
    void db.schedule_conflicts.where("scope").equals(input.scope).sortBy("key")
      .then((rows) => {
        if (
          generationRef.current !== generation ||
          scopeRef.current !== scope
        ) return;
        setReview(rows[0]);
      })
      .catch(() => {
        if (
          generationRef.current === generation &&
          scopeRef.current === scope
        ) setReviewError(GENERIC_REVIEW_ERROR);
      });
  }, [input.scope]);
  const closeReview = useCallback(() => {
    setReview(undefined);
    setReviewError("");
  }, []);
  const resolveReview = useCallback(async (
    choice: "local" | "remote" | "discard-quarantine",
    expectedServerRevision?: number,
    expectedLocalFingerprint?: string,
  ): Promise<"resolved" | "stale-review" | "error" | "skipped"> => {
    if (!review || review.scope !== input.scope) return "skipped";
    const targetRevision = expectedServerRevision ?? review.serverRevision;
    const targetLocalFingerprint =
      expectedLocalFingerprint ??
      (review.reviewKind === "quarantine"
        ? undefined
        : getLocalConflictFingerprint(review));
    const generation = reviewGeneration.current;
    const scope = input.scope;
    if (
      generationRef.current !== generation ||
      scopeRef.current !== scope
    ) return "skipped";
    setReviewBusy(true);
    setReviewError("");
    try {
      const outcome = await resolveDexieScheduleReview(
        db,
        scope,
        review.key,
        choice,
        targetRevision,
        targetLocalFingerprint,
      );
      if (
        generationRef.current !== generation ||
        scopeRef.current !== scope
      ) return "skipped";
      const isStale = outcome.resolved === false && outcome.reason === "stale-review";
      try {
        const [remainingRows, pending] = await Promise.all([
          db.schedule_conflicts.where("scope").equals(scope).sortBy("key"),
          db.schedule_outbox.where("scope").equals(scope).count(),
        ]);
        if (
          generationRef.current !== generation ||
          scopeRef.current !== scope
        ) return "skipped";
        const remainingQuarantined = remainingRows.filter(
          (row) => row.reviewKind === "quarantine",
        ).length;
        setQuarantined(remainingQuarantined);
        const accountId =
          scope === GUEST_SCHEDULE_SCOPE ? undefined : scope.slice(5);
        if (accountId) {
          dispatch({
            type: "REVIEW_COUNTS_UPDATED",
            accountId,
            generation,
            pending,
            conflicts: remainingRows.length,
          });
        }
        if (isStale) {
          const refreshedSame = remainingRows.find((row) => row.key === review.key);
          setReview(refreshedSame ?? remainingRows[0]);
          setReviewError(STALE_REVIEW_NOTICE);
          return "stale-review";
        }
        setReview(remainingRows[0]);
      } catch {
        if (
          generationRef.current === generation &&
          scopeRef.current === scope
        ) {
          setReview(undefined);
          if (isStale) setReviewError(STALE_REVIEW_NOTICE);
        }
        if (isStale) return "stale-review";
      }
      triggerRuntimeSync("requestSync");
      return "resolved";
    } catch {
      if (
        generationRef.current === generation &&
        scopeRef.current === scope
      ) setReviewError(GENERIC_REVIEW_ERROR);
      return "error";
    } finally {
      if (
        generationRef.current === generation &&
        scopeRef.current === scope
      ) setReviewBusy(false);
    }
  }, [input.scope, review, triggerRuntimeSync]);

  const baseStatus = scheduleSyncStatus(state);
  const status =
    baseStatus.kind === "error" && syncError
      ? { ...baseStatus, message: syncError }
      : baseStatus;

  return {
    status,
    pending: state.pending,
    conflicts: Math.max(0, state.conflicts - quarantined),
    quarantined,
    requestSync,
    stopAndDrain,
    syncNow,
    review,
    reviewBusy,
    openReview,
    closeReview,
    resolveReview,
    error: reviewError || syncError || initializationError,
  };
}
