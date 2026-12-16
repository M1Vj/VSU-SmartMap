import * as THREE from 'three';
import {kineticsFloor} from './walk-sites.js';

const IHK_ID = 'b-191787002';

// Sunlit tropical campus palette matched to the MeshLambertMaterial batch.
// Neutral greys & silvers avoid Block.face sky-sheen glass rule (b > 1.4*r && g > 1.25*r).
const wall = 0xf0eadb;
const wallShade = 0xe1dac9;
const plinth = 0x9b9588;
const cream = 0xf4ecd8;
const creamSoffit = 0xe3dac4;
const creamTop = 0xd8d0bc;
const creamTrim = 0xc8bfa9;
const concrete = 0xd4cfc2;
const concreteEdge = 0xe6e1d5;
const concreteDark = 0xb3aea0;

const silverPanels = [0xc2c6c9, 0xb6bbc0, 0xccd0d3, 0xaeb3b7, 0xbcc0c4, 0xb0b5b9];
const ribDark = 0x7a8085;
const ribLight = 0xdbe0e3;
const fascia = 0x4b5054;
const soffit = 0xe6e0d2;
const soffitShade = 0xc9c3b5;
const ridgeCap = 0x8c9297;

// Tall thin dark grey blade walls flanking the steep central silver roof.
const bladeDark = 0x45494c;
const bladeFace = 0x52575b;
const bladeDeep = 0x363a3d;
const bladeCoping = 0x6b7176;

// Dark glazing satisfies Block.face sky-sheen rule (b > 1.4*r && g > 1.25*r);
// structural dark metals & shaded concrete stay neutral so they avoid glass shading.
const darkGlass = 0x1d2f3a;
const winFrame = 0x2c3133;
const breezeWall = 0x5e6366;
const breezeMid = 0x82878a;
const breezeCeil = 0x454a4d;
const breezeFloor = 0x8d8c86;
const breezeSunWall = 0xe5e2d8;
const breezeSunFloor = 0xd4d2c9;
const lightBeyond = 0xf6f4ea;
const gateMetal = 0x262a2c;
const gateHighlight = 0x454a4d;

const skyBlue = 0xa6d2ea;
const skyBlueShade = 0x90bdd6;
const skyBlueCap = 0xc8e4f3;
const soil = 0x4c3d2f;
const walkA = 0xc8c5ba;
const walkB = 0xbdbab0;
const walkCurb = 0x9a978d;
const hedgeShades = [0x9ec936, 0xadd442, 0x8eb82c, 0xb8dc4e, 0x84ae28];
const hedgeBase = 0x5d7f1f;
const spikyShades = [0xc4df44, 0xd4e859, 0x9ac434, 0x77a028];

const monumentBody = 0x863b2b;
const monumentStoneAlt = 0x7b3425;
const monumentDark = 0x5e271b;
const monumentCap = 0x994a38;
const monumentPlinth = 0x8c8579;
const letterPale = 0xf5f0e2;
const letterSide = 0xd6cfc0;
const sealInner = 0x6f2f21;

const poleGrey = 0x7f868b;
const poleLight = 0xa9b0b5;
const poleBase = 0x8f8c84;

// Build a local left-to-right elevation frame on a CCW ring edge (a -> b).
// Seen from outside facing the wall, u increases left-to-right (b -> a),
// y is world elevation, and positive d projects outward toward the viewer.
function makeFrame(block, a, b) {
  const width = a.distanceTo(b);
  const ux = (a.x - b.x) / width;
  const uz = (a.y - b.y) / width;
  const nx = -uz;
  const nz = ux;
  const at = (u, y, d = 0) => [b.x + ux * u + nx * d, y, b.y + uz * u + nz * d];

  function quad(color, p0, p1, p2, p3) {
    block.face(color, p0, p1, p2, p3);
  }

  function panel(color, l, r, lo, hi, d = 0) {
    quad(color, at(l, lo, d), at(r, lo, d), at(r, hi, d), at(l, hi, d));
  }

  // Solid axis-aligned box in local (u, y, d) with consistent outward normals.
  // front > back (front faces viewer along +d).
  function box(color, l, r, lo, hi, front, back, colors = {}) {
    const cFront = colors.front ?? color;
    const cBack = colors.back ?? color;
    const cSide = colors.side ?? color;
    const cTop = colors.top ?? color;
    const cBot = colors.bottom ?? color;
    const p = at(l, lo, front), q = at(r, lo, front), s = at(r, hi, front), t = at(l, hi, front);
    const v = at(l, lo, back), w = at(r, lo, back), x = at(r, hi, back), z = at(l, hi, back);
    quad(cFront, p, q, s, t);
    if (!colors.noBack) quad(cBack, w, v, z, x);
    quad(cSide, v, p, t, z);
    quad(cSide, q, w, x, s);
    quad(cTop, t, s, x, z);
    quad(cBot, v, w, q, p);
  }

  // Extrude a 2D polygon in the (u, y) plane from back to front (front > back).
  // Points must be ordered CCW in (u, y) so front face normal points along +d.
  function extrudeUY(frontColor, sideColor, pts, front, back, noBack = false) {
    const fPts = pts.map(([u, y]) => at(u, y, front));
    const bPts = pts.map(([u, y]) => at(u, y, back));
    block.face(frontColor, ...fPts);
    if (!noBack) block.face(sideColor, ...bPts.slice().reverse());
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      quad(sideColor, bPts[i], bPts[j], fPts[j], fPts[i]);
    }
  }

  // Extrude a 2D polygon in the (d, y) profile plane from uLeft to uRight (uRight > uLeft).
  // Points must be ordered CCW in (d, y) so left face points -u and right face points +u.
  function extrudeDY(sideColor, edgeColor, pts, uLeft, uRight, rightSideColor = sideColor) {
    const lPts = pts.map(([d, y]) => at(uLeft, y, d));
    const rPts = pts.map(([d, y]) => at(uRight, y, d));
    // In our right-handed frame (+u, +y, +d), (+d) x (+y) = -u, so CCW in (d, y)
    // faces -u (left outer face) and reversed faces +u (right outer face).
    block.face(sideColor, ...lPts);
    block.face(rightSideColor, ...rPts.slice().reverse());
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      quad(edgeColor, lPts[j], lPts[i], rPts[i], rPts[j]);
    }
  }

  // Tapered cylinder around vertical axis at (u, d) from y0 to y1.
  function cyl(color, u, d, y0, y1, r0, r1, sides = 12, capTop = true) {
    const ringAt = (y, r) => Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return at(u + r * Math.cos(a), y, d + r * Math.sin(a));
    });
    const bot = ringAt(y0, r0);
    const top = ringAt(y1, r1);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      quad(color, bot[i], top[i], top[j], bot[j]);
    }
    if (capTop) {
      const c = at(u, y1, d);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        block.face(color, c, top[j], top[i]);
      }
    }
  }

  // Square-section strut/bar between two local points p0 and p1.
  function strut(color, p0, p1, thick) {
    const a3 = new THREE.Vector3(...at(...p0));
    const b3 = new THREE.Vector3(...at(...p1));
    const dir = b3.clone().sub(a3);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    const ref = Math.abs(dir.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s1 = new THREE.Vector3().crossVectors(ref, dir).normalize().multiplyScalar(thick * 0.5);
    const s2 = new THREE.Vector3().crossVectors(dir, s1).normalize().multiplyScalar(thick * 0.5);
    const loop = p => [
      p.clone().sub(s1).sub(s2).toArray(),
      p.clone().add(s1).sub(s2).toArray(),
      p.clone().add(s1).add(s2).toArray(),
      p.clone().sub(s1).add(s2).toArray(),
    ];
    const ea = loop(a3), eb = loop(b3);
    block.face(color, ea[0], ea[3], ea[2], ea[1]);
    block.face(color, eb[0], eb[1], eb[2], eb[3]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(color, ea[i], ea[j], eb[j], eb[i]);
    }
  }

  return { width, ux, uz, nx, nz, at, quad, panel, box, extrudeUY, extrudeDY, cyl, strut };
}

// Clip a 2D polygon to the half-space where plane(p) <= other(p) for all other planes.
function clipToLowest(points, plane, others, edgeOnly = false) {
  let poly = points;
  for (const other of others) {
    if (other === plane || !poly.length) continue;
    const next = [];
    let a = poly[poly.length - 1];
    let da = plane(a) - other(a);
    for (const b of poly) {
      const db = plane(b) - other(b);
      if ((!edgeOnly || b !== poly[0]) && da * db < 0) {
        next.push(a.clone().lerp(b, da / (da - db)));
      }
      if (db <= 0) next.push(b);
      a = b;
      da = db;
    }
    poly = next;
  }
  return poly;
}

