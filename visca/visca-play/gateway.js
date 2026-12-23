import * as T from 'three';

// Upper gate, reconstructed from ratios measured on VSU_main_gate_2025.JPG and
// scaled to the surveyed 24.4 m between pylon centres. Not as-built dimensions.
// Local x runs along the gate, y up from its grade, +z back to the highway.
export const GATEWAY = Object.freeze({
  pylon: Object.freeze({ x: 12.2, plinth: 1.6, bottom: 1.48, top: 1.34, base: 1.7, height: 8.52, rise: .45 }),
  cutouts: Object.freeze([8.38, 9.14]),
  portal: Object.freeze({ half: 2.1, height: 6.08 }),
  lintel: 4.26,
  post: 7.52,
  outerPost: 9.63,
  rails: Object.freeze([2.1, 3.24]),
  sign: Object.freeze({ y: .92, z: 3.85, width: 3.6, height: 1.32 }),
  medallion: Object.freeze({ y: 4.1, z: .335, radius: .62 }),
});

const TINT = Object.fromEntries(Object.entries({
  dark: '#234f2b', deep: '#2f6233', maroon: '#6b2436', wine: '#7f2f3f',
  lime: '#a9c23a', chartreuse: '#bfd24a', blade: '#e8cf45', straw: '#d3bd3c', lawn: '#4f7f35',
}).map(([k, v]) => [k, new T.Color(v)]));

const bodyRadius = (h) => {
  const { bottom, top, base, height } = GATEWAY.pylon;
  return bottom + (top - bottom) * T.MathUtils.clamp((h - base) / height, 0, 1);
};

// Each lobe is [angle, height, angle, height, half width, depth]. Angles are
// degrees from the road face, positive toward the portal. The face between
// 4.0 and 6.8 m is left for the relief panel that buildings.js mounts there.
const LOBES = [
  [-55, 2.15, 8, 3.75, .3, .13], [-8, 2.1, 52, 3.6, .3, .15], [-24, 2.05, 34, 2.8, .2, .2],
  [58, 2.5, 96, 4.7, .34, .2], [124, 2.8, 80, 5.1, .32, .22], [64, 4.2, 102, 6.3, .33, .22],
  [126, 4.7, 84, 6.9, .31, .23], [60, 6.1, 97, 7.9, .3, .21], [120, 6.5, 72, 8.3, .28, .18],
  [88, 3.2, 90, 7.7, .16, .25],
  [-46, 6.92, 6, 7.82, .25, .12], [47, 6.9, -7, 7.72, .23, .15],
  [-58, 3.7, -92, 6, .3, .1], [-116, 4.3, -76, 7, .28, .11],
];

