import * as THREE from 'three';
import {agronomyBase} from './walk-sites.js';

// Department of Agronomy and Soil Science (DASS) — OSM way 191786983 (b-191786983).
// Original vertex-color architecture anchored directly to the 14 surveyed corners
// in vsu_campus_data.js (no generic facade/roof templates).
//
// Grounded inputs vs. architectural estimates:
// - Surveyed: 14-corner footprint ring, 2 levels / nominal 8 m height, terrain
//   ground(x, z), University Avenue (r-191787040), and the street-facing walkway
//   (sm-778-0 / sm-785-0) ~8.0–8.9 m SSE of Edge 11.
// - Walking surface: agronomyBase(ground) datum, ramp from d=8.18 to
//   d=1.65 (half-width 1.35 m, deck = base - 0.08), and curb colliders at
//   |s| in [1.35, 1.59], d in [1.88, 7.78].
// - SmartMap DASS close-up portal reference:
//   * angular gray rough concrete overhead beam spanning full width of facade
//     above a deep doorway,
//   * two thick frontal projecting joist ends directly over large flared sloping
//     concrete corbel supports,
//   * two thick freestanding weathered gray jamb piers,
//   * outer right horizontal-barred dark window with pale sloped casing and
//     rust-red metal handrail,
//   * slim breeze-block vertical strips with circular diamond pattern beside
//     dark square-paneled wooden double door behind a deep shaded opening,
//   * two white plaque rows with green words DEPARTMENT OF AGRONOMY then
//     DEPARTMENT OF SOIL SCIENCE, seal left,
//   * straight wide approach between low weathered concrete curbs, rounded
//     pebbled river stone wall further left, and lush planting.
// - Estimates: portal station along Edge 11 (x = 7.8 m from v12), storey
//   heights (3.68 m + 3.50 m), exact corbel/joist/pier dimensions, river-stone
//   curve radius and pebble count, stairwell and multi-wing silver hip roof
//   geometry, and non-photographed WSW, NNW, and ENE elevations.

const TARGET_ID = 'b-191786983';

// Weathered VSU institutional palette (tuned for single Lambert vertex-color batch).
const PALETTE = {
  wallPale: 0xe7e1d3,
  wallWarm: 0xddd6c6,
  wallWeathered: 0xc9c2b3,
  wallRecess: 0xb6afa0,
  plinth: 0x8f8a7f,
  plinthDark: 0x767269,
  trimPale: 0xf3eee1,
  apronPale: 0xeee8d8,
  apronSide: 0xd7cfbd,
  // Angular weathered rough gray concrete (beam, joist ends, corbels, jamb piers).
  concLight: 0x929692,
  concMid: 0x7a7e7b,
  concBase: 0x6a6e6b,
  concDark: 0x555956,
  concDeep: 0x424645,
  concSoffit: 0x333737,
  concStreak: 0x606460,
  stairBase: 0xaba69c,
  stairStreak: 0x8d8a82,
  stairDrip: 0x727069,
  curbBody: 0x84827a,
  curbMoss: 0x676960,
  curbCap: 0xa3a096,
  rampA: 0xb5b0a3,
  rampB: 0xaaa598,
  rampJoint: 0x6f6c64,
  woodDark: 0x351e12,
  woodMid: 0x4b2c1b,
  woodDeep: 0x1f1009,
  woodFrame: 0x29160d,
  brass: 0xc9a861,
  screenBlock: 0xdcd6c8,
  screenSide: 0xb7b0a1,
  screenShade: 0x121717,
  // Two white plaque rows with green lettering + seal left.
  plaqueWhite: 0xf5f5ef,
  plaqueWhiteEdge: 0xd8d7ce,
  plaqueGroove: 0x28302c,
  plaqueGreen: 0x145c32,
  sealGold: 0xdcb44c,
  sealGreen: 0x155c35,
  sealWhite: 0xf7f7f0,
  mortar: 0x514f48,
  stones: [0x827d75, 0x958d7e, 0x6a665f, 0xa29888, 0x746f65, 0x8a8274, 0x605e57, 0xaba292, 0x7a7874],
  louvreLight: 0x30383d,
  louvreDark: 0x22292d,
  windowBack: 0x14191c,
  barIron: 0x1c2022,
  rustRed: 0x8f3325,
  rustRedDark: 0x6b2318,
  rustRedLight: 0xa64131,
  silverA: 0xc2cacd,
  silverB: 0xb6bfc3,
  silverSeam: 0x919ca1,
  silverRidge: 0xd6dcde,
  silverUnder: 0x9ba4a8,
  fasciaMetal: 0x7b8387,
  eaveSoffit: 0xe2dccb,
  leaves: [0x265c29, 0x357431, 0x488c3a, 0x1f4922, 0x5ba042, 0x2e682c],
  soil: 0x4b3f33,
};

// Crisp uppercase 5x7 (3x7 for 'I') bitmap glyphs for:
//   DEPARTMENT OF AGRONOMY
//   DEPARTMENT OF SOIL SCIENCE
const GLYPHS = {
  A: { w: 5, rows: [14, 17, 17, 31, 17, 17, 17] },
  C: { w: 5, rows: [14, 17, 16, 16, 16, 17, 14] },
  D: { w: 5, rows: [30, 17, 17, 17, 17, 17, 30] },
  E: { w: 5, rows: [31, 16, 16, 30, 16, 16, 31] },
  F: { w: 5, rows: [31, 16, 16, 30, 16, 16, 16] },
  G: { w: 5, rows: [14, 17, 16, 23, 17, 17, 15] },
  I: { w: 3, rows: [7, 2, 2, 2, 2, 2, 7] },
  L: { w: 5, rows: [16, 16, 16, 16, 16, 16, 31] },
  M: { w: 5, rows: [17, 27, 21, 21, 17, 17, 17] },
  N: { w: 5, rows: [17, 25, 21, 19, 17, 17, 17] },
  O: { w: 5, rows: [14, 17, 17, 17, 17, 17, 14] },
  P: { w: 5, rows: [30, 17, 17, 30, 16, 16, 16] },
  R: { w: 5, rows: [30, 17, 17, 30, 20, 18, 17] },
  S: { w: 5, rows: [15, 16, 16, 14, 1, 1, 30] },
  T: { w: 5, rows: [31, 4, 4, 4, 4, 4, 4] },
  Y: { w: 5, rows: [17, 17, 10, 4, 4, 4, 4] },
};

// Deterministic hash for natural river-stone and tropical-leaf variation.
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Local frame on a normalized CCW edge (a -> b):
// x runs left-to-right from b toward a as viewed from outdoors,
// y is world elevation, and d > 0 projects outdoors along the outward normal.
function makeFrame(block, a, b, ground) {
  const width = a.distanceTo(b);
  const ux = (a.x - b.x) / width;
  const uz = (a.y - b.y) / width;
  // Outward normal for CCW ring in XZ: (-uz, ux)
  const nx = -uz;
  const nz = ux;

  const at = (x, y, d = 0) => [b.x + ux * x + nx * d, y, b.y + uz * x + nz * d];
  const grade = (x, d = 0) => ground(b.x + ux * x + nx * d, b.y + uz * x + nz * d);

  // Outward-facing quad on plane d (CCW winding: (+u) x (+Y) = +n).
  function quad(color, l, r, lo, hi, d = 0) {
    if (r <= l || hi <= lo) return;
    block.face(color, at(l, lo, d), at(r, lo, d), at(r, hi, d), at(l, hi, d));
  }

  // Closed rectangular prism aligned to the frame; automatically orders bounds.
  function box(color, x0, x1, y0, y1, d0, d1, opts = null) {
    const l = Math.min(x0, x1), r = Math.max(x0, x1);
    const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
    const back = Math.min(d0, d1), front = Math.max(d0, d1);
    if (r - l < 1e-5 || hi - lo < 1e-5 || front - back < 1e-5) return;

    const p = at(l, lo, front), q = at(r, lo, front), s = at(r, hi, front), t = at(l, hi, front);
    const v = at(l, lo, back), w = at(r, lo, back), x = at(r, hi, back), z = at(l, hi, back);

    if (!opts?.noFront) block.face(opts?.front ?? color, p, q, s, t);
    if (!opts?.noBack) block.face(opts?.back ?? color, w, v, z, x);
    if (!opts?.noLeft) block.face(opts?.side ?? color, v, p, t, z);
    if (!opts?.noRight) block.face(opts?.side ?? color, q, w, x, s);
    if (!opts?.noTop) block.face(opts?.top ?? color, t, s, x, z);
    if (!opts?.noBottom) block.face(opts?.bottom ?? color, v, w, q, p);
  }

  // Polygonal prism extruded along local x (from l to r), defined by (y, d) points
  // ordered CCW in the (d, y) plane so caps and perimeter faces all wind outward.
  function profileX(color, l, r, ptsYD, sideColor = color) {
    if (r <= l) return;
    const n = ptsYD.length;
    const L = ptsYD.map(([y, d]) => at(l, y, d));
    const R = ptsYD.map(([y, d]) => at(r, y, d));
    block.face(sideColor, ...L);
    block.face(sideColor, ...R.slice().reverse());
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      block.face(color, L[j], L[i], R[i], R[j]);
    }
  }

  // Extruded angled bar in the (x, y) plane with depth [d0, d1], for breeze-block struts.
  function barXY(frontColor, sideColor, x0, y0, x1, y1, halfW, d0, d1) {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) return;
    const px = (-dy / len) * halfW;
    const py = (dx / len) * halfW;
    // CCW in (x, y) so front face winds (+u) x (+Y) = +n.
    const f0 = at(x0 - px, y0 - py, d1);
    const f1 = at(x1 - px, y1 - py, d1);
    const f2 = at(x1 + px, y1 + py, d1);
    const f3 = at(x0 + px, y0 + py, d1);
    const b0 = at(x0 - px, y0 - py, d0);
    const b1 = at(x1 - px, y1 - py, d0);
    const b2 = at(x1 + px, y1 + py, d0);
    const b3 = at(x0 + px, y0 + py, d0);
    block.face(frontColor, f0, f1, f2, f3);
    block.face(sideColor, b0, b1, f1, f0);
    block.face(sideColor, b1, b2, f2, f1);
    block.face(sideColor, b2, b3, f3, f2);
    block.face(sideColor, b3, b0, f0, f3);
  }

  return { block, a, b, width, ux, uz, nx, nz, at, grade, quad, box, profileX, barXY };
}

