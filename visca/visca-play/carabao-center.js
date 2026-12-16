// Philippine Carabao Center (PCC, OSM way 191787017 / b-191787017).
//
// Location evidence from VSU_BUILDINGS / VSU_ROADS / terrain:
// - Mapped 6-vertex footprint (209.1 m^2) runs NNW-SSE with a single straight
//   25.374 m ENE edge (ring[2]->ring[3], outward bearing 65.6 deg) facing >40 m
//   of open compound yard, while the opposite WSW side steps out 1.88 m mid-run
//   facing neighboring two-storey b-191787016 across an 8.3-9.7 m alley.
// - Grade slopes ~1.0 m SSE->NNW along the front wall (14.94 m -> 13.94 m) and
//   ~2.3% downhill ENE into the forecourt.
// - Nearest mapped service road r-896491533 clears the WSW corner by 11.2 m;
//   avenue r-191787045 runs 23.9 m north of the NNW end.
//
// Verified exterior features modeled along the straight 25.374 m ENE facade:
// - Single-storey bone-white rectangular facade under a dark navy blue ribbed
//   fascia and shallow custom standing-seam metal roof.
// - Tall inset black arched central entry with slim blue horizontal sign above,
//   flanked by slim segmented white-framed windows in upright rectangular
//   recesses, a freestanding blue wayfinder, and clipped ball bushes.
// - Ground-hugging jointed concrete approach passing through an open dark
//   square-grid double swing gateway (drive kept unobstructed), square concrete
//   gateposts with navy feet, a short concrete return immediately left of the
//   left driveway pier, and dark green perimeter returns with yellow curb.
//
// Annotated dimensional estimates (field-unmeasured):
// - Clear wall height above floor datum: 3.80 m; navy ribbed fascia: 0.72 m
//   (4.52 m fascia top, matching mapped 4.5 m height); shallow roof rise: 0.78 m.
// - Front window recesses: 8 upright bays (4 per flank), 1.30 m x 2.34 m,
//   0.26 m deep; central black arched opening: 2.64 m wide, 0.78 m deep.
// - Open double gateway set 10.5 m ENE of facade with 4.80 m clear post opening;
//   paired 2.26 m dark square-grid leaves swung ~78 deg open inward (12 deg
//   inward of -Z so both leaves read partly open without clipping into walkable
//   space or exceeding walk-sites.js leaf collider tolerance), plus a 2.14 m
//   short concrete return adjoining the left driveway pier (collider-aligned).
// - Side/rear fenestration and rear service door are consistent completions.
import * as THREE from 'three';
import { modelKit } from './model-kit.js';

const TARGET_ID = 'b-191787017';

// Palette chosen for Block.face (buildings.js), where b > 1.4*r && g > 1.25*r
// on faces taller than 0.35 m triggers a vertical glass sky-gradient. Non-glass
// navy, dark green and slate roof colors stay outside that heuristic.
const BONE = 0xf2efe4;
const BONE_SHADE = 0xe2ded0;
const BONE_SOFFIT = 0xd2cec0;
const WHITE = 0xfafaf4;
const PLINTH = 0xb5b2a5;
const PLINTH_TRIM = 0x8e8b80;
const NAVY = 0x1e2345;
const NAVY_RIB = 0x282f59;
const NAVY_DARK = 0x151833;
const ROOF = 0x3b4152;
const ROOF_SEAM = 0x2c3242;
const SIGN_BLUE = 0x1a56a3;
const SIGN_BLUE_RIM = 0x14417a;
const SIGN_GOLD = 0xe8bc2c;
const BLACK = 0x191c21;
const BLACK_EDGE = 0x292f38;
const GLASS = 0x274c61;
const GLASS_DEEP = 0x1c3a4c;
const STEEL = 0xcfd5da;
const CONCRETE = [0xcac7bc, 0xc3c0b5, 0xd0cdc2];
const JOINT = 0x8d8a7f;
const POST_SHAFT = 0xe8e5da;
const POST_CAP = 0xd5d2c6;
const RETURN_GREEN = 0x264c2b;
const RETURN_GREEN_DARK = 0x1c3b20;
const YELLOW_CURB = 0xe5b822;
const YELLOW_CURB_SHADE = 0xc29615;
const SOIL = 0x4d3d2e;
const BUSH_SHADES = [0x244925, 0x34672f, 0x498338, 0x5f9943];

// Compact 3x5 single-stroke glyphs for institutional signage.
const GLYPHS = {
  A: 'c028e 68', B: 'c01476 7bdec', C: '20ce', E: '20ce 68',
  H: '0c 2e 68', I: '02 1d ce', L: '0ce', N: 'c0e2',
  O: '02ec0', P: 'c0286', R: 'c0286e', T: '02 1d',
};

function drawSignText(kit, text, cx, cy, z, size, color) {
  const step = 3.35;
  const pt = (hex, idx) => {
    const p = parseInt(hex, 16);
    return [
      cx + (step * (idx - (text.length - 1) / 2) + (p % 3) - 1) * size,
      cy + (2 - Math.floor(p / 3)) * size,
      z,
    ];
  };
  for (let i = 0; i < text.length; i++) {
    const glyph = GLYPHS[text[i]];
    if (!glyph) continue;
    for (const stroke of glyph.split(' ')) {
      for (let j = 1; j < stroke.length; j++) {
        kit.beam(color, pt(stroke[j - 1], i), pt(stroke[j], i), size * 0.42);
      }
    }
  }
}

// Right-handed facade frame for a CCW campus ring edge a -> b.
// Local +X runs left-to-right as seen from outside (from b toward a),
// +Y rises from baseY, and +Z points outward toward the street/viewer.
function edgeFrame(block, a, b, baseY) {
  const len = a.distanceTo(b);
  const half = len / 2;
  const midX = (a.x + b.x) / 2;
  const midZ = (a.y + b.y) / 2;
  const ux = (a.x - b.x) / len;
  const uz = (a.y - b.y) / len;
  const nx = -uz;
  const nz = ux;

  const toWorldXZ = (x, z) => [midX + ux * x + nx * z, midZ + uz * x + nz * z];
  const at = (x, y, z = 0) => {
    const [wx, wz] = toWorldXZ(x, z);
    return [wx, baseY + y, wz];
  };
  const quad = (color, l, r, lo, hi, z = 0) => {
    block.face(color, at(l, lo, z), at(r, lo, z), at(r, hi, z), at(l, hi, z));
  };
  const kit = modelKit(block, at);

  return { len, half, midX, midZ, ux, uz, nx, nz, toWorldXZ, at, quad, kit };
}

// Offset every CCW ring edge outward by `dist` via exact adjacent line-line
// intersections (handles both convex 90 deg corners and the 270 deg rear notch).
function offsetRing(ring, dist) {
  const lines = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz);
    const nx = dz / len;
    const nz = -dx / len;
    return { x: a.x + nx * dist, z: a.y + nz * dist, dx: dx / len, dz: dz / len };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i + lines.length - 1) % lines.length];
    const det = prev.dx * cur.dz - prev.dz * cur.dx;
    if (Math.abs(det) < 1e-6) return new THREE.Vector2(cur.x, cur.z);
    const rx = cur.x - prev.x;
    const rz = cur.z - prev.z;
    const t = (rx * cur.dz - rz * cur.dx) / det;
    return new THREE.Vector2(prev.x + prev.dx * t, prev.z + prev.dz * t);
  });
}

