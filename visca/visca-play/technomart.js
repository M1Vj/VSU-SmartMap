import { hedge, recess, soil } from './exterior-details.js';

// TechnoMart entrance, after a 2011 PCAARRD photograph (img050211_03.jpg).
// It predates the 2025 relaunch and shows the ground storey only. The entrance
// bay, all dimensions, the upper wall and the other elevations are estimates.
export const TECHNOMART_ID = 'b-191787023';
export const ENTRANCE_EDGE = 11;

const stucco = 0xe3b48f, cream = 0xf1e6cc, white = 0xf7f4ea, frame = 0x4a4640, smoke = 0x2f383c;
const black = 0x1b1c1d, paving = 0xc9c0ae, leaf = 0x3f6b36, leafTop = 0x5b8644;
const zones = [0x1c5a35, 0x1d6350, 0x1d6070, 0x1f5b8c, 0x234f9e];
const yellow = 0xffd62e, lettering = 0xfdfdf8;
const shopfronts = new Set([1, 9, 13, 15]), estimated = new Set([2, 3, 5, 7, 8]);

// Pen strokes as xy digit pairs. Baseline y = 2, capitals reach 8.
const GLYPHS = {
  T: '0848 2822', E: '48080242 0535', C: '4738180703123243', H: '0802 4842 0545', N: '02084248',
  O: '120307183847433212', M: '0208254842', A: '022842 1434', R: '02083847463505 2542', P: '02083847463505',
  '&': '42171828270503122244', a: '063632020434', s: '360604343202', l: '0802', u: '06023236', b: '0802323606',
  o: '0206363202', n: '02063632', g: '36060232 3630 3000', t: '181232 0636', e: '043436060232', r: '0206 051636',
};

function lettersOn(rectAt, color, text, centre, baseline, width, height, weight) {
  const glyphs = [...text].map((c) => (GLYPHS[c] ?? '').split(' ').filter(Boolean)
    .map((s) => s.match(/../g).map(([x, y]) => [+x, +y - 2])));
  const spans = glyphs.map((g) => g.length ? Math.max(...g.flat().map(([x]) => x)) : 1);
  const total = spans.reduce((a, b) => a + b, 1.9 * (spans.length - 1));
  const sx = (width - weight) / total, sy = (height - weight) / 6, h = weight / 2;
  let pen = centre - width / 2 + h;
  glyphs.forEach((strokes, i) => {
    for (const line of strokes) for (let k = 1; k < line.length; k++) {
      const [[x, y], [u, v]] = [line[k - 1], line[k]].map(([p, q]) => [pen + p * sx, baseline + h + q * sy]);
      const run = Math.hypot(u - x, v - y), c = (u - x) / run * h, s = (v - y) / run * h;
      rectAt(color, [x - c + s, y - s - c], [u + c + s, v + s - c], [u + c - s, v + s + c], [x - c - s, y - s + c]);
    }
    pen += (spans[i] + 1.9) * sx;
  });
}

// Facade frame: x runs left to right from the street, d points outdoors.
function facade(block, a, b) {
  const width = a.distanceTo(b), ux = (a.x - b.x) / width, uz = (a.y - b.y) / width;
  const at = (x, y, d = 0) => [b.x + ux * x - uz * d, y, b.y + uz * x + ux * d];
  const rect = (color, l, r, lo, hi, d = 0) =>
    block.face(color, at(l, lo, d), at(r, lo, d), at(r, hi, d), at(l, hi, d));
  // Backs are left out because every box stands against or above something.
  const box = (color, l, r, lo, hi, back, front, { base = true, rear = false } = {}) => {
    rect(color, l, r, lo, hi, front);
    block.face(color, at(l, lo, back), at(l, lo, front), at(l, hi, front), at(l, hi, back));
    block.face(color, at(r, lo, front), at(r, lo, back), at(r, hi, back), at(r, hi, front));
    block.face(color, at(l, hi, front), at(r, hi, front), at(r, hi, back), at(l, hi, back));
    if (base) block.face(color, at(l, lo, back), at(r, lo, back), at(r, lo, front), at(l, lo, front));
    if (rear) block.face(color, at(r, lo, back), at(l, lo, back), at(l, hi, back), at(r, hi, back));
  };
  return { block, at, rect, box, width };
}

