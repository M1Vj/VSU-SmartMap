// Dedicated street-facing model for ISRDS (Institute of Strategic Research and
// Development Studies, OSM way b-191787000, SmartMap pin 10.74477, 124.79408).
//
// Reference & courtyard composition:
// - Published SmartMap ISRDS photo looks SSE (+V) across a broad worn concrete
//   courtyard (filling the bottom ~42% of the view, south of service road
//   r-896491527 with no road or grass stripe crossing the court) into the
//   stepped courtyard formed by surveyed edges 1->2, 2->3, and 3->4:
//   * Right projecting wing (West block, edges 1->2 & 2->3, projecting 4.89 m
//     ahead of edge 3->4) looms close on the right with a cream soffit and
//     triangular corner return, concrete veranda columns, high dark ribbon
//     louvers, and an outside washbasin on the courtyard wall.
//   * Middle low recessed signed entrance (recessed into edge 3->4 between the
//     two wings, u = 19.85..26.00) with a lower silver ribbed hipped lobby roof,
//     white fascia + compact ISRDS sign, deeply set dark-green glazed doors &
//     sidelights, a dark open walkway on the left (+U) side of the glazed
//     panels, and potted leafy plants lining the right (-U) side.
//   * Left wing (East block, edge 3->4 u = 26.00..43.16, set 4.89 m farther
//     back than the right wing) presenting an angled silver hipped roof facing
//     the camera, a single narrow ribbon of windows, exterior cooling unit, and
//     messy bushes and flowers along its base.
//   * Separate shallow gabled carport b-1059336711 ("Parking", individually
//     modeled in isrds-parking.js at u = 27.32..34.14, v = -1.81..2.30) sits
//     untouched on the left edge, with >= 1.30 m clearance from all ISRDS mesh
//     vertices.
//
// Survey fidelity & estimated details:
// - All 10 surveyed footprint vertices ring[0]..ring[9] are preserved verbatim.
// - Single-storey eave height (~3.65 m above front floor; OSM lists 2 levels /
//   8 m proxy), lower lobby soffit (+2.68 m) & ridge (+4.06 m), recess depth
//   (3.3 m inside edge 3->4; dark walkway continuing inside to v = 12.2 m),
//   cream veranda soffit/triangular return, column rhythm, outside washbasin,
//   narrow window strip, AC placements, potted plants, messy shrubs/flowers,
//   and compact fascia sign are photo-informed estimates.
import * as THREE from 'three';
import { modelKit } from './model-kit.js';

const WALL_BEIGE = 0xd6d0c3;
const WALL_CREAM = 0xe5dfd0;
const WALL_SHADE = 0xc3bdb0;
const PLINTH = 0x99958b;
const STONE_TRIM = 0xb8b2a5;
const COURT_A = 0xbcb7ab;
const COURT_B = 0xb3aea2;
const COURT_WORN = 0xa7a398;
const COURT_LIGHT = 0xc6c1b5;
const JOINT = 0x837f76;
const WHITE_FASCIA = 0xf6f4ec;
const SOFFIT = 0xc7c3b8;
const SOFFIT_CREAM = 0xf2ecdc;
const SOFFIT_SHADE = 0xe2dac7;
const COL_CREAM = 0xe9e4d7;
const COL_BASE = 0xb6b1a5;
const ROOF_A = 0xc7d0d3;
const ROOF_B = 0xbbc5c9;
const ROOF_RIB = 0x8d999f;
const RIDGE_CAP = 0xdbe2e4;
const GUTTER = 0x9aa4a9;
const LOUVER_BACK = 0x1e2729;
const LOUVER_FRAME = 0x2a3335;
const LOUVER_SLAT = 0x455154;
const LOUVER_SILL = 0xe7e2d6;
const DOOR_GREEN = 0x1e4a38;
const DOOR_DARK = 0x143528;
const DOOR_GLASS = 0x204d46; // Triggers Block.face subtle sky-to-sill glass shading.
const HANDLE = 0xd3dadc;
const WALK_DARK = 0x171b19;
const WALK_WALL = 0x282d2a;
const WALK_CEIL = 0x222624;
const WALK_FLOOR = 0x56554f;
const BASIN_WHITE = 0xf3f2ec;
const BASIN_BOWL = 0xcfd3cf;
const TILE_SPLASH = 0xe2e6e1;
const CHROME = 0xc8d0d4;
const PIPE_GREY = 0x6b7275;
const AC_BODY = 0xe4e2da;
const AC_GRILLE = 0x283133;
const AC_SLAT = 0x7b8588;
const AC_BRACKET = 0x565f63;
const SOIL = 0x4e4033;
const POT_TERRA = 0xb36c49;
const POT_STONE = 0xc5bfb2;
const LEAF_DARK = 0x2d572e;
const LEAF_MID = 0x437336;
const LEAF_BRIGHT = 0x5e8e3d;
const LEAF_SUN = 0x79a248;
const FLOWER_RED = 0xcf3e3b;
const FLOWER_PINK = 0xd96b82;
const FLOWER_GOLD = 0xe0b238;
const FLOWER_WHITE = 0xf3efe2;

// Five-column bitmap glyphs for the compact lobby fascia sign ("ISRDS").
const GLYPHS = {
  I: [14, 4, 4, 4, 4, 4, 14],
  S: [15, 16, 16, 14, 1, 1, 30],
  R: [30, 17, 17, 30, 20, 18, 17],
  D: [28, 18, 17, 17, 17, 18, 28],
};

function safeFace(block, color, ...points) {
  const distinct = points.filter((pt, i) => {
    const prev = points.at(i - 1);
    return Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-4;
  });
  if (distinct.length >= 3) block.face(color, ...distinct);
}

// Emit an axis-aligned solid box in the (U, Y, V) building frame where
// U = ENE, Y = Up, V = SSE (so U x V = -Y, V x U = +Y, (-V) x Y = +U, (-U) x Y = -V).
function makeUVHelpers(block, fromUV) {
  const pt = (u, y, v) => {
    const [x, z] = fromUV(u, v);
    return [x, y, z];
  };
  // Outward faces with verified FrontSide CCW winding in world right-handed XYZ:
  // -V (NNW, facing courtyard camera): (-U) x (+Y) = -V
  const faceNegV = (c, u0, u1, y0, y1, v) =>
    block.face(c, pt(u1, y0, v), pt(u0, y0, v), pt(u0, y1, v), pt(u1, y1, v));
  // +V (SSE, facing rear): (+U) x (+Y) = +V
  const facePosV = (c, u0, u1, y0, y1, v) =>
    block.face(c, pt(u0, y0, v), pt(u1, y0, v), pt(u1, y1, v), pt(u0, y1, v));
  // +U (ENE, Right Wing courtyard flank facing left wing): (-V) x (+Y) = +U
  const facePosU = (c, v0, v1, y0, y1, u) =>
    block.face(c, pt(u, y0, v1), pt(u, y0, v0), pt(u, y1, v0), pt(u, y1, v1));
  // -U (WSW, Left Wing inner cheek facing right wing): (+V) x (+Y) = -U
  const faceNegU = (c, v0, v1, y0, y1, u) =>
    block.face(c, pt(u, y0, v0), pt(u, y0, v1), pt(u, y1, v1), pt(u, y1, v0));
  // +Y (Up): (+V) x (+U) = +Y
  const facePosY = (c, u0, u1, v0, v1, y) =>
    block.face(c, pt(u0, y, v0), pt(u0, y, v1), pt(u1, y, v1), pt(u1, y, v0));
  // -Y (Down, soffit underside): (+U) x (+V) = -Y
  const faceNegY = (c, u0, u1, v0, v1, y) =>
    block.face(c, pt(u0, y, v0), pt(u1, y, v0), pt(u1, y, v1), pt(u0, y, v1));

  function box(c, u0, u1, y0, y1, v0, v1) {
    faceNegV(c, u0, u1, y0, y1, v0);
    facePosV(c, u0, u1, y0, y1, v1);
    faceNegU(c, v0, v1, y0, y1, u0);
    facePosU(c, v0, v1, y0, y1, u1);
    facePosY(c, u0, u1, v0, v1, y1);
    faceNegY(c, u0, u1, v0, v1, y0);
  }
  const kit = (cu = 0, baseY = 0, cv = 0) =>
    modelKit(block, (u, y, v) => pt(cu + u, baseY + y, cv + v));

  return { pt, faceNegV, facePosV, facePosU, faceNegU, facePosY, faceNegY, box, kit };
}

