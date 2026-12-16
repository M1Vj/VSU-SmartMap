// Department of Animal Science (b-191786984) roadside gateway and verified short
// fence frontage. Static, indexed, batched Three.js scene builder — no DOM or
// browser globals; Root integrates via buildAnimalGate(scene, ground) in view.js.
//
// Site evidence & inferred placement (annotated):
// - Target building: VSU_BUILDINGS entry b-191786984 ("Department of Animal
//   Science", centroid 744.4, 227.5; live SmartMap facility pin x=733.3, z=220.2
//   inside the NW wing). This module models ONLY the roadside gateway and short
//   verified fence frontage serving b-191786984 — NOT the building/house behind
//   it and NO guessed complete compound perimeter.
// - Mapped frontage road corridor (west of compound): north-south avenue
//   r-898267586 ([685.7,131.4]->[687.1,235.1], width 7.0 m, east verge rim
//   x <= 690.92 m) continuing south as r-246700083 ([687.1,235.1]->[687.1,273.2],
//   width 5.2 m, east verge rim x = 690.02 m), met from the west by avenue
//   r-191787045 ([652.3,236.3]->[687.1,235.1]).
// - SmartMap navigable entry path: sm-596 ([688.1,237.4]->[710.6,237.0], clipped
//   in paths.js as sm-596-10, width 3.8 m) is the sole mapped entry running east
//   from the T-junction into the shaded front yard toward b-191786984's recessed
//   central west courtyard (x = 724.3..739.9, z = 225.3..237.2).
// - Inferred roadside gateway line: OSM does not map the fence polyline or exact
//   gatepost coordinates. The gateway origin is inferred on the sm-596 centerline
//   at x = 692.10, z = 237.33 (1.18 m east of the widest road verge rim 690.92 m,
//   1.50 m clear of r-898267586 pavement, 2.40 m clear of r-246700083 pavement)
//   perpendicular to sm-596, on flat roadside grade (12.00 m).
// - Tree & building clearances: clears all survey.js mapped trunks ([705.6,222.9],
//   [716.0,244.3], [725.5,235.8], [731.9,229.9], [729.9,220.8]) by >= 11 m, live
//   scenery.js trunks/shrubs ([697.4,232.1], [698.0,241.6], [692.8,253.6]) by
//   >= 2.0 m, and b-191786984 by >= 13.7 m (path end) / >= 32 m (gateway line).
// - Architectural estimates (field-unmeasured, matching observed public SmartMap
//   exterior & IMG-0262): modeled frontage 19.53 m (s in [-5.85, +13.68]);
//   broad main gate opening on left (4.30 m clear between 0.40 m square white
//   concrete posts with ball caps, top 2.66 m); paired 2.00 m dark vertical-bar
//   steel gate leaves with fine curved scrollwork near bottom, swung ~77 deg
//   open inward (estimated 13 deg inward of -d, reading partly open while
//   keeping drive clear and fitting sites.js leaf colliders); left white short
//   masonry return (3.50 m front + 2.10 m inward return) with dark painted
//   animal silhouettes; right frontage of slim dark vertical steel pickets over
//   low weathered white wall (0.80 m), solid weathered white wall section with
//   3 distinct green/gold round emblems (0.66 m dia), separate narrow vertical-
//   bar pedestrian gate on far right (s in [9.66, 10.59], shut on existing
//   solid fence collider), and low weathered right sign wall (1.24 m tall); two
//   palms inside the shaded yard flanking the path.

import * as THREE from 'three';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { smartMapEdges } from './smartmap-edges.js';

export const ANIMAL_SCIENCE_ID = 'b-191786984';
export const ANIMAL_GATE_PIN = Object.freeze({ x: 733.3, z: 220.2 });
export const ANIMAL_GATE_SIGHTLINE = Object.freeze([680.2, 235.6, 692.2, 240.8]);

const GATE_SETBACK_X = 692.10;
const PATH_WIDTH = 3.80;
const PATH_LIFT = 0.032;
const JOINT_LIFT = 0.029;
const KERB_LIFT = 0.039;
const SKIRT_DEPTH = -0.045;
const FOOTING_DEPTH = -0.20;

const { sin, cos, PI } = Math;

// Weathered tropical campus palette calibrated for MeshLambertMaterial.
const C = {
  // White concrete posts, walls and weathered stucco
  white: 0xedeae0,
  whiteShade: 0xe1ded3,
  whiteWarm: 0xe7e4da,
  whiteTop: 0xd7d4c8,
  ballTop: 0xf2efe6,
  ballShade: 0xd9d6cb,
  coping: 0xcfcac0,
  copingShade: 0xb9b5aa,
  plinth: 0xa6a399,
  plinthDark: 0x8e8d84,
  footing: 0x7e7d75,
  stain: 0xd2cfc4,
  moss: 0xb5b7aa,

  // Steel pickets, rails and slatted gate leaves
  steel: 0x1c2124,
  steelHi: 0x2c3439,
  steelDark: 0x14181b,

  // Dark painted silhouettes on left masonry return
  silhouette: 0x232926,
  silhouetteEdge: 0x353d38,
  stripe: 0x3e4541,

  // Green & gold round emblems + sign wall accents
  greenDeep: 0x154d2c,
  greenVsu: 0x1d6338,
  greenBright: 0x2a7a44,
  gold: 0xe6b832,
  goldDeep: 0xc79922,
  goldBright: 0xf3cf56,
  creamSeal: 0xf5ecd2,
  signPanel: 0xe9e5da,
  signBorder: 0x1d5b34,
  signText: 0x19472a,

  // Grey concrete entry path
  slabA: 0xb7b9b5,
  slabB: 0xb0b3ae,
  slabC: 0xbcbfba,
  joint: 0x7d817d,
  kerb: 0xa2a5a0,
  kerbSide: 0x848883,

  // Yard palms
  trunkA: 0x8d7b66,
  trunkB: 0x776754,
  trunkRoot: 0x625444,
  crownShaft: 0x4b7438,
  nut: 0x5c7c32,
  soil: 0x504233,
  frondDark: 0x2f6a37,
  frondMid: 0x43803a,
  frondLight: 0x599540,
};

// Compact 3x5 single-stroke uppercase glyphs for the weathered right sign wall.
const GLYPHS = {
  A: 'c028e 68', C: '20ce', D: '015bdce0', E: '20ce 68', F: '20c 67',
  I: '02 1d ce', L: '0ce', M: 'c042e', N: 'c0e2', O: '02ec0',
  P: 'c0286', S: '2068ec', T: '02 1d', U: '0ce2', V: '0d2',
  '.': 'dd',
};