// Clip a 2D convex polygon to the strip lo <= dot(p, axis) <= hi.
function clipStrip(points, axis, lo, hi) {
  const halfSpace = (poly, fn) => {
    if (!poly.length) return [];
    const out = [];
    let a = poly[poly.length - 1], da = fn(a);
    for (const b of poly) {
      const db = fn(b);
      if (da * db < 0) out.push(a.clone().lerp(b, da / (da - db)));
      if (db <= 0) out.push(b);
      a = b;
      da = db;
    }
    return out;
  };
  return halfSpace(halfSpace(points, p => lo - p.dot(axis)), p => p.dot(axis) - hi);
}

function emitCleanFace(block, color, pts) {
  const distinct = pts.filter((p, i) => {
    const prev = pts[(i + pts.length - 1) % pts.length];
    return Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > 1e-4;
  });
  if (distinct.length >= 3) block.face(color, ...distinct);
}

// Recessed dark-framed window bank with concrete lintel brow and sill.
function darkWindowBank(frame, l, r, sill, head, panes = 4, dWall = 0) {
  const w = r - l;
  frame.box(winFrame, l - 0.08, r + 0.08, sill - 0.06, head + 0.06, dWall + 0.05, dWall - 0.04);
  frame.panel(darkGlass, l, r, sill, head, dWall + 0.062);
  const transomY = head - (head - sill) * 0.27;
  frame.box(winFrame, l, r, transomY - 0.025, transomY + 0.025, dWall + 0.085, dWall + 0.055);
  for (let i = 1; i < panes; i++) {
    const mx = l + (w * i) / panes;
    frame.box(winFrame, mx - 0.024, mx + 0.024, sill, head, dWall + 0.088, dWall + 0.055);
  }
  frame.box(concreteDark, l - 0.14, r + 0.14, sill - 0.14, sill - 0.04, dWall + 0.22, dWall);
  frame.box(wallShade, l - 0.16, r + 0.16, head + 0.06, head + 0.19, dWall + 0.36, dWall, {
    top: concreteEdge, bottom: concreteDark,
  });
}

// High horizontal clerestory strip for the uphill north bay where grade is elevated.
function clerestoryBank(frame, l, r, sill, head, panes = 5) {
  const w = r - l;
  frame.box(winFrame, l - 0.06, r + 0.06, sill - 0.05, head + 0.05, 0.045, -0.02);
  frame.panel(darkGlass, l, r, sill, head, 0.055);
  for (let i = 1; i < panes; i++) {
    const mx = l + (w * i) / panes;
    frame.box(winFrame, mx - 0.022, mx + 0.022, sill, head, 0.075, 0.05);
  }
  frame.box(concreteDark, l - 0.1, r + 0.1, sill - 0.1, sill - 0.03, 0.16, 0);
}

// Offset the 8-corner surveyed ring outward with exact per-edge overhangs.
function offsetRing(ring, overhangs) {
  const n = ring.length;
  const lines = ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const dir = b.clone().sub(a).normalize();
    const norm = new THREE.Vector2(dir.y, -dir.x);
    const p = a.clone().addScaledVector(norm, overhangs[i]);
    return { p, dir, norm };
  });
  return ring.map((_, i) => {
    const prev = lines[(i + n - 1) % n];
    const curr = lines[i];
    const det = prev.dir.x * curr.dir.y - prev.dir.y * curr.dir.x;
    if (Math.abs(det) < 1e-4) {
      return ring[i].clone().addScaledVector(prev.norm.clone().add(curr.norm).normalize(), overhangs[i]);
    }
    const dx = curr.p.x - prev.p.x;
    const dy = curr.p.y - prev.p.y;
    const t = (dx * curr.dir.y - dy * curr.dir.x) / det;
    return prev.p.clone().addScaledVector(prev.dir, t);
  });
}

// Compute the wing hipped roof geometry parameters & height function so walls,
// deep horizontal eaves, and the central steep portal roof join cleanly without gaps.
function createHipRoofMeta(ring, eaveY, frontIdx, slopeWE, slopeNS) {
  const n = ring.length;
  // Deep West front eave (1.45 m) with visible underside soffit; conservative South alley overhang (0.58 m).
  const overhangs = ring.map((_, i) => {
    if (i === frontIdx) return 1.45;
    if (i === (frontIdx + 6) % n) return 0.95; // East rear (edge 4)
    if (i === (frontIdx + 7) % n) return 0.58; // South alley beside VSU Gymnasium (edge 5)
    return 0.78; // North wing & notches
  });
  const eaves = offsetRing(ring, overhangs);
  const minX = Math.min(...eaves.map(p => p.x));
  const maxX = Math.max(...eaves.map(p => p.x));
  const minZ = Math.min(...eaves.map(p => p.y));
  const maxZ = Math.max(...eaves.map(p => p.y));

  const pWest = p => (p.x - minX) * slopeWE;
  const pEast = p => (maxX - p.x) * slopeWE;
  const pSouth = p => (maxZ - p.y) * slopeNS;
  const pNorth = p => (p.y - minZ) * slopeNS;
  const heightAt = p => eaveY + Math.min(pWest(p), pEast(p), pSouth(p), pNorth(p));

  return {
    eaves, overhangs, minX, maxX, minZ, maxZ,
    slopeWE, slopeNS, eaveY, deckLift: 0.18,
    pWest, pEast, pSouth, pNorth, heightAt,
  };
}

// Bespoke weathered silver corrugated hipped roof over the exact 8-corner eave outline
// with deep horizontal eaves visible from street eye level.
function buildHippedRoof(block, ring, frontIdx, meta, frontPortalCut) {
  const { eaves, minX, maxX, minZ, maxZ, slopeWE, slopeNS, eaveY, deckLift, pWest, pEast, pSouth, pNorth } = meta;
  const n = ring.length;

  const planes = [
    { fn: pWest, ribAxis: new THREE.Vector2(0, 1), pitch: 0.62, seed: 11 },
    { fn: pEast, ribAxis: new THREE.Vector2(0, 1), pitch: 0.74, seed: 23 },
    { fn: pSouth, ribAxis: new THREE.Vector2(1, 0), pitch: 0.74, seed: 37 },
    { fn: pNorth, ribAxis: new THREE.Vector2(1, 0), pitch: 0.74, seed: 53 },
  ];
  const planeFns = planes.map(pl => pl.fn);
  const atY = (p, h) => [p.x, eaveY + h, p.y];

  const tris = THREE.ShapeUtils.triangulateShape(eaves, []);
  for (const triIdx of tris) {
    const tri = triIdx.map(i => eaves[i]);
    // Deep horizontal eave soffit underside (normal -Y, front-facing from street eye level).
    block.face(soffit, ...tri.map(p => atY(p, 0)));
    for (const pl of planes) {
      const clipped = clipToLowest(tri, pl.fn, planeFns);
      if (clipped.length < 3) continue;
      // Subdivide each clipped roof triangle into corrugated silver sheet strips.
      const dots = clipped.map(p => p.dot(pl.ribAxis));
      const k0 = Math.floor(Math.min(...dots) / pl.pitch);
      const k1 = Math.ceil(Math.max(...dots) / pl.pitch);
      for (let k = k0; k < k1; k++) {
        const lo = k * pl.pitch;
        const hi = (k + 1) * pl.pitch;
        const strip = clipStrip(clipped, pl.ribAxis, lo, hi);
        if (strip.length < 3) continue;
        const idx = ((k * 17 + pl.seed) % silverPanels.length + silverPanels.length) % silverPanels.length;
        const tint = silverPanels[idx];
        // Reverse so outward normal points upward (+Y / toward viewer on West slope).
        emitCleanFace(block, tint, strip.slice().reverse().map(p => atY(p, pl.fn(p) + deckLift)));
        // Crisp corrugated rib highlight/shadow seam running straight down each roof slope.
        const seam = clipStrip(clipped, pl.ribAxis, lo, lo + 0.062);
        if (seam.length >= 3) {
          const ribColor = k % 2 === 0 ? ribDark : ribLight;
          emitCleanFace(block, ribColor, seam.slice().reverse().map(p => atY(p, pl.fn(p) + deckLift + 0.048)));
        }
      }
    }
  }

  // Fascia bands & drip flashing along the 8 eave edges (split cleanly around central portal bay on front).
  const emitFasciaSeg = (l, r, fn) => {
    const u = fn(l), v = fn(r);
    if (u > 0.005 || v > 0.005) {
      emitCleanFace(block, wallShade, [atY(l, 0), atY(l, u), atY(r, v), atY(r, 0)]);
    }
    emitCleanFace(block, fascia, [atY(l, u), atY(l, u + deckLift), atY(r, v + deckLift), atY(r, v)]);
    emitCleanFace(block, ribLight, [
      atY(l, u + deckLift), atY(l, u + deckLift + 0.045),
      atY(r, v + deckLift + 0.045), atY(r, v + deckLift),
    ]);
  };

  for (let i = 0; i < n; i++) {
    const a = eaves[i];
    const b = eaves[(i + 1) % n];
    for (const fn of planeFns) {
      const seg = clipToLowest([a, b], fn, planeFns, true);
      if (seg.length < 2) continue;
      const [l, r] = seg;
      if (i === frontIdx && frontPortalCut) {
        // Front eave runs South -> North (decreasing Z). Split cleanly outside the central blade walls.
        const { zMin, zMax } = frontPortalCut;
        const segDir = r.clone().sub(l);
        const dz = segDir.y;
        if (Math.abs(dz) > 1e-4) {
          const tFor = z => (z - l.y) / dz;
          const tHi = Math.max(0, Math.min(1, tFor(zMax)));
          const tLo = Math.max(0, Math.min(1, tFor(zMin)));
          const ta = Math.min(tHi, tLo), tb = Math.max(tHi, tLo);
          if (ta > 1e-3) emitFasciaSeg(l, l.clone().lerp(r, ta), fn);
          if (tb < 1 - 1e-3) emitFasciaSeg(l.clone().lerp(r, tb), r, fn);
          continue;
        }
      }
      emitFasciaSeg(l, r, fn);
    }
  }

  // Raised ridge cap and four main hip ridge flashings with verified upward normals.
  const midX = (minX + maxX) * 0.5;
  const peakRise = (maxX - minX) * 0.5 * slopeWE;
  const ridgeZ0 = minZ + peakRise / slopeNS;
  const ridgeZ1 = maxZ - peakRise / slopeNS;
  const capBeam = (p0, p1, halfW = 0.14, lift = 0.08) => {
    const v0 = new THREE.Vector3(p0.x, eaveY + p0.h + deckLift, p0.z);
    const v1 = new THREE.Vector3(p1.x, eaveY + p1.h + deckLift, p1.z);
    const dir = v1.clone().sub(v0);
    const horiz = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    const side = new THREE.Vector3(-horiz.z, 0, horiz.x).multiplyScalar(halfW);
    const up = new THREE.Vector3(0, lift, 0);
    const aL = v0.clone().sub(side), aR = v0.clone().add(side), aT = v0.clone().add(up);
    const bL = v1.clone().sub(side), bR = v1.clone().add(side), bT = v1.clone().add(up);
    block.face(ridgeCap, aL.toArray(), aT.toArray(), bT.toArray(), bL.toArray());
    block.face(ribLight, aT.toArray(), aR.toArray(), bR.toArray(), bT.toArray());
    block.face(ridgeCap, aL.toArray(), aR.toArray(), aT.toArray());
    block.face(ridgeCap, bR.toArray(), bL.toArray(), bT.toArray());
  };

  const rN = { x: midX, z: ridgeZ0, h: peakRise };
  const rS = { x: midX, z: ridgeZ1, h: peakRise };
  capBeam(rN, rS, 0.18, 0.11);
  const nwZ = eaves[7].y;
  const nwX = minX + (nwZ - minZ) * (slopeNS / slopeWE);
  const neX = eaves[2].x;
  const neZ = minZ + (maxX - neX) * (slopeWE / slopeNS);
  capBeam(rS, { x: eaves[6].x, z: eaves[6].y, h: Math.min(pWest(eaves[6]), pSouth(eaves[6])) }, 0.12, 0.08);
  capBeam(rS, { x: eaves[5].x, z: eaves[5].y, h: Math.min(pEast(eaves[5]), pSouth(eaves[5])) }, 0.12, 0.08);
  capBeam(rN, { x: nwX, z: nwZ, h: (nwZ - minZ) * slopeNS }, 0.12, 0.08);
  capBeam(rN, { x: neX, z: neZ, h: (maxX - neX) * slopeWE }, 0.12, 0.08);

  return { eaves, minX, maxX, minZ, maxZ, peakY: eaveY + peakRise + deckLift };
}

