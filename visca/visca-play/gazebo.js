// VSU Gazebo (OSM way 360440991, "University Avenue gazebo").
// Footprint and 8-post octagonal collision layout come from vsu_campus_data.js
// and sites.js; the NW approach follows existing mapped walkway r-360441029
// without extending hardscape onto University Avenue (r-191787047) or the SE
// service road (r-896491527). Visual details are approximations from the
// SmartMap VSU Gazebo reference photo (IMG-0278): roof pitch (~16 deg), silver
// sheet corrugation pitch, scalloped dark-green eave fringe, dark diagonal
// lattice panels across the 6 upper side bays directly under the green eave
// above head height (keeping the NW center entrance bay and opposite SE
// through-view bay completely open; lattice height/pitch are estimates), shaped
// column capitals, stepped raised base (grade-conforming to preserve unedited
// walkingLevel passability on the ~0.49 m slope), 5 inlaid 2.2 m painted white
// octagons on dark concrete, flanking weathered ochre slab benches, clipped
// topiary orbs, and threshold tropical paddle leaves.
import { modelKit } from './model-kit.js';
import { layout } from './sites.js';
import { VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';

const GAZEBO_ID = 'b-360440991';
const TAU = Math.PI * 2;
const { sin, cos, hypot } = Math;

// Palette chosen to avoid buildings.js Block.face's linear-RGB glass heuristic
// (b > r*1.4 && g > r*1.25) on tall vertical faces while matching the photo.
const STONE_LIGHT = 0xf2e3b4;
const STONE_WARM = 0xe9d69e;
const STONE_SHADE = 0xdec88d;
const STONE_GROOVE = 0xc7af75;
const STONE_PLINTH = 0xd3bc83;
const STONE_FOOT = 0xbba46e;
const DECK_MAIN = 0xb8b0a0;
const DECK_ALT = 0xaea696;
const DECK_BORDER = 0xcfc4aa;
const DECK_CENTER = 0xa29a8a;
const DECK_COPING = 0xddd1b5;
const RISER_UPPER = 0xa69b84;
const RISER_LOWER = 0x8d8471;
const FOOTING_CURB = 0x918b7a;

const ROOF_SILVER_A = 0xd5dddd;
const ROOF_SILVER_B = 0xcbd5d6;
const ROOF_RIB_HI = 0xe7eeee;
const ROOF_RIB_LO = 0xa9b5b8;
const ROOF_HIP_CAP = 0xdde5e5;
const ROOF_SOFFIT = 0x949e9d;
const RAFTER_DARK = 0x5c5243;
const BEAM_CREAM = 0xede0bc;
const BEAM_SOFFIT = 0xd3c49a;

const EAVE_GREEN = 0x1f4c22;
const EAVE_GREEN_DK = 0x183e1a;
const EAVE_GREEN_HI = 0x2d6930;

const LATTICE_FRAME = 0x1c1a17;
const LATTICE_DARK = 0x26221e;
const LATTICE_EDGE = 0x35302a;

const WALK_DARK_A = 0x4b504e;
const WALK_DARK_B = 0x525754;
const WALK_CURB = 0x3d4240;
const WALK_PAINT = 0xf5f3e9;

const OCHRE_TOP_A = 0xc9a05c;
const OCHRE_TOP_B = 0xbe9552;
const OCHRE_SIDE = 0xa98245;
const OCHRE_LEG = 0x93723d;
const OCHRE_SHADE = 0x7f6234;

const SOIL_DARK = 0x4b3d2b;
const BED_STONE = 0x9c927d;
const STEM_BARK = 0x694f38;
const ORB_GREENS = [0x264d24, 0x34672d, 0x457d34, 0x5d963b, 0x74ad44];
const PADDLE_DARK = [0x225429, 0x2b632e, 0x275b2b];
const PADDLE_LIGHT = [0x458638, 0x579c3f, 0x67ab46];
const PADDLE_RIB = 0x7cb84f;

// Emit a polygon face oriented upward (+Y normal) regardless of corner order.
function upFace(block, color, ...pts) {
  const a = pts[0], b = pts[1], c = pts[2];
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  block.face(color, ...(ny >= 0 ? pts : pts.slice().reverse()));
}

// Emit a closed or open faceted frustum between two horizontal rings ordered by
// increasing angle (clockwise from +Y, so outward side winding is lo[i],hi[i],hi[j],lo[j]).
function frustum(block, cx, cz, y0, r0, y1, r1, sides, rot, sideColors, topColor, bottomColor) {
  const ring = (y, r) => Array.from({ length: sides }, (_, i) => {
    const a = rot + (i * TAU) / sides;
    return [cx + r * cos(a), y, cz + r * sin(a)];
  });
  const lo = ring(y0, r0), hi = ring(y1, r1);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const c = Array.isArray(sideColors) ? sideColors[i % sideColors.length] : sideColors;
    block.face(c, lo[i], hi[i], hi[j], lo[j]);
  }
  if (topColor !== undefined) {
    const topCenter = [cx, y1, cz];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      block.face(topColor, topCenter, hi[j], hi[i]);
    }
  }
  if (bottomColor !== undefined) {
    const botCenter = [cx, y0, cz];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      block.face(bottomColor, botCenter, lo[i], lo[j]);
    }
  }
}

