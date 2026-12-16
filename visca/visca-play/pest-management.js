// Bespoke single-storey Department of Pest Management (b-191786993) derived from
// the published SmartMap DPM photo, the 18-vertex survey footprint, nearby
// mapped streets/walks, and explicit owner correction confirming the primary
// frontage faces WSW (opposite the ENE rear edge 10). Uses existing Block and
// modelKit primitives only.
//
// Facade resolution from owner correction, mapped streets, and footprint shape:
// - Primary frontage: WSW stepped elevation (edges 0, 2, 4, 6; azimuth ~238 deg)
//   facing the WSW service road corridor (sm-266..sm-281, sm-283, sm-289, sm-297)
//   and SmartMap DPM pin (s=38.0, d=-40.15 inside Zone 4B).
// - Rear elevation: ENE edge 10 (v10->v11, 76.78 m) and SE pavilion ENE flank
//   (edge 12), treated as clean rear/service masonry without front doors,
//   continuous front window ribbons, external louver banks, clerestories,
//   wayfinding signage, entrance paths, or front verge plantings.
// - Secondary public frontage: SSE University Avenue side (edges 13-17, 38.0 m)
//   bordering University Avenue (r-191787040) and walkway sm-794/sm-804/sm-818,
//   where the mapped footprint forms a 16.93 m recessed court (edge 15) flanked
//   by projecting wings (edges 13-14 and 16-17).
//
// Architectural notes:
// 1. Long steep silver corrugated pitched shed roofs with recessed strip
//    clerestories, deep external white eaves louvers, dark window ribbons,
//    pale yellow piers, rough stone low bases, burgundy wall shrubs, sloped grass
//    verges, projecting dark weathered concrete gable walls, recessed entrance
//    with concrete approach path to the WSW service road, and dark green
//    wayfinding slab on yellow plinth are placed coherently along the WSW
//    frontage (Hero Wing Zone 4B s=22.11..45.04, recessed entrance & bay Zone 4A
//    s=45.04..60.72, Zone 3 s=60.72..84.00, and Zone 4C s=5.71..22.11).
// 2. Across the ~5-7 m GLO-90 hillside slope across the 89 m footprint, the
//    building steps cleanly in terraced single-storey zones separated by raked
//    dark weathered concrete gable walls so no exposed corner dips below terrain
//    and the rough stone plinth remains a low base along the WSW frontage.
// 3. Recessed entrance depth (+2.65 m inside collider), exact roof pitch (~18-21 deg),
//    louver blade spacing, stone coursing, and simplified enamel sign lettering
//    ("DPM / PEST MGMT") are calibrated architectural estimates.
import { modelKit } from './model-kit.js';

export const PEST_MANAGEMENT_ID = 'b-191786993';
export const PEST_MANAGEMENT_FRONTAGE = 'wsw';
const TARGET_ID = PEST_MANAGEMENT_ID;

// Palette calibrated for MeshLambertMaterial + vertexColors.
// Only glazed tints intentionally satisfy Block.face()'s glass gradient heuristic
// (linear b > r * 1.4 && g > r * 1.25); matte greens keep b <= r * 1.15.
const C = {
  // Silver corrugated roof sheets & standing seams
  silver: [0xc3cacc, 0xced4d6, 0xb7bfc2, 0xc7cecf],
  silverRib: 0x9aa3a6,
  silverDark: 0x828b8f,
  silverCap: 0xd5dbdc,
  soffit: 0x6c7273,

  // Dark weathered board-formed concrete gable walls & coping
  conc: [0x585751, 0x4f4e48, 0x626059, 0x474641],
  concDark: 0x3b3a36,
  concCoping: 0x6d6b63,
  concWalk: 0xa6a296,
  concCurb: 0x999589,
  concStep: 0x8c887d,

  // Pale yellow piers, wall spandrels & yellow wayfinding plinth
  pier: 0xf1e1a2,
  pierShade: 0xe3d08d,
  wall: 0xf4e7b5,
  plinth: 0xe6be44,
  plinthShade: 0xd3aa35,
  plinthCap: 0xf1cf60,

  // Deep pale horizontal external white louvers
  louverTop: 0xf7f5ec,
  louverFace: 0xefede3,
  louverUnder: 0xd9d6ca,
  louverArm: 0xe5e2d7,

  // Dark window ribbon & recessed glazing (triggers Block.face sky gradient)
  glass: 0x1c343f,
  clereGlass: 0x172c37,
  doorGlass: 0x1f3b47,
  mullion: 0x262a2c,
  doorFrame: 0x2e3130,
  pushBar: 0xdad7cd,

  // Rough stone low base (weathered volcanic/rubble fieldstone + mortar)
  mortar: 0xb0a899,
  stone: [0x7e7970, 0x928a7c, 0x6c6962, 0x9e9483, 0x5d5b55, 0x888175],
  stoneCap: 0x9b9589,

  // Burgundy leafy shrubs & planting soil
  soil: 0x3d3025,
  stem: 0x4b3428,
  burgundy: [0x5d1c28, 0x762636, 0x471520, 0x893242, 0x65212d],

  // Sloped grass verge beside walk
  grass: [0x5d943c, 0x69a145, 0x528835],

  // Dark green wayfinding slab (matte forest green, avoids glass heuristic)
  signGreen: 0x224a24,
  signEdge: 0x19391b,
  signText: 0xf6f3e4,
  signSub: 0xf2e6b8,
};

// 3x5 single-stroke glyph paths (matching Visca's lightweight enamel signage style)
const GLYPHS = {
  D: 'c015bdc',
  P: 'c0286',
  M: 'c042e',
  E: '20ce 68',
  S: '2068ec',
  T: '02 1d',
  G: '20ce87',
};

function makeRng(seed) {
  let n = seed | 0;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) | 0;
    return (n >>> 0) / 4294967296;
  };
}

// Local orthogonal building frame anchored on edge 10 (ring[10] -> ring[11]).
// s runs SSE along edge 10 (+u); d runs ENE outward (+n).
// Note: (u, Y, n) is left-handed (u x n = +Y, u x Y = -n, n x Y = +u).
// Every emitted face helper enforces outward CCW winding.
function createFrame(block, p10, p11, ground) {
  const len = p10.distanceTo(p11);
  const ux = (p11.x - p10.x) / len;
  const uz = (p11.y - p10.y) / len;
  const nx = uz;
  const nz = -ux;

  const xz = (s, d) => [p10.x + s * ux + d * nx, p10.y + s * uz + d * nz];
  const pt = (s, y, d) => [p10.x + s * ux + d * nx, y, p10.y + s * uz + d * nz];
  const gAt = (s, d) => {
    const [x, z] = xz(s, d);
    return ground(x, z);
  };
  const toSD = (v) => {
    const dx = v.x - p10.x;
    const dz = v.y - p10.y;
    return [dx * ux + dz * uz, dx * nx + dz * nz];
  };

  // Right-handed modelKit aligned to any local (s0, y0, d0) anchor with facing:
  // 'ene' (+d), 'wsw' (-d), 'sse' (+s), 'nnw' (-s).
  // Verified det([right, Y, out]) = +1 for all four orientations.
  function kitAt(s0, y0, d0, facing = 'ene') {
    const basis = {
      ene: [-ux, -uz, nx, nz],
      wsw: [ux, uz, -nx, -nz],
      sse: [nx, nz, ux, uz],
      nnw: [-nx, -nz, -ux, -uz],
    }[facing];
    const [rx, rz, ox, oz] = basis;
    const [bx, bz] = xz(s0, d0);
    const mapPt = (x, y, z) => [
      bx + x * rx + z * ox,
      y0 + y,
      bz + x * rz + z * oz,
    ];
    const kit = modelKit(block, mapPt);
    kit.quad = (color, ...corners) => block.face(color, ...corners.map((c) => mapPt(...c)));
    return kit;
  }

  // Axis-aligned quad helpers with guaranteed outward CCW normals.
  function quadPosD(color, s0, s1, y0, y1, d) {
    block.face(color, pt(s1, y0, d), pt(s0, y0, d), pt(s0, y1, d), pt(s1, y1, d));
  }
  function quadNegD(color, s0, s1, y0, y1, d) {
    block.face(color, pt(s0, y0, d), pt(s1, y0, d), pt(s1, y1, d), pt(s0, y1, d));
  }
  function quadPosS(color, s, y0, y1, d0, d1) {
    block.face(color, pt(s, y0, d0), pt(s, y0, d1), pt(s, y1, d1), pt(s, y1, d0));
  }
  function quadNegS(color, s, y0, y1, d0, d1) {
    block.face(color, pt(s, y0, d1), pt(s, y0, d0), pt(s, y1, d0), pt(s, y1, d1));
  }
  function quadUp(color, s0, s1, d0, d1, y00, y10 = y00, y11 = y00, y01 = y00) {
    block.face(color, pt(s0, y00, d0), pt(s1, y10, d0), pt(s1, y11, d1), pt(s0, y01, d1));
  }
  function quadDown(color, s0, s1, d0, d1, y00, y10 = y00, y11 = y00, y01 = y00) {
    block.face(color, pt(s0, y00, d0), pt(s0, y01, d1), pt(s1, y11, d1), pt(s1, y10, d0));
  }

  // Closed right-handed box in (s, y, d) coordinates.
  function sdBox(color, s0, s1, y0, y1, d0, d1, topColor = color, underColor = color) {
    if (s1 <= s0 || y1 <= y0 || d1 <= d0) return;
    quadPosD(color, s0, s1, y0, y1, d1);
    quadNegD(color, s0, s1, y0, y1, d0);
    quadPosS(color, s1, y0, y1, d0, d1);
    quadNegS(color, s0, y0, y1, d0, d1);
    quadUp(topColor, s0, s1, d0, d1, y1);
    quadDown(underColor, s0, s1, d0, d1, y0);
  }

  return {
    block, len, ux, uz, nx, nz, xz, pt, gAt, toSD, kitAt,
    quadPosD, quadNegD, quadPosS, quadNegS, quadUp, quadDown, sdBox,
  };
}

// Single-stroke enamel lettering via modelKit.beam (x left-to-right, y up, z outward).
function drawSignText(kit, text, cx, cy, z, size, color) {
  const pos = (hexDigit, idx) => {
    const p = parseInt(hexDigit, 16);
    const col = p % 3 - 1;
    const row = 2 - Math.floor(p / 3);
    return [cx + (3.45 * (idx - (text.length - 1) / 2) + col) * size, cy + row * size, z];
  };
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const def = GLYPHS[chars[i]];
    if (!def) continue;
    for (const stroke of def.split(' ')) {
      for (let j = 1; j < stroke.length; j++) {
        kit.beam(color, pos(stroke[j - 1], i), pos(stroke[j], i), size * 0.42);
      }
    }
  }
}

