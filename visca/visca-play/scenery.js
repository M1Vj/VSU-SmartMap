import {plantGeometry,crown,wood,shrub,coconut,stem,parasol,fern} from './grove.js';
import {inRainTreeGrove} from './canopies.js';
import {rainTree} from './rain-tree.js';
import {buildGateway,GATEWAY} from './gateway.js';
import {plantAlumni} from './alumni-planting.js';
import {campusRoutes} from './paths.js';
import * as THREE from 'three';
import { VSU_ZONES, VSU_LANDMARKS, getCoastlineX } from '../campus-3d-command/vsu_campus_data.js';
import {VSU_GATES,structures as VSU_BUILDINGS,inPond,inField,inWood,arcade} from './sites.js';
import {rows,fields,ponds,shelters} from './survey.js';
import {exactTrees,treePoints,treePointsMeta} from './tree-points.js';
import {UPPER_COURTS_SPEC} from './upper-courts.js';
import {crownHeight} from './crowns.js';
import {
  lowerTrees,sunflower,waling,hostel,stage,lobby,corner,porch,training,service,
  student,court,chapel,grad,hotel,fastWalk,
} from './walk-sites.js';
import {stops,bells} from './activities.js';
import {tour,streetView,alternateViews} from './campus.js';

const VIEW = { x: 17, z: -6 };
const SPAWN = { x: 24, z: -10 };
const PATH_CLEAR = 4.5;
const CHUNK = 192;
const BOUNDS = { minX: -880, maxX: 1390, minZ: -790, maxZ: 790 };
const CORE = { minX: -620, maxX: 920, minZ: -560, maxZ: 560 };
const CHM_ORIGIN_X = -880;
const CHM_ORIGIN_Z = -790;
const CHM_CELL = 5;
const CHM_COLS = 454;
const CHM_ROWS = 316;
const ATHLETIC_ZONES = new Set(['oval', 'lower-oval', 'court', 'pool']);
const LUSH_ZONES = new Set(['park', 'garden']);
const UPPER_RAIN_SPECS = [
  [21, -23.6, 1.02], [24, 24.8, 1.08], [34, 5.4, 1.04], [45, -5.7, 1.09],
  [48, 26.5, 1.12], [63, 8.8, .97], [70, -25.7, 1.1], [76, -6.5, 1.16],
  [78, 30.3, 1.04], [92, 10.2, 1.15], [94, -25.2, 1.14], [103, -6.3, 1.04],
  [109, 32, .99], [119, -31.4, .9], [119, 8.5, 1.06], [155, -9.3, 1.03], [158, 15.8, 1.1],
];
const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
const UP = new THREE.Vector3(0, 1, 0);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, z) {
  return valueNoise(x, z) * 0.6 + valueNoise(x * 2.1 + 17, z * 2.1 - 9) * 0.3 + valueNoise(x * 4.3 - 5, z * 4.3 + 31) * 0.1;
}

const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);
const hex = (v) => new THREE.Color(v);

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len = dx * dx + dz * dz;
  let t = len ? ((px - ax) * dx + (pz - az) * dz) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