// Subtle drip-line footing on the 14 surveyed OSM vertices (preserves every exact
// building.pts coordinate in the batch) plus a two-tier raised octagonal base.
// Grade-conforming (+0.175 m deck / +0.085 m lower step) keeps the open floor
// compatible with unedited walkingLevel across the 0.49 m site slope.
function drawBase(block, building, ground, cx, cz) {
  const { pts } = building;
  const atG = (x, z, dy) => [x, ground(x, z) + dy, z];

  // Low perimeter drip-line footing anchoring every surveyed building.pts vertex.
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], p = pts.at(i - 1);
    const face = [atG(a[0], a[1], -0.22), atG(p[0], p[1], -0.22), atG(p[0], p[1], 0.008), atG(a[0], a[1], 0.008)];
    block.face(FOOTING_CURB, ...face);
    block.face(FOOTING_CURB, ...face.slice().reverse());
  }

  // Octagonal raised base radii stay tight to the mapped footprint so corner 1
  // does not project across the SE service road (r-896491527).
  const R_INNER = 1.42;
  const R_BORDER = 3.24;
  const R_DECK = 3.74;
  const R_COPE = 3.78;
  const R_STEP = 3.92;
  const H_STEP = 0.085;
  const H_DECK = 0.175;
  const H_COPE_LO = 0.140;

  const oct = (r, dy) => Array.from({ length: 8 }, (_, i) => {
    const a = (i + 0.5) * Math.PI / 4;
    const x = cx + r * cos(a), z = cz + r * sin(a);
    return [x, ground(x, z) + dy, z];
  });

  const center = atG(cx, cz, H_DECK);
  const inner = oct(R_INNER, H_DECK);
  const border = oct(R_BORDER, H_DECK);
  const deck = oct(R_DECK, H_DECK);
  const copeTop = oct(R_COPE, H_DECK + 0.004);
  const copeBot = oct(R_COPE, H_COPE_LO);
  const riserBot = oct(R_DECK, H_STEP);
  const stepTop = oct(R_STEP, H_STEP);
  const stepBot = oct(R_STEP, -0.35);

  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    // Central octagonal medallion + scored radial paving + warm stone border.
    upFace(block, i % 2 ? DECK_CENTER : DECK_ALT, center, inner[j], inner[i]);
    upFace(block, i % 2 ? DECK_MAIN : DECK_ALT, inner[i], inner[j], border[j], border[i]);
    upFace(block, DECK_BORDER, border[i], border[j], deck[j], deck[i]);

    // Projecting beveled coping rim at the top of the raised base.
    upFace(block, DECK_COPING, deck[i], deck[j], copeTop[j], copeTop[i]);
    block.face(DECK_COPING, copeBot[i], copeTop[i], copeTop[j], copeBot[j]);
    block.face(RISER_LOWER, deck[i], copeBot[i], copeBot[j], deck[j]);

    // Upper riser from step tread to raised deck.
    block.face(i % 2 ? RISER_UPPER : RISER_LOWER, riserBot[i], deck[i], deck[j], riserBot[j]);

    // Lower perimeter step tread and deeply grounded stone skirt.
    upFace(block, DECK_BORDER, riserBot[i], riserBot[j], stepTop[j], stepTop[i]);
    block.face(i % 2 ? RISER_LOWER : FOOTING_CURB, stepBot[i], stepTop[i], stepTop[j], stepBot[j]);
  }
}

// Eight pale-yellow octagonal stone posts with stepped plinths and shaped capitals
// registered directly to sites.js layout(building).posts collision coordinates.
function drawPosts(block, ground, posts, at, beamBotY) {
  const H_DECK = 0.175;
  for (let i = 0; i < posts.length; i++) {
    const [wx, wz] = at(...posts[i]);
    const y0 = ground(wx, wz) + H_DECK;
    const rot = (i + 0.5) * Math.PI / 4;
    const shaftSides = [STONE_WARM, STONE_SHADE];
    const lightSides = [STONE_LIGHT, STONE_WARM];

    // Stepped stone pedestal base resting on the raised octagonal deck.
    frustum(block, wx, wz, y0 - 0.02, 0.215, y0 + 0.13, 0.215, 8, rot, [STONE_FOOT, STONE_PLINTH], STONE_PLINTH);
    frustum(block, wx, wz, y0 + 0.13, 0.215, y0 + 0.19, 0.178, 8, rot, lightSides);
    frustum(block, wx, wz, y0 + 0.19, 0.178, y0 + 0.43, 0.172, 8, rot, shaftSides);
    frustum(block, wx, wz, y0 + 0.43, 0.198, y0 + 0.48, 0.192, 8, rot, lightSides, STONE_LIGHT, STONE_GROOVE);

    // Tapered pale-yellow octagonal stone shaft.
    const capStart = beamBotY - 0.34;
    frustum(block, wx, wz, y0 + 0.48, 0.136, capStart, 0.128, 8, rot, shaftSides);

    // Shaped capital: necking groove, astragal ring, two-stage flared bell, abacus.
    frustum(block, wx, wz, capStart, 0.122, capStart + 0.032, 0.122, 8, rot, STONE_GROOVE);
    frustum(block, wx, wz, capStart + 0.032, 0.156, capStart + 0.072, 0.152, 8, rot, lightSides, STONE_LIGHT, STONE_GROOVE);
    frustum(block, wx, wz, capStart + 0.072, 0.140, capStart + 0.155, 0.184, 8, rot, shaftSides);
    frustum(block, wx, wz, capStart + 0.155, 0.184, capStart + 0.245, 0.242, 8, rot, lightSides, STONE_LIGHT, STONE_SHADE);
    frustum(block, wx, wz, capStart + 0.245, 0.268, capStart + 0.310, 0.268, 8, rot, lightSides, STONE_LIGHT, STONE_GROOVE);
    frustum(block, wx, wz, capStart + 0.310, 0.228, beamBotY + 0.01, 0.228, 8, rot, STONE_SHADE);
  }
}