// Derive the right-handed local gateway frame (s, y, d) from real mapped data.
// +s runs right (south) as seen from the street facing into Animal Science,
// +y rises vertically from local grade, and +d points outward (west) to the road.
function resolveSiteFrame() {
  const building = VSU_BUILDINGS.find(b => b.id === ANIMAL_SCIENCE_ID);
  if (!building) throw new Error(`Missing VSU_BUILDINGS entry ${ANIMAL_SCIENCE_ID}`);

  const roadNorth = VSU_ROADS.find(r => r.id === 'r-898267586');
  const roadSouth = VSU_ROADS.find(r => r.id === 'r-246700083');
  if (!roadNorth || !roadSouth) {
    throw new Error('Missing Animal Science frontage roads r-898267586 / r-246700083');
  }

  // Use immutable SmartMap routing edge sm-596 ([688.1,237.4]->[710.6,237.0])
  // rather than paths.js's clipped fragments so the entry apron always meets
  // the mapped road carriageway cleanly without gaps or overlap.
  const raw = smartMapEdges[596];
  if (!raw) throw new Error('Missing SmartMap entry spur sm-596');
  const p0 = [raw[1] / 10, raw[2] / 10];
  const p1 = [raw[3] / 10, raw[4] / 10];

  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const len = Math.hypot(dx, dz);
  const ix = dx / len;
  const iz = dz / len; // East inward along sm-596

  // Outward (+d) toward street = -inDir; Right (+s) from street = (-iz, +ix) = South.
  const outX = -ix;
  const outZ = -iz;
  const rx = -iz;
  const rz = ix;

  // Intersect sm-596 centerline at GATE_SETBACK_X (clears road verge rim 690.92 m).
  const t = (GATE_SETBACK_X - p0[0]) / dx;
  const ox = p0[0] + t * dx;
  const oz = p0[1] + t * dz;

  const toXZ = (s, d) => [ox + s * rx + d * outX, oz + s * rz + d * outZ];
  const toSD = (x, z) => [
    (x - ox) * rx + (z - oz) * rz,
    (x - ox) * outX + (z - oz) * outZ,
  ];

  // Find the furthest westward d along the 3.80 m entry corridor that stays
  // strictly outside all adjacent VSU_ROADS carriageways (r-898267586, r-191787045, r-246700083).
  const nearbyRoads = [roadNorth, roadSouth, VSU_ROADS.find(r => r.id === 'r-191787045')].filter(Boolean);
  const roadEdgeDist = (x, z) => {
    let best = Infinity;
    for (const r of nearbyRoads) {
      const hw = (r.width ?? 5.4) * 0.5;
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
        const rdx = bx - ax, rdz = bz - az, l2 = rdx * rdx + rdz * rdz || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * rdx + (z - az) * rdz) / l2));
        best = Math.min(best, Math.hypot(x - (ax + u * rdx), z - (az + u * rdz)) - hw);
      }
    }
    return best;
  };
  let dRoadStart = 0;
  for (let d = 0.05; d <= 3.0; d += 0.02) {
    let clear = true;
    for (const s of [-PATH_WIDTH * 0.5, 0, PATH_WIDTH * 0.5]) {
      const [wx, wz] = toXZ(s, d);
      if (roadEdgeDist(wx, wz) < 0.05) { clear = false; break; }
    }
    if (!clear) break;
    dRoadStart = d;
  }
  const [, dYardEnd] = toSD(p1[0], p1[1]);

  return {
    building,
    origin: [ox, oz],
    right: [rx, rz],
    out: [outX, outZ],
    dRoadStart,
    dYardEnd,
    toXZ,
    toSD,
  };
}

// Indexed vertex-colored mesh batch builder with strict right-handed winding.
function createBatch() {
  const positions = [];
  const colors = [];
  const indices = [];
  const tint = new THREE.Color();

  function face(color, ...pts) {
    if (pts.length < 3) return;
    const first = positions.length / 3;
    tint.set(color);
    for (const p of pts) {
      positions.push(p[0], p[1], p[2]);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (let i = 2; i < pts.length; i++) {
      indices.push(first, first + i - 1, first + i);
    }
  }

  function mesh(name, material, { castShadow = true, receiveShadow = true } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const m = new THREE.Mesh(geometry, material);
    m.name = name;
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    return m;
  }

  return { face, mesh, positions, indices };
}

// Geometry helpers bound to a right-handed frame transform P(s, y, d) -> [wx, wy, wz].
function createKit(batch, P) {
  function box(color, s0, s1, y0, y1, d0, d1, shade = {}) {
    if (s1 <= s0 || y1 <= y0 || d1 <= d0) return;
    const cF = shade.front ?? color;
    const cB = shade.back ?? shade.side ?? color;
    const cL = shade.left ?? shade.side ?? color;
    const cR = shade.right ?? shade.side ?? color;
    const cT = shade.top ?? color;
    const cBot = shade.bottom ?? cB;
    // Front (+d)
    batch.face(cF, P(s0, y0, d1), P(s1, y0, d1), P(s1, y1, d1), P(s0, y1, d1));
    // Back (-d)
    batch.face(cB, P(s1, y0, d0), P(s0, y0, d0), P(s0, y1, d0), P(s1, y1, d0));
    // Right (+s)
    batch.face(cR, P(s1, y0, d1), P(s1, y0, d0), P(s1, y1, d0), P(s1, y1, d1));
    // Left (-s)
    batch.face(cL, P(s0, y0, d0), P(s0, y0, d1), P(s0, y1, d1), P(s0, y1, d0));
    // Top (+y)
    if (!shade.noTop) {
      batch.face(cT, P(s0, y1, d1), P(s1, y1, d1), P(s1, y1, d0), P(s0, y1, d0));
    }
    // Bottom (-y)
    if (!shade.noBottom) {
      batch.face(cBot, P(s0, y0, d0), P(s1, y0, d0), P(s1, y0, d1), P(s0, y0, d1));
    }
  }

  function cbox(color, s, y, d, w, h, dep, shade) {
    box(color, s - w / 2, s + w / 2, y - h / 2, y + h / 2, d - dep / 2, d + dep / 2, shade);
  }

  // Oriented rectangular strut between two local 3D points (outward-wound prism).
  function beam(color, a, b, thickness, depth = thickness) {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    if (dir.lengthSq() < 1e-10) return;
    dir.normalize();
    const ref = Math.abs(dir.y) > 0.92 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u).normalize();
    const ring = p => [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
    ].map(([i, j]) => P(
      p.x + u.x * i * thickness * 0.5 + v.x * j * depth * 0.5,
      p.y + u.y * i * thickness * 0.5 + v.y * j * depth * 0.5,
      p.z + u.z * i * thickness * 0.5 + v.z * j * depth * 0.5,
    ));
    const r0 = ring(va);
    const r1 = ring(vb);
    // Caps (r0 faces -dir, r1 faces +dir)
    batch.face(color, r0[0], r0[3], r0[2], r0[1]);
    batch.face(color, r1[0], r1[1], r1[2], r1[3]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      batch.face(color, r0[i], r0[j], r1[j], r1[i]);
    }
  }

  // Tapered vertical octagonal/N-gon cylinder along Y (outward normals).
  function taperedCyl(color, s, d, y0, y1, r0, r1, sides = 10, capTop = false) {
    const pt = (y, r, i) => {
      const a = (i * 2 * PI) / sides;
      return P(s + r * sin(a), y, d + r * cos(a));
    };
    for (let i = 0; i < sides; i++) {
      const a0 = pt(y0, r0, i);
      const a1 = pt(y0, r0, i + 1);
      if (r1 > 1e-4) {
        batch.face(color, a0, a1, pt(y1, r1, i + 1), pt(y1, r1, i));
      } else {
        batch.face(color, a0, a1, P(s, y1, d));
      }
    }
    if (capTop && r1 > 1e-4) {
      const topPts = [];
      for (let i = 0; i < sides; i++) topPts.push(pt(y1, r1, i));
      batch.face(color, ...topPts);
    }
  }

  // Outward-wound UV sphere for concrete post ball caps.
  function sphere(colorTop, colorShade, sc, yc, dc, r, lon = 12, lat = 8) {
    const pt = (phi, th) => P(
      sc + r * sin(phi) * sin(th),
      yc + r * cos(phi),
      dc + r * sin(phi) * cos(th),
    );
    for (let j = 0; j < lat; j++) {
      const phi0 = (j * PI) / lat;
      const phi1 = ((j + 1) * PI) / lat;
      const col = j < lat * 0.55 ? colorTop : colorShade;
      for (let i = 0; i < lon; i++) {
        const th0 = (i * 2 * PI) / lon;
        const th1 = ((i + 1) * 2 * PI) / lon;
        if (j === 0) {
          batch.face(col, pt(0, 0), pt(phi1, th0), pt(phi1, th1));
        } else if (j === lat - 1) {
          batch.face(col, pt(phi0, th0), pt(PI, 0), pt(phi0, th1));
        } else {
          batch.face(col, pt(phi0, th0), pt(phi1, th0), pt(phi1, th1), pt(phi0, th1));
        }
      }
    }
  }

  // Extruded circular disc facing +d (street) for emblems.
  function discFront(colorFace, colorEdge, sc, yc, dBack, dFront, r, segs = 16) {
    const center = P(sc, yc, dFront);
    const frontPts = [];
    const backPts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i * 2 * PI) / segs;
      const cs = sc + r * cos(a);
      const cy = yc + r * sin(a);
      frontPts.push(P(cs, cy, dFront));
      backPts.push(P(cs, cy, dBack));
    }
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      batch.face(colorFace, center, frontPts[i], frontPts[j]);
      if (dFront - dBack > 1e-4) {
        batch.face(colorEdge, backPts[i], backPts[j], frontPts[j], frontPts[i]);
      }
    }
  }

  // Extruded 2D polygon relief facing +d (used for animal silhouettes & seal icons).
  function reliefPoly(colorFace, colorEdge, contour2D, dBack, dFront) {
    const vecs = contour2D.map(([u, v]) => new THREE.Vector2(u, v));
    // Ensure CCW winding in (s, y) so triangulated faces point toward +d.
    if (THREE.ShapeUtils.isClockWise(vecs)) vecs.reverse();
    const tris = THREE.ShapeUtils.triangulateShape(vecs, []);
    for (const [ia, ib, ic] of tris) {
      const a = vecs[ia], b = vecs[ib], c = vecs[ic];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (Math.abs(cross) < 1e-7) continue;
      if (cross > 0) {
        batch.face(colorFace, P(a.x, a.y, dFront), P(b.x, b.y, dFront), P(c.x, c.y, dFront));
      } else {
        batch.face(colorFace, P(a.x, a.y, dFront), P(c.x, c.y, dFront), P(b.x, b.y, dFront));
      }
    }
    if (dFront - dBack > 1e-4) {
      for (let i = 0; i < vecs.length; i++) {
        const a = vecs[i];
        const b = vecs[(i + 1) % vecs.length];
        if (a.distanceToSquared(b) < 1e-8) continue;
        batch.face(
          colorEdge,
          P(a.x, a.y, dBack),
          P(b.x, b.y, dBack),
          P(b.x, b.y, dFront),
          P(a.x, a.y, dFront),
        );
      }
    }
  }

  // Pyramidal finial tip for slim vertical steel pickets.
  function pyramid(color, sc, dc, yBase, yTip, halfW) {
    const apex = P(sc, yTip, dc);
    const c0 = P(sc - halfW, yBase, dc + halfW);
    const c1 = P(sc + halfW, yBase, dc + halfW);
    const c2 = P(sc + halfW, yBase, dc - halfW);
    const c3 = P(sc - halfW, yBase, dc - halfW);
    batch.face(color, c0, c1, apex);
    batch.face(color, c1, c2, apex);
    batch.face(color, c2, c3, apex);
    batch.face(color, c3, c0, apex);
  }

  return { box, cbox, beam, taperedCyl, sphere, discFront, reliefPoly, pyramid };
}

