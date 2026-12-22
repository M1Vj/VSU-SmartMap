// Department of Horticulture (b-191786989) dedicated architectural model.
// Built directly on the 14-vertex survey footprint without generic facade/roof
// templates, emitting into the shared campus Block via modelKit primitives.
//
// Observed SmartMap photo features (front entrance):
// - Single-level deep shadow entrance beneath a thick flat weathered pale
//   concrete beam with vertical rain streaks.
// - Finely coursed grey exposed stone sidewalls flanking the shadow recess.
// - 4 low concrete entrance steps with a slim ramp and red handrail to the right.
// - Recessed pale-framed glass double doors, flanking sidelight panels, and a
//   botanical green transom plaque with gold lettering ("DEPARTMENT OF HORTICULTURE").
// - Flanking institutional barred windows.
// - Two symmetrical large shaggy green cycads with ringed trunks and dense
//   arching fronds framing the entry, with ornamental ginger and ferns beneath.
//
// Inferred unphotographed areas & documented site assumptions:
// 1. Front entrance orientation: centered on survey Edge 0 (v0->v1, 16.33 m,
//    SW-facing), the closest road-facing edge (4.65 m clear of avenue r-735397705
//    curb, 8.15 m to centerline) and approached by mapped walkway sm-744-29.
// 2. Path preservation: sm-744-29 arrives at Edge 0 near x=-5.68 m (width 1.55 m,
//    spanning x in [-6.46, -4.90]). The left cycad bed stops at x=-4.38 m and all
//    outer cycad/ginger/fern tips remain strictly clear of x=-4.90 m; a flush
//    forecourt apron connects sm-744-29 to the steps and ramp while staying
//    >=1.35 m clear of the avenue curb. On Edge 5 (NW), mapped walkway sm-746-0
//    is met by an inferred secondary service stair/door aligned at x=+2.05 m,
//    stopping well clear of service road r-360103290.
// 3. Grade integration: terrain rises ~2.08 m SW->NE across the footprint
//    (11.21 m at v1 to 13.29 m at v8). To keep the photographed 4 low steps
//    (0.56 m rise) at Edge 0 without burying uphill rear rooms, the single-level
//    building steps cleanly along the interior wing seam (pSplit->v13) from the
//    front SE pavilion (frontFloor ≈ 11.81 m, eave ≈ 15.61 m) up to the uphill
//    central/NW/rear block (upperFloor ≈ 13.45 m, eave ≈ 17.15 m), joined by a
//    louvered clerestory step wall.
// 4. Unphotographed elevations & roofs: continuous pale concrete walls over
//    grey exposed stone plinths following terrain, rhythmic barred windows,
//    recessed shade ledge along courtyard Edge 2, tight 0.26 m eave overhang on
//    Edge 11 next to Plant & Science (b-1055662294, ~1.6 m gap), and low-pitched
//    standing-seam green metal roofs set behind the flat concrete perimeter beams
//    (hidden behind the front entrance beam from street view).
import * as THREE from 'three';
import { modelKit } from './model-kit.js';

const TARGET_ID = 'b-191786989';

// Palette (all non-glass greens keep linear b <= r * 1.4 so Block.face reserves
// its sky-reflection gradient strictly for glazed door, sidelight and window panes).
const C = {
  wall: 0xe7e1d3,
  wallShade: 0xd5cfc1,
  beam: 0xded9cb,
  beamSide: 0xc9c3b5,
  beamCap: 0xeae5d9,
  drip: 0x8e897d,
  soffitOuter: 0x8c887e,
  soffitMid: 0x67645c,
  soffitDeep: 0x45433d,
  floorOuter: 0xbcb7aa,
  floorMid: 0x88847a,
  floorDeep: 0x5c5952,
  mortar: 0x505350,
  plinth: 0x777974,
  stepTop: 0xcfc9bb,
  stepRiser: 0x9b968a,
  stepNose: 0xdcd6c8,
  rampDeck: 0xc5bfb3,
  rampCurb: 0xa49f93,
  redRail: 0xbc2a23,
  redPost: 0x8e1e19,
  redHi: 0xd43b33,
  frame: 0xede9dd,
  frameShade: 0xd3cec0,
  glassDoor: 0x264e5c,
  glassSide: 0x2d5765,
  glassWin: 0x2c5666,
  louver: 0x58767e,
  grille: 0x353e3a,
  plaque: 0x254f29,
  plaqueEdge: 0x1c3a1f,
  gold: 0xedc655,
  goldTrim: 0xd6b048,
  roofA: 0x2e5332,
  roofB: 0x375f3b,
  roofSeam: 0x264429,
  roofRidge: 0x3f6943,
  deck: 0xb4afa2,
  walk: 0xc4beb0,
  soil: 0x4d3f30,
};

const STONE = [0x767976, 0x888b86, 0x696d6a, 0x959791, 0x707470, 0x81837d, 0x9c9e97, 0x636764];
const STONE_DARK = 0x565956;
const STREAK = [0x9f9a8d, 0x8d887b, 0xb1aca0, 0x7f7b70, 0xa8a396];
const CYCAD = [0x295226, 0x36672c, 0x487c33, 0x5b8f39, 0x6ea142];
const BARK = [0x685945, 0x574a39, 0x786851, 0x4e4233, 0x605240];
const SCAR = [0x3d3428, 0x473d2f, 0x362e23];
const GINGER_LEAF = [0x2f5f2b, 0x3e7432, 0x548b39, 0x659b40];
const GINGER_FLOWER = [0xc43228, 0xdc4a34, 0xef6e42, 0xf59254];
const FERN = [0x33652b, 0x478033, 0x5f963c, 0x75a944];

// Deterministic PRNG (LCG) for repeatable stones, streaks and botanical variation.
function makeRng(seed) {
  let s = (seed | 0) ^ 0x5f3759df;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return (s >>> 0) / 4294967296;
  };
}

// Single-stroke uppercase vector font on a 3x5 grid (0..e hex cells).
const FONT = {
  A: 'c028e 68', C: '20ce', D: 'c015bdc', E: '20ce 68', F: '20c 68',
  H: '0c 2e 68', I: '02 1d ce', L: '0ce', M: 'c042e', N: 'c0e2',
  O: '02ec0', P: 'c0286', R: 'c0286e', T: '02 1d', U: '0ce2',
};

function plaqueText(kit, text, cx, cy, z, unit, thick, color) {
  const step = 3.45;
  const pt = (ch, i) => {
    const idx = parseInt(ch, 16);
    return [
      cx + (step * (i - (text.length - 1) / 2) + (idx % 3) - 1) * unit,
      cy + (2 - Math.floor(idx / 3)) * unit,
      z,
    ];
  };
  for (let i = 0; i < text.length; i++) {
    const def = FONT[text[i]];
    if (!def) continue;
    for (const stroke of def.split(' ')) {
      for (let j = 1; j < stroke.length; j++) {
        kit.beam(color, pt(stroke[j - 1], i), pt(stroke[j], i), thick);
      }
    }
  }
}

