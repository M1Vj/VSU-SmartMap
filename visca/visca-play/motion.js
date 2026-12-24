/**
 * Pure ES-module campus locomotion and 2D collision physics for VSU Visca.
 * Zero rendering or DOM dependencies.
 */

import {
  ELEVATION_GRID,
  VSU_COASTLINE,
  VSU_LANDMARKS,
  getCoastlineX,
} from '../campus-3d-command/vsu_campus_data.js';
import {solidFootprints,VSU_GATES} from './sites.js';
import {GATEWAY_SOLIDS} from './gateway-plan.js';

export const PLAYER_RADIUS = 0.5;
export const WALK_SPEED = 7;
export const SPRINT_SPEED = 16;
export const SPAWN_POINT = Object.freeze({ x: 24, z: -10 });

const ACCEL_RATE = 10;
const BRAKE_RATE = 12;
const STOP_EPS = 0.01;
const JUMP_VELOCITY = 8.2;
const GRAVITY = 22;

const MAX_DT = 1.0;
const MAX_STEP_DT = 1 / 60;
const MAX_MOVE_STEP = 0.2;
const RESOLVE_EPS = 1e-3;
const RESOLVE_ITERS = 4;
const CELL_SIZE = 32;
const CELL_PAD = PLAYER_RADIUS + 0.5;
const COAST_QUERY_BAND = 2.0;

const OPEN_FIELD_CATEGORIES = new Set([
  'oval',
  'lower-oval',
  'field',
  'open',
  'park',
  'garden',
  'court',
  'beach',
  'plaza',
  'lawn',
  'pitch',
  'track',
  'meadow',
  'pool',
  'creek',
]);

function computeWorldBounds() {
  let minX = ELEVATION_GRID.minX;
  let maxX = ELEVATION_GRID.maxX;
  let minZ = ELEVATION_GRID.minZ;
  let maxZ = ELEVATION_GRID.maxZ;

  for (let i = 0; i < VSU_COASTLINE.length; i += 1) {
    const [cx, cz] = VSU_COASTLINE[i];
    if (cz >= minZ && cz <= maxZ && cx - 12 < minX) {
      minX = Math.floor(cx - 12);
    }
  }

  for (let i = 0; i < VSU_LANDMARKS.length; i += 1) {
    const lm = VSU_LANDMARKS[i];
    const hw = Number.isFinite(lm.width) ? lm.width * 0.5 : 0;
    const hd = Number.isFinite(lm.depth) ? lm.depth * 0.5 : 0;
    if (lm.x - hw - 10 < minX) minX = Math.floor(lm.x - hw - 10);
    if (lm.x + hw + 10 > maxX) maxX = Math.ceil(lm.x + hw + 10);
    if (lm.z - hd - 10 < minZ) minZ = Math.floor(lm.z - hd - 10);
    if (lm.z + hd + 10 > maxZ) maxZ = Math.ceil(lm.z + hd + 10);
  }

  return Object.freeze({ minX, maxX, minZ, maxZ });
}

export const WORLD_BOUNDS = computeWorldBounds();

function isOpenFieldEntry(entry) {
  if (!entry || !Array.isArray(entry.pts) || entry.pts.length < 3) return true;
  const cat = String(entry.category || entry.kind || '').toLowerCase();
  if (OPEN_FIELD_CATEGORIES.has(cat)) return true;
  if (entry.height !== undefined && (!Number.isFinite(entry.height) || entry.height <= 0)) {
    return true;
  }
  return false;
}