// White square concrete post with stepped base plinth, cornice cap, and ball cap.
function buildPost(kit, grade, s, d, {
  shaftW = 0.32,
  shaftH = 1.92,
  plinthH = 0.24,
  ballR = 0.135,
} = {}) {
  const y0 = grade(s, d);
  const footW = shaftW + 0.10;
  const plinthW = shaftW + 0.06;
  const capW = shaftW + 0.09;
  const neckW = ballR * 1.42;

  // Embedded footing + damp-darkened plinth base
  kit.cbox(C.footing, s, y0 + FOOTING_DEPTH * 0.5, d, footW, -FOOTING_DEPTH, footW, { noTop: true });
  kit.cbox(C.plinthDark, s, y0 + plinthH * 0.28, d, plinthW + 0.015, plinthH * 0.56, plinthW + 0.015);
  kit.cbox(C.plinth, s, y0 + plinthH * 0.78, d, plinthW, plinthH * 0.44, plinthW, { top: C.coping });

  // Main weathered white square shaft + subtle upper neck reveal groove
  const shaftBot = y0 + plinthH;
  const grooveY = y0 + shaftH - 0.14;
  kit.box(
    C.white,
    s - shaftW / 2, s + shaftW / 2,
    shaftBot, grooveY,
    d - shaftW / 2, d + shaftW / 2,
    { side: C.whiteShade, back: C.whiteShade },
  );
  kit.box(
    C.stain,
    s - (shaftW - 0.025) / 2, s + (shaftW - 0.025) / 2,
    grooveY, grooveY + 0.036,
    d - (shaftW - 0.025) / 2, d + (shaftW - 0.025) / 2,
  );
  kit.box(
    C.white,
    s - shaftW / 2, s + shaftW / 2,
    grooveY + 0.036, y0 + shaftH,
    d - shaftW / 2, d + shaftW / 2,
    { side: C.whiteShade, back: C.whiteShade },
  );

  // Molded cornice cap + neck pedestal + concrete ball finial
  const filletH = 0.045;
  const capH = 0.085;
  const neckH = 0.070;
  const yFillet = y0 + shaftH;
  const yCap = yFillet + filletH;
  const yNeck = yCap + capH;
  const yBall = yNeck + neckH + ballR * 0.86;

  kit.box(
    C.whiteShade,
    s - (shaftW + 0.045) / 2, s + (shaftW + 0.045) / 2,
    yFillet, yCap,
    d - (shaftW + 0.045) / 2, d + (shaftW + 0.045) / 2,
  );
  kit.box(
    C.coping,
    s - capW / 2, s + capW / 2,
    yCap, yNeck,
    d - capW / 2, d + capW / 2,
    { top: C.whiteTop, side: C.copingShade },
  );
  kit.box(
    C.whiteShade,
    s - neckW / 2, s + neckW / 2,
    yNeck, yNeck + neckH,
    d - neckW / 2, d + neckW / 2,
    { top: C.whiteTop },
  );
  kit.sphere(C.ballTop, C.ballShade, s, yBall, d, ballR, 12, 8);
}

// Solid weathered white masonry wall segment with damp plinth, stains and coping.
function buildMasonryWall(kit, grade, s0, s1, d0, d1, wallH, {
  plinthH = 0.22,
  copingH = 0.09,
  midBandY = null,
  fullStreaks = true,
} = {}) {
  const sm = (s0 + s1) * 0.5;
  const dm = (d0 + d1) * 0.5;
  const yBase = Math.min(grade(s0, dm), grade(s1, dm), grade(sm, dm));
  const yTop = Math.max(grade(s0, dm), grade(s1, dm), grade(sm, dm));
  const alongS = (s1 - s0) >= (d1 - d0);
  const padS = alongS ? 0 : 0.025;
  const padD = alongS ? 0.025 : 0;
  const capPadS = alongS ? 0.01 : 0.036;
  const capPadD = alongS ? 0.036 : 0.01;

  // Footing & weathered splash plinth
  kit.box(C.footing, s0 - padS, s1 + padS, yBase + FOOTING_DEPTH, yBase, d0 - padD, d1 + padD, { noTop: true });
  kit.box(C.plinthDark, s0 - padS, s1 + padS, yBase, yTop + plinthH * 0.52, d0 - padD, d1 + padD);
  kit.box(C.plinth, s0 - padS * 0.7, s1 + padS * 0.7, yTop + plinthH * 0.52, yTop + plinthH, d0 - padD * 0.7, d1 + padD * 0.7, { top: C.coping });

  // Lower weathered moss/damp wash band
  const stainH = Math.min(0.14, (wallH - plinthH - copingH) * 0.28);
  kit.box(
    C.stain,
    s0, s1,
    yTop + plinthH, yTop + plinthH + stainH,
    d0, d1,
    { side: C.moss, back: C.stain },
  );

  // Main weathered white stucco body
  const bodyTop = yTop + wallH - copingH;
  kit.box(
    C.whiteWarm,
    s0, s1,
    yTop + plinthH + stainH, bodyTop,
    d0, d1,
    { side: C.whiteShade, back: C.whiteShade },
  );

  // Subtle vertical weathered concrete streaks on street-facing face (+d).
  // Keep them shallow (+2 mm) and tucked near the coping on artwork walls so
  // they never cross over the painted animal silhouettes or round emblems.
  if (alongS) {
    const span = s1 - s0;
    const streaks = Math.max(2, Math.floor(span / 0.82));
    for (let i = 0; i < streaks; i++) {
      const sx = s0 + (i + 0.45) * (span / streaks);
      const sw = 0.08 + (i % 2) * 0.04;
      const maxH = fullStreaks
        ? (bodyTop - (yTop + plinthH)) * (0.34 + (i % 3) * 0.16)
        : 0.14 + (i % 2) * 0.06;
      kit.box(C.stain, sx - sw * 0.5, sx + sw * 0.5, bodyTop - maxH, bodyTop - 0.008, d1, d1 + 0.0025);
    }
  }

  // Optional horizontal coping-echo band (links solid emblem wall to adjacent low walls)
  if (midBandY !== null) {
    kit.box(
      C.coping,
      s0, s1,
      yTop + midBandY - 0.035, yTop + midBandY + 0.035,
      d0 - 0.018, d1 + 0.018,
      { top: C.whiteTop, side: C.copingShade },
    );
  }

  // Projecting weathered concrete coping cap
  kit.box(
    C.coping,
    s0 - capPadS, s1 + capPadS,
    bodyTop, yTop + wallH,
    d0 - capPadD, d1 + capPadD,
    { top: C.whiteTop, side: C.copingShade, bottom: C.plinth },
  );
}

