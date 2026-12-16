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
  if (
    !kit ||
    typeof kit.face !== 'function' ||
    !Array.isArray(ring) ||
    ring.length < 3 ||
    typeof ground !== 'function'
  ) {
    return 0;
  }

  const pts = [];
  for (const p of ring) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return 0;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-5) pts.push([p[0], p[1]]);
  }
  if (
    pts.length >= 2 &&
    Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-5
  ) {
    pts.pop();
  }
  if (pts.length < 3) return 0;

  let twiceArea = 0,
    perim = 0,
    bestLen2 = 0,
    ax = 1,
    az = 0,
    sumX = 0,
    sumZ = 0,
    minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  const nPts = pts.length;
  const edgeLens = [];
  for (let i = 0; i < nPts; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[(i + 1) % nPts];
    sumX += x0;
    sumZ += z0;
    if (x0 < minX) minX = x0;
    if (x0 > maxX) maxX = x0;
    if (z0 < minZ) minZ = z0;
    if (z0 > maxZ) maxZ = z0;
    twiceArea += x0 * z1 - x1 * z0;
    const dx = x1 - x0,
      dz = z1 - z0,
      l2 = dx * dx + dz * dz,
      l = Math.sqrt(l2);
    edgeLens.push(l);
    perim += l;
    if (l2 > bestLen2) {
      bestLen2 = l2;
      const s = dx > 0 || (dx === 0 && dz > 0) ? 1 : -1;
      ax = (s * dx) / l;
      az = (s * dz) / l;
    }
  }
  const area = Math.abs(twiceArea) / 2;
  if (!Number.isFinite(area) || area < 1 || perim < 3) return 0;
  const sign = twiceArea > 0 ? 1 : -1;

  // Centroid-anchored local UV frame aligned with the parcel's longest edge (winding-invariant).
  const ox = sumX / nPts,
    oz = sumZ / nPts;
  const toUV = (x, z) => [(x - ox) * ax + (z - oz) * az, (z - oz) * ax - (x - ox) * az];
  const fromUV = (u, v) => [ox + u * ax - v * az, oz + u * az + v * ax];
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity;
  for (const [x, z] of pts) {
    const [u, v] = toUV(x, z);
    if (u < u0) u0 = u;
    if (u > u1) u1 = u;
    if (v < v0) v0 = v;
    if (v > v1) v1 = v;
  }
  const minSpan = Math.min(u1 - u0, v1 - v0);
  if (minSpan < 0.8) return 0;

  let gMin = Infinity,
    gMax = -Infinity;
  for (const [x, z] of pts) {
    const g = ground(x, z);
    if (Number.isFinite(g)) {
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
    }
  }
  const gSpan = gMax > gMin + 0.05 ? gMax - gMin : 0;

  const hash32 = (a, b, c = 0) => {
    let h =
      (Math.imul(a | 0, 374761393) +
        Math.imul(b | 0, 668265263) +
        Math.imul(c | 0, 2147483647)) |
      0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  };
  const pointInRing = (x, z) => {
    if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
    let inside = false;
    for (let i = 0, j = nPts - 1; i < nPts; j = i++) {
      const [xi, zi] = pts[i],
        [xj, zj] = pts[j];
      if (zi > z !== zj > z && x < xi + ((xj - xi) * (z - zi)) / (zj - zi)) inside = !inside;
    }
    return inside;
  };
  const edgeDistSq = (x, z) => {
    let minD2 = Infinity;
    for (let i = 0, j = nPts - 1; i < nPts; j = i++) {
      const [px, pz] = pts[j],
        [qx, qz] = pts[i];
      const dx = qx - px,
        dz = qz - pz,
        l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - px) * dx + (z - pz) * dz) / l2)) : 0;
      const d2 = (x - px - t * dx) ** 2 + (z - pz - t * dz) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    return minD2;
  };
  const validXZ = (x, z, r = 0.04) =>
    Number.isFinite(x) && Number.isFinite(z) && pointInRing(x, z) && !blocked(x, z, r);

  const triNormalYAndMagSq = (a, b, c) => {
    const e1x = b[0] - a[0],
      e1y = b[1] - a[1],
      e1z = b[2] - a[2];
    const e2x = c[0] - a[0],
      e2y = c[1] - a[1],
      e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    return [ny, nx * nx + ny * ny + nz * nz];
  };

  // Up to 8,000 triangles for the 576 m^2 surveyed parcel, scaling proportionately on smaller plots.
  const maxTris = Math.min(8000, Math.max(24, Math.floor(area * 13.85)));
  let count = 0;

  const emitTriUp = (c, a, b, d) => {
    if (count + 1 > maxTris) return false;
    const [ny, m] = triNormalYAndMagSq(a, b, d);
    if (m < 1e-6 || ny === 0) return false;
    if (ny > 0) kit.face(c, a, b, d);
    else kit.face(c, a, d, b);
    count += 1;
    return true;
  };

  const emitPairUp = (c1, a1, b1, d1, c2, a2, b2, d2) => {
    if (count + 2 > maxTris) return false;
    const [ny1, m1] = triNormalYAndMagSq(a1, b1, d1);
    const [ny2, m2] = triNormalYAndMagSq(a2, b2, d2);
    if (m1 < 1e-6 || m2 < 1e-6 || ny1 === 0 || ny2 === 0) return false;
    if (ny1 > 0) kit.face(c1, a1, b1, d1);
    else kit.face(c1, a1, d1, b1);
    if (ny2 > 0) kit.face(c2, a2, b2, d2);
    else kit.face(c2, a2, d2, b2);
    count += 2;
    return true;
  };

  // Layered paddy palettes: deep moist basal greens, vibrant mid-row shoots,
  // sunlit arching leaf tips, and warm golden ripening seed-head panicles.
  const baseShades = [0x24491b, 0x2d5620, 0x376425, 0x42722a, 0x4f802f, 0x5d8d35];
  const baseClumpShades = [0x254c1c, 0x2e5921, 0x386726, 0x43742b, 0x4f8130];
  const midClumpShades = [0x3a6c27, 0x497d2c, 0x598e32, 0x6c9d38, 0x7fab3e, 0x92b743];
  const leafTipShades = [
    0x49832c, 0x589131, 0x699f37, 0x7cad3d, 0x91b743, 0xa7c047, 0xbbc44c, 0xcbc650, 0xd8c854,
  ];
  const panicleStemShades = [0x598a31, 0x6c9a37, 0x81aa3d, 0x96b643];
  const panicleGoldShades = [0xc4bf47, 0xd1c54c, 0xdcc950, 0xe5d158, 0xd5bc47];

  const ripenessAt = (x, z, g, h) => {
    const [u, v] = toUV(x, z);
    const patch =
      0.48 +
      0.26 * Math.sin(u * 0.2 + v * 0.24 + 1.25) +
      0.21 * Math.cos(u * 0.14 - v * 0.31 - 0.6) +
      0.13 * Math.sin(u * 0.37 + v * 0.17 + 2.1);
    const gradeTerm = gSpan > 0 ? ((g - gMin) / gSpan - 0.5) * 0.14 : 0;
    const jitter = (((h >>> 8) & 31) / 31 - 0.5) * 0.16;
    return Math.max(0, Math.min(1, patch + gradeTerm + jitter));
  };

  const heightWaveAt = (x, z, h) => {
    const [u, v] = toUV(x, z);
    const wave =
      1.0 +
      0.1 * Math.sin(u * 0.27 - v * 0.21 + 0.5) +
      0.07 * Math.cos(u * 0.16 + v * 0.36 - 1.1) +
      ((((h >>> 13) & 15) / 15) - 0.5) * 0.12;
    return Math.max(0.8, Math.min(1.18, wave));
  };

  // Narrow 2-triangle arching rice blade or slender nodding golden panicle.
  const emitArchBlade = (
    cx,
    cz,
    ang,
    len,
    crestH,
    droop,
    width,
    bend,
    tMid,
    cLower,
    cUpper,
    h,
  ) => {
    if (count + 2 > maxTris) return false;
    const fx = Math.cos(ang),
      fz = Math.sin(ang);
    const rx = -fz,
      rz = fx;
    const rootOff = 0.012 + ((h & 7) / 7) * 0.026;
    const bx = cx + fx * rootOff,
      bz = cz + fz * rootOff;
    const hw = width * 0.5;
    const midLen = len * tMid;
    const midBend = bend * 0.36;
    const tipH = Math.max(0.14, crestH - droop);
    const twist = ((((h >>> 3) & 7) - 3.5) / 3.5) * 0.016;

    const p0x = bx,
      p0z = bz;
    const p1x = bx + fx * midLen + rx * (hw + midBend);
    const p1z = bz + fz * midLen + rz * (hw + midBend);
    const p2x = bx + fx * midLen + rx * (-hw + midBend);
    const p2z = bz + fz * midLen + rz * (-hw + midBend);
    const p3x = bx + fx * len + rx * bend;
    const p3z = bz + fz * len + rz * bend;

    if (
      !validXZ(p0x, p0z) ||
      !validXZ(p1x, p1z) ||
      !validXZ(p2x, p2z) ||
      !validXZ(p3x, p3z) ||
      !validXZ((p0x + p1x) * 0.5, (p0z + p1z) * 0.5) ||
      !validXZ((p0x + p2x) * 0.5, (p0z + p2z) * 0.5) ||
      !validXZ((p1x + p2x) * 0.5, (p1z + p2z) * 0.5) ||
      !validXZ((p1x + p3x) * 0.5, (p1z + p3z) * 0.5) ||
      !validXZ((p2x + p3x) * 0.5, (p2z + p3z) * 0.5)
    ) {
      return false;
    }
    const g0 = ground(p0x, p0z),
      g1 = ground(p1x, p1z),
      g2 = ground(p2x, p2z),
      g3 = ground(p3x, p3z);
    if (
      !Number.isFinite(g0) ||
      !Number.isFinite(g1) ||
      !Number.isFinite(g2) ||
      !Number.isFinite(g3)
    ) {
      return false;
    }

    const rootLift = 0.022 + (((h >>> 6) & 7) / 7) * 0.01;
    const P0 = [p0x, g0 + rootLift, p0z];
    const P1 = [p1x, g1 + crestH + twist, p1z];
    const P2 = [p2x, g2 + crestH - twist, p2z];
    const P3 = [p3x, g3 + tipH, p3z];
    return emitPairUp(cLower, P0, P1, P2, cUpper, P1, P3, P2);
  };

  // Slim 1-triangle row-weaving culm shoot adding lush lower & mid clump density.
  const emitClumpBlade = (cx, cz, ang, len, height, width, bend, color, h) => {
    if (count + 1 > maxTris) return false;
    const fx = Math.cos(ang),
      fz = Math.sin(ang);
    const rx = -fz,
      rz = fx;
    const rootOff = 0.008 + ((h & 7) / 7) * 0.024;
    const bx = cx + fx * rootOff,
      bz = cz + fz * rootOff;
    const hw = width * 0.5;

    const p0x = bx + rx * hw,
      p0z = bz + rz * hw;
    const p1x = bx - rx * hw,
      p1z = bz - rz * hw;
    const p2x = bx + fx * len + rx * bend,
      p2z = bz + fz * len + rz * bend;

    if (
      !validXZ(p0x, p0z) ||
      !validXZ(p1x, p1z) ||
      !validXZ(p2x, p2z) ||
      !validXZ((p0x + p2x) * 0.5, (p0z + p2z) * 0.5) ||
      !validXZ((p1x + p2x) * 0.5, (p1z + p2z) * 0.5)
    ) {
      return false;
    }
    const g0 = ground(p0x, p0z),
      g1 = ground(p1x, p1z),
      g2 = ground(p2x, p2z);
    if (!Number.isFinite(g0) || !Number.isFinite(g1) || !Number.isFinite(g2)) return false;

    const baseLift = 0.022 + (((h >>> 4) & 7) / 7) * 0.012;
    const P0 = [p0x, g0 + baseLift, p0z];
    const P1 = [p1x, g1 + baseLift + 0.004, p1z];
    const P2 = [p2x, g2 + height, p2z];
    return emitTriUp(color, P0, P2, P1);
  };

  const sizeScale = Math.min(1, Math.max(0.65, minSpan / 4.0));
  const baseAng = Math.atan2(az, ax);

  // Emit one 6-triangle multi-stem rice tiller clump:
  // - 2 slim row-weaving clump shoots (lower shaded basal + mid sunlit green, 2 tris)
  // - 1 narrow 2-triangle arching leaf blade draping across the furrow (2 tris)
  // - 1 upper crown element: subtle nodding golden panicle on ripening hills or
  //   a 2nd tall arching green leaf blade on vegetative hills (2 tris).
  const emitTiller = (cx, cz, h, rowDir, fallbackAng) => {
    if (count + 6 > maxTris) return;
    const gc = ground(cx, cz);
    if (!Number.isFinite(gc)) return;
    const ripe = ripenessAt(cx, cz, gc, h);
    const headed = ripe >= 0.42;

    const hScale = heightWaveAt(cx, cz, h) * Math.min(1.04, 0.78 + 0.22 * sizeScale);
    const [u, v] = toUV(cx, cz);
    const breeze = 0.18 * Math.sin(u * 0.23 + v * 0.19);
    const rot = rowDir + breeze + ((((h >>> 5) & 15) / 15) - 0.5) * 0.52;
    const flip = h & 1 ? 1 : -1;

    // 1 & 2: Two slim row-weaving clump shoots fanning along opposite sides of the row.
    const clumpSpecs = [
      [rot + 0.06, 0.51, 0.38, 0.09, baseClumpShades, -0.1],
      [rot + Math.PI - 0.08, 0.47, 0.59, 0.085, midClumpShades, 0.06],
    ];
    for (let m = 0; m < 2; m++) {
      const [ang0, baseL, baseH, baseW, pal, rShift] = clumpSpecs[m];
      const hi = hash32(h, m + 11, 173);
      const iAng = ang0 + ((((hi & 15) / 15) - 0.5) * 0.44);
      const iL = Math.min(0.6, (baseL + (((hi >>> 4) & 15) / 15 - 0.5) * 0.14) * sizeScale);
      const iH = Math.min(0.84, (baseH + (((hi >>> 8) & 15) / 15 - 0.5) * 0.14) * hScale);
      const iW = (baseW + (((hi >>> 12) & 7) / 7 - 0.5) * 0.016) * sizeScale;
      const iBend = ((((hi >>> 15) & 7) - 3.5) / 3.5) * 0.048 * sizeScale;
      const cIdx = Math.min(
        pal.length - 1,
        Math.floor(Math.max(0, Math.min(1, ripe + rShift)) * (pal.length - 0.01)),
      );
      if (!emitClumpBlade(cx, cz, iAng, iL, iH, iW, iBend, pal[cIdx], hi)) {
        const fbAng = fallbackAng !== undefined ? fallbackAng + (m ? 0.48 : -0.48) : iAng + Math.PI;
        emitClumpBlade(cx, cz, fbAng, iL * 0.68, iH * 0.92, iW * 0.92, iBend * 0.5, pal[cIdx], hi);
      }
    }

    // 3: Narrow 2-triangle arching leaf blade curving gracefully across the furrow.
    {
      const hb = hash32(h, 1, 53);
      const ang = rot + flip * Math.PI * 0.5 + ((((hb & 15) / 15) - 0.5) * 0.54);
      const L = Math.min(0.66, (0.57 + (((hb >>> 4) & 15) / 15 - 0.5) * 0.14) * sizeScale);
      const H = Math.min(0.9, (0.62 + (((hb >>> 8) & 15) / 15 - 0.5) * 0.16) * hScale);
      const droop = Math.max(0.18, H * (0.44 + (((hb >>> 12) & 7) / 7) * 0.16));
      const W = (0.086 + (((hb >>> 15) & 7) / 7 - 0.5) * 0.018) * sizeScale;
      const bend = ((((hb >>> 18) & 7) - 3.5) / 3.5) * 0.06 * sizeScale;
      const tMid = 0.48 + (((hb >>> 21) & 7) / 7) * 0.08;
      const bRipe = Math.max(0, Math.min(1, ripe + ((((hb >>> 24) & 7) - 3.5) / 3.5) * 0.12));
      const cLo = baseShades[Math.min(baseShades.length - 1, Math.floor(bRipe * (baseShades.length - 0.01)))];
      const cHi =
        leafTipShades[Math.min(leafTipShades.length - 1, Math.floor(bRipe * (leafTipShades.length - 0.01)))];
      if (!emitArchBlade(cx, cz, ang, L, H, droop, W, bend, tMid, cLo, cHi, hb)) {
        const fbAng = fallbackAng !== undefined ? fallbackAng + 0.35 : ang + Math.PI;
        emitArchBlade(
          cx,
          cz,
          fbAng,
          L * 0.68,
          H * 0.92,
          Math.max(0.16, droop * 0.85),
          W * 0.92,
          bend * 0.5,
          tMid,
          cLo,
          cHi,
          hb,
        );
      }
    }

    // 4: Crown arching element — subtle nodding golden seed head (ripening) or 2nd tall arching leaf (vegetative).
    if (headed) {
      const hp = hash32(h, 7, 131);
      const pAng = rot - flip * Math.PI * 0.5 + ((((hp & 15) / 15) - 0.5) * 0.62);
      const pL = Math.min(0.45, (0.36 + (((hp >>> 4) & 15) / 15 - 0.5) * 0.1) * sizeScale);
      const pH = Math.min(1.05, (0.89 + (((hp >>> 8) & 15) / 15 - 0.5) * 0.16) * hScale);
      const pDroop = Math.max(0.16, pH * (0.24 + (((hp >>> 12) & 7) / 7) * 0.11));
      const pW = (0.048 + (((hp >>> 15) & 7) / 7 - 0.5) * 0.014) * sizeScale;
      const pBend = ((((hp >>> 18) & 7) - 3.5) / 3.5) * 0.048 * sizeScale;
      const tMid = 0.35 + (((hp >>> 21) & 7) / 7) * 0.07;
      const pRipe = Math.max(0, Math.min(1, (ripe - 0.38) / 0.62));
      const cStem =
        panicleStemShades[
          Math.min(panicleStemShades.length - 1, Math.floor(pRipe * (panicleStemShades.length - 0.01)))
        ];
      const cHead =
        panicleGoldShades[
          Math.min(panicleGoldShades.length - 1, Math.floor(pRipe * (panicleGoldShades.length - 0.01)))
        ];
      if (!emitArchBlade(cx, cz, pAng, pL, pH, pDroop, pW, pBend, tMid, cStem, cHead, hp)) {
        const fbAng = fallbackAng !== undefined ? fallbackAng - 0.25 : pAng + Math.PI;
        emitArchBlade(
          cx,
          cz,
          fbAng,
          pL * 0.72,
          pH * 0.94,
          Math.max(0.15, pDroop * 0.85),
          pW * 0.95,
          pBend * 0.5,
          tMid,
          cStem,
          cHead,
          hp,
        );
      }
    } else {
      const hb = hash32(h, 2, 79);
      const ang = rot - flip * Math.PI * 0.5 + ((((hb & 15) / 15) - 0.5) * 0.54);
      const L = Math.min(0.64, (0.54 + (((hb >>> 4) & 15) / 15 - 0.5) * 0.14) * sizeScale);
      const H = Math.min(0.95, (0.76 + (((hb >>> 8) & 15) / 15 - 0.5) * 0.16) * hScale);
      const droop = Math.max(0.2, H * (0.4 + (((hb >>> 12) & 7) / 7) * 0.16));
      const W = (0.08 + (((hb >>> 15) & 7) / 7 - 0.5) * 0.016) * sizeScale;
      const bend = ((((hb >>> 18) & 7) - 3.5) / 3.5) * 0.058 * sizeScale;
      const tMid = 0.48 + (((hb >>> 21) & 7) / 7) * 0.08;
      const bRipe = Math.max(0, Math.min(1, ripe + 0.06 + ((((hb >>> 24) & 7) - 3.5) / 3.5) * 0.1));
      const cLo = baseShades[Math.min(baseShades.length - 1, Math.floor(bRipe * (baseShades.length - 0.01)))];
      const cHi =
        leafTipShades[Math.min(leafTipShades.length - 1, Math.floor(bRipe * (leafTipShades.length - 0.01)))];
      if (!emitArchBlade(cx, cz, ang, L, H, droop, W, bend, tMid, cLo, cHi, hb)) {
        const fbAng = fallbackAng !== undefined ? fallbackAng - 0.35 : ang + Math.PI;
        emitArchBlade(
          cx,
          cz,
          fbAng,
          L * 0.68,
          H * 0.92,
          Math.max(0.16, droop * 0.85),
          W * 0.92,
          bend * 0.5,
          tMid,
          cLo,
          cHi,
          hb,
        );
      }
    }
  };

  // Compute dense row spacing scaled to the parcel triangle budget (6 tris/tiller).
  const estTillers = Math.max(4, Math.floor(maxTris / 6));
  const cellArea = area / estTillers;
  const dv = Math.max(0.54, Math.sqrt(cellArea * 1.15));
  const du = Math.max(0.46, cellArea / dv);

  // Contour-following perimeter row of tillers hugging every mapped parcel edge cleanly inside ring.
  const inset = Math.min(0.26, Math.max(0.14, minSpan * 0.09));
  const normals = [];
  for (let i = 0; i < nPts; i++) {
    const [x0, z0] = pts[i],
      [x1, z1] = pts[(i + 1) % nPts];
    const l = edgeLens[i];
    normals.push([(-sign * (z1 - z0)) / l, (sign * (x1 - x0)) / l]);
  }
  const miterPoint = (i, d) => {
    const nPrev = normals[(i + nPts - 1) % nPts],
      nCurr = normals[i];
    const bx = nPrev[0] + nCurr[0],
      bz = nPrev[1] + nCurr[1];
    const denom = 1 + nPrev[0] * nCurr[0] + nPrev[1] * nCurr[1];
    const maxMiter = Math.min(
      d * 1.85,
      0.32 * Math.min(edgeLens[(i + nPts - 1) % nPts], edgeLens[i]),
    );
    let oxm, ozm;
    if (denom > 0.35) {
      const s = d / denom;
      const len = Math.hypot(bx * s, bz * s);
      const k = len > maxMiter ? maxMiter / len : 1;
      oxm = bx * s * k;
      ozm = bz * s * k;
    } else {
      const bl = Math.hypot(bx, bz) || 1;
      oxm = (bx / bl) * Math.min(d, maxMiter);
      ozm = (bz / bl) * Math.min(d, maxMiter);
    }
    for (const frac of [1, 0.6, 0.3]) {
      const cx = pts[i][0] + oxm * frac,
        cz = pts[i][1] + ozm * frac;
      if (pointInRing(cx, cz)) return [cx, cz];
    }
    return [pts[i][0] + nCurr[0] * d * 0.5, pts[i][1] + nCurr[1] * d * 0.5];
  };
  const edgeCorner = pts.map((_, i) => miterPoint(i, inset));

  const maxPerimTillers = Math.min(
    Math.floor(estTillers * 0.24),
    Math.max(nPts, Math.round(perim / Math.max(0.58, du * 1.05))),
  );
  const perimStep = perim / Math.max(1, maxPerimTillers);

  for (let i = 0; i < nPts; i++) {
    const j = (i + 1) % nPts;
    const a = edgeCorner[i],
      b = edgeCorner[j];
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.35) continue;
    const tangAng = Math.atan2(dz, dx);
    const [nx, nz] = normals[i];
    const inAng = Math.atan2(nz, nx);
    const nHills = Math.max(1, Math.round(segLen / perimStep));
    for (let k = 0; k < nHills; k++) {
      if (count + 6 > maxTris) break;
      const h = hash32(i + 101, k + 1, 29);
      const f = (k + 0.5 + (((h & 15) / 15) - 0.5) * 0.2) / nHills;
      const offIn = ((((h >>> 4) & 7) / 7) - 0.3) * 0.08;
      const cx = a[0] + dx * f + nx * offIn;
      const cz = a[1] + dz * f + nz * offIn;
      if (!validXZ(cx, cz, 0.08)) continue;
      emitTiller(cx, cz, h, tangAng, inAng);
    }
  }

  // Dense parallel interior paddy rows aligned with the parcel's main axis.
  const remTris = maxTris - count;
  const maxIntTillers = Math.floor(remTris / 6);
  if (maxIntTillers <= 0) return count;

  const interiorClear = inset * 1.85;
  const interiorArea = Math.max(1, area - perim * inset * 1.65);
  const intCellArea = interiorArea / Math.max(1, maxIntTillers * 1.03);
  const rowDv = Math.max(0.54, Math.sqrt(intCellArea * 1.15));
  const rowDu = Math.max(0.44, intCellArea / rowDv);

  const candidates = [];
  for (let j = 0, v = v0 + rowDv * 0.42; v < v1; v += rowDv, j++) {
    const stagger = j % 2 ? 0.48 : 0.08;
    for (let i = 0, u = u0 + rowDu * stagger; u < u1; u += rowDu, i++) {
      const h = hash32(i + 17, j + 31, 97);
      const ju = (((h & 15) / 15) - 0.5) * 0.22 * rowDu;
      const jv = ((((h >>> 4) & 15) / 15) - 0.5) * 0.14 * rowDv;
      const [cx, cz] = fromUV(u + ju, v + jv);
      if (!validXZ(cx, cz, 0.08)) continue;
      if (edgeDistSq(cx, cz) < interiorClear * interiorClear) continue;
      candidates.push([cx, cz, h]);
    }
  }

  const keep =
    candidates.length <= maxIntTillers
      ? candidates
      : Array.from(
          { length: maxIntTillers },
          (_, k) => candidates[Math.floor((k * candidates.length) / maxIntTillers)],
        );

  for (let idx = 0; idx < keep.length; idx++) {
    const [cx, cz, h] = keep[idx];
    if (count + 6 > maxTris) break;
    emitTiller(cx, cz, h, baseAng, undefined);
  }

  return count;
}