// Render an extruded uppercase text row centered at xCenter, baseline at yBaseline.
function plaqueText(frame, text, xCenter, yBaseline, unit, color, dFront, dBack) {
  let totalUnits = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    totalUnits += ch === ' ' ? 3 : (GLYPHS[ch]?.w ?? 5);
    if (i < text.length - 1) totalUnits += 1;
  }
  let cursor = xCenter - (totalUnits * unit) / 2;
  for (const ch of text) {
    if (ch === ' ') {
      cursor += 4 * unit;
      continue;
    }
    const glyph = GLYPHS[ch];
    if (!glyph) {
      cursor += 6 * unit;
      continue;
    }
    const { w, rows } = glyph;
    const msb = 1 << (w - 1);
    for (let r = 0; r < rows.length; r++) {
      const bits = rows[r];
      if (!bits) continue;
      const yHi = yBaseline + (7 - r) * unit;
      const yLo = yHi - unit;
      for (let c = 0; c < w; c++) {
        if (!(bits & (msb >> c))) continue;
        const startC = c;
        while (c < w - 1 && (bits & (msb >> (c + 1)))) c++;
        frame.box(
          color,
          cursor + startC * unit,
          cursor + (c + 1) * unit,
          yLo,
          yHi,
          dBack,
          dFront,
          { noBack: true }
        );
      }
    }
    cursor += (w + 1) * unit;
  }
}

// Circular institutional seal mounted on the left side of the portal plaque.
function plaqueSeal(frame, cx, cy, radius, dFace) {
  const { block, at } = frame;
  const segs = 20;
  const ring = (r, d) =>
    Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2;
      return at(cx + Math.cos(a) * r, cy + Math.sin(a) * r, d);
    });
  const outerFront = ring(radius, dFace + 0.024);
  const outerBack = ring(radius, dFace);
  const inner = ring(radius * 0.78, dFace + 0.027);
  const core = ring(radius * 0.56, dFace + 0.029);
  const center = at(cx, cy, dFace + 0.030);
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    block.face(PALETTE.sealGold, outerBack[i], outerBack[j], outerFront[j], outerFront[i]);
    block.face(PALETTE.sealGold, outerFront[i], outerFront[j], inner[j], inner[i]);
    block.face(PALETTE.sealGreen, inner[i], inner[j], core[j], core[i]);
    block.face(PALETTE.sealWhite, center, core[i], core[j]);
  }
  // Central green-and-gold VSU torch/sheaf motif inside the seal.
  frame.box(PALETTE.sealGreen, cx - radius * 0.14, cx + radius * 0.14, cy - radius * 0.42, cy + radius * 0.42, dFace + 0.029, dFace + 0.036, { noBack: true });
  frame.box(PALETTE.sealGold, cx - radius * 0.34, cx + radius * 0.34, cy - radius * 0.10, cy + radius * 0.12, dFace + 0.029, dFace + 0.035, { noBack: true });
}

// Pierced concrete breeze-block cell with circular diamond pattern over a dark shaded void.
function breezeBlockCell(frame, l, r, bot, top, d0, d1) {
  const { block, at, barXY } = frame;
  const cx = (l + r) * 0.5;
  const cy = (bot + top) * 0.5;
  const cw = r - l;
  const ch = top - bot;
  const span = Math.min(cw, ch);
  const strutHalf = span * 0.056;

  // Four diagonal concrete bars forming the diamond touching all four cell edge midpoints.
  barXY(PALETTE.screenBlock, PALETTE.screenSide, cx, top, r, cy, strutHalf, d0, d1);
  barXY(PALETTE.screenBlock, PALETTE.screenSide, r, cy, cx, bot, strutHalf, d0, d1);
  barXY(PALETTE.screenBlock, PALETTE.screenSide, cx, bot, l, cy, strutHalf, d0, d1);
  barXY(PALETTE.screenBlock, PALETTE.screenSide, l, cy, cx, top, strutHalf, d0, d1);

  // Sculpted 3D circular O-ring nested inside the diamond, with pierced dark center eye.
  const segs = 12;
  const rOut = span * 0.31;
  const rIn = span * 0.175;
  const outF = [], outB = [], inF = [], inB = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    outF.push(at(cx + ca * rOut, cy + sa * rOut, d1 + 0.002));
    outB.push(at(cx + ca * rOut, cy + sa * rOut, d0));
    inF.push(at(cx + ca * rIn, cy + sa * rIn, d1 + 0.002));
    inB.push(at(cx + ca * rIn, cy + sa * rIn, d0));
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    // Front face of ring (+n), outer cylinder (+radial), inner cylinder (-radial into hole).
    block.face(PALETTE.screenBlock, inF[i], outF[i], outF[j], inF[j]);
    block.face(PALETTE.screenSide, outB[i], outB[j], outF[j], outF[i]);
    block.face(PALETTE.screenSide, inF[i], inF[j], inB[j], inB[i]);
  }
}

// Signature DASS window bay: pale sloped concrete casing (sloped apron beneath sill,
// splayed pale jamb surrounds, and projecting sloped sun-hood above) framing a dark
// glazed/louvred opening with horizontal iron security bars in front.
function windowBay(frame, xCenter, yBase, openWidth, detailed = true, horizontalBars = true) {
  const half = openWidth / 2;
  const l = xCenter - half;
  const r = xCenter + half;
  const sill = yBase + 1.12;
  const head = sill + 1.62;
  const dWall = 0.0;

  // Deep dark recessed interior void backing.
  frame.quad(PALETTE.windowBack, l, r, sill, head, dWall + 0.012);

  // Pale sloped/splayed perimeter jamb casings on left & right of opening.
  if (detailed) {
    // Left splayed jamb cheek (flares slightly outward from wall d=0 to front lip d=0.22).
    frame.box(PALETTE.trimPale, l - 0.15, l, sill, head, dWall, dWall + 0.16, { noBack: true, side: PALETTE.apronSide });
    frame.box(PALETTE.apronPale, l - 0.19, l - 0.10, sill - 0.04, head + 0.04, dWall, dWall + 0.24, { noBack: true, side: PALETTE.apronSide });
    // Right splayed jamb cheek.
    frame.box(PALETTE.trimPale, r, r + 0.15, sill, head, dWall, dWall + 0.16, { noBack: true, side: PALETTE.apronSide });
    frame.box(PALETTE.apronPale, r + 0.10, r + 0.19, sill - 0.04, head + 0.04, dWall, dWall + 0.24, { noBack: true, side: PALETTE.apronSide });
  } else {
    frame.box(PALETTE.trimPale, l - 0.11, l, sill, head, dWall, dWall + 0.11, { noBack: true });
    frame.box(PALETTE.trimPale, r, r + 0.11, sill, head, dWall, dWall + 0.11, { noBack: true });
  }

  // Pale sloped concrete window apron directly beneath the sill (flares outward toward top lip).
  const apronBottom = sill - 0.44;
  frame.profileX(
    PALETTE.apronPale,
    l - 0.19,
    r + 0.19,
    [
      [apronBottom, dWall],
      [sill - 0.06, dWall + 0.36],
      [sill, dWall + 0.36],
      [sill, dWall],
    ],
    PALETTE.apronSide
  );
  // Crisp pale sill cap overhang.
  frame.box(PALETTE.trimPale, l - 0.21, r + 0.21, sill - 0.055, sill + 0.025, dWall, dWall + 0.39, { noBack: true });

  // Pale projecting sloped concrete sun-hood / rain brow above the window head + cheek fins.
  frame.profileX(
    PALETTE.trimPale,
    l - 0.21,
    r + 0.21,
    [
      [head, dWall],
      [head + 0.03, dWall + 0.44],
      [head + 0.13, dWall + 0.44],
      [head + 0.20, dWall],
    ],
    PALETTE.apronSide
  );
  frame.box(PALETTE.apronSide, l - 0.21, l - 0.10, head - 0.32, head + 0.02, dWall, dWall + 0.28, { noBack: true });
  frame.box(PALETTE.apronSide, r + 0.10, r + 0.21, head - 0.32, head + 0.02, dWall, dWall + 0.28, { noBack: true });

  // Dark horizontal louvre slats (jalousies) recessed inside the dark opening.
  const slatCount = detailed ? 8 : 5;
  const slatPitch = (head - sill - 0.08) / slatCount;
  for (let i = 0; i < slatCount; i++) {
    const sy = sill + 0.05 + i * slatPitch;
    if (detailed) {
      frame.box(
        i % 2 === 0 ? PALETTE.louvreLight : PALETTE.louvreDark,
        l + 0.02,
        r - 0.02,
        sy,
        sy + slatPitch * 0.42,
        dWall + 0.015,
        dWall + 0.052,
        { noBack: true, top: PALETTE.louvreLight, bottom: PALETTE.windowBack }
      );
    } else {
      frame.quad(
        i % 2 === 0 ? PALETTE.louvreLight : PALETTE.louvreDark,
        l + 0.02,
        r - 0.02,
        sy,
        sy + slatPitch * 0.46,
        dWall + 0.042
      );
    }
  }

  // Slender dark vertical window mullion dividers.
  const banks = openWidth > 2.0 ? 3 : 2;
  for (let i = 1; i < banks; i++) {
    const mx = l + (openWidth * i) / banks;
    if (detailed) {
      frame.box(PALETTE.louvreDark, mx - 0.024, mx + 0.024, sill, head, dWall + 0.02, dWall + 0.068, { noBack: true });
    } else {
      frame.quad(PALETTE.louvreDark, mx - 0.024, mx + 0.024, sill, head, dWall + 0.058);
    }
  }

  // Security bars standing clearly IN FRONT of the dark window opening.
  const dBarBack = dWall + 0.085;
  const dBarFront = dWall + 0.118;
  if (horizontalBars) {
    // Prominent horizontal dark iron security bars (dominant horizontal-barred look).
    const hBars = detailed ? 8 : 5;
    for (let i = 1; i <= hBars; i++) {
      const hy = sill + ((head - sill) * i) / (hBars + 1);
      if (detailed) {
        frame.box(PALETTE.barIron, l - 0.01, r + 0.01, hy - 0.016, hy + 0.016, dBarBack, dBarFront, { noBack: true });
      } else {
        frame.quad(PALETTE.barIron, l, r, hy - 0.018, hy + 0.018, dBarFront);
      }
    }
    // Two slender vertical retainer rods tying the horizontal grille together.
    for (const frac of [0.25, 0.75]) {
      const bx = l + openWidth * frac;
      if (detailed) {
        frame.box(PALETTE.barIron, bx - 0.010, bx + 0.010, sill + 0.01, head - 0.01, dBarBack - 0.006, dBarFront - 0.008, { noBack: true });
      } else {
        frame.quad(PALETTE.barIron, bx - 0.011, bx + 0.011, sill + 0.01, head - 0.01, dBarFront - 0.006);
      }
    }
  } else {
    const barStep = detailed ? 0.22 : 0.36;
    const bars = Math.max(3, Math.floor(openWidth / barStep));
    for (let i = 1; i < bars; i++) {
      const bx = l + (openWidth * i) / bars;
      if (detailed) {
        frame.box(PALETTE.barIron, bx - 0.012, bx + 0.012, sill + 0.01, head - 0.01, dBarBack, dBarFront, { noBack: true });
      } else {
        frame.quad(PALETTE.barIron, bx - 0.014, bx + 0.014, sill + 0.01, head - 0.01, dBarFront);
      }
    }
    for (const frac of [0.33, 0.67]) {
      const hy = sill + (head - sill) * frac;
      if (detailed) {
        frame.box(PALETTE.barIron, l, r, hy - 0.014, hy + 0.014, dBarBack, dBarFront + 0.004, { noBack: true });
      } else {
        frame.quad(PALETTE.barIron, l, r, hy - 0.016, hy + 0.016, dBarFront + 0.006);
      }
    }
  }
}