// Chartreuse clipped hedge segment with sculpted leafy facets following local terrain.
function clippedHedge(block, frame, ground, u0, u1, dCenter, halfD = 0.34, height = 0.62, seed = 0) {
  const segLen = 0.56;
  const count = Math.max(2, Math.round((u1 - u0) / segLen));
  const step = (u1 - u0) / count;
  const gAt = (u, d) => {
    const [x, , z] = frame.at(u, 0, d);
    return ground(x, z);
  };
  for (let i = 0; i < count; i++) {
    const l = u0 + i * step;
    const r = l + step;
    const mid = (l + r) * 0.5;
    const g = gAt(mid, dCenter);
    const h = height * (0.94 + 0.09 * Math.sin(i * 2.7 + seed));
    const taper = 0.06;
    const shade = hedgeShades[(i * 3 + seed) % hedgeShades.length];
    const topShade = hedgeShades[(i * 3 + seed + 3) % hedgeShades.length];
    frame.box(hedgeBase, l, r, g - 0.18, g + h * 0.38, dCenter + halfD, dCenter - halfD);
    const fL0 = frame.at(l, g + h * 0.36, dCenter + halfD);
    const fR0 = frame.at(r, g + h * 0.36, dCenter + halfD);
    const fR1 = frame.at(r, g + h, dCenter + halfD - taper);
    const fL1 = frame.at(l, g + h, dCenter + halfD - taper);
    const bL0 = frame.at(l, g + h * 0.36, dCenter - halfD);
    const bR0 = frame.at(r, g + h * 0.36, dCenter - halfD);
    const bR1 = frame.at(r, g + h, dCenter - halfD + taper);
    const bL1 = frame.at(l, g + h, dCenter - halfD + taper);
    frame.quad(shade, fL0, fR0, fR1, fL1);
    frame.quad(shade, bR0, bL0, bL1, bR1);
    if (i === 0) frame.quad(shade, bL0, fL0, fL1, bL1);
    if (i === count - 1) frame.quad(shade, fR0, bR0, bR1, fR1);
    const crest = frame.at(mid, g + h + 0.07 + 0.03 * Math.cos(i * 4.1 + seed), dCenter + 0.02);
    block.face(topShade, fL1, fR1, crest);
    block.face(hedgeShades[(i + seed + 1) % hedgeShades.length], fR1, bR1, crest);
    block.face(shade, bR1, bL1, crest);
    block.face(topShade, bL1, fL1, crest);
  }
}

// Chartreuse clipped hedge running perpendicular to facade (along d from d0 to d1).
function clippedHedgeAlongD(block, frame, ground, uCenter, d0, d1, halfU = 0.34, height = 0.60, seed = 0) {
  const segLen = 0.56;
  const count = Math.max(2, Math.round((d1 - d0) / segLen));
  const step = (d1 - d0) / count;
  const gAt = (u, d) => {
    const [x, , z] = frame.at(u, 0, d);
    return ground(x, z);
  };
  for (let i = 0; i < count; i++) {
    const back = d0 + i * step;
    const front = back + step;
    const dMid = (back + front) * 0.5;
    const g = gAt(uCenter, dMid);
    const h = height * (0.94 + 0.08 * Math.cos(i * 2.9 + seed));
    const shade = hedgeShades[(i * 2 + seed) % hedgeShades.length];
    const topShade = hedgeShades[(i * 2 + seed + 3) % hedgeShades.length];
    frame.box(hedgeBase, uCenter - halfU, uCenter + halfU, g - 0.18, g + h * 0.36, front, back);
    frame.box(shade, uCenter - halfU + 0.03, uCenter + halfU - 0.03, g + h * 0.35, g + h, front, back, {
      top: topShade,
    });
    const crown = frame.at(uCenter, g + h + 0.06, dMid);
    const a = frame.at(uCenter - halfU + 0.03, g + h, front);
    const b = frame.at(uCenter + halfU - 0.03, g + h, front);
    const c = frame.at(uCenter + halfU - 0.03, g + h, back);
    const e = frame.at(uCenter - halfU + 0.03, g + h, back);
    block.face(topShade, a, b, crown);
    block.face(shade, b, c, crown);
    block.face(shade, c, e, crown);
    block.face(topShade, e, a, crown);
  }
}

// Rosette of spiky yellow-green sword leaves (tropical border agaves / pandanus).
function spikyPlant(block, frame, u, d, baseY, scale = 1, seed = 0) {
  const blades = 11;
  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2 + seed * 0.7;
    const inner = i % 3 === 0;
    const reach = (inner ? 0.24 : 0.42 + 0.08 * Math.sin(i * 3.1 + seed)) * scale;
    const height = (inner ? 0.68 : 0.48 + 0.12 * Math.cos(i * 2.3 + seed)) * scale;
    const bw = 0.055 * scale;
    const cu = Math.cos(angle), cd = Math.sin(angle);
    const pu = -cd * bw, pd = cu * bw;
    const p0 = frame.at(u + pu, baseY - 0.02, d + pd);
    const p1 = frame.at(u - pu, baseY - 0.02, d - pd);
    const tip = frame.at(u + cu * reach, baseY + height, d + cd * reach);
    const mid = frame.at(u + cu * reach * 0.45, baseY + height * 0.58, d + cd * reach * 0.45);
    const col = spikyShades[(i + seed) % spikyShades.length];
    block.face(col, p0, p1, mid);
    block.face(col, p1, p0, mid);
    block.face(spikyShades[(i + seed + 1) % spikyShades.length], p0, mid, tip);
    block.face(spikyShades[(i + seed + 1) % spikyShades.length], tip, mid, p0);
    block.face(col, mid, p1, tip);
    block.face(col, tip, p1, mid);
  }
}