// Preserve every exact surveyed footprint vertex ring[0..17] in a watertight
// rough-stone perimeter foundation skirt from spec.bottom up to each edge's
// dado level.
function emitSurveyFootprintSkirt(block, ring, bottom, edgeDadoTop) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const top = edgeDadoTop(i);
    // For CCW ring in XZ, outward normal is (b.y-a.y, -(b.x-a.x));
    // face(a_lo, a_hi, b_hi, b_lo) matches buildings.js facade() outward winding.
    block.face(
      C.mortar,
      [a.x, bottom, a.y],
      [a.x, top, a.y],
      [b.x, top, b.y],
      [b.x, bottom, b.y],
    );
  }
}

// Multi-course rough fieldstone masonry veneer along a wall span in
// street-facing modelKit space (x in [x0, x1], y from yLo to yHi, front z=0).
// Emits visible front/top/side faces only (omits hidden wall-side back) and
// skips buried courses below local grade - 0.25 m to keep geometry lean.
function roughStoneCourses(kit, x0, x1, yLo, yHi, zFront = 0, seed = 1, relGroundAtX = null, blockScale = 1) {
  const span = x1 - x0;
  if (span < 0.4 || yHi <= yLo) return;
  const rnd = makeRng(seed);
  const rowH = 0.31 * blockScale;
  const rows = Math.max(1, Math.min(8, Math.ceil((yHi - yLo) / rowH)));
  const actualH = (yHi - yLo) / rows;

  // Water-table stone coping sill along the top of the rough stone base
  kit.box(C.stoneCap, (x0 + x1) / 2, yHi - 0.038, zFront + 0.02, span, 0.075, 0.058);

  const masonryHi = yHi - 0.075;
  const emitStone = (col, xa, xb, ya, yb, zp) => {
    const z0 = zFront;
    const z1 = zFront + zp;
    // Single-sided outward front (+z), top ledge (+y), and left/right bevels
    kit.quad(col, [xa, ya, z1], [xb, ya, z1], [xb, yb, z1], [xa, yb, z1]);
    kit.quad(C.stoneCap, [xa, yb, z1], [xb, yb, z1], [xb, yb, z0], [xa, yb, z0]);
    kit.quad(col, [xa, ya, z0], [xa, ya, z1], [xa, yb, z1], [xa, yb, z0]);
    kit.quad(col, [xb, ya, z1], [xb, ya, z0], [xb, yb, z0], [xb, yb, z1]);
  };

  for (let r = 0; r < rows; r++) {
    const yb = yLo + r * actualH;
    const yt = Math.min(masonryHi, yb + actualH - 0.028);
    if (yt <= yb + 0.04) continue;
    let x = x0 + (r % 2 ? 0.02 : 0.36 * blockScale);
    if (r % 2 === 0 && x0 + 0.32 * blockScale < x1) {
      const w = Math.min(0.32 * blockScale, x1 - x0);
      const col = C.stone[Math.floor(rnd() * C.stone.length)];
      if (!relGroundAtX || yt > relGroundAtX(x0 + w / 2) - 0.25) {
        emitStone(col, x0 + 0.014, x0 + w - 0.014, yb, yt, 0.028);
      }
    }
    while (x < x1 - 0.12) {
      const bw = Math.min(x1 - x, (0.68 + rnd() * 0.58) * blockScale);
      const col = C.stone[Math.floor(rnd() * C.stone.length)];
      const proud = 0.024 + rnd() * 0.02;
      const cx = x + bw / 2;
      if ((!relGroundAtX || yt > relGroundAtX(cx) - 0.25) && bw > 0.09) {
        emitStone(col, x + 0.015, x + bw - 0.015, yb, yt, proud);
      }
      x += bw;
    }
  }
}

// Bespoke single-storey louvered bay elevation in street-facing modelKit space:
// - recessed pale yellow spandrel & upper frieze (z = -0.22)
// - pale yellow structural piers flush to collision plane (z = 0.0)
// - continuous dark window ribbon with mullions & sill (z = -0.20)
// - deep pale horizontal bank of external white louvers along eaves (overhead,
//   y = 2.58..3.46, projecting z = 0..+louverDepth)
// - optional rough stone low base below spandrel.
function louveredWall(kit, length, {
  slabY,
  groundAtX,
  bottomY,
  louverDepth = 1.02,
  pierSpacing = 4.0,
  stoneSeed = 11,
  withLouvers = true,
  endPiers = true,
  doorGap = null,
  stoneScale = 1,
}) {
  const half = length / 2;
  const dadoH = 0.62;
  const sillH = 1.06;
  const headH = 2.52;
  const eaveH = 3.50;
  const wallZ = -0.22;

  // Determine lowest exposed ground across this wall run for stone coursing
  let minRelG = 0;
  for (let i = 0; i <= 8; i++) {
    const x = -half + (length * i) / 8;
    minRelG = Math.min(minRelG, groundAtX(x) - slabY);
  }
  const stoneLo = Math.max(bottomY - slabY, minRelG - 0.35);

  const wallSpans = doorGap
    ? [[-half, doorGap[0]], [doorGap[1], half]].filter(([a, b]) => b - a > 0.2)
    : [[-half, half]];

  const relG = (x) => groundAtX(x) - slabY;
  // Solid watertight mortar base backing below floor + upper frieze above head
  kit.box(C.mortar, 0, stoneLo / 2, wallZ / 2, length, -stoneLo, -wallZ);
  kit.box(C.wall, 0, (headH + eaveH) / 2, wallZ - 0.04, length, eaveH - headH, 0.08);
  if (doorGap) {
    // Low rough-stone footing beneath the doorway threshold (y <= 0)
    roughStoneCourses(kit, doorGap[0], doorGap[1], Math.max(stoneLo, minRelG - 0.22), 0.0, 0, stoneSeed + 3, relG);
  }

  for (let si = 0; si < wallSpans.length; si++) {
    const [xa, xb] = wallSpans[si];
    const sw = xb - xa;
    const sc = (xa + xb) / 2;
    kit.box(C.mortar, sc, dadoH / 2, wallZ / 2, sw, dadoH, -wallZ);
    kit.box(C.wall, sc, (dadoH + sillH) / 2, wallZ - 0.04, sw, sillH - dadoH, 0.08);
    // Rough stone low base veneer flush with collision plane (z = 0)
    roughStoneCourses(kit, xa, xb, Math.max(stoneLo, minRelG - 0.22), dadoH, 0, stoneSeed + si * 7, relG, stoneScale);
    // Continuous dark window ribbon recessed at z = -0.20
    kit.box(C.mullion, sc, (sillH + headH) / 2, wallZ - 0.01, sw, headH - sillH, 0.04);
    kit.box(C.glass, sc, (sillH + headH) / 2, wallZ + 0.02, Math.max(0.2, sw - 0.08), headH - sillH - 0.08, 0.02);
    kit.box(C.pierShade, sc, sillH - 0.035, -0.10, sw, 0.07, 0.24);
    kit.box(C.mullion, sc, sillH + 0.96, wallZ + 0.055, sw, 0.045, 0.05);
  }

  const bays = Math.max(1, Math.round(length / pierSpacing));
  const pitch = length / bays;
  for (let b = 0; b < bays; b++) {
    const bx0 = -half + b * pitch;
    // Vertical dark window mullions (3 subdivisions per bay)
    const subs = Math.max(2, Math.round(pitch / 1.15));
    for (let k = 1; k < subs; k++) {
      const mx = bx0 + (pitch * k) / subs;
      if (doorGap && mx > doorGap[0] - 0.08 && mx < doorGap[1] + 0.08) continue;
      kit.box(C.mullion, mx, (sillH + headH) / 2, wallZ + 0.05, 0.045, headH - sillH - 0.06, 0.055);
    }
  }

  // Pale yellow structural piers rising from rough stone cap to eave (flush at z = 0)
  for (let b = 0; b <= bays; b++) {
    if (!endPiers && (b === 0 || b === bays)) continue;
    const px = -half + b * pitch;
    if (doorGap && px > doorGap[0] - 0.2 && px < doorGap[1] + 0.2) continue;
    const pw = b === 0 || b === bays ? 0.34 : 0.38;
    const cx = b === 0 ? px + pw / 2 : b === bays ? px - pw / 2 : px;
    kit.box(C.pier, cx, (dadoH + eaveH) / 2, -0.11, pw, eaveH - dadoH, 0.22);
    // Subtle lower pier collar over stone water-table
    kit.box(C.pierShade, cx, dadoH + 0.06, -0.095, pw + 0.04, 0.12, 0.23);
  }

  if (!withLouvers || louverDepth <= 0.15) return;

  // Deep pale horizontal banks of external white louvers running along eaves
  // Overhead (y >= 2.48 m above slab) so walking clearance is completely unaffected.
  const bankLo = 2.48;
  const bankHi = 3.48;
  const blades = 6;
  const outerZ = louverDepth + 0.08;

  // Slim white outrigger bracket fins at pier lines supporting the louver bank
  for (let b = 0; b <= bays; b++) {
    const px = -half + b * pitch;
    const cx = b === 0 ? px + 0.06 : b === bays ? px - 0.06 : px;
    kit.box(C.louverArm, cx, (bankLo + bankHi) / 2, outerZ / 2, 0.09, bankHi - bankLo, outerZ + 0.08);
    // Diagonal support strut tucked under outer louver frame
    kit.beam(C.louverArm, [cx, bankLo - 0.14, 0.0], [cx, bankLo + 0.05, outerZ - 0.05], 0.055);
  }

  // Continuous horizontal white louver blades stepped out & down as a deep sun-breaker bank
  for (let k = 0; k < blades; k++) {
    const t = (k + 0.5) / blades;
    const bz = 0.14 + t * (outerZ - 0.18);
    const by = bankHi - 0.10 - t * (bankHi - bankLo - 0.16);
    const bladeDepth = (outerZ / blades) * 1.15;
    // Bold crisp horizontal louver slat (sunlit pale top + subtle shaded underside)
    kit.box(C.louverTop, 0, by + 0.028, bz, length, 0.062, bladeDepth);
    kit.box(C.louverUnder, 0, by - 0.018, bz, length, 0.032, bladeDepth * 0.94);
  }

  // Crisp white outer fascia frame binding the deep horizontal louver bank
  kit.box(C.louverFace, 0, bankLo + 0.06, outerZ, length + 0.04, 0.14, 0.09);
  kit.box(C.louverTop, 0, bankHi - 0.055, outerZ, length + 0.04, 0.12, 0.10);
  // Shaded horizontal louver ceiling soffit back to wall
  kit.box(C.soffit, 0, bankHi + 0.02, outerZ / 2, length, 0.045, outerZ + 0.08);
}