// Build a right-handed street-facing frame on CCW edge a->b:
// x runs left->right (b->a), y runs up from base, +z faces outward toward street.
function edgeFrame(block, a, b, base, ground) {
  const width = a.distanceTo(b);
  const mid = a.clone().lerp(b, 0.5);
  const v = a.clone().sub(b).normalize();
  const toXZ = (x, z) => [mid.x + v.x * x - v.y * z, mid.y + v.y * x + v.x * z];
  const point = (x, y, z) => {
    const [wx, wz] = toXZ(x, z);
    return [wx, base + y, wz];
  };
  const kit = modelKit(block, point);
  const grade = (x, z = 0) => ground(...toXZ(x, z));
  const B = (col, x0, x1, y0, y1, z0, z1) =>
    kit.box(col, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
  // Single-sided outward (+z) quad in edge-local coordinates.
  const panel = (col, l, r, lo, hi, z = 0) =>
    block.face(col, point(l, lo, z), point(r, lo, z), point(r, hi, z), point(l, hi, z));
  // Single-sided horizontal quad in edge-local coordinates (up=true faces +Y, false faces -Y).
  const flat = (col, l, r, zBack, zFront, y, up = true) => {
    const pts = [point(l, y, zFront), point(r, y, zFront), point(r, y, zBack), point(l, y, zBack)];
    block.face(col, ...(up ? pts : pts.reverse()));
  };
  return { block, width, half: width / 2, mid, v, toXZ, point, grade, kit, B, panel, flat };
}

// Local modelKit anchored at (ox, baseY, oz) in an existing edge frame, rotated by yaw.
function subKit(block, frame, ox, baseY, oz, yaw = 0) {
  const co = Math.cos(yaw), si = Math.sin(yaw);
  const point = (x, y, z) => {
    const lx = ox + x * co + z * si;
    const lz = oz - x * si + z * co;
    const [wx, wz] = frame.toXZ(lx, lz);
    return [wx, baseY + y, wz];
  };
  const kit = modelKit(block, point);
  return { ...kit, point };
}

// Emit an exact vertical wall along CCW edge a->b, keeping exact survey (x, z) vertices.
function exactWall(block, a, b, y0, y1, color) {
  block.face(color, [a.x, y0, a.y], [a.x, y1, a.y], [b.x, y1, b.y], [b.x, y0, b.y]);
}

// Triangulated horizontal slab on a CCW Vector2 polygon.
function polySlab(block, poly, y, color, up = true) {
  for (const tri of THREE.ShapeUtils.triangulateShape(poly, [])) {
    const ordered = up ? tri.slice().reverse() : tri;
    block.face(color, ...ordered.map(i => [poly[i].x, y, poly[i].y]));
  }
}

// Finely coursed grey exposed stone masonry on a vertical plane using single-sided
// extruded relief stones (front + top/bottom/side reveals, omitting hidden back faces).
// facing: '+z' (front face at z), '+x' (left sidewall facing right), '-x' (right sidewall).
function coursedStone(frame, u0, u1, y0, y1, plane, facing, seed, courseH = 0.118, minLen = 0.25, fullBevel = true) {
  const rng = makeRng(seed);
  const { block, point } = frame;
  const rows = Math.max(1, Math.round((y1 - y0) / courseH));
  const dh = (y1 - y0) / rows;
  const gapY = 0.011, gapU = 0.010;

  // Recessed mortar backing plane (strictly single-sided in correct outward winding)
  if (facing === '+z') {
    frame.panel(C.mortar, u0, u1, y0, y1, plane);
  } else if (facing === '+x') {
    block.face(C.mortar, point(plane, y0, u1), point(plane, y0, u0), point(plane, y1, u0), point(plane, y1, u1));
  } else {
    block.face(C.mortar, point(plane, y0, u0), point(plane, y0, u1), point(plane, y1, u1), point(plane, y1, u0));
  }

  // Emit one relief stone without its buried rear face
  const stone = (tone, a, b, lo, hi, relief) => {
    if (facing === '+z') {
      const z0 = plane, z1 = plane + relief;
      block.face(tone, point(a, lo, z1), point(b, lo, z1), point(b, hi, z1), point(a, hi, z1));
      // Top highlight lip & bottom shadow lip catch directional sun across every course
      block.face(tone, point(a, hi, z1), point(b, hi, z1), point(b, hi, z0), point(a, hi, z0));
      block.face(STONE_DARK, point(a, lo, z0), point(b, lo, z0), point(b, lo, z1), point(a, lo, z1));
      if (fullBevel) {
        block.face(STONE_DARK, point(a, lo, z0), point(a, lo, z1), point(a, hi, z1), point(a, hi, z0));
        block.face(STONE_DARK, point(b, lo, z1), point(b, lo, z0), point(b, hi, z0), point(b, hi, z1));
      }
    } else if (facing === '+x') {
      const x0 = plane, x1 = plane + relief;
      block.face(tone, point(x1, lo, b), point(x1, lo, a), point(x1, hi, a), point(x1, hi, b));
      block.face(tone, point(x1, hi, b), point(x1, hi, a), point(x0, hi, a), point(x0, hi, b));
      block.face(STONE_DARK, point(x0, lo, b), point(x0, lo, a), point(x1, lo, a), point(x1, lo, b));
      if (fullBevel) {
        block.face(STONE_DARK, point(x0, lo, a), point(x0, hi, a), point(x1, hi, a), point(x1, lo, a));
        block.face(STONE_DARK, point(x1, lo, b), point(x1, hi, b), point(x0, hi, b), point(x0, lo, b));
      }
    } else {
      const x0 = plane, x1 = plane - relief;
      block.face(tone, point(x1, lo, a), point(x1, lo, b), point(x1, hi, b), point(x1, hi, a));
      block.face(tone, point(x1, hi, a), point(x1, hi, b), point(x0, hi, b), point(x0, hi, a));
      block.face(STONE_DARK, point(x0, lo, a), point(x0, lo, b), point(x1, lo, b), point(x1, lo, a));
      if (fullBevel) {
        block.face(STONE_DARK, point(x1, lo, a), point(x1, hi, a), point(x0, hi, a), point(x0, lo, a));
        block.face(STONE_DARK, point(x0, lo, b), point(x0, hi, b), point(x1, hi, b), point(x1, lo, b));
      }
    }
  };

  for (let r = 0; r < rows; r++) {
    const lo = y0 + r * dh + gapY * 0.5;
    const hi = y0 + (r + 1) * dh - gapY * 0.5;
    if (hi - lo < 0.02) continue;
    let cursor = u0;
    const firstLen = (r % 2 ? minLen * 0.7 : minLen * 1.25) + rng() * minLen * 0.7;
    let isFirst = true;
    while (cursor < u1 - 0.04) {
      const len = isFirst ? firstLen : minLen + rng() * minLen * 1.05;
      isFirst = false;
      const a = cursor + gapU * 0.5;
      const b = Math.min(u1, cursor + len) - gapU * 0.5;
      cursor += len;
      if (b - a < 0.04) continue;
      const relief = 0.011 + rng() * 0.014;
      const tone = STONE[Math.floor(rng() * STONE.length)];
      stone(tone, a, b, lo, hi, relief);
    }
  }
}

// Weathered vertical rain streaks cascading down from a concrete beam top drip lip.
function rainStreaks(frame, u0, u1, yBot, yTop, plane, facing, seed) {
  const rng = makeRng(seed);
  const { block, point } = frame;
  const span = u1 - u0;
  const h = yTop - yBot;
  const count = Math.max(4, Math.round(span * 2.5));
  for (let i = 0; i < count; i++) {
    const u = u0 + ((i + 0.15 + rng() * 0.7) / count) * span;
    const wTop = 0.045 + rng() * 0.105;
    const wBot = wTop * (0.28 + rng() * 0.42);
    const len = h * (0.28 + Math.pow(rng(), 0.70) * 0.68);
    const l0 = Math.max(u0 + 0.02, u - wTop / 2);
    const r0 = Math.min(u1 - 0.02, u + wTop / 2);
    const l1 = Math.max(u0 + 0.02, u - wBot / 2);
    const r1 = Math.min(u1 - 0.02, u + wBot / 2);
    if (r0 - l0 < 0.015) continue;
    const tone = STREAK[Math.floor(rng() * STREAK.length)];
    const yEnd = yTop - len;
    const eps = 0.008 + (i % 3) * 0.0015;
    if (facing === '+z') {
      const z = plane + eps;
      block.face(tone, point(l1, yEnd, z), point(r1, yEnd, z), point(r0, yTop, z), point(l0, yTop, z));
    } else if (facing === '+x') {
      const x = plane + eps;
      block.face(tone, point(x, yEnd, r1), point(x, yEnd, l1), point(x, yTop, l0), point(x, yTop, r0));
    } else {
      const x = plane - eps;
      block.face(tone, point(x, yEnd, l1), point(x, yEnd, r1), point(x, yTop, r0), point(x, yTop, l0));
    }
  }
}

// Institutional barred window: pale frame, concrete sill & hood, recessed glass
// with louver bands, and crisp 3D metal security bar grille proud of the glass.
function barredWindow(frame, cx, yLo, w, h, zBase = 0, bars = true, hood = true) {
  const { B, panel } = frame;
  const l = cx - w / 2, r = cx + w / 2, yHi = yLo + h;
  const ft = 0.068;
  // Projecting concrete sill and drip eyebrow hood
  B(C.beamCap, l - 0.10, r + 0.10, yLo - 0.095, yLo - 0.01, zBase - 0.02, zBase + 0.17);
  if (hood) {
    B(C.beam, l - 0.12, r + 0.12, yHi + 0.04, yHi + 0.145, zBase - 0.02, zBase + 0.23);
    panel(C.drip, l - 0.11, r + 0.11, yHi + 0.018, yHi + 0.042, zBase + 0.232);
  }
  // Pale outer surround frame
  B(C.frame, l - ft, l, yLo, yHi, zBase - 0.02, zBase + 0.072);
  B(C.frame, r, r + ft, yLo, yHi, zBase - 0.02, zBase + 0.072);
  B(C.frame, l - ft, r + ft, yHi, yHi + ft, zBase - 0.02, zBase + 0.072);
  B(C.frameShade, l - ft, r + ft, yLo - ft * 0.4, yLo, zBase - 0.02, zBase + 0.072);

  // Recessed glazed / jalousie panes (triggers Block sky gradient)
  const panes = Math.max(2, Math.round(w / 0.72));
  const pw = w / panes;
  for (let i = 0; i < panes; i++) {
    const pl = l + i * pw + 0.022, pr = l + (i + 1) * pw - 0.022;
    panel(C.glassWin, pl, pr, yLo + 0.02, yHi - 0.02, zBase + 0.018);
    // Single-sided louver blade ribs proud of the glass
    const slats = 6;
    for (let s = 1; s < slats; s++) {
      const sy = yLo + (h * s) / slats;
      panel(C.louver, pl, pr, sy - 0.011, sy + 0.011, zBase + 0.036);
    }
    if (i > 0) {
      const mx = l + i * pw;
      B(C.frame, mx - 0.025, mx + 0.025, yLo, yHi, zBase + 0.015, zBase + 0.068);
    }
  }
  // Upper transom mullion bar
  const ty = yHi - h * 0.24;
  B(C.frame, l, r, ty - 0.023, ty + 0.023, zBase + 0.02, zBase + 0.072);

  if (!bars) return;
  // Crisp metal security bar grille proud of the glass
  const barZ0 = zBase + 0.086, barZ1 = zBase + 0.108;
  const barCount = Math.max(4, Math.round(w / 0.175));
  for (let i = 1; i < barCount; i++) {
    const bx = l + (w * i) / barCount;
    B(C.grille, bx - 0.010, bx + 0.010, yLo + 0.01, yHi - 0.01, barZ0, barZ1);
  }
  for (const f of [0.06, 0.42, 0.74, 0.94]) {
    const by = yLo + h * f;
    B(C.grille, l + 0.01, r - 0.01, by - 0.011, by + 0.011, barZ0 - 0.004, barZ1 + 0.004);
  }
}

// Sculpt a large shaggy green cycad (Cycas revoluta / pitogo style):
// stout barrel-like ringed trunk with protruding diamond leaf-base scars,
// fibrous apex bud, and 28 dense arching pinnate fronds in 3 phyllotactic tiers.
function sculptCycad(block, kit, seed, scale = 1) {
  const rng = makeRng(seed);
  const { face, beam, point } = kit;
  const S = scale;
  const trunkH = 1.28 * S;
  const rings = 10;
  const segs = 10;
  const tau = Math.PI * 2;

  // Stacked ringed trunk collars (single-sided outward winding via block.face)
  const ringPts = (y, r, phase) => {
    const out = [];
    for (let i = 0; i < segs; i++) {
      const a = (tau * i) / segs + phase;
      const jitter = 0.94 + 0.11 * Math.sin(i * 3.7 + phase * 5);
      out.push([r * jitter * Math.cos(a), y, r * jitter * Math.sin(a)]);
    }
    return out;
  };
  const outFace = (col, ...pts) => block.face(col, ...pts.map(p => point(...p)));

  for (let k = 0; k < rings; k++) {
    const t0 = k / rings, t1 = (k + 1) / rings;
    const y0 = t0 * trunkH, yMid = (t0 + 0.58 / rings) * trunkH, y1 = t1 * trunkH;
    const rBase = (0.27 - 0.052 * Math.sin(Math.PI * t0) + 0.024 * t0 * t0) * S;
    const rRidge = rBase * (1.13 + 0.04 * (k % 2));
    const rGroove = rBase * 0.93;
    const ph = k * 0.31;
    const low = ringPts(y0, rBase, ph);
    const mid = ringPts(yMid, rRidge, ph + 0.12);
    const hi = ringPts(y1, rGroove, ph + 0.22);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const barkCol = BARK[(k * 3 + i) % BARK.length];
      const scarCol = SCAR[(k + i) % SCAR.length];
      // CCW outward around +Y trunk: low[j]->low[i]->mid[i]->mid[j]
      outFace(barkCol, low[j], low[i], mid[i], mid[j]);
      outFace(scarCol, mid[j], mid[i], hi[i], hi[j]);
      // Shaggy persistent petiole scales jutting from upper trunk rings
      if (k >= 5 && (i + k) % 2 === 0) {
        const a = (tau * (i + 0.5)) / segs + ph;
        const stubTip = [
          (rRidge + 0.072 * S) * Math.cos(a),
          yMid + 0.052 * S,
          (rRidge + 0.072 * S) * Math.sin(a),
        ];
        face(0x7c6a49, mid[i], mid[j], stubTip);
      }
    }
  }

  // Fibrous golden-brown woolly crown apex dome
  const crownY = trunkH;
  const apexRing = ringPts(crownY + 0.02 * S, 0.21 * S, 0.4);
  const apexTop = [0, crownY + 0.16 * S, 0];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    outFace(i % 2 ? 0x8e7648 : 0x7b653d, apexRing[j], apexRing[i], apexTop);
  }

  // Three dense phyllotactic tiers of arching shaggy pinnate fronds (28 total).
  // Max outer reach <= 1.38 m so symmetrical pair clears sm-744-29 completely.
  const tiers = [
    { count: 11, len: 1.12, rise: 0.36, droop: 0.56, yOff: -0.02, r0: 0.16, pairs: 11, colorBase: 0 },
    { count: 11, len: 1.04, rise: 0.68, droop: 0.42, yOff: 0.04, r0: 0.11, pairs: 10, colorBase: 1 },
    { count: 6, len: 0.80, rise: 0.84, droop: 0.20, yOff: 0.09, r0: 0.06, pairs: 8, colorBase: 2 },
  ];

  let idx = 0;
  for (const tier of tiers) {
    for (let f = 0; f < tier.count; f++) {
      idx++;
      const az = idx * 2.39996323 + (rng() - 0.5) * 0.22;
      const co = Math.cos(az), si = Math.sin(az);
      const L = tier.len * (0.90 + 0.16 * rng()) * S;
      const rise = tier.rise * (0.88 + 0.20 * rng()) * S;
      const droop = tier.droop * (0.86 + 0.24 * rng()) * S;
      const twist = (rng() - 0.5) * 0.11;
      const yStart = crownY + tier.yOff * S;

      const spine = (t, side = 0, dy = 0) => {
        const rad = tier.r0 * S + L * t;
        const y = yStart + rise * Math.sin(Math.PI * 0.72 * t) - droop * t * t + dy;
        const lat = side + twist * L * t * t;
        return [co * rad - si * lat, y, si * rad + co * lat];
      };

      // Tapered olive-green rachis spine (3 segments)
      for (let s = 0; s < 3; s++) {
        beam(s === 0 ? 0x567032 : 0x456e2d, spine(s / 3), spine((s + 1) / 3), (0.026 - s * 0.006) * S);
      }

      // Stiff paired V-angled pinnate leaflets along both sides of the rachis
      for (let p = 0; p < tier.pairs; p++) {
        const t = 0.12 + (0.84 * p) / (tier.pairs - 1);
        const bell = Math.pow(Math.sin(Math.PI * t), 0.65);
        const pinLen = (0.075 + 0.20 * bell) * (0.90 + 0.18 * rng()) * S;
        const pinW = (0.022 + 0.024 * bell) * S;
        const fwd = pinLen * 0.42;
        const lift = pinLen * (0.24 - 0.18 * t);
        for (const side of [-1, 1]) {
          const rootA = spine(Math.max(0.05, t - 0.032), side * 0.008 * S);
          const rootB = spine(Math.min(0.98, t + 0.032), side * 0.008 * S);
          const tip = spine(Math.min(1.02, t + fwd / L), side * pinLen, lift + (rng() - 0.5) * 0.024 * S);
          const col = CYCAD[(tier.colorBase + p + (side > 0 ? 1 : 0) + (idx % 2)) % CYCAD.length];
          face(col, rootA, rootB, tip);
          if (bell > 0.74 && p % 2 === 0) {
            const tip2 = spine(
              Math.min(1.02, t + (fwd * 0.78) / L),
              side * pinLen * 0.90,
              lift - pinW * 0.6,
            );
            face(CYCAD[(tier.colorBase + p + 2) % CYCAD.length], rootA, tip, tip2);
          }
        }
      }
      face(CYCAD[Math.min(4, tier.colorBase + 2)], spine(0.92, -0.024 * S), spine(0.92, 0.024 * S), spine(1.03, 0, -0.02 * S));
    }
  }
}

