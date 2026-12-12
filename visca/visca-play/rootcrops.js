import * as THREE from 'three';

const peach = 0xf2ae8a, blush = 0xffd6b8, cream = 0xffefd2, buff = 0xe2c194;
const shadow = 0x263638, glass = 0x345059, stone = 0xa09483;

// In the normalized campus ring, b to a reads left to right from the street.
// Positive depth faces the viewer. Keep the shell and trim at or behind zero.
function elevation(block, a, b) {
  const width = a.distanceTo(b), u = a.clone().sub(b).normalize();
  function at(x, y, d = 0) {
    // Surveyed corners deviate slightly from right angles. Tuck the ends of
    // recessed returns inside the adjacent walls without moving their fronts.
    if (d < 0) x = THREE.MathUtils.clamp(x, -0.02 * d, width + 0.02 * d);
    return [b.x + x * u.x - d * u.y, y, b.y + x * u.y + d * u.x];
  }
  function rect(color, l, r, lo, hi, front = 0, back) {
    const p = at(l, lo, front), q = at(r, lo, front), s = at(r, hi, front), t = at(l, hi, front);
    block.face(color, p, q, s, t);
    if (back === undefined) return;
    const v = at(l, lo, back), w = at(r, lo, back), x = at(r, hi, back), z = at(l, hi, back);
    block.face(color, w, v, z, x);
    block.face(color, v, p, t, z);
    block.face(color, q, w, x, s);
    block.face(color, t, s, x, z);
    block.face(color, v, w, q, p);
  }
  return { width, at, rect };
}

// Five-column glyphs keep both signs in the existing vertex-color batch.
const glyphs = {
  P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17],
  C: [15, 16, 16, 16, 16, 16, 15], T: [31, 4, 4, 4, 4, 4, 4],
  h: [16, 16, 22, 25, 17, 17, 17], i: [4, 0, 12, 4, 4, 4, 14],
  l: [12, 4, 4, 4, 4, 4, 14], o: [0, 0, 14, 17, 17, 17, 14],
  t: [0, 8, 30, 8, 8, 9, 6], c: [0, 0, 15, 16, 16, 16, 15],
  r: [0, 0, 22, 25, 16, 16, 16], p: [0, 0, 30, 17, 17, 30, 16, 16],
  s: [0, 0, 15, 16, 14, 1, 30],
};

function sign(rect, text, center, base, unit, color, depth, back) {
  const start = center - (6 * text.length - 1) * unit / 2;
  [...text].forEach((char, i) => glyphs[char].forEach((row, j) => {
    const y = base + (6 - j) * unit;
    for (let k = 0; k < 5; k++) {
      if (!(row & (16 >> k))) continue;
      const left = k;
      while (k < 4 && (row & (8 >> k))) k++;
      rect(color, start + (6 * i + left) * unit, start + (6 * i + k + 1) * unit,
        y, y + unit, depth, back);
    }
  }));
}

function wing({ width: w, rect }, base, roof, bottom) {
  const bays = Math.round(w / 4.5), pitch = w / bays;
  rect(shadow, 0, w, bottom, roof, -0.65);
  rect(stone, 0, w, bottom, base, 0, -0.65);
  for (let i = 0; i < 3; i++) {
    const y = base + i * 3.35;
    rect(blush, 0, w, y, y + 0.86, 0, -0.65);
    rect(cream, 0, w, y + 3.02, y + 3.35, 0, -0.65);
    for (let j = 0; j < bays; j++) {
      const x = j * pitch;
      rect(glass, x + 0.27, x + pitch - 0.27, y + 1, y + 2.77, -0.63);
      rect(shadow, x + pitch / 2 - 0.05, x + pitch / 2 + 0.05, y + 1, y + 2.77, -0.6);
    }
  }
  for (let i = 0; i <= bays; i++) {
    const x = pitch * i;
    rect(peach, Math.max(0, x - 0.19), Math.min(w, x + 0.19), base, roof, -0.06, -0.65);
  }
}

