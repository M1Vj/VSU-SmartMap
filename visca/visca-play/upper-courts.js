// Upper Campus Sports Courts (OSM way z-1056615892 "Upper Sportsfield").
// Static, indexed, batched Three.js scene builder — no animation, no DOM dependency.
//
// Integration in visca/visca-play/view.js (one call alongside buildForecourts):
//   import {buildUpperCourts} from './upper-courts.js';
//   ...
//   buildForecourts(scene,ground);
//   buildUpperCourts(scene,ground);
//
// Spatial verification & assumed dimensions:
// - Anchor zone: VSU_ZONES entry z-1056615892 ("Upper Sportsfield", kind: 'court',
//   cx: 486.9, cz: 227.0), immediately south of VSU Gymnasium (b-191787031).
//   Distinct from Athletic Oval (z-191787025), Lower Oval (z-191787005),
//   Lower Sports Center / Tennis / Lower Basketball (x ~ -180).
// - Orthogonal local frame (U, V) anchored at v0 = (439.2, 180.9):
//     U along north edge v0->v9 = (+0.98103, -0.19388) [ENE, 51.58 m]
//     V perpendicular southward = (+0.19388, +0.98103) [SSE]
//   All 10 surveyed polygon edges align to (U, V) within 0.15 deg, forming three
//   stepped rectangular court bays stepping SE along Baybay-Albuera Road:
//     Bay 1 (North,  U 0.0..51.6 x V 0.0..42.0): Upper Basketball (C1 West & C2 East)
//     Bay 2 (Middle, U 22.2..70.1 x V 43.6..77.2): Adjacent Upper Volleyball (V1 & V2)
//     Bay 3 (South,  U 45.0..70.3 x V 77.2..109.6): Upper Sepak Takraw (S1)
// - Verified live SmartMap facility pins (world x, z -> local U, V):
//     Upper Basketball (462.8, 197.2) -> UV (19.99, 20.57) inside B1 court pad (off-center)
//     Upper Volleyball (490.6, 233.8) -> UV (40.17, 61.86) inside V1 court pad (east edge)
//     Sepak Takraw     (508.8, 263.2) -> UV (52.32, 94.23) inside S1 court pad (west edge)
// - Existing world.js paving conflict & minimal lift:
//   world.js drapes z-1056615892 flat green at +0.005 m and older 2012 OSM chord
//   r-191787044 + SmartMap walkway spurs (sm-996, sm-1006, sm-1031) at +0.014..0.018 m
//   with polygonOffsetFactor -1. To clear world.js cleanly while staying below avatar
//   foot height (+0.060 m in view.js), court paving is draped on the exact 8 m DEM
//   triangles at +0.036 m (polygonOffsetFactor -2), court white markings at +0.042 m
//   (polygonOffsetFactor -3), and the Sepak concrete border curb at +0.056 m.
// - Assumed architectural dimensions (standard regulation / photo-observed):
//   * Basketball courts B1 & B2: FIBA 28.0 m x 15.0 m playing lines, 4.9 m x 5.8 m key,
//     6.75 m 3-point arc, 1.80 m center/FT circles, 0.055 m slim white lines; angled
//     white lattice truss standards grounded 2.2 m behind baselines with 1.65 m x 1.00 m
//     narrow boards and 3.05 m rim height.
//   * Volleyball courts V1 & V2: FIVB 18.0 m x 9.0 m playing lines inside 25.0 m x 15.0 m
//     faded blue/green painted pads, 3.0 m attack lines, 2.55 m tall white net posts
//     (0.75 m outside sidelines), net top 2.43 m (V1 men) / 2.24 m (V2 women), 1.15 m
//     low dark green metal rail on diamond mesh dividing V1/V2 and bordering spectator edge.
//   * Sepak Takraw court S1: ISTAF 13.4 m x 6.1 m white lines on 16.4 m x 6.4 m turquoise
//     pad, 0.90 m quarter-circle arcs, 0.30 m service circles, 0.60 m raised concrete
//     border (+0.056 m), portable rubber tire bases (r = 0.30 m, h = 0.21 m, concrete-filled)
//     holding 1.58 m galvanized net uprights directly on the concrete border (net top 1.52 m).
//   * Perimeter fences: 3.2 m black-green chain-link around Basketball & court dividers
//     (3.4 m divider), 2.6 m outer Volleyball & Sepak perimeter; framed 3.0..4.2 m open
//     gateways preserved at sm-996, sm-1006, west approach, sm-1031, 1fc4c634, 75f006e9.
//   * Floodlights: 8 dark steel posts (8.4 m tall) on 0.56 m x 0.56 m x 0.48 m concrete
//     footings beside the chain-link fence, paired 0.42 m x 0.28 m rectangular flood lamps
//     angled ~28 deg downward, single overhead catenary power cable between adjacent posts
//     along each fence run only (no invented utility grid).
//   * Mature shade: 9 spreading canopy trees placed strictly outside z-1056615892, off
//     all roads/walkways (>= 3.8 m road clearance), and >= 6 m clear of mapped OSM tree
//     points in verified crowns.js >= 9 m pockets.

import * as THREE from 'three';
import { FRAME, FENCE_RUNS, LOW_RAIL_RUNS, FLOOD_POLES, ACCESS_GATES, UPPER_COURTS_ZONE_ID } from './court-plan.js';
export { UPPER_COURTS_ZONE_ID };
const STEP = 8; // Matches world.js DEM cell spacing (xs, zs multiples of 8 m in campus core)
const LIFT_APRON = 0.036;
const LIFT_MARKING = 0.042;
const LIFT_SEPAK_BORDER = 0.056;
const SKIRT_DROP = 0.045;

const { sin, cos, PI } = Math;



// Verified layout constants in (U, V) local metres.
const B1 = Object.freeze({ u0: 8.0, u1: 23.0, v0: 6.6, v1: 34.6, uc: 15.5, vc: 20.6 });
const B2 = Object.freeze({ u0: 28.5, u1: 43.5, v0: 6.6, v1: 34.6, uc: 36.0, vc: 20.6 });
const V1 = Object.freeze({
  u0: 31.0, u1: 40.0, v0: 51.8, v1: 69.8, uc: 35.5, vc: 60.8,
  padU0: 28.0, padU1: 43.0, padV0: 48.3, padV1: 73.3, netTop: 2.43,
});
const V2 = Object.freeze({
  u0: 53.0, u1: 62.0, v0: 51.8, v1: 69.8, uc: 57.5, vc: 60.8,
  padU0: 50.0, padU1: 65.0, padV0: 48.3, padV1: 73.3, netTop: 2.24,
});
const SEPAK = Object.freeze({
  u0: 51.95, u1: 58.05, v0: 87.1, v1: 100.5, uc: 55.0, vc: 93.8,
  padU0: 51.80, padU1: 58.20, padV0: 85.6, padV1: 102.0,
  borderU0: 51.20, borderU1: 58.80, borderV0: 85.0, borderV1: 102.6,
  postU: [51.50, 58.50], postV: 93.8, netTop: 1.52, netBottom: 0.82,
});

// Concrete aprons (inset cleanly inside z-1056615892 and clear of surrounding roads).
const BAY1_APRON = Object.freeze({ u0: 0.35, u1: 49.55, v0: 1.1, v1: 41.95 });
const BAY1_BRIDGE = Object.freeze({ u0: 22.55, u1: 49.55, v0: 41.95, v1: 42.6 });
const BAY2_WEST_APRON = Object.freeze({ u0: 22.55, u1: 49.55, v0: 42.6, v1: 77.0 });
const BAY2_EAST_APRON = Object.freeze({ u0: 49.55, u1: 69.65, v0: 45.2, v1: 77.0 });
const BAY3_APRON = Object.freeze({ u0: 45.35, u1: 69.65, v0: 77.0, v1: 109.1 });

// Single overhead power cable runs along adjacent perimeter floodlight poles only.
const CABLE_SPANS = Object.freeze([
  ['P1', 'P2'],
  ['P3', 'P4'],
  ['P5', 'P6'],
  ['P6', 'P7'],
]);

