// Dedicated single-storey specialist model for Department of Animal Science
// (DAS, OSM way 191786984 / b-191786984, SmartMap pin 733.3, 220.2).
//
// Evidence & site fit:
// - Public department photograph (https://www.facebook.com/photo/?fbid=410226567803052)
//   shows low pale single-storey wings with wide light grey metal
//   hipped roofs, long horizontal window banks, a flat entry porch at the end
//   of a straight asphalt walk crossing lawn, trees flanking left and one right,
//   and a raised rectangular white vent with a dark inset over the right wing.
// - Mapped footprint: 14-vertex U/H-plan polygon (1516.5 m^2) with a recessed
//   west-facing central court (v1..v6, deepest entry wall v4->v5 at e = 10.59,
//   s = 25.64..31.34) east of SmartMap entry spur sm-596 and animal-gate.js.
// - Separation: keeps animal-gate.js roadside gateway, paving (x <= 710.63),
//   yard palms (x <= 705.78), and all scenery.js mapped/inferred trees untouched
//   and clear; adds NO invented trees or fences.
// - Quarantined OSM node 11886966218 (729.95, 220.84, inside NW wing) and
//   eave check (728.70, 212.60, 0.36 m west of v6->v7) remain covered by the NW
//   wing's wide metal hipped roof without adjusting any tree.
//
// Documented architectural uncertainties & estimates (field-unmeasured):
// - Elevations & hillside grade: GLO-90 terrain rises 6.30 m from west front
//   (14.71 m at v1) to northeast rear (21.02 m at v8). To keep the front wings
//   low and single-storey while keeping uphill rear walls above grade, the model
//   uses terraced single-storey zones (SW front eave 19.05 m, NW front 19.75 m,
//   central spine 20.15 m, SE uphill 21.15 / 22.45 m, NE uphill 22.00 / 24.05 m).
//   Actual interior floor steps and exact eave heights require field verification.
// - Orientation & approach: the flat entry porch is placed on recessed west wall
//   v4->v5 looking west across the lawn toward sm-596; exact photo camera bearing
//   and whether the straight asphalt walk joins sm-596 via a curved apron or lawn
//   crossing remain estimated (the walk stops at e = -16.40 / x = 712.86, clear
//   of animal-gate.js paving and scenery trees).
// - Roof & vent geometry: light grey metal hip pitches (~16-20 deg), wide eave
//   overhangs (0.76-0.82 m), standing-seam rib pitch (0.76 m), stepped rear roof
//   seams (e = 10.60, 15.66, 25.20, 27.50), and the right-wing raised rectangular
//   white vent monitor (8.2 m x 2.6 m, rising ~1.4 m above ridge) with dark
//   louvered inset are photo-informed estimates.
// - Unphotographed flanks & rear: north (v7->v8), east (v8->v9, v12->v13), rear
//   east court (v9->v12), and south (v13->v0) elevations plus exact window bay
//   counts and recessed porch depth (2.44 m) are consistent estimates.
import * as THREE from 'three';
import { modelKit } from './model-kit.js';

export const ANIMAL_SCIENCE_ID = 'b-191786984';

// Suggested street-level viewpoint [x, z, tx, tz] in campus metres: stands on
// open front lawn at the west start of the straight asphalt walk looking east
// into the recessed court, flat entry porch, flanking wings, and right-wing vent,
// staying >= 8 m clear of animal-gate.js meshes and unobstructed by scenery.js.
export const ANIMAL_SCIENCE_VIEW = Object.freeze([713.5, 227.1, 739.8, 227.5]);

// Palette tuned for buildings.js Block.face(): only GLASS_* colors satisfy
// linear (b > r * 1.4 && g > r * 1.25) for sky-to-sill glass shading. All wall,
// grey metal roof, dark inset, and asphalt colors stay strictly matte Lambert.
const C = {
  wallPale: 0xede8dc,
  wallLight: 0xf4f0e6,
  wallShade: 0xded8ca,
  trimWhite: 0xf6f3eb,
  soffit: 0xd9d3c5,
  plinth: 0xa7a296,
  plinthDark: 0x8f8a7f,
  plinthCap: 0xbdb7aa,

  roofA: 0xc5cbce,
  roofB: 0xbac1c5,
  roofRib: 0x959ea3,
  ridgeCap: 0xd8dddf,
  gutter: 0x9ca3a7,

  porchDeck: 0x9a9c9b,
  porchCoping: 0xd4d2ca,
  porchShade: 0xcfc9bc,
  stepTop: 0xc9c4b8,
  stepSide: 0xa39e93,
  downlight: 0xf8f6ee,

  ventWhite: 0xf5f3ec,
  ventShade: 0xe3e0d6,
  ventCap: 0xc2c8cb,
  ventInset: 0x1e2021,
  ventSlat: 0x333638,

  frameDark: 0x2b2e30,
  slatMid: 0x4b5154,
  sillPale: 0xe9e4d7,
  browPale: 0xded9cb,
  doorFrame: 0x26292b,
  pushBar: 0xd2d6d8,

  glassWin: 0x224c5f,
  glassDoor: 0x1e4455,
  glassTransom: 0x2d5e72,

  asphaltA: 0x454749,
  asphaltB: 0x4c4e50,
  asphaltWorn: 0x555758,
  curbTop: 0xbab6ab,
  curbSide: 0x979388,
};

// Floor & eave elevation tiers (metres above sea level) fitted to GLO-90 grade.
const LEVEL = {
  swFloor: 15.40,
  swEave: 19.05,
  nwFloor: 16.05,
  nwEave: 19.75,
  spineFloor: 16.40,
  spineEave: 20.15,
  neMidFloor: 18.40,
  neMidEave: 22.00,
  neEastFloor: 20.45,
  neEastEave: 24.05,
  seMidFloor: 17.55,
  seMidEave: 21.15,
  seEastFloor: 18.85,
  seEastEave: 22.45,
};

const FASCIA_H = 0.28;