function foldedEnd(block, { width: w, at, rect }, base, roof, bottom, peakLeft) {
  const profile = [[0, 3.5], [0.34, 1.42], [0.87, 0.32], [1, 0.91]];
  if (!peakLeft) profile.reverse();
  rect(stone, 0, w, bottom, base, 0, -0.46);
  rect(peach, 0, w, base, base + 0.49, 0, -0.46);
  for (let i = 1; i < profile.length; i++) {
    const [a, h] = profile[i - 1], [b, k] = profile[i];
    const l = w * (peakLeft ? a : 1 - a), r = w * (peakLeft ? b : 1 - b);
    const y = roof + h, z = roof + k;
    // A solid folded cap wraps the ribbed concrete, including the roof side.
    block.face(peach, at(l, y - 0.65), at(r, z - 0.65), at(r, z), at(l, y));
    block.face(cream, at(l, y), at(r, z), at(r, z, -0.46), at(l, y, -0.46));
    block.face(peach, at(r, roof, -0.46), at(l, roof, -0.46), at(l, y, -0.46), at(r, z, -0.46));
    block.face(peach, at(l, y - 0.65, -0.32), at(r, z - 0.65, -0.32), at(r, z - 0.65), at(l, y - 0.65));
    const ribs = Math.round((r - l) / 0.39);
    for (let j = 0; j < ribs * 2; j++) {
      const edge = n => {
        const t = n / (2 * ribs), x = l + (r - l) * t, d = n % 2 ? -0.21 : -0.32;
        return [at(x, base + 0.49, d), at(x, y + (z - y) * t - 0.65, d)];
      };
      const [p, q] = edge(j), [s, t] = edge(j + 1);
      block.face(j % 2 ? buff : 0xd7b58b, p, s, t, q);
    }
  }
  for (const [i, j, x, step] of [[0, 1, 0, 0.56], [3, 2, w, -0.56]]) {
    const [a, h] = profile[i], [b, k] = profile[j];
    const y = roof + h, inner = y + (k - h) * 0.56 / (w * Math.abs(b - a));
    const post = [at(x, base + 0.49), at(x + step, base + 0.49), at(x + step, inner - 0.65), at(x, y - 0.65)];
    const outer = [at(x, base + 0.49, -0.46), at(x, base + 0.49), at(x, y), at(x, y, -0.46)];
    const reveal = [at(x + step, base + 0.49), at(x + step, base + 0.49, -0.32),
      at(x + step, inner - 0.65, -0.32), at(x + step, inner - 0.65)];
    for (const face of [post, outer, reveal]) block.face(peach, ...(step > 0 ? face : face.reverse()));
  }
}

function lobby(block, { width: w, rect, at }, base, bottom) {
  const m = w / 2, top = base + 4.15;
  rect(blush, 0, w, bottom, top, -2.1);
  rect(cream, 0, w, top - 0.34, top);
  block.face(cream, at(0, top - 0.34, -2.15), at(w, top - 0.34, -2.15),
    at(w, top - 0.34), at(0, top - 0.34));
  rect(blush, m - 4.6, m + 4.6, base + 2.9, top - 0.34, -0.65, -2.1);
  sign(rect, 'PhilRootcrops', m, base + 3.06, 0.093, 0xea601e, -0.625);
  rect(shadow, m - 2.5, m + 2.5, base, base + 2.9, -2.07);
  for (const side of [-1, 1]) {
    const x = m + side * 0.76;
    rect(glass, x - 0.72, x + 0.72, base + 0.1, base + 2.55, -2.04);
    const grip = m + side * 0.16;
    rect(cream, grip - 0.035, grip + 0.035, base + 0.92, base + 1.58, -2);
    const l = side < 0 ? 0 : m + 2.5, r = side < 0 ? m - 2.5 : w;
    rect(blush, l, r, bottom, top - 0.34, -0.94, -2.1);
    rect(cream, l + 0.45, r - 0.45, base + 0.85, base + 2.86, -0.88, -0.94);
    rect(0xb9c6c6, l + 0.55, r - 0.55, base + 0.99, base + 2.74, -0.85);
    for (let i = 1; i < 22; i++) {
      const bar = l + 0.55 + (r - l - 1.1) * i / 22;
      rect(0x616c6a, bar - 0.028, bar + 0.028, base + 0.99, base + 2.74, -0.82);
    }
    rect(0x616c6a, l + 0.55, r - 0.55, base + 2.18, base + 2.24, -0.81);
  }
  rect(stone, 0, w, bottom, base, 0, -2.1);
  // Standing seams run straight down both long pitches to the broad eave.
  const ridge = top + 2.5, silver = 0xc3ced1;
  const left = at(m - 4, ridge, -6.4), right = at(m + 4, ridge, -6.4);
  for (const front of [true, false]) {
    const d = front ? -0.4 : -12.4;
    const slope = [at(m - 10, top, d), at(m + 10, top, d), right, left];
    block.face(silver, ...(front ? slope : slope.reverse()));
    for (let i = -24; i <= 24; i++) {
      const x = i * 0.4, t = Math.min(1, (9.96 - Math.abs(x)) / 6);
      const seam = [at(m + x - 0.027, top + 0.02, d), at(m + x + 0.027, top + 0.02, d),
        at(m + x + 0.027, top + 0.02 + 2.5 * t, d + (-6.4 - d) * t),
        at(m + x - 0.027, top + 0.02 + 2.5 * t, d + (-6.4 - d) * t)];
      block.face(0x95a7ad, ...(front ? seam : seam.reverse()));
    }
  }
  block.face(silver, at(m - 10, top, -12.4), at(m - 10, top, -0.4), left);
  block.face(silver, at(m + 10, top, -0.4), at(m + 10, top, -12.4), right);
}

