import * as T from 'three';
import { ground } from './world.js';
import { createMapFoliage } from './map-foliage.js';
import { createBuildingDetail } from './map-building-detail.js';
import {
  floorAt,
  createSky,
  buildCampusWorld,
  createActorFactory,
  disposeWorld,
} from './view.js';

const { clamp, smoothstep } = T.MathUtils;

const MAP_FOV_DEG = 42;
const HALF_TAN = Math.tan((MAP_FOV_DEG * Math.PI) / 360);
const MAX_TILT = 1.08;
const PERSPECTIVE_BLEND_TILT = 0.55;
const MIN_MPP = 0.005;
const MAX_MPP = 50;
const MAX_DPR = 1.5;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_TIERS = [48, 110, 240, 480];

export const COMPACT_VIEWPORT_MAX_SHORT_PX = 500;

export const RENDER_QUALITY_TIERS = Object.freeze([
  Object.freeze({ pixelBudget: 950_000, dprScale: 0.78, maxDpr: 1.125, minDpr: 0.625 }),
  Object.freeze({ pixelBudget: 600_000, dprScale: 0.65, maxDpr: 0.9375, minDpr: 0.5 }),
  Object.freeze({ pixelBudget: 380_000, dprScale: 0.55, maxDpr: 0.75, minDpr: 0.5 }),
]);

export const COMPACT_RENDER_QUALITY_TIERS = Object.freeze([
  Object.freeze({ pixelBudget: 175_000, dprScale: 0.5625, maxDpr: 0.75, minDpr: 0.5 }),
  Object.freeze({ pixelBudget: 115_000, dprScale: 0.4375, maxDpr: 0.625, minDpr: 0.5 }),
  Object.freeze({ pixelBudget: 75_000, dprScale: 0.375, maxDpr: 0.5, minDpr: 0.5 }),
]);

export const WIDE_VIEW_LOD_THRESHOLDS = Object.freeze({
  enterMpp: 1.8,
  exitMpp: 1.55,
});

export const COMPACT_MID_LOD_THRESHOLDS = Object.freeze({
  enterMpp: 0.55,
  exitMpp: 0.45,
});

const WIDE_SUBPIXEL_MESH_NAMES = new Set([
  'Streetlights metalwork & solar',
  'Streetlights frosted diffusers',
  'Upper courts chain-link',
  'Upper courts nets',
]);

// Iconic VSU Main Gate masonry/arch/signage meshes stay visible at all zooms;
// decorative gate flowerbeds, thin fence pickets, and micro-trim cull at mid/wide zoom.
const GATE_LANDMARK_MESH_NAMES = new Set([
  'scenery:gate:white',
  'scenery:gate:red',
  'scenery:gate:gold',
  'scenery:gate:plaster',
  'scenery:gate:drive',
  'scenery:gate:cream',
  'scenery:gate:stone',
  'scenery:gate:sandstone',
]);

const LANDMARK_DETAIL_LOD_NAMES = new Set([
  'Search for Truth and Upper Amphitheater',
  'Upper courts structures',
  'Lower courts structures',
]);

const SLOW_DOWNGRADE_MS = [24, 36];
const SEVERE_STALL_MS = 80;
const FAST_UPGRADE_MS = [17, 24];
const DOWNGRADE_STREAK = 3;
const SEVERE_DOWNGRADE_STREAK = 2;
const UPGRADE_STREAK = [20, 16];
const DOWNGRADE_COOLDOWN = [4, 6];
const UPGRADE_COOLDOWN = [30, 24];
const MAX_SAMPLE_MS = 120;
const MAX_VALID_GAP_MS = 2000;
const MAX_OSCILLATION_BACKOFF = 3;

const SUN_LEN = Math.hypot(48, 69, 14);
const SUN_DIR_X = -48 / SUN_LEN;
const SUN_DIR_Y = 69 / SUN_LEN;
const SUN_DIR_Z = 14 / SUN_LEN;

const CARABAO_LOOK = Object.freeze({
  species: 0,
  outfit: 0,
  color: '#ff7046',
  hat: 0,
});

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function defaultNow() {
  return typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now();
}

export function isCompactViewport(width, height) {
  const w = finite(width, 0);
  const h = finite(height, 0);
  const shortSide = Math.min(w, h);
  return shortSide >= 200 && shortSide <= COMPACT_VIEWPORT_MAX_SHORT_PX;
}

export function resolveViewportRenderProfile({ width, height, nativeDpr } = {}) {
  const compact = isCompactViewport(width, height);
  const safeDpr = Number.isFinite(nativeDpr) && nativeDpr > 0 ? nativeDpr : 1;
  return {
    compact,
    antialias: !(compact && safeDpr >= 1.5),
    shadows: !compact,
    shadowMapSize: compact ? 0 : SHADOW_MAP_SIZE,
    shadowMapType: compact ? T.BasicShadowMap : T.PCFSoftShadowMap,
  };
}

export function computeSettledPixelRatio(nativeDpr) {
  const safeDpr = Number.isFinite(nativeDpr) && nativeDpr > 0 ? nativeDpr : 1;
  return Math.min(safeDpr, MAX_DPR);
}

export function computeAdaptivePixelRatio({
  width,
  height,
  nativeDpr,
  interacting = false,
  perfTier = 0,
} = {}) {
  const settledDpr = computeSettledPixelRatio(nativeDpr);
  if (!interacting) return settledDpr;

  const w = Math.max(1, finite(width, 1));
  const h = Math.max(1, finite(height, 1));
  const tiers = isCompactViewport(w, h) ? COMPACT_RENDER_QUALITY_TIERS : RENDER_QUALITY_TIERS;
  const tierIndex = clamp(Math.trunc(finite(perfTier, 0)), 0, tiers.length - 1);
  const tier = tiers[tierIndex];

  const budgetDpr = Math.sqrt(tier.pixelBudget / (w * h));
  const targetDpr = Math.min(settledDpr, tier.maxDpr, settledDpr * tier.dprScale, budgetDpr);
  const floorDpr = Math.min(settledDpr, tier.minDpr);
  const quantized = Math.round(clamp(targetDpr, floorDpr, settledDpr) * 16) / 16;
  return clamp(quantized, floorDpr, settledDpr);
}

export function resolveWideViewLod(mpp, active = false) {
  if (!Number.isFinite(mpp) || mpp <= 0) return false;
  return active
    ? mpp >= WIDE_VIEW_LOD_THRESHOLDS.exitMpp
    : mpp >= WIDE_VIEW_LOD_THRESHOLDS.enterMpp;
}

export function resolveCompactMidLod(mpp, active = false) {
  if (!Number.isFinite(mpp) || mpp <= 0) return false;
  return active
    ? mpp >= COMPACT_MID_LOD_THRESHOLDS.exitMpp
    : mpp >= COMPACT_MID_LOD_THRESHOLDS.enterMpp;
}

export function createQualityGovernor({ initialTier = 0 } = {}) {
  const maxTier = RENDER_QUALITY_TIERS.length - 1;
  let tier = clamp(Math.trunc(finite(initialTier, 0)), 0, maxTier);
  let emaMs = 0;
  let hasEma = false;
  let wasInteracting = false;
  let slowStreak = 0;
  let severeStreak = 0;
  let fastStreak = 0;
  let framesSinceChange = 999;
  let hasUpgraded = false;
  let oscillationBackoff = 1;

  function recordFrame({ interacting = false, dtMs = 0, renderMs = 0, waitMs = 0 } = {}) {
    if (!interacting) {
      wasInteracting = false;
      slowStreak = 0;
      severeStreak = 0;
      fastStreak = 0;
      return tier;
    }

    const safeRenderMs = Number.isFinite(renderMs) && renderMs >= 0 ? Math.min(MAX_SAMPLE_MS, renderMs) : 0;
    // Ignore the first dt after idle (can include idle gap or synthetic startup step).
    const safeDtMs = wasInteracting && Number.isFinite(dtMs) && dtMs > 1 && dtMs <= MAX_VALID_GAP_MS
      ? Math.min(MAX_SAMPLE_MS, dtMs)
      : 0;
    // Confirmed worker render/transfer wait (coalesced main-thread ticks + real wall latency)
    // is valid even on the first interactive frame after a slow render.
    const safeWaitMs = Number.isFinite(waitMs) && waitMs > 1 && waitMs <= MAX_VALID_GAP_MS
      ? Math.min(MAX_SAMPLE_MS, waitMs)
      : 0;
    wasInteracting = true;

    const sampleMs = Math.max(safeRenderMs, safeDtMs, safeWaitMs);
    if (!(sampleMs > 0)) return tier;

    emaMs = hasEma ? emaMs * 0.75 + sampleMs * 0.25 : sampleMs;
    hasEma = true;
    framesSinceChange++;

    if (tier < maxTier && sampleMs > SLOW_DOWNGRADE_MS[tier] && emaMs > SLOW_DOWNGRADE_MS[tier]) {
      slowStreak++;
      severeStreak = sampleMs >= SEVERE_STALL_MS ? severeStreak + 1 : 0;
      fastStreak = 0;
      const needStreak = severeStreak >= SEVERE_DOWNGRADE_STREAK ? SEVERE_DOWNGRADE_STREAK : DOWNGRADE_STREAK;
      if (slowStreak >= needStreak && framesSinceChange >= DOWNGRADE_COOLDOWN[tier]) {
        tier++;
        if (hasUpgraded) {
          oscillationBackoff = Math.min(MAX_OSCILLATION_BACKOFF, oscillationBackoff + 1);
        }
        slowStreak = 0;
        severeStreak = 0;
        fastStreak = 0;
        framesSinceChange = 0;
      }
    } else if (tier > 0 && sampleMs < FAST_UPGRADE_MS[tier - 1] && emaMs < FAST_UPGRADE_MS[tier - 1]) {
      fastStreak++;
      slowStreak = 0;
      severeStreak = 0;
      const needStreak = UPGRADE_STREAK[tier - 1] * oscillationBackoff;
      const needCooldown = UPGRADE_COOLDOWN[tier - 1] * oscillationBackoff;
      if (fastStreak >= needStreak && framesSinceChange >= needCooldown) {
        tier--;
        hasUpgraded = true;
        slowStreak = 0;
        severeStreak = 0;
        fastStreak = 0;
        framesSinceChange = 0;
      }
    } else {
      slowStreak = 0;
      severeStreak = 0;
      fastStreak = 0;
    }

    return tier;
  }

  return {
    recordFrame,
    get tier() { return tier; },
    get emaMs() { return emaMs; },
  };
}

