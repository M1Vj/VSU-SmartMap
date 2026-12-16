// VSU Main Campus verified corridor streetlights and matched EcoPark shaded verge.
// Static, indexed, economical Three.js scene builder — no DOM or browser globals.
//
// Evidence & placement discipline (all individual post coordinates are estimates
// anchored strictly to mapped VSU corridors; never scatters all 200 posts):
// - Source basis: Oct 2022 VSU lamp_post_1.jpg, lamp_post_2.jpg,
//   lamp_post_3.jpg, and VSU news article 2260 ("200 solar-powered lamp posts
//   in VSU main campus now fully operational"), plus SmartMap EcoPark z-742370441
//   IMG-0279.
// - Verified solar corridors (style: 'solar-street', power: 'solar'):
//   * Gym approach: Gymnatorium Access Road r-1392884379 -> SW Gym road r-896491530
//     approaching VSU Gymnasium (b-191787031).
//   * Research approach: main research avenue r-735397705 seg 5 fronting Advance
//     Research & Innovation Center (b-1058619381) toward ODREX/NARC/NCRC.
//   * Admin approach: curving uphill road r-191787053 toward VSU Administration
//     Building (b-191787027), well clear of terraces.js stairs/amphitheater.
//   Design: slim black tapered pole, flared octagonal foot on concrete footing,
//   cantilever LED head toward road, tilted rectangular top solar panel (facing
//   world True South +Z for 10.74 deg N latitude).
// - VSU Mall lawn side ONLY (style: 'paired-lantern', power: 'solar'):
//   * Central grassy VSU Mall edge along r-591559727 north/lawn side beyond the
//     Upper Centennial Gate lanterns (centennial.js). Never placed on unverified
//     roads or outer non-lawn sides.
//   Design: tapered octagonal foot, slim dark pole with stepped black top cap,
//   twin scroll-braced arms holding paired hanging octagonal frosted lanterns
//   with dark corner edging, dark fretwork mullions, and black octagonal caps.
// - EcoPark shaded verge (style: 'ecopark-electric', power: 'electric'):
//   * Defensible mapped match for IMG-0279 along curving r-191787040 seg 2->3
//     bordering VSU Eco-Park (z-742370441) on the left (downhill SW direction):
//     1.35 m grass strip beside curving road, short ~33.5 m narrow raised paved
//     walk (1.10 m wide, +0.055 m top below +0.060 m avatar walking level),
//     3 single-head slim dark electric poles (no solar panel) on the shaded
//     verge, and 2 park benches tucked beyond into z-742370441. Strictly NO
//     fencing and NO invented full-park loop.
// - Explicitly excluded unlit corridors:
//   * Banacon Drive (unlit / excluded).
//   * DPM to PhilRootcrops access road r-894552641 (unlit / excluded; all posts
//     remain >= 25 m away, and Research posts >= 45 m away).

import * as THREE from 'three';
import {
  STREETLIGHT_POSTS,
  ECOPARK_VERGE_SPEC,
  STREETLIGHT_COLLIDERS,
  EXCLUDED_CORRIDORS,
  STREETLIGHT_SIGHTLINES,
} from './light-plan.js';

export {
  STREETLIGHT_POSTS,
  ECOPARK_VERGE_SPEC,
  STREETLIGHT_COLLIDERS,
  EXCLUDED_CORRIDORS,
  STREETLIGHT_SIGHTLINES,
};

const { sin, cos, hypot, PI } = Math;
const TAU = PI * 2;
const SOLAR_TILT = 20 * PI / 180; // South-facing panel pitch (+Z is True South)

