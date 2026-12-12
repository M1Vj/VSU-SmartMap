// Scale and plant locations are visual estimates. See LANDMARKS.md.
export function libraryGarden(kit, lip = 11.1) {
  if (!Number.isFinite(lip) || lip < 8 || lip > 16) return 0;
  const q = (...a) => kit.face(...a),
    b = (...a) => kit.beam(...a),
    half = lip / 2;
  let count = 0;
  const f = (c, a, d, e) => {
    q(c, a, d, e);
    count++;
  };
  function palm(x, z, h, bend, phase, r) {
    const p = (t) => [x + bend * t * t, h * t, z + 0.38 * t * t];
    for (let j = 0; j < 6; j++)
      b(j % 2 ? 0x867054 : 0x8e7859, p(j / 6), p((j + 1) / 6), 0.19 - j * 0.014);
    const [X, Y, Z] = p(1);
    for (let i = 0; i < 7; i++) {
      const a = phase + i * 2.399963,
        cx = Math.cos(a),
        cz = Math.sin(a);
      const R = r * (0.82 + 0.17 * Math.sin(2.6 * i + phase));
      const rise = 0.76 + 0.22 * Math.sin(i * 2.1),
        drop = 0.64 + 0.23 * Math.cos(i);
      const v = (t, s = 0, d = 0) => [
        X + cx * R * t - cz * s,
        Y + rise * Math.sin(Math.PI * t) - drop * t * t + d,
        Z + cz * R * t + cx * s,
      ];
      const w = (t) => 0.2 * Math.sin(Math.PI * t) ** 0.72;
      for (let j = 0; j < 4; j++) {
        const t = j / 4,
          k = (j + 1) / 4;
        for (const s of [-1, 1]) {
          const c = s > 0 ? 0x638b47 : 0x426e38,
            A = v(t),
            B = v(k),
            C = v(k, s * w(k), -0.07 * Math.sin(Math.PI * k)),
            D = v(t, s * w(t), -0.07 * Math.sin(Math.PI * t));
          if (j !== 3) f(c, A, B, C);
          if (j !== 0) f(c, A, C, D);
        }
      }
      for (const t of [0.38, 0.54, 0.69, 0.82])
        for (const s of [-1, 1]) {
          const w1 = 0.34 * Math.sin(Math.PI * t);
          f(
            i % 3 === 0 ? 0x77934b : 0x527c3f,
            v(t, s * w(t) * 0.61),
            v(t + 0.065, s * w(t) * 0.74),
            v(t + 0.15, s * (w(t) + w1), -0.16),
          );
        }
    }
  }
  palm(-half - 1.25, 2.2, 4.9, 0.37, 0.35, 1.9);
  palm(-half - 2.94, 4.4, 5.8, -0.48, 1.6, 2.08);
  palm(half + 1.65, 4.8, 5.2, -0.51, 2.4, 2.1);
  palm(half + 4.05, 2.85, 4.5, 0.39, 3.4, 1.82);
  for (const [x, z, r, h] of [
    [-half - 0.48, 0.86, 0.65, 0.55],
    [-half - 1.39, 1.05, 0.7, 0.7],
    [-half - 2.3, 1.44, 0.62, 0.66],
    [half + 0.36, 1.75, 0.58, 0.65],
    [half + 1.48, 1.45, 0.48, 0.47],
  ]) {
    for (let i = 0; i < 8; i++) {
      const p = (j, y, k) => [
        x + Math.cos((j * Math.PI) / 4) * r * k,
        y,
        z + Math.sin((j * Math.PI) / 4) * r * 0.72 * k,
      ];
      const a = p(i, h * 0.42, 1),
        d = p(i + 1, h * 0.42, 1),
        e = p(i, h * 0.07, 0.73),
        g = p(i + 1, h * 0.07, 0.73);
      f(i % 2 ? 0x6e8840 : 0x7d9448, [x - 0.12, h, z + 0.08], a, d);
      f(0x456c36, a, e, g);
      f(0x4e7737, a, g, d);
    }
  }
  return count;
}

export function viscaRice(kit, ring, ground, blocked = () => false) {
  if (ring.length < 3) return 0;
  const ax = 40.4,
    az = -27.2,
    len = Math.hypot(ax, az),
    a = ax / len,
    b = az / len;
  const [ox, oz] = ring[0];
  const uv = ring.map(([x, z]) => [(x - ox) * a + (z - oz) * b, (z - oz) * a - (x - ox) * b]);
  const P = (u, v) => [ox + u * a - v * b, oz + u * b + v * a];
  const us = uv.map((p) => p[0]),
    vs = uv.map((p) => p[1]);
  const u0 = Math.min(...us),
    u1 = Math.max(...us),
    v0 = Math.min(...vs),
    v1 = Math.max(...vs);
  const scale = Math.max(1, Math.sqrt(((u1 - u0) * (v1 - v0)) / 225));
  const dx = 1.05 * scale,
    dz = 0.62 * scale;
  const ink = [0x657737, 0x778842, 0x879745, 0x53652e];
  function clear(u, v) {
    let inside = false;
    for (let i = 0, j = uv.length - 1; i < uv.length; j = i++) {
      const [x, y] = uv[j],
        [X, Y] = uv[i],
        d = X - x,
        e = Y - y,
        l = d * d + e * e;
      if (y > v !== Y > v && u < ((X - x) * (v - y)) / (Y - y) + x) inside = !inside;
      const t = l ? Math.max(0, Math.min(1, ((u - x) * d + (v - y) * e) / l)) : 0;
      if (Math.hypot(u - x - t * d, v - y - t * e) < 0.66) return false;
    }
    return inside;
  }
  let n = 0;
  for (let j = 0; j < 320 && v0 + (j + 0.5) * dz < v1; j++)
    for (let i = 0; i < 320 && u0 + (i + 0.5) * dx < u1; i++) {
      const h = Math.imul(i + 1, 73856093) ^ Math.imul(j + 1, 19349663);
      const u = u0 + (i + 0.5) * dx + (((h >>> 12) & 7) - 3.5) * 0.016,
        v = v0 + (j + 0.5) * dz;
      if (!clear(u, v)) continue;
      const [x, z] = P(u, v);
      if (blocked(x, z, 0.21)) continue;
      const y = ground(x, z) + 0.02,
        ht = 0.23 + (h & 15) * 0.01;
      if (!Number.isFinite(y)) continue;
      const pt = (du, dv, dy) => {
        const [x, z] = P(u + du, v + dv);
        return [x, y + dy, z];
      };
      kit.face(ink[(h >>> 6) & 3], pt(-0.061, 0, 0), pt(0.061, 0, 0), pt(0.11, 0.17, ht));
      kit.face(ink[(h >>> 11) & 3], pt(0, -0.06, 0), pt(0, 0.06, 0), pt(-0.16, -0.1, ht * 0.83));
      n += 2;
      if (n >= 640) return n;
    }
  return n;
}
