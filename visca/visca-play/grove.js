import * as THREE from 'three';

// Build the seven prototypes once. Instance transforms supply scale, wind,
// orientation and tint. Hard edges separate the lit folds from the underside.
export function plantGeometry(draw, bend) {
  const points=[], colors=[], color=new THREE.Color();
  draw((a,b,c,rgb)=>{
    color.setHex(rgb);
    points.push(...a,...b,...c);
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);
  },bend);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

export function crown(tri) {
  const lobes = [
    [.08, .06, .08, .71, .77, .73],
    [-.49, -.13, .12, .44, .61, .54],
    [.19, .19, -.43, .55, .68, .48]
  ];
  const lit = [0x6c9b43, 0x54833a, 0x80aa49, 0x467339];
  const mid = [0x366638, 0x3f713b, 0x4c7e3d, 0x2c5632];
  const shade = [0x24482e, 0x295535, 0x305c36, 0x203f2b];
  const turn = 2 * Math.PI;
  for (let k = 0; k < lobes.length; k++) {
    const [x, y, z, rx, ry, rz] = lobes[k];
    const point = (a, r, h) => [x + rx * r * Math.cos(a), y + ry * h, z + rz * r * Math.sin(a)];
    const rim = [], tucked = [];
    for (let i = 0; i < 6; i++) {
      const a = k * .73 + i * turn / 6;
      rim.push(point(a, .96 + .08 * Math.sin(i * 2.1 + k), .16 + .22 * Math.cos(i * 2 + k)));
      tucked.push(point(a + .23, .63 + .09 * Math.cos(i * 1.9 + k), -.45 + .12 * Math.sin(i * 2.3 + k)));
    }
    const top = point(.8 + k, .23, 1), base = point(2 + k, .15, -.96);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, c = (i + 2 * k) % 4;
      tri(top, rim[j], rim[i], lit[c]);
      tri(rim[i], rim[j], tucked[i], mid[c]);
      tri(rim[j], tucked[j], tucked[i], mid[(c + 1) % 4]);
      tri(tucked[i], tucked[j], base, shade[c]);
    }
    for (let i = 0; i < 7; i++) {
      const a = k * .89 + i * turn / 7 + .10 * Math.sin(2 * i + k);
      const h = [.56, .21, -.08, .64, .31, -.24, .44][i];
      const r = 1.04 + .07 * Math.cos(i * 2.7 + k);
      const start = point(a - .16, .54, h - .11);
      const tip = point(a + .08, r, h + ((i % 3) - 1) * .19);
      const left = point(a + .30, .81, h - .04);
      const right = point(a - .31, .86, h - .19);
      tri(start, tip, left, lit[(i + k + 1) % 4]);
      tri(start, right, tip, mid[(i + k) % 4]);
    }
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
  const greens = [0x487d36, 0x5c9141, 0x397039, 0x649647, 0x507b37];
  for (let i = 0; i < 14; i++) {
    const low = i < 9, k = low ? i : i - 9;
    const a = tau * k / (low ? 9 : 5) + (low ? .07 : .55) + .12 * Math.sin(2.4 * i);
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
        tri(a, m, n, 0x739d43);
        tri(a, n, d, 0x739d43);
        tri(m, b, c, 0x4f8337);
        tri(m, c, n, 0x4f8337);
      }
      else {
        tri(a, b, c, 0x65943c);
        tri(a, c, d, 0x59893a);
      }
    }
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
        const tip = pt(r + sweep, y - len * (low ? .48 : .30), h + s * len);
        const A = pt(r + sweep * .49 - w, y - len * .14, h + s * len * .47);
        const B = pt(r + sweep * .54 + w, y - len * .27, h + s * len * .52);
        tri(root, A, tip, greens[(j + i) % 5]);
        tri(root, tip, B, greens[(j + i + 2 + (s > 0 ? 1 : 0)) % 5]);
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
  const greens = [[0x214c36, 0x507e42], [0x285b38, 0x609245],
    [0x337047, 0x779a4d], [0x37633d, 0x6a9242]];
  const root = [-.09, -.78, .035], fork = [-.04, -.34, -.025];
  const stem = 0x5a4932;
  tri(root, [-.14, -.66, .10], fork, stem);
  tri(root, fork, [.035, -.50, -.035], 0x69573a);
  const leaf = (r, y, a, len, w, tipY, k) => {
    const dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
    const p = (f, g, h) => [r[0] + dx * f + sx * g, h, r[1] + dz * f + sz * g];
    const A = p(0, 0, y), T = p(len, 0, tipY);
    const v = y + (tipY - y) * .51;
    const L = p(len * .43, -w, v - .033), R = p(len * .57, w * .81, v - .055);
    const M = p(len * .49, .017, v + .080);
    const [dark, light] = greens[k % greens.length];
    tri(A, L, M, light);
    tri(L, T, M, light);
    tri(T, R, M, dark);
    tri(R, A, M, dark);
  };
  const arms = [
    [.11, .48, .14, 1.08], [1.38, .49, .36, .91], [2.61, .55, .02, 1.04],
    [3.71, .50, .27, .98], [5.12, .52, .08, 1.06]
  ];
  for (let i = 0; i < arms.length; i++) {
    const [a, r, y, w] = arms[i], x = Math.cos(a), z = Math.sin(a);
    const join = [x * r * .63, y - .21, z * r * .63], end = [x * r, y, z * r];
    tri(fork, [join[0] - z * .042, join[1], join[2] + x * .042], end, stem);
    tri(fork, end, [join[0] + z * .044, join[1] - .018, join[2] - x * .044], 0x3e3929);
    /* Leaf bases sit on the visible twig, not in empty space. */
    const at = t => fork.map((v, k) => v + (end[k] - v) * t);
    const blade = (t, off, len, width, dy, k) => {
      const [X, Y, Z] = at(t);
      leaf([X, Z], Y, a + off, len * w, width * w, y + dy, k);
    };
    blade(.24, .43, .68, .19, -.31, i);
    blade(.40, -.74, .38, .25, .18, i + 2);
    blade(1, .19, .36, .159, -.04, i + 1);
    if (i === 0 || i === 1 || i === 3) {
      const b = at(.62), c = [b[0] + .04 * x, y + .29, b[2] + .04 * z];
      tri(b, c, [b[0] - .018 * z, b[1] + .04, b[2] + .018 * x], 0x496144);
      tri(b, c, [b[0] + .017 * x, b[1] + .065, b[2] + .017 * z], 0x658453);
      const petal = i === 1 ? 0xffd77c : 0xf09181;
      const P = (s, h) => [c[0] + Math.cos(s) * .069, c[1] + h, c[2] + Math.sin(s) * .069];
      tri(c, P(a - .64, .036), P(a + .62, .046), petal);
      tri(c, P(a + 2.55, .018), P(a + 3.72, .051), 0xffbb99);
    }
  }
}
export function parasol(tri) {
  const N = 16, T = 2 * Math.PI;
  const P = (a, r, y, w = 0) => [r * Math.cos(a) - w * Math.sin(a), y, r * Math.sin(a) + w * Math.cos(a)];
  const rings = [];
  const rr = [.46, .81, .56], yy = [-.28, -.035, .34];
  for (let j = 0; j < 3; j++) {
    const ring = [];
    for (let i = 0; i < N; i++) {
      const a = T * i / N + .035 * Math.sin(i * 2.3) + .045 * j;
      const wave = .038 * Math.sin(a * 3 + .7) + .027 * Math.cos(a * 5 - .6);
      const scallop = j === 1 ? .046 * Math.sin(5 * a + .65) + .026 * Math.cos(7 * a - .4) : 0;
      const y = yy[j] + .057 * Math.sin(3 * a + j * .65) + .032 * Math.cos(5 * a - .6);
      ring.push(P(a, rr[j] + wave + scallop, y));
    }
    rings.push(ring);
  }
  /* Dark interior, shaded outer shoulder and small sunny facets. */
  const hues = [[0x264b35, 0x2d5839, 0x345f3c], [0x376744, 0x407348, 0x46774a],
    [0x45764b, 0x4d8050, 0x568653]];
  for (let i = 0; i < N; i++) {
    const k = (i + 1) % N, v = (i * 5 + Math.floor(i / 3)) % 3;
    tri([-.035, -.50, .022], rings[0][i], rings[0][k], hues[0][v]);
    for (let j = 0; j < 2; j++) {
      const a = rings[j][i], b = rings[j][k], c = rings[j + 1][k], d = rings[j + 1][i];
      tri(a, d, b, hues[j][(v + 1) % 3]);
      tri(b, d, c, hues[j][v]);
    }
    tri([.08, .60, -.055], rings[2][k], rings[2][i], hues[2][v]);
  }
  /* Folded leaf sprays break the skirt silhouette in two overlapping tiers. */
  for (let i = 0; i < 16; i++) {
    const a = T * i / 16 + .071 * Math.sin(i * 2.15) + .08;
    const lower = i % 3 === 1;
    const y = (lower ? -.17 : .048) + .065 * Math.sin(i * 1.71);
    const r = .885 + .065 * Math.sin(i * 2.57 + .4), bias = .044 * Math.cos(i * 1.94);
    const root = P(a, .61, y + .075);
    const mid = P(a, r - .109, y + .072, bias * .50);
    const tip = P(a, r, y - .079 - (lower ? .042 : 0), bias);
    const left = P(a, r - .132, y, -.062 + bias * .32);
    const right = P(a, r - .086, y - .013, .049 + bias * .47);
    tri(root, left, mid, lower ? 0x366542 : 0x4f8050);
    tri(left, tip, mid, lower ? 0x407248 : 0x578755);
    tri(mid, tip, right, lower ? 0x2b573c : 0x3d7046);
  }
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
  const lengths = [.61, .56, .62, .53, .46, .42];
  const heights = [.255, .34, .235, .31, .435, .47];
  const tones = [[0x467e35, 0x285d32], [0x5b903d, 0x34703b], [0x36743a, 0x245936]];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.39996323 + .13 * Math.sin(2 * i);
    const x = Math.cos(a), z = Math.sin(a);
    const bend = i % 2 ? -.042 : .036;
    const p = (t, w = 0, dy = 0) => {
      const d = lengths[i] * t, s = bend * t * t + w;
      return [x * d - z * s, heights[i] * Math.sin(2.08 * t) + dy - (i%2 ? .095 : .016) * t*t*t, z * d + x * s];
    };
    const root = p(0), tip = p(1);
    const l = p(.32, -.009), r = p(.32, .009);
    const m = p(.72, -.005), n = p(.72, .005);
    tri(root, l, r, 0x54703c);
    tri(l, m, r, 0x779146);
    tri(r, m, n, 0x779146);
    tri(m, tip, n, 0x8ca04e);
    for (let j = 0; j < 5; j++) {
      for (const side of [-1, 1]) {
        const t = .23 + j * .125 + (side > 0 ? .022 : 0);
        const span = [.078, .116, .113, .088, .055][j] * (i < 4 ? 1 : .81);
        const base = p(t, side * .002);
        const heel = p(t + .097 - j * .009, side * .006, .004);
        const blade = p(t + .12 - j * .011, side * span, -.045 + j * .007);
        const c = tones[(i + j) % 3][side > 0 ? 0 : 1];
        if (side > 0)
          tri(base, heel, blade, c);
        else
          tri(base, blade, heel, c);
      }
    }
  }
}