// Calibrated matte campus palette for MeshLambertMaterial vertex colors.
const C = Object.freeze({
  // Slim matte-black / dark iron poles, flared/tapered feet, caps, edging & fretwork
  poleDark: 0x1b1f23,
  poleMid: 0x252b30,
  poleHi: 0x31383f,
  ironDeep: 0x14171a,
  ironCap: 0x1f2428,
  bracket: 0x22272c,

  // Concrete footings, raised walk slabs, curb & joints
  footingTop: 0xa6a399,
  footingSide: 0x8f8c83,
  walkA: 0xbcb9af,
  walkB: 0xb4b1a7,
  walkCurb: 0xcdc9be,
  walkSide: 0x8d8a81,
  walkJoint: 0x77756d,

  // Solar panel frame, backing pack & photovoltaic cells
  panelFrame: 0x2a3138,
  panelRim: 0x8b959e,
  pvCellA: 0x1a2e52,
  pvCellB: 0x213964,
  pvGrid: 0x7c90a8,

  // Frosted lantern glass & luminaire diffusers
  frostedTop: 0xf4f1e6,
  frostedMid: 0xede9dc,
  frostedLow: 0xe2ded0,
  ledLens: 0xf5f6ee,
  bowlLens: 0xf1ede1,

  // EcoPark weathered timber/concrete benches
  benchFrame: 0x5c5e5a,
  benchFrameDark: 0x454744,
  benchWoodA: 0x8b6a4b,
  benchWoodB: 0x7d5e42,
});

// Compact indexed BufferGeometry builder with strict degeneracy guard and flat normals.
class IndexedBatch {
  positions = [];
  colors = [];
  indices = [];
  #color = new THREE.Color();

  face(hex, ...points) {
    if (points.length < 3) return;
    // Reject degenerate faces before emitting indices.
    const a = points[0];
    let areaSum = 0;
    for (let i = 2; i < points.length; i++) {
      const b = points[i - 1], c = points[i];
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      const cx = e1y * e2z - e1z * e2y;
      const cy = e1z * e2x - e1x * e2z;
      const cz = e1x * e2y - e1y * e2x;
      areaSum += 0.5 * hypot(cx, cy, cz);
    }
    if (areaSum < 1e-5) return;

    const first = this.positions.length / 3;
    this.#color.setHex(hex);
    const { r, g, b } = this.#color;
    for (const p of points) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(r, g, b);
    }
    for (let i = 2; i < points.length; i++) {
      this.indices.push(first, first + i - 1, first + i);
    }
  }

  mesh(name, material, { castShadow = true, receiveShadow = true } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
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
}

// Local-frame geometry emitter bound to a world origin (ox, oy, oz) and yaw.
// Local +Z aligns to (sin(yaw), cos(yaw)), local +X aligns to (cos(yaw), -sin(yaw)).
function makeRig(ox, oy, oz, yaw) {
  const c = cos(yaw), s = sin(yaw);
  const toWorld = (lx, ly, lz) => [
    ox + lx * c + lz * s,
    oy + ly,
    oz - lx * s + lz * c,
  ];

  // Emit a right-handed axis-aligned box in local frame (optional world override).
  function box(batch, color, cx, cy, cz, w, h, d, xform = toWorld) {
    const x0 = cx - w * 0.5, x1 = cx + w * 0.5;
    const y0 = cy - h * 0.5, y1 = cy + h * 0.5;
    const z0 = cz - d * 0.5, z1 = cz + d * 0.5;
    const p = (x, y, z) => xform(x, y, z);
    const colTop = typeof color === 'object' ? color.top : color;
    const colSide = typeof color === 'object' ? color.side : color;
    const colBot = typeof color === 'object' ? (color.bot ?? color.side) : color;
    batch.face(colSide, p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)); // +Z
    batch.face(colSide, p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)); // -Z
    batch.face(colSide, p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)); // +X
    batch.face(colSide, p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)); // -X
    batch.face(colTop, p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0));  // +Y
    batch.face(colBot, p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1));  // -Y
  }

  // Emit a vertical faceted frustum around local (cx, cz) from y0..y1 with r0..r1.
  function frustum(batch, cx, cz, y0, r0, y1, r1, sides, rot, sideColor, topColor, botColor) {
    const ring = (y, r) => Array.from({ length: sides }, (_, i) => {
      const a = rot + (i * TAU) / sides;
      return toWorld(cx + r * cos(a), y, cz - r * sin(a));
    });
    const lo = ring(y0, r0);
    const hi = ring(y1, r1);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const col = Array.isArray(sideColor) ? sideColor[i % sideColor.length] : sideColor;
      if (r0 > 1e-4 && r1 > 1e-4) {
        batch.face(col, lo[i], lo[j], hi[j], hi[i]);
      } else if (r1 <= 1e-4 && r0 > 1e-4) {
        batch.face(col, lo[i], lo[j], toWorld(cx, y1, cz));
      } else if (r0 <= 1e-4 && r1 > 1e-4) {
        batch.face(col, toWorld(cx, y0, cz), hi[j], hi[i]);
      }
    }
    if (topColor !== undefined && r1 > 1e-4) {
      const tc = toWorld(cx, y1, cz);
      for (let i = 0; i < sides; i++) {
        batch.face(topColor, tc, hi[i], hi[(i + 1) % sides]);
      }
    }
    if (botColor !== undefined && r0 > 1e-4) {
      const bc = toWorld(cx, y0, cz);
      for (let i = 0; i < sides; i++) {
        batch.face(botColor, bc, lo[(i + 1) % sides], lo[i]);
      }
    }
  }

  // Emit a polygonal tube/strut connecting local 3D endpoints a -> b.
  function tube(batch, color, a, b, rA, rB = rA, sides = 6, capA = true, capB = true) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const ax = dx / len, ay = dy / len, az = dz / len;
    const ref = Math.abs(ay) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    // u = normalize(ref x axis), v = axis x u -> right-handed (u, v, axis)
    let ux = ref[1] * az - ref[2] * ay;
    let uy = ref[2] * ax - ref[0] * az;
    let uz = ref[0] * ay - ref[1] * ax;
    const uLen = hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;
    const vx = ay * uz - az * uy;
    const vy = az * ux - ax * uz;
    const vz = ax * uy - ay * ux;

    const ring = (p, r) => Array.from({ length: sides }, (_, i) => {
      const t = (i * TAU) / sides;
      const ct = cos(t) * r, st = sin(t) * r;
      return toWorld(p[0] + ux * ct + vx * st, p[1] + uy * ct + vy * st, p[2] + uz * ct + vz * st);
    });
    const r0 = ring(a, rA), r1 = ring(b, rB);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      batch.face(color, r0[i], r0[j], r1[j], r1[i]);
    }
    if (capB && rB > 1e-4) {
      const wb = toWorld(...b);
      for (let i = 0; i < sides; i++) batch.face(color, wb, r1[i], r1[(i + 1) % sides]);
    }
    if (capA && rA > 1e-4) {
      const wa = toWorld(...a);
      for (let i = 0; i < sides; i++) batch.face(color, wa, r0[(i + 1) % sides], r0[i]);
    }
  }

  return { toWorld, box, frustum, tube };
}

