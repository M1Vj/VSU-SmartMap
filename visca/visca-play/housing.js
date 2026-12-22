// Photographic cues applied only to OSM residential types.
export function housingFront(kit, width, levels, apartment) {
  if (!Number.isFinite(width) || width < 2.6 || !Number.isInteger(levels) || levels < 1 || levels > 5)
    return 0;
  const key = String(kit.housingSeed ?? Math.round(width * 1000));
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = (h ^ (h >>> 16)) >>> 0;
  const v = h & 3,
    side = h & 4 ? -1 : 1,
    H = 2.8;
  const [trim, door, eave] = [
    [0x3c6657, 0x625248, 0x527365],
    [0xe1dfcd, 0x516b61, 0x626d68],
    [0x786350, 0x715244, 0x7d584b],
    [0x6b7867, 0x4f5e51, 0x64766e],
  ][v];
  let faces = 0;
  const b = (c, x, y, z, w, t, d) => {
    kit.box(c, x, y, z, w, t, d);
    faces += 12;
  };
  const q = (c, x, y, w, t, z) => {
    kit.face(
      c,
      [x - w / 2, y - t / 2, z],
      [x + w / 2, y - t / 2, z],
      [x + w / 2, y + t / 2, z],
      [x - w / 2, y + t / 2, z],
    );
    faces += 2;
  };
  function win(x, y, w) {
    b(trim, x, y, 0.06, w + 0.08, 1.03, 0.06);
    const two = v === 1 || v === 3;
    q(two ? 0x45676c : 0x405954, x, y, w, 0.91, 0.094);
    if (two) q(trim, x, y, 0.039, 0.91, 0.098);
    else for (let k = -1; k <= 1; k++) q(0x92a59d, x, y + k * 0.23, w, 0.025, 0.098);
    b(trim, x, y - 0.525, 0.135, w + 0.12, 0.07, 0.16);
  }
  function entry(x, w) {
    b(trim, x, 1.11, 0.065, w + 0.12, 2.16, 0.07);
    q(door, x, 1.08, w, 2.05, 0.104);
    q(0x667d76, x, 1.88, w * 0.76, 0.39, 0.108);
    b(0xb0a389, x + w * 0.34, 1.01, 0.134, 0.044, 0.048, 0.039);
  }
  if (apartment) {
    const n = Math.min(4, Math.max(1, Math.floor(width / 3.7))),
      s = width / n;
    for (let j = 0; j < n; j++) {
      const x = (j + 0.5) * s - width / 2,
        o = side * (j % 2 ? -1 : 1);
      entry(x - o * s * 0.22, Math.min(0.94, s * 0.35));
      win(x + o * s * 0.22, 1.48, Math.min(1.38, s * 0.35));
      if (j) b(trim, x - s / 2, 1.42, 0.09, 0.067, 2.63, 0.115);
      for (let k = 1; k < levels; k++) win(x, H * k + 1.5, Math.min(1.76, s * 0.52));
    }
    b(eave, 0, 2.44, 0.24, width - 0.08, 0.105, 0.4);
  } else {
    const x = side * width * (v === 1 && width >= 5.4 ? 0.05 : 0.25);
    entry(x, Math.min(0.96, width * 0.34));
    win(-side * width * 0.245, 1.48, Math.min(1.65, width * 0.34));
    if (v === 1 && width >= 5.4) win(side * width * 0.345, 1.48, Math.min(1.42, width * 0.23));
    if (v !== 3) b(eave, x, 2.43, 0.24, Math.min(2.5, width * 0.47), 0.1, 0.4);
    for (let k = 1; k < levels; k++) {
      const p = width < 4.1 ? [0] : [-width * 0.24, width * 0.24];
      for (const a of p) win(a, k * H + 1.5, Math.min(1.49, width * 0.31));
    }
  }
  b(eave, 0, H * levels - 0.09, 0.225, width - 0.08, 0.108, 0.38);
  return faces;
}