// Crisp uppercase stroke definitions in normalized [0..1] x [0..1] glyph space
// for the three-line reddish stone slab monument: INSTITUTE OF / HUMAN / KINETICS.
const MONUMENT_GLYPHS = {
  A: { w: 1.0, segs: [[0.08, 0, 0.5, 1], [0.92, 0, 0.5, 1], [0.24, 0.36, 0.76, 0.36]] },
  C: { w: 0.92, segs: [[0.12, 0.08, 0.12, 0.92], [0.12, 0.92, 0.92, 0.92], [0.12, 0.08, 0.92, 0.08]] },
  E: { w: 0.88, segs: [[0.12, 0, 0.12, 1], [0.12, 0.92, 0.92, 0.92], [0.12, 0.5, 0.80, 0.5], [0.12, 0.08, 0.92, 0.08]] },
  F: { w: 0.84, segs: [[0.12, 0, 0.12, 1], [0.12, 0.92, 0.92, 0.92], [0.12, 0.52, 0.78, 0.52]] },
  H: { w: 0.96, segs: [[0.12, 0, 0.12, 1], [0.88, 0, 0.88, 1], [0.12, 0.52, 0.88, 0.52]] },
  I: { w: 0.42, segs: [[0.5, 0, 0.5, 1]] },
  K: { w: 0.96, segs: [[0.12, 0, 0.12, 1], [0.18, 0.46, 0.92, 0.96], [0.34, 0.56, 0.94, 0.02]] },
  M: { w: 1.18, segs: [[0.10, 0, 0.10, 1], [0.90, 0, 0.90, 1], [0.12, 0.94, 0.5, 0.32], [0.88, 0.94, 0.5, 0.32]] },
  N: { w: 0.96, segs: [[0.12, 0, 0.12, 1], [0.88, 0, 0.88, 1], [0.14, 0.94, 0.86, 0.06]] },
  O: { w: 0.96, segs: [[0.12, 0.06, 0.12, 0.94], [0.88, 0.06, 0.88, 0.94], [0.12, 0.92, 0.88, 0.92], [0.12, 0.08, 0.88, 0.08]] },
  S: {
    w: 0.90,
    segs: [
      [0.10, 0.92, 0.90, 0.92],
      [0.12, 0.52, 0.12, 0.92],
      [0.12, 0.52, 0.88, 0.52],
      [0.88, 0.08, 0.88, 0.52],
      [0.10, 0.08, 0.90, 0.08],
    ],
  },
  T: { w: 0.92, segs: [[0.04, 0.92, 0.96, 0.92], [0.5, 0, 0.5, 0.94]] },
  U: { w: 0.94, segs: [[0.12, 0.08, 0.12, 1], [0.88, 0.08, 0.88, 1], [0.12, 0.08, 0.88, 0.08]] },
  ' ': { w: 0.52, segs: [] },
};

// Emit a raised 3D stroke in local (u, y) facing +d (viewer).
function monumentStroke(frame, u0, y0, u1, y1, thick, dFront, dBack) {
  const du = u1 - u0;
  const dy = y1 - y0;
  const len = Math.hypot(du, dy);
  if (len < 1e-5) return;
  const half = thick * 0.5;
  const ex = (du / len) * (half * 0.45);
  const ey = (dy / len) * (half * 0.45);
  const pu = (dy / len) * half;
  const py = -(du / len) * half;
  const a0 = u0 - ex, b0 = y0 - ey;
  const a1 = u1 + ex, b1 = y1 + ey;
  // Ordered CCW in (u, y) so front normal faces +d.
  frame.extrudeUY(letterPale, letterSide, [
    [a0 + pu, b0 + py],
    [a1 + pu, b1 + py],
    [a1 - pu, b1 - py],
    [a0 - pu, b0 - py],
  ], dFront, dBack, true);
}

function monumentTextLine(frame, text, uCenter, yBase, charW, charH, gap, thick, dFace) {
  const chars = [...text];
  const widths = chars.map(c => (MONUMENT_GLYPHS[c]?.w ?? 0.8) * charW);
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, chars.length - 1);
  let cursor = uCenter - totalW * 0.5;
  const dFront = dFace + 0.038;
  const dBack = dFace - 0.004;
  for (let i = 0; i < chars.length; i++) {
    const glyph = MONUMENT_GLYPHS[chars[i]];
    const gw = widths[i];
    if (glyph && glyph.segs.length) {
      for (const [x0, y0, x1, y1] of glyph.segs) {
        monumentStroke(
          frame,
          cursor + x0 * gw,
          yBase + y0 * charH,
          cursor + x1 * gw,
          yBase + y1 * charH,
          thick,
          dFront,
          dBack
        );
      }
    }
    cursor += gw + gap;
  }
}

// Small raised pale emblem disc mounted on the reddish stone monument slab.
function monumentDisc(block, frame, uCenter, yCenter, radius, dFace) {
  const segs = 16;
  const ring = (r, d) => Array.from({ length: segs }, (_, i) => {
    const a = (i / segs) * Math.PI * 2;
    return frame.at(uCenter + Math.cos(a) * r, yCenter + Math.sin(a) * r, d);
  });
  const dOuter = dFace + 0.034;
  const dInner = dFace + 0.038;
  const outerBack = ring(radius, dFace - 0.004);
  const outerFront = ring(radius, dOuter);
  const midRing = ring(radius * 0.76, dOuter + 0.002);
  const coreRing = ring(radius * 0.44, dInner);
  const center = frame.at(uCenter, yCenter, dInner + 0.002);
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    // Outward rim edge around disc.
    block.face(letterSide, outerBack[i], outerBack[j], outerFront[j], outerFront[i]);
    // Outer pale ring facing +d (CCW in u,y -> normal +d).
    block.face(letterPale, outerFront[i], outerFront[j], midRing[j], midRing[i]);
    // Recessed reddish stone inner ring.
    block.face(sealInner, midRing[i], midRing[j], coreRing[j], coreRing[i]);
    // Pale central medallion dot.
    block.face(letterPale, center, coreRing[i], coreRing[j]);
  }
}

