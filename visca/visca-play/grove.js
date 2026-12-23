import * as THREE from 'three';

const SHELTER = [.68, .78, .90], EXPOSED = [1.34, 1.25, 1];
const MASSED = {hub:[0,.32,0], dome:.34};
const LIGHT = new Map([
  [crown, {hub:[0,-.3,0], dome:.38}],
  [parasol, {hub:[0,-.45,0], dome:.34}],
  [coconut, {hub:[0,-1.7,0], dome:.42}],
  [shrub, {flat:true}],
  [fern, {flat:true}],
  [wood, null],
  [stem, null]
]);

// Build each prototype once. Instance transforms supply scale, wind,
// orientation and tint. Foliage light is baked into the normals and colors, so
// soft clumps cost the same vertices and shader work as hard facets.
export function plantGeometry(draw, bend, light = LIGHT.has(draw) ? LIGHT.get(draw) : MASSED) {
  const points=[], colors=[], color=new THREE.Color();
  draw((a,b,c,rgb)=>{
    color.setHex(rgb);
    points.push(...a,...b,...c);
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);
  },bend);
  const normals = light && shadeFoliage(points, colors, light);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  if (normals) g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  else g.computeVertexNormals();
  return g;
}

// Bark is much redder than any leaf, including the dry ones.
const isBark = (colors, i) => colors[i] > 1.5 * colors[i + 1];

function shadeFoliage(points, colors, {flat = false, hub = [0, 0, 0], dome = 0}) {
  const count = points.length / 3, normals = new Array(points.length).fill(0);
  const at = i => [points[3 * i], points[3 * i + 1], points[3 * i + 2]];
  const less = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = a => { const n = Math.hypot(...a) || 1; return a.map(v => v / n); };
  const face = i => {
    const a = at(i), u = less(at(i + 1), a), v = less(at(i + 2), a);
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  };

  // Weld by position to find each connected clump without indexing the mesh.
  const ids = new Map(), weld = [], parent = [];
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < count; i++) {
    if (isBark(colors, 3 * (i - i % 3))) { weld.push(-1); continue; }
    const key = at(i).map(v => Math.round(v * 1e5)).join();
    if (!ids.has(key)) { ids.set(key, parent.length); parent.push(parent.length); }
    weld.push(ids.get(key));
    if (i % 3) parent[find(weld[i])] = find(weld[i - i % 3]);
  }
  const clumps = new Map();
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    if (weld[i] < 0) continue;
    const root = find(weld[i]);
    if (!clumps.has(root)) clumps.set(root, {sum: [0, 0, 0], verts: 0, corners: 0});
    const clump = clumps.get(root);
    clump.corners++;
    if (seen.has(weld[i])) continue;
    seen.add(weld[i]);
    clump.verts++;
    at(i).forEach((v, k) => { clump.sum[k] += v; });
  }
  for (const clump of clumps.values()) {
    // A closed triangulated clump has F = 2V - 4. Open leaves face off the hub.
    clump.closed = clump.corners / 3 === 2 * clump.verts - 4;
    clump.center = clump.closed ? clump.sum.map(v => v / clump.verts) : hub;
  }

  const soft = parent.map(() => [0, 0, 0]), blend = parent.map(() => [0, 0, 0, 0]);
  let low = Infinity, high = -Infinity, reach = 0;
  for (let i = 0; i < count; i += 3) {
    let n = face(i);
    if (weld[i] >= 0) {
      const mid = [0, 1, 2].map(k => (points[3 * i + k] + points[3 * i + 3 + k] + points[3 * i + 6 + k]) / 3);
      if (!flat && dot(n, less(mid, clumps.get(find(weld[i])).center)) < 0) {
        for (let k = 0; k < 3; k++) {
          const v = points[3 * i + 3 + k];
          points[3 * i + 3 + k] = points[3 * i + 6 + k];
          points[3 * i + 6 + k] = v;
        }
        const w = weld[i + 1];
        weld[i + 1] = weld[i + 2];
        weld[i + 2] = w;
        n = n.map(v => -v);
      }
      for (let j = i; j < i + 3; j++) {
        const p = at(j), sum = soft[weld[j]], hue = blend[weld[j]];
        for (let k = 0; k < 3; k++) { sum[k] += n[k]; hue[k] += colors[3 * i + k]; }
        hue[3]++;
        low = Math.min(low, p[1]);
        high = Math.max(high, p[1]);
        reach = Math.max(reach, Math.hypot(...less(p, hub)));
      }
    }
    n = unit(n);
    for (let j = 0; j < 9; j++) normals[3 * i + j] = n[j % 3];
  }

  for (let i = 0; i < count; i++) {
    if (weld[i] < 0) continue;
    const o = 3 * i, p = at(i), hard = normals.slice(o, o + 3);
    const out = less(p, hub);
    let n = hard;
    if (!flat) {
      const s = unit(soft[weld[i]]), d = unit(out);
      n = unit(s.map((v, k) => v + dome * (d[k] - v)));
      // DoubleSide lighting flips by winding, so never cross the face plane.
      const facing = dot(n, hard);
      if (facing < .2) n = unit(n.map((v, k) => v + (.25 - facing) * hard[k]));
      for (let k = 0; k < 3; k++) normals[o + k] = n[k];
    }
    // Cool sheltered interiors rise to warm olive on exposed upper leaves.
    const t = .45 * (p[1] - low) / (high - low || 1) + .30 * (.5 + .5 * n[1])
      + .25 * Math.min(1, Math.hypot(...out) / reach);
    const e = Math.max(0, Math.min(1, (t - .22) / .62)), sun = e * e * (3 - 2 * e);
    const hue = blend[weld[i]], mottle = clumps.get(find(weld[i])).closed && !flat ? .78 : 0;
    for (let k = 0; k < 3; k++) {
      const base = colors[o + k] + mottle * (hue[k] / hue[3] - colors[o + k]);
      colors[o + k] = base * (SHELTER[k] + sun * (EXPOSED[k] - SHELTER[k]));
    }
  }
  return normals;
}