function lobeGeometry(side, [a0, h0, a1, h1, half, depth]) {
  const NU = 10, NV = 4, pos = [], uv = [], index = [];
  const A0 = T.MathUtils.degToRad(a0), A1 = T.MathUtils.degToRad(a1);
  const du = (A1 - A0) * 1.42, dv = h1 - h0, len = Math.hypot(du, dv);
  for (let i = 0; i <= NU; i++) {
    const t = i / NU, swell = Math.sin(Math.PI * t), w = half * swell ** .7, bow = .24 * len * swell;
    for (let j = 0; j <= NV; j++) {
      const v = j / NV * 2 - 1, across = v * w + bow * .5;
      const h = h0 + dv * t + across * du / len;
      const a = A0 + (A1 - A0) * t - across * dv / len / 1.42;
      const r = bodyRadius(h) - .012 + depth * (1 - v * v) * Math.sqrt(swell);
      pos.push(-side * r * Math.sin(a), h, r * Math.cos(a));
      uv.push(t, j / NV);
      if (i && j) {
        const k = pos.length / 3 - 1, b = k - 1, c = k - NV - 1, d = c - 1;
        if (side > 0) index.push(d, c, b, b, c, k);
        else index.push(d, b, c, b, k, c);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function pylonGeometry(side) {
  const { bottom, top, base, height, rise } = GATEWAY.pylon;
  const g = new T.CylinderGeometry(top, bottom, height, 40, 12), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + height / 2) / height;
    p.setY(i, p.getY(i) - side * p.getX(i) * rise * t ** 6);
  }
  g.translate(0, base + height / 2, 0);
  g.computeVertexNormals();
  return g;
}

export function buildGateway({ ground: local, box, orb, part, W, mat, clear = () => true, palm = null }) {
  const unit = new T.BoxGeometry(), up = new T.Vector3(0, 1, 0);
  const tube = new T.CylinderGeometry(1, 1, 1, 8);
  const drum = new T.CylinderGeometry(1, 1, 1, 32);
  const disc = new T.CylinderGeometry(1, 1, 1, 28).rotateX(Math.PI / 2);
  const ring = new T.TorusGeometry(1, .1, 5, 20);
  const dome = new T.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  const bead = new T.IcosahedronGeometry(1);
  const blade = new T.OctahedronGeometry(1);
  let seed = 245;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);

  const rod = (key, a, b, r) => {
    const start = new T.Vector3(...a), v = new T.Vector3(...b).sub(start), length = v.length();
    part(key, tube, W(new T.Matrix4().compose(start.addScaledVector(v, .5),
      new T.Quaternion().setFromUnitVectors(up, v.normalize()), new T.Vector3(r, length, r))));
  };

  // Paving follows the sampled grade, so no slab floats over the sloping apron.
  const slab = (a, b, c, d, key, lift, tint) => {
    const pts = [], index = [];
    const nx = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(c[0] - d[0])) / .55);
    const nz = Math.ceil(Math.abs(a[1] - d[1]) / .55);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = T.MathUtils.lerp(T.MathUtils.lerp(a[0], b[0], i / nx), T.MathUtils.lerp(d[0], c[0], i / nx), j / nz);
      const z = T.MathUtils.lerp(a[1], d[1], j / nz), k = pts.length / 3;
      pts.push(x, local(x, z) + lift, z);
      if (i && j) index.push(k - nx - 2, k - 1, k - nx - 1, k - nx - 1, k - 1, k);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    part(key, g, W(new T.Matrix4()), tint);
  };
  const path = (left, right, endLeft, endRight, from, to, key, lift, tint) =>
    slab([left, from], [right, from], [endRight, to], [endLeft, to], key, lift, tint);

  const lattice = (key, x0, x1, y0, y1, slope, gap, w, depth) => {
    for (const m of [slope, -slope]) {
      const lo = y0 - Math.max(m * x0, m * x1), hi = y1 - Math.min(m * x0, m * x1);
      const n = Math.round((hi - lo) / gap);
      for (let i = 1; i < n; i++) {
        const c = lo + (hi - lo) * i / n, u = (y0 - c) / m, v = (y1 - c) / m;
        const a = Math.max(x0, Math.min(u, v)), b = Math.min(x1, Math.max(u, v));
        if (b - a < .04) continue;
        box(key, (a + b) / 2, m * (a + b) / 2 + c, Math.sign(m) * .011,
          Math.hypot(b - a, m * (b - a)), w, depth, Math.atan(m));
      }
    }
  };

  const shrub = (x, z, r, h, tint) =>
    part('planting', dome, W(mat(x, local(x, z) - .03, z, random() * 6.28, r, h, r)), tint);
  const blades = (x, z, h) => {
    const y = local(x, z);
    for (let i = 0; i < 9; i++) {
      const s = h * (.55 + .45 * random());
      part('planting', blade, W(mat(x, y + .3 * s, z, i * 2.4, .05, s * .6, .03, .16 + random() * .7)),
        i % 3 ? TINT.blade : TINT.straw);
    }
  };
  const flowerHedge = (from, to, z, free = clear) => {
    const n = Math.max(1, Math.round((to - from) / .6)), w = (to - from) / n;
    for (let i = 0; i < n; i++) {
      const x = from + w * (i + .5), y = local(x, z);
      if (!free(x, z, .4)) continue;
      part('planting', dome, W(mat(x, y - .03, z, 0, w * .72, .42, .4)), TINT.deep);
      for (let k = 0; k < 6; k++) {
        const dx = (k % 3 - 1) * w * .31, dz = (k < 3 ? .15 : -.13) + (random() - .5) * .08;
        part('red', bead, W(mat(x + dx, y + .37 - .07 * Math.abs(k % 3 - 1), z + dz, 0, .1, .065, .09)));
      }
    }
  };

  const lantern = (x, y, z) => {
    box('iron', x, y + .175, z, .27, .06, .24);
    box('glasslight', x, y, z, .182, .3, .18);
    box('iron', x, y - .175, z, .21, .05, .21);
    orb('iron', x, y + .235, z, .043);
    for (const dx of [-.095, .095]) for (const dz of [-.095, .095]) box('iron', x + dx, y, z + dz, .015, .35, .015);
  };
  const solarPanel = (x, y, z) => {
    part('iron', unit, W(mat(x, y, z, 0, .79, .065, .53, .38)));
    for (let i = -2; i <= 2; i++) part('cell', unit, W(mat(x + i * .147, y + .036, z + .014, 0, .137, .015, .49, .38)));
  };
  const pole = (x, z, h) => {
    const y = local(x, z);
    box('iron', x, y + .14, z, .22, .35, .22);
    rod('iron', [x, y, z], [x, y + h, z], .043);
    return y + h;
  };
  const avenueLight = (x, z) => {
    const top = pole(x, z, 3.42);
    rod('iron', [x - .43, top - .35, z], [x + .43, top - .35, z], .024);
    solarPanel(x, top, z);
    for (const s of [-1, 1]) {
      rod('iron', [x, top - .66, z], [x + s * .39, top - .35, z], .018);
      lantern(x + s * .39, top - .605, z);
    }
  };

  const { pylon, portal, sign, medallion } = GATEWAY;

  // Portal. Compact map views keep the white mesh and drop iron and aqua, so
  // the open screen and the hub behind the seal are white.
  for (const s of [-1, 1]) {
    box('iron', s * (portal.half - .07), portal.height / 2 - .2, 0, .14, portal.height + .4, .94);
    box('white', s * 1.75, 2.78, 0, .56, 6.36, .8);
  }
  box('iron', 0, portal.height - .07, 0, portal.half * 2, .14, .94);
  box('white', 0, 5.62, 0, 2.94, .66, .8);
  box('white', 0, .16, 0, 2.94, .78, .8);
  lattice('white', -1.52, 1.52, .5, 5.34, 1.5, .8, .1, .3);
  part('white', disc, W(mat(0, medallion.y, 0, 0, .8, .8, .6)));
  for (const s of [-1, 1]) {
    part('gold', ring, W(mat(0, medallion.y, s * .32, 0, .82, .82, .6)));
  }
  part('iron', disc, W(mat(0, medallion.y, 0, 0, .84, .84, .64)));

  const pave = (s, l, r, a, b, z, end, key, h) =>
    s < 0 ? path(-r, -l, -b, -a, z, end, key, h) : path(l, r, a, b, z, end, key, h);
  for (const s of [-1, 1]) {
    pave(s, 2.08, 7.8, 2.05, 7.8, -3.5, 1, 'drive', .058);
    pave(s, 2.05, 7.8, 2.12, 8.1, 1, 4.5, 'drive', .058);
    pave(s, 7.8, 9.88, 7.8, 9.88, -4, 3.9, 'joint', .063);
    pave(s, 2.12, 8.1, 2.45, 8.85, 4.5, 9, 'drive', .056);
    pave(s, 2.05, 2.21, 2.44, 2.59, 1, 9, 'white', .069);
    pave(s, 7.6, 7.78, 8.69, 8.85, 1, 9, 'white', .069);
    pave(s, 7.9, 9.85, 8.98, 10.9, 3.91, 9, 'sandstone', .085);
    for (let j = 0; j < 7; j++) {
      const z = 1.15 + j * .64;
      box('trim', s * 2, local(s * 2, z) + .102, z, .2, .19, .635);
    }
    for (let j = 0; j < 5; j++) {
      const z = -4 + j * 1.58;
      pave(s, 7.89, 9.76, 7.89, 9.76, z + .02, z + 1.56, 'sandstone', .071);
    }

    // Open iron leaves folded inward beside each lane.
    for (const x of [2.28, 7.52]) {
      const u = s * x;
      for (let i = 0; i <= 16; i++) {
        const z = -.3 - i * .163, top = 2.67 + .34 * Math.cos(i * .19635), base = local(u, z) + .13;
        box('iron', u, base + top / 2, z, .034, top, .034);
        part('brass', blade, W(mat(u, base + top + .076, z, 0, .058, .14, .058)));
        if (i < 16) rod('iron', [u, base + top - .17, z], [u, base + top - .17 - .067 * Math.sin((i + .5) * .19635), z - .163], .022);
      }
      for (const h of [.29, .92, 1.05, 2.43]) box('iron', u, h, -1.6, .069, .052, 2.65);
      for (let i = 0; i < 8; i++) for (const a of [-.47, .47])
        part('iron', unit, W(mat(u, .614, -.46 - i * .326, 0, .033, .743, .034, a)));
    }

    // Vehicle lintel, then the lower pedestrian bay.
    const span = GATEWAY.post - portal.half + .16;
    box('plaster', s * (portal.half + span / 2), GATEWAY.lintel, 0, span, .34, .5);
    box('white', s * (portal.half + span / 2), GATEWAY.lintel + .2, 0, span, .07, .62);
    for (const [x, top] of [[GATEWAY.post, 4.55], [GATEWAY.outerPost, 3.5]]) {
      box('plaster', s * x, top / 2 - .2, 0, .32, top + .4, .45);
      box('white', s * x, top + .035, 0, .46, .08, .58);
    }
    box('white', s * GATEWAY.post, 4.65, 0, .22, .12, .22);
    orb('white', s * GATEWAY.post, 4.88, 0, .2);
    const inner = GATEWAY.post + .16, outer = GATEWAY.outerPost - .16, mid = (inner + outer) / 2;
    for (const h of GATEWAY.rails) box('white', s * mid, h, 0, outer - inner, .12, .26);
    const xs = [s * inner, s * outer].sort((a, b) => a - b);
    lattice('aqua', xs[0], xs[1], GATEWAY.rails[0] + .06, GATEWAY.rails[1] - .06, 1, .46, .05, .05);

    // Relief pylon.
    const px = s * pylon.x, y = local(px, 0), at = (m) => W(new T.Matrix4().makeTranslation(px, y, 0).multiply(m));
    part('white', drum, at(mat(0, 0, 0, 0, pylon.plinth, .9, pylon.plinth)));
    part('white', drum, at(mat(0, 1.05, 0, 0, 1.54, 1.3, 1.54)));
    part('white', drum, at(mat(0, 1.72, 0, 0, pylon.plinth, .13, pylon.plinth)));
    part('white', pylonGeometry(s), at(new T.Matrix4()));
    for (const lobe of LOBES) part('relief', lobeGeometry(s, lobe), at(new T.Matrix4()));
    for (const h of GATEWAY.cutouts) {
      const face = bodyRadius(h) + .012;
      part('iron', disc, at(mat(-s * .1, h, 0, 0, .27, .27, face * 2)));
      for (const f of [-1, 1]) part('white', ring, at(mat(-s * .1, h, f * face, 0, .3, .3, .4)));
    }

    // Short fence return from the Pasko 2022 photograph.
    for (let k = 0; k < 2; k++) {
      const cx = s * (14.55 + 2.2 * k), z = -1, h = local(cx, z);
      box('plaster', cx, h + .13, z, 2.2, .55, .27);
      box('white', cx, h + .41, z, 2.2, .08, .31);
      for (const v of [.55, 1.38]) box('iron', cx, h + v, z, 2.2, .044, .044);
      for (let j = -5; j <= 5; j++) box('iron', cx + j * .18, h + 1, z, .033, 1.12, .033);
      const u = cx + s * 1.1;
      box('plaster', u, h + .78, z, .28, 1.81, .3);
      box('white', u, h + 1.72, z, .39, .09, .41);
    }

    // Lamps stand on the island and in the pylon beds, never in an opening.
    const lamp = pole(s * 1.62, 1.35, 2.75);
    lantern(s * 1.62, lamp + .2, 1.35);
    const solar = pole(s * 10.35, 1.25, 4.1);
    solarPanel(s * 10.35, solar, 1.25);
    box('iron', s * 10.35, solar - .3, 1.5, .2, .06, .5);
    box('glasslight', s * 10.35, solar - .345, 1.6, .15, .03, .26);
    for (let i = 0; i < 7; i++) if (i || s > 0) avenueLight(s * (1.7 + Math.min(i, 4) * .93), -6 - i * 7.5);

    // Clipped beds step down from dark green through maroon to chartreuse.
    for (const [radius, count, r, h, tints] of [
      [2, 8, .47, .98, [TINT.dark, TINT.deep]],
      [2.55, 9, .42, .7, [TINT.maroon, TINT.wine]],
      [3.05, 11, .36, .46, [TINT.lime, TINT.chartreuse]],
    ]) for (let i = 0; i < count; i++) {
      const a = T.MathUtils.degToRad(-48 + 128 * i / (count - 1));
      const x = pylon.x + radius * Math.sin(a), z = radius * Math.cos(a);
      if (x - r < 10 || !clear(s * x, z, r)) continue;
      shrub(s * x, z, r, h * (.92 + .16 * random()), tints[i % 2]);
    }
    for (let i = 0; i < 6; i++) {
      const x = s * (10.75 + i * .72);
      if (clear(x, 3.62, .3)) blades(x, 3.62, .72);
    }
    flowerHedge(...(s < 0 ? [-17.4, -11.3] : [11.3, 17.4]), 4.3);

    for (let i = 0; i < 8; i++)
      shrub(s * 1.55, -1.3 - i * .56, .42, .58, [TINT.dark, TINT.maroon, TINT.lime][i % 3]);
    shrub(s * 1.45, 2.25, .44, .86, TINT.dark);
    shrub(s * 1.3, 2.95, .42, .62, TINT.maroon);

    if (palm) for (const [x, z, h] of [[16.6, -3.6, 7.8], [19.2, -2.4, 6.5]]) {
      if (!clear(s * x, z, .8)) continue;
      const yaw = s > 0 ? -.4 : 3.5, foot = local(s * x, z);
      part('planting', palm.trunk, W(mat(s * x, foot - .2, z, yaw, 1, h + .2, 1)));
      part('planting', palm.crown, W(mat(s * x + .5 * Math.cos(yaw), foot + h, z - .5 * Math.sin(yaw), yaw)));
    }
  }

  // Segmented crossing from the lawn walk to the right-hand side opening.
  path(8.72, 11.07, 5.75, 8.1, 8.98, 14.02, 'joint', .072);
  for (let k = 0; k < 8; k++) {
    const a = k / 8, b = (k + .67) / 8;
    path(8.72 - 2.97 * a, 11.07 - 2.97 * a, 8.72 - 2.97 * b, 11.07 - 2.97 * b, 9 + a * 5, 9 + b * 5, 'white', .084);
  }
  for (let j = 0; j < 16; j++) {
    const z = 14 + j * .8, u = 1 - j / 16, v = u - 1 / 16;
    path(6.92 * u - 1.17, 6.92 * u + 1.17, 6.92 * v - 1.17, 6.92 * v + 1.17, z, z + .78, 'sandstone', .055);
  }

  // Sign island. Everything ahead of the sign stays below its lettering.
  path(-1.95, 1.95, -2.02, 2.02, .8, 4.48, 'planting', .072, TINT.lawn);
  path(-2.02, 2.02, -1.87, 1.87, 4.48, 7.15, 'planting', .072, TINT.lawn);
  path(-1.87, 1.87, -1.32, 1.32, 7.15, 7.76, 'planting', .072, TINT.lawn);
  box('green', 0, sign.y, sign.z, sign.width, sign.height, .3);
  box('plaster', 0, .08, sign.z, sign.width + .1, .4, .42);
  for (const [z, r, h, tints] of [
    [4.45, .3, .4, [TINT.dark, TINT.deep]],
    [4.98, .29, .34, [TINT.maroon, TINT.wine]],
    [5.48, .27, .28, [TINT.lime, TINT.chartreuse]],
  ]) for (let i = 0; i < 8; i++) shrub((i - 3.5) * .43, z, r, h, tints[i % 2]);
  for (let i = 0; i < 6; i++) blades((i - 2.5) * .55, 5.98, .34);
  // The mapped road corridor spans this kerbed island, so skip the road check.
  flowerHedge(-1.45, 1.45, 6.6, () => true);
}