// Straight asphalt walk & flat entry porch layout in local (e, s) metres.
const WALK = {
  eStart: -16.40,
  eEnd: 7.81,
  sCenter: 28.05,
  halfAsphalt: 1.10,
  curbW: 0.11,
  liftAsphalt: 0.032,
  liftCurb: 0.044,
  skirtDrop: -0.08,
};

const PORCH = {
  eFront: 8.15,
  eWall: 10.59,
  s0: 26.15,
  s1: 30.75,
  soffitY: 19.16,
  topY: 19.54,
};

function safeFace(block, color, ...points) {
  const distinct = points.filter((p, i) => {
    const prev = points.at(i - 1);
    return Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > 1e-4;
  });
  if (distinct.length >= 3) block.face(color, ...distinct);
}

// Right-handed local building frame (E, Y, S) anchored at ring[7] (NW corner):
// +E runs east along v7->v8, +Y rises vertically, +S runs south (-E.y, E.x).
function makeESFrame(block, ring) {
  const origin = ring[7];
  const E = ring[8].clone().sub(origin).normalize();
  const S = new THREE.Vector2(-E.y, E.x);

  const fromES = (e, s) => [origin.x + e * E.x + s * S.x, origin.y + e * E.y + s * S.y];
  const toES = (x, z) => {
    const dx = x - origin.x;
    const dz = z - origin.y;
    return [dx * E.x + dz * E.y, dx * S.x + dz * S.y];
  };
  const pt = (e, y, s) => {
    const [x, z] = fromES(e, s);
    return [x, y, z];
  };

  // Outward-wound FrontSide CCW faces in right-handed (E, Y, S):
  // -E (West): (+S) x (+Y) = -E
  const faceNegE = (c, s0, s1, y0, y1, e) =>
    block.face(c, pt(e, y0, s0), pt(e, y0, s1), pt(e, y1, s1), pt(e, y1, s0));
  // +E (East): (-S) x (+Y) = +E
  const facePosE = (c, s0, s1, y0, y1, e) =>
    block.face(c, pt(e, y0, s1), pt(e, y0, s0), pt(e, y1, s0), pt(e, y1, s1));
  // -S (North): (-E) x (+Y) = -S
  const faceNegS = (c, e0, e1, y0, y1, s) =>
    block.face(c, pt(e1, y0, s), pt(e0, y0, s), pt(e0, y1, s), pt(e1, y1, s));
  // +S (South): (+E) x (+Y) = +S
  const facePosS = (c, e0, e1, y0, y1, s) =>
    block.face(c, pt(e0, y0, s), pt(e1, y0, s), pt(e1, y1, s), pt(e0, y1, s));
  // +Y (Up): (+S) x (+E) = +Y
  const facePosY = (c, e0, e1, s0, s1, y) =>
    block.face(c, pt(e0, y, s0), pt(e0, y, s1), pt(e1, y, s1), pt(e1, y, s0));
  // -Y (Down): (+E) x (+S) = -Y
  const faceNegY = (c, e0, e1, s0, s1, y) =>
    block.face(c, pt(e0, y, s0), pt(e1, y, s0), pt(e1, y, s1), pt(e0, y, s1));

  function box(c, e0, e1, y0, y1, s0, s1, shade = {}) {
    if (e1 <= e0 || y1 <= y0 || s1 <= s0) return;
    faceNegE(shade.west ?? c, s0, s1, y0, y1, e0);
    facePosE(shade.east ?? shade.side ?? c, s0, s1, y0, y1, e1);
    faceNegS(shade.north ?? shade.side ?? c, e0, e1, y0, y1, s0);
    facePosS(shade.south ?? shade.side ?? c, e0, e1, y0, y1, s1);
    if (!shade.noTop) facePosY(shade.top ?? c, e0, e1, s0, s1, y1);
    if (!shade.noBottom) faceNegY(shade.bottom ?? c, e0, e1, s0, s1, y0);
  }

  return { origin, E, S, fromES, toES, pt, faceNegE, facePosE, faceNegS, facePosS, facePosY, faceNegY, box };
}

// Survey-exact wall frame along a CCW segment a -> b.
// Local x runs left-to-right as seen from outside (from b toward a), +d faces
// outdoors; endpoints x = 0 and x = width reproduce exact surveyed coordinates.
function edgeElevation(block, a, b, ground) {
  const width = a.distanceTo(b);
  const ux = (a.x - b.x) / width;
  const uz = (a.y - b.y) / width;
  const nx = -uz;
  const nz = ux;

  const at = (x, y, d = 0) => {
    if (d === 0 && x === 0) return [b.x, y, b.y];
    if (d === 0 && x === width) return [a.x, y, a.y];
    return [b.x + ux * x + nx * d, y, b.y + uz * x + nz * d];
  };
  const grade = (x, d = 0) => {
    const [px, , pz] = at(x, 0, d);
    return ground(px, pz);
  };

  function rect(color, l, r, lo, hi, front = 0, back) {
    if (r <= l || hi <= lo) return;
    const p = at(l, lo, front);
    const q = at(r, lo, front);
    const s = at(r, hi, front);
    const t = at(l, hi, front);
    block.face(color, p, q, s, t);
    if (back === undefined) return;
    const v = at(l, lo, back);
    const w = at(r, lo, back);
    const k = at(r, hi, back);
    const z = at(l, hi, back);
    block.face(color, w, v, z, k);
    block.face(color, v, p, t, z);
    block.face(color, q, w, k, s);
    block.face(color, t, s, k, z);
    block.face(color, v, w, q, p);
  }

  return { width, at, grade, rect };
}