// Slim segmented white-framed window set inside an upright rectangular recess.
function buildFrontWindow(block, f, cx, sill, head, halfW, depth) {
  const l = cx - halfW;
  const r = cx + halfW;
  const zBack = -depth;

  // Shaded plastered recess jambs, soffit, and sloped sill (outward-facing CCW).
  block.face(BONE_SHADE, f.at(l, sill, 0), f.at(l, sill, zBack), f.at(l, head, zBack), f.at(l, head, 0));
  block.face(BONE_SHADE, f.at(r, sill, zBack), f.at(r, sill, 0), f.at(r, head, 0), f.at(r, head, zBack));
  block.face(BONE_SOFFIT, f.at(l, head, 0), f.at(l, head, zBack), f.at(r, head, zBack), f.at(r, head, 0));
  block.face(WHITE, f.at(l, sill, zBack), f.at(l, sill, 0), f.at(r, sill, 0), f.at(r, sill, zBack));

  // Projecting crisp white sill lip along bottom of recess.
  f.kit.box(WHITE, cx, sill - 0.032, -depth * 0.42, halfW * 2 + 0.08, 0.064, depth + 0.08);

  // Recessed tinted glass plane (catches vertical sky-to-sill gradient in Block.face).
  const glassZ = zBack + 0.035;
  const pad = 0.055;
  f.quad(GLASS, l + pad, r - pad, sill + pad, head - pad, glassZ);

  // Slim white perimeter frame, central vertical mullion, and 3 horizontal transoms
  // dividing each tall upright window into 4 stacked segmented tiers.
  const frameZ = zBack + 0.065;
  const frameD = 0.065;
  const h = head - sill;
  const midY = (sill + head) / 2;
  f.kit.box(WHITE, l + pad / 2, midY, frameZ, pad, h, frameD);
  f.kit.box(WHITE, r - pad / 2, midY, frameZ, pad, h, frameD);
  f.kit.box(WHITE, cx, sill + pad / 2, frameZ, halfW * 2, pad, frameD);
  f.kit.box(WHITE, cx, head - pad / 2, frameZ, halfW * 2, pad, frameD);
  f.kit.box(WHITE, cx, midY, frameZ + 0.008, 0.044, h - pad * 1.4, frameD * 0.85);
  for (const frac of [0.25, 0.50, 0.75]) {
    const ty = sill + h * frac;
    f.kit.box(WHITE, cx, ty, frameZ + 0.01, halfW * 2 - pad * 1.4, 0.042, frameD * 0.85);
  }
}

// Tall inset black arched entry with deep barrel-vault lining, black-framed
// glass double doors, arched fanlight, threshold steps, and slim blue sign above.
function buildArchedEntry(block, f, floor, bottom, ground) {
  const rx = 1.32;
  const ry = 1.24;
  const springY = 1.68;
  const recess = 0.78;
  const segs = 18;
  const thresholdY = ground(...f.toWorldXZ(0, 0.36)) + 0.045 - floor;
  const sillLo = Math.min(thresholdY - 0.05, -0.62);
  const archPts = [];
  for (let i = 0; i <= segs; i++) {
    const ang = Math.PI * (1 - i / segs);
    archPts.push([rx * Math.cos(ang), springY + ry * Math.sin(ang)]);
  }

  // Bone-white spandrel directly above the arch curve up to window-head line (y = 3.00).
  const spandrelTop = 3.00;
  for (let i = 0; i < segs; i++) {
    const [x0, y0] = archPts[i];
    const [x1, y1] = archPts[i + 1];
    block.face(BONE, f.at(x0, y0, 0), f.at(x1, y1, 0), f.at(x1, spandrelTop, 0), f.at(x0, spandrelTop, 0));
  }

  // Matte-black projecting arch surround / trim frame (0.12 m band).
  const trimW = 0.12;
  const trimZ = 0.036;
  for (const side of [-1, 1]) {
    const xIn = side * rx;
    const xOut = side * (rx + trimW);
    f.kit.box(BLACK, (xIn + xOut) / 2, (sillLo + springY) / 2, trimZ / 2, trimW, springY - sillLo, trimZ);
  }
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI * (1 - i / segs);
    const a1 = Math.PI * (1 - (i + 1) / segs);
    const in0 = [rx * Math.cos(a0), springY + ry * Math.sin(a0)];
    const in1 = [rx * Math.cos(a1), springY + ry * Math.sin(a1)];
    const out0 = [(rx + trimW) * Math.cos(a0), springY + (ry + trimW) * Math.sin(a0)];
    const out1 = [(rx + trimW) * Math.cos(a1), springY + (ry + trimW) * Math.sin(a1)];
    block.face(BLACK, f.at(in0[0], in0[1], trimZ), f.at(in1[0], in1[1], trimZ),
      f.at(out1[0], out1[1], trimZ), f.at(out0[0], out0[1], trimZ));
    block.face(BLACK_EDGE, f.at(out0[0], out0[1], trimZ), f.at(out1[0], out1[1], trimZ),
      f.at(out1[0], out1[1], 0), f.at(out0[0], out0[1], 0));
    block.face(BLACK_EDGE, f.at(in1[0], in1[1], trimZ), f.at(in0[0], in0[1], trimZ),
      f.at(in0[0], in0[1], 0), f.at(in1[0], in1[1], 0));
  }

  // Deep black portal lining: vertical jambs + curved barrel-vault soffit.
  block.face(BLACK, f.at(-rx, sillLo, 0), f.at(-rx, sillLo, -recess),
    f.at(-rx, springY, -recess), f.at(-rx, springY, 0));
  block.face(BLACK, f.at(rx, sillLo, -recess), f.at(rx, sillLo, 0),
    f.at(rx, springY, 0), f.at(rx, springY, -recess));
  for (let i = 0; i < segs; i++) {
    const [x0, y0] = archPts[i];
    const [x1, y1] = archPts[i + 1];
    block.face(i % 2 ? BLACK : BLACK_EDGE, f.at(x0, y0, 0), f.at(x0, y0, -recess),
      f.at(x1, y1, -recess), f.at(x1, y1, 0));
  }

  // Threshold steps inside the recess (bottom tread ends at z = +0.36, within
  // the 0.50 m player collision buffer so walking never clips into steps).
  const stepRise = Math.max(0.12, -thresholdY);
  const stepCount = 4;
  const stepDepth = 0.24;
  const stepStartZ = 0.36;
  const baseDrop = bottom - floor;
  for (let i = 0; i < stepCount; i++) {
    const zFront = stepStartZ - i * stepDepth;
    const zBack = i === stepCount - 1 ? -recess - 0.04 : zFront - stepDepth;
    const topY = i === stepCount - 1 ? 0 : thresholdY + stepRise * (i + 1) / stepCount;
    const h = topY - baseDrop;
    const w = rx * 2 + (i === 0 ? 0.24 : 0);
    f.kit.box(i % 2 ? CONCRETE[0] : CONCRETE[1], 0, baseDrop + h / 2, (zFront + zBack) / 2, w, h, zFront - zBack);
    f.kit.box(JOINT, 0, topY - 0.015, zFront - 0.012, w + 0.01, 0.03, 0.024);
  }

  // Recessed black-framed double glass entry doors and arched fanlight at z = -recess.
  const zDoor = -recess + 0.02;
  const doorTop = 2.18;
  f.quad(BLACK, -rx, rx, 0, springY, -recess);
  for (let i = 0; i < segs; i++) {
    const [x0, y0] = archPts[i];
    const [x1, y1] = archPts[i + 1];
    block.face(GLASS_DEEP, f.at(0, springY, zDoor), f.at(x1, y1, zDoor), f.at(x0, y0, zDoor));
  }
  f.quad(GLASS, -0.88, -0.04, 0.14, doorTop - 0.08, zDoor);
  f.quad(GLASS, 0.04, 0.88, 0.14, doorTop - 0.08, zDoor);
  f.quad(GLASS_DEEP, -rx + 0.07, -0.96, 0.16, doorTop - 0.08, zDoor);
  f.quad(GLASS_DEEP, 0.96, rx - 0.07, 0.16, doorTop - 0.08, zDoor);

  // Black door stiles, mid kick-rails, transom bar, and radial fanlight bars.
  for (const x of [-0.92, 0, 0.92]) {
    f.kit.box(BLACK_EDGE, x, doorTop / 2, zDoor + 0.02, 0.075, doorTop, 0.06);
  }
  for (const y of [0.09, 0.96, doorTop]) {
    f.kit.box(BLACK_EDGE, 0, y, zDoor + 0.02, rx * 2, y === 0.09 ? 0.18 : 0.065, 0.065);
  }
  // Curved fanlight spokes above transom bar.
  for (const frac of [0.22, 0.40, 0.60, 0.78]) {
    const ang = Math.PI * (1 - frac);
    const tx = rx * Math.cos(ang);
    const ty = springY + ry * Math.sin(ang);
    f.kit.beam(BLACK_EDGE, [0, doorTop, zDoor + 0.025], [tx, ty, zDoor + 0.025], 0.036);
  }
  // Brushed-steel vertical push/pull door handles.
  for (const s of [-1, 1]) {
    f.kit.box(STEEL, s * 0.11, 1.12, zDoor + 0.065, 0.028, 0.56, 0.035);
    for (const dy of [-0.22, 0.22]) {
      f.kit.box(STEEL, s * 0.11, 1.12 + dy, zDoor + 0.04, 0.026, 0.026, 0.045);
    }
  }

  // Slim blue horizontal sign mounted directly above the arched entry.
  // Height 0.34 m stays <= 0.35 m so Block.face keeps true flat institutional blue.
  const signY = 3.29;
  const signW = 5.84;
  const signH = 0.34;
  const signD = 0.09;
  f.kit.box(SIGN_BLUE_RIM, 0, signY, signD / 2, signW + 0.08, signH + 0.06, signD);
  f.kit.box(SIGN_BLUE, 0, signY, signD + 0.008, signW, signH, 0.02);
  // Small circular gold/white institutional emblem on the left end of the sign.
  const emblemX = -signW / 2 + 0.28;
  const emblemZ = signD + 0.025;
  for (let i = 0; i < 12; i++) {
    const a0 = i * Math.PI / 6;
    const a1 = (i + 1) * Math.PI / 6;
    block.face(i % 2 ? SIGN_GOLD : WHITE,
      f.at(emblemX, signY, emblemZ),
      f.at(emblemX + 0.105 * Math.cos(a0), signY + 0.105 * Math.sin(a0), emblemZ),
      f.at(emblemX + 0.105 * Math.cos(a1), signY + 0.105 * Math.sin(a1), emblemZ));
  }
  drawSignText(f.kit, 'PHILIPPINE CARABAO CENTER', 0.14, signY, signD + 0.026, 0.052, WHITE);
}