// Strictly horizontal octagonal ring beam, open interior hip rafters, shallow
// pale-silver corrugated pyramidal roof, and dark-green scalloped eave fringe.
function drawRoof(block, cx, cz, beamBotY) {
  const R_POST = 7.7 * 0.47; // Matches sites.js gazebo post radius (3.619 m).
  const R_EAVE = 4.38;
  const BEAM_H = 0.18;
  const EAVE_Y = beamBotY + 0.16;
  const RISE = 1.18; // Shallow ~16.2 deg hip pitch (visual estimate).
  const APEX_Y = EAVE_Y + RISE;

  const kit = modelKit(block, (x, y, z) => [cx + x, y, cz + z]);
  const octPt = (i, r, y) => {
    const a = (i + 0.5) * Math.PI / 4;
    return [r * cos(a), y, r * sin(a)];
  };
  const wPt = (i, r, y) => {
    const [x, h, z] = octPt(i, r, y);
    return [cx + x, h, cz + z];
  };

  // Horizontal octagonal ring beam connecting all 8 capitals.
  const bOutLo = [], bOutHi = [], bInLo = [], bInHi = [];
  for (let i = 0; i < 8; i++) {
    bOutLo.push(wPt(i, R_POST + 0.11, beamBotY));
    bOutHi.push(wPt(i, R_POST + 0.11, beamBotY + BEAM_H));
    bInLo.push(wPt(i, R_POST - 0.11, beamBotY));
    bInHi.push(wPt(i, R_POST - 0.11, beamBotY + BEAM_H));
  }
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    block.face(i % 2 ? BEAM_CREAM : STONE_WARM, bOutLo[i], bOutHi[i], bOutHi[j], bOutLo[j]);
    block.face(BEAM_SOFFIT, bInHi[i], bInLo[i], bInLo[j], bInHi[j]);
    block.face(BEAM_SOFFIT, bInLo[i], bOutLo[i], bOutLo[j], bInLo[j]);
    upFace(block, STONE_LIGHT, bInHi[i], bInHi[j], bOutHi[j], bOutHi[i]);
  }

  // Exposed interior framing: 8 radial hip rafters, mid-span purlin ring, hub.
  const apexIn = [0, APEX_Y - 0.12, 0];
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    kit.beam(RAFTER_DARK, octPt(i, R_POST, beamBotY + 0.14), apexIn, 0.088);
    const purlinY = EAVE_Y + RISE * 0.48 - 0.10;
    kit.beam(RAFTER_DARK, octPt(i, R_EAVE * 0.50, purlinY), octPt(j, R_EAVE * 0.50, purlinY), 0.068);
  }
  frustum(block, cx, cz, APEX_Y - 0.22, 0.24, APEX_Y - 0.06, 0.20, 8, Math.PI / 8, RAFTER_DARK, RAFTER_DARK, RAFTER_DARK);

  // Shallow pale-silver corrugated pyramidal hip facets + underside sheathing.
  const apexWorld = [cx, APEX_Y, cz];
  const apexSoffit = [cx, APEX_Y - 0.065, cz];
  const RIBS = 14; // ~0.24 m corrugation pitch along each ~3.35 m eave edge.

  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const A = wPt(i, R_EAVE, EAVE_Y);
    const B = wPt(j, R_EAVE, EAVE_Y);
    const aS = wPt(i, R_EAVE - 0.03, EAVE_Y - 0.065);
    const bS = wPt(j, R_EAVE - 0.03, EAVE_Y - 0.065);

    // Outer base silver sheet & shaded interior soffit ceiling.
    block.face(i % 2 ? ROOF_SILVER_A : ROOF_SILVER_B, A, apexWorld, B);
    block.face(ROOF_SOFFIT, aS, bS, apexSoffit);

    // Parallel corrugated sheet ribs running straight down-slope to the eave.
    const mid = [(A[0] + B[0]) / 2, EAVE_Y, (A[2] + B[2]) / 2];
    const ex = B[0] - A[0], ez = B[2] - A[2];
    const halfSpan = hypot(ex, ez) / 2;
    const tx = ex / (2 * halfSpan), tz = ez / (2 * halfSpan);
    // Outward horizontal normal from apex toward eave midpoint.
    const nx = mid[0] - cx, nz = mid[2] - cz;
    const run = hypot(nx, nz);

    for (let k = 1; k < RIBS; k++) {
      const f = k / RIBS; // 0..1 across eave edge
      const sOff = (f - 0.5) * 2 * halfSpan;
      // On a triangular hip facet, a line parallel to the slope centerline intersects
      // the left or right hip edge at height fraction tHip = 1 - |2f - 1|.
      const tHip = 1 - Math.abs(2 * f - 1);
      if (tHip < 0.09) continue;
      const ribHalf = 0.044;
      const ribLift = 0.024;
      const basePt = (s, frac, lift) => [
        cx + (nx * (1 - frac)) + tx * s,
        EAVE_Y + RISE * frac + lift,
        cz + (nz * (1 - frac)) + tz * s,
      ];
      // Top end sits slightly below the hip cap seam.
      const topFrac = Math.max(0.05, tHip - 0.04);
      const eL = basePt(sOff - ribHalf, 0, 0.004);
      const eC = basePt(sOff, 0, ribLift);
      const eR = basePt(sOff + ribHalf, 0, 0.004);
      const tL = basePt(sOff - ribHalf * 0.7, topFrac, 0.004);
      const tC = basePt(sOff, topFrac, ribLift);
      const tR = basePt(sOff + ribHalf * 0.7, topFrac, 0.004);

      block.face(ROOF_RIB_HI, eL, tL, tC, eC);
      block.face(ROOF_RIB_LO, eC, tC, tR, eR);
      // Small closed eave end-cap on each corrugation rib.
      block.face(ROOF_RIB_LO, eL, eC, eR);
    }

    // Raised folded silver hip ridge cap along each of the 8 hip lines.
    const hipA = octPt(i, R_EAVE + 0.02, EAVE_Y + 0.026);
    const hipTop = [0, APEX_Y + 0.028, 0];
    kit.beam(ROOF_HIP_CAP, hipA, hipTop, 0.072);

    // Dark-green eave fascia board wrapping all 8 eave sides (height 0.17 m).
    const fTopA = wPt(i, R_EAVE + 0.015, EAVE_Y + 0.018);
    const fTopB = wPt(j, R_EAVE + 0.015, EAVE_Y + 0.018);
    const fBotA = wPt(i, R_EAVE + 0.015, EAVE_Y - 0.155);
    const fBotB = wPt(j, R_EAVE + 0.015, EAVE_Y - 0.155);
    const fInTopA = wPt(i, R_EAVE - 0.045, EAVE_Y - 0.035);
    const fInTopB = wPt(j, R_EAVE - 0.045, EAVE_Y - 0.035);
    const fInBotA = wPt(i, R_EAVE - 0.045, EAVE_Y - 0.155);
    const fInBotB = wPt(j, R_EAVE - 0.045, EAVE_Y - 0.155);

    block.face(i % 2 ? EAVE_GREEN : EAVE_GREEN_HI, fBotA, fTopA, fTopB, fBotB);
    block.face(EAVE_GREEN_DK, fInTopA, fInBotA, fInBotB, fInTopB);
    block.face(EAVE_GREEN_DK, fInBotA, fBotA, fBotB, fInBotB);

    // Scalloped dark-green eave fringe hanging below the fascia (12 cutwork drops/side).
    const SCALLOPS = 12;
    const fLen = hypot(fBotB[0] - fBotA[0], fBotB[2] - fBotA[2]);
    const fx = (fBotB[0] - fBotA[0]) / fLen, fz = (fBotB[2] - fBotA[2]) / fLen;
    // Outward normal for eave edge i->j.
    const onx = nx / run, onz = nz / run;
    const scallopPt = (u, y, d) => [
      fBotA[0] + fx * u + onx * d,
      y,
      fBotA[2] + fz * u + onz * d,
    ];
    for (let s = 0; s < SCALLOPS; s++) {
      const u0 = (s / SCALLOPS) * fLen;
      const u1 = ((s + 1) / SCALLOPS) * fLen;
      const uL = u0 + 0.032, uM = (u0 + u1) / 2, uR = u1 - 0.032;
      const yTop = EAVE_Y - 0.152;
      const yMid = EAVE_Y - 0.245;
      const yTip = EAVE_Y - 0.295;
      // Double-sided sculpted scalloped valence tab (front + back).
      const col = s % 2 ? EAVE_GREEN : EAVE_GREEN_DK;
      const poly = [
        scallopPt(u0, yTop, 0.004),
        scallopPt(u1, yTop, 0.004),
        scallopPt(uR, yMid, 0.006),
        scallopPt(uM, yTip, 0.008),
        scallopPt(uL, yMid, 0.006),
      ];
      block.face(col, ...poly);
      block.face(EAVE_GREEN_DK, ...poly.slice().reverse());
    }
    // Corner pendant drop accent at each eave vertex.
    const cornerDrop = wPt(i, R_EAVE + 0.02, EAVE_Y - 0.34);
    const cL = scallopPt(0.06, EAVE_Y - 0.15, 0.006);
    const cP = wPt(i, R_EAVE - 0.02, EAVE_Y - 0.15);
    block.face(EAVE_GREEN_HI, fBotA, cL, cornerDrop);
    block.face(EAVE_GREEN_DK, cL, fBotA, cornerDrop);
    block.face(EAVE_GREEN_DK, cP, fBotA, cornerDrop);
    block.face(EAVE_GREEN, fBotA, cP, cornerDrop);
  }

  // Stepped octagonal silver apex cap and compact finial.
  frustum(block, cx, cz, APEX_Y - 0.02, 0.36, APEX_Y + 0.065, 0.24, 8, Math.PI / 8, [ROOF_HIP_CAP, ROOF_RIB_LO], ROOF_RIB_HI);
  frustum(block, cx, cz, APEX_Y + 0.065, 0.12, APEX_Y + 0.14, 0.09, 8, Math.PI / 8, EAVE_GREEN, EAVE_GREEN_HI);
  frustum(block, cx, cz, APEX_Y + 0.14, 0.055, APEX_Y + 0.29, 0.015, 8, Math.PI / 8, [ROOF_RIB_HI, ROOF_RIB_LO], ROOF_RIB_HI);
}