// Sculpt a tropical ornamental ginger clump (Alpinia purpurata style):
// arching leafy canes, V-folded glossy lance blades, and crimson/coral flower spikes.
function sculptGinger(kit, seed, scale = 1) {
  const rng = makeRng(seed);
  const { face, beam } = kit;
  const S = scale;
  const canes = 5;

  for (let c = 0; c < canes; c++) {
    const az = c * 1.28 + rng() * 0.42;
    const co = Math.cos(az), si = Math.sin(az);
    const h = (0.56 + 0.32 * rng()) * S;
    const lean = (0.14 + 0.16 * rng()) * S;
    const pt = (t, s = 0, dy = 0) => [
      co * (0.04 * S + lean * t * t) - si * s,
      h * t + dy,
      si * (0.04 * S + lean * t * t) + co * s,
    ];
    beam(0x4b7430, pt(0), pt(0.55), 0.021 * S);
    beam(0x558335, pt(0.55), pt(1), 0.014 * S);

    // Alternating folded tropical lance leaves along the cane
    const leaves = 5;
    for (let j = 0; j < leaves; j++) {
      const t = 0.25 + (0.68 * j) / (leaves - 1);
      const side = j % 2 ? 1 : -1;
      const la = az + side * (0.65 + 0.55 * rng());
      const lco = Math.cos(la), lsi = Math.sin(la);
      const len = (0.26 + 0.14 * Math.sin(Math.PI * t)) * S;
      const w = (0.052 + 0.024 * rng()) * S;
      const orig = pt(t);
      const lp = (u, v, dy) => [
        orig[0] + lco * u - lsi * v,
        orig[1] + dy,
        orig[2] + lsi * u + lco * v,
      ];
      const mid = lp(len * 0.52, 0, len * 0.22);
      const tip = lp(len, 0, -len * 0.08);
      const left = lp(len * 0.48, -w, len * 0.15);
      const right = lp(len * 0.48, w, len * 0.15);
      const dark = GINGER_LEAF[j % 2];
      const lit = GINGER_LEAF[2 + ((c + j) % 2)];
      face(dark, orig, left, mid);
      face(dark, mid, left, tip);
      face(lit, orig, mid, right);
      face(lit, mid, tip, right);
    }

    // Upright layered waxy crimson/coral ginger inflorescence on 3 of the canes
    if (c < 3) {
      const top = pt(1.0);
      const spikeH = (0.16 + 0.06 * rng()) * S;
      for (let b = 0; b < 4; b++) {
        const f0 = b / 4, f1 = (b + 1) / 4;
        const r0 = (0.042 - b * 0.008) * S;
        const r1 = (0.056 - b * 0.010) * S;
        const y0 = top[1] + f0 * spikeH, y1 = top[1] + f1 * spikeH;
        for (let k = 0; k < 5; k++) {
          const a0 = (Math.PI * 2 * k) / 5 + b * 0.5;
          const a1 = a0 + (Math.PI * 2) / 5;
          const aMid = (a0 + a1) / 2;
          const pA = [top[0] + r0 * Math.cos(a0), y0, top[2] + r0 * Math.sin(a0)];
          const pB = [top[0] + r0 * Math.cos(a1), y0, top[2] + r0 * Math.sin(a1)];
          const pTip = [top[0] + r1 * Math.cos(aMid), y1 + 0.02 * S, top[2] + r1 * Math.sin(aMid)];
          face(GINGER_FLOWER[(b + k) % GINGER_FLOWER.length], pA, pB, pTip);
        }
      }
    }
  }
}

