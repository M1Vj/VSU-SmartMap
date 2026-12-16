/**
 * Pure control, camera, gesture, walk-physics, GPS-separation, and sparse label
 * projection logic for <visca-map>. Zero DOM, network, geolocation, or storage dependencies.
 */

import { fromMap, toMap } from './campus.js';
import { sanitizePinColor } from './map-labels.js';
import { move, nearestOpen, WORLD_BOUNDS } from './motion.js';

export const MIN_MPP = 0.06;
export const MAX_MPP = 6.0;
export const DEFAULT_MPP = 0.6;
export const MIN_TILT = 0;
export const MAX_TILT = 1.08;
export const DEFAULT_OBLIQUE_TILT = 0.78;
export const FLAT_TILT_EPS = 0.02;
export const WALK_MPP = 0.14;
export const WALK_TILT = 0.9;
export const FOCUS_MAX_MPP = 0.45;
export const FOCUS_TARGET_MPP = 0.32;
export const FOLLOW_MAX_MPP = 0.45;
export const FOLLOW_TARGET_MPP = 0.28;

export const EASE_IN_DURATION = 0.55;
export const EXIT_DURATION = 0.36;
export const FOCUS_DURATION = 0.45;
export const NORTH_DURATION = 0.3;
export const ZOOM_STEP_DURATION = 0.2;
export const WALK_TRANSITION_DURATION = 0.35;

const EPS_ANGLE = 0.002;
const EPS_TILT = 0.002;
const EPS_POS = 0.02;
const EPS_MPP = 0.0005;
const INERTIA_FRICTION = 7.5;
const INERTIA_STOP_SPEED = 0.12;
const FOLLOW_RATE = 8.0;
const WALK_CAM_RATE = 12.0;

// Derive exact linear scale from campus.js toMap so we invert it losslessly
// without snapping real coordinates (facilities, Leaflet center, GPS) to nearestOpen.
const ORIGIN_LL = toMap({ x: 0, z: 0 });
const EAST_1M = toMap({ x: 1, z: 0 });
const SOUTH_1M = toMap({ x: 0, z: 1 });
const DEG_LON_PER_M = EAST_1M.lng - ORIGIN_LL.lng;
const DEG_LAT_PER_M = ORIGIN_LL.lat - SOUTH_1M.lat;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function wrapAngle(rad) {
  if (!Number.isFinite(rad)) return 0;
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export function shortestAngleDelta(from, to) {
  return wrapAngle(to - from);
}

/**
 * Convert compass bearing (radians clockwise from north) to game/avatar yaw
 * (radians where 0 = south/+z, PI/2 = east/+x, PI = north/-z).
 */
export function bearingToYaw(bearingRad) {
  return wrapAngle(Math.PI - bearingRad);
}

/**
 * Convert compass heading in degrees clockwise from north to avatar yaw.
 */
export function headingDegToYaw(headingDeg) {
  return bearingToYaw((headingDeg * Math.PI) / 180);
}

/**
 * Exact inverse of campus.js toMap({x, z}). Never snaps to nearestOpen.
 */
export function exactLatLngToXZ(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    x: (lng - ORIGIN_LL.lng) / DEG_LON_PER_M,
    z: (ORIGIN_LL.lat - lat) / DEG_LAT_PER_M,
  };
}

/**
 * Campus-safe focus conversion: preserves exact Leaflet/facility coordinates when
 * inside campus bounds, falling back to campus.js fromMap() for invalid/off-campus inputs.
 */
export function focusFromMap(lat, lng) {
  const exact = exactLatLngToXZ(lat, lng);
  if (!exact) return fromMap(lat, lng);
  const { minX, maxX, minZ, maxZ } = WORLD_BOUNDS;
  const pad = 250;
  if (
    exact.x < minX - pad ||
    exact.x > maxX + pad ||
    exact.z < minZ - pad ||
    exact.z > maxZ + pad
  ) {
    return fromMap(lat, lng);
  }
  return clampToCampusBounds(exact.x, exact.z);
}

export function clampToCampusBounds(x, z) {
  return {
    x: clamp(x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX),
    z: clamp(z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ),
  };
}