// Dark diagonal lattice panels across the upper side bays under the green eave
// (IMG-0278; bay drop 0.52 m and 0.215 m diamond pitch are visual estimates).
// Explicitly skips bay 4->5 (NW front center entrance) and bay 0->1 (SE opposite
// through-view) and keeps bottom edge >= 2.00 m above the highest uphill deck.
const UPPER_LATTICE_SIDE_BAYS = [1, 2, 3, 5, 6, 7];

function drawUpperSideLattice(block, cx, cz, beamBotY) {
  const R_POST = 7.7 * 0.47;
  const yTop = beamBotY - 0.005;
  const yBot = beamBotY - 0.52;
  const railH = 0.044;
  const frameD = 0.048;
  const slatSize = 0.026;
  const step = 0.215;

  for (const i of UPPER_LATTICE_SIDE_BAYS) {
    const j = (i + 1) % 8;
    const a0 = (i + 0.5) * Math.PI / 4;
    const a1 = (j + 0.5) * Math.PI / 4;
    const ax = cx + R_POST * cos(a0), az = cz + R_POST * sin(a0);
    const bx = cx + R_POST * cos(a1), bz = cz + R_POST * sin(a1);
    const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
    const ex = bx - ax, ez = bz - az;
    const chordLen = hypot(ex, ez);
    const tx = ex / chordLen, tz = ez / chordLen;
    const outLen = hypot(mx - cx, mz - cz);
    const nx = (mx - cx) / outLen, nz = (mz - cz) / outLen;

    // Right-handed bay frame: +u along -t (so (-t x +Y) . +n = +1), +y up, +d outward.
    const kit = modelKit(block, (u, y, d) => [
      mx - tx * u + nx * d,
      y,
      mz - tz * u + nz * d,
    ]);

    const panelW = chordLen - 0.44;
    const halfW = panelW * 0.5;
    const panelH = yTop - yBot;
    const midY = (yBot + yTop) * 0.5;

    // Perimeter dark transom frame seated cleanly between column capitals.
    kit.box(LATTICE_FRAME, 0, yTop - railH * 0.5, 0, panelW, railH, frameD);
    kit.box(LATTICE_FRAME, 0, yBot + railH * 0.5, 0, panelW, railH, frameD);
    kit.box(LATTICE_FRAME, -halfW + railH * 0.5, midY, 0, railH, panelH, frameD);
    kit.box(LATTICE_FRAME, halfW - railH * 0.5, midY, 0, railH, panelH, frameD);

    // 45-degree crisscross diagonal lattice strips offset +/-9 mm in depth to avoid Z-fighting.
    const innerHalf = halfW - railH;
    const yInBot = yBot + railH;
    const innerH = (yTop - railH) - yInBot;
    const maxK = Math.ceil((innerHalf + innerH) / step);
    for (let k = -maxK; k <= maxK; k++) {
      const c = k * step;
      // +45 deg diagonal: u = c + v
      const p0 = Math.max(0, -innerHalf - c);
      const p1 = Math.min(innerH, innerHalf - c);
      if (p1 - p0 >= 0.07) {
        kit.beam(
          k % 2 ? LATTICE_DARK : LATTICE_EDGE,
          [c + p0, yInBot + p0, 0.009],
          [c + p1, yInBot + p1, 0.009],
          slatSize,
        );
      }
      // -45 deg diagonal: u = c - v
      const m0 = Math.max(0, c - innerHalf);
      const m1 = Math.min(innerH, c + innerHalf);
      if (m1 - m0 >= 0.07) {
        kit.beam(
          k % 2 ? LATTICE_EDGE : LATTICE_DARK,
          [c - m0, yInBot + m0, -0.009],
          [c - m1, yInBot + m1, -0.009],
          slatSize,
        );
      }
    }
  }
}