// Four offset clumps in uneven tiers, broken by drooping leaf sprays. The top
// stays at .87 because scenery divides mapped crown heights by it.
export function crown(tri) {
  const turn = 2 * Math.PI, n = 5;
  const lobes = [
    /* x, y, z, rx, ry, rz, underside depth */
    [.08, .20, .02, .65, .67, .66, 1.24],
    [-.43, -.05, .21, .43, .50, .51, .98],
    [.21, .03, -.43, .56, .47, .43, 1],
    [.35, -.25, .41, .47, .43, .44, 1.08]
  ];
  const lit = [0x7f9348, 0x68853f, 0x94a24f, 0x597a3c];
  const mid = [0x40633a, 0x4b6c3c, 0x385b3a, 0x55743f];
  const shade = [0x21433a, 0x284c3f, 0x1d3b35, 0x2d5240];
  const point = ([x, y, z, rx, ry, rz], a, r, h) =>
    [x + rx * r * Math.cos(a), y + ry * h, z + rz * r * Math.sin(a)];
  lobes.forEach((lobe, k) => {
    const shoulder = [], skirt = [];
    for (let i = 0; i < n; i++) {
      const a = k * 1.13 + i * turn / n + .16 * Math.sin(i * 2.7 + k);
      shoulder.push(point(lobe, a, .64 + .10 * Math.sin(i * 2.2 + 1.7 * k), .60 + .10 * Math.cos(i * 1.9 + k)));
      skirt.push(point(lobe, a + turn / (2 * n), .98 + .13 * Math.cos(i * 2.5 + 1.3 * k), -.18 + .17 * Math.sin(i * 2.1 + k)));
    }
    const top = point(lobe, .8 + k, .17, 1), base = point(lobe, 2 + k, .15, -lobe[6]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, c = (i + 2 * k) % 4;
      tri(top, shoulder[j], shoulder[i], lit[c]);
      tri(shoulder[i], shoulder[j], skirt[i], mid[c]);
      tri(shoulder[j], skirt[j], skirt[i], mid[(c + 1) % 4]);
      tri(skirt[i], skirt[j], base, shade[c]);
    }
  });
  const sprays = [
    /* clump, azimuth, height, length, half width, droop, tone */
    [0, .35, .52, .50, .25, .16, 2], [0, 1.52, .38, .54, .23, .22, 0], [0, 2.63, .60, .47, .26, .13, 1],
    [0, 3.88, .33, .53, .22, .24, 2], [0, 5.18, .55, .49, .24, .17, 3],
    [1, 1.92, .26, .52, .27, .30, 0], [1, 2.71, -.06, .57, .24, .36, 3], [1, 3.36, .42, .50, .28, .20, 2],
    [1, 4.18, .02, .55, .25, .33, 4],
    [2, 3.72, .16, .52, .25, .27, 1], [2, 4.42, .44, .54, .27, .19, 2], [2, 5.12, -.02, .56, .23, .34, 3],
    [2, 5.90, .30, .51, .26, .24, 0],
    [3, -.18, .24, .54, .26, .27, 1], [3, .52, -.08, .57, .24, .36, 3], [3, 1.18, .38, .51, .28, .21, 2],
    [3, 1.93, .04, .54, .24, .31, 0]
  ];
  const leaf = [...lit, 0x877648];
  for (const [k, a, h, long, wide, droop, tone] of sprays) {
    const root = point(lobes[k], a, .62, h + .08);
    const tip = point(lobes[k], a + .11 * Math.sin(7 * a), .62 + long, h - droop);
    const left = point(lobes[k], a + wide, .66 + .48 * long, h - .02);
    const right = point(lobes[k], a - .82 * wide, .66 + .58 * long, h - .10);
    tri(root, tip, left, leaf[tone]);
    tri(root, right, tip, tone < 4 ? mid[(tone + k) % 4] : 0x746b41);
  }
}
export function coconut(tri) {
  const tau = 2 * Math.PI;
  const ring = (x, y, z, rx, rz, i, n) => {
    const a = tau * i / n;
    return [x + rx * Math.cos(a), y, z + rz * Math.sin(a)];
  };
  for (let i = 0; i < 6; i++) {
    const j = i + 1, a = ring(0, -.19, 0, .16, .16, i, 6), b = ring(0, -.19, 0, .16, .16, j, 6);
    const c = ring(0, .25, 0, .24, .24, j, 6), d = ring(0, .25, 0, .24, .24, i, 6);
    tri(a, b, d, 0x526335);
    tri(b, c, d, 0x708347);
    tri(d, c, [0, .30, 0], 0x7c8f49);
  }
  /* Four angular coconuts tucked just beneath the crown. */
  for (let k = 0; k < 4; k++) {
    const a = k * tau / 4 + .51, x = .29 * Math.cos(a), z = .29 * Math.sin(a), y = -.35 - .045 * k;
    const top = [x * .72, y + .23, z * .72], bot = [x * 1.12, y - .20, z * 1.12];
    for (let i = 0; i < 5; i++) {
      const p = ring(x, y, z, .139, .14, i, 5), q = ring(x, y, z, .139, .14, i + 1, 5);
      tri(top, p, q, i % 2 ? 0xa19e52 : 0x888846);
      tri(bot, q, p, i % 2 ? 0x666b36 : 0x766d36);
    }
  }
  const greens = [0x47733a, 0x5e8442, 0x39623b, 0x6c8c46, 0x52763b];
  const dry = [0x84744a, 0x77693f, 0x8f7d4e, 0x6f653e, 0x7f7145];
  for (let i = 0; i < 14; i++) {
    const low = i < 9, k = low ? i : i - 9;
    const a = tau * k / (low ? 9 : 5) + (low ? .07 : .55) + .17 * Math.sin(2.4 * i);
    const co = Math.cos(a), si = Math.sin(a), L = (low ? 2.95 : 2.05) + .29 * Math.sin(i * 2.38 + .7);
    const pt = (r, y, s) => [co * r - si * s, y, si * r + co * s];
    const nodes = [];
    for (let j = 0; j <= 7; j++) {
      const t = j / 7, r = .085 + L * t;
      const y = .13 + (low ? 1.16 : 1.65) * Math.sin(Math.PI * t * (low ? .89 : .68))
        - (low ? 2.67 : 1.14) * Math.pow(t, 2.45);
      nodes.push([r, y, .07 * Math.sin(t * 3 + i) * t]);
    }
    const at = (p, w) => pt(p[0], p[1], p[2] + w);
    const band = !low && k !== 2
      ? [.075, .43, .49, .38, .18, .105, .045, .010]
      : [.065, .34, .38, .30, .18, .105, .045, .010];
    for (let j = 0; j < 7; j++) {
      const p = nodes[j], q = nodes[j + 1], w = band[j], v = band[j + 1];
      const a = pt(p[0], p[1] - .28 * w, p[2] - w);
      const b = pt(p[0], p[1] - .28 * w, p[2] + w);
      const c = pt(q[0], q[1] - .28 * v, q[2] + v);
      const d = pt(q[0], q[1] - .28 * v, q[2] - v);
      if (j < 2) {
        const m = at(p, 0), n = at(q, 0);
        tri(a, m, n, 0x829349);
        tri(a, n, d, 0x829349);
        tri(m, b, c, 0x567439);
        tri(m, c, n, 0x567439);
      }
      else {
        tri(a, b, c, 0x71873f);
        tri(a, c, d, 0x647c3b);
      }
    }
    const leaves = i === 4 ? dry : greens;
    const pairs = low ? 7 : 6;
    for (let j = 0; j < pairs; j++)
      for (const s of [-1, 1]) {
        const t = .125 + .795 * j / (pairs - 1) + s * .012 * Math.sin(j * 1.7 + i);
        const q = t * 7, n = Math.floor(q), f = q - n;
        const p = nodes[n].map((x, b) => x + (nodes[n + 1][b] - x) * f);
        const bell = Math.pow(Math.sin(Math.PI * t), .73);
        const len = (.16 + (low ? .71 : .60) * bell) * (1 + .13 * Math.sin(2.1 * j + i + s));
        const sweep = .10 + len * (.51 + .16 * t), w = .045 + .125 * bell;
        const [r, y, h] = p;
        const root = at(p, s * (.044 - .035 * t) * .8);
        const tip = pt(r + sweep, y - len * (low ? .34 + .36 * t : .22 + .26 * t), h + s * len);
        const A = pt(r + sweep * .49 - w, y - len * .14, h + s * len * .47);
        const B = pt(r + sweep * .54 + w, y - len * .27, h + s * len * .52);
        tri(root, A, tip, leaves[(j + i) % 5]);
        tri(root, tip, B, leaves[(j + i + 2 + (s > 0 ? 1 : 0)) % 5]);
      }
  }
}
export function wood(tri) {
  const bark = [0x614533, 0x795840, 0x8e6a4c, 0x70503c, 0x9a7655];
  const ribs = [1, .91, 1.05, .86, 1.01];
  const ring = (x, y, z, r, tw) => ribs.map((k, i) => {
    const a = 6.28318530718 * i / 5 + tw;
    return [x + r * k * Math.cos(a), y, z + r * k * Math.sin(a)];
  });
  const trunk = [
    ring(0, 0, 0, .095, 0), ring(-.018, .18, .012, .076, .09),
    ring(.018, .43, -.022, .068, -.055), ring(.044, .70, .017, .047, .07),
    ring(0, 1, 0, .015, .14)
  ];
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 5; i++) {
      const k = (i + 1) % 5, a = trunk[j], b = trunk[j + 1];
      tri(a[i], b[i], a[k], bark[i]);
      tri(a[k], b[i], b[k], bark[(i + (j % 3 === 1 ? 1 : 0)) % 5]);
    }
  for (let i = 0; i < 5; i++) {
    const k = (i + 1) % 5;
    tri([0, 0, 0], trunk[0][i], trunk[0][k], bark[0]);
    tri([0, 1, 0], trunk[4][k], trunk[4][i], bark[3]);
  }
  for (const i of [0, 2, 4]) {
    const k = (i + 1) % 5, a = trunk[0][i], b = trunk[0][k];
    const t = 6.28318530718 * (i + .52) / 5;
    const toe = [.206 * Math.cos(t), 0, .206 * Math.sin(t)];
    const p = trunk[1][i], q = trunk[1][k];
    const cr = [.48 * (p[0] + q[0]), .18, .48 * (p[2] + q[2])];
    tri(a, cr, toe, bark[1]);
    tri(toe, cr, b, bark[3]);
    tri(a, toe, b, bark[0]);
  }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
  function limb(a, b, c, r, s, tw) {
    function collar(p, d, rad, turn) {
      const n = unit(d), u = unit(cross([0, 1, 0], n)), v = cross(n, u);
      return [0, 1, 2].map(i => {
        const t = turn + i * 2.0943951023931953;
        return p.map((e, k) => e + rad * (Math.cos(t) * u[k] + Math.sin(t) * v[k]));
      });
    }
    const A = collar(a, sub(b, a), r, tw), B = collar(b, sub(c, a), s, tw + .18);
    for (let i = 0; i < 3; i++) {
      const k = (i + 1) % 3;
      tri(A[i], A[k], B[i], bark[i]);
      tri(A[k], B[k], B[i], bark[i]);
      tri(B[i], B[k], c, bark[i === 0 ? 3 : i]);
    }
  }
  const left = [-.254, .58, .105], right = [.245, .777, -.052];
  limb([.002, .31, -.004], left, [-.477, .914, .152], .043, .035, .15);
  limb([.026, .487, -.013], right, [.51, .945, -.071], .041, .031, .53);
  limb([.044, .70, .017], [.028, .838, -.209], [-.058, .98, -.453], .032, .022, .35);
  limb(left, [-.284, .79, .201], [-.342, .905, .318], .018, .012, .45);
  limb(right, [.307, .852, .09], [.398, .972, .215], .016, .010, .95);
}
export function shrub(tri) {
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const faceOut = (a, b, c, ref, hex) => {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const cx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const cy = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    if (nx * cx + ny * cy + nz * cz >= 0) tri(a, b, c, hex);
    else tri(a, c, b, hex);
  };
  /* Grounded basal root crown with splayed root buttresses anchoring into soil. */
  const crown = [-.03, -.50, .02], rootRef = [-.03, -.80, .02];
  const roots = [[.36, .26, -.93], [2.42, .24, -.92], [4.56, .27, -.94]];
  const collars = [];
  for (let i = 0; i < roots.length; i++) {
    const [a, r, yBot] = roots[i], ca = Math.cos(a), sa = Math.sin(a);
    const toe = [crown[0] + ca * r, yBot, crown[2] + sa * r];
    const knee = [crown[0] + Math.cos(a + .14) * r * .54, -.69 + i * .022, crown[2] + Math.sin(a + .14) * r * .54];
    const sideL = [knee[0] - sa * .072, knee[1] - .052, knee[2] + ca * .072];
    const sideR = [knee[0] + sa * .068, knee[1] - .040, knee[2] - ca * .068];
    faceOut(crown, sideL, toe, rootRef, 0x523e2c);
    faceOut(crown, toe, sideR, rootRef, 0x6c543b);
    collars.push([crown[0] + ca * .11, -.82, crown[2] + sa * .11]);
  }
  faceOut(crown, collars[0], collars[1], rootRef, 0x5e4833);
  faceOut(crown, collars[1], collars[2], rootRef, 0x4d3a29);
  faceOut(crown, collars[2], collars[0], rootRef, 0x58432f);
  /* Forked crooked woody stems and bent petioles supporting the clusters. */
  const limb = (a, b, bend, w, cLit, cShade) => {
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz) || 1;
    const sx = -dz / len * w, sz = dx / len * w;
    const mid = [(a[0] + b[0]) * .5 + bend[0], (a[1] + b[1]) * .5 + bend[1], (a[2] + b[2]) * .5 + bend[2]];
    const ref = [mid[0], mid[1] - .18, mid[2]];
    faceOut(a, add(mid, [-sx, -.024, -sz]), b, ref, cLit);
    faceOut(a, b, add(mid, [sx, -.032, sz]), ref, cShade);
  };
  const forkA = [-.18, -.26, .13], forkB = [.16, -.18, -.14];
  const nodeA1 = [-.41, -.14, .29], nodeA2 = [-.22, .16, -.12];
  const nodeB1 = [.37, .12, -.24], nodeB2 = [.26, -.22, .27];
  limb(crown, forkA, [-.04, -.06, .04], .058, 0x785e42, 0x56422f);
  limb(crown, forkB, [.05, -.05, -.04], .054, 0x826749, 0x5c4632);
  limb(forkA, nodeA1, [-.04, -.07, .05], .042, 0x7b6144, 0x584430);
  limb(forkA, nodeA2, [-.04, .04, -.04], .036, 0x6a703c, 0x4d5a30);
  limb(forkB, nodeB1, [.04, -.04, -.04], .040, 0x866b4c, 0x5f4934);
  limb(forkB, nodeB2, [.05, -.06, .04], .040, 0x6c713d, 0x4f5b31);
  /* Three offset, overlapping low dense irregular foliage masses with darker sheltered undersides. */
  const mound = (c, rx, ry, rz, phase, n, hi, lo) => {
    const rim = [];
    for (let i = 0; i < n; i++) {
      const a = phase + i * 2 * Math.PI / n + .24 * Math.sin(i * 2.3 + phase);
      const rr = .84 + .22 * Math.sin(i * 3.1 + phase * 1.7);
      const hy = -.04 + .22 * Math.cos(i * 2.5 - phase);
      rim.push([c[0] + rx * rr * Math.cos(a), c[1] + ry * hy, c[2] + rz * rr * Math.sin(a)]);
    }
    const top = [c[0] + rx * .16 * Math.cos(phase + .7), c[1] + ry, c[2] + rz * .16 * Math.sin(phase + .7)];
    const bot = [c[0] - rx * .10 * Math.cos(phase), c[1] - ry * .94, c[2] - rz * .10 * Math.sin(phase)];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faceOut(top, rim[j], rim[i], c, hi[i % hi.length]);
      faceOut(rim[i], rim[j], bot, c, lo[i % lo.length]);
    }
  };
  mound([-.14, -.12, .13], .43, .38, .38, .35, 5,
    [0x497340, 0x5c7f44, 0x3e6b3b, 0x678647, 0x517841],
    [0x224a33, 0x295436, 0x1f4331, 0x305b38, 0x254e35]);
  mound([.20, .08, -.12], .38, .38, .34, 1.48, 4,
    [0x5c8044, 0x708c49, 0x4f7741, 0x648547],
    [0x285336, 0x315d39, 0x234c34, 0x2c5837]);
  mound([-.08, -.26, -.22], .39, .33, .34, 2.72, 4,
    [0x3a6939, 0x4e7540, 0x326136, 0x5a7d43],
    [0x1e412f, 0x264e34, 0x214832, 0x2b5636]);
  /* Curled tapering sprays and brighter emerging shoots breaking every contour. */
  const spray = (o, a, len, w, arch, droop, bend, roll, cBase, cShade, cMid, cTip) => {
    const fx = Math.cos(a), fz = Math.sin(a), rx = -fz, rz = fx;
    const pt = (f, r, y) => [o[0] + fx * f + rx * r, o[1] + y, o[2] + fz * f + rz * r];
    const M = pt(len * .46, bend * .35, arch);
    const L = pt(len * .34, -w + bend * .24, arch * .70 + roll * w - w * .15);
    const R = pt(len * .53, w * .88 + bend * .44, arch * .78 - roll * w - w * .18);
    const T = pt(len, bend, arch - droop);
    tri(o, M, L, cBase);
    tri(o, R, M, cShade);
    tri(L, M, T, cTip);
    tri(M, R, T, cMid);
  };
  /* Low draping sheltered skirting sprays hugging toward the ground. */
  spray(nodeA1, 2.38, .44, .18, .04, .44, .09, .24, 0x2d5a37, 0x224a33, 0x3f6b3c, 0x547941);
  spray(nodeB2, .72, .45, .18, .06, .42, -.10, -.22, 0x315f37, 0x254e35, 0x48713f, 0x5e8145);
  spray([-.20, -.28, -.25], 4.02, .45, .18, .03, .38, .09, .18, 0x275135, 0x1f4331, 0x376737, 0x4f7640);
  spray([.16, -.22, -.20], 5.38, .47, .18, .04, .42, -.09, -.24, 0x2b5836, 0x224b34, 0x426d3d, 0x587d43);
  /* Mid-tier asymmetric overlapping sprays. */
  spray(nodeA1, 1.62, .48, .19, .22, .30, -.11, -.26, 0x48713f, 0x325f37, 0x638546, 0x81964b);
  spray(nodeA2, 3.24, .49, .18, .20, .30, .11, .22, 0x456f3e, 0x2f5b36, 0x5d8145, 0x7b924a);
  spray(nodeB1, 5.92, .46, .18, .21, .31, .11, .24, 0x537942, 0x386638, 0x6f8c48, 0x8d9e4d);
  spray(nodeB2, -.12, .47, .18, .22, .29, -.09, -.20, 0x4e7540, 0x356237, 0x698847, 0x869a4c);
  spray([-.02, -.02, .24], 1.18, .45, .17, .26, .24, .09, .18, 0x557b43, 0x3a6739, 0x718d49, 0x90a04e);
  /* Brighter sunlit new-growth shoots rising unevenly from upper petioles. */
  spray(nodeA2, 2.55, .42, .14, .42, .08, -.08, -.18, 0x6f8c48, 0x547942, 0x9ba84d, 0xb2be53);
  spray(nodeB1, 4.92, .43, .14, .46, .09, .09, .20, 0x78914a, 0x5c7f44, 0xa5b04c, 0xb9c559);
  spray([.07, .23, .05], .42, .40, .13, .49, .05, -.07, -.16, 0x7c934b, 0x5f8145, 0xaab64d, 0xbeca5f);
  spray([-.15, .15, .16], 3.78, .38, .13, .40, .07, .08, .16, 0x6a8947, 0x4f7741, 0x93a24d, 0xaeba51);
}
export function parasol(tri) {
  const N = 12, T = 2 * Math.PI;
  const P = (a, r, y, w = 0) => [r * Math.cos(a) - w * Math.sin(a), y, r * Math.sin(a) + w * Math.cos(a)];
  const rings = [];
  const rr = [.45, .77, .53], yy = [-.28, -.045, .33];
  for (let j = 0; j < 3; j++) {
    const ring = [];
    for (let i = 0; i < N; i++) {
      const a = T * i / N + .09 * Math.sin(i * 2.3) + .13 * j;
      const wave = .045 * Math.sin(a * 2 + .7) + .035 * Math.cos(a * 5 - .6);
      const scallop = j === 1 ? .060 * Math.sin(5 * a + .65) + .030 * Math.cos(3 * a - .4) : 0;
      const y = yy[j] + .060 * Math.sin(3 * a + j * .65) + .040 * Math.cos(5 * a - .6);
      ring.push(P(a, rr[j] + wave + scallop, y));
    }
    rings.push(ring);
  }
  /* Blue-green interior, shaded shoulder and muted olive top. */
  const hues = [[0x213f38, 0x28493d, 0x2e5240], [0x38603f, 0x426b41, 0x4a7343],
    [0x5d7d44, 0x6c8948, 0x7c944c]];
  for (let i = 0; i < N; i++) {
    const k = (i + 1) % N, v = (i * 5 + Math.floor(i / 3)) % 3;
    tri([-.035, -.50, .022], rings[0][i], rings[0][k], hues[0][v]);
    for (let j = 0; j < 2; j++) {
      const a = rings[j][i], b = rings[j][k], c = rings[j + 1][k], d = rings[j + 1][i];
      tri(a, d, b, hues[j][(v + 1) % 3]);
      tri(b, d, c, hues[j + (j === 1 && v === 2 ? 1 : 0)][v]);
    }
    tri([.08, .60, -.055], rings[2][k], rings[2][i], hues[2][v]);
  }
  /* Folded sprays overlap in three uneven tiers and droop past the skirt. */
  const tiers = [
    /* count, phase, root radius, length, height, droop, half width */
    [8, .31, .55, .33, -.15, .15, .115],
    [10, .08, .57, .32, .075, .13, .105],
    [6, .52, .28, .32, .41, .10, .120]
  ];
  const faces = [[0x3b6440, 0x466f43, 0x2c5140], [0x5f8045, 0x70894a, 0x456c42], [0x7f964e, 0x8f9f53, 0x5f7f46]];
  tiers.forEach(([count, phase, start, long, height, droop, half], t) => {
    for (let i = 0; i < count; i++) {
      const a = T * i / count + phase + .15 * Math.sin(i * 2.15 + t);
      const len = long * (.88 + .12 * Math.sin(i * 2.57 + t));
      const y = height + .055 * Math.sin(i * 1.71 + t), bias = .07 * Math.cos(i * 1.94 + t);
      const root = P(a, start, y + .05), mid = P(a, start + len * .56, y + .075, bias * .4);
      const tip = P(a, start + len, y - droop, bias);
      const left = P(a, start + len * .48, y - .01, -half + bias * .3);
      const right = P(a, start + len * .62, y - .03, half * .86 + bias * .5);
      const dry = t === 1 && i === 6;
      tri(root, mid, left, dry ? 0x807246 : faces[t][0]);
      tri(left, mid, tip, dry ? 0x8b7a4a : faces[t][1]);
      tri(mid, right, tip, dry ? 0x716840 : faces[t][2]);
    }
  });
}