// Sculpted lush broad-leaf tropical foliage cluster (alocasia / philodendron / fern mix).
function tropicalCluster(frame, cx, dCenter, scale, seed) {
  const { block, at, grade } = frame;
  const yGround = grade(cx, dCenter) - 0.02;

  // Low dark planting soil mound at the base.
  const moundSegs = 8;
  const rSoil = 0.36 * scale;
  const topSoil = at(cx, yGround + 0.10 * scale, dCenter);
  for (let i = 0; i < moundSegs; i++) {
    const a0 = (i / moundSegs) * Math.PI * 2;
    const a1 = ((i + 1) / moundSegs) * Math.PI * 2;
    const p0 = at(cx + Math.cos(a0) * rSoil, yGround - 0.06, dCenter + Math.sin(a0) * rSoil);
    const p1 = at(cx + Math.cos(a1) * rSoil, yGround - 0.06, dCenter + Math.sin(a1) * rSoil);
    block.face(PALETTE.soil, topSoil, p1, p0);
  }

  // 11 arching ribbed broad tropical leaves in two lush height tiers.
  const leafCount = 11;
  for (let i = 0; i < leafCount; i++) {
    const h0 = hash(seed * 37 + i * 13);
    const h1 = hash(seed * 53 + i * 19);
    const lowTier = i % 3 === 0;
    const angle = (i / leafCount) * Math.PI * 2 + (h0 - 0.5) * 0.42;
    const reach = (lowTier ? 0.38 + h1 * 0.32 : 0.48 + h1 * 0.44) * scale;
    const height = (lowTier ? 0.28 + h0 * 0.28 : 0.48 + h0 * 0.54) * scale;
    const halfW = (lowTier ? 0.12 + h1 * 0.07 : 0.15 + h1 * 0.09) * scale;

    const dx = Math.cos(angle);
    const dd = Math.sin(angle);
    const tx = -dd;
    const td = dx;

    const pt = (r, w, y) => at(cx + dx * r + tx * w, yGround + y, dCenter + dd * r + td * w);
    const stalk = pt(reach * 0.22, 0, height * 0.54);
    const mid = pt(reach * 0.62, 0, height * 0.96);
    const tip = pt(reach, 0, height * 0.62);
    const leftWing = pt(reach * 0.54, -halfW, height * 0.84);
    const rightWing = pt(reach * 0.54, halfW, height * 0.84);

    const cTop = PALETTE.leaves[i % PALETTE.leaves.length];
    const cShade = PALETTE.leaves[(i + 2) % PALETTE.leaves.length];
    const cUnder = PALETTE.leaves[3];

    block.face(cTop, stalk, leftWing, mid);
    block.face(cUnder, stalk, mid, leftWing);
    block.face(cShade, stalk, mid, rightWing);
    block.face(cUnder, stalk, rightWing, mid);

    block.face(cTop, mid, leftWing, tip);
    block.face(cUnder, mid, tip, leftWing);
    block.face(cShade, mid, tip, rightWing);
    block.face(cUnder, mid, rightWing, tip);

    const sL = pt(0.03 * scale, -0.025 * scale, 0.04 * scale);
    const sR = pt(0.03 * scale, 0.025 * scale, 0.04 * scale);
    block.face(cUnder, sL, sR, stalk);
    block.face(cUnder, sR, sL, stalk);
  }
}

// Left rounded wall faced in irregular pebbled river stones (further left of the DASS porch).
// Curves smoothly outward from x = 5.10 m (s = -2.70 m, clear of left jamb pier) around the
// left corner v12 into Edge 12, tucked cleanly beneath the full-width overhead concrete beam.
function roundedRiverStoneWall(frame, base, bottom) {
  const { block, at, grade } = frame;
  const topY = base + 3.16;
  const capTop = base + 3.36;

  // Convex rounded plan curve in Edge 11 local (x, d), ordered left (t=0) to right (t=1)
  // so tangent (+t) x (+Y) points OUTWARD along the rounded bow.
  const segs = 18;
  const curve = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    let x, d;
    if (t < 0.24) {
      // Smooth quarter-round wrap from Edge 12 return (x=-0.02, d=-0.95) around v12 to front bulge.
      const a = (t / 0.24) * (Math.PI / 2);
      x = -0.02 + 1.18 * (1 - Math.cos(a));
      d = -0.95 + 2.23 * Math.sin(a);
    } else {
      // Broad gently bowed convex pebbled river-stone curve sweeping toward left side of portal.
      const u = (t - 0.24) / 0.76;
      x = 1.16 + u * 3.94;
      d = 0.06 + 1.22 * Math.cos(u * Math.PI * 0.5);
    }
    curve.push([x, d]);
  }

  const normals = curve.map((_, i) => {
    const prev = curve[Math.max(0, i - 1)];
    const next = curve[Math.min(segs, i + 1)];
    const tx = next[0] - prev[0];
    const td = next[1] - prev[1];
    const len = Math.hypot(tx, td) || 1;
    return [-td / len, tx / len];
  });

  // Curved recessed dark mortar backing + overhanging weathered concrete coping ledge.
  for (let i = 0; i < segs; i++) {
    const [x0, d0] = curve[i];
    const [x1, d1] = curve[i + 1];
    const [n0x, n0d] = normals[i];
    const [n1x, n1d] = normals[i + 1];

    block.face(PALETTE.mortar, at(x0, bottom, d0), at(x1, bottom, d1), at(x1, topY, d1), at(x0, topY, d0));

    const c0x = x0 + n0x * 0.09, c0d = d0 + n0d * 0.09;
    const c1x = x1 + n1x * 0.09, c1d = d1 + n1d * 0.09;
    block.face(PALETTE.curbCap, at(c0x, topY, c0d), at(c1x, topY, c1d), at(c1x, capTop, c1d), at(c0x, capTop, c0d));
    block.face(PALETTE.concDark, at(x0, topY, d0), at(x1, topY, d1), at(c1x, topY, c1d), at(c0x, topY, c0d));
    const b0x = i < 4 ? 0 : x0, b0d = i < 4 ? d0 : 0;
    const b1x = i + 1 < 4 ? 0 : x1, b1d = i + 1 < 4 ? d1 : 0;
    block.face(PALETTE.apronSide, at(c0x, capTop, c0d), at(c1x, capTop, c1d), at(b1x, capTop + 0.04, b1d), at(b0x, capTop + 0.04, b0d));
  }

  // Close the two vertical ends cleanly back to the main walls.
  const [sx, sd] = curve[0];
  block.face(PALETTE.mortar, at(0, bottom, sd), at(sx, bottom, sd), at(sx, capTop, sd), at(0, capTop, sd));
  const [ex, ed] = curve[segs];
  block.face(PALETTE.mortar, at(ex, bottom, ed), at(ex, bottom, 0), at(ex, capTop, 0), at(ex, capTop, ed));

  const arc = [0];
  for (let i = 1; i <= segs; i++) {
    arc.push(arc[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]));
  }
  const totalArc = arc[segs];

  function sampleCurve(s) {
    const clamped = Math.max(0.06, Math.min(totalArc - 0.06, s));
    let idx = 0;
    while (idx < segs - 1 && arc[idx + 1] < clamped) idx++;
    const span = arc[idx + 1] - arc[idx] || 1;
    const f = (clamped - arc[idx]) / span;
    const x = curve[idx][0] + (curve[idx + 1][0] - curve[idx][0]) * f;
    const d = curve[idx][1] + (curve[idx + 1][1] - curve[idx][1]) * f;
    const tx = curve[idx + 1][0] - curve[idx][0];
    const td = curve[idx + 1][1] - curve[idx][1];
    const len = Math.hypot(tx, td) || 1;
    return { x, d, tx: tx / len, td: td / len, nx: -td / len, nd: tx / len };
  }

  // Densely packed rounded pebbled river stones in staggered organic courses.
  const minGrade = Math.min(...curve.map(([x, d]) => grade(x, d))) - 0.18;
  const rows = Math.floor((topY - 0.06 - minGrade) / 0.205);
  const cols = Math.floor(totalArc / 0.235);
  const sides = 6;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = r * 97 + c * 31 + 11;
      const jx = (hash(seed) - 0.5) * 0.09;
      const jy = (hash(seed + 1) - 0.5) * 0.055;
      const sPos = ((c + 0.5 + (r % 2) * 0.48) / cols) * totalArc + jx;
      const yPos = minGrade + (r + 0.5) * ((topY - 0.08 - minGrade) / rows) + jy;
      if (yPos > topY - 0.07) continue;

      const sample = sampleCurve(sPos);
      if (yPos < grade(sample.x, sample.d) - 0.20) continue;

      const rx = 0.078 + hash(seed + 2) * 0.044;
      const ry = 0.058 + hash(seed + 3) * 0.036;
      const protrude = 0.038 + hash(seed + 4) * 0.028;
      const tilt = (hash(seed + 5) - 0.5) * 0.65;
      const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
      const colorIdx = Math.floor(hash(seed + 6) * PALETTE.stones.length);
      const color = PALETTE.stones[colorIdx];
      const rimColor = PALETTE.stones[(colorIdx + 2) % PALETTE.stones.length];

      const baseRing = [];
      const capRing = [];
      for (let k = 0; k < sides; k++) {
        const ang = (k / sides) * Math.PI * 2;
        const wobble = 0.88 + 0.22 * hash(seed + 10 + k);
        const lu = Math.cos(ang) * rx * wobble;
        const lv = Math.sin(ang) * ry * wobble;
        const ru = lu * cosT - lv * sinT;
        const rv = lu * sinT + lv * cosT;

        baseRing.push(
          at(
            sample.x + sample.tx * ru + sample.nx * 0.004,
            yPos + rv,
            sample.d + sample.td * ru + sample.nd * 0.004
          )
        );
        capRing.push(
          at(
            sample.x + sample.tx * ru * 0.64 + sample.nx * protrude,
            yPos + rv * 0.64,
            sample.d + sample.td * ru * 0.64 + sample.nd * protrude
          )
        );
      }

      block.face(color, ...capRing);
      for (let k = 0; k < sides; k++) {
        const kn = (k + 1) % sides;
        block.face(rimColor, baseRing[k], baseRing[kn], capRing[kn], capRing[k]);
      }
    }
  }
}