function buildColliderIndex() {
  const colliders = [];

  // Offsets are [x, z, half width, half depth], or [x, z, radius] when round.
  const lowerGate = [[0,0,2.15,.85],...[-1,1].flatMap(s =>
    [[s*2.26,1.45,.09,1.45],[s*7.55,1.45,.09,1.45],[s*7.78,0,.16,.23],[s*9.85,0,.16,.23]])];
  const gates = Object.values(VSU_GATES).flatMap(g =>
    (g.id==='upper-main'?GATEWAY_SOLIDS:lowerGate).map(([x,z,w,d],i)=>({
      id:g.id+'-'+i,
      pts:(d?[[-w,-d],[w,-d],[w,d],[-w,d]]:Array.from({length:16},(_,k)=>
        [w*Math.cos(k*Math.PI/8),w*Math.sin(k*Math.PI/8)])).map(([u,v])=>[
        g.archPos.x+(x+u)*g.rightX-(z+v)*g.dirX,
        g.archPos.z+(x+u)*g.rightZ-(z+v)*g.dirZ])
    })));
  const monument = VSU_LANDMARKS.find(p=>p.id==='search-for-truth');
  const plinth = {id:monument.id,pts:[[-1.44,-1.03],[1.44,-1.03],[1.44,1.03],[-1.44,1.03]]
    .map(([x,z])=>[monument.x+.506*x-.862*z,monument.z+.862*x+.506*z])};
  const pool = VSU_LANDMARKS.find(p=>p.id==='frog-fountain');
  const basin = {id:pool.id,pts:Array.from({length:24},(_,i)=>[
    pool.x+2.45*Math.cos(i*Math.PI/12),pool.z+2.45*Math.sin(i*Math.PI/12)])};
  const pond={id:'convention-pond',pts:Array.from({length:24},(_,i)=>[
    -52+1.54*Math.cos(i*Math.PI/12),280+1.54*Math.sin(i*Math.PI/12)])};
  for (const b of [...solidFootprints, ...gates, plinth, basin, pond]) {
    if (isOpenFieldEntry(b)) continue;

    const pts = b.pts;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let k = 0; k < pts.length; k += 1) {
      const px = pts[k][0];
      const pz = pts[k][1];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }

    colliders.push({
      id: b.id,
      pts,
      minX: minX - PLAYER_RADIUS,
      maxX: maxX + PLAYER_RADIUS,
      minZ: minZ - PLAYER_RADIUS,
      maxZ: maxZ + PLAYER_RADIUS,
      gridMinX: minX - CELL_PAD,
      gridMaxX: maxX + CELL_PAD,
      gridMinZ: minZ - CELL_PAD,
      gridMaxZ: maxZ + CELL_PAD,
    });
  }

  const originX = WORLD_BOUNDS.minX;
  const originZ = WORLD_BOUNDS.minZ;
  const cols = Math.ceil((WORLD_BOUNDS.maxX - originX) / CELL_SIZE) + 1;
  const rows = Math.ceil((WORLD_BOUNDS.maxZ - originZ) / CELL_SIZE) + 1;
  const cells = new Array(cols * rows).fill(null);

  for (let i = 0; i < colliders.length; i += 1) {
    const c = colliders[i];
    const gx0 = Math.max(0, Math.floor((c.gridMinX - originX) / CELL_SIZE));
    const gx1 = Math.min(cols - 1, Math.floor((c.gridMaxX - originX) / CELL_SIZE));
    const gz0 = Math.max(0, Math.floor((c.gridMinZ - originZ) / CELL_SIZE));
    const gz1 = Math.min(rows - 1, Math.floor((c.gridMaxZ - originZ) / CELL_SIZE));

    for (let gz = gz0; gz <= gz1; gz += 1) {
      const rowOffset = gz * cols;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const idx = rowOffset + gx;
        let bucket = cells[idx];
        if (!bucket) {
          bucket = [];
          cells[idx] = bucket;
        }
        bucket.push(c);
      }
    }
  }

  return { colliders, cells, cols, rows, originX, originZ };
}

const INDEX = buildColliderIndex();
const RADIUS_SQ = PLAYER_RADIUS * PLAYER_RADIUS;
const jumpLatch = new WeakMap();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = 0;
  if (lenSq > 0) {
    t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = ax + t * dx;
  const cz = az + t * dz;
  const ex = px - cx;
  const ez = pz - cz;
  return { cx, cz, distSq: ex * ex + ez * ez, dx, dz };
}

function closestPointOnPolygon(px, pz, pts) {
  let bestDistSq = Infinity;
  let bestCx = pts[0][0];
  let bestCz = pts[0][1];
  let bestDx = 1;
  let bestDz = 0;

  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const res = closestPointOnSegment(px, pz, pts[j][0], pts[j][1], pts[i][0], pts[i][1]);
    if (res.distSq < bestDistSq) {
      bestDistSq = res.distSq;
      bestCx = res.cx;
      bestCz = res.cz;
      bestDx = res.dx;
      bestDz = res.dz;
    }
  }

  return { cx: bestCx, cz: bestCz, distSq: bestDistSq, dx: bestDx, dz: bestDz };
}

function findCoastSegmentIndex(z) {
  const c = VSU_COASTLINE;
  const lastSeg = c.length - 2;
  if (z <= c[0][1]) return 0;
  if (z >= c[c.length - 1][1]) return lastSeg;
  let lo = 0;
  let hi = c.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c[mid][1] <= z) lo = mid;
    else hi = mid;
  }
  return Math.min(lo, lastSeg);
}