// Family 1: Solar street light (Gym, Research, Admin approaches).
// Slim black pole, flared foot on concrete pad, cantilevered roadward LED head,
// tilted rectangular top solar panel facing world True South (+Z).
function emitSolarStreetlight(metal, glass, post, ground) {
  const gy = ground(post.x, post.z);
  const rig = makeRig(post.x, gy, post.z, post.yaw);
  const poleShades = [C.poleDark, C.poleMid, C.poleDark, C.ironDeep];

  // Grounded square concrete footing seated below grade to resist slope gaps.
  rig.box(metal, { top: C.footingTop, side: C.footingSide }, 0, -0.07, 0, 0.42, 0.30, 0.42);
  // Square anchor flange + 4 corner bolt bosses.
  rig.box(metal, C.ironDeep, 0, 0.095, 0, 0.30, 0.032, 0.30);
  for (const sx of [-0.11, 0.11]) {
    for (const sz of [-0.11, 0.11]) {
      rig.box(metal, C.poleHi, sx, 0.122, sz, 0.026, 0.024, 0.026);
    }
  }

  // Flared black octagonal foot (distinctive broad flare tapering into slim shaft).
  const rot = PI / 8;
  rig.frustum(metal, 0, 0, 0.11, 0.146, 0.34, 0.112, 8, rot, poleShades, undefined, C.ironDeep);
  rig.frustum(metal, 0, 0, 0.34, 0.112, 0.64, 0.078, 8, rot, poleShades);
  rig.frustum(metal, 0, 0, 0.64, 0.086, 0.72, 0.084, 8, rot, C.poleHi, C.poleHi, C.ironDeep);
  rig.frustum(metal, 0, 0, 0.72, 0.074, 0.82, 0.062, 8, rot, poleShades);

  // Slim tapered matte-black steel pole + small lower access hatch boss.
  rig.frustum(metal, 0, 0, 0.82, 0.062, 5.26, 0.042, 8, rot, poleShades, C.ironCap);
  rig.box(metal, C.poleHi, 0, 1.32, -0.056, 0.062, 0.28, 0.026);

  // Cantilever luminaire arm projecting toward served road (+Z) with lower strut.
  rig.tube(metal, C.bracket, [0, 4.66, 0.02], [0, 4.92, 0.84], 0.024, 0.021, 6);
  rig.tube(metal, C.ironDeep, [0, 4.38, 0.04], [0, 4.78, 0.44], 0.014, 0.014, 4);

  // Tapered rectangular black LED luminaire housing tilted slightly upward toward road.
  const headPitch = -0.10;
  const ch = cos(headPitch), sh = sin(headPitch);
  const headXform = (lx, ly, lz) => rig.toWorld(
    lx,
    4.94 + ly * ch - lz * sh,
    0.96 + ly * sh + lz * ch,
  );
  rig.box(metal, { top: C.poleMid, side: C.poleDark, bot: C.ironDeep }, 0, 0.012, 0, 0.24, 0.068, 0.56, headXform);
  rig.box(metal, C.poleHi, 0, 0.048, -0.04, 0.18, 0.018, 0.36, headXform);
  rig.box(glass, C.ledLens, 0, -0.028, 0.03, 0.175, 0.016, 0.42, headXform);

  // Top solar panel mounting yoke + compact battery pack + tilted rectangular PV panel.
  // Orient panel toward world True South (+Z) at 20 deg pitch (10.74 deg N latitude).
  rig.frustum(metal, 0, 0, 5.26, 0.046, 5.44, 0.038, 6, 0, C.bracket, C.poleHi);
  const ct = cos(SOLAR_TILT), st = sin(SOLAR_TILT);
  const panelCenterY = gy + 5.50;
  const panelWorld = (lx, ly, lz) => [
    post.x + lx,
    panelCenterY + ly * ct - lz * st,
    post.z + ly * st + lz * ct,
  ];
  // Underside controller / battery housing tucked beneath the tilted rectangular panel.
  rig.box(metal, { top: C.ironDeep, side: C.poleDark, bot: C.ironDeep }, 0, -0.052, -0.03, 0.34, 0.068, 0.24, panelWorld);
  // Tilted rectangular anodized aluminum solar panel body (0.98 m x 0.62 m).
  rig.box(metal, { top: C.panelRim, side: C.panelFrame, bot: C.ironDeep }, 0, 0, 0, 0.98, 0.038, 0.62, panelWorld);
  // Segmented photovoltaic cell face on top of the rectangular panel (4 x 2 grid).
  const cols = 4, rows = 2;
  const innerW = 0.90, innerD = 0.54;
  const cw = innerW / cols, cd = innerD / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x0 = -innerW * 0.5 + i * cw + 0.012;
      const x1 = x0 + cw - 0.024;
      const z0 = -innerD * 0.5 + j * cd + 0.012;
      const z1 = z0 + cd - 0.024;
      const yTop = 0.023;
      metal.face(
        (i + j) % 2 ? C.pvCellA : C.pvCellB,
        panelWorld(x0, yTop, z1),
        panelWorld(x1, yTop, z1),
        panelWorld(x1, yTop, z0),
        panelWorld(x0, yTop, z0),
      );
    }
  }
  // Thin bright cell-divider busbar strips across the panel top.
  for (let i = 1; i < cols; i++) {
    const bx = -innerW * 0.5 + i * cw;
    metal.face(
      C.pvGrid,
      panelWorld(bx - 0.006, 0.025, innerD * 0.5),
      panelWorld(bx + 0.006, 0.025, innerD * 0.5),
      panelWorld(bx + 0.006, 0.025, -innerD * 0.5),
      panelWorld(bx - 0.006, 0.025, -innerD * 0.5),
    );
  }
  metal.face(
    C.pvGrid,
    panelWorld(-innerW * 0.5, 0.025, 0.006),
    panelWorld(innerW * 0.5, 0.025, 0.006),
    panelWorld(innerW * 0.5, 0.025, -0.006),
    panelWorld(-innerW * 0.5, 0.025, -0.006),
  );
}

