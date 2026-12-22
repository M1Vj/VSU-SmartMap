"use client";

import L from "leaflet";
import { ChevronUp, Loader2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useMap } from "@/components/map/leaflet-react";
import { Button } from "@/components/ui/button";
import type { GeolocationState } from "@/hooks/use-geolocation";
import type { MapItem } from "@/lib/types/map";
import { cn } from "@/lib/utils";
import { loadViscaBundle } from "./campus-3d-loader";
import { Campus3dNotice } from "./campus-3d-notice";
import { attachCampusBearing, flatBearing } from "./campus-bearing";
import {
  MAX_CAMPUS_GPS_AGE_MS,
  isPointInside3dCampus,
  resolve3dStartView,
  resolveLeafletSyncView,
  resolveRealFacilityById,
  shouldHandleCampus3dEscape,
  toViscaMapFacilities,
  validateCampusGpsFix,
  type ViscaMapCameraDetail,
  type ViscaMapElement,
  type ViscaMapFacilityInput,
  type ViscaMapTiltDetail,
  type ViscaMapViewDetail,
} from "./campus-3d-utils";
import {
  normalizeCampusBearing,
  sanitizeCampusCamera,
  type CampusCamera,
} from "./campus-camera";
import {
  buildFlatCameraFromView,
  hasStoredNavigationRoute,
  resolveInitialRestoreDecision,
  shouldRestore3dCamera,
  useCampus2dCameraTracking,
  useCampusCameraPersistence,
} from "./use-campus-camera";
import {
  FLAT_TILT_EPSILON,
  GRIP_DRAG_COMMIT_DY_PX,
  KEYBOARD_ENTRY_TILT,
  KEYBOARD_TILT_STEP,
  MAX_TILT_DEGREES,
  MAX_TILT_RADIANS,
  MIN_TILT_RADIANS,
  SHIFT_DRAG_COMMIT_DY_PX,
  WHEEL_MIN_ENTRY_TILT,
  clampTilt,
  classifyTwoFingerGesture,
  classifyVerticalUpDrag,
  computeCampus3dOpacity,
  dragDeltaToTilt,
  isFlatTilt,
  resolveTiltGripKeyAction,
  resolveTiltSettleTarget,
  shouldHandleCampusTiltShortcut,
  tiltToDegrees,
  wheelEventToTiltDelta,
  type ScreenPoint,
} from "./campus-tilt";

export type Campus3dPhase = "idle" | "loading" | "active" | "exiting";

export interface Campus3dControlProps {
  facilities: readonly MapItem[];
  selectedFacility: MapItem | null;
  onSelectFacility: (facilityId: string) => void;
  geo: Pick<
    GeolocationState,
    "position" | "heading" | "error" | "isTracking" | "isSupported"
  >;
  disabled?: boolean;
  hasOpenAppModal?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}

const EXIT_FADE_MS = 180;
const READY_FADE_MS = 180;
const TILT_SETTLE_IDLE_MS = 140;
const TILT_SETTLE_EASE_MS = 180;

const CAMPUS_3D_ACTIVE_STYLE = `
        /* Keep Leaflet's positioning transform intact. Only the artwork
           rotates about the icon anchor specified by lib/map/pins.ts. */
        .leaflet-container[data-campus-bearing] .vsu-pin > .pin-svg,
        .leaflet-container[data-campus-bearing] .vsu-pin-with-label {
          rotate: var(--campus-bearing);
          transform-origin: 21px 44px;
        }
        .leaflet-container[data-campus-bearing] .vsu-pin-dot > svg,
        .leaflet-container[data-campus-bearing] .vsu-bh-pin > svg {
          rotate: var(--campus-bearing);
          transform-origin: center;
        }
        .leaflet-container[data-campus-bearing] .vsu-bh-pin > div {
          rotate: var(--campus-bearing);
          transform-origin: center 32px;
        }
        .leaflet-container[data-campus-bearing] .leaflet-popup-content-wrapper {
          rotate: var(--campus-bearing);
          transform-origin: bottom center;
        }
        /* Paint containment clips the upright icon and its hit area as the
           marker's empty layout box turns around the ground anchor. */
        .leaflet-container[data-campus-bearing] :is(.vsu-pin,.vsu-pin-container,.vsu-pin-dot,.vsu-bh-pin) {
          contain: layout style;
          pointer-events: none;
        }
        .leaflet-container[data-campus-bearing] :is(.vsu-pin,.vsu-pin-dot,.vsu-bh-pin) > * { pointer-events: auto }
        [data-campus-viewport], .leaflet-container {
          --campus-stack-bottom: calc(18px + env(safe-area-inset-bottom, 0px));
          --campus-stack-left: calc(12px + env(safe-area-inset-left, 0px));
          --campus-surface: hsl(var(--background, 84 20% 96%));
          --campus-ink: hsl(var(--foreground, 129 30% 8%));
          --campus-shadow: 0 2px 8px #0c251c29, 0 0 0 1px #16382b1c;
        }
        @media (max-width: 767px) {
          [data-campus-viewport], .leaflet-container { --campus-stack-bottom: calc(var(--student-mobile-nav-height, 4.5625rem) + 23px + env(safe-area-inset-bottom, 0px)); }
        }
        .map-wrapper .leaflet-container .leaflet-bottom.leaflet-left {
          bottom: var(--campus-stack-bottom); margin: 0; left: var(--campus-stack-left);
        }
        .map-wrapper .leaflet-container .leaflet-control-zoom {
          margin: 0; border: 0; border-radius: 13px; overflow: hidden; box-shadow: var(--campus-shadow);
        }
        .map-wrapper .leaflet-container .leaflet-control-zoom a,
        .map-wrapper .leaflet-container [data-map-control="my-location"] > span,
        .map-wrapper .leaflet-container [data-map-control="campus-north"] {
          display: grid; place-items: center; width: 44px; height: 44px; box-sizing: border-box;
          background: var(--campus-surface); color: var(--campus-ink);
        }
        .map-wrapper .leaflet-container .leaflet-control-zoom a {
          font: 500 23px/1 system-ui; border-radius: 0; border-color: hsl(var(--border));
        }
        .map-wrapper .leaflet-container .leaflet-control-zoom a.leaflet-disabled { color: hsl(var(--muted-foreground)); }
        .map-wrapper .leaflet-container [data-map-control="my-location"] > span,
        .map-wrapper .leaflet-container [data-map-control="campus-north"] {
          border: none; border-radius: 50%; box-shadow: var(--campus-shadow);
        }
        .map-wrapper .leaflet-container [data-map-control="my-location"] {
          left: var(--campus-stack-left); bottom: calc(var(--campus-stack-bottom) + 96px);
        }
        .map-wrapper .leaflet-container [data-map-control="campus-north"] {
          left: var(--campus-stack-left); bottom: calc(var(--campus-stack-bottom) + 148px);
        }
        .map-wrapper .leaflet-container .leaflet-control-zoom a:hover,
        .map-wrapper .leaflet-container [data-map-control="my-location"]:hover > span,
        .map-wrapper .leaflet-container [data-map-control="campus-north"]:hover { background: hsl(var(--accent)); }
        .leaflet-container[data-campus3d-active="true"] > .leaflet-control-container,
        .leaflet-container[data-campus3d-active="true"] [data-map-control="my-location"] {
          visibility: hidden !important;
          pointer-events: none !important;
        }
        /* Leaflet is interactive as soon as the renderer releases it. React
           may commit the portal teardown a frame later, after the next drag. */
        .leaflet-container:not([data-campus3d-active]) [data-map-control="campus-3d-overlay"],
        .leaflet-container:not([data-campus3d-active]) [data-map-control="campus-3d-overlay"] > :first-child {
          pointer-events: none !important;
        }
      `;

const OVERLAY_BLOCKED_EVENTS = [
  "wheel",
  "mousedown",
  "mouseup",
  "mousemove",
  "click",
  "dblclick",
  "contextmenu",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "touchstart",
  "touchmove",
  "touchend",
  "touchcancel",
] as const;

const PASSIVE_OVERLAY_BLOCKED_EVENTS = new Set<string>([
  "wheel",
  "touchstart",
  "touchmove",
]);

type ViscaMapElementWithFollow = ViscaMapElement & {
  setFollow?: (enabled: boolean) => void;
};

interface DisplayedGpsState {
  source: "shared-geo" | "own-watch";
  timestamp: number;
}

type LeafletHandlerName =
  | "dragging"
  | "doubleClickZoom"
  | "touchZoom"
  | "boxZoom"
  | "keyboard"
  | "scrollWheelZoom";

const LEAFLET_HANDLERS: readonly LeafletHandlerName[] = [
  "dragging",
  "doubleClickZoom",
  "touchZoom",
  "boxZoom",
  "keyboard",
  "scrollWheelZoom",
];

const OPEN_OVERLAY_SELECTOR = [
  "dialog[open]",
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="listbox"]',
  '[role="menu"]',
].join(",");

const EXCLUDED_GESTURE_TARGET_SELECTOR = [
  "[data-map-control]",
  ".leaflet-control",
  ".leaflet-popup",
  "button",
  "a",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[role='dialog']",
  "[role='alertdialog']",
  "[role='listbox']",
  "[role='menu']",
].join(",");

type HostGestureKind =
  | "two-finger-touch"
  | "two-finger-pointer"
  | "shift-mouse"
  | "shift-pointer"
  | "grip-pointer"
  | "grip-mouse"
  | "grip-touch";

interface ActiveHostGesture {
  kind: HostGestureKind;
  startY: number;
  baseTilt: number;
}

interface TwoFingerTouchTracker {
  rotating?: boolean;
  startBearing?: number;
  status: "undecided" | "committed" | "rejected" | "suppressed-after-end";
  idA: number;
  idB: number;
  startA: ScreenPoint;
  startB: ScreenPoint;
  startMidY: number;
}

interface TwoFingerPointerTracker {
  rotating?: boolean;
  startBearing?: number;
  status: "undecided" | "committed" | "rejected";
  idA: number;
  idB: number;
  startA: ScreenPoint;
  startB: ScreenPoint;
  startMidY: number;
}

interface VerticalDragTracker {
  startBearing?: number;
  source: "pointer" | "mouse" | "touch";
  kind: "shift-pointer" | "shift-mouse" | "grip-pointer" | "grip-mouse" | "grip-touch";
  pointerId?: number;
  touchId?: number;
  startX: number;
  startY: number;
  baseTilt: number;
  minUpPx: number;
  status: "undecided" | "committed" | "rejected";
}

interface LeafletTouchZoomInternal {
  _zooming?: boolean;
  _moved?: boolean;
  _animRequest?: number;
  _onTouchMove?: (event: Event) => void;
  _onTouchEnd?: (event: Event) => void;
}

interface LeafletBoxZoomInternal {
  _finish?: () => void;
}

interface LeafletDraggingInternal {
  _draggable?: {
    finishDrag?: () => void;
  };
}

function readPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readPrefersReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(Boolean(query.matches));
    sync();

    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", sync);
      return () => query.removeEventListener("change", sync);
    }
    if (typeof query.addListener === "function") {
      query.addListener(sync);
      return () => query.removeListener(sync);
    }
  }, []);

  return reduced;
}

function hasDomOpenModal(doc: Document): boolean {
  return Boolean(doc.querySelector(OPEN_OVERLAY_SELECTOR));
}

function isExcludedGestureTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(EXCLUDED_GESTURE_TARGET_SELECTOR));
}

interface TouchPointLike {
  identifier: number;
  clientX: number;
  clientY: number;
  target: EventTarget;
}

interface TouchListLike<T extends TouchPointLike = TouchPointLike> {
  readonly length: number;
  item?: (index: number) => T | null;
  readonly [index: number]: T | undefined;
}

function getTouchAt<T extends TouchPointLike>(
  touches: TouchListLike<T>,
  index: number,
): T | null {
  if (!touches || index < 0 || index >= touches.length) return null;
  if (typeof touches.item === "function") {
    return touches.item(index);
  }
  return touches[index] ?? null;
}

function findTouchById<T extends TouchPointLike>(
  touches: TouchListLike<T>,
  id: number,
): T | null {
  for (let i = 0; i < touches.length; i += 1) {
    const touch = getTouchAt(touches, i);
    if (touch && touch.identifier === id) return touch;
  }
  return null;
}

