import { VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { canStand } from './motion.js';
import { smartMapEdges } from './smartmap-edges.js';
import { lobby, service, training, porch, corner, stage, hostel, waling, collisionRings, lowerTrees } from './walk-sites.js';
import { structures, contains, inField, inPond } from './sites.js';
import { shelters } from './survey.js';

const roadHalfWidth = road =>
  (road.width ?? (road.kind === 'walkway' ? 2.5 : road.kind === 'highway' ? 10 : road.kind === 'avenue' ? 7.4 : 5.4)) / 2;

// Sidewalk tags describe the right side in the way's node order. In XZ
// (south positive) this is (-dz,dx). Keep the offset continuous at bends.
export const sidewalks = [];
for (const road of VSU_ROADS) {
  const sides = road.id === 'r-165566789' ? [1, -1] :
    ['r-735397704', 'r-360354745'].includes(road.id) ? [1] : [];
  for (const side of sides) {
    const normals = road.pts.slice(1).map(([x, z], i) => {
      const dx = x - road.pts[i][0], dz = z - road.pts[i][1], len = Math.hypot(dx, dz);
      return [-dz / len, dx / len];
    });
    const width = 1.65;
    const pts = road.pts.map(([x, z], i) => {
      const [a, b] = normals[i - 1] || normals[0], [c, d] = normals[i] || normals.at(-1);
      const k = side * (road.width / 2 + .27 + width / 2) / (1 + a * c + b * d);
      return [x + k * (a + c), z + k * (b + d)];
    });
    // General Services Office (b-360441636) sits 6.47 m off r-735397704 seg 7;
    // pinch the 0.27 m verge locally so the sidewalk deck and curb clear the wall.
    if (road.id === 'r-735397704' && side === 1) {
      const [ax, az] = road.pts[7], [bx, bz] = road.pts[8];
      const len = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
      const baseOff = road.width / 2 + .27 + width / 2;
      const relief = [[80, baseOff], [86, 5.52], [107, 5.52], [113, baseOff]]
        .map(([along, off]) => [ax + along * ux + off * nx, az + along * uz + off * nz]);
      pts.splice(8, 0, ...relief);
    }
    sidewalks.push({ id: 'side-' + road.id + '-' + side, kind: 'walkway', width, pts });
  }
}

// Reconnect the detached Lago-Lago bridge sidewalks along straight highway
// r-1001449809 and taper exposed highway sidewalk ends onto the surveyed road.
const sideById = id => sidewalks.find(s => s.id === id);
const sideWest = sideById('side-r-735397704-1');
const sideEast = sideById('side-r-360354745-1');
const bridgeWest = sideById('side-r-165566789-1');
const bridgeEast = sideById('side-r-165566789--1');
const sidewalkJoins = [
  { id: 'side-join-r-1001449809-1', kind: 'walkway', width: 1.65, pts: [sideWest.pts.at(-1), [474.63, 336.5], bridgeWest.pts[0]] },
  { id: 'side-join-r-1001449809--1', kind: 'walkway', width: 1.65, pts: [sideEast.pts[0], bridgeEast.pts[0]] },
  { id: 'side-join-r-735397704-start', kind: 'walkway', width: 1.65, pts: [sideWest.pts[0], [-139.0, -332.8], [-136.5, -334.5]] },
  { id: 'side-join-r-165566789-1-end', kind: 'walkway', width: 1.65, pts: [bridgeWest.pts.at(-1), [475.1, 410.5], [477.5, 413.0]] },
  { id: 'side-join-r-165566789--1-end', kind: 'walkway', width: 1.65, pts: [bridgeEast.pts.at(-1), [484.4, 410.5], [481.8, 413.0]] },
];

// Match by pavement coverage, not by road name. Index surveyed roads and
// highway sidewalks so overlapping SmartMap lines do not double-pave them.
const bins = new Map();
const key = (x, z) => Math.floor(x / 24) + 1000 * Math.floor(z / 24);
const indexedRoads = new Map();
function indexRoute(road, isSidewalk) {
  const width = roadHalfWidth(road);
  indexedRoads.set(road.id, { road, width, isSidewalk });
  for (let i = 1; i < road.pts.length; i++) {
    const [x, z] = road.pts[i - 1], [u, v] = road.pts[i], dx = u - x, dz = v - z;
    const len2 = dx * dx + dz * dz, len = Math.sqrt(len2);
    const span = { x, z, dx, dz, len, len2, width, id: road.id, kind: road.kind, isSidewalk };
    for (let a = Math.floor((Math.min(x, u) - width - 3) / 24); a <= Math.floor((Math.max(x, u) + width + 3) / 24); a++)
      for (let b = Math.floor((Math.min(z, v) - width - 3) / 24); b <= Math.floor((Math.max(z, v) + width + 3) / 24); b++) {
        const k = a + 1000 * b;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(span);
      }
  }
}
for (const road of VSU_ROADS) indexRoute(road, false);
for (const sw of sidewalks) indexRoute(sw, true);
for (const sj of sidewalkJoins) indexRoute(sj, true);

function coverInfo(x, z, walk, ux, uz) {
  let swHit = null, parHit = null;
  for (const p of bins.get(key(x, z)) || []) {
    const rawT = ((x - p.x) * p.dx + (z - p.z) * p.dz) / (p.len2 || 1);
    const t = Math.min(1, Math.max(0, rawT));
    const d2 = (x - p.x - t * p.dx) ** 2 + (z - p.z - t * p.dz) ** 2;
    const cos = Math.abs((ux * p.dx + uz * p.dz) / (p.len || 1));
    if (!p.isSidewalk) {
      const r = p.width + (walk ? -.16 : .5);
      if (d2 < r * r) return { kind: 'vsu', id: p.id };
      if (!walk && p.kind !== 'walkway' && cos > .9 && rawT > 0 && rawT < 1) {
        const rp = p.width + 1.9;
        if (d2 < rp * rp && !parHit) parHit = { kind: 'parDup', id: p.id };
      }
    } else {
      const beside = cos > .75 && rawT > 0 && rawT < 1;
      const r = p.width + (walk ? (beside ? .25 : -.16) : .4);
      if (d2 < r * r && !swHit) swHit = { kind: 'sidewalk', id: p.id };
    }
  }
  return swHit || parHit;
}

// SmartMap maps the divided Baybay-Ormoc highway as a single centerline down
// the tree-lined grassy median; all real crossovers are already in VSU_ROADS.
function polylineSpans(pts) {
  return pts.slice(1).map(([u, v], i) => {
    const [x, z] = pts[i], dx = u - x, dz = v - z, len2 = dx * dx + dz * dz;
    return { x, z, dx, dz, len2, len: Math.sqrt(len2) || 1 };
  });
}
const westCarriageway = polylineSpans(VSU_ROADS.find(r => r.id === 'r-735397704').pts);
const eastCarriageway = polylineSpans([
  ...VSU_ROADS.find(r => r.id === 'r-360354745').pts,
  ...VSU_ROADS.find(r => r.id === 'r-245729469').pts.slice(1),
]);
function sideDistance(spans, x, z) {
  let bestD2 = Infinity, bestRdot = 0;
  for (const s of spans) {
    const t = Math.min(1, Math.max(0, ((x - s.x) * s.dx + (z - s.z) * s.dz) / (s.len2 || 1)));
    const ex = x - s.x - t * s.dx, ez = z - s.z - t * s.dz, d2 = ex * ex + ez * ez;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestRdot = (-s.dz * ex + s.dx * ez) / s.len;
    }
  }
  return { d: Math.sqrt(bestD2), rdot: bestRdot };
}
function inHighwayMedian(x, z) {
  if (x < -165 || x > 495 || z < -340 || z > 345) return false;
  const w = sideDistance(westCarriageway, x, z), e = sideDistance(eastCarriageway, x, z);
  return w.rdot < 0 && e.rdot < 0 && w.d > 4.6 && e.d > 4.6 && w.d + e.d < 28;
}