// Long horizontal institutional window bank with projecting pale concrete sill,
// recessed dark aluminum frame, subtle sky-shaded glass panes, horizontal mid
// transom / jalousie rails, and a clean projecting pale concrete sunshade brow.
function windowBank(rect, l, r, sillY, headY, d = 0) {
  const span = r - l;
  const height = headY - sillY;
  if (span < 0.85 || height < 0.65) return;

  const panes = Math.max(2, Math.round(span / 1.05));
  const pitch = span / panes;
  const transomY = headY - Math.min(0.42, height * 0.28);

  // Outer white plaster surround, recessed dark aluminum casing & glass panes.
  rect(C.trimWhite, l - 0.08, r + 0.08, sillY - 0.05, headY + 0.06, d + 0.025, d);
  rect(C.frameDark, l - 0.045, r + 0.045, sillY - 0.03, headY + 0.03, d + 0.055, d);
  rect(C.glassWin, l, r, sillY, transomY - 0.025, d + 0.062);
  rect(C.glassTransom, l, r, transomY + 0.025, headY, d + 0.062);

  // Horizontal transom bar + subtle mid jalousie divider rail.
  rect(C.frameDark, l, r, transomY - 0.028, transomY + 0.028, d + 0.088, d + 0.055);
  const midY = sillY + (transomY - sillY) * 0.50;
  rect(C.slatMid, l + 0.02, r - 0.02, midY - 0.016, midY + 0.016, d + 0.082, d + 0.062);

  // Vertical mullions separating the continuous window bank into rhythmic bays.
  for (let i = 0; i <= panes; i++) {
    const x = l + i * pitch;
    rect(C.frameDark, x - 0.026, x + 0.026, sillY, headY, d + 0.092, d + 0.055);
  }

  // Projecting pale concrete sill & horizontal drip sunshade brow above.
  rect(C.sillPale, l - 0.11, r + 0.11, sillY - 0.11, sillY - 0.03, d + 0.145, d);
  rect(C.browPale, l - 0.10, r + 0.10, headY + 0.06, headY + 0.16, d + 0.28, d);
}

// Recessed glazed entry double doors + flanking sidelights + transom on v4->v5.
function entryPortal(rect, cx, floorY, headY) {
  const halfW = 1.62;
  const l = cx - halfW;
  const r = cx + halfW;
  const transomY = floorY + 2.12;
  const leafW = 0.86;

  // Crisp white portal surround & dark aluminum frame.
  rect(C.trimWhite, l - 0.12, r + 0.12, floorY, headY + 0.10, 0.04, 0);
  rect(C.doorFrame, l, r, floorY, headY, 0.065, 0);

  // Full-width glazed upper transom strip.
  rect(C.glassTransom, l + 0.06, r - 0.06, transomY + 0.05, headY - 0.06, 0.072);
  rect(C.doorFrame, l + 0.04, r - 0.04, transomY - 0.025, transomY + 0.05, 0.095, 0.05);

  // Central double doors with lower solid dark kickplates and push handles.
  for (const side of [-1, 1]) {
    const dl = side < 0 ? cx - leafW : cx + 0.03;
    const dr = side < 0 ? cx - 0.03 : cx + leafW;
    rect(C.doorFrame, dl, dr, floorY + 0.02, transomY - 0.025, 0.088, 0.05);
    rect(C.glassDoor, dl + 0.08, dr - 0.08, floorY + 0.56, transomY - 0.12, 0.096);
    rect(C.frameDark, dl + 0.07, dr - 0.07, floorY + 0.04, floorY + 0.50, 0.092);
    const hx = cx + side * 0.13;
    rect(C.pushBar, hx - 0.02, hx + 0.02, floorY + 0.88, floorY + 1.34, 0.14, 0.095);
  }
  rect(C.doorFrame, cx - 0.03, cx + 0.03, floorY, headY, 0.105, 0.05);

  // Flanking glazed sidelights with pale low masonry kick base.
  for (const [sl, sr] of [[l + 0.06, cx - leafW - 0.05], [cx + leafW + 0.05, r - 0.06]]) {
    if (sr - sl < 0.25) continue;
    rect(C.glassWin, sl + 0.04, sr - 0.04, floorY + 0.72, transomY - 0.08, 0.084);
    rect(C.wallShade, sl + 0.03, sr - 0.03, floorY + 0.02, floorY + 0.66, 0.082, 0.04);
    rect(C.sillPale, sl + 0.02, sr - 0.02, floorY + 0.66, floorY + 0.72, 0.10, 0.04);
  }
}

// Render one straight single-storey pale wall segment anchored on surveyed endpoints a->b.
function renderWallSegment(block, a, b, ground, bottom, {
  floorY,
  eaveY,
  wallColor = C.wallPale,
  pilasterPitch = 6.5,
  isEntry = false,
  skipBays = false,
}) {
  const side = edgeElevation(block, a, b, ground);
  const { width: w, grade, rect } = side;
  const gA = grade(0);
  const gB = grade(w);
  const gMid = grade(w * 0.5);
  const maxG = Math.max(gA, gB, gMid);
  const minG = Math.min(gA, gB, gMid);

  // Low weathered masonry plinth capped cleanly just above local grade/floor.
  const plinthY = Math.min(eaveY - 1.45, Math.max(floorY + 0.16, minG + 0.62, maxG + 0.18));
  rect(C.plinth, 0, w, bottom, plinthY, 0);
  rect(wallColor, 0, w, plinthY, eaveY, 0);
  rect(C.plinthCap, 0, w, plinthY - 0.04, plinthY + 0.05, 0.028, 0);
  rect(C.trimWhite, 0, w, eaveY - 0.14, eaveY, 0.02, 0);

  if (isEntry) {
    entryPortal(rect, w * 0.5, floorY, Math.min(eaveY - 0.45, floorY + 2.58));
    // Subtle corner pilasters framing the recessed court wall.
    rect(C.wallShade, 0, 0.24, bottom, eaveY, 0.055, 0);
    rect(C.wallShade, w - 0.24, w, bottom, eaveY, 0.055, 0);
    return;
  }

  if (skipBays || w < 2.2) return;

  const bays = Math.max(1, Math.round(w / pilasterPitch));
  const pitch = w / bays;
  const baseSill = Math.max(plinthY + 0.34, maxG + 0.52);
  const headY = Math.min(eaveY - 0.48, Math.max(baseSill + 0.95, floorY + 2.55));
  const sillY = Math.min(baseSill, headY - 0.85);

  for (let j = 0; j < bays; j++) {
    const bl = j * pitch;
    const br = bl + pitch;
    if (j > 0) {
      rect(C.wallShade, bl - 0.12, bl + 0.12, bottom, eaveY, 0.055, 0);
    }
    const margin = bays === 1 ? Math.min(0.82, w * 0.16) : 0.46;
    if (br - bl - 2 * margin >= 0.95 && headY - sillY >= 0.70) {
      windowBank(rect, bl + margin, br - margin, sillY, headY, 0);
    }
  }
}