export function stem(tri, bend) {
  const T = [0, .11, .118, .25, .259, .42, .430, .62, .631, .83, 1];
  const R = [.150, .136, .140, .125, .1295, .120, .125, .114, .119, .113, .108];
  const bark = [0x846c51, 0x92795d, 0x9b8161, 0x8d7359, 0x90785e, 0xa48869, 0x80674f];
  const scar = [0x66513d, 0x705944, 0x776048, 0x65523f];
  const n = 7, rows = [];
  for (let i = 0; i < T.length; i++) {
    const t = T[i], x = bend * t * t * (1.35 - .35 * t);
    const z = i === 0 || i === 10 ? 0 : .06 * Math.sin(Math.PI * t) * Math.sin(2 * Math.PI * t);
    const row = [];
    for (let j = 0; j < n; j++) {
      const a = 2 * Math.PI * j / n + .11 * t;
      const r = R[i] * (i === 0 || i === 10 ? 1 : .975 + .025 * Math.cos(3 * a + .24));
      const y = i === 0 || i === 10 ? t : t + .0016 * Math.sin(2 * a + .4) + .001 * Math.cos(3 * a);
      row.push([x + r * Math.cos(a), y, z + r * Math.sin(a)]);
    }
    rows.push(row);
  }
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n, a = rows[i][j], b = rows[i][k], c = rows[i + 1][j], d = rows[i + 1][k];
      const band = i < 8 && i % 2 === 1;
      const hex = band ? scar[((i - 1) / 2 + j) % 4] : bark[j];
      tri(a, c, b, hex);
      tri(b, c, d, hex);
    }
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    tri([0, 0, 0], rows[0][j], rows[0][k], 0x725a44);
    tri([bend, 1, 0], rows[10][k], rows[10][j], 0xb59970);
  }
}
export function fern(tri) {
  /* Low grounded mossy rhizome collar anchoring the rosette below soil level. */
  const crown = [.008, .026, -.006], rhiz = [];
  const rootHues = [0x362d21, 0x27432a, 0x443928, 0x2a4b2a, 0x3b3224];
  for (let i = 0; i < 5; i++) {
    const a = i * 2 * Math.PI / 5 + .22 * Math.sin(i * 2.1);
    const r = .112 + .022 * Math.cos(i * 2.7);
    rhiz.push([r * Math.cos(a), -.066 - .006 * (i % 2), r * Math.sin(a)]);
  }
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    tri(crown, rhiz[j], rhiz[i], rootHues[i]);
  }
  /* Four outer arching mature fronds and three taller ascending inner fronds. */
  const fronds = [
    /* [azimuth, length, rise, archRate, curl, bend, roll, outer] */
    [.12, .64, .27, 2.14, .105, .054, .06, true],
    [1.86, .59, .32, 2.08, .098, -.058, -.05, true],
    [3.62, .66, .24, 2.18, .108, .048, .07, true],
    [5.44, .56, .30, 2.10, .100, -.052, -.06, true],
    [1.02, .48, .41, 1.92, .066, -.044, .05, false],
    [2.78, .44, .46, 1.86, .058, .048, -.05, false],
    [4.58, .40, .49, 1.82, .052, -.038, .04, false],
  ];
  const outerTones = [
    [0x245437, 0x1d4733], [0x34673a, 0x275837], [0x46793d, 0x35673a],
    [0x598842, 0x43753d], [0x6d9548, 0x548341],
  ];
  const innerTones = [
    [0x3a703a, 0x2f5f39], [0x508340, 0x3e713c],
    [0x689446, 0x538341], [0x7ea24b, 0x679046],
  ];
  for (let i = 0; i < fronds.length; i++) {
    const [a, L, rise, arch, curl, bend, roll, outer] = fronds[i];
    const fx = Math.cos(a), fz = Math.sin(a), rx = -fz, rz = fx;
    const p = (t, w = 0, dy = 0) => {
      const d = L * (t - .065 * t * t * t);
      const s = bend * t * t + .018 * Math.sin(Math.PI * t) * (i % 2 ? -1 : 1) + w;
      const y = -.020 + rise * Math.sin(arch * t) - curl * t * t * t + roll * w + dy;
      return [fx * d + rx * s, y, fz * d + rz * s];
    };
    /* Bent petiole base, tapering mid-rachis and curled feathery terminal tip. */
    const base = p(0), tip = p(1, 0, outer ? -.022 : -.012);
    const l1 = p(.26, -.018), r1 = p(.26, .018);
    const l1b = p(.22, -.016), r1b = p(.22, .016);
    const l2 = p(.69, -.042), r2 = p(.69, .042);
    tri(base, r1, l1, outer ? 0x40522b : 0x4d6631);
    tri(l1b, r1b, p(.76, 0), outer ? 0x57783a : 0x6a8941);
    tri(l2, r2, tip, outer ? 0x759847 : 0x8aab4d);
    /* Staggered, forward-swept feathery pinnae tapering toward the curled tip. */
    const spans = outer ? [.092, .148, .162, .126, .074] : [.082, .124, .112, .064];
    const tones = outer ? outerTones : innerTones;
    for (let j = 0; j < spans.length; j++) {
      const t0 = (outer ? .14 : .18) + j * (outer ? .136 : .156);
      for (const side of [-1, 1]) {
        const t = t0 + (side > 0 ? .024 : 0);
        const span = spans[j] * (side > 0 ? 1.04 : .95);
        const root = p(t, side * .003);
        const heel = p(t + .116 - j * .008, side * .008, .010);
        const droop = (outer ? -.032 : -.020) + j * .004;
        const blade = p(t + .166 - j * .012, side * span, droop);
        const c = tones[j][side > 0 ? 0 : 1];
        if (side > 0) tri(root, blade, heel, c);
        else tri(root, heel, blade, c);
      }
    }
  }
  /* Two bright uncurling central young shoots rising from the rhizome crown. */
  const shoots = [[5.92, .22, .31, .036, .044], [2.28, .19, .35, -.034, .040]];
  for (const [a, L, h, bend, w] of shoots) {
    const fx = Math.cos(a), fz = Math.sin(a), rx = -fz, rz = fx;
    const pt = (d, s, y) => [fx * d + rx * s, y, fz * d + rz * s];
    const base = pt(.01, 0, .005);
    const l = pt(L * .50, -w + bend * .4, h * .77);
    const r = pt(L * .54, w + bend * .4, h * .81);
    const tip = pt(L, bend, h - .036);
    tri(base, r, l, 0x7ea34b);
    tri(l, r, tip, 0xa1bd53);
  }
}