// Modest consistent bone-white windows for unverified side and rear walls.
function buildSideWindows(f, count, floor, wallTop, ground, doorSlot = -1) {
  const usable = f.len - 2.0;
  if (usable < 1.6) return;
  const pitch = usable / count;
  for (let i = 0; i < count; i++) {
    const cx = -usable / 2 + (i + 0.5) * pitch;
    const [wx, wz] = f.toWorldXZ(cx, 0);
    if (i === doorSlot) {
      const doorBase = Math.min(0, ground(wx, wz) + 0.06 - floor);
      const top = Math.min(wallTop - 0.5, 2.24);
      f.kit.box(WHITE, cx, (doorBase + top) / 2, 0.025, 1.18, top - doorBase, 0.05);
      f.kit.box(BONE_SHADE, cx, (doorBase + top) / 2, 0.055, 1.02, top - doorBase - 0.08, 0.03);
      f.kit.box(BLACK_EDGE, cx + 0.38, doorBase + 1.02, 0.085, 0.04, 0.16, 0.04);
      continue;
    }
    const sill = 0.86;
    const head = 2.62;
    const w = Math.min(1.24, pitch * 0.44);
    const midY = (sill + head) / 2;
    f.kit.box(WHITE, cx, midY, 0.025, w + 0.10, head - sill + 0.10, 0.05);
    f.quad(GLASS, cx - w / 2, cx + w / 2, sill, head, 0.055);
    f.kit.box(WHITE, cx, midY, 0.065, 0.042, head - sill, 0.03);
    for (const frac of [0.33, 0.67]) {
      f.kit.box(WHITE, cx, sill + (head - sill) * frac, 0.065, w, 0.038, 0.03);
    }
    f.kit.box(WHITE, cx, sill - 0.04, 0.085, w + 0.14, 0.065, 0.14);
  }
}

