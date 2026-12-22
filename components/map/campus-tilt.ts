export const MIN_TILT_RADIANS = 0;
export const MAX_TILT_RADIANS = 1.08;

/**
 * Tilt angles at or below this threshold (~1.15°) are treated as flat 2D on
 * gesture release so the host cancels loading or exits the 3D element.
 */
export const FLAT_TILT_EPSILON = 0.02;

/**
 * Matches `<visca-map>`'s internal tilt sensitivity (`0.0055 rad/px`) so
 * entry and post-entry tilt drags track fingers 1:1 with zero speed jump.
 */
export const TILT_RADIANS_PER_PIXEL = 0.0055;

export const TWO_FINGER_COMMIT_DY_PX = 14;
export const SHIFT_DRAG_COMMIT_DY_PX = 10;
export const GRIP_DRAG_COMMIT_DY_PX = 8;

export const WHEEL_TILT_SENSITIVITY = 0.0022;
export const WHEEL_MIN_ENTRY_TILT = 0.22;
export const WHEEL_MAX_STEP_TILT = 0.36;

export const KEYBOARD_ENTRY_TILT = 0.36;
export const KEYBOARD_TILT_STEP = 0.18;
export const KEYBOARD_TILT_LARGE_STEP = 0.36;
export const MAX_TILT_DEGREES = 62;

export type TiltGestureDecision = "undecided" | "commit" | "reject";

export interface ScreenPoint {
  x: number;
  y: number;
}

export function clampTilt(radians: number): number {
  if (!Number.isFinite(radians)) return MIN_TILT_RADIANS;
  if (radians <= MIN_TILT_RADIANS) return MIN_TILT_RADIANS;
  if (radians >= MAX_TILT_RADIANS) return MAX_TILT_RADIANS;
  return radians;
}

export function isFlatTilt(radians: number): boolean {
  if (!Number.isFinite(radians)) return true;
  return clampTilt(radians) <= FLAT_TILT_EPSILON;
}

export function tiltToDegrees(radians: number): number {
  return Math.round((clampTilt(radians) / MAX_TILT_RADIANS) * MAX_TILT_DEGREES);
}

/**
 * Tilt band in which the 3D view crossfades over the aligned Leaflet map.
 * A paused tilt inside this band settles to its nearest endpoint.
 */
export const TILT_BLEND_RADIANS = 0.22;
export const TILT_SETTLE_SPLIT_RADIANS = TILT_BLEND_RADIANS / 2;

/**
 * Leaflet stays the only visible map until the renderer's first ready frame.
 * After that the 3D view fades in with tilt across `TILT_BLEND_RADIANS`.
 */
export function computeCampus3dOpacity(options: {
  ready: boolean;
  phase: "idle" | "loading" | "active" | "exiting";
  tilt: number;
}): number {
  if (!options.ready || options.phase !== "active") return 0;
  const u = clampTilt(options.tilt) / TILT_BLEND_RADIANS;
  if (u >= 1) return 1;
  return u * u * (3 - 2 * u);
}

/** Nearest stable tilt for a paused blend, or `null` when already stable. */
export function resolveTiltSettleTarget(radians: number): number | null {
  const tilt = clampTilt(radians);
  if (tilt >= TILT_BLEND_RADIANS) return null;
  return tilt < TILT_SETTLE_SPLIT_RADIANS ? MIN_TILT_RADIANS : TILT_BLEND_RADIANS;
}

