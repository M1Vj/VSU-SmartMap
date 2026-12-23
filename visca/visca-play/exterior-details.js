import { Vector2, ShapeUtils } from 'three';

// Shared pieces for photographed exteriors. Every piece goes into the caller's
// campus block. `at(x, y, d)` is a facade frame: x right, y up, d outdoors.
const { sin, cos, PI } = Math;

export const soil = (at, ground) => (x, d, lift) => {
  const [px, , pz] = at(x, 0, d);
  return [px, ground(px, pz) + lift, pz];
};

function sheet(block, color, ...points) {
  block.face(color, ...points);
  block.face(color, ...points.slice().reverse());
}

// Open-fronted pocket behind the wall plane, seen from outdoors.
export function recess({ block, at, rect }, l, r, lo, hi, depth, { back, side, floor, ceiling }) {
  rect(back, l, r, lo, hi, depth);
  block.face(floor, at(l, lo, 0), at(r, lo, 0), at(r, lo, depth), at(l, lo, depth));
  block.face(ceiling, at(l, hi, depth), at(r, hi, depth), at(r, hi, 0), at(l, hi, 0));
  block.face(side, at(l, lo, depth), at(l, hi, depth), at(l, hi, 0), at(l, lo, 0));
  block.face(side, at(r, lo, 0), at(r, hi, 0), at(r, hi, depth), at(r, lo, depth));
}

// Clipped hedge or curb that follows the soil in short straight runs.
export function hedge(block, p, l, r, back, front, height, side, top = side) {
  const n = Math.max(1, Math.ceil((r - l) / 1.6));
  for (let i = 0; i < n; i++) {
    const x = l + (r - l) * i / n, u = l + (r - l) * (i + 1) / n;
    block.face(side, p(x, front, -.08), p(u, front, -.08), p(u, front, height), p(x, front, height));
    block.face(top, p(x, front, height), p(u, front, height), p(u, back, height), p(x, back, height));
    if (!i) block.face(side, p(l, back, -.08), p(l, front, -.08), p(l, front, height), p(l, back, height));
    if (i === n - 1) block.face(side, p(r, front, -.08), p(r, back, -.08), p(r, back, height), p(r, front, height));
  }
}

export function spikes(block, p, x, d, height, colors, blades = 6) {
  for (let i = 0; i < blades; i++) {
    const a = 2 * PI * i / blades + x, reach = height * (.38 + .16 * (i % 3));
    const u = cos(a), v = sin(a) * .7;
    sheet(block, colors[i % colors.length],
      p(x - v * .06, d + u * .06, 0), p(x + v * .06, d - u * .06, 0),
      p(x + u * reach, d + v * reach, height * (1 - .13 * (i % 3))));
  }
}

export function clippedBall(block, p, x, d, stem, radius, colors) {
  const sides = 10, rows = 6;
  for (let i = 0; i < 4; i++) {
    const c = a => [x + .045 * cos(a), d + .045 * sin(a)];
    const a = c(i * PI / 2), b = c((i + 1) * PI / 2);
    sheet(block, 0x5a4636, p(...a, -.05), p(...b, -.05), p(...b, stem + .1), p(...a, stem + .1));
  }
  const on = (i, j) => {
    const a = 2 * PI * i / sides, b = PI * j / rows - PI / 2;
    return p(x + radius * cos(a) * cos(b), d + radius * sin(a) * cos(b), stem + radius * (1 + sin(b)));
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) {
    const corners = [on(i, j)];
    if (j) corners.push(on(i + 1, j));
    corners.push(on(i + 1, j + 1));
    if (j < rows - 1) corners.push(on(i, j + 1));
    block.face(colors[(i * 3 + j) % colors.length], ...corners.reverse());
  }
}

export function slimPalm(block, p, x, d, height, lean, phase) {
  const trunk = t => [x + lean * t * t, height * t];
  for (let i = 0; i < 4; i++) {
    const [a, y] = trunk(i / 4), [b, h] = trunk((i + 1) / 4), r = .07 - i * .008;
    const low = y - (i ? 0 : .08);
    for (const [u, v] of [[r, 0], [0, r]]) {
      sheet(block, i % 2 ? 0xa39a45 : 0xb5a64d,
        p(a - u, d - v, low), p(a + u, d + v, low), p(b + u, d + v, h), p(b - u, d - v, h));
    }
  }
  const [cx] = trunk(1);
  for (let i = 0; i < 7; i++) {
    const a = phase + i * 2.4, reach = .95 + .12 * (i % 3);
    const spine = t => [cx + cos(a) * reach * t, d + sin(a) * reach * t,
      height + .75 * sin(PI * t * .8) - .62 * t * t];
    const rib = (t, side) => {
      const [u, v, y] = spine(t), w = .17 * sin(PI * (.12 + t * .88));
      return p(u - sin(a) * w * side, v + cos(a) * w * side, y - w * .5);
    };
    for (let j = 0; j < 3; j++) for (const side of [-1, 1]) {
      const t = j / 3, k = (j + 1) / 3;
      sheet(block, side > 0 ? 0x6d8f42 : 0x4d7437, p(...spine(t)), p(...spine(k)),
        ...(j < 2 ? [rib(k, side)] : []), rib(t, side));
    }
  }
}