function insidePoly(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function polyEdgeDist(px, pz, pts) {
  let m = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    m = Math.min(m, segDist(px, pz, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  }
  return m;
}

// Vector from a point to the closest place on a footprint's outline.
function toEdge(px, pz, pts) {
  let best = null, reach = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[j], dx = pts[i][0] - ax, dz = pts[i][1] - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
    const x = ax + t * dx - px, z = az + t * dz - pz, d = Math.hypot(x, z);
    if (d < reach) { reach = d; best = [x, z, d]; }
  }
  return best;
}

class SpatialIndex {
  constructor(cell, pad) {
    this.cell = cell;
    this.pad = pad;
    this.map = new Map();
  }

  key(ix, iz) {
    return ix * 100003 + iz;
  }

  insert(item, minX, minZ, maxX, maxZ) {
    const c = this.cell, p = this.pad;
    for (let ix = Math.floor((minX - p) / c); ix <= Math.floor((maxX + p) / c); ix++) {
      for (let iz = Math.floor((minZ - p) / c); iz <= Math.floor((maxZ + p) / c); iz++) {
        const k = this.key(ix, iz);
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(item);
      }
    }
  }

  query(x, z) {
    return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || [];
  }
}

const CONCRETE_ROUTES = new Set([
  'r-191787055', 'r-1175804254', 'r-1459315579', 'r-1459315580',
  'r-191787046', 'r-580289753',
]);
const EARTH_ROUTES = new Set(['r-360103330', 'r-896538831', 'r-245729459']);
const MAPPED_NODE_GUARD_MIN_M = 6.0;
const QUARANTINE_NO_REPLACEMENT_M = 6.0;
const EXTERNAL_TREE_GUARD_M = 6.0;
const BUILDING_EAVE_REACH_M = 0.55;
const DUPLICATE_COORD_EPS_M = 1e-4;
const LIVE_TREE_POINTS_BY_ID = new Map(treePoints.map((pt) => [pt.id, pt]));

function resolveMappedTreeSpecs({ exactTrees: customExact, treePoints: customPoints } = {}) {
  const hasCustomExact = customExact !== undefined;
  const hasCustomPoints = customPoints !== undefined;
  const metaPool = (hasCustomPoints ? customPoints : treePoints).filter(
    (p) => p && typeof p === 'object' && !Array.isArray(p) && Number.isFinite(p.x) && Number.isFinite(p.z),
  );
  const matchMetaByXZ = (mx, mz) => {
    if (!Number.isFinite(mx) || !Number.isFinite(mz)) return null;
    let hit = null;
    for (const pt of metaPool) {
      if (Math.hypot(pt.x - mx, pt.z - mz) <= 1e-9) {
        if (hit) return null;
        hit = pt;
      }
    }
    return hit;
  };
  const rawList = hasCustomExact ? customExact : hasCustomPoints ? customPoints : exactTrees;
  const normalized = rawList.map((item, inputIndex) => {
    let osmId = null, lat = null, lon = null, x = NaN, z = NaN;
    if (Array.isArray(item)) {
      [x, z] = item;
      const matched = matchMetaByXZ(x, z);
      if (matched) {
        osmId = Number.isSafeInteger(matched.id) ? matched.id : null;
        lat = Number.isFinite(matched.lat) ? matched.lat : null;
        lon = Number.isFinite(matched.lon) ? matched.lon : null;
      }
    } else if (item && typeof item === 'object') {
      x = item.x;
      z = item.z;
      osmId = Number.isSafeInteger(item.id) ? item.id : null;
      lat = Number.isFinite(item.lat) ? item.lat : null;
      lon = Number.isFinite(item.lon) ? item.lon : null;
      if (osmId === null) {
        const matched = matchMetaByXZ(x, z);
        if (matched) {
          osmId = Number.isSafeInteger(matched.id) ? matched.id : null;
          if (lat === null && Number.isFinite(matched.lat)) lat = matched.lat;
          if (lon === null && Number.isFinite(matched.lon)) lon = matched.lon;
        }
      }
    }
    const live = osmId !== null ? LIVE_TREE_POINTS_BY_ID.get(osmId) : null;
    const isLive = !!live && live.lat === lat && live.lon === lon && live.x === x && live.z === z;
    return { inputIndex, osmId, lat, lon, x, z, source: isLive ? 'tree-points.js' : 'custom_input' };
  });
  normalized.sort((a, b) => {
    const aId = Number.isSafeInteger(a.osmId), bId = Number.isSafeInteger(b.osmId);
    if (aId !== bId) return aId ? -1 : 1;
    if (aId && a.osmId !== b.osmId) return a.osmId - b.osmId;
    const aOk = Number.isFinite(a.x) && Number.isFinite(a.z);
    const bOk = Number.isFinite(b.x) && Number.isFinite(b.z);
    if (aOk !== bOk) return aOk ? -1 : 1;
    if (aOk && a.x !== b.x) return a.x - b.x;
    if (aOk && a.z !== b.z) return a.z - b.z;
    return a.inputIndex - b.inputIndex;
  });
  return normalized.map((rec, index) => ({
    ...rec,
    index,
    nodeId: Number.isSafeInteger(rec.osmId)
      ? `osm-node-${rec.osmId}`
      : `synthetic-tree-${String(index).padStart(2, '0')}`,
  }));
}

function actualRoadMetrics(road) {
  const local = road.id.startsWith('sm-');
  const walk = road.kind === 'walkway', highway = road.kind === 'highway';
  const earth = EARTH_ROUTES.has(road.id);
  const concrete = !earth && (walk || local || CONCRETE_ROUTES.has(road.id));
  const halfWidth = (road.width || (walk ? 2.5 : highway ? 10 : road.kind === 'avenue' ? 7.4 : 5.4)) / 2;
  const curb = walk ? 0.09 : concrete ? 0.16 : 0.32;
  return { halfWidth, curb };
}

function roadRadius(road) {
  const walk = road.kind === 'walkway', highway = road.kind === 'highway';
  return Math.max(road.width || 0, walk ? 2.5 : highway ? 10 : road.kind === 'avenue' ? 7.4 : 5.4) / 2 + (walk ? 0.18 : 0.36);
}

function buildCourtFrame(id, entry) {
  const b = VSU_BUILDINGS.find((p) => p.id === id);
  if (!b?.pts || b.pts.length <= entry + 1) return null;
  const ring = b.pts.map((p) => new THREE.Vector2(...p));
  if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
  const a = ring[entry], c = ring[entry + 1];
  const half = a.distanceTo(c) / 2;
  const ox = (a.x + c.x) / 2, oz = (a.y + c.y) / 2;
  const len = a.distanceTo(c) || 1;
  const ax = (a.x - c.x) / len, az = (a.y - c.y) / len;
  return {
    half, ox, oz,
    local(x, z) {
      const dx = x - ox, dz = z - oz;
      return [ax * dx + az * dz, ax * dz - az * dx];
    },
  };
}

function buildTerraceMask() {
  const admin = VSU_LANDMARKS.find((p) => p.id === 'admin-building');
  const truth = VSU_LANDMARKS.find((p) => p.id === 'search-for-truth');
  const stageB = VSU_BUILDINGS.find((p) => p.id === 'b-1169244756');
  if (!admin?.pts || !truth || !stageB) return () => false;
  const ring = admin.pts.map((p) => new THREE.Vector2(...p));
  if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
  const origin = ring[16].clone().lerp(ring[17], 0.5);
  const axis = ring[16].clone().sub(ring[17]).normalize();
  const local = (x, z) => [
    (x - origin.x) * axis.x + (z - origin.y) * axis.y,
    (z - origin.y) * axis.x - (x - origin.x) * axis.y,
  ];
  const [mx, mz] = local(truth.x, truth.z);
  const [, centerZ] = local(stageB.cx, stageB.cz);
  const outer = centerZ - mz - 5.6;
  return (x, z, clear = 0) => {
    if (Math.abs(x - 468) > 85 || Math.abs(z + 278) > 85) return false;
    const [u, v] = local(x, z);
    // Admin portico stairs, tapered front lawns and ceremonial front palms.
    if (v >= -1.5 - clear && v <= 13.0 + clear && Math.abs(u) <= 34.5 + clear) return true;
    // Search for Truth memorial plinth, lawn and split stairs.
    if (Math.hypot(u - mx, v - mz) <= 8.8 + clear) return true;
    // Twelve terraced amphitheater rows, radial aisles, flanking hedges and stage bowl.
    const r = Math.hypot(u - mx, centerZ - v);
    if (r <= 15.5 + clear) return true;
    if (r <= outer + 5.6 + clear) {
      const angle = Math.abs(Math.atan2(u - mx, centerZ - v));
      if (angle <= 1.2 + clear / Math.max(10, r)) return true;
    }
    return false;
  };
}

function buildBlocker() {
  const roads = new SpatialIndex(24, 12);
  const addSpan = (index, ax, az, bx, bz, r, meta = {}) => {
    index.insert(
      { ax, az, bx, bz, r, ...meta },
      Math.min(ax, bx) - r, Math.min(az, bz) - r,
      Math.max(ax, bx) + r, Math.max(az, bz) + r,
    );
  };
  for (const road of campusRoutes) {
    const r = roadRadius(road);
    const { halfWidth, curb } = actualRoadMetrics(road);
    const meta = { id: road.id, kind: road.kind, halfWidth, curb };
    for (let i = 0; i < road.pts.length - 1; i++) {
      const [ax, az] = road.pts[i], [bx, bz] = road.pts[i + 1];
      addSpan(roads, ax, az, bx, bz, r, meta);
    }
  }
  // Extra paved strips draped in world.js (waiting shed aprons, Seafront stair path,
  // Blue Hall / Annals gallery slabs, and the Market covered arcade).
  addSpan(roads, 34.7, 25.87, 34.7 - 0.868 * 1.89, 25.87 + 0.496 * 1.89, 1.25, { id: 'apron-upper-shed', kind: 'apron', halfWidth: 1.25, curb: 0 });
  addSpan(roads, -26.69, -19.01, -26.69 + 0.842 * 1.81, -19.01 - 0.539 * 1.81, 1.25, { id: 'apron-lower-shed', kind: 'apron', halfWidth: 1.25, curb: 0 });
  const sfPt = (u, v) => [-465.35 + 0.535 * u - 0.845 * v, 94.75 + 0.845 * u + 0.535 * v];
  const [sfA, sfB] = [sfPt(-3.5, 4.1), sfPt(8.7, 5.56)];
  addSpan(roads, sfA[0], sfA[1], sfB[0], sfB[1], 1.35, { id: 'apron-seafront-stair', kind: 'apron', halfWidth: 1.35, curb: 0 });
  addSpan(roads, 145.4, -316.3, 158.3, -294.3, 1.75, { id: 'apron-blue-hall-gallery', kind: 'apron', halfWidth: 1.75, curb: 0 });
  addSpan(roads, 155.3, -322.1, 145.4, -316.3, 2.05, { id: 'apron-blue-hall-return', kind: 'apron', halfWidth: 2.05, curb: 0 });
  addSpan(roads, 131.4, -309.5, 144.7, -286.9, 1.2, { id: 'apron-annals-gallery', kind: 'apron', halfWidth: 1.2, curb: 0 });
  const [arcA, arcB] = [arcade.at(-arcade.length / 2, 0), arcade.at(arcade.length / 2, 0)];
  addSpan(roads, arcA[0], arcA[1], arcB[0], arcB[1], 2.1, { id: 'apron-market-arcade', kind: 'apron', halfWidth: 2.1, curb: 0 });

  const creeks = new SpatialIndex(28, 16);
  const polys = new SpatialIndex(40, 12);
  const fieldPolys = new SpatialIndex(48, 10);
  const lush = [];
  const makePoly = (pts, kind, extra = {}) => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    return { pts, minX, minZ, maxX, maxZ, kind, ...extra };
  };
  const addPoly = (pts, kind, extra) => {
    const item = makePoly(pts, kind, extra);
    if (kind === 'lush') lush.push(item);
    else if (kind === 'field') fieldPolys.insert(item, item.minX, item.minZ, item.maxX, item.maxZ);
    else polys.insert(item, item.minX, item.minZ, item.maxX, item.maxZ);
  };
  for (const b of VSU_BUILDINGS) {
    if (b.pts?.length > 2) addPoly(b.pts, 'building', { id: b.id, name: b.name || null, shelter: !!shelters[b.id], building: b });
  }
  for (const [id, pts] of ponds) if (pts?.length > 2) addPoly(pts, 'pond', { id });
  for (const [id, pts] of fields) if (pts?.length > 2) addPoly(pts, 'field', { id });
  for (const zone of VSU_ZONES) {
    if (!zone.pts?.length) continue;
    if (ATHLETIC_ZONES.has(zone.kind)) addPoly(zone.pts, zone.kind, { id: zone.id, name: zone.name || null });
    else if (LUSH_ZONES.has(zone.kind)) addPoly(zone.pts, 'lush', { name: zone.name || zone.id });
    else if (zone.kind === 'creek') {
      // world.js paints water at 1.96 m and green banks at 2.55 m; keep trunks clear
      // of the channel without stripping riparian canopy 4.5-10 m back.
      for (let i = 0; i < zone.pts.length - 1; i++) {
        const [ax, az] = zone.pts[i], [bx, bz] = zone.pts[i + 1];
        addSpan(creeks, ax, az, bx, bz, 3.15);
      }
    }
  }

  const libCourt = buildCourtFrame('b-1052839759', 3);
  const aricCourt = buildCourtFrame('b-1058619381', 4);
  const gymCourt = buildCourtFrame('b-191787031', 0);
  const onTerrace = buildTerraceMask();

  const onForecourt = (x, z, clear = 0) => {
    if (libCourt && Math.abs(x - libCourt.ox) < 24 && Math.abs(z - libCourt.oz) < 24) {
      const [u, d] = libCourt.local(x, z);
      if (d >= -0.6 - clear && d <= 10.2 + clear && u >= -4.8 - clear && u <= 14.2 + clear) return true;
    }
    if (aricCourt && Math.abs(x - aricCourt.ox) < 28 && Math.abs(z - aricCourt.oz) < 28) {
      const [u, d] = aricCourt.local(x, z);
      if (d >= -2.9 - clear && d <= 8.2 + clear && Math.abs(u) <= aricCourt.half + 0.8 + clear) return true;
      if (d >= -6.2 - clear && d <= 8.2 + clear && Math.abs(u) <= 5.2 + clear) return true;
    }
    if (gymCourt && Math.abs(x - gymCourt.ox) < 44 && Math.abs(z - gymCourt.oz) < 44) {
      const [u, d] = gymCourt.local(x, z);
      if (d >= -0.8 - clear && d <= 14.4 + clear && Math.abs(u) <= gymCourt.half + 1.0 + clear) return true;
    }
    return false;
  };

  // Building entrances, stairs, porches, dorm yards, and recessed walkways from walk-sites.js.
  const entryBoxes = [
    [sunflower, -5.5, 5.5, -3.5, 5.5],
    [waling, -5.5, 5.5, -3.5, 9.5],
    [hostel, -11.5, 11.5, -4.0, 7.5],
    [lobby, -7.5, 7.5, -4.8, 11.5],
    [stage, -8.5, 8.5, -16.0, 9.5],
    [corner, -4.5, 4.5, -5.0, 3.5],
    [porch, -6.5, 6.5, -6.5, 8.0],
    [training, -7.5, 7.5, -2.0, 7.5],
    [service, -6.5, 6.5, -2.0, 7.5],
    [student, -8.0, 8.0, -3.0, 5.0],
    [court, -2.5, 4.5, -10.0, 8.5],
    [chapel, -3.0, 3.0, -1.0, 6.0],
    [grad, 1.0, 13.5, -1.0, 4.5],
    [hotel, -9.5, 5.5, -1.0, 9.0],
    [fastWalk, -3.0, 3.0, -1.0, 4.0],
  ].map(([frame, sMin, sMax, tMin, tMax]) => {
    const c = frame.at((sMin + sMax) / 2, (tMin + tMax) / 2);
    const rad = Math.hypot((sMax - sMin) / 2, (tMax - tMin) / 2) + 4;
    return { frame, sMin, sMax, tMin, tMax, cx: c[0], cz: c[1], rad };
  });

  // Activity stamps, shuttle approaches, Bell Dash corridor, Frog Fountain, Oval finish/podium, Beach parasols.
  const activityCircles = [
    [-71.5, 178.7, 7.2],
  ];
  const activitySegs = [];
  for (const s of stops) {
    activityCircles.push([s.x, s.z, 3.1]);
    if (s.arrival) activitySegs.push([s.arrival.x, s.arrival.z, s.x, s.z, 2.2]);
  }
  for (let i = 1; i < bells.length; i++) {
    activitySegs.push([bells[i - 1].x, bells[i - 1].z, bells[i].x, bells[i].z, 2.5]);
  }
  if (stops[2]?.arrival) {
    const s = stops[2], yaw = Math.atan2(s.arrival.x - s.x, s.arrival.z - s.z);
    const placeAt = (right, ahead) => [
      s.x + right * Math.cos(yaw) - ahead * Math.sin(yaw),
      s.z - right * Math.sin(yaw) - ahead * Math.cos(yaw),
    ];
    const fin = placeAt(0, 10), pod = placeAt(-6, 2);
    activityCircles.push([fin[0], fin[1], 7.0], [pod[0], pod[1], 3.4]);
  }
  if (stops[3]?.arrival) {
    const s = stops[3], yaw = Math.atan2(s.arrival.x - s.x, s.arrival.z - s.z);
    const placeAt = (right, ahead) => [
      s.x + right * Math.cos(yaw) - ahead * Math.sin(yaw),
      s.z - right * Math.sin(yaw) - ahead * Math.cos(yaw),
    ];
    for (const [r, a] of [[3.6, 3.8], [8.7, 13.1]]) {
      const p = placeAt(r, a);
      activityCircles.push([p[0], p[1], 3.2]);
    }
  }

  const onEntrance = (x, z, clear = 0) => {
    // Protect the open PCC gateway and the landscaped IHK passage from
    // inferred trees. Their own planters are part of the building meshes.
    if (Math.hypot(x-581,z-307)<13+clear || Math.hypot(x-498.75,z-72.7)<4+clear) return true;
    // MULB porch, where a canopy-height cell put a tree against the steps.
    if (Math.hypot(x-459.17,z-13.67)<5+clear) return true;
    for (const box of entryBoxes) {
      if (Math.abs(x - box.cx) > box.rad + clear || Math.abs(z - box.cz) > box.rad + clear) continue;
      const [s, t] = box.frame.local(x, z);
      if (s >= box.sMin - clear && s <= box.sMax + clear && t >= box.tMin - clear && t <= box.tMax + clear) return true;
    }
    for (const [cx, cz, rad] of activityCircles) {
      if (Math.hypot(x - cx, z - cz) < rad + clear) return true;
    }
    for (const [ax, az, bx, bz, rad] of activitySegs) {
      if (segDist(x, z, ax, az, bx, bz) < rad + clear) return true;
    }
    return false;
  };

  // Sightlines: 4 LANDMARKS.md overlooks plus campus.js tour & alternate viewing rays.
  const overlooks = [
    [-551, -53, 67.49, 75, 6.2, 0.14],
    [-551, -53, 270.0, 35, 6.0, 0.08],
    [604, 134, 62.95, 75, 6.2, 0.14],
    [50, 20, 66.93, 75, 6.2, 0.14],
  ].map(([u, v, az, maxD, baseW, spread]) => {
    const a = (az * Math.PI) / 180;
    return { u, v, sx: Math.sin(a), sz: -Math.cos(a), maxD, baseW, spread };
  });
  const sightRays = new SpatialIndex(40, 12);
  const addSightRay = (ax, az, tx, tz, halfW, maxRange) => {
    const dx = tx - ax, dz = tz - az, len = Math.hypot(dx, dz);
    if (len < 3) return;
    const end = Math.min(len - 2.0, maxRange);
    if (end <= 1.2) return;
    const ux = dx / len, uz = dz / len;
    const bx = ax + ux * end, bz = az + uz * end;
    sightRays.insert(
      { ax, az, ux, uz, end, halfW },
      Math.min(ax, bx) - halfW - 3, Math.min(az, bz) - halfW - 3,
      Math.max(ax, bx) + halfW + 3, Math.max(az, bz) + halfW + 3,
    );
  };
  for (const b of tour) {
    if (b.overlook || b.id === 'seaward') continue;
    const sv = streetView(b);
    if (!sv) continue;
    const explicit = b.site || b.id === 'upper-main' || b.id === 'lower-campus' || b.id === 'frog-fountain' || !b.unmatched;
    addSightRay(sv.x, sv.z, sv.tx, sv.tz, explicit ? 2.5 : 2.1, explicit ? 54 : 24);
  }
  for (const alt of Object.values(alternateViews)) {
    addSightRay(alt.x, alt.z, alt.tx, alt.tz, 2.5, 48);
  }

  const inSightline = (x, z, r = 0) => {
    for (const o of overlooks) {
      const dx = x - o.u, dz = z - o.v;
      const d = dx * o.sx + dz * o.sz;
      if (d > -2 && d < o.maxD) {
        const across = Math.abs(dx * o.sz - dz * o.sx);
        if (across < o.baseW + d * o.spread + r) return true;
      }
    }
    for (const ray of sightRays.query(x, z)) {
      const px = x - ray.ax, pz = z - ray.az;
      const along = px * ray.ux + pz * ray.uz;
      if (along < 0.4 || along > ray.end) continue;
      const across = Math.abs(px * ray.uz - pz * ray.ux);
      if (across < ray.halfW + r) return true;
    }
    return false;
  };

  const onRoad = (x, z, clear = 0) => {
    for (const s of roads.query(x, z)) if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r + clear) return true;
    return false;
  };
  const onCreek = (x, z, clear = 0) => {
    for (const s of creeks.query(x, z)) if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r + clear) return true;
    return false;
  };
  const nearCreek = (x, z) => {
    let best = Infinity;
    for (const s of creeks.query(x, z)) best = Math.min(best, segDist(x, z, s.ax, s.az, s.bx, s.bz));
    return best >= 3.8 && best <= 14.5;
  };
  const onFootprint = (x, z, clear = 0) => {
    for (const p of polys.query(x, z)) {
      const pad = p.shelter ? clear + 1.8 : clear;
      if (x < p.minX - pad || x > p.maxX + pad || z < p.minZ - pad || z > p.maxZ + pad) continue;
      if (insidePoly(x, z, p.pts) || polyEdgeDist(x, z, p.pts) < pad) return true;
    }
    return false;
  };
  const onField = (x, z, clear = 0) => {
    for (const p of fieldPolys.query(x, z)) {
      if (x < p.minX - clear || x > p.maxX + clear || z < p.minZ - clear || z > p.maxZ + clear) continue;
      if (insidePoly(x, z, p.pts) || (clear > 0 && polyEdgeDist(x, z, p.pts) < clear)) return true;
    }
    return false;
  };
  const nearestBuildingDist = (x, z) => {
    let best = Infinity;
    for (const p of polys.query(x, z)) {
      if (p.kind !== 'building') continue;
      if (x < p.minX - 12 || x > p.maxX + 12 || z < p.minZ - 12 || z > p.maxZ + 12) continue;
      best = Math.min(best, insidePoly(x, z, p.pts) ? 0 : polyEdgeDist(x, z, p.pts));
    }
    return best;
  };
  const inspectBuildingConflict = (x, z, trunkClear = BUILDING_EAVE_REACH_M) => {
    let bestEave = null;
    for (const p of polys.query(x, z)) {
      if (p.kind !== 'building') continue;
      const pad = p.shelter ? trunkClear + 1.8 : trunkClear;
      if (x < p.minX - pad || x > p.maxX + pad || z < p.minZ - pad || z > p.maxZ + pad) continue;
      const edgeDist = polyEdgeDist(x, z, p.pts);
      if (insidePoly(x, z, p.pts)) {
        return {
          reason: 'building_roof_conflict',
          buildingId: p.id || null,
          buildingName: p.name || null,
          shelter: !!p.shelter,
          insideFootprint: true,
          penetrationMeters: +edgeDist.toFixed(3),
        };
      }
      if (edgeDist < pad && (!bestEave || edgeDist < bestEave.edgeDistanceMeters)) {
        bestEave = {
          reason: 'building_eave_conflict',
          buildingId: p.id || null,
          buildingName: p.name || null,
          shelter: !!p.shelter,
          insideFootprint: false,
          edgeDistanceMeters: +edgeDist.toFixed(3),
          clearanceMeters: +pad.toFixed(3),
        };
      }
    }
    return bestEave;
  };
  const inspectRoadConflict = (x, z, trunkClear = 0.25) => {
    let bestPaved = null;
    let bestCurb = null;
    for (const s of roads.query(x, z)) {
      const centerD = segDist(x, z, s.ax, s.az, s.bx, s.bz);
      const halfW = s.halfWidth ?? s.r;
      const curb = s.curb ?? 0;
      if (centerD < halfW) {
        const pen = halfW - centerD;
        if (!bestPaved || pen > bestPaved.penetrationMeters) {
          bestPaved = {
            reason: 'road_pavement_conflict',
            roadId: s.id || null,
            roadKind: s.kind || null,
            roadWidthMeters: +(halfW * 2).toFixed(2),
            centerlineDistanceMeters: +centerD.toFixed(3),
            pavementHalfWidthMeters: +halfW.toFixed(3),
            curbWidthMeters: +curb.toFixed(3),
            penetrationMeters: +pen.toFixed(3),
          };
        }
      } else if (centerD < halfW + curb + trunkClear) {
        const clearance = centerD - halfW;
        if (!bestCurb || clearance < bestCurb.edgeClearanceMeters) {
          bestCurb = {
            reason: 'road_curb_clearance_conflict',
            roadId: s.id || null,
            roadKind: s.kind || null,
            roadWidthMeters: +(halfW * 2).toFixed(2),
            centerlineDistanceMeters: +centerD.toFixed(3),
            pavementHalfWidthMeters: +halfW.toFixed(3),
            curbWidthMeters: +curb.toFixed(3),
            edgeClearanceMeters: +clearance.toFixed(3),
          };
        }
      }
    }
    return bestPaved || bestCurb;
  };
  const inspectZoneConflict = (x, z) => {
    for (const p of polys.query(x, z)) {
      if (p.kind === 'building') continue;
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      if (insidePoly(x, z, p.pts)) {
        return {
          reason: p.kind === 'pond' ? 'pond_conflict' : 'athletic_zone_conflict',
          zoneId: p.id || null,
          zoneKind: p.kind,
          zoneName: p.name || null,
        };
      }
    }
    return null;
  };
  const buildingsNear = (x, z, reach) => polys.query(x, z).filter((p) => p.building && !p.shelter
    && x > p.minX - reach && x < p.maxX + reach && z > p.minZ - reach && z < p.maxZ + reach
    && (polyEdgeDist(x, z, p.pts) < reach || insidePoly(x, z, p.pts)));
  const isLush = (x, z) => lush.some((p) => x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && insidePoly(x, z, p.pts));
  return {
    onRoad, onCreek, nearCreek, onFootprint, onField, onForecourt, onTerrace,
    onEntrance, inSightline, nearestBuildingDist, buildingsNear, isLush,
    inspectBuildingConflict, inspectRoadConflict, inspectZoneConflict,
  };
}

function gateFrame(def) {
  const { dirX, dirZ, rightX, rightZ } = def;
  const ax = def.archPos.x, az = def.archPos.z;
  return {
    def,
    ax, az,
    yaw: Math.atan2(-dirX, -dirZ),
    toLocal(x, z) {
      const dx = x - ax, dz = z - az;
      return { lat: dx * rightX + dz * rightZ, s: -(dx * dirX + dz * dirZ) };
    },
    toWorld(lat, s) {
      return { x: ax + lat * rightX - s * dirX, z: az + lat * rightZ - s * dirZ };
    },
  };
}