// Split a surveyed edge a->b collinearly at normalized fractions so every mapped
// endpoint ring[i] stays verbatim while uphill rear walls step cleanly with grade.
function splitEdge(a, b, fracs) {
  const pts = [a];
  for (const t of fracs) {
    pts.push(new THREE.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
  }
  pts.push(b);
  return pts;
}

function buildPerimeterWalls(block, ring, es, ground, bottom) {
  // Edges 0..13 around CCW footprint b-191786984:
  // 0: v0->v1  SW Front Wing west wall (13.60 m, facing west)
  // 1: v1->v2  SW Front Wing north courtyard flank (10.80 m, facing north)
  // 2: v2->v3  SW Court Shoulder west wall (6.00 m, facing west)
  // 3: v3->v4  SW Court Shoulder north courtyard flank (4.90 m, facing north)
  // 4: v4->v5  Central Recessed Entry wall (5.70 m, facing west behind flat porch)
  // 5: v5->v6  NW Front Wing south courtyard flank (10.60 m, facing south)
  // 6: v6->v7  NW Front Wing west wall (25.60 m, facing west)
  // 7: v7->v8  North outer wall (39.80 m, stepped across NW / NE Mid / NE East)
  // 8: v8->v9  NE East Wing east wall (15.00 m, facing east)
  // 9: v9->v10 North rear court wall (24.10 m, stepped NE East / NE Mid)
  // 10: v10->v11 Central Spine rear east wall (19.80 m, facing east)
  // 11: v11->v12 South rear court wall (23.70 m, stepped SE Mid / SE East)
  // 12: v12->v13 SE East Wing east wall (16.20 m, facing east)
  // 13: v13->v0  South outer wall (44.40 m, stepped SE East / SE Mid / SW Front)

  // Edge 0: SW Front Wing west wall (v0 -> v1)
  renderWallSegment(block, ring[0], ring[1], ground, bottom, {
    floorY: LEVEL.swFloor, eaveY: LEVEL.swEave, wallColor: C.wallPale, pilasterPitch: 6.4,
  });
  // Edge 1: SW Front Wing courtyard flank (v1 -> v2)
  renderWallSegment(block, ring[1], ring[2], ground, bottom, {
    floorY: LEVEL.swFloor, eaveY: LEVEL.swEave, wallColor: C.wallLight, pilasterPitch: 5.4,
  });
  // Edge 2: SW Court Shoulder west wall (v2 -> v3)
  renderWallSegment(block, ring[2], ring[3], ground, bottom, {
    floorY: LEVEL.swFloor, eaveY: LEVEL.swEave, wallColor: C.wallPale, pilasterPitch: 6.0,
  });
  // Edge 3: SW Court Shoulder north flank (v3 -> v4)
  renderWallSegment(block, ring[3], ring[4], ground, bottom, {
    floorY: LEVEL.swFloor, eaveY: LEVEL.swEave, wallColor: C.wallLight, pilasterPitch: 5.0,
  });
  // Edge 4: Recessed Central Entry wall behind flat porch (v4 -> v5)
  renderWallSegment(block, ring[4], ring[5], ground, bottom, {
    floorY: LEVEL.spineFloor, eaveY: LEVEL.spineEave, wallColor: C.wallLight, isEntry: true,
  });
  // Edge 5: NW Front Wing south courtyard flank (v5 -> v6)
  renderWallSegment(block, ring[5], ring[6], ground, bottom, {
    floorY: LEVEL.nwFloor, eaveY: LEVEL.nwEave, wallColor: C.wallPale, pilasterPitch: 5.3,
  });
  // Edge 6: NW Front Wing west wall (v6 -> v7)
  renderWallSegment(block, ring[6], ring[7], ground, bottom, {
    floorY: LEVEL.nwFloor, eaveY: LEVEL.nwEave, wallColor: C.wallLight, pilasterPitch: 6.4,
  });

  // Edge 7: North outer wall (v7 -> v8, 39.80 m) stepped at e = 10.60 and e = 25.20
  const e7 = splitEdge(ring[7], ring[8], [10.60 / 39.803, 25.20 / 39.803]);
  renderWallSegment(block, e7[0], e7[1], ground, bottom, {
    floorY: LEVEL.nwFloor, eaveY: LEVEL.nwEave, wallColor: C.wallShade, pilasterPitch: 5.3,
  });
  renderWallSegment(block, e7[1], e7[2], ground, bottom, {
    floorY: LEVEL.neMidFloor, eaveY: LEVEL.neMidEave, wallColor: C.wallPale, pilasterPitch: 7.0,
  });
  renderWallSegment(block, e7[2], e7[3], ground, bottom, {
    floorY: LEVEL.neEastFloor, eaveY: LEVEL.neEastEave, wallColor: C.wallPale, pilasterPitch: 7.0,
  });

  // Edge 8: NE East Wing east wall (v8 -> v9)
  renderWallSegment(block, ring[8], ring[9], ground, bottom, {
    floorY: LEVEL.neEastFloor, eaveY: LEVEL.neEastEave, wallColor: C.wallShade, pilasterPitch: 7.2,
  });

  // Edge 9: North rear courtyard wall (v9 -> v10, e = 39.72 -> 15.61) stepped at e = 25.20
  const f9 = (39.715 - 25.20) / (39.715 - 15.613);
  const e9 = splitEdge(ring[9], ring[10], [f9]);
  renderWallSegment(block, e9[0], e9[1], ground, bottom, {
    floorY: LEVEL.neEastFloor, eaveY: LEVEL.neEastEave, wallColor: C.wallPale, pilasterPitch: 7.0,
  });
  renderWallSegment(block, e9[1], e9[2], ground, bottom, {
    floorY: LEVEL.neMidFloor, eaveY: LEVEL.neMidEave, wallColor: C.wallPale, pilasterPitch: 5.0,
  });

  // Edge 10: Central Spine rear east wall (v10 -> v11, 19.80 m)
  renderWallSegment(block, ring[10], ring[11], ground, bottom, {
    floorY: LEVEL.spineFloor, eaveY: LEVEL.spineEave, wallColor: C.wallShade, pilasterPitch: 6.5,
  });

  // Edge 11: South rear courtyard wall (v11 -> v12, e = 15.66 -> 39.37) stepped at e = 27.50
  const f11 = (27.50 - 15.664) / (39.366 - 15.664);
  const e11 = splitEdge(ring[11], ring[12], [f11]);
  renderWallSegment(block, e11[0], e11[1], ground, bottom, {
    floorY: LEVEL.seMidFloor, eaveY: LEVEL.seMidEave, wallColor: C.wallPale, pilasterPitch: 5.9,
  });
  renderWallSegment(block, e11[1], e11[2], ground, bottom, {
    floorY: LEVEL.seEastFloor, eaveY: LEVEL.seEastEave, wallColor: C.wallPale, pilasterPitch: 5.9,
  });

  // Edge 12: SE East Wing east wall (v12 -> v13)
  renderWallSegment(block, ring[12], ring[13], ground, bottom, {
    floorY: LEVEL.seEastFloor, eaveY: LEVEL.seEastEave, wallColor: C.wallShade, pilasterPitch: 7.6,
  });

  // Edge 13: South outer wall (v13 -> v0, e = 39.36 -> -5.04) stepped at e = 27.50, 15.66, 10.58
  const span13 = 39.362 - (-5.040);
  const f13a = (39.362 - 27.50) / span13;
  const f13b = (39.362 - 15.664) / span13;
  const f13c = (39.362 - 10.58) / span13;
  const e13 = splitEdge(ring[13], ring[0], [f13a, f13b, f13c]);
  renderWallSegment(block, e13[0], e13[1], ground, bottom, {
    floorY: LEVEL.seEastFloor, eaveY: LEVEL.seEastEave, wallColor: C.wallShade, pilasterPitch: 6.0,
  });
  renderWallSegment(block, e13[1], e13[2], ground, bottom, {
    floorY: LEVEL.seMidFloor, eaveY: LEVEL.seMidEave, wallColor: C.wallShade, pilasterPitch: 6.0,
  });
  renderWallSegment(block, e13[2], e13[3], ground, bottom, {
    floorY: LEVEL.spineFloor, eaveY: LEVEL.spineEave, wallColor: C.wallShade, pilasterPitch: 5.1,
  });
  renderWallSegment(block, e13[3], e13[4], ground, bottom, {
    floorY: LEVEL.swFloor, eaveY: LEVEL.swEave, wallColor: C.wallPale, pilasterPitch: 5.3,
  });

  // Solid pale step cheeks sealing every interior roof elevation transition so
  // no gaps or undersides show between adjacent terraced single-storey wings.
  es.faceNegE(C.wallShade, 0.00, 15.02, LEVEL.nwEave - 0.10, LEVEL.neMidEave, 10.60);
  es.faceNegE(C.wallShade, 0.00, 15.02, LEVEL.neMidEave - 0.10, LEVEL.neEastEave, 25.20);
  es.facePosS(C.wallShade, 10.58, 15.66, LEVEL.spineEave - 0.10, LEVEL.neMidEave, 15.00);
  es.faceNegE(C.wallShade, 14.98, 25.64, LEVEL.nwEave - 0.10, LEVEL.spineEave, 10.58);
  es.faceNegE(C.wallShade, 31.32, 51.02, LEVEL.swEave - 0.10, LEVEL.spineEave, 10.58);
  es.faceNegE(C.wallShade, 34.78, 51.02, LEVEL.spineEave - 0.10, LEVEL.seMidEave, 15.66);
  es.faceNegE(C.wallShade, 34.78, 51.02, LEVEL.seMidEave - 0.10, LEVEL.seEastEave, 27.50);
}

// Flat-roofed entry porch projecting west from recessed central entry v4->v5.
function buildFlatEntryPorch(es, ground, bottom) {
  const { eFront, eWall, s0, s1, soffitY, topY } = PORCH;
  const floorY = LEVEL.spineFloor;
  const [fx, fz] = es.fromES(eFront, WALK.sCenter);
  const frontGrade = ground(fx, fz);

  // Grounded concrete entry terrace & single broad front step meeting the walk.
  const stepE0 = eFront - 0.34;
  const stepMidY = Math.max(frontGrade + 0.14, floorY - 0.17);
  es.box(C.stepTop, stepE0, eFront, bottom, stepMidY, s0 + 0.20, s1 - 0.20, {
    west: C.stepSide, north: C.stepSide, south: C.stepSide,
  });
  es.box(C.stepTop, eFront, eWall + 0.06, bottom, floorY, s0, s1, {
    west: C.stepSide, north: C.stepSide, south: C.stepSide,
  });
  // Crisp pale threshold nosing along the front terrace edge.
  es.box(C.trimWhite, eFront - 0.03, eFront + 0.08, floorY - 0.04, floorY + 0.005, s0, s1);

  // Two slender square pale concrete porch columns straddling the walk axis.
  const colW = 0.28;
  const colE0 = eFront + 0.12;
  const colE1 = colE0 + colW;
  for (const sc of [s0 + 0.24, s1 - 0.24]) {
    const cs0 = sc - colW * 0.5;
    const cs1 = sc + colW * 0.5;
    es.box(C.plinthDark, colE0 - 0.025, colE1 + 0.025, floorY, floorY + 0.30, cs0 - 0.025, cs1 + 0.025);
    es.box(C.wallLight, colE0, colE1, floorY + 0.30, soffitY, cs0, cs1, {
      west: C.trimWhite, north: C.wallPale, south: C.wallShade,
    });
    es.box(C.trimWhite, colE0 - 0.02, colE1 + 0.02, soffitY - 0.08, soffitY, cs0 - 0.02, cs1 + 0.02);
  }

  // Flat overhead concrete canopy slab with crisp white fascia and dark coping.
  es.box(C.trimWhite, eFront - 0.16, eWall + 0.04, soffitY, topY, s0 - 0.16, s1 + 0.16, {
    top: C.porchDeck,
    bottom: C.porchShade,
    north: C.wallPale,
    south: C.wallShade,
  });
  // Thin perimeter parapet coping framing the flat roof top.
  const copH = topY + 0.075;
  es.box(C.porchCoping, eFront - 0.18, eFront - 0.04, topY, copH, s0 - 0.18, s1 + 0.18);
  es.box(C.porchCoping, eFront - 0.18, eWall + 0.04, topY, copH, s0 - 0.18, s0 - 0.04);
  es.box(C.porchCoping, eFront - 0.18, eWall + 0.04, topY, copH, s1 + 0.04, s1 + 0.18);

  // Two subtle recessed ceiling downlights under the flat porch soffit.
  for (const ls of [WALK.sCenter - 0.95, WALK.sCenter + 0.95]) {
    es.box(C.downlight, eFront + 0.95, eFront + 1.25, soffitY - 0.02, soffitY + 0.002, ls - 0.15, ls + 0.15);
  }
}

// Straight weathered asphalt walk crossing the open west lawn to the flat entry
// porch. Snaps subdivisions onto world.js 8 m DEM creases so slabs hug grade.
function buildStraightAsphaltWalk(block, es, ground) {
  const { eStart, eEnd, sCenter, halfAsphalt, curbW, liftAsphalt, liftCurb, skirtDrop } = WALK;
  const sL = sCenter - halfAsphalt;
  const sR = sCenter + halfAsphalt;
  const sOuterL = sL - curbW;
  const sOuterR = sR + curbW;

  const at = (e, s, lift) => {
    const [wx, wz] = es.fromES(e, s);
    return [wx, ground(wx, wz) + lift, wz];
  };
  const skirt = (eA, sA, lA, eB, sB, lB, color = C.curbSide) => {
    block.face(color, at(eA, sA, lA), at(eA, sA, skirtDrop), at(eB, sB, skirtDrop), at(eB, sB, lB));
  };

  // Subdivide uniformly (~1.35 m) and inject exact cuts at world.js 8 m X creases.
  const totalLen = eEnd - eStart;
  const segs = Math.max(12, Math.round(totalLen / 1.35));
  const cuts = [];
  for (let i = 0; i <= segs; i++) cuts.push(eStart + (totalLen * i) / segs);
  const [, midZ] = es.fromES((eStart + eEnd) * 0.5, sCenter);
  for (const gx of [712, 720, 728, 736]) {
    const [ce] = es.toES(gx, midZ);
    if (ce > eStart + 0.12 && ce < eEnd - 0.12) cuts.push(ce);
  }
  cuts.sort((a, b) => a - b);
  const unique = [cuts[0]];
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i] - unique.at(-1) > 0.06) unique.push(cuts[i]);
  }

  const strips = [
    [sOuterL, sL, liftCurb, C.curbTop],
    [sL, sCenter - 0.36, liftAsphalt, null],
    [sCenter - 0.36, sCenter + 0.36, liftAsphalt, C.asphaltWorn],
    [sCenter + 0.36, sR, liftAsphalt, null],
    [sR, sOuterR, liftCurb, C.curbTop],
  ];

  for (let i = 0; i < unique.length - 1; i++) {
    const ea = unique[i];
    const eb = unique[i + 1];
    for (let j = 0; j < strips.length; j++) {
      const [sa, sb, lift, fixed] = strips[j];
      const col = fixed ?? ((i + j) % 2 ? C.asphaltB : C.asphaltA);
      // +Y upward winding in right-handed (E, Y, S): (ea,sa)->(ea,sb)->(eb,sb)->(eb,sa)
      block.face(col, at(ea, sa, lift), at(ea, sb, lift), at(eb, sb, lift), at(eb, sa, lift));
    }
    // Outer north (-S) and south (+S) curb skirts into terrain.
    skirt(eb, sOuterL, liftCurb, ea, sOuterL, liftCurb);
    skirt(ea, sOuterR, liftCurb, eb, sOuterR, liftCurb);
  }
  // West start skirt and east porch-threshold skirt.
  skirt(eStart, sOuterL, liftAsphalt, eStart, sOuterR, liftAsphalt);
  skirt(eEnd, sOuterR, liftAsphalt, eEnd, sOuterL, liftAsphalt);
}