// Build local frame for existing mapped NW concrete walkway r-360441029 seg 2:
// origin at gazebo NW rim (236.9, -91.3), +Z running NW toward University Ave,
// +X pointing SW (right-handed so modelKit solids have outward normals).
function makeWalkFrame() {
  const walk = VSU_ROADS.find(r => r.id === 'r-360441029');
  const [ax, az] = walk?.pts?.[2] ?? [236.9, -91.3];
  const [bx, bz] = walk?.pts?.[3] ?? [226.1, -101.6];
  const len = hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const rx = uz, rz = -ux;
  return {
    ax, az, ux, uz, rx, rz, len,
    at: (x, z) => [ax + rx * x + ux * z, az + rz * x + uz * z],
  };
}

// Re-surface existing mapped walkway r-360441029 seg 2 in dark concrete with
// flush-inlaid white outlines of 5 large connected regular octagons (no stacked
// decals, preventing Z-fighting). Stops >=0.20 m short of University Avenue's
// verge (r-191787047) and outside the gazebo step collar.
function drawWalkway(block, ground, wf) {
  const HALF_W = 1.33; // 2.66 m covers r-360441029's 2.60 m deck cleanly.
  const LIFT = 0.040; // Clears world.js road lift (0.014..0.018 m) by >20 mm.
  const CURB_BOT = -0.05;
  const pt = (x, z, dy = LIFT) => {
    const [wx, wz] = wf.at(x, z);
    return [wx, ground(wx, wz) + dy, wz];
  };
  const quad = (color, a, b, c, d) => upFace(block, color, pt(...a), pt(...b), pt(...c), pt(...d));
  const tri = (color, a, b, c) => upFace(block, color, pt(...a), pt(...b), pt(...c));
  const curbEdge = (a, b) => {
    const aT = pt(a[0], a[1], LIFT), bT = pt(b[0], b[1], LIFT);
    const aB = pt(a[0], a[1], CURB_BOT), bB = pt(b[0], b[1], CURB_BOT);
    block.face(WALK_CURB, aB, aT, bT, bB);
    block.face(WALK_CURB, bB, bT, aT, aB);
  };

  // Short dark-concrete threshold apron joining gazebo NW step rim (z = -0.35..0.15).
  const Z_START = -0.35;
  const Z_FIRST = 0.15;
  quad(WALK_DARK_A, [-HALF_W, Z_START], [HALF_W, Z_START], [HALF_W, Z_FIRST], [-HALF_W, Z_FIRST]);
  curbEdge([-HALF_W, Z_START], [-HALF_W, Z_FIRST]);
  curbEdge([HALF_W, Z_START], [HALF_W, Z_FIRST]);
  curbEdge([-HALF_W, Z_START], [HALF_W, Z_START]);

  // Five connected regular octagons (flat-to-flat diameter 2.20 m, apothem 1.10 m)
  // inlaid flush into the dark concrete surface from z = 0.15 m to z = 11.15 m.
  const COUNT = 5;
  const PITCH = 2.20;
  const A_OUT = 1.10;
  const LINE_W = 0.105; // Outer paint stroke width (m).
  const SHARE_W = 0.056; // Half-width on shared touch edges -> 0.112 m combined bar.
  const K = Math.SQRT2 - 1; // tan(pi/8) = 0.41421356

  const octVerts = (zc, aSide, aEnd) => {
    // 8 vertices around (0, zc) matching flat sides at x=±aSide, z=zc±aEnd.
    const c = aSide * K; // Half-length of each octagon edge.
    return [
      [aSide, zc - c],
      [c, zc - aEnd],
      [-c, zc - aEnd],
      [-aSide, zc - c],
      [-aSide, zc + c],
      [-c, zc + aEnd],
      [c, zc + aEnd],
      [aSide, zc + c],
    ];
  };

  for (let k = 0; k < COUNT; k++) {
    const z0 = Z_FIRST + k * PITCH;
    const z1 = z0 + PITCH;
    const zc = (z0 + z1) / 2;
    const fill = k % 2 ? WALK_DARK_B : WALK_DARK_A;

    const outV = octVerts(zc, A_OUT, A_OUT);
    const inBot = k === 0 ? A_OUT - LINE_W : A_OUT - SHARE_W;
    const inTop = k === COUNT - 1 ? A_OUT - LINE_W : A_OUT - SHARE_W;
    const aIn = A_OUT - LINE_W;
    const cIn = aIn * K;
    const inV = [
      [aIn, zc - cIn],
      [cIn, zc - inBot],
      [-cIn, zc - inBot],
      [-aIn, zc - cIn],
      [-aIn, zc + cIn],
      [-cIn, zc + inTop],
      [cIn, zc + inTop],
      [aIn, zc + cIn],
    ];

    // Inner dark concrete octagon (8 triangles from tile center).
    const ctr = [0, zc];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      tri(fill, ctr, inV[i], inV[j]);
      // Crisp flush-inlaid white painted octagon outline ribbon.
      quad(WALK_PAINT, inV[i], outV[i], outV[j], inV[j]);
    }

    // Outer dark-concrete side margins & corner spandrels filling to x = ±HALF_W.
    const cOut = A_OUT * K;
    const cBL = [-HALF_W, z0], cBR = [HALF_W, z0];
    const cTL = [-HALF_W, z1], cTR = [HALF_W, z1];
    const mBL = [-HALF_W, zc - cOut], mTL = [-HALF_W, zc + cOut];
    const mBR = [HALF_W, zc - cOut], mTR = [HALF_W, zc + cOut];

    // Left (NE) & right (SW) straight margins beside octagon vertical flats.
    quad(WALK_DARK_A, mBL, outV[3], outV[4], mTL);
    quad(WALK_DARK_A, outV[0], mBR, mTR, outV[7]);

    // Four corner spandrels around the 45-degree chamfered octagon edges.
    quad(WALK_DARK_B, cBL, outV[2], outV[3], mBL);
    quad(WALK_DARK_B, outV[1], cBR, mBR, outV[0]);
    quad(WALK_DARK_B, mTL, outV[4], outV[5], cTL);
    quad(WALK_DARK_B, outV[7], mTR, cTR, outV[6]);

    // Side edge curbs (subdivided per tile to follow terrain smoothly).
    curbEdge(cBL, cTL);
    curbEdge(cBR, cTR);
  }

  // Tapered University Avenue apron stopping parallel to r-191787047 verge
  // (>=0.20 m outside road + verge across full 2.66 m width).
  const zLast = Z_FIRST + COUNT * PITCH; // 11.15 m
  const zEndL = 11.42 + 0.18 * (-HALF_W); // 11.18 m
  const zEndR = 11.42 + 0.18 * HALF_W; // 11.66 m
  quad(WALK_DARK_A, [-HALF_W, zLast], [HALF_W, zLast], [HALF_W, zEndR], [-HALF_W, zEndL]);
  curbEdge([-HALF_W, zLast], [-HALF_W, zEndL]);
  curbEdge([HALF_W, zLast], [HALF_W, zEndR]);
  curbEdge([-HALF_W, zEndL], [HALF_W, zEndR]);
}

