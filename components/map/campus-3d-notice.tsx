"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Info } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  readLocalStorage,
  writeLocalStorage,
} from "@/lib/storage/safe-local-storage";
import { cn } from "@/lib/utils";

export const CAMPUS_3D_NOTICE_STORAGE_KEY = "vsu-smartmap-3d-notice-v1";
export const CAMPUS_3D_NOTICE_STORAGE_VALUE = "1";

const CAMPUS_3D_NOTICE_LOCK_MS = 8_000;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface Campus3dNoticeProps {
  visible: boolean;
}

function getSessionStorageSafe(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function hasPersistedDismissal(): boolean {
  const key = CAMPUS_3D_NOTICE_STORAGE_KEY;
  const value = CAMPUS_3D_NOTICE_STORAGE_VALUE;
  return readLocalStorage(key) === value || readLocalStorage(key, getSessionStorageSafe()) === value;
}

// Keep the partial second across tab switches and temporary map teardown.
// Use a monotonic clock so wall-clock adjustments can't skip the reading time.
function useReadingCountdown(open: boolean) {
  const remaining = useRef(CAMPUS_3D_NOTICE_LOCK_MS);
  const [seconds, setSeconds] = useState(CAMPUS_3D_NOTICE_LOCK_MS / 1000);
  useEffect(() => {
    // Cleanup can reach zero before the last timeout fires. Always synchronize
    // the displayed seconds on re-entry, even when no timer needs to run.
    if (!open) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started: number | null = null;

    function pause() {
      clearTimeout(timer);
      if (started === null) return;
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
      started = null;
    }

    function update() {
      pause();
      const left = remaining.current;
      setSeconds(Math.ceil(left / 1000));
      if (!left || document.hidden || document.visibilityState === "hidden") return;
      started = performance.now();
      timer = setTimeout(update, Math.ceil(left % 1000 || 1000));
    }

    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      pause();
    };
  }, [open]);
  return seconds;
}

export function Campus3dNotice({ visible }: Campus3dNoticeProps) {
  const [isDismissed, setIsDismissed] = useState(hasPersistedDismissal);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const hasStoredDismissal = !isDismissed && visible && hasPersistedDismissal();
  const isOpen = visible && !isDismissed && !hasStoredDismissal;
  const remainingSeconds = useReadingCountdown(isOpen);
  const isUnlocked = remainingSeconds === 0;

  useEffect(() => {
    if (hasStoredDismissal) {
      setIsDismissed(true);
    }
  }, [hasStoredDismissal]);

  useEffect(() => {
    if (isDismissed || typeof window === "undefined") return;

    const syncFromStorage = () => {
      if (hasPersistedDismissal()) {
        setIsDismissed(true);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key && event.key !== CAMPUS_3D_NOTICE_STORAGE_KEY) return;
      if (
        (event.key === CAMPUS_3D_NOTICE_STORAGE_KEY &&
          event.newValue === CAMPUS_3D_NOTICE_STORAGE_VALUE) ||
        hasPersistedDismissal()
      ) {
        setIsDismissed(true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === "hidden") return;
      syncFromStorage();
    };

    syncFromStorage();

    window.addEventListener("storage", handleStorage);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isDismissed]);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen || typeof document === "undefined") return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !active.closest("[data-campus-3d-notice]")
    ) {
      previouslyFocusedRef.current = active;
    }
  }, [isOpen]);

  const handleCloseAutoFocus = useCallback((event: Event) => {
    const target = previouslyFocusedRef.current;
    previouslyFocusedRef.current = null;
    if (target && target.isConnected) {
      event.preventDefault();
      target.focus({ preventScroll: true });
    }
  }, []);

  function handleDismiss() {
    if (!isUnlocked) return;
    const key = CAMPUS_3D_NOTICE_STORAGE_KEY;
    const value = CAMPUS_3D_NOTICE_STORAGE_VALUE;
    if (!writeLocalStorage(key, value)) writeLocalStorage(key, value, getSessionStorageSafe());
    setIsDismissed(true);
  }

  function preventWhileLocked(event: Event) {
    if (!isUnlocked) event.preventDefault();
  }

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open) handleDismiss(); }} modal>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            "fixed inset-0 z-[3000] bg-black/50 backdrop-blur-sm",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
            "motion-reduce:!animate-none motion-reduce:!transition-none motion-reduce:!duration-0",
          )}
        />
        <DialogPrimitive.Content
          data-campus-3d-notice=""
          onCloseAutoFocus={handleCloseAutoFocus}
          onEscapeKeyDown={preventWhileLocked}
          onPointerDownOutside={preventWhileLocked}
          onInteractOutside={preventWhileLocked}
          className={cn(
            "fixed left-1/2 top-1/2 z-[3001] grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-border bg-card p-5 text-card-foreground shadow-lg duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:p-6",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
            "motion-reduce:!animate-none motion-reduce:!transition-none motion-reduce:!duration-0",
          )}
        >
          <div className="flex items-start gap-3 text-left">
            <div
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden="true"
            >
              <Info className="h-4 w-4" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <DialogPrimitive.Title className="text-base font-semibold leading-snug tracking-tight text-foreground sm:text-lg">
                This 3D map is approximate
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-sm leading-relaxed text-muted-foreground">
                Buildings may look different in person. Doors may be missing or
                shown on the wrong side. Follow posted signs for entrances and
                accessible routes.
              </DialogPrimitive.Description>
            </div>
          </div>

          <div className="pt-1">
            <Button
              type="button"
              variant="default"
              className="min-h-11 w-full tabular-nums"
              disabled={!isUnlocked}
              onClick={handleDismiss}
            >
              {isUnlocked ? "Got it" : `Got it (${remainingSeconds}s)`}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