// Custom dark navy blue ribbed fascia and watertight shallow metal roof over
// the 6-vertex L-stepped footprint (no template roof helper).
function buildFasciaAndRoof(block, ring, frontFrame, eaveY) {
  const eaveOut = 0.46;
  const fasciaH = 0.72;
  const fasciaTop = eaveY + fasciaH;
  const roofEaveY = fasciaTop - 0.10;
  const ridgeY = roofEaveY + 0.78;
  const eave = offsetRing(ring, eaveOut);
  const innerParapet = offsetRing(ring, eaveOut - 0.10);

  // Wrap soffit, dark navy ribbed fascia, top/bottom flashing, and inner parapet.
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const r0 = ring[i];
    const r1 = ring[j];
    const e0 = eave[i];
    const e1 = eave[j];
    const p0 = innerParapet[i];
    const p1 = innerParapet[j];

    // Downward-facing eave soffit sealing wall top to fascia bottom.
    block.face(BONE_SHADE,
      [r0.x, eaveY, r0.y], [e0.x, eaveY, e0.y],
      [e1.x, eaveY, e1.y], [r1.x, eaveY, r1.y]);

    // Continuous outer dark navy fascia sheet + inner parapet return + top coping.
    const ef = edgeFrame(block, e0, e1, eaveY);
    ef.quad(NAVY, -ef.half, ef.half, 0, fasciaH, 0);
    block.face(NAVY_DARK,
      [e1.x, fasciaTop, e1.y], [e0.x, fasciaTop, e0.y],
      [p0.x, fasciaTop, p0.y], [p1.x, fasciaTop, p1.y]);
    block.face(NAVY,
      [p1.x, roofEaveY, p1.y], [p1.x, fasciaTop, p1.y],
      [p0.x, fasciaTop, p0.y], [p0.x, roofEaveY, p0.y]);

    // Bottom drip trim and top coping lip.
    ef.kit.box(NAVY_DARK, 0, 0.028, 0.032, ef.len + 0.04, 0.056, 0.068);
    ef.kit.box(NAVY_DARK, 0, fasciaH - 0.028, 0.034, ef.len + 0.04, 0.056, 0.072);

    // Vertical standing ribs along the dark navy fascia (~0.24 m pitch).
    const ribCount = Math.max(4, Math.round(ef.len / 0.24));
    const ribStep = ef.len / ribCount;
    const ribW = 0.056;
    const ribD = 0.046;
    const ribLo = 0.056;
    const ribHi = fasciaH - 0.056;
    for (let k = 0; k < ribCount; k++) {
      const rx = -ef.half + (k + 0.5) * ribStep;
      const rl = rx - ribW / 2;
      const rr = rx + ribW / 2;
      ef.quad(NAVY_RIB, rl, rr, ribLo, ribHi, ribD);
      block.face(NAVY_DARK, ef.at(rl, ribLo, 0), ef.at(rl, ribLo, ribD),
        ef.at(rl, ribHi, ribD), ef.at(rl, ribHi, 0));
      block.face(NAVY_DARK, ef.at(rr, ribLo, ribD), ef.at(rr, ribLo, 0),
        ef.at(rr, ribHi, 0), ef.at(rr, ribHi, ribD));
    }
  }

  // Watertight custom shallow hip-and-ridge metal roof over the 6-vertex eave ring.
  // Spine runs NNW-SSE parallel to the long front facade with a collinear mid node
  // aligned to the rear step so every interior edge is shared (zero T-junctions).
  const pt3 = (v, y) => [v.x, y, v.y];
  const [rxN, rzN] = frontFrame.toWorldXZ(8.8, -3.7);
  const [rxS, rzS] = frontFrame.toWorldXZ(-8.6, -4.4);
  const tMid = (8.8 - (-1.0)) / (8.8 - (-8.6));
  const ridgeN = [rxN, ridgeY, rzN];
  const ridgeS = [rxS, ridgeY, rzS];
  const ridgeM = [rxN + (rxS - rxN) * tMid, ridgeY, rzN + (rzS - rzN) * tMid];

  // Identify canonical indices relative to front edge (edge 2 -> vertices 2, 3).
  // In CCW order: e[2]=NNW-front, e[3]=SSE-front, e[4]=SSE-rear, e[5]=step-outer,
  // e[0]=step-inner, e[1]=NNW-rear.
  const e = eave.map(v => pt3(v, roofEaveY));
  const upFace = (color, ...pts) => block.face(color, ...pts);

  // Front long shallow pitch (split cleanly at collinear ridgeM for exact manifold topology).
  upFace(ROOF, e[2], ridgeN, ridgeM);
  upFace(ROOF, e[2], ridgeM, e[3]);
  upFace(ROOF, e[3], ridgeM, ridgeS);
  // NNW & SSE shallow hip triangles.
  upFace(ROOF, e[1], ridgeN, e[2]);
  upFace(ROOF, e[3], ridgeS, e[4]);
  // Rear NNW slope, rear SSE slope, and rear step valley triangle.
  upFace(ROOF, e[0], ridgeM, ridgeN, e[1]);
  upFace(ROOF, e[4], ridgeS, ridgeM, e[5]);
  upFace(ROOF, e[5], ridgeM, e[0]);

  // Standing-seam roof ribs on front and rear pitches + ridge/hip flashing beams.
  const worldKit = modelKit(block, (x, y, z) => [x, y, z]);
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const seamOn = (eA, eB, rA, rB, count) => {
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const p0 = lerp3(eA, eB, t);
      const p1 = lerp3(rA, rB, t);
      worldKit.beam(ROOF_SEAM, [p0[0], p0[1] + 0.025, p0[2]], [p1[0], p1[1] + 0.025, p1[2]], 0.045);
    }
  };
  seamOn(e[2], e[3], ridgeN, ridgeS, 24);
  seamOn(e[0], e[1], ridgeM, ridgeN, 12);
  seamOn(e[4], e[5], ridgeS, ridgeM, 11);
  for (const [a, b] of [[ridgeN, ridgeS], [e[2], ridgeN], [e[1], ridgeN], [e[3], ridgeS], [e[4], ridgeS], [e[5], ridgeM]]) {
    worldKit.beam(ROOF_SEAM, [a[0], a[1] + 0.035, a[2]], [b[0], b[1] + 0.035, b[2]], 0.095);
  }
}

// Clipped ball bush topiary grounded on local terrain with dark soil ring.
function buildBallBush(block, f, ground, x, z, radius, height, seed) {
  const [wx, wz] = f.toWorldXZ(x, z);
  const gy = ground(wx, wz);
  const k = modelKit(block, (lx, ly, lz) => {
    const [px, pz] = f.toWorldXZ(x + lx, z + lz);
    return [px, gy + ly, pz];
  });

  // Low soil mound + stem tucked below grade so zero gap shows on the slope.
  k.cyl(SOIL, 0, -0.02, 0, radius * 0.78, 0.14);
  k.cyl(0x4b3828, 0, 0.14, 0, 0.065, 0.30);

  // Multi-tier faceted clipped sphere with slight organic foliage variation.
  const segs = 10;
  const tiers = [
    { y: 0.14, r: radius * 0.56 },
    { y: 0.14 + height * 0.28, r: radius * 0.96 },
    { y: 0.14 + height * 0.58, r: radius * 1.00 },
    { y: 0.14 + height * 0.84, r: radius * 0.68 },
  ];
  const rings = tiers.map((t, ti) => Array.from({ length: segs }, (_, i) => {
    const a = (i / segs) * Math.PI * 2 + ti * 0.21;
    const wob = 1 + 0.045 * Math.sin(i * 3.1 + seed * 1.7 + ti);
    const dy = 0.02 * Math.cos(i * 2.3 + seed + ti * 2);
    return [t.r * wob * Math.cos(a), t.y + dy, -t.r * wob * Math.sin(a)];
  }));
  const bot = [0, 0.08, 0];
  const top = [0, 0.14 + height, 0];
  const emit = (c, ...pts) => block.face(c, ...pts.map(([lx, ly, lz]) => {
    const [px, pz] = f.toWorldXZ(x + lx, z + lz);
    return [px, gy + ly, pz];
  }));

  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    emit(BUSH_SHADES[0], bot, rings[0][j], rings[0][i]);
    for (let t = 0; t < rings.length - 1; t++) {
      const shade = BUSH_SHADES[Math.min(3, t + ((i + seed) % 2))];
      emit(shade, rings[t][i], rings[t][j], rings[t + 1][j], rings[t + 1][i]);
    }
    emit(BUSH_SHADES[2 + ((i + seed) % 2)], rings[rings.length - 1][i], rings[rings.length - 1][j], top);
  }
}