// Family 2: VSU Mall lawn side ONLY — paired hanging octagonal frosted lanterns
// with dark corner edging, dark fretwork mullions, tapered foot, and black caps.
function emitMallPairedLantern(metal, glass, post, ground) {
  const gy = ground(post.x, post.z);
  const rig = makeRig(post.x, gy, post.z, post.yaw);
  const rot = PI / 8;
  const darkCycle = [C.poleDark, C.poleMid, C.poleDark, C.ironDeep];

  // Low octagonal masonry plinth grounded below grade.
  rig.frustum(metal, 0, 0, -0.20, 0.245, 0.06, 0.23, 8, rot, C.footingSide, C.footingTop, C.footingSide);

  // Tapered octagonal dark iron foot with molded base & collar ring.
  rig.frustum(metal, 0, 0, 0.06, 0.168, 0.14, 0.156, 8, rot, C.ironDeep, C.poleHi);
  rig.frustum(metal, 0, 0, 0.14, 0.142, 0.72, 0.072, 8, rot, darkCycle);
  rig.frustum(metal, 0, 0, 0.72, 0.088, 0.78, 0.082, 8, rot, C.poleHi, C.poleHi, C.ironDeep);

  // Slim black pole shaft + stepped octagonal black top cap & pointed finial.
  rig.frustum(metal, 0, 0, 0.78, 0.054, 3.70, 0.041, 8, rot, darkCycle);
  rig.frustum(metal, 0, 0, 3.70, 0.068, 3.76, 0.062, 8, rot, C.ironCap, C.poleHi, C.ironDeep);
  rig.frustum(metal, 0, 0, 3.76, 0.056, 3.84, 0.024, 8, rot, C.ironCap);
  rig.frustum(metal, 0, 0, 3.84, 0.022, 3.96, 0.0, 8, rot, C.poleHi);

  // Twin symmetrical crossbar arms parallel to Mall lawn edge (+X / -X) with curved scroll braces.
  const armSpan = 0.54;
  rig.tube(metal, C.poleDark, [-armSpan - 0.04, 3.58, 0], [armSpan + 0.04, 3.58, 0], 0.022, 0.022, 6);
  for (const side of [-1, 1]) {
    const lx = side * armSpan;
    // Two-segment curved bracket strut from pole up to arm shoulder.
    const knee = [side * 0.24, 3.36, 0];
    rig.tube(metal, C.bracket, [side * 0.03, 3.12, 0], knee, 0.015, 0.015, 4);
    rig.tube(metal, C.bracket, knee, [side * 0.44, 3.57, 0], 0.015, 0.014, 4);
    // Small decorative upper scroll ring tie.
    rig.tube(metal, C.ironDeep, [side * 0.16, 3.57, 0], [side * 0.25, 3.45, 0], 0.010, 0.010, 4);
    // Vertical hanger stem from arm tip down to lantern black cap hook.
    rig.tube(metal, C.ironDeep, [lx, 3.58, 0], [lx, 3.42, 0], 0.015, 0.013, 6);

    // Hanging octagonal frosted lantern (centered at x = lx, y = 2.74 .. 3.44 m).
    const yTop = 3.24;
    const yBot = 2.86;
    const rTopGlass = 0.152;
    const rBotGlass = 0.108;

    // 1. Stepped octagonal BLACK CAP roof hood & top hanger knob.
    rig.frustum(metal, lx, 0, yTop - 0.01, 0.208, yTop + 0.025, 0.194, 8, rot, C.ironCap, C.poleMid, C.ironDeep);
    rig.frustum(metal, lx, 0, yTop + 0.025, 0.184, yTop + 0.135, 0.062, 8, rot, C.ironCap, C.poleMid);
    rig.frustum(metal, lx, 0, yTop + 0.135, 0.046, yTop + 0.185, 0.018, 8, rot, C.poleHi, C.poleHi);

    // 2. Tapered OCTAGONAL FROSTED glass body (8 distinct faces).
    const glassTones = [C.frostedTop, C.frostedMid, C.frostedTop, C.frostedLow];
    rig.frustum(glass, lx, 0, yBot, rBotGlass, yTop, rTopGlass, 8, rot, glassTones, C.frostedTop, C.frostedLow);

    // 3. Dark octagonal edging rings (top & bottom) + 8 tapered corner ribs + delicate dark FRETWORK.
    const rTopEdge = rTopGlass + 0.011;
    const rBotEdge = rBotGlass + 0.011;
    rig.frustum(metal, lx, 0, yTop - 0.026, rTopEdge + 0.004, yTop, rTopEdge + 0.008, 8, rot, C.ironDeep, undefined, C.ironDeep);
    rig.frustum(metal, lx, 0, yBot, rBotEdge + 0.006, yBot + 0.024, rBotEdge + 0.004, 8, rot, C.ironDeep, C.poleDark);

    // Upper fretwork transom band ring (y = 3.13 m) + 8 tapered corner mullions + diagonal fretwork bars.
    const tBand = 0.72;
    const yBand = yBot + (yTop - yBot) * tBand;
    const rBand = rBotEdge + (rTopEdge - rBotEdge) * tBand;
    const octCorner = (i, r, y) => {
      const a = rot + (i * TAU) / 8;
      return [lx + r * cos(a), y, -r * sin(a)];
    };
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      // Vertical tapered dark corner rib edging every octagonal seam.
      const cBot = octCorner(i, rBotEdge, yBot + 0.01);
      const cTop = octCorner(i, rTopEdge, yTop - 0.01);
      rig.tube(metal, C.ironDeep, cBot, cTop, 0.010, 0.011, 4, false, false);

      // Horizontal dark fretwork transom rail across each of the 8 faces.
      const b0 = octCorner(i, rBand, yBand);
      const b1 = octCorner(j, rBand, yBand);
      rig.tube(metal, C.ironDeep, b0, b1, 0.008, 0.008, 4, false, false);

      // Delicate dark X/chevron fretwork bars spanning the upper decorative band of each face.
      const t0 = octCorner(i, rTopEdge, yTop - 0.018);
      const t1 = octCorner(j, rTopEdge, yTop - 0.018);
      const midTop = [(t0[0] + t1[0]) * 0.5, yTop - 0.018, (t0[2] + t1[2]) * 0.5];
      rig.tube(metal, C.poleDark, b0, midTop, 0.0065, 0.0065, 4, false, false);
      rig.tube(metal, C.poleDark, b1, midTop, 0.0065, 0.0065, 4, false, false);
    }

    // 4. Bottom octagonal BLACK CAP bowl & turned drop finial.
    rig.frustum(metal, lx, 0, yBot - 0.055, 0.044, yBot, 0.122, 8, rot, C.ironCap, undefined, C.ironDeep);
    rig.frustum(metal, lx, 0, yBot - 0.125, 0.0, yBot - 0.055, 0.028, 8, rot, C.poleHi);
  }
}