// Restrained rear/service masonry elevation for the ENE back side (opposite
// the WSW primary frontage): rough stone low base, solid pale yellow wall &
// structural piers, and simple top eave trim without front window ribbons,
// external eaves louvers, or doorways.
function rearWall(kit, length, {
  slabY,
  groundAtX,
  bottomY,
  pierSpacing = 4.2,
  stoneSeed = 21,
  endPiers = true,
  stoneScale = 1.35,
}) {
  const half = length / 2;
  const dadoH = 0.62;
  const eaveH = 3.50;
  const wallZ = -0.18;

  let minRelG = 0;
  for (let i = 0; i <= 8; i++) {
    const x = -half + (length * i) / 8;
    minRelG = Math.min(minRelG, groundAtX(x) - slabY);
  }
  const stoneLo = Math.max(bottomY - slabY, minRelG - 0.35);
  const relG = (x) => groundAtX(x) - slabY;

  // Watertight mortar backing below dado + rough stone low base flush at z = 0
  kit.box(C.mortar, 0, (stoneLo + dadoH) / 2, wallZ / 2, length, dadoH - stoneLo, -wallZ);
  roughStoneCourses(kit, -half, half, Math.max(stoneLo, minRelG - 0.22), dadoH, 0, stoneSeed, relG, stoneScale);

  // Solid pale yellow rear wall + simple top eave trim band
  kit.box(C.wall, 0, (dadoH + eaveH) / 2, wallZ / 2, length, eaveH - dadoH, -wallZ);
  kit.box(C.pierShade, 0, eaveH - 0.08, -0.02, length, 0.16, 0.08);

  const bays = Math.max(1, Math.round(length / pierSpacing));
  const pitch = length / bays;
  for (let b = 0; b <= bays; b++) {
    if (!endPiers && (b === 0 || b === bays)) continue;
    const px = -half + b * pitch;
    const pw = b === 0 || b === bays ? 0.34 : 0.38;
    const cx = b === 0 ? px + pw / 2 : b === bays ? px - pw / 2 : px;
    kit.box(C.pier, cx, (dadoH + eaveH) / 2, -0.09, pw, eaveH - dadoH, 0.18);
    kit.box(C.pierShade, cx, dadoH + 0.06, -0.08, pw + 0.04, 0.12, 0.20);
  }
}

// Steep silver corrugated pitched shed roof with optional row of recessed strip
// clerestories lifting from the main slope.
// Supports slope rising toward -d ('ene' eave at dEave, ridge at dRidge < dEave)
// OR rising toward +d ('wsw' eave at dEave, ridge at dRidge > dEave).
function corrugatedShedRoof(frame, {
  s0, s1,
  dEave, dRidge, dBack,
  yEave, yRidge, yBack,
  clerestories = 0,
  sheetPitch = 0.82,
}) {
  const { block, pt, quadPosD, quadNegD, quadUp, quadDown } = frame;
  const span = s1 - s0;
  const slopesTowardPosD = dEave > dRidge; // true = faces ENE (+d), false = faces WSW (-d)

  const yOnSlope = (d) => {
    const t = (d - dEave) / (dRidge - dEave);
    return yEave + t * (yRidge - yEave);
  };

  // Emit one corrugated metallic silver roof strip between sa and sb across [da, db]
  function emitCorrugatedSpan(sa, sb, da, db, yA, yB, thick = 0.12) {
    const w = sb - sa;
    if (w < 0.05) return;
    const sheets = Math.max(1, Math.round(w / sheetPitch));
    const sw = w / sheets;
    const d0 = Math.min(da, db);
    const d1 = Math.max(da, db);
    const y0 = da < db ? yA : yB;
    const y1 = da < db ? yB : yA;

    for (let i = 0; i < sheets; i++) {
      const x0 = sa + i * sw;
      const x1 = x0 + sw;
      const tint = C.silver[(i * 3 + Math.round(sa)) % C.silver.length];
      // Upper silver corrugated sheet face
      quadUp(tint, x0, x1, d0, d1, y0, y0, y1, y1);
      // Raised narrow standing-seam corrugation rib on sheet joint
      const rw = Math.min(0.055, sw * 0.08);
      quadUp(C.silverRib, x0, x0 + rw, d0, d1, y0 + 0.045, y0 + 0.045, y1 + 0.045, y1 + 0.045);
      block.face(
        C.silverDark,
        pt(x0 + rw, y0, d0),
        pt(x0 + rw, y1, d1),
        pt(x0 + rw, y1 + 0.045, d1),
        pt(x0 + rw, y0 + 0.045, d0),
      );
      block.face(
        C.silverCap,
        pt(x0, y1, d1),
        pt(x0, y0, d0),
        pt(x0, y0 + 0.045, d0),
        pt(x0, y1 + 0.045, d1),
      );
    }
    // Shaded metal roof underside soffit
    quadDown(C.soffit, sa, sb, d0, d1, y0 - thick, y0 - thick, y1 - thick, y1 - thick);
  }

  // Main steep silver corrugated front pitch
  emitCorrugatedSpan(s0, s1, dEave, dRidge, yEave, yRidge, 0.14);

  // Crisp eave fascia lip along dEave
  if (slopesTowardPosD) {
    quadPosD(C.silverCap, s0, s1, yEave - 0.16, yEave + 0.03, dEave);
  } else {
    quadNegD(C.silverCap, s0, s1, yEave - 0.16, yEave + 0.03, dEave);
  }

  // Ridge cap flashing along dRidge
  const capHalf = 0.16;
  quadUp(C.silverCap, s0, s1, dRidge - capHalf, dRidge + capHalf, yRidge + 0.06);
  quadPosD(C.silverRib, s0, s1, yRidge - 0.04, yRidge + 0.06, dRidge + capHalf);
  quadNegD(C.silverRib, s0, s1, yRidge - 0.04, yRidge + 0.06, dRidge - capHalf);

  // Short counter-pitched rear roof back to spine wall (watertight seal)
  if (dBack !== undefined && Math.abs(dBack - dRidge) > 0.1) {
    emitCorrugatedSpan(s0, s1, dRidge, dBack, yRidge, yBack, 0.14);
    if (dBack < dRidge) {
      quadNegD(C.silverDark, s0, s1, yBack - 0.16, yBack + 0.02, dBack);
    } else {
      quadPosD(C.silverDark, s0, s1, yBack - 0.16, yBack + 0.02, dBack);
    }
  }

  // Row of recessed strip clerestories lifting cleanly from the steep slope
  if (clerestories > 0) {
    const dir = slopesTowardPosD ? 1 : -1; // +1 faces +d (ENE), -1 faces -d (WSW)
    const run = Math.abs(dEave - dRidge);
    const dFront = dEave - dir * Math.min(4.0, run * 0.27);
    const dTail = dEave - dir * Math.min(9.3, run * 0.64);
    const dGlass = dFront - dir * 0.56;
    const dBrow = dFront + dir * 0.54;
    const yBaseFront = yOnSlope(dFront);
    const yTail = yOnSlope(dTail);
    const lift = 1.24;
    const yBrow = yBaseFront + lift + 0.06;

    const margin = Math.min(1.4, span * 0.06);
    const usable = span - 2 * margin;
    const gap = Math.min(1.9, usable / (clerestories * 4.2));
    const cw = (usable - gap * (clerestories - 1)) / clerestories;

    for (let k = 0; k < clerestories; k++) {
      const ca = s0 + margin + k * (cw + gap);
      const cb = ca + cw;

      // Lifted corrugated silver brow roof sloping back onto main roof slope
      emitCorrugatedSpan(ca, cb, dBrow, dTail, yBrow, yTail + 0.04, 0.10);

      // Front metal fascia of lifted clerestory brow
      if (slopesTowardPosD) {
        quadPosD(C.silverCap, ca, cb, yBrow - 0.12, yBrow + 0.04, dBrow);
      } else {
        quadNegD(C.silverCap, ca, cb, yBrow - 0.12, yBrow + 0.04, dBrow);
      }

      // Recessed dark clerestory glazing ribbon (set 0.56 m behind dFront, 1.10 m under brow)
      const gLo = yBaseFront + 0.14;
      const gHi = yBaseFront + lift - 0.06;
      const emitFace = slopesTowardPosD ? quadPosD : quadNegD;
      emitFace(C.mullion, ca + 0.14, cb - 0.14, gLo - 0.06, gHi + 0.06, dGlass - dir * 0.04);
      emitFace(C.clereGlass, ca + 0.18, cb - 0.18, gLo, gHi, dGlass);

      // Clerestory vertical dark mullions + sloped silver apron flashing to roof
      const mullions = Math.max(3, Math.round(cw / 1.15));
      for (let m = 1; m < mullions; m++) {
        const ms = ca + 0.18 + ((cw - 0.36) * m) / mullions;
        emitFace(C.mullion, ms - 0.025, ms + 0.025, gLo, gHi, dGlass + dir * 0.03);
      }
      // Horizontal clerestory sill apron flashing between dGlass and dFront
      quadUp(
        C.silverRib,
        ca + 0.14,
        cb - 0.14,
        Math.min(dGlass, dFront),
        Math.max(dGlass, dFront),
        dGlass < dFront ? gLo - 0.06 : yBaseFront + 0.03,
        dGlass < dFront ? gLo - 0.06 : yBaseFront + 0.03,
        dGlass < dFront ? yBaseFront + 0.03 : gLo - 0.06,
        dGlass < dFront ? yBaseFront + 0.03 : gLo - 0.06,
      );

      // Solid dark weathered concrete/steel triangular side cheeks sealing both ends
      const cheekT = 0.15;
      const yBrowAtFront = yBrow + ((yTail + 0.04 - yBrow) * (dFront - dBrow)) / (dTail - dBrow || 1);
      for (const [cs0, cs1] of [[ca, ca + cheekT], [cb - cheekT, cb]]) {
        const pTail = [dTail, yTail + 0.04];
        const pFrontLo = [dFront, yBaseFront];
        const pFrontHi = [dFront, yBrowAtFront];
        const pFrontUnder = [dFront, yBrow - 0.12];
        const pBrowLo = [dBrow, yBrow - 0.12];
        const pBrowHi = [dBrow, yBrow];

        // Convex watertight decomposition: main triangle + brow fin quad
        const emitSide = (sVal, rev) => {
          const mk = ([dv, yv]) => pt(sVal, yv, dv);
          const tri = slopesTowardPosD
            ? [mk(pTail), mk(pFrontLo), mk(pFrontHi)]
            : [mk(pFrontHi), mk(pFrontLo), mk(pTail)];
          const fin = slopesTowardPosD
            ? [mk(pFrontUnder), mk(pBrowLo), mk(pBrowHi), mk(pFrontHi)]
            : [mk(pFrontHi), mk(pBrowHi), mk(pBrowLo), mk(pFrontUnder)];
          block.face(C.conc[1], ...(rev ? tri.slice().reverse() : tri));
          block.face(C.conc[1], ...(rev ? fin.slice().reverse() : fin));
        };
        emitSide(cs1, false);
        emitSide(cs0, true);
        // Front vertical face of cheek pier
        emitFace(C.concDark, cs0, cs1, yBaseFront, yBrowAtFront, dFront);
      }
    }
  }
}