// Sculpt a lush arching sword-fern rosette (Nephrolepis style) for under-planting.
function sculptFern(kit, seed, scale = 1) {
  const rng = makeRng(seed);
  const { face } = kit;
  const S = scale;
  const fronds = 8;

  for (let i = 0; i < fronds; i++) {
    const az = i * 2.39996323 + (rng() - 0.5) * 0.26;
    const co = Math.cos(az), si = Math.sin(az);
    const len = (0.38 + 0.18 * rng()) * S;
    const h = (0.23 + 0.15 * rng()) * S;
    const bend = (i % 2 ? 0.038 : -0.038) * S;
    const p = (t, w = 0, dy = 0) => {
      const d = len * t, lat = bend * t * t + w;
      return [
        co * d - si * lat,
        h * Math.sin(2.15 * t) - 0.055 * S * t * t * t + dy,
        si * d + co * lat,
      ];
    };
    face(0x4b7733, p(0), p(0.45, -0.008 * S), p(0.45, 0.008 * S));
    face(0x63913d, p(0.45, -0.007 * S), p(1), p(0.45, 0.007 * S));
    for (let j = 0; j < 6; j++) {
      const t = 0.18 + j * 0.13;
      const span = (0.042 + 0.070 * Math.sin(Math.PI * t)) * S;
      for (const side of [-1, 1]) {
        const col = FERN[(i + j + (side > 0 ? 1 : 0)) % FERN.length];
        face(
          col,
          p(t, side * 0.004 * S),
          p(t + 0.085, side * 0.006 * S, 0.004 * S),
          p(t + 0.11, side * span, -0.024 * S),
        );
      }
    }
  }
}