// Long low weathered ochre concrete/stone slab bench aligned parallel to walkway.
// Seat top is level horizontally; chunky recessed stone supports sink below grade.
function drawSlabBench(block, ground, wf, xCenter, zCenter, length) {
  const depth = 0.54;
  const gA = ground(...wf.at(xCenter, zCenter - length * 0.45));
  const gB = ground(...wf.at(xCenter, zCenter + length * 0.45));
  const seatTopY = Math.max(gA, gB) + 0.40;
  const seatBotY = seatTopY - 0.11;
  const footY = Math.min(gA, gB) - 0.18;

  const k = modelKit(block, (x, y, z) => {
    const [wx, wz] = wf.at(xCenter + x, zCenter + z);
    return [wx, y, wz];
  });

  // Three subtly tonal weathered ochre slab segments forming one long bench top.
  const segs = 3;
  const segLen = length / segs;
  for (let i = 0; i < segs; i++) {
    const z0 = -length / 2 + i * segLen;
    const zMid = z0 + segLen / 2;
    const tone = i % 2 ? OCHRE_TOP_B : OCHRE_TOP_A;
    k.box(tone, 0, seatTopY - 0.042, zMid, depth, 0.084, segLen - 0.014);
    if (i > 0) {
      k.box(OCHRE_SHADE, 0, seatTopY - 0.044, z0, depth - 0.02, 0.076, 0.016);
    }
  }
  // Slightly inset lower lip under the overhanging ochre slab for shadow relief.
  k.box(OCHRE_SIDE, 0, seatBotY + 0.014, 0, depth - 0.06, 0.028, length - 0.06);

  // Two deeply grounded recessed stone pedestal legs.
  const legH = seatBotY - footY;
  const legMidY = (seatBotY + footY) / 2;
  for (const s of [-1, 1]) {
    const lz = s * (length * 0.34);
    k.box(OCHRE_LEG, 0, legMidY, lz, depth - 0.14, legH, 0.34);
    // Low weathered base collar around each pedestal.
    const localG = ground(...wf.at(xCenter, zCenter + lz));
    k.box(OCHRE_SHADE, 0, localG + 0.02, lz, depth - 0.09, 0.12, 0.40);
  }
}

