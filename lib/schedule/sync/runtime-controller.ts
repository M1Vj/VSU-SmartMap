import type { ScheduleScope } from "../scope";
import type {
  ScheduleSyncCoordinator,
  SyncRunResult,
} from "./coordinator";

type SyncCoordinator = Pick<ScheduleSyncCoordinator, "sync"> &
  Partial<Pick<ScheduleSyncCoordinator, "cancel">>;

type RuntimeOptions = {
  scope: ScheduleScope;
  enabled: boolean;
  authenticated: boolean;
  offlineVerified: boolean;
  consent: boolean;
  reconciled: boolean;
  createCoordinator: () => SyncCoordinator;
  onResult?: (result: SyncRunResult) => void;
  onOnlineChanged?: (online: boolean) => void;
  onSynchronousError?: () => void;
  debounceMs?: number;
  drainTimeoutMs?: number;
  eventTarget?: Pick<Window, "addEventListener" | "removeEventListener">;
  documentTarget?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
};

export function createScheduleSyncRuntimeController(options: RuntimeOptions) {
  const active =
    options.enabled &&
    options.authenticated &&
    options.offlineVerified &&
    options.consent &&
    options.reconciled;
  let disposed = false;
  let coordinator: SyncCoordinator | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const activeRuns = new Set<Promise<SyncRunResult>>();
  let drainCompletion: Promise<void> | undefined;
  const gateway = () => (coordinator ??= options.createCoordinator());
  const run = () => {
    if (!active || disposed) return false;
    try {
      const sync = gateway().sync(options.scope);
      const tracked = sync.finally(() => {
        activeRuns.delete(tracked);
      });
      // Prevent unhandled rejection noise when stopAndDrain is never called;
      // tracked itself still rejects for Promise.all([...activeRuns]).
      void tracked.catch(() => {});
      activeRuns.add(tracked);
      void sync.then((result) => {
        if (disposed) return;
        if (result.kind === "offline") options.onOnlineChanged?.(false);
        options.onResult?.(result);
      }).catch(() => {
        if (!disposed) options.onSynchronousError?.();
      });
      return true;
    } catch {
      options.onSynchronousError?.();
      return false;
    }
  };
  const online = () => {
    options.onOnlineChanged?.(true);
    run();
  };
  const offline = () => options.onOnlineChanged?.(false);
  const visible = () => {
    if (options.documentTarget?.visibilityState === "visible") run();
  };
  const quiesce = () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    timer = undefined;
    options.eventTarget?.removeEventListener("online", online);
    options.eventTarget?.removeEventListener("offline", offline);
    options.documentTarget?.removeEventListener("visibilitychange", visible);
  };
  const dispose = () => {
    quiesce();
    coordinator?.cancel?.();
  };

  return {
    start() {
      if (!active || disposed) return false;
      options.eventTarget?.addEventListener("online", online);
      options.eventTarget?.addEventListener("offline", offline);
      options.documentTarget?.addEventListener("visibilitychange", visible);
      return run();
    },
    syncNow() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      run();
    },
    requestSync() {
      if (!active || disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        run();
      }, options.debounceMs ?? 400);
    },
    dispose() {
      dispose();
    },
    hasActiveRuns() {
      return activeRuns.size > 0;
    },
    isDisposed() {
      return disposed;
    },
    async stopAndDrain() {
      quiesce();
      drainCompletion ??= Promise.all([...activeRuns]).then((results) => {
        const safe = results.every((result) =>
          result.kind === "skipped" ||
          (
            result.kind === "synced" &&
            result.pending === 0 &&
            result.conflicts === 0
          ));
        if (!safe) throw new Error("Schedule sync could not finish safely.");
      });
      const timeoutMs = options.drainTimeoutMs ?? 15_000;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          drainCompletion,
          new Promise<never>((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error("Schedule sync drain timed out.")),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    },
  };
}

export type ScheduleSyncRuntimeController = ReturnType<
  typeof createScheduleSyncRuntimeController
>;