// Mature shade trees strictly outside z-1056615892, clear of all roads/walkways and
// mapped OSM tree points (>= 6 m; omitted former [83.5, 40.0] 4.03 m from OSM 11886966223),
// anchored inside verified crowns.js canopy height >= 9 m pockets.
// [u, v, height, crownRadius, seed]
const SHADE_TREES = Object.freeze([
  [-5.5, -5.0, 12.6, 5.4, 11],
  [0.5, -6.0, 9.4, 4.2, 23],
  [-5.5, 4.5, 11.8, 5.1, 37],
  [-5.5, 15.5, 10.0, 4.5, 53],
  [13.0, 60.0, 11.6, 4.9, 67],
  [18.0, 66.0, 11.2, 4.7, 79],
  [27.0, 86.0, 10.6, 4.6, 97],
  [30.0, 96.0, 9.8, 4.3, 113],
  [84.5, 72.0, 10.4, 4.4, 149],
]);

// Verified ground-level inspection sightlines [x, z, tx, tz] (world metres).
function makeSightline(name, u, v, tu, tv) {
  const [x, z] = FRAME.toXZ(u, v);
  const [tx, tz] = FRAME.toXZ(tu, tv);
  return Object.freeze({
    name,
    coords: Object.freeze([+x.toFixed(2), +z.toFixed(2), +tx.toFixed(2), +tz.toFixed(2)]),
  });
}

export const UPPER_COURTS_SPEC = Object.freeze({
  zoneId: UPPER_COURTS_ZONE_ID,
  origin: Object.freeze([...FRAME.origin]),
  uAxis: Object.freeze([...FRAME.uAxis]),
  vAxis: Object.freeze([...FRAME.vAxis]),
  lifts: Object.freeze({ apron: LIFT_APRON, marking: LIFT_MARKING, sepakBorder: LIFT_SEPAK_BORDER }),
  pins: Object.freeze({
    basketball: Object.freeze([462.8, 197.2]),
    volleyball: Object.freeze([490.6, 233.8]),
    sepakTakraw: Object.freeze([508.8, 263.2]),
  }),
  courts: Object.freeze({
    basketball: Object.freeze([B1, B2]),
    volleyball: Object.freeze([V1, V2]),
    sepakTakraw: SEPAK,
  }),
  aprons: Object.freeze({
    bay1: BAY1_APRON,
    bay2West: BAY2_WEST_APRON,
    bay2East: BAY2_EAST_APRON,
    bay3: BAY3_APRON,
  }),
  accessGates: ACCESS_GATES,
  floodPoles: FLOOD_POLES,
  cableSpans: CABLE_SPANS,
  shadeTrees: SHADE_TREES,
  sightlines: Object.freeze([
    makeSightline('basketball-nw-entry', 12.6, -1.8, 25.5, 20.6),
    makeSightline('basketball-east-floodlamp', 52.8, 34.1, 29.0, 21.0),
    makeSightline('volleyball-east-entry', 71.8, 54.0, 45.0, 60.8),
    makeSightline('volleyball-to-sepak-passage', 61.0, 74.2, 55.0, 93.8),
    makeSightline('sepak-east-entry', 71.8, 99.3, 55.0, 93.8),
    makeSightline('east-perimeter-overview', 73.2, 54.0, 69.0, 82.0),
  ]),
  toXZ: FRAME.toXZ,
  toUV: FRAME.toUV,
});

// ---------------------------------------------------------------------------
// Geometry builder & terrain-draping helpers
// ---------------------------------------------------------------------------

function makeBatch(withUv = false) {
  const positions = [], colors = [], indices = [], uvs = [];
  const tint = new THREE.Color();

  function face(color, points, pointUvs) {
    if (points.length < 3) return;
    const first = positions.length / 3;
    tint.set(color);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      positions.push(p[0], p[1], p[2]);
      colors.push(tint.r, tint.g, tint.b);
      if (withUv) {
        const uv = pointUvs ? pointUvs[i] : [0, 0];
        uvs.push(uv[0], uv[1]);
      }
    }
    for (let i = 2; i < points.length; i++) {
      const a = points[0], b = points[i - 1], c = points[i];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      const cx = aby * acz - abz * acy;
      const cy = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      if (cx * cx + cy * cy + cz * cz > 1e-12) {
        indices.push(first, first + i - 1, first + i);
      }
    }
  }

  function quad(color, a, b, c, d, uvRect) {
    face(color, [a, b, c, d], uvRect);
  }

  function prism(color, ringA, ringB) {
    face(color, ringA.slice().reverse());
    face(color, ringB);
    const n = ringA.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(color, [ringA[i], ringA[j], ringB[j], ringB[i]]);
    }
  }

  function tube(color, a, b, rA, rB = rA, sides = 8, capA = true, capB = true) {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    if (len < 1e-5) return;
    dir.divideScalar(len);
    const ref = Math.abs(dir.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u);
    const ring = (p, r) => Array.from({ length: sides }, (_, i) => {
      const t = (i * 2 * PI) / sides, c = cos(t) * r, s = sin(t) * r;
      return [p[0] + u.x * c + v.x * s, p[1] + u.y * c + v.y * s, p[2] + u.z * c + v.z * s];
    });
    const ra = ring(a, rA), rb = ring(b, rB);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      face(color, [ra[i], ra[j], rb[j], rb[i]]);
    }
    if (capA && rA > 1e-5) face(color, ra.slice().reverse());
    if (capB && rB > 1e-5) face(color, rb);
  }

  function boxAt(color, cx, cy, cz, w, h, d, ax = FRAME.uAxis, ay = FRAME.vAxis) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const pt = (su, sy, sv) => [
      cx + su * ax[0] + sv * ay[0],
      cy + sy,
      cz + su * ax[1] + sv * ay[1],
    ];
    const bot = [pt(-hw, -hh, -hd), pt(hw, -hh, -hd), pt(hw, -hh, hd), pt(-hw, -hh, hd)];
    const top = [pt(-hw, hh, -hd), pt(hw, hh, -hd), pt(hw, hh, hd), pt(-hw, hh, hd)];
    prism(color, top, bot);
  }

  function toMesh(name, material, { castShadow = false, receiveShadow = true } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (withUv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  return { face, quad, prism, tube, boxAt, toMesh };
}

// Half-plane clip identical to world.js so every draped triangle sits inside
// one exact 8 m x 8 m DEM triangle (diagonal (x - 8i) + (z - 8j) = 8).
function splitPoly2D(points, signedDistance) {
  const left = [], right = [];
  let a = points[points.length - 1], da = signedDistance(a);
  for (const b of points) {
    const db = signedDistance(b);
    if (da * db < 0) {
      const t = da / (da - db);
      const cross = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      left.push(cross);
      right.push(cross);
    }
    if (db <= 0) left.push(b);
    if (db >= 0) right.push(b);
    a = b;
    da = db;
  }
  return [left, right];
}

function drape2D(points, emit, axisIndex = 0, nextLine) {
  if (axisIndex === 2) {
    let minX = Infinity, minZ = Infinity;
    for (const p of points) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minZ) minZ = p[1];
    }
    const x0 = Math.floor((minX + 1e-7) / STEP) * STEP;
    const z0 = Math.floor((minZ + 1e-7) / STEP) * STEP;
    for (const part of splitPoly2D(points, p => (p[0] - x0) + (p[1] - z0) - STEP)) {
      if (part.length >= 3) emit(part);
    }
    return;
  }
  let minC = Infinity, maxC = -Infinity;
  for (const p of points) {
    const c = p[axisIndex];
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  const line = nextLine ?? (Math.floor(minC / STEP) + 1) * STEP;
  if (maxC <= line + 1e-7) return drape2D(points, emit, axisIndex + 1);
  const [left, right] = splitPoly2D(points, p => p[axisIndex] - line);
  if (left.length >= 3) drape2D(left, emit, axisIndex + 1);
  if (right.length >= 3) drape2D(right, emit, axisIndex, line + STEP);
}

// Emit an upward-facing (+Y) draped polygon onto batch.
function emitDraped(batch, ground, xzPoly, color, lift) {
  drape2D(xzPoly, poly => {
    const pts = poly.map(([x, z]) => [x, ground(x, z) + lift, z]);
    // Ensure upward-facing normal (+Y -> negative 2D signed area in XZ: (b.x-a.x)*(c.z-a.z) - (b.z-a.z)*(c.x-a.x) < 0)
    let area2 = 0;
    for (let i = 2; i < poly.length; i++) {
      area2 += (poly[i - 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1])
        - (poly[i - 1][1] - poly[0][1]) * (poly[i][0] - poly[0][0]);
    }
    if (Math.abs(area2) < 1e-7) return;
    if (area2 > 0) pts.reverse();
    batch.face(color, pts);
  });
}