// Clipped multi-tone spherical garden topiary orb on a short stem & stone bed.
function drawTopiaryOrb(block, ground, wf, xCenter, zCenter, radius, seed) {
  const [wx, wz] = wf.at(xCenter, zCenter);
  const y0 = ground(wx, wz);

  // Low stone-edged soil circle & woody stem.
  frustum(block, wx, wz, y0 - 0.08, radius * 0.86, y0 + 0.055, radius * 0.82, 10, seed, BED_STONE, SOIL_DARK);
  frustum(block, wx, wz, y0 + 0.04, 0.048, y0 + 0.34, 0.040, 8, seed, STEM_BARK);

  // Organically perturbed clipped foliage globe (10 lon x 5 lat rings).
  const cy = y0 + 0.30 + radius * 0.90;
  const ry = radius * 0.93;
  const LON = 10, LAT = 5;
  const bump = (i, j) => 1 + 0.055 * sin(i * 2.7 + j * 1.9 + seed) + 0.032 * cos(i * 4.3 - j * 3.1 + seed * 2);

  const ringPts = [];
  for (let j = 1; j < LAT; j++) {
    const phi = -Math.PI / 2 + (j * Math.PI) / LAT;
    const rHoriz = radius * cos(phi);
    const yLat = cy + ry * sin(phi);
    const row = [];
    for (let i = 0; i < LON; i++) {
      const a = (i * TAU) / LON + (j % 2) * (Math.PI / LON);
      const s = bump(i, j);
      row.push([wx + rHoriz * s * cos(a), yLat + (yLat - cy) * (s - 1), wz + rHoriz * s * sin(a)]);
    }
    ringPts.push(row);
  }
  const south = [wx, cy - ry * 0.94, wz];
  const north = [wx, cy + ry * 1.03, wz];

  for (let i = 0; i < LON; i++) {
    const next = (i + 1) % LON;
    // Bottom cap (shaded foliage).
    block.face(ORB_GREENS[0], south, ringPts[0][i], ringPts[0][next]);
    // Middle latitude bands (gradually brightening toward sunlit crown).
    for (let j = 0; j < ringPts.length - 1; j++) {
      const a = ringPts[j][i], b = ringPts[j][next];
      const c = ringPts[j + 1][next], d = ringPts[j + 1][i];
      const shadeIdx = Math.min(ORB_GREENS.length - 1, j + ((i + seed) % 2));
      block.face(ORB_GREENS[shadeIdx], a, d, c);
      block.face(ORB_GREENS[Math.min(ORB_GREENS.length - 1, shadeIdx + 1)], a, c, b);
    }
    // Top cap (sunlit clipped crown).
    const topRow = ringPts.at(-1);
    block.face(ORB_GREENS[3 + ((i + seed) % 2)], topRow[i], north, topRow[next]);
  }

  // Subtle clipped leaf tufts breaking the silhouette edge.
  for (let k = 0; k < 8; k++) {
    const a = seed + k * 2.39996;
    const elev = 0.15 + 0.55 * ((k % 3) / 2);
    const cr = cos(elev), sr = sin(elev);
    const ux = cos(a), uz = sin(a);
    const pBase = [wx + radius * 0.88 * cr * ux, cy + ry * 0.88 * sr, wz + radius * 0.88 * cr * uz];
    const pTip = [wx + radius * 1.12 * cr * ux, cy + ry * 1.12 * sr + 0.04, wz + radius * 1.12 * cr * uz];
    const pL = [pBase[0] - uz * 0.07, pBase[1] + 0.05, pBase[2] + ux * 0.07];
    const pR = [pBase[0] + uz * 0.07, pBase[1] + 0.05, pBase[2] - ux * 0.07];
    const c = ORB_GREENS[2 + (k % 3)];
    block.face(c, pBase, pL, pTip);
    block.face(c, pBase, pTip, pL);
    block.face(ORB_GREENS[1 + (k % 3)], pBase, pTip, pR);
    block.face(ORB_GREENS[1 + (k % 3)], pBase, pR, pTip);
  }
}