// Tile a rectangle around [left, right, low, high] openings.
function around(draw, l, r, lo, hi, voids) {
  const cuts = [...new Set([l, r, ...voids.flatMap((v) => [v[0], v[1]])])].sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    let y = lo;
    for (const v of voids.filter((v) => v[0] <= cuts[i - 1] && v[1] >= cuts[i]).sort((a, b) => a[2] - b[2])) {
      if (v[2] > y) draw(cuts[i - 1], cuts[i], y, v[2]);
      y = v[3];
    }
    if (y < hi) draw(cuts[i - 1], cuts[i], y, hi);
  }
}

function shopWindow(side, [l, r, lo, hi], lights) {
  recess(side, l, r, lo, hi, -.16, { back: smoke, side: stucco, floor: cream, ceiling: stucco });
  for (let i = 1; i < lights; i++) {
    const x = l + (r - l) * i / lights;
    side.box(frame, x - .03, x + .03, lo, hi, -.16, -.09, { base: false });
  }
}

function wallWith(side, windows, openings, bottom, sill, top) {
  around((l, r, lo, hi) => side.rect(stucco, l, r, lo, hi), 0, side.width, bottom, top, [...windows, ...openings]);
  const gaps = openings.flatMap(([l, r]) => [l, r]), stops = [0, ...gaps, side.width];
  for (let i = 0; i < stops.length; i += 2)
    side.box(cream, stops[i], stops[i + 1], bottom, sill - .06, 0, .06, { base: false });
}