// Freestanding royal-blue institutional wayfinder beside the concrete approach.
function buildBlueWayfinder(block, f, ground, x, z) {
  const [wx, wz] = f.toWorldXZ(x, z);
  const gy = ground(wx, wz);
  const k = modelKit(block, (lx, ly, lz) => {
    const [px, pz] = f.toWorldXZ(x + lx, z + lz);
    return [px, gy + ly, pz];
  });

  // Concrete footing pad buried into grade + dark navy base collar.
  k.box(PLINTH, 0, -0.06, 0, 1.18, 0.32, 0.44);
  k.box(NAVY, 0, 0.19, 0, 1.04, 0.18, 0.30);

  // Twin dark-navy structural posts flanking the blue wayfinder panel.
  for (const s of [-1, 1]) {
    k.box(NAVY_DARK, s * 0.46, 1.18, 0, 0.072, 2.02, 0.082);
  }
  k.box(NAVY_DARK, 0, 2.18, 0, 1.00, 0.065, 0.095);

  // Stacked blue enamel sign tiers (each <= 0.34 m tall so Block.face keeps true flat blue).
  for (let tier = 0; tier < 4; tier++) {
    const ty = 0.72 + tier * 0.34;
    k.box(SIGN_BLUE, 0, ty, 0, 0.85, 0.336, 0.068);
  }
  // White top accent bar, gold badge, "PCC" header, and wayfinding bars on both faces.
  for (const dir of [1, -1]) {
    const faceKit = dir > 0 ? k : modelKit(block, (lx, ly, lz) => {
      const [px, pz] = f.toWorldXZ(x - lx, z - lz);
      return [px, gy + ly, pz];
    });
    faceKit.box(WHITE, 0, 1.98, 0.042, 0.78, 0.042, 0.014);
    faceKit.box(SIGN_GOLD, -0.26, 1.76, 0.042, 0.16, 0.16, 0.016);
    drawSignText(faceKit, 'PCC', 0.10, 1.76, 0.048, 0.045, WHITE);
    for (let row = 0; row < 4; row++) {
      const ry = 1.44 - row * 0.22;
      const barW = 0.56 - (row % 2) * 0.10;
      faceKit.box(WHITE, -0.06, ry, 0.042, barW, 0.036, 0.012);
      faceKit.box(SIGN_GOLD, 0.31, ry, 0.042, 0.08, 0.036, 0.014);
    }
  }
}

// Square concrete gatepost with dark navy foot, chamfered collar, and stepped cap.
function buildGatepost(block, f, ground, x, z, main = true) {
  const [wx, wz] = f.toWorldXZ(x, z);
  const gy = ground(wx, wz);
  const k = modelKit(block, (lx, ly, lz) => {
    const [px, pz] = f.toWorldXZ(x + lx, z + lz);
    return [px, gy + ly, pz];
  });

  const shaftW = main ? 0.56 : 0.42;
  const footW = main ? 0.64 : 0.48;
  const footTop = main ? 0.58 : 0.44;
  const shaftTop = main ? 2.18 : 1.56;
  const bury = -0.35;

  // Navy foot buried cleanly into slope + collar band.
  k.box(NAVY, 0, (bury + footTop) / 2, 0, footW, footTop - bury, footW);
  k.box(NAVY_RIB, 0, footTop + 0.03, 0, footW - 0.03, 0.06, footW - 0.03);

  // Square light concrete shaft with subtle recessed front/back shadow reveal.
  const shaftH = shaftTop - (footTop + 0.06);
  k.box(POST_SHAFT, 0, footTop + 0.06 + shaftH / 2, 0, shaftW, shaftH, shaftW);
  if (main) {
    for (const dir of [-1, 1]) {
      k.box(POST_CAP, 0, footTop + 0.06 + shaftH / 2, dir * (shaftW / 2 + 0.008), shaftW * 0.66, shaftH - 0.24, 0.016);
    }
  }

  // Stepped concrete cap with dark navy neck trim.
  k.box(NAVY_DARK, 0, shaftTop + 0.03, 0, shaftW + 0.06, 0.06, shaftW + 0.06);
  k.box(POST_CAP, 0, shaftTop + 0.11, 0, shaftW + 0.12, 0.10, shaftW + 0.12);
  k.box(POST_SHAFT, 0, shaftTop + 0.185, 0, shaftW - 0.04, 0.05, shaftW - 0.04);
}

// One open dark square-grid swing gate leaf hinged to the inner face of its
// driveway pier, swung ~78 deg open inward (estimated 12 deg inward from -Z)
// so both leaves read partly open from street and walking views while keeping
// the central drive clear (>= 3.84 m between tips) and staying within the
// existing walk-sites.js leaf collider envelope (no standable point overlaps).
function buildOpenMeshGateLeaf(block, f, ground, side, hingeX, hingeZ) {
  const [wx, wz] = f.toWorldXZ(hingeX, hingeZ);
  const gy = ground(wx, wz);
  // Swing inward (-Z) and slightly toward the driveway centerline (-side * +X)
  // so neither leaf hides edge-on behind its driveway pier.
  const inwardRad = 12 * Math.PI / 180;
  const dirX = -side * Math.sin(inwardRad);
  const dirZ = -Math.cos(inwardRad);
  const perpX = -dirZ;
  const perpZ = dirX;

  const k = modelKit(block, (u, y, t) => {
    const lx = hingeX + dirX * u + perpX * t;
    const lz = hingeZ + dirZ * u + perpZ * t;
    const [px, pz] = f.toWorldXZ(lx, lz);
    return [px, gy + y, pz];
  });

  const leafW = 2.26;
  const botY = 0.20;
  const topY = 2.02;
  const midY = (botY + topY) / 2;
  const frame = 0.068;

  // Heavy steel hinge barrels + straps anchored to the inner face of the pier.
  const postKit = modelKit(block, (lx, ly, lz) => {
    const [px, pz] = f.toWorldXZ(hingeX + lx, hingeZ + lz);
    return [px, gy + ly, pz];
  });
  for (const hy of [0.46, 1.72]) {
    k.cyl(BLACK_EDGE, -0.02, hy, 0, 0.034, 0.12);
    k.box(STEEL, -0.02, hy, 0, 0.024, 0.15, 0.024);
    postKit.box(BLACK_EDGE, side * 0.02, hy, 0, 0.06, 0.055, 0.042);
  }

  // Tubular dark perimeter frame + horizontal center rail + latch bar at free end.
  k.box(BLACK, leafW / 2, botY, 0, leafW, frame, frame);
  k.box(BLACK, leafW / 2, topY, 0, leafW, frame, frame);
  k.box(BLACK, leafW / 2, midY, 0, leafW, frame * 0.76, frame * 0.80);
  k.box(BLACK, frame / 2, midY, 0, frame, topY - botY, frame);
  k.box(BLACK, leafW - frame / 2, midY, 0, frame, topY - botY, frame);
  k.box(BLACK_EDGE, leafW + 0.025, midY - 0.10, 0, 0.04, 0.24, 0.034);

  // Legible dark square-grid infill (~0.20 m x 0.19 m cells, 2.6 cm bars).
  const cols = 11;
  const rows = 9;
  const bar = 0.026;
  for (let i = 1; i < cols; i++) {
    const u = (leafW - frame) * i / cols + frame / 2;
    k.box(i % 2 ? BLACK : BLACK_EDGE, u, midY, 0, bar, topY - botY - frame, bar);
  }
  for (let j = 1; j < rows; j++) {
    const y = botY + (topY - botY) * j / rows;
    if (Math.abs(y - midY) < 0.075) continue;
    k.box(j % 2 ? BLACK : BLACK_EDGE, leafW / 2, y, 0, leafW - frame, bar, bar);
  }
}