function nearestCoastlinePoint(x, z, fullScan = false) {
  const c = VSU_COASTLINE;
  const segIdx = findCoastSegmentIndex(z);
  const start = fullScan ? 0 : Math.max(0, segIdx - 2);
  const end = fullScan ? c.length - 2 : Math.min(c.length - 2, segIdx + 2);

  let bestDistSq = Infinity;
  let bestCx = c[segIdx][0];
  let bestCz = c[segIdx][1];
  let bestDx = 0;
  let bestDz = 1;

  for (let i = start; i <= end; i += 1) {
    const res = closestPointOnSegment(x, z, c[i][0], c[i][1], c[i + 1][0], c[i + 1][1]);
    if (fullScan && (res.cz < WORLD_BOUNDS.minZ || res.cz > WORLD_BOUNDS.maxZ)) continue;
    if (res.distSq < bestDistSq) {
      bestDistSq = res.distSq;
      bestCx = res.cx;
      bestCz = res.cz;
      bestDx = res.dx;
      bestDz = res.dz;
    }
  }

  return { cx: bestCx, cz: bestCz, distSq: bestDistSq, dx: bestDx, dz: bestDz };
}

function getBucket(x, z) {
  const gx = Math.floor((x - INDEX.originX) / CELL_SIZE);
  const gz = Math.floor((z - INDEX.originZ) / CELL_SIZE);
  if (gx < 0 || gx >= INDEX.cols || gz < 0 || gz >= INDEX.rows) return null;
  return INDEX.cells[gz * INDEX.cols + gx];
}

function hitsCollider(x, z, c) {
  if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) return false;
  if (pointInPolygon(x, z, c.pts)) return true;
  for (let i = 0, j = c.pts.length - 1; i < c.pts.length; j = i++) {
    const res = closestPointOnSegment(x, z, c.pts[j][0], c.pts[j][1], c.pts[i][0], c.pts[i][1]);
    if (res.distSq <= RADIUS_SQ) return true;
  }
  return false;
}

/**
 * Returns true if a player of radius ~0.5m can stand at world coordinate (x, z).
 * Enforces mapped campus bounds, coastline clearance, and solid building footprints
 * (excluding open fields/ovals) via uniform spatial-grid indexing.
 */
export function canStand(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (
    x < WORLD_BOUNDS.minX ||
    x > WORLD_BOUNDS.maxX ||
    z < WORLD_BOUNDS.minZ ||
    z > WORLD_BOUNDS.maxZ
  ) {
    return false;
  }

  const coastX = getCoastlineX(z);
  if (x <= coastX + PLAYER_RADIUS) return false;
  if (x < coastX + COAST_QUERY_BAND) {
    const coast = nearestCoastlinePoint(x, z);
    if (coast.distSq <= RADIUS_SQ) return false;
  }

  const bucket = getBucket(x, z);
  if (!bucket) return true;

  for (let i = 0; i < bucket.length; i += 1) {
    if (hitsCollider(x, z, bucket[i])) return false;
  }

  return true;
}

function outwardPolygonNormal(x, z, hit, inside, pts) {
  const dist = Math.sqrt(hit.distSq);
  if (dist > 1e-9) {
    const sign = inside ? -1 : 1;
    return {
      nx: (sign * (x - hit.cx)) / dist,
      nz: (sign * (z - hit.cz)) / dist,
      dist,
    };
  }
  const edgeLen = Math.hypot(hit.dx, hit.dz);
  if (edgeLen > 1e-9) {
    let nx = hit.dz / edgeLen;
    let nz = -hit.dx / edgeLen;
    if (pointInPolygon(hit.cx + nx * 0.05, hit.cz + nz * 0.05, pts)) {
      nx = -nx;
      nz = -nz;
    }
    return { nx, nz, dist: 0 };
  }
  return { nx: 1, nz: 0, dist: 0 };
}

/**
 * Finds the nearest valid standable { x, z } position close to the requested point.
 */