function mergeGeometries(parts) {
  const pos = [], nor = [], uv = [], col = [];
  const withColor = parts.some((p) => p.color || p.geo.getAttribute('color'));
  for (const { geo, matrix, color } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
    const cc = color || hex('#ffffff');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      if (withColor) {
        if (c) col.push(c.getX(i), c.getY(i), c.getZ(i));
        else col.push(cc.r, cc.g, cc.b);
      }
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (withColor) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const tmpPos = new THREE.Vector3(), tmpQuat = new THREE.Quaternion(), tmpScale = new THREE.Vector3(), tmpEuler = new THREE.Euler();

function mat(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  return new THREE.Matrix4().compose(
    tmpPos.set(x, y, z),
    tmpQuat.setFromEuler(tmpEuler.set(rx, ry, rz, 'YXZ')),
    tmpScale.set(sx, sy, sz),
  );
}

function alignMatrix(a, b, radius) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length() || 1e-4;
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len));
  return new THREE.Matrix4().compose(a.clone(), q, new THREE.Vector3(radius, len, radius));
}

function swayMaterial(material, uTime, mode) {
  const bodies = {
    leaf: 'transformed.x += sin(ph) * 0.03; transformed.z += cos(ph * 0.83) * 0.025;',
    frond: 'float rr = length(transformed.xz); transformed.y += sin(ph * 1.7 + rr * 1.3) * 0.035 * rr; transformed.x += sin(ph) * 0.02 * rr; transformed.z += cos(ph * 0.9) * 0.02 * rr;',
    flag: 'float dd = max(0.0, -position.y); transformed.z += sin(uTime * 6.0 + ip.x * 0.7 + ip.z * 0.5 + position.x * 4.0) * 0.32 * dd;',
    lantern: 'transformed.y += sin(ph * 1.2) * 0.07; transformed.x += sin(ph * 0.9) * 0.05;',
    flap: 'float fid = float(gl_InstanceID); float fa = sin(uTime * 17.0 + fid * 1.7) * 0.95; float ax = abs(position.x); transformed.x = sign(position.x) * ax * cos(fa); transformed.y += ax * sin(fa);',
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
vec3 ip = vec3(0.0);
#endif
float ph = uTime * 1.35 + ip.x * 0.17 + ip.z * 0.13;
${bodies[mode]}`,
    );
  };
  material.customProgramCacheKey = () => `visca-scenery-${mode}`;
  return material;
}

function createCanvas(w, h) {
  if (typeof document === 'undefined') {
    if (typeof OffscreenCanvas === 'function') {
      try {
        const c = new OffscreenCanvas(w, h);
        if (typeof c.getContext === 'function' && c.getContext('2d')) return c;
      } catch {}
    }
    const grad = { addColorStop() {} };
    const ctx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
      createLinearGradient: () => grad, createRadialGradient: () => grad,
      measureText: (text) => ({ width: String(text || '').length * 8 }),
      fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
      quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
      fillText() {}, save() {}, restore() {}, translate() {}, rotate() {},
    };
    return { width: w, height: h, getContext: () => ctx };
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasTexture(canvas, colorSpace = THREE.SRGBColorSpace) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = colorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function fitFont(ctx, text, maxW, px, weight = '900') {
  let size = px;
  ctx.font = `${weight} ${size}px ${FONT}`;
  while (size > 8 && ctx.measureText(text).width > maxW) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${FONT}`;
  }
  return size;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function signTexture(w, h, { bg = '#1f8a4c', border = '#f2c14e', ink = '#ffffff', main, sub }) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, bg);
  g.addColorStop(1, '#16683a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const inset = h * 0.07;
  ctx.lineWidth = h * 0.045;
  ctx.strokeStyle = border;
  roundRectPath(ctx, inset, inset, w - inset * 2, h - inset * 2, h * 0.12);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mainY = sub ? h * 0.43 : h * 0.52;
  fitFont(ctx, main, w * 0.88, Math.round(h * (sub ? 0.46 : 0.62)));
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillText(main, w / 2 + h * 0.02, mainY + h * 0.025);
  ctx.fillStyle = ink;
  ctx.fillText(main, w / 2, mainY);
  if (sub) {
    fitFont(ctx, sub, w * 0.8, Math.round(h * 0.17), '700');
    ctx.fillStyle = border;
    ctx.fillText(sub, w / 2, h * 0.77);
  }
  return canvasTexture(c);
}

function emblemTexture() {
  const s = 512, c = createCanvas(s, s), ctx = c.getContext('2d'), m = s / 2;
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath(); ctx.arc(m, m, 254, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1f8a4c';
  ctx.beginPath(); ctx.arc(m, m, 236, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(m, m, 168, 0, Math.PI * 2); ctx.stroke();
  const ring = 'VISAYAS STATE UNIVERSITY • VISCA • ';
  ctx.font = `900 36px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const radius = 202;
  const total = ring.split('').reduce((acc, ch) => acc + ctx.measureText(ch).width, 0);
  let angle = -Math.PI / 2 - (total / radius) / 2;
  for (const ch of ring) {
    const cw = ctx.measureText(ch).width;
    angle += cw / radius / 2;
    ctx.save();
    ctx.translate(m + Math.cos(angle) * radius, m + Math.sin(angle) * radius);
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angle += cw / radius / 2;
  }
  ctx.fillStyle = '#fff7df';
  ctx.beginPath(); ctx.arc(m, m, 160, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f5a623';
  ctx.lineWidth = 9;
  for (let i = 0; i < 12; i++) {
    const a = Math.PI + (i / 11) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(m + Math.cos(a) * 62, 232 + Math.sin(a) * 62);
    ctx.lineTo(m + Math.cos(a) * 92, 232 + Math.sin(a) * 92);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffc93c';
  ctx.beginPath(); ctx.arc(m, 232, 50, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#3aa655';
  for (const [dx, rot] of [[-46, -0.55], [0, 0], [46, 0.55]]) {
    ctx.save();
    ctx.translate(m + dx, 250);
    ctx.rotate(rot);
    ctx.beginPath(); ctx.ellipse(0, -20, 18, 44, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#1f8a4c';
  ctx.font = `900 84px ${FONT}`;
  ctx.fillText('VSU', m, 336);
  return canvasTexture(c);
}

function reliefTexture() {
  const w = 256, h = 512, c = createCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 7;
  for (let y = 40; y < h; y += 92) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 4) * 12);
    ctx.stroke();
  }
  ctx.fillStyle = '#d6d6d6';
  for (let y = 86; y < h; y += 92) {
    for (let x = 32; x < w; x += 64) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(-1.2);
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  const t = canvasTexture(c, THREE.NoColorSpace);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

function shadowTexture() {
  const s = 64, c = createCanvas(s, s), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(20,40,20,0.55)');
  g.addColorStop(0.6, 'rgba(20,40,20,0.32)');
  g.addColorStop(1, 'rgba(20,40,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return canvasTexture(c);
}

function pennantGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.5, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return g;
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.24 : 0.58;
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
  g.center();
  return g;
}

function paperLanternGeometry() {
  return mergeGeometries([
    { geo: new THREE.SphereGeometry(0.34, 10, 8), matrix: mat(0, 0, 0, 0, 1, 1.2, 1), color: hex('#ffffff') },
    { geo: new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8), matrix: mat(0, 0.42, 0), color: hex('#5a3d2b') },
    { geo: new THREE.CylinderGeometry(0.13, 0.13, 0.08, 8), matrix: mat(0, -0.42, 0), color: hex('#5a3d2b') },
  ]);
}

function butterflyGeometry() {
  const g = new THREE.BufferGeometry();
  const v = [
    0, 0, 0.12, -0.3, 0, 0.2, -0.26, 0, -0.04,
    0, 0, 0.12, -0.26, 0, -0.04, 0, 0, -0.08,
    0, 0, -0.08, -0.26, 0, -0.04, -0.18, 0, -0.24,
    0, 0, 0.12, 0, 0, -0.08, 0.26, 0, -0.04,
    0, 0, 0.12, 0.26, 0, -0.04, 0.3, 0, 0.2,
    0, 0, -0.08, 0.18, 0, -0.24, 0.26, 0, -0.04,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

class Batch {
  constructor(group, kinds) {
    this.group = group;
    this.kinds = kinds;
    this.buckets = new Map();
    this.counts = {};
  }

  add(kind, matrix, color) {
    const e = matrix.elements;
    const key = `${kind}|${Math.floor(e[12] / CHUNK)}|${Math.floor(e[14] / CHUNK)}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { kind, items: [] }));
    b.items.push(matrix, color || null);
    this.counts[kind] = (this.counts[kind] || 0) + 1;
  }

  build() {
    const white = hex('#ffffff');
    let meshes = 0;
    for (const [key, { kind, items }] of this.buckets) {
      const def = this.kinds[kind];
      const n = items.length / 2;
      const mesh = new THREE.InstancedMesh(def.geometry, def.material, n);
      mesh.name = `scenery:${key}`;
      for (let i = 0; i < n; i++) {
        mesh.setMatrixAt(i, items[i * 2]);
        mesh.setColorAt(i, items[i * 2 + 1] || white);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = !!def.castShadow;
      mesh.receiveShadow = !!def.receiveShadow;
      if (def.renderOrder) mesh.renderOrder = def.renderOrder;
      this.group.add(mesh);
      meshes++;
    }
    this.buckets.clear();
    return meshes;
  }
}