// Ground-following slab / curb helper along local (x, z) coordinates.
function addGroundQuad(block, f, ground, color, x0, x1, z0, z1, lift0, lift1 = lift0) {
  const p = (x, z, lift) => {
    const [wx, wz] = f.toWorldXZ(x, z);
    return [wx, ground(wx, wz) + lift, wz];
  };
  // Upward-facing quad: in right-handed (X right, Z out), CCW from above is (x0,z0)-(x0,z1)-(x1,z1)-(x1,z0).
  block.face(color, p(x0, z0, lift0), p(x0, z1, lift1), p(x1, z1, lift1), p(x1, z0, lift0));
}

function addCurbRun(block, f, ground, x0, z0, x1, z1, width, height) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const segs = Math.max(2, Math.ceil(len / 1.5));
  const px = (-dz / len) * (width / 2);
  const pz = (dx / len) * (width / 2);
  const pt = (x, z, lift) => {
    const [wx, wz] = f.toWorldXZ(x, z);
    return [wx, ground(wx, wz) + lift, wz];
  };
  const bury = -0.18;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const ax = x0 + dx * t0;
    const az = z0 + dz * t0;
    const bx = x0 + dx * t1;
    const bz = z0 + dz * t1;
    const l0 = pt(ax + px, az + pz, height);
    const r0 = pt(ax - px, az - pz, height);
    const l1 = pt(bx + px, bz + pz, height);
    const r1 = pt(bx - px, bz - pz, height);
    const lb0 = pt(ax + px, az + pz, bury);
    const rb0 = pt(ax - px, az - pz, bury);
    const lb1 = pt(bx + px, bz + pz, bury);
    const rb1 = pt(bx - px, bz - pz, bury);
    block.face(YELLOW_CURB, l0, l1, r1, r0);
    block.face(YELLOW_CURB_SHADE, lb0, lb1, l1, l0);
    block.face(YELLOW_CURB, rb1, rb0, r0, r1);
    if (i === 0) block.face(YELLOW_CURB_SHADE, rb0, lb0, l0, r0);
    if (i === segs - 1) block.face(YELLOW_CURB_SHADE, lb1, rb1, r1, l1);
  }
}

// Dark green masonry return wall following local terrain with recessed panels,
// concrete coping, and front yellow curb.
function buildDarkGreenReturn(block, f, ground, x0, z0, x1, z1, curbOnFront = true) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const bays = Math.max(1, Math.round(len / 2.0));
  const ux = dx / len;
  const uz = dz / len;
  const thick = 0.24;
  const nx = -uz;
  const nz = ux;
  const wallH = 1.24;
  const bury = -0.35;
  const pt = (x, z, yOff) => {
    const [wx, wz] = f.toWorldXZ(x, z);
    return [wx, ground(wx, wz) + yOff, wz];
  };

  for (let i = 0; i < bays; i++) {
    const ax = x0 + dx * i / bays;
    const az = z0 + dz * i / bays;
    const bx = x0 + dx * (i + 1) / bays;
    const bz = z0 + dz * (i + 1) / bays;
    const h = thick / 2;
    const f0 = pt(ax + nx * h, az + nz * h, wallH);
    const f1 = pt(bx + nx * h, bz + nz * h, wallH);
    const b0 = pt(ax - nx * h, az - nz * h, wallH);
    const b1 = pt(bx - nx * h, bz - nz * h, wallH);
    const fb0 = pt(ax + nx * h, az + nz * h, bury);
    const fb1 = pt(bx + nx * h, bz + nz * h, bury);
    const bb0 = pt(ax - nx * h, az - nz * h, bury);
    const bb1 = pt(bx - nx * h, bz - nz * h, bury);

    // Main dark green masonry faces + coping top.
    block.face(RETURN_GREEN, fb0, fb1, f1, f0);
    block.face(RETURN_GREEN, bb1, bb0, b0, b1);
    block.face(POST_CAP, f0, f1, b1, b0);
    if (i === 0) block.face(RETURN_GREEN_DARK, bb0, fb0, f0, b0);
    if (i === bays - 1) block.face(RETURN_GREEN_DARK, fb1, bb1, b1, f1);

    // Recessed darker green panel band on outer face + slim concrete coping lip.
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const bayLen = len / bays;
    const [mwx, mwz] = f.toWorldXZ(mx, mz);
    const mgy = ground(mwx, mwz);
    const pk = modelKit(block, (s, y, d) => {
      const [px, pz] = f.toWorldXZ(mx + ux * s + nx * d, mz + uz * s + nz * d);
      return [px, mgy + y, pz];
    });
    pk.box(POST_CAP, 0, wallH + 0.04, 0, bayLen + 0.02, 0.08, thick + 0.07);
    pk.box(RETURN_GREEN_DARK, 0, 0.66, 0, bayLen - 0.36, 0.72, thick + 0.03);
    if (i > 0) {
      const [pwx, pwz] = f.toWorldXZ(ax, az);
      const pgy = ground(pwx, pwz);
      const pil = modelKit(block, (s, y, d) => {
        const [px, pz] = f.toWorldXZ(ax + ux * s + nx * d, az + uz * s + nz * d);
        return [px, pgy + y, pz];
      });
      pil.box(RETURN_GREEN_DARK, 0, (bury + wallH + 0.06) / 2, 0, 0.22, wallH + 0.06 - bury, thick + 0.08);
    }
  }

  if (curbOnFront) {
    // Yellow curb running directly along the outer foot of the dark green return.
    addCurbRun(block, f, ground, x0 + nx * 0.22, z0 + nz * 0.22, x1 + nx * 0.22, z1 + nz * 0.22, 0.22, 0.16);
  }
}