// Local wall frame along a CCW edge a->b: x runs left-to-right as seen from
// outside (from b to a), y is world elevation, d > 0 faces outdoors.
function elevation(block, a, b, ground) {
  const width = a.distanceTo(b);
  const u = a.clone().sub(b).normalize();
  const at = (x, y, d = 0) => [b.x + u.x * x - u.y * d, y, b.y + u.y * x + u.x * d];
  const grade = (x, d = 0) => {
    const [px, , pz] = at(x, 0, d);
    return ground(px, pz);
  };
  function rect(color, l, r, lo, hi, front = 0, back) {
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
  const kit = (cx, baseY, cd = 0) =>
    modelKit(block, (x, y, z) => at(cx + x, baseY + y, cd + z));
  return { block, width, at, grade, rect, kit };
}

function drawSignTextUV(uv, text, centerU, baseY, unit, color, vFront, vBack) {
  // Looking +V (SSE), screen left is +U and screen right is -U, so text runs from
  // larger U (left) to smaller U (right).
  const totalW = (6 * text.length - 1) * unit;
  const startU = centerU + totalW / 2;
  [...text].forEach((ch, ci) => {
    const rows = GLYPHS[ch];
    if (!rows) return;
    rows.forEach((bits, ri) => {
      const y = baseY + (6 - ri) * unit;
      for (let col = 0; col < 5; col++) {
        if (!(bits & (16 >> col))) continue;
        const left = col;
        while (col < 4 && (bits & (8 >> col))) col++;
        const uHigh = startU - (6 * ci + left) * unit;
        const uLow = startU - (6 * ci + col + 1) * unit;
        uv.box(color, uLow, uHigh, y, y + unit, vFront, vBack);
      }
    });
  });
}

// Long high dark louver ribbon window set into a local elevation frame at depth `d`.
function louverRibbon(rect, l, r, sillY, headY, d = 0) {
  const span = r - l;
  if (span < 0.65) return;
  const panes = Math.max(1, Math.round(span / 1.05));
  const pitch = span / panes;
  const blades = Math.max(5, Math.round((headY - sillY) / 0.145));

  rect(LOUVER_FRAME, l - 0.055, r + 0.055, sillY - 0.05, headY + 0.055, d + 0.055, d);
  rect(LOUVER_BACK, l, r, sillY, headY, d + 0.06);
  rect(LOUVER_SILL, l - 0.09, r + 0.09, sillY - 0.105, sillY - 0.045, d + 0.14, d);
  rect(WHITE_FASCIA, l - 0.07, r + 0.07, headY + 0.055, headY + 0.105, d + 0.10, d);

  for (let i = 1; i < blades; i++) {
    const y = sillY + (headY - sillY) * i / blades;
    rect(i % 2 ? LOUVER_SLAT : 0x374245, l + 0.02, r - 0.02, y - 0.018, y + 0.024, d + 0.092, d + 0.062);
  }
  for (let i = 0; i <= panes; i++) {
    const x = l + i * pitch;
    rect(LOUVER_FRAME, x - 0.03, x + 0.03, sillY, headY, d + 0.105, d + 0.06);
  }
}

// Single narrow horizontal ribbon of windows on a -V (NNW) wall in UV coordinates.
function narrowWindowRibbonUV(uv, u0, u1, sillY, headY, vWall) {
  const span = u1 - u0;
  if (span < 0.7) return;
  const panes = Math.max(2, Math.round(span / 0.92));
  const pitch = span / panes;
  const blades = Math.max(4, Math.round((headY - sillY) / 0.14));

  // Perimeter frame, recessed dark glass/louver backing, crisp white sill & head drip.
  uv.box(LOUVER_FRAME, u0 - 0.05, u1 + 0.05, sillY - 0.045, headY + 0.05, vWall - 0.06, vWall + 0.01);
  uv.faceNegV(DOOR_GLASS, u0, u1, sillY, headY, vWall - 0.065);
  uv.box(LOUVER_SILL, u0 - 0.09, u1 + 0.09, sillY - 0.10, sillY - 0.04, vWall - 0.14, vWall + 0.01);
  uv.box(WHITE_FASCIA, u0 - 0.07, u1 + 0.07, headY + 0.045, headY + 0.095, vWall - 0.11, vWall + 0.01);

  for (let i = 1; i < blades; i++) {
    const y = sillY + (headY - sillY) * i / blades;
    uv.box(i % 2 ? LOUVER_SLAT : 0x364346, u0 + 0.02, u1 - 0.02, y - 0.014, y + 0.018, vWall - 0.088, vWall - 0.062);
  }
  for (let i = 0; i <= panes; i++) {
    const u = u0 + i * pitch;
    uv.box(LOUVER_FRAME, u - 0.028, u + 0.028, sillY, headY, vWall - 0.102, vWall - 0.06);
  }
}

// Ribbon louver on a +U (ENE) courtyard wall in UV coordinates (Right Projecting Wing).
function louverRibbonPosU(uv, v0, v1, sillY, headY, uWall) {
  const span = v1 - v0;
  if (span < 0.7) return;
  const panes = Math.max(2, Math.round(span / 0.96));
  const pitch = span / panes;
  const blades = Math.max(5, Math.round((headY - sillY) / 0.145));

  uv.box(LOUVER_FRAME, uWall - 0.01, uWall + 0.06, sillY - 0.05, headY + 0.055, v0 - 0.055, v1 + 0.055);
  uv.facePosU(LOUVER_BACK, v0, v1, sillY, headY, uWall + 0.065);
  uv.box(LOUVER_SILL, uWall - 0.01, uWall + 0.14, sillY - 0.105, sillY - 0.045, v0 - 0.09, v1 + 0.09);
  uv.box(WHITE_FASCIA, uWall - 0.01, uWall + 0.10, headY + 0.055, headY + 0.105, v0 - 0.07, v1 + 0.07);

  for (let i = 1; i < blades; i++) {
    const y = sillY + (headY - sillY) * i / blades;
    uv.box(i % 2 ? LOUVER_SLAT : 0x374245, uWall + 0.064, uWall + 0.095, y - 0.018, y + 0.024, v0 + 0.02, v1 - 0.02);
  }
  for (let i = 0; i <= panes; i++) {
    const v = v0 + i * pitch;
    uv.box(LOUVER_FRAME, uWall + 0.06, uWall + 0.108, sillY, headY, v - 0.03, v + 0.03);
  }
}

// Exterior wall-mounted air-conditioner / cooling unit in local elevation frame.
function airConditioner(rect, cx, baseY, d = 0) {
  const l = cx - 0.44;
  const r = cx + 0.44;
  const top = baseY + 0.56;
  rect(AC_BODY, l, r, baseY, top, d + 0.36, d);
  rect(AC_GRILLE, l + 0.06, r - 0.24, baseY + 0.07, top - 0.07, d + 0.375);
  for (let i = 1; i <= 5; i++) {
    const y = baseY + 0.07 + (top - baseY - 0.14) * i / 6;
    rect(AC_SLAT, l + 0.07, r - 0.25, y - 0.012, y + 0.014, d + 0.39);
  }
  rect(0xd4d1c7, r - 0.21, r - 0.05, baseY + 0.07, top - 0.07, d + 0.372);
  rect(AC_GRILLE, r - 0.18, r - 0.08, baseY + 0.34, top - 0.12, d + 0.382);
  for (const bx of [l + 0.12, r - 0.12]) {
    rect(AC_BRACKET, bx - 0.03, bx + 0.03, baseY - 0.07, baseY, d + 0.34, d);
    rect(AC_BRACKET, bx - 0.025, bx + 0.025, baseY - 0.24, baseY - 0.05, d + 0.07, d);
  }
}

// Exterior wall-mounted cooling unit facing -V (NNW) in UV coordinates (Left Wing).
function coolingUnitNegV(uv, cu, baseY, vWall) {
  const u0 = cu - 0.46;
  const u1 = cu + 0.46;
  const top = baseY + 0.58;
  const vFront = vWall - 0.38;
  uv.box(AC_BODY, u0, u1, baseY, top, vFront, vWall + 0.01);
  uv.faceNegV(AC_GRILLE, u0 + 0.24, u1 - 0.06, baseY + 0.07, top - 0.07, vFront - 0.012);
  for (let i = 1; i <= 5; i++) {
    const y = baseY + 0.07 + (top - baseY - 0.14) * i / 6;
    uv.box(AC_SLAT, u0 + 0.25, u1 - 0.07, y - 0.012, y + 0.014, vFront - 0.026, vFront - 0.008);
  }
  uv.faceNegV(0xd4d1c7, u0 + 0.05, u0 + 0.21, baseY + 0.07, top - 0.07, vFront - 0.01);
  uv.faceNegV(AC_GRILLE, u0 + 0.08, u0 + 0.18, baseY + 0.34, top - 0.12, vFront - 0.018);
  for (const bu of [u0 + 0.12, u1 - 0.12]) {
    uv.box(AC_BRACKET, bu - 0.03, bu + 0.03, baseY - 0.07, baseY, vFront + 0.02, vWall);
    uv.box(AC_BRACKET, bu - 0.025, bu + 0.025, baseY - 0.26, baseY - 0.05, vWall - 0.08, vWall);
  }
}

// Outside hand-washing basin mounted on Right Projecting Wing's +U courtyard wall.
function outsideWashbasinPosU(uv, uWall, cv, floorY) {
  const rimY = floorY + 0.84;
  const v0 = cv - 0.34;
  const v1 = cv + 0.34;
  // Ceramic tiled splashback panel on the veranda wall behind the basin.
  uv.box(TILE_SPLASH, uWall - 0.01, uWall + 0.04, floorY + 0.72, floorY + 1.48, v0 - 0.08, v1 + 0.08);
  uv.box(STONE_TRIM, uWall - 0.01, uWall + 0.055, floorY + 1.46, floorY + 1.50, v0 - 0.09, v1 + 0.09);
  // Subtle framed wall mirror / dispenser above the backsplash.
  uv.box(LOUVER_FRAME, uWall + 0.035, uWall + 0.065, floorY + 1.06, floorY + 1.42, cv - 0.22, cv + 0.22);
  uv.facePosU(DOOR_GLASS, cv - 0.19, cv + 0.19, floorY + 1.09, floorY + 1.39, uWall + 0.07);
  // Moulded white concrete/ceramic basin apron & recessed bowl rim.
  uv.box(BASIN_WHITE, uWall, uWall + 0.44, rimY - 0.18, rimY, v0, v1);
  uv.box(BASIN_WHITE, uWall, uWall + 0.46, rimY - 0.045, rimY + 0.025, v0 - 0.02, v1 + 0.02);
  // Recessed inner basin bowl surface & dark drain eye.
  uv.facePosY(BASIN_BOWL, uWall + 0.08, uWall + 0.39, v0 + 0.06, v1 - 0.06, rimY + 0.028);
  uv.facePosY(LOUVER_BACK, uWall + 0.20, uWall + 0.27, cv - 0.035, cv + 0.035, rimY + 0.032);
  // Twin concrete support brackets + vertical drain trap pipe below basin.
  for (const bv of [v0 + 0.08, v1 - 0.08]) {
    uv.box(WALL_SHADE, uWall, uWall + 0.36, floorY + 0.50, rimY - 0.18, bv - 0.035, bv + 0.035);
  }
  uv.box(PIPE_GREY, uWall + 0.17, uWall + 0.25, floorY + 0.02, rimY - 0.18, cv - 0.04, cv + 0.04);
  uv.box(PIPE_GREY, uWall, uWall + 0.23, floorY + 0.28, floorY + 0.36, cv - 0.035, cv + 0.035);
  // Chrome gooseneck faucet & tap lever rising from the back ledge.
  uv.box(CHROME, uWall + 0.05, uWall + 0.11, rimY + 0.02, rimY + 0.24, cv - 0.025, cv + 0.025);
  uv.box(CHROME, uWall + 0.07, uWall + 0.23, rimY + 0.20, rimY + 0.25, cv - 0.022, cv + 0.022);
  uv.box(CHROME, uWall + 0.19, uWall + 0.24, rimY + 0.14, rimY + 0.21, cv - 0.022, cv + 0.022);
}

// Potted tropical leafy plant placed in a UV modelKit frame (y=0 at floor).
function pottedPlantUV(uv, u, floorY, v, scale = 1, seed = 0, terra = true) {
  const kit = uv.kit(u, floorY, v);
  const potR = 0.21 * scale;
  const potH = 0.34 * scale;
  const potColor = terra ? POT_TERRA : POT_STONE;
  const rimColor = terra ? 0xc67c57 : WHITE_FASCIA;
  kit.cyl(potColor, 0, potH * 0.46, 0, potR * 0.86, potH * 0.92);
  kit.cyl(rimColor, 0, potH * 0.95, 0, potR * 1.04, potH * 0.12);
  kit.cyl(SOIL, 0, potH * 0.99, 0, potR * 0.88, 0.025);

  const fronds = 8;
  const palette = [LEAF_DARK, LEAF_MID, LEAF_BRIGHT, LEAF_SUN];
  for (let i = 0; i < fronds; i++) {
    const a = seed * 1.37 + i * (Math.PI * 2 / fronds) + 0.15 * Math.sin(i * 2.3 + seed);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const reach = (0.37 + 0.10 * Math.sin(i * 3.1 + seed)) * scale;
    const height = (0.50 + 0.18 * (i % 3) / 2) * scale;
    const width = 0.115 * scale;
    const root = [ca * 0.03 * scale, potH + 0.01, sa * 0.03 * scale];
    const mid = [ca * reach * 0.56, potH + height * 0.78, sa * reach * 0.56];
    const tip = [ca * reach, potH + height * 0.54, sa * reach];
    const left = [mid[0] - sa * width, mid[1] - 0.035 * scale, mid[2] + ca * width];
    const right = [mid[0] + sa * width, mid[1] - 0.035 * scale, mid[2] - ca * width];
    kit.face(palette[i % palette.length], root, left, tip);
    kit.face(palette[(i + 1) % palette.length], root, tip, right);
    // Double-sided frond undersides so foliage never vanishes from oblique angles.
    kit.face(palette[(i + 2) % palette.length], root, tip, left);
    kit.face(palette[(i + 3) % palette.length], root, right, tip);
  }
  for (let j = 0; j < 3; j++) {
    const a = seed + j * 2.1;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const h = (0.58 + 0.09 * j) * scale;
    const p0 = [0, potH + 0.02, 0];
    const p1 = [ca * 0.07 * scale - sa * 0.06 * scale, potH + h * 0.65, sa * 0.07 * scale + ca * 0.06 * scale];
    const p2 = [ca * 0.12 * scale, potH + h, sa * 0.12 * scale];
    kit.face(LEAF_BRIGHT, p0, p1, p2);
    kit.face(LEAF_MID, p0, p2, p1);
  }
}

// Messy organic bushes and tropical flower clusters along the Left Wing base.
function messyBushesAndFlowersUV(uv, fromUV, ground, uStart, uEnd, vWall) {
  const foliage = [LEAF_DARK, LEAF_MID, LEAF_BRIGHT, LEAF_SUN];
  const blooms = [FLOWER_RED, FLOWER_PINK, FLOWER_GOLD, FLOWER_WHITE];
  const clumps = [
    { u: uStart + 0.42, v: vWall - 0.46, r: 0.46, h: 0.88, seed: 1.1, flower: 0 },
    { u: uStart + 1.05, v: vWall - 0.56, r: 0.54, h: 1.08, seed: 2.3, flower: 1 },
    { u: uStart + 1.78, v: vWall - 0.44, r: 0.44, h: 0.72, seed: 3.7, flower: 2 },
    { u: uStart + 2.48, v: vWall - 0.62, r: 0.58, h: 1.16, seed: 4.9, flower: 0 },
    { u: uStart + 3.22, v: vWall - 0.48, r: 0.48, h: 0.82, seed: 6.2, flower: 3 },
    { u: uStart + 3.95, v: vWall - 0.58, r: 0.52, h: 0.98, seed: 7.4, flower: 1 },
    { u: uStart + 4.78, v: vWall - 0.46, r: 0.46, h: 0.76, seed: 8.8, flower: 2 },
    { u: uStart + 5.65, v: vWall - 0.54, r: 0.54, h: 1.04, seed: 10.1, flower: 0 },
    { u: uStart + 6.52, v: vWall - 0.44, r: 0.45, h: 0.84, seed: 11.5, flower: 1 },
  ];

  // Low dark earth mulching mound hugging natural grade beneath the messy shrubs.
  for (let i = 0; i < 6; i++) {
    const ua = uStart + (uEnd - uStart) * i / 6;
    const ub = uStart + (uEnd - uStart) * (i + 1) / 6;
    const [mx, mz] = fromUV((ua + ub) / 2, vWall - 0.48);
    const baseY = ground(mx, mz);
    uv.box(SOIL, ua, ub, baseY - 0.08, baseY + 0.09, vWall - 0.94, vWall - 0.02);
  }

  for (const c of clumps) {
    if (c.u > uEnd - 0.15) continue;
    const [cx, cz] = fromUV(c.u, c.v);
    const baseY = ground(cx, cz) + 0.04;
    const kit = uv.kit(c.u, baseY, c.v);
    const stems = 11;
    for (let i = 0; i < stems; i++) {
      const a = c.seed + i * 2.39996 + 0.18 * Math.sin(i * 1.9 + c.seed);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const reach = c.r * (0.55 + 0.52 * ((i * 7 + Math.round(c.seed * 3)) % 5) / 4);
      const height = c.h * (0.48 + 0.56 * ((i * 5 + Math.round(c.seed * 2)) % 6) / 5);
      const w = 0.135;
      const root = [ca * 0.04, 0, sa * 0.04];
      const mid = [ca * reach * 0.54, height * 0.82, sa * reach * 0.54];
      const tip = [ca * reach, height * 0.58 + 0.12 * Math.sin(i + c.seed), sa * reach];
      const lft = [mid[0] - sa * w, mid[1] - 0.04, mid[2] + ca * w];
      const rgt = [mid[0] + sa * w, mid[1] - 0.04, mid[2] - ca * w];
      const colA = foliage[(i + Math.floor(c.seed)) % foliage.length];
      const colB = foliage[(i + 1 + Math.floor(c.seed)) % foliage.length];
      kit.face(colA, root, lft, tip);
      kit.face(colB, root, tip, rgt);
      kit.face(colB, root, tip, lft);
      kit.face(colA, root, rgt, tip);

      // Irregular flower clusters perched on outer/upper branches.
      if (i % 3 === 0) {
        const fc = blooms[(c.flower + i) % blooms.length];
        const fx = tip[0] * 0.78;
        const fy = Math.max(0.24, tip[1] + 0.04);
        const fz = tip[2] * 0.78;
        const br = 0.075;
        for (let p = 0; p < 3; p++) {
          const pa = a + p * (Math.PI * 2 / 3);
          const p0 = [fx, fy + br * 0.45, fz];
          const p1 = [fx + Math.cos(pa) * br, fy - br * 0.25, fz + Math.sin(pa) * br];
          const p2 = [fx + Math.cos(pa + 1.1) * br, fy - br * 0.1, fz + Math.sin(pa + 1.1) * br];
          kit.face(fc, p0, p1, p2);
          kit.face(fc, p0, p2, p1);
        }
      }
    }
  }
}

// Recessed dark green glazed double doors with flanking sidelights and transom,
// facing -V (NNW, toward the courtyard camera) in UV coordinates.
function glazedEntryDoorsUV(uv, u0, u1, baseY, doorH, vWall) {
  const cu = (u0 + u1) / 2;
  const topY = baseY + doorH;
  const transomY = baseY + 2.12;
  const leafW = 0.92;

  // Outer dark green aluminum perimeter frame & shadow backing.
  uv.box(DOOR_DARK, u0, u1, baseY, topY, vWall - 0.04, vWall + 0.05);
  uv.box(DOOR_GREEN, u0 + 0.05, u1 - 0.05, baseY, topY - 0.04, vWall - 0.065, vWall - 0.02);

  // Full-width glazed upper transom band.
  uv.faceNegV(DOOR_GLASS, u0 + 0.09, u1 - 0.09, transomY + 0.06, topY - 0.09, vWall - 0.075);
  uv.box(DOOR_GREEN, u0 + 0.06, u1 - 0.06, transomY - 0.03, transomY + 0.06, vWall - 0.095, vWall - 0.05);

  // Central glazed double doors (left = +U, right = -U).
  for (const s of [-1, 1]) {
    const dl = s < 0 ? cu - leafW : cu + 0.035;
    const dr = s < 0 ? cu - 0.035 : cu + leafW;
    uv.box(DOOR_GREEN, dl, dr, baseY + 0.03, transomY - 0.03, vWall - 0.088, vWall - 0.05);
    uv.faceNegV(DOOR_GLASS, dl + 0.09, dr - 0.09, baseY + 0.54, transomY - 0.13, vWall - 0.096);
    uv.faceNegV(DOOR_DARK, dl + 0.08, dr - 0.08, baseY + 0.05, baseY + 0.48, vWall - 0.092);
    const hu = cu + s * 0.135;
    uv.box(HANDLE, hu - 0.022, hu + 0.022, baseY + 0.88, baseY + 1.38, vWall - 0.145, vWall - 0.095);
  }
  uv.box(DOOR_DARK, cu - 0.035, cu + 0.035, baseY, topY, vWall - 0.105, vWall - 0.05);

  // Flanking glazed sidelights with dark green lower spandrel panels.
  for (const [sl, sr] of [[u0 + 0.09, cu - leafW - 0.07], [cu + leafW + 0.07, u1 - 0.09]]) {
    if (sr - sl < 0.30) continue;
    uv.box(DOOR_GREEN, sl - 0.035, sr + 0.035, baseY + 0.03, transomY - 0.03, vWall - 0.078, vWall - 0.04);
    uv.faceNegV(DOOR_GLASS, sl + 0.05, sr - 0.05, baseY + 0.74, transomY - 0.10, vWall - 0.088);
    uv.faceNegV(DOOR_DARK, sl + 0.045, sr - 0.045, baseY + 0.05, baseY + 0.68, vWall - 0.084);
    uv.box(DOOR_GREEN, sl + 0.03, sr - 0.03, baseY + 0.68, baseY + 0.75, vWall - 0.095, vWall - 0.07);
  }
}

// Recessed dark green glazed door in a local elevation frame (rear service notch).
function glazedServiceDoor(rect, cx, baseY, doorH, totalW, d) {
  const half = totalW / 2;
  const l = cx - half;
  const r = cx + half;
  const topY = baseY + doorH;
  const transomY = baseY + 1.98;
  rect(DOOR_DARK, l, r, baseY, topY, d + 0.04, d - 0.04);
  rect(DOOR_GREEN, l + 0.05, r - 0.05, baseY, topY - 0.04, d + 0.065, d + 0.02);
  rect(DOOR_GLASS, l + 0.09, r - 0.09, transomY + 0.05, topY - 0.08, d + 0.075);
  rect(DOOR_GREEN, l + 0.06, r - 0.06, transomY - 0.03, transomY + 0.05, d + 0.09, d + 0.05);
  rect(DOOR_GLASS, l + 0.12, r - 0.12, baseY + 0.56, transomY - 0.12, d + 0.088);
  rect(DOOR_DARK, l + 0.10, r - 0.10, baseY + 0.05, baseY + 0.50, d + 0.085);
  rect(DOOR_DARK, cx - 0.03, cx + 0.03, baseY, topY, d + 0.095, d + 0.05);
}

// Emit a single silver ribbed hipped roof block in the (U, Y, V) campus frame.
function ribbedHipRoof(
  block,
  fromUV,
  u0,
  u1,
  v0,
  v1,
  eaveY,
  fasciaH,
  rise,
  ribPitch = 0.68,
  soffitColor = SOFFIT,
) {
  const W = u1 - u0;
  const D = v1 - v0;
  const roofY = eaveY + fasciaH;
  const topY = roofY + rise;
  const s = Math.min(W, D) / 2;
  const longV = D >= W;

  const p = (u, y, v) => {
    const [x, z] = fromUV(u, v);
    return [x, y, z];
  };

  // Eave soffit underside (facing down -Y).
  block.face(soffitColor, p(u0, eaveY, v0), p(u1, eaveY, v0), p(u1, eaveY, v1), p(u0, eaveY, v1));

  // Crisp white fascia around all four eave edges + thin top gutter flashing.
  const fasciaEdges = [
    [u1, v0, u0, v0], // NNW (-V)
    [u0, v1, u1, v1], // SSE (+V)
    [u0, v0, u0, v1], // WSW (-U)
    [u1, v1, u1, v0], // ENE (+U)
  ];
  for (const [ua, va, ub, vb] of fasciaEdges) {
    block.face(WHITE_FASCIA, p(ua, eaveY, va), p(ub, eaveY, vb), p(ub, roofY, vb), p(ua, roofY, va));
    block.face(GUTTER, p(ua, roofY, va), p(ub, roofY, vb), p(ub, roofY + 0.045, vb), p(ua, roofY + 0.045, va));
  }

  function ribbedSlope(A, B, C, D) {
    const eaveLen = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const strips = Math.max(4, Math.round(eaveLen / ribPitch));
    const lerp2 = (q0, q1, t) => [q0[0] + (q1[0] - q0[0]) * t, q0[1] + (q1[1] - q0[1]) * t];
    const ex = (B[0] - A[0]) / eaveLen;
    const ez = (B[1] - A[1]) / eaveLen;
    const tC = ((C[0] - A[0]) * ex + (C[1] - A[1]) * ez) / eaveLen;
    const tD = ((D[0] - A[0]) * ex + (D[1] - A[1]) * ez) / eaveLen;
    const run = Math.hypot(
      C[0] - (A[0] + tC * (B[0] - A[0])),
      C[1] - (A[1] + tC * (B[1] - A[1])),
    );
    const nxU = (C[0] - (A[0] + tC * (B[0] - A[0]))) / (run || 1);
    const nxV = (C[1] - (A[1] + tC * (B[1] - A[1]))) / (run || 1);

    const topAt = (t) => {
      const f = t < tC ? (tC > 1e-6 ? t / tC : 1)
        : t > tD ? (1 - tD > 1e-6 ? (1 - t) / (1 - tD) : 1)
          : 1;
      const base = lerp2(A, B, t);
      return [base[0] + nxU * run * f, roofY + rise * f, base[1] + nxV * run * f];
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
      const e0 = lerp2(A, B, t0);
      const e1 = lerp2(A, B, t1);
      const r0 = topAt(t0);
      const r1 = topAt(t1);
      const tint = i % 2 ? ROOF_B : ROOF_A;
      safeFace(
        block,
        tint,
        p(e0[0], roofY, e0[1]),
        p(r0[0], r0[1], r0[2]),
        p(r1[0], r1[1], r1[2]),
        p(e1[0], roofY, e1[1]),
      );
    }

    const halfRib = 0.024 / eaveLen;
    const ribLift = 0.036;
    for (let i = 1; i < strips; i++) {
      const tm = i / strips;
      const tl = Math.max(0.002, tm - halfRib);
      const tr = Math.min(0.998, tm + halfRib);
      const eL = lerp2(A, B, tl);
      const eR = lerp2(A, B, tr);
      const rL = topAt(tl);
      const rR = topAt(tr);
      safeFace(
        block,
        ROOF_RIB,
        p(eL[0], roofY + ribLift, eL[1]),
        p(rL[0], rL[1] + ribLift, rL[2]),
        p(rR[0], rR[1] + ribLift, rR[2]),
        p(eR[0], roofY + ribLift, eR[1]),
      );
    }
  }

  const ridgeKit = modelKit(block, (u, y, v) => p(u, y, v));
  const capBar = (a, b) => ridgeKit.beam(RIDGE_CAP, a, b, 0.09);

  if (longV) {
    const uMid = (u0 + u1) / 2;
    const vA = v0 + s;
    const vB = v1 - s;
    ribbedSlope([u0, v0], [u1, v0], [uMid, vA], [uMid, vA]); // NNW hip
    ribbedSlope([u1, v1], [u0, v1], [uMid, vB], [uMid, vB]); // SSE hip
    ribbedSlope([u0, v1], [u0, v0], [uMid, vB], [uMid, vA]); // WSW slope
    ribbedSlope([u1, v0], [u1, v1], [uMid, vA], [uMid, vB]); // ENE slope
    capBar([uMid, topY + 0.04, vA], [uMid, topY + 0.04, vB]);
    capBar([u0, roofY + 0.03, v0], [uMid, topY + 0.04, vA]);
    capBar([u1, roofY + 0.03, v0], [uMid, topY + 0.04, vA]);
    capBar([u0, roofY + 0.03, v1], [uMid, topY + 0.04, vB]);
    capBar([u1, roofY + 0.03, v1], [uMid, topY + 0.04, vB]);
  } else {
    const vMid = (v0 + v1) / 2;
    const uA = u0 + s;
    const uB = u1 - s;
    ribbedSlope([u0, v0], [u1, v0], [uA, vMid], [uB, vMid]); // NNW slope
    ribbedSlope([u1, v1], [u0, v1], [uB, vMid], [uA, vMid]); // SSE slope
    ribbedSlope([u0, v1], [u0, v0], [uA, vMid], [uA, vMid]); // WSW hip
    ribbedSlope([u1, v0], [u1, v1], [uB, vMid], [uB, vMid]); // ENE hip
    capBar([uA, topY + 0.04, vMid], [uB, topY + 0.04, vMid]);
    capBar([u0, roofY + 0.03, v0], [uA, topY + 0.04, vMid]);
    capBar([u1, roofY + 0.03, v0], [uB, topY + 0.04, vMid]);
    capBar([u0, roofY + 0.03, v1], [uA, topY + 0.04, vMid]);
    capBar([u1, roofY + 0.03, v1], [uB, topY + 0.04, vMid]);
  }
}

// Broad ground-hugging worn concrete courtyard slabs with subtle weathered patches
// and recessed expansion joints. Respects >= 1.30 m clearance to Parking b-1059336711
// and stays south of service road r-896491527.
function buildCourtyardConcrete(block, fromUV, ground) {
  const pavedPt = (u, v, lift = 0.046) => {
    const [x, z] = fromUV(u, v);
    return [x, ground(x, z) + lift, z];
  };
  const slabs = [COURT_A, COURT_B, COURT_LIGHT, COURT_WORN, COURT_A, COURT_B];

  function paveRegion(u0, u1, v0, v1, cols, rows, curbEdges = {}) {
    const du = (u1 - u0) / cols;
    const dv = (v1 - v0) / rows;
    for (let j = 0; j < rows; j++) {
      const va = v0 + j * dv;
      const vb = va + dv;
      for (let i = 0; i < cols; i++) {
        const ua = u0 + i * du;
        const ub = ua + du;
        // Subtle worn tire/footpath patina down the central courtyard approach.
        const midU = (ua + ub) / 2;
        const midV = (va + vb) / 2;
        const wornBand = Math.abs(midU - 23.0) < 2.8 && midV < 4.5 && ((i + j * 3) % 3 === 0);
        const c = wornBand ? COURT_WORN : slabs[(i * 5 + j * 3) % slabs.length];
        const p00 = pavedPt(ua, va);
        const p01 = pavedPt(ua, vb);
        const p11 = pavedPt(ub, vb);
        const p10 = pavedPt(ub, va);
        // +Y upward winding: (u0,v0)->(u0,v1)->(u1,v1)->(u1,v0) => (+V) x (+U) = +Y.
        block.face(c, p00, p01, p11, p10);

        // Thin hairline expansion joints inlaid along grid borders (slight +0.003 lift).
        if (i > 0) {
          const jw = 0.035;
          block.face(
            JOINT,
            pavedPt(ua - jw, va, 0.049),
            pavedPt(ua - jw, vb, 0.049),
            pavedPt(ua + jw, vb, 0.049),
            pavedPt(ua + jw, va, 0.049),
          );
        }
        if (j > 0) {
          const jw = 0.035;
          block.face(
            JOINT,
            pavedPt(ua, va - jw, 0.049),
            pavedPt(ua, va + jw, 0.049),
            pavedPt(ub, va + jw, 0.049),
            pavedPt(ub, va - jw, 0.049),
          );
        }

        // Grounded perimeter skirts on exposed outer edges so slabs never float.
        if (curbEdges.negV && j === 0) {
          block.face(JOINT, p10, pavedPt(ub, va, -0.09), pavedPt(ua, va, -0.09), p00);
        }
        if (curbEdges.posV && j === rows - 1) {
          block.face(JOINT, p01, pavedPt(ua, vb, -0.09), pavedPt(ub, vb, -0.09), p11);
        }
        if (curbEdges.negU && i === 0) {
          block.face(JOINT, p00, pavedPt(ua, va, -0.09), pavedPt(ua, vb, -0.09), p01);
        }
        if (curbEdges.posU && i === cols - 1) {
          block.face(JOINT, p11, pavedPt(ub, vb, -0.09), pavedPt(ub, va, -0.09), p10);
        }
      }
    }
  }

  // 1) Broad outer courtyard south of road r-896491527 (S-edge ~v=-9.9..10.1),
  //    clearing Parking's NNW bound (v = -1.81) by 1.31 m at v = -3.12.
  paveRegion(12.50, 29.00, -9.25, -3.12, 8, 3, { negV: true, negU: true, posU: true });
  // 2) Courtyard apron directly ahead of Right Projecting Wing corner (u = 12.5..19.85, v = -3.12..0).
  paveRegion(12.50, 19.85, -3.12, 0.00, 4, 2, { negU: true });
  // 3) Main inner courtyard pocket between Right Wing (u = 19.85) and Carport
  //    clearance boundary (u = 26.00 -> 1.32 m clear of Parking u = 27.32),
  //    extending straight into the recessed lobby threshold at v = 5.35.
  paveRegion(19.85, 26.00, -3.12, 5.35, 3, 4, { posU: true });
}

// Right Projecting Wing courtyard flank (edge 2->3, u = 19.15..19.85, v = 0..4.89)
// + front NNW end (edge 1->2, u = 0..19.81, v = 0) with looming cream soffit,
// triangular corner return, concrete columns, ribbon louvers, and outside washbasin.
function buildRightProjectingWing(uv, block, ring, frontFloor, eaveY, bottom, ground) {
  const wallU = 19.15; // Recessed 0.70 m inside surveyed veranda edge 2->3 (u = 19.85).
  const beamLo = eaveY - 0.34;
  const sillY = frontFloor + 1.56;
  const headY = frontFloor + 2.74;

  // --- Front NNW wall along edge 1->2 from ring[1] (u=0) to veranda corner (u=19.15) ---
  const frontEnd = new THREE.Vector2().lerpVectors(ring[1], ring[2], wallU / ring[1].distanceTo(ring[2]));
  const frontSide = elevation(block, ring[1], frontEnd, ground);
  const fw = frontSide.width;
  frontSide.rect(PLINTH, 0, fw, bottom, frontFloor, 0);
  frontSide.rect(WALL_BEIGE, 0, fw, frontFloor, eaveY, 0);
  frontSide.rect(STONE_TRIM, 0, fw, frontFloor - 0.03, frontFloor + 0.06, 0.02);

  // Clean 3-bay louver ribbon rhythm along the Right Wing's NNW front end.
  const bays = 3;
  const pitch = fw / bays;
  for (let j = 0; j < bays; j++) {
    const bl = j * pitch;
    const br = bl + pitch;
    if (j > 0) frontSide.rect(WALL_SHADE, bl - 0.12, bl + 0.12, bottom, eaveY, 0.065, 0);
    louverRibbon(frontSide.rect, bl + 0.45, br - 0.45, sillY, headY, 0);
  }
  airConditioner(frontSide.rect, pitch * 1.5, frontFloor + 0.78, 0);

  // --- Courtyard veranda floor slab & curb touching exact surveyed ring[2] and ring[3] ---
  // Emit a curb face whose exact outer vertices are ring[2] and ring[3] so all 10
  // surveyed coordinates remain verbatim in the building vertex buffer.
  const v2 = ring[2];
  const v3 = ring[3];
  const inner2 = uv.pt(wallU, frontFloor, 0);
  const inner3 = uv.pt(wallU, frontFloor, 4.89);
  const outer2Top = [v2.x, frontFloor, v2.y];
  const outer3Top = [v3.x, frontFloor, v3.y];
  const outer2Bot = [v2.x, bottom, v2.y];
  const outer3Bot = [v3.x, bottom, v3.y];
  // Veranda top slab (+Y) and outer plinth risers (+U and -V).
  block.face(COURT_LIGHT, inner2, inner3, outer3Top, outer2Top);
  block.face(PLINTH, outer3Bot, outer2Bot, outer2Top, outer3Top);
  block.face(PLINTH, outer2Bot, uv.pt(wallU, bottom, 0), inner2, outer2Top);
  // Crisp stone trim lip along the veranda slab edge.
  uv.box(STONE_TRIM, wallU, 19.85, frontFloor - 0.05, frontFloor + 0.015, 0.0, 4.89);

  // --- Recessed courtyard wall along edge 2->3 (u = 19.15, v = 0..4.89) ---
  uv.facePosU(PLINTH, 0, 4.89, bottom, frontFloor, wallU);
  uv.facePosU(WALL_CREAM, 0, 4.89, frontFloor, eaveY, wallU);
  uv.box(STONE_TRIM, wallU - 0.01, wallU + 0.025, frontFloor - 0.02, frontFloor + 0.08, 0, 4.89);
  // Short return wall at v = 4.89 closing veranda back to surveyed corner ring[3] (u = 19.85).
  uv.faceNegV(PLINTH, wallU, 19.85, bottom, frontFloor, 4.89);
  uv.faceNegV(WALL_BEIGE, wallU, 19.85, frontFloor, eaveY, 4.89);

  // Long high dark ribbon louvers along the Right Wing courtyard wall behind the columns.
  louverRibbonPosU(uv, 0.56, 4.48, sillY, headY, wallU);

  // Outside washbasin clearly visible between the front and middle concrete columns.
  outsideWashbasinPosU(uv, wallU, 1.66, frontFloor);

  // --- Three concrete veranda columns along u = 19.66 supporting the cream soffit beam ---
  const colPositions = [0.18, 2.58, 4.71];
  for (const cv of colPositions) {
    const u0 = 19.49;
    const u1 = 19.83;
    const v0 = cv - 0.17;
    const v1 = cv + 0.17;
    // Moulded plinth shoe, smooth cream-concrete shaft, and capital collar.
    uv.box(COL_BASE, u0 - 0.02, u1 + 0.02, frontFloor, frontFloor + 0.28, v0 - 0.02, v1 + 0.02);
    uv.box(COL_CREAM, u0, u1, frontFloor + 0.28, beamLo, v0, v1);
    uv.box(WHITE_FASCIA, u0 - 0.02, u1 + 0.02, beamLo - 0.08, beamLo, v0 - 0.02, v1 + 0.02);
  }

  // --- Overhead veranda concrete beam & deep cream soffit with triangular corner return ---
  // Longitudinal beam connecting the columns along u = 19.50..19.84 and front return to wallU.
  uv.box(COL_CREAM, 19.50, 19.84, beamLo, eaveY, 0.00, 4.89);
  uv.box(COL_CREAM, wallU, 19.84, beamLo, eaveY, 0.00, 0.34);
  // Warm cream veranda ceiling soffit underside (facing down -Y).
  uv.faceNegY(SOFFIT_CREAM, wallU, 20.20, -0.45, 4.92, eaveY - 0.006);
  // Subtle recessed cream soffit panel framing between veranda columns and wall.
  uv.faceNegY(SOFFIT_SHADE, wallU + 0.06, 19.48, 0.36, 4.84, beamLo + 0.02);

  // Prominent triangular cream soffit return at the looming NNW-ENE projecting corner
  // (v = -0.45..0.00, u = 19.15..20.20), bridging the veranda fascia up into the hipped
  // corner eave return so it reads crisply on the upper-right of the courtyard photo.
  const triU0 = wallU;
  const triU1 = 20.20;
  const triV = -0.44;
  const triHi = eaveY + 0.54;
  // Front-facing (-V) cream triangular return cheek + crisp white rake trim.
  block.face(
    SOFFIT_CREAM,
    uv.pt(triU1, eaveY, triV),
    uv.pt(triU0, eaveY, triV),
    uv.pt(triU0, triHi, triV),
  );
  // Angled diagonal return underside connecting the triangular cheek back to the veranda beam.
  block.face(
    SOFFIT_SHADE,
    uv.pt(triU0, eaveY, triV),
    uv.pt(triU1, eaveY, triV),
    uv.pt(triU1, beamLo, 0.02),
    uv.pt(triU0, beamLo, 0.02),
  );
  // Matching +U cream triangular cheek wrapping the hip corner along the courtyard side.
  block.face(
    SOFFIT_CREAM,
    uv.pt(triU1, eaveY, 0.38),
    uv.pt(triU1, eaveY, triV),
    uv.pt(triU1, beamLo, 0.02),
  );
  // Crisp white fascia trim along the raking hypotenuse of the triangular return.
  const triKit = uv.kit(0, 0, 0);
  triKit.beam(WHITE_FASCIA, [triU1, eaveY + 0.02, triV - 0.02], [triU0, triHi + 0.02, triV - 0.02], 0.065);
  triKit.beam(WHITE_FASCIA, [triU1, eaveY, triV - 0.02], [triU0, eaveY, triV - 0.02], 0.055);
}

// Middle deeply recessed signed lobby (u = 19.85..26.00, v = 4.89..8.15) with
// lower silver ribbed hipped roof, white fascia + compact ISRDS sign, deeply set
// dark-green glazed doors, dark open walkway to left (+U) of glazed panels, and
// potted leafy plants along right (-U).
function buildRecessedLobby(uv, block, fromUV, frontFloor, eaveY, bottom, ground) {
  const lobRightU = 19.85;
  const lobLeftU = 26.00;
  const doorV = 8.15;
  const fasciaV = 5.15;
  const walkBackV = 12.20;
  const lobSoffit = frontFloor + 2.68; // 0.97 m lower than flanking wing eaves!
  const lobFasciaTop = lobSoffit + 0.30;
  const lobRise = 1.08;

  // --- Broad concrete threshold step & recessed lobby floor slab ---
  const stepV = 5.35;
  const stepMidY = frontFloor - 0.07;
  uv.box(COURT_LIGHT, lobRightU, lobLeftU, bottom, stepMidY, stepV - 0.34, stepV);
  uv.box(WHITE_FASCIA, lobRightU, lobLeftU, stepMidY - 0.03, stepMidY + 0.004, stepV - 0.35, stepV - 0.30);
  uv.box(COURT_A, lobRightU, lobLeftU, bottom, frontFloor, stepV, doorV + 0.10);

  // --- Right recessed lobby side wall (u = 19.85, v = 4.89..8.15) facing +U ---
  uv.facePosU(PLINTH, 4.89, doorV, bottom, frontFloor, lobRightU);
  uv.facePosU(WALL_BEIGE, 4.89, doorV, frontFloor, eaveY, lobRightU);
  uv.box(STONE_TRIM, lobRightU - 0.01, lobRightU + 0.02, frontFloor - 0.02, frontFloor + 0.07, 4.89, doorV);

  // --- Glazed entrance panels & double doors (u = 20.80..24.25, v = 8.15) ---
  const doorRightU = 20.80;
  const doorLeftU = 24.25;
  // Right framing pier (u = 19.85..20.80) and pier separating doors from left walkway (u = 24.25..24.52).
  uv.box(WALL_BEIGE, lobRightU, doorRightU, frontFloor, lobSoffit + 0.05, doorV - 0.14, doorV + 0.16);
  uv.box(WALL_SHADE, doorLeftU, 24.52, frontFloor, lobSoffit + 0.05, doorV - 0.18, doorV + 0.20);
  // Lintel header above glazed doors up to lobby soffit.
  uv.box(WALL_BEIGE, doorRightU, doorLeftU, frontFloor + 2.50, lobSoffit + 0.04, doorV - 0.10, doorV + 0.14);

  // Recessed dark green glazed double doors + sidelights + transom.
  glazedEntryDoorsUV(uv, doorRightU, doorLeftU, frontFloor, 2.50, doorV);

  // Shaded vestibule ceiling soffit + 3 recessed white downlights.
  uv.faceNegY(SOFFIT_CREAM, lobRightU, 24.52, fasciaV, doorV, lobSoffit - 0.008);
  for (const lu of [21.35, 22.52, 23.70]) {
    uv.box(WHITE_FASCIA, lu - 0.13, lu + 0.13, lobSoffit - 0.022, lobSoffit - 0.006, 6.25, 6.51);
  }

  // --- Dark open walkway to LEFT (+U) side of glazed panels (u = 24.52..26.00, v = 5.15..12.20) ---
  const walkU0 = 24.52;
  const walkU1 = lobLeftU;
  // Dark shaded walkway floor receding back into the breezeway.
  uv.box(WALK_FLOOR, walkU0, walkU1, bottom, frontFloor - 0.01, doorV, walkBackV);
  // Dark shaded left & right inner walkway walls + dark ceiling + deep dark backstop.
  uv.facePosU(WALK_WALL, doorV, walkBackV, frontFloor - 0.01, lobSoffit, walkU0);
  uv.faceNegU(WALK_WALL, fasciaV, walkBackV, frontFloor - 0.01, lobSoffit, walkU1 - 0.01);
  uv.faceNegY(WALK_CEIL, walkU0, walkU1, fasciaV, walkBackV, lobSoffit - 0.01);
  uv.faceNegV(WALK_DARK, walkU0, walkU1, frontFloor - 0.01, lobSoffit, walkBackV);
  // Subtle dark shadow threshold lip under the fascia over the walkway entrance.
  uv.box(WALK_WALL, walkU0, walkU1, lobSoffit - 0.24, lobSoffit, fasciaV + 0.02, fasciaV + 0.16);

  // --- Potted leafy plants lining the RIGHT (-U) side of the recessed lobby ---
  // Staggered terracotta & stone pots tucked cleanly along u = 19.95..20.68, v = 5.05..7.85.
  pottedPlantUV(uv, 20.22, frontFloor, 5.55, 1.06, 1.2, true);
  pottedPlantUV(uv, 20.48, frontFloor, 6.08, 0.88, 2.6, false);
  pottedPlantUV(uv, 20.20, frontFloor, 6.62, 1.14, 4.1, true);
  pottedPlantUV(uv, 20.52, frontFloor, 7.12, 0.92, 5.5, true);
  pottedPlantUV(uv, 20.24, frontFloor, 7.64, 1.02, 7.0, false);
  // One low courtyard-edge pot just outside the threshold step on the right side.
  const [px0, pz0] = fromUV(20.26, 4.82);
  pottedPlantUV(uv, 20.26, ground(px0, pz0) + 0.045, 4.82, 0.96, 8.3, true);

  // --- Lower silver ribbed hipped lobby roof (clearly lower than both flanking wings) ---
  // Spans u = 19.78..26.08, v = 5.15..10.20. Side slopes stay >= 0.38 m below flanking
  // wing eaves (eaveY = frontFloor + 3.65) where they tuck beneath the wing overhangs.
  ribbedHipRoof(
    block,
    fromUV,
    19.78,
    26.08,
    fasciaV,
    10.20,
    lobSoffit,
    0.30,
    lobRise,
    0.62,
    SOFFIT_CREAM,
  );

  // --- Compact institutional sign across the recessed lobby white fascia ---
  const signCenterU = 22.72;
  const signHalfW = 1.48;
  const signU0 = signCenterU - signHalfW;
  const signU1 = signCenterU + signHalfW;
  const signLo = lobSoffit - 0.06;
  const signHi = lobFasciaTop + 0.04;
  const signV = fasciaV - 0.08;
  uv.box(DOOR_GREEN, signU0, signU1, signLo, signHi, signV, fasciaV + 0.01);
  uv.faceNegV(0xf7f5ec, signU0 + 0.055, signU1 - 0.055, signLo + 0.05, signHi - 0.05, signV - 0.014);

  // Stylized institutional crest badge on the LEFT (+U) end of the sign plate.
  const crestU = signU1 - 0.34;
  const crestY = (signLo + signHi) / 2;
  const rOuter = 0.135;
  for (let i = 0; i < 12; i++) {
    const a0 = i * Math.PI / 6;
    const a1 = (i + 1) * Math.PI / 6;
    // -V outward normal: (-U) x (+Y) = -V, so sweep clockwise in (-U, +Y) -> counter-clockwise in (+U, +Y).
    block.face(
      i % 2 ? DOOR_GREEN : 0xc59d43,
      uv.pt(crestU, crestY, signV - 0.024),
      uv.pt(crestU - rOuter * Math.cos(a0), crestY + rOuter * Math.sin(a0), signV - 0.024),
      uv.pt(crestU - rOuter * Math.cos(a1), crestY + rOuter * Math.sin(a1), signV - 0.024),
    );
  }
  drawSignTextUV(uv, 'ISRDS', signCenterU - 0.16, signLo + 0.135, 0.032, DOOR_GREEN, signV - 0.030, signV - 0.012);
  uv.faceNegV(0x52645a, signU0 + 0.18, signU1 - 0.62, signLo + 0.080, signLo + 0.102, signV - 0.022);
}

// Left Wing (East block, u = 26.00..43.16, set 4.89 m farther back at v = 4.85) with
// WSW cheek wall beside dark open walkway, single narrow ribbon of windows, exterior
// cooling unit, and messy bushes and flowers along its base.
function buildLeftWingFront(uv, block, fromUV, ring, frontFloor, eaveY, bottom, ground) {
  const leftStartU = 26.00;
  const eastEndU = 43.16;
  const vWall = 4.85;
  const baseEast = Math.max(frontFloor, ground(ring[4].x, ring[4].y) + 0.08);
  const plinthMid = Math.min(baseEast, frontFloor + 0.48);

  // WSW inner cheek wall closing Left Wing beside the dark open walkway (u = 26.00, v = 4.85..12.20).
  uv.faceNegU(PLINTH, vWall, 12.20, bottom, frontFloor, leftStartU);
  uv.faceNegU(WALL_SHADE, vWall, 12.20, frontFloor, eaveY, leftStartU);
  // Upper front parapet/spandrel closing the 0.97 m step above the lobby roof back wall (v = 8.15..12.20).
  uv.faceNegV(WALL_SHADE, 19.85, leftStartU, frontFloor + 2.65, eaveY, 12.20);

  // Main NNW Left Wing wall along surveyed edge 3->4 from u = 26.00 to exact ring[4].
  // Emit an exact strip anchored on ring[4] so ring[4] stays verbatim in the vertex buffer.
  const v4 = ring[4];
  const cornerLeftBot = uv.pt(leftStartU, bottom, vWall);
  const cornerLeftPlinth = uv.pt(leftStartU, plinthMid, vWall);
  const cornerLeftTop = uv.pt(leftStartU, eaveY, vWall);
  const r4Bot = [v4.x, bottom, v4.y];
  const r4Plinth = [v4.x, plinthMid, v4.y];
  const r4Top = [v4.x, eaveY, v4.y];
  // -V outward winding: (east -> west) x (+Y) = (-U) x (+Y) = -V.
  block.face(PLINTH, r4Bot, cornerLeftBot, cornerLeftPlinth, r4Plinth);
  block.face(WALL_BEIGE, r4Plinth, cornerLeftPlinth, cornerLeftTop, r4Top);
  uv.box(STONE_TRIM, leftStartU, eastEndU, plinthMid - 0.03, plinthMid + 0.06, vWall - 0.025, vWall + 0.01);

  // Vertical pilaster dividing the visible courtyard bay from the eastern bay behind the carport.
  uv.box(WALL_SHADE, 33.40, 33.66, bottom, eaveY, vWall - 0.07, vWall + 0.01);

  // Visible courtyard/carport-facing bay (u = 26.00..33.40):
  // - Single narrow ribbon of windows (0.66 m tall horizontal strip)
  // - Exterior wall-mounted cooling unit directly below window strip in clear gap
  // - Messy bushes and tropical flowers along the wall base (>= 1.52 m clear of carport!)
  narrowWindowRibbonUV(uv, 26.32, 31.85, frontFloor + 1.96, frontFloor + 2.62, vWall);
  coolingUnitNegV(uv, 26.98, frontFloor + 0.94, vWall);
  messyBushesAndFlowersUV(uv, fromUV, ground, 26.08, 33.25, vWall);

  // Farther eastern bay behind/east of carport (u = 33.66..41.50, clearing footpath sm-807-0 at u ~ 42.1).
  narrowWindowRibbonUV(uv, 34.40, 41.20, frontFloor + 1.96, frontFloor + 2.62, vWall);
}

// Remaining perimeter elevations (edges 0, 4, 5, 6, 7, 8, 9) rendered strictly flush
// on their surveyed edges (zero extraneous outside aprons) in matching single-storey style.
function secondaryElevation(side, index, frontFloor, eaveY, bottom, ground) {
  const { width: w, grade, rect } = side;
  const connTop = eaveY - 0.50;
  const sillY = frontFloor + 1.62;
  const headY = frontFloor + 2.78;

  // Edge 7->8 (SSE connector notch rear, 2.11 m): recessed dark green service door.
  if (index === 7) {
    rect(PLINTH, 0, w, bottom, frontFloor);
    rect(WALL_SHADE, 0, w, frontFloor, connTop);
    const doorBase = Math.max(frontFloor, grade(w / 2) + 0.08);
    glazedServiceDoor(rect, w / 2, doorBase, 2.30, Math.min(1.75, w - 0.28), -0.02);
    return;
  }

  const localBase = Math.max(frontFloor, grade(0.3) + 0.08, grade(w - 0.3) + 0.08);
  const plinthTop = Math.min(localBase, frontFloor + 0.50);
  // Edges 6->7 (rear notch East flank) & 8->9 (rear notch West flank) remain clean height matching roof.
  const wallTop = index === 6 ? connTop : eaveY;
  rect(PLINTH, 0, w, bottom, plinthTop);
  rect(WALL_BEIGE, 0, w, plinthTop, wallTop);
  rect(STONE_TRIM, 0, w, plinthTop - 0.03, plinthTop + 0.06, 0.02);

  const bays = Math.max(1, Math.round(w / 5.4));
  const pitch = w / bays;
  for (let j = 0; j < bays; j++) {
    const bl = j * pitch;
    const br = bl + pitch;
    if (j > 0) rect(WALL_SHADE, bl - 0.12, bl + 0.12, bottom, wallTop, 0.065, 0);
    const pad = bays === 1 ? Math.min(0.95, w * 0.18) : 0.44;
    const winHead = Math.min(headY, wallTop - 0.32);
    if (winHead - sillY > 0.55) louverRibbon(rect, bl + pad, br - pad, sillY, winHead, 0);
  }
  if (index === 0) {
    airConditioner(rect, pitch * 1.25, plinthTop + 0.78, 0);
    airConditioner(rect, pitch * 3.72, plinthTop + 0.78, 0);
  } else if (index === 4) {
    airConditioner(rect, pitch * 1.5, plinthTop + 0.72, -0.08);
  } else if (index === 5 || index === 9) {
    airConditioner(rect, pitch * 1.35, plinthTop + 0.78, 0);
  }
}

export function isrds(spec) {
  if (spec?.building?.id !== 'b-191787000') return false;
  const { block, ring, bottom, ground } = spec;

  // Establish orthogonal block axes from surveyed NNW edge ring[1]->ring[2]:
  // U points ENE along edge 1->2; V = (-U.y, U.x) points SSE into the building.
  const origin = ring[1];
  const U = ring[2].clone().sub(ring[1]).normalize();
  const V = new THREE.Vector2(-U.y, U.x);
  const fromUV = (u, v) => [origin.x + u * U.x + v * V.x, origin.y + u * U.y + v * V.y];
  const uv = makeUVHelpers(block, fromUV);

  // Low single-storey elevation datum grounded to the NNW front entrance grade.
  const frontGrade = Math.max(ground(ring[1].x, ring[1].y), ground(ring[2].x, ring[2].y));
  const frontFloor = frontGrade + 0.18;
  const eaveY = frontFloor + 3.65;
  const connTop = eaveY - 0.50;

  // 1) Broad worn concrete courtyard south of road r-896491527 & clear of carport b-1059336711.
  buildCourtyardConcrete(block, fromUV, ground);

  // 2) Courtyard composition on edges 1->2, 2->3, and 3->4:
  //    - Right Projecting Wing (West block front + courtyard veranda with cream soffit,
  //      triangular return, concrete columns, ribbon louvers, outside washbasin)
  //    - Middle deeply recessed signed lobby (lower hip roof, glazed doors, dark open
  //      walkway on left +U, potted plants along right -U)
  //    - Left Wing (East block set 4.89 m back, narrow window strip, cooling unit,
  //      messy bushes & flowers)
  buildRightProjectingWing(uv, block, ring, frontFloor, eaveY, bottom, ground);
  buildRecessedLobby(uv, block, fromUV, frontFloor, eaveY, bottom, ground);
  buildLeftWingFront(uv, block, fromUV, ring, frontFloor, eaveY, bottom, ground);

  // 3) Remaining 7 surveyed perimeter edges (0, 4, 5, 6, 7, 8, 9) strictly flush on survey.
  for (let i = 0; i < ring.length; i++) {
    if (i === 1 || i === 2 || i === 3) continue;
    const side = elevation(block, ring[i], ring[(i + 1) % ring.length], ground);
    secondaryElevation(side, i, frontFloor, eaveY, bottom, ground);
  }

  // Close vertical soffit step cheeks where lower rear connector roof meets main blocks.
  uv.facePosU(WALL_SHADE, 10.10, 22.35, connTop, eaveY, 19.88);
  uv.faceNegU(WALL_SHADE, 12.10, 27.55, connTop, eaveY, 26.02);

  // 4) Silver ribbed hipped roof blocks:
  //    - Right Projecting Wing (West block, looms close on right with cream soffit overhang)
  ribbedHipRoof(block, fromUV, -0.75, 20.20, -0.45, 30.95, eaveY, 0.28, 2.40, 0.72, SOFFIT_CREAM);

  //    - Left Wing (East block, set 4.89 m farther back, angled hip facing camera;
  //      front eave at v = 4.00 stays 1.70 m clear of Parking b-1059336711)
  ribbedHipRoof(block, fromUV, 25.45, 44.00, 4.00, 28.35, eaveY, 0.28, 2.45, 0.72, SOFFIT_CREAM);

  //    - Rear connector + East rear-west tie-in roofs behind the lower lobby hip
  //      (watertight over surveyed rear edges 6->7 & 7->8 while keeping SSE notch open to sky)
  ribbedHipRoof(block, fromUV, 19.80, 22.25, 10.00, 22.85, connTop, 0.24, 0.26, 0.65, SOFFIT);
  ribbedHipRoof(block, fromUV, 21.70, 26.15, 12.10, 28.20, connTop, 0.24, 0.45, 0.65, SOFFIT);

  return true;
}