// Broad steep silver corrugated metal roof facing viewer (high at back, low at front)
// between two tall dark grey thin blade walls following the slope with cheek tops visible,
// shallow flattish pale cream awning partly hiding eave at center on slim poles,
// and dark vertical bars over the open gray walk-through with sky beyond.
function buildCentralPortal(block, front, east, ground, base, bottom, eastFloor, hipMeta) {
  const m = front.width * 0.5;
  const openHalf = 2.85;      // 5.70 m clear walk-through matching collisionRings
  const innerBlade = 3.85;    // 7.70 m broad central corrugated roof clear width
  const outerBlade = 4.13;    // 0.28 m thin dark grey blade walls
  const breezeHead = base + 3.44;

  const { eaveY, slopeWE: hipSlopeWE, deckLift: hipDeck } = hipMeta;
  const frontOverhang = 1.45;
  const hipAt = d => eaveY + (frontOverhang - d) * hipSlopeWE;

  // Broad steep central corrugated roof: LOW at front (+d), HIGH at back (-d).
  // Faces directly toward street viewer at x=474.5 (and catches full West-SW sun).
  const dShedFront = 1.48;
  const dShedBack = -7.30;
  const roofThick = 0.18;
  const yShedFrontTop = eaveY + hipDeck + 0.02; // base + 3.88: sits just cleanly over wing eave
  const shedSlope = 0.74;                       // ~36.5 deg steep pitch facing viewer
  const shedTopAt = d => yShedFrontTop + (dShedFront - d) * shedSlope; // peaks ~base + 10.38 m
  const shedBotAt = d => shedTopAt(d) - roofThick;

  // 1. Two tall dark grey thin blade walls following the steep slope, rising proud above
  // the silver roof so both the sloping cheek tops and inner cheek faces read crisply.
  const dFoot = 1.18;        // flush with planter fronts, keeping concrete apron & walk clear
  const dBladeFront = 1.62;  // crisp thin leading edge slightly proud of central eave
  const dBladeBack = -7.45;  // clean crest extending just past back of steep roof
  const cheekRise = 0.66;    // height blade walls rise above the corrugated silver roof
  const yBladeFront = shedTopAt(dBladeFront) + cheekRise;
  const yBladeBack = shedTopAt(dBladeBack) + cheekRise;

  for (const sign of [-1, 1]) {
    const uA = sign < 0 ? m - outerBlade : m + innerBlade;
    const uB = sign < 0 ? m - innerBlade : m + outerBlade;
    // Inner cheek faces center (+u for left blade, -u for right blade); outer cheek faces wing.
    const leftCol = sign < 0 ? bladeDark : bladeFace;
    const rightCol = sign < 0 ? bladeFace : bladeDark;

    // Profile ordered CCW in (d, y): bottom-back -> bottom-front -> eave step ->
    // front blade nose -> sloping top following roof pitch -> back crest -> down into wing hip roof.
    const profile = [
      [-0.45, bottom],
      [dFoot, bottom],
      [dFoot, eaveY - 0.12],
      [dBladeFront, eaveY - 0.02],
      [dBladeFront, yBladeFront],
      [dBladeBack, yBladeBack],
      [dBladeBack, hipAt(dBladeBack) - 0.55],
      [-0.45, hipAt(-0.45) - 0.55],
    ];
    front.extrudeDY(leftCol, bladeFace, profile, uA, uB, rightCol);

    // Crisp metal coping cap along the sloping blade top & rear crest so the cheek tops pop.
    const capT = 0.06;
    const cL0 = front.at(uA - 0.025, yBladeFront, dBladeFront + 0.02);
    const cR0 = front.at(uB + 0.025, yBladeFront, dBladeFront + 0.02);
    const cR1 = front.at(uB + 0.025, yBladeBack, dBladeBack - 0.02);
    const cL1 = front.at(uA - 0.025, yBladeBack, dBladeBack - 0.02);
    const tL0 = front.at(uA - 0.025, yBladeFront + capT, dBladeFront + 0.02);
    const tR0 = front.at(uB + 0.025, yBladeFront + capT, dBladeFront + 0.02);
    const tR1 = front.at(uB + 0.025, yBladeBack + capT, dBladeBack - 0.02);
    const tL1 = front.at(uA - 0.025, yBladeBack + capT, dBladeBack - 0.02);
    front.quad(bladeCoping, tL0, tR0, tR1, tL1);
    front.quad(bladeDeep, cL0, cR0, tR0, tL0);
    front.quad(bladeDark, cL1, cL0, tL0, tL1);
    front.quad(bladeDark, cR0, cR1, tR1, tR0);
    front.quad(bladeDeep, cR1, cL1, tL1, tR1);
  }

  // 2. Broad steep SILVER corrugated metal roof between the two tall dark grey thin blade walls.
  const shedL = m - innerBlade;
  const shedR = m + innerBlade;
  const sF0 = front.at(shedL, shedTopAt(dShedFront), dShedFront);
  const sF1 = front.at(shedR, shedTopAt(dShedFront), dShedFront);
  const sB1 = front.at(shedR, shedTopAt(dShedBack), dShedBack);
  const sB0 = front.at(shedL, shedTopAt(dShedBack), dShedBack);
  const uF0 = front.at(shedL, eaveY, dShedFront);
  const uF1 = front.at(shedR, eaveY, dShedFront);
  const uB1 = front.at(shedR, shedBotAt(dShedBack), dShedBack);
  const uB0 = front.at(shedL, shedBotAt(dShedBack), dShedBack);

  // Horizontal front eave soffit underside (normal -Y, visible from eye level) & crisp fascia.
  front.quad(soffit,
    front.at(shedL, eaveY, dShedFront),
    front.at(shedL, eaveY, 0.0),
    front.at(shedR, eaveY, 0.0),
    front.at(shedR, eaveY, dShedFront));
  front.quad(fascia, uF0, uF1, sF1, sF0);
  front.quad(bladeDark, sB1, sB0, uB0, uB1);
  // Crisp metal drip flashing along the front eave edge.
  front.quad(ribLight,
    front.at(shedL, shedTopAt(dShedFront), dShedFront + 0.015),
    front.at(shedR, shedTopAt(dShedFront), dShedFront + 0.015),
    front.at(shedR, shedTopAt(dShedFront) + 0.045, dShedFront + 0.015),
    front.at(shedL, shedTopAt(dShedFront) + 0.045, dShedFront + 0.015));

  // Rear vertical enclosure wall sealing the high back of the central roof down into the wing hip roof.
  const yRearBase = hipAt(dShedBack) - 0.35;
  front.quad(bladeDark,
    front.at(shedR, yRearBase, dShedBack),
    front.at(shedL, yRearBase, dShedBack),
    front.at(shedL, shedBotAt(dShedBack), dShedBack),
    front.at(shedR, shedBotAt(dShedBack), dShedBack));

  // Corrugated silver metal sheet strips & raised standing-seam ribs running straight down the steep slope.
  const shedStrips = 16;
  for (let i = 0; i < shedStrips; i++) {
    const l = shedL + ((shedR - shedL) * i) / shedStrips;
    const r = shedL + ((shedR - shedL) * (i + 1)) / shedStrips;
    const tint = silverPanels[(i * 5 + 1) % silverPanels.length];
    front.quad(tint,
      front.at(l, shedTopAt(dShedFront), dShedFront),
      front.at(r, shedTopAt(dShedFront), dShedFront),
      front.at(r, shedTopAt(dShedBack), dShedBack),
      front.at(l, shedTopAt(dShedBack), dShedBack));
    // Raised corrugated standing seam with shadow side and sunlit crest.
    const seamW = 0.058;
    const lift = 0.052;
    const ribC = i % 2 === 0 ? ribDark : ribLight;
    const ribEdge = i % 2 === 0 ? ribLight : ribDark;
    front.quad(ribC,
      front.at(l + 0.01, shedTopAt(dShedFront) + lift, dShedFront),
      front.at(l + 0.01 + seamW, shedTopAt(dShedFront) + lift, dShedFront),
      front.at(l + 0.01 + seamW, shedTopAt(dShedBack) + lift, dShedBack),
      front.at(l + 0.01, shedTopAt(dShedBack) + lift, dShedBack));
    front.quad(ribEdge,
      front.at(l + 0.01 + seamW, shedTopAt(dShedFront) + lift, dShedFront),
      front.at(l + 0.01 + seamW + 0.025, shedTopAt(dShedFront), dShedFront),
      front.at(l + 0.01 + seamW + 0.025, shedTopAt(dShedBack), dShedBack),
      front.at(l + 0.01 + seamW, shedTopAt(dShedBack) + lift, dShedBack));
  }
  // Solid crisp silver ridge flashing bar along the high rear crest (front-facing lip never back-face culled).
  front.box(ribLight, shedL, shedR, shedTopAt(dShedBack) - 0.04, shedTopAt(dShedBack) + 0.09, dShedBack + 0.14, dShedBack - 0.04, {
    front: silverPanels[0], top: ribLight, back: bladeDark,
  });

  // 3. Clean recessed front wall piers & low spandrel directly beneath the horizontal front eave.
  // No vertical louvered screen or tower above the door.
  front.box(wall, m - innerBlade, m + innerBlade, breezeHead, eaveY + 0.02, 0.0, -0.35);
  for (const sign of [-1, 1]) {
    const l = sign < 0 ? m - innerBlade : m + openHalf;
    const r = sign < 0 ? m - openHalf : m + innerBlade;
    front.box(wall, l, r, bottom, breezeHead, 0.0, -0.55, { side: wallShade });
  }

  // 4. Shallow flattish pale cream awning projecting forward at center, partly hiding eave,
  // supported on two slim steel poles aligned with walk-sites.js colliders (m +- 2.66, d = 2.98).
  const awnL = m - 3.12;
  const awnR = m + 3.12;
  const awnFront = 3.24;
  const awnBack = -0.22;
  const awnFrontSoffit = base + 3.24;
  const awnFrontTop = base + 3.46; // shallow 0.22 m flattish pale cream fascia
  const awnBackSoffit = base + 3.36;
  const awnBackTop = base + 3.58;

  const aFL0 = front.at(awnL, awnFrontSoffit, awnFront);
  const aFR0 = front.at(awnR, awnFrontSoffit, awnFront);
  const aFR1 = front.at(awnR, awnFrontTop, awnFront);
  const aFL1 = front.at(awnL, awnFrontTop, awnFront);
  const aBL0 = front.at(awnL, awnBackSoffit, awnBack);
  const aBR0 = front.at(awnR, awnBackSoffit, awnBack);
  const aBR1 = front.at(awnR, awnBackTop, awnBack);
  const aBL1 = front.at(awnL, awnBackTop, awnBack);

  front.quad(cream, aFL0, aFR0, aFR1, aFL1);         // pale cream front fascia
  front.quad(cream, aBL0, aFL0, aFL1, aBL1);         // left edge
  front.quad(cream, aFR0, aBR0, aBR1, aFR1);         // right edge
  front.quad(creamTop, aFL1, aFR1, aBR1, aBL1);      // flattish roof top
  front.quad(creamSoffit, aFL0, aBL0, aBR0, aFR0);   // clean shaded underside
  front.quad(creamSoffit, aBR0, aBL0, aBL1, aBR1);   // rear closure
  // Subtle slim pale trim bead along front upper lip.
  front.box(creamTrim, awnL - 0.015, awnR + 0.015, awnFrontTop - 0.03, awnFrontTop + 0.02, awnFront + 0.015, awnFront - 0.04);
  // Three subtle recessed ceiling panels beneath the shallow cream awning.
  for (const du of [-1.65, 0, 1.65]) {
    const midSoff = (awnFrontSoffit + awnBackSoffit) * 0.5;
    front.box(lightBeyond, m + du - 0.18, m + du + 0.18, midSoff - 0.025, midSoff, 1.80, 1.44);
  }

  // Two slim front awning support poles matching exact collider positions (m +- 2.66, d = 2.98).
  const dSupport = 2.98;
  const poleTopY = awnFrontSoffit + (awnBackSoffit - awnFrontSoffit) * ((awnFront - dSupport) / (awnFront - awnBack));
  for (const sign of [-1, 1]) {
    const uCol = m + sign * 2.66;
    const [cx, , cz] = front.at(uCol, 0, dSupport);
    const gCol = ground(cx, cz);
    front.cyl(poleGrey, uCol, dSupport, gCol - 0.22, poleTopY + 0.02, 0.048, 0.045, 12, false);
    // Compact slim steel base flange & top collar.
    front.cyl(poleBase, uCol, dSupport, gCol - 0.08, gCol + 0.07, 0.088, 0.082, 10, true);
    front.cyl(poleLight, uCol, dSupport, poleTopY - 0.045, poleTopY + 0.01, 0.076, 0.076, 10, true);
  }

  // 5. Open shaded gray pass-through breezeway with visible sky beyond.
  const [fx] = front.at(m, 0, 0);
  const [eastCenterX] = east.at(east.width * 0.5, 0, 0);
  const throughDepth = Math.abs(eastCenterX - fx); // ~33.90 m
  const dMid1 = -16.5;
  const dRear = -throughDepth;
  const ceilH = Math.max(breezeHead, eastFloor + 2.52);

  // The terrain rises through the breezeway. Drape both the walkable
  // surface and its rendering on the same grade so grass cannot poke through.
  const tile=(s,d)=>{
    const [x,,z]=front.at(m+s,0,d);
    return [x,kineticsFloor(ground,x,z),z];
  };
  const n=Math.ceil(throughDepth);
  for(let i=0;i<n;i++){
    const a=dRear*i/n,b=dRear*(i+1)/n;
    for(let j=-3;j<3;j++){
      const l=j*openHalf/3,r=(j+1)*openHalf/3;
      front.quad(i>n/2?breezeSunFloor:breezeFloor,tile(l,a),tile(r,a),tile(r,b),tile(l,b));
    }
  }

  // Gray breezeway ceiling opening cleanly toward the sunlit rear sky exit.
  front.quad(breezeCeil,
    front.at(m - openHalf, breezeHead, 0.02),
    front.at(m - openHalf, breezeHead, dMid1),
    front.at(m + openHalf, breezeHead, dMid1),
    front.at(m + openHalf, breezeHead, 0.02));
  front.quad(breezeMid,
    front.at(m - openHalf, ceilH, dMid1),
    front.at(m - openHalf, ceilH, dRear + 4.5),
    front.at(m + openHalf, ceilH, dRear + 4.5),
    front.at(m + openHalf, ceilH, dMid1));
  front.quad(lightBeyond,
    front.at(m - openHalf, ceilH, dRear + 4.5),
    front.at(m - openHalf, ceilH, dRear - 0.02),
    front.at(m + openHalf, ceilH, dRear - 0.02),
    front.at(m + openHalf, ceilH, dRear + 4.5));
  if (ceilH > breezeHead + 0.02) {
    front.quad(breezeCeil,
      front.at(m - openHalf, breezeHead, dMid1),
      front.at(m + openHalf, breezeHead, dMid1),
      front.at(m + openHalf, ceilH, dMid1),
      front.at(m - openHalf, ceilH, dMid1));
  }

  // Open gray interior breezeway side walls brightening toward the open rear exit.
  for (const sign of [-1, 1]) {
    const uSide = m + sign * openHalf;
    const emitSideWall = (col, da, db, yLo, yHi) => {
      const p0 = front.at(uSide, yLo, da);
      const p1 = front.at(uSide, yLo, db);
      const p2 = front.at(uSide, yHi, db);
      const p3 = front.at(uSide, yHi, da);
      if (sign < 0) front.quad(col, p1, p0, p3, p2);
      else front.quad(col, p0, p1, p2, p3);
    };
    emitSideWall(breezeWall, 0.02, dMid1, base, breezeHead);
    emitSideWall(breezeMid, dMid1, dRear + 5.2, base, ceilH);
    emitSideWall(breezeSunWall, dRear + 5.2, dRear - 0.02, eastFloor - 0.1, ceilH);

    for (const dRib of [-4.2, -9.2, -14.2, -22.5, -28.0]) {
      const yFl = dRib > dMid1 ? base : eastFloor;
      const yTop = dRib > dMid1 ? breezeHead : ceilH;
      const cPil = dRib < dRear + 7 ? wall : concreteDark;
      front.box(cPil,
        sign < 0 ? uSide : uSide - 0.20,
        sign < 0 ? uSide + 0.20 : uSide,
        yFl, yTop, dRib + 0.15, dRib - 0.15);
    }
    for (const dDoor of [-6.7, -11.7]) {
      const uIn = sign < 0 ? uSide + 0.04 : uSide - 0.04;
      const l = sign < 0 ? uSide : uIn;
      const r = sign < 0 ? uIn : uSide;
      front.box(winFrame, l, r, base, base + 2.24, dDoor + 0.56, dDoor - 0.56);
    }
  }

  // Sunlit exterior rear apron outside the open East breezeway exit so real sky shines through.
  const dApronOut = dRear - 2.10;
  front.quad(lightBeyond,
    front.at(m - openHalf - 0.35, eastFloor + 0.02, dRear),
    front.at(m + openHalf + 0.35, eastFloor + 0.02, dRear),
    front.at(m + openHalf + 0.35, eastFloor - 0.08, dApronOut),
    front.at(m - openHalf - 0.35, eastFloor - 0.08, dApronOut));

  // 6. Dark vertical steel bars over the open gray walk-through + recessed open tubular gate
  // aligned with walk-sites.js colliders at dGate = -0.85.
  const dTransom = -0.28;
  const dGate = -0.85;
  const gateH = base + 2.42;

  // Bold dark vertical bars spanning full width across the transom over the open walk-through.
  front.box(gateMetal, m - openHalf, m + openHalf, gateH, gateH + 0.085, dTransom + 0.045, dTransom - 0.045);
  front.box(gateMetal, m - openHalf, m + openHalf, breezeHead - 0.07, breezeHead, dTransom + 0.045, dTransom - 0.045);
  for (let u = m - openHalf + 0.18; u < m + openHalf - 0.10; u += 0.185) {
    front.box(gateMetal, u - 0.024, u + 0.024, gateH + 0.08, breezeHead - 0.06, dTransom + 0.032, dTransom - 0.032);
  }

  // Recessed gate header & fixed flanking dark vertical bar panels + open ajar center leaves.
  front.box(gateMetal, m - openHalf, m + openHalf, gateH, gateH + 0.08, dGate + 0.045, dGate - 0.045);
  const leafSpan = 1.48;
  for (const sign of [-1, 1]) {
    const uOuter = sign < 0 ? m - openHalf : m + leafSpan;
    const uInner = sign < 0 ? m - leafSpan : m + openHalf;
    const uPost = sign < 0 ? m - leafSpan : m + leafSpan;
    front.box(gateMetal, uPost - 0.048, uPost + 0.048, base, gateH, dGate + 0.05, dGate - 0.05);
    front.box(gateMetal, uOuter, uInner, base + 0.06, base + 0.24, dGate + 0.03, dGate - 0.03);
    front.box(gateMetal, uOuter, uInner, base + 1.24, base + 1.31, dGate + 0.032, dGate - 0.032);
    front.box(gateMetal, uOuter, uInner, gateH - 0.07, gateH, dGate + 0.035, dGate - 0.035);
    for (let u = uOuter + 0.16; u < uInner - 0.08; u += 0.175) {
      front.box(gateMetal, u - 0.020, u + 0.020, base + 0.24, gateH - 0.06, dGate + 0.026, dGate - 0.026);
    }

    // Partially ajar hinged gate leaf swinging ~68 deg inward so sky beyond & open passage read clearly.
    const leafW = 1.36;
    const swing = 1.18;
    const dirU = -sign * Math.cos(swing);
    const dirD = -Math.sin(swing);
    const leafAt = (t, y) => [uPost + dirU * leafW * t, y, dGate + dirD * leafW * t];
    front.strut(gateMetal, leafAt(0, base + 0.12), leafAt(1, base + 0.12), 0.05);
    front.strut(gateMetal, leafAt(0, base + 1.28), leafAt(1, base + 1.28), 0.046);
    front.strut(gateMetal, leafAt(0, gateH - 0.05), leafAt(1, gateH - 0.05), 0.05);
    front.strut(gateMetal, leafAt(1, base + 0.10), leafAt(1, gateH - 0.02), 0.05);
    front.strut(gateHighlight, leafAt(0.92, base + 1.02), leafAt(0.92, base + 1.25), 0.04);
    for (let k = 1; k <= 7; k++) {
      const t = k / 8;
      front.strut(gateMetal, leafAt(t, base + 0.12), leafAt(t, gateH - 0.05), 0.028);
    }
  }
}