// Short light concrete return wall adjoining the left driveway pier (IMG-0266,
// estimated 2.14 m span aligned to existing walk-sites.js perimeter collider).
function buildLeftConcreteReturn(block, f, ground, x0, z0, x1, z1, curbOnFront = true) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const thick = 0.26;
  const nx = -uz;
  const nz = ux;
  const wallH = 1.24;
  const bury = -0.35;
  const pt = (x, z, yOff) => {
    const [wx, wz] = f.toWorldXZ(x, z);
    return [wx, ground(wx, wz) + yOff, wz];
  };

  const h = thick / 2;
  const f0 = pt(x0 + nx * h, z0 + nz * h, wallH);
  const f1 = pt(x1 + nx * h, z1 + nz * h, wallH);
  const b0 = pt(x0 - nx * h, z0 - nz * h, wallH);
  const b1 = pt(x1 - nx * h, z1 - nz * h, wallH);
  const fb0 = pt(x0 + nx * h, z0 + nz * h, bury);
  const fb1 = pt(x1 + nx * h, z1 + nz * h, bury);
  const bb0 = pt(x0 - nx * h, z0 - nz * h, bury);
  const bb1 = pt(x1 - nx * h, z1 - nz * h, bury);

  // Light concrete masonry wall body matching the driveway pier shaft.
  block.face(POST_SHAFT, fb0, fb1, f1, f0);
  block.face(POST_SHAFT, bb1, bb0, b0, b1);
  block.face(POST_CAP, f0, f1, b1, b0);
  block.face(BONE_SHADE, bb0, fb0, f0, b0);
  block.face(BONE_SHADE, fb1, bb1, b1, f1);

  const mx = (x0 + x1) / 2;
  const mz = (z0 + z1) / 2;
  const [mwx, mwz] = f.toWorldXZ(mx, mz);
  const mgy = ground(mwx, mwz);
  const pk = modelKit(block, (s, y, d) => {
    const [px, pz] = f.toWorldXZ(mx + ux * s + nx * d, mz + uz * s + nz * d);
    return [px, mgy + y, pz];
  });
  // Grounded concrete base plinth, subtle recessed panel reveal, and coping cap.
  pk.box(PLINTH, 0, (bury + 0.30) / 2, 0, len + 0.02, 0.30 - bury, thick + 0.05);
  pk.box(BONE_SHADE, 0, 0.72, 0, len - 0.34, 0.64, thick + 0.024);
  pk.box(POST_CAP, 0, wallH + 0.045, 0, len + 0.04, 0.09, thick + 0.08);

  // Stepped concrete transition pilaster cleanly separating the short left
  // concrete return from the outer dark green compound wall.
  const [pwx, pwz] = f.toWorldXZ(x0, z0);
  const pgy = ground(pwx, pwz);
  const pil = modelKit(block, (s, y, d) => {
    const [px, pz] = f.toWorldXZ(x0 + ux * s + nx * d, z0 + uz * s + nz * d);
    return [px, pgy + y, pz];
  });
  pil.box(PLINTH, 0, (bury + 0.34) / 2, 0, 0.30, 0.34 - bury, thick + 0.10);
  pil.box(POST_SHAFT, 0, (0.34 + wallH + 0.08) / 2, 0, 0.26, wallH + 0.08 - 0.34, thick + 0.08);
  pil.box(POST_CAP, 0, wallH + 0.125, 0, 0.32, 0.09, thick + 0.13);

  if (curbOnFront) {
    addCurbRun(block, f, ground, x0 + nx * 0.22, z0 + nz * 0.22, x1 + nx * 0.22, z1 + nz * 0.22, 0.22, 0.16);
  }
}

// Jointed concrete approach drive, entry apron, yellow curbs, open dark
// square-grid double gateway, square concrete gateposts with navy foot,
// short left concrete return, dark green returns, blue wayfinder, and bushes.
function buildForecourt(block, f, ground) {
  const gateZ = 10.50;
  const driveHalf = 2.30;
  const approachEndZ = 16.50;

  // Jointed concrete approach flush with terrain (ground + 0.045 m) so walking
  // through the open gateway stays completely smooth and unblocked.
  const zRows = [0.02, 1.40, 2.60, 4.10, 5.60, 7.10, 8.60, 10.10, 11.60, 13.20, 14.85, approachEndZ];
  const halfAt = z => (z <= 2.4 ? 2.68 : z <= 11.6 ? driveHalf : driveHalf + (z - 11.6) * 0.11);
  const cols = 3;
  const skirtPt = (x, z, lift) => {
    const [wx, wz] = f.toWorldXZ(x, z);
    return [wx, ground(wx, wz) + lift, wz];
  };

  for (let r = 0; r < zRows.length - 1; r++) {
    const z0 = zRows[r];
    const z1 = zRows[r + 1];
    const hw0 = halfAt(z0);
    const hw1 = halfAt(z1);
    for (let c = 0; c < cols; c++) {
      const f0 = c / cols;
      const f1 = (c + 1) / cols;
      const a0 = -hw0 + 2 * hw0 * f0;
      const a1 = -hw0 + 2 * hw0 * f1;
      const b0 = -hw1 + 2 * hw1 * f0;
      const b1 = -hw1 + 2 * hw1 * f1;
      const lift = 0.045;
      const color = CONCRETE[(r * 2 + c) % CONCRETE.length];
      block.face(color, skirtPt(a0, z0, lift), skirtPt(b0, z1, lift),
        skirtPt(b1, z1, lift), skirtPt(a1, z0, lift));
      // Subtle dark expansion joint line along far transverse seam.
      if (r < zRows.length - 2) {
        const zj = z1 - 0.035;
        const hwj = halfAt(zj);
        const j0 = -hwj + 2 * hwj * f0;
        const j1 = -hwj + 2 * hwj * f1;
        block.face(JOINT, skirtPt(j0, zj, lift + 0.004), skirtPt(b0, z1, lift + 0.004),
          skirtPt(b1, z1, lift + 0.004), skirtPt(j1, zj, lift + 0.004));
      }
    }
    // Concrete slab side skirts tucked into grade so slopes never reveal gaps.
    block.face(JOINT, skirtPt(-hw0, z0, 0.045), skirtPt(-hw0, z0, -0.14),
      skirtPt(-hw1, z1, -0.14), skirtPt(-hw1, z1, 0.045));
    block.face(JOINT, skirtPt(hw1, z1, 0.045), skirtPt(hw1, z1, -0.14),
      skirtPt(hw0, z0, -0.14), skirtPt(hw0, z0, 0.045));
  }
  // Far end lip skirt of concrete approach.
  const endHW = halfAt(approachEndZ);
  block.face(JOINT, skirtPt(-endHW, approachEndZ, 0.045), skirtPt(-endHW, approachEndZ, -0.14),
    skirtPt(endHW, approachEndZ, -0.14), skirtPt(endHW, approachEndZ, 0.045));

  // Low concrete foundation walk edging the clipped ball bush beds along the facade.
  for (const side of [-1, 1]) {
    const xIn = side * 2.68;
    const xOut = side * (f.half - 0.15);
    const xl = Math.min(xIn, xOut);
    const xr = Math.max(xIn, xOut);
    addGroundQuad(block, f, ground, CONCRETE[1], xl, xr, 0.02, 0.52, 0.045);
    addCurbRun(block, f, ground, xl, 1.58, xr, 1.58, 0.14, 0.10);
  }

  // Yellow curbs bordering both sides of the concrete approach (inside & outside gate).
  for (const side of [-1, 1]) {
    addCurbRun(block, f, ground, side * 2.40, 2.50, side * 2.40, gateZ - 0.34, 0.20, 0.14);
    addCurbRun(block, f, ground, side * 2.46, gateZ + 0.34, side * 2.96, approachEndZ - 0.15, 0.20, 0.14);
  }

  // Main square concrete gateposts with dark navy feet flanking the 4.80 m clear drive.
  const postX = 2.68;
  for (const side of [-1, 1]) {
    buildGatepost(block, f, ground, side * postX, gateZ, true);
    buildOpenMeshGateLeaf(block, f, ground, side, side * (postX - 0.29), gateZ - 0.06);
  }

  // Short concrete return adjoining the left driveway pier (IMG-0266, estimated
  // 2.14 m span) transitioning into the dark green perimeter wall so existing
  // walk-sites.js colliders and outer piers remain matched without drift.
  const outerX = 9.60;
  const leftConcreteEndX = -5.10;
  buildLeftConcreteReturn(block, f, ground, leftConcreteEndX, gateZ, -(postX + 0.28), gateZ, true);
  buildDarkGreenReturn(block, f, ground, -(outerX - 0.21), gateZ, leftConcreteEndX, gateZ, true);
  buildDarkGreenReturn(block, f, ground, postX + 0.28, gateZ, outerX - 0.21, gateZ, true);
  for (const side of [-1, 1]) {
    buildGatepost(block, f, ground, side * outerX, gateZ, false);
    // Short inward compound return wing at each outer pier.
    const zBack = gateZ - 3.20;
    if (side < 0) {
      buildDarkGreenReturn(block, f, ground, -outerX, zBack, -outerX, gateZ - 0.21, false);
    } else {
      buildDarkGreenReturn(block, f, ground, outerX, gateZ - 0.21, outerX, zBack, false);
    }
  }

  // Freestanding blue wayfinder on the right lawn beside the concrete approach.
  buildBlueWayfinder(block, f, ground, 3.45, 4.95);

  // Clipped ball bushes lining both flanks of the bone-white facade + entry accents.
  const bushXs = [-11.35, -9.45, -7.55, -5.65, -3.75, 3.75, 5.65, 7.55, 9.45, 11.35];
  bushXs.forEach((bx, idx) => {
    const r = 0.43 + (idx % 3) * 0.028;
    const h = 0.78 + ((idx + 1) % 3) * 0.055;
    buildBallBush(block, f, ground, bx, 1.04, r, h, idx + 3);
  });
  // Two slightly fuller accent ball bushes framing the inside of the gateway returns.
  buildBallBush(block, f, ground, -4.15, gateZ - 1.05, 0.50, 0.90, 21);
  buildBallBush(block, f, ground, 4.15, gateZ - 1.05, 0.50, 0.90, 29);
}