// Family 3: EcoPark z-742370441 shaded verge — single-head slim dark electric pole.
// Strictly electric (NO solar panel), single head (NO double lanterns).
function emitEcoParkElectricPole(metal, glass, post, ground) {
  const gy = ground(post.x, post.z);
  const rig = makeRig(post.x, gy, post.z, post.yaw);
  const rot = PI / 8;
  const darkCycle = [C.poleDark, C.poleMid, C.poleDark, C.ironDeep];

  // Neat low octagonal concrete collar footing seated below grade.
  rig.frustum(metal, 0, 0, -0.20, 0.185, 0.06, 0.17, 8, rot, C.footingSide, C.footingTop, C.footingSide);

  // Subtle tapered dark base sleeve + slim dark pole shaft.
  rig.frustum(metal, 0, 0, 0.06, 0.092, 0.44, 0.052, 8, rot, darkCycle, C.poleHi);
  rig.frustum(metal, 0, 0, 0.44, 0.052, 4.16, 0.036, 8, rot, darkCycle);

  // Clean curved single gooseneck arm sweeping out over the raised walk & curving road (+Z).
  const pts = [
    [0, 4.14, 0.00],
    [0, 4.30, 0.09],
    [0, 4.42, 0.25],
    [0, 4.46, 0.44],
    [0, 4.43, 0.62],
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    rig.tube(metal, C.poleDark, pts[i], pts[i + 1], 0.032 - i * 0.003, 0.029 - i * 0.003, 6, i === 0, i === pts.length - 2);
  }

  // Single compact dark luminaire head + warm frosted lower diffuser bowl (no solar panel).
  const headXform = (lx, ly, lz) => rig.toWorld(lx, 4.40 + ly, 0.66 + lz);
  rig.box(metal, { top: C.poleMid, side: C.poleDark, bot: C.ironDeep }, 0, 0.025, 0.0, 0.22, 0.058, 0.34, headXform);
  rig.box(metal, C.poleHi, 0, 0.062, -0.02, 0.15, 0.024, 0.22, headXform);
  // Recessed shallow frosted diffuser bowl beneath the single head.
  rig.frustum(glass, 0, 0.68, 4.345, 0.055, 4.395, 0.092, 8, rot, C.bowlLens, undefined, C.frostedTop);
}