export function buildScenery(scene, ground, options = {}) {
  const mappedSpecs = resolveMappedTreeSpecs(options);
  const G = (x, z) => {
    const v = ground(x, z);
    return Number.isFinite(v) ? v : 0;
  };
  const rng = mulberry32(0x5653551);
  const rand = (a, b) => a + (b - a) * rng();
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const uTime = { value: 0 };
  const group = new THREE.Group();
  group.name = 'Visca scenery';
  scene.add(group);

  const blocker = buildBlocker();
  const frames = Object.values(VSU_GATES).map(gateFrame);
  const upper = frames.find((f) => f.def.id === 'upper-main') || frames[0];
  const lower = frames.find((f) => f !== upper);

  const inCore = (x, z) => x >= CORE.minX && x <= CORE.maxX && z >= CORE.minZ && z <= CORE.maxZ;
  const onLand = (x, z, chmVal = 0, allowSeafront = false) => {
    if (x <= BOUNDS.minX || x >= BOUNDS.maxX || z <= BOUNDS.minZ || z >= BOUNDS.maxZ) return false;
    const dCoast = x - getCoastlineX(z);
    const elev = G(x, z);
    if (allowSeafront) return dCoast >= 1.5 && elev > 0.2;
    if (chmVal >= 7) return dCoast >= 10.5 && elev >= 0.9;
    return dCoast >= 18.0 && elev >= 1.05;
  };

  const gateArea = (f, x, z, r) => {
    const { lat, s } = f.toLocal(x, z);
    if (f === upper) return Math.abs(lat) < 18.5 + r && s > -6.0 - r && s < 28.5 + r;
    return Math.abs(lat) < 14.0 + r && s > -6.5 - r && s < 7.5 + r;
  };
  const inCorridor = (f, x, z, r, sMin, sMax) => {
    const { lat, s } = f.toLocal(x, z);
    return s > sMin - r && s < sMax + r && Math.abs(lat) < PATH_CLEAR + r;
  };
  const viewSpan = upper.toLocal(VIEW.x, VIEW.z).s;
  const inViewWedge = (x, z, r) => {
    const { lat, s } = upper.toLocal(x, z);
    if (s < -12 || s > viewSpan + 4) return false;
    const half = s < -2 ? 6.5 : PATH_CLEAR + Math.max(0, viewSpan - s) * 0.45;
    return Math.abs(lat) < half + r;
  };
  const reserved = (x, z, r) =>
    frames.some((f) => gateArea(f, x, z, r))
    || inCorridor(upper, x, z, r, -12, viewSpan + 16)
    || (lower && inCorridor(lower, x, z, r, -22, 28))
    || inViewWedge(x, z, r);

  const canPlaceTree = (x, z, clear, { explicit = false, allowField = false, allowSeafront = false, chmVal = 0 } = {}) => {
    if (!onLand(x, z, chmVal, allowSeafront)) return false;
    if (inPond(x, z) || inRainTreeGrove(x, z)) return false;
    if (!allowField && blocker.onField(x, z, explicit ? 0 : 0.75)) return false;
    if (blocker.onRoad(x, z, clear)) return false;
    if (blocker.onCreek(x, z, explicit ? 0.5 : 0.95)) return false;
    if (blocker.onFootprint(x, z, clear)) return false;
    if (blocker.onForecourt(x, z, explicit ? 0.45 : clear)) return false;
    if (blocker.onTerrace(x, z, explicit ? 0.5 : clear)) return false;
    if (blocker.onEntrance(x, z, explicit ? 0.35 : 0.75)) return false;
    if (reserved(x, z, explicit ? 0.25 : 0.65)) return false;
    if (!explicit && blocker.inSightline(x, z, 0.75)) return false;
    return true;
  };

  const canPlaceUnderstory = (x, z, clear = 0.65) => {
    if (x <= BOUNDS.minX || x >= BOUNDS.maxX || z <= BOUNDS.minZ || z >= BOUNDS.maxZ) return false;
    if (x - getCoastlineX(z) < 12.0 || G(x, z) < 0.95) return false;
    if (inPond(x, z) || blocker.onField(x, z, 0.35)) return false;
    if (blocker.onRoad(x, z, clear + 0.35)) return false;
    if (blocker.onCreek(x, z, 0.25)) return false;
    if (blocker.onFootprint(x, z, clear)) return false;
    if (blocker.onForecourt(x, z, 0.55)) return false;
    if (blocker.onTerrace(x, z, 0.55)) return false;
    if (blocker.onEntrance(x, z, 0.55)) return false;
    if (reserved(x, z, 0.45)) return false;
    if (blocker.inSightline(x, z, 0.45)) return false;
    return true;
  };

  const placed = new SpatialIndex(16, 10);
  const crowded = (x, z, r) => {
    for (const p of placed.query(x, z)) if (Math.hypot(p.x - x, p.z - z) < p.r + r) return true;
    return false;
  };
  const claim = (x, z, r) => {
    const item = { x, z, r };
    placed.insert(item, x - r, z - r, x + r, z + r);
  };
  const placedShrubs = new SpatialIndex(12, 4);
  const crowdedShrub = (x, z, r) => {
    for (const p of placedShrubs.query(x, z)) if (Math.hypot(p.x - x, p.z - z) < p.r + r) return true;
    return false;
  };
  const claimShrub = (x, z, r) => {
    const item = { x, z, r };
    placedShrubs.insert(item, x - r, z - r, x + r, z + r);
  };

  // Precompute 5 m canopy height grid and coverage tracker directly from crowns.js.
  const chmGrid = new Uint8Array(CHM_COLS * CHM_ROWS);
  const covGrid = new Float32Array(CHM_COLS * CHM_ROWS);
  for (let gz = 0; gz < CHM_ROWS; gz++) {
    const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    const rowOff = gz * CHM_COLS;
    for (let gx = 0; gx < CHM_COLS; gx++) {
      chmGrid[rowOff + gx] = crownHeight(CHM_ORIGIN_X + gx * CHM_CELL + 2.5, wz);
    }
  }
  const chmCell = (gx, gz) =>
    (gx >= 0 && gx < CHM_COLS && gz >= 0 && gz < CHM_ROWS ? chmGrid[gz * CHM_COLS + gx] : 0);
  const chmAt = (x, z) =>
    chmCell(Math.floor((x - CHM_ORIGIN_X) / CHM_CELL), Math.floor((z - CHM_ORIGIN_Z) / CHM_CELL));
  const stampCoverage = (x, z, radius, height) => {
    const r = Math.max(2.5, radius);
    const gx0 = Math.max(0, Math.floor((x - r - CHM_ORIGIN_X) / CHM_CELL));
    const gx1 = Math.min(CHM_COLS - 1, Math.floor((x + r - CHM_ORIGIN_X) / CHM_CELL));
    const gz0 = Math.max(0, Math.floor((z - r - CHM_ORIGIN_Z) / CHM_CELL));
    const gz1 = Math.min(CHM_ROWS - 1, Math.floor((z + r - CHM_ORIGIN_Z) / CHM_CELL));
    for (let gz = gz0; gz <= gz1; gz++) {
      const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
      const rowOff = gz * CHM_COLS;
      for (let gx = gx0; gx <= gx1; gx++) {
        const wx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
        const d = Math.hypot(wx - x, wz - z);
        if (d > r) continue;
        const eff = height * Math.max(0.35, 1 - 0.52 * (d / r));
        if (eff > covGrid[rowOff + gx]) covGrid[rowOff + gx] = eff;
      }
    }
  };

  function analyzeCrown(x, z, fallbackH = 0) {
    const gx = Math.floor((x - CHM_ORIGIN_X) / CHM_CELL);
    const gz = Math.floor((z - CHM_ORIGIN_Z) / CHM_CELL);
    const h0 = chmCell(gx, gz);
    let hPeak3 = h0, cnt3 = 0, wSum = 0, cxAcc = 0, czAcc = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nh = chmCell(gx + dx, gz + dz);
        if (nh > hPeak3) hPeak3 = nh;
        if (nh >= 4) {
          cnt3++;
          const w = nh - 2;
          wSum += w;
          cxAcc += dx * w;
          czAcc += dz * w;
        }
      }
    }
    const H = h0 >= 4
      ? h0
      : hPeak3 >= 4
        ? Math.max(4, Math.min(hPeak3, Math.round(hPeak3 * 0.88)))
        : fallbackH;
    const hRef = Math.max(4, H);
    let cntPlateau = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (chmCell(gx + dx, gz + dz) >= Math.max(4, hRef * 0.72)) cntPlateau++;
      }
    }
    let cnt5 = 0;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (chmCell(gx + dx, gz + dz) >= 4) cnt5++;
      }
    }
    const plateau = cntPlateau / 9;
    const fill3 = cnt3 / 9;
    const fill5 = cnt5 / 25;
    const dCoast = x - getCoastlineX(z);
    const hSig = hash2(gx * 3 + 17, gz * 5 - 11);

    let species = 'round';
    if (H > 0 && H < 5.2) {
      species = 'bush';
    } else if (dCoast < 95 && H >= 6 && H <= 18.5 && !(plateau > 0.78 && H > 14)) {
      const palmProb = dCoast < 28 ? 0.58 : dCoast < 58 ? 0.36 : 0.22;
      if (hSig < palmProb) species = 'palm';
      else species = plateau >= 0.56 && H >= 8.5 ? 'umbrella' : H >= 15.5 ? 'tall' : 'round';
    } else if (plateau >= 0.56 && H >= 8.5 && H <= 22.5) {
      species = 'umbrella';
    } else if (H >= 15.5 && (plateau < 0.56 || H >= 22.5)) {
      species = 'tall';
    }

    const baseR = species === 'umbrella'
      ? Math.min(8.4, Math.max(4.0, 2.0 + H * 0.34))
      : species === 'tall'
        ? Math.min(6.1, Math.max(2.7, 1.5 + H * 0.19))
        : species === 'palm'
          ? Math.min(3.8, Math.max(2.4, 1.9 + H * 0.1))
          : species === 'bush'
            ? Math.min(2.3, Math.max(1.1, 0.75 + H * 0.28))
            : Math.min(6.4, Math.max(2.5, 1.4 + H * 0.25));
    const footScale = Math.max(0.8, Math.min(1.16, 0.78 + 0.38 * fill3));
    const outerBoost = inCore(x, z) ? 1.0 : 1.14;
    const radius = baseR * footScale * outerBoost;

    const offX = wSum ? Math.max(-1.85, Math.min(1.85, (cxAcc / wSum) * 2.1)) : 0;
    const offZ = wSum ? Math.max(-1.85, Math.min(1.85, (czAcc / wSum) * 2.1)) : 0;
    return { H, h0, hPeak3, radius, species, plateau, fill3, fill5, offX, offZ, dCoast };
  }

  const timber=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  const leaves=mode=>swayMaterial(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}),uTime,mode);
  const leafMat=leaves('leaf');
  const plant=(shape,material=leafMat,bend)=>({
    geometry:plantGeometry(shape,bend),material,castShadow:true,receiveShadow:true,
  });
  const kinds = {
    rain:plant(tri=>rainTree({face:(c,...p)=>tri(...p,c)},1,1,7),timber),
    trunk:plant(wood,timber),
    blob:plant(crown),
    parasol:plant(parasol),
    shrub:plant(shrub),
    fern:plant(fern),
    palmTrunkA:plant(stem,timber,.5),
    palmTrunkB:plant(stem,timber,1.6),
    palmCrown:plant(coconut,leaves('frond')),
    bloom: {
      geometry: new THREE.IcosahedronGeometry(1, 0),
      material: swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.55, flatShading: true }), uTime, 'leaf'),
      castShadow: false, receiveShadow: true,
    },
    box: {
      geometry: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      material: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      castShadow: true, receiveShadow: true,
    },
    pole: {
      geometry: new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0),
      material: new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      castShadow: true, receiveShadow: false,
    },
    pennant: {
      geometry: pennantGeometry(),
      material: swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), uTime, 'flag'),
      castShadow: true, receiveShadow: false,
    },
    shadow: {
      geometry: new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({
        map: shadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
      }),
      renderOrder: 1,
    },
  };
  const batch = new Batch(group, kinds);
  const stats = {
    trees: 0, palms: 0, bushes: 0, tufts: 0, heroPalms: 0, heroTrees: 0,
    pennants: 0, lanterns: 0, gates: 0,
    mapped: 0, mappedSourceTotal: mappedSpecs.length, mappedQuarantined: 0,
    rowTrees: 0, photoTrees: 0, rasterTrees: 0, recoveredTrees: 0, namedTrees: 0,
    understoryShrubs: 0, understoryFerns: 0,
    forms: { umbrella: 0, round: 0, tall: 0, palm: 0, bush: 0 },
    provenance: {
      mappedNodes: { sourceTotal: mappedSpecs.length, rendered: 0, quarantined: 0 },
      estimatedRows: { sourceRows: rows.length, rendered: 0 },
      namedPlantings: {
        rendered: 0,
        bySite: { aric: 0, library: 0, seafront: 0, mabolo: 0, conventionCenter: 0, balayAlumni: 0 },
      },
      canopyInferred: { rendered: 0, photoGuided: 0, chmPeaks: 0, chmRecovery: 0 },
      renderedStemsTotal: 0,
    },
  };
  const stemLedger = [];
  const mappedInventory = [];
  const quarantinedInventory = [];
  const rowInventory = [];
  const registerStem = ({ x, y, z, groundY, stemKind, species, H, R, provenance, subProvenance, meta = null }) => {
    const entry = {
      provenance,
      subProvenance,
      stemKind,
      species,
      base: { x, y, z },
      groundY,
      heightMeters: H,
      crownRadiusMeters: R,
      ...(meta || {}),
    };
    stemLedger.push(entry);
    stats.provenance.renderedStemsTotal++;
    if (provenance === 'mapped_node') {
      stats.mapped++;
      stats.provenance.mappedNodes.rendered++;
    } else if (provenance === 'estimated_row') {
      stats.rowTrees++;
      stats.provenance.estimatedRows.rendered++;
    } else if (provenance === 'named_planting') {
      stats.namedTrees++;
      stats.provenance.namedPlantings.rendered++;
      if (meta?.site && Object.hasOwn(stats.provenance.namedPlantings.bySite, meta.site)) {
        stats.provenance.namedPlantings.bySite[meta.site]++;
      }
    } else if (provenance === 'canopy_inferred') {
      stats.provenance.canopyInferred.rendered++;
      if (subProvenance === 'chm_photo_guided') {
        stats.photoTrees++;
        stats.provenance.canopyInferred.photoGuided++;
      } else if (subProvenance === 'chm_peak') {
        stats.rasterTrees++;
        stats.provenance.canopyInferred.chmPeaks++;
      } else if (subProvenance === 'chm_residual_recovery') {
        stats.rasterTrees++;
        stats.recoveredTrees++;
        stats.provenance.canopyInferred.chmRecovery++;
      }
    }
    return entry;
  };

  const groundNormal = (x, z) => {
    const hx = G(x + 1, z) - G(x - 1, z), hz = G(x, z + 1) - G(x, z - 1);
    return new THREE.Vector3(-hx / 2, 1, -hz / 2).normalize();
  };
  const addShadow = (x, z, r) => {
    if (!inCore(x, z)) return;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, groundNormal(x, z));
    batch.add('shadow', new THREE.Matrix4().compose(new THREE.Vector3(x, G(x, z) + 0.07, z), q, new THREE.Vector3(r, 1, r)));
  };

  const FLOWERING = ['#ff9ec4', '#ff6a3d', '#ffd23f', '#c39bff', '#ff7aa8'];
  const canopyColor = () => (rng() < 0.04 ? hex(pick(FLOWERING)) : hsl(rand(0.22, 0.36), rand(0.45, 0.66), rand(0.33, 0.5)));
  const trunkColor = () => hsl(rand(0.06, 0.09), rand(0.35, 0.5), rand(0.25, 0.36));
  const shade = (c, k) => c.clone().offsetHSL(rand(-0.015, 0.015), 0, k);
  const CANOPY_PALETTE = ['#3a7439', '#2e6c46', '#468040', '#3d704f', '#4f8538'];

  // Roof height over a point, from the same mapped height, footing rule, long
  // axis, overhang and pitches as the standard roof in buildings.js.
  const roofs = new Map();
  const roofOver = ({ building: b }, x, z) => {
    let r = roofs.get(b.id);
    if (!r) {
      let top = G(b.cx, b.cz), long = 0, ax = 1, az = 0;
      b.pts.forEach(([p, q], i) => {
        const [u, v] = b.pts[(i + 1) % b.pts.length], len = Math.hypot(u - p, v - q);
        top = Math.max(top, G(p, q), G((p + u) / 2, (q + v) / 2));
        if (len > long) { long = len; ax = (u - p) / len; az = (v - q) / len; }
      });
      const across = b.pts.map(([p, q]) => q * ax - p * az), along = b.pts.map(([p, q]) => p * ax + q * az);
      const lo = Math.min(...across) - 0.55, hi = Math.max(...across) + 0.55;
      r = {
        eave: top + 0.12 + b.height, ax, az, lo, hi, start: Math.min(...along) - 0.55, end: Math.max(...along) + 0.55,
        slope: /flat|terraced/.test(b.roofType) ? 0 : Math.min(0.42, 8 / (hi - lo)), hip: b.roofType === 'hip',
      };
      roofs.set(b.id, r);
    }
    const q = z * r.ax - x * r.az, s = x * r.ax + z * r.az;
    const rise = Math.min(q - r.lo, r.hi - q) * r.slope;
    return r.eave + (r.hip ? Math.min(rise, (s - r.start) * 0.55, (r.end - s) * 0.55) : rise);
  };
  // Deepest point of one plant inside a building, as a vector back to the wall.
  const wallHit = (kind, matrix, near) => {
    const p = kinds[kind].geometry.attributes.position, v = new THREE.Vector3();
    let hit = null, inside = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      for (const b of near) {
        if (v.x < b.minX || v.x > b.maxX || v.z < b.minZ || v.z > b.maxZ || !insidePoly(v.x, v.z, b.pts)) continue;
        if (v.y >= roofOver(b, v.x, v.z)) continue;
        const edge = toEdge(v.x, v.z, b.pts);
        inside++;
        if (!hit || edge[2] > hit[2]) hit = edge;
      }
    }
    if (hit) hit.share = inside / p.count;
    return hit;
  };
  // Slide a crown lobe or shrub off any wall it would pass through. Small
  // brushes stay, and nothing here draws from the shared random sequence.
  const WALL_BRUSH_M = 0.2;
  const foliageNear = (e) => blocker.buildingsNear(e[12], e[14], 1.2 * Math.max(Math.hypot(e[0], e[2]), Math.hypot(e[8], e[10])));
  const clearWalls = (kind, matrix) => {
    const e = matrix.elements, near = foliageNear(e);
    for (let pass = 0; near.length && pass < 6; pass++) {
      const hit = wallHit(kind, matrix, near);
      if (!hit || hit[2] < (pass ? 0.02 : WALL_BRUSH_M)) return;
      e[12] += hit[0];
      e[14] += hit[1];
    }
  };
  // A rain tree is one mesh with its trunk, so it cannot slide. Narrow the
  // crown instead, and only when a real share of it is inside a building.
  const rainFit = (matrix) => {
    const near = foliageNear(matrix.elements);
    for (let fit = 1; near.length && fit > 0.7; fit -= 0.05) {
      const hit = wallHit('rain', matrix.clone().scale(new THREE.Vector3(fit, 1, fit)), near);
      if (!hit || hit.share < 0.045 || hit[2] < WALL_BRUSH_M) return fit;
    }
    return 1;
  };

  // Place broadleaf trees and woody shrubs scaled directly to target top height H
  // and horizontal crown radius R derived from the CHM raster and survey data.
  function addTree(x, z, species, targetH, targetR, color = canopyColor(), { checkLobes = false, requireChm = false, inferred = checkLobes, turn = 0 } = {}) {
    const y = G(x, z);
    const core = inCore(x, z);
    const yaw = hash2(Math.round(x * 13 + 7), Math.round(z * 13 - 5)) * Math.PI * 2 + turn;
    const tone = hash2(Math.round(x * 10), Math.round(z * 10));
    const tc = trunkColor().lerp(hex('#e8cbab'), 0.25);

    const addTrunk = (height, spread) => {
      batch.add('trunk', mat(x, y - 0.14, z, yaw, spread, height + 0.14, spread), tc);
      if (core && tone < 0.34 && canPlaceUnderstory(x, z, 0.55)) {
        const s = 0.78 + tone * 1.15;
        batch.add('fern', mat(x + 0.28 * Math.sin(yaw), y - 0.025, z + 0.28 * Math.cos(yaw), yaw, s, s, s));
        stats.understoryFerns++;
      }
    };
    const addLobe = (lx, ly, lz, rx, ry, k = 0, forceKind = null) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const wx = x + lx * c - lz * s, wz = z + lx * s + lz * c;
      if (checkLobes && (!canPlaceUnderstory(wx, wz, 0.55) || (requireChm && chmAt(wx, wz) < 3))) return false;
      const kind = forceKind || (species === 'bush' ? 'shrub' : species === 'umbrella' ? 'parasol' : 'blob');
      const rotation = rand(0, 6.28);
      const hue = shade(color, k);
      const light = hue.r > hue.g ? 0.56 : 0.77;
      hue.lerp(hex('#daf1a0'), light * 0.42).multiplyScalar(0.84 + 0.34 * tone);
      const placement = mat(
        wx, (checkLobes ? G(wx, wz) : y) + ly, wz, rotation,
        rx * 1.05, ry, rx * (0.94 + tone * 0.18),
        0.09 * Math.sin(rotation), 0.12 * Math.cos(yaw + rotation),
      );
      if (inferred) clearWalls(kind, placement);
      if (checkLobes) placement.elements[13] = G(placement.elements[12], placement.elements[14]) + ly;
      batch.add(kind, placement, hue);
      return true;
    };

    if (species === 'bush') {
      const H = Math.max(0.75, Math.min(4.6, targetH));
      const R = Math.max(0.55, Math.min(2.6, targetR));
      const n = H > 2.15 ? 2 : 1;
      let emitted = 0;
      for (let i = 0; i < n; i++) {
        const a = yaw + (i * Math.PI * 2) / n + rand(-0.3, 0.3);
        const d = (i === 0 ? 0.0 : 0.32) * R;
        const sh = (H / 1.38) * rand(0.9, 1.04);
        const sr = (R / 0.96) * rand(0.78, 0.96);
        if (addLobe(Math.cos(a) * d, sh * 0.56, Math.sin(a) * d, sr, sh, rand(-0.04, 0.05), 'shrub')) emitted++;
      }
      if (!emitted) return false;
      addShadow(x, z, R * 1.02);
      stats.bushes++;
      stats.forms.bush++;
      return true;
    }

    const H = Math.max(4.0, Math.min(33.0, targetH));
    let R = Math.max(2.1, Math.min(9.2, targetR));

    let stemKind = 'trunk';
    if (species === 'umbrella' && (H >= 9.2 || !core || tone < 0.84)) {
      // rainTree prototype spans Y=[0,1], horizontal radius ~0.92 -> exact H and R.
      const sx = R / 0.92;
      const sz = sx * (0.93 + 0.14 * tone);
      const placement = mat(x, y - 0.14, z, yaw, sx, H + 0.14, sz);
      const fit = inferred ? rainFit(placement) : 1;
      if (fit < 1) placement.scale(new THREE.Vector3(fit, 1, fit));
      R *= fit;
      batch.add('rain', placement, hex('#e2f2dc'));
      stemKind = 'rain';
    } else if (species === 'umbrella') {
      const trunkH = H * 0.67;
      addTrunk(trunkH, R * 0.82);
      const cy = H * 0.79;
      const topRy = (H - cy) / 0.6;
      addLobe(0, cy, 0, R * 0.56, topRy, 0.04, 'parasol');
      const n = core ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.22, 0.22);
        const ly = H * rand(0.7, 0.77);
        addLobe(Math.cos(a) * R * 0.54, ly, Math.sin(a) * R * 0.54, R * rand(0.42, 0.5), (H - ly) * 1.15, rand(-0.04, 0.03), 'parasol');
      }
    } else if (species === 'tall') {
      const trunkH = H * 0.65;
      addTrunk(trunkH, R * 0.72);
      addLobe(0, H * 0.56, 0, R * 0.66, H * 0.22, -0.03, 'blob');
      addLobe(R * 0.08, H * 0.74, 0, R * 0.54, H * 0.2, 0.02, 'blob');
      addLobe(-R * 0.05, H * 0.88, R * 0.04, R * 0.36, (H * 0.12) / 0.87, 0.06, 'blob');
      if (core) {
        for (let i = 0; i < 2; i++) {
          const a = i * Math.PI + rand(-0.6, 0.6);
          addLobe(Math.cos(a) * R * 0.44, H * rand(0.6, 0.72), Math.sin(a) * R * 0.44, R * 0.38, H * 0.15, rand(-0.02, 0.04), 'blob');
        }
      }
    } else {
      const trunkH = H * 0.56;
      addTrunk(trunkH, R * 0.78);
      const cy = H * 0.66;
      addLobe(0, cy, 0, R * 0.64, H * 0.24, 0, 'blob');
      const n = core ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        const d = R * rand(0.4, 0.5);
        addLobe(Math.cos(a) * d, cy + rand(-0.06, 0.07) * H, Math.sin(a) * d, R * rand(0.44, 0.54), H * 0.19, rand(-0.05, 0.06), 'blob');
      }
      addLobe(rand(-0.08, 0.08) * R, H * 0.83, rand(-0.08, 0.08) * R, R * 0.41, (H * 0.17) / 0.87, 0.07, 'blob');
    }
    addShadow(x, z, R * 0.96);
    stats.trees++;
    stats.forms[species] = (stats.forms[species] || 0) + 1;
    return { stemKind, baseY: y - 0.14, groundY: y, H, R };
  }

  function addPalm(x, z, targetH, leanYaw = rand(0, Math.PI * 2), bent = rng() < 0.55, targetR = 3.1) {
    const y = G(x, z);
    const dwarf = targetH < 4;
    const crownScale = dwarf ? Math.min(1, targetH / 4) : Math.max(0.76, Math.min(1.22, targetR / 3.1));
    const trunkH = dwarf ? targetH : Math.max(3.6, targetH - 1.35 * crownScale);
    const girth = rand(0.9, 1.12) * (dwarf ? crownScale : Math.min(1.15, Math.max(0.85, trunkH / 8.5)));
    const bend = bent ? 1.6 : 0.5;
    const stemKind = bent ? 'palmTrunkB' : 'palmTrunkA';
    batch.add(
      stemKind,
      mat(x, y - 0.25, z, leanYaw, girth, trunkH + 0.25, girth),
      hsl(0.08, 0.2, rand(0.49, 0.68)),
    );
    const off = bend * girth;
    const cx = x + Math.cos(leanYaw) * off, cz = z - Math.sin(leanYaw) * off;
    batch.add(
      'palmCrown',
      mat(cx, y + trunkH, cz, rand(0, 6.28), crownScale, crownScale, crownScale, rand(-0.06, 0.06), rand(-0.06, 0.06)),
      hsl(rand(0.24, 0.3), rand(0.25, 0.45), rand(0.85, 1)),
    );
    addShadow(cx, cz, 2.35 * crownScale);
    stats.palms++;
    stats.forms.palm++;
    return { stemKind, baseY: y - 0.25, groundY: y, H: targetH, R: targetR };
  }

  function addTuft(x, z, bloomColor, scale = 1, lift = 0) {
    const y = G(x, z) + lift;
    batch.add('shrub', mat(x, y + 0.08 * scale, z, rand(0, 6.28), 0.42 * scale, 0.26 * scale, 0.42 * scale), hsl(rand(0.25, 0.33), 0.6, rand(0.32, 0.42)));
    const n = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = rand(0.05, 0.28) * scale;
      const r = rand(0.07, 0.11) * scale;
      batch.add('bloom', mat(x + Math.cos(a) * d, y + rand(0.26, 0.4) * scale, z + Math.sin(a) * d, rng() * 6.28, r), bloomColor);
    }
    stats.tufts++;
  }

  const BLOOMS = ['#ff5e9c', '#ffd23f', '#ff8c42', '#ffffff', '#b388ff', '#ff4d4d', '#7fd8ff'];

  const gateMats = {
    ...Object.fromEntries(Object.entries({
      iron:0x283239,brass:0xa78d52,glasslight:0xffefad,cell:0x405c73,trim:0xbac0bb,
      drive:0x656e70,joint:0x727b70,sandstone:0xd6cca9,aqua:0xa9d5cd,plaster:0xe4e5d9
    }).map(([key,color])=>[key,new THREE.MeshLambertMaterial({color})])),
    planting: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    white: new THREE.MeshStandardMaterial({ color: '#fbfaf4', roughness: 0.35 }),
    relief: new THREE.MeshStandardMaterial({ color: '#fdfcf7', roughness: 0.4, bumpMap: reliefTexture(), bumpScale: .65 }),
    cream: new THREE.MeshStandardMaterial({ color: '#efe3c6', roughness: 0.72 }),
    silver: new THREE.MeshStandardMaterial({color:'#cbd1d4',roughness:.51,metalness:.18}),
    lattice: new THREE.MeshStandardMaterial({color:'#63ada4',roughness:.65}),
    seam: new THREE.MeshStandardMaterial({color:'#455260',roughness:.75}),
    hedge: new THREE.MeshStandardMaterial({color:'#517d2c',roughness:.85}),
    green: new THREE.MeshStandardMaterial({ color: '#1f8a4c', roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: 0.32, metalness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({ color: '#2d4f6c', roughness: 0.18, metalness: 0.2 }),
    wood: new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.9 }),
    soil: new THREE.MeshStandardMaterial({ color: '#5b3f26', roughness: 1 }),
    red: new THREE.MeshStandardMaterial({ color: '#e84a3c', roughness: 0.55 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#f6c33b', roughness: 0.55 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcf6b', emissiveIntensity: 0.9, roughness: 0.4 }),
  };
  const gateParts = new Map();
  const part = (key, geo, matrix, color) => {
    let list = gateParts.get(key);
    if (!list) gateParts.set(key, (list = []));
    list.push({ geo, matrix, color });
  };
  const signMaterials = [];
  const signMesh = (texture, w, h, matrix, emissive = 0.22) => {
    const m = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: emissive, roughness: 0.55 });
    signMaterials.push(m);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.applyMatrix4(matrix);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const unitBox = new THREE.BoxGeometry(1,1,1);
  const globe = new THREE.SphereGeometry(1,12,9);
  const roofGeo = new THREE.ConeGeometry(2.75, 1.3, 4).rotateY(Math.PI / 4);
  const lampGeo = new THREE.SphereGeometry(0.16, 10, 8);

  const emblem = emblemTexture();
  const nameplate = createCanvas(2048,128);
  const lettering = nameplate.getContext('2d');
  lettering.font='bold 111px Georgia, serif';
  lettering.textAlign='center';lettering.fillStyle='#24373f';
  lettering.fillText('VISAYAS STATE UNIVERSITY',1024,108,2010);
  const nameMap=canvasTexture(nameplate);
  const heart = createCanvas(640,180), label = heart.getContext('2d');
  label.fillStyle='#087047';label.fillRect(0,0,640,180);
  label.font='900 155px Arial';label.fillStyle='#ffe053';label.fillText('V S U',180,147,430);
  label.fillStyle='#d52335';label.beginPath();label.moveTo(90,151);
  label.bezierCurveTo(-90,10,92,0,90,57);label.bezierCurveTo(125,-23,245,55,90,151);label.fill();
  const heartMap=canvasTexture(heart);
  const guardSign = signTexture(512, 128, { bg: '#ffffff', border: '#1f8a4c', ink: '#1f8a4c', main: 'GUARD HOUSE' });

  function buildGate(f) {
    const { def } = f;
    const archY = G(f.ax, f.az);
    const world = new THREE.Matrix4().compose(new THREE.Vector3(f.ax, archY, f.az), new THREE.Quaternion().setFromAxisAngle(UP, f.yaw), new THREE.Vector3(1, 1, 1));
    const W = (local) => new THREE.Matrix4().multiplyMatrices(world, local);
    const localGround = (lat, s) => {
      const p = f.toWorld(lat, s);
      return G(p.x, p.z) - archY;
    };
    const roadHalf = Math.max(4.6, (def.roadWidth || 9.2) * 0.5);
    const ox = 12.2, beamY = 5.45;
    const box = (key,x,y,z,w,h,d,angle=0) => part(key,unitBox,W(mat(x,y,z,0,w,h,d,0,angle)));
    const orb = (key,x,y,z,a,b=a,c=a) => part(key,globe,W(mat(x,y,z,0,a,b,c)));
    function line(key,ax,ay,bx,by,z,w=.085){
      box(key,(ax+bx)/2,(ay+by)/2,z,Math.hypot(bx-ax,by-ay),w,w,Math.atan2(by-ay,bx-ax));
    }
    // Cellular metalwork above the pedestrian gates and behind the seal.
    function screen(x,y,w,h,cols,rows){
      const nodes=[];
      for(let j=0;j<=rows;j++){
        nodes[j]=[];
        for(let i=0;i<=cols;i++){
          const xx=x+w*((i+(i&&i<cols?.25*Math.sin(j*3.1+i*7):0))/cols-.5);
          const yy=y+h*((j+(j&&j<rows?.24*Math.cos(i*8+j*4):0))/rows-.5);
          nodes[j].push([xx,yy]);
          if(i)line('lattice',...nodes[j][i-1],xx,yy,.04);
          if(j)line('lattice',...nodes[j-1][i],xx,yy,.04);
          if(i&&j&&(i+j)%3===1)line('lattice',...nodes[j-1][i-1],xx,yy,.04);
        }
      }
    }
    const addSeal=(r,y,z)=>{
      const seal = new THREE.MeshStandardMaterial({map:emblem,roughness:.6,side:THREE.DoubleSide});
      signMaterials.push(seal);
      const disc=new THREE.Mesh(new THREE.CircleGeometry(r,48),seal);
      disc.applyMatrix4(W(mat(0,y,z)));group.add(disc);
    };
    if(f===upper){
      buildGateway({
        ground:localGround,box,orb,part,W,mat,
        clear:(x,z,r)=>{
          const p=f.toWorld(x,z);
          return !blocker.onRoad(p.x,p.z,r)&&!blocker.onFootprint(p.x,p.z,r);
        },
        palm:{trunk:kinds.palmTrunkA.geometry,crown:kinds.palmCrown.geometry},
      });
      const {sign,medallion}=GATEWAY;
      signMesh(heartMap,sign.width-.08,sign.height-.1,W(mat(0,sign.y,sign.z+.165)),.18);
      addSeal(medallion.radius,medallion.y,medallion.z);
    }else{
    box('seam',0,-.18,0,4.55,.72,1.95);
    for(const side of [-1,1]){
      box('lamp',side*5,beamY-.18,0,5.55,.045,.22);
      // Both wrought-iron leaves stand open along each travel lane.
      for(const offset of [2.26,7.55]){
        const xx=side*offset;
        for(let j=0;j<15;j++){
          const z=.09+j*.197, h=2.36+.24*Math.sin(Math.PI*j/14);
          box('soil',xx,h*.5+.11,z,.046,h,.046);
          orb('gold',xx,h+.12,z,.045,.082,.045);
        }
        for(const h of [.14,1.11,2.22])box('soil',xx,h,1.47,.085,.08,2.86);
        for(let j=0;j<4;j++)for(const angle of [-.62,.62])
          part('soil',unitBox,W(mat(xx,.62,.43+j*.69,0,.075,1.17,.052,angle,0)));
      }
      box('cream',side*5,beamY,0,5.84,.32,.49);
      for(const px of [7.78,9.85]){
        const top=px<8?beamY:4.47;
        box('cream',side*px,(top-.8)/2,0,.30,top+.95,.45);
        orb('white',side*px,top+.34,0,.195);
      }
      for(const h of [3.17,4.45])box('cream',side*8.82,h,0,2.16,.19,.33);
      screen(side*8.8,3.81,1.83,1.15,3,2);
      box('seam',side*1.59,3.47,0,1.15,7.07,1.46);
      for(let i=0;i<3;i++)box('silver',side*1.59,1.01+i*2.02,0,1.12,1.991,1.49);
      box('silver',side*1.59,6.54,0,1.12,.96,1.49);
    }
    box('silver',0,6.54,0,2.06,.96,1.49);
    box('silver',0,2.63,0,2.1,.22,1.35);
    screen(0,3.12,2.11,5.85,3,8);
    const letters=signMesh(nameMap,4.6,.31,W(mat(0,7.207,.49)),.12);
    letters.material.transparent=true;letters.material.alphaTest=.3;
    addSeal(.78,4.59,.31);
      for(let i=-2;i<=2;i++){
        orb('stone',i*.71,.23,1.05,.33,.36,.33);
        orb('hedge',i*.71,.56,1.05,.38,.42,.37);
      }
    }
    const candidates = [[14, -7], [-14, -7], [16, 1], [-16, 1]];
    for (const [lx, ls] of candidates) {
      const p = f.toWorld(lx, ls);
      if (blocker.onRoad(p.x, p.z, 2.74) || blocker.onFootprint(p.x, p.z, 2.3)) continue;
      const gy = localGround(lx, ls);
      const ry = lx > 0 ? -Math.PI / 2 : Math.PI / 2;
      const G2 = (m) => W(new THREE.Matrix4().multiplyMatrices(mat(lx, gy, ls, ry), m));
      part('stone', unitBox, G2(mat(0, -0.6, 0, 0, 3.6, 0.85, 3.2)));
      part('white', unitBox, G2(mat(0, 1.4, 0, 0, 3.2, 2.6, 2.8)));
      part('glass', unitBox, G2(mat(0, 1.55, 1.42, 0, 2.4, 1.05, 0.06)));
      part('glass', unitBox, G2(mat(1.62, 1.55, 0.2, 0, 0.06, 1.05, 1.6)));
      part('glass', unitBox, G2(mat(-1.62, 1.55, 0.2, 0, 0.06, 1.05, 1.6)));
      part('wood', unitBox, G2(mat(0.6, 1.0, -1.42, 0, 0.9, 1.9, 0.06)));
      part('green', unitBox, G2(mat(0, 2.78, 0, 0, 3.9, 0.16, 3.5)));
      part('green', roofGeo, G2(mat(0, 3.5, 0)));
      part('gold', new THREE.SphereGeometry(0.14, 10, 8), G2(mat(0, 4.2, 0)));
      part('lamp', lampGeo, G2(mat(1.3, 2.45, 1.55)));
      signMesh(guardSign, 2.2, 0.55, G2(mat(0, 2.38, 1.43)), 0.12);
      // The 2025 upper gate photograph shows no boom across either lane.
      if (f === upper) break;
      const bx = Math.sign(lx) * (roadHalf + 2.8), bs = ls + 0.5;
      const bdy = localGround(bx, bs);
      part('yellow', unitBox, W(mat(bx, bdy - 0.3, bs, 0, 0.36, 1.45, 0.36)));
      const armAngle = 1.35;
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6, L = 4.2;
        const along = t * L;
        const xx = bx - Math.sign(lx) * Math.cos(armAngle) * along;
        const yy = bdy + 1.05 + Math.sin(armAngle) * along;
        part(k % 2 ? 'white' : 'red', unitBox, W(mat(xx, yy, bs, 0, L / 6, 0.14, 0.14, 0, Math.sign(lx) * -armAngle)));
      }
      break;
    }

    const ringTufts = (lat, s, count, r0, r1, scale) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.2, 0.2), d = rand(r0, r1);
        const p = f.toWorld(lat + Math.cos(a) * d, s + Math.sin(a) * d);
        if (blocker.onRoad(p.x, p.z, 0.05) || blocker.onFootprint(p.x, p.z, 0.05)) continue;
        addTuft(p.x, p.z, hex(BLOOMS[i % BLOOMS.length]), scale);
      }
    };
    for (const sgn of [-1, 1]) {
      ringTufts(sgn * ox, 0, 16, 1.4, 2.0, 0.85);
    }
    stats.gates++;
    return { archY, beamY: archY + beamY, ox };
  }

  const lanternBase = [];
  const starBase = [];
  const ropeColor = hex('#4a3a2a');
  const PENNANT_COLORS = ['#ff4d6d', '#ffd23f', '#3ec7ff', '#7ed957', '#ff8c42', '#b388ff', '#ffffff'].map(hex);

  function stringBetween(a, b, sag, withLanterns) {
    const n = Math.max(4, Math.round(a.distanceTo(b) / 0.9));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= sag * 4 * t * (1 - t);
      pts.push(p);
    }
    for (let i = 0; i < n; i++) batch.add('pole', alignMatrix(pts[i], pts[i + 1], 0.02), ropeColor);
    const dir = new THREE.Vector3().subVectors(b, a);
    dir.y = 0;
    dir.normalize();
    const zAxis = new THREE.Vector3().crossVectors(dir, UP).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, dir);
    for (let i = 1; i < n; i++) {
      const m = new THREE.Matrix4().makeBasis(dir, yAxis, zAxis).setPosition(pts[i]);
      batch.add('pennant', m, PENNANT_COLORS[(i + Math.floor(a.x)) % PENNANT_COLORS.length]);
      stats.pennants++;
    }
    if (withLanterns) {
      for (const t of [0.19, 0.81]) {
        const i = Math.round(t * n);
        const p = pts[i].clone();
        batch.add('pole', alignMatrix(new THREE.Vector3(p.x, p.y - 0.35, p.z), p, 0.012), ropeColor);
        p.y -= 0.8;
        lanternBase.push({ p, color: hex(pick(['#ff5a4e', '#ffb02e', '#ff6fa8', '#ffd23f'])) });
      }
    }
  }

  function frameApproach(f, { sStart, sEnd, step, festive, gate }) {
    const poles = { '-1': [], 1: [] };
    for (let s = sStart; s <= sEnd + 0.01; s += step) {
      for (const sgn of [-1, 1]) {
        const p = f.toWorld(sgn * 5.7, s);
        if (blocker.onRoad(p.x, p.z, 0.05) || blocker.onFootprint(p.x, p.z, 0.4) || !onLand(p.x, p.z)) continue;
        const y = G(p.x, p.z);
        const h = 6.4;
        batch.add('pole', mat(p.x, y - 0.3, p.z, 0, 0.09, h + 0.3, 0.09), hex('#c9a46a'));
        batch.add('box', mat(p.x, y - 0.05, p.z, f.yaw, 0.5, 0.35, 0.5), hex('#f3ead2'));
        const top = new THREE.Vector3(p.x, y + h, p.z);
        poles[sgn].push({ s, top });
        starBase.push({ p: new THREE.Vector3(p.x, y + h + 0.55, p.z), yaw: f.yaw, color: hex(pick(['#ffd23f', '#ff5a4e', '#ff6fa8', '#3ec7ff', '#7ed957'])) });
      }
    }
    for (const sgn of [-1, 1]) {
      const list = poles[sgn];
      for (let i = 0; i < list.length - 1; i++) {
        if (list[i + 1].s - list[i].s > step * 2.2) continue;
        stringBetween(list[i].top.clone().setY(list[i].top.y - 0.9), list[i + 1].top.clone().setY(list[i + 1].top.y - 0.9), 0.55, false);
      }
    }
    if (festive) {
      const left = poles['-1'], right = poles['1'];
      for (const l of left) {
        const r = right.find((q) => Math.abs(q.s - l.s) < 0.1);
        if (r) stringBetween(l.top, r.top, 0.65, true);
      }
      if (gate) {
        for (const sgn of [-1, 1]) {
          const first = poles[sgn][0];
          if (!first) continue;
          const o = f.toWorld(sgn * gate.ox, 0);
          stringBetween(new THREE.Vector3(o.x, gate.archY + 10.1, o.z), first.top, 1.1, false);
        }
      }
    }
  }

  buildGate(upper);
  const lowerGate = lower ? buildGate(lower) : null;
  if (lower) {
    frameApproach(lower, { sStart: 6, sEnd: 24, step: 9, festive: false, gate: lowerGate });
  }

  // Stage 0: Pre-seed canopy coverage and spacing from canopies.js hero rain-tree groves
  // and upper-courts.js perimeter shade trees so scenery.js never duplicates authored stems.
  const ug = VSU_GATES['upper-main'];
  for (const [ahead, right, sc] of UPPER_RAIN_SPECS) {
    const x = ug.archPos.x + ahead * ug.dirX + right * ug.rightX;
    const z = ug.archPos.z + ahead * ug.dirZ + right * ug.rightZ;
    if (!inField(x, z) && chmAt(x, z) >= 4) {
      claim(x, z, 6.2 * sc);
      stampCoverage(x, z, 10.5 * sc, Math.max(12, chmAt(x, z)));
    }
  }
  for (const [entryFrame, s, t, sc] of lowerTrees) {
    const [x, z] = entryFrame.at(s, t);
    claim(x, z, 5.2 * sc);
    stampCoverage(x, z, 9.2 * sc, Math.max(11, chmAt(x, z)));
  }
  const externalTreeGuards = [];
  for (const [u, v, height, crownR] of UPPER_COURTS_SPEC.shadeTrees) {
    const [x, z] = UPPER_COURTS_SPEC.toXZ(u, v);
    externalTreeGuards.push({ module: 'upper-courts.js', u, v, x, z, guardR: EXTERNAL_TREE_GUARD_M });
    claim(x, z, Math.max(3.2, crownR * 0.72));
    stampCoverage(x, z, Math.max(crownR * 1.15, EXTERNAL_TREE_GUARD_M), Math.max(height, chmAt(x, z)));
  }
  const blockedByExternalTree = (x, z) => {
    for (const g of externalTreeGuards) {
      if (Math.hypot(x - g.x, z - g.z) < g.guardR) return g;
    }
    return null;
  };

  const placedTrees = [];
  const mappedGuards = [];
  const blockedByMappedGuard = (x, z, srcGx = null, srcGz = null) => {
    for (const g of mappedGuards) {
      if (Math.hypot(x - g.mx, z - g.mz) < g.guardR) return g;
      if (srcGx !== null && srcGz !== null && srcGx === g.gx && srcGz === g.gz) return g;
    }
    return null;
  };
  const blockedByTreeGuard = (x, z, srcGx = null, srcGz = null) =>
    blockedByMappedGuard(x, z, srcGx, srcGz) || blockedByExternalTree(x, z);
  const inspectMappedTree = (spec, chmVal, seenOsmIds, seenCoords) => {
    const { osmId, x: mx, z: mz } = spec;
    if (!Number.isFinite(mx) || !Number.isFinite(mz)) {
      return { reason: 'invalid_coordinates' };
    }
    if (osmId !== null && seenOsmIds.has(osmId)) {
      const prev = seenOsmIds.get(osmId);
      return {
        reason: 'duplicate_source_node',
        duplicateBy: 'osm_id',
        duplicateOfIndex: prev.index,
        duplicateOfOsmId: prev.osmId,
        duplicateOfNodeId: prev.nodeId,
      };
    }
    for (const prev of seenCoords) {
      if (Math.hypot(mx - prev.x, mz - prev.z) <= DUPLICATE_COORD_EPS_M) {
        return {
          reason: 'duplicate_source_node',
          duplicateBy: 'coordinates',
          duplicateOfIndex: prev.index,
          duplicateOfOsmId: prev.osmId,
          duplicateOfNodeId: prev.nodeId,
        };
      }
    }
    const bldgConflict = blocker.inspectBuildingConflict(mx, mz, BUILDING_EAVE_REACH_M);
    if (bldgConflict) return bldgConflict;
    const roadConflict = blocker.inspectRoadConflict(mx, mz, 0.25);
    if (roadConflict) return roadConflict;
    if (!onLand(mx, mz, chmVal, false)) {
      return {
        reason: 'off_land_or_coast',
        coastDistanceMeters: +(mx - getCoastlineX(mz)).toFixed(3),
        groundY: +G(mx, mz).toFixed(3),
      };
    }
    const zoneConflict = blocker.inspectZoneConflict(mx, mz);
    if (zoneConflict) return zoneConflict;
    if (inPond(mx, mz)) return { reason: 'pond_conflict' };
    if (inRainTreeGrove(mx, mz)) return { reason: 'hero_rain_grove_conflict' };
    if (blocker.onField(mx, mz, 0)) return { reason: 'research_field_conflict' };
    if (blocker.onCreek(mx, mz, 0.5)) return { reason: 'creek_channel_conflict' };
    if (blocker.onForecourt(mx, mz, 0.45)) return { reason: 'forecourt_conflict' };
    if (blocker.onTerrace(mx, mz, 0.5)) return { reason: 'terrace_conflict' };
    if (blocker.onEntrance(mx, mz, 0.35)) return { reason: 'entrance_or_activity_conflict' };
    if (reserved(mx, mz, 0.25)) return { reason: 'gate_or_corridor_conflict' };
    return null;
  };

  const recordTree = (x, z, species, H, rawR, provSpec, crownInfo = null) => {
    const core = inCore(x, z);
    let R = rawR;
    if (core && species !== 'palm') {
      const bDist = blocker.nearestBuildingDist(x, z);
      if (bDist < R * 1.1) R = Math.max(2.1, Math.min(R, bDist * 0.92 + 0.6));
    }
    const spaceFactor = species === 'bush' ? 0.65 : core ? 0.8 : 1.05;
    const claimR = Math.max(1.6, R * spaceFactor);
    let emitted;
    if (species === 'palm') {
      const dCoast = x - getCoastlineX(z);
      const leanYaw = dCoast < 55
        ? Math.PI + (hash2(Math.round(x * 7), Math.round(z * 7)) - 0.5) * 1.15
        : rand(0, Math.PI * 2);
      emitted = addPalm(x, z, H, leanYaw, hash2(Math.round(x * 11), Math.round(z * 11)) < 0.62, R);
    } else {
      const col = hex(pick(CANOPY_PALETTE));
      emitted = addTree(x, z, species, H, R, col, { inferred: provSpec.provenance === 'canopy_inferred' });
    }
    claim(x, z, claimR);
    stampCoverage(x, z, R * (core ? 1.16 : 1.38), H);
    const stemEntry = registerStem({
      x,
      y: emitted.baseY,
      z,
      groundY: emitted.groundY,
      stemKind: emitted.stemKind,
      species,
      H: emitted.H,
      R: emitted.R,
      provenance: provSpec.provenance,
      subProvenance: provSpec.subProvenance,
      meta: provSpec.meta || null,
    });
    if (core && species !== 'bush' && H >= 6.5) {
      placedTrees.push({
        x, z, H, R, species,
        fill3: crownInfo?.fill3 ?? 0.5,
        fill5: crownInfo?.fill5 ?? 0.5,
      });
    }
    return stemEntry;
  };

  // Stage 1: Exact 1-to-1 evaluation of all OSM natural=tree points (`tree-points.js`, linked by
  // OSM ID and raw lat/lon in canonical order independent of input array order). Legal nodes render
  // once at exact source XZ (Float32 <= 0.1 mm); roof/eave/road conflicts are quarantined without
  // relocation and guarded against replacement or double counting.
  const seenOsmIds = new Map();
  const seenMappedCoords = [];
  for (const spec of mappedSpecs) {
    const { index, osmId, nodeId, lat, lon, x: mx, z: mz, source } = spec;
    const validXZ = Number.isFinite(mx) && Number.isFinite(mz);
    const info = validXZ ? analyzeCrown(mx, mz, 8.5) : { H: 0, radius: 2.6, species: 'round' };
    const chmVal = validXZ ? crownHeight(mx, mz) : 0;
    const conflict = inspectMappedTree(spec, Math.max(chmVal, info.H), seenOsmIds, seenMappedCoords);
    const gx = validXZ ? Math.floor((mx - CHM_ORIGIN_X) / CHM_CELL) : null;
    const gz = validXZ ? Math.floor((mz - CHM_ORIGIN_Z) / CHM_CELL) : null;
    const expectedFloat32 = validXZ ? { x: Math.fround(mx), z: Math.fround(mz) } : null;
    if (conflict) {
      const entry = {
        index,
        osmId,
        nodeId,
        source,
        lat,
        lon,
        observed: { x: mx, z: mz },
        expectedFloat32,
        groundY: validXZ ? +G(mx, mz).toFixed(3) : null,
        chmHeight: chmVal,
        status: 'quarantined',
        renderedCount: 0,
        renderedBase: null,
        stemKind: null,
        species: null,
        heightMeters: null,
        crownRadiusMeters: null,
        offsetMeters: null,
        protectionRadiusMeters: QUARANTINE_NO_REPLACEMENT_M,
        shifted: false,
        replaced: false,
        conflict,
      };
      mappedInventory.push(entry);
      quarantinedInventory.push(entry);
      stats.mappedQuarantined++;
      stats.provenance.mappedNodes.quarantined++;
      if (conflict.reason !== 'duplicate_source_node') {
        if (osmId !== null && !seenOsmIds.has(osmId)) seenOsmIds.set(osmId, spec);
        if (validXZ) {
          seenMappedCoords.push(spec);
          mappedGuards.push({ index, osmId, nodeId, mx, mz, gx, gz, guardR: QUARANTINE_NO_REPLACEMENT_M, status: 'quarantined' });
        }
      }
      continue;
    }
    if (osmId !== null) seenOsmIds.set(osmId, spec);
    seenMappedCoords.push(spec);
    const species = info.species === 'bush' ? 'round' : info.species;
    const H = Math.max(5.5, info.H || 8.5);
    const R = Math.max(2.6, info.radius);
    const stemEntry = recordTree(
      mx, mz, species, H, R,
      { provenance: 'mapped_node', subProvenance: 'osm_tree_point', meta: { nodeIndex: index, osmId, nodeId, lat, lon } },
      info,
    );
    const guardR = Math.max(MAPPED_NODE_GUARD_MIN_M, stemEntry.crownRadiusMeters * 1.15);
    mappedGuards.push({ index, osmId, nodeId, mx, mz, gx, gz, guardR, status: 'rendered' });
    claim(mx, mz, Math.max(1.6, guardR * 0.65));
    stampCoverage(mx, mz, Math.max(stemEntry.crownRadiusMeters * 1.16, guardR), stemEntry.heightMeters);
    mappedInventory.push({
      index,
      osmId,
      nodeId,
      source,
      lat,
      lon,
      observed: { x: mx, z: mz },
      expectedFloat32,
      groundY: +stemEntry.groundY.toFixed(3),
      chmHeight: chmVal,
      status: 'rendered',
      renderedCount: 1,
      renderedBase: { x: stemEntry.base.x, y: +stemEntry.base.y.toFixed(3), z: stemEntry.base.z },
      stemKind: stemEntry.stemKind,
      species: stemEntry.species,
      heightMeters: +stemEntry.heightMeters.toFixed(3),
      crownRadiusMeters: +stemEntry.crownRadiusMeters.toFixed(3),
      offsetMeters: 0,
      protectionRadiusMeters: +guardR.toFixed(3),
      shifted: false,
      replaced: false,
      conflict: null,
    });
  }

  // Stage 2: Preserve named and photographed plantings (verified against roads, buildings, athletics,
  // and protected survey-node guard zones).
  // 2a. ARIC front glazed strip: dwarf palms & golden flowers behind forecourts.js concrete sills.
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const u = side * (6.7 + j * 4.65);
      const x = 123.95 + u * 0.857 - 2.8;
      const z = -402.25 - u * 0.515 - 4.66;
      if (!blocker.onFootprint(x, z, 0.25) && !blocker.onRoad(x, z, 0.4) && !blockedByTreeGuard(x, z)) {
        const emitted = addPalm(x, z, 1.25 + (j % 3) * 0.21, -0.1, true, 1.1);
        claim(x, z, 1.2);
        registerStem({
          x, y: emitted.baseY, z, groundY: emitted.groundY,
          stemKind: emitted.stemKind, species: 'palm', H: emitted.H, R: emitted.R,
          provenance: 'named_planting', subProvenance: 'aric_dwarf_palm', meta: { site: 'aric' },
        });
        stats.heroPalms++;
      }
      for (let i = -3; i < 4; i++) {
        const tx = x + i * 0.48 + 0.52, tz = z - i * 0.29 + 0.86;
        if (!blocker.onFootprint(tx, tz, 0.15) && !blocker.onRoad(tx, tz, 0.2)) {
          addTuft(tx, tz, hex('#ffcb4a'), 1.45);
        }
      }
    }
  }

  // 2b. Library approach palms (off-road only; omit road-intruding [303, 99] on sm-394-0).
  for (const [x, z, h] of [[279, 59, 9], [275, 55, 10]]) {
    if (!blocker.onFootprint(x, z, 0.6) && !blocker.onRoad(x, z, 0.8) && !blocker.onForecourt(x, z, 0.5) && !blockedByTreeGuard(x, z)) {
      const emitted = addPalm(x, z, h, -0.24, true, 3.0);
      claim(x, z, 2.2);
      stampCoverage(x, z, 3.6, h);
      registerStem({
        x, y: emitted.baseY, z, groundY: emitted.groundY,
        stemKind: emitted.stemKind, species: 'palm', H: emitted.H, R: emitted.R,
        provenance: 'named_planting', subProvenance: 'library_approach_palm', meta: { site: 'library' },
      });
      stats.heroPalms++;
    }
  }

  // 2c. Seafront photographed coastal lawn trees (canopy reaches closer than normal beach setback;
  // keep the Seafront concrete stair axis open).
  for (const [x, z] of [[-476, 91], [-462, 106]]) {
    const info = analyzeCrown(x, z, 12);
    if (info.H < 6 || !canPlaceTree(x, z, 0.8, { explicit: true, allowSeafront: true, chmVal: info.H }) || blockedByTreeGuard(x, z)) continue;
    const R = Math.max(4.6, info.radius);
    const groundY = G(x, z);
    batch.add('rain', mat(x, groundY - 0.14, z, x, R / 0.92, info.H + 0.14, (R / 0.92) * 1.04), hex('#e8f4db'));
    addShadow(x, z, R * 0.95);
    claim(x, z, R * 0.65);
    stampCoverage(x, z, R * 1.1, info.H);
    stats.trees++;
    stats.forms.umbrella++;
    registerStem({
      x, y: groundY - 0.14, z, groundY,
      stemKind: 'rain', species: 'umbrella', H: info.H, R,
      provenance: 'named_planting', subProvenance: 'seafront_coastal_tree', meta: { site: 'seafront' },
    });
    placedTrees.push({ x, z, H: info.H, R, species: 'umbrella', fill3: info.fill3, fill5: info.fill5 });
  }

  // 2d. Mabolo Men's Dormitory garden hedge, yellow flower border and framing umbrellas.
  for (let i = -9; i <= 9; i++) {
    const u = i * 0.45;
    const bx = 433.5 + u * 0.724 - 0.52, bz = -47.4 + u * 0.69 + 0.55;
    if (!blocker.onFootprint(bx, bz, 0.3) && !blocker.onRoad(bx, bz, 0.3)) {
      addTree(bx, bz, 'bush', 0.95 + 0.14 * Math.cos(i), 0.72, hex('#246337'));
      claimShrub(bx, bz, 0.45);
    }
    const tx = 433.5 + u * 0.724 - 1.48, tz = -47.4 + u * 0.69 + 1.55;
    if (!blocker.onFootprint(tx, tz, 0.2) && !blocker.onRoad(tx, tz, 0.2)) {
      addTuft(tx, tz, hex('#ffc53e'), 0.55);
    }
  }
  // The first umbrella is turned on its trunk so only leaf tips brush the dormitory.
  for (const [x, z, fallbackH, fallbackR, turn = 0] of [[437, -41, 10.5, 5.4, Math.PI / 6], [434, -40, 9.2, 4.6]]) {
    if (!blocker.onFootprint(x, z, 0.8) && !blocker.onRoad(x, z, 0.7) && !crowded(x, z, 2.0) && !blockedByTreeGuard(x, z)) {
      const info = analyzeCrown(x, z, fallbackH);
      const H = Math.max(7.5, info.H), R = Math.max(4.2, Math.min(fallbackR, info.radius));
      const emitted = addTree(x, z, 'umbrella', H, R, hex('#286f38'), { turn });
      claim(x, z, R * 0.55);
      stampCoverage(x, z, R * 1.05, H);
      registerStem({
        x, y: emitted.baseY, z, groundY: emitted.groundY,
        stemKind: emitted.stemKind, species: 'umbrella', H: emitted.H, R: emitted.R,
        provenance: 'named_planting', subProvenance: 'mabolo_umbrella', meta: { site: 'mabolo' },
      });
      stats.heroTrees++;
    }
  }

  // 2e. Convention Center portico basin flower/shrub ring and off-road flanking trees.
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    if (Math.cos(a) > 0.76 || Math.sin(a) > 0.28) continue;
    const x = -52 + Math.cos(a) * 2.33, z = 280 + Math.sin(a) * 2.33;
    if (blocker.onFootprint(x, z, 0.3) || blocker.onRoad(x, z, 0.3)) continue;
    addTuft(x, z, hex(i % 3 ? '#ed935d' : '#f8d85d'), 1.15);
    if (i % 3 === 0) {
      addTree(x, z, 'bush', 1.1, 0.85, hex('#438033'));
      claimShrub(x, z, 0.55);
    }
  }
  for (const [x, z] of [[-56, 277], [-53, 275]]) {
    if (!blocker.onFootprint(x, z, 0.7) && !blocker.onRoad(x, z, 0.8) && !crowded(x, z, 1.8) && !blockedByTreeGuard(x, z)) {
      const info = analyzeCrown(x, z, 7.6);
      const H = Math.max(6.8, Math.min(10, info.H || 7.6));
      const emitted = addTree(x, z, 'round', H, 3.2, hex('#427545'));
      claim(x, z, 2.0);
      stampCoverage(x, z, 3.6, H);
      registerStem({
        x, y: emitted.baseY, z, groundY: emitted.groundY,
        stemKind: emitted.stemKind, species: 'round', H: emitted.H, R: emitted.R,
        provenance: 'named_planting', subProvenance: 'convention_center_tree', meta: { site: 'conventionCenter' },
      });
      stats.heroTrees++;
    }
  }

  // Stage 3: Estimated stems along all 16 OSM-surveyed tree rows (polylines without per-tree nodes;
  // offsetting cleanly off parallel road shoulders into real CHM canopy, never double-counting mapped nodes).
  for (const [rowId, pts] of rows) {
    let rowLength = 0;
    let rowCount = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const segLen = Math.hypot(bx - ax, bz - az);
      rowLength += segLen;
      if (segLen < 1) continue;
      const nx = -(bz - az) / segLen, nz = (bx - ax) / segLen;
      const steps = Math.max(1, Math.round(segLen / 8.8));
      for (let j = 0; j <= steps; j++) {
        const rx = ax + (j * (bx - ax)) / steps;
        const rz = az + (j * (bz - az)) / steps;
        const baseInfo = analyzeCrown(rx, rz, 0);
        // Respect surveyed hedgerows/rows, never plant on fields/athletics/entrances/pavement.
        let px = rx, pz = rz, chosenInfo = baseInfo;
        const baseH = baseInfo.h0 >= 4 ? baseInfo.h0 : baseInfo.hPeak3 >= 4 ? baseInfo.H : 6.0;
        let ok = canPlaceTree(px, pz, 0.75, { explicit: true, chmVal: baseH })
          && !crowded(px, pz, Math.max(2.0, baseInfo.radius * 0.62))
          && !blockedByTreeGuard(px, pz);
        if (ok && blocker.inSightline(px, pz, 0.6)) ok = false;
        if (!ok && !blocker.onField(rx, rz, 0) && !blockedByTreeGuard(rx, rz)) {
          let best = null, bestScore = -Infinity;
          for (const d of [1.6, 2.5, 3.4, 4.3]) {
            for (const sgn of [-1, 1]) {
              const cx = rx + nx * sgn * d, cz = rz + nz * sgn * d;
              if (blockedByTreeGuard(cx, cz)) continue;
              const ci = analyzeCrown(cx, cz, 0);
              const ch = ci.h0 >= 4 ? ci.h0 : ci.hPeak3;
              if (ch < 4) continue;
              if (!canPlaceTree(cx, cz, 0.75, { explicit: true, chmVal: ch })) continue;
              if (blocker.inSightline(cx, cz, 0.6)) continue;
              if (crowded(cx, cz, Math.max(2.0, ci.radius * 0.62))) continue;
              const score = ch * 2 - d;
              if (score > bestScore) { bestScore = score; best = [cx, cz, ci]; }
            }
            if (best) break;
          }
          if (best) { [px, pz, chosenInfo] = best; ok = true; }
        }
        if (!ok) continue;
        const H = chosenInfo.h0 >= 4
          ? chosenInfo.H
          : chosenInfo.hPeak3 >= 4
            ? Math.max(5.5, chosenInfo.H)
            : 5.8;
        const species = H < 7 ? 'round' : chosenInfo.species === 'bush' ? 'round' : chosenInfo.species;
        const R = Math.max(2.4, Math.min(6.8, chosenInfo.radius));
        recordTree(
          px, pz, species, H, R,
          { provenance: 'estimated_row', subProvenance: 'osm_tree_row', meta: { rowId } },
          chosenInfo,
        );
        rowCount++;
      }
    }
    rowInventory.push({
      wayId: rowId,
      vertices: pts.length,
      lengthMeters: +rowLength.toFixed(2),
      estimatedStemCount: rowCount,
      isEstimate: true,
    });
  }

  // Stage 3b: Photographed off-field canopy clusters & observation flanks (CHM-verified, off-field;
  // canopy-inferred provenance, never double-counting or replacing mapped nodes).
  const photoClusters = [
    [576, 257, 7.6], [635, 230, 6.2], [667, 223, 7.4],
    [78, 82, 6.8], [100, 70, 7.2], [125, 55, 7.6], [154, 39, 7.0], [181, 23, 7.0], [203, 9, 5.8],
    [46, -462, 6.8], [72, -479, 7.8], [105, -497, 7.4], [134, -516, 6.8],
    [448.7, -246.6, 0], [437.1, -267.7, 0], [-307.9, 338.9, 0], [-358.1, 202.9, 0],
    [-33.2, 314.5, 0], [554, -351.7, 0], [564.5, -335.8, 0],
  ];
  for (const [x, z, hintR] of photoClusters) {
    let px = x, pz = z;
    if (blockedByTreeGuard(px, pz)) continue;
    let info = analyzeCrown(px, pz, 0);
    if (info.hPeak3 < 6) continue;
    // If a photo pin sits just outside the 5 m CHM cell edge, shift onto the adjacent canopy cell.
    if (info.h0 < 4) {
      let best = null, bestH = 0;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const tx = x + Math.cos(a) * 3.5, tz = z + Math.sin(a) * 3.5;
        if (blockedByTreeGuard(tx, tz)) continue;
        const th = chmAt(tx, tz);
        if (th > bestH && canPlaceTree(tx, tz, 0.9, { explicit: true, chmVal: th })) {
          bestH = th; best = [tx, tz];
        }
      }
      if (!best) continue;
      [px, pz] = best;
      info = analyzeCrown(px, pz, bestH);
    }
    const H = Math.max(7.0, info.H);
    const pgx = Math.floor((px - CHM_ORIGIN_X) / CHM_CELL);
    const pgz = Math.floor((pz - CHM_ORIGIN_Z) / CHM_CELL);
    if (blockedByTreeGuard(px, pz, pgx, pgz)) continue;
    if (!canPlaceTree(px, pz, 0.9, { explicit: true, chmVal: H })) continue;
    const R = hintR ? Math.min(hintR, Math.max(4.6, info.radius * 1.15)) : Math.max(4.4, info.radius);
    if (crowded(px, pz, R * 0.65)) continue;
    const species = R >= 5.4 ? 'umbrella' : info.species === 'bush' ? 'round' : info.species;
    recordTree(
      px, pz, species, H, R,
      { provenance: 'canopy_inferred', subProvenance: 'chm_photo_guided' },
      info,
    );
  }

  // Stage 4A: Data-driven CHM local-maxima crown placement (no rigid 15 m grid or uniform scatter).
  // Use organic CHM-weighted centroids and deterministic tie-breaking across the 5 m canopy raster.
  const placeFromCell = (gx, gz, subProvenance, minH, spaceMult, allowSearch = true) => {
    const h = chmCell(gx, gz);
    if (h < minH) return false;
    const cx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
    const cz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    if (blockedByTreeGuard(cx, cz, gx, gz)) return false;
    const core = inCore(cx, cz);
    // Fast spatial-crowding pre-reject before heavier polygon/road checks.
    if (crowded(cx, cz, core ? 1.8 : 3.2)) return false;
    const info = analyzeCrown(cx, cz, h);
    if (info.species === 'bush') return false;
    const testR = Math.max(1.8, info.radius * spaceMult);
    if (crowded(cx, cz, testR * 0.72)) return false;

    const jx = (hash2(gx * 19 + 3, gz * 23 - 7) - 0.5) * 1.3;
    const jz = (hash2(gx * 29 - 11, gz * 17 + 5) - 0.5) * 1.3;
    let px = cx + info.offX + jx;
    let pz = cz + info.offZ + jz;
    const clear = 1.15;
    let legal = chmAt(px, pz) >= 4
      && !blockedByTreeGuard(px, pz, gx, gz)
      && canPlaceTree(px, pz, clear, { chmVal: chmAt(px, pz) });
    if (!legal && !blockedByTreeGuard(cx, cz, gx, gz) && canPlaceTree(cx, cz, clear, { chmVal: h })) {
      px = cx; pz = cz; legal = true;
    }
    if (!legal && core && allowSearch) {
      // Canopy can overhang a road curb or building eave: search within 3.2 m for the unpaved footing.
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + hash2(gx, gz) * 0.5;
        const tx = cx + Math.cos(a) * 2.6, tz = cz + Math.sin(a) * 2.6;
        if (blockedByTreeGuard(tx, tz, gx, gz)) continue;
        const th = chmAt(tx, tz);
        if (th >= Math.max(4, h * 0.6) && canPlaceTree(tx, tz, clear, { chmVal: th })) {
          px = tx; pz = tz; legal = true; break;
        }
      }
    }
    if (!legal) return false;
    const finalGx = Math.floor((px - CHM_ORIGIN_X) / CHM_CELL);
    const finalGz = Math.floor((pz - CHM_ORIGIN_Z) / CHM_CELL);
    if (blockedByTreeGuard(px, pz, finalGx, finalGz)) return false;
    const finalInfo = (px === cx && pz === cz) ? info : analyzeCrown(px, pz, h);
    if (finalInfo.h0 < 4) return false;
    const species = finalInfo.species === 'bush' ? 'round' : finalInfo.species;
    const H = Math.max(5.0, finalInfo.H);
    const R = finalInfo.radius;
    if (crowded(px, pz, Math.max(1.9, R * spaceMult))) return false;
    recordTree(
      px, pz, species, H, R,
      { provenance: 'canopy_inferred', subProvenance },
      finalInfo,
    );
    return true;
  };

  const peaks = [];
  for (let gz = 1; gz < CHM_ROWS - 1; gz++) {
    const rowOff = gz * CHM_COLS;
    const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    for (let gx = 1; gx < CHM_COLS - 1; gx++) {
      const h = chmGrid[rowOff + gx];
      if (h < 5) continue;
      const myKey = hash2(gx * 7 + 13, gz * 11 - 5);
      let isPeak = true;
      for (let dz = -1; dz <= 1 && isPeak; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nh = chmGrid[(gz + dz) * CHM_COLS + (gx + dx)];
          if (nh > h || (nh === h && hash2((gx + dx) * 7 + 13, (gz + dz) * 11 - 5) > myKey)) {
            isPeak = false;
            break;
          }
        }
      }
      if (!isPeak) continue;
      const wx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
      const bonus = inWood(wx, wz) || blocker.isLush(wx, wz) ? 0.6 : 0;
      peaks.push([gx, gz, h + bonus + myKey * 0.25]);
    }
  }
  peaks.sort((a, b) => b[2] - a[2]);
  for (const [gx, gz] of peaks) {
    const core = inCore(CHM_ORIGIN_X + gx * CHM_CELL + 2.5, CHM_ORIGIN_Z + gz * CHM_CELL + 2.5);
    placeFromCell(gx, gz, 'chm_peak', 5, core ? 0.78 : 1.02, true);
  }

  // Stage 4B: Residual missing-cluster recovery sweep.
  // Revisit genuinely uncovered CHM canopy cells (e.g. broad multi-tree stands, woodland interiors,
  // riparian gallery edges, coastal groves, and flanking clusters) sorted by canopy deficit.
  const gaps = [];
  for (let gz = 1; gz < CHM_ROWS - 1; gz++) {
    const rowOff = gz * CHM_COLS;
    const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    for (let gx = 1; gx < CHM_COLS - 1; gx++) {
      const idx = rowOff + gx;
      const h = chmGrid[idx];
      const wx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
      const core = inCore(wx, wz);
      const thresh = core ? 6 : 9;
      if (h < thresh) continue;
      const covRatio = core ? 0.36 : 0.28;
      if (covGrid[idx] >= h * covRatio) continue;
      if (crowded(wx, wz, core ? 2.2 : 4.2)) continue;
      const deficit = h - covGrid[idx];
      const tie = hash2(gx * 13 - 7, gz * 17 + 3);
      gaps.push([gx, gz, deficit + (inWood(wx, wz) ? 1.5 : 0) + tie * 0.3]);
    }
  }
  gaps.sort((a, b) => b[2] - a[2]);
  for (const [gx, gz] of gaps) {
    const idx = gz * CHM_COLS + gx;
    const h = chmGrid[idx];
    const wx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
    const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    const core = inCore(wx, wz);
    if (covGrid[idx] >= h * (core ? 0.36 : 0.28)) continue;
    placeFromCell(gx, gz, 'chm_residual_recovery', core ? 6 : 9, core ? 0.74 : 0.98, false);
  }

  // Stage 5: Ecologically grounded understory (low woody canopy + shade-anchored shrubs & ferns).
  // Never scatter onto open lawns, paved areas, athletics, buildings, entrances, or fields.
  const lowScrub = [];
  for (let gz = 1; gz < CHM_ROWS - 1; gz++) {
    const wz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5;
    if (wz < CORE.minZ || wz > CORE.maxZ) continue;
    const rowOff = gz * CHM_COLS;
    for (let gx = 1; gx < CHM_COLS - 1; gx++) {
      const h = chmGrid[rowOff + gx];
      if (h < 3 || h > 5) continue;
      if (covGrid[rowOff + gx] >= 2.2) continue;
      const wx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5;
      if (wx < CORE.minX || wx > CORE.maxX) continue;
      lowScrub.push([gx, gz, h + hash2(gx * 5 + 3, gz * 7 - 9) * 0.5]);
    }
  }
  lowScrub.sort((a, b) => b[2] - a[2]);
  for (const [gx, gz] of lowScrub) {
    const idx = gz * CHM_COLS + gx;
    if (covGrid[idx] >= 2.2) continue;
    const h = chmGrid[idx];
    const cx = CHM_ORIGIN_X + gx * CHM_CELL + 2.5 + (hash2(gx * 31, gz * 19) - 0.5) * 2.0;
    const cz = CHM_ORIGIN_Z + gz * CHM_CELL + 2.5 + (hash2(gx * 17, gz * 37) - 0.5) * 2.0;
    if (chmAt(cx, cz) < 3) continue;
    if (crowdedShrub(cx, cz, 2.2) || crowded(cx, cz, 1.3) || !canPlaceUnderstory(cx, cz, 0.85)) continue;
    const bushH = Math.max(1.5, Math.min(3.3, h * 0.62));
    const bushR = Math.max(1.1, Math.min(2.0, bushH * 0.65));
    if (addTree(cx, cz, 'bush', bushH, bushR, hsl(rand(0.24, 0.34), rand(0.48, 0.64), rand(0.28, 0.4)), { checkLobes: true, requireChm: true })) {
      claimShrub(cx, cz, bushR * 1.15);
      stampCoverage(cx, cz, bushR * 1.4, h);
      stats.understoryShrubs++;
    }
  }

  // Stage 5B: Shade-anchored woodland, park/garden (Eco-Park, Japanese Garden, Beach Garden),
  // riparian bank, and canopy-edge tropical understory beneath placed core-campus trees.
  for (const tr of placedTrees) {
    const lush = blocker.isLush(tr.x, tr.z);
    const wood = inWood(tr.x, tr.z);
    const riparian = blocker.nearCreek(tr.x, tr.z);
    const canopyEdge = tr.fill3 >= 0.44 && tr.fill5 < 0.84;
    if (!lush && !wood && !riparian && !canopyEdge) continue;
    const hSeed = hash2(Math.round(tr.x * 5 + 3), Math.round(tr.z * 5 - 7));
    const chance = lush ? 0.78 : riparian ? 0.48 : wood ? 0.38 : 0.22;
    if (hSeed > chance) continue;

    const shrubSlots = lush ? 2 : 1;
    const baseAngle = hSeed * Math.PI * 2;
    for (let k = 0; k < shrubSlots; k++) {
      const a = baseAngle + k * 2.39996 + (hash2(Math.round(tr.x) + k * 13, Math.round(tr.z) - k * 7) - 0.5) * 0.7;
      const dist = Math.min(tr.R * 0.65, 1.35 + hash2(Math.round(tr.x) - k * 11, Math.round(tr.z) + k * 19) * 1.85);
      const ux = tr.x + Math.cos(a) * dist;
      const uz = tr.z + Math.sin(a) * dist;
      if (chmAt(ux, uz) < 4) continue;
      if (crowdedShrub(ux, uz, 2.05) || !canPlaceUnderstory(ux, uz, 0.8)) continue;
      const sh = lush ? rand(1.15, 2.0) : rand(1.05, 1.8);
      const sr = sh * 0.78;
      if (addTree(ux, uz, 'bush', sh, sr, hsl(rand(0.25, 0.34), rand(0.5, 0.65), rand(0.26, 0.38)), { checkLobes: true, requireChm: true })) {
        claimShrub(ux, uz, sr * 1.1);
        stats.understoryShrubs++;
      }
    }

    const fernSlots = lush ? 2 : riparian ? 2 : 1;
    for (let k = 0; k < fernSlots; k++) {
      const a = baseAngle + 1.2 + k * 2.1;
      const dist = 0.85 + hash2(Math.round(tr.x) + k * 23, Math.round(tr.z) + k * 29) * 1.75;
      const fx = tr.x + Math.cos(a) * dist;
      const fz = tr.z + Math.sin(a) * dist;
      if (chmAt(fx, fz) < 4 || !canPlaceUnderstory(fx, fz, 0.55)) continue;
      const fs = lush ? rand(1.05, 1.65) : rand(0.9, 1.45);
      batch.add('fern', mat(fx, G(fx, fz) - 0.025, fz, a, fs, fs, fs));
      stats.understoryFerns++;
    }
  }
  // Stage 6: Balay Alumni board planting, last so no earlier plant shifts.
  if (plantAlumni({
    batch, ground: G, addShadow, registerStem,
    clear: (x, z, r) => canPlaceUnderstory(x, z, r) && !crowded(x, z, 1.3) && !blockedByTreeGuard(x, z),
  })) {
    stats.trees++;
    stats.forms.tall++;
    stats.heroTrees++;
  }
  const meshCount = batch.build();

  for (const [key, list] of gateParts) {
    const mesh = new THREE.Mesh(mergeGeometries(list), gateMats[key]);
    mesh.name = `scenery:gate:${key}`;
    mesh.castShadow = key !== 'lamp';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const lanternMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.5, vertexColors: true, emissive: '#ff9a3c', emissiveIntensity: 0.55 }), uTime, 'lantern');
  const starMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.45, emissive: '#ffb347', emissiveIntensity: 0.5 }), uTime, 'lantern');
  const instanced = (geo, material, items, toMatrix, name) => {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, material, items.length);
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, toMatrix(it));
      mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  instanced(paperLanternGeometry(), lanternMat, lanternBase, (it) => mat(it.p.x, it.p.y, it.p.z), 'scenery:lanterns');
  instanced(starGeometry(), starMat, starBase, (it) => mat(it.p.x, it.p.y, it.p.z, it.yaw), 'scenery:parol');
  stats.lanterns = lanternBase.length + starBase.length;

  const BUTTERFLIES = 10;
  const flyMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), uTime, 'flap');
  const flies = new THREE.InstancedMesh(butterflyGeometry(), flyMat, BUTTERFLIES);
  flies.name = 'scenery:butterflies';
  flies.frustumCulled = false;
  const flyColors = ['#ffd23f', '#ff8fb1', '#7fd8ff', '#ffffff', '#ff9a3c', '#c39bff'].map(hex);
  for (let i = 0; i < BUTTERFLIES; i++) flies.setColorAt(i, flyColors[i % flyColors.length]);
  flies.instanceColor.needsUpdate = true;
  group.add(flies);
  const flyMatrix = new THREE.Matrix4();
  const placeFlies = (time, px, pz) => {
    for (let i = 0; i < BUTTERFLIES; i++) {
      const sp = 0.35 + (i % 4) * 0.08;
      const a = time * sp * (i % 2 ? 1 : -1) + i * 2.13;
      const r = 3.5 + (i % 5) * 1.6 + Math.sin(time * 0.6 + i) * 1.2;
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      const y = G(x, z) + 1.0 + (i % 3) * 0.35 + Math.sin(time * 2.3 + i * 1.7) * 0.35;
      const heading = a + (i % 2 ? Math.PI / 2 : -Math.PI / 2);
      flyMatrix.compose(tmpPos.set(x, y, z), tmpQuat.setFromAxisAngle(UP, -heading + Math.PI / 2), tmpScale.set(.54, .54, .54));
      flies.setMatrixAt(i, flyMatrix);
    }
    flies.instanceMatrix.needsUpdate = true;
  };
  placeFlies(0, SPAWN.x, SPAWN.z);

  Object.assign(stats, { instancedMeshes: meshCount, instances: { ...batch.counts } });
  const inventory = {
    schemaVersion: 'visca-tree-inventory-v1',
    source: {
      treePointsModule: './tree-points.js',
      treePointsInputSha256: treePointsMeta.inputSha256,
      treePointsExtractedDate: treePointsMeta.extractedDate,
      surveyModule: './survey.js',
      canopyModule: './crowns.js',
      upperCourtsModule: './upper-courts.js',
      attribution: `${treePointsMeta.attribution}; Meta/WRI CHM v2, CC BY 4.0. Row, named, upper-court shade, and canopy-inferred totals are model estimates or authored meshes, not a field tree census.`,
    },
    mappedNodes: mappedInventory,
    quarantined: quarantinedInventory,
    estimatedRows: rowInventory,
    counts: {
      mappedNodes: { ...stats.provenance.mappedNodes },
      estimatedRows: { ...stats.provenance.estimatedRows },
      namedPlantings: {
        rendered: stats.provenance.namedPlantings.rendered,
        bySite: { ...stats.provenance.namedPlantings.bySite },
      },
      canopyInferred: { ...stats.provenance.canopyInferred },
      renderedStemsTotal: stats.provenance.renderedStemsTotal,
      nonTreeUnderstory: {
        bushes: stats.bushes,
        shrubsInstanced: batch.counts.shrub || 0,
        fernsInstanced: batch.counts.fern || 0,
        tufts: stats.tufts,
      },
    },
    stems: stemLedger,
  };
  group.userData.stats = stats;
  group.userData.treeInventory = inventory;

  let lastX = SPAWN.x, lastZ = SPAWN.z;
  return {
    group,
    stats,
    inventory,
    update(dt, time, x, z, touring=false) {
      const t = Number.isFinite(time) ? time : 0;
      uTime.value = t;
      if (Number.isFinite(x) && Number.isFinite(z)) {
        lastX = x;
        lastZ = z;
      }
      flies.visible=!touring;
      if(flies.visible)placeFlies(t, lastX, lastZ);
      const pulse = 0.5 + 0.18 * Math.sin(t * 2.1);
      lanternMat.emissiveIntensity = pulse + 0.05;
      starMat.emissiveIntensity = pulse;
    },
    dispose() {
      scene.remove(group);
      const seen = new Set();
      group.traverse((o) => {
        if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
        const m = o.material;
        if (m && !seen.has(m)) {
          seen.add(m);
          for (const v of Object.values(m)) if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
          m.dispose();
        }
        if (o.isInstancedMesh) o.dispose();
      });
    },
  };
}