export function xzToLatLng(pos) {
  return toMap(pos);
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function sanitizeMpp(mpp) {
  if (!Number.isFinite(mpp) || mpp <= 0) return DEFAULT_MPP;
  return clamp(mpp, MIN_MPP, MAX_MPP);
}

/**
 * Convert screen-space drag delta (dpx, dpy) to world ground delta (dx, dz)
 * so the dragged map moves smoothly with the pointer.
 */
export function screenDeltaToWorldPan(dpx, dpy, { mpp, bearing, tilt }) {
  const cosB = Math.cos(bearing);
  const sinB = Math.sin(bearing);
  const scaleY = mpp / Math.max(0.35, Math.cos(tilt));
  return {
    dx: -dpx * mpp * cosB + dpy * scaleY * sinB,
    dz: -dpx * mpp * sinB - dpy * scaleY * cosB,
  };
}

/**
 * Compute world movement input {x, z} from forward/right axes relative to camera bearing.
 */
export function walkAxesToWorldInput(forward, right, bearing) {
  const sinB = Math.sin(bearing);
  const cosB = Math.cos(bearing);
  let ix = forward * sinB + right * cosB;
  let iz = -forward * cosB + right * sinB;
  const mag = Math.hypot(ix, iz);
  if (mag > 1) {
    ix /= mag;
    iz /= mag;
  }
  return { x: ix, z: iz };
}

/**
 * Create the pure stateful controller for <visca-map>.
 */
export function createMapEngine() {
  const cam = {
    x: 0,
    z: 0,
    mpp: DEFAULT_MPP,
    bearing: 0,
    tilt: 0,
  };

  let time = 0;
  let reducedMotion = false;
  let started = false;
  let exiting = false;
  let exitEmitted = false;
  let anim = null;
  const inertia = { vx: 0, vz: 0 };

  // Strictly separate simulated walk state and real GPS state.
  let walkActive = false;
  const walkPlayer = {
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: Math.PI,
    air: 0,
    vy: 0,
    speed: 0,
  };

  let gpsState = null; // null or { x, z, accuracy, yaw, speed, lat, lng, heading }
  let followEnabled = false;

  let facilities = [];
  let selectedId = null;

  function setCameraPos(nx, nz) {
    const clamped = clampToCampusBounds(nx, nz);
    cam.x = clamped.x;
    cam.z = clamped.z;
  }

  function clearMotion() {
    anim = null;
    stopInertia();
  }

  function stopInertia() {
    const moving = inertia.vx !== 0 || inertia.vz !== 0;
    inertia.vx = 0;
    inertia.vz = 0;
    return moving;
  }

  function startAnimation(kind, targets, duration, easing = easeOutCubic, onComplete = null) {
    if (reducedMotion || duration <= 0) {
      if (targets.x !== undefined && targets.z !== undefined) setCameraPos(targets.x, targets.z);
      if (targets.mpp !== undefined) cam.mpp = sanitizeMpp(targets.mpp);
      if (targets.bearing !== undefined) cam.bearing = wrapAngle(targets.bearing);
      if (targets.tilt !== undefined) cam.tilt = clamp(targets.tilt, MIN_TILT, MAX_TILT);
      anim = null;
      onComplete?.();
      return;
    }
    anim = {
      kind,
      elapsed: 0,
      duration,
      easing,
      from: { ...cam },
      to: {
        x: targets.x !== undefined ? targets.x : cam.x,
        z: targets.z !== undefined ? targets.z : cam.z,
        mpp: targets.mpp !== undefined ? sanitizeMpp(targets.mpp) : cam.mpp,
        bearing: targets.bearing !== undefined ? wrapAngle(targets.bearing) : cam.bearing,
        tilt: targets.tilt !== undefined ? clamp(targets.tilt, MIN_TILT, MAX_TILT) : cam.tilt,
      },
      onComplete,
    };
  }

  function prepareFacilities(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!item || item.id === undefined || item.id === null) continue;
      const id = String(item.id);
      if (seen.has(id)) continue;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      if (!name) continue;
      const xz = exactLatLngToXZ(Number(item.lat), Number(item.lng));
      if (!xz) continue;
      seen.add(id);
      const color = sanitizePinColor(item.color);
      out.push(color ? { id, name, x: xz.x, z: xz.z, color } : { id, name, x: xz.x, z: xz.z });
    }
    return out;
  }

  function init(options = {}) {
    clearMotion();
    exiting = false;
    exitEmitted = false;
    walkActive = false;
    gpsState = null;
    followEnabled = false;
    time = 0;

    reducedMotion = Boolean(options.reducedMotion);
    const hasInitialTilt =
      typeof options.initialTilt === 'number' && Number.isFinite(options.initialTilt);
    const startPos = focusFromMap(Number(options.lat), Number(options.lng));
    cam.x = startPos.x;
    cam.z = startPos.z;
    cam.mpp = sanitizeMpp(Number(options.mpp));
    cam.bearing = Number.isFinite(options.initialBearing) ? wrapAngle(options.initialBearing) : 0;
    cam.tilt = hasInitialTilt
      ? clamp(options.initialTilt, MIN_TILT, MAX_TILT)
      : reducedMotion
        ? DEFAULT_OBLIQUE_TILT
        : MIN_TILT;

    facilities = prepareFacilities(options.facilities);
    selectedId = options.selectedId != null ? String(options.selectedId) : null;
    started = true;

    if (!hasInitialTilt && !reducedMotion) {
      // Anchored ease-in from exact Leaflet plan view (tilt=0, bearing=0) to oblique tilt.
      startAnimation('ease-in', { tilt: DEFAULT_OBLIQUE_TILT }, EASE_IN_DURATION, easeOutCubic);
    }

    return getFrame(0);
  }

  function cancelFollowByUser() {
    if (!followEnabled) return false;
    followEnabled = false;
    return true;
  }

  function panByDelta(dpx, dpy, prevUnproj, curUnproj) {
    if (exiting) return { followStopped: false };
    clearMotion();
    const followStopped = cancelFollowByUser();

    let dx = 0;
    let dz = 0;
    let usedUnproject = false;

    if (
      prevUnproj &&
      curUnproj &&
      Number.isFinite(prevUnproj.x) &&
      Number.isFinite(prevUnproj.z) &&
      Number.isFinite(curUnproj.x) &&
      Number.isFinite(curUnproj.z)
    ) {
      const udx = prevUnproj.x - curUnproj.x;
      const udz = prevUnproj.z - curUnproj.z;
      const stepPx = Math.max(1, Math.hypot(dpx, dpy));
      const maxReasonable = stepPx * cam.mpp * 6;
      if (Math.hypot(udx, udz) <= maxReasonable) {
        dx = udx;
        dz = udz;
        usedUnproject = true;
      }
    }

    if (!usedUnproject) {
      const fallback = screenDeltaToWorldPan(dpx, dpy, cam);
      dx = fallback.dx;
      dz = fallback.dz;
    }

    setCameraPos(cam.x + dx, cam.z + dz);
    return { followStopped, dx, dz };
  }

  function inertiaStopSpeed() {
    // Exponential decay has speed / friction metres left to travel.
    // Avoid streaming many near-identical frames for a quarter-pixel glide.
    return Math.max(INERTIA_STOP_SPEED, 0.25 * cam.mpp * INERTIA_FRICTION);
  }

  function startInertia(vx, vz) {
    const maxSpeed = cam.mpp * 2400;
    const speed = Math.hypot(vx, vz);
    if (exiting || reducedMotion || walkActive || speed < inertiaStopSpeed()) {
      stopInertia();
      return;
    }
    const scale = speed > maxSpeed ? maxSpeed / speed : 1;
    inertia.vx = vx * scale;
    inertia.vz = vz * scale;
  }

  function orbitByPixels(dpx, dpy) {
    if (exiting) return;
    if (anim?.kind !== 'exit') anim = null;
    inertia.vx = 0;
    inertia.vz = 0;
    cam.bearing = wrapAngle(cam.bearing + dpx * 0.0065);
    cam.tilt = clamp(cam.tilt - dpy * 0.0055, MIN_TILT, MAX_TILT);
  }

  function zoomAround(factor, anchorPx, anchorPy, width, height, unprojPoint) {
    if (exiting || !Number.isFinite(factor) || factor <= 0) return false;
    if (anim && anim.kind !== 'exit') anim = null;
    inertia.vx = 0;
    inertia.vz = 0;

    const oldMpp = cam.mpp;
    const newMpp = clamp(oldMpp * factor, MIN_MPP, MAX_MPP);
    if (Math.abs(newMpp - oldMpp) < 1e-9) return false;

    const ratio = newMpp / oldMpp;
    cam.mpp = newMpp;

    // Keep walk avatar or GPS follow centered if active; otherwise anchor to gesture point.
    if (!walkActive && !followEnabled && Number.isFinite(anchorPx) && Number.isFinite(anchorPy)) {
      let wx = null;
      let wz = null;
      if (
        unprojPoint &&
        Number.isFinite(unprojPoint.x) &&
        Number.isFinite(unprojPoint.z)
      ) {
        const dist = Math.hypot(unprojPoint.x - cam.x, unprojPoint.z - cam.z);
        const maxAnchorDist = oldMpp * Math.max(width || 800, height || 600) * 2.5;
        if (dist <= maxAnchorDist) {
          wx = unprojPoint.x - cam.x;
          wz = unprojPoint.z - cam.z;
        }
      }
      if (wx === null && width > 0 && height > 0) {
        const ox = anchorPx - width * 0.5;
        const oy = anchorPy - height * 0.5;
        const cosB = Math.cos(cam.bearing);
        const sinB = Math.sin(cam.bearing);
        const scaleY = oldMpp / Math.max(0.35, Math.cos(cam.tilt));
        wx = ox * oldMpp * cosB - oy * scaleY * sinB;
        wz = ox * oldMpp * sinB + oy * scaleY * cosB;
      }
      if (wx !== null && wz !== null) {
        setCameraPos(cam.x + wx * (1 - ratio), cam.z + wz * (1 - ratio));
      }
    }
    return true;
  }

  function applyTwoFinger({
    dMidX = 0,
    dMidY = 0,
    scale = 1,
    dAngle = 0,
    tiltDelta = 0,
    midPx,
    midPy,
    width,
    height,
    unprojMid,
  }) {
    if (exiting) return { followStopped: false };
    if (anim && anim.kind !== 'exit') anim = null;
    inertia.vx = 0;
    inertia.vz = 0;

    let followStopped = false;
    if (Math.hypot(dMidX, dMidY) > 0.25 && !walkActive) {
      followStopped = cancelFollowByUser();
      const pan = screenDeltaToWorldPan(dMidX, dMidY, cam);
      setCameraPos(cam.x + pan.dx, cam.z + pan.dz);
    }

    if (Number.isFinite(dAngle) && Math.abs(dAngle) > 1e-6) {
      cam.bearing = wrapAngle(cam.bearing - dAngle);
    }

    if (Number.isFinite(tiltDelta) && Math.abs(tiltDelta) > 1e-6) {
      cam.tilt = clamp(cam.tilt + tiltDelta, MIN_TILT, MAX_TILT);
    }

    if (Number.isFinite(scale) && scale > 0 && Math.abs(scale - 1) > 1e-5) {
      zoomAround(scale, midPx, midPy, width, height, unprojMid);
    }

    return { followStopped };
  }

  function zoomStep(direction) {
    if (exiting) return;
    inertia.vx = 0;
    inertia.vz = 0;
    const baseMpp = anim?.kind === 'zoom' ? anim.to.mpp : cam.mpp;
    const factor = direction > 0 ? 1 / 1.45 : 1.45;
    const targetMpp = clamp(baseMpp * factor, MIN_MPP, MAX_MPP);
    startAnimation('zoom', { mpp: targetMpp }, ZOOM_STEP_DURATION, easeOutCubic);
  }

  function setTilt(radians) {
    if (exiting || !Number.isFinite(radians)) return;
    cam.tilt = clamp(radians, MIN_TILT, MAX_TILT);
    if (anim?.kind === 'ease-in' || anim?.kind === 'tilt') {
      anim = null;
    } else if (anim && anim.kind !== 'exit') {
      anim.from.tilt = cam.tilt;
      anim.to.tilt = cam.tilt;
    }
  }

  function restoreCameraPose({ x, z, mpp, bearing, tilt } = {}) {
    if (exiting) return;
    if (anim && anim.kind !== 'exit') anim = null;
    inertia.vx = 0;
    inertia.vz = 0;
    if (Number.isFinite(x) && Number.isFinite(z)) setCameraPos(x, z);
    if (Number.isFinite(mpp)) cam.mpp = sanitizeMpp(mpp);
    if (Number.isFinite(bearing)) cam.bearing = wrapAngle(bearing);
    if (Number.isFinite(tilt)) cam.tilt = clamp(tilt, MIN_TILT, MAX_TILT);
  }

  function resetNorth() {
    if (exiting) return;
    inertia.vx = 0;
    inertia.vz = 0;
    if (Math.abs(wrapAngle(cam.bearing)) < EPS_ANGLE) {
      cam.bearing = 0;
      return;
    }
    startAnimation('north', { bearing: 0 }, NORTH_DURATION, easeOutCubic);
  }

  function toggleWalk(force) {
    if (exiting) return { active: walkActive, followStopped: false };
    const next = typeof force === 'boolean' ? force : !walkActive;
    if (next === walkActive) return { active: walkActive, followStopped: false };

    clearMotion();
    let followStopped = false;

    if (next) {
      followStopped = cancelFollowByUser();
      const open = nearestOpen(cam.x, cam.z);
      walkPlayer.x = open.x;
      walkPlayer.z = open.z;
      walkPlayer.vx = 0;
      walkPlayer.vz = 0;
      walkPlayer.air = 0;
      walkPlayer.vy = 0;
      walkPlayer.speed = 0;
      walkPlayer.yaw = bearingToYaw(cam.bearing);
      walkActive = true;
      startAnimation(
        'walk-enter',
        {
          x: walkPlayer.x,
          z: walkPlayer.z,
          mpp: Math.min(cam.mpp, WALK_MPP),
          tilt: Math.max(cam.tilt, WALK_TILT),
        },
        WALK_TRANSITION_DURATION,
        easeOutCubic,
      );
    } else {
      walkActive = false;
      walkPlayer.vx = 0;
      walkPlayer.vz = 0;
      walkPlayer.speed = 0;
      if (cam.mpp < 0.24) {
        startAnimation('walk-exit', { mpp: 0.34 }, WALK_TRANSITION_DURATION, easeOutCubic);
      }
    }

    return { active: walkActive, followStopped };
  }

  function toggleFollow(force) {
    if (exiting) return { enabled: followEnabled, changed: false };
    const next = typeof force === 'boolean' ? force : !followEnabled;
    if (next === followEnabled) return { enabled: followEnabled, changed: false };

    followEnabled = next;
    if (followEnabled) {
      if (walkActive) {
        walkActive = false;
        walkPlayer.vx = 0;
        walkPlayer.vz = 0;
        walkPlayer.speed = 0;
      }
      clearMotion();
      if (gpsState) {
        const targetMpp = cam.mpp > FOLLOW_MAX_MPP ? FOLLOW_TARGET_MPP : cam.mpp;
        startAnimation(
          'follow-center',
          { x: gpsState.x, z: gpsState.z, mpp: targetMpp },
          FOCUS_DURATION,
          easeOutCubic,
        );
      }
    }
    return { enabled: followEnabled, changed: true };
  }

  function setGPS(fix) {
    if (fix === null || fix === undefined) {
      gpsState = null;
      followEnabled = false;
      if (anim?.kind === 'follow-center') anim = null;
      return;
    }

    const lat = Number(fix.lat);
    const lng = Number(fix.lng);
    const xz = exactLatLngToXZ(lat, lng);
    if (!xz) return;

    const accuracy =
      Number.isFinite(Number(fix.accuracy)) && Number(fix.accuracy) >= 0
        ? Number(fix.accuracy)
        : undefined;
    const heading =
      fix.heading !== null && fix.heading !== undefined && Number.isFinite(Number(fix.heading))
        ? Number(fix.heading)
        : null;

    let yaw = gpsState ? gpsState.yaw : Math.PI;
    let speed = 0;
    if (heading !== null) {
      yaw = headingDegToYaw(heading);
    } else if (gpsState) {
      const dx = xz.x - gpsState.x;
      const dz = xz.z - gpsState.z;
      if (Math.hypot(dx, dz) > 0.5) {
        yaw = Math.atan2(dx, dz);
      }
    }

    const hadGps = gpsState !== null;
    // Never snap gpsState to nearestOpen; preserve exact real-world coordinates.
    gpsState = {
      x: xz.x,
      z: xz.z,
      lat,
      lng,
      accuracy,
      heading,
      yaw,
      speed,
    };

    if (followEnabled && !walkActive && !exiting) {
      const clamped = clampToCampusBounds(gpsState.x, gpsState.z);
      if (anim?.kind === 'follow-center') {
        anim.to.x = clamped.x;
        anim.to.z = clamped.z;
      } else if (!hadGps) {
        const targetMpp = cam.mpp > FOLLOW_MAX_MPP ? FOLLOW_TARGET_MPP : cam.mpp;
        startAnimation(
          'follow-center',
          { x: clamped.x, z: clamped.z, mpp: targetMpp },
          FOCUS_DURATION,
          easeOutCubic,
        );
      } else if (reducedMotion) {
        setCameraPos(clamped.x, clamped.z);
        if (cam.mpp > FOLLOW_MAX_MPP) cam.mpp = FOLLOW_TARGET_MPP;
      }
    }
  }

  function focusPlace(place) {
    if (exiting || !place) return false;
    if (place.id !== undefined) {
      selectedId = place.id === null ? null : String(place.id);
    }
    const xz = exactLatLngToXZ(Number(place.lat), Number(place.lng));
    if (!xz) return false;

    const target = clampToCampusBounds(xz.x, xz.z);
    clearMotion();
    // Parent-driven focus stops follow and walk silently (not a user toggle).
    followEnabled = false;
    if (walkActive) {
      walkActive = false;
      walkPlayer.vx = 0;
      walkPlayer.vz = 0;
      walkPlayer.speed = 0;
    }

    const targetMpp = cam.mpp > FOCUS_MAX_MPP ? FOCUS_TARGET_MPP : cam.mpp;
    startAnimation(
      'focus',
      { x: target.x, z: target.z, mpp: targetMpp },
      FOCUS_DURATION,
      easeOutCubic,
    );
    return true;
  }

  function selectFacility(id) {
    selectedId = id === null || id === undefined ? null : String(id);
    return selectedId;
  }

  function getMapDetail(bearing = cam.bearing) {
    const ll = xzToLatLng({ x: cam.x, z: cam.z });
    const wrapped = wrapAngle(bearing);
    return {
      lat: ll.lat,
      lng: ll.lng,
      mpp: cam.mpp,
      bearing: wrapped === 0 ? 0 : wrapped,
    };
  }

  function beginExit({ immediate = false, preserveBearing = false } = {}) {
    if (exiting) return { alreadyExiting: true, animated: false };
    exiting = true;
    clearMotion();
    followEnabled = false;
    if (walkActive) {
      walkActive = false;
      walkPlayer.vx = 0;
      walkPlayer.vz = 0;
      walkPlayer.speed = 0;
    }

    const targetBearing = preserveBearing ? wrapAngle(cam.bearing) : 0;
    const normalizedBearing = targetBearing === 0 ? 0 : targetBearing;
    const detail = getMapDetail(normalizedBearing);
    const needsBearingAnim =
      !preserveBearing && Math.abs(wrapAngle(cam.bearing)) > EPS_ANGLE;
    const needsTiltAnim = preserveBearing
      ? cam.tilt > FLAT_TILT_EPS
      : cam.tilt > EPS_TILT;
    const needsReturnAnim = !immediate && !reducedMotion && (needsTiltAnim || needsBearingAnim);

    if (!needsReturnAnim) {
      cam.tilt = MIN_TILT;
      cam.bearing = normalizedBearing;
      exitEmitted = true;
      return {
        alreadyExiting: false,
        animated: false,
        exitDetail: detail,
      };
    }

    startAnimation(
      'exit',
      { x: cam.x, z: cam.z, mpp: cam.mpp, bearing: normalizedBearing, tilt: MIN_TILT },
      EXIT_DURATION,
      easeInOutCubic,
    );

    return {
      alreadyExiting: false,
      animated: true,
      alignDetail: detail,
    };
  }

  function getActivePlayer() {
    if (walkActive) {
      return {
        x: walkPlayer.x,
        z: walkPlayer.z,
        yaw: walkPlayer.yaw,
        speed: walkPlayer.speed,
        air: 0,
      };
    }
    if (gpsState) {
      const p = {
        x: gpsState.x,
        z: gpsState.z,
        yaw: gpsState.yaw,
        speed: gpsState.speed,
        air: 0,
      };
      if (gpsState.accuracy !== undefined) p.accuracy = gpsState.accuracy;
      return p;
    }
    return null;
  }

  function getFrame(dt = 0) {
    return {
      x: cam.x,
      z: cam.z,
      mpp: cam.mpp,
      bearing: cam.bearing,
      tilt: cam.tilt,
      dt,
      time,
      player: getActivePlayer(),
    };
  }

  function step(dt, walkInput = null) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.12) : 0;
    time += safeDt;

    let exitDetail = null;

    // 1. Active camera animation
    if (anim) {
      anim.elapsed += safeDt;
      const rawT = anim.duration > 0 ? Math.min(1, anim.elapsed / anim.duration) : 1;
      const t = anim.easing(rawT);
      setCameraPos(
        anim.from.x + (anim.to.x - anim.from.x) * t,
        anim.from.z + (anim.to.z - anim.from.z) * t,
      );
      cam.mpp = clamp(
        anim.from.mpp * Math.pow(anim.to.mpp / anim.from.mpp, t),
        MIN_MPP,
        MAX_MPP,
      );
      cam.bearing = wrapAngle(
        anim.from.bearing + shortestAngleDelta(anim.from.bearing, anim.to.bearing) * t,
      );
      cam.tilt = clamp(anim.from.tilt + (anim.to.tilt - anim.from.tilt) * t, MIN_TILT, MAX_TILT);

      if (rawT >= 1) {
        const finished = anim;
        anim = null;
        if (finished.kind === 'exit' && !exitEmitted) {
          cam.tilt = MIN_TILT;
          const finalBearing = wrapAngle(finished.to.bearing);
          cam.bearing = finalBearing === 0 ? 0 : finalBearing;
          exitEmitted = true;
          exitDetail = getMapDetail(cam.bearing);
        }
        finished.onComplete?.();
      }
    }

    // A frame stamped before release has no elapsed time. Its zero travel
    // does not mean the camera hit a map boundary.
    if (safeDt > 0 && !anim && (inertia.vx !== 0 || inertia.vz !== 0)) {
      const decay = Math.exp(-INERTIA_FRICTION * safeDt);
      const prevX = cam.x;
      const prevZ = cam.z;
      setCameraPos(cam.x + inertia.vx * safeDt, cam.z + inertia.vz * safeDt);
      inertia.vx *= decay;
      inertia.vz *= decay;
      if (
        Math.hypot(inertia.vx, inertia.vz) < inertiaStopSpeed() ||
        (Math.abs(cam.x - prevX) < 1e-6 && Math.abs(cam.z - prevZ) < 1e-6)
      ) {
        stopInertia();
      }
    }

    // 3. Walk mode physics using motion.js collision
    if (walkActive && !exiting) {
      const forward = walkInput?.forward || 0;
      const right = walkInput?.right || 0;
      const rotate = walkInput?.rotate || 0;
      if (rotate !== 0) {
        cam.bearing = wrapAngle(cam.bearing + rotate * safeDt * 1.9);
      }
      const worldIn = walkAxesToWorldInput(forward, right, cam.bearing);
      move(walkPlayer, { x: worldIn.x, z: worldIn.z, sprint: Boolean(walkInput?.sprint), jump: false }, safeDt);
      walkPlayer.air = 0;
      walkPlayer.vy = 0;

      if (!anim) {
        if (reducedMotion) {
          setCameraPos(walkPlayer.x, walkPlayer.z);
        } else {
          const alpha = 1 - Math.exp(-WALK_CAM_RATE * safeDt);
          const dx = walkPlayer.x - cam.x;
          const dz = walkPlayer.z - cam.z;
          if (Math.hypot(dx, dz) < EPS_POS) {
            setCameraPos(walkPlayer.x, walkPlayer.z);
          } else {
            setCameraPos(cam.x + dx * alpha, cam.z + dz * alpha);
          }
        }
      }
    }

    // 4. Real GPS follow glide (never snaps gpsState, never touches walkPlayer)
    if (followEnabled && gpsState && !walkActive && !exiting && !anim) {
      const clampedTarget = clampToCampusBounds(gpsState.x, gpsState.z);
      const dx = clampedTarget.x - cam.x;
      const dz = clampedTarget.z - cam.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= EPS_POS || reducedMotion) {
        setCameraPos(clampedTarget.x, clampedTarget.z);
      } else {
        const alpha = 1 - Math.exp(-FOLLOW_RATE * safeDt);
        setCameraPos(cam.x + dx * alpha, cam.z + dz * alpha);
      }
    }

    return {
      frame: getFrame(safeDt),
      needsMoreFrames: isActive(walkInput),
      exitDetail,
    };
  }

  function isActive(walkInput = null) {
    if (!started) return false;
    if (anim) return true;
    if (inertia.vx !== 0 || inertia.vz !== 0) return true;
    if (walkActive) {
      const hasWalkCmd =
        Boolean(walkInput) &&
        (Math.abs(walkInput.forward || 0) > 1e-4 ||
          Math.abs(walkInput.right || 0) > 1e-4 ||
          Math.abs(walkInput.rotate || 0) > 1e-4);
      if (hasWalkCmd || walkPlayer.speed > 0.01) return true;
      if (Math.hypot(walkPlayer.x - cam.x, walkPlayer.z - cam.z) > EPS_POS) return true;
    }
    if (followEnabled && gpsState && !walkActive && !exiting) {
      const target = clampToCampusBounds(gpsState.x, gpsState.z);
      if (Math.hypot(target.x - cam.x, target.z - cam.z) > EPS_POS) return true;
    }
    return false;
  }

  return {
    init,
    step,
    getFrame,
    getMapDetail,
    isActive,
    panByDelta,
    startInertia,
    stopInertia,
    orbitByPixels,
    zoomAround,
    applyTwoFinger,
    zoomStep,
    setTilt,
    restoreCameraPose,
    resetNorth,
    toggleWalk,
    toggleFollow,
    setGPS,
    focusPlace,
    setFacilities(list, id) {
      facilities = prepareFacilities(list);
      const nextId = id != null ? String(id) : null;
      selectedId = nextId !== null && facilities.some(f => f.id === nextId) ? nextId : null;
    },
    selectFacility,
    beginExit,
    getState() {
      return {
        started,
        exiting,
        reducedMotion,
        camera: { ...cam },
        walkActive,
        walkPlayer: walkActive ? { ...walkPlayer } : null,
        gps: gpsState ? { ...gpsState } : null,
        followEnabled,
        selectedId,
        facilities,
        animKind: anim?.kind ?? null,
      };
    },
  };
}