// Low weathered white wall beneath slim dark vertical steel pickets.
function buildPicketBay(kit, grade, s0, s1) {
  const wallH = 0.80;
  buildMasonryWall(kit, grade, s0, s1, -0.10, 0.10, wallH, { plinthH: 0.19, copingH: 0.08 });

  const yBase = grade((s0 + s1) * 0.5, 0);
  const railLo = yBase + 0.90;
  const railHi = yBase + 1.80;
  const barTop = yBase + 1.91;
  const tipTop = yBase + 1.985;

  // Slim dark steel horizontal top and bottom rails spanning post to post
  for (const ry of [railLo, railHi]) {
    kit.box(C.steel, s0 - 0.02, s1 + 0.02, ry - 0.015, ry + 0.015, -0.015, 0.015, { top: C.steelHi });
  }

  // Evenly spaced slim dark vertical steel pickets with crisp pointed finials
  const span = s1 - s0;
  const count = Math.max(8, Math.round(span / 0.155));
  const pitch = span / (count + 1);
  for (let i = 1; i <= count; i++) {
    const sx = s0 + i * pitch;
    kit.box(C.steel, sx - 0.009, sx + 0.009, yBase + wallH - 0.01, barTop, -0.009, 0.009, { front: C.steelHi });
    kit.pyramid(C.steelHi, sx, 0, barTop, tipTop, 0.0115);
  }
}

// Paired dark vertical-bar steel gate leaves with fine curved detail near the
// bottom (IMG-0262), swung partly open inward into the yard (~77 deg open,
// estimated 13 deg inward of -d) so both leaves read clearly from walking and
// street views while preserving drive clearance and sites.js collider fit.
function buildOpenGateLeaf(kit, solidFace, P, grade, side) {
  // Hinge sits on the inward-back face of each unmoved main gatepost (s = ±2.35,
  // shaftW = 0.40 -> back face d = -0.20), clear of the 3.80 m entry path.
  const sHinge = side * 2.24;
  const dHinge = -0.20;
  const leafW = 2.00;
  const y0 = grade(sHinge, dHinge);
  const yBot = y0 + 0.14;
  const yLow = y0 + 0.46;
  const yMid = y0 + 1.115;
  const yTop = y0 + 1.98;

  // Swung ~77 deg open inward into yard (-d) and slightly toward centerline
  // (-side * sin(13 deg)) so tips land at s = ±1.79 m (strictly clear of the
  // walkable s in [-1.68, +1.68] lane and within sites.js collider tolerance).
  const inwardRad = (13 * PI) / 180;
  const dirS = -side * sin(inwardRad);
  const dirD = -cos(inwardRad);
  const normS = -dirD * side;
  const normD = dirS * side;

  const pt = (u, y, n = 0) => [
    sHinge + dirS * u + normS * n,
    y,
    dHinge + dirD * u + normD * n,
  ];

  // Exact oriented outward-wound box aligned to the partly-open leaf plane.
  // Because dir x (+y) = side * norm (det = +1 for side=+1, -1 for side=-1),
  // swap u-order when side < 0 so every face normal stays strictly outward.
  function leafBox(color, u0, u1, lo, hi, thick, shade = {}) {
    const ht = thick * 0.5;
    const ua = side > 0 ? u0 : u1;
    const ub = side > 0 ? u1 : u0;
    const p = (u, y, n) => P(...pt(u, y, n));
    const cF = shade.front ?? color;
    const cB = shade.back ?? color;
    const cT = shade.top ?? color;
    // +norm face
    solidFace(cF, p(ua, lo, ht), p(ub, lo, ht), p(ub, hi, ht), p(ua, hi, ht));
    // -norm face
    solidFace(cB, p(ub, lo, -ht), p(ua, lo, -ht), p(ua, hi, -ht), p(ub, hi, -ht));
    // End stiles (ub and ua)
    solidFace(cB, p(ub, lo, ht), p(ub, lo, -ht), p(ub, hi, -ht), p(ub, hi, ht));
    solidFace(cB, p(ua, lo, -ht), p(ua, lo, ht), p(ua, hi, ht), p(ua, hi, -ht));
    // Top and bottom
    solidFace(cT, p(ua, hi, ht), p(ub, hi, ht), p(ub, hi, -ht), p(ua, hi, -ht));
    solidFace(cB, p(ua, lo, -ht), p(ub, lo, -ht), p(ub, lo, ht), p(ua, lo, ht));
  }

  // Heavy cylindrical hinge barrels + straps anchored into the concrete gatepost
  for (const hy of [y0 + 0.42, y0 + 1.72]) {
    kit.taperedCyl(C.steelHi, sHinge, dHinge, hy - 0.065, hy + 0.065, 0.026, 0.026, 8, true);
    kit.beam(C.steelDark, [side * 2.26, hy, -0.14], [sHinge, hy, dHinge], 0.045, 0.045);
  }

  // Perimeter tubular steel frame + horizontal mid rail + lower frieze rail
  leafBox(C.steel, 0.01, 0.068, yBot, yTop, 0.052, { top: C.steelHi });
  leafBox(C.steel, leafW - 0.058, leafW, yBot, yTop, 0.052, { top: C.steelHi });
  leafBox(C.steelHi, 0.01, leafW, yBot, yBot + 0.054, 0.052);
  leafBox(C.steelDark, 0.01, leafW, yLow - 0.020, yLow + 0.020, 0.042);
  leafBox(C.steelHi, 0.01, leafW, yMid - 0.028, yMid + 0.028, 0.050);
  leafBox(C.steelHi, 0.01, leafW, yTop - 0.054, yTop, 0.052);

  // Dark vertical steel bars spanning bottom rail to top rail (~0.134 m pitch)
  const barU0 = 0.068;
  const barU1 = leafW - 0.058;
  const barCount = 13;
  const barPitch = (barU1 - barU0) / (barCount + 1);
  for (let i = 1; i <= barCount; i++) {
    const bu = barU0 + i * barPitch;
    const col = i % 2 ? C.steel : C.steelHi;
    leafBox(col, bu - 0.011, bu + 0.011, yBot + 0.048, yTop - 0.048, 0.022);
  }

  // Fine curved wrought-iron scroll detail near bottom (estimated band yBot..yLow)
  const bandLo = yBot + 0.062;
  const bandHi = yLow - 0.026;
  const bandH = bandHi - bandLo;
  const scrollBays = 7;
  const bayW = (barU1 - barU0) / scrollBays;
  for (let b = 0; b < scrollBays; b++) {
    const uStart = barU0 + b * bayW + 0.012;
    const uEnd = barU0 + (b + 1) * bayW - 0.012;
    const uMid = (uStart + uEnd) * 0.5;
    const uHalf = (uEnd - uStart) * 0.5;
    // Upper fine arch curve (4 faceted chords)
    const archPts = [];
    for (let k = 0; k <= 4; k++) {
      const a = (k / 4) * PI;
      archPts.push(pt(uMid - uHalf * cos(a), bandLo + bandH * (0.12 + 0.84 * sin(a)), 0));
    }
    for (let k = 0; k < 4; k++) {
      kit.beam(C.steelHi, archPts[k], archPts[k + 1], 0.014, 0.014);
    }
    // Counter-curved lower C-scroll wave nested beneath the arch
    const wavePts = [];
    for (let k = 0; k <= 4; k++) {
      const a = (k / 4) * PI;
      wavePts.push(pt(uMid - uHalf * 0.92 * cos(a), bandLo + bandH * (0.58 - 0.50 * sin(a)), 0));
    }
    for (let k = 0; k < 4; k++) {
      kit.beam(C.steel, wavePts[k], wavePts[k + 1], 0.013, 0.013);
    }
  }

  // Meeting-stile latch plate and vertical cane drop-bolt
  leafBox(C.steelHi, leafW - 0.09, leafW + 0.015, yMid + 0.03, yMid + 0.19, 0.028);
  kit.beam(C.steelDark, pt(leafW - 0.04, y0 + 0.04, 0.030), pt(leafW - 0.04, yBot + 0.42, 0.030), 0.018, 0.018);
}