function courtyard(block, { width, at, rect }, ground, base) {
  const m = width / 2;
  const paved = (x, d, lift = 0.055) => {
    const [a, , b] = at(x, 0, d);
    return [a, ground(a, b) + lift, b];
  };
  function strip(color, l, r, near, far, lift) {
    block.face(color, paved(l, far, lift), paved(r, far, lift), paved(r, near, lift), paved(l, near, lift));
  }
  // The eastern wing steps into the court after the first 12.5 metres.
  strip(0x989b97, 0, width, 0, 12.45);
  strip(0x989b97, m + 0.22, width, 12.45, 30);
  for (let i = 0; i < 5; i++) strip(cream, 1, 5.6, 1.1 + 2.55 * i, 1.18 + 2.55 * i, 0.075);
  for (let i = 0; i < 3; i++) rect(stone, m - 2.6, m + 2.6, base - 0.7,
    base - 0.13 * i, 0.32 * (i + 1), 0.32 * i);
  rect(cream, -0.1, width + 0.2, base + 6.74, base + 7.12, 9.5, 8.94);
  rect(cream, m - 0.1, width + 0.25, base + 6.74, base + 7.12, 18.5, 17.94);
  for (const [l, r, d] of [[0.3, m - 3, 0.79], [m + 3, width - 0.3, 0.79], [width + 0.4, width + 8, 22.3]]) {
    const y = paved((l + r) / 2, d)[1];
    rect(cream, l, r, y - 0.2, y + 0.24, d, d - 0.66);
    for (let i = 0; i < 9; i++) {
      const x = l + (r - l) * i / 9;
      rect(i % 2 ? 0x96bf42 : 0xb4ce51, x, x + (r - l) / 9, y + 0.24,
        y + 0.63 + 0.08 * (i % 3), d - 0.05, d - 0.61);
    }
  }
  const center = width + 4.3, y = paved(center, 23)[1] + 0.62;
  rect(0x194e39, center - 3.65, center + 3.65, y - 1, y, 23.5, 22.55);
  sign(rect, 'PRCRTC', center, y, 0.18, 0xc55222, 23.21, 22.93);
}

export function rootcrops({ block, building, ring, floor, bottom, ground }) {
  if (building.id !== 'b-191787018') return false;
  const sides = ring.map((p, i) => elevation(block, p, ring[(i + 1) % ring.length]));
  const cap = (indices, y, color) => {
    const points = indices.map(i => ring[i]);
    for (const tri of THREE.ShapeUtils.triangulateShape(points, [])) {
      block.face(color, ...tri.reverse().map(i => [points[i].x, y, points[i].y]));
    }
  };
  // The rear corner is roughly a metre uphill from the lobby threshold.
  const base = Math.max(...[1, 2].map(i => ground(ring[i].x, ring[i].y))) + 0.09;
  const wingBase = floor - 0.65, roof = wingBase + 10.05;
  for (const i of [0, 2, 3, 4, 6, 8, 9, 13, 14]) wing(sides[i], wingBase, roof, bottom);
  for (const i of [5, 7, 15]) foldedEnd(block, sides[i], wingBase, roof, bottom, i !== 15);
  for (const [i, j] of [[1, 13], [10, 2]]) {
    const { rect, width } = elevation(block, ring[i], ring[j]);
    rect(blush, 0, width, base + 4.15, roof);
  }
  cap([15, 0, 1, 13, 14], roof, stone);
  cap([2, 3, 4, 5, 6, 7, 8, 9, 10], roof, stone);
  for (const i of [10, 11, 12]) {
    const { rect, width } = sides[i];
    rect(blush, 0, width, bottom, base + 3.81);
    rect(cream, 0, width, base + 3.81, base + 4.15);
  }
  cap([1, 2, 10, 11, 12, 13], base + 4.15, cream);
  lobby(block, sides[1], base, bottom);
  courtyard(block, sides[1], ground, base);
  return true;
}