// Photographed front entrance on Edge 0 (v0->v1, 16.33 m facing avenue r-735397705).
function buildEntrance(block, ring, ground, frontFloor, frontTop, bottom) {
  const e0 = edgeFrame(block, ring[0], ring[1], frontFloor, ground);
  const { half, B, panel, flat, kit, grade } = e0;

  const openL = -2.20, openR = 2.20;
  const wallL = -2.84, wallR = 2.84;
  const recessZ = -2.72, cheekZ = 0.54;
  const beamLo = 2.94, beamHi = frontTop - frontFloor; // 3.80 m
  const drop = bottom - frontFloor;

  // 1. Flanking facade walls on exact Edge 0 plane (z = 0), keeping v0 & v1 verbatim!
  panel(C.plinth, -half, wallL, drop, 0.88, 0);
  panel(C.wall, -half, wallL, 0.88, beamHi, 0);
  panel(C.plinth, wallR, half, drop, 0.88, 0);
  panel(C.wall, wallR, half, 0.88, beamHi, 0);
  // Low grey coursed exposed stone wainscot beneath the flanking barred windows
  coursedStone(e0, -half + 0.08, wallL - 0.04, -0.66, 0.86, 0.008, '+z', 101, 0.125, 0.30, false);
  coursedStone(e0, wallR + 0.04, half - 0.08, -0.66, 0.86, 0.008, '+z', 202, 0.125, 0.30, false);
  B(C.beamCap, -half, wallL, 0.85, 0.92, -0.02, 0.065);
  B(C.beamCap, wallR, half, 0.85, 0.92, -0.02, 0.065);

  // Corner pilasters at v1 (-half) and v0 (+half)
  B(C.beam, -half, -half + 0.24, drop, beamLo + 0.20, -0.04, 0.09);
  B(C.beam, half - 0.24, half, drop, beamLo + 0.20, -0.04, 0.09);

  // 2. Flanking institutional barred windows (two per side, symmetric)
  for (const cx of [-6.72, -4.55, 4.55, 6.72]) {
    barredWindow(e0, cx, 0.96, 1.66, 1.38, 0, true, true);
  }

  // 3. Finely coursed grey exposed stone sidewalls framing the deep shadow entrance
  for (const side of [-1, 1]) {
    const xOut = side < 0 ? wallL : wallR;
    const xIn = side < 0 ? openL : openR;
    const xMin = Math.min(xOut, xIn), xMax = Math.max(xOut, xIn);
    B(C.mortar, xMin, xMax, drop, beamLo, recessZ - 0.08, cheekZ);
    // Front exposed stone cheek face (+z)
    coursedStone(e0, xMin + 0.015, xMax - 0.015, -0.66, beamLo - 0.02, cheekZ, '+z', side < 0 ? 303 : 404, 0.115, 0.24, true);
    // Deep inner shadow sidewall
    coursedStone(
      e0,
      recessZ + 0.02,
      cheekZ - 0.015,
      -0.02,
      beamLo - 0.02,
      xIn,
      side < 0 ? '+x' : '-x',
      side < 0 ? 505 : 606,
      0.115,
      0.28,
      true,
    );
    // Short projecting outer return (z = 0 to cheekZ)
    coursedStone(
      e0,
      0.01,
      cheekZ - 0.015,
      -0.66,
      beamLo - 0.02,
      xOut,
      side < 0 ? '-x' : '+x',
      side < 0 ? 707 : 808,
      0.115,
      0.24,
      false,
    );
  }

  // 4. Deep shadow entrance recess floor & ambient-occlusion-stepped ceiling soffit
  B(C.floorDeep, openL, openR, drop, 0, recessZ - 0.08, 0.06);
  for (const [zF, zB, col] of [
    [0.06, -0.55, C.floorOuter],
    [-0.55, -1.65, C.floorMid],
    [-1.65, recessZ, C.floorDeep],
  ]) {
    flat(col, openL, openR, zB, zF, 0.004, true);
  }
  for (const [zF, zB, col] of [
    [1.35, 0.45, C.soffitOuter],
    [0.45, -1.05, C.soffitMid],
    [-1.05, recessZ - 0.04, C.soffitDeep],
  ]) {
    const l = zF > 0.5 ? -3.65 : openL;
    const r = zF > 0.5 ? 3.65 : openR;
    flat(col, l, r, zB, zF, beamLo - 0.004, false);
  }

  // 5. Thick flat weathered pale concrete beam with vertical rain streaks
  const beamL = -3.65, beamR = 3.65, beamZ = 1.35;
  B(C.beam, beamL, beamR, beamLo, beamHi, recessZ - 0.08, beamZ);
  // Top coping lip, dark recessed drip groove, and lower weathering band
  B(C.beamCap, beamL - 0.04, beamR + 0.04, beamHi - 0.06, beamHi + 0.045, recessZ - 0.08, beamZ + 0.045);
  B(C.drip, beamL - 0.02, beamR + 0.02, beamHi - 0.09, beamHi - 0.06, beamZ - 0.02, beamZ + 0.02);
  panel(C.beamSide, beamL, beamR, beamLo, beamLo + 0.055, beamZ + 0.004);
  // Flanking continuous eaves beam across the full 16.33 m frontage
  for (const [l, r] of [[-half - 0.36, beamL], [beamR, half + 0.36]]) {
    B(C.beam, l, r, beamLo + 0.20, beamHi, -0.08, 0.54);
    B(C.beamCap, l - 0.03, r + 0.03, beamHi - 0.05, beamHi + 0.035, -0.08, 0.58);
  }
  // Tapered vertical rain streaks on central beam, side returns & flanking beams
  rainStreaks(e0, beamL + 0.06, beamR - 0.06, beamLo + 0.03, beamHi - 0.08, beamZ, '+z', 909);
  rainStreaks(e0, 0.56, beamZ - 0.04, beamLo + 0.03, beamHi - 0.08, beamL, '-x', 910);
  rainStreaks(e0, 0.56, beamZ - 0.04, beamLo + 0.03, beamHi - 0.08, beamR, '+x', 911);
  rainStreaks(e0, -half - 0.28, beamL - 0.06, beamLo + 0.22, beamHi - 0.06, 0.54, '+z', 912);
  rainStreaks(e0, beamR + 0.06, half + 0.28, beamLo + 0.22, beamHi - 0.06, 0.54, '+z', 913);

  // 6. Recessed pale-framed glass double doors, sidelight panels & green transom plaque
  const dz = recessZ;
  B(0x222625, openL - 0.04, openR + 0.04, 0, beamLo, dz - 0.14, dz - 0.04);

  const doorTop = 2.16;
  B(C.frame, openL, openL + 0.075, 0, beamLo, dz - 0.04, dz + 0.06);
  B(C.frame, openR - 0.075, openR, 0, beamLo, dz - 0.04, dz + 0.06);
  B(C.frame, openL, openR, doorTop - 0.04, doorTop + 0.04, dz - 0.04, dz + 0.07);
  B(C.frame, openL, openR, beamLo - 0.07, beamLo, dz - 0.04, dz + 0.06);
  for (const x of [-0.90, 0.90]) {
    B(C.frame, x - 0.048, x + 0.048, 0, doorTop, dz - 0.04, dz + 0.075);
  }
  // Double glass doors
  for (const s of [-1, 1]) {
    const l = s < 0 ? -0.845 : 0.015;
    const r = s < 0 ? -0.015 : 0.845;
    B(C.frame, l, l + 0.068, 0.02, doorTop - 0.04, dz - 0.01, dz + 0.055);
    B(C.frame, r - 0.068, r, 0.02, doorTop - 0.04, dz - 0.01, dz + 0.055);
    B(C.frame, l, r, 0.02, 0.30, dz - 0.01, dz + 0.055);
    B(C.frame, l, r, 0.96, 1.04, dz - 0.01, dz + 0.055);
    B(C.frame, l, r, doorTop - 0.12, doorTop - 0.04, dz - 0.01, dz + 0.055);
    panel(C.glassDoor, l + 0.065, r - 0.065, 1.04, doorTop - 0.12, dz + 0.026);
    panel(C.glassDoor, l + 0.065, r - 0.065, 0.30, 0.96, dz + 0.026);
    const hx = s * 0.125;
    kit.beam(C.beamCap, [hx, 0.92, dz + 0.105], [hx, 1.36, dz + 0.105], 0.022);
    for (const hy of [0.95, 1.33]) {
      kit.beam(C.frameShade, [hx, hy, dz + 0.05], [hx, hy, dz + 0.105], 0.018);
    }
  }
  B(C.frameShade, -0.92, 0.92, 0, 0.025, dz - 0.02, dz + 0.10);

  // Flanking sidelight panels (two pale-framed vertical lights per side over kickbase)
  for (const s of [-1, 1]) {
    const sl = s < 0 ? openL + 0.075 : 0.948;
    const sr = s < 0 ? -0.948 : openR - 0.075;
    const sm = (sl + sr) / 2;
    B(C.frame, sl, sr, 0, 0.44, dz - 0.02, dz + 0.05);
    B(C.frameShade, sl + 0.04, sr - 0.04, 0.06, 0.38, dz + 0.045, dz + 0.06);
    B(C.frame, sm - 0.026, sm + 0.026, 0.44, doorTop - 0.04, dz, dz + 0.065);
    B(C.frame, sl, sr, 1.32, 1.365, dz, dz + 0.06);
    for (const [pl, pr] of [[sl + 0.02, sm - 0.026], [sm + 0.026, sr - 0.02]]) {
      panel(C.glassSide, pl, pr, 0.44, 1.32, dz + 0.022);
      panel(C.glassSide, pl, pr, 1.365, doorTop - 0.04, dz + 0.022);
    }
  }

  // Green transom plaque with gold inset border & gold lettering
  const pL = -2.06, pR = 2.06, pLo = 2.22, pHi = 2.84;
  B(C.plaqueEdge, pL - 0.04, pR + 0.04, pLo - 0.03, pHi + 0.03, dz + 0.01, dz + 0.075);
  B(C.plaque, pL, pR, pLo, pHi, dz + 0.06, dz + 0.105);
  const gz = dz + 0.114;
  B(C.goldTrim, pL + 0.05, pR - 0.05, pHi - 0.055, pHi - 0.032, dz + 0.102, gz);
  B(C.goldTrim, pL + 0.05, pR - 0.05, pLo + 0.032, pLo + 0.055, dz + 0.102, gz);
  B(C.goldTrim, pL + 0.05, pL + 0.074, pLo + 0.032, pHi - 0.032, dz + 0.102, gz);
  B(C.goldTrim, pR - 0.074, pR - 0.05, pLo + 0.032, pHi - 0.032, dz + 0.102, gz);
  plaqueText(kit, 'DEPARTMENT OF', 0, 2.66, dz + 0.122, 0.036, 0.020, C.gold);
  plaqueText(kit, 'HORTICULTURE', 0, 2.40, dz + 0.122, 0.058, 0.030, C.gold);

  // 7. Four low concrete steps (left/center) + slim ramp & vivid red handrail to right
  const stepL = openL, stepR = 0.96;
  const stepCount = 4;
  const riser = 0.14; // 4 * 0.14 = 0.56 m total rise
  const tread = 0.35; // ends at z = +1.46 m (3.19 m clear of avenue curb)
  for (let i = 0; i < stepCount; i++) {
    const yTop = -riser * (i + 1);
    const zNear = 0.06 + i * tread;
    const zFar = zNear + tread;
    B(C.stepRiser, stepL, stepR, drop, yTop, zNear, zFar);
    B(C.stepTop, stepL, stepR, yTop - 0.035, yTop, zNear, zFar);
    B(C.stepNose, stepL - 0.01, stepR + 0.01, yTop - 0.036, yTop, zFar - 0.02, zFar + 0.024);
  }
  B(C.rampCurb, stepL - 0.10, stepL, drop, -0.02, 0.06, 0.06 + stepCount * tread);

  // Slim concrete ramp to the right (x in [1.04, 2.14], width 1.10 m, z in [0.06, 2.86])
  const rampL = 1.04, rampR = 2.14;
  const rampZ0 = 0.06, rampZ1 = 2.86;
  const rampEndY = grade((rampL + rampR) / 2, rampZ1) - frontFloor + 0.025;
  const rampY = z => rampEndY * Math.max(0, Math.min(1, (z - rampZ0) / (rampZ1 - rampZ0)));
  const rSegs = 6;
  for (let i = 0; i < rSegs; i++) {
    const zA = rampZ0 + ((rampZ1 - rampZ0) * i) / rSegs;
    const zB = rampZ0 + ((rampZ1 - rampZ0) * (i + 1)) / rSegs;
    const yA = rampY(zA), yB = rampY(zB);
    kit.face(i % 2 ? C.rampDeck : C.stepTop, [rampL, yA, zA], [rampR, yA, zA], [rampR, yB, zB], [rampL, yB, zB]);
    kit.face(C.stepRiser, [rampL, yA, zA], [rampL, yB, zB], [rampL, drop, zB], [rampL, drop, zA]);
    kit.face(C.stepRiser, [rampR, yB, zB], [rampR, yA, zA], [rampR, drop, zA], [rampR, drop, zB]);
  }
  // Concrete curbs framing both edges of the slim ramp
  const curbH = 0.095;
  for (const [cl, cr] of [[rampL - 0.08, rampL], [rampR, rampR + 0.085]]) {
    kit.face(C.rampCurb, [cl, curbH, rampZ0], [cr, curbH, rampZ0], [cr, rampEndY + curbH, rampZ1], [cl, rampEndY + curbH, rampZ1]);
    kit.face(C.stepRiser, [cl, curbH, rampZ0], [cl, rampEndY + curbH, rampZ1], [cl, drop, rampZ1], [cl, drop, rampZ0]);
    kit.face(C.stepRiser, [cr, rampEndY + curbH, rampZ1], [cr, curbH, rampZ0], [cr, drop, rampZ0], [cr, drop, rampZ1]);
    B(C.rampCurb, cl, cr, drop, rampEndY + curbH, rampZ1 - 0.02, rampZ1 + 0.02);
  }

  // Vivid RED tubular steel handrail along the right edge of the slim ramp
  const railX = rampR + 0.042;
  const railH = 0.88, midRailH = 0.46;
  kit.beam(C.redRail, [railX, railH, -0.18], [railX, railH, rampZ0], 0.046);
  kit.beam(C.redPost, [railX, midRailH, -0.18], [railX, midRailH, rampZ0], 0.032);
  kit.beam(C.redRail, [railX, railH, rampZ0], [railX, rampEndY + railH, rampZ1 - 0.04], 0.048);
  kit.beam(C.redHi, [railX, railH + 0.018, rampZ0], [railX, rampEndY + railH + 0.018, rampZ1 - 0.04], 0.020);
  kit.beam(C.redPost, [railX, midRailH, rampZ0], [railX, rampEndY + midRailH, rampZ1 - 0.04], 0.032);
  kit.beam(C.redRail, [railX, rampEndY + railH, rampZ1 - 0.04], [railX, rampEndY + 0.04, rampZ1 - 0.04], 0.044);
  for (const t of [0.06, 0.36, 0.66, 0.96]) {
    const pz = rampZ0 + (rampZ1 - rampZ0) * t;
    const py = rampY(pz);
    kit.beam(C.redPost, [railX, py + 0.04, pz], [railX, py + railH, pz], 0.038);
    B(C.redPost, railX - 0.055, railX + 0.055, py + 0.05, py + 0.095, pz - 0.055, pz + 0.055);
  }
  // Secondary red divider handrail separating the 4 steps from the slim ramp
  const divX = rampL - 0.04;
  kit.beam(C.redRail, [divX, railH * 0.95, 0.08], [divX, -stepCount * riser + railH * 0.95, 1.44], 0.040);
  for (const [pz, py] of [[0.14, 0], [0.80, -0.28], [1.42, -0.56]]) {
    kit.beam(C.redPost, [divX, py, pz], [divX, py + railH * 0.95, pz], 0.032);
  }

  // 8. Flush forecourt concrete apron connecting steps, ramp & mapped walkway sm-744-29
  // Stays strictly behind z = +3.25 m (>= 1.37 m clear of avenue r-735397705 curb).
  const walkPt = (x, z, lift = 0.022) => {
    const [wx, wz] = e0.toXZ(x, z);
    return [wx, ground(wx, wz) + lift, wz];
  };
  const paveStrip = (x0, x1, z0, z1, nx, nz) => {
    for (let j = 0; j < nz; j++) {
      const za = z0 + ((z1 - z0) * j) / nz, zb = z0 + ((z1 - z0) * (j + 1)) / nz;
      for (let i = 0; i < nx; i++) {
        const xa = x0 + ((x1 - x0) * i) / nx, xb = x0 + ((x1 - x0) * (i + 1)) / nx;
        const tint = (i + j) % 2 ? C.walk : 0xbdb7a9;
        block.face(tint, walkPt(xa, zb), walkPt(xb, zb), walkPt(xb, za), walkPt(xa, za));
      }
    }
  };
  paveStrip(-2.45, 2.40, 1.44, 3.25, 4, 2);
  paveStrip(-6.25, -2.45, 2.42, 3.25, 4, 1);

  // 9. Symmetrical stone-curbed planting beds, TWO large shaggy green cycads,
  //    ornamental ginger & ferns framing the entry (strictly clear of sm-744-29 at x=-4.90!)
  for (const side of [-1, 1]) {
    const bedIn = side * 2.52;
    const bedOut = side * 4.38;
    const bx0 = Math.min(bedIn, bedOut), bx1 = Math.max(bedIn, bedOut);
    const bz0 = 0.26, bz1 = 2.28;
    const cx = side * 3.36, cz = 1.38;
    const gBed = grade(cx, cz);
    const curbTop = gBed - frontFloor + 0.24;
    const soilTop = curbTop - 0.03;

    // Low coursed stone planter border & dark soil bed
    B(C.plinth, bx0, bx1, drop, curbTop, bz0, bz1);
    B(C.beamCap, bx0 - 0.03, bx1 + 0.03, curbTop - 0.04, curbTop + 0.02, bz0 - 0.02, bz1 + 0.03);
    B(C.soil, bx0 + 0.10, bx1 - 0.10, curbTop - 0.06, soilTop + 0.04, bz0 + 0.10, bz1 - 0.10);
    coursedStone(e0, bx0 + 0.02, bx1 - 0.02, curbTop - 0.34, curbTop - 0.04, bz1, '+z', side < 0 ? 1101 : 1202, 0.105, 0.24, false);

    const soilWorldY = frontFloor + soilTop + 0.02;

    // Large symmetrical shaggy green cycad framing the entry
    sculptCycad(block, subKit(block, e0, cx, soilWorldY, cz, side < 0 ? 0.25 : 2.85), side < 0 ? 2101 : 2202, 0.98);

    // Ornamental ginger clumps tucked beneath and beside each cycad trunk
    const gingers = [
      [cx - side * 0.50, cz - 0.58, 0.86, 0.4],
      [cx + side * 0.52, cz - 0.48, 0.90, 1.8],
      [cx + side * 0.54, cz + 0.34, 0.76, 3.1],
      [cx - side * 0.46, cz + 0.40, 0.72, 4.5],
    ];
    gingers.forEach(([gx, gz, sc, yaw], k) => {
      sculptGinger(subKit(block, e0, gx, soilWorldY, gz, yaw), (side < 0 ? 3100 : 3200) + k * 37, sc);
    });

    // Lush arching ferns ringing the cycad base & spilling over the stone curb
    const ferns = [
      [cx - side * 0.54, cz - 0.04, 0.92, 0.2],
      [cx - side * 0.16, cz + 0.60, 0.98, 1.1],
      [cx + side * 0.24, cz + 0.62, 0.94, 2.3],
      [cx + side * 0.62, cz - 0.06, 0.88, 3.6],
      [cx - side * 0.06, cz - 0.68, 0.86, 4.9],
      [cx + side * 0.36, cz - 0.72, 0.82, 5.7],
    ];
    ferns.forEach(([fx, fz, sc, yaw], k) => {
      sculptFern(subKit(block, e0, fx, soilWorldY, fz, yaw), (side < 0 ? 4100 : 4200) + k * 29, sc);
    });
  }

  // Secondary subtle low fern pockets under outer right window (leaves sm-744-29 clear on left)
  for (const [fx, fz, sc] of [[5.55, 0.68, 0.90], [6.65, 0.72, 0.84], [7.45, 0.64, 0.78]]) {
    const gy = grade(fx, fz) + 0.02;
    sculptFern(subKit(block, e0, fx, gy, fz, fx * 1.3), 4500 + Math.round(fx * 100), sc);
  }
}