// Dark painted animal silhouettes on the street face of the left white masonry return.
function buildAnimalSilhouettes(kit, grade) {
  const y0 = grade(-4.12, 0);
  const dBack = 0.110;
  const dFront = 0.117;
  const lift = (pts, cx, cy, sx, sy) => pts.map(([u, v]) => [cx + u * sx, cy + v * sy]);

  // Subtle dark painted horizontal groundline bar beneath the silhouettes
  kit.box(C.stripe, -5.50, -2.72, y0 + 0.48, y0 + 0.505, dBack, dFront - 0.002);

  // 1. Standing carabao / cattle silhouette (left, s = -4.92)
  const cowBase = [
    [-0.46, 0.00], [-0.41, 0.00], [-0.39, 0.25], [-0.28, 0.26], [-0.26, 0.00],
    [-0.21, 0.00], [-0.19, 0.24], [0.16, 0.24], [0.18, 0.00], [0.23, 0.00],
    [0.25, 0.23], [0.33, 0.24], [0.35, 0.00], [0.40, 0.00], [0.41, 0.30],
    [0.47, 0.22], [0.49, 0.24], [0.44, 0.40], [0.43, 0.56], [0.22, 0.59],
    [0.02, 0.59], [-0.16, 0.65], [-0.30, 0.63], [-0.39, 0.68], [-0.44, 0.77],
    [-0.40, 0.78], [-0.35, 0.70], [-0.32, 0.70], [-0.29, 0.79], [-0.25, 0.77],
    [-0.28, 0.66], [-0.46, 0.59], [-0.54, 0.52], [-0.54, 0.44], [-0.46, 0.42],
    [-0.38, 0.44], [-0.45, 0.28],
  ];
  kit.reliefPoly(C.silhouette, C.silhouetteEdge, lift(cowBase, -4.86, y0 + 0.51, 1.04, 0.94), dBack, dFront);

  // 2. Standing pig / swine silhouette (center, s = -3.82)
  const pigBase = [
    [-0.34, 0.00], [-0.28, 0.00], [-0.26, 0.14], [-0.17, 0.14], [-0.15, 0.00],
    [-0.09, 0.00], [-0.07, 0.14], [0.14, 0.14], [0.16, 0.00], [0.22, 0.00],
    [0.24, 0.14], [0.30, 0.14], [0.32, 0.00], [0.37, 0.00], [0.39, 0.22],
    [0.44, 0.31], [0.49, 0.35], [0.47, 0.39], [0.42, 0.36], [0.38, 0.43],
    [0.22, 0.50], [-0.02, 0.51], [-0.21, 0.46], [-0.26, 0.54], [-0.31, 0.52],
    [-0.31, 0.44], [-0.42, 0.38], [-0.49, 0.35], [-0.49, 0.26], [-0.41, 0.24],
    [-0.34, 0.20],
  ];
  kit.reliefPoly(C.silhouette, C.silhouetteEdge, lift(pigBase, -3.82, y0 + 0.51, 0.84, 0.86), dBack, dFront);

  // 3. Standing rooster / poultry silhouette (right, s = -2.99)
  const roosterBase = [
    [-0.16, 0.00], [-0.02, 0.00], [-0.04, 0.04], [-0.04, 0.20], [0.04, 0.20],
    [0.04, 0.04], [0.02, 0.00], [0.16, 0.00], [0.12, 0.05], [0.11, 0.21],
    [0.21, 0.30], [0.32, 0.42], [0.40, 0.57], [0.35, 0.62], [0.25, 0.54],
    [0.29, 0.64], [0.21, 0.65], [0.12, 0.49], [0.00, 0.45], [-0.11, 0.53],
    [-0.13, 0.65], [-0.17, 0.70], [-0.21, 0.67], [-0.24, 0.69], [-0.25, 0.63],
    [-0.35, 0.59], [-0.26, 0.55], [-0.28, 0.49], [-0.23, 0.48], [-0.25, 0.36],
    [-0.18, 0.24], [-0.11, 0.21], [-0.12, 0.05],
  ];
  kit.reliefPoly(C.silhouette, C.silhouetteEdge, lift(roosterBase, -2.99, y0 + 0.51, 0.76, 0.84), dBack, dFront);
}

