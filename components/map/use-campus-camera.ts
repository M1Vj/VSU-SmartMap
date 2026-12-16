"use client";

import type L from "leaflet";
import { useEffect, useState, type RefObject } from "react";
import {
  EMPTY_NAVIGATION_STATE,
  parseStoredNavigationState,
} from "@/hooks/use-navigation-persistence";
import { readLocalStorage } from "@/lib/storage/safe-local-storage";
import type { MapItem } from "@/lib/types/map";
import {
  zoomToMetersPerPixel,
  type LatLngPoint,
  type ViscaMapViewDetail,
} from "./campus-3d-utils";
import {
  readCampusCamera,
  sanitizeCampusCamera,
  saveCampusCamera,
  type CampusCamera,
  type CampusCameraStorage,
} from "./campus-camera";
import { isFlatTilt } from "./campus-tilt";

export const CAMPUS_CAMERA_SAVE_DEBOUNCE_MS = 250;
export const USER_2D_INPUT_WINDOW_MS = 160;
const NAVIGATION_STORAGE_KEY = "vsu-smartmap-navigation";

const EXPLICIT_DEEP_LINK_PARAMS = ["facility", "boardingHouse", "navigate"] as const;

const EXCLUDED_2D_USER_INPUT_SELECTOR = [
  "[data-map-control]",
  ".leaflet-control",
  ".leaflet-marker-icon",
  ".leaflet-popup",
  ".leaflet-tooltip",
  ".leaflet-interactive",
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

const ZOOM_CONTROL_SELECTOR = ".leaflet-control-zoom-in, .leaflet-control-zoom-out";

const LEAFLET_KEYBOARD_NAV_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "+",
  "-",
  "=",
  "_",
]);

export interface CampusCameraPersistence {
  schedule: (camera: unknown) => boolean;
  scheduleSanitized?: (camera: CampusCamera) => boolean;
  saveNow: (camera: unknown) => boolean;
  flush: () => boolean;
  cancel: () => void;
  read: () => CampusCamera | null;
  getLastPersisted: () => CampusCamera | null;
  hasPending: () => boolean;
}

export interface CampusCameraPersistenceOptions {
  debounceMs?: number;
  storage?: CampusCameraStorage | null;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
}

/**
 * Returns true when a persisted camera represents an oblique 3D view that
 * should automatically re-enter `<visca-map>` on restore.
 */
export function shouldRestore3dCamera(
  camera: CampusCamera | null,
): camera is CampusCamera {
  return Boolean(camera && !isFlatTilt(camera.tilt));
}

/**
 * Returns true when URL search params explicitly target a facility, boarding
 * house, or route so saved camera restore never overrides deep links.
 */