// Index solid building footprints (excluding open shelters) to clamp paved
// SmartMap widths against nearby walls.
const bldgBins = new Map();
for (const b of structures.filter(s => !shelters[s.id]).flatMap(collisionRings)) {
  const xs = b.pts.map(p => p[0]), zs = b.pts.map(p => p[1]);
  const entry = {
    pts: b.pts,
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
  };
  for (let a = Math.floor((entry.minX - 4) / 24); a <= Math.floor((entry.maxX + 4) / 24); a++)
    for (let c = Math.floor((entry.minZ - 4) / 24); c <= Math.floor((entry.maxZ + 4) / 24); c++) {
      const k = a + 1000 * c;
      if (!bldgBins.has(k)) bldgBins.set(k, []);
      bldgBins.get(k).push(entry);
    }
}
function minBuildingDist(x, z) {
  let minD2 = Infinity;
  for (const b of bldgBins.get(key(x, z)) || []) {
    if (x < b.minX - 4 || x > b.maxX + 4 || z < b.minZ - 4 || z > b.maxZ + 4) continue;
    if (contains(b.pts, x, z)) return 0;
    for (let i = 0, j = b.pts.length - 1; i < b.pts.length; j = i++) {
      const [ax, az] = b.pts[j], [bx, bz] = b.pts[i], dx = bx - ax, dz = bz - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d2 = (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.sqrt(minD2);
}

// Restricted zones and creek segments for guarding road reconnection joins
// against crossing parcels, sports facilities, ponds, creeks, or lower trees.
const restrictedZones = VSU_ZONES
  .filter(z => ['court', 'pool', 'oval', 'lower-oval'].includes(z.kind))
  .map(z => {
    const xs = z.pts.map(p => p[0]), zs = z.pts.map(p => p[1]);
    return { pts: z.pts, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
const creekSpans = VSU_ZONES.filter(z => z.kind === 'creek').flatMap(z => polylineSpans(z.pts));
const treePoints = lowerTrees.map(([e, s, t]) => e.at(s, t));
const inRestrictedZone = (x, z) => restrictedZones.some(r =>
  x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ && contains(r.pts, x, z));
const nearCreek = (x, z, lim = 2.6) => sideDistance(creekSpans, x, z).d < lim;

// This walk follows the narrow gap beside the louvered wall. The navigation
// centreline runs through an adjacent footprint here. Keep the survey intact.
export const blueWalk = [[158.4, -292.9], [155.8, -295.9], [152.6, -301.4],
  [149.1, -307.4], [144.1, -315.8], [142.6, -318], [137.5, -318.5]];
export const extraPaths = [
  { id: 'hall-gallery', kind: 'walkway', width: 1.48, pts: blueWalk },
  { id: 'hall-turn', kind: 'walkway', width: 1.65, pts: [[155.29, -291.36], [158.4, -292.9], [159.63, -293.72]] },
  ...sidewalkJoins,
];

function inGallery(x, z) {
  const along = .504 * (x - 145.4) + .864 * (z + 316.3);
  const across = .864 * (x - 145.4) - .504 * (z + 316.3);
  return along > -2.6 && along < 26.8 && across > -4 && across < 1;
}

// Exterior wall-graze relief (<0.9 m) for real mapped SmartMap paths whose
// straight chord grazed an exterior facade or roof edge without cutting across
// an interior: Blue Hall East, VISCA Market south walk, Coop Store NE corner,
// CET south T-junction, IHK south corridor, and CAS East walk.
const grazingRelief = new Map([
  [261, [[168.18, -298.98], [158.4, -292.9]]],
  [272, [[182.8, -306.1], [168.18, -298.98]]],
  [846, [[275.4, 246.3], [278.9, 234.5]]],
  [853, [[278.9, 234.5], [263.2, 231.0]]],
  [905, [[312.3, 247.3], [296.8, 238.7], [292.2, 237.7]]],
  [929, [[326.98, -335.37], [315.2, -342.4]]],
  [938, [[331.6, -351.7], [326.98, -335.37]]],
  [952, [[343.4, -331.8], [326.98, -335.37]]],
  [1017, [[493.5, 89.6], [500.8, 90.65], [515.6, 90.65]]],
  [1025, [[515.6, 90.65], [532.3, 91.2]]],
  [1027, [[519.5, -249.3], [519.25, -247.3], [522.0, -232.3]]],
]);

function samplePolyline(poly) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < poly.length; i++) {
    const [x, z] = poly[i - 1], [u, v] = poly[i], dx = u - x, dz = v - z, len = Math.hypot(dx, dz);
    segs.push({ x, z, dx, dz, len, ux: dx / (len || 1), uz: dz / (len || 1), d0: total, d1: total + len });
    total += len;
  }
  const steps = Math.max(1, Math.ceil(total / .25));
  const at = i => {
    const dist = total * i / steps;
    const s = segs.find(seg => dist <= seg.d1 + 1e-9) || segs.at(-1);
    const f = s.len ? Math.min(1, Math.max(0, (dist - s.d0) / s.len)) : 0;
    return { x: s.x + s.dx * f, z: s.z + s.dz * f, ux: s.ux, uz: s.uz, dist };
  };
  const slicePts = (i0, i1) => {
    const a = at(i0), b = at(i1), pts = [[a.x, a.z]];
    for (let k = 1; k < poly.length - 1; k++) {
      const d = segs[k - 1].d1;
      if (d > a.dist + 1e-6 && d < b.dist - 1e-6) pts.push(poly[k]);
    }
    pts.push([b.x, b.z]);
    return { pts, len: b.dist - a.dist };
  };
  return { steps, at, slicePts };
}

function isParallelToSidewalk(x, z, ux, uz) {
  for (const p of bins.get(key(x, z)) || []) {
    if (!p.isSidewalk) continue;
    const cos = Math.abs((ux * p.dx + uz * p.dz) / (p.len || 1));
    if (cos <= .75) continue;
    const rawT = ((x - p.x) * p.dx + (z - p.z) * p.dz) / (p.len2 || 1);
    if (rawT <= 0 || rawT >= 1) continue;
    if ((x - p.x - rawT * p.dx) ** 2 + (z - p.z - rawT * p.dz) ** 2 < 1.25 * 1.25) return true;
  }
  return false;
}

const vertexSuppressed = new Map();
const recordSuppressed = (vKey, info) => {
  if (!info || !['vsu', 'sidewalk', 'parDup'].includes(info.kind)) return;
  if (!vertexSuppressed.has(vKey)) vertexSuppressed.set(vKey, []);
  vertexSuppressed.get(vKey).push(info);
};

const emittedSmart = [];
for (const [id, [walk, x0, z0, x1, z1]] of smartMapEdges.entries()) {
  const poly = grazingRelief.get(id) || [[x0 / 10, z0 / 10], [x1 / 10, z1 / 10]];
  const { steps, at, slicePts } = samplePolyline(poly);
  const samples = Array.from({ length: steps + 1 }, (_, i) => {
    const s = at(i);
    if (!canStand(s.x, s.z)) return { ...s, state: 'bldg', cover: null };
    if (inGallery(s.x, s.z)) return { ...s, state: 'gallery', cover: null };
    if (inHighwayMedian(s.x, s.z)) return { ...s, state: 'median', cover: null };
    const cover = coverInfo(s.x, s.z, walk, s.ux, s.uz);
    if (cover) return { ...s, state: cover.kind, cover };
    return { ...s, state: 'open', cover: null };
  });
  const k0 = x0 + ',' + z0, k1 = x1 + ',' + z1;
  recordSuppressed(k0, samples[0].cover);
  recordSuppressed(k1, samples[steps].cover);

  let start = -1;
  for (let i = 0; i <= steps; i++) {
    if (samples[i].state === 'open') {
      if (start < 0) start = i;
      if (i < steps) continue;
    }
    if (start < 0) continue;
    const endOpen = samples[i].state === 'open' ? i : i - 1;
    const leftState = start > 0 ? samples[start - 1].state : 'end';
    const rightState = endOpen < steps ? samples[endOpen + 1].state : 'end';
    const anchorStart = (leftState === 'vsu' || leftState === 'sidewalk') ? start - 1 : start;
    const anchorEnd = (rightState === 'vsu' || rightState === 'sidewalk') ? endOpen + 1 : endOpen;
    const { pts, len: runLen } = slicePts(anchorStart, anchorEnd);

    let keep = runLen >= 1.2;
    if (!walk && ((leftState === 'parDup' && rightState === 'bldg') || (rightState === 'parDup' && leftState === 'bldg'))) {
      keep = false;
    }
    if (!keep && walk === 1 && runLen >= .45) {
      const trapped = leftState === 'bldg' && rightState === 'bldg';
      const medianOrDup = leftState === 'median' || rightState === 'median' || leftState === 'parDup' || rightState === 'parDup';
      const roadAnchored = leftState === 'vsu' || leftState === 'sidewalk' || rightState === 'vsu' || rightState === 'sidewalk';
      const entranceStub = runLen >= .9 && (start === 0 || endOpen === steps);
      const mid = samples[Math.floor((start + endOpen) / 2)];
      if (!trapped && !medianOrDup && (roadAnchored || entranceStub) && !isParallelToSidewalk(mid.x, mid.z, mid.ux, mid.uz)) {
        keep = true;
      }
    }
    if (keep) {
      const route = { id: 'sm-' + id + '-' + start, kind: walk ? 'walkway' : 'service', width: walk ? 1.55 : 3.8, pts };
      extraPaths.push(route);
      emittedSmart.push({ route, id, k0, k1, atStart: start === 0, atEnd: endOpen === steps });
    }
    start = -1;
  }
}

// Reconnect surviving side paths whose raw SmartMap junction lay on a
// suppressed road/sidewalk duplicate, strictly guarding against across-parcel
// false joins across fields, ponds, courts, ovals, creeks, buildings, or trees.
function touchesIndexedDeck(x, z, halfW) {
  for (const p of bins.get(key(x, z)) || []) {
    const t = Math.min(1, Math.max(0, ((x - p.x) * p.dx + (z - p.z) * p.dz) / (p.len2 || 1)));
    const d = Math.hypot(x - p.x - t * p.dx, z - p.z - t * p.dz);
    if (d <= p.width + halfW + .05) return true;
  }
  return false;
}
function closestOnRoute(road, x, z) {
  let best = { d: Infinity, qx: x, qz: z };
  for (let i = 1; i < road.pts.length; i++) {
    const [ax, az] = road.pts[i - 1], [bx, bz] = road.pts[i], dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const qx = ax + t * dx, qz = az + t * dz, d = Math.hypot(x - qx, z - qz);
    if (d < best.d) best = { d, qx, qz };
  }
  return best;
}
function clearJoin(v, q, width) {
  const len = Math.hypot(q[0] - v[0], q[1] - v[1]);
  if (len < .3 || len > 5.5) return false;
  const startField = inField(v[0], v[1]), startPond = inPond(v[0], v[1]);
  const startZone = inRestrictedZone(v[0], v[1]), startCreek = nearCreek(v[0], v[1]);
  const treeClear = .85 + width / 2;
  const n = Math.ceil(len * 8);
  for (let k = 0; k <= n; k++) {
    const x = v[0] + (q[0] - v[0]) * k / n, z = v[1] + (q[1] - v[1]) * k / n;
    if (!canStand(x, z) || inGallery(x, z) || inHighwayMedian(x, z)) return false;
    if (!startField && inField(x, z)) return false;
    if (!startPond && inPond(x, z)) return false;
    if (!startZone && inRestrictedZone(x, z)) return false;
    if (!startCreek && nearCreek(x, z)) return false;
    for (const [tx, tz] of treePoints) if (Math.hypot(x - tx, z - tz) <= treeClear) return false;
  }
  return true;
}

const joinedVertices = new Set();
for (const seg of emittedSmart) {
  const ends = [];
  if (seg.atStart) ends.push([0, seg.k0, seg.route.pts[0]]);
  if (seg.atEnd) ends.push([1, seg.k1, seg.route.pts.at(-1)]);
  for (const [endIdx, vKey, v] of ends) {
    if (joinedVertices.has(vKey)) continue;
    const sup = vertexSuppressed.get(vKey);
    if (!sup) continue;
    if (touchesIndexedDeck(v[0], v[1], seg.route.width / 2)) {
      joinedVertices.add(vKey);
      continue;
    }
    let best = null;
    for (const { id: targetId } of sup) {
      const target = indexedRoads.get(targetId);
      if (!target) continue;
      const hit = closestOnRoute(target.road, v[0], v[1]);
      if (!best || hit.d < best.d) best = { ...hit, target };
    }
    if (!best || best.d < 1e-4) continue;
    const step = Math.min(best.d, Math.max(.5, best.d - best.target.width + .45));
    const q = [v[0] + (best.qx - v[0]) * step / best.d, v[1] + (best.qz - v[1]) * step / best.d];
    if (clearJoin(v, q, seg.route.width)) {
      extraPaths.push({ id: 'sm-join-' + seg.id + '-' + endIdx, kind: seg.route.kind, width: seg.route.width, pts: [v, q] });
      joinedVertices.add(vKey);
    }
  }
}

// Clamp SmartMap paved widths against solid building footprints so decks do
// not intrude into adjacent walls while keeping widths >= 1.0 m for walkers.
for (const route of extraPaths) {
  if (!route.id.startsWith('sm-')) continue;
  let minD = Infinity;
  for (let i = 1; i < route.pts.length; i++) {
    const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / .25));
    for (let k = 0; k <= n; k++) {
      const d = minBuildingDist(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
      if (d < minD) minD = d;
    }
  }
  if (minD < route.width / 2 + .02) {
    route.width = Math.max(1, Math.min(route.width, 2 * (minD - .02)));
  }
}

// Photo-supported approaches connect the door axis to the mapped street.
// Intermediate bends and widths are estimates. Use the existing pavement
// clipping, planting exclusions and map projection for these too.
for (const [id, entry, width, route] of [
  ['hostel', hostel, 3.19, [[0, 3.46], [0, 5.12], [-3.83, 6]]],
  ['waling', waling, 1.6, [[1.38, 7.92], [1.38, 12.3]]],
  ['apartelle', lobby, 4.5, [[-1.65, .36], [-1, 3.9], [-1.8, 6.4], [-4.7, 8.7], [-6.5, 10.55]]],
  ['training', training, 4.55, [[0, 1.58], [.55, 3.6], [.55, 5.6], [0, 9], [0, 17.4]]],
  ['amphitheater', stage, 2.42, [[0, -16.12], [0, -26.65]]],
  ['stage', stage, 1.94, [[-5.2, 7.98], [-4.55, 7.96], [-2.3, 7.67], [0, 7.54], [2.3, 7.67], [4.55, 7.96], [5.2, 7.98]]],
  ['nstp', service, 2.32, [[.24, .55], [.24, 10]]],
  ['climate', porch, 2.65, [[0, .05], [0, 6], [-.5, 9], [-1.5, 12], [-1.6, 17.5]]],
  ['recess', corner, 2.4, [[0, .1], [0, 1.64]]],
]) extraPaths.push({ id: 'approach-' + id, kind: 'walkway', width, pts: route.map(p => entry.at(...p)) });

export const campusRoutes = [...VSU_ROADS, ...sidewalks, ...extraPaths];