// Weathered campus park bench tucked inside EcoPark margin beyond the raised walk (IMG-0279).
function emitEcoParkBench(metal, bench, ground) {
  const gy = ground(bench.x, bench.z);
  const rig = makeRig(bench.x, gy, bench.z, bench.yaw);
  const len = bench.halfWidth * 2; // 1.56 m

  // Two weathered concrete/iron end legs grounded -0.16 m into slope.
  for (const sx of [-0.58, 0.58]) {
    rig.box(metal, { top: C.benchFrame, side: C.benchFrameDark }, sx, 0.14, 0.0, 0.10, 0.60, 0.44);
    // Angled backrest support post rising behind the seat.
    rig.tube(metal, C.benchFrameDark, [sx, 0.42, -0.16], [sx, 0.84, -0.24], 0.034, 0.030, 4);
  }
  // Three seat slats (y ~ 0.45 m).
  for (let i = 0; i < 3; i++) {
    const lz = -0.14 + i * 0.14;
    rig.box(metal, { top: i % 2 ? C.benchWoodA : C.benchWoodB, side: C.benchWoodB }, 0, 0.455, lz, len, 0.042, 0.115);
  }
  // Two angled backrest slats (y ~ 0.64 m and 0.78 m).
  for (let i = 0; i < 2; i++) {
    const ly = 0.64 + i * 0.14;
    const lz = -0.20 - i * 0.028;
    rig.box(metal, { top: i ? C.benchWoodA : C.benchWoodB, side: C.benchWoodB }, 0, ly, lz, len, 0.105, 0.038);
  }
}