// Recessed DASS portal built for close-up architectural fidelity:
// - Deep shaded entrance opening with dark square-paneled wooden double doors
//   flanked by slim breeze-block vertical strips with circular diamond pattern,
// - Two white plaque rows ("DEPARTMENT OF AGRONOMY" / "DEPARTMENT OF SOIL SCIENCE")
//   in crisp green lettering with circular seal on the left,
// - Two thick freestanding weathered gray jamb piers carrying two large flared
//   sloping concrete corbel supports directly beneath two thick frontal projecting
//   joist ends,
// - Angular gray rough concrete overhead beam spanning the full width of the facade,
// - Outer-right elevated side veranda with rust-red metal handrail below the
//   outer-right horizontal-barred dark window,
// - Straight wide concrete approach ramp between low weathered concrete curbs
//   preserving walk-sites.js ramp elevations and curb collider geometry.
function entrancePortal(frame, xPortal, base, bottom) {
  const { block, width: w, at, grade, box, quad, profileX } = frame;

  const portalDeck = base - 0.08;
  const dBack = -2.10; // Deep shaded entrance recess behind Edge 11 plane.
  const vestL = xPortal - 2.02;
  const vestR = xPortal + 2.02;
  const vestCeiling = base + 3.44;

  // --- 1. Deep Shaded Entrance Vestibule Shell ---
  quad(PALETTE.plinthDark, vestL, vestR, bottom, portalDeck, dBack);
  quad(PALETTE.wallRecess, vestL, vestR, portalDeck, vestCeiling, dBack);
  // Shaded vestibule side cheeks closing Edge 11 recess cleanly from d=0 to d=dBack.
  block.face(PALETTE.wallRecess, at(vestL, portalDeck, 0), at(vestL, portalDeck, dBack), at(vestL, vestCeiling, dBack), at(vestL, vestCeiling, 0));
  block.face(PALETTE.wallRecess, at(vestR, portalDeck, dBack), at(vestR, portalDeck, 0), at(vestR, vestCeiling, 0), at(vestR, vestCeiling, dBack));
  // Subtle deeper shadow band at rear of vestibule cheeks.
  block.face(PALETTE.concBase, at(vestL + 0.008, portalDeck, dBack + 0.55), at(vestL + 0.008, portalDeck, dBack), at(vestL + 0.008, vestCeiling, dBack), at(vestL + 0.008, vestCeiling, dBack + 0.55));
  block.face(PALETTE.concBase, at(vestR - 0.008, portalDeck, dBack), at(vestR - 0.008, portalDeck, dBack + 0.55), at(vestR - 0.008, vestCeiling, dBack + 0.55), at(vestR - 0.008, vestCeiling, dBack));
  // Vestibule & covered porch deck slab ending flush at d = 1.65 (ramp junction).
  box(PALETTE.rampB, xPortal - 2.34, xPortal + 2.34, bottom, portalDeck, dBack, 1.65, { noBottom: true });
  // Low concrete threshold step up to interior floor datum at the doorway.
  box(PALETTE.concLight, xPortal - 1.24, xPortal + 1.24, portalDeck, base, dBack, -1.20, { noBottom: true, noBack: true });
  // Deep dark shaded vestibule ceiling underside (faces down -Y).
  block.face(PALETTE.concSoffit, at(vestL, vestCeiling, dBack), at(vestR, vestCeiling, dBack), at(vestR, vestCeiling, 0), at(vestL, vestCeiling, 0));

  // --- 2. Dark Square-Paneled Wooden Double Door Behind Deep Shaded Opening ---
  const doorHalf = 1.02;
  const doorL = xPortal - doorHalf;
  const doorR = xPortal + doorHalf;
  const doorTop = base + 2.34;
  const dDoor = dBack + 0.02;

  // Heavy dark hardwood outer doorframe & lintel.
  box(PALETTE.woodFrame, doorL - 0.10, doorL, base, doorTop + 0.10, dBack, dDoor + 0.09, { noBack: true });
  box(PALETTE.woodFrame, doorR, doorR + 0.10, base, doorTop + 0.10, dBack, dDoor + 0.09, { noBack: true });
  box(PALETTE.woodFrame, doorL - 0.10, doorR + 0.10, doorTop, doorTop + 0.10, dBack, dDoor + 0.09, { noBack: true });
  // Dark center astragal seam between leaves.
  box(PALETTE.woodDeep, xPortal - 0.024, xPortal + 0.024, base, doorTop, dBack, dDoor + 0.058, { noBack: true });

  // Two symmetrical dark wooden leaves, each sculpted with 2 cols x 4 rows of square panels (~0.37 x 0.39 m).
  for (const side of [-1, 1]) {
    const leafL = side < 0 ? doorL + 0.01 : xPortal + 0.024;
    const leafR = side < 0 ? xPortal - 0.024 : doorR - 0.01;
    // Leaf slab body.
    box(PALETTE.woodDark, leafL, leafR, base, doorTop, dBack, dDoor + 0.032, { noBack: true });
    // Bottom kick rail accent.
    box(PALETTE.woodMid, leafL + 0.02, leafR - 0.02, base + 0.02, base + 0.15, dDoor + 0.028, dDoor + 0.045, { noBack: true });

    const padX = 0.08;
    const padYBot = 0.25;
    const padYTop = 0.18;
    const gapY = 0.085;
    const colW = (leafR - leafL - padX * 3) / 2;
    const rowH = (doorTop - base - padYBot - padYTop - gapY * 3) / 4;
    for (let c = 0; c < 2; c++) {
      for (let r = 0; r < 4; r++) {
        const cl = leafL + padX + c * (colW + padX);
        const cr = cl + colW;
        const cb = base + padYBot + r * (rowH + gapY);
        const ct = cb + rowH;
        // Raised outer bevel frame around square wood panel.
        box(PALETTE.woodMid, cl, cr, cb, ct, dDoor + 0.030, dDoor + 0.048, { noBack: true });
        // Deep dark recessed channel around square boss.
        box(PALETTE.woodDeep, cl + 0.034, cr - 0.034, cb + 0.034, ct - 0.034, dDoor + 0.046, dDoor + 0.054, { noBack: true });
        // Raised square center wood boss catching Lambert light.
        box(PALETTE.woodDark, cl + 0.062, cr - 0.062, cb + 0.062, ct - 0.062, dDoor + 0.052, dDoor + 0.068, { noBack: true });
      }
    }
    // Vertical brushed-bronze pull handle near meeting stile.
    const hx = xPortal + side * 0.105;
    box(PALETTE.brass, hx - 0.017, hx + 0.017, base + 0.94, base + 1.42, dDoor + 0.046, dDoor + 0.098, { noBack: true });
  }

  // --- 3. Slim Breeze-Block Vertical Strips With Circular Diamond Pattern ---
  // Single vertical column of 6 pierced square blocks tightly flanking left & right of double door.
  for (const side of [-1, 1]) {
    const sl = side < 0 ? xPortal - 1.62 : xPortal + 1.16;
    const sr = side < 0 ? xPortal - 1.16 : xPortal + 1.62;
    const sCurb = base + 0.14;
    const sTop = doorTop + 0.08;
    const dScr0 = dBack + 0.025;
    const dScr1 = dBack + 0.135;

    // Low concrete sill curb beneath each slim vertical breeze-block strip.
    box(PALETTE.concBase, sl - 0.02, sr + 0.02, portalDeck, sCurb, dBack, dScr1 + 0.02, { noBack: true });
    // Pitch-dark interior backing behind the pierced breeze-block openings.
    quad(PALETTE.screenShade, sl, sr, sCurb, sTop, dBack + 0.014);
    // Clean timber/concrete vertical strip surround.
    box(PALETTE.concBase, sl - 0.045, sl, sCurb, sTop, dBack, dScr1, { noBack: true });
    box(PALETTE.concBase, sr, sr + 0.045, sCurb, sTop, dBack, dScr1, { noBack: true });
    box(PALETTE.concBase, sl - 0.045, sr + 0.045, sTop - 0.04, sTop + 0.02, dBack, dScr1, { noBack: true });

    const rows = 6;
    const cellH = (sTop - 0.04 - sCurb) / rows;
    const rib = 0.020;
    // Vertical outer block ribs & horizontal block mortar joints.
    box(PALETTE.screenBlock, sl, sl + rib, sCurb, sTop - 0.04, dScr0, dScr1, { noBack: true, side: PALETTE.screenSide });
    box(PALETTE.screenBlock, sr - rib, sr, sCurb, sTop - 0.04, dScr0, dScr1, { noBack: true, side: PALETTE.screenSide });
    for (let r = 0; r <= rows; r++) {
      const gy = sCurb + r * cellH;
      box(PALETTE.screenBlock, sl, sr, gy - rib * 0.75, gy + rib * 0.75, dScr0, dScr1, { noBack: true, side: PALETTE.screenSide });
    }
    // Circular diamond pierced pattern inside every stacked square breeze block.
    for (let r = 0; r < rows; r++) {
      const cBot = sCurb + r * cellH + rib * 0.75;
      const cTop = sCurb + (r + 1) * cellH - rib * 0.75;
      breezeBlockCell(frame, sl + rib, sr - rib, cBot, cTop, dScr0, dScr1);
    }
  }

  // --- 4. Two White Plaque Rows With Green Text ("DEPARTMENT OF AGRONOMY" / "DEPARTMENT OF SOIL SCIENCE"), Seal Left ---
  const plL = xPortal - 1.64;
  const plR = xPortal + 1.64;
  const plBot = base + 2.48;
  const plTop = base + 3.16;
  const dPlaqueBack = dBack + 0.02;
  const dPlaqueMount = dBack + 0.095;
  const dPlaqueFace = dBack + 0.148;

  // Dark recessed shadow mount framing both white rows and the left seal block.
  box(PALETTE.plaqueGroove, plL - 0.03, plR + 0.03, plBot - 0.02, plTop + 0.02, dPlaqueBack, dPlaqueMount, { noBack: true });

  // Left white seal panel + circular green-and-gold institutional seal.
  const sealSplit = plL + 0.54;
  box(PALETTE.plaqueWhite, plL, sealSplit - 0.02, plBot + 0.01, plTop - 0.01, dPlaqueMount, dPlaqueFace, {
    noBack: true,
    side: PALETTE.plaqueWhiteEdge,
    top: PALETTE.plaqueWhiteEdge,
    bottom: PALETTE.plaqueWhiteEdge,
  });
  plaqueSeal(frame, plL + 0.26, (plBot + plTop) * 0.5, 0.21, dPlaqueFace);

  // Two distinct white plaque rows separated by a crisp dark horizontal recess groove.
  const rowGapBot = base + 2.80;
  const rowGapTop = base + 2.84;
  // Row 1 (top): white band with green "DEPARTMENT OF AGRONOMY"
  box(PALETTE.plaqueWhite, sealSplit, plR, rowGapTop, plTop - 0.01, dPlaqueMount, dPlaqueFace, {
    noBack: true,
    side: PALETTE.plaqueWhiteEdge,
    top: PALETTE.plaqueWhiteEdge,
    bottom: PALETTE.plaqueWhiteEdge,
  });
  // Row 2 (bottom): white band with green "DEPARTMENT OF SOIL SCIENCE"
  box(PALETTE.plaqueWhite, sealSplit, plR, plBot + 0.01, rowGapBot, dPlaqueMount, dPlaqueFace, {
    noBack: true,
    side: PALETTE.plaqueWhiteEdge,
    top: PALETTE.plaqueWhiteEdge,
    bottom: PALETTE.plaqueWhiteEdge,
  });

  const textCenter = (sealSplit + plR) * 0.5;
  const textUnit = 0.0172;
  plaqueText(frame, 'DEPARTMENT OF AGRONOMY', textCenter, rowGapTop + 0.095, textUnit, PALETTE.plaqueGreen, dPlaqueFace + 0.028, dPlaqueFace - 0.002);
  plaqueText(frame, 'DEPARTMENT OF SOIL SCIENCE', textCenter, plBot + 0.105, textUnit, PALETTE.plaqueGreen, dPlaqueFace + 0.028, dPlaqueFace - 0.002);

  // --- 5. Two Thick Freestanding Weathered Gray Jamb Piers, Large Flared Sloping Corbels & Two Projecting Joist Ends ---
  const yCorbelBot = base + 2.10;
  const yBeamBot = base + 3.28;
  const ySoffit = base + 3.44;
  const yBeamTop = base + 3.96;
  const yCapTop = base + 4.04;
  const dBeamFront = 2.66;
  const dJoistTip = 3.26;
  const dCorbelTip = 3.04;

  const pierInner = 1.66;
  const pierOuter = 2.26;
  const dPierBack = 1.24;
  const dPierFront = 1.96;

  for (const side of [-1, 1]) {
    const pL = side < 0 ? xPortal - pierOuter : xPortal + pierInner;
    const pR = side < 0 ? xPortal - pierInner : xPortal + pierOuter;
    const cx = (pL + pR) * 0.5;

    // Grounded weathered concrete pedestal base uniting the pier solidly into the ground below deck.
    box(PALETTE.concDark, pL - 0.04, pR + 0.04, bottom, portalDeck + 0.32, dPierBack - 0.04, dPierFront + 0.04, {
      top: PALETTE.concLight,
      front: PALETTE.concBase,
      side: PALETTE.concDark,
    });

    // Stout freestanding weathered gray concrete jamb pier shaft (0.60 m wide x 0.72 m deep, freestanding at d=1.24..1.96).
    box(PALETTE.concMid, pL, pR, portalDeck + 0.32, yBeamBot, dPierBack, dPierFront, {
      front: PALETTE.concMid,
      back: PALETTE.concDark,
      side: PALETTE.concBase,
    });
    // Rough weathered concrete tonal drip streaks & subtle horizontal formwork joints on pier faces.
    quad(PALETTE.concStreak, pL + 0.05, pR - 0.05, portalDeck + 0.34, portalDeck + 0.92, dPierFront + 0.006);
    for (const fy of [portalDeck + 1.02, portalDeck + 1.64]) {
      quad(PALETTE.concDark, pL, pR, fy - 0.015, fy + 0.015, dPierFront + 0.008);
    }

    // Large FLARED SLOPING CONCRETE CORBEL SUPPORT directly atop the freestanding jamb pier:
    // sweeps diagonally forward from (yCorbelBot, dPierFront=1.96) out to (base+3.12, dCorbelTip=3.04),
    // plus matching rear sloping haunch tying back toward the facade wall.
    profileX(
      PALETTE.concBase,
      pL - 0.015,
      pR + 0.015,
      [
        [yCorbelBot, dPierBack],
        [yCorbelBot, dPierFront],
        [base + 3.12, dCorbelTip],
        [yBeamBot, dCorbelTip],
        [yBeamBot, 0.16],
        [base + 2.34, dPierBack],
      ],
      PALETTE.concMid
    );
    // Bold angular lower haunch rib emphasizing the sloping corbel underside in Lambert shading.
    profileX(
      PALETTE.concDark,
      cx - 0.24,
      cx + 0.24,
      [
        [yCorbelBot - 0.08, dPierFront - 0.02],
        [base + 3.04, dCorbelTip - 0.04],
        [base + 3.12, dCorbelTip - 0.04],
        [yCorbelBot, dPierFront - 0.02],
      ],
      PALETTE.concDeep
    );
    // Subtle lateral flared cheek shoulders widening the corbel crest to cradle the thick joist above.
    profileX(
      PALETTE.concBase,
      pL - 0.045,
      pL - 0.015,
      [
        [base + 2.62, dPierFront + 0.22],
        [base + 3.12, dCorbelTip - 0.02],
        [yBeamBot, dCorbelTip - 0.02],
        [yBeamBot, dPierBack],
      ],
      PALETTE.concDark
    );
    profileX(
      PALETTE.concBase,
      pR + 0.015,
      pR + 0.045,
      [
        [base + 2.62, dPierFront + 0.22],
        [base + 3.12, dCorbelTip - 0.02],
        [yBeamBot, dCorbelTip - 0.02],
        [yBeamBot, dPierBack],
      ],
      PALETTE.concDark
    );

    // Matching wall-side concrete corbel bracket at d = 0 under the longitudinal ceiling joist.
    profileX(
      PALETTE.concDark,
      pL,
      pR,
      [
        [base + 2.52, 0.0],
        [base + 2.52, 0.16],
        [yBeamBot, 0.72],
        [yBeamBot, 0.0],
      ],
      PALETTE.concDeep
    );

    // THICK FRONTAL PROJECTING JOIST END directly over the large flared sloping concrete corbel:
    // runs from the vestibule back wall through the overhead beam and cantilevers boldly out to d = 3.26.
    const jL = cx - 0.34;
    const jR = cx + 0.34;
    profileX(
      PALETTE.concMid,
      jL,
      jR,
      [
        [yBeamBot - 0.02, dBack],
        [yBeamBot - 0.02, dCorbelTip],
        [yBeamBot + 0.12, dJoistTip],
        [yBeamTop + 0.02, dJoistTip],
        [yBeamTop + 0.02, dBack],
      ],
      PALETTE.concBase
    );
    // Crisp weathered end-grain face highlight & chamfer shadow on the exposed projecting joist nose.
    quad(PALETTE.concLight, jL + 0.03, jR - 0.03, yBeamBot + 0.16, yBeamTop - 0.04, dJoistTip + 0.006);
    quad(PALETTE.concDark, jL + 0.05, jR - 0.05, yBeamBot + 0.16, yBeamBot + 0.34, dJoistTip + 0.010);
  }

  // --- 6. Angular Gray Rough Concrete Overhead Beam Spanning Full Width of Facade ---
  // Spans continuously from x = -0.45 (past left corner v12) to x = w + 0.45 (past right corner v11)
  // so it spans the full width of the facade and both sides of the close-up portal frame.
  const beamL = -0.45;
  const beamR = w + 0.45;

  // Main cantilevered rough concrete canopy soffit slab connecting wall d=0 out to the front fascia beam.
  box(PALETTE.concBase, beamL, beamR, ySoffit, yBeamTop, 0.0, dBeamFront - 0.44, {
    noBack: true,
    top: PALETTE.concLight,
    bottom: PALETTE.concSoffit,
    side: PALETTE.concDark,
  });

  // Heavy angular rough gray concrete front overhead beam with crisp chamfered lower edge & stepped cap.
  profileX(
    PALETTE.concMid,
    beamL,
    beamR,
    [
      [yBeamBot, dBeamFront - 0.48],
      [yBeamBot, dBeamFront - 0.14],
      [yBeamBot + 0.11, dBeamFront],
      [yBeamTop - 0.04, dBeamFront],
      [yCapTop, dBeamFront + 0.04],
      [yCapTop, dBeamFront - 0.48],
    ],
    PALETTE.concDark
  );
  // Subtle rough cast-in-place gray concrete weathered panel variation along the full overhead beam face.
  const beamPanels = 24;
  for (let i = 0; i < beamPanels; i++) {
    const fl = beamL + (i / beamPanels) * (beamR - beamL);
    const fr = beamL + ((i + 1) / beamPanels) * (beamR - beamL);
    const tint = i % 3 === 0 ? PALETTE.concBase : i % 3 === 1 ? PALETTE.concLight : PALETTE.concStreak;
    quad(tint, fl + 0.04, fr - 0.04, yBeamBot + 0.14, yBeamTop - 0.08, dBeamFront + 0.006);
    if (i % 2 === 0) {
      quad(PALETTE.concDark, fl + 0.08, fr - 0.08, yBeamBot + 0.13, yBeamBot + 0.25, dBeamFront + 0.010);
    }
  }
  // Recessed transverse concrete coffer beam across the deep portal ceiling + wall-line header beam.
  box(PALETTE.concDark, xPortal - 2.34, xPortal + 2.34, yBeamBot + 0.04, ySoffit + 0.02, 1.12, 1.48, { bottom: PALETTE.concSoffit });
  box(PALETTE.concDark, beamL + 0.45, beamR - 0.45, yBeamBot + 0.08, ySoffit + 0.02, -0.02, 0.30, { noBack: true, bottom: PALETTE.concSoffit });

  // Far-right structural support piers along the extended facade wing (x >= 16.6, well outside portal close-up).
  for (const rx of [17.30, 20.84, 24.36, 27.90, 31.42]) {
    box(PALETTE.concBase, rx - 0.19, rx + 0.19, bottom, ySoffit, 1.68, 2.08, { front: PALETTE.concMid, side: PALETTE.concDark });
    profileX(
      PALETTE.concBase,
      rx - 0.20,
      rx + 0.20,
      [
        [base + 2.55, 1.68],
        [base + 2.55, 2.08],
        [yBeamBot, 2.52],
        [yBeamBot, 1.68],
      ],
      PALETTE.concDark
    );
  }

  // --- 7. Outer-Right Elevated Side Veranda & Rust-Red Metal Handrail ---
  // Runs cleanly outside the right freestanding jamb pier (s = +2.26 .. +6.25) beneath the
  // outer-right horizontal-barred dark window, behind scenery shrubs at d = 1.44..1.79.
  const railL = xPortal + pierOuter; // x = 10.06 (meets outer face of right jamb pier)
  const railR = xPortal + 6.22;      // x = 14.02 (spans across entire outer-right window bay)
  const dVeranda = 1.24;
  const dRail = 1.16;

  // Solid elevated side-veranda ledge + low perimeter curb beneath the rust-red handrail.
  box(PALETTE.rampB, railL, railR, bottom, portalDeck, 0.0, dVeranda, { noBack: true, front: PALETTE.plinthDark, side: PALETTE.plinthDark });
  box(PALETTE.curbCap, railL, railR, portalDeck, portalDeck + 0.10, dVeranda - 0.14, dVeranda, { noBack: false, side: PALETTE.curbBody });

  // Horizontal rust-red tubular/flat metal rails + stout square posts & clean end returns.
  const railTop = portalDeck + 0.92;
  const railMid = portalDeck + 0.54;
  const railLow = portalDeck + 0.22;
  const railOpts = { top: PALETTE.rustRedLight, bottom: PALETTE.rustRedDark, side: PALETTE.rustRedDark };

  // Main front horizontal rust-red bars.
  box(PALETTE.rustRed, railL - 0.02, railR, railTop - 0.032, railTop + 0.028, dRail - 0.028, dRail + 0.028, railOpts);
  box(PALETTE.rustRed, railL - 0.02, railR, railMid - 0.020, railMid + 0.020, dRail - 0.020, dRail + 0.020, railOpts);
  box(PALETTE.rustRed, railL - 0.02, railR, railLow - 0.018, railLow + 0.018, dRail - 0.018, dRail + 0.018, railOpts);
  // Short left anchor return into right freestanding pier & right end return into facade wall.
  box(PALETTE.rustRed, railL - 0.02, railL + 0.04, railTop - 0.030, railTop + 0.026, dRail, dPierBack + 0.04, railOpts);
  box(PALETTE.rustRed, railR - 0.052, railR, railTop - 0.032, railTop + 0.028, 0.0, dRail + 0.028, railOpts);
  box(PALETTE.rustRed, railR - 0.040, railR, railMid - 0.020, railMid + 0.020, 0.0, dRail + 0.020, railOpts);
  box(PALETTE.rustRed, railR - 0.036, railR, railLow - 0.018, railLow + 0.018, 0.0, dRail + 0.018, railOpts);

  // Vertical square rust-red steel handrail posts anchored into the veranda curb.
  const postCount = 5;
  for (let i = 0; i < postCount; i++) {
    const px = railL + 0.06 + (i / (postCount - 1)) * (railR - railL - 0.10);
    box(PALETTE.rustRed, px - 0.024, px + 0.024, portalDeck + 0.08, railTop + 0.024, dRail - 0.024, dRail + 0.024, railOpts);
  }
  // Slender intermediate vertical pickets between mid & lower/top bars for authentic campus rail detail.
  for (let px = railL + 0.34; px < railR - 0.16; px += 0.32) {
    box(PALETTE.rustRedDark, px - 0.011, px + 0.011, railLow, railTop - 0.02, dRail - 0.012, dRail + 0.012, { top: PALETTE.rustRed });
  }

  // --- 8. Straight Wide Approach Ramp Between Low Weathered Concrete Curbs ---
  // Preserves EXACT walk-sites.js ramp geometry (pathHalf=1.35, dStart=8.18, dEnd=1.65)
  // and exact curb collider plan footprint (curbW=0.24, dCurbStart=7.78, dCurbEnd=1.88).
  const pathHalf = 1.35;
  const pathL = xPortal - pathHalf;
  const pathR = xPortal + pathHalf;
  const dStart = 8.18;
  const dEnd = 1.65;
  const yStart = grade(xPortal, dStart) + 0.026;
  const yEnd = portalDeck;
  const rampSegs = 8;

  for (let i = 0; i < rampSegs; i++) {
    const t0 = i / rampSegs;
    const t1 = (i + 1) / rampSegs;
    const da = dStart + (dEnd - dStart) * t0;
    const db = dStart + (dEnd - dStart) * t1;
    const ya = yStart + (yEnd - yStart) * t0;
    const yb = yStart + (yEnd - yStart) * t1;

    const tint = i % 2 === 0 ? PALETTE.rampA : PALETTE.rampB;
    block.face(tint, at(pathL, ya, da), at(pathR, ya, da), at(pathR, yb, db), at(pathL, yb, db));

    if (i < rampSegs - 1) {
      const dj = db + 0.035;
      const yj = yb - ((yEnd - yStart) / rampSegs) * (0.035 / ((dStart - dEnd) / rampSegs));
      block.face(PALETTE.rampJoint, at(pathL, yj + 0.004, dj), at(pathR, yj + 0.004, dj), at(pathR, yb + 0.004, db), at(pathL, yb + 0.004, db));
    }

    const gaL = grade(pathL, da) - 0.30, gbL = grade(pathL, db) - 0.30;
    const gaR = grade(pathR, da) - 0.30, gbR = grade(pathR, db) - 0.30;
    block.face(PALETTE.plinthDark, at(pathL, gaL, da), at(pathL, ya, da), at(pathL, yb, db), at(pathL, gbL, db));
    block.face(PALETTE.plinthDark, at(pathR, gbR, db), at(pathR, yb, db), at(pathR, ya, da), at(pathR, gaR, da));
  }
  block.face(PALETTE.rampJoint, at(pathL, yStart - 0.14, dStart), at(pathR, yStart - 0.14, dStart), at(pathR, yStart, dStart), at(pathL, yStart, dStart));

  // Low weathered concrete curbs flanking both edges of the straight wide approach
  // (exact collider alignment: |s| in [1.35, 1.59], d in [1.88, 7.78]).
  const curbW = 0.24;
  const curbH = 0.28; // Low weathered concrete curbs (~0.325 m total above ramp with cap).
  const dCurbStart = 7.78;
  const dCurbEnd = 1.88;
  const curbYAt = (d) => yStart + ((dStart - d) / (dStart - dEnd)) * (yEnd - yStart);

  for (const side of [-1, 1]) {
    const cl = side < 0 ? pathL - curbW : pathR;
    const cr = side < 0 ? pathL : pathR + curbW;
    const y0 = curbYAt(dCurbStart);
    const y1 = curbYAt(dCurbEnd);
    const g0 = Math.min(grade(cl, dCurbStart), grade(cr, dCurbStart)) - 0.28;
    const g1 = Math.min(grade(cl, dCurbEnd), grade(cr, dCurbEnd)) - 0.28;

    // Lower weathered/moss-stained concrete curb base band.
    profileX(
      PALETTE.curbMoss,
      cl,
      cr,
      [
        [g1, dCurbEnd],
        [g0, dCurbStart],
        [y0 + 0.08, dCurbStart],
        [y1 + 0.08, dCurbEnd],
      ],
      PALETTE.curbMoss
    );
    // Main low weathered concrete curb wall.
    profileX(
      PALETTE.curbBody,
      cl,
      cr,
      [
        [y1 + 0.08, dCurbEnd],
        [y0 + 0.08, dCurbStart],
        [y0 + curbH, dCurbStart],
        [y1 + curbH, dCurbEnd],
      ],
      PALETTE.curbBody
    );
    // Slightly overhanging weathered concrete coping cap following the ramp grade.
    profileX(
      PALETTE.curbCap,
      cl - 0.02,
      cr + 0.02,
      [
        [y1 + curbH - 0.01, dCurbEnd - 0.02],
        [y0 + curbH - 0.01, dCurbStart + 0.02],
        [y0 + curbH + 0.045, dCurbStart + 0.02],
        [y1 + curbH + 0.045, dCurbEnd - 0.02],
      ],
      PALETTE.curbCap
    );
    // Sloped concrete nose return tapering cleanly down toward the street walkway.
    const yNose = curbYAt(dCurbStart + 0.26);
    profileX(
      PALETTE.curbBody,
      cl,
      cr,
      [
        [g0, dCurbStart],
        [g0, dCurbStart + 0.26],
        [yNose + 0.10, dCurbStart + 0.26],
        [y0 + curbH, dCurbStart],
      ],
      PALETTE.curbCap
    );
  }
}

