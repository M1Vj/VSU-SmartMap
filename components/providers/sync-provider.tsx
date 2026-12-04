"use client";

import { useEffect } from "react";
import { toast } from "sonner";

type IdleCallbackWindow = Window & {
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions,
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

export function SyncProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    let cancelled = false;

    const triggerSync = () => {
      void import("@/lib/offline/sync-queue")
        .then(({ processSyncQueue }) => {
          if (cancelled) return;
          return processSyncQueue();
        })
        .catch(() => {
          // Non-fatal: sync will retry on next online event or page load.
        });
    };

    const handleOnline = () => {
      toast.success("Connection restored.");
      triggerSync();
    };

    const handleOffline = () => {
      toast.info("You're offline. Cached map, directory, and schedule stay available.");
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const idleWindow = window as IdleCallbackWindow;
    let idleId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    // Defer initial queue drain until the browser is idle so Dexie + sync-queue
    // stay out of initial FCP/TTI hydration work.
    if (navigator.onLine) {
      if (typeof idleWindow.requestIdleCallback === "function") {
        idleId = idleWindow.requestIdleCallback(
          () => {
            idleId = null;
            triggerSync();
          },
          { timeout: 1500 },
        );
      } else {
        timeoutId = setTimeout(() => {
          timeoutId = null;
          triggerSync();
        }, 1500);
      }
    }

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (idleId !== null && typeof idleWindow.cancelIdleCallback === "function") {
        idleWindow.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };
  }, []);

  return <>{children}</>;
}