function entrance(side, { floor, bottom, top, sill, head, ground }) {
  const { block, at, rect, box, width } = side, mid = width / 2, p = soil(at, ground);
  const door = 1.2, depth = 1.05, reach = 2.6, half = 3.2;
  let pad = -Infinity;
  for (let i = 0; i <= 8; i++) for (const d of [0, reach / 2, reach]) pad = Math.max(pad, p(mid - half + half * i / 4, d, .05)[1]);

  const opening = [mid - door, mid + door, pad, head];
  const windows = [[.5, mid - door - .32, sill, head], [mid + door + .32, width - .5, sill, head]];
  wallWith(side, windows, [opening], bottom, sill, top);
  for (const w of windows) {
    shopWindow(side, w, 2);
    hedge(block, p, w[0], w[1], .08, .48, .34, leaf, leafTop);
  }
  // The recess stops at the pad, so close the wall below the threshold.
  recess(side, ...opening, -depth, { back: black, side: stucco, floor: paving, ceiling: white });
  const transom = pad + 2.3;
  for (const s of [-1, 1]) {
    const [l, r] = [mid + s * .01, mid + s * (door - .08)].sort((a, b) => a - b);
    box(frame, l, r, pad, transom, -depth, -depth + .05, { base: false });
    rect(smoke, l + .09, r - .09, pad + .22, transom - .09, -depth + .056);
    box(white, mid + s * .12 - .015, mid + s * .12 + .015, pad + .85, pad + 1.35, -depth + .05, -depth + .11);
  }
  rect(smoke, mid - door + .08, mid + door - .08, transom + .07, head - .08, -depth + .02);
  box(paving, mid - half, mid + half, pad - .5, pad, 0, reach + .1, { base: false });

  // Flat canopy with a stepped cornice, on two square piers and two pilasters.
  const soffit = floor + 2.7, lights = [];
  for (const x of [-1.9, 0, 1.9]) for (const d of [.75, 1.75]) lights.push([mid + x - .14, mid + x + .14, d - .14, d + .14]);
  const under = (color, l, r, a, b, y) => block.face(color, at(l, y, a), at(r, y, a), at(r, y, b), at(l, y, b));
  around((l, r, a, b) => under(white, l, r, a, b, soffit), mid - half, mid + half, 0, reach, lights);
  for (const [l, r, a, b] of lights) {
    const y = soffit + .1;
    under(black, l, r, a, b, y);
    block.face(black, at(l, soffit, a), at(l, y, a), at(l, y, b), at(l, soffit, b));
    block.face(black, at(r, soffit, b), at(r, y, b), at(r, y, a), at(r, soffit, a));
    block.face(black, at(l, soffit, a), at(r, soffit, a), at(r, y, a), at(l, y, a));
    block.face(black, at(r, soffit, b), at(l, soffit, b), at(l, y, b), at(r, y, b));
  }
  const roofY = soffit + .7;
  box(white, mid - half, mid + half, soffit, soffit + .4, 0, reach, { base: false });
  box(cream, mid - half - .08, mid + half + .08, soffit + .4, soffit + .52, 0, reach + .08);
  box(white, mid - half - .18, mid + half + .18, soffit + .52, roofY, 0, reach + .18);
  for (const s of [-1, 1]) {
    const x = mid + s * (half - .34);
    box(stucco, x - .24, x + .24, pad - .3, soffit, reach - .62, reach - .14, { base: false, rear: true });
    box(cream, x - .29, x + .29, pad - .3, pad + .3, reach - .67, reach - .09, { base: false, rear: true });
  }

  // The board stands on the canopy, tied back to the wall.
  const w = 5.3, h = w / 3.3, back = reach - .55, front = reach - .37, step = h / zones.length;
  box(white, mid - w / 2 - .05, mid + w / 2 + .05, roofY - .02, roofY + h + .05, back, front, { rear: true });
  zones.forEach((color, i) => rect(color, mid - w / 2, mid + w / 2, roofY + i * step, roofY + (i + 1) * step, front + .01));
  for (const s of [-1, 1]) box(frame, mid + s * 2 - .035, mid + s * 2 + .035, roofY + 1.05, roofY + 1.12, 0, back);
  const ink = (d) => (color, ...points) => block.face(color, ...points.map(([x, y]) => at(x, y, d)));
  lettersOn(ink(front + .02), yellow, 'TECHNOMART', mid, roofY + .74, 4.8, .64, .115);
  lettersOn(ink(front + .02), lettering, '& Pasalubong Counter', mid, roofY + .3, 3.7, .25, .034);
}

// Returns true when it drew the building. drawRoof(eaveY) supplies the roof.
export function technomart({ block, building, ring, floor, bottom, ground }, drawRoof) {
  if (building.id !== TECHNOMART_ID) return false;
  const top = floor + building.height, head = floor + 2.55;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length], side = facade(block, a, b), { width } = side;
    const grade = Math.max(...[0, .5, 1].map((t) => ground(b.x + (a.x - b.x) * t, b.y + (a.y - b.y) * t)));
    if (i === ENTRANCE_EDGE) {
      entrance(side, { floor, bottom, top, sill: grade + .6, head, ground });
      continue;
    }
    const shop = shopfronts.has(i), sill = grade + (shop ? .6 : 1.05), windows = [];
    const count = shop ? Math.round(width / 3.6) : estimated.has(i) ? Math.floor(width / 3.6) : 0;
    const pitch = width / (count || 1), half = shop ? pitch / 2 - .32 : .7;
    for (let k = 0; k < count; k++) windows.push([(k + .5) * pitch - half, (k + .5) * pitch + half, sill, head]);
    wallWith(side, windows, [], bottom, grade + .6, top);
    for (const w of windows) {
      shopWindow(side, w, shop ? 3 : 2);
      if (shop) hedge(block, soil(side.at, ground), w[0], w[1], .08, .48, .34, leaf, leafTop);
    }
  }
  drawRoof(top);
  return true;
}