function perspectiveWeight(tilt) {
  if (tilt <= 1e-5) return 0;
  const u = clamp(tilt / PERSPECTIVE_BLEND_TILT, 0, 1);
  return u * u * (3 - 2 * u);
}

function createLocationRing() {
  const group = new T.Group();
  group.name = 'map-player-location-ring';
  group.visible = false;

  const pulseGroup = new T.Group();
  const innerGeo = new T.RingGeometry(0.82, 1.08, 36);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new T.MeshBasicMaterial({
    color: 0x12b89a,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const innerRing = new T.Mesh(innerGeo, innerMat);
  innerRing.renderOrder = 6;
  innerRing.castShadow = innerRing.receiveShadow = false;

  const rimGeo = new T.RingGeometry(1.08, 1.24, 36);
  rimGeo.rotateX(-Math.PI / 2);
  const rimMat = new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const outerRim = new T.Mesh(rimGeo, rimMat);
  outerRim.renderOrder = 5;
  outerRim.castShadow = outerRim.receiveShadow = false;

  pulseGroup.add(outerRim, innerRing);

  const accuracyGroup = new T.Group();
  accuracyGroup.visible = false;
  const accFillGeo = new T.CircleGeometry(1, 36);
  accFillGeo.rotateX(-Math.PI / 2);
  const accFillMat = new T.MeshBasicMaterial({
    color: 0x18b89c,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const accFill = new T.Mesh(accFillGeo, accFillMat);
  accFill.renderOrder = 3;
  accFill.castShadow = accFill.receiveShadow = false;

  const accEdgeGeo = new T.RingGeometry(0.95, 1.0, 48);
  accEdgeGeo.rotateX(-Math.PI / 2);
  const accEdgeMat = new T.MeshBasicMaterial({
    color: 0x12b89a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const accEdge = new T.Mesh(accEdgeGeo, accEdgeMat);
  accEdge.renderOrder = 4;
  accEdge.castShadow = accEdge.receiveShadow = false;

  accuracyGroup.add(accFill, accEdge);
  group.add(accuracyGroup, pulseGroup);

  let lastRingX = Infinity;
  let lastRingZ = Infinity;
  let lastRingY = Infinity;

  return {
    group,
    update(px, pz, y, time, accuracy) {
      if (px !== lastRingX || pz !== lastRingZ || y !== lastRingY) {
        lastRingX = px;
        lastRingZ = pz;
        lastRingY = y;
        group.position.set(px, y + 0.025, pz);
        group.rotation.z = Math.atan2(floorAt(px + 0.5, pz) - floorAt(px - 0.5, pz), 1);
        group.rotation.x = -Math.atan2(floorAt(px, pz + 0.5) - floorAt(px, pz - 0.5), 1);
      }
      pulseGroup.scale.setScalar(1 + 0.045 * Math.sin(time * 3.2));
      if (Number.isFinite(accuracy) && accuracy > 1.5) {
        accuracyGroup.visible = true;
        accuracyGroup.scale.setScalar(Math.min(45, accuracy));
      } else {
        accuracyGroup.visible = false;
      }
    },
    dispose() {
      group.removeFromParent();
      innerGeo.dispose();
      innerMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      accFillGeo.dispose();
      accFillMat.dispose();
      accEdgeGeo.dispose();
      accEdgeMat.dispose();
    },
  };
}

export function createMapCamera(sampleFloor = floorAt, sampleGround = ground) {
  const camera = new T.PerspectiveCamera(MAP_FOV_DEG, 1, 0.5, 40000);
  const rightVec = new T.Vector3();
  const upVec = new T.Vector3();
  const backVec = new T.Vector3();
  const basis = new T.Matrix4();
  const viewProj = new T.Matrix4();
  const viewProjInverse = new T.Matrix4();
  const v4 = new T.Vector4();
  const nearPt = new T.Vector3();
  const farPt = new T.Vector3();
  const rayDir = new T.Vector3();

  let width = 1;
  let height = 1;
  let hasPose = false;
  let lastPoseW = 0;
  let lastPoseH = 0;
  let lastPoseX = Infinity;
  let lastPoseZ = Infinity;
  let lastPoseMpp = -1;
  let lastPoseBearing = Infinity;
  let lastPoseRawTilt = Infinity;
  let lastPoseHasPlayer = false;
  let viewProjInverseDirty = true;
  const state = {
    x: 24,
    z: -10,
    focusY: 0,
    mpp: 0.5,
    bearing: 0,
    tilt: 0,
    effectiveTilt: 0,
    perspective: 0,
    distance: 100,
    viewSpan: 100,
    near: -1800,
    far: 6000,
    fogDensity: 0,
    skyVisible: false,
  };

  function setSize(nextWidth, nextHeight) {
    width = Math.max(1, finite(nextWidth, 1));
    height = Math.max(1, finite(nextHeight, 1));
    camera.aspect = width / height;
  }

  function update(frame = {}) {
    const x = finite(frame.x, state.x);
    const z = finite(frame.z, state.z);
    const mpp = clamp(finite(frame.mpp, state.mpp), MIN_MPP, MAX_MPP);
    const bearing = finite(frame.bearing, state.bearing);
    const rawTilt = clamp(finite(frame.tilt, state.tilt), 0, MAX_TILT);
    const hasPlayer = frame === state ? lastPoseHasPlayer : Boolean(frame.player);

    if (
      hasPose &&
      width === lastPoseW &&
      height === lastPoseH &&
      x === lastPoseX &&
      z === lastPoseZ &&
      mpp === lastPoseMpp &&
      bearing === lastPoseBearing &&
      rawTilt === lastPoseRawTilt &&
      hasPlayer === lastPoseHasPlayer
    ) {
      return state;
    }

    const focusY = sampleFloor(x, z);
    const aspect = width / height;
    const halfH = 0.5 * height * mpp;
    const viewSpan = Math.hypot(width, height) * mpp;
    const distance = Math.max(4, halfH / HALF_TAN);

    const sinB = Math.sin(bearing);
    const cosB = Math.cos(bearing);
    const fx = sinB;
    const fz = -cosB;
    const rx = cosB;
    const rz = sinB;

    // Keep the camera strictly above sloped campus/ridge terrain without shifting focus or scale.
    let effTilt = rawTilt;
    if (effTilt > 1e-4) {
      const clearance = Math.max(hasPlayer ? 2.2 : 1.6, Math.min(8, distance * 0.06));
      for (let i = 0; i < 3; i++) {
        const horiz = distance * Math.sin(effTilt);
        const camX = x - horiz * fx;
        const camZ = z - horiz * fz;
        const cosE = Math.cos(effTilt);
        const camY = focusY + distance * cosE;
        const gCam = Math.max(sampleGround(camX, camZ), sampleFloor(camX, camZ));
        const gNear = sampleGround(x - horiz * 0.85 * fx, z - horiz * 0.85 * fz);
        const gMid = hasPlayer ? sampleGround(x - horiz * 0.5 * fx, z - horiz * 0.5 * fz) : -Infinity;
        let needCos = (gCam + clearance - focusY) / distance;
        needCos = Math.max(needCos, (gNear + clearance * 0.7 - focusY) / (distance * 0.85));
        if (hasPlayer) needCos = Math.max(needCos, (gMid + 1.2 - focusY) / (distance * 0.5));
        if (cosE >= needCos) break;
        if (needCos >= 1) {
          effTilt = 0;
          break;
        }
        effTilt = Math.min(effTilt, Math.acos(clamp(needCos, 0, 1)));
      }
    }

    const k = perspectiveWeight(effTilt);
    const sinT = Math.sin(effTilt);
    const cosT = Math.cos(effTilt);

    rightVec.set(rx, 0, rz);
    upVec.set(cosT * fx, sinT, cosT * fz);
    backVec.set(-sinT * fx, cosT, -sinT * fz);

    let camX = x + distance * backVec.x;
    let camY = focusY + distance * backVec.y;
    let camZ = z + distance * backVec.z;
    if (effTilt === 0) {
      const minPlanY = Math.max(sampleGround(x, z), focusY) + 2;
      if (camY < minPlanY) camY = minPlanY;
    }

    camera.position.set(camX, camY, camZ);
    basis.makeBasis(rightVec, upVec, backVec);
    camera.quaternion.setFromRotationMatrix(basis);
    camera.updateMatrixWorld(true);

    const far = Math.min(76000, Math.max(6000, distance * 14 + viewSpan * 2 + 4500));
    const nearOrtho = -Math.max(1800, distance);
    let near;
    if (k === 0) {
      near = nearOrtho;
    } else {
      const camGround = Math.max(sampleGround(camX, camZ), sampleFloor(camX, camZ));
      const aboveGround = Math.max(0.5, camY - camGround);
      const nearPersp = Math.max(0.25, Math.min(distance * 0.035, aboveGround * 0.35, distance * 0.15, 80));
      const minSafeNear = -((1 - k) / k) * distance * 0.45;
      const tNear = Math.min(1, k * 2.5);
      near = Math.max(minSafeNear, nearOrtho * (1 - tNear) + nearPersp * tNear);
    }

    // Exact continuous projection blending from orthographic (k=0) to perspective (k=1)
    // while preserving exact horizontal/vertical meters-per-pixel at the focus plane z_v = -distance.
    const m00 = 1 / (aspect * HALF_TAN);
    const m11 = 1 / HALF_TAN;
    const wNear = (1 - k) * distance + k * near;
    const wFar = (1 - k) * distance + k * far;
    const invRange = 1 / (far - near);
    const A = -(wFar + wNear) * invRange;
    const B = -(near * wFar + far * wNear) * invRange;

    camera.projectionMatrix.set(
      m00, 0, 0, 0,
      0, m11, 0, 0,
      0, 0, A, B,
      0, 0, -k, (1 - k) * distance,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.near = near;
    camera.far = far;
    camera.fov = MAP_FOV_DEG;
    camera.isOrthographicCamera = k === 0;
    camera.isPerspectiveCamera = k > 0;

    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    viewProjInverseDirty = true;

    const fogWeight = smoothstep(effTilt, 0.08, 0.65);
    const fogDensity = fogWeight * Math.min(0.00115, 0.14 / Math.max(distance, 80));

    hasPose = true;
    lastPoseW = width;
    lastPoseH = height;
    lastPoseX = x;
    lastPoseZ = z;
    lastPoseMpp = mpp;
    lastPoseBearing = bearing;
    lastPoseRawTilt = rawTilt;
    lastPoseHasPlayer = hasPlayer;

    state.x = x;
    state.z = z;
    state.focusY = focusY;
    state.mpp = mpp;
    state.bearing = bearing;
    state.tilt = rawTilt;
    state.effectiveTilt = effTilt;
    state.perspective = k;
    state.distance = distance;
    state.viewSpan = viewSpan;
    state.near = near;
    state.far = far;
    state.fogDensity = fogDensity;
    state.skyVisible = effTilt > 0.015;
    return state;
  }

  function project(x, z, lift = 2) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || width <= 0 || height <= 0) return null;
    const y = sampleFloor(x, z) + (Number.isFinite(lift) ? lift : 0);
    v4.set(x, y, z, 1).applyMatrix4(viewProj);
    if (!(v4.w > 1e-6)) return null;
    const nx = v4.x / v4.w;
    const ny = v4.y / v4.w;
    const nz = v4.z / v4.w;
    if (nx < -1 || nx > 1 || ny < -1 || ny > 1 || nz < -1 || nz > 1) return null;
    return [(nx + 1) * 0.5 * width, (1 - ny) * 0.5 * height];
  }

  function unprojectEndpoint(nx, ny, nz, target) {
    v4.set(nx, ny, nz, 1).applyMatrix4(viewProjInverse);
    if (!(v4.w > 1e-6)) return false;
    target.set(v4.x / v4.w, v4.y / v4.w, v4.z / v4.w);
    return true;
  }

  function unproject(px, py) {
    if (!Number.isFinite(px) || !Number.isFinite(py) || width <= 0 || height <= 0) return null;
    if (viewProjInverseDirty) {
      viewProjInverse.copy(viewProj).invert();
      viewProjInverseDirty = false;
    }
    const nx = (px / width) * 2 - 1;
    const ny = 1 - (py / height) * 2;
    if (!unprojectEndpoint(nx, ny, -1, nearPt) || !unprojectEndpoint(nx, ny, 1, farPt)) return null;

    rayDir.subVectors(farPt, nearPt);
    const maxT = rayDir.length();
    if (!(maxT > 1e-6)) return null;
    rayDir.multiplyScalar(1 / maxT);

    // Exact O(1) vertical ray at tilt=0.
    if (rayDir.y <= -0.999999) {
      return { x: nearPt.x, z: nearPt.z };
    }

    const ox = nearPt.x;
    const oy = nearPt.y;
    const oz = nearPt.z;
    const dx = rayDir.x;
    const dy = rayDir.y;
    const dz = rayDir.z;

    const MAX_TERRAIN_Y = 1400;
    const MIN_TERRAIN_Y = -20;
    let tStart = 0;
    let tEnd = maxT;

    if (dy < -1e-6) {
      if (oy > MAX_TERRAIN_Y) tStart = Math.max(0, (MAX_TERRAIN_Y - oy) / dy);
      tEnd = Math.min(maxT, (MIN_TERRAIN_Y - oy) / dy);
    } else if (dy > 1e-6) {
      if (oy > MAX_TERRAIN_Y) return null;
      tEnd = Math.min(maxT, (MAX_TERRAIN_Y - oy) / dy, 25000);
    } else {
      if (oy > MAX_TERRAIN_Y || oy < MIN_TERRAIN_Y) return null;
      tEnd = Math.min(maxT, 25000);
    }
    if (tStart >= tEnd) return null;

    let tPrev = tStart;
    let prevDiff = (oy + tStart * dy) - sampleFloor(ox + tStart * dx, oz + tStart * dz);
    if (prevDiff <= 0) {
      return { x: ox + tStart * dx, z: oz + tStart * dz };
    }

    let t = tStart;
    let hit = false;
    const horizRate = Math.hypot(dx, dz);
    const invSlopeRate = 1 / Math.max(0.25, 1.15 * horizRate - dy);
    for (let step = 0; step < 320 && t < tEnd; step++) {
      const minStep = Math.max(0.5, (t - tStart) * 0.002);
      const maxStep = t > 1000 ? 300 : 120;
      const advance = clamp(prevDiff * invSlopeRate, minStep, maxStep);
      const nextT = Math.min(tEnd, t + advance);
      const pxStep = ox + nextT * dx;
      const pyStep = oy + nextT * dy;
      const pzStep = oz + nextT * dz;
      const diff = pyStep - sampleFloor(pxStep, pzStep);
      if (diff <= 0) {
        tPrev = t;
        t = nextT;
        hit = true;
        break;
      }
      tPrev = t;
      prevDiff = diff;
      t = nextT;
    }

    if (!hit) return null;

    let lo = tPrev;
    let hi = t;
    for (let i = 0; i < 18; i++) {
      const mid = 0.5 * (lo + hi);
      const diff = (oy + mid * dy) - sampleFloor(ox + mid * dx, oz + mid * dz);
      if (diff > 0) lo = mid;
      else hi = mid;
    }
    const finalT = 0.5 * (lo + hi);
    return { x: ox + finalT * dx, z: oz + finalT * dz };
  }

  return { camera, state, setSize, update, project, unproject };
}

const TAU = Math.PI * 2;

function buildFacetedProxyGeometry(top, bot, rim, ref, upperPalette, lowerPalette) {
  const points = [];
  const colors = [];
  const color = new T.Color();
  const faceOut = (a, b, c, rgb) => {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const cx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const cy = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    color.setHex(rgb);
    if (nx * cx + ny * cy + nz * cz >= 0) {
      points.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    } else {
      points.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
    }
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
  };
  const n = rim.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faceOut(top, rim[j], rim[i], upperPalette[i % upperPalette.length]);
    faceOut(rim[i], rim[j], bot, lowerPalette[i % lowerPalette.length]);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function buildUltraBlobProxy() {
  const rim = [];
  for (let i = 0; i < 3; i++) {
    const a = (TAU * i) / 3 + 0.35;
    rim.push([-0.03 + 0.88 * Math.cos(a), 0.08, -0.03 + 0.88 * Math.sin(a)]);
  }
  return buildFacetedProxyGeometry(
    [0.04, 0.85, -0.03],
    [-0.03, -0.68, 0.02],
    rim,
    [-0.03, 0.08, -0.03],
    [0x718841, 0x637a3a, 0x7d9447],
    [0x4a663b, 0x4c683c, 0x4e6a3d],
  );
}

function buildUltraRainProxy() {
  const rim = [];
  for (let i = 0; i < 4; i++) {
    const a = (TAU * i) / 4 + 0.25;
    rim.push([0.01 + 0.88 * Math.cos(a), 0.71, -0.01 + 0.88 * Math.sin(a)]);
  }
  return buildFacetedProxyGeometry(
    [0.01, 0.99, -0.01],
    [0.02, 0.54, 0],
    rim,
    [0.01, 0.74, -0.01],
    [0x5e853c, 0x678e42, 0x557c37, 0x5e853c],
    [0x41683a, 0x49703b],
  );
}

function classifyIndexedTri(posArr, i0, i1, i2, out) {
  const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
  const ax = posArr[o0], ay = posArr[o0 + 1], az = posArr[o0 + 2];
  const bx = posArr[o1], by = posArr[o1 + 1], bz = posArr[o1 + 2];
  const cx = posArr[o2], cy = posArr[o2 + 1], cz = posArr[o2 + 2];
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const e3x = cx - bx, e3y = cy - by, e3z = cz - bz;
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const area2Sq = nx * nx + ny * ny + nz * nz;
  if (!(area2Sq > 1e-12)) {
    out.nyUnit = 0;
    out.area = 0;
    out.minAlt = 0;
    return;
  }
  const area2 = Math.sqrt(area2Sq);
  const maxEdgeSq = Math.max(
    e1x * e1x + e1y * e1y + e1z * e1z,
    e2x * e2x + e2y * e2y + e2z * e2z,
    e3x * e3x + e3y * e3y + e3z * e3z,
  );
  const maxEdge = Math.sqrt(maxEdgeSq);
  out.nyUnit = ny / area2;
  out.area = 0.5 * area2;
  out.minAlt = maxEdge > 1e-9 ? area2 / maxEdge : 0;
}

function chunkStaticSurface(mesh, { tileKey, isCoarse }) {
  if (!mesh?.isMesh || !mesh.parent || !mesh.geometry?.index) return null;
  const origGeo = mesh.geometry;
  const posAttr = origGeo.attributes?.position;
  const idxAttr = origGeo.index;
  if (!posAttr?.array || !idxAttr?.array || idxAttr.count < 6000) return null;
  if (origGeo.groups && origGeo.groups.length > 0) return null;

  const posArr = posAttr.array;
  const idxArr = idxAttr.array;
  const triCount = (idxAttr.count / 3) | 0;
  const buckets = new Map();
  const metrics = { nyUnit: 0, area: 0, minAlt: 0 };

  for (let t = 0; t < triCount; t++) {
    const base = t * 3;
    const i0 = idxArr[base], i1 = idxArr[base + 1], i2 = idxArr[base + 2];
    const cx = (posArr[i0 * 3] + posArr[i1 * 3] + posArr[i2 * 3]) / 3;
    const cz = (posArr[i0 * 3 + 2] + posArr[i1 * 3 + 2] + posArr[i2 * 3 + 2]) / 3;
    const key = tileKey(cx, cz);
    let rec = buckets.get(key);
    if (!rec) {
      rec = {
        coarse: [],
        fine: [],
        minX: Infinity, minY: Infinity, minZ: Infinity,
        maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
      };
      buckets.set(key, rec);
    }
    for (let k = 0; k < 3; k++) {
      const o = idxArr[base + k] * 3;
      const vx = posArr[o], vy = posArr[o + 1], vz = posArr[o + 2];
      if (vx < rec.minX) rec.minX = vx;
      if (vy < rec.minY) rec.minY = vy;
      if (vz < rec.minZ) rec.minZ = vz;
      if (vx > rec.maxX) rec.maxX = vx;
      if (vy > rec.maxY) rec.maxY = vy;
      if (vz > rec.maxZ) rec.maxZ = vz;
    }
    if (isCoarse) {
      classifyIndexedTri(posArr, i0, i1, i2, metrics);
      if (isCoarse(metrics)) rec.coarse.push(i0, i1, i2);
      else rec.fine.push(i0, i1, i2);
    } else {
      rec.coarse.push(i0, i1, i2);
    }
  }

  if (buckets.size <= 1) return null;

  const IndexCtor = idxArr.constructor;
  const attrNames = Object.keys(origGeo.attributes);
  const group = new T.Group();
  group.name = mesh.name;
  group.position.copy(mesh.position);
  group.quaternion.copy(mesh.quaternion);
  group.scale.copy(mesh.scale);
  group.matrix.copy(mesh.matrix);
  group.matrixWorld.copy(mesh.matrixWorld);
  group.matrixAutoUpdate = false;
  group.matrixWorldAutoUpdate = false;

  const chunks = [];
  for (const [key, rec] of buckets) {
    const coarseCount = rec.coarse.length;
    const totalCount = coarseCount + rec.fine.length;
    if (totalCount === 0) continue;
    const merged = new IndexCtor(totalCount);
    for (let i = 0; i < coarseCount; i++) merged[i] = rec.coarse[i];
    for (let i = 0; i < rec.fine.length; i++) merged[coarseCount + i] = rec.fine[i];

    const chunkGeo = new T.BufferGeometry();
    for (let a = 0; a < attrNames.length; a++) {
      const attrName = attrNames[a];
      chunkGeo.setAttribute(attrName, origGeo.attributes[attrName]);
    }
    chunkGeo.setIndex(new T.BufferAttribute(merged, 1));
    const box = new T.Box3(
      new T.Vector3(rec.minX, rec.minY, rec.minZ),
      new T.Vector3(rec.maxX, rec.maxY, rec.maxZ),
    );
    chunkGeo.boundingBox = box;
    const sphere = new T.Sphere();
    box.getBoundingSphere(sphere);
    chunkGeo.boundingSphere = sphere;
    const worldBox = box.clone().applyMatrix4(mesh.matrixWorld);

    const chunkMesh = new T.Mesh(chunkGeo, mesh.material);
    chunkMesh.name = `${mesh.name}#${key}`;
    chunkMesh.castShadow = mesh.castShadow;
    chunkMesh.receiveShadow = mesh.receiveShadow;
    chunkMesh.renderOrder = mesh.renderOrder;
    chunkMesh.matrixAutoUpdate = false;
    chunkMesh.matrixWorldAutoUpdate = false;
    chunkMesh.matrix.identity();
    chunkMesh.matrixWorld.copy(mesh.matrixWorld);
    group.add(chunkMesh);

    chunks.push({
      mesh: chunkMesh,
      geometry: chunkGeo,
      worldBox,
      coarseCount,
      fullCount: totalCount,
    });
  }

  const parent = mesh.parent;
  parent.add(group);
  parent.remove(mesh);

  let coarseApplied = false;
  return {
    setCoarse(wantCoarse) {
      const flag = Boolean(wantCoarse);
      if (flag === coarseApplied) return;
      coarseApplied = flag;
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        if (c.coarseCount < c.fullCount) {
          c.geometry.setDrawRange(0, flag ? c.coarseCount : Infinity);
        }
      }
    },
    cullFrustum(frustum) {
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        const empty = coarseApplied && c.coarseCount === 0;
        c.mesh.visible = !empty && frustum.intersectsBox(c.worldBox);
      }
    },
    dispose() {
      origGeo.dispose();
    },
  };
}

// Order one large ground mesh into west-to-east columns, then draw only the span
// between the first and last column in view. It stays one mesh and one draw, and
// no visible triangle changes. Shadow casters are left alone because the shadow
// pass can need ground that the camera cannot see.
function spanColumn(x) {
  if (x < -1024) return Math.floor((x + 1024) / 1024);
  if (x >= 1536) return 40 + Math.floor((x - 1536) / 1024);
  return Math.floor((x + 1024) / 64);
}
function createSurfaceSpan(mesh) {
  const geo = mesh?.geometry;
  const idxArr = geo?.index?.array;
  const posArr = geo?.attributes?.position?.array;
  if (!idxArr || !posArr || idxArr.length < 6000 || mesh.castShadow || geo.groups?.length > 0) return null;

  // Cells split each column north to south so distant hills get tight bounds.
  const triCount = (idxArr.length / 3) | 0;
  const cells = new Map();
  const cellOf = new Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const a = idxArr[t * 3] * 3, b = idxArr[t * 3 + 1] * 3, c = idxArr[t * 3 + 2] * 3;
    const column = spanColumn((posArr[a] + posArr[b] + posArr[c]) / 3);
    const cz = (posArr[a + 2] + posArr[b + 2] + posArr[c + 2]) / 3;
    const row = Math.abs(cz) < 1024 ? Math.floor(cz / 256) : Math.sign(cz) * (8 + Math.floor(Math.abs(cz) / 1024));
    const key = column * 4096 + row;
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { key, start: 0, count: 0, cursor: 0, box: new T.Box3() });
    cellOf[t] = cell;
    cell.count += 3;
    const { min, max } = cell.box;
    for (let j = 0; j < 3; j++) {
      const o = j === 0 ? a : j === 1 ? b : c;
      const x = posArr[o], y = posArr[o + 1], z = posArr[o + 2];
      if (x < min.x) min.x = x;
      if (y < min.y) min.y = y;
      if (z < min.z) min.z = z;
      if (x > max.x) max.x = x;
      if (y > max.y) max.y = y;
      if (z > max.z) max.z = z;
    }
  }
  const ordered = [...cells.values()].sort((a, b) => a.key - b.key);
  let offset = 0;
  for (const cell of ordered) {
    cell.start = cell.cursor = offset;
    offset += cell.count;
    cell.box.applyMatrix4(mesh.matrixWorld);
  }
  const sorted = new idxArr.constructor(idxArr.length);
  for (let t = 0; t < triCount; t++) {
    const cell = cellOf[t];
    for (let j = 0; j < 3; j++) sorted[cell.cursor++] = idxArr[t * 3 + j];
  }
  idxArr.set(sorted);
  geo.index.needsUpdate = true;

  return {
    cullFrustum(frustum) {
      let first = 0, last = ordered.length - 1;
      while (first <= last && !frustum.intersectsBox(ordered[first].box)) first++;
      while (last > first && !frustum.intersectsBox(ordered[last].box)) last--;
      if (first > last) geo.setDrawRange(0, 0);
      else geo.setDrawRange(ordered[first].start, ordered[last].start + ordered[last].count - ordered[first].start);
    },
  };
}

function createLandmarkDetailLod(mesh, rainTree = false) {
  const geo = mesh?.geometry;
  const idxAttr = geo?.index;
  const posAttr = geo?.attributes?.position;
  if (!idxAttr?.array || !posAttr?.array || idxAttr.count < 3000) return null;
  if (geo.groups && geo.groups.length > 0) return null;

  const idxArr = idxAttr.array;
  const posArr = posAttr.array;
  const triCount = (idxAttr.count / 3) | 0;
  // Isolated leaf triangles have unshared vertices. Keep the connected crown.
  const valence = rainTree ? new Uint16Array(posAttr.count) : null;
  if (valence) {
    for (let i = 0; i < idxAttr.count; i++) valence[idxArr[i]]++;
  }
  const buckets = new Uint8Array(triCount);
  const metrics = { nyUnit: 0, area: 0, minAlt: 0 };
  let c0 = 0;
  for (let t = 0; t < triCount; t++) {
    const base = t * 3;
    classifyIndexedTri(posArr, idxArr[base], idxArr[base + 1], idxArr[base + 2], metrics);
    const keep = rainTree
      ? metrics.area >= 0.45 && valence[idxArr[base]] >= 3 &&
        valence[idxArr[base + 1]] >= 3 && valence[idxArr[base + 2]] >= 3
      : metrics.nyUnit > 0.35
      ? (metrics.minAlt >= 0.14 && metrics.area >= 0.04)
      : (metrics.minAlt >= 0.22 && metrics.area >= 0.10);
    if (keep) {
      buckets[t] = 0;
      c0++;
    } else {
      buckets[t] = 1;
    }
  }
  if (c0 === 0 || triCount - c0 < 300) return null;

  const out = new idxArr.constructor(idxAttr.count);
  let p0 = 0, p1 = c0 * 3;
  for (let t = 0; t < triCount; t++) {
    const src = t * 3;
    const dst = buckets[t] === 0 ? (p0 += 3) - 3 : (p1 += 3) - 3;
    out[dst] = idxArr[src];
    out[dst + 1] = idxArr[src + 1];
    out[dst + 2] = idxArr[src + 2];
  }
  idxArr.set(out, 0);
  idxAttr.needsUpdate = true;

  const coarseCount = c0 * 3;
  let coarseActive = false;
  return {
    setCoarse(wantCoarse) {
      const flag = Boolean(wantCoarse);
      if (flag === coarseActive) return;
      coarseActive = flag;
      geo.setDrawRange(0, flag ? coarseCount : Infinity);
    },
    restore() {
      coarseActive = false;
      geo.setDrawRange(0, Infinity);
    },
  };
}

export function makeMapView(canvas, signal, options = {}) {
  if (signal?.aborted) {
    return {
      resize() {},
      render() {},
      project() { return null; },
      unproject() { return null; },
      dispose() {},
    };
  }
  function readNativeDpr() {
    return typeof globalThis.devicePixelRatio === 'number' && globalThis.devicePixelRatio > 0
      ? globalThis.devicePixelRatio
      : 1;
  }

  function readViewportSize() {
    const width = Math.max(1, Math.round(
      canvas?.clientWidth || (typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 0) || canvas?.width || 1,
    ));
    const height = Math.max(1, Math.round(
      canvas?.clientHeight || (typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 0) || canvas?.height || 1,
    ));
    return { width, height };
  }

  const initialSize = readViewportSize();
  const initialProfile = resolveViewportRenderProfile({
    width: initialSize.width,
    height: initialSize.height,
    nativeDpr: readNativeDpr(),
  });
  let compactViewport = initialProfile.compact;
  const shadowsEnabled = initialProfile.shadows;
  const shadowMapSize = initialProfile.shadowMapSize || SHADOW_MAP_SIZE;

  const ownsRenderer = !options.renderer;
  const renderer = options.renderer || new T.WebGLRenderer({
    canvas,
    antialias: initialProfile.antialias,
    alpha: false,
    powerPreference: 'high-performance',
  });

  const scene = new T.Scene();
  scene.background = new T.Color(0x88b9c9);
  const fog = new T.FogExp2(0x8ebcae, 0);
  scene.fog = fog;

  const rig = createMapCamera(floorAt, ground);
  const { camera } = rig;

  const sun = new T.DirectionalLight(0xffefd6, 2.45);
  sun.position.set(SUN_DIR_X, SUN_DIR_Y, SUN_DIR_Z);
  const hemi = new T.HemisphereLight(0xf2faff, 0xffead2, 1.78);
  scene.add(hemi, sun, sun.target);

  renderer.shadowMap.enabled = shadowsEnabled;
  renderer.shadowMap.type = initialProfile.shadowMapType;
  renderer.shadowMap.autoUpdate = false;
  if (shadowsEnabled) {
    sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    sun.shadow.normalBias = 0.045 * (SHADOW_MAP_SIZE / shadowMapSize);
    sun.shadow.bias = -0.00028;
  }
  sun.castShadow = shadowsEnabled;

  const sky = createSky();
  sky.frustumCulled = false;
  scene.add(sky);

  const built = typeof options.world === 'function'
    ? options.world(scene)
    : options.world || buildCampusWorld(scene, { includeStudents: false });
  const { world, scenery, places, trees, cells = [] } = built;
  const foliage = createMapFoliage(cells);
  const buildings = createBuildingDetail(scene);

  // Pre-warm building index partitioning on compact init so the first pan/wide frame
  // gets full structural coarse savings immediately without mid-gesture sorting stalls.
  if (compactViewport) {
    for (let k = 0; k < 10; k++) {
      buildings.update({ x: 32 + k * 24, z: -10, mpp: 2.3, interacting: true });
    }
    buildings.update({ interacting: false });
  }

  // Freeze static campus world transforms once so Three.js skips recursive matrix
  // recomputation across thousands of stationary building/scenery nodes per frame,
  // and index strictly subpixel thin-wire/pole meshes for conservative wide-view culling.
  const wideSubpixelMeshes = [];
  const gateDetailMeshes = [];
  const compactShadowPrunable = [];
  const landmarkLods = [];
  const dynamicRoots = new Set([hemi, sun, sun.target, sky]);
  scene.updateMatrixWorld(true);
  for (let i = 0; i < scene.children.length; i++) {
    const child = scene.children[i];
    if (dynamicRoots.has(child)) continue;
    child.traverse(obj => {
      if (obj.isMesh) {
        if (WIDE_SUBPIXEL_MESH_NAMES.has(obj.name)) {
          wideSubpixelMeshes.push(obj);
          if (obj.castShadow) {
            compactShadowPrunable.push({ mesh: obj, origCastShadow: true });
          }
        } else if (obj.name.startsWith('scenery:gate:') && !GATE_LANDMARK_MESH_NAMES.has(obj.name)) {
          gateDetailMeshes.push(obj);
          if (obj.castShadow) {
            compactShadowPrunable.push({ mesh: obj, origCastShadow: true });
          }
        } else if (compactViewport && LANDMARK_DETAIL_LOD_NAMES.has(obj.name)) {
          const lod = createLandmarkDetailLod(obj);
          if (lod) landmarkLods.push(lod);
        }
      }
      if (obj.name === 'Beach Garden banca' || obj.name === 'scenery:butterflies') return;
      obj.matrixAutoUpdate = false;
      obj.matrixWorldAutoUpdate = false;
    });
  }
  scene.matrixAutoUpdate = false;
  scene.matrixWorldAutoUpdate = false;

  // Keep the original desktop draw count. On compact contexts partition
  // giant ground surfaces into frustum-culled spatial tiles sharing
  // the original vertex buffers, with subpixel seam/crop detail buckets for mid/wide LOD.
  // Boundaries are aligned powers-of-two so outer tiles never wrap around inner regions.
  const surfaceChunks = [];
  const detailSurfaceChunks = [];
  const terrainMesh = scene.getObjectByName('Visca hillside and beach');
  const terrainChunked = compactViewport && chunkStaticSurface(terrainMesh, {
    tileKey(cx, cz) {
      if (cx >= -1024 && cx < 2048 && cz >= -1024 && cz < 1024) {
        return `c:${Math.floor(cx / 512)},${Math.floor(cz / 512)}`;
      }
      if (cx >= -4096 && cx < 4096 && cz >= -4096 && cz < 4096) {
        return `n:${Math.floor(cx / 1024)},${Math.floor(cz / 1024)}`;
      }
      return `r:${Math.floor(cx / 4096)},${Math.floor(cz / 4096)}`;
    },
  });
  if (terrainChunked) surfaceChunks.push(terrainChunked);

  const roadsMesh = scene.getObjectByName('Visca roads, walks and athletic ovals');
  const roadsChunked = compactViewport && chunkStaticSurface(roadsMesh, {
    tileKey: (cx, cz) => `${Math.floor(cx / 512)},${Math.floor(cz / 512)}`,
    isCoarse: (m) => m.minAlt >= 0.22 && m.area >= 0.08,
  });
  if (roadsChunked) {
    surfaceChunks.push(roadsChunked);
    detailSurfaceChunks.push(roadsChunked);
  }

  const plotsMesh = scene.getObjectByName('Visca research plots and ponds');
  const plotsChunked = compactViewport && chunkStaticSurface(plotsMesh, {
    tileKey: (cx, cz) => `${Math.floor(cx / 512)},${Math.floor(cz / 512)}`,
    isCoarse: (m) => Math.abs(m.nyUnit) > 0.5 && m.minAlt >= 0.22 && m.area >= 0.10,
  });
  if (plotsChunked) {
    surfaceChunks.push(plotsChunked);
    detailSurfaceChunks.push(plotsChunked);
  }
  const surfaceSpans = compactViewport
    ? []
    : [terrainMesh, roadsMesh, plotsMesh].map(createSurfaceSpan).filter(Boolean);

  // Index building block world AABBs for exact Box3 camera-frustum culling when shadows are off.
  const buildingBlocks = [];
  const buildingsGroup = scene.getObjectByName('Visca buildings');
  if (!shadowsEnabled && typeof buildingsGroup?.traverse === 'function') {
    buildingsGroup.traverse(obj => {
      // Base geometry alone cannot bound transformed instances or animated vertices.
      if (!obj?.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
      if (!obj.geometry?.attributes?.position) return;
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      if (!obj.geometry.boundingBox) return;
      const worldBox = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
      buildingBlocks.push({ mesh: obj, worldBox });
    });
  }
  const cullProjScreen = new T.Matrix4();
  const cullFrustum = new T.Frustum();

  // Pre-classify instanced scenery cells once to avoid regex work per frame.
  let ultraBlobGeo = null;
  let ultraRainGeo = null;
  const compactFoliageEntries = [];
  const cellMeta = cells.map(mesh => {
    const name = mesh.name || '';
    const isBlob = name.startsWith('scenery:blob|');
    const isRain = name.startsWith('scenery:rain|');
    const tier = /^scenery:(bloom|fern)\|/.test(name)
      ? 0
      : /^scenery:(shrub|shadow|pennant|pole|box|lanterns|parol)/.test(name)
        ? 1
        : /^scenery:trunk\|/.test(name)
          ? 2
          : /^scenery:palmTrunk[AB]\|/.test(name)
            ? 3
            : 4;
    if (tier < 4 && mesh.castShadow) {
      compactShadowPrunable.push({ mesh, origCastShadow: true });
    }
    if (mesh.isInstancedMesh && mesh.geometry && (isBlob || isRain)) {
      const ultraGeo = isBlob
        ? (ultraBlobGeo || (ultraBlobGeo = buildUltraBlobProxy()))
        : (ultraRainGeo || (ultraRainGeo = buildUltraRainProxy()));
      compactFoliageEntries.push({
        mesh,
        ultraGeo,
        foliageGeo: mesh.geometry,
        active: false,
      });
    }
    const origCount = mesh.isInstancedMesh ? mesh.count : 0;
    return {
      mesh,
      sphere: mesh.boundingSphere,
      tier,
      thinKind: isBlob ? 1 : isRain ? 2 : 0,
      origCount,
    };
  });

  function syncCompactShadowCasters(compact) {
    for (let i = 0; i < compactShadowPrunable.length; i++) {
      const entry = compactShadowPrunable[i];
      entry.mesh.castShadow = compact ? false : entry.origCastShadow;
    }
  }
  if (compactViewport) syncCompactShadowCasters(true);

  const rainTreeCrowns = [];
  const rainTreeShadows = [];
  for (const child of scene.children) {
    if (!child.isMesh || !child.geometry?.boundingSphere) continue;
    if (child.name.endsWith('rain trees')) {
      rainTreeCrowns.push(child);
      const lod = compactViewport && createLandmarkDetailLod(child, true);
      if (lod) landmarkLods.push(lod);
    } else if (child.name.endsWith('contact shadows')) {
      rainTreeShadows.push(child);
    }
  }

  const actorFactory = createActorFactory(scene);
  const now = typeof options.now === 'function' ? options.now : defaultNow;
  const governor = createQualityGovernor({ initialTier: options.initialPerfTier });
  let playerActor = null;
  let locationRing = null;
  let playerVisible = false;

  let disposed = false;
  let appliedWidth = 0;
  let appliedHeight = 0;
  let appliedDpr = 0;
  let appliedBufW = 0;
  let appliedBufH = 0;
  let lastNativeDpr = 0;
  let isInteracting = false;
  let hasRendered = false;

  let lastCullX = Infinity;
  let lastCullZ = Infinity;
  let lastCullMpp = -1;
  let lastCullProfile = -1;
  let wideViewLod = false;
  let compactMidLod = false;
  let ultraFoliageActive = false;
  let lastHideSubpixelMeshes = false;
  let lastHideGateDetails = false;
  const lodFrame = { x: 0, z: 0, mpp: 0, interacting: false };

  let hasPrevFrame = false;
  let prevRenderStart = -1;
  let prevFrameTime = NaN;
  let wasInteractiveRender = false;

  let lastSkyX = Infinity;
  let lastSkyY = Infinity;
  let lastSkyZ = Infinity;
  let lastSkyScale = -1;

  let shadowTierIndex = 1;
  let shadowReady = false;
  let lastSunX = Infinity;
  let lastSunZ = Infinity;

  function applyRendererSize(width, height, nextDpr) {
    const nextCompact = isCompactViewport(width, height);
    if (nextCompact !== compactViewport) {
      compactViewport = nextCompact;
      syncCompactShadowCasters(compactViewport);
      lastCullProfile = -1;
    }

    const sizeChanged = width !== appliedWidth || height !== appliedHeight;
    const nextBufW = Math.max(1, Math.floor(width * nextDpr));
    const nextBufH = Math.max(1, Math.floor(height * nextDpr));
    const bufChanged = nextBufW !== appliedBufW || nextBufH !== appliedBufH;

    if (!sizeChanged && !bufChanged) return false;

    if (sizeChanged) {
      rig.setSize(width, height);
      if (nextDpr !== appliedDpr) {
        renderer.setPixelRatio(nextDpr);
        appliedDpr = nextDpr;
      }
      renderer.setSize(width, height, false);
      appliedWidth = width;
      appliedHeight = height;
      appliedBufW = nextBufW;
      appliedBufH = nextBufH;
      return true;
    }

    // CSS size is unchanged; only internal pixel budget changed.
    // Three.js WebGLRenderer.setPixelRatio() updates the drawing buffer and viewport with
    // updateStyle=false, avoiding a redundant second backbuffer allocation and CSS mutation.
    if (nextDpr !== appliedDpr) {
      renderer.setPixelRatio(nextDpr);
      appliedDpr = nextDpr;
      appliedBufW = nextBufW;
      appliedBufH = nextBufH;
      return true;
    }
    return false;
  }

  function resize() {
    if (disposed) return;
    const { width, height } = readViewportSize();
    const nativeDpr = readNativeDpr();
    lastNativeDpr = nativeDpr;

    const targetDpr = computeAdaptivePixelRatio({
      width,
      height,
      nativeDpr,
      interacting: isInteracting,
      perfTier: governor.tier,
    });
    const cssChanged = width !== appliedWidth || height !== appliedHeight;
    applyRendererSize(width, height, targetDpr);
    if (cssChanged && hasRendered) rig.update(rig.state);
  }

  function restoreUltraFoliage() {
    if (!ultraFoliageActive) return;
    ultraFoliageActive = false;
    for (let i = 0; i < compactFoliageEntries.length; i++) {
      const entry = compactFoliageEntries[i];
      if (entry.active) {
        entry.mesh.geometry = entry.foliageGeo;
        entry.active = false;
      }
    }
  }

  function applyUltraFoliage() {
    if (ultraFoliageActive || compactFoliageEntries.length === 0) return;
    ultraFoliageActive = true;
    for (let i = 0; i < compactFoliageEntries.length; i++) {
      const entry = compactFoliageEntries[i];
      if (!entry.active) {
        entry.foliageGeo = entry.mesh.geometry;
        entry.mesh.geometry = entry.ultraGeo;
        entry.active = true;
      }
    }
  }

  function updateCells(x, z, mpp, viewSpan, distance, interacting, perfTier, wideLod, compact, compactMid) {
    const cullProfile = (compactMid ? 32 : 0) | (compact ? 16 : 0) | (wideLod ? 8 : 0) | (interacting ? 1 + perfTier : 0);
    const moved = Math.hypot(x - lastCullX, z - lastCullZ);
    const scaleDelta = lastCullMpp > 0 ? Math.abs(mpp - lastCullMpp) / lastCullMpp : Infinity;
    if (cullProfile === lastCullProfile && moved < Math.max(12, viewSpan * 0.06) && scaleDelta < 0.12) return;
    lastCullX = x;
    lastCullZ = z;
    lastCullMpp = mpp;
    lastCullProfile = cullProfile;

    const showMicro = !interacting && mpp <= 0.35;
    const showUnderstory = !interacting
      ? (compact ? mpp <= 0.45 : mpp <= 1.2)
      : compact
        ? perfTier === 0 && mpp <= 0.18
        : perfTier === 0
          ? mpp <= 0.45
          : mpp <= 0.16;
    const showBroadleafTrunks = !compact || (!wideLod && !compactMid && (!interacting || mpp < 0.55));
    const showPalmTrunks = !compact || (!wideLod && (!interacting || mpp < 1.15));
    const microReach = Math.min(130, Math.max(85, viewSpan * 0.6));
    const understoryReach = !interacting
      ? Math.max(260, viewSpan * 0.9)
      : perfTier === 0
        ? Math.max(180, viewSpan * 0.7)
        : Math.max(110, viewSpan * 0.55);
    const treeReach = compact && interacting
      ? perfTier === 0
        ? Math.min(1150, Math.max(240, viewSpan * 0.62 + distance * 0.24))
        : Math.min(950, Math.max(200, viewSpan * 0.54 + distance * 0.20))
      : Math.min(3200, Math.max(420, viewSpan * 1.15 + distance * 0.75));
    const thinCompactForest = compact && (wideLod || compactMid || (interacting && mpp >= 0.45));

    for (let i = 0; i < cellMeta.length; i++) {
      const { mesh, sphere, tier, thinKind, origCount } = cellMeta[i];
      if (tier === 0) {
        if (!showMicro) {
          mesh.visible = false;
        } else {
          const dx = sphere.center.x - x;
          const dz = sphere.center.z - z;
          const maxR = sphere.radius + microReach;
          mesh.visible = dx * dx + dz * dz < maxR * maxR;
        }
      } else if (tier === 1) {
        if (!showUnderstory) {
          mesh.visible = false;
        } else {
          const dx = sphere.center.x - x;
          const dz = sphere.center.z - z;
          const maxR = sphere.radius + understoryReach;
          mesh.visible = dx * dx + dz * dz < maxR * maxR;
        }
      } else if (tier === 2 && !showBroadleafTrunks) {
        mesh.visible = false;
      } else if (tier === 3 && !showPalmTrunks) {
        mesh.visible = false;
      } else {
        const dx = sphere.center.x - x;
        const dz = sphere.center.z - z;
        const distSq = dx * dx + dz * dz;
        const reach = (thinKind === 2 && compact && interacting && wideLod)
          ? Math.min(treeReach, 750)
          : treeReach;
        const maxR = sphere.radius + reach;
        mesh.visible = distSq < maxR * maxR;
        if (thinKind > 0 && origCount > 0) {
          if (mesh.visible && thinCompactForest) {
            const dist = Math.sqrt(distSq);
            let density = 1;
            if (dist > 950) density = thinKind === 1 ? 0.25 : 0.4;
            else if (dist > 520) density = thinKind === 1 ? 0.45 : 0.6;
            else if (wideLod && thinKind === 1) density = interacting ? 0.65 : 0.78;
            mesh.count = density < 1 ? Math.max(1, Math.round(origCount * density)) : origCount;
          } else if (mesh.count !== origCount) {
            mesh.count = origCount;
          }
        }
      }
    }
  }

  function updateSun(x, z, viewSpan, interacting, wideLod, compact) {
    if (!shadowsEnabled) return;
    const wantHalf = viewSpan * 0.42;
    let nextIndex = shadowTierIndex;
    while (nextIndex < SHADOW_TIERS.length - 1 && wantHalf > SHADOW_TIERS[nextIndex] * 1.35) nextIndex++;
    while (nextIndex > 0 && wantHalf < SHADOW_TIERS[nextIndex - 1] * 0.85) nextIndex--;

    const half = SHADOW_TIERS[nextIndex];
    const texel = (2 * half) / shadowMapSize;
    const sx = Math.round(x / texel) * texel;
    const sz = Math.round(z / texel) * texel;
    const tierChanged = nextIndex !== shadowTierIndex;
    const moved = Math.hypot(sx - lastSunX, sz - lastSunZ);
    const moveTolerance = wideLod
      ? half * (compact ? 0.65 : 0.6)
      : half * (compact ? 0.45 : 0.35);

    if (shadowReady && !tierChanged && moved <= moveTolerance) return;
    // Defer shadow-map depth passes while actively interacting; keep the cached shadow
    // frustum aligned until settled so moving frames avoid full shadow-pass spikes.
    if (interacting && shadowReady) return;

    shadowTierIndex = nextIndex;
    shadowReady = true;
    lastSunX = sx;
    lastSunZ = sz;

    const sy = floorAt(sx, sz);
    const sunDist = Math.max(220, half * 1.8);
    sun.target.position.set(sx, sy, sz);
    sun.position.set(sx + SUN_DIR_X * sunDist, sy + SUN_DIR_Y * sunDist, sz + SUN_DIR_Z * sunDist);
    sun.target.updateMatrixWorld(true);
    sun.updateMatrixWorld(true);

    const sc = sun.shadow.camera;
    sc.left = -half;
    sc.right = half;
    sc.top = half;
    sc.bottom = -half;
    sc.near = 1;
    sc.far = sunDist * 2.6 + 320;
    sc.updateProjectionMatrix();

    const scaleRatio = Math.max(1, half / 48);
    sun.shadow.normalBias = 0.045 * scaleRatio * (SHADOW_MAP_SIZE / shadowMapSize);
    sun.shadow.bias = -0.00028 * Math.sqrt(scaleRatio);
    renderer.shadowMap.needsUpdate = true;
  }

  function updatePlayer(player, dt, time, fallbackX, fallbackZ) {
    if (!player) {
      if (playerVisible) {
        playerActor?.visible(false);
        if (locationRing) locationRing.group.visible = false;
        playerVisible = false;
      }
      return;
    }
    if (!playerActor) {
      playerActor = actorFactory.actor(CARABAO_LOOK);
      locationRing = createLocationRing();
      scene.add(locationRing.group);
    }
    const px = finite(player.x, fallbackX);
    const pz = finite(player.z, fallbackZ);
    const pyaw = finite(player.yaw, 0);
    const pspeed = Math.max(0, finite(player.speed, 0));
    const pair = Math.max(0, finite(player.air, 0));

    if (!playerVisible) {
      playerActor.snap(pyaw);
      playerActor.visible(true);
      locationRing.group.visible = true;
      playerVisible = true;
    }
    playerActor.draw({ x: px, z: pz, yaw: pyaw, speed: pspeed, air: pair }, dt, time, false);
    locationRing.update(px, pz, floorAt(px, pz) + 0.06, time, player.accuracy);
    playerActor.root.updateMatrixWorld(true);
    playerActor.shadow.updateMatrixWorld(true);
    locationRing.group.updateMatrixWorld(true);
  }

  function render(frame = {}) {
    if (disposed) return;

    const frameStart = now();
    const interacting = frame.interacting === true;
    isInteracting = interacting;

    const cw = canvas?.clientWidth ? Math.round(canvas.clientWidth) : appliedWidth;
    const ch = canvas?.clientHeight ? Math.round(canvas.clientHeight) : appliedHeight;
    const nativeDpr = readNativeDpr();
    const targetDpr = computeAdaptivePixelRatio({
      width: cw || 1,
      height: ch || 1,
      nativeDpr,
      interacting,
      perfTier: governor.tier,
    });
    if (cw !== appliedWidth || ch !== appliedHeight || nativeDpr !== lastNativeDpr || targetDpr !== appliedDpr) {
      lastNativeDpr = nativeDpr;
      applyRendererSize(cw || 1, ch || 1, targetDpr);
    }

    const rawDt = finite(frame.dt, 0);
    const dt = clamp(rawDt, 0, 0.1);
    const time = finite(frame.time, 0);

    // Account for worker/GPU flush time spent outside view.render() (e.g. transferToImageBitmap)
    // when main-thread frames were coalesced while waiting on the previous render.
    let workerWaitMs = 0;
    if (interacting && hasPrevFrame && prevRenderStart >= 0) {
      const wallElapsedMs = frameStart - prevRenderStart;
      const simDeltaMs = Number.isFinite(frame.time) && Number.isFinite(prevFrameTime)
        ? (frame.time - prevFrameTime) * 1000
        : 0;
      const rawDtMs = rawDt > 0 ? rawDt * 1000 : 0;
      const coalesced = rawDtMs > 0
        ? simDeltaMs > Math.max(rawDtMs * 1.25, rawDtMs + 4)
        : (wasInteractiveRender && simDeltaMs > 20);
      if (
        coalesced &&
        wallElapsedMs > 0 &&
        wallElapsedMs <= MAX_VALID_GAP_MS &&
        wallElapsedMs >= simDeltaMs * 0.75
      ) {
        workerWaitMs = Math.max(simDeltaMs, wallElapsedMs);
      }
    }

    const st = rig.update(frame);
    hasRendered = true;

    fog.density = st.fogDensity;

    sky.visible = st.skyVisible;
    if (sky.visible) {
      sky.material.uniforms.uTime.value = time;
      const skyScale = Math.max(2800, st.far * 0.65, st.viewSpan * 1.6) / 2800;
      const cp = camera.position;
      if (cp.x !== lastSkyX || cp.y !== lastSkyY || cp.z !== lastSkyZ || skyScale !== lastSkyScale) {
        lastSkyX = cp.x;
        lastSkyY = cp.y;
        lastSkyZ = cp.z;
        lastSkyScale = skyScale;
        sky.position.copy(cp);
        sky.scale.setScalar(skyScale);
        sky.updateMatrixWorld(true);
      }
    }

    wideViewLod = resolveWideViewLod(st.mpp, wideViewLod);
    compactMidLod = compactViewport ? resolveCompactMidLod(st.mpp, compactMidLod) : false;
    const hideSubpixelMeshes = wideViewLod || compactMidLod || (interacting && st.mpp >= (compactViewport ? 0.55 : 1.15));
    if (hideSubpixelMeshes !== lastHideSubpixelMeshes) {
      lastHideSubpixelMeshes = hideSubpixelMeshes;
      for (let i = 0; i < wideSubpixelMeshes.length; i++) {
        wideSubpixelMeshes[i].visible = !hideSubpixelMeshes;
      }
    }
    const hideGateDetails = compactViewport && (compactMidLod || (interacting && st.mpp >= 0.45));
    if (hideGateDetails !== lastHideGateDetails) {
      lastHideGateDetails = hideGateDetails;
      for (let i = 0; i < gateDetailMeshes.length; i++) {
        gateDetailMeshes[i].visible = !hideGateDetails;
      }
    }

    const coarseGround = compactViewport && (compactMidLod || (interacting && st.mpp >= 0.4));
    for (let i = 0; i < detailSurfaceChunks.length; i++) {
      detailSurfaceChunks[i].setCoarse(coarseGround);
    }
    if (surfaceChunks.length > 0 || surfaceSpans.length > 0 || (!shadowsEnabled && buildingBlocks.length > 0)) {
      cullProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      cullFrustum.setFromProjectionMatrix(cullProjScreen);
      for (let i = 0; i < surfaceChunks.length; i++) {
        surfaceChunks[i].cullFrustum(cullFrustum);
      }
      for (let i = 0; i < surfaceSpans.length; i++) {
        surfaceSpans[i].cullFrustum(cullFrustum);
      }
      if (!shadowsEnabled) {
        for (let i = 0; i < buildingBlocks.length; i++) {
          const blk = buildingBlocks[i];
          blk.mesh.visible = cullFrustum.intersectsBox(blk.worldBox);
        }
      }
    }
    for (let i = 0; i < landmarkLods.length; i++) {
      landmarkLods[i].setCoarse(coarseGround);
    }

    updateCells(st.x, st.z, st.mpp, st.viewSpan, st.distance, interacting, governor.tier, wideViewLod, compactViewport, compactMidLod);
    lodFrame.x = st.x;
    lodFrame.z = st.z;
    lodFrame.mpp = compactViewport && !wideViewLod && (compactMidLod || (interacting && st.mpp > 0.22))
      ? st.mpp * 1.6
      : st.mpp;
    lodFrame.interacting = interacting || wideViewLod || compactMidLod;

    // The lightweight canopy replaces the normal foliage LOD until close zoom.
    // Avoid swapping every tree cell's geometry twice on each camera update.
    if (compactViewport && (compactMidLod || (interacting && st.mpp >= 0.45))) {
      if (!ultraFoliageActive) foliage.update(lodFrame);
      applyUltraFoliage();
    } else {
      restoreUltraFoliage();
      foliage.update(lodFrame);
    }
    buildings.update(lodFrame);
    updateSun(st.x, st.z, st.viewSpan, interacting, wideViewLod, compactViewport);

    const canopyReach = compactViewport && interacting
      ? Math.max(480, st.viewSpan * 0.95)
      : Math.max(720, st.viewSpan * 1.15);
    trees?.update(dt, time, st.x, st.z, canopyReach);
    for (let i = 0; i < rainTreeCrowns.length; i++) {
      const m = rainTreeCrowns[i];
      const { center, radius } = m.geometry.boundingSphere;
      m.visible = Math.hypot(st.x - center.x, st.z - center.z) - radius < canopyReach;
    }
    if (st.mpp > 0.45 || (interacting && (st.mpp > (compactViewport ? 0.12 : 0.2) || governor.tier > 0))) {
      for (let i = 0; i < rainTreeShadows.length; i++) rainTreeShadows[i].visible = false;
    }

    world?.update(dt, time, st.x, st.z);
    scenery?.update(dt, time, st.x, st.z, true);
    places?.update(dt, time, st.x, st.z, true);
    updatePlayer(frame.player || null, dt, time, st.x, st.z);

    renderer.render(scene, camera);
    const renderMs = Math.max(0, now() - frameStart);
    hasPrevFrame = true;
    prevRenderStart = frameStart;
    prevFrameTime = Number.isFinite(frame.time) ? frame.time : NaN;
    wasInteractiveRender = interacting;
    governor.recordFrame({
      interacting,
      dtMs: rawDt * 1000,
      renderMs,
      waitMs: workerWaitMs,
    });
  }

  function project(x, z, lift = 2) {
    if (disposed) return null;
    return rig.project(x, z, lift);
  }

  function unproject(px, py) {
    if (disposed) return null;
    return rig.unproject(px, py);
  }

  function resetPlayer() {
    playerActor?.remove();
    playerActor = null;
    locationRing?.dispose();
    locationRing = null;
    playerVisible = false;
    hasPrevFrame = false;
    prevRenderStart = -1;
    prevFrameTime = NaN;
    wasInteractiveRender = false;
    // Worker re-entries begin interactively; keep resize aligned and clear stale streaks
    // while preserving the learned perf tier across repeated entries.
    isInteracting = true;
    governor.recordFrame({ interacting: false });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener('abort', dispose);
    if (typeof globalThis.window?.removeEventListener === 'function') {
      globalThis.window.removeEventListener('resize', resize);
    }
    resetPlayer();
    restoreUltraFoliage();
    ultraBlobGeo?.dispose();
    ultraRainGeo?.dispose();
    ultraBlobGeo = null;
    ultraRainGeo = null;
    for (let i = 0; i < cellMeta.length; i++) {
      const { mesh, origCount } = cellMeta[i];
      if (origCount > 0) mesh.count = origCount;
    }
    for (let i = 0; i < landmarkLods.length; i++) landmarkLods[i].restore();
    for (let i = 0; i < buildingBlocks.length; i++) buildingBlocks[i].mesh.visible = true;
    for (let i = 0; i < surfaceChunks.length; i++) surfaceChunks[i].dispose();
    foliage.dispose();
    buildings.dispose();
    disposeWorld(scene, { trees, scenery, sun });
    actorFactory.disposeShared();
    if (ownsRenderer) {
      renderer.dispose();
      renderer.forceContextLoss?.();
    } else {
      renderer.dispose?.();
    }
  }

  resize();
  rig.update({ x: 24, z: -10, mpp: 0.5, bearing: 0, tilt: 0 });
  if (typeof globalThis.window?.addEventListener === 'function') {
    globalThis.window.addEventListener('resize', resize, signal ? { signal } : undefined);
  }
  signal?.addEventListener('abort', dispose, { once: true });

  return { resize, render, project, unproject, resetPlayer, dispose };
}