// 3 distinct green/gold round emblems mounted on the solid weathered white wall.
function buildThreeEmblems(kit, grade) {
  const y0 = grade(6.65, 0);
  const yc = y0 + 1.27;
  const dWall = 0.110;
  const rOuter = 0.33;

  // Emblem 1 (s = +5.75): VSU University Seal — gold rim, deep green band, cream core, green shield + gold sun rays
  {
    const sc = 5.75;
    kit.discFront(C.goldDeep, C.goldDeep, sc, yc, dWall, dWall + 0.014, rOuter, 18);
    kit.discFront(C.greenDeep, C.greenDeep, sc, yc, dWall + 0.014, dWall + 0.022, rOuter * 0.90, 18);
    kit.discFront(C.goldBright, C.gold, sc, yc, dWall + 0.022, dWall + 0.027, rOuter * 0.64, 16);
    kit.discFront(C.creamSeal, C.gold, sc, yc, dWall + 0.027, dWall + 0.031, rOuter * 0.56, 16);
    // Green heraldic shield + gold flame crest inside
    const shield = [
      [sc - 0.095, yc + 0.085], [sc + 0.095, yc + 0.085],
      [sc + 0.095, yc - 0.025], [sc, yc - 0.13], [sc - 0.095, yc - 0.025],
    ];
    kit.reliefPoly(C.greenVsu, C.greenDeep, shield, dWall + 0.031, dWall + 0.037);
    const torch = [
      [sc - 0.024, yc - 0.085], [sc + 0.024, yc - 0.085], [sc + 0.028, yc + 0.02],
      [sc + 0.06, yc + 0.055], [sc, yc + 0.11], [sc - 0.06, yc + 0.055], [sc - 0.028, yc + 0.02],
    ];
    kit.reliefPoly(C.goldBright, C.goldDeep, torch, dWall + 0.037, dWall + 0.043);
  }

  // Emblem 2 (s = +6.65): Faculty of Agriculture & Food Science — deep green outer rim, wide gold band, botanical green core + gold grain diamond
  {
    const sc = 6.65;
    kit.discFront(C.greenDeep, C.greenDeep, sc, yc, dWall, dWall + 0.014, rOuter, 18);
    kit.discFront(C.gold, C.goldDeep, sc, yc, dWall + 0.014, dWall + 0.023, rOuter * 0.91, 18);
    kit.discFront(C.greenBright, C.greenDeep, sc, yc, dWall + 0.023, dWall + 0.030, rOuter * 0.70, 16);
    // Gold rotated diamond crest + central green leaf & gold sun
    const diamond = [
      [sc, yc + 0.17], [sc + 0.16, yc], [sc, yc - 0.17], [sc - 0.16, yc],
    ];
    kit.reliefPoly(C.goldBright, C.goldDeep, diamond, dWall + 0.030, dWall + 0.036);
    const innerLeaf = [
      [sc, yc + 0.115], [sc + 0.07, yc + 0.015], [sc + 0.045, yc - 0.095],
      [sc, yc - 0.125], [sc - 0.045, yc - 0.095], [sc - 0.07, yc + 0.015],
    ];
    kit.reliefPoly(C.greenDeep, C.greenVsu, innerLeaf, dWall + 0.036, dWall + 0.041);
    kit.discFront(C.goldBright, C.gold, sc, yc + 0.01, dWall + 0.041, dWall + 0.046, 0.042, 10);
  }

  // Emblem 3 (s = +7.55): Department of Animal Science — gold outer ring, green legend band, deep pine core + gold horned livestock medallion
  {
    const sc = 7.55;
    kit.discFront(C.gold, C.goldDeep, sc, yc, dWall, dWall + 0.014, rOuter, 18);
    kit.discFront(C.greenVsu, C.greenDeep, sc, yc, dWall + 0.014, dWall + 0.022, rOuter * 0.89, 18);
    kit.discFront(C.goldBright, C.goldDeep, sc, yc, dWall + 0.022, dWall + 0.028, rOuter * 0.67, 16);
    kit.discFront(C.greenDeep, C.greenDeep, sc, yc, dWall + 0.028, dWall + 0.033, rOuter * 0.59, 16);
    // Gold stylized horned bull/carabao head crest
    const bullCrest = [
      [sc, yc - 0.13], [sc + 0.06, yc - 0.09], [sc + 0.085, yc + 0.02],
      [sc + 0.155, yc + 0.06], [sc + 0.175, yc + 0.135], [sc + 0.135, yc + 0.125],
      [sc + 0.105, yc + 0.065], [sc + 0.05, yc + 0.065], [sc, yc + 0.08],
      [sc - 0.05, yc + 0.065], [sc - 0.105, yc + 0.065], [sc - 0.135, yc + 0.125],
      [sc - 0.175, yc + 0.135], [sc - 0.155, yc + 0.06], [sc - 0.085, yc + 0.02],
      [sc - 0.06, yc - 0.09],
    ];
    kit.reliefPoly(C.goldBright, C.goldDeep, bullCrest, dWall + 0.033, dWall + 0.042);
  }
}

// Single-stroke geometric lettering on the low weathered right sign wall.
function drawSignLine(kit, text, sc, yc, dFace, size, color) {
  const step = 3.35;
  const pt = (hex, idx) => {
    const p = parseInt(hex, 16);
    return [
      sc + (step * (idx - (text.length - 1) / 2) + (p % 3) - 1) * size,
      yc + (2 - Math.floor(p / 3)) * size,
      dFace,
    ];
  };
  for (let i = 0; i < text.length; i++) {
    const glyph = GLYPHS[text[i]];
    if (!glyph) continue;
    for (const stroke of glyph.split(' ')) {
      if (stroke.length === 2 && stroke[0] === stroke[1]) {
        const [sx, sy, sd] = pt(stroke[0], i);
        kit.cbox(color, sx, sy, sd, size * 0.65, size * 0.65, size * 0.45);
        continue;
      }
      for (let j = 1; j < stroke.length; j++) {
        kit.beam(color, pt(stroke[j - 1], i), pt(stroke[j], i), size * 0.44, size * 0.38);
      }
    }
  }
}

// Low weathered sign wall extending cleanly at the right (south) end of the frontage.
function buildRightSignWall(kit, grade) {
  const s0 = 10.91;
  const s1 = 13.38;
  const y0 = grade((s0 + s1) * 0.5, 0.04);

  // Low weathered concrete monument body stepped slightly forward (+0.04 m)
  buildMasonryWall(kit, grade, s0, s1, -0.09, 0.17, 1.24, { plinthH: 0.22, copingH: 0.10 });

  // Low stepped concrete terminal end pier cleanly ending the verified short frontage
  const sp = 13.51;
  kit.cbox(C.footing, sp, y0 + FOOTING_DEPTH * 0.5, 0.04, 0.40, -FOOTING_DEPTH, 0.40, { noTop: true });
  kit.cbox(C.plinthDark, sp, y0 + 0.11, 0.04, 0.36, 0.22, 0.36);
  kit.box(C.whiteWarm, sp - 0.16, sp + 0.16, y0 + 0.22, y0 + 1.26, -0.12, 0.20, { side: C.whiteShade });
  kit.box(C.coping, sp - 0.20, sp + 0.20, y0 + 1.26, y0 + 1.35, -0.16, 0.24, { top: C.whiteTop, side: C.copingShade });

  // Framed recessed institutional sign tablet with green/gold bars & lettering
  const sc = (s0 + s1) * 0.5;
  const dF = 0.172;
  kit.box(C.signBorder, s0 + 0.14, s1 - 0.14, y0 + 0.34, y0 + 1.04, dF, dF + 0.012);
  kit.box(C.signPanel, s0 + 0.19, s1 - 0.19, y0 + 0.38, y0 + 0.99, dF + 0.012, dF + 0.020);
  kit.box(C.gold, s0 + 0.22, s1 - 0.22, y0 + 0.89, y0 + 0.925, dF + 0.020, dF + 0.026);
  kit.box(C.greenVsu, s0 + 0.22, s1 - 0.22, y0 + 0.415, y0 + 0.445, dF + 0.020, dF + 0.026);

  drawSignLine(kit, 'DEPT. OF', sc, y0 + 0.78, dF + 0.028, 0.027, C.signText);
  drawSignLine(kit, 'ANIMAL SCIENCE', sc, y0 + 0.62, dF + 0.028, 0.031, C.signText);
  drawSignLine(kit, 'VSU', sc, y0 + 0.50, dF + 0.028, 0.022, C.goldDeep);
}

