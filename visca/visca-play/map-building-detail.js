/**
 * Conservative index-only interaction LOD for 'Visca buildings' block meshes.
 *
 * Reorders triangle triples inside each eligible block's existing index buffer
 * lazily on first distant-interaction downgrade into [structural | medium | fine]
 * buckets and switches detail via BufferGeometry.setDrawRange().
 *
 * Preserves all original vertices, normals, vertex colors, materials, roofs,
 * building outlines, and full geometry for foreground and stationary views.
 * Allocates zero extra BufferGeometry or BufferAttribute objects.
 */

const BUILDINGS_GROUP_NAME = 'Visca buildings';

const TIER_FULL = 0;
const TIER_MEDIUM = 1;
const TIER_COARSE = 2;

const MIN_INDEX_COUNT = 90; // 30 triangles minimum to bother partitioning
const MIN_SAVINGS_RATIO = 0.08;
const MIN_SAVINGS_TRIS = 200;
const PREPARE_BUDGET_TRIS = 150_000;

// Enter / exit hysteresis thresholds to prevent churn and popping during motion.
const MED_DIST_ENTER = 160;
const MED_DIST_EXIT = 128;
const COARSE_DIST_ENTER = 320;
const COARSE_DIST_EXIT = 288;
const WIDE_MED_MPP_ENTER = 0.75;
const WIDE_MED_MPP_EXIT = 0.65;
const WIDE_COARSE_DIST_ENTER = 200;
const WIDE_COARSE_DIST_EXIT = 168;
const WIDE_COARSE_MPP_ENTER = 1.15;
const WIDE_COARSE_MPP_EXIT = 1.0;

const MOVE_EPS = 6;
const MPP_REL_EPS = 0.04;

function isOpaqueMaterial(material) {
  if (!material) return false;
  if (Array.isArray(material)) {
    return material.length > 0 && material.every(m => m && !m.transparent);
  }
  return !material.transparent;
}

/**
 * Classify a triangle into:
 * - 0 (structural): roofs, walls, outlines, gables, fascias, major overhangs (never dropped)
 * - 1 (medium): small architectural trim/blocks subpixel at wide zoom or far distance
 * - 2 (fine): subpixel micro-detail (mullions, balusters, louvers, glyphs, seam ribs, pebbles)
 */
function classifyTriangle(nyUnit, maxEdge, minAlt, area) {
  // Upward-facing surfaces: roofs, slabs, canopies. Keep strictly conservative
  // so no roof sheet, ridge cap, or hip corner is dropped.
  if (nyUnit > 0.35) {
    if (minAlt < 0.06 || (maxEdge < 0.18 && area < 0.015)) return TIER_COARSE;
    if (minAlt < 0.08 || (maxEdge < 0.24 && area < 0.025)) return TIER_MEDIUM;
    return TIER_FULL;
  }
  // Downward-facing surfaces: occluded from aerial map angles except large overhangs.
  if (nyUnit < -0.35) {
    if (minAlt < 0.25 || area < 0.12) return TIER_COARSE;
    if (minAlt < 0.70 || area < 0.80) return TIER_MEDIUM;
    return TIER_FULL;
  }
  // Vertical / steeply sloped surfaces: walls, outlines, gables, facades, detailing.
  if (minAlt < 0.12 || (maxEdge < 0.32 && area < 0.04)) return TIER_COARSE;
  if ((minAlt >= 0.45 && area >= 0.35) || (maxEdge >= 2.0 && minAlt >= 0.20)) return TIER_FULL;
  return TIER_MEDIUM;
}

function resolveTier(currentTier, edgeDist, mpp) {
  const wantCoarse =
    mpp >= WIDE_COARSE_MPP_ENTER ||
    edgeDist >= COARSE_DIST_ENTER ||
    (mpp >= WIDE_MED_MPP_ENTER && edgeDist >= WIDE_COARSE_DIST_ENTER);
  const wantMedium = mpp >= WIDE_MED_MPP_ENTER || edgeDist >= MED_DIST_ENTER;

  if (currentTier === TIER_FULL) {
    if (wantCoarse) return TIER_COARSE;
    if (wantMedium) return TIER_MEDIUM;
    return TIER_FULL;
  }

  const keepCoarse =
    mpp >= WIDE_COARSE_MPP_EXIT ||
    edgeDist >= COARSE_DIST_EXIT ||
    (mpp >= WIDE_MED_MPP_EXIT && edgeDist >= WIDE_COARSE_DIST_EXIT);
  const keepMedium = mpp >= WIDE_MED_MPP_EXIT || edgeDist >= MED_DIST_EXIT;

  if (currentTier === TIER_MEDIUM) {
    if (wantCoarse) return TIER_COARSE;
    return keepMedium ? TIER_MEDIUM : TIER_FULL;
  }

  if (keepCoarse) return TIER_COARSE;
  return keepMedium ? TIER_MEDIUM : TIER_FULL;
}