export function nearestOpen(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return { x: SPAWN_POINT.x, z: SPAWN_POINT.z };
  }
  if (canStand(x, z)) return { x, z };

  const z0 = clamp(z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
  let x0 = clamp(x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);

  const coastX = getCoastlineX(z0);
  if (x0 < coastX + COAST_QUERY_BAND) {
    const coast = nearestCoastlinePoint(x0, z0, x0 <= coastX);
    if (x0 <= coastX || coast.distSq <= RADIUS_SQ) {
      const segLen = Math.hypot(coast.dx, coast.dz) || 1;
      let nx = coast.dz / segLen;
      let nz = -coast.dx / segLen;
      if (x0 > coastX && coast.distSq > 1e-9) {
        const d = Math.sqrt(coast.distSq);
        nx = (x0 - coast.cx) / d;
        nz = (z0 - coast.cz) / d;
      }
      const cx = clamp(coast.cx + nx * (PLAYER_RADIUS + 0.05), WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
      const cz = clamp(coast.cz + nz * (PLAYER_RADIUS + 0.05), WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
      if (canStand(cx, cz)) return { x: cx, z: cz };
      x0 = Math.max(x0, coastX + PLAYER_RADIUS + 0.5);
    }
  }

  if (canStand(x0, z0)) return { x: x0, z: z0 };

  let bestX = SPAWN_POINT.x;
  let bestZ = SPAWN_POINT.z;
  let bestDistSq = Infinity;

  const tryCandidate = (cx, cz) => {
    if (!canStand(cx, cz)) return false;
    const d2 = (cx - x) * (cx - x) + (cz - z) * (cz - z);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestX = cx;
      bestZ = cz;
    }
    return true;
  };

  // Direct perimeter projection out of any blocking building polygon(s)
  const bucket = getBucket(x0, z0);
  if (bucket) {
    for (let i = 0; i < bucket.length; i += 1) {
      const c = bucket[i];
      if (!hitsCollider(x0, z0, c)) continue;
      const inside = pointInPolygon(x0, z0, c.pts);
      const hit = closestPointOnPolygon(x0, z0, c.pts);
      const { nx, nz } = outwardPolygonNormal(x0, z0, hit, inside, c.pts);
      const push = PLAYER_RADIUS + 0.05;
      tryCandidate(hit.cx + nx * push, hit.cz + nz * push);
      tryCandidate(hit.cx + nx * (push + 0.5), hit.cz + nz * (push + 0.5));
    }
  }

  // Concentric ring search for multi-building corners, pinches, or tight escapes
  const maxRing = Number.isFinite(bestDistSq) ? Math.min(160, Math.sqrt(bestDistSq) + 1) : 160;
  let r = 0.5;
  while (r <= maxRing) {
    const steps = r <= 4 ? 16 : r <= 16 ? 24 : 36;
    const angleStep = (Math.PI * 2) / steps;
    let foundOnRing = false;
    for (let k = 0; k < steps; k += 1) {
      const a = k * angleStep;
      const cx = x0 + Math.cos(a) * r;
      const cz = z0 + Math.sin(a) * r;
      if (tryCandidate(cx, cz)) foundOnRing = true;
    }
    if (foundOnRing && Number.isFinite(bestDistSq)) {
      // Binary-refine along the winning ray to hug the boundary closely
      let lo = Math.max(0, r - (r <= 4 ? 0.5 : r <= 16 ? 1.0 : 2.0));
      let hi = Math.hypot(bestX - x0, bestZ - z0);
      if (hi > 1e-6) {
        const ux = (bestX - x0) / hi;
        const uz = (bestZ - z0) / hi;
        for (let iter = 0; iter < 6; iter += 1) {
          const mid = (lo + hi) * 0.5;
          if (tryCandidate(x0 + ux * mid, z0 + uz * mid)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
      }
      break;
    }
    r += r < 4 ? 0.5 : r < 16 ? 1.0 : r < 48 ? 2.0 : 4.0;
  }

  return { x: bestX, z: bestZ };
}

/**
 * Finds where Walk should begin: nearestOpen, unless a walker placed there
 * would be shut in between buildings. Then the closest spot with a way out.
 */
export function walkStart(x, z) {
  const open = nearestOpen(x, z);
  const shut = new Set();
  const cell = (i, j) => i * 10000 + j;
  const stands = (i, j) => canStand(open.x + i / 8, open.z + j / 8);
  // Flood outward in fine steps, so a tight but passable alley still counts as
  // a way out. Sealed gaps hold under 10 m2; stop at 16 m2.
  const canLeave = (i, j) => {
    const seen = new Set([cell(i, j)]);
    for (const key of seen) {
      if (seen.size > 1024) return true;
      const u = Math.round(key / 10000);
      const v = key - u * 10000;
      for (const [p, q] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) {
        if (!seen.has(cell(p, q)) && stands(p, q)) seen.add(cell(p, q));
      }
    }
    for (const key of seen) shut.add(key);
    return false;
  };

  if (canLeave(0, 0)) return open;
  for (let r = 4; r <= 320; r += 4) {
    for (let k = 0; k < 32; k += 1) {
      const i = Math.round(r * Math.cos(k * Math.PI / 16));
      const j = Math.round(r * Math.sin(k * Math.PI / 16));
      if (shut.has(cell(i, j)) || !stands(i, j)) continue;
      if (canLeave(i, j)) return { x: open.x + i / 8, z: open.z + j / 8 };
    }
  }
  return open;
}

function projectVelocity(player, nx, nz) {
  const vn = player.vx * nx + player.vz * nz;
  if (vn < 0) {
    player.vx -= vn * nx;
    player.vz -= vn * nz;
  }
}

function resolvePosition(px, pz, player) {
  let x = px;
  let z = pz;

  for (let iter = 0; iter < RESOLVE_ITERS; iter += 1) {
    let moved = false;

    // 1. World bounds
    if (x < WORLD_BOUNDS.minX) {
      x = WORLD_BOUNDS.minX;
      projectVelocity(player, 1, 0);
      moved = true;
    } else if (x > WORLD_BOUNDS.maxX) {
      x = WORLD_BOUNDS.maxX;
      projectVelocity(player, -1, 0);
      moved = true;
    }
    if (z < WORLD_BOUNDS.minZ) {
      z = WORLD_BOUNDS.minZ;
      projectVelocity(player, 0, 1);
      moved = true;
    } else if (z > WORLD_BOUNDS.maxZ) {
      z = WORLD_BOUNDS.maxZ;
      projectVelocity(player, 0, -1);
      moved = true;
    }

    // 2. Coastline clearance
    const coastX = getCoastlineX(z);
    if (x < coastX + COAST_QUERY_BAND) {
      const coast = nearestCoastlinePoint(x, z);
      const inSea = x <= coastX;
      if (inSea || x <= coastX + PLAYER_RADIUS || coast.distSq <= RADIUS_SQ) {
        const dist = Math.sqrt(coast.distSq);
        let nx;
        let nz;
        if (dist > 1e-9) {
          const sign = inSea ? -1 : 1;
          nx = (sign * (x - coast.cx)) / dist;
          nz = (sign * (z - coast.cz)) / dist;
        } else {
          const segLen = Math.hypot(coast.dx, coast.dz) || 1;
          nx = coast.dz / segLen;
          nz = -coast.dx / segLen;
        }
        const targetDist = PLAYER_RADIUS + RESOLVE_EPS;
        x = coast.cx + nx * targetDist;
        z = coast.cz + nz * targetDist;
        if (x <= getCoastlineX(z) + PLAYER_RADIUS) {
          x = getCoastlineX(z) + targetDist;
        }
        projectVelocity(player, nx, nz);
        moved = true;
      }
    }

    // 3. Solid building footprints via spatial grid
    const bucket = getBucket(x, z);
    if (bucket) {
      for (let i = 0; i < bucket.length; i += 1) {
        const c = bucket[i];
        if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
        const inside = pointInPolygon(x, z, c.pts);
        const hit = closestPointOnPolygon(x, z, c.pts);
        if (!inside && hit.distSq > RADIUS_SQ) continue;

        const { nx, nz, dist } = outwardPolygonNormal(x, z, hit, inside, c.pts);
        const targetDist = PLAYER_RADIUS + RESOLVE_EPS;
        if (inside) {
          x = hit.cx + nx * targetDist;
          z = hit.cz + nz * targetDist;
        } else {
          const pen = targetDist - dist;
          x += nx * pen;
          z += nz * pen;
        }
        projectVelocity(player, nx, nz);
        moved = true;
      }
    }

    if (!moved) break;
  }

  return { x, z };
}

/**
 * Advances player physics by dt seconds (normally 1/60), mutating
 * player = { x, z, vx, vz, yaw, air, vy, speed } in place.
 *
 * @param {object} player
 * @param {{ x?: number, z?: number, sprint?: boolean, jump?: boolean }} input
 * @param {number} [dt=1/60]
 */
export function move(player, input, dt = 1 / 60) {
  if (!player || typeof player !== 'object') {
    throw new TypeError('move(player, input, dt) requires a mutable player object');
  }

  if (!Number.isFinite(player.x) || !Number.isFinite(player.z)) {
    player.x = SPAWN_POINT.x;
    player.z = SPAWN_POINT.z;
  }
  if (!Number.isFinite(player.vx)) player.vx = 0;
  if (!Number.isFinite(player.vz)) player.vz = 0;
  if (!Number.isFinite(player.yaw)) player.yaw = 0;
  if (!Number.isFinite(player.air) || player.air < 0) player.air = 0;
  if (!Number.isFinite(player.vy)) player.vy = 0;
  if (!Number.isFinite(player.speed)) player.speed = Math.hypot(player.vx, player.vz);

  if (!Number.isFinite(dt) || dt <= 0) {
    player.speed = Math.hypot(player.vx, player.vz);
    return player;
  }

  if (!canStand(player.x, player.z)) {
    const safe = nearestOpen(player.x, player.z);
    player.x = safe.x;
    player.z = safe.z;
  }

  const inp = input || {};
  let ix = Number.isFinite(inp.x) ? inp.x : 0;
  let iz = Number.isFinite(inp.z) ? inp.z : 0;
  const inputMag = Math.hypot(ix, iz);
  if (inputMag > 1) {
    ix /= inputMag;
    iz /= inputMag;
  }
  const hasInput = inputMag > 1e-6;
  const sprint = Boolean(inp.sprint);
  const jumpPressed = Boolean(inp.jump);
  const prevJump = jumpLatch.get(player) === true;
  const wantJump = jumpPressed && !prevJump;
  jumpLatch.set(player, jumpPressed);

  const totalDt = Math.min(dt, MAX_DT);
  const timeSteps = Math.max(1, Math.ceil(totalDt / MAX_STEP_DT));
  const h = totalDt / timeSteps;
  const maxSpeed = sprint ? SPRINT_SPEED : WALK_SPEED;
  const targetVx = ix * maxSpeed;
  const targetVz = iz * maxSpeed;

  for (let t = 0; t < timeSteps; t += 1) {
    // Vertical jump / gravity integration (exact constant-acceleration step)
    if (t === 0 && wantJump && player.air <= 0) {
      player.vy = JUMP_VELOCITY;
    }
    if (player.air > 0 || player.vy > 0) {
      player.air += player.vy * h - 0.5 * GRAVITY * h * h;
      player.vy -= GRAVITY * h;
      if (player.air <= 0) {
        player.air = 0;
        player.vy = 0;
      }
    }

    // Smooth exponential horizontal acceleration & braking
    const curSpeed = Math.hypot(player.vx, player.vz);
    const reversing = hasInput && player.vx * targetVx + player.vz * targetVz < 0;
    const rate = !hasInput || reversing || curSpeed > maxSpeed + 0.05 ? BRAKE_RATE : ACCEL_RATE;
    const alpha = 1 - Math.exp(-rate * h);
    player.vx += (targetVx - player.vx) * alpha;
    player.vz += (targetVz - player.vz) * alpha;

    if (!hasInput && Math.hypot(player.vx, player.vz) < STOP_EPS) {
      player.vx = 0;
      player.vz = 0;
    }

    // Spatial substepping prevents tunneling through walls, corners, or coastline
    const stepDist = Math.hypot(player.vx * h, player.vz * h);
    if (stepDist > 1e-9) {
      const subSteps = Math.max(1, Math.ceil(stepDist / MAX_MOVE_STEP));
      const subH = h / subSteps;

      for (let s = 0; s < subSteps; s += 1) {
        const prevX = player.x;
        const prevZ = player.z;
        const stepX = player.vx * subH;
        const stepZ = player.vz * subH;
        const res = resolvePosition(prevX + stepX, prevZ + stepZ, player);

        if (canStand(res.x, res.z)) {
          player.x = res.x;
          player.z = res.z;
        } else if (Math.abs(stepX) > 1e-9 && canStand(prevX + stepX, prevZ)) {
          player.x = prevX + stepX;
          player.vz = 0;
        } else if (Math.abs(stepZ) > 1e-9 && canStand(prevX, prevZ + stepZ)) {
          player.z = prevZ + stepZ;
          player.vx = 0;
        } else {
          player.vx = 0;
          player.vz = 0;
          break;
        }
      }
    }
  }

  const finalSpeed = Math.hypot(player.vx, player.vz);
  if (!hasInput && finalSpeed < STOP_EPS) {
    player.vx = 0;
    player.vz = 0;
    player.speed = 0;
  } else {
    player.speed = finalSpeed;
    if (finalSpeed > 1e-4) {
      player.yaw = Math.atan2(player.vx, player.vz);
    }
  }

  return player;
}