// Secondary departmental side access on Edge 5 (v5->v6) aligned with mapped walkway sm-746-0.
function buildSideEntry(e5, upperFloor, bottom) {
  const { B, panel, kit, grade } = e5;
  const cx = 2.05; // matches sm-746-0 endpoint (x=+2.05 m, z=+1.64 m in Edge 5 coords)
  const drop = bottom - upperFloor;
  const gFoot = grade(cx, 1.62);
  const rise = Math.max(0.25, upperFloor - gFoot);
  const steps = Math.max(2, Math.round(rise / 0.165));
  const tread = Math.min(0.27, 1.52 / steps); // keeps stair foot <= z=1.54 m, meeting sm-746-0

  B(C.frame, cx - 0.94, cx + 0.94, 0, 2.24, -0.02, 0.07);
  for (const s of [-1, 1]) {
    const l = s < 0 ? cx - 0.86 : cx + 0.02;
    const r = s < 0 ? cx - 0.02 : cx + 0.86;
    B(C.frame, l, r, 0.02, 0.34, 0.02, 0.08);
    panel(C.glassDoor, l + 0.05, r - 0.05, 0.34, 2.16, 0.055);
  }
  B(C.frame, cx - 0.03, cx + 0.03, 0, 2.20, 0.02, 0.09);
  B(C.beam, cx - 1.38, cx + 1.38, 2.42, 2.68, -0.04, 1.05);
  B(C.beamCap, cx - 1.42, cx + 1.42, 2.66, 2.72, -0.04, 1.09);

  const lndD = 0.52;
  B(C.stepRiser, cx - 1.15, cx + 1.15, drop, 0, 0, lndD);
  B(C.stepTop, cx - 1.15, cx + 1.15, -0.04, 0, 0, lndD + 0.02);
  for (let i = 0; i < steps; i++) {
    const yTop = -(rise * (i + 1)) / steps;
    const z0 = lndD + i * tread, z1 = z0 + tread;
    B(C.stepRiser, cx - 1.10, cx + 1.10, drop, yTop, z0, z1);
    B(C.stepTop, cx - 1.10, cx + 1.10, yTop - 0.03, yTop, z0, z1 + 0.02);
  }
  const endZ = lndD + steps * tread;
  for (const s of [-1, 1]) {
    const rx = cx + s * 1.06;
    kit.beam(C.redRail, [rx, 0.88, 0.04], [rx, 0.88, lndD], 0.036);
    kit.beam(C.redRail, [rx, 0.88, lndD], [rx, -rise + 0.88, endZ], 0.036);
    for (const [pz, py] of [[lndD, 0], [(lndD + endZ) / 2, -rise / 2], [endZ - 0.04, -rise]]) {
      kit.beam(C.redPost, [rx, py, pz], [rx, py + 0.88, pz], 0.030);
    }
  }
}