// Matched short (~33.5 m) narrow raised paved walk behind grass strip along curving r-191787040
// bordering EcoPark z-742370441 (IMG-0279). Draped tightly to ground(x,z) at +0.055 m deck
// (+0.058 m curb, -0.045 m skirt) so avatar feet (+0.060 m) never clip. Strictly NO fencing.
function emitEcoParkRaisedWalk(walkBatch, ground) {
  const rawPts = ECOPARK_VERGE_SPEC.walkCenterline;
  // Subdivide long segments into ~1.1 m paving slabs so the deck conforms cleanly to grade.
  const pts = [rawPts[0]];
  for (let i = 1; i < rawPts.length; i++) {
    const [ax, az] = rawPts[i - 1], [bx, bz] = rawPts[i];
    const segLen = hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(segLen / 1.1));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }

  // Compute smooth left/right perpendicular normals along the subdivided curve.
  const normals = pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const len = hypot(dx, dz) || 1;
    // Left normal points into EcoPark; right normal points back toward grass strip & road.
    return [dz / len, -dx / len];
  });

  const half = ECOPARK_VERGE_SPEC.walkWidth * 0.5; // 0.55 m
  const curbW = 0.085;
  const deckY = ECOPARK_VERGE_SPEC.walkLift; // 0.055 m
  const curbY = ECOPARK_VERGE_SPEC.curbLift; // 0.058 m
  const skirtY = -0.045;

  const at = (i, lat, lift) => {
    const x = pts[i][0] + normals[i][0] * lat;
    const z = pts[i][1] + normals[i][1] * lat;
    return [x, ground(x, z) + lift, z];
  };
  const upQuad = (color, a, b, c, d) => {
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    walkBatch.face(color, ...(ny >= 0 ? [a, b, c, d] : [a, d, c, b]));
  };
  const sideQuad = (color, aTop, bTop, aBot, bBot) => {
    walkBatch.face(color, aTop, bTop, bBot, aBot);
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const j = i + 1;
    // Split inner concrete slab at centerline so it hugs 8 m DEM diagonal creases cleanly.
    const rIn0 = at(i, -half + curbW, deckY), cIn0 = at(i, 0, deckY), lIn0 = at(i, half - curbW, deckY);
    const rIn1 = at(j, -half + curbW, deckY), cIn1 = at(j, 0, deckY), lIn1 = at(j, half - curbW, deckY);
    const tJoint = 0.965;
    const lerpP = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    const rJ = lerpP(rIn0, rIn1, tJoint), cJ = lerpP(cIn0, cIn1, tJoint), lJ = lerpP(lIn0, lIn1, tJoint);
    const slabColor = i % 2 ? C.walkA : C.walkB;
    upQuad(slabColor, rIn0, rJ, cJ, cIn0);
    upQuad(slabColor, cIn0, cJ, lJ, lIn0);
    upQuad(C.walkJoint, rJ, rIn1, cIn1, cJ);
    upQuad(C.walkJoint, cJ, cIn1, lIn1, lJ);

    // Raised curb edging on road-facing (right) and park-facing (left) borders.
    const rOut0 = at(i, -half, curbY), rOut1 = at(j, -half, curbY);
    const rCurbIn0 = at(i, -half + curbW, curbY), rCurbIn1 = at(j, -half + curbW, curbY);
    upQuad(C.walkCurb, rOut0, rOut1, rCurbIn1, rCurbIn0);

    const lOut0 = at(i, half, curbY), lOut1 = at(j, half, curbY);
    const lCurbIn0 = at(i, half - curbW, curbY), lCurbIn1 = at(j, half - curbW, curbY);
    upQuad(C.walkCurb, lCurbIn0, lCurbIn1, lOut1, lOut0);

    // Outer skirts descending below grade with outward-facing normals so the raised walk never floats.
    const rBot0 = at(i, -half, skirtY), rBot1 = at(j, -half, skirtY);
    const lBot0 = at(i, half, skirtY), lBot1 = at(j, half, skirtY);
    sideQuad(C.walkSide, rOut1, rOut0, rBot1, rBot0); // Right (road-facing) outward skirt
    sideQuad(C.walkSide, lOut0, lOut1, lBot0, lBot1); // Left (park-facing) outward skirt

    // Cap start and end faces cleanly with outward normals.
    if (i === 0) sideQuad(C.walkSide, rOut0, lOut0, rBot0, lBot0);
    if (j === pts.length - 1) sideQuad(C.walkSide, lOut1, rOut1, lBot1, rBot1);
  }
}