// Broad arching tropical paddle-leaf cluster flanking the gazebo threshold.
// Outer leaf reach stays <= 0.84*scale so lush blades frame the walkway edge
// without projecting into the walking lane or adjacent mapped paths.
function drawPaddleClump(block, ground, wf, xCenter, zCenter, scale, seed) {
  const [wx, wz] = wf.at(xCenter, zCenter);
  const y0 = ground(wx, wz);

  // Dark soil/mulch planting pocket beneath the stems.
  frustum(block, wx, wz, y0 - 0.06, 0.30 * scale, y0 + 0.045, 0.26 * scale, 8, seed, SOIL_DARK, SOIL_DARK);

  const kit = modelKit(block, (x, y, z) => [wx + x, y0 + y, wz + z]);
  const LEAVES = 8;

  for (let i = 0; i < LEAVES; i++) {
    const a = seed + i * (TAU / LEAVES) + 0.24 * sin(i * 3.7 + seed);
    const dx = cos(a), dz = sin(a);
    const rx = -dz, rz = dx; // Lateral across leaf width.
    const tier = i % 3; // Mix of tall upright inner paddles and lower outer arching paddles.
    const petioleR = (0.11 + 0.06 * tier) * scale;
    const petioleH = (0.30 + 0.15 * (2 - tier)) * scale;
    const bladeLen = (0.54 + 0.09 * ((i + seed) % 3)) * scale;
    const bladeMaxW = (0.165 + 0.025 * (i % 2)) * scale; // Broad paddle full width ~0.33..0.38 m.
    const archPeak = (0.36 + 0.13 * (2 - tier)) * scale;
    const tipDrop = (0.11 + 0.06 * tier) * scale;

    const root = [dx * 0.035, 0.02, dz * 0.035];
    const base = [dx * petioleR, petioleH, dz * petioleR];
    kit.beam(PADDLE_DARK[0], root, base, 0.024 * scale);

    // 5 stations along the curving broad paddle blade: base -> widen -> broad belly -> rounded shoulder -> tip.
    const ts = [0, 0.24, 0.54, 0.82, 1.0];
    const ws = [0.16, 0.84, 1.0, 0.78, 0.0];
    const hs = [0.0, 0.62, 1.0, 0.90, 1.0 - tipDrop / archPeak];

    const midPts = [];
    const leftPts = [];
    const rightPts = [];
    for (let s = 0; s < ts.length; s++) {
      const r = petioleR + ts[s] * bladeLen;
      const y = petioleH + hs[s] * archPeak;
      const w = ws[s] * bladeMaxW;
      const vDip = 0.030 * ws[s] * scale; // Slight folded V-cup across broad paddle lamina.
      midPts.push([dx * r, y, dz * r]);
      leftPts.push([dx * r + rx * w, y - vDip, dz * r + rz * w]);
      rightPts.push([dx * r - rx * w, y - vDip, dz * r - rz * w]);
    }

    const darkC = PADDLE_DARK[(i + seed) % PADDLE_DARK.length];
    const lightC = PADDLE_LIGHT[(i + seed) % PADDLE_LIGHT.length];

    // Raised pale midrib along the blade spine.
    for (let s = 0; s < ts.length - 1; s++) {
      const m0 = midPts[s], m1 = midPts[s + 1];
      if (s < ts.length - 2) kit.beam(PADDLE_RIB, m0, m1, 0.015 * scale);
      if (s < ts.length - 2) {
        kit.face(darkC, m0, leftPts[s], leftPts[s + 1], m1);
        kit.face(lightC, m0, m1, rightPts[s + 1], rightPts[s]);
      } else {
        // Rounded tapered paddle tip.
        kit.face(darkC, m0, leftPts[s], m1);
        kit.face(lightC, m0, m1, rightPts[s]);
      }
    }
  }
}

export function gazebo(spec) {
  if (!spec || spec.building?.id !== GAZEBO_ID) return false;
  const { block, building, ground } = spec;
  const { cx, cz } = building;
  const { at, posts } = layout(building);

  // Anchor the strictly horizontal roof & ring beam above the uphill post grade
  // so every bay retains >= 2.5 m headroom while apex lands near 4.5 m above center.
  let maxPostGround = -Infinity;
  for (const [px, pz] of posts) {
    const [wx, wz] = at(px, pz);
    maxPostGround = Math.max(maxPostGround, ground(wx, wz));
  }
  const beamBotY = maxPostGround + 0.175 + 2.52;

  drawBase(block, building, ground, cx, cz);
  drawPosts(block, ground, posts, at, beamBotY);
  drawRoof(block, cx, cz, beamBotY);
  drawUpperSideLattice(block, cx, cz, beamBotY);

  // NW garden entrance along existing mapped concrete walkway r-360441029 seg 2.
  // Note: mapped r-360441029 seg 2 runs ~2.1 m NE of the gazebo centroid before
  // bending around the west side; all landscape props stay clear of seg 1, sm-802-0,
  // and University Avenue (r-191787047).
  const wf = makeWalkFrame();
  drawWalkway(block, ground, wf);

  // Long low weathered ochre slab benches & clipped topiary orbs flanking both sides.
  for (const side of [-1, 1]) {
    drawTopiaryOrb(block, ground, wf, side * 2.26, 3.55, 0.40, side < 0 ? 1 : 4);
    drawSlabBench(block, ground, wf, side * 2.24, 5.20, 2.15);
    drawTopiaryOrb(block, ground, wf, side * 2.26, 6.85, 0.42, side < 0 ? 2 : 5);
    drawSlabBench(block, ground, wf, side * 2.24, 8.55, 2.15);
    drawTopiaryOrb(block, ground, wf, side * 2.26, 10.25, 0.39, side < 0 ? 3 : 6);
  }

  // Broad tropical paddle leaves flanking the gazebo threshold on bright grass,
  // set back so foliage clears both the dark concrete lane and r-360441029 seg 1.
  drawPaddleClump(block, ground, wf, -2.30, 0.85, 1.00, 11);
  drawPaddleClump(block, ground, wf, -2.42, 1.95, 0.92, 17);
  drawPaddleClump(block, ground, wf, 2.34, 2.58, 0.96, 23);
  drawPaddleClump(block, ground, wf, 2.86, 2.72, 0.86, 29);

  return true;
}