/**
 * Track whether an interactive orbit or two-finger tilt gesture intentionally
 * flattened the view to top-down (as opposed to a horizontal orbit on flat).
 */
export function createFlattenTracker(initialTilt = 0) {
  let active = false;
  let peakTilt = Number.isFinite(initialTilt) ? Math.max(0, initialTilt) : 0;
  let downPxSincePeak = 0;
  let horizPxSincePeak = 0;
  let flattenedFromOblique = false;

  return {
    record(prevTilt, nextTilt, dpx = 0, dpy = 0) {
      active = true;
      if (Number.isFinite(prevTilt)) {
        peakTilt = Math.max(peakTilt, prevTilt);
      }

      if (dpy < 0) {
        if (Number.isFinite(nextTilt) && nextTilt > FLAT_TILT_EPS) {
          peakTilt = nextTilt;
          downPxSincePeak = 0;
          horizPxSincePeak = 0;
          flattenedFromOblique = false;
        }
      } else if (dpy > 0) {
        downPxSincePeak += dpy;
        horizPxSincePeak += Math.abs(dpx);
        if (
          Number.isFinite(prevTilt) &&
          Number.isFinite(nextTilt) &&
          prevTilt > FLAT_TILT_EPS &&
          nextTilt <= FLAT_TILT_EPS
        ) {
          flattenedFromOblique = true;
        }
      } else if (dpx !== 0) {
        horizPxSincePeak += Math.abs(dpx);
      }
    },

    shouldExitAt(currentTilt) {
      if (!active || !Number.isFinite(currentTilt) || currentTilt > FLAT_TILT_EPS) {
        return false;
      }
      if (
        flattenedFromOblique &&
        (peakTilt >= 0.03 ||
          downPxSincePeak >= 6 ||
          downPxSincePeak >= horizPxSincePeak * 0.5)
      ) {
        return true;
      }
      return downPxSincePeak >= 8 && downPxSincePeak > horizPxSincePeak * 1.25;
    },
  };
}