function ensureBounds(entry) {
  if (entry.hasBounds) return true;
  const { mesh, geometry } = entry;
  if (mesh.matrixAutoUpdate && typeof mesh.updateWorldMatrix === 'function') {
    mesh.updateWorldMatrix(true, false);
  }
  if (!geometry.boundingSphere && typeof geometry.computeBoundingSphere === 'function') {
    geometry.computeBoundingSphere();
  }
  const sphere = geometry.boundingSphere;
  if (!sphere || !Number.isFinite(sphere.radius)) return false;

  const c = sphere.center;
  const e = mesh.matrixWorld?.elements;
  if (e && e.length === 16) {
    entry.cx = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12];
    entry.cz = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
    const sxSq = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
    const sySq = e[4] * e[4] + e[5] * e[5] + e[6] * e[6];
    const szSq = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
    const scale = Math.sqrt(Math.max(sxSq, sySq, szSq)) || 1;
    entry.scale = scale;
    entry.radius = sphere.radius * scale;
  } else {
    entry.cx = c.x;
    entry.cz = c.z;
    entry.scale = 1;
    entry.radius = sphere.radius;
  }
  entry.hasBounds = Number.isFinite(entry.cx) && Number.isFinite(entry.cz) && Number.isFinite(entry.radius);
  return entry.hasBounds;
}

function prepareEntry(entry) {
  entry.prepared = true;
  const { geometry } = entry;
  const idxAttr = geometry.index;
  const posAttr = geometry.attributes?.position;
  if (!idxAttr || !posAttr || !idxAttr.array || !posAttr.array) {
    entry.eligible = false;
    return;
  }

  const idxArr = idxAttr.array;
  const posArr = posAttr.array;
  const fullCount = idxAttr.count;
  const triCount = (fullCount / 3) | 0;
  const buckets = new Uint8Array(triCount);

  const scale = entry.scale || 1;
  const scaleSq = scale * scale;
  let c0 = 0;
  let c1 = 0;

  for (let t = 0; t < triCount; t++) {
    const base = t * 3;
    const o0 = idxArr[base] * 3;
    const o1 = idxArr[base + 1] * 3;
    const o2 = idxArr[base + 2] * 3;

    const ax = posArr[o0];
    const ay = posArr[o0 + 1];
    const az = posArr[o0 + 2];
    const bx = posArr[o1];
    const by = posArr[o1 + 1];
    const bz = posArr[o1 + 2];
    const cx = posArr[o2];
    const cy = posArr[o2 + 1];
    const cz = posArr[o2 + 2];

    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const e3x = cx - bx;
    const e3y = cy - by;
    const e3z = cz - bz;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const area2Sq = nx * nx + ny * ny + nz * nz;

    let bucket;
    if (!(area2Sq > 1e-12)) {
      bucket = TIER_COARSE;
    } else {
      const area2 = Math.sqrt(area2Sq);
      const l1Sq = e1x * e1x + e1y * e1y + e1z * e1z;
      const l2Sq = e2x * e2x + e2y * e2y + e2z * e2z;
      const l3Sq = e3x * e3x + e3y * e3y + e3z * e3z;
      const maxEdge = Math.sqrt(Math.max(l1Sq, l2Sq, l3Sq)) * scale;
      const area = 0.5 * area2 * scaleSq;
      const minAlt = (area2 * scaleSq) / maxEdge;
      bucket = classifyTriangle(ny / area2, maxEdge, minAlt, area);
    }

    buckets[t] = bucket;
    if (bucket === TIER_FULL) c0++;
    else if (bucket === TIER_MEDIUM) c1++;
  }

  const maxDropped = triCount - c0;
  if (maxDropped === 0 || (maxDropped / triCount < MIN_SAVINGS_RATIO && maxDropped < MIN_SAVINGS_TRIS)) {
    entry.eligible = false;
    return;
  }

  const out = new idxArr.constructor(fullCount);
  let p0 = 0;
  let p1 = c0 * 3;
  let p2 = (c0 + c1) * 3;

  for (let t = 0; t < triCount; t++) {
    const src = t * 3;
    const b = buckets[t];
    let dst;
    if (b === TIER_FULL) {
      dst = p0;
      p0 += 3;
    } else if (b === TIER_MEDIUM) {
      dst = p1;
      p1 += 3;
    } else {
      dst = p2;
      p2 += 3;
    }
    out[dst] = idxArr[src];
    out[dst + 1] = idxArr[src + 1];
    out[dst + 2] = idxArr[src + 2];
  }

  idxArr.set(out, 0);
  idxAttr.needsUpdate = true;
  entry.coarseCount = c0 * 3;
  entry.mediumCount = (c0 + c1) * 3;
}