// Mitred parallel offset of a counterclockwise ring.
export function offsetRing(ring, reach) {
  const normals = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return new Vector2(b.y - a.y, a.x - b.x).normalize();
  });
  return ring.map((p, i) => {
    const n = normals[i], prev = normals.at(i - 1);
    return p.clone().addScaledVector(n.clone().add(prev), reach / Math.max(.5, 1 + n.dot(prev)));
  });
}

// Surface of buildings.js's hip roof with its 0.55 m eave and 0.24 m sheet.
// Weathering uses it to lie on one pitch without crossing a hip or the eave.
export function hipSurface(ring, axis, y, rise) {
  const outline = offsetRing(ring, .55), across = new Vector2(-axis.y, axis.x);
  const range = v => [Math.min(...outline.map(p => p.dot(v))), Math.max(...outline.map(p => p.dot(v)))];
  const [left, right] = range(across), [start, end] = range(axis);
  const slope = Math.min(.42, 8 / (right - left)), ridge = (right - left) * slope / 2 - .09;
  const pitches = [(s, q) => (q - left) * slope, (s, q) => (right - q) * slope,
    s => (s - start) * .55, s => (end - s) * .55, () => ridge];
  const mid = [(start + end) / 2, (left + right) / 2];
  const triangles = ShapeUtils.triangulateShape(outline, []).map(t => t.map(i => outline[i]));
  const inside = p => triangles.some(t => {
    const turn = t.map((a, i) => t[(i + 1) % 3].clone().sub(a).cross(p.clone().sub(a)));
    return turn.every(v => v >= 0) || turn.every(v => v <= 0);
  });
  // s and q run along and across the ridge from the centre of the roof.
  function sample(s, q) {
    const heights = pitches.map(f => f(s + mid[0], q + mid[1])), low = Math.min(...heights);
    const p = axis.clone().multiplyScalar(s + mid[0]).addScaledVector(across, q + mid[1]);
    return { pitch: heights.indexOf(low), inside: inside(p), point: [p.x, y + (low + .24) * rise + .018, p.y] };
  }
  function patch(block, color, s, q, length, width) {
    const corners = [[s, q], [s, q + width], [s + length, q + width], [s + length, q]].map(c => sample(...c));
    if (corners.some(c => !c.inside || c.pitch !== corners[0].pitch)) return false;
    const points = corners.map(c => c.point), [a, b, c] = points;
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    block.face(color, ...(up > 0 ? points : points.reverse()));
    return true;
  }
  return { patch, half: [(end - start) / 2, (right - left) / 2], ridgeHalf: .09 / slope };
}

// ARIC's street face. Dimensions repeat aricFront's window bands, whose frame
// sits 0.18 m ahead of the wall. Mullions stay proud of the new panes.
export function aricStreetFace({ block, rect, at, width }, ground) {
  const m = width / 2, face = .18;
  const mirror = [0xaeb9bf, 0x9ba8b0, 0xbcc5c8, 0x8f9ea8];
  for (const [row, [lo, hi]] of [[4.14, 5.82], [7.47, 9.23]].entries()) {
    for (let i = 0; i < 40; i++) {
      const x = m - 24.46 + 48.92 * i / 40;
      rect(mirror[(i * 5 + row * 3 + (i >> 2)) % 4], x, x + 1.223, lo + .07, hi - .07, face + .157);
    }
  }
  for (const [l, r] of [[m - 24.4, m - 1.55], [m + 1.55, m + 24.4]]) {
    rect(0x1c2529, l, r, .83, 2.83, face + .153);
    for (let i = 1; i < 16; i++) {
      const x = l + (r - l) * i / 16;
      rect(0x39434a, x - .02, x + .02, .83, 2.83, face + .185);
    }
  }
  // Runoff below the coping. Spacing and lengths are illustrative.
  for (let i = 0; i < 27; i++) {
    const x = 1.1 + i * 2.27 + .5 * sin(i * 2.1), drop = .34 + .3 * (1 + sin(i * 1.7));
    rect(i % 3 ? 0xd2a62b : 0xa88d43, x, x + .1 + .07 * (i % 4), 11.5 - drop, 11.49, face + .446);
  }
  const p = soil(at, ground);
  for (const [l, r] of [[1.5, m - 6.8], [m + 6.8, width - 1.5]]) {
    hedge(block, p, l, r, .7, 1.2, .5, 0x3f6b36, 0x5b8644);
    hedge(block, p, l - .2, r + .2, 1.42, 1.64, .16, 0xa9a291, 0xc0b8a6);
  }
}