// Custom wide light grey standing-seam metal hipped roof in (E, Y, S) frame.
function ribbedHipRoof(block, es, e0, e1, s0, s1, eaveY, rise, ribPitch = 0.78, opts = {}) {
  const W = e1 - e0;
  const D = s1 - s0;
  const roofY = eaveY + FASCIA_H;
  const topY = roofY + rise;
  const hipRun = Math.min(W, D) * 0.5;
  const longS = D >= W;

  // Pale eave soffit underside (-Y).
  es.faceNegY(C.soffit, e0, e1, s0, s1, eaveY);

  // Crisp white fascia + slim light grey gutter around all four eave edges.
  // Ordered A -> B so (B - A) x (+Y) points strictly outward.
  const fasciaEdges = [
    [e1, s0, e0, s0], // North (-S)
    [e0, s1, e1, s1], // South (+S)
    [e0, s0, e0, s1], // West (-E)
    [e1, s1, e1, s0], // East (+E)
  ];
  for (const [ea, sa, eb, sb] of fasciaEdges) {
    block.face(C.trimWhite, es.pt(ea, eaveY, sa), es.pt(eb, eaveY, sb), es.pt(eb, roofY, sb), es.pt(ea, roofY, sa));
    block.face(C.gutter, es.pt(ea, roofY, sa), es.pt(eb, roofY, sb), es.pt(eb, roofY + 0.042, sb), es.pt(ea, roofY + 0.042, sa));
  }

  function ribbedSlope(A, B, Cpt, Dpt) {
    const eaveLen = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (eaveLen < 0.05) return;
    const strips = Math.max(4, Math.round(eaveLen / ribPitch));
    const lerp2 = (q0, q1, t) => [q0[0] + (q1[0] - q0[0]) * t, q0[1] + (q1[1] - q0[1]) * t];
    const ex = (B[0] - A[0]) / eaveLen;
    const ez = (B[1] - A[1]) / eaveLen;
    const tC = ((Cpt[0] - A[0]) * ex + (Cpt[1] - A[1]) * ez) / eaveLen;
    const tD = ((Dpt[0] - A[0]) * ex + (Dpt[1] - A[1]) * ez) / eaveLen;
    const baseC = lerp2(A, B, tC);
    const run = Math.hypot(Cpt[0] - baseC[0], Cpt[1] - baseC[1]);
    const nxE = (Cpt[0] - baseC[0]) / (run || 1);
    const nxS = (Cpt[1] - baseC[1]) / (run || 1);

    const topAt = (t) => {
      const f = t < tC ? (tC > 1e-6 ? t / tC : 1)
        : t > tD ? (1 - tD > 1e-6 ? (1 - t) / (1 - tD) : 1)
          : 1;
      const base = lerp2(A, B, t);
      return [base[0] + nxE * run * f, roofY + rise * f, base[1] + nxS * run * f];
    };

    const cuts = [0];
    for (let i = 1; i < strips; i++) cuts.push(i / strips);
    if (tC > 0.001 && tC < 0.999) cuts.push(tC);
    if (tD > 0.001 && tD < 0.999 && Math.abs(tD - tC) > 0.001) cuts.push(tD);
    cuts.push(1);
    cuts.sort((a, b) => a - b);

    const unique = [cuts[0]];
    for (let i = 1; i < cuts.length; i++) {
      if (cuts[i] - unique.at(-1) > 1e-4) unique.push(cuts[i]);
    }

    for (let i = 0; i < unique.length - 1; i++) {
      const t0 = unique[i];
      const t1 = unique[i + 1];
      const p0 = lerp2(A, B, t0);
      const p1 = lerp2(A, B, t1);
      const r0 = topAt(t0);
      const r1 = topAt(t1);
      const tint = i % 2 ? C.roofB : C.roofA;
      // Verified upward+outward winding in right-handed (E, Y, S):
      // (p1 - p0) x (r0 - p0) = (+AB) x (+inward + up) => +outward & +Y.
      safeFace(
        block,
        tint,
        es.pt(p0[0], roofY, p0[1]),
        es.pt(p1[0], roofY, p1[1]),
        es.pt(r1[0], r1[1], r1[2]),
        es.pt(r0[0], r0[1], r0[2]),
      );
    }

    const halfRib = 0.024 / eaveLen;
    const ribLift = 0.032;
    for (let i = 1; i < strips; i++) {
      const tm = i / strips;
      const tl = Math.max(0.002, tm - halfRib);
      const tr = Math.min(0.998, tm + halfRib);
      const pL = lerp2(A, B, tl);
      const pR = lerp2(A, B, tr);
      const rL = topAt(tl);
      const rR = topAt(tr);
      safeFace(
        block,
        C.roofRib,
        es.pt(pL[0], roofY + ribLift, pL[1]),
        es.pt(pR[0], roofY + ribLift, pR[1]),
        es.pt(rR[0], rR[1] + ribLift, rR[2]),
        es.pt(rL[0], rL[1] + ribLift, rL[2]),
      );
    }
  }

  const ridgeKit = modelKit(block, (e, y, s) => es.pt(e, y, s));
  const capBar = (a, b) => ridgeKit.beam(C.ridgeCap, a, b, 0.095);

  if (longS && !opts.forceEW) {
    const eMid = (e0 + e1) * 0.5;
    const sA = s0 + hipRun;
    const sB = s1 - hipRun;
    ribbedSlope([e1, s0], [e0, s0], [eMid, sA], [eMid, sA]); // North hip
    ribbedSlope([e0, s1], [e1, s1], [eMid, sB], [eMid, sB]); // South hip
    ribbedSlope([e0, s0], [e0, s1], [eMid, sA], [eMid, sB]); // West slope
    ribbedSlope([e1, s1], [e1, s0], [eMid, sB], [eMid, sA]); // East slope
    if (sB - sA > 0.05) capBar([eMid, topY + 0.035, sA], [eMid, topY + 0.035, sB]);
    capBar([e0, roofY + 0.03, s0], [eMid, topY + 0.035, sA]);
    capBar([e1, roofY + 0.03, s0], [eMid, topY + 0.035, sA]);
    capBar([e0, roofY + 0.03, s1], [eMid, topY + 0.035, sB]);
    capBar([e1, roofY + 0.03, s1], [eMid, topY + 0.035, sB]);
  } else {
    const sMid = (s0 + s1) * 0.5;
    const eA = e0 + hipRun;
    const eB = e1 - hipRun;
    ribbedSlope([e1, s0], [e0, s0], [eB, sMid], [eA, sMid]); // North slope
    ribbedSlope([e0, s1], [e1, s1], [eA, sMid], [eB, sMid]); // South slope
    ribbedSlope([e0, s0], [e0, s1], [eA, sMid], [eA, sMid]); // West hip
    ribbedSlope([e1, s1], [e1, s0], [eB, sMid], [eB, sMid]); // East hip
    if (eB - eA > 0.05) capBar([eA, topY + 0.035, sMid], [eB, topY + 0.035, sMid]);
    capBar([e0, roofY + 0.03, s0], [eA, topY + 0.035, sMid]);
    capBar([e0, roofY + 0.03, s1], [eA, topY + 0.035, sMid]);
    capBar([e1, roofY + 0.03, s0], [eB, topY + 0.035, sMid]);
    capBar([e1, roofY + 0.03, s1], [eB, topY + 0.035, sMid]);
  }
}