// Projecting dark weathered board-formed concrete raked gable wall.
// Follows the asymmetric pitched shed roof profile, rising +parapet proud of
// the silver corrugated sheets. Projects forward overhead above y >= corbelY
// while staying flush to the footprint collision plane at pedestrian grade.
function concreteGableWall(frame, {
  sCenter,
  thickness = 0.48,
  bottomY,
  corbelY,
  dWallFront,
  dOverheadFront,
  dRidge,
  dBack,
  yFrontEave,
  yRidge,
  yBack,
  parapet = 0.36,
}) {
  const { block, pt, quadPosD, quadNegD, quadUp, quadDown } = frame;
  const s0 = sCenter - thickness / 2;
  const s1 = sCenter + thickness / 2;
  const facesPosD = dOverheadFront > dRidge;

  // Profile top elevation y(d) along the raked concrete parapet
  const yTopFront = yFrontEave + parapet;
  const yTopRidge = yRidge + parapet;
  const yTopBack = yBack + parapet;

  // Helper to emit a solid vertical-sided concrete prism between (dA..dB) with
  // sloped top (yA..yB) and horizontal bottom yLo, subdivided into weathered
  // horizontal board-form concrete lifts on both faces.
  function rakedSlab(dA, dB, yLo, yTopA, yTopB, includeFrontFace, includeBackFace) {
    const d0 = Math.min(dA, dB);
    const d1 = Math.max(dA, dB);
    const y0 = dA < dB ? yTopA : yTopB;
    const y1 = dA < dB ? yTopB : yTopA;

    // Both vertical gable faces (+s at s1, -s at s0) split analytically into
    // horizontal weathered concrete lifts with zero collinear boundary slivers.
    const maxY = Math.max(y0, y1);
    const liftH = 1.15;
    const lifts = Math.max(1, Math.ceil((maxY - yLo) / liftH));
    const slope = (y1 - y0) / (d1 - d0 || 1);
    const yLine = (dv) => y0 + slope * (dv - d0);
    for (let i = 0; i < lifts; i++) {
      const ya = yLo + i * liftH;
      const yb = Math.min(maxY, ya + liftH);
      if (yb - ya < 0.02 || maxY <= ya + 0.02) continue;
      let a = d0;
      let b = d1;
      if (Math.abs(slope) > 1e-5) {
        const dAtYa = d0 + (ya - y0) / slope;
        if (y0 < ya) a = Math.max(d0, dAtYa);
        if (y1 < ya) b = Math.min(d1, dAtYa);
      }
      if (b - a < 0.02) continue;

      const yaTop = yLine(a);
      const ybTop = yLine(b);
      const poly = [[a, ya], [b, ya]];
      const topB = Math.min(yb, ybTop);
      const topA = Math.min(yb, yaTop);
      if (topB > ya + 0.01) poly.push([b, topB]);
      // Insert exact knee vertex ONLY when the raked top crosses y = yb strictly inside (a, b)
      if ((yaTop - yb) * (ybTop - yb) < 0 && Math.abs(slope) > 1e-5) {
        const dKnee = d0 + (yb - y0) / slope;
        if (dKnee > a + 0.02 && dKnee < b - 0.02) poly.push([dKnee, yb]);
      }
      if (topA > ya + 0.01) poly.push([a, topA]);
      if (poly.length < 3) continue;

      const col = C.conc[(i + Math.abs(Math.round(sCenter))) % C.conc.length];
      // Positive +s face at s1 (CCW in (d, y) gives normal n x Y = +u)
      block.face(col, ...poly.map(([dv, yv]) => pt(s1, yv, dv)));
      // Negative -s face at s0 (reversed)
      block.face(col, ...poly.slice().reverse().map(([dv, yv]) => pt(s0, yv, dv)));
    }

    // Raked top concrete coping cap (slightly wider & darker)
    quadUp(C.concCoping, s0 - 0.04, s1 + 0.04, d0, d1, y0 + 0.07, y0 + 0.07, y1 + 0.07, y1 + 0.07);
    block.face(
      C.concDark,
      pt(s1 + 0.04, y0 - 0.02, d0),
      pt(s1 + 0.04, y1 - 0.02, d1),
      pt(s1 + 0.04, y1 + 0.07, d1),
      pt(s1 + 0.04, y0 + 0.07, d0),
    );
    block.face(
      C.concDark,
      pt(s0 - 0.04, y1 - 0.02, d1),
      pt(s0 - 0.04, y0 - 0.02, d0),
      pt(s0 - 0.04, y0 + 0.07, d0),
      pt(s0 - 0.04, y1 + 0.07, d1),
    );
    // Underside of slab
    quadDown(C.concDark, s0, s1, d0, d1, yLo);

    if (includeFrontFace) {
      if (dA > dB) quadPosD(C.conc[2], s0, s1, yLo, yTopA, dA);
      else quadNegD(C.conc[2], s0, s1, yLo, yTopA, dA);
    }
    if (includeBackFace) {
      if (dB < dA) quadNegD(C.conc[1], s0, s1, yLo, yTopB, dB);
      else quadPosD(C.conc[1], s0, s1, yLo, yTopB, dB);
    }
  }

  // Main gable wall body inside the collision plane [dWallFront .. dRidge]
  const yAtWallFront = yTopFront + ((yTopRidge - yTopFront) * (dWallFront - dOverheadFront)) / (dRidge - dOverheadFront || 1);
  rakedSlab(dWallFront, dRidge, bottomY, yAtWallFront, yTopRidge, true, false);

  // Rear half of concrete gable wall [dRidge .. dBack]
  if (Math.abs(dBack - dRidge) > 0.1) {
    rakedSlab(dRidge, dBack, bottomY, yTopRidge, yTopBack, false, true);
  } else {
    if (facesPosD) quadNegD(C.conc[1], s0, s1, bottomY, yTopRidge, dRidge);
    else quadPosD(C.conc[1], s0, s1, bottomY, yTopRidge, dRidge);
  }

  // Projecting overhead weathered concrete gable fin cantilevered past the eaves
  if (Math.abs(dOverheadFront - dWallFront) > 0.08) {
    rakedSlab(dOverheadFront, dWallFront, corbelY, yTopFront, yAtWallFront, true, false);
    // Bold angled concrete corbel knee under the projecting fin (kept >=2.40 m headroom)
    const kneeH = 0.28;
    const d0 = Math.min(dWallFront, dOverheadFront);
    const d1 = Math.max(dWallFront, dOverheadFront);
    const pA = [dWallFront, corbelY - kneeH];
    const pB = [dWallFront, corbelY];
    const pC = [dOverheadFront, corbelY];
    const tri = facesPosD ? [pA, pC, pB] : [pB, pC, pA];
    block.face(C.concDark, ...tri.map(([dv, yv]) => pt(s1, yv, dv)));
    block.face(C.concDark, ...tri.slice().reverse().map(([dv, yv]) => pt(s0, yv, dv)));
    // Sloped underside of concrete corbel
    quadDown(
      C.concDark, s0, s1, d0, d1,
      dWallFront < dOverheadFront ? corbelY - kneeH : corbelY,
      dWallFront < dOverheadFront ? corbelY - kneeH : corbelY,
      dWallFront < dOverheadFront ? corbelY : corbelY - kneeH,
      dWallFront < dOverheadFront ? corbelY : corbelY - kneeH,
    );
  }
}