// Projecting weathered rectangular concrete stair mass rising above the entrance portal
// directly in front of the silver metal roof.
function stairMass(frame, xPortal, mid, eave) {
  const { box, quad, profileX } = frame;
  const sl = xPortal - 2.75;
  const sr = xPortal + 2.75;
  const yStart = mid + 0.28; // Flush with canopy top yBeamTop = base + 3.96.
  const stairTop = eave + 0.72;
  const dFront = 0.56;
  const dBack = -3.90;

  box(PALETTE.stairBase, sl, sr, yStart, stairTop - 0.22, dBack, dFront, {
    top: PALETTE.stairStreak,
    side: PALETTE.wallWeathered,
  });

  quad(PALETTE.stairStreak, sl + 0.02, sr - 0.02, eave - 0.52, stairTop - 0.22, dFront + 0.01);
  quad(PALETTE.stairDrip, sl + 0.02, sr - 0.02, stairTop - 0.38, stairTop - 0.22, dFront + 0.016);
  for (const px of [sl, sr - 0.36]) {
    box(PALETTE.stairStreak, px - 0.04, px + 0.40, yStart, stairTop - 0.22, dFront - 0.02, dFront + 0.10, { noBack: true });
  }

  box(PALETTE.stairDrip, sl - 0.10, sr + 0.10, stairTop - 0.22, stairTop, dBack - 0.08, dFront + 0.14, {
    top: PALETTE.stairStreak,
    bottom: PALETTE.concDark,
  });
  box(PALETTE.concDark, sl + 0.14, sr - 0.14, stairTop - 0.11, stairTop + 0.01, dBack + 0.14, dFront - 0.14, { noBottom: true });

  const wl = xPortal - 1.38;
  const wr = xPortal + 1.38;
  const wBot = mid + 0.80;
  const wTop = eave + 0.08;
  quad(PALETTE.windowBack, wl, wr, wBot, wTop, dFront + 0.015);

  profileX(
    PALETTE.apronPale,
    wl - 0.12,
    wr + 0.12,
    [
      [wBot - 0.36, dFront],
      [wBot - 0.04, dFront + 0.28],
      [wBot, dFront + 0.28],
      [wBot, dFront],
    ],
    PALETTE.apronSide
  );

  const slats = 12;
  const sp = (wTop - wBot - 0.08) / slats;
  for (let i = 0; i < slats; i++) {
    const sy = wBot + 0.05 + i * sp;
    box(i % 2 ? PALETTE.louvreDark : PALETTE.louvreLight, wl + 0.02, wr - 0.02, sy, sy + sp * 0.42, dFront + 0.018, dFront + 0.055, { noBack: true });
  }
  for (let i = 1; i < 11; i++) {
    const bx = wl + ((wr - wl) * i) / 11;
    box(PALETTE.barIron, bx - 0.012, bx + 0.012, wBot, wTop, dFront + 0.072, dFront + 0.098, { noBack: true });
  }
  for (const ty of [wBot + (wTop - wBot) * 0.35, wBot + (wTop - wBot) * 0.70, wTop]) {
    box(PALETTE.stairStreak, wl - 0.14, wr + 0.14, ty - 0.06, ty + 0.08, dFront, dFront + 0.32, { noBack: true });
  }
}