// Original exterior walls for unphotographed perimeter edges (e1..e13), keeping every
// surveyed vertex verbatim and stepping cleanly between front SE pavilion and uphill wings.
function buildExteriorWalls(block, ring, pSplit, ground, frontFloor, frontTop, upperFloor, upperTop, bottom) {
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];

    if (i === 1) {
      drawWingWall(block, a, pSplit, frontFloor, frontTop, bottom, ground, {
        eaveOut: 0.56, seed: 5101, courtyard: true,
      });
      drawWingWall(block, pSplit, b, upperFloor, upperTop, bottom, ground, {
        eaveOut: 0.46, seed: 5102, windows: false,
      });
      continue;
    }
    if (i === 13) {
      drawWingWall(block, a, b, frontFloor, frontTop, bottom, ground, {
        eaveOut: 0.52, seed: 5113,
      });
      continue;
    }

    const tightNeighbor = i === 11 || i === 10 || i === 12;
    drawWingWall(block, a, b, upperFloor, upperTop, bottom, ground, {
      eaveOut: tightNeighbor ? 0.26 : 0.48,
      seed: 5100 + i * 17,
      courtyard: i === 2 || i === 3 || i === 4,
      sideEntry: i === 5,
      veranda: i === 2,
    });
  }
}

function drawWingWall(block, a, b, floorY, topY, bottom, ground, opts = {}) {
  const { eaveOut = 0.46, seed = 5000, courtyard = false, sideEntry = false, veranda = false, windows = true } = opts;
  const side = edgeFrame(block, a, b, floorY, ground);
  const { width: w, half, B, flat, grade } = side;
  const h = topY - floorY;

  // Exact full-height perimeter wall between exact survey corners a & b
  const plinthH = 0.55;
  exactWall(block, a, b, bottom, floorY + plinthH, C.plinth);
  exactWall(block, a, b, floorY + plinthH, topY, C.wall);
  B(C.beamCap, -half, half, plinthH - 0.04, plinthH + 0.04, -0.02, 0.06);

  // Continuous flat weathered pale concrete eaves fascia beam
  const fasciaH = 0.52;
  B(C.beam, -half - 0.08, half + 0.08, h - fasciaH, h, -0.06, eaveOut);
  B(C.beamCap, -half - 0.10, half + 0.10, h - 0.05, h + 0.035, -0.06, eaveOut + 0.035);
  flat(C.soffitOuter, -half - 0.08, half + 0.08, 0, eaveOut, h - fasciaH - 0.004, false);
  if (w >= 8 && eaveOut >= 0.45) {
    rainStreaks(side, -half + 0.2, half - 0.2, h - fasciaH + 0.03, h - 0.06, eaveOut, '+z', seed);
  }

  if (sideEntry) {
    buildSideEntry(side, floorY, bottom);
  }

  if (veranda) {
    B(C.beam, -half + 0.6, half - 0.6, 2.52, 2.74, -0.02, 1.15);
    B(C.beamCap, -half + 0.56, half - 0.56, 2.72, 2.78, -0.02, 1.18);
    for (const fx of [-5.2, -2.4, 2.4, 5.2]) {
      const gy = grade(fx, 0.72) + 0.02;
      sculptFern(subKit(block, side, fx, gy, 0.72, fx), seed + Math.round((fx + 10) * 19), 0.90);
    }
  }

  if (!windows || w < 4.4) return;

  const pitch = 3.55;
  const count = Math.max(1, Math.floor((w - 1.2) / pitch));
  const step = (w - 1.2) / count;
  for (let k = 0; k < count; k++) {
    const cx = -half + 0.6 + (k + 0.5) * step;
    if (sideEntry && Math.abs(cx - 2.05) < 2.25) continue;
    const localG = grade(cx, 0.2);
    const minSill = Math.max(0.95, localG - floorY + 0.72);
    const winH = Math.min(1.36, h - fasciaH - 0.34 - minSill);
    if (winH < 0.75) continue;
    const winW = Math.min(1.75, step * 0.56);
    barredWindow(side, cx, minSill, winW, winH, 0, true, !veranda && eaveOut >= 0.40);
    if (k > 0 && w > 12) {
      const px = -half + 0.6 + k * step;
      B(C.wallShade, px - 0.12, px + 0.12, plinthH, h - fasciaH, -0.02, 0.075);
    }
  }

  // Exposed grey stone coursing on visible SW courtyard & NW front wing plinths
  if (courtyard && w >= 10) {
    const gMid = grade(0, 0.1) - floorY;
    const stoneLo = Math.max(bottom - floorY, gMid - 0.30);
    if (plinthH - stoneLo > 0.35) {
      coursedStone(side, -half + 0.15, half - 0.15, stoneLo, plinthH - 0.04, 0.008, '+z', seed + 77, 0.19, 0.58, false);
    }
  }
}