export function hasExplicitMapDeepLink(search: string | null | undefined): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  for (const key of EXPLICIT_DEEP_LINK_PARAMS) {
    const value = params.get(key);
    if (value !== null && value.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true when a valid, non-expired navigation route is persisted in
 * localStorage so saved camera restore never fights route hydration.
 */
export function hasStoredNavigationRoute(
  storage?: CampusCameraStorage | null,
  now = Date.now(),
): boolean {
  const raw = readLocalStorage(NAVIGATION_STORAGE_KEY, storage);
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parseStoredNavigationState(parsed, now) !== EMPTY_NAVIGATION_STATE;
  } catch {
    return false;
  }
}

export type InitialCameraRestoreDecision = "restore" | "wait" | "skip";

/**
 * Decides whether initial mount should restore the persisted camera, wait for
 * initial facility loading to settle, or permanently skip because an explicit
 * deep link, active selection, route, or user move already owns the viewport.
 */
export function resolveInitialRestoreDecision(input: {
  disabled: boolean;
  facilitiesCount: number;
  selectedFacility: MapItem | null;
  search?: string | null;
  hasStoredRoute?: boolean;
  hasUserMovedMap?: boolean;
}): InitialCameraRestoreDecision {
  if (
    input.selectedFacility !== null ||
    input.hasUserMovedMap ||
    hasExplicitMapDeepLink(input.search) ||
    input.hasStoredRoute
  ) {
    return "skip";
  }

  if (input.disabled) {
    return input.facilitiesCount === 0 ? "wait" : "skip";
  }

  return "restore";
}

/**
 * Builds a sanitized flat 2D camera (`bearing: 0, tilt: 0`) from a `<visca-map>`
 * view detail or a Leaflet center/zoom fallback.
 */
export function buildFlatCameraFromView(
  detail?: Partial<ViscaMapViewDetail> | null,
  fallbackCenter?: Partial<LatLngPoint> | null,
  fallbackZoom?: number,
): CampusCamera | null {
  if (
    detail &&
    typeof detail.lat === "number" &&
    typeof detail.lng === "number" &&
    typeof detail.mpp === "number" &&
    Number.isFinite(detail.mpp) &&
    detail.mpp > 0
  ) {
    const fromDetail = sanitizeCampusCamera({
      lat: detail.lat,
      lng: detail.lng,
      mpp: detail.mpp,
      bearing: 0,
      tilt: 0,
    });
    if (fromDetail) return fromDetail;
  }

  if (
    fallbackCenter &&
    typeof fallbackCenter.lat === "number" &&
    typeof fallbackCenter.lng === "number" &&
    typeof fallbackZoom === "number" &&
    Number.isFinite(fallbackZoom)
  ) {
    return sanitizeCampusCamera({
      lat: fallbackCenter.lat,
      lng: fallbackCenter.lng,
      mpp: zoomToMetersPerPixel(fallbackCenter.lat, fallbackZoom),
      bearing: 0,
      tilt: 0,
    });
  }

  return null;
}

function areCampusCamerasEqual(
  a: CampusCamera | null,
  b: CampusCamera | null,
): boolean {
  return Boolean(
    a &&
      b &&
      a.lat === b.lat &&
      a.lng === b.lng &&
      a.mpp === b.mpp &&
      a.bearing === b.bearing &&
      a.tilt === b.tilt,
  );
}

/**
 * Debounced camera persistence controller with synchronous flush/saveNow/cancel.
 */
export function createCampusCameraPersistence(
  options: CampusCameraPersistenceOptions = {},
): CampusCameraPersistence {
  const debounceMs = options.debounceMs ?? CAMPUS_CAMERA_SAVE_DEBOUNCE_MS;
  const storage = options.storage;
  const setTimer =
    options.setTimer ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms));
  const clearTimer =
    options.clearTimer ?? ((handle: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(handle));

  let pendingCamera: CampusCamera | null = null;
  let timerHandle: ReturnType<typeof setTimeout> | null = null;
  let lastPersisted: CampusCamera | null = null;

  const clearPendingTimer = () => {
    if (timerHandle !== null) {
      clearTimer(timerHandle);
      timerHandle = null;
    }
  };

  const flush = (): boolean => {
    clearPendingTimer();
    if (!pendingCamera) return false;
    const toSave = pendingCamera;
    pendingCamera = null;
    const saved = saveCampusCamera(toSave, storage);
    if (saved) {
      lastPersisted = toSave;
    }
    return saved;
  };

  const handleTimer = () => {
    timerHandle = null;
    flush();
  };

  const scheduleSanitized = (sanitized: CampusCamera): boolean => {
    if (timerHandle !== null && areCampusCamerasEqual(pendingCamera, sanitized)) {
      return true;
    }
    pendingCamera = sanitized;
    clearPendingTimer();
    timerHandle = setTimer(handleTimer, debounceMs);
    return true;
  };

  const schedule = (camera: unknown): boolean => {
    const sanitized = sanitizeCampusCamera(camera);
    if (!sanitized) return false;
    return scheduleSanitized(sanitized);
  };

  const saveNow = (camera: unknown): boolean => {
    clearPendingTimer();
    pendingCamera = null;
    const sanitized = sanitizeCampusCamera(camera);
    if (!sanitized) return false;
    const saved = saveCampusCamera(sanitized, storage);
    if (saved) {
      lastPersisted = sanitized;
    }
    return saved;
  };

  const cancel = (): void => {
    clearPendingTimer();
    pendingCamera = null;
  };

  const read = (): CampusCamera | null => {
    const stored = readCampusCamera(storage);
    if (stored) {
      lastPersisted = stored;
    }
    return stored;
  };

  return {
    schedule,
    scheduleSanitized,
    saveNow,
    flush,
    cancel,
    read,
    getLastPersisted: () => lastPersisted,
    hasPending: () => pendingCamera !== null,
  };
}

/**
 * Creates a stable debounced campus camera persistence controller that flushes
 * synchronously on unmount.
 */
export function useCampusCameraPersistence(
  debounceMs = CAMPUS_CAMERA_SAVE_DEBOUNCE_MS,
): CampusCameraPersistence {
  const [persistence] = useState(() => createCampusCameraPersistence({ debounceMs }));

  useEffect(() => {
    return () => {
      persistence.flush();
    };
  }, [persistence]);

  return persistence;
}

function isExcluded2dUserInputTarget(
  target: EventTarget | null,
  container?: EventTarget | null,
): boolean {
  if (!target || target === container || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(EXCLUDED_2D_USER_INPUT_SELECTOR));
}

function isZoomControlTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") {
    return false;
  }
  return Boolean((target as Element).closest(ZOOM_CONTROL_SELECTOR));
}

/**
 * Tracks genuine 2D user moves on Leaflet (drag, wheel/continuous zoom, pinch,
 * double-click zoom, zoom +/- buttons, keyboard map pan/zoom) and saves them as
 * flat (`tilt: 0, bearing: 0`) cameras while ignoring programmatic auto-centering
 * (`flyTo`, `fitBounds`, `setView`, marker selection, GPS locate, route fit).
 */