// Hipped ribbed silver metal roof unit aligned to Edge 11's local frame (x, d).
function silverHipRoof(frame, x0, x1, d0, d1, eaveY, rise, ridgeAlongX) {
  const { block, at } = frame;
  const l = Math.min(x0, x1), r = Math.max(x0, x1);
  const back = Math.min(d0, d1), front = Math.max(d0, d1);
  const spanX = r - l, spanD = front - back;
  const ridgeY = eaveY + rise;

  const A = at(l, eaveY, front);
  const B = at(r, eaveY, front);
  const C = at(r, eaveY, back);
  const D = at(l, eaveY, back);

  let P, Q;
  if (ridgeAlongX) {
    const inset = Math.min(spanX * 0.34, spanD * 0.44);
    const md = (back + front) / 2;
    P = at(l + inset, ridgeY, md);
    Q = at(r - inset, ridgeY, md);
  } else {
    const inset = Math.min(spanD * 0.34, spanX * 0.44);
    const mx = (l + r) / 2;
    P = at(mx, ridgeY, front - inset);
    Q = at(mx, ridgeY, back + inset);
  }

  function ribbedSlope(e0, e1, r1, r0, isTriangle = false) {
    const len = Math.hypot(e1[0] - e0[0], e1[2] - e0[2]);
    const strips = Math.max(3, Math.round(len / 1.15));
    const lerp3 = (u, v, t) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];

    for (let i = 0; i < strips; i++) {
      const t0 = i / strips, t1 = (i + 1) / strips;
      const a0 = lerp3(e0, e1, t0), a1 = lerp3(e0, e1, t1);
      const tint = i % 2 === 0 ? PALETTE.silverA : PALETTE.silverB;
      if (isTriangle) {
        block.face(tint, a0, a1, r0);
      } else {
        const b0 = lerp3(r0, r1, t0), b1 = lerp3(r0, r1, t1);
        block.face(tint, a0, a1, b1, b0);
      }
      if (i > 0) {
        const ts = Math.min(1, t0 + 0.055 / (len || 1));
        const s0 = lerp3(e0, e1, t0), s1 = lerp3(e0, e1, ts);
        const lift = (p) => [p[0], p[1] + 0.028, p[2]];
        if (isTriangle) {
          block.face(PALETTE.silverSeam, lift(s0), lift(s1), lift(r0));
        } else {
          const u0 = lerp3(r0, r1, t0), u1 = lerp3(r0, r1, ts);
          block.face(PALETTE.silverSeam, lift(s0), lift(s1), lift(u1), lift(u0));
        }
      }
    }
  }

  if (ridgeAlongX) {
    ribbedSlope(A, B, Q, P, false);
    ribbedSlope(C, D, P, Q, false);
    ribbedSlope(D, A, P, P, true);
    ribbedSlope(B, C, Q, Q, true);
  } else {
    ribbedSlope(B, C, Q, P, false);
    ribbedSlope(D, A, P, Q, false);
    ribbedSlope(A, B, P, P, true);
    ribbedSlope(C, D, Q, Q, true);
  }

  const dir = [Q[0] - P[0], Q[2] - P[2]];
  const dLen = Math.hypot(dir[0], dir[1]) || 1;
  const px = (-dir[1] / dLen) * 0.17;
  const pz = (dir[0] / dLen) * 0.17;
  const capH = 0.08;
  const rP0 = [P[0] - px, ridgeY + capH, P[2] - pz];
  const rP1 = [P[0] + px, ridgeY + capH, P[2] + pz];
  const rQ0 = [Q[0] - px, ridgeY + capH, Q[2] - pz];
  const rQ1 = [Q[0] + px, ridgeY + capH, Q[2] + pz];
  block.face(PALETTE.silverRidge, rP0, rP1, rQ1, rQ0);

  const rP0b = [P[0] - px * 1.15, ridgeY - 0.05, P[2] - pz * 1.15];
  const rP1b = [P[0] + px * 1.15, ridgeY - 0.05, P[2] + pz * 1.15];
  const rQ0b = [Q[0] - px * 1.15, ridgeY - 0.05, Q[2] - pz * 1.15];
  const rQ1b = [Q[0] + px * 1.15, ridgeY - 0.05, Q[2] + pz * 1.15];
  block.face(PALETTE.silverSeam, rP0b, rP0, rQ0, rQ0b);
  block.face(PALETTE.silverSeam, rQ1b, rQ1, rP1, rP1b);
}