function abortLeafletInFlightGestures(map: L.Map): void {
  try {
    if (typeof map.stop === "function") {
      map.stop();
    }
  } catch {
    // Ignore stop errors on minimal map instances.
  }

  try {
    const touchZoom = map.touchZoom as unknown as LeafletTouchZoomInternal | undefined;
    if (touchZoom && touchZoom._zooming) {
      if (typeof touchZoom._animRequest === "number") {
        L.Util.cancelAnimFrame(touchZoom._animRequest);
      }
      if (typeof document !== "undefined") {
        if (touchZoom._onTouchMove) {
          L.DomEvent.off(
            document as unknown as HTMLElement,
            "touchmove",
            touchZoom._onTouchMove,
            touchZoom,
          );
        }
        if (touchZoom._onTouchEnd) {
          L.DomEvent.off(
            document as unknown as HTMLElement,
            "touchend touchcancel",
            touchZoom._onTouchEnd,
            touchZoom,
          );
        }
      }
      touchZoom._moved = false;
      touchZoom._zooming = false;
    }
  } catch {
    // Ignore private touchZoom cleanup errors.
  }

  try {
    const boxZoom = map.boxZoom as unknown as LeafletBoxZoomInternal | undefined;
    boxZoom?._finish?.();
  } catch {
    // Ignore private boxZoom cleanup errors.
  }

  try {
    const dragging = map.dragging as unknown as LeafletDraggingInternal | undefined;
    dragging?._draggable?.finishDrag?.();
  } catch {
    // Ignore private drag cleanup errors.
  }
}

