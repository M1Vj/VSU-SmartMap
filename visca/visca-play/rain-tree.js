// A folded canopy and divided trunk for mature trees. The silhouette
// follows a rain tree, not a species classification of any raster cell.
export function rainTree(kit, H = 10, R = 8, seed = 0) {
  if (![H, R, seed].every(Number.isFinite) || H <= 0 || R <= 0) return;
  R *= 0.82;
  const tau = 2 * Math.PI,
    F = (c, a, b, d) => kit.face(c, a, b, d);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a) => {
    const n = Math.hypot(...a);
    return a.map((v) => v / n);
  };
  const wood = [0x594338, 0x6b5141, 0x47372f];
  const tube = (p, r, n) => {
    const rings = p.map((o, i) => {
      const a = p[Math.max(0, i - 1)],
        b = p[Math.min(p.length - 1, i + 1)],
        d = unit(b.map((v, j) => v - a[j]));
      const u = unit(cross(d, Math.abs(d[1]) > 0.88 ? [1, 0, 0] : [0, 1, 0])),
        v = cross(d, u);
      return Array.from({ length: n }, (_, j) => {
        const t = (tau * j) / n;
        return o.map((x, k) =>
          i === 0 && o[1] === 0 && k === 1 ? 0 : x + r[i] * (u[k] * Math.cos(t) + v[k] * Math.sin(t)),
        );
      });
    });
    for (let k = 1; k < p.length; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n,
          A = rings[k - 1],
          B = rings[k],
          c = wood[i % 3];
        F(c, A[i], A[j], B[j]);
        F(c, A[i], B[j], B[i]);
      }
  };
  const P = (a, r, y) => [R * r * Math.cos(a), H * y, R * r * Math.sin(a)];
  const green = [0x365b29, 0x476e31, 0x567c37, 0x628641];
  const pad = (c, w, h, k) => {
    const lo = [],
      hi = [],
      T = [c[0] - 0.09 * w, c[1] + h, c[2]],
      B = [c[0], c[1] - 0.66 * h, c[2]];
    for (let j = 0; j < 6; j++) {
      const a = (tau * j) / 6 + k,
        wj = w * (0.86 + 0.14 * Math.sin(k + 2.9 * j));
      const x = Math.cos(a) * wj,
        z = Math.sin(a) * wj * 0.78;
      hi.push([c[0] + x, c[1] + h * 0.18 * Math.sin(j * 2 + k), c[2] + z]);
      lo.push([c[0] + x * 0.68, c[1] - 0.44 * h, c[2] + z * 0.68]);
    }
    for (let j = 0; j < 6; j++) {
      const q = (j + 1) % 6;
      F(green[2 + (j % 2)], T, hi[j], hi[q]);
      F(green[1], hi[j], lo[j], hi[q]);
      F(green[0], lo[j], lo[q], hi[q]);
      F(0x294824, B, lo[q], lo[j]);
    }
  };
  const a0 = (seed * 2.39996323) % tau;
  tube(
    [
      [0, 0, 0],
      [R * 0.023, H * 0.37, 0],
      [R * 0.08, H * 0.72, R * 0.03],
    ],
    [R * 0.085, R * 0.052, R * 0.019],
    7,
  );
  for (let k = 0; k < 4; k++) {
    const a = a0 + (k * tau) / 4,
      A = P(a - 0.22, 0.065, 0.001),
      B = P(a + 0.22, 0.064, 0.001),
      C = P(a, 0.2, 0.001),
      T = P(a, 0.06, 0.095);
    F(wood[k % 3], A, T, C);
    F(wood[(k + 1) % 3], T, B, C);
  }
  for (let i = 0; i < 5; i++) {
    const a = a0 + (i * tau) / 5 + 0.18 * Math.sin(i * 4 + seed),
      y = 0.67 + 0.052 * Math.sin(i * 2 + seed);
    const J = P(a, 0.34, y - 0.12),
      M = P(a, 0.67, y),
      A = [R * 0.017, H * (0.34 + 0.014 * i), 0];
    tube([A, J, M], [R * 0.046, R * 0.027, R * 0.009], 5);
    pad(mix(J, M, 0.55), R * 0.31, H * 0.13, i);
    for (const s of [-1, 1]) {
      const E = P(a + 0.43 * s, 0.84 + 0.057 * Math.sin(i + s), y - 0.026 * s);
      tube([J, E], [R * 0.023, R * 0.007], 4);
      pad(E, R * 0.3, H * 0.105, i + s);
      for (let j = 0; j < 4; j++)
        for (const l of [-1, 1]) {
          const L = P(a + 0.43 * s, 0.91 + j * 0.036, y - 0.05 + j * 0.005);
          const V = P(a + 0.43 * s + 0.05 * l, 0.98 + j * 0.034, y - 0.072);
          const Q = P(a + 0.43 * s, 1.013 + j * 0.034, y - 0.081);
          F(green[(i + j) % 4], L, V, Q);
        }
    }
  }
  pad(P(a0, 0.12, 0.85), R * 0.37, H * 0.15, 1);
  pad(P(a0 + 2, 0.33, 0.75), R * 0.29, H * 0.12, 2);
}