// Recessed departmental entrance vestibule on the WSW primary frontage
// (Zone 4A, edge 2, dWall = -36.43, s = 45.48..53.56), recessed +2.65 m inside
// the mapped collider and framed by the projecting dark weathered concrete gable
// walls at s = 45.26 (beside projecting Zone 4B) and s = 53.80, with a
// terrain-hugging concrete entrance path connecting to the WSW service road.
function buildWswRecessedEntrance(frame, s0, s1, dWall, slabY, bottomY) {
  const { block, pt, gAt, kitAt, sdBox, quadNegD, quadUp } = frame;
  const recessD = dWall + 2.65;
  const sMid = (s0 + s1) / 2;
  const width = s1 - s0;
  const soffitY = slabY + 3.12;
  const eaveY = slabY + 3.48;
  const gradeAtDoor = gAt(sMid, dWall - 0.25);

  // Recessed vestibule floor landing & 5 concrete entry steps inside [dWall, recessD]
  const steps = 5;
  const tread = 0.28;
  const stepSpan = steps * tread;
  sdBox(C.concStep, s0, s1, bottomY, slabY, dWall + stepSpan, recessD + 0.15, C.concWalk);
  const stepRise = Math.max(0.10, (slabY - gradeAtDoor) / steps);
  for (let i = 0; i < steps; i++) {
    const sy = slabY - stepRise * (i + 1);
    const dBack = dWall + stepSpan - i * tread;
    const dFront = dBack - tread;
    sdBox(
      i % 2 ? C.concStep : C.concCurb,
      s0 + 0.28,
      s1 - 0.28,
      bottomY,
      sy + stepRise * 0.85,
      dFront,
      dBack,
      C.concWalk,
    );
  }

  // Deep weathered concrete cheek returns framing the shadowed recess
  sdBox(C.conc[0], s0, s0 + 0.36, bottomY, eaveY, dWall, recessD, C.concCoping);
  sdBox(C.conc[0], s1 - 0.36, s1, bottomY, eaveY, dWall, recessD, C.concCoping);
  // Warm pale yellow inner vestibule jamb pilasters catching side light
  sdBox(C.pier, s0 + 0.36, s0 + 0.54, slabY, soffitY, dWall + 0.42, recessD);
  sdBox(C.pier, s1 - 0.54, s1 - 0.36, slabY, soffitY, dWall + 0.42, recessD);

  // Sheltered vestibule ceiling soffit & cantilevered dark weathered concrete canopy brow
  const browD = dWall - 1.24;
  sdBox(C.conc[2], s0 - 0.08, s1 + 0.08, soffitY, eaveY + 0.08, browD, recessD, C.concCoping, C.soffit);
  // Crisp white fascia inlay stripe on the WSW-facing concrete entrance brow
  quadNegD(C.louverTop, s0 + 0.08, s1 - 0.08, soffitY + 0.08, soffitY + 0.20, browD - 0.015);

  // Recessed back vestibule wall (d = recessD) facing WSW with dark glazed double doors & sidelights
  const backKit = kitAt(sMid, slabY, recessD, 'wsw');
  const innerW = width - 0.72;
  backKit.box(C.wall, 0, (soffitY - slabY) / 2, -0.08, innerW, soffitY - slabY, 0.16);
  for (const side of [-1, 1]) {
    const wx = side * (innerW / 2 - 0.75);
    backKit.box(C.stone[1], wx, 0.35, 0.02, 1.45, 0.70, 0.06);
  }

  // Wide dark bronze/charcoal aluminum entrance storefront (4.8 m wide x 2.96 m tall)
  const storeW = Math.min(4.8, innerW - 0.8);
  const doorW = 2.16;
  const doorH = 2.38;
  const transH = 2.96;
  backKit.box(C.doorFrame, 0, transH / 2, 0.03, storeW + 0.16, transH, 0.09);
  // Glazed sidelights & full-width upper transom ribbon
  backKit.box(C.doorGlass, 0, (doorH + transH) / 2, 0.075, storeW - 0.06, transH - doorH - 0.08, 0.025);
  for (const side of [-1, 1]) {
    const sx = side * ((doorW + storeW) / 4);
    const sw = (storeW - doorW) / 2 - 0.08;
    if (sw > 0.2) {
      backKit.box(C.doorGlass, sx, doorH / 2 + 0.06, 0.07, sw, doorH - 0.18, 0.025);
    }
    // Double glass entry doors with vertical aluminum stiles & silver push bars
    const dx = side * (doorW / 4);
    backKit.box(C.mullion, dx, doorH / 2, 0.08, doorW / 2 - 0.04, doorH - 0.04, 0.04);
    backKit.box(C.doorGlass, dx, doorH / 2 + 0.14, 0.102, doorW / 2 - 0.18, doorH - 0.42, 0.02);
    backKit.box(C.pushBar, side * 0.12, 1.12, 0.135, 0.035, 0.56, 0.045);
  }
  // Transom vertical mullions
  for (let m = -2; m <= 2; m++) {
    backKit.box(C.doorFrame, m * (storeW / 6), (doorH + transH) / 2, 0.09, 0.045, transH - doorH, 0.04);
  }

  // Clean concrete entrance apron pad directly outside the WSW steps
  const padS0 = sMid - 2.25;
  const padS1 = sMid + 2.25;
  const padD1 = dWall - 0.02;
  const padD0 = dWall - 2.15;
  const g00 = gAt(padS0, padD0) + 0.024;
  const g10 = gAt(padS1, padD0) + 0.024;
  const g11 = gAt(padS1, padD1) + 0.024;
  const g01 = gAt(padS0, padD1) + 0.024;
  quadUp(C.concWalk, padS0, padS1, padD0, padD1, g00, g10, g11, g01);
  // Subtle concrete apron edge cheeks down into soil
  block.face(C.concCurb, pt(padS0, g00 - 0.12, padD0), pt(padS1, g10 - 0.12, padD0), pt(padS1, g10, padD0), pt(padS0, g00, padD0));

  // Segmented terrain-hugging concrete entrance path connecting the apron out
  // to the WSW service road pavement edge (sm-283-0 / sm-289-0 at d = -47.20).
  const walkS0 = sMid - 1.35;
  const walkS1 = sMid + 1.35;
  const walkDStart = padD0;
  const walkDEnd = -47.20;
  const walkSegs = 6;
  for (let i = 0; i < walkSegs; i++) {
    const dHi = walkDStart + ((walkDEnd - walkDStart) * i) / walkSegs;
    const dLo = walkDStart + ((walkDEnd - walkDStart) * (i + 1)) / walkSegs;
    const y00 = gAt(walkS0, dLo) + 0.024;
    const y10 = gAt(walkS1, dLo) + 0.024;
    const y11 = gAt(walkS1, dHi) + 0.024;
    const y01 = gAt(walkS0, dHi) + 0.024;
    quadUp(C.concWalk, walkS0, walkS1, dLo, dHi, y00, y10, y11, y01);
    const ycL = (y00 + y01) / 2;
    const ycR = (y10 + y11) / 2;
    sdBox(C.concCurb, walkS0 - 0.10, walkS0, ycL - 0.14, ycL + 0.032, dLo, dHi, C.concWalk);
    sdBox(C.concCurb, walkS1, walkS1 + 0.10, ycR - 0.14, ycR + 0.032, dLo, dHi, C.concWalk);
  }
}

// Secondary University Avenue recessed court entrance on edge 15 (s=79.70, d=-17.84..-0.92).
function buildUnivAveCourtWall(frame, sWall, d0, d1, slabY, bottomY) {
  const { gAt, kitAt, sdBox, quadUp } = frame;
  const dMid = (d0 + d1) / 2;
  const span = d1 - d0;
  const wallKit = kitAt(sWall, slabY, dMid, 'sse');

  // Main louvered facade spanning the 16.93 m recessed University Ave court
  louveredWall(wallKit, span, {
    slabY,
    groundAtX: (x) => gAt(sWall, dMid + x),
    bottomY,
    louverDepth: 0.96,
    pierSpacing: 4.2,
    stoneSeed: 55,
    withLouvers: true,
    endPiers: true,
    doorGap: [-1.35, 1.35],
  });

  // Recessed central departmental double doors + shaded concrete canopy brow
  const doorKit = kitAt(sWall, slabY, dMid, 'sse');
  const gDoor = gAt(sWall, dMid);
  const doorW = 2.4;
  const doorH = 2.55;
  doorKit.box(C.doorFrame, 0, doorH / 2, -0.16, doorW + 0.24, doorH + 0.12, 0.28);
  for (const side of [-1, 1]) {
    doorKit.box(C.doorGlass, side * 0.56, doorH / 2 + 0.08, -0.02, 1.02, doorH - 0.28, 0.04);
    doorKit.box(C.pushBar, side * 0.12, 1.15, 0.03, 0.035, 0.52, 0.045);
  }
  // Overhead concrete entrance canopy projecting into the court
  doorKit.box(C.conc[2], 0, 2.86, 0.72, 3.8, 0.26, 1.55);
  doorKit.box(C.louverTop, 0, 2.75, 1.48, 3.74, 0.08, 0.06);

  // Concrete entry steps descending cleanly into the recessed court to meet grade
  const steps = Math.max(2, Math.min(6, Math.ceil((slabY - gDoor) / 0.18)));
  for (let i = 0; i < steps; i++) {
    const sy = slabY - ((slabY - gDoor) * (i + 1)) / steps;
    const zNear = 0.02 + i * 0.30;
    sdBox(
      i % 2 ? C.concStep : C.concCurb,
      sWall + zNear,
      sWall + zNear + 0.30,
      bottomY,
      sy + 0.14,
      dMid - 1.55,
      dMid + 1.55,
      C.concWalk,
    );
  }
  // Short paved walkway strip through the recessed court toward University Ave walkway
  const walkS0 = sWall + steps * 0.30;
  const walkS1 = sWall + 6.4;
  const g1 = gAt(walkS0, dMid - 1.2) + 0.025;
  const g2 = gAt(walkS1, dMid - 1.2) + 0.025;
  const g3 = gAt(walkS1, dMid + 1.2) + 0.025;
  const g4 = gAt(walkS0, dMid + 1.2) + 0.025;
  quadUp(C.concWalk, walkS0, walkS1, dMid - 1.2, dMid + 1.2, g1, g2, g3, g4);
}

// Faceted burgundy leafy shrub rosette built via modelKit.face (zero templates).
function burgundyShrub(kit, seed, scale = 1) {
  const rnd = makeRng(seed);
  const branches = 6;
  for (let i = 0; i < branches; i++) {
    const a = i * 2.399963 + 0.25 * rnd();
    const tilt = 0.22 + 0.16 * (i % 3);
    const h = (0.50 + 0.24 * rnd()) * scale;
    const r = (0.26 + 0.15 * rnd()) * scale;
    const tx = Math.cos(a) * r;
    const tz = Math.sin(a) * r;

    // 2 broad angled burgundy tropical leaves per branch (Cordyline / Acalypha feel)
    for (let j = 0; j < 2; j++) {
      const f = 0.48 + j * 0.36;
      const ox = tx * f;
      const oy = h * f;
      const oz = tz * f;
      const la = a + (j % 2 ? 1 : -1) * (0.45 + 0.45 * rnd());
      const leafL = (0.26 + 0.11 * rnd()) * scale;
      const leafW = (0.095 + 0.036 * rnd()) * scale;
      const ca = Math.cos(la);
      const sa = Math.sin(la);
      const p = (u, v, y) => [ox + u * ca - v * sa, oy + y, oz + u * sa + v * ca];

      const base = p(0, 0, -0.05);
      const midL = p(leafL * 0.48, -leafW, tilt * 0.16);
      const midR = p(leafL * 0.48, leafW, tilt * 0.16);
      const tip = p(leafL, 0, tilt * 0.04 - 0.04);
      const tone = C.burgundy[(i + j + Math.floor(rnd() * 3)) % C.burgundy.length];
      const highlight = C.burgundy[(i + j + 1) % C.burgundy.length];
      kit.face(tone, base, midL, tip);
      kit.face(highlight, base, tip, midR);
    }
  }
}

// Row of burgundy leafy shrubs hugging a wall edge with mulched soil strip & stone curb.
function burgundyShrubRow(frame, {
  s0, s1, dWall, dir = 1, spacing = 0.88, seedBase = 100, skipRanges = [],
}) {
  const { gAt, kitAt, quadUp, sdBox } = frame;
  const bedW = 0.62;
  const dA = Math.min(dWall + dir * 0.02, dWall + dir * bedW);
  const dB = Math.max(dWall + dir * 0.02, dWall + dir * bedW);

  const spans = [];
  let cur = s0;
  for (const [k0, k1] of skipRanges.sort((a, b) => a[0] - b[0])) {
    if (k0 > cur + 0.5) spans.push([cur, k0]);
    cur = Math.max(cur, k1);
  }
  if (s1 > cur + 0.5) spans.push([cur, s1]);

  for (const [sa, sb] of spans) {
    // Segmented soil bed & low rough stone border curb following terrain
    const segs = Math.max(1, Math.ceil((sb - sa) / 2.2));
    for (let i = 0; i < segs; i++) {
      const a = sa + ((sb - sa) * i) / segs;
      const b = sa + ((sb - sa) * (i + 1)) / segs;
      const y00 = gAt(a, dA) + 0.032;
      const y10 = gAt(b, dA) + 0.032;
      const y11 = gAt(b, dB) + 0.032;
      const y01 = gAt(a, dB) + 0.032;
      quadUp(C.soil, a, b, dA, dB, y00, y10, y11, y01);
      const curbD0 = dir > 0 ? dB - 0.09 : dA;
      const curbD1 = dir > 0 ? dB : dA + 0.09;
      const yc = dir > 0 ? (y01 + y11) / 2 : (y00 + y10) / 2;
      sdBox(C.stone[2], a, b, yc - 0.16, yc + 0.075, curbD0, curbD1, C.stoneCap);
    }
    // Dense alternating burgundy leafy shrubs
    const count = Math.max(1, Math.floor((sb - sa) / spacing));
    for (let i = 0; i < count; i++) {
      const s = sa + ((i + 0.5) * (sb - sa)) / count;
      const d = dWall + dir * (0.31 + 0.06 * Math.sin(i * 1.9));
      const y = gAt(s, d) + 0.02;
      const sk = kitAt(s, y, d, dir > 0 ? 'ene' : 'wsw');
      burgundyShrub(sk, seedBase + i * 17, 0.96 + 0.16 * Math.cos(i * 2.7));
    }
  }
}