export function Campus3dControl({
  facilities,
  selectedFacility,
  onSelectFacility,
  geo,
  disabled = false,
  hasOpenAppModal = false,
  onVisibilityChange,
}: Campus3dControlProps) {
  const map = useMap();
  const reducedMotion = usePrefersReducedMotion();
  const cameraPersistence = useCampusCameraPersistence();

  const [phase, setPhase] = useState<Campus3dPhase>("idle");
  const [sessionId, setSessionId] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [isDraggingGrip, setIsDraggingGrip] = useState(false);
  const [isHostDragging, setIsHostDragging] = useState(false);

  const phaseRef = useRef<Campus3dPhase>(phase);
  const tiltRef = useRef(MIN_TILT_RADIANS);
  const bearingControl = useRef<ReturnType<typeof attachCampusBearing> | null>(null);
  const watchGeneration = useRef(0);
  useLayoutEffect(() => {
    const control = attachCampusBearing(map);
    bearingControl.current = control;
    return () => { control.dispose(); bearingControl.current = null; };
  }, [map]);

  useEffect(() => {
    if (disabled || !window.Worker || !window.OffscreenCanvas || !window.ImageBitmapRenderingContext) return;
    const device = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    if (device.connection?.saveData || (device.deviceMemory ?? 8) < 4) return;
    let cancelled = false;
    const prepare = () => {
      if (cancelled || document.hidden) return;
      void loadViscaBundle("visca-map").then(() => {
        const element = customElements.get("visca-map") as (CustomElementConstructor & { prewarm?: () => void }) | undefined;
        if (!cancelled && !document.hidden) element?.prewarm?.();
      }).catch(() => { /* Entry retries if the connection was offline. */ });
    };
    const id = window.requestIdleCallback?.(prepare, { timeout: 1200 });
    const fallback = id === undefined ? window.setTimeout(prepare, 450) : undefined;
    document.addEventListener("visibilitychange", prepare);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", prepare);
      if (id !== undefined) window.cancelIdleCallback(id);
      window.clearTimeout(fallback);
    };
  }, [disabled]);
  const isReadyRef = useRef(isReady);
  const isStartedRef = useRef(false);
  const disabledRef = useRef(disabled);
  const reducedMotionRef = useRef(reducedMotion);
  const facilitiesRef = useRef(facilities);
  const selectedFacilityRef = useRef(selectedFacility);
  const onSelectFacilityRef = useRef(onSelectFacility);
  const onVisibilityChangeRef = useRef(onVisibilityChange);
  const hasOpenAppModalRef = useRef(hasOpenAppModal);
  const geoRef = useRef(geo);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const gripRef = useRef<HTMLDivElement | null>(null);
  const gripThumbRef = useRef<HTMLSpanElement | null>(null);
  const mapElementRef = useRef<ViscaMapElementWithFollow | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const settleFrameRef = useRef<number | null>(null);
  const settleWritingRef = useRef(false);
  const hostPointerIdsRef = useRef<Set<number>>(new Set());
  const syncWindowGestureListenersRef = useRef<(() => void) | null>(null);

  const entryViewRef = useRef<{
    lat: number;
    lng: number;
    mpp: number;
    bearing: number;
    clampedToCampus: boolean;
  } | null>(null);

  const isProgrammaticMapMoveRef = useRef(false);
  const hasAttemptedInitialRestoreRef = useRef(false);
  const hasUserMovedMapRef = useRef(false);
  const restoreOnVisibleRef = useRef(false);
  const latest3dCameraRef = useRef<CampusCamera | null>(null);
  const gpsMovedCameraRef = useRef(false);

  const hostGestureRef = useRef<ActiveHostGesture | null>(null);
  const twoFingerTouchRef = useRef<TwoFingerTouchTracker | null>(null);
  const usingTouchEventsRef = useRef(false);
  const touchPointersRef = useRef<Map<number, ScreenPoint>>(new Map());
  const twoFingerPointerRef = useRef<TwoFingerPointerTracker | null>(null);
  const verticalDragRef = useRef<VerticalDragTracker | null>(null);

  const suppressNextFocusIdRef = useRef<string | null>(null);
  const lastFocusedFacilityIdRef = useRef<string | null>(null);
  const lastSyncedFacilitiesRef = useRef<readonly MapItem[] | null>(null);
  const lastSyncedSelectedIdRef = useRef<string | null>(null);
  const lastViscaFacilitiesRef = useRef<ViscaMapFacilityInput[] | null>(null);

  const followEnabledRef = useRef(false);
  const followModeRef = useRef<"none" | "shared-geo" | "own-watch">("none");
  const ownWatchIdRef = useRef<number | null>(null);
  const outsideNotifiedRef = useRef(false);
  const displayedGpsRef = useRef<DisplayedGpsState | null>(null);
  const gpsExpiryTimerRef = useRef<number | null>(null);
  const gpsDisplaySuppressedRef = useRef(false);
  const prevSharedGeoTrackingRef = useRef(geo.isTracking);

  const savedLeafletHandlersRef = useRef<Partial<Record<LeafletHandlerName, boolean>> | null>(
    null,
  );

  useLayoutEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useLayoutEffect(() => {
    disabledRef.current = disabled;
    reducedMotionRef.current = reducedMotion;
    facilitiesRef.current = facilities;
    selectedFacilityRef.current = selectedFacility;
    onSelectFacilityRef.current = onSelectFacility;
    onVisibilityChangeRef.current = onVisibilityChange;
    hasOpenAppModalRef.current = hasOpenAppModal;
    geoRef.current = geo;
  }, [
    disabled,
    facilities,
    geo,
    hasOpenAppModal,
    onSelectFacility,
    onVisibilityChange,
    reducedMotion,
    selectedFacility,
  ]);

  const syncDomOpacity = useCallback(
    (ready: boolean, nextPhase: Campus3dPhase, fadeMs = 0) => {
      const host = hostRef.current;
      if (!host) return;
      // A GPS-placed 3D camera has no matching Leaflet view to fade into.
      const gpsDriven = followEnabledRef.current || gpsMovedCameraRef.current;
      const nextValue = String(
        computeCampus3dOpacity({
          ready,
          phase: nextPhase,
          tilt: gpsDriven ? MAX_TILT_RADIANS : tiltRef.current,
        }),
      );
      if (host.style.opacity === nextValue) return;
      host.style.transitionDuration = `${reducedMotionRef.current ? 0 : fadeMs}ms`;
      host.style.opacity = nextValue;
    },
    [],
  );

  const syncGripDom = useCallback((nextTilt: number) => {
    const grip = gripRef.current;
    if (!grip) return;
    const tiltDegrees = tiltToDegrees(nextTilt);
    const nextValueNow = String(tiltDegrees);
    if (grip.getAttribute("aria-valuenow") !== nextValueNow) {
      grip.setAttribute("aria-valuenow", nextValueNow);
      grip.setAttribute(
        "aria-valuetext",
        tiltDegrees === 0 ? "Flat 2D map" : `${tiltDegrees} degrees tilt`,
      );
    }
    const thumb = gripThumbRef.current;
    if (thumb) {
      const offsetPx = Math.round((clampTilt(nextTilt) / MAX_TILT_RADIANS) * 22);
      const nextTransform = `translateY(${-offsetPx}px)`;
      if (thumb.style.transform !== nextTransform) {
        thumb.style.transform = nextTransform;
      }
    }
  }, []);

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = null;
  }, []);

  const cancelTiltSettle = useCallback(() => {
    if (typeof window === "undefined") return;
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    if (settleFrameRef.current !== null) window.cancelAnimationFrame(settleFrameRef.current);
    settleTimerRef.current = null;
    settleFrameRef.current = null;
  }, []);

  const clearGpsExpiryTimer = useCallback(() => {
    if (gpsExpiryTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(gpsExpiryTimerRef.current);
    }
    gpsExpiryTimerRef.current = null;
  }, []);

  const clearOwnWatch = useCallback(() => {
    watchGeneration.current++;
    if (
      ownWatchIdRef.current !== null &&
      typeof navigator !== "undefined" &&
      navigator.geolocation
    ) {
      try {
        navigator.geolocation.clearWatch(ownWatchIdRef.current);
      } catch {
        // Ignore geolocation cleanup failures.
      }
      ownWatchIdRef.current = null;
    }
  }, []);

  const hasFreshDisplayedGps = useCallback((now = Date.now()) => {
    const current = displayedGpsRef.current;
    if (!current) return false;
    return now - current.timestamp <= MAX_CAMPUS_GPS_AGE_MS;
  }, []);

  const scheduleGpsExpiry = useCallback(
    (timestamp: number, now = Date.now()) => {
      clearGpsExpiryTimer();
      if (typeof window === "undefined") return;
      const remainingMs = MAX_CAMPUS_GPS_AGE_MS - (now - timestamp);
      const expire = () => {
        clearOwnWatch();
        followEnabledRef.current = false;
        followModeRef.current = "none";
        displayedGpsRef.current = null;
        mapElementRef.current?.setGPS?.(null);
      };
      if (remainingMs <= 0) {
        expire();
        return;
      }
      gpsExpiryTimerRef.current = window.setTimeout(() => {
        gpsExpiryTimerRef.current = null;
        const current = displayedGpsRef.current;
        if (!current) return;
        if (Date.now() - current.timestamp >= MAX_CAMPUS_GPS_AGE_MS) {
          expire();
        }
      }, remainingMs + 1);
    },
    [clearGpsExpiryTimer, clearOwnWatch],
  );

  const stopGpsFollow = useCallback(
    (options: { notifyElement: boolean; clearMarker: boolean; syncFollowOff?: boolean }) => {
      followEnabledRef.current = false;
      followModeRef.current = "none";
      outsideNotifiedRef.current = false;
      clearOwnWatch();

      if (options.clearMarker) {
        clearGpsExpiryTimer();
        displayedGpsRef.current = null;
        if (options.notifyElement) {
          try {
            mapElementRef.current?.setGPS?.(null);
          } catch {
            // Ignore errors when stopping follow during teardown.
          }
        }
        return;
      }

      if (displayedGpsRef.current) {
        const now = Date.now();
        if (now - displayedGpsRef.current.timestamp > MAX_CAMPUS_GPS_AGE_MS) {
          clearGpsExpiryTimer();
          displayedGpsRef.current = null;
          if (options.notifyElement) {
            try {
              mapElementRef.current?.setGPS?.(null);
            } catch {
              // Ignore errors during teardown.
            }
          }
          return;
        }
        scheduleGpsExpiry(displayedGpsRef.current.timestamp, now);
      }

      if (options.notifyElement && options.syncFollowOff) {
        try {
          mapElementRef.current?.setFollow?.(false);
        } catch {
          // Ignore optional follow sync errors.
        }
      }
    },
    [clearGpsExpiryTimer, clearOwnWatch, scheduleGpsExpiry],
  );

  const disableLeafletInteractions = useCallback(
    (markActive = false) => {
      abortLeafletInFlightGestures(map);
      if (!savedLeafletHandlersRef.current) {
        const saved: Partial<Record<LeafletHandlerName, boolean>> = {};
        for (const name of LEAFLET_HANDLERS) {
          const handler = map[name];
          if (handler && typeof handler.enabled === "function") {
            const wasEnabled = handler.enabled();
            saved[name] = wasEnabled;
            if (wasEnabled) handler.disable();
          }
        }
        savedLeafletHandlersRef.current = saved;
      }
      if (markActive) {
        map.getContainer().dataset.campus3dActive = "true";
      }
    },
    [map],
  );

  const restoreLeafletInteractions = useCallback(() => {
    const saved = savedLeafletHandlersRef.current;
    if (saved) {
      for (const name of LEAFLET_HANDLERS) {
        if (saved[name]) {
          map[name]?.enable();
        }
      }
      savedLeafletHandlersRef.current = null;
    }
    delete map.getContainer().dataset.campus3dActive;
  }, [map]);

  const resetHostGestures = useCallback(() => {
    hostGestureRef.current = null;
    twoFingerTouchRef.current = null;
    twoFingerPointerRef.current = null;
    verticalDragRef.current = null;
    touchPointersRef.current.clear();
    usingTouchEventsRef.current = false;
    syncWindowGestureListenersRef.current?.();
    setIsDraggingGrip(false);
    setIsHostDragging(false);
  }, []);

  const focusViscaElementIfAppropriate = useCallback((element: ViscaMapElement | null) => {
    if (!element || element.matches(":focus-within")) return;
    const doc = element.ownerDocument;
    const activeEl = doc.activeElement as HTMLElement | null;
    const isTypingOrModal =
      activeEl &&
      (activeEl.tagName === "INPUT" ||
        activeEl.tagName === "TEXTAREA" ||
        activeEl.tagName === "SELECT" ||
        activeEl.isContentEditable ||
        hasDomOpenModal(doc));
    if (!isTypingOrModal) {
      element.focus({ preventScroll: true });
    }
  }, []);

  const runProgrammaticMapMove = useCallback((fn: () => void) => {
    isProgrammaticMapMoveRef.current = true;
    try {
      fn();
    } finally {
      isProgrammaticMapMoveRef.current = false;
    }
  }, []);

  const syncLeafletToCamera = useCallback(
    (detail?: Partial<ViscaMapViewDetail> | null) => {
      const synced = resolveLeafletSyncView(detail, map.getZoom());
      if (!synced) return;
      runProgrammaticMapMove(() => {
        bearingControl.current?.set(detail?.bearing ?? 0);
        // Align, camera and exit can describe the same pose. Replaying it
        // forces Leaflet, every marker and the basemap through a full update.
        const center = map.getCenter();
        const zoom = Math.abs(map.getZoom() - synced.zoom) < 0.0001 ? map.getZoom() : synced.zoom;
        if (zoom !== map.getZoom() || Math.abs(center.lat - synced.lat) > 1e-8 ||
            Math.abs(center.lng - synced.lng) > 1e-8) {
          map.setView([synced.lat, synced.lng], zoom, { animate: false });
        }
      });
    },
    [map, runProgrammaticMapMove],
  );

  const saveCurrentFlat2dCamera = useCallback(
    (detail?: Partial<ViscaMapViewDetail> | null, avoidGpsCoords = false) => {
      if (avoidGpsCoords) {
        cameraPersistence.cancel();
        const previousNonGps =
          cameraPersistence.getLastPersisted() ?? cameraPersistence.read();
        if (previousNonGps) {
          cameraPersistence.saveNow({
            lat: previousNonGps.lat,
            lng: previousNonGps.lng,
            mpp: previousNonGps.mpp,
            bearing: previousNonGps.bearing,
            tilt: 0,
          });
        }
        return;
      }

      const center = map.getCenter();
      const flatCamera = buildFlatCameraFromView(
        detail,
        { lat: center.lat, lng: center.lng },
        map.getZoom(),
      );
      if (flatCamera) {
        cameraPersistence.saveNow({ ...flatCamera, bearing: flatBearing(map) });
      } else {
        cameraPersistence.cancel();
      }
    },
    [cameraPersistence, map],
  );

  const handleUser2dMove = useCallback(() => {
    hasUserMovedMapRef.current = true;
    restoreOnVisibleRef.current = false;
  }, []);

  useCampus2dCameraTracking({
    map,
    persistence: cameraPersistence,
    phaseRef,
    disabledRef,
    isProgrammaticMoveRef: isProgrammaticMapMoveRef,
    onUser2dMove: handleUser2dMove,
  });

  const teardownImmediate = useCallback(() => {
    clearExitTimer();
    cancelTiltSettle();
    hostPointerIdsRef.current.clear();
    gpsDisplaySuppressedRef.current = false;
    stopGpsFollow({ notifyElement: false, clearMarker: true });
    restoreLeafletInteractions();
    resetHostGestures();
    entryViewRef.current = null;
    latest3dCameraRef.current = null;
    gpsMovedCameraRef.current = false;
    lastSyncedFacilitiesRef.current = null;
    lastSyncedSelectedIdRef.current = null;
    lastViscaFacilitiesRef.current = null;
    isStartedRef.current = false;
    isReadyRef.current = false;
    tiltRef.current = MIN_TILT_RADIANS;
    setIsReady(false);
    syncGripDom(MIN_TILT_RADIANS);
    if (mapElementRef.current) {
      mapElementRef.current.remove();
      mapElementRef.current = null;
    }
    onVisibilityChangeRef.current?.(false);
    phaseRef.current = "idle";
    setPhase("idle");
  }, [
    cancelTiltSettle,
    clearExitTimer,
    resetHostGestures,
    restoreLeafletInteractions,
    stopGpsFollow,
    syncGripDom,
  ]);

  const exitIntentionalTo2d = useCallback(() => {
    restoreOnVisibleRef.current = false;
    const wasGpsDriven = followEnabledRef.current || gpsMovedCameraRef.current;
    const snap = latest3dCameraRef.current ?? entryViewRef.current;
    if (isReadyRef.current && snap) syncLeafletToCamera(snap);
    teardownImmediate();
    saveCurrentFlat2dCamera(snap, wasGpsDriven);
  }, [saveCurrentFlat2dCamera, syncLeafletToCamera, teardownImmediate]);

  const requestGracefulExit = useCallback((preserveBearing = isFlatTilt(tiltRef.current)) => {
    cancelTiltSettle();
    const currentPhase = phaseRef.current;
    if (currentPhase === "idle") return;
    if (currentPhase === "loading" || !isReadyRef.current) {
      exitIntentionalTo2d();
      return;
    }
    if (currentPhase === "exiting") return;

    const element = mapElementRef.current;
    if (!element || typeof element.exit !== "function") {
      exitIntentionalTo2d();
      return;
    }

    if (exitTimerRef.current !== null) {
      exitIntentionalTo2d();
      return;
    }
    try {
      exitTimerRef.current = window.setTimeout(exitIntentionalTo2d, 750);
      element.exit({ preserveBearing });
    } catch {
      exitIntentionalTo2d();
    }
  }, [cancelTiltSettle, exitIntentionalTo2d]);

  const applyTiltValue = useCallback(
    (radians: number) => {
      if (!settleWritingRef.current) cancelTiltSettle();
      const nextTilt = clampTilt(radians);
      const tiltChanged = tiltRef.current !== nextTilt;
      tiltRef.current = nextTilt;
      syncGripDom(nextTilt);
      syncDomOpacity(isReadyRef.current, phaseRef.current);
      if (tiltChanged && isStartedRef.current && mapElementRef.current) {
        try {
          mapElementRef.current.setTilt?.(nextTilt);
        } catch {
          // Ignore setTilt errors during teardown/error transitions.
        }
      }
      return nextTilt;
    },
    [cancelTiltSettle, syncDomOpacity, syncGripDom],
  );

  // A tilt paused inside the crossfade band eases to the nearest endpoint so
  // the 3D view and Leaflet never stay half-visible on top of each other.
  const runTiltSettle = useCallback(() => {
    cancelTiltSettle();
    const element = mapElementRef.current;
    if (
      !element ||
      phaseRef.current !== "active" ||
      !isReadyRef.current ||
      hostGestureRef.current ||
      hostPointerIdsRef.current.size > 0 ||
      exitTimerRef.current !== null
    ) {
      return;
    }
    const target = resolveTiltSettleTarget(tiltRef.current);
    if (target === null) return;
    if (target <= MIN_TILT_RADIANS) {
      // The renderer's exit animation was chosen at start; honor a
      // reduced-motion preference that changed since then. A GPS-placed
      // camera returns to the last safe view instead of the renderer pose.
      const gpsDriven = followEnabledRef.current || gpsMovedCameraRef.current;
      if (reducedMotionRef.current || gpsDriven) exitIntentionalTo2d();
      else requestGracefulExit(true);
      return;
    }

    const write = (radians: number) => {
      settleWritingRef.current = true;
      try {
        applyTiltValue(radians);
      } finally {
        settleWritingRef.current = false;
      }
    };
    if (reducedMotionRef.current) {
      write(target);
      return;
    }

    const from = tiltRef.current;
    const startedAt = window.performance.now();
    const step = () => {
      settleFrameRef.current = null;
      if (mapElementRef.current !== element || phaseRef.current !== "active") return;
      const progress = Math.min(1, (window.performance.now() - startedAt) / TILT_SETTLE_EASE_MS);
      const eased = 1 - (1 - progress) ** 3;
      write(progress >= 1 ? target : from + (target - from) * eased);
      if (progress < 1) settleFrameRef.current = window.requestAnimationFrame(step);
    };
    settleFrameRef.current = window.requestAnimationFrame(step);
  }, [applyTiltValue, cancelTiltSettle, exitIntentionalTo2d, requestGracefulExit]);

  const scheduleTiltSettle = useCallback(
    (delayMs: number) => {
      cancelTiltSettle();
      if (
        phaseRef.current !== "active" ||
        !isReadyRef.current ||
        hostGestureRef.current ||
        hostPointerIdsRef.current.size > 0 ||
        exitTimerRef.current !== null ||
        resolveTiltSettleTarget(tiltRef.current) === null
      ) {
        return;
      }
      if (delayMs <= 0) {
        runTiltSettle();
        return;
      }
      settleTimerRef.current = window.setTimeout(runTiltSettle, delayMs);
    },
    [cancelTiltSettle, runTiltSettle],
  );

  const beginCameraRestore3d = useCallback(
    (saved: CampusCamera): boolean => {
      if (disabledRef.current || phaseRef.current !== "idle") return false;
      if (
        hasOpenAppModalRef.current ||
        (typeof document !== "undefined" && hasDomOpenModal(document))
      ) {
        return false;
      }

      const initialTilt = clampTilt(saved.tilt);
      if (!shouldRestore3dCamera(saved)) return false;

      disableLeafletInteractions(false);
      entryViewRef.current = {
        lat: saved.lat,
        lng: saved.lng,
        mpp: saved.mpp,
        bearing: normalizeCampusBearing(saved.bearing),
        clampedToCampus: false,
      };
      latest3dCameraRef.current = saved;
      gpsMovedCameraRef.current = false;
      hostGestureRef.current = null;
      setIsHostDragging(false);
      isStartedRef.current = false;
      isReadyRef.current = false;
      tiltRef.current = initialTilt;
      phaseRef.current = "loading";

      setIsReady(false);
      syncGripDom(initialTilt);
      setPhase("loading");
      setSessionId((prev) => prev + 1);
      return true;
    },
    [disableLeafletInteractions, syncGripDom],
  );

  const beginTiltEntry = useCallback(
    (requestedTilt: number, gesture: ActiveHostGesture | null, bearing = flatBearing(map)): boolean => {
      if (disabledRef.current || phaseRef.current !== "idle") return false;
      if (
        hasOpenAppModalRef.current ||
        (typeof document !== "undefined" && hasDomOpenModal(document))
      ) {
        return false;
      }

      const initialTilt = clampTilt(requestedTilt);
      if (initialTilt <= MIN_TILT_RADIANS) return false;

      restoreOnVisibleRef.current = false;
      hasUserMovedMapRef.current = true;
      latest3dCameraRef.current = null;
      gpsMovedCameraRef.current = false;

      // Freeze Leaflet first, then capture its exact center and mpp at entry.
      disableLeafletInteractions(false);
      const center = map.getCenter();
      const zoom = map.getZoom();
      entryViewRef.current = {
        ...resolve3dStartView({ lat: center.lat, lng: center.lng }, zoom),
        bearing,
      };

      hostGestureRef.current = gesture;
      setIsHostDragging(gesture !== null);
      isStartedRef.current = false;
      isReadyRef.current = false;
      tiltRef.current = initialTilt;
      phaseRef.current = "loading";

      setIsReady(false);
      syncGripDom(initialTilt);
      setPhase("loading");
      setSessionId((prev) => prev + 1);
      return true;
    },
    [disableLeafletInteractions, map, syncGripDom],
  );

  const updateActiveGestureTilt = useCallback(
    (currentY: number) => {
      const activeGesture = hostGestureRef.current;
      if (!activeGesture) return;
      const nextTilt = dragDeltaToTilt(
        activeGesture.startY,
        currentY,
        activeGesture.baseTilt,
      );
      applyTiltValue(nextTilt);
    },
    [applyTiltValue],
  );

  const finishHostGesture = useCallback(
    (cancelled = false) => {
      const activeGesture = hostGestureRef.current;
      if (!activeGesture) return;
      const wasGrip =
        activeGesture.kind === "grip-pointer" ||
        activeGesture.kind === "grip-mouse" ||
        activeGesture.kind === "grip-touch";
      hostGestureRef.current = null;
      setIsHostDragging(false);
      if (wasGrip) {
        setIsDraggingGrip(false);
      }

      if (phaseRef.current === "idle") return;

      if (cancelled || isFlatTilt(tiltRef.current)) {
        if (isStartedRef.current && mapElementRef.current) {
          requestGracefulExit();
        } else if (isFlatTilt(tiltRef.current)) {
          exitIntentionalTo2d();
        } else {
          teardownImmediate();
        }
        return;
      }

      if (wasGrip && isReadyRef.current && mapElementRef.current) {
        focusViscaElementIfAppropriate(mapElementRef.current);
      }
      scheduleTiltSettle(0);
    },
    [
      exitIntentionalTo2d,
      focusViscaElementIfAppropriate,
      requestGracefulExit,
      scheduleTiltSettle,
      teardownImmediate,
    ],
  );

  const deliverGpsPosition = useCallback(
    (
      position: Pick<GeolocationPosition, "coords" | "timestamp">,
      headingOverride: number | null | undefined,
      source: "shared-geo" | "own-watch",
    ) => {
      if (!mapElementRef.current) return;
      if (source === "own-watch" && followModeRef.current !== "own-watch") return;
      if (
        source === "shared-geo" &&
        !followEnabledRef.current &&
        gpsDisplaySuppressedRef.current
      ) {
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        stopGpsFollow({ notifyElement: true, clearMarker: true });
        return;
      }

      const now = Date.now();
      const validated = validateCampusGpsFix(position, {
        heading: headingOverride,
        now,
      });

      if (!validated.ok) {
        if (validated.reason === "outside-campus") {
          if (followEnabledRef.current) {
            if (!outsideNotifiedRef.current) {
              outsideNotifiedRef.current = true;
              toast.info("Your location is outside VSU campus.", {
                id: "campus-3d-gps-outside",
              });
            }
            stopGpsFollow({ notifyElement: true, clearMarker: true });
          } else if (displayedGpsRef.current) {
            stopGpsFollow({ notifyElement: true, clearMarker: true });
          }
        } else if (
          (validated.reason === "stale" || validated.reason === "invalid") &&
          displayedGpsRef.current?.source === source &&
          !hasFreshDisplayedGps(now)
        ) {
          stopGpsFollow({ notifyElement: true, clearMarker: true });
        }
        return;
      }

      outsideNotifiedRef.current = false;
      try {
        mapElementRef.current.setGPS?.(validated.fix);
        displayedGpsRef.current = { source, timestamp: position.timestamp };
        scheduleGpsExpiry(position.timestamp, now);
        if (followEnabledRef.current) {
          gpsMovedCameraRef.current = true;
        }
      } catch {
        stopGpsFollow({ notifyElement: false, clearMarker: true });
      }
    },
    [hasFreshDisplayedGps, scheduleGpsExpiry, stopGpsFollow],
  );

  const handleFollowToggle = useCallback(
    (enabled: boolean, reason?: string) => {
      if (!enabled) {
        // A pan releases the camera. Keep the user's active location session
        // until expiry, explicit stop, permission loss, hide or map exit.
        if (reason === "gesture" && followModeRef.current === "own-watch" && hasFreshDisplayedGps()) {
          followEnabledRef.current = false;
          return;
        }
        if (reason === "gesture" || (geoRef.current.isTracking && displayedGpsRef.current?.source === "shared-geo")) {
          stopGpsFollow({ notifyElement: true, clearMarker: false });
          return;
        }
        gpsDisplaySuppressedRef.current = true;
        stopGpsFollow({ notifyElement: true, clearMarker: true });
        return;
      }

      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        stopGpsFollow({ notifyElement: true, clearMarker: true });
        return;
      }

      const currentGeo = geoRef.current;
      const hasGeolocation =
        typeof navigator !== "undefined" &&
        "geolocation" in navigator &&
        typeof navigator.geolocation?.watchPosition === "function";

      if (!currentGeo.isTracking && !hasGeolocation) {
        toast.error("Location is not supported by your browser.", {
          id: "campus-3d-gps-error",
        });
        stopGpsFollow({ notifyElement: true, clearMarker: true });
        return;
      }

      if (typeof window !== "undefined" && window.isSecureContext === false) {
        toast.error("Location requires a secure (HTTPS) connection.", {
          id: "campus-3d-gps-error",
        });
        stopGpsFollow({ notifyElement: true, clearMarker: true });
        return;
      }

      clearOwnWatch();
      gpsDisplaySuppressedRef.current = false;
      followEnabledRef.current = true;
      outsideNotifiedRef.current = false;
      syncDomOpacity(isReadyRef.current, phaseRef.current);

      if (displayedGpsRef.current) {
        if (hasFreshDisplayedGps()) {
          gpsMovedCameraRef.current = true;
        } else {
          clearGpsExpiryTimer();
          displayedGpsRef.current = null;
          try {
            mapElementRef.current?.setGPS?.(null);
          } catch {
            // Ignore stale clear errors.
          }
        }
      }

      if (currentGeo.isTracking && currentGeo.error?.code !== 1) {
        followModeRef.current = "shared-geo";
        if (currentGeo.position) {
          deliverGpsPosition(currentGeo.position, currentGeo.heading, "shared-geo");
        }
        return;
      }

      followModeRef.current = "own-watch";
      try {
        const generation = ++watchGeneration.current;
        ownWatchIdRef.current = navigator.geolocation.watchPosition(
          (position) => {
            if (generation !== watchGeneration.current) return;
            deliverGpsPosition(position, null, "own-watch");
          },
          (error) => {
            if (generation !== watchGeneration.current || followModeRef.current !== "own-watch") return;
            if (error.code === 1) {
              toast.info(
                "Location permission was denied. You can keep exploring 3D manually.",
                { id: "campus-3d-gps-error" },
              );
              stopGpsFollow({ notifyElement: true, clearMarker: true });
              return;
            }
            toast.info("Unable to get a live campus GPS fix right now.", {
              id: "campus-3d-gps-error",
            });
            if (hasFreshDisplayedGps()) {
              stopGpsFollow({
                notifyElement: true,
                clearMarker: false,
                syncFollowOff: true,
              });
            } else {
              stopGpsFollow({ notifyElement: true, clearMarker: true });
            }
          },
          {
            enableHighAccuracy: true,
            maximumAge: 10_000,
            timeout: 20_000,
          },
        );
      } catch {
        toast.error("Unable to start live GPS follow.", {
          id: "campus-3d-gps-error",
        });
        stopGpsFollow({ notifyElement: true, clearMarker: true });
      }
    },
    [clearGpsExpiryTimer, clearOwnWatch, deliverGpsPosition, hasFreshDisplayedGps, stopGpsFollow, syncDomOpacity],
  );

  // Immediately tear down 3D whenever directions or page loading/error takes priority.
  useEffect(() => {
    if (disabled) {
      bearingControl.current?.set(0);
      restoreOnVisibleRef.current = false;
      if (phaseRef.current !== "idle" || hostGestureRef.current !== null) {
        cameraPersistence.cancel();
        teardownImmediate();
      }
    }
  }, [cameraPersistence, disabled, teardownImmediate]);

  // Restore exact saved campus camera after close/reload or navigating back,
  // unless an explicit deep link, active selection, route, or user move owns the map.
  useEffect(() => {
    if (hasAttemptedInitialRestoreRef.current) return;

    const search = typeof window !== "undefined" ? window.location.search : "";
    const decision = resolveInitialRestoreDecision({
      disabled,
      facilitiesCount: facilities.length,
      selectedFacility,
      search,
      hasStoredRoute: hasStoredNavigationRoute(),
      hasUserMovedMap: hasUserMovedMapRef.current,
    });

    if (decision === "wait") return;
    hasAttemptedInitialRestoreRef.current = true;
    if (decision === "skip") return;

    const saved = cameraPersistence.read();
    if (!saved) return;

    syncLeafletToCamera(saved);

    if (!shouldRestore3dCamera(saved)) {
      return;
    }

    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      restoreOnVisibleRef.current = true;
      return;
    }

    beginCameraRestore3d(saved);
  }, [
    beginCameraRestore3d,
    cameraPersistence,
    disabled,
    facilities.length,
    selectedFacility,
    syncLeafletToCamera,
  ]);

  // Flush pending camera saves on hide/pagehide, never keep WebGL or GPS active
  // in background tabs, and restore the saved 3D camera when returning to visible.
  useEffect(() => {
    const handleHide = () => {
      cameraPersistence.flush();

      const currentPhase = phaseRef.current;
      if (currentPhase === "idle") return;

      if (currentPhase === "active" || currentPhase === "loading") {
        restoreOnVisibleRef.current = true;
        const nonGpsCamera =
          !followEnabledRef.current && !gpsMovedCameraRef.current
            ? latest3dCameraRef.current
            : null;
        if (nonGpsCamera) {
          syncLeafletToCamera(nonGpsCamera);
        }
      } else {
        restoreOnVisibleRef.current = false;
      }

      teardownImmediate();
    };

    const handleReturn = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (!restoreOnVisibleRef.current) return;
      restoreOnVisibleRef.current = false;

      if (disabledRef.current || phaseRef.current !== "idle") return;
      const saved = cameraPersistence.read();
      if (!saved || !shouldRestore3dCamera(saved)) return;

      syncLeafletToCamera(saved);
      beginCameraRestore3d(saved);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        handleHide();
      } else {
        handleReturn();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handleHide);
    window.addEventListener("pageshow", handleReturn);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handleHide);
      window.removeEventListener("pageshow", handleReturn);
    };
  }, [beginCameraRestore3d, cameraPersistence, syncLeafletToCamera, teardownImmediate]);

  // Forward validated shared opt-in geolocation updates while 3D is active (even when not
  // following, without moving the camera or creating a new watch).
  useEffect(() => {
    const wasTracking = prevSharedGeoTrackingRef.current;
    prevSharedGeoTrackingRef.current = geo.isTracking;
    if (!wasTracking && geo.isTracking) {
      gpsDisplaySuppressedRef.current = false;
    }

    if (phase !== "active") return;

    if (geo.error?.code === 1) {
      stopGpsFollow({ notifyElement: true, clearMarker: true });
      return;
    }

    if (!geo.isTracking) {
      if (
        followModeRef.current === "shared-geo" ||
        displayedGpsRef.current?.source === "shared-geo"
      ) {
        stopGpsFollow({ notifyElement: true, clearMarker: true });
      }
      return;
    }

    if (geo.position) {
      deliverGpsPosition(geo.position, geo.heading, "shared-geo");
    }
  }, [
    deliverGpsPosition,
    geo.error,
    geo.heading,
    geo.isTracking,
    geo.position,
    phase,
    stopGpsFollow,
  ]);

  // Keep the same filtered map items, even if the user changes filters mid-flight.
  useEffect(() => {
    if (phase !== "active") return;
    const element = mapElementRef.current;
    if (!element?.setFacilities) return;

    const nextSelectedId = selectedFacility?.id ?? null;
    if (
      facilities === lastSyncedFacilitiesRef.current &&
      nextSelectedId === lastSyncedSelectedIdRef.current
    ) {
      return;
    }

    const viscaFacilities =
      facilities === lastSyncedFacilitiesRef.current && lastViscaFacilitiesRef.current
        ? lastViscaFacilitiesRef.current
        : toViscaMapFacilities(facilities);
    lastSyncedFacilitiesRef.current = facilities;
    lastSyncedSelectedIdRef.current = nextSelectedId;
    lastViscaFacilitiesRef.current = viscaFacilities;
    element.setFacilities(viscaFacilities, nextSelectedId);
  }, [phase, facilities, selectedFacility?.id]);

  // Sync app search selection changes into `<visca-map>.focusPlace(...)`.
  useEffect(() => {
    if (phase !== "active") return;
    const element = mapElementRef.current;
    if (!element || typeof element.focusPlace !== "function") return;

    if (!selectedFacility) {
      lastFocusedFacilityIdRef.current = null;
      return;
    }

    if (suppressNextFocusIdRef.current === selectedFacility.id) {
      suppressNextFocusIdRef.current = null;
      lastFocusedFacilityIdRef.current = selectedFacility.id;
      return;
    }

    if (lastFocusedFacilityIdRef.current === selectedFacility.id) {
      return;
    }

    lastFocusedFacilityIdRef.current = selectedFacility.id;
    if (!isPointInside3dCampus(selectedFacility.coordinates)) return;

    try {
      element.focusPlace({
        lat: selectedFacility.coordinates.lat,
        lng: selectedFacility.coordinates.lng,
        id: selectedFacility.id,
      });
    } catch {
      // Keep 3D usable if focusPlace fails.
    }
  }, [phase, selectedFacility]);

  // Gesture-driven entry listeners on Leaflet container + capture-phase continuation on window:
  // - Two parallel fingers swipe up anywhere in map (touch + pointer touch fallback)
  // - Desktop Shift+drag up (pointer + mouse, blocking Leaflet BoxZoom)
  // - Desktop Shift+wheel up (blocking ContinuousZoomControl, consuming during async load)
  // - Accessible keyboard shortcut (Shift+ArrowUp, plus Shift+ArrowDown while loading)
  useEffect(() => {
    const container = map.getContainer();
    const win = container.ownerDocument.defaultView ?? window;
    const doc = container.ownerDocument;

    let touchMoveAttached = false;
    let touchEndAttached = false;
    let pointerMoveAttached = false;
    let pointerEndAttached = false;
    let mouseAttached = false;
    let blurAttached = false;

    const syncWindowGestureListeners = () => {
      const vDrag = verticalDragRef.current;
      const tTouch = twoFingerTouchRef.current;
      const tPointer = twoFingerPointerRef.current;

      const needTouchMove = vDrag?.source === "touch" || tTouch !== null;
      const needTouchEnd =
        usingTouchEventsRef.current || vDrag?.source === "touch" || tTouch !== null;
      const needPointerMove = vDrag?.source === "pointer" || tPointer !== null;
      const needPointerEnd =
        vDrag?.source === "pointer" ||
        touchPointersRef.current.size > 0 ||
        tPointer !== null;
      const needMouse = vDrag?.source === "mouse" || vDrag?.source === "pointer";
      const needBlur =
        needTouchEnd || needPointerEnd || needMouse || hostGestureRef.current !== null;

      if (needTouchMove !== touchMoveAttached) {
        if (needTouchMove) {
          win.addEventListener("touchmove", handleWindowTouchMove, {
            capture: true,
            passive: false,
          });
        } else {
          win.removeEventListener("touchmove", handleWindowTouchMove, { capture: true });
        }
        touchMoveAttached = needTouchMove;
      }

      if (needTouchEnd !== touchEndAttached) {
        if (needTouchEnd) {
          win.addEventListener("touchend", handleWindowTouchEnd, {
            capture: true,
            passive: false,
          });
          win.addEventListener("touchcancel", handleWindowTouchEnd, {
            capture: true,
            passive: false,
          });
        } else {
          win.removeEventListener("touchend", handleWindowTouchEnd, { capture: true });
          win.removeEventListener("touchcancel", handleWindowTouchEnd, { capture: true });
        }
        touchEndAttached = needTouchEnd;
      }

      if (needPointerMove !== pointerMoveAttached) {
        if (needPointerMove) {
          win.addEventListener("pointermove", handleWindowPointerMove, {
            capture: true,
            passive: false,
          });
        } else {
          win.removeEventListener("pointermove", handleWindowPointerMove, { capture: true });
        }
        pointerMoveAttached = needPointerMove;
      }

      if (needPointerEnd !== pointerEndAttached) {
        if (needPointerEnd) {
          win.addEventListener("pointerup", handleWindowPointerEnd, { capture: true });
          win.addEventListener("pointercancel", handleWindowPointerEnd, { capture: true });
        } else {
          win.removeEventListener("pointerup", handleWindowPointerEnd, { capture: true });
          win.removeEventListener("pointercancel", handleWindowPointerEnd, { capture: true });
        }
        pointerEndAttached = needPointerEnd;
      }

      if (needMouse !== mouseAttached) {
        if (needMouse) {
          win.addEventListener("mousemove", handleWindowMouseMove, { capture: true });
          win.addEventListener("mouseup", handleWindowMouseUp, { capture: true });
        } else {
          win.removeEventListener("mousemove", handleWindowMouseMove, { capture: true });
          win.removeEventListener("mouseup", handleWindowMouseUp, { capture: true });
        }
        mouseAttached = needMouse;
      }

      if (needBlur !== blurAttached) {
        if (needBlur) {
          win.addEventListener("blur", handleWindowBlur);
        } else {
          win.removeEventListener("blur", handleWindowBlur);
        }
        blurAttached = needBlur;
      }
    };

    const canStartFromMap = (target: EventTarget | null) => {
      if (disabledRef.current || phaseRef.current !== "idle") return false;
      if (hasOpenAppModalRef.current || hasDomOpenModal(doc)) return false;
      if (isExcludedGestureTarget(target)) return false;
      return true;
    };

    const rotateFlat = (angle: number) => {
      bearingControl.current?.set(angle);
      hasUserMovedMapRef.current = true;
      const center = map.getCenter();
      const camera = buildFlatCameraFromView(null, center, map.getZoom());
      if (camera) cameraPersistence.schedule({ ...camera, bearing: flatBearing(map) });
    };
    const twist = (tracker: TwoFingerTouchTracker | TwoFingerPointerTracker, a: ScreenPoint, b: ScreenPoint, event: Event) => {
      if (tracker.status === "committed" && !tracker.rotating) return false;
      const dx = tracker.startB.x - tracker.startA.x, dy = tracker.startB.y - tracker.startA.y;
      const length = Math.hypot(dx, dy);
      const turn = normalizeCampusBearing(Math.atan2(dy, dx) - Math.atan2(b.y - a.y, b.x - a.x));
      if (!tracker.rotating && (length < 24 || Math.abs(turn) < 0.11 ||
          Math.abs(Math.hypot(b.x - a.x, b.y - a.y) / length - 1) > 0.12)) return false;
      // Leaflet already started a pinch at touchstart. Its document-level
      // touchend listener won't run once the rotation owns this gesture.
      if (!tracker.rotating) abortLeafletInFlightGestures(map);
      tracker.startBearing ??= flatBearing(map);
      tracker.rotating = true;
      tracker.status = "committed";
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      rotateFlat(tracker.startBearing + turn);
      return true;
    };
    // --- 1. Two-finger parallel swipe up (TouchEvent) ---
    // A cold renderer can take longer than the gesture that requested it.
    // Let the next gesture operate on the map the user can actually see.
    const resumeFlatMap = (event: Event) => {
      if (phaseRef.current === "loading" && !hostGestureRef.current &&
          !isExcludedGestureTarget(event.target)) {
        exitIntentionalTo2d();
      }
    };
    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 1) resumeFlatMap(event);
      usingTouchEventsRef.current = true;
      touchPointersRef.current.clear();
      twoFingerPointerRef.current = null;

      if (event.touches.length !== 2) {
        if (
          twoFingerTouchRef.current &&
          twoFingerTouchRef.current.status === "undecided"
        ) {
          twoFingerTouchRef.current = null;
        }
        syncWindowGestureListeners();
        return;
      }

      if (!canStartFromMap(event.target)) {
        syncWindowGestureListeners();
        return;
      }
      const t0 = getTouchAt(event.touches, 0);
      const t1 = getTouchAt(event.touches, 1);
      if (!t0 || !t1) {
        syncWindowGestureListeners();
        return;
      }
      if (isExcludedGestureTarget(t0.target) || isExcludedGestureTarget(t1.target)) {
        syncWindowGestureListeners();
        return;
      }

      twoFingerTouchRef.current = {
        status: "undecided",
        idA: t0.identifier,
        idB: t1.identifier,
        startA: { x: t0.clientX, y: t0.clientY },
        startB: { x: t1.clientX, y: t1.clientY },
        startMidY: (t0.clientY + t1.clientY) * 0.5,
      };
      syncWindowGestureListeners();
    };

    const handleWindowTouchMove = (event: TouchEvent) => {
      // Handle one-finger touch drag on the tilt grip if active.
      const vDrag = verticalDragRef.current;
      if (vDrag && vDrag.source === "touch") {
        const touch =
          vDrag.touchId !== undefined
            ? findTouchById(event.touches, vDrag.touchId)
            : getTouchAt(event.touches, 0);
        if (!touch) return;
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();

        if (vDrag.status === "undecided") {
          const decision = classifyVerticalUpDrag(
            vDrag.startX,
            vDrag.startY,
            touch.clientX,
            touch.clientY,
            vDrag.minUpPx,
          );
          if (decision === "reject") {
            vDrag.status = "rejected";
            return;
          }
          if (decision === "commit") {
            vDrag.status = "committed";
            const initialTilt = Math.max(
              FLAT_TILT_EPSILON + 0.01,
              dragDeltaToTilt(vDrag.startY, touch.clientY, vDrag.baseTilt),
            );
            if (phaseRef.current === "idle") {
              beginTiltEntry(initialTilt, {
                kind: "grip-touch",
                startY: vDrag.startY,
                baseTilt: vDrag.baseTilt,
              });
            } else {
              hostGestureRef.current = {
                kind: "grip-touch",
                startY: vDrag.startY,
                baseTilt: vDrag.baseTilt,
              };
              applyTiltValue(initialTilt);
            }
          }
          return;
        }

        if (vDrag.status === "committed") {
          updateActiveGestureTilt(touch.clientY);
        }
        return;
      }

      const tracker = twoFingerTouchRef.current;
      if (!tracker) return;

      if (tracker.status === "suppressed-after-end") {
        if (event.touches.length === 0) {
          twoFingerTouchRef.current = null;
          syncWindowGestureListeners();
        } else {
          if (event.cancelable) event.preventDefault();
          event.stopPropagation();
        }
        return;
      }

      const tA = findTouchById(event.touches, tracker.idA) ?? getTouchAt(event.touches, 0);
      const tB = findTouchById(event.touches, tracker.idB) ?? getTouchAt(event.touches, 1);
      if (event.touches.length < 2 || !tA || !tB) {
        if (tracker.status === "committed") {
          if (event.cancelable) event.preventDefault();
          event.stopPropagation();
          finishHostGesture(false);
          if (event.touches.length > 0) {
            tracker.status = "suppressed-after-end";
          } else {
            twoFingerTouchRef.current = null;
          }
        } else {
          twoFingerTouchRef.current = null;
        }
        syncWindowGestureListeners();
        return;
      }

      const curA = { x: tA.clientX, y: tA.clientY };
      const curB = { x: tB.clientX, y: tB.clientY };
      if (twist(tracker, curA, curB, event) || tracker.status === "rejected") return;
      const curMidY = (curA.y + curB.y) * 0.5;

      if (tracker.status === "undecided") {
        const decision = classifyTwoFingerGesture(
          tracker.startA,
          tracker.startB,
          curA,
          curB,
        );
        if (decision === "reject") {
          tracker.status = "rejected";
          syncWindowGestureListeners();
          return;
        }
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        if (decision === "commit") {
          tracker.status = "committed";
          const initialTilt = Math.max(
            FLAT_TILT_EPSILON + 0.01,
            dragDeltaToTilt(tracker.startMidY, curMidY, 0),
          );
          beginTiltEntry(initialTilt, {
            kind: "two-finger-touch",
            startY: tracker.startMidY,
            baseTilt: 0,
          });
        }
        return;
      }

      // status === "committed": consume continuing gesture through release (even across async load).
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      updateActiveGestureTilt(curMidY);
    };

    const handleWindowTouchEnd = (event: TouchEvent) => {
      if (event.touches.length === 0) {
        usingTouchEventsRef.current = false;
      }

      const vDrag = verticalDragRef.current;
      if (vDrag && vDrag.source === "touch") {
        const stillPresent =
          vDrag.touchId !== undefined
            ? Boolean(findTouchById(event.touches, vDrag.touchId))
            : event.touches.length > 0;
        if (!stillPresent) {
          if (event.cancelable) event.preventDefault();
          event.stopPropagation();
          const wasCommitted = vDrag.status === "committed";
          verticalDragRef.current = null;
          setIsDraggingGrip(false);
          if (wasCommitted) {
            finishHostGesture(event.type === "touchcancel");
          }
        }
        syncWindowGestureListeners();
        return;
      }

      const tracker = twoFingerTouchRef.current;
      if (!tracker) {
        syncWindowGestureListeners();
        return;
      }

      if (tracker.status === "rejected" || tracker.status === "undecided") {
        if (event.touches.length < 2) {
          twoFingerTouchRef.current = null;
        }
        syncWindowGestureListeners();
        return;
      }

      if (tracker.status === "suppressed-after-end") {
        event.stopPropagation();
        if (event.touches.length === 0) {
          twoFingerTouchRef.current = null;
        }
        syncWindowGestureListeners();
        return;
      }

      // status === "committed"
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      if (event.touches.length < 2) {
        finishHostGesture(event.type === "touchcancel");
        if (event.touches.length === 0) {
          twoFingerTouchRef.current = null;
        } else {
          tracker.status = "suppressed-after-end";
        }
      }
      syncWindowGestureListeners();
    };

    // --- 2. Desktop Shift+drag up & multi-touch PointerEvent fallback ---
    const handlePointerDown = (event: PointerEvent) => {
      resumeFlatMap(event);
      if (event.pointerType === "touch") {
        if (usingTouchEventsRef.current) return;
        if (!canStartFromMap(event.target)) return;
        touchPointersRef.current.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        if (touchPointersRef.current.size === 2) {
          const entries = [...touchPointersRef.current.entries()];
          const [idA, startA] = entries[0];
          const [idB, startB] = entries[1];
          twoFingerPointerRef.current = {
            status: "undecided",
            idA,
            idB,
            startA: { ...startA },
            startB: { ...startB },
            startMidY: (startA.y + startB.y) * 0.5,
          };
        } else if (touchPointersRef.current.size > 2) {
          twoFingerPointerRef.current = null;
        }
        syncWindowGestureListeners();
        return;
      }

      // Match the canvas orbit gesture from the first frame on the flat map.
      if (event.button !== 2 && !((event.shiftKey || event.ctrlKey) && event.button === 0)) return;
      if (!canStartFromMap(event.target)) return;

      event.preventDefault();
      event.stopPropagation();
      verticalDragRef.current = {
        source: "pointer",
        kind: "shift-pointer",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        baseTilt: 0,
        minUpPx: SHIFT_DRAG_COMMIT_DY_PX,
        status: "undecided",
      };
      syncWindowGestureListeners();
    };

    const handleMouseDown = (event: MouseEvent) => {
      resumeFlatMap(event);
      if (event.button !== 2 && !((event.shiftKey || event.ctrlKey) && event.button === 0)) return;
      if (!canStartFromMap(event.target)) return;

      // Always prevent Leaflet's BoxZoom from drawing a selection box on Shift+mousedown.
      event.preventDefault();
      event.stopPropagation();

      if (verticalDragRef.current?.source === "pointer") {
        return;
      }

      verticalDragRef.current = {
        source: "mouse",
        kind: "shift-mouse",
        startX: event.clientX,
        startY: event.clientY,
        baseTilt: 0,
        minUpPx: SHIFT_DRAG_COMMIT_DY_PX,
        status: "undecided",
      };
      syncWindowGestureListeners();
    };

    const advanceVerticalDrag = (
      tracker: VerticalDragTracker,
      clientX: number,
      clientY: number,
      event: Event,
    ) => {
      if (tracker.status === "rejected") {
        if (tracker.kind === "shift-pointer" || tracker.kind === "shift-mouse") {
          event.stopPropagation();
        }
        return;
      }

      if (event.cancelable) event.preventDefault();
      event.stopPropagation();

      const orbit = tracker.kind === "shift-mouse" || tracker.kind === "shift-pointer";
      tracker.startBearing ??= flatBearing(map);
      const bearing = normalizeCampusBearing(tracker.startBearing + (orbit ? (clientX - tracker.startX) * 0.0065 : 0));
      const up = tracker.startY - clientY;
      const horizontal = Math.abs(clientX - tracker.startX);
      if (orbit && phaseRef.current === "idle" && (up <= tracker.minUpPx || horizontal > 2 * up)) {
        if (Math.abs(clientX - tracker.startX) >= tracker.minUpPx || tracker.status === "committed") {
          tracker.status = "committed";
          rotateFlat(bearing);
        }
        return;
      }
      if (tracker.status === "committed" && phaseRef.current === "idle") tracker.status = "undecided";
      if (tracker.status === "undecided") {
        const decision = orbit && Math.abs(clientX - tracker.startX) >= tracker.minUpPx
          ? "commit" : classifyVerticalUpDrag(
          tracker.startX,
          tracker.startY,
          clientX,
          clientY,
          tracker.minUpPx,
        );
        if (decision === "reject") {
          tracker.status = "rejected";
          return;
        }
        if (decision === "commit") {
          tracker.status = "committed";
          const initialTilt = dragDeltaToTilt(tracker.startY, clientY, tracker.baseTilt);
          if (phaseRef.current === "idle") {
            beginTiltEntry(initialTilt, {
              kind: tracker.kind,
              startY: tracker.startY,
              baseTilt: tracker.baseTilt,
            }, bearing);
          } else {
            hostGestureRef.current = {
              kind: tracker.kind,
              startY: tracker.startY,
              baseTilt: tracker.baseTilt,
            };
            applyTiltValue(initialTilt);
          }
        }
        return;
      }

      if (orbit && entryViewRef.current) {
        entryViewRef.current.bearing = bearing;
        mapElementRef.current?.setBearing?.(bearing);
      }
      updateActiveGestureTilt(clientY);
    };

    const handleWindowPointerMove = (event: PointerEvent) => {
      const vDrag = verticalDragRef.current;
      if (
        vDrag &&
        vDrag.source === "pointer" &&
        (vDrag.pointerId === undefined || vDrag.pointerId === event.pointerId)
      ) {
        advanceVerticalDrag(vDrag, event.clientX, event.clientY, event);
        return;
      }

      if (event.pointerType === "touch" && !usingTouchEventsRef.current) {
        if (!touchPointersRef.current.has(event.pointerId)) return;
        touchPointersRef.current.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        const tracker = twoFingerPointerRef.current;
        if (!tracker) return;
        const curA = touchPointersRef.current.get(tracker.idA);
        const curB = touchPointersRef.current.get(tracker.idB);
        if (!curA || !curB) return;
        if (twist(tracker, curA, curB, event) || tracker.status === "rejected") return;

        const curMidY = (curA.y + curB.y) * 0.5;
        if (tracker.status === "undecided") {
          const decision = classifyTwoFingerGesture(
            tracker.startA,
            tracker.startB,
            curA,
            curB,
          );
          if (decision === "reject") {
            tracker.status = "rejected";
            syncWindowGestureListeners();
            return;
          }
          if (event.cancelable) event.preventDefault();
          event.stopPropagation();
          if (decision === "commit") {
            tracker.status = "committed";
            const initialTilt = Math.max(
              FLAT_TILT_EPSILON + 0.01,
              dragDeltaToTilt(tracker.startMidY, curMidY, 0),
            );
            beginTiltEntry(initialTilt, {
              kind: "two-finger-pointer",
              startY: tracker.startMidY,
              baseTilt: 0,
            });
          }
          return;
        }

        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        updateActiveGestureTilt(curMidY);
      }
    };

    const handleWindowPointerEnd = (event: PointerEvent) => {
      const vDrag = verticalDragRef.current;
      if (
        vDrag &&
        vDrag.source === "pointer" &&
        (vDrag.pointerId === undefined || vDrag.pointerId === event.pointerId)
      ) {
        if (vDrag.status === "committed" || vDrag.kind.startsWith("shift-") || vDrag.kind.startsWith("grip-")) {
          event.stopPropagation();
        }
        const wasCommitted = vDrag.status === "committed";
        verticalDragRef.current = null;
        if (vDrag.kind === "grip-pointer") {
          setIsDraggingGrip(false);
        }
        if (wasCommitted) {
          finishHostGesture(event.type === "pointercancel");
        }
        syncWindowGestureListeners();
        return;
      }

      if (event.pointerType === "touch") {
        touchPointersRef.current.delete(event.pointerId);
        const tracker = twoFingerPointerRef.current;
        if (tracker && (event.pointerId === tracker.idA || event.pointerId === tracker.idB)) {
          const wasCommitted = tracker.status === "committed";
          twoFingerPointerRef.current = null;
          if (wasCommitted) {
            event.stopPropagation();
            finishHostGesture(event.type === "pointercancel");
          }
        }
        syncWindowGestureListeners();
      }
    };

    const handleWindowMouseMove = (event: MouseEvent) => {
      const vDrag = verticalDragRef.current;
      if (!vDrag) return;
      if (vDrag.source === "pointer") {
        // Suppress parallel compatibility mousemove while pointer shift/grip drag owns the gesture.
        if (vDrag.status === "committed" || vDrag.kind === "shift-pointer") {
          event.stopPropagation();
        }
        return;
      }
      if (vDrag.source !== "mouse") return;
      advanceVerticalDrag(vDrag, event.clientX, event.clientY, event);
    };

    const handleWindowMouseUp = (event: MouseEvent) => {
      const vDrag = verticalDragRef.current;
      if (!vDrag) return;
      if (vDrag.source === "pointer") {
        if (vDrag.status === "committed" || vDrag.kind === "shift-pointer") {
          event.stopPropagation();
        }
        return;
      }
      if (vDrag.source !== "mouse") return;

      event.stopPropagation();
      const wasCommitted = vDrag.status === "committed";
      verticalDragRef.current = null;
      if (vDrag.kind === "grip-mouse") {
        setIsDraggingGrip(false);
      }
      if (wasCommitted) {
        finishHostGesture(false);
      }
      syncWindowGestureListeners();
    };

    // --- 3. Desktop Shift+wheel up (capture phase before ContinuousZoomControl) ---
    const handleWheelCapture = (event: WheelEvent) => {
      if (disabledRef.current) return;
      if (!event.shiftKey) resumeFlatMap(event);
      const currentPhase = phaseRef.current;
      if (currentPhase === "active") {
        if (hostGestureRef.current) {
          if (event.cancelable) event.preventDefault();
          event.stopPropagation();
        }
        return;
      }

      if (currentPhase === "loading") {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        if (!event.shiftKey) return;
        const deltaTilt = wheelEventToTiltDelta(
          event.deltaY,
          event.deltaX,
          event.deltaMode,
        );
        if (deltaTilt === 0) return;
        const nextTilt = applyTiltValue(tiltRef.current + deltaTilt);
        if (isFlatTilt(nextTilt)) {
          if (isStartedRef.current && mapElementRef.current) {
            requestGracefulExit();
          } else {
            exitIntentionalTo2d();
          }
        }
        return;
      }

      if (currentPhase !== "idle") return;
      if (!event.shiftKey) return;
      if (!canStartFromMap(event.target)) return;

      if (event.cancelable) event.preventDefault();
      event.stopPropagation();

      const deltaTilt = wheelEventToTiltDelta(
        event.deltaY,
        event.deltaX,
        event.deltaMode,
      );
      if (deltaTilt <= 0) return;

      const initialTilt = Math.max(WHEEL_MIN_ENTRY_TILT, deltaTilt);
      beginTiltEntry(initialTilt, null);
    };

    // --- 4. Accessible keyboard shortcut (Shift+ArrowUp to enter / step up, Shift+ArrowDown while loading) ---
    const handleWindowKeyDownCapture = (event: KeyboardEvent) => {
      const rawTarget = event.target;
      const target =
        rawTarget && typeof (rawTarget as Node).nodeType === "number"
          ? (rawTarget as HTMLElement)
          : null;
      // Tilt grip handles its own focused keyboard slider events directly.
      if (target && gripRef.current && gripRef.current.contains(target)) {
        return;
      }

      const direction = shouldHandleCampusTiltShortcut({
        key: event.key,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        targetTagName: target?.tagName ?? null,
        targetIsContentEditable: Boolean(target?.isContentEditable),
        hasOpenModal: hasOpenAppModalRef.current || hasDomOpenModal(doc),
        disabled: disabledRef.current,
        phase: phaseRef.current,
      });
      if (!direction) return;

      event.preventDefault();
      event.stopPropagation();

      if (direction === "north" || direction === "left" || direction === "right") {
        rotateFlat(direction === "north" ? 0 : flatBearing(map) + (direction === "left" ? -1 : 1) * Math.PI / 12);
        return;
      }
      if (phaseRef.current === "idle" && direction === "up") {
        beginTiltEntry(KEYBOARD_ENTRY_TILT, null);
        return;
      }

      if (phaseRef.current === "loading") {
        const delta = direction === "up" ? KEYBOARD_TILT_STEP : -KEYBOARD_TILT_STEP;
        const nextTilt = applyTiltValue(tiltRef.current + delta);
        if (direction === "down" && isFlatTilt(nextTilt)) {
          if (isStartedRef.current && mapElementRef.current) {
            requestGracefulExit();
          } else {
            exitIntentionalTo2d();
          }
        }
      }
    };

    const handleWindowBlur = () => {
      if (hostGestureRef.current) {
        finishHostGesture(true);
      }
      twoFingerTouchRef.current = null;
      twoFingerPointerRef.current = null;
      verticalDragRef.current = null;
      touchPointersRef.current.clear();
      usingTouchEventsRef.current = false;
      setIsDraggingGrip(false);
      syncWindowGestureListeners();
    };

    const preventOrbitMenu = (event: MouseEvent) => {
      if (!disabledRef.current && !isExcludedGestureTarget(event.target)) event.preventDefault();
    };
    syncWindowGestureListenersRef.current = syncWindowGestureListeners;
    container.addEventListener("contextmenu", preventOrbitMenu, true);
    container.addEventListener("touchstart", handleTouchStart, {
      capture: true,
      passive: true,
    });
    container.addEventListener("pointerdown", handlePointerDown, { capture: true });
    container.addEventListener("mousedown", handleMouseDown, { capture: true });
    container.addEventListener("wheel", handleWheelCapture, {
      capture: true,
      passive: false,
    });
    win.addEventListener("keydown", handleWindowKeyDownCapture, { capture: true });
    syncWindowGestureListeners();

    return () => {
      if (syncWindowGestureListenersRef.current === syncWindowGestureListeners) {
        syncWindowGestureListenersRef.current = null;
      }
      container.removeEventListener("contextmenu", preventOrbitMenu, true);
      container.removeEventListener("touchstart", handleTouchStart, { capture: true });
      container.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      container.removeEventListener("mousedown", handleMouseDown, { capture: true });
      container.removeEventListener("wheel", handleWheelCapture, { capture: true });

      if (touchMoveAttached) {
        win.removeEventListener("touchmove", handleWindowTouchMove, { capture: true });
      }
      if (touchEndAttached) {
        win.removeEventListener("touchend", handleWindowTouchEnd, { capture: true });
        win.removeEventListener("touchcancel", handleWindowTouchEnd, { capture: true });
      }
      if (pointerMoveAttached) {
        win.removeEventListener("pointermove", handleWindowPointerMove, { capture: true });
      }
      if (pointerEndAttached) {
        win.removeEventListener("pointerup", handleWindowPointerEnd, { capture: true });
        win.removeEventListener("pointercancel", handleWindowPointerEnd, { capture: true });
      }
      if (mouseAttached) {
        win.removeEventListener("mousemove", handleWindowMouseMove, { capture: true });
        win.removeEventListener("mouseup", handleWindowMouseUp, { capture: true });
      }
      win.removeEventListener("keydown", handleWindowKeyDownCapture, { capture: true });
      if (blurAttached) {
        win.removeEventListener("blur", handleWindowBlur);
      }
    };
  }, [
    applyTiltValue,
    beginTiltEntry,
    cameraPersistence,
    exitIntentionalTo2d,
    finishHostGesture,
    map,
    requestGracefulExit,
    updateActiveGestureTilt,
  ]);

  // Stop Leaflet & ContinuousZoomControl from receiving pointer/wheel events from the 3D overlay,
  // while letting keyboard events (WASD / Arrows / Q / E / Shift / keyup) propagate to window
  // so `<visca-map>` walk mode and keyboard map navigation work unobstructed.
  useLayoutEffect(() => {
    if (phase !== "active") return;
    const overlay = overlayRef.current;
    if (!overlay) return;

    const stopBubble = (event: Event) => {
      event.stopPropagation();
    };
    const handleOverlayKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const canExit = shouldHandleCampus3dEscape({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        targetTagName: target?.tagName ?? null,
        targetIsContentEditable: Boolean(target?.isContentEditable),
        hasOpenModal:
          hasOpenAppModalRef.current || hasDomOpenModal(overlay.ownerDocument),
      });
      if (canExit) {
        event.preventDefault();
        event.stopPropagation();
        requestGracefulExit();
      }
    };

    for (const eventName of OVERLAY_BLOCKED_EVENTS) {
      if (PASSIVE_OVERLAY_BLOCKED_EVENTS.has(eventName)) {
        overlay.addEventListener(eventName, stopBubble, { passive: true });
      } else {
        overlay.addEventListener(eventName, stopBubble);
      }
    }
    overlay.addEventListener("keydown", handleOverlayKeyDown);

    return () => {
      for (const eventName of OVERLAY_BLOCKED_EVENTS) {
        overlay.removeEventListener(eventName, stopBubble);
      }
      overlay.removeEventListener("keydown", handleOverlayKeyDown);
    };
  }, [phase, requestGracefulExit]);

  // Window-level Escape fallback (e.g. during loading or when focus is on document.body).
  useEffect(() => {
    if (phase !== "loading" && phase !== "active") return;

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const canExit = shouldHandleCampus3dEscape({
        key: event.key,
        defaultPrevented: event.defaultPrevented,
        isComposing: event.isComposing,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        targetTagName: target?.tagName ?? null,
        targetIsContentEditable: Boolean(target?.isContentEditable),
        hasOpenModal: hasOpenAppModalRef.current || hasDomOpenModal(document),
      });
      if (!canExit) return;

      event.preventDefault();
      requestGracefulExit();
    };

    window.addEventListener("keydown", handleWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
    };
  }, [phase, requestGracefulExit]);

  // Primary `<visca-map>` lifecycle: runs once per gesture-initiated 3D session.
  const isMounted = phase !== "idle";
  useEffect(() => {
    if (!isMounted || sessionId === 0) return;

    const controller = new AbortController();
    const { signal } = controller;
    const pointerIds = hostPointerIdsRef.current;
    let element: ViscaMapElement | undefined;

    const fail = () => {
      if (signal.aborted) return;
      restoreOnVisibleRef.current = false;
      cameraPersistence.cancel();
      teardownImmediate();
      toast.error("3D campus map is unavailable. Continuing in 2D.", {
        id: "campus-3d-error",
        closeButton: true,
      });
    };

    loadViscaBundle("visca-map")
      .then(() => {
        if (signal.aborted) return;
        const host = hostRef.current;
        if (!host) {
          fail();
          return;
        }

        const snapshotted = entryViewRef.current;
        const startView =
          snapshotted ?? {
            ...resolve3dStartView(
              { lat: map.getCenter().lat, lng: map.getCenter().lng },
              map.getZoom(),
            ),
            bearing: 0,
          };
        const campusFacilities = toViscaMapFacilities(facilitiesRef.current);
        const currentSelected = selectedFacilityRef.current;
        const initialSelectedId =
          currentSelected &&
          campusFacilities.some((facility) => facility.id === currentSelected.id)
            ? currentSelected.id
            : null;
        lastFocusedFacilityIdRef.current = initialSelectedId;

        element = document.createElement("visca-map") as ViscaMapElementWithFollow;
        element.className = "block h-full w-full";
        element.tabIndex = -1;
        mapElementRef.current = element;

        element.addEventListener(
          "visca-map-ready",
          () => {
            if (
              signal.aborted ||
              phaseRef.current === "idle" ||
              phaseRef.current === "exiting"
            ) {
              return;
            }
            isReadyRef.current = true;
            setIsReady(true);
            disableLeafletInteractions(true);
            onVisibilityChangeRef.current?.(true);
            phaseRef.current = "active";
            setPhase("active");
            syncDomOpacity(true, "active", READY_FADE_MS);

            if (
              latest3dCameraRef.current &&
              !followEnabledRef.current &&
              !gpsMovedCameraRef.current
            ) {
              (cameraPersistence.scheduleSanitized ?? cameraPersistence.schedule)(
                latest3dCameraRef.current,
              );
            }

            if (startView.clampedToCampus) {
              toast.info("Centered 3D view on VSU campus.", {
                id: "campus-3d-clamped",
              });
            }

            const activeGesture = hostGestureRef.current;
            const holdingGrip =
              activeGesture?.kind === "grip-pointer" ||
              activeGesture?.kind === "grip-mouse" ||
              activeGesture?.kind === "grip-touch";
            if (!holdingGrip) {
              focusViscaElementIfAppropriate(element ?? null);
            }
            scheduleTiltSettle(0);
          },
          { signal },
        );

        element.addEventListener(
          "visca-map-camera",
          (event) => {
            if (
              signal.aborted ||
              followEnabledRef.current ||
              phaseRef.current === "exiting" ||
              phaseRef.current === "idle"
            ) {
              return;
            }
            const detail = (event as CustomEvent<ViscaMapCameraDetail>).detail;
            const sanitized = sanitizeCampusCamera(detail);
            if (!sanitized) return;

            gpsMovedCameraRef.current = false;
            latest3dCameraRef.current = sanitized;
            syncDomOpacity(isReadyRef.current, phaseRef.current);
            if (entryViewRef.current) entryViewRef.current.bearing = sanitized.bearing;
            if (isReadyRef.current) {
              (cameraPersistence.scheduleSanitized ?? cameraPersistence.schedule)(sanitized);
              // Leaflet shows through the crossfade band, so it mirrors every
              // pan, zoom and turn there instead of lagging as a ghost map.
              if (resolveTiltSettleTarget(tiltRef.current) !== null) {
                syncLeafletToCamera(sanitized);
              }
            }
          },
          { signal },
        );

        element.addEventListener(
          "visca-map-tilt",
          (event) => {
            if (signal.aborted) return;
            const detail = (event as CustomEvent<ViscaMapTiltDetail>).detail;
            if (typeof detail?.tilt !== "number" || !Number.isFinite(detail.tilt)) {
              return;
            }
            const nextTilt = clampTilt(detail.tilt);
            if (tiltRef.current === nextTilt) return;
            tiltRef.current = nextTilt;
            syncGripDom(nextTilt);
            syncDomOpacity(isReadyRef.current, phaseRef.current);
            if (!settleWritingRef.current) scheduleTiltSettle(TILT_SETTLE_IDLE_MS);
          },
          { signal },
        );

        element.addEventListener("visca-map-error", fail, { signal });

        element.addEventListener(
          "visca-map-follow",
          (event) => {
            if (signal.aborted) return;
            const detail = (event as CustomEvent<{ enabled?: unknown; reason?: unknown }>).detail;
            const reason = typeof detail?.reason === "string" ? detail.reason : undefined;
            handleFollowToggle(Boolean(detail?.enabled), reason);
          },
          { signal },
        );

        element.addEventListener(
          "visca-map-select",
          (event) => {
            if (signal.aborted) return;
            const detail = (event as CustomEvent<{ id?: unknown }>).detail;
            const facility = resolveRealFacilityById(detail?.id, facilitiesRef.current);
            if (!facility) return;
            suppressNextFocusIdRef.current = facility.id;
            lastFocusedFacilityIdRef.current = facility.id;
            onSelectFacilityRef.current(facility.id);
          },
          { signal },
        );

        element.addEventListener(
          "visca-map-align",
          (event) => {
            if (signal.aborted) return;
            syncLeafletToCamera((event as CustomEvent<ViscaMapViewDetail>).detail);
          },
          { signal },
        );

        element.addEventListener(
          "visca-map-exit",
          (event) => {
            if (signal.aborted) return;
            const detail = (event as CustomEvent<ViscaMapViewDetail>).detail;
            const wasGpsDriven = followEnabledRef.current || gpsMovedCameraRef.current;
            restoreOnVisibleRef.current = false;
            cancelTiltSettle();
            syncLeafletToCamera(detail);
            saveCurrentFlat2dCamera(detail, wasGpsDriven);
            gpsDisplaySuppressedRef.current = false;
            stopGpsFollow({ notifyElement: true, clearMarker: true });
            restoreLeafletInteractions();
            onVisibilityChangeRef.current?.(false);

            if (reducedMotionRef.current || isFlatTilt(tiltRef.current)) {
              teardownImmediate();
              return;
            }

            phaseRef.current = "exiting";
            setPhase("exiting");
            syncDomOpacity(false, "exiting", EXIT_FADE_MS);
            clearExitTimer();
            exitTimerRef.current = window.setTimeout(() => {
              exitTimerRef.current = null;
              if (!signal.aborted) {
                teardownImmediate();
              }
            }, EXIT_FADE_MS);
          },
          { signal },
        );

        // Pointers held on the 3D view mean the user is still steering it;
        // settle only once the last one lifts.
        pointerIds.clear();
        host.addEventListener(
          "pointerdown",
          (event) => {
            pointerIds.add(event.pointerId);
            cancelTiltSettle();
          },
          { capture: true, signal },
        );
        const releasePointer = (event: PointerEvent) => {
          if (pointerIds.delete(event.pointerId) && pointerIds.size === 0) {
            scheduleTiltSettle(0);
          }
        };
        window.addEventListener("pointerup", releasePointer, { capture: true, signal });
        window.addEventListener("pointercancel", releasePointer, { capture: true, signal });
        window.addEventListener(
          "blur",
          () => {
            if (pointerIds.size === 0) return;
            pointerIds.clear();
            scheduleTiltSettle(0);
          },
          { signal },
        );

        // Contract: append host FIRST, then call element.start({...existing, initialTilt, initialBearing})
        host.append(element);

        if (typeof element.start !== "function") {
          fail();
          return;
        }

        try {
          lastSyncedFacilitiesRef.current = facilitiesRef.current;
          lastSyncedSelectedIdRef.current = initialSelectedId;
          lastViscaFacilitiesRef.current = campusFacilities;
          isStartedRef.current = true;
          element.start({
            lat: startView.lat,
            lng: startView.lng,
            mpp: startView.mpp,
            facilities: campusFacilities,
            selectedId: initialSelectedId,
            reducedMotion: reducedMotionRef.current,
            initialTilt: clampTilt(tiltRef.current),
            initialBearing: normalizeCampusBearing(startView.bearing),
          });
        } catch {
          isStartedRef.current = false;
          fail();
        }
      })
      .catch(fail);

    return () => {
      controller.abort();
      clearExitTimer();
      cancelTiltSettle();
      pointerIds.clear();
      gpsDisplaySuppressedRef.current = false;
      stopGpsFollow({ notifyElement: false, clearMarker: true });
      restoreLeafletInteractions();
      lastSyncedFacilitiesRef.current = null;
      lastSyncedSelectedIdRef.current = null;
      lastViscaFacilitiesRef.current = null;
      isStartedRef.current = false;
      isReadyRef.current = false;
      if (element) {
        element.remove();
      }
      if (mapElementRef.current === element) {
        mapElementRef.current = null;
      }
      onVisibilityChangeRef.current?.(false);
    };
  }, [
    cameraPersistence,
    cancelTiltSettle,
    clearExitTimer,
    disableLeafletInteractions,
    focusViscaElementIfAppropriate,
    handleFollowToggle,
    isMounted,
    map,
    restoreLeafletInteractions,
    saveCurrentFlat2dCamera,
    scheduleTiltSettle,
    sessionId,
    stopGpsFollow,
    syncDomOpacity,
    syncGripDom,
    syncLeafletToCamera,
    teardownImmediate,
  ]);

  // Subtle draggable tilt grip handlers (one-finger up + desktop drag up + keyboard slider).
  const handleGripPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (event.button !== 0 && event.pointerType !== "touch") return;
      if (disabledRef.current) return;
      if (hasOpenAppModalRef.current || hasDomOpenModal(document)) return;
      if (event.pointerType === "touch" && usingTouchEventsRef.current) return;

      event.preventDefault();
      if (typeof event.currentTarget.setPointerCapture === "function") {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Ignore synthetic events in tests without active pointers.
        }
      }

      setIsDraggingGrip(true);
      verticalDragRef.current = {
        source: "pointer",
        kind: "grip-pointer",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        baseTilt: phaseRef.current === "idle" ? 0 : tiltRef.current,
        minUpPx: GRIP_DRAG_COMMIT_DY_PX,
        status: phaseRef.current === "idle" ? "undecided" : "committed",
      };
      if (phaseRef.current !== "idle") {
        hostGestureRef.current = {
          kind: "grip-pointer",
          startY: event.clientY,
          baseTilt: tiltRef.current,
        };
      }
      syncWindowGestureListenersRef.current?.();
    },
    [],
  );

  const handleGripMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
      event.preventDefault();
      if (event.button !== 0 || disabledRef.current) return;
      if (hasOpenAppModalRef.current || hasDomOpenModal(document)) return;
      if (verticalDragRef.current?.source === "pointer") return;

      setIsDraggingGrip(true);
      verticalDragRef.current = {
        source: "mouse",
        kind: "grip-mouse",
        startX: event.clientX,
        startY: event.clientY,
        baseTilt: phaseRef.current === "idle" ? 0 : tiltRef.current,
        minUpPx: GRIP_DRAG_COMMIT_DY_PX,
        status: phaseRef.current === "idle" ? "undecided" : "committed",
      };
      if (phaseRef.current !== "idle") {
        hostGestureRef.current = {
          kind: "grip-mouse",
          startY: event.clientY,
          baseTilt: tiltRef.current,
        };
      }
      syncWindowGestureListenersRef.current?.();
    },
    [],
  );

  const handleGripTouchStart = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (disabledRef.current || event.touches.length !== 1) return;
      if (hasOpenAppModalRef.current || hasDomOpenModal(document)) return;

      usingTouchEventsRef.current = true;
      const touch = getTouchAt(event.touches, 0);
      if (!touch) return;

      setIsDraggingGrip(true);
      verticalDragRef.current = {
        source: "touch",
        kind: "grip-touch",
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        baseTilt: phaseRef.current === "idle" ? 0 : tiltRef.current,
        minUpPx: GRIP_DRAG_COMMIT_DY_PX,
        status: phaseRef.current === "idle" ? "undecided" : "committed",
      };
      if (phaseRef.current !== "idle") {
        hostGestureRef.current = {
          kind: "grip-touch",
          startY: touch.clientY,
          baseTilt: tiltRef.current,
        };
      }
      syncWindowGestureListenersRef.current?.();
    },
    [],
  );

  const handleGripKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (disabledRef.current) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (hasOpenAppModalRef.current || hasDomOpenModal(document)) return;

      const action = resolveTiltGripKeyAction(event.key, tiltRef.current);
      if (!action.handled) return;

      event.preventDefault();
      event.stopPropagation();

      if (action.shouldExit) {
        if (phaseRef.current !== "idle") {
          applyTiltValue(MIN_TILT_RADIANS);
          if (isStartedRef.current && mapElementRef.current) {
            requestGracefulExit();
          } else {
            exitIntentionalTo2d();
          }
        }
        return;
      }

      if (phaseRef.current === "idle") {
        beginTiltEntry(action.nextTilt, null);
      } else {
        applyTiltValue(action.nextTilt);
        scheduleTiltSettle(TILT_SETTLE_IDLE_MS);
      }
    },
    [applyTiltValue, beginTiltEntry, exitIntentionalTo2d, requestGracefulExit, scheduleTiltSettle],
  );

  const handleCancelLoad = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      event.preventDefault();
      exitIntentionalTo2d();
    },
    [exitIntentionalTo2d],
  );

  const isOverlayVisible = phase === "active" && isReady;
  const showTiltGrip =
    !disabled && (phase === "idle" || phase === "loading" || isDraggingGrip);
  const container = map.getContainer();

  useLayoutEffect(() => {
    if (isMounted) {
      syncDomOpacity(isReady, phase);
    }
    if (showTiltGrip) {
      syncGripDom(tiltRef.current);
    }
  }, [isMounted, isReady, phase, showTiltGrip, syncDomOpacity, syncGripDom]);

  return (
    <>
      <style>{CAMPUS_3D_ACTIVE_STYLE}</style>
      <Campus3dNotice visible={isOverlayVisible && !isHostDragging && !hasOpenAppModal} />
      {!disabled && !isOverlayVisible && createPortal(
        <button type="button" data-map-control="campus-north" title="Reset map to north"
          aria-label="Reset map to north" className="absolute left-3 z-[1000] grid size-11 place-items-center rounded-full bg-background text-foreground shadow-md"
          onClick={() => { bearingControl.current?.set(0); saveCurrentFlat2dCamera(); }}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: "calc(-1 * var(--campus-bearing, 0rad))" }}>
            <path d="M12 1 7 13l5-2 5 2Z" fill="#ed544b" />
            <path d="M12 23 7 13l5-2 5 2Z" fill="currentColor" />
          </svg>
        </button>, container)}

      {showTiltGrip && (
        <div
          ref={gripRef}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Tilt map view"
          aria-valuemin={0}
          aria-valuemax={MAX_TILT_DEGREES}
          aria-valuenow={0}
          aria-valuetext="Flat 2D map"
          aria-keyshortcuts="Shift+ArrowUp"
          title="Drag up to tilt map (Shift+Up)"
          data-map-control="campus-tilt-grip"
          data-tilt-dragging={isDraggingGrip ? "true" : "false"}
          onPointerDown={handleGripPointerDown}
          onMouseDown={handleGripMouseDown}
          onTouchStart={handleGripTouchStart}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={handleGripKeyDown}
          className={cn(
            "sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-4 focus-visible:top-1/2 focus-visible:z-[1000] focus-visible:rounded-full focus-visible:bg-background focus-visible:p-2 focus-visible:ring-2 focus-visible:ring-primary",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "relative flex h-16 w-4 flex-col items-center justify-between rounded-full border border-black/10 bg-background/80 py-1.5 shadow-md backdrop-blur-md transition-colors duration-150 dark:border-white/15 dark:bg-background/75",
              "group-hover:border-primary/40 group-hover:bg-background/95",
              (isDraggingGrip || phase === "loading") &&
                "border-primary/60 bg-background/95 ring-2 ring-primary/30",
            )}
          >
            <ChevronUp className="h-2.5 w-2.5 shrink-0 text-muted-foreground/75 transition-colors group-hover:text-primary" />
            <span className="h-7 w-0.5 rounded-full bg-muted-foreground/25" />
            <span
              ref={gripThumbRef}
              className="absolute bottom-2 h-2.5 w-2.5 rounded-full bg-primary/80 shadow-xs ring-1 ring-background transition-transform duration-75 motion-reduce:transition-none"
            />
          </span>
        </div>
      )}

      {isMounted &&
        createPortal(
          <div
            ref={overlayRef}
            data-map-control="campus-3d-overlay"
            data-campus-3d-phase={phase}
            aria-label="3D campus map"
            className={cn(
              "absolute inset-0 z-[1050] h-full w-full overflow-hidden",
              isOverlayVisible ? "pointer-events-auto" : "pointer-events-none",
            )}
          >
            <div
              ref={hostRef}
              className={cn(
                "relative h-full w-full transition-opacity duration-0 ease-out motion-reduce:transition-none",
                isOverlayVisible ? "pointer-events-auto" : "pointer-events-none",
              )}
            />

            {phase === "loading" && (
              <div
                className="pointer-events-none absolute inset-x-0 top-[calc(var(--map-top-anchor,46px)+4rem)] z-10 flex justify-center px-4 md:top-20"
                data-map-control="campus-3d-loading"
              >
                <div className="pointer-events-auto flex items-center gap-3 rounded-full border bg-background/95 px-4 py-2 text-xs font-medium text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur-sm">
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-primary" />
                  <span role="status">Loading 3D campus…</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 rounded-full px-2.5 text-xs"
                    onClick={handleCancelLoad}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>,
          container,
        )}
    </>
  );
}