// Multi-wing ribbed silver roof custom-fitted to the 14-corner surveyed footprint.
function buildSilverRoof(block, ring, frontFrame, eave) {
  const normals = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
  });
  const overhang = 0.62;
  const eaveRing = ring.map((p, i) => {
    const n = normals[i];
    const prev = normals[(i + ring.length - 1) % ring.length];
    const denom = Math.max(0.55, 1 + n.dot(prev));
    return p.clone().addScaledVector(n.clone().add(prev), overhang / denom);
  });

  const fasciaTop = eave + 0.26;

  const tris = THREE.ShapeUtils.triangulateShape(eaveRing, []);
  for (const tri of tris) {
    block.face(PALETTE.eaveSoffit, ...tri.map((idx) => [eaveRing[idx].x, eave, eaveRing[idx].y]));
    block.face(PALETTE.silverUnder, ...tri.slice().reverse().map((idx) => [eaveRing[idx].x, fasciaTop - 0.02, eaveRing[idx].y]));
  }

  for (let i = 0; i < eaveRing.length; i++) {
    const a = eaveRing[i];
    const b = eaveRing[(i + 1) % eaveRing.length];
    block.face(PALETTE.fasciaMetal, [b.x, eave, b.y], [a.x, eave, a.y], [a.x, fasciaTop, a.y], [b.x, fasciaTop, b.y]);
  }

  silverHipRoof(frontFrame, -0.62, 32.49, -14.8, 0.62, fasciaTop, 4.65, true);
  silverHipRoof(frontFrame, -5.30, 32.25, -51.51, -35.8, fasciaTop, 4.65, true);
  silverHipRoof(frontFrame, -6.36, 6.40, -42.08, -7.73, fasciaTop, 3.65, false);
  silverHipRoof(frontFrame, 24.0, 36.57, -27.12, -4.68, fasciaTop, 3.85, false);
  silverHipRoof(frontFrame, 22.8, 32.34, -36.2, -14.4, fasciaTop, 3.30, false);

  const monL = 6.1, monR = 23.2, monBack = -36.0, monFront = -14.6;
  const monTop = fasciaTop + 1.45;
  frontFrame.box(PALETTE.wallWeathered, monL, monR, fasciaTop - 0.02, monTop, monBack, monFront, { noBottom: true, noTop: true });
  frontFrame.quad(PALETTE.louvreDark, monL + 1.2, monR - 1.2, fasciaTop + 0.45, monTop - 0.25, monFront + 0.015);
  frontFrame.box(PALETTE.louvreDark, monL + 1.2, monR - 1.2, fasciaTop + 0.45, monTop - 0.25, monBack - 0.015, monBack, { noFront: true });
  silverHipRoof(frontFrame, monL - 0.45, monR + 0.45, monBack - 0.45, monFront + 0.45, monTop, 1.65, true);
}