// Sculpted sloped grass verge along the WSW primary frontage (outward in -d,
// with dFar < dNear) bordered by a weathered concrete walk curb.
function buildWswSlopedGrassVerge(frame, s0, s1, dNear, dFar, skipRange = null) {
  const { gAt, quadUp, sdBox } = frame;
  const dMid = (dNear + dFar) / 2;
  const segs = Math.max(2, Math.ceil((s1 - s0) / 2.2));

  for (let i = 0; i < segs; i++) {
    const a = s0 + ((s1 - s0) * i) / segs;
    const b = s0 + ((s1 - s0) * (i + 1)) / segs;
    const mid = (a + b) / 2;
    if (skipRange && mid > skipRange[0] && mid < skipRange[1]) continue;

    // Gentle crowned sloped turf strip draped cleanly over terrain triangles
    const lift = 0.028;
    const crown = 0.062;
    const tintA = C.grass[i % C.grass.length];
    const tintB = C.grass[(i + 1) % C.grass.length];
    quadUp(
      tintB, a, b, dFar, dMid,
      gAt(a, dFar) + lift, gAt(b, dFar) + lift,
      gAt(b, dMid) + crown, gAt(a, dMid) + crown,
    );
    quadUp(
      tintA, a, b, dMid, dNear,
      gAt(a, dMid) + crown, gAt(b, dMid) + crown,
      gAt(b, dNear) + lift, gAt(a, dNear) + lift,
    );

    // Crisp weathered concrete curb bordering the outer WSW edge of the grass verge
    const gy = (gAt(a, dFar) + gAt(b, dFar)) / 2;
    sdBox(C.concCurb, a, b, gy - 0.18, gy + 0.085, dFar - 0.06, dFar + 0.06, C.concWalk);
  }
}

// Dark green wayfinding slab on yellow plinth standing in the WSW entrance
// forecourt beside the approach walk (clear of wall, walk, and pavement).
function buildWayfindingSlab(frame, sPos, dPos, facing = 'wsw') {
  const { gAt, kitAt } = frame;
  const baseY = gAt(sPos, dPos);
  const k = kitAt(sPos, baseY, dPos, facing);

  // Buried rough stone footing + golden-yellow concrete plinth (2.18 m wide)
  k.box(C.stone[4], 0, -0.28, 0, 2.28, 0.72, 0.54);
  k.box(C.plinth, 0, 0.28, 0, 2.16, 0.56, 0.44);
  k.box(C.plinthShade, 0, 0.05, 0, 2.24, 0.10, 0.48);
  k.box(C.plinthCap, 0, 0.585, 0, 2.22, 0.065, 0.48);

  // Dark forest-green wayfinding monolith slab (1.88 m wide x 1.24 m tall)
  const slabLo = 0.615;
  const slabH = 1.24;
  const slabMid = slabLo + slabH / 2;
  k.box(C.signEdge, 0, slabMid, 0, 1.94, slabH + 0.04, 0.21);
  k.box(C.signGreen, 0, slabMid, 0, 1.88, slabH, 0.23);

  // Yellow top accent header strip & subtle bottom divider bar on both faces
  for (const side of [1, -1]) {
    k.box(C.plinth, 0, slabLo + slabH - 0.12, side * 0.122, 1.76, 0.075, 0.02);
    k.box(C.plinthCap, 0, slabLo + 0.12, side * 0.122, 1.66, 0.028, 0.015);
  }

  // Crisp white/cream raised enamel lettering on the street-facing front
  drawSignText(k, 'DPM', 0, slabLo + 0.80, 0.132, 0.076, C.signText);
  drawSignText(k, 'PEST MGMT', 0, slabLo + 0.42, 0.132, 0.036, C.signSub);
}

// Secondary University Avenue burgundy shrubs & compact grass verge along edge 17.
function buildUnivAveFrontagePlanting(frame, sWall, d0, d1) {
  const { gAt, kitAt, quadUp, sdBox } = frame;
  const segs = Math.max(2, Math.ceil((d1 - d0) / 2.2));
  const bedD = 0.52;
  for (let i = 0; i < segs; i++) {
    const a = d0 + ((d1 - d0) * i) / segs;
    const b = d0 + ((d1 - d0) * (i + 1)) / segs;
    quadUp(
      C.soil, sWall + 0.02, sWall + bedD, a, b,
      gAt(sWall + 0.02, a) + 0.03, gAt(sWall + bedD, a) + 0.03,
      gAt(sWall + bedD, b) + 0.03, gAt(sWall + 0.02, b) + 0.03,
    );
    const yc = (gAt(sWall + bedD, a) + gAt(sWall + bedD, b)) / 2;
    sdBox(C.stone[2], sWall + bedD - 0.08, sWall + bedD, yc - 0.14, yc + 0.07, a, b, C.stoneCap);
  }
  const count = Math.max(2, Math.floor((d1 - d0) / 0.92));
  for (let i = 0; i < count; i++) {
    const d = d0 + ((i + 0.5) * (d1 - d0)) / count;
    const s = sWall + 0.26;
    const sk = kitAt(s, gAt(s, d) + 0.02, d, 'sse');
    burgundyShrub(sk, 700 + i * 19, 0.86 + 0.14 * Math.sin(i * 2.1));
  }
}