export function useCampus2dCameraTracking(options: {
  map: L.Map;
  persistence: CampusCameraPersistence;
  phaseRef: RefObject<"idle" | "loading" | "active" | "exiting">;
  disabledRef: RefObject<boolean>;
  isProgrammaticMoveRef: RefObject<boolean>;
  onUser2dMove: () => void;
}) {
  const {
    map,
    persistence,
    phaseRef,
    disabledRef,
    isProgrammaticMoveRef,
    onUser2dMove,
  } = options;

  useEffect(() => {
    const container = map.getContainer();
    let userMoveInProgress = false;
    let lastUserInputAt = 0;

    const isEligible2d = () =>
      phaseRef.current === "idle" &&
      !disabledRef.current &&
      !isProgrammaticMoveRef.current;

    const markUserInput = () => {
      lastUserInputAt = Date.now();
    };

    const handleWheelCapture = (event: WheelEvent) => {
      if (!isEligible2d() || event.shiftKey) return;
      if (!map.scrollWheelZoom?.enabled?.()) return;
      if (isExcluded2dUserInputTarget(event.target, container)) return;
      markUserInput();
    };

    const handleDblClickCapture = (event: MouseEvent) => {
      if (!isEligible2d()) return;
      if (isExcluded2dUserInputTarget(event.target, container)) return;
      markUserInput();
    };

    const handleTouchStartCapture = (event: TouchEvent) => {
      if (!isEligible2d() || event.touches.length < 2) return;
      if (isExcluded2dUserInputTarget(event.target, container)) return;
      markUserInput();
    };

    const handleTouchMoveCapture = (event: TouchEvent) => {
      if (!isEligible2d() || event.touches.length < 2) return;
      if (!userMoveInProgress && isExcluded2dUserInputTarget(event.target, container)) return;
      markUserInput();
    };

    const handleClickCapture = (event: MouseEvent) => {
      if (!isEligible2d()) return;
      if (isZoomControlTarget(event.target)) {
        markUserInput();
      }
    };

    const handleKeyDownCapture = (event: KeyboardEvent) => {
      if (!isEligible2d()) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.target === container && LEAFLET_KEYBOARD_NAV_KEYS.has(event.key)) {
        markUserInput();
        return;
      }
      if (
        isZoomControlTarget(event.target) &&
        (event.key === "Enter" || event.key === " ")
      ) {
        markUserInput();
      }
    };

    const handleDragStart = () => {
      if (!isEligible2d()) return;
      userMoveInProgress = true;
    };

    const handleMoveOrZoomStart = () => {
      if (!isEligible2d()) {
        userMoveInProgress = false;
        lastUserInputAt = 0;
        return;
      }
      if (
        !userMoveInProgress &&
        lastUserInputAt > 0 &&
        Date.now() - lastUserInputAt <= USER_2D_INPUT_WINDOW_MS
      ) {
        userMoveInProgress = true;
      }
      lastUserInputAt = 0;
    };

    const handleMove = (event: L.LeafletEvent) => {
      if (!isEligible2d()) return;
      const moveEvent = event as L.LeafletEvent & {
        continuousZoom?: unknown;
        pinch?: unknown;
      };
      if (moveEvent.continuousZoom === true || moveEvent.pinch === true) {
        userMoveInProgress = true;
      }
    };

    const handleMoveEnd = () => {
      const wasUserMove = userMoveInProgress;
      userMoveInProgress = false;
      if (!wasUserMove || !isEligible2d()) return;

      onUser2dMove();
      const center = map.getCenter();
      const flatCamera = buildFlatCameraFromView(
        null,
        { lat: center.lat, lng: center.lng },
        map.getZoom(),
      );
      if (flatCamera) {
        persistence.schedule({ ...flatCamera, bearing: Number(container.dataset.campusBearing) || 0 });
      }
    };

    container.addEventListener("wheel", handleWheelCapture, { capture: true, passive: true });
    container.addEventListener("dblclick", handleDblClickCapture, { capture: true });
    container.addEventListener("touchstart", handleTouchStartCapture, { capture: true, passive: true });
    container.addEventListener("touchmove", handleTouchMoveCapture, { capture: true, passive: true });
    container.addEventListener("click", handleClickCapture, { capture: true });
    container.addEventListener("keydown", handleKeyDownCapture, { capture: true });

    map.on("dragstart", handleDragStart);
    map.on("movestart", handleMoveOrZoomStart);
    map.on("zoomstart", handleMoveOrZoomStart);
    map.on("move", handleMove);
    map.on("moveend", handleMoveEnd);

    return () => {
      container.removeEventListener("wheel", handleWheelCapture, { capture: true });
      container.removeEventListener("dblclick", handleDblClickCapture, { capture: true });
      container.removeEventListener("touchstart", handleTouchStartCapture, { capture: true });
      container.removeEventListener("touchmove", handleTouchMoveCapture, { capture: true });
      container.removeEventListener("click", handleClickCapture, { capture: true });
      container.removeEventListener("keydown", handleKeyDownCapture, { capture: true });

      map.off("dragstart", handleDragStart);
      map.off("movestart", handleMoveOrZoomStart);
      map.off("zoomstart", handleMoveOrZoomStart);
      map.off("move", handleMove);
      map.off("moveend", handleMoveEnd);
    };
  }, [disabledRef, isProgrammaticMoveRef, map, onUser2dMove, persistence, phaseRef]);
}