// Original low-pitched standing-seam hipped metal roof resting cleanly on a wing deck.
function standingSeamHip(block, toWorld, u0, u1, v0, v1, baseY, rise, inset) {
  const du = u1 - u0, dv = v1 - v0;
  const alongU = du >= dv;
  const rU0 = alongU ? u0 + inset : (u0 + u1) / 2;
  const rU1 = alongU ? u1 - inset : (u0 + u1) / 2;
  const rV0 = alongU ? (v0 + v1) / 2 : v0 + inset;
  const rV1 = alongU ? (v0 + v1) / 2 : v1 - inset;

  const P = (u, v, y) => {
    const [wx, wz] = toWorld(u, v);
    return [wx, y, wz];
  };
  const A = P(u0, v0, baseY), B = P(u1, v0, baseY);
  const D = P(u1, v1, baseY), E = P(u0, v1, baseY);
  const R0 = P(rU0, rV0, baseY + rise), R1 = P(rU1, rV1, baseY + rise);

  const [x0, z0] = toWorld(0, 0), [x1, z1] = toWorld(1, 0), [x2, z2] = toWorld(0, 1);
  const det = (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0);
  const emitUp = (col, ...pts) => block.face(col, ...(det < 0 ? pts : pts.slice().reverse()));

  const kit = modelKit(block, (u, y, v) => P(u, v, y));
  const lerp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

  if (alongU) {
    const strips = Math.max(6, Math.round(du / 1.45));
    for (let i = 0; i < strips; i++) {
      const f0 = i / strips, f1 = (i + 1) / strips;
      const col = i % 2 ? C.roofA : C.roofB;
      emitUp(col, lerp3(A, B, f0), lerp3(A, B, f1), lerp3(R0, R1, f1), lerp3(R0, R1, f0));
      emitUp(col, lerp3(D, E, f0), lerp3(D, E, f1), lerp3(R1, R0, f1), lerp3(R1, R0, f0));
      if (i > 0) {
        kit.beam(C.roofSeam, [u0 + du * f0, baseY + 0.02, v0], [rU0 + (rU1 - rU0) * f0, baseY + rise + 0.02, rV0], 0.045);
        kit.beam(C.roofSeam, [u0 + du * f0, baseY + 0.02, v1], [rU0 + (rU1 - rU0) * f0, baseY + rise + 0.02, rV0], 0.045);
      }
    }
    emitUp(C.roofB, E, A, R0);
    emitUp(C.roofA, B, D, R1);
    kit.beam(C.roofRidge, [rU0, baseY + rise + 0.03, rV0], [rU1, baseY + rise + 0.03, rV1], 0.16);
    for (const [eu, ev, ru, rv] of [
      [u0, v0, rU0, rV0], [u0, v1, rU0, rV0], [u1, v0, rU1, rV1], [u1, v1, rU1, rV1],
    ]) {
      kit.beam(C.roofSeam, [eu, baseY + 0.03, ev], [ru, baseY + rise + 0.03, rv], 0.11);
    }
  } else {
    const strips = Math.max(6, Math.round(dv / 1.45));
    for (let i = 0; i < strips; i++) {
      const f0 = i / strips, f1 = (i + 1) / strips;
      const col = i % 2 ? C.roofA : C.roofB;
      emitUp(col, lerp3(E, A, f0), lerp3(E, A, f1), lerp3(R1, R0, f1), lerp3(R1, R0, f0));
      emitUp(col, lerp3(B, D, f0), lerp3(B, D, f1), lerp3(R0, R1, f1), lerp3(R0, R1, f0));
      if (i > 0) {
        kit.beam(C.roofSeam, [u0, baseY + 0.02, v0 + dv * f0], [rU0, baseY + rise + 0.02, rV0 + (rV1 - rV0) * f0], 0.045);
        kit.beam(C.roofSeam, [u1, baseY + 0.02, v0 + dv * f0], [rU0, baseY + rise + 0.02, rV0 + (rV1 - rV0) * f0], 0.045);
      }
    }
    emitUp(C.roofA, A, B, R0);
    emitUp(C.roofB, D, E, R1);
    kit.beam(C.roofRidge, [rU0, baseY + rise + 0.03, rV0], [rU1, baseY + rise + 0.03, rV1], 0.16);
    for (const [eu, ev, ru, rv] of [
      [u0, v0, rU0, rV0], [u1, v0, rU0, rV0], [u0, v1, rU1, rV1], [u1, v1, rU1, rV1],
    ]) {
      kit.beam(C.roofSeam, [eu, baseY + 0.03, ev], [ru, baseY + rise + 0.03, rv], 0.11);
    }
  }
}

// Original stepped watertight roofs & clerestory transition wall on the 14-vertex footprint.
function buildRoofs(block, ring, pSplit, frontPoly, uphillPoly, frontTop, upperTop, cx, cz) {
  polySlab(block, frontPoly, frontTop, C.deck, true);
  polySlab(block, uphillPoly, upperTop, C.deck, true);

  // Clerestory step wall along the interior transition seam (pSplit -> v13)
  const v13 = ring[13];
  const stepWall = edgeFrame(block, v13, pSplit, frontTop, () => frontTop);
  const sh = upperTop - frontTop;
  stepWall.panel(C.wall, -stepWall.half, stepWall.half, 0, sh, 0);
  stepWall.B(C.beam, -stepWall.half - 0.1, stepWall.half + 0.1, sh - 0.34, sh, -0.06, 0.42);
  stepWall.B(C.beamCap, -stepWall.half - 0.12, stepWall.half + 0.12, sh - 0.04, sh + 0.03, -0.06, 0.45);
  for (let i = -2; i <= 2; i++) {
    const lx = i * 2.95;
    stepWall.B(C.frame, lx - 1.15, lx + 1.15, 0.30, sh - 0.42, 0.01, 0.07);
    stepWall.panel(C.glassWin, lx - 1.08, lx + 1.08, 0.36, sh - 0.48, 0.045);
    for (let s = 1; s <= 3; s++) {
      const sy = 0.36 + ((sh - 0.84) * s) / 4;
      stepWall.panel(C.louver, lx - 1.08, lx + 1.08, sy - 0.014, sy + 0.014, 0.062);
    }
  }

  // Principal building coordinate system aligned to longest surveyed edge (e8: v8->v9)
  const uDir = ring[9].clone().sub(ring[8]).normalize();
  const vDir = new THREE.Vector2(-uDir.y, uDir.x); // SW toward avenue
  const toWorld = (u, v) => [cx + u * uDir.x + v * vDir.x, cz + u * uDir.y + v * vDir.y];

  // Low-profile standing-seam hip over Front SE Pavilion, hidden behind the flat entrance beam from street view
  standingSeamHip(block, toWorld, 1.55, 17.15, 2.75, 19.80, frontTop + 0.04, 1.12, 3.8);
  // Main uphill central/rear spine hipped standing-seam roof
  standingSeamHip(block, toWorld, -12.35, 17.30, -14.45, -0.40, upperTop + 0.04, 2.15, 5.2);
  // NW wing perpendicular hipped standing-seam roof
  standingSeamHip(block, toWorld, -29.65, -15.35, -10.20, 10.35, upperTop + 0.04, 1.92, 4.6);
  // Low saddle connector bridging NW wing to main rear spine
  standingSeamHip(block, toWorld, -15.55, -12.15, -10.10, -0.55, upperTop + 0.04, 1.35, 1.4);

  // Low mono-pitch standing-seam roof over SE side annex (v10..v13)
  const annexKit = modelKit(block, (u, y, v) => {
    const [wx, wz] = toWorld(u, v);
    return [wx, y, wz];
  });
  const aU0 = 17.35, aU1 = 21.35, aV0 = -10.35, aV1 = 2.10;
  const yHi = upperTop + 0.96, yLo = upperTop + 0.14;
  annexKit.face(C.roofA, [aU0, yHi, aV0], [aU0, yHi, aV1], [aU1, yLo, aV1], [aU1, yLo, aV0]);
  annexKit.face(C.wall, [aU0, upperTop, aV0], [aU0, yHi, aV0], [aU1, yLo, aV0], [aU1, upperTop, aV0]);
  annexKit.face(C.wall, [aU0, upperTop, aV1], [aU1, upperTop, aV1], [aU1, yLo, aV1], [aU0, yHi, aV1]);
  annexKit.face(C.wallShade, [aU0, upperTop, aV0], [aU0, upperTop, aV1], [aU0, yHi, aV1], [aU0, yHi, aV0]);
  for (let i = 1; i < 9; i++) {
    const v = aV0 + ((aV1 - aV0) * i) / 9;
    annexKit.beam(C.roofSeam, [aU0, yHi + 0.02, v], [aU1, yLo + 0.02, v], 0.045);
  }
}

export function horticulture(spec) {
  if (!spec || spec.building?.id !== TARGET_ID) return false;
  const { block, building, ring, bottom, ground } = spec;
  if (!block || !Array.isArray(ring) || ring.length !== 14 || typeof ground !== 'function') {
    return false;
  }

  // Partition exact 14-vertex footprint along interior wing seam (pSplit on e1 <-> v13)
  const v1 = ring[1], v2 = ring[2], v13 = ring[13];
  const e1Dir = v2.clone().sub(v1);
  const tSplit = THREE.MathUtils.clamp(v13.clone().sub(v1).dot(e1Dir) / (e1Dir.lengthSq() || 1), 0.1, 0.95);
  const pSplit = v1.clone().lerp(v2, tSplit);

  const frontPoly = [ring[0], ring[1], pSplit, ring[13]];
  const uphillPoly = [pSplit, ...ring.slice(2, 14)];

  // Grade-referenced datums
  const e0Mid = ring[0].clone().lerp(ring[1], 0.5);
  const e0Out = ring[0].clone().sub(ring[1]).normalize();
  const stepFootX = e0Mid.x - e0Out.y * 1.45;
  const stepFootZ = e0Mid.y + e0Out.x * 1.45;
  const apronBase = ground(stepFootX, stepFootZ) + 0.03;
  const frontFloor = apronBase + 0.56; // 4 low steps * 0.14 m
  const frontTop = frontFloor + 3.80;  // single-level pavilion (2.94 m clear + 0.86 m flat beam)

  let maxUphillG = -Infinity;
  for (const p of uphillPoly) maxUphillG = Math.max(maxUphillG, ground(p.x, p.y));
  const upperFloor = maxUphillG + 0.16;
  const upperTop = upperFloor + 3.70;

  buildEntrance(block, ring, ground, frontFloor, frontTop, bottom);
  buildExteriorWalls(block, ring, pSplit, ground, frontFloor, frontTop, upperFloor, upperTop, bottom);
  buildRoofs(block, ring, pSplit, frontPoly, uphillPoly, frontTop, upperTop, building.cx, building.cz);
  return true;
}