export function buildStreetlights(scene, ground) {
  if (!scene || typeof scene.add !== 'function') {
    throw new TypeError('buildStreetlights requires a Three.js scene');
  }
  if (typeof ground !== 'function') {
    throw new TypeError('buildStreetlights requires a ground(x, z) function');
  }

  const metalBatch = new IndexedBatch();
  const glassBatch = new IndexedBatch();
  const walkBatch = new IndexedBatch();

  for (const post of STREETLIGHT_POSTS) {
    if (post.style === 'solar-street') {
      emitSolarStreetlight(metalBatch, glassBatch, post, ground);
    } else if (post.style === 'paired-lantern') {
      emitMallPairedLantern(metalBatch, glassBatch, post, ground);
    } else if (post.style === 'ecopark-electric') {
      emitEcoParkElectricPole(metalBatch, glassBatch, post, ground);
    }
  }

  emitEcoParkRaisedWalk(walkBatch, ground);
  for (const bench of ECOPARK_VERGE_SPEC.benches) {
    emitEcoParkBench(metalBatch, bench, ground);
  }

  const metalMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glassMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    emissive: 0x4a412c,
    emissiveIntensity: 0.35,
  });
  const walkMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const metalMesh = metalBatch.mesh('Streetlights metalwork & solar', metalMat, { castShadow: true, receiveShadow: true });
  const glassMesh = glassBatch.mesh('Streetlights frosted diffusers', glassMat, { castShadow: false, receiveShadow: false });
  const walkMesh = walkBatch.mesh('EcoPark shaded verge raised walk', walkMat, { castShadow: false, receiveShadow: true });

  const group = new THREE.Group();
  group.name = 'VSU verified streetlights';
  group.add(metalMesh, glassMesh, walkMesh);
  group.updateMatrix();
  group.matrixAutoUpdate = false;
  scene.add(group);

  return {
    group,
    posts: STREETLIGHT_POSTS,
    colliders: STREETLIGHT_COLLIDERS,
    sightlines: STREETLIGHT_SIGHTLINES,
    ecoParkVerge: ECOPARK_VERGE_SPEC,
    update() {},
    dispose() {
      scene.remove(group);
      for (const mesh of [metalMesh, glassMesh, walkMesh]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