/**
 * Project sparse, strictly non-overlapping real facility labels.
 * Prioritizes selectedId first and never invents facilities.
 */
export function layoutFacilityLabels(
  facilities,
  {
    selectedId = null,
    project,
    width = 800,
    height = 600,
    focusX = 0,
    focusZ = 0,
    mpp = DEFAULT_MPP,
    topMargin = 74,
    bottomMargin = 92,
    sideMargin = 16,
  } = {},
) {
  if (!Array.isArray(facilities) || facilities.length === 0 || typeof project !== 'function') {
    return [];
  }
  if (width <= 0 || height <= 0) return [];

  const selectedKey = selectedId !== null && selectedId !== undefined ? String(selectedId) : null;

  // Sparse label budget adapted to viewport width and zoom level.
  let maxLabels = width < 520 ? 6 : width < 960 ? 9 : 12;
  if (mpp > 2.8) maxLabels = Math.min(maxLabels, 5);
  else if (mpp > 1.5) maxLabels = Math.min(maxLabels, 7);

  const candidates = [];
  for (const f of facilities) {
    if (!f || !f.name) continue;
    const projected = project(f.x, f.z, 2);
    if (!Array.isArray(projected) || projected.length < 2) continue;
    const px = projected[0];
    const py = projected[1];
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;

    const isSelected = selectedKey !== null && f.id === selectedKey;
    const minY = isSelected ? 40 : topMargin;
    const maxY = isSelected ? height - 40 : height - bottomMargin;
    const minX = isSelected ? 12 : sideMargin;
    const maxX = isSelected ? width - 12 : width - sideMargin;

    if (px < minX || px > maxX || py < minY || py > maxY) continue;

    const worldDist = Math.hypot(f.x - focusX, f.z - focusZ);
    const screenDist = Math.hypot(px - width * 0.5, py - height * 0.5);
    candidates.push({
      id: f.id,
      name: f.name,
      color: sanitizePinColor(f.color),
      x: px,
      y: py,
      selected: isSelected,
      score: worldDist + screenDist * mpp * 0.35,
    });
  }

  candidates.sort((a, b) => Number(b.selected) - Number(a.selected) || a.score - b.score);

  const accepted = [];
  const boxes = [];
  const padX = 10;
  const padY = 8;
  const pillHeight = 28;

  for (const c of candidates) {
    if (accepted.length >= maxLabels) break;

    const labelChars = Math.min(c.name.length, 24);
    const estWidth = clamp(labelChars * 6.8 + 26, 56, 176);
    const halfW = estWidth * 0.5;
    const box = {
      left: c.x - halfW - padX,
      right: c.x + halfW + padX,
      top: c.y - pillHeight - 6 - padY,
      bottom: c.y + 4 + padY,
    };

    let overlaps = false;
    for (const b of boxes) {
      if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) {
        overlaps = true;
        break;
      }
    }
    if (overlaps && !c.selected) continue;

    boxes.push(box);
    const label = {
      id: c.id,
      name: c.name,
      x: Math.round(c.x * 10) / 10,
      y: Math.round(c.y * 10) / 10,
      selected: c.selected,
    };
    if (c.color) label.color = c.color;
    accepted.push(label);
  }

  return accepted;
}