export function pestManagement(spec) {
  if (spec?.building?.id !== TARGET_ID) return false;

  const { block, ring, bottom, ground } = spec;
  const frame = createFrame(block, ring[10], ring[11], ground);
  const { gAt, kitAt, sdBox, quadNegD, quadPosD, quadNegS } = frame;

  // Terraced single-storey slab levels derived from terrain sampling across each
  // wing so every exposed corner clears ground while keeping low rough-stone
  // bases along the primary WSW frontage across the ~5-7 m hillside slope.
  const Z = {
    s1A: 18.05, // ENE NNW Rear Wing  s in [0.00, 22.11],  d in [-15.42, 0.00]
    s1B: 18.94, // ENE Mid-N Rear     s in [22.11, 36.00], d in [-17.84, 0.00]
    s1C: 21.00, // ENE Mid-S Rear     s in [36.00, 68.00], d in [-17.84, 0.00]
    s1D: 21.68, // ENE SE Rear / Court s in [68.00, 79.70], d in [-17.84, 0.00]
    s2:  22.85, // SE Pavilion        s in [76.78, 89.40], d in [-0.92, +4.50]
    s3:  20.20, // SW Univ Ave Wing   s in [60.72, 84.10], d in [-33.56, -17.84]
    s4A: 17.06, // WSW Central Entry  s in [45.04, 60.72], d in [-36.43, -17.84]
    s4B: 16.05, // WSW HERO WING      s in [22.11, 45.04], d in [-43.32, -17.84]
    s4C: 16.00, // WSW NW Wing        s in [5.71, 22.11],  d in [-34.82, -15.42]
  };

  // 1. Exact 18-vertex perimeter foundation skirt (preserves all building.pts
  //    verbatim for geometry tests and eliminates any corner micro-gaps).
  const edgeDado = [
    Z.s3 + 0.62,  // e0:  SW wing WSW flank
    Z.s4A + 0.62, // e1:  step to 4A
    15.85,        // e2:  4A WSW front (stays buried beneath WSW entrance steps; south bay overbuilds dado)
    Z.s4B + 0.62, // e3:  step to 4B
    Z.s4B + 0.62, // e4:  4B WSW hero front
    Z.s4B + 0.62, // e5:  step back from 4B
    Z.s4C + 0.62, // e6:  4C WSW front
    Z.s4C + 0.62, // e7:  4C NNW end
    Z.s1A + 0.62, // e8:  1A NNW tail WSW
    Z.s1A + 0.62, // e9:  1A NNW gable end
    Z.s1A + 0.62, // e10: ENE rear wall base (higher zones overbuild their own rear base)
    Z.s2 + 0.62,  // e11: SE pavilion NNW gable projection
    Z.s2 + 0.62,  // e12: SE pavilion ENE rear face
    Z.s2 + 0.62,  // e13: SE pavilion SSE Univ Ave gable
    Z.s2 + 0.62,  // e14: SE pavilion court return
    Z.s1D,        // e15: Univ Ave recessed court (stops at door threshold)
    Z.s3 + 0.62,  // e16: SW wing court return
    Z.s3 + 0.62,  // e17: SW wing SSE Univ Ave face
  ];
  emitSurveyFootprintSkirt(block, ring, bottom, (i) => edgeDado[i]);

  // 2. EAST REAR SPINE (ENE edge 10): Restrained rear service elevation
  //    (opposite the WSW primary frontage; zero ENE entrance doors, zero
  //    continuous front window ribbons, zero external eaves louver banks, and
  //    zero ENE-facing roof clerestories).
  const eneRearWings = [
    { s0: 0.48,  s1: 21.87, slab: Z.s1A, dBack: -15.42, dRidge: -12.0, seed: 101, overhang: 0.36 },
    { s0: 22.35, s1: 35.76, slab: Z.s1B, dBack: -17.84, dRidge: -13.5, seed: 202, overhang: 0.36 },
    { s0: 36.24, s1: 67.76, slab: Z.s1C, dBack: -17.84, dRidge: -13.5, seed: 303, overhang: 0.36 },
  ];

  for (const w of eneRearWings) {
    const sMid = (w.s0 + w.s1) / 2;
    const len = w.s1 - w.s0;
    const eaveY = w.slab + 3.48;
    const ridgeY = eaveY + (w.overhang - w.dRidge) * 0.34;
    const backY = ridgeY - Math.abs(w.dBack - w.dRidge) * 0.30;

    // Restrained ENE rear masonry elevation (rough stone base + pale yellow wall & piers)
    const rearKit = kitAt(sMid, w.slab, 0.0, 'ene');
    rearWall(rearKit, len, {
      slabY: w.slab,
      groundAtX: (x) => gAt(sMid - x, 0.0),
      bottomY: bottom,
      pierSpacing: 4.2,
      stoneSeed: w.seed,
      endPiers: true,
    });

    // Solid spine closure wall at dBack sealing East Spine against lower West Wings
    quadNegD(C.wall, w.s0 - 0.26, w.s1 + 0.26, bottom, backY, w.dBack);
    quadNegD(C.conc[1], w.s0 - 0.26, w.s1 + 0.26, backY - 0.45, backY + 0.05, w.dBack - 0.03);

    // Clean silver corrugated rear counter-slope roof (no ENE clerestories)
    corrugatedShedRoof(frame, {
      s0: w.s0 - 0.12,
      s1: w.s1 + 0.12,
      dEave: w.overhang,
      dRidge: w.dRidge,
      dBack: w.dBack - 0.18,
      yEave: eaveY,
      yRidge: ridgeY,
      yBack: backY,
      clerestories: 0,
      sheetPitch: 1.15,
    });
  }

  // Exposed WSW tail wall of Zone 1A along edge 8 (s=0..5.81, d=-15.42)
  const tailKit = kitAt(2.9, Z.s1A, -15.42, 'wsw');
  louveredWall(tailKit, 5.7, {
    slabY: Z.s1A,
    groundAtX: (x) => gAt(2.9 + x, -15.42),
    bottomY: bottom,
    louverDepth: 0.72,
    pierSpacing: 3.0,
    stoneSeed: 19,
    withLouvers: true,
    endPiers: true,
  });

  // 3. ZONE 1D: ENE Rear Closure (s=68.24..76.76) + University Ave Court (edge 15)
  const eave1D = Z.s1D + 3.48;
  const ridge1D = eave1D + (0.36 - (-13.5)) * 0.34;
  const back1D = ridge1D - Math.abs(-17.84 - (-13.5)) * 0.30;
  const rear1DKit = kitAt(72.50, Z.s1D, 0.0, 'ene');
  rearWall(rear1DKit, 8.52, {
    slabY: Z.s1D,
    groundAtX: (x) => gAt(72.50 - x, 0.0),
    bottomY: bottom,
    pierSpacing: 4.2,
    stoneSeed: 344,
    endPiers: true,
  });
  buildUnivAveCourtWall(frame, 79.70, -17.84, -0.92, Z.s1D, bottom);
  // Roof over Zone 1D split cleanly at SE Pavilion edge (s=76.78) so zero roof
  // planes penetrate Zone 2's concrete wall at d=-0.92.
  corrugatedShedRoof(frame, {
    s0: 68.12,
    s1: 76.78,
    dEave: 0.36,
    dRidge: -13.5,
    dBack: -17.84,
    yEave: eave1D,
    yRidge: ridge1D,
    yBack: back1D,
    clerestories: 0,
    sheetPitch: 1.15,
  });
  corrugatedShedRoof(frame, {
    s0: 76.78,
    s1: 79.72,
    dEave: -0.92,
    dRidge: -13.5,
    dBack: -17.84,
    yEave: eave1D + (0.36 - (-0.92)) * 0.34,
    yRidge: ridge1D,
    yBack: back1D,
    clerestories: 0,
    sheetPitch: 1.15,
  });
  // Solid rear spine wall on Zone 1D (d=-17.84) sealing against SW Pavilion Zone 3
  quadNegD(C.wall, 67.9, 79.8, bottom, back1D, -17.84);

  // 4. DARK WEATHERED CONCRETE GABLE WALLS along East Rear Spine (flush rear eave)
  const gableSpecs = [
    { s: 0.24,  slab: Z.s1A, dWall: 0.0, dOver: 0.38, dRidge: -12.0, dBack: -15.42, over: 0.36 },
    { s: 22.11, slab: Z.s1B, dWall: 0.0, dOver: 0.38, dRidge: -13.5, dBack: -17.84, over: 0.36 },
    { s: 36.0,  slab: Z.s1C, dWall: 0.0, dOver: 0.38, dRidge: -13.5, dBack: -17.84, over: 0.36 },
    { s: 68.0,  slab: Z.s1D, dWall: 0.0, dOver: 0.38, dRidge: -13.5, dBack: -17.84, over: 0.36 },
  ];
  for (const g of gableSpecs) {
    const yEave = g.slab + 3.48;
    const yRidge = yEave + (g.over - g.dRidge) * 0.34;
    const yBack = yRidge - Math.abs(g.dBack - g.dRidge) * 0.30;
    concreteGableWall(frame, {
      sCenter: g.s,
      thickness: 0.48,
      bottomY: bottom,
      corbelY: g.slab + 2.68,
      dWallFront: g.dWall,
      dOverheadFront: g.dOver,
      dRidge: g.dRidge,
      dBack: g.dBack,
      yFrontEave: yEave,
      yRidge,
      yBack,
      parapet: 0.36,
    });
  }
  // Upper dark weathered concrete raked gable pediment above University Ave court (edge 15)
  concreteGableWall(frame, {
    sCenter: 79.48,
    thickness: 0.44,
    bottomY: Z.s1D + 3.46,
    corbelY: Z.s1D + 3.46,
    dWallFront: -0.92,
    dOverheadFront: -0.92,
    dRidge: -13.5,
    dBack: -17.84,
    yFrontEave: eave1D + (0.36 - (-0.92)) * 0.34,
    yRidge: ridge1D,
    yBack: back1D,
    parapet: 0.36,
  });

  // 5. ZONE 2: SE PROJECTING CONCRETE GABLE PAVILION (edges 11, 12, 13, 14)
  const eave2 = Z.s2 + 3.42;
  const ridge2 = eave2 + (4.82 - (-0.92)) * 0.35;
  // ENE rear flank (edge 12, d=+4.50, s=76.78..89.40) — restrained rear masonry
  const seRearKit = kitAt(83.08, Z.s2, 4.50, 'ene');
  rearWall(seRearKit, 12.16, {
    slabY: Z.s2,
    groundAtX: (x) => gAt(83.08 - x, 4.50),
    bottomY: bottom,
    pierSpacing: 4.0,
    stoneSeed: 404,
    endPiers: false,
  });
  // Court-facing dark weathered concrete side wall (edge 14, d=-0.92, s=79.70..89.40)
  const seCourtKit = kitAt(84.55, Z.s2, -0.92, 'wsw');
  seCourtKit.box(C.conc[0], 0, (ridge2 - Z.s2) / 2, -0.18, 9.66, ridge2 - Z.s2, 0.36);
  roughStoneCourses(seCourtKit, -4.8, 4.8, -1.35, 0.62, 0.0, 412);
  // High dark clerestory ribbon along concrete court return wall (edge 14)
  seCourtKit.box(C.mullion, 0, 2.38, 0.01, 7.2, 0.96, 0.06);
  seCourtKit.box(C.glass, 0, 2.38, 0.045, 7.06, 0.84, 0.025);
  seCourtKit.box(C.louverFace, 0, 2.94, 0.24, 7.5, 0.14, 0.52);
  // Close internal west face of SE pavilion (s=76.78..79.70, d=-0.92)
  quadNegD(C.conc[1], 76.70, 79.74, bottom, ridge2 + 0.38, -0.92);

  // Silver corrugated shed roof over SE Pavilion
  corrugatedShedRoof(frame, {
    s0: 76.95,
    s1: 89.25,
    dEave: 4.82,
    dRidge: -0.92,
    dBack: -0.92,
    yEave: eave2 - 0.12,
    yRidge: ridge2,
    yBack: ridge2,
    clerestories: 0,
    sheetPitch: 1.05,
  });
  // Dark weathered concrete raked gable end walls at edge 11 (s=76.78) and edge 13 (s=89.40)
  for (const sEnd of [76.98, 89.18]) {
    concreteGableWall(frame, {
      sCenter: sEnd,
      thickness: 0.46,
      bottomY: bottom,
      corbelY: Z.s2 + 2.68,
      dWallFront: 4.50,
      dOverheadFront: 4.84,
      dRidge: -0.92,
      dBack: -0.92,
      yFrontEave: eave2 - 0.12,
      yRidge: ridge2,
      yBack: ridge2,
      parapet: 0.38,
    });
  }
  // Subtle recessed narrow vertical louver slot on University Ave gable end (edge 13)
  const g13Kit = kitAt(89.40, Z.s2, 1.78, 'sse');
  g13Kit.box(C.mullion, 0, 2.22, 0.02, 2.2, 0.92, 0.05);
  g13Kit.box(C.glass, 0, 2.22, 0.05, 2.08, 0.80, 0.02);
  g13Kit.box(C.louverFace, 0, 2.74, 0.22, 2.45, 0.12, 0.46);

  // 6. ZONE 3: SW UNIVERSITY AVENUE & WSW FRONT PAVILION (s=60.72..84.10, d=-33.56..-17.84)
  const eave3 = Z.s3 + 3.45;
  const ridge3 = eave3 + (34.60 - 17.84) * 0.34;
  // University Avenue frontage (edge 17, s=84.10, d=-33.56..-17.84, 15.71 m wide)
  const swUnivKit = kitAt(84.08, Z.s3, -25.70, 'sse');
  louveredWall(swUnivKit, 15.42, {
    slabY: Z.s3,
    groundAtX: (x) => gAt(84.08, -25.70 + x),
    bottomY: bottom,
    louverDepth: 0.96,
    pierSpacing: 3.85,
    stoneSeed: 505,
    withLouvers: true,
    endPiers: true,
  });
  // Primary WSW frontage (edge 0, d=-33.56, s=60.72..84.00, 23.28 m long)
  const swFlankKit = kitAt(72.36, Z.s3, -33.56, 'wsw');
  louveredWall(swFlankKit, 22.84, {
    slabY: Z.s3,
    groundAtX: (x) => gAt(72.36 + x, -33.56),
    bottomY: bottom,
    louverDepth: 1.04,
    pierSpacing: 3.85,
    stoneSeed: 515,
    withLouvers: true,
    endPiers: true,
  });
  // Projecting court return wall (edge 16, d=-17.84, s=79.70..84.10):
  // rough stone base + pale yellow single-storey lower wall + dark concrete upper gable
  sdBox(C.conc[0], 79.66, 84.15, Z.s3 + 3.45, ridge3 + 0.36, -18.28, -17.84, C.concCoping);
  const e16Kit = kitAt(81.90, Z.s3, -17.84, 'ene');
  e16Kit.box(C.wall, 0, 2.04, -0.22, 4.46, 2.86, 0.44);
  roughStoneCourses(e16Kit, -2.23, 2.23, -1.2, 0.62, 0, 522, (x) => gAt(81.90 - x, -17.84) - Z.s3);
  e16Kit.box(C.mullion, 0, 1.85, 0.01, 2.6, 1.24, 0.05);
  e16Kit.box(C.glass, 0, 1.85, 0.04, 2.48, 1.12, 0.02);
  e16Kit.box(C.louverFace, 0, 2.66, 0.32, 3.1, 0.14, 0.64);
  // Steep silver corrugated shed roof over SW Pavilion sloping toward WSW (d=-33.56)
  corrugatedShedRoof(frame, {
    s0: 60.86,
    s1: 83.92,
    dEave: -34.60,
    dRidge: -17.84,
    dBack: -17.84,
    yEave: eave3,
    yRidge: ridge3,
    yBack: ridge3,
    clerestories: 3,
    sheetPitch: 0.82,
  });
  // Dark weathered concrete gable walls on Zone 3 (upper Univ Ave pediment + step to 4A)
  concreteGableWall(frame, {
    sCenter: 83.90,
    thickness: 0.44,
    bottomY: Z.s3 + 3.44,
    corbelY: Z.s3 + 3.44,
    dWallFront: -33.56,
    dOverheadFront: -34.78,
    dRidge: -17.84,
    dBack: -17.84,
    yFrontEave: eave3,
    yRidge: ridge3,
    yBack: ridge3,
    parapet: 0.38,
  });
  concreteGableWall(frame, {
    sCenter: 60.72,
    thickness: 0.46,
    bottomY: bottom,
    corbelY: Z.s3 + 2.68,
    dWallFront: -33.56,
    dOverheadFront: -34.78,
    dRidge: -17.84,
    dBack: -17.84,
    yFrontEave: eave3,
    yRidge: ridge3,
    yBack: ridge3,
    parapet: 0.38,
  });

  // 7. PRIMARY WSW HERO FRONTAGE WINGS (Zones 4A Recessed Entrance, 4B Hero Wing, 4C NW Wing)
  //    Stepped cleanly along the WSW service road corridor with steep silver corrugated
  //    shed roofs, WSW-facing recessed strip clerestories, deep external white eaves louvers,
  //    continuous dark window ribbons, pale yellow structural piers, low rough-stone bases,
  //    projecting dark weathered concrete raked gable walls, and the primary WSW recessed
  //    departmental entrance + approach walk.

  // 7a. ZONE 4A: WSW Central Recessed Entrance (s=45.48..53.56) + South Louvered Bay (s=54.04..60.48)
  const eave4A = Z.s4A + 3.48;
  const dWall4A = -36.43;
  const dEave4A = dWall4A - 1.08;
  const dRidge4A = dWall4A + 17.5;
  const ridge4A = eave4A + (dRidge4A - dEave4A) * 0.34;
  const back4A = ridge4A - (-17.84 - dRidge4A) * 0.24;

  buildWswRecessedEntrance(frame, 45.48, 53.56, dWall4A, Z.s4A, bottom);

  const w4ASouthKit = kitAt(57.26, Z.s4A, dWall4A, 'wsw');
  louveredWall(w4ASouthKit, 6.44, {
    slabY: Z.s4A,
    groundAtX: (x) => gAt(57.26 + x, dWall4A),
    bottomY: bottom,
    louverDepth: 1.02,
    pierSpacing: 3.22,
    stoneSeed: 601,
    withLouvers: true,
    endPiers: true,
  });

  // Steep silver corrugated shed roofs over Zone 4A (clear over entrance, 1 clerestory over south bay)
  corrugatedShedRoof(frame, {
    s0: 45.12,
    s1: 53.80,
    dEave: dEave4A,
    dRidge: dRidge4A,
    dBack: -17.84,
    yEave: eave4A,
    yRidge: ridge4A,
    yBack: back4A,
    clerestories: 0,
    sheetPitch: 0.82,
  });
  corrugatedShedRoof(frame, {
    s0: 53.80,
    s1: 60.64,
    dEave: dEave4A,
    dRidge: dRidge4A,
    dBack: -17.84,
    yEave: eave4A,
    yRidge: ridge4A,
    yBack: back4A,
    clerestories: 1,
    sheetPitch: 0.82,
  });

  // Projecting dark weathered concrete raked gable walls framing the WSW recessed entrance & step to Zone 3
  for (const [sGable, thick] of [[45.26, 0.44], [53.80, 0.48], [60.50, 0.44]]) {
    concreteGableWall(frame, {
      sCenter: sGable,
      thickness: thick,
      bottomY: bottom,
      corbelY: Z.s4A + 2.68,
      dWallFront: dWall4A,
      dOverheadFront: dEave4A - 0.22,
      dRidge: dRidge4A,
      dBack: -17.84,
      yFrontEave: eave4A,
      yRidge: ridge4A,
      yBack: back4A,
      parapet: 0.38,
    });
  }
  quadPosD(C.conc[1], 45.04, 60.72, bottom, back4A, -17.84);

  // 7b. ZONE 4B (WSW HERO WING, edges 3-5) & ZONE 4C (NW Wing, edges 6-7)
  const wswHeroWings = [
    // Zone 4B: Deep Mid-West HERO WING (SmartMap DPM pin location, projects +6.91 m WSW of 4A)
    { s0: 22.11, s1: 45.04, dWall: -43.32, dSpine: -17.84, slab: Z.s4B, clere: 3, seed: 602, louver: 1.08, gableS0: true, gableS1: true },
    // Zone 4C: North-West WSW Wing (edges 6, 7)
    { s0: 5.71,  s1: 22.11, dWall: -34.82, dSpine: -15.42, slab: Z.s4C, clere: 2, seed: 603, louver: 0.98, gableS0: true, gableS1: false },
  ];

  for (const ww of wswHeroWings) {
    const sMid = (ww.s0 + ww.s1) / 2;
    const len = ww.s1 - ww.s0;
    const eaveY = ww.slab + 3.48;
    const dEave = ww.dWall - ww.louver;
    const dRidge = Math.min(ww.dSpine, ww.dWall + 17.5);
    const ridgeY = eaveY + (dRidge - dEave) * 0.34;
    const backY = ridgeY - (ww.dSpine - dRidge) * 0.24;

    // Primary WSW elevation (rough stone base, pale yellow piers, dark window ribbon, deep white eaves louvers)
    const wk = kitAt(sMid, ww.slab, ww.dWall, 'wsw');
    louveredWall(wk, len - 0.36, {
      slabY: ww.slab,
      groundAtX: (x) => gAt(sMid + x, ww.dWall),
      bottomY: bottom,
      louverDepth: ww.louver - 0.04,
      pierSpacing: 3.85,
      stoneSeed: ww.seed,
      withLouvers: true,
      endPiers: true,
    });

    // Steep silver corrugated shed roof sloping up from WSW toward spine with WSW clerestories
    corrugatedShedRoof(frame, {
      s0: ww.s0 + 0.08,
      s1: ww.s1 - 0.08,
      dEave,
      dRidge,
      dBack: ww.dSpine,
      yEave: eaveY,
      yRidge: ridgeY,
      yBack: backY,
      clerestories: ww.clere,
      sheetPitch: 0.82,
    });

    // Bold projecting dark weathered concrete raked gable end walls sealing every step & wing end
    if (ww.gableS0) {
      concreteGableWall(frame, {
        sCenter: ww.s0 + 0.22,
        thickness: 0.46,
        bottomY: bottom,
        corbelY: ww.slab + 2.68,
        dWallFront: ww.dWall,
        dOverheadFront: dEave - 0.22,
        dRidge,
        dBack: ww.dSpine,
        yFrontEave: eaveY,
        yRidge: ridgeY,
        yBack: backY,
        parapet: 0.38,
      });
    }
    if (ww.gableS1) {
      concreteGableWall(frame, {
        sCenter: ww.s1 - 0.22,
        thickness: 0.46,
        bottomY: bottom,
        corbelY: ww.slab + 2.68,
        dWallFront: ww.dWall,
        dOverheadFront: dEave - 0.22,
        dRidge,
        dBack: ww.dSpine,
        yFrontEave: eaveY,
        yRidge: ridgeY,
        yBack: backY,
        parapet: 0.38,
      });
    }
    // Close inner spine seal against adjacent uphill East Spine
    quadPosD(C.conc[1], ww.s0, ww.s1, bottom, backY, ww.dSpine);
  }
  // Seal small 2.4 m north step between Zone 1B (d=-17.84) and Zone 1A (d=-15.42) at s=22.11
  quadNegS(C.conc[0], 22.11, bottom, Z.s1B + 8.6, -17.84, -15.42);

  // 8. GROUNDING LANDSCAPE & WAYFINDING ALONG PRIMARY WSW FRONTAGE (edges 0, 2, 4, 6)
  //    - Rows of burgundy leafy shrubs hugging the WSW walls (clear of recessed entrance)
  //    - Sculpted sloped grass verges with concrete curbs along the WSW front wings
  //    - Dark green wayfinding slab ("DPM / PEST MGMT") on yellow plinth beside the WSW
  //      entrance approach and projecting Hero Wing 4B corner, facing WSW.
  burgundyShrubRow(frame, {
    s0: 6.2,
    s1: 21.6,
    dWall: -34.82,
    dir: -1,
    spacing: 0.88,
    seedBase: 801,
  });
  burgundyShrubRow(frame, {
    s0: 22.6,
    s1: 44.5,
    dWall: -43.32,
    dir: -1,
    spacing: 0.86,
    seedBase: 821,
  });
  burgundyShrubRow(frame, {
    s0: 54.2,
    s1: 60.2,
    dWall: -36.43,
    dir: -1,
    spacing: 0.86,
    seedBase: 841,
  });
  burgundyShrubRow(frame, {
    s0: 61.2,
    s1: 83.4,
    dWall: -33.56,
    dir: -1,
    spacing: 0.88,
    seedBase: 861,
  });

  buildWswSlopedGrassVerge(frame, 12.5, 22.11, -35.44, -37.25);
  buildWswSlopedGrassVerge(frame, 22.11, 45.04, -43.94, -45.90);
  buildWswSlopedGrassVerge(frame, 54.0, 60.72, -37.05, -38.95);
  buildWswSlopedGrassVerge(frame, 60.72, 84.00, -34.18, -36.15);

  buildWayfindingSlab(frame, 46.6, -44.2, 'wsw');

  // Matching burgundy wall shrubs along University Avenue frontage (edge 17 & court edge 15)
  buildUnivAveFrontagePlanting(frame, 84.08, -33.2, -18.2);
  buildUnivAveFrontagePlanting(frame, 79.70, -17.4, -11.4);
  buildUnivAveFrontagePlanting(frame, 79.70, -7.2, -1.3);

  return true;
}