export function carabaoCenter(spec) {
  if (!spec?.building || spec.building.id !== TARGET_ID) return false;
  const { block, ring, floor, bottom, ground } = spec;
  if (!Array.isArray(ring) || ring.length < 4) return false;

  // Locate the straight 25.374 m ENE front edge (index 2 in normalized CCW ring).
  let frontIdx = 0;
  let maxLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const len = ring[i].distanceTo(ring[(i + 1) % ring.length]);
    if (len > maxLen) {
      maxLen = len;
      frontIdx = i;
    }
  }

  const wallH = 3.80;
  const baseDrop = bottom - floor;
  const front = edgeFrame(block, ring[frontIdx], ring[(frontIdx + 1) % ring.length], floor);

  // 1. Custom front bone-white facade (no template wall) with 8 upright recessed
  //    segmented white-framed windows and central tall inset black arched entry.
  const winCenters = [-10.95, -8.60, -6.25, -3.90, 3.90, 6.25, 8.60, 10.95];
  const winHalfW = 0.65;
  const winSill = 0.66;
  const winHead = 3.00;
  const winDepth = 0.26;
  const archHalf = 1.32;

  // Exposed concrete plinth + bone-white base bands left & right of central entry.
  front.quad(PLINTH, -front.half, -archHalf, baseDrop, 0, 0);
  front.quad(PLINTH, archHalf, front.half, baseDrop, 0, 0);
  front.quad(PLINTH_TRIM, -front.half, -archHalf, -0.06, 0.04, 0.015);
  front.quad(PLINTH_TRIM, archHalf, front.half, -0.06, 0.04, 0.015);
  front.quad(BONE, -front.half, -archHalf, 0, winSill, 0);
  front.quad(BONE, archHalf, front.half, 0, winSill, 0);

  // Continuous upper bone-white wall above window heads and arch spandrel.
  front.quad(BONE, -front.half, front.half, winHead, wallH, 0);

  // Solid bone-white piers between outer corners, window recesses, and arched entry.
  const gaps = [
    ...winCenters.map(c => [c - winHalfW, c + winHalfW]),
    [-archHalf, archHalf],
  ].sort((a, b) => a[0] - b[0]);
  let cursor = -front.half;
  for (const [gl, gr] of gaps) {
    if (gl > cursor + 1e-4) front.quad(BONE, cursor, gl, winSill, winHead, 0);
    cursor = gr;
  }
  if (front.half > cursor + 1e-4) front.quad(BONE, cursor, front.half, winSill, winHead, 0);

  // Build the 8 upright recessed segmented white-framed windows + tall arched entry.
  for (const cx of winCenters) {
    buildFrontWindow(block, front, cx, winSill, winHead, winHalfW, winDepth);
  }
  buildArchedEntry(block, front, floor, bottom, ground);

  // 2. Custom side and rear bone-white walls preserving all 6 exact mapped corners.
  for (let i = 0; i < ring.length; i++) {
    if (i === frontIdx) continue;
    const side = edgeFrame(block, ring[i], ring[(i + 1) % ring.length], floor);
    side.quad(PLINTH, -side.half, side.half, baseDrop, 0, 0);
    side.quad(PLINTH_TRIM, -side.half, side.half, -0.06, 0.04, 0.015);
    side.quad(BONE, -side.half, side.half, 0, wallH, 0);
    if (side.len > 11.0) {
      const isNorthRear = side.len > 12.6;
      buildSideWindows(side, 4, floor, wallH, ground, isNorthRear ? 1 : -1);
    } else if (side.len > 6.5) {
      buildSideWindows(side, 2, floor, wallH, ground);
    }
  }

  // 3. Dark navy blue ribbed fascia and watertight shallow custom metal roof.
  buildFasciaAndRoof(block, ring, front, floor + wallH);

  // 4. Concrete approach, yellow curb, open black square mesh double gateway,
  //    square concrete gateposts with navy foot, dark green return, blue
  //    wayfinder, and clipped ball bushes.
  buildForecourt(block, front, ground);

  return true;
}