function wrapAngleRad(rad: number): number {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Classifies a two-finger touch gesture into:
 * - `"commit"`: two parallel fingers swiping upward -> enter 3D tilt
 * - `"reject"`: pinch-zoom, rotation, horizontal pan, or downward swipe -> hand back to Leaflet
 * - `"undecided"`: still within the initial small deadzone
 */
export function classifyTwoFingerGesture(
  startA: ScreenPoint,
  startB: ScreenPoint,
  curA: ScreenPoint,
  curB: ScreenPoint,
): TiltGestureDecision {
  const dxA = curA.x - startA.x;
  const dyA = curA.y - startA.y;
  const dxB = curB.x - startB.x;
  const dyB = curB.y - startB.y;

  const dMidX = (dxA + dxB) * 0.5;
  const dMidY = (dyA + dyB) * 0.5;
  const absMidX = Math.abs(dMidX);
  const absMidY = Math.abs(dMidY);

  const startDist = Math.hypot(startB.x - startA.x, startB.y - startA.y);
  const curDist = Math.hypot(curB.x - curA.x, curB.y - curA.y);
  const distDelta = Math.abs(curDist - startDist);
  const scaleDiff = startDist > 10 ? Math.abs(curDist / startDist - 1) : 0;

  // Opposite vertical motion (pinch/spread or twist) -> immediately reject to Leaflet.
  if (Math.abs(dyA) >= 8 && Math.abs(dyB) >= 8 && dyA * dyB < 0) {
    return "reject";
  }

  // Clear distance change (pinch-in or pinch-out) -> reject to Leaflet touchZoom.
  if (
    (distDelta >= 10 && distDelta > absMidY * 0.9) ||
    (distDelta >= 14 && (scaleDiff >= 0.1 || distDelta > absMidY * 0.65))
  ) {
    return "reject";
  }

  // Clear two-finger rotation -> reject.
  if (startDist >= 24) {
    const startAngle = Math.atan2(startB.y - startA.y, startB.x - startA.x);
    const curAngle = Math.atan2(curB.y - curA.y, curB.x - curA.x);
    if (Math.abs(wrapAngleRad(curAngle - startAngle)) >= 0.22) {
      return "reject";
    }
  }

  // Swiping downward while already flat, or horizontal two-finger pan -> reject.
  if (dMidY >= 12) {
    return "reject";
  }
  if (absMidX >= 14 && absMidX > absMidY * 1.15) {
    return "reject";
  }

  // Commit only when both fingers move upward in parallel and vertically dominant.
  const parallelTolerance = Math.max(18, absMidY * 0.65);
  if (
    dMidY <= -TWO_FINGER_COMMIT_DY_PX &&
    dyA <= -6 &&
    dyB <= -6 &&
    Math.abs(dyA - dyB) <= parallelTolerance &&
    absMidY > absMidX * 1.4 &&
    distDelta < 18 &&
    scaleDiff < 0.12
  ) {
    return "commit";
  }

  return "undecided";
}

/**
 * Classifies single-pointer upward tilt drags (desktop Shift+drag and edge tilt grip).
 */
export function classifyVerticalUpDrag(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  minUpPx: number,
): TiltGestureDecision {
  const dx = curX - startX;
  const dy = curY - startY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (dy >= 12) {
    return "reject";
  }
  if (absDx >= 18 && absDx > absDy * 1.5) {
    return "reject";
  }
  if (dy <= -minUpPx && absDy >= absDx * 0.8) {
    return "commit";
  }
  return "undecided";
}

export function dragDeltaToTilt(
  startY: number,
  currentY: number,
  baseTilt = 0,
): number {
  if (!Number.isFinite(startY) || !Number.isFinite(currentY)) {
    return clampTilt(baseTilt);
  }
  return clampTilt(baseTilt + (startY - currentY) * TILT_RADIANS_PER_PIXEL);
}

export function wheelEventToTiltDelta(
  deltaY: number,
  deltaX = 0,
  deltaMode = 0,
): number {
  const safeY = Number.isFinite(deltaY) ? deltaY : 0;
  const safeX = Number.isFinite(deltaX) ? deltaX : 0;
  // macOS often converts Shift+vertical wheel into horizontal deltaX.
  const dominant = Math.abs(safeY) >= Math.abs(safeX) ? safeY : safeX;
  if (dominant === 0) return 0;

  const scale = deltaMode === 1 ? 32 : deltaMode === 2 ? 320 : 1;
  const normalized = dominant * scale;
  const rawTilt = -normalized * WHEEL_TILT_SENSITIVITY;
  return Math.max(-WHEEL_MAX_STEP_TILT, Math.min(WHEEL_MAX_STEP_TILT, rawTilt));
}

const EDITABLE_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function shouldHandleCampusTiltShortcut(input: {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  targetTagName?: string | null;
  targetIsContentEditable?: boolean;
  hasOpenModal?: boolean;
  disabled?: boolean;
  phase: "idle" | "loading" | "active" | "exiting";
}): "up" | "down" | "left" | "right" | "north" | null {
  if (input.disabled) return null;
  if (input.defaultPrevented || input.isComposing) return null;
  if (input.altKey || input.ctrlKey || input.metaKey) return null;
  if (input.hasOpenModal) return null;
  if (input.targetIsContentEditable) return null;
  if (input.targetTagName && EDITABLE_TAG_NAMES.has(input.targetTagName.toUpperCase())) {
    return null;
  }

  if (input.phase === "idle" && input.key.toLowerCase() === "n") return "north";
  if (!input.shiftKey) return null;
  if (input.phase === "idle" && input.key === "ArrowLeft") return "left";
  if (input.phase === "idle" && input.key === "ArrowRight") return "right";
  if (input.key === "ArrowUp" && (input.phase === "idle" || input.phase === "loading")) {
    return "up";
  }
  if (input.key === "ArrowDown" && input.phase === "loading") {
    return "down";
  }
  return null;
}

export function resolveTiltGripKeyAction(
  key: string,
  currentTilt: number,
): { handled: boolean; nextTilt: number; shouldExit: boolean } {
  const safeCurrent = clampTilt(currentTilt);
  switch (key) {
    case "ArrowUp":
    case "ArrowRight": {
      const next =
        safeCurrent <= FLAT_TILT_EPSILON
          ? KEYBOARD_ENTRY_TILT
          : clampTilt(safeCurrent + KEYBOARD_TILT_STEP);
      return { handled: true, nextTilt: next, shouldExit: false };
    }
    case "PageUp": {
      const next =
        safeCurrent <= FLAT_TILT_EPSILON
          ? KEYBOARD_TILT_LARGE_STEP
          : clampTilt(safeCurrent + KEYBOARD_TILT_LARGE_STEP);
      return { handled: true, nextTilt: next, shouldExit: false };
    }
    case "End":
      return { handled: true, nextTilt: MAX_TILT_RADIANS, shouldExit: false };
    case "ArrowDown":
    case "ArrowLeft": {
      const next = clampTilt(safeCurrent - KEYBOARD_TILT_STEP);
      return {
        handled: true,
        nextTilt: isFlatTilt(next) ? MIN_TILT_RADIANS : next,
        shouldExit: isFlatTilt(next),
      };
    }
    case "PageDown": {
      const next = clampTilt(safeCurrent - KEYBOARD_TILT_LARGE_STEP);
      return {
        handled: true,
        nextTilt: isFlatTilt(next) ? MIN_TILT_RADIANS : next,
        shouldExit: isFlatTilt(next),
      };
    }
    case "Home":
      return { handled: true, nextTilt: MIN_TILT_RADIANS, shouldExit: true };
    default:
      return { handled: false, nextTilt: safeCurrent, shouldExit: false };
  }
}