// Concrete entry walk, pale sky-blue low planter walls, chartreuse clipped hedges,
// spiky yellow-green plants, reddish stone monument slab (INSTITUTE OF / HUMAN / KINETICS + disc),
// and slim grey pole right of portal.
function buildForecourt(block, front, ground, base) {
  const w = front.width;
  const m = w * 0.5;
  const gAt = (u, d) => {
    const [x, , z] = front.at(u, 0, d);
    return ground(x, z);
  };

  // 1. Pale sky blue low planter walls flanking the thin dark grey blade walls.
  const planterWings = [
    [0.35, m - 4.22],
    [m + 4.22, w - 0.35],
  ];
  for (const [wingIdx, [u0, u1]] of planterWings.entries()) {
    const dOut = 1.18;
    const wallT = 0.16;
    const midY = base + 0.20;
    const topY = base + 0.52;
    const botBlueY = base - 0.12;
    const soilY = base + 0.38;
    const gMin = Math.min(gAt(u0, dOut), gAt(u1, dOut), gAt((u0 + u1) * 0.5, dOut));
    front.box(plinth, u0, u1, gMin - 0.38, botBlueY, dOut, 0);
    // Two 0.32 m courses keep uniform pale sky-blue tint (below Block.face glass threshold).
    for (const [yLo, yHi] of [[botBlueY, midY], [midY, topY]]) {
      front.box(skyBlue, u0, u1, yLo, yHi, dOut, dOut - wallT, {
        front: skyBlue, side: skyBlueShade, top: skyBlueCap,
      });
      front.box(skyBlueShade, u0, u0 + wallT, yLo, yHi, dOut - wallT, 0);
      front.box(skyBlueShade, u1 - wallT, u1, yLo, yHi, dOut - wallT, 0);
    }
    front.box(skyBlueCap, u0 - 0.03, u1 + 0.03, topY, topY + 0.07, dOut + 0.03, dOut - wallT - 0.03);
    front.box(skyBlueCap, u0 - 0.03, u0 + wallT + 0.03, topY, topY + 0.07, dOut - wallT, 0);
    front.box(skyBlueCap, u1 - wallT - 0.03, u1 + 0.03, topY, topY + 0.07, dOut - wallT, 0);
    front.quad(soil,
      front.at(u0 + wallT, soilY, dOut - wallT),
      front.at(u1 - wallT, soilY, dOut - wallT),
      front.at(u1 - wallT, soilY, 0.02),
      front.at(u0 + wallT, soilY, 0.02));
    const plants = Math.floor((u1 - u0 - 0.6) / 1.12);
    for (let i = 0; i <= plants; i++) {
      const pu = u0 + 0.55 + ((u1 - u0 - 1.1) * i) / Math.max(1, plants);
      spikyPlant(block, front, pu, 0.56 + 0.06 * ((i % 3) - 1), soilY, 0.92 + 0.14 * (i % 2), wingIdx * 31 + i * 7);
    }
  }

  // 2. Concrete entry walk leading from breezeway under awning out to mapped walk (d = 8.35).
  const slabStrip = (col, l, r, dNear, dFar, lift = 0.048) => {
    const p0 = front.at(l, gAt(l, dFar) + lift, dFar);
    const p1 = front.at(r, gAt(r, dFar) + lift, dFar);
    const p2 = front.at(r, gAt(r, dNear) + lift, dNear);
    const p3 = front.at(l, gAt(l, dNear) + lift, dNear);
    front.quad(col, p0, p1, p2, p3);
  };
  for (let i = 0; i < 3; i++) {
    const d0 = i * 1.2, d1 = d0 + 1.17;
    slabStrip(i % 2 ? walkB : walkA, m - 2.95, m + 2.95, d0, d1, 0.056);
    slabStrip(walkCurb, m - 3.08, m - 2.95, d0, d1 + 0.03, 0.066);
    slabStrip(walkCurb, m + 2.95, m + 3.08, d0, d1 + 0.03, 0.066);
  }
  for (let i = 0; i < 4; i++) {
    const d0 = 3.60 + i * 1.20;
    const d1 = Math.min(8.42, d0 + 1.17);
    slabStrip(i % 2 ? walkA : walkB, m - 1.92, m + 1.92, d0, d1, 0.048);
    slabStrip(walkCurb, m - 2.05, m - 1.92, d0, d1 + 0.03, 0.058);
    slabStrip(walkCurb, m + 1.92, m + 2.05, d0, d1 + 0.03, 0.058);
  }
  for (const [u0, u1] of planterWings) {
    const panels = 8;
    for (let i = 0; i < panels; i++) {
      const l = u0 + ((u1 - u0) * i) / panels;
      const r = u0 + ((u1 - u0) * (i + 1)) / panels - 0.025;
      slabStrip(i % 2 ? walkB : walkA, l, r, 1.18, 2.15, 0.042);
    }
  }

  // 3. Chartreuse clipped hedges & spiky yellow-green plants lining the concrete walk.
  clippedHedgeAlongD(block, front, ground, m - 2.45, 3.65, 6.72, 0.34, 0.56, 5);
  clippedHedgeAlongD(block, front, ground, m + 2.45, 3.65, 6.72, 0.34, 0.56, 13);
  clippedHedge(block, front, ground, m - 13.0, m - 9.4, 6.38, 0.32, 0.44, 19);
  clippedHedge(block, front, ground, m - 4.7, m - 2.75, 6.38, 0.32, 0.44, 27);
  clippedHedge(block, front, ground, m + 2.75, m + 13.0, 6.38, 0.32, 0.44, 33);

  for (const sign of [-1, 1]) {
    for (const [k, dPos] of [3.95, 4.95, 5.95].entries()) {
      const pu = m + sign * 2.98;
      spikyPlant(block, front, pu, dPos, gAt(pu, dPos) + 0.02, 0.96, (sign < 0 ? 40 : 70) + k * 5);
    }
  }
  for (const [k, pu] of [m - 12.6, m - 10.6, m - 3.6, m + 3.6, m + 7.2, m + 10.5, m + 12.6].entries()) {
    spikyPlant(block, front, pu, 5.78, gAt(pu, 5.78) + 0.02, 0.92, 95 + k * 9);
  }

  // 4. Reddish stone slab monument at LEFT with pale "INSTITUTE OF / HUMAN / KINETICS" + small disc.
  const monU = m - 7.10;
  const monD = 4.58;
  const monG = gAt(monU, monD);
  const monHalfW = 1.92;
  const monBot = monG + 0.34;
  const monTop = monG + 1.66;
  const monFaceD = monD + 0.20;

  // Low stone/concrete foundation plinth anchored into terrain.
  front.box(monumentPlinth, monU - 2.08, monU + 2.08, monG - 0.42, monG + 0.22, monD + 0.36, monD - 0.36);
  // Recessed dark reddish reveal course.
  front.box(monumentDark, monU - 1.96, monU + 1.96, monG + 0.22, monBot, monD + 0.25, monD - 0.25);
  // Main reddish stone slab rendered in four subtle horizontal ashlar stone courses.
  const courses = 4;
  const courseH = (monTop - monBot) / courses;
  for (let c = 0; c < courses; c++) {
    const y0 = monBot + c * courseH;
    const y1 = y0 + courseH - (c < courses - 1 ? 0.012 : 0);
    const tone = c % 2 === 0 ? monumentBody : monumentStoneAlt;
    front.box(tone, monU - monHalfW, monU + monHalfW, y0, y1, monFaceD, monD - 0.20, {
      front: tone, back: monumentDark, side: monumentDark, top: monumentCap,
    });
    if (c < courses - 1) {
      front.box(monumentDark, monU - monHalfW + 0.01, monU + monHalfW - 0.01, y1, y0 + courseH, monFaceD - 0.01, monD - 0.19);
    }
  }
  // Projecting reddish stone coping cap ledge.
  front.box(monumentCap, monU - 1.97, monU + 1.97, monTop, monTop + 0.08, monD + 0.24, monD - 0.24);

  // Small pale circular emblem disc at left of slab face.
  monumentDisc(block, front, monU - 1.38, monG + 1.02, 0.26, monFaceD);
  // Three stacked pale lines: INSTITUTE OF / HUMAN / KINETICS.
  const uText = monU + 0.36;
  monumentTextLine(front, 'INSTITUTE OF', uText, monG + 1.28, 0.165, 0.23, 0.052, 0.046, monFaceD);
  monumentTextLine(front, 'HUMAN',        uText, monG + 0.88, 0.22,  0.27, 0.075, 0.054, monFaceD);
  monumentTextLine(front, 'KINETICS',     uText, monG + 0.48, 0.205, 0.27, 0.064, 0.052, monFaceD);

  // Low chartreuse border & spiky yellow-green accent tufts flanking the monument.
  clippedHedge(block, front, ground, monU - 1.85, monU + 1.85, monD + 0.82, 0.26, 0.34, 61);
  for (const [k, du] of [-2.38, 2.38].entries()) {
    const pu = monU + du;
    spikyPlant(block, front, pu, monD + 0.10, gAt(pu, monD + 0.10) + 0.02, 1.05, 130 + k * 11);
  }

  // 5. Slim grey pole RIGHT of portal.
  const poleU = m + 4.95;
  const poleD = 4.20;
  const poleG = gAt(poleU, poleD);
  front.box(poleBase, poleU - 0.18, poleU + 0.18, poleG - 0.34, poleG + 0.18, poleD + 0.18, poleD - 0.18);
  front.cyl(poleLight, poleU, poleD, poleG + 0.18, poleG + 0.32, 0.078, 0.052, 12, true);
  front.cyl(poleGrey, poleU, poleD, poleG + 0.30, poleG + 7.55, 0.046, 0.024, 12, true);
  front.cyl(poleLight, poleU, poleD, poleG + 1.55, poleG + 1.62, 0.056, 0.056, 10, true);
  front.cyl(poleLight, poleU, poleD, poleG + 7.55, poleG + 7.67, 0.048, 0.015, 10, true);
}