// Ground-hugging grey concrete entry path into the shaded yard along sm-596-10
// plus flush concrete edge base aprons under the front masonry runs.
function buildGreyConcretePath(batch, frame, ground) {
  const halfW = PATH_WIDTH * 0.5;
  const kerbW = 0.12;

  const at = (s, d, lift) => {
    const [wx, wz] = frame.toXZ(s, d);
    return [wx, ground(wx, wz) + lift, wz];
  };
  const skirt = (sA, dA, lA, sB, dB, lB, color = C.kerbSide) => {
    batch.face(color, at(sA, dA, lA), at(sA, dA, SKIRT_DEPTH), at(sB, dB, SKIRT_DEPTH), at(sB, dB, lB));
  };

  // Start flush just outside the mapped road carriageways and run to sm-596 yard end.
  const dStart = frame.dRoadStart;
  const dEnd = frame.dYardEnd;
  const totalLen = dStart - dEnd;

  // Subdivide into ~2.2 m concrete bays and snap extra cuts onto world.js 8 m DEM
  // grid creases (x = 696, 704) so every slab hugs the slope transition within 1 mm.
  const bayCount = Math.max(6, Math.round(totalLen / 2.22));
  const bayLen = totalLen / bayCount;
  const jointW = 0.036;
  const creaseDs = [696, 704].map(gx => frame.toSD(gx, frame.origin[1])[1]);

  // Transverse strips: left kerb, 2 wide concrete lanes separated by a slim center seam, right kerb.
  const strips = [
    [-halfW, -halfW + kerbW, KERB_LIFT, C.kerb],
    [-halfW + kerbW, -0.018, PATH_LIFT, null],
    [-0.018, 0.018, JOINT_LIFT, C.joint],
    [0.018, halfW - kerbW, PATH_LIFT, null],
    [halfW - kerbW, halfW, KERB_LIFT, C.kerb],
  ];
  const slabPalette = [C.slabA, C.slabB, C.slabC];

  for (let b = 0; b < bayCount; b++) {
    const bFront = dStart - b * bayLen;
    const bBack = dStart - (b + 1) * bayLen;
    const hasJoint = b < bayCount - 1;
    const slabBack = hasJoint ? bBack + jointW : bBack;
    const cuts = [bFront, (bFront + slabBack) * 0.5, slabBack];
    for (const cd of creaseDs) {
      if (cd < bFront - 0.08 && cd > slabBack + 0.08) cuts.push(cd);
    }
    cuts.sort((a, b2) => b2 - a); // Descending from road (+d) into yard (-d)

    for (let k = 0; k < cuts.length - 1; k++) {
      const df = cuts[k];
      const db = cuts[k + 1];
      if (df - db < 0.02) continue;
      for (let j = 0; j < strips.length; j++) {
        const [sL, sR, lift, fixedColor] = strips[j];
        const col = fixedColor ?? slabPalette[(b * 2 + j) % slabPalette.length];
        // Upward (+y) facing quad: (sL, df) -> (sR, df) -> (sR, db) -> (sL, db)
        batch.face(col, at(sL, df, lift), at(sR, df, lift), at(sR, db, lift), at(sL, db, lift));
      }
      // Outer left (-halfW) and right (+halfW) vertical concrete skirts into terrain
      skirt(-halfW, db, KERB_LIFT, -halfW, df, KERB_LIFT);
      skirt(halfW, df, KERB_LIFT, halfW, db, KERB_LIFT);
    }

    if (hasJoint) {
      for (const [sL, sR] of [[-halfW, -halfW + kerbW], [-halfW + kerbW, halfW - kerbW], [halfW - kerbW, halfW]]) {
        batch.face(C.joint, at(sL, slabBack, JOINT_LIFT), at(sR, slabBack, JOINT_LIFT),
          at(sR, bBack, JOINT_LIFT), at(sL, bBack, JOINT_LIFT));
      }
      skirt(-halfW, bBack, JOINT_LIFT, -halfW, slabBack, JOINT_LIFT);
      skirt(halfW, slabBack, JOINT_LIFT, halfW, bBack, JOINT_LIFT);
    }
  }
  // End skirts at road threshold and yard terminal edge
  skirt(-halfW, dStart, PATH_LIFT, halfW, dStart, PATH_LIFT);
  skirt(halfW, dEnd, PATH_LIFT, -halfW, dEnd, PATH_LIFT);

  // Subtle weathered concrete base verge strip right beneath the front fence walls
  for (const [sA, sB] of [[-6.05, -2.14], [2.14, 13.72]]) {
    const segs = Math.ceil((sB - sA) / 2.2);
    for (let i = 0; i < segs; i++) {
      const a = sA + (sB - sA) * (i / segs);
      const b = sA + (sB - sA) * ((i + 1) / segs);
      const lift = 0.026;
      batch.face(C.kerb, at(a, 0.34, lift), at(b, 0.34, lift), at(b, -0.32, lift), at(a, -0.32, lift));
      skirt(a, 0.34, lift, b, 0.34, lift);
      skirt(b, -0.32, lift, a, -0.32, lift);
    }
  }
}

// Tropical yard palm with gently curving ringed trunk, green crownshaft and
// radiating folded-blade arching pinnate fronds (high overhead, path-clear).
function buildPalm(solidBatch, frondBatch, frame, ground, {
  s, d, height, radius, leanS, leanD, fronds = 13, phase = 0,
}) {
  const [wx0, wz0] = frame.toXZ(s, d);
  const y0 = ground(wx0, wz0);
  const toWorld = (ls, ly, ld) => {
    const [wx, wz] = frame.toXZ(ls, ld);
    return [wx, ly, wz];
  };

  // Grounded mulch/soil ring flush at trunk base
  const soilSegs = 10;
  for (let i = 0; i < soilSegs; i++) {
    const a0 = (i * 2 * PI) / soilSegs;
    const a1 = ((i + 1) * 2 * PI) / soilSegs;
    const rSoil = 0.52;
    const pA = toWorld(s + rSoil * sin(a0), y0 + 0.04, d + rSoil * cos(a0));
    const pB = toWorld(s + rSoil * sin(a1), y0 + 0.04, d + rSoil * cos(a1));
    solidBatch.face(C.soil, toWorld(s, y0 + 0.065, d), pA, pB);
    solidBatch.face(C.trunkRoot, pA,
      toWorld(s + rSoil * sin(a0), y0 - 0.14, d + rSoil * cos(a0)),
      toWorld(s + rSoil * sin(a1), y0 - 0.14, d + rSoil * cos(a1)), pB);
  }

  // Gently curving segmented ringed trunk (embedded -0.22 m below grade)
  const rings = 11;
  const sides = 8;
  const centerAt = t => [
    s + leanS * (t * t),
    y0 - 0.22 + (height + 0.22) * t,
    d + leanD * (t * t),
  ];
  const radiusAt = t => {
    if (t < 0.12) return 0.29 - 0.75 * t;
    if (t < 0.84) return 0.20 - 0.075 * ((t - 0.12) / 0.72);
    return 0.125 + 0.045 * ((t - 0.84) / 0.16); // Swelling into green crownshaft
  };

  for (let r = 0; r < rings; r++) {
    const t0 = r / rings;
    const t1 = (r + 1) / rings;
    const c0 = centerAt(t0);
    const c1 = centerAt(t1);
    const rad0 = radiusAt(t0);
    const rad1 = radiusAt(t1);
    const col = t0 >= 0.82 ? C.crownShaft : r === 0 ? C.trunkRoot : r % 2 ? C.trunkA : C.trunkB;
    for (let i = 0; i < sides; i++) {
      const a0 = (i * 2 * PI) / sides;
      const a1 = ((i + 1) * 2 * PI) / sides;
      const p00 = toWorld(c0[0] + rad0 * sin(a0), c0[1], c0[2] + rad0 * cos(a0));
      const p01 = toWorld(c0[0] + rad0 * sin(a1), c0[1], c0[2] + rad0 * cos(a1));
      const p11 = toWorld(c1[0] + rad1 * sin(a1), c1[1], c1[2] + rad1 * cos(a1));
      const p10 = toWorld(c1[0] + rad1 * sin(a0), c1[1], c1[2] + rad1 * cos(a0));
      solidBatch.face(col, p00, p01, p11, p10);
    }
  }

  const [cs, cy, cd] = centerAt(1);
  // Small cluster of tropical coconuts tucked just beneath the crownshaft base
  const nutY = cy - 0.56;
  for (let i = 0; i < 5; i++) {
    const a = phase + (i * 2 * PI) / 5;
    const ns = cs + 0.21 * sin(a);
    const nd = cd + 0.21 * cos(a);
    const nr = 0.095;
    const top = toWorld(ns, nutY + nr, nd);
    const bot = toWorld(ns, nutY - nr, nd);
    const mid = k => {
      const th = (k * 2 * PI) / 6;
      return toWorld(ns + nr * sin(th), nutY, nd + nr * cos(th));
    };
    for (let k = 0; k < 6; k++) {
      solidBatch.face(C.nut, top, mid(k), mid(k + 1));
      solidBatch.face(C.trunkB, mid(k + 1), mid(k), bot);
    }
  }

  // Radiating arching pinnate palm fronds (DoubleSide foliage batch)
  for (let leaf = 0; leaf < fronds; leaf++) {
    const tier = leaf % 3;
    const angle = phase + leaf * 2.39996; // Golden-angle spiral phyllotaxis
    const reach = radius * (1.0 - tier * 0.11);
    const rise = 1.18 + (2 - tier) * 0.14;
    const droop = 1.62 + tier * 0.26;

    const ptFrond = (t, side) => {
      const halfBlade = side * 0.175 * reach * sin(PI * Math.pow(t, 0.85));
      const along = reach * t + Math.abs(halfBlade) * 0.35;
      const ls = cs + cos(angle) * along - sin(angle) * halfBlade;
      const ld = cd + sin(angle) * along + cos(angle) * halfBlade;
      const ly = cy + reach * (rise * t - droop * t * t) - Math.abs(halfBlade) * 0.62;
      return toWorld(ls, ly, ld);
    };

    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      for (const side of [-1, 1]) {
        const col = side > 0 ? (tier === 0 ? C.frondLight : C.frondMid) : C.frondDark;
        const r0 = ptFrond(t0, 0);
        const r1 = ptFrond(t1, 0);
        const b0 = ptFrond(t0 + 0.04, side);
        if (i === segs - 1) {
          frondBatch.face(col, r0, r1, b0);
        } else {
          frondBatch.face(col, r0, r1, ptFrond(t1, side), b0);
        }
      }
    }
  }
}