export function createBuildingDetail(scene) {
  const group = scene?.getObjectByName?.(BUILDINGS_GROUP_NAME);
  if (!group || typeof group.traverse !== 'function') {
    return { update() {}, dispose() {} };
  }

  // Count geometry and index references across the scene so we never mutate shared buffers.
  const geomRefs = new Map();
  const indexRefs = new Map();
  if (typeof scene.traverse === 'function') {
    scene.traverse(obj => {
      if (!obj?.isMesh || !obj.geometry) return;
      const g = obj.geometry;
      geomRefs.set(g, (geomRefs.get(g) || 0) + 1);
      if (g.index) indexRefs.set(g.index, (indexRefs.get(g.index) || 0) + 1);
    });
  }

  const entries = [];
  group.traverse(obj => {
    if (!obj?.isMesh || obj.isInstancedMesh || obj.isSkinnedMesh) return;
    const geo = obj.geometry;
    if (!geo?.isBufferGeometry) return;
    const idx = geo.index;
    const pos = geo.attributes?.position;
    if (!idx || !pos || pos.itemSize !== 3) return;
    if (idx.count < MIN_INDEX_COUNT || idx.count % 3 !== 0) return;
    if (geo.groups && geo.groups.length > 0) return;
    if (!isOpaqueMaterial(obj.material)) return;
    if (geomRefs.size > 0 && (geomRefs.get(geo) !== 1 || indexRefs.get(idx) !== 1)) return;
    if (!geo.drawRange || geo.drawRange.start !== 0) return;
    if (Number.isFinite(geo.drawRange.count) && geo.drawRange.count < idx.count) return;

    entries.push({
      mesh: obj,
      geometry: geo,
      origStart: geo.drawRange.start,
      origCount: geo.drawRange.count,
      fullCount: idx.count,
      triCount: (idx.count / 3) | 0,
      coarseCount: idx.count,
      mediumCount: idx.count,
      hasBounds: false,
      cx: 0,
      cz: 0,
      radius: 0,
      scale: 1,
      prepared: false,
      eligible: true,
      tier: TIER_FULL,
      appliedCount: geo.drawRange.count,
    });
  });

  if (entries.length === 0) {
    return { update() {}, dispose() {} };
  }

  let disposed = false;
  let simplifiedCount = 0;
  let wasInteracting = false;
  let pendingPrepare = false;
  let lastX = Infinity;
  let lastZ = Infinity;
  let lastMpp = -1;

  function restoreAll() {
    if (simplifiedCount === 0) return;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.appliedCount !== entry.origCount) {
        entry.geometry.setDrawRange(entry.origStart, entry.origCount);
        entry.appliedCount = entry.origCount;
      }
      entry.tier = TIER_FULL;
    }
    simplifiedCount = 0;
  }

  function update(frame = {}) {
    if (disposed) return;

    const interacting = frame?.interacting === true;
    const x = frame?.x;
    const z = frame?.z;
    const mpp = frame?.mpp;

    if (!interacting || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(mpp) || mpp <= 0) {
      restoreAll();
      wasInteracting = false;
      pendingPrepare = false;
      lastX = Infinity;
      lastZ = Infinity;
      lastMpp = -1;
      return;
    }

    if (wasInteracting && !pendingPrepare) {
      const moved = Math.hypot(x - lastX, z - lastZ);
      const relMpp = lastMpp > 0 ? Math.abs(mpp - lastMpp) / lastMpp : Infinity;
      if (moved < MOVE_EPS && relMpp < MPP_REL_EPS) return;
    }

    wasInteracting = true;
    lastX = x;
    lastZ = z;
    lastMpp = mpp;
    pendingPrepare = false;

    let preparedTris = 0;
    let nextSimplified = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry.eligible) continue;
      if (!ensureBounds(entry)) {
        entry.eligible = false;
        continue;
      }

      const edgeDist = Math.max(0, Math.hypot(entry.cx - x, entry.cz - z) - entry.radius);
      let nextTier = resolveTier(entry.tier, edgeDist, mpp);

      if (nextTier !== TIER_FULL && !entry.prepared) {
        if (preparedTris > 0 && preparedTris + entry.triCount > PREPARE_BUDGET_TRIS) {
          pendingPrepare = true;
          nextTier = TIER_FULL;
        } else {
          prepareEntry(entry);
          preparedTris += entry.triCount;
          if (!entry.eligible) continue;
        }
      }

      let targetCount;
      if (nextTier === TIER_COARSE) targetCount = entry.coarseCount;
      else if (nextTier === TIER_MEDIUM) targetCount = entry.mediumCount;
      else targetCount = entry.origCount;

      if (targetCount >= entry.fullCount) {
        targetCount = entry.origCount;
        nextTier = TIER_FULL;
      }

      if (targetCount !== entry.appliedCount) {
        entry.geometry.setDrawRange(entry.origStart, targetCount);
        entry.appliedCount = targetCount;
      }
      entry.tier = nextTier;
      if (entry.appliedCount !== entry.origCount) nextSimplified++;
    }

    simplifiedCount = nextSimplified;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    restoreAll();
    entries.length = 0;
  }

  return { update, dispose };
}