// Deterministic surface wear hash for natural weathered outdoor court colors.
function hashUV(u, v) {
  const n = Math.sin(u * 12.9898 + v * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function blendHex(hexA, hexB, t) {
  const c = Math.max(0, Math.min(1, t));
  const rA = (hexA >> 16) & 255, gA = (hexA >> 8) & 255, bA = hexA & 255;
  const rB = (hexB >> 16) & 255, gB = (hexB >> 8) & 255, bB = hexB & 255;
  return ((Math.round(rA + (rB - rA) * c) << 16)
    | (Math.round(gA + (gB - gA) * c) << 8)
    | Math.round(bA + (bB - bA) * c));
}

// Procedural RGBA DataTextures (zero DOM / canvas dependency).
function makeTiledAlphaTexture(size, drawPixel) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = drawPixel(x / size, y / size);
      const off = (y * size + x) * 4;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = b;
      data[off + 3] = a;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

// 45-degree diamond chain-link wire texture (black-green coated steel wire).
function diamondMeshTexture() {
  return makeTiledAlphaTexture(64, (u, v) => {
    const d1 = Math.abs(((u + v) % 1) - 0.5);
    const d2 = Math.abs(((u - v + 2) % 1) - 0.5);
    const wire = Math.min(d1, d2) < 0.085;
    if (!wire) return [0, 0, 0, 0];
    const twist = (d1 < 0.095 && d2 < 0.095) ? 1.15 : 1.0;
    return [
      Math.min(255, Math.round(44 * twist)),
      Math.min(255, Math.round(74 * twist)),
      Math.min(255, Math.round(58 * twist)),
      255,
    ];
  });
}

// Square-cord volleyball / sepak takraw net mesh texture.
function sportNetTexture() {
  return makeTiledAlphaTexture(64, (u, v) => {
    const dx = Math.min(u, 1 - u);
    const dy = Math.min(v, 1 - v);
    const cord = Math.min(dx, dy) < 0.085;
    if (!cord) return [0, 0, 0, 0];
    return [46, 50, 52, 255];
  });
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------

export function buildUpperCourts(scene, ground) {
  const paving = makeBatch(false);
  const markings = makeBatch(false);
  const structures = makeBatch(false);
  const chainLink = makeBatch(true);
  const nets = makeBatch(true);

  const toXZ = FRAME.toXZ;
  const uvPt = (u, v, dy = 0) => {
    const [x, z] = toXZ(u, v);
    return [x, ground(x, z) + dy, z];
  };
  const uvRectXZ = (u0, v0, u1, v1) => [toXZ(u0, v0), toXZ(u1, v0), toXZ(u1, v1), toXZ(u0, v1)];

  // Draped rectangle helper with optional concrete edge skirt.
  function paveRect(u0, v0, u1, v1, color, lift = LIFT_APRON) {
    emitDraped(paving, ground, uvRectXZ(u0, v0, u1, v1), color, lift);
  }

  function skirtEdge(u0, v0, u1, v1, topLift, color = 0x7b7a72, botLift = -SKIRT_DROP) {
    const len = Math.hypot(u1 - u0, v1 - v0);
    const steps = Math.max(1, Math.ceil(len / 4));
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps;
      const ua = u0 + (u1 - u0) * t0, va = v0 + (v1 - v0) * t0;
      const ub = u0 + (u1 - u0) * t1, vb = v0 + (v1 - v0) * t1;
      const aTop = uvPt(ua, va, topLift), bTop = uvPt(ub, vb, topLift);
      const aBot = uvPt(ua, va, botLift), bBot = uvPt(ub, vb, botLift);
      paving.quad(color, aTop, bTop, bBot, aBot);
      paving.quad(color, bTop, aTop, aBot, bBot);
    }
  }

  // Non-overlapping tiled grid inside a UV rectangle with optional exclusion cutouts.
  function paveTiledRegion(u0, v0, u1, v1, tileSize, colorFn, cutouts = [], lift = LIFT_APRON) {
    const uSet = new Set([u0, u1]);
    const vSet = new Set([v0, v1]);
    for (const c of cutouts) {
      if (c.u0 > u0 && c.u0 < u1) uSet.add(c.u0);
      if (c.u1 > u0 && c.u1 < u1) uSet.add(c.u1);
      if (c.v0 > v0 && c.v0 < v1) vSet.add(c.v0);
      if (c.v1 > v0 && c.v1 < v1) vSet.add(c.v1);
    }
    const refine = (vals) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const out = [sorted[0]];
      for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1], b = sorted[i];
        const n = Math.max(1, Math.ceil((b - a) / tileSize));
        for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
      }
      return out;
    };
    const us = refine(uSet), vs = refine(vSet);
    for (let i = 0; i < us.length - 1; i++) {
      const ua = us[i], ub = us[i + 1], um = (ua + ub) * 0.5;
      if (ub - ua < 0.02) continue;
      for (let j = 0; j < vs.length - 1; j++) {
        const va = vs[j], vb = vs[j + 1], vm = (va + vb) * 0.5;
        if (vb - va < 0.02) continue;
        if (cutouts.some(c => um > c.u0 && um < c.u1 && vm > c.v0 && vm < c.v1)) continue;
        paveRect(ua, va, ub, vb, colorFn(um, vm), lift);
      }
    }
  }

  // Slim white court line helpers (draped on exact DEM triangles at LIFT_MARKING).
  function markRect(u0, v0, u1, v1, color = 0xeeefe8) {
    emitDraped(markings, ground, uvRectXZ(u0, v0, u1, v1), color, LIFT_MARKING);
  }

  function markBoxOutline(u0, v0, u1, v1, w = 0.055, color = 0xeeefe8) {
    markRect(u0, v0, u1, v0 + w, color);
    markRect(u0, v1 - w, u1, v1, color);
    markRect(u0, v0 + w, u0 + w, v1 - w, color);
    markRect(u1 - w, v0 + w, u1, v1 - w, color);
  }

  function markArc(cu, cv, radius, a0, a1, width = 0.055, segs = 20, color = 0xeeefe8) {
    const rIn = radius - width * 0.5, rOut = radius + width * 0.5;
    for (let i = 0; i < segs; i++) {
      const t0 = a0 + ((a1 - a0) * i) / segs;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
      const poly = [
        toXZ(cu + rIn * cos(t0), cv + rIn * sin(t0)),
        toXZ(cu + rOut * cos(t0), cv + rOut * sin(t0)),
        toXZ(cu + rOut * cos(t1), cv + rOut * sin(t1)),
        toXZ(cu + rIn * cos(t1), cv + rIn * sin(t1)),
      ];
      emitDraped(markings, ground, poly, color, LIFT_MARKING);
    }
  }

  // Inlaid non-overlapping circle inside a square [cu-r, cu+r] x [cv-r, cv+r] at one elevation.
  function paveInlaidDisc(cu, cv, radius, innerColor, outerColor, lift = LIFT_APRON) {
    // 16-gon aligned so vertices hit the 4 cardinal points; each quadrant has 4 sectors
    // meeting the square corner cleanly with zero overlap and zero z-fighting.
    const corners = [
      [cu + radius, cv + radius],
      [cu - radius, cv + radius],
      [cu - radius, cv - radius],
      [cu + radius, cv - radius],
    ];
    for (let q = 0; q < 4; q++) {
      const aStart = (q * PI) / 2;
      const corner = corners[q];
      for (let k = 0; k < 4; k++) {
        const t0 = aStart + (k * PI) / 8;
        const t1 = aStart + ((k + 1) * PI) / 8;
        const p0 = [cu + radius * cos(t0), cv + radius * sin(t0)];
        const p1 = [cu + radius * cos(t1), cv + radius * sin(t1)];
        emitDraped(paving, ground, [toXZ(cu, cv), toXZ(p0[0], p0[1]), toXZ(p1[0], p1[1])], innerColor, lift);
        emitDraped(paving, ground, [toXZ(p0[0], p0[1]), toXZ(corner[0], corner[1]), toXZ(p1[0], p1[1])], outerColor, lift);
      }
    }
  }

  // Concrete apron weathering color
  const apronTone = (u, v) => {
    const n = hashUV(Math.floor(u * 0.5), Math.floor(v * 0.5));
    const grain = 0.5 + 0.5 * sin(u * 0.31 + v * 0.23);
    return blendHex(0x8e8d86, 0xa8a59b, 0.35 * n + 0.65 * grain);
  };

  // =========================================================================
  // 1. BAY 1 — UPPER BASKETBALL COURTS (C1 West & C2 East)
  // =========================================================================
  const bballCutouts = [B1, B2].map(c => ({
    u0: c.u0 - 0.85, u1: c.u1 + 0.85, v0: c.v0 - 0.85, v1: c.v1 + 0.85,
  }));
  paveTiledRegion(BAY1_APRON.u0, BAY1_APRON.v0, BAY1_APRON.u1, BAY1_APRON.v1, 4.5, apronTone, bballCutouts);
  paveTiledRegion(BAY1_BRIDGE.u0, BAY1_BRIDGE.v0, BAY1_BRIDGE.u1, BAY1_BRIDGE.v1, 4.5, apronTone);
  skirtEdge(BAY1_APRON.u0, BAY1_APRON.v0, BAY1_APRON.u1, BAY1_APRON.v0, LIFT_APRON);
  skirtEdge(BAY1_APRON.u0, BAY1_APRON.v0, BAY1_APRON.u0, BAY1_APRON.v1, LIFT_APRON);
  skirtEdge(BAY1_APRON.u0, BAY1_APRON.v1, BAY2_WEST_APRON.u0, BAY1_APRON.v1, LIFT_APRON);
  skirtEdge(BAY1_BRIDGE.u0, BAY1_BRIDGE.v0, BAY1_BRIDGE.u0, BAY1_BRIDGE.v1, LIFT_APRON);
  skirtEdge(BAY1_APRON.u1, BAY1_APRON.v0, BAY1_APRON.u1, BAY2_EAST_APRON.v0, LIFT_APRON);

  function buildBasketballCourt(c) {
    // IMG-0269 shows pale concrete around the faded blue-green playing surface.
    const borderCut = [{ u0: c.u0, u1: c.u1, v0: c.v0, v1: c.v1 }];
    paveTiledRegion(c.u0 - 0.85, c.v0 - 0.85, c.u1 + 0.85, c.v1 + 0.85, 3.5, (u, v) => {
      const wear = hashUV(Math.floor(u), Math.floor(v));
      return blendHex(0xa6a296, 0xc6bfae, wear * 0.65);
    }, borderCut);

    // Sun-bleached playing floor with faintly warmer keys (4.9 m x 5.8 m)
    // and non-overlapping inlaid center jump circle (r = 1.8 m).
    const keyHalfW = 2.45, keyDepth = 5.8, ccR = 1.8;
    const keyNorth = { u0: c.uc - keyHalfW, u1: c.uc + keyHalfW, v0: c.v0, v1: c.v0 + keyDepth };
    const keySouth = { u0: c.uc - keyHalfW, u1: c.uc + keyHalfW, v0: c.v1 - keyDepth, v1: c.v1 };
    const centerBox = { u0: c.uc - ccR, u1: c.uc + ccR, v0: c.vc - ccR, v1: c.vc + ccR };
    paveTiledRegion(c.u0, c.v0, c.u1, c.v1, 3.5, (u, v) => {
      // Simulate tropical sun fade and heavier foot-wear scuffing around the 3-pt wings.
      const dMid = Math.hypot((u - c.uc) / 7.5, (v - c.vc) / 14.0);
      const wear = 0.45 * hashUV(Math.floor(u * 0.8), Math.floor(v * 0.8)) + 0.35 * (1 - Math.min(1, dMid));
      return blendHex(0x82a39b, 0xbbbaa8, wear);
    }, [keyNorth, keySouth, centerBox]);

    // Only traces of warm pigment remain in the key.
    for (const k of [keyNorth, keySouth]) {
      paveTiledRegion(k.u0, k.v0, k.u1, k.v1, 2.5, (u, v) => {
        const wear = hashUV(Math.floor(u * 1.1), Math.floor(v * 1.1));
        return blendHex(0xb0907f, 0xbbb5a2, wear);
      });
    }

    // Worn center circle inlaid flush at LIFT_APRON (zero double-layer overlap).
    paveInlaidDisc(c.uc, c.vc, ccR, 0xb29c8a, 0x96aaa1, LIFT_APRON);

    // Slim white FIBA markings (0.055 m wide).
    const lw = 0.055;
    markBoxOutline(c.u0, c.v0, c.u1, c.v1, lw);
    // Half-court line & center circle (r = 1.80 m)
    markRect(c.u0, c.vc - lw * 0.5, c.u1, c.vc + lw * 0.5);
    markArc(c.uc, c.vc, 1.8, 0, 2 * PI, lw, 24);
    // Keys & free-throw circles (r = 1.80 m)
    markBoxOutline(keyNorth.u0, keyNorth.v0, keyNorth.u1, keyNorth.v1, lw);
    markBoxOutline(keySouth.u0, keySouth.v0, keySouth.u1, keySouth.v1, lw);
    markArc(c.uc, keyNorth.v1, 1.8, 0, PI, lw, 16);
    markArc(c.uc, keySouth.v0, 1.8, PI, 2 * PI, lw, 16);
    // FIBA 3-point arcs (r = 6.75 m from basket center 1.575 m inside baseline; corner lines 0.90 m from sideline)
    const rimOff = 1.575, r3 = 6.75, cornerU = 0.90;
    const half3U = (c.u1 - c.u0) * 0.5 - cornerU; // 6.60 m
    const cornerDy = Math.sqrt(Math.max(0, r3 * r3 - half3U * half3U)); // 1.415 m
    const ang3 = Math.asin(cornerDy / r3);
    // North 3-pt line
    const nRimV = c.v0 + rimOff;
    markRect(c.u0 + cornerU - lw * 0.5, c.v0, c.u0 + cornerU + lw * 0.5, nRimV + cornerDy);
    markRect(c.u1 - cornerU - lw * 0.5, c.v0, c.u1 - cornerU + lw * 0.5, nRimV + cornerDy);
    markArc(c.uc, nRimV, r3, ang3, PI - ang3, lw, 24);
    markArc(c.uc, nRimV, 1.25, 0, PI, lw, 12);
    // South 3-pt line
    const sRimV = c.v1 - rimOff;
    markRect(c.u0 + cornerU - lw * 0.5, sRimV - cornerDy, c.u0 + cornerU + lw * 0.5, c.v1);
    markRect(c.u1 - cornerU - lw * 0.5, sRimV - cornerDy, c.u1 - cornerU + lw * 0.5, c.v1);
    markArc(c.uc, sRimV, r3, PI + ang3, 2 * PI - ang3, lw, 24);
    markArc(c.uc, sRimV, 1.25, PI, 2 * PI, lw, 12);

    // White truss angled basketball standards & narrow boards at both ends.
    buildBasketballStandard(c.uc, c.v0, +1);
    buildBasketballStandard(c.uc, c.v1, -1);
  }

  function buildBasketballStandard(uc, baseV, dirV) {
    // Footing stands 2.2 m behind baseline; backboard face overhangs to 1.2 m inside baseline.
    const footV = baseV - dirV * 2.2;
    const boardV = baseV + dirV * 1.2;
    const rimV = baseV + dirV * 1.575;
    const [fx, fz] = toXZ(uc, footV);
    const baseY = ground(fx, fz);
    const [bx, bz] = toXZ(uc, boardV);
    const courtY = ground(bx, bz) + LIFT_APRON;

    // Local point relative to footing horizontal center; s = right along U, t = forward toward court (dirV * V)
    const pt = (s, y, t) => {
      const [x, z] = toXZ(uc + s, footV + dirV * t);
      return [x, y, z];
    };

    const trussWhite = 0xe3e5e0, trussShade = 0xcfd3cc, footingConcrete = 0x9b998f;
    // Weathered concrete base footing block (embedded below grade)
    structures.boxAt(footingConcrete, fx, baseY + 0.06, fz, 0.92, 0.44, 0.88);
    // Steel baseplate
    structures.boxAt(0x636967, fx, baseY + 0.29, fz, 0.64, 0.04, 0.64);

    // Angled 4-chord white steel lattice truss:
    // Lower inclined mast rises from footing (t = -0.18..0.22, y = baseY + 0.30) to elbow (t = 1.55..1.95, y = courtY + 2.85),
    // then angled boom extends to backboard rear mount (t = 3.30, y = courtY + 3.25..3.52).
    const mastH = courtY + 2.85;
    const bMountLow = courtY + 3.16;
    const bMountHigh = courtY + 3.58;
    const elbowT = 1.55;
    const reachT = 3.32;
    const halfW = 0.22;

    const frontBotL = pt(-halfW, baseY + 0.30, 0.22);
    const frontBotR = pt(halfW, baseY + 0.30, 0.22);
    const rearBotL = pt(-halfW, baseY + 0.30, -0.24);
    const rearBotR = pt(halfW, baseY + 0.30, -0.24);

    const elbowFL = pt(-halfW, mastH - 0.16, elbowT + 0.20);
    const elbowFR = pt(halfW, mastH - 0.16, elbowT + 0.20);
    const elbowRL = pt(-halfW, mastH + 0.24, elbowT - 0.12);
    const elbowRR = pt(halfW, mastH + 0.24, elbowT - 0.12);

    const headBotL = pt(-halfW * 0.9, bMountLow, reachT);
    const headBotR = pt(halfW * 0.9, bMountLow, reachT);
    const headTopL = pt(-halfW * 0.9, bMountHigh, reachT);
    const headTopR = pt(halfW * 0.9, bMountHigh, reachT);

    // Main 4 chords (mast + boom)
    const chordR = 0.036, laceR = 0.020;
    for (const [a, b] of [
      [frontBotL, elbowFL], [frontBotR, elbowFR], [rearBotL, elbowRL], [rearBotR, elbowRR],
      [elbowFL, headBotL], [elbowFR, headBotR], [elbowRL, headTopL], [elbowRR, headTopR],
      // Rear anchor gusset strut
      [pt(-halfW, baseY + 0.30, -0.34), pt(-halfW, baseY + 1.45, 0.28)],
      [pt(halfW, baseY + 0.30, -0.34), pt(halfW, baseY + 1.45, 0.28)],
    ]) {
      structures.tube(trussWhite, a, b, chordR, chordR, 4, false, false);
    }

    // Truss diagonal web lacing along mast (4 bays) and boom (3 bays)
    const lerpP = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    for (let i = 0; i < 4; i++) {
      const f0 = i / 4, f1 = (i + 1) / 4;
      for (const [fA, fB, rA, rB] of [[frontBotL, elbowFL, rearBotL, elbowRL], [frontBotR, elbowFR, rearBotR, elbowRR]]) {
        const pF0 = lerpP(fA, fB, f0), pF1 = lerpP(fA, fB, f1);
        const pR0 = lerpP(rA, rB, f0), pR1 = lerpP(rA, rB, f1);
        structures.tube(trussShade, pF0, pR0, laceR, laceR, 4, false, false);
        structures.tube(trussShade, pF0, pR1, laceR, laceR, 4, false, false);
        if (i === 3) structures.tube(trussShade, pF1, pR1, laceR, laceR, 4, false, false);
      }
      // Cross-braces connecting left & right chords
      structures.tube(trussShade, lerpP(frontBotL, elbowFL, f1), lerpP(frontBotR, elbowFR, f1), laceR, laceR, 4, false, false);
      structures.tube(trussShade, lerpP(rearBotL, elbowRL, f1), lerpP(rearBotR, elbowRR, f1), laceR, laceR, 4, false, false);
    }
    for (let i = 0; i < 3; i++) {
      const f0 = i / 3, f1 = (i + 1) / 3;
      for (const [fA, fB, rA, rB] of [[elbowFL, headBotL, elbowRL, headTopL], [elbowFR, headBotR, elbowRR, headTopR]]) {
        const pF0 = lerpP(fA, fB, f0), pF1 = lerpP(fA, fB, f1);
        const pR0 = lerpP(rA, rB, f0), pR1 = lerpP(rA, rB, f1);
        structures.tube(trussShade, pF0, pR1, laceR, laceR, 4, false, false);
        structures.tube(trussShade, pF1, pR1, laceR, laceR, 4, false, false);
      }
      structures.tube(trussShade, lerpP(elbowFL, headBotL, f1), lerpP(elbowFR, headBotR, f1), laceR, laceR, 4, false, false);
      structures.tube(trussShade, lerpP(elbowRL, headTopL, f1), lerpP(elbowRR, headTopR, f1), laceR, laceR, 4, false, false);
    }

    // Narrow white rectangular backboard (1.65 m wide x 1.00 m high x 0.055 m thick)
    const boardCenterY = courtY + 3.40;
    const [bmx, bmz] = toXZ(uc, boardV);
    structures.boxAt(0xefefe9, bmx, boardCenterY, bmz, 1.65, 1.00, 0.055);
    // Slim dark/red outer border frame & shooter's box on court-facing side
    const faceT = 3.432;
    const frameC = 0x3b4240, boxRed = 0xb94534;
    const stripe = (color, s0, y0, s1, y1) => {
      const a = pt(s0, y0, faceT), b = pt(s1, y0, faceT), c = pt(s1, y1, faceT), d = pt(s0, y1, faceT);
      structures.quad(color, a, b, c, d);
      structures.quad(color, b, a, d, c);
    };
    stripe(frameC, -0.825, boardCenterY + 0.455, 0.825, boardCenterY + 0.50);
    stripe(frameC, -0.825, boardCenterY - 0.50, 0.825, boardCenterY - 0.455);
    stripe(frameC, -0.825, boardCenterY - 0.50, -0.78, boardCenterY + 0.50);
    stripe(frameC, 0.78, boardCenterY - 0.50, 0.825, boardCenterY + 0.50);
    // Shooter's inner square (0.59 m x 0.45 m just above rim)
    const sqBot = courtY + 3.05, sqTop = sqBot + 0.45, sqW = 0.295, sw = 0.036;
    stripe(boxRed, -sqW, sqBot, sqW, sqBot + sw);
    stripe(boxRed, -sqW, sqTop - sw, sqW, sqTop);
    stripe(boxRed, -sqW, sqBot, -sqW + sw, sqTop);
    stripe(boxRed, sqW - sw, sqBot, sqW, sqTop);

    // Orange-red rim at 3.05 m height + mounting bracket + tapered white net cone
    const rimY = courtY + 3.05;
    const [rx, rz] = toXZ(uc, rimV);
    structures.boxAt(0xc94a28, bmx + (rx - bmx) * 0.28, rimY - 0.02, bmz + (rz - bmz) * 0.28, 0.14, 0.11, 0.16);
    const rimR = 0.23, rimSegs = 12;
    for (let i = 0; i < rimSegs; i++) {
      const a0 = (i * 2 * PI) / rimSegs, a1 = ((i + 1) * 2 * PI) / rimSegs;
      const pA = [rx + rimR * cos(a0), rimY, rz + rimR * sin(a0)];
      const pB = [rx + rimR * cos(a1), rimY, rz + rimR * sin(a1)];
      structures.tube(0xc94a28, pA, pB, 0.015, 0.015, 5, false, false);
      // Tapered hoop net cord segment
      const nA = [rx + rimR * 0.56 * cos(a0), rimY - 0.40, rz + rimR * 0.56 * sin(a0)];
      const nB = [rx + rimR * 0.56 * cos(a1), rimY - 0.40, rz + rimR * 0.56 * sin(a1)];
      nets.quad(0xefefe8, pA, pB, nB, nA, [[0, 0], [1, 0], [1, 2], [0, 2]]);
    }
  }

  buildBasketballCourt(B1);
  buildBasketballCourt(B2);

  // =========================================================================
  // 2. BAY 2 — ADJACENT VOLLEYBALL COURTS (V1 West & V2 East)
  // =========================================================================
  const vballCutouts = [V1, V2].map(c => ({
    u0: c.padU0, u1: c.padU1, v0: c.padV0, v1: c.padV1,
  }));
  paveTiledRegion(BAY2_WEST_APRON.u0, BAY2_WEST_APRON.v0, BAY2_WEST_APRON.u1, BAY2_WEST_APRON.v1, 4.5, apronTone, vballCutouts);
  paveTiledRegion(BAY2_EAST_APRON.u0, BAY2_EAST_APRON.v0, BAY2_EAST_APRON.u1, BAY2_EAST_APRON.v1, 4.5, apronTone, vballCutouts);
  skirtEdge(BAY2_EAST_APRON.u0, BAY2_EAST_APRON.v0, BAY2_EAST_APRON.u1, BAY2_EAST_APRON.v0, LIFT_APRON);
  skirtEdge(BAY2_WEST_APRON.u0, BAY2_WEST_APRON.v0, BAY2_WEST_APRON.u0, BAY2_WEST_APRON.v1, LIFT_APRON);
  skirtEdge(BAY2_WEST_APRON.u0, BAY2_WEST_APRON.v1, BAY3_APRON.u0, BAY2_WEST_APRON.v1, LIFT_APRON);
  skirtEdge(BAY2_EAST_APRON.u1, BAY2_EAST_APRON.v0, BAY2_EAST_APRON.u1, BAY2_EAST_APRON.v1, LIFT_APRON);

  function buildVolleyballCourt(c) {
    // Faded blue/green outer painted free-zone pad (25.0 m x 15.0 m)
    const innerCut = [{ u0: c.u0, u1: c.u1, v0: c.v0, v1: c.v1 }];
    paveTiledRegion(c.padU0, c.padV0, c.padU1, c.padV1, 3.2, (u, v) => {
      const wear = hashUV(Math.floor(u * 0.9), Math.floor(v * 0.9));
      return blendHex(0x4f7f75, 0x679188, wear * 0.62);
    }, innerCut);

    // Faded dusty blue/green inner playing surface (18.0 m x 9.0 m)
    paveTiledRegion(c.u0, c.v0, c.u1, c.v1, 3.0, (u, v) => {
      const wear = hashUV(Math.floor(u * 0.9), Math.floor(v * 0.9));
      return blendHex(0x4b7788, 0x628c99, wear * 0.65);
    });

    // White FIVB lines (18 m x 9 m boundary, center line, 3.0 m attack lines)
    const lw = 0.055;
    markBoxOutline(c.u0, c.v0, c.u1, c.v1, lw);
    markRect(c.u0, c.vc - lw * 0.5, c.u1, c.vc + lw * 0.5);
    markRect(c.u0, c.vc - 3.0 - lw * 0.5, c.u1, c.vc - 3.0 + lw * 0.5);
    markRect(c.u0, c.vc + 3.0 - lw * 0.5, c.u1, c.vc + 3.0 + lw * 0.5);
    // Dashed attack-line extension ticks outside sidelines
    for (const side of [-1, 1]) {
      const baseU = side < 0 ? c.u0 : c.u1;
      for (const av of [c.vc - 3.0, c.vc + 3.0]) {
        for (let k = 0; k < 4; k++) {
          const ua = baseU + side * (0.20 + k * 0.35);
          const ub = ua + side * 0.16;
          markRect(Math.min(ua, ub), av - lw * 0.5, Math.max(ua, ub), av + lw * 0.5);
        }
      }
    }

    // Tall white net posts (2.55 m tall, 0.75 m outside sidelines) + net + sideline antennas
    const pU0 = c.u0 - 0.75, pU1 = c.u1 + 0.75;
    const postH = 2.55;
    for (const pu of [pU0, pU1]) {
      const [px, pz] = toXZ(pu, c.vc);
      const y0 = ground(px, pz);
      // Recessed base collar + tall white tubular steel post + top cap
      structures.tube(0x898c86, [px, y0 - 0.12, pz], [px, y0 + 0.09, pz], 0.085, 0.085, 8);
      structures.tube(0xedf0ea, [px, y0 + 0.05, pz], [px, y0 + LIFT_APRON + postH, pz], 0.046, 0.044, 8);
      structures.tube(0x4c5452, [px, y0 + LIFT_APRON + postH, pz], [px, y0 + LIFT_APRON + postH + 0.04, pz], 0.052, 0.042, 8);
      // Ratchet/tension collar at mid-post
      structures.tube(0xc5cac4, [px, y0 + LIFT_APRON + 1.35, pz], [px, y0 + LIFT_APRON + 1.48, pz], 0.062, 0.062, 8);
    }

    // Volleyball net spanning pU0..pU1 (1.0 m net depth, crisp white top & bottom canvas bands)
    const netTop = c.netTop, netBot = netTop - 1.0;
    const pTopA = uvPt(pU0, c.vc, LIFT_APRON + netTop);
    const pTopB = uvPt(pU1, c.vc, LIFT_APRON + netTop);
    const pBotA = uvPt(pU0, c.vc, LIFT_APRON + netBot);
    const pBotB = uvPt(pU1, c.vc, LIFT_APRON + netBot);
    // Top white canvas headband (7 cm) & bottom white tape (5 cm)
    structures.tube(0xf2f3ec, pTopA, pTopB, 0.036, 0.036, 6);
    structures.tube(0xe4e6df, pBotA, pBotB, 0.022, 0.022, 6);
    // Square-mesh net sheet
    const netSpan = pU1 - pU0;
    nets.quad(0x3a4042, pTopA, pTopB, pBotB, pBotA, [[0, 0], [netSpan * 6, 0], [netSpan * 6, 6], [0, 6]]);
    // White sideline bands & fiberglass antennas at sidelines (c.u0, c.u1)
    for (const su of [c.u0, c.u1]) {
      structures.tube(0xf0f1ea, uvPt(su, c.vc, LIFT_APRON + netBot), uvPt(su, c.vc, LIFT_APRON + netTop), 0.024, 0.024, 5);
      structures.tube(0xd64833, uvPt(su, c.vc, LIFT_APRON + netTop), uvPt(su, c.vc, LIFT_APRON + netTop + 0.78), 0.011, 0.010, 5);
    }
  }

  buildVolleyballCourt(V1);
  buildVolleyballCourt(V2);

  // =========================================================================
  // 3. BAY 3 — UPPER SEPAK TAKRAW COURT (S1)
  // =========================================================================
  const sepakCutout = [{
    u0: SEPAK.borderU0, u1: SEPAK.borderU1, v0: SEPAK.borderV0, v1: SEPAK.borderV1,
  }];
  paveTiledRegion(BAY3_APRON.u0, BAY3_APRON.v0, BAY3_APRON.u1, BAY3_APRON.v1, 4.5, apronTone, sepakCutout);
  skirtEdge(BAY3_APRON.u0, BAY3_APRON.v0, BAY3_APRON.u0, BAY3_APRON.v1, LIFT_APRON);
  skirtEdge(BAY3_APRON.u0, BAY3_APRON.v1, BAY3_APRON.u1, BAY3_APRON.v1, LIFT_APRON);
  skirtEdge(BAY3_APRON.u1, BAY3_APRON.v0, BAY3_APRON.u1, BAY3_APRON.v1, LIFT_APRON);

  // Raised concrete border frame around the turquoise Sepak Takraw pad (+0.056 m above ground)
  const sb = SEPAK;
  const borderTone = (u, v) => blendHex(0xa8a59c, 0xbab7ad, hashUV(Math.floor(u * 2), Math.floor(v * 2)) * 0.6);
  paveTiledRegion(sb.borderU0, sb.borderV0, sb.borderU1, sb.borderV1, 2.5, borderTone, [{
    u0: sb.padU0, u1: sb.padU1, v0: sb.padV0, v1: sb.padV1,
  }], LIFT_SEPAK_BORDER);
  // Crisp beveled concrete border edge skirts down to outer apron
  skirtEdge(sb.borderU0, sb.borderV0, sb.borderU1, sb.borderV0, LIFT_SEPAK_BORDER, 0x848279, LIFT_APRON - 0.004);
  skirtEdge(sb.borderU0, sb.borderV1, sb.borderU1, sb.borderV1, LIFT_SEPAK_BORDER, 0x848279, LIFT_APRON - 0.004);
  skirtEdge(sb.borderU0, sb.borderV0, sb.borderU0, sb.borderV1, LIFT_SEPAK_BORDER, 0x848279, LIFT_APRON - 0.004);
  skirtEdge(sb.borderU1, sb.borderV0, sb.borderU1, sb.borderV1, LIFT_SEPAK_BORDER, 0x848279, LIFT_APRON - 0.004);

  // Turquoise Sepak Takraw playing surface (16.4 m x 6.4 m inside the concrete border)
  paveTiledRegion(sb.padU0, sb.padV0, sb.padU1, sb.padV1, 2.5, (u, v) => {
    const wear = hashUV(Math.floor(u), Math.floor(v));
    return blendHex(0x259aa0, 0x38acb0, wear * 0.58);
  });

  // ISTAF regulation white Sepak Takraw markings (13.4 m x 6.1 m)
  const slw = 0.048;
  markBoxOutline(sb.u0, sb.v0, sb.u1, sb.v1, slw);
  markRect(sb.u0, sb.vc - slw * 0.5, sb.u1, sb.vc + slw * 0.5);
  // Four quarter-circle throw-in arcs (r = 0.90 m) at center-line / sideline corners
  markArc(sb.u0, sb.vc, 0.90, -PI * 0.5, 0, slw, 10);
  markArc(sb.u0, sb.vc, 0.90, 0, PI * 0.5, slw, 10);
  markArc(sb.u1, sb.vc, 0.90, PI * 0.5, PI, slw, 10);
  markArc(sb.u1, sb.vc, 0.90, PI, PI * 1.5, slw, 10);
  // Two service circles (r = 0.30 m), centered 2.45 m from each baseline
  markArc(sb.uc, sb.v0 + 2.45, 0.30, 0, 2 * PI, slw, 14);
  markArc(sb.uc, sb.v1 - 2.45, 0.30, 0, 2 * PI, slw, 14);

  // Portable tire-mounted net uprights sitting directly on the concrete border + Sepak net
  for (const pu of sb.postU) {
    const [px, pz] = toXZ(pu, sb.postV);
    const borderY = ground(px, pz) + LIFT_SEPAK_BORDER;
    // Portable rubber car tire base (outer r = 0.30 m, bevelled sidewalls, concrete-filled core)
    const tireR = 0.30, tireTopR = 0.25, tireH = 0.21, sides = 14;
    structures.tube(0x232628, [px, borderY - 0.005, pz], [px, borderY + 0.045, pz], tireTopR, tireR, sides, true, false);
    structures.tube(0x2b2f32, [px, borderY + 0.045, pz], [px, borderY + tireH - 0.045, pz], tireR, tireR, sides, false, false);
    structures.tube(0x232628, [px, borderY + tireH - 0.045, pz], [px, borderY + tireH, pz], tireR, tireTopR, sides, false, true);
    // Cast-concrete ballast core filling the inside of the tire
    structures.tube(0xa29f95, [px, borderY + 0.02, pz], [px, borderY + tireH - 0.015, pz], 0.175, 0.17, 12);
    // Galvanized steel upright pole anchored in tire core (1.58 m total height above court floor)
    const topY = ground(px, pz) + LIFT_APRON + 1.58;
    structures.tube(0xbec4bf, [px, borderY + tireH - 0.02, pz], [px, topY, pz], 0.032, 0.030, 8);
    // Net tie collars at top and bottom tape heights
    structures.tube(0x525857, [px, ground(px, pz) + LIFT_APRON + sb.netTop - 0.03, pz],
      [px, ground(px, pz) + LIFT_APRON + sb.netTop + 0.03, pz], 0.044, 0.044, 8);
    structures.tube(0x525857, [px, ground(px, pz) + LIFT_APRON + sb.netBottom - 0.025, pz],
      [px, ground(px, pz) + LIFT_APRON + sb.netBottom + 0.025, pz], 0.044, 0.044, 8);
  }
  // Sepak Takraw net spanning portable tire uprights (top 1.52 m, bottom 0.82 m)
  const spTopA = uvPt(sb.postU[0], sb.postV, LIFT_APRON + sb.netTop);
  const spTopB = uvPt(sb.postU[1], sb.postV, LIFT_APRON + sb.netTop);
  const spBotA = uvPt(sb.postU[0], sb.postV, LIFT_APRON + sb.netBottom);
  const spBotB = uvPt(sb.postU[1], sb.postV, LIFT_APRON + sb.netBottom);
  structures.tube(0xf2f3ec, spTopA, spTopB, 0.026, 0.026, 6);
  structures.tube(0xe4e6df, spBotA, spBotB, 0.018, 0.018, 6);
  const spSpan = sb.postU[1] - sb.postU[0];
  nets.quad(0x363d40, spTopA, spTopB, spBotB, spBotA, [[0, 0], [spSpan * 8, 0], [spSpan * 8, 6], [0, 6]]);

  // =========================================================================
  // 4. CONNECTED BLACK-GREEN CHAIN-LINK FENCES & LOW GREEN RAILS
  // =========================================================================
  const postColor = 0x22362c, railColor = 0x253c30, lowRailColor = 0x1e4332;
  const collarColor = 0x99978e;

  function buildFenceRun(u0, v0, u1, v1, height, isLowRail = false) {
    const len = Math.hypot(u1 - u0, v1 - v0);
    if (len < 0.3) return;
    const bayTarget = isLowRail ? 2.4 : 3.4;
    const bays = Math.max(1, Math.round(len / bayTarget));
    const postR = isLowRail ? 0.030 : 0.042;
    const railR = isLowRail ? 0.026 : 0.028;
    const pColor = isLowRail ? lowRailColor : postColor;
    const rColor = isLowRail ? lowRailColor : railColor;
    const meshBot = isLowRail ? 0.14 : 0.06;
    const meshTop = height - (isLowRail ? 0.06 : 0.05);
    const pitch = isLowRail ? 0.15 : 0.19;

    const posts = [];
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      const u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t;
      const [x, z] = toXZ(u, v);
      const y = ground(x, z);
      posts.push({ x, y, z, t });
      const endPost = i === 0 || i === bays;
      // Concrete post collar footing (embedded below ground)
      const fw = isLowRail ? 0.18 : (endPost ? 0.30 : 0.24);
      structures.boxAt(collarColor, x, y - 0.04, z, fw, 0.24, fw);
      // Vertical dark-green tubular post
      structures.tube(pColor, [x, y + 0.02, z], [x, y + height, z],
        endPost ? postR * 1.15 : postR, endPost ? postR * 1.15 : postR, 5, false, true);
    }

    // Connected rails & diamond chain-link mesh across each bay
    const railHeights = isLowRail
      ? [meshBot, height]
      : height >= 3.0
        ? [0.10, height * 0.52, height]
        : [0.10, height];
    for (let i = 0; i < bays; i++) {
      const a = posts[i], b = posts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      for (const rh of railHeights) {
        structures.tube(rColor, [a.x, a.y + rh, a.z], [b.x, b.y + rh, b.z], railR, railR, 4, false, false);
      }
      // Corner diagonal brace on tall fence terminal bays
      if (!isLowRail && (i === 0 || i === bays - 1) && segLen >= 1.6) {
        const endP = i === 0 ? a : b;
        const midP = i === 0 ? b : a;
        structures.tube(rColor, [endP.x, endP.y + height * 0.52, endP.z],
          [midP.x, midP.y + 0.12, midP.z], 0.022, 0.022, 4, false, false);
      }
      // Black-green diamond chain-link mesh sheet
      const uRep = segLen / pitch, vRep = (meshTop - meshBot) / pitch;
      const meshTint = isLowRail ? 0x2a5440 : 0x264436;
      chainLink.quad(
        meshTint,
        [a.x, a.y + meshTop, a.z],
        [b.x, b.y + meshTop, b.z],
        [b.x, b.y + meshBot, b.z],
        [a.x, a.y + meshBot, a.z],
        [[0, 0], [uRep, 0], [uRep, vRep], [0, vRep]],
      );
    }
  }

  for (const [u0, v0, u1, v1, h] of FENCE_RUNS) buildFenceRun(u0, v0, u1, v1, h, false);
  for (const [u0, v0, u1, v1, h] of LOW_RAIL_RUNS) buildFenceRun(u0, v0, u1, v1, h, true);

  // =========================================================================
  // 5. TALL DARK FLOODLAMP POSTS, PAIRED FLOOD LAMPS & SINGLE POWER CABLE
  // =========================================================================
  const poleTops = new Map();
  const POLE_HEIGHT = 8.4;
  const CABLE_ATTACH_H = 7.85;

  for (const pole of FLOOD_POLES) {
    const [px, pz] = toXZ(pole.u, pole.v);
    const y0 = ground(px, pz);
    // Chamfered concrete pedestal footing (embedded -0.25 m into ground, 0.48 m proud)
    structures.boxAt(0x9a988e, px, y0 + 0.10, pz, 0.58, 0.70, 0.58);
    structures.boxAt(0xaeaba0, px, y0 + 0.47, pz, 0.52, 0.06, 0.52);
    // Steel base flange
    structures.tube(0x28302d, [px, y0 + 0.50, pz], [px, y0 + 0.55, pz], 0.15, 0.14, 8);
    // Tall dark stepped steel pole (8.4 m tall)
    structures.tube(0x232a28, [px, y0 + 0.54, pz], [px, y0 + 4.4, pz], 0.095, 0.082, 8);
    structures.tube(0x202725, [px, y0 + 4.4, pz], [px, y0 + POLE_HEIGHT, pz], 0.080, 0.065, 8);

    // Court-facing aim basis in world XZ
    const axX = pole.aimU * FRAME.uAxis[0] + pole.aimV * FRAME.vAxis[0];
    const axZ = pole.aimU * FRAME.uAxis[1] + pole.aimV * FRAME.vAxis[1];
    const sideX = -axZ, sideZ = axX; // Perpendicular along fence line

    // Horizontal cross-arm T-bar (1.16 m wide) at top of pole
    const armY = y0 + POLE_HEIGHT - 0.08;
    const armA = [px - sideX * 0.58 + axX * 0.06, armY, pz - sideZ * 0.58 + axZ * 0.06];
    const armB = [px + sideX * 0.58 + axX * 0.06, armY, pz + sideZ * 0.58 + axZ * 0.06];
    structures.tube(0x202624, armA, armB, 0.036, 0.036, 6);
    // Diagonal brace under cross-arm
    structures.tube(0x272f2c, [px, armY - 0.42, pz], [px - sideX * 0.36, armY, pz - sideZ * 0.36], 0.022, 0.022, 5);
    structures.tube(0x272f2c, [px, armY - 0.42, pz], [px + sideX * 0.36, armY, pz + sideZ * 0.36], 0.022, 0.022, 5);

    // Paired rectangular flood lamps tilted ~28 deg downward toward the court
    const tilt = 0.49; // ~28 deg
    const ct = cos(tilt), st = sin(tilt);
    for (const s of [-0.36, 0.36]) {
      const lx = px + sideX * s + axX * 0.14;
      const lz = pz + sideZ * s + axZ * 0.14;
      const ly = armY + 0.18;
      // Yoke bracket
      structures.tube(0x2c3230, [px + sideX * s + axX * 0.06, armY, pz + sideZ * s + axZ * 0.06],
        [lx, ly - 0.08, lz], 0.020, 0.020, 5);
      // Local lamp box axes: right = side, up = tilted up, fwd = tilted down toward court
      const lp = (w, h, d) => [
        lx + sideX * w + axX * (d * ct + h * st),
        ly + h * ct - d * st,
        lz + sideZ * w + axZ * (d * ct + h * st),
      ];
      const hw = 0.21, hh = 0.14, hd = 0.07;
      const back = [lp(-hw, -hh, -hd), lp(hw, -hh, -hd), lp(hw, hh, -hd), lp(-hw, hh, -hd)];
      const front = [lp(-hw, -hh, hd), lp(hw, -hh, hd), lp(hw, hh, hd), lp(-hw, hh, hd)];
      structures.prism(0x242a2d, front, back);
      // Bright recessed rectangular reflector glass lens facing downward onto court
      const glass = [
        lp(-hw * 0.84, -hh * 0.78, hd + 0.008),
        lp(hw * 0.84, -hh * 0.78, hd + 0.008),
        lp(hw * 0.84, hh * 0.78, hd + 0.008),
        lp(-hw * 0.84, hh * 0.78, hd + 0.008),
      ];
      structures.quad(0xe2eae6, glass[0], glass[3], glass[2], glass[1]);
    }

    // Small side insulator pin for single power cable attachment
    const pin = [px - axX * 0.16, y0 + CABLE_ATTACH_H, pz - axZ * 0.16];
    structures.tube(0x3a403e, [px, y0 + CABLE_ATTACH_H, pz], pin, 0.018, 0.014, 5);
    poleTops.set(pole.id, pin);
  }

  // Single insulated overhead power cable linking consecutive floodlight poles along each fence run.
  for (const [idA, idB] of CABLE_SPANS) {
    const a = poleTops.get(idA), b = poleTops.get(idB);
    const segs = 8, sag = 0.34;
    let prev = a;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const cur = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t),
        a[2] + (b[2] - a[2]) * t,
      ];
      structures.tube(0x1b1f21, prev, cur, 0.015, 0.015, 5, false, false);
      prev = cur;
    }
  }

  // =========================================================================
  // 6. MATURE SHADE TREES BEYOND THE PERIMETER FENCE
  // =========================================================================
  function buildShadeTree(u, v, height, crownR, seed) {
    const [x, z] = toXZ(u, v);
    const y0 = ground(x, z);
    const trunkH = height * 0.44;
    const bark = blendHex(0x5b4a3c, 0x6f5b48, (seed % 7) / 6);
    // Flared root trunk embedded -0.25 m into terrain
    structures.tube(bark, [x, y0 - 0.25, z], [x, y0 + 0.7, z], 0.34, 0.24, 7);
    structures.tube(bark, [x, y0 + 0.7, z], [x, y0 + trunkH, z], 0.24, 0.17, 7);

    // 4 spreading primary branches into the broad shade canopy
    const forkY = y0 + trunkH;
    const crownBaseY = y0 + height * 0.56;
    const leafDark = 0x255935, leafMid = 0x35723e, leafSun = 0x4b8744;
    for (let i = 0; i < 4; i++) {
      const a = seed * 0.7 + (i * PI) / 2 + 0.22 * sin(seed + i * 3);
      const reach = crownR * 0.48;
      const tip = [x + cos(a) * reach, crownBaseY + height * 0.12, z + sin(a) * reach];
      structures.tube(bark, [x, forkY - 0.2, z], tip, 0.14, 0.075, 5);
      // Lobe crown cluster around each spreading limb
      const lr = crownR * (0.56 + 0.08 * sin(seed + i * 5));
      const lh = height * 0.30;
      const cY = tip[1] + lh * 0.25;
      structures.tube(leafDark, [tip[0], cY - lh * 0.48, tip[2]], [tip[0], cY - lh * 0.05, tip[2]], lr * 0.72, lr, 7);
      structures.tube(i % 2 ? leafMid : leafSun, [tip[0], cY - lh * 0.05, tip[2]], [tip[0], cY + lh * 0.52, tip[2]], lr, lr * 0.34, 7);
    }
    // Central upper shade dome
    const topY = y0 + height;
    const cr = crownR * 0.74;
    structures.tube(leafMid, [x, crownBaseY + height * 0.06, z], [x, topY - height * 0.16, z], cr, cr * 0.82, 8);
    structures.tube(leafSun, [x, topY - height * 0.16, z], [x, topY, z], cr * 0.82, cr * 0.20, 8);
  }

  for (const [u, v, h, r, s] of SHADE_TREES) buildShadeTree(u, v, h, r, s);

  // =========================================================================
  // Assemble static indexed group (5 batched draw calls, no animation)
  // =========================================================================
  const group = new THREE.Group();
  group.name = 'Upper campus sports courts';
  group.matrixAutoUpdate = false;
  group.updateMatrix();

  const pavingMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const markingsMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const structuresMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const chainLinkMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: diamondMeshTexture(),
    alphaTest: 0.40,
    side: THREE.DoubleSide,
  });
  const netsMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: sportNetTexture(),
    alphaTest: 0.35,
    side: THREE.DoubleSide,
  });

  group.add(
    paving.toMesh('Upper courts paving', pavingMat, { castShadow: false, receiveShadow: true }),
    markings.toMesh('Upper courts markings', markingsMat, { castShadow: false, receiveShadow: true }),
    structures.toMesh('Upper courts structures', structuresMat, { castShadow: true, receiveShadow: true }),
    chainLink.toMesh('Upper courts chain-link', chainLinkMat, { castShadow: false, receiveShadow: true }),
    nets.toMesh('Upper courts nets', netsMat, { castShadow: false, receiveShadow: true }),
  );

  scene.add(group);
  return { group };
}