export function buildAnimalGate(scene, ground) {
  const frame = resolveSiteFrame();
  const grade = (s, d) => {
    const [wx, wz] = frame.toXZ(s, d);
    return ground(wx, wz);
  };
  const P = (s, y, d) => {
    const [wx, wz] = frame.toXZ(s, d);
    return [wx, y, wz];
  };

  const pavingBatch = createBatch();
  const solidBatch = createBatch();
  const frondBatch = createBatch();
  const kit = createKit(solidBatch, P);

  // 1. Grey concrete entry path along sm-596-10 into shaded yard + fence base strips
  buildGreyConcretePath(pavingBatch, frame, ground);

  // 2. White square concrete posts with ball caps
  // Main gateway posts flanking the 4.30 m clear opening (straddling 3.80 m drive)
  buildPost(kit, grade, -2.35, 0, { shaftW: 0.40, shaftH: 2.12, plinthH: 0.28, ballR: 0.17 });
  buildPost(kit, grade, +2.35, 0, { shaftW: 0.40, shaftH: 2.12, plinthH: 0.28, ballR: 0.17 });
  // Flanking fence posts with ball caps along verified short frontage
  buildPost(kit, grade, -5.85, 0, { shaftW: 0.32, shaftH: 1.92, plinthH: 0.24, ballR: 0.135 });
  buildPost(kit, grade, +4.95, 0, { shaftW: 0.32, shaftH: 1.92, plinthH: 0.24, ballR: 0.135 });
  buildPost(kit, grade, +8.35, 0, { shaftW: 0.32, shaftH: 1.92, plinthH: 0.24, ballR: 0.135 });
  buildPost(kit, grade, +10.75, 0, { shaftW: 0.32, shaftH: 1.92, plinthH: 0.24, ballR: 0.135 });
  // Terminal post ending the left short masonry return cleanly into the yard
  buildPost(kit, grade, -5.85, -2.10, { shaftW: 0.30, shaftH: 1.76, plinthH: 0.22, ballR: 0.12 });

  // 3. Partly-open dark vertical-bar double gate leaves with fine curved bottom detail
  buildOpenGateLeaf(kit, solidBatch.face, P, grade, -1);
  buildOpenGateLeaf(kit, solidBatch.face, P, grade, +1);

  // 4. Left white short masonry return + dark painted animal silhouettes
  buildMasonryWall(kit, grade, -5.69, -2.55, -0.11, 0.11, 1.68, { plinthH: 0.24, copingH: 0.10, fullStreaks: false });
  buildMasonryWall(kit, grade, -5.96, -5.74, -1.95, -0.16, 1.68, { plinthH: 0.24, copingH: 0.10 });
  buildAnimalSilhouettes(kit, grade);

  // 5. Right frontage: low weathered white walls beneath slim dark vertical steel
  //    pickets, solid section with 3 distinct green/gold round emblems, and low
  //    weathered sign wall right (no guessed complete perimeter).
  buildPicketBay(kit, grade, +2.55, +4.79);
  buildMasonryWall(kit, grade, +5.11, +8.19, -0.11, 0.11, 1.88, {
    plinthH: 0.22,
    copingH: 0.10,
    midBandY: 0.77,
    fullStreaks: false,
  });
  buildThreeEmblems(kit, grade);
  buildPicketBay(kit, grade, 8.51, 9.38);
  // Separate narrow vertical-bar pedestrian gate on the far right (IMG-0262),
  // shut with no masonry beneath it and aligned to the existing solid fence collider.
  buildPost(kit, grade, 9.52, 0, { shaftW: 0.28, shaftH: 1.80, plinthH: 0.22, ballR: 0.10 });
  const sill = grade(10.12, 0);
  // Outer vertical stiles + hinges on the left jamb post (9.52)
  kit.box(C.steelDark, 9.66, 9.705, sill + 0.09, sill + 1.82, -0.024, 0.024);
  kit.box(C.steelDark, 10.545, 10.59, sill + 0.09, sill + 1.82, -0.024, 0.024);
  for (const hy of [0.42, 1.56]) {
    kit.taperedCyl(C.steelHi, 9.655, 0, sill + hy - 0.05, sill + hy + 0.05, 0.020, 0.020, 8, true);
  }
  for (const h of [0.14, 0.44, 0.94, 1.75]) {
    const hh = h === 0.44 ? 0.018 : 0.025;
    kit.box(C.steelDark, 9.66, 10.59, sill + h - hh, sill + h + hh, -0.026, 0.026);
  }
  for (let i = 0; i <= 8; i++) {
    const s = 9.69 + i * 0.108;
    kit.box(i % 2 ? C.steelHi : C.steel, s - 0.013, s + 0.013, sill + 0.09, sill + 1.82, -0.013, 0.013);
  }
  // Matching fine curved detail near bottom of the narrow pedestrian gate (estimated)
  for (let b = 0; b < 3; b++) {
    const sA = 9.715 + b * 0.274;
    const sB = sA + 0.260;
    const sM = (sA + sB) * 0.5;
    const sH = (sB - sA) * 0.5;
    const pts = [];
    for (let k = 0; k <= 4; k++) {
      const a = (k / 4) * PI;
      pts.push([sM - sH * cos(a), sill + 0.18 + 0.21 * sin(a), 0]);
    }
    for (let k = 0; k < 4; k++) {
      kit.beam(C.steelHi, pts[k], pts[k + 1], 0.012, 0.012);
    }
  }
  kit.box(C.steelHi, 10.41, 10.58, sill + 0.98, sill + 1.02, 0.01, 0.065);
  buildRightSignWall(kit, grade);

  // 6. Two tropical palms framing the grey concrete path inside the shaded yard
  //    (strictly clear of the 3.80 m drive, mapped trunks, and scenery trees/shrubs).
  buildPalm(solidBatch, frondBatch, frame, ground, {
    s: -3.15, d: -10.80, height: 6.10, radius: 2.65, leanS: 0.32, leanD: 0.18, fronds: 14, phase: 0.4,
  });
  buildPalm(solidBatch, frondBatch, frame, ground, {
    s: +3.25, d: -11.40, height: 5.40, radius: 2.45, leanS: -0.28, leanD: 0.20, fronds: 13, phase: 2.1,
  });

  const pavingMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const frondMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

  const pavingMesh = pavingBatch.mesh('Animal Science gateway paving', pavingMat, {
    castShadow: false,
    receiveShadow: true,
  });
  const solidMesh = solidBatch.mesh('Animal Science gateway masonry & steel', solidMat, {
    castShadow: true,
    receiveShadow: true,
  });
  const frondMesh = frondBatch.mesh('Animal Science gateway palms', frondMat, {
    castShadow: true,
    receiveShadow: true,
  });

  const group = new THREE.Group();
  group.name = 'Animal Science roadside gateway';
  group.add(pavingMesh, solidMesh, frondMesh);
  scene.add(group);

  return {
    group,
    frame,
    sightline: ANIMAL_GATE_SIGHTLINE,
    update() {},
    dispose() {
      scene.remove(group);
      for (const m of [pavingMesh, solidMesh, frondMesh]) {
        m.geometry.dispose();
        m.material.dispose();
      }
    },
  };
}