// Bespoke renderer for the Institute of Human Kinetics (b-191787002).
export function kinetics(spec) {
  if (!spec || !spec.building || spec.building.id !== IHK_ID) return false;

  const { block, ring, bottom, ground } = spec;
  const n = ring.length;

  // Locate the long West-facing front edge (normal pointing West, -X) dynamically
  // from the mapped ring while keeping every original vertex intact.
  let frontIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b.x - a.x, dz = b.y - a.y;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const outX = dz / len; // CCW outward normal X
    if (outX < -0.9 && len > bestScore) {
      bestScore = len;
      frontIdx = i;
    }
  }
  const eastIdx = (frontIdx + 6) % n; // Opposite East edge (edge 4)
  const southIdx = (frontIdx + 7) % n; // South alley edge beside VSU Gymnasium (edge 5)

  const frames = ring.map((a, i) => makeFrame(block, a, ring[(i + 1) % n]));
  const front = frames[frontIdx];
  const east = frames[eastIdx];

  // Anchor single-storey floor to the flat West entrance threshold so the front
  // never floats above grade due to the uphill northern DEM cell.
  const frontMid = ring[frontIdx].clone().lerp(ring[(frontIdx + 1) % n], 0.5);
  const eastMid = ring[eastIdx].clone().lerp(ring[(eastIdx + 1) % n], 0.5);
  const base = ground(frontMid.x, frontMid.y) + 0.16;
  const eastFloor = ground(eastMid.x, eastMid.y) + 0.12;
  const eaveY = base + 3.68;   // Horizontal deep eave clears East rear breezeway & uphill NE corner
  const hipSlopeWE = 0.34;     // Wing hipped corrugated roofs clearly visible from eye level
  const hipSlopeNS = 0.44;
  const hipMeta = createHipRoofMeta(ring, eaveY, frontIdx, hipSlopeWE, hipSlopeNS);

  // 1. Perimeter plinth & main single-storey walls preserving every mapped corner verbatim.
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const f = frames[i];
    const w = f.width;

    // Continuous foundation plinth down to spec.bottom using exact ring corners.
    block.face(plinth, [b.x, bottom, b.y], [a.x, bottom, a.y], [a.x, base, a.y], [b.x, base, b.y]);

    if (i === frontIdx) {
      // West frontage: split cleanly around the open central gray breezeway (m +- 2.85).
      const m = w * 0.5;
      const openHalf = 2.85;
      const lEnd = m - openHalf;
      const rStart = m + openHalf;

      block.face(wall, [b.x, base, b.y], f.at(lEnd, base, 0), f.at(lEnd, eaveY, 0), [b.x, eaveY, b.y]);
      block.face(wall, f.at(rStart, base, 0), [a.x, base, a.y], [a.x, eaveY, a.y], f.at(rStart, eaveY, 0));

      // Flanking wings: structural pilasters & three dark window banks per wing.
      const wings = [
        [0.42, m - 4.20],
        [m + 4.20, w - 0.42],
      ];
      for (const [u0, u1] of wings) {
        const bays = 3;
        const pitch = (u1 - u0) / bays;
        for (let k = 0; k <= bays; k++) {
          const px = u0 + k * pitch;
          f.box(wallShade, px - 0.14, px + 0.14, base, eaveY, 0.08, -0.02);
        }
        for (let k = 0; k < bays; k++) {
          const bl = u0 + k * pitch + 0.34;
          const br = u0 + (k + 1) * pitch - 0.34;
          darkWindowBank(f, bl, br, base + 1.08, base + 2.74, 4, 0);
        }
      }
      // Subtle horizontal frieze trim tucked under the deep front eave.
      f.box(wallShade, 0, m - 4.13, eaveY - 0.22, eaveY, 0.06, 0);
      f.box(wallShade, m + 4.13, w, eaveY - 0.22, eaveY, 0.06, 0);
    } else if (i === eastIdx) {
      // East rear elevation: open sunlit rear breezeway exit aligned with front center
      // so real sky shines straight through the open gray walk-through.
      const [fcx, , fcz] = front.at(front.width * 0.5, 0, 0);
      const mEast = (fcx - b.x) * f.ux + (fcz - b.y) * f.uz;
      const openHalf = 2.85;
      const lEnd = Math.max(2, mEast - openHalf);
      const rStart = Math.min(w - 2, mEast + openHalf);
      const rearHead = Math.min(eaveY - 0.02, Math.max(base + 3.44, eastFloor + 2.48));

      block.face(wall, [b.x, base, b.y], f.at(lEnd, base, 0), f.at(lEnd, eaveY, 0), [b.x, eaveY, b.y]);
      block.face(wall, f.at(rStart, base, 0), [a.x, base, a.y], [a.x, eaveY, a.y], f.at(rStart, eaveY, 0));
      if (eaveY > rearHead + 0.01) {
        f.panel(wall, lEnd, rStart, rearHead, eaveY, 0);
      }
      f.panel(plinth, lEnd, rStart, bottom, eastFloor, 0);
      f.box(wallShade, lEnd - 0.16, lEnd + 0.04, eastFloor, rearHead, 0.10, -0.05);
      f.box(wallShade, rStart - 0.04, rStart + 0.16, eastFloor, rearHead, 0.10, -0.05);

      for (const [u0, u1] of [[1.0, lEnd - 0.9], [rStart + 0.9, w - 1.0]]) {
        const count = Math.max(1, Math.floor((u1 - u0) / 4.2));
        const pitch = (u1 - u0) / count;
        for (let k = 0; k < count; k++) {
          const bl = u0 + k * pitch + 0.35;
          const br = u0 + (k + 1) * pitch - 0.35;
          darkWindowBank(f, bl, br, eastFloor + 0.90, Math.min(eaveY - 0.34, eastFloor + 2.34), 3, 0);
        }
      }
    } else {
      // North stepped walls & South alley wall: exact mapped corners + cohesive dark windows.
      block.face(wall, [b.x, base, b.y], [a.x, base, a.y], [a.x, eaveY, a.y], [b.x, eaveY, b.y]);
      f.box(wallShade, 0, w, eaveY - 0.22, eaveY, 0.05, 0);
      if (w >= 4.5) {
        const count = Math.max(1, Math.floor((w - 1.6) / 4.6));
        const pitch = (w - 1.6) / count;
        for (let k = 0; k < count; k++) {
          const bl = 0.8 + k * pitch + 0.35;
          const br = 0.8 + (k + 1) * pitch - 0.35;
          const [mx, , mz] = f.at((bl + br) * 0.5, 0, 0);
          const gLocal = ground(mx, mz);
          const sill = Math.max(base + 1.08, gLocal + 0.65);
          const head = Math.min(eaveY - 0.36, sill + 1.58);
          if (head - sill >= 0.72) {
            if (i === southIdx) {
              clerestoryBank(f, bl, br, sill, head, 4);
            } else if (head - sill < 1.15) {
              clerestoryBank(f, bl, br, sill, head, 4);
            } else {
              darkWindowBank(f, bl, br, sill, head, 4, 0);
            }
          }
        }
      }
    }
  }

  // 2. Wing hipped corrugated silver roofs sloping down toward viewer with deep eaves.
  const [, , zBL] = front.at(front.width * 0.5 - 4.13, 0, 0);
  const [, , zBR] = front.at(front.width * 0.5 + 4.13, 0, 0);
  buildHippedRoof(block, ring, frontIdx, hipMeta, { zMin: Math.min(zBL, zBR), zMax: Math.max(zBL, zBR) });

  // 3. Broad steep silver corrugated roof between two tall dark grey thin blade walls,
  // shallow pale cream awning on slim poles, and dark vertical bars over open gray walk-through.
  buildCentralPortal(block, front, east, ground, base, bottom, eastFloor, hipMeta);

  // 4. Sky-blue planter walls, concrete walk, chartreuse hedges, spiky plants,
  // reddish stone monument (INSTITUTE OF / HUMAN / KINETICS + disc), and slim grey pole.
  buildForecourt(block, front, ground, base);

  return true;
}