// Inferred two-storey wall bays on the non-front surveyed elevations (Edges 0–10, 12, 13).
function sideElevation(frame, edgeIndex, base, mid, eave, bottom) {
  const { width: w, quad, box, grade } = frame;

  quad(PALETTE.plinth, 0, w, bottom, base, 0);
  quad(PALETTE.wallPale, 0, w, base, eave, 0);
  box(PALETTE.wallWeathered, 0, w, base - 0.08, base + 0.14, 0, 0.045, { noBack: true });
  box(PALETTE.wallWeathered, 0, w, mid - 0.18, mid + 0.12, 0, 0.09, { noBack: true });
  quad(PALETTE.wallWarm, 0, w, eave - 0.34, eave, 0.012);

  if (w < 3.6) return;

  const detailed = edgeIndex === 0 || edgeIndex === 10 || edgeIndex === 12 || edgeIndex === 13;
  const bays = Math.max(1, Math.round(w / 4.2));
  const pitch = w / bays;
  const winW = Math.min(2.35, pitch * 0.58);

  for (let i = 0; i <= bays; i++) {
    const px = i * pitch;
    const pl = Math.max(0, px - 0.14);
    const pr = Math.min(w, px + 0.14);
    box(PALETTE.wallWarm, pl, pr, base, eave - 0.22, 0, 0.09, { noBack: true });
  }

  for (let i = 0; i < bays; i++) {
    const cx = (i + 0.5) * pitch;
    const rearDoor = edgeIndex === 5 && i === Math.floor(bays / 2);
    if (rearDoor) {
      const localY = Math.min(base, grade(cx, 0.6) + 0.18);
      const dTop = base + 2.38;
      box(PALETTE.woodFrame, cx - 0.96, cx + 0.96, localY, dTop, 0, 0.06, { noBack: true });
      box(PALETTE.woodDark, cx - 0.86, cx + 0.86, localY + 0.02, dTop - 0.08, 0.05, 0.085, { noBack: true });
      box(PALETTE.woodDeep, cx - 0.02, cx + 0.02, localY + 0.02, dTop - 0.08, 0.08, 0.10, { noBack: true });
      box(PALETTE.concBase, cx - 1.55, cx + 1.55, dTop + 0.08, dTop + 0.34, 0, 1.45, { bottom: PALETTE.concSoffit });
      const steps = 4;
      const gOut = grade(cx, 1.5);
      for (let s = 0; s < steps; s++) {
        const sy = localY - ((localY - gOut) * (s + 1)) / (steps + 1);
        box(PALETTE.rampB, cx - 1.15, cx + 1.15, gOut - 0.4, sy, 0.32 * s, 0.32 * (s + 1));
      }
    } else {
      if (base + 0.85 > grade(cx, 0.2)) {
        windowBay(frame, cx, base, winW, detailed, true);
      }
    }
    windowBay(frame, cx, mid, winW, detailed, true);
  }
}

export function agronomy(spec) {
  if (!spec || spec.building?.id !== TARGET_ID) return false;

  const { block, ring, bottom, ground } = spec;

  // Edge 11 (v11 -> v12, 31.87 m) is the primary SSE street frontage directly facing
  // University Avenue (r-191787040) and the mapped pedestrian walkway (sm-778-0 / sm-785-0).
  const frontIndex = 11;
  const front = makeFrame(block, ring[frontIndex], ring[(frontIndex + 1) % ring.length], ground);

  // Portal centered at x = 7.8 m from v12 (exact alignment with walk-sites.js agronomyPath).
  const xPortal = 7.8;

  // Anchor building datum to walk-sites.js agronomyBase(ground).
  const base = agronomyBase(ground);
  const mid = base + 3.68;   // Ground storey (estimated)
  const eave = base + 7.18;  // Second storey eaves (estimated from levels=2, height=8)

  // --- 1. Main Street Elevation (Edge 11) ---
  const w = front.width;
  const vestL = xPortal - 2.02;
  const vestR = xPortal + 2.02;

  // Ground storey left of portal (backs the rounded pebbled river-stone wall watertightly).
  front.quad(PALETTE.plinth, 0, vestL, bottom, base, 0);
  front.quad(PALETTE.wallPale, 0, vestL, base, mid, 0);

  // Ground storey right of portal (flanking bays from x = 9.82 to v11 at x = 31.87).
  front.quad(PALETTE.plinth, vestR, w, bottom, base, 0);
  front.quad(PALETTE.wallPale, vestR, w, base, mid, 0);
  front.box(PALETTE.wallWeathered, vestR, w, base - 0.08, base + 0.14, 0, 0.045, { noBack: true });

  // Second storey full span (v12 to v11) with top fascia frieze.
  front.quad(PALETTE.wallPale, 0, w, mid, eave, 0);
  front.quad(PALETTE.wallWarm, 0, w, eave - 0.34, eave, 0.012);

  // Left flanking second-storey window bay directly above the rounded river-stone wall.
  front.box(PALETTE.wallWarm, 0, 0.26, mid, eave - 0.20, 0, 0.10, { noBack: true });
  windowBay(front, 2.55, mid, 2.40, true, true);

  // Right flanking 6-bay classroom/lab grid so Bay 0 (center x=12.01, s=+4.21) frames the
  // outer-right horizontal-barred dark window with pale sloped casing right beside the portal.
  const rightStart = 10.25;
  const rightEnd = w - 0.45;
  const rightBays = 6;
  const rightPitch = (rightEnd - rightStart) / rightBays;
  for (let i = 0; i <= rightBays; i++) {
    const px = rightStart + i * rightPitch;
    front.box(PALETTE.wallWarm, px - 0.13, Math.min(w, px + 0.13), base, eave - 0.20, 0, 0.09, { noBack: true });
  }
  for (let i = 0; i < rightBays; i++) {
    const bx = rightStart + (i + 0.5) * rightPitch;
    windowBay(front, bx, base, 2.24, true, true);
    windowBay(front, bx, mid, 2.24, true, true);
  }

  // Hero street-side components matching the photographed DASS portal.
  roundedRiverStoneWall(front, base, bottom);
  entrancePortal(front, xPortal, base, bottom);
  stairMass(front, xPortal, mid, eave);

  // Lush tropical broad-leaf foliage clusters along the rounded river-stone wall base,
  // flanking both low weathered concrete curbs (clear of |s| <= 1.35 ramp), and beneath
  // the outer-right rust-red handrail & horizontal-barred window.
  const plantSpots = [
    // River-stone wall left border (further left)
    [0.85, 1.75, 1.08, 1],
    [2.05, 1.85, 1.20, 2],
    [3.35, 1.68, 1.10, 3],
    [4.45, 1.48, 0.96, 4],
    [5.05, 2.25, 1.05, 12],
    // Left low concrete curb lush planting border (s < -1.9)
    [5.55, 3.30, 1.12, 5],
    [5.62, 4.70, 1.02, 6],
    [5.68, 6.10, 0.92, 7],
    [4.65, 5.20, 1.05, 13],
    // Right low concrete curb lush planting border (s > +1.9)
    [10.05, 3.25, 1.10, 8],
    [9.96, 4.68, 1.00, 9],
    [9.90, 6.08, 0.90, 10],
    // Outer-right planting bed in front of rust-red handrail & barred window
    [11.35, 1.88, 0.98, 11],
    [12.70, 2.02, 1.04, 14],
    [13.95, 1.95, 0.94, 15],
  ];
  for (const [px, pd, scale, seed] of plantSpots) {
    tropicalCluster(front, px, pd, scale, seed);
  }

  // --- 2. Remaining 13 Surveyed Elevations (Inferred from Mapped Shape & Levels) ---
  for (let i = 0; i < ring.length; i++) {
    if (i === frontIndex) continue;
    const side = makeFrame(block, ring[i], ring[(i + 1) % ring.length], ground);
    sideElevation(side, i, base, mid, eave, bottom);
  }

  // --- 3. Multi-Wing Ribbed Silver Metal Roof Behind Stair Mass ---
  buildSilverRoof(block, ring, front, eave);

  return true;
}