// Raised rectangular white rooftop ventilation monitor with recessed dark inset
// perched cleanly over the right (South) single-storey wing's hipped roof ridge.
function buildRoofVentMonitor(es) {
  const e0 = -1.80;
  const e1 = 6.40;
  const s0 = 42.65;
  const s1 = 45.25;
  const baseY = 20.95; // Embeds cleanly below SW roof ridge (21.78 m)
  const sillY = 22.02;
  const insetLo = 22.18;
  const insetHi = 22.96;
  const topY = 23.22;
  const capTop = 23.35;

  // Grounded white monitor base skirt & upper white lintel band.
  es.box(C.ventWhite, e0, e1, baseY, sillY, s0, s1, {
    north: C.ventWhite, south: C.ventShade, east: C.ventShade,
  });
  es.box(C.ventWhite, e0, e1, insetHi, topY, s0, s1, {
    north: C.ventWhite, south: C.ventShade, east: C.ventShade,
  });
  // Crisp sill collar & overhanging light grey flat metal vent cap.
  es.box(C.trimWhite, e0 - 0.05, e1 + 0.05, sillY, insetLo, s0 - 0.05, s1 + 0.05);
  es.box(C.ventCap, e0 - 0.16, e1 + 0.16, topY, capTop, s0 - 0.16, s1 + 0.16, {
    top: C.ridgeCap, bottom: C.soffit,
  });

  // Four crisp white corner piers framing the recessed dark inset on all sides.
  const pier = 0.42;
  for (const [pe0, pe1] of [[e0, e0 + pier], [e1 - pier, e1]]) {
    for (const [ps0, ps1] of [[s0, s0 + pier], [s1 - pier, s1]]) {
      es.box(C.ventWhite, pe0, pe1, insetLo, insetHi, ps0, ps1, {
        south: C.ventShade, east: C.ventShade,
      });
    }
  }
  // Intermediate slender white piers along the long north & south monitor flanks.
  for (const pe of [e0 + 2.75, e0 + 5.45]) {
    es.box(C.ventWhite, pe - 0.14, pe + 0.14, insetLo, insetHi, s0, s0 + 0.24);
    es.box(C.ventShade, pe - 0.14, pe + 0.14, insetLo, insetHi, s1 - 0.24, s1);
  }

  // Deeply recessed matte dark charcoal inset cavity core + louver slats.
  const rec = 0.18;
  es.box(C.ventInset, e0 + rec, e1 - rec, insetLo, insetHi, s0 + rec, s1 - rec);

  // Horizontal dark louver blades tucked inside the recessed inset cavity.
  for (let i = 1; i <= 4; i++) {
    const y = insetLo + ((insetHi - insetLo) * i) / 5;
    // West (-E) & East (+E) faces
    es.box(C.ventSlat, e0 + 0.08, e0 + rec + 0.02, y - 0.018, y + 0.018, s0 + pier, s1 - pier);
    es.box(C.ventSlat, e1 - rec - 0.02, e1 - 0.08, y - 0.018, y + 0.018, s0 + pier, s1 - pier);
    // North (-S, court-facing) & South (+S) faces
    es.box(C.ventSlat, e0 + pier, e1 - pier, y - 0.018, y + 0.018, s0 + 0.08, s0 + rec + 0.02);
    es.box(C.ventSlat, e0 + pier, e1 - pier, y - 0.018, y + 0.018, s1 - rec - 0.02, s1 - 0.08);
  }
}

