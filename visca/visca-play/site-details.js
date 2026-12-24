// Local X is the long axis, Z runs across, Y is height above grade.
// Mapped types determine which geometry is used. Finishes are estimates.
import { walkPosts } from './sites.js';
export function coveredWalk(kit, length, width) {
  if (!Number.isFinite(length) || !Number.isFinite(width) || length < 0.3 || width < 1) return;
  const h = 2.7,
    t = 0.12,
    p = width / 2 + t / 2,
    r = p + 0.23,
    rise = Math.min(0.56, r * 0.26);
  const n = Math.ceil(length / 3.15),
    half = length / 2,
    margin = Math.min(0.15, length / 4);
  const steel = 0x526a62,
    trim = 0x394d46,
    roof = [0x537a68, 0x59816d, 0x577e6b];
  const railY = h - 0.06;
  for (const s of [-1, 1]) {
    kit.box(steel, 0, railY, s * p, length, 0.12, t);
    kit.box(trim, 0, h - 0.037, s * r, length, 0.074, 0.055);
  }
  walkPosts(length, width, (x, z) => kit.box(steel, x, railY / 2, z, t, railY, t));
  for (let i = 0; i <= n; i++) {
    const x = -half + margin + ((length - 2 * margin) * i) / n;
    kit.box(steel, x, h - 0.04, 0, 0.085, 0.08, 2 * p + t);
  }
  for (let i = 0; i < n; i++) {
    const a = -half + (length * i) / n,
      b = -half + (length * (i + 1)) / n;
    kit.face(roof[i % 3], [a, h, -r], [b, h, -r], [b, h + rise, 0], [a, h + rise, 0]);
    kit.face(roof[(i + 2) % 3], [a, h + rise, 0], [b, h + rise, 0], [b, h, r], [a, h, r]);
  }
  const cap = 0.065,
    y = h + rise + 0.012,
    edge = y - (rise * cap) / r;
  kit.face(trim, [-half, edge, -cap], [half, edge, -cap], [half, y, 0], [-half, y, 0]);
  kit.face(trim, [-half, y, 0], [half, y, 0], [half, edge, cap], [-half, edge, cap]);
}
export function openShelter(kit, width, depth, kind) {
  if (
    !['transport', 'carport', 'gazebo'].includes(kind) ||
    ![width, depth].every((v) => Number.isFinite(v) && v >= 3)
  )
    return;
  const { box, face } = kit;
  const g = kind === 'gazebo',
    t = kind === 'transport';
  const roof = g ? [0x884537, 0x9a5545] : t ? [0x52736d, 0x5d8079] : [0x567177, 0x668189];
  const trim = g ? 0x48362a : 0x384b49,
    seat = 0x87613f;
  const f = (c, ...p) => face.call(kit, c, ...p);
  const b = (c, ...p) => box.call(kit, c, ...p);
  const bar = (a, b, s, c = trim) => kit.beam(c, a, b, s);
  const fascia = (p, q) => f(trim, p, q, [q[0], q[1] - 0.14, q[2]], [p[0], p[1] - 0.14, p[2]]);
  const bench = (x, z, len) => {
    b(seat, x, 0.45, z, len, 0.085, 0.37);
    for (const k of [-1, 1]) b(trim, x + k * len * 0.37, 0.21, z, 0.09, 0.42, 0.23);
  };
  if (g) {
    const point = (i, r, y) => {
      const a = ((i + 0.5) * Math.PI) / 4;
      return [width * 0.5 * r * Math.cos(a), y, depth * 0.5 * r * Math.sin(a)];
    };
    const apex = [0, 4.3, 0];
    for (let i = 0; i < 8; i++) {
      const A = point(i, 1, 3),
        B = point(i + 1, 1, 3);
      f(roof[i % 2], A, B, apex);
      fascia(A, B);
      bar(point(i, 0.94, 2.89), point(i + 1, 0.94, 2.89), 0.1);
      bar(point(i, 0.91, 2.94), [0, 4.2, 0], 0.09);
    }
    bar(point(0, 0.88, 2.86), point(4, 0.88, 2.86), 0.105);
    bar(point(2, 0.88, 2.93), point(6, 0.88, 2.93), 0.105);
    bench(0, -depth * 0.36, width * 0.53);
    return;
  }
  const X = width / 2,
    Z = depth / 2,
    H = t ? 1.05 : 0.68;
  const y = (z) => (t ? 3 + H * (1 - Math.abs(z) / Z) : 3 + (H * (Z - z)) / (2 * Z));
  const p = (x, z, dy = 0) => [x, y(z) + dy, z];
  const zs = t ? [-Z, 0, Z] : [-Z, Z];
  for (let i = 1; i < zs.length; i++) {
    const a = zs[i - 1],
      q = zs[i];
    kit.sheet(roof[i - 1], p(-X, a), p(X, a), p(X, q), p(-X, q));
    for (const x of [-X, X]) fascia(p(x, a), p(x, q));
    const N = Math.ceil(width / 1.2);
    for (let j = 1; j < N; j++) {
      const x = -X + (2 * X * j) / N;
      kit.sheet(roof[1], p(x, a, 0.016), p(x + 0.035, a, 0.016), p(x + 0.035, q, 0.016), p(x, q, 0.016));
    }
  }
  for (const z of [-Z, Z]) fascia(p(-X, z), p(X, z));
  if (t) bar(p(-X, 0, 0.045), p(X, 0, 0.045), 0.12, roof[1]);
  const D = depth / 2 - 0.12;
  for (const k of [-0.39, 0, 0.39]) {
    const x = k * width,
      T = (z) => p(x, z, -0.13),
      B = (z) => [x, 2.83, z];
    for (let i = 1; i < zs.length; i++) {
      const a = i === 1 ? -D : 0,
        q = i === zs.length - 1 ? D : 0;
      bar(T(a), T(q), 0.105);
    }
    bar(B(-D), B(D), 0.13);
    const bars = [-D, -D / 2, 0, D / 2, D];
    for (let i = 0; i < bars.length - 1; i++)
      bar(i % 2 ? T(bars[i]) : B(bars[i]), i % 2 ? B(bars[i + 1]) : T(bars[i + 1]), 0.074);
    if (t) bar(B(0), T(0), 0.085);
  }
  if (!t) return;
  bench(-width * 0.22, -depth * 0.41, width * 0.27);
  bench(width * 0.22, -depth * 0.41, width * 0.27);
}
export function screenhouse(kit, width, depth) {
  if (![width, depth].every(Number.isFinite) || depth < 1.8 || width < depth) return;
  const a = width / 2,
    b = depth / 2,
    h = Math.min(3.1, 2.15 + 0.055 * depth),
    r = Math.min(2.2, 0.42 + 0.12 * depth),
    g = Math.min(0.38, 0.045 * depth),
    t = Math.min(0.075, 0.022 * depth),
    e = 0.008,
    d = Math.min(0.78, 0.22 * depth);
  const F = 0x687f71,
    M = 0x7b907a,
    N = 0x536d59,
    C = 0xa7b9aa;
  const q = (c, ...p) => kit.face(c, ...p);
  const py = (z) => h + (r * (b - Math.abs(z))) / b;
  const side = (c, z, x0, x1, y0, y1) => q(c, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
  const end = (c, x, z0, z1, y0, y1) => q(c, [x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]);
  const roof = (c, x0, x1, z0, z1, u = 0) =>
    q(c, [x0, py(z0) + u, z0], [x1, py(z0) + u, z0], [x1, py(z1) + u, z1], [x0, py(z1) + u, z1]);
  // Pale cladding set below the ribs with a narrow continuous ridge vent.
  for (const s of [-1,1]) roof(0xb0cdc5,-a,a,s*.17,s*b,-.035);
  roof(0xd8e5dc,-a,a,-.27,.27,.08);
  const posts = Math.min(6, Math.max(3, Math.ceil(width / 5) + 1));
  for (let i = 0; i < posts; i++) {
    const x = -a + t + ((width - 2 * t) * i) / (posts - 1);
    for (const s of [-1, 1]) kit.box(F, x, h / 2, s * (b - t), 2 * t, h, 2 * t);
    q(F, [x, h - 0.11, -b + t], [x, h - 0.11, b - t], [x, h, b - t], [x, h, -b + t]);
  }
  for (const s of [-1, 1]) {
    for (let i = 1; i <= 11; i++) {
      const x = -a + (width * i) / 12;
      side(i % 3 ? M : N, s * (b - e), x - t / 4, x + t / 4, 0.1, h);
    }
    for (let i = 1; i <= 5; i++) {
      const y = (h * i) / 6;
      side(N, s * (b - 2 * e), -a + t, a - t, y - t / 5, y + t / 5);
    }
    const x = s * (a - e),
      zA = s * g,
      zB = s * b;
    for (let i = 1; i <= 9; i++) {
      const z = -b + (depth * i) / 10;
      if (s > 0 && Math.abs(z) < d + t) continue;
      end(M, x, z - t / 4, z + t / 4, 0.1, h);
    }
    for (let i = 1; i <= 5; i++) {
      const y = (h * i) / 6;
      for (const [lo, hi] of s < 0
        ? [[-b + t, b - t]]
        : [
            [-b + t, -d],
            [d, b - t],
          ])
        end(N, s * (a - 2 * e), lo, hi, y - t / 5, y + t / 5);
    }
    for (let i = 0; i < 8; i++) {
      const z = zA + ((zB - zA) * (i + 0.5)) / 8;
      roof(i % 2 ? M : N, -a + t, a - t, z - t / 3, z + t / 3);
    }
    for (let i = 0; i < 12; i++) {
      const xx = -a + (width * (i + 0.5)) / 12,
        w = i % 2 === 0 ? t * 0.7 : t * 0.28;
      roof(i % 2 === 0 ? F : M, xx - w, xx + w, zA, zB, 0.011);
    }
    const u = s * (g + t),
      top = h + r + 0.2;
    q(C, [-a, top, 0], [a, top, 0], [a, top - 0.09, u], [-a, top - 0.09, u]);
  }
  for (const s of [-1, 1]) kit.box(F, a - t, h / 2, s * (d + t), 2 * t, h, 2 * t);
}
export function crops(pts, inside, ground, face) {
  if (pts.length < 3 || pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return 0;
  const [ox, oz] = pts[0],
    ring = pts.map(([x, z]) => [x - ox, z - oz]);
  const edges = [];
  let twice = 0,
    ux = 1,
    uz = 0,
    long = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i],
      [a, b] = ring[(i + 1) % ring.length];
    twice += x * b - z * a;
    const dx = a - x,
      dz = b - z,
      ll = dx * dx + dz * dz;
    if (!ll) continue;
    edges.push([x, z, dx, dz, ll]);
    if (ll > long) {
      long = ll;
      const s = dx < 0 || (dx === 0 && dz < 0) ? -1 : 1;
      ux = (s * dx) / Math.sqrt(ll);
      uz = (s * dz) / Math.sqrt(ll);
    }
  }
  const area = Math.abs(twice) / 2,
    cap = Math.floor(area * .6),
    cost = 5,
    r = 0.57;
  if (cap < cost || !Number.isFinite(area)) return 0;
  let a = Infinity,
    b = -Infinity,
    c = Infinity,
    d = -Infinity;
  for (const [x, z] of ring) {
    const u = x * ux + z * uz,
      v = -x * uz + z * ux;
    a = Math.min(a, u);
    b = Math.max(b, u);
    c = Math.min(c, v);
    d = Math.max(d, v);
  }
  if (b - a < 2 * r || d - c < 2 * r) return 0;
  const stretch = Math.max(1, Math.sqrt(((b - a) * (d - c)) / (3 * area)));
  const dv = (2 / .88) * stretch,
    du = 4.2 * stretch;
  const safe = (x, z) =>
    inside(x + ox, z + oz) &&
    edges.every(([a, b, dx, dz, ll]) => {
      const u = Math.min(1, Math.max(0, ((x - a) * dx + (z - b) * dz) / ll));
      return (x - a - u * dx) ** 2 + (z - b - u * dz) ** 2 > r * r;
    });
  let count = 0;
  for (let j = 0, v = c + dv * 0.5; v < d; v += dv, j++) {
    for (let i = 0, u = a + du * (j % 2 ? 0.72 : 0.3); u < b; u += du, i++) {
      if (count + cost > cap) return count;
      const x = u * ux - v * uz,
        z = u * uz + v * ux;
      if (!safe(x, z)) continue;
      const phase = (i * 13 + j * 7) % 11,
        h = .20 + phase * .017;
      const P = (s, t, l) => {
        const X = ox + x + s * ux - t * uz,
          Z = oz + z + s * uz + t * ux;
        return [X, ground(X, Z) + l, Z];
      };
      // Fold leaves around one rooted stem. A broad ground triangle reads
      // as a hole at grazing angles. Keep the sunlit tips above the soil.
      const tris = [];
      for (let k = 0; k < cost; k++) {
        const a = phase + k * 2.39996, dx = Math.cos(a), dz = Math.sin(a);
        const l = .17 + .03 * (k % 4);
        const w = .075;
        const colors = [0x71a744, 0x8fba43, 0x638f38];
        tris.push([colors[(phase + k) % 3],
          P(-dz*w, dx*w, .012), P(dz*w, -dx*w, .014),
          P(l*dx, l*dz, h*(1-.06*(k%5)))]);
      }
      if (
        !tris.every(([, ...points]) => points.every(([X, Y, Z]) => Number.isFinite(Y) && inside(X, Z)))
      )
        continue;
      for (const tri of tris) face(...tri);
      count += cost;
    }
  }
  return count;
}