export function animalScience(spec) {
  if (spec?.building?.id !== ANIMAL_SCIENCE_ID) return false;
  const { block, ring, bottom, ground } = spec;
  const es = makeESFrame(block, ring);

  // 1) All 14 surveyed perimeter walls (verbatim corners) + interior step cheeks.
  buildPerimeterWalls(block, ring, es, ground, bottom);

  // 2) Flat-roofed entry porch on recessed central entry v4->v5 + straight asphalt walk.
  buildFlatEntryPorch(es, ground, bottom);
  buildStraightAsphaltWalk(block, es, ground);

  // 3) Wide light grey standing-seam metal hipped roofs across terraced wings:
  //    - NW Front Wing (Left building; wide 0.82 m west eave covers both
  //      quarantined OSM 11886966218 and synthetic eave check outside v6->v7).
  ribbedHipRoof(block, es, -0.82, 11.15, -0.82, 26.42, LEVEL.nwEave, 2.20, 0.78);

  //    - SW Front Wing (Right building; wide eave stays clear of OSM 11886966216
  //      at s = 35.94 while reading as a broad low horizontal hipped roof).
  ribbedHipRoof(block, es, -5.86, 11.20, 36.58, 51.78, LEVEL.swEave, 2.45, 0.78, { forceEW: true });

  //    - SW Court Shoulder (stepped bay v2->v4 tying seamlessly into SW Front Wing;
  //      +0.02 m eave offset avoids coplanar soffit overlap and tucks south eave inside attic).
  ribbedHipRoof(block, es, 4.93, 11.05, 30.58, 37.50, LEVEL.swEave + 0.02, 1.50, 0.74);

  //    - Central Spine connector behind the lower flat entry porch.
  ribbedHipRoof(block, es, 9.95, 16.40, 14.45, 51.78, LEVEL.spineEave, 1.55, 0.76);

  //    - Uphill east terraced rear wings (inferred single-storey continuations).
  ribbedHipRoof(block, es, 10.05, 25.60, -0.82, 15.80, LEVEL.neMidEave, 2.15, 0.80);
  ribbedHipRoof(block, es, 24.65, 40.62, -0.82, 15.80, LEVEL.neEastEave, 2.15, 0.80);
  ribbedHipRoof(block, es, 15.10, 27.90, 34.00, 51.80, LEVEL.seMidEave, 2.15, 0.80);
  ribbedHipRoof(block, es, 26.95, 40.18, 34.00, 51.80, LEVEL.seEastEave, 2.15, 0.80);

  // 4) Raised rectangular white vent and dark inset over the right (South) building.
  buildRoofVentMonitor(es);

  return true;
}
