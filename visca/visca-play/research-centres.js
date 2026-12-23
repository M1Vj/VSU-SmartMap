import { Vector2 } from 'three';
import { modelKit } from './model-kit.js';
import { hedge, recess, slimPalm, soil, spikes } from './exterior-details.js';

// Two research centres after reviewed photos in VSU's OVPREI portfolio. The
// survey supplies outlines, storeys and height limits. Bay counts, depths, roof
// pitch, side and rear walls, and the matched street edges are estimates.
const NCRC = 'b-191787013', RENEWABLE = 'b-1058367429';

const concrete = 0xb8a58c, band = 0xa8957d, post = 0xc4b299, plinth = 0x948672;
const pale = 0xddd2bc, dark = 0x24282a, blade = 0x3d4342, soffit = 0x75695b;
const sheets = [0xc4c5c1, 0xc0c1bd, 0xc7c8c4];
// Patina runs in bands parallel to the eave, strongest at the edge.
const patina = [[0x9f6652, 0xa36b57], [0xae8273, 0xb18677], [0xbca79d, 0xbda99f]];
const buff = 0xe3d5b4, white = 0xf3f1e8, greys = [0x9b9fa0, 0x8f9495, 0xa5a9a9];

// Facade frame seen from outdoors: x runs right from b to a, d points out.
function elevation(block, a, b, ground) {
  const width = a.distanceTo(b), ux = (a.x - b.x) / width, uz = (a.y - b.y) / width;
  const at = (x, y, d = 0) => [b.x + x * ux - d * uz, y, b.y + x * uz + d * ux];
  const rect = (color, l, r, lo, hi, d = 0) =>
    block.face(color, at(l, lo, d), at(r, lo, d), at(r, hi, d), at(l, hi, d));
  const { box, beam } = modelKit(block, at);
  const solid = (color, l, r, lo, hi, back, front) =>
    box(color, (l + r) / 2, (lo + hi) / 2, (back + front) / 2, r - l, hi - lo, front - back);
  const grade = (x, d = 0) => { const [u, , v] = at(x, 0, d); return ground(u, v); };
  return { block, width, at, rect, solid, beam, grade };
}

// One strip of wall with real pockets for its openings.
function openWall(side, color, l, r, lo, hi, openings, depth, fill) {
  let x = l;
  for (const [a, b] of openings) {
    side.rect(color, x, a, lo, hi);
    recess(side, a, b, lo, hi, -depth, { back: dark, side: band, floor: pale, ceiling: soffit });
    fill?.(a, b);
    x = b;
  }
  side.rect(color, x, r, lo, hi);
}

function jalousies({ block, at, rect }, l, r, lo, hi, depth) {
  const rows = Math.round((hi - lo) / .27), pitch = (hi - lo) / rows;
  for (let i = 0; i < rows; i++) {
    const y = lo + i * pitch;
    block.face(blade, at(l, y + .02, -depth + .11), at(r, y + .02, -depth + .11),
      at(r, y + pitch * .8, -depth + .03), at(l, y + pitch * .8, -depth + .03));
  }
  const panes = Math.max(1, Math.round((r - l) / 1.05));
  for (let i = 1; i < panes; i++) {
    const x = l + (r - l) * i / panes;
    rect(band, x - .035, x + .035, lo, hi, -depth + .13);
  }
}

// Gable sheet roof over four wall corners. The first edge is the street eave.
// Side reaches stay independent, so an eave can stop short of a neighbour.
function gableRoof(block, corners, wallTop, { slope, reaches, columns, breaks, tint, edge, wall, under }) {
  const normals = corners.map((a, i) => {
    const b = corners[(i + 1) % 4];
    return new Vector2(b.y - a.y, a.x - b.x).normalize();
  });
  const eaves = corners.map((p, i) => {
    const n = normals.at(i - 1), m = normals[i], r = reaches.at(i - 1), s = reaches[i];
    const det = n.x * m.y - n.y * m.x;
    return new Vector2(p.x + (r * m.y - s * n.y) / det, p.y + (n.x * s - m.x * r) / det);
  });
  const [a, b, c, d] = eaves, thick = .14;
  const ends = [b.clone().lerp(c, .5), a.clone().lerp(d, .5)];
  const low = wallTop - reaches[0] * slope;
  const rise = slope * (b.distanceTo(c) + a.distanceTo(d)) / 4;
  const v3 = (p, y) => [p.x, y, p.y];
  for (const [k, [l, r, m, n]] of [[b, a, ...ends], [d, c, ends[1], ends[0]]].entries()) {
    const on = (u, v) => v3(l.clone().lerp(r, u).lerp(m.clone().lerp(n, u), v), low + thick + rise * v);
    for (let i = 0; i < columns; i++) for (let j = 0; j < breaks.length - 1; j++) {
      block.face(tint(i, j, k), on(i / columns, breaks[j]), on((i + 1) / columns, breaks[j]),
        on((i + 1) / columns, breaks[j + 1]), on(i / columns, breaks[j + 1]));
    }
    block.face(under, v3(r, low), v3(l, low), v3(m, low + rise), v3(n, low + rise));
    block.face(edge, v3(l, low), v3(r, low), v3(r, low + thick), v3(l, low + thick));
  }
  for (const [l, m, r] of [[c, ends[0], b], [a, ends[1], d]]) {
    for (const [p, q, y, h] of [[l, m, low, low + rise], [m, r, low + rise, low]])
      block.face(edge, v3(p, y), v3(q, h), v3(q, h + thick), v3(p, y + thick));
  }
  for (const [l, r] of [[corners[2], corners[1]], [corners[0], corners[3]]])
    block.face(wall, v3(l, wallTop), v3(r, wallTop),
      v3(l.clone().lerp(r, .5), wallTop + slope * l.distanceTo(r) / 2 - .02));
}

function bays(l, r, pitch) {
  const n = Math.max(1, Math.round((r - l) / pitch));
  return Array.from({ length: n + 1 }, (_, i) => l + (r - l) * i / n);
}

function coconutWall(side, l, r, bottom, floor, top) {
  const { width, rect, solid } = side, storey = (top - floor) / 2, upper = floor + storey;
  const lines = bays(l, r, 3.2), spans = lines.slice(1).map((x, i) => [lines[i], x]);
  const sill = upper + .95, head = top - .72;
  rect(plinth, l, r, bottom, floor);
  rect(concrete, l, r, floor, floor + 1.15);
  openWall(side, concrete, l, r, floor + 1.15, floor + 2.6,
    spans.map(([a, b]) => [(a + b) / 2 - .78, (a + b) / 2 + .78]), .16,
    (a, b) => jalousies(side, a, b, floor + 1.15, floor + 2.6, .16));
  rect(concrete, l, r, floor + 2.6, sill);
  openWall(side, concrete, l, r, sill, head, [[l + .2, r - .2]], .24);
  rect(concrete, l, r, head, top);
  solid(band, l, r, upper - .18, upper + .12, -.02, .1);
  for (const [a, b] of spans) jalousies(side, Math.max(a, l + .2), Math.min(b, r - .2), sill, head, .24);
  for (const x of lines) solid(post, Math.max(.01, x - .23), Math.min(width - .01, x + .23),
    upper + .12, top - .02, -.23, .2);
  return spans;
}

function slab({ block, at }, color, [x, y], [u, v], high, back, front) {
  const [l, m, r, n] = x < u ? [x, y, u, v] : [u, v, x, y];
  const f = (...p) => block.face(color, ...p.map(q => at(...q)));
  f([l, m, front], [r, n, front], [r, n + high, front], [l, m + high, front]);
  f([r, n, back], [l, m, back], [l, m + high, back], [r, n + high, back]);
  f([l, m + high, front], [r, n + high, front], [r, n + high, back], [l, m + high, back]);
  f([l, m, back], [r, n, back], [r, n, front], [l, m, front]);
  f([l, m, back], [l, m, front], [l, m + high, front], [l, m + high, back]);
  f([r, n, front], [r, n, back], [r, n + high, back], [r, n + high, front]);
}

// Open stair at the street-right end, within the outline. The front flight
// climbs right to left and the rear one returns. Both start from the local
// grade, well below the main floor here. The passage is on their left.
function breezeway(side, l, r, bottom, floor, top) {
  const { rect, solid, block, at, grade } = side, back = -2.8, treads = 15;
  const base = Math.max(...[0, back].flatMap(d => [grade(l, d), grade(r, d)])) + .05;
  const upper = floor + (top - floor) / 2, half = (base + upper) / 2, ceiling = top - .5;
  const foot = r - 1.05, turn = r - 4.65;
  rect(plinth, l, r, bottom, base);
  recess(side, l, r, base, ceiling, back, { back: band, side: concrete, floor: plinth, ceiling: soffit });
  rect(concrete, l, r, ceiling, top);
  rect(dark, l + .15, l + 1.15, base + .02, base + 2.2, back + .03);
  rect(dark, r - .95, r - .1, upper + .02, upper + 2.15, back + .03);
  solid(concrete, turn - .95, turn, half - .18, half, back + .02, -.03);
  solid(concrete, foot, r - .01, upper - .2, upper, back + .02, -.03);
  for (const [from, to, inner, outer] of [
    [[foot, base], [turn, half], -1.28, -.2], [[turn, half], [foot, upper], back + .1, -1.55]
  ]) {
    slab(side, concrete, [from[0], from[1] - .2], [to[0], to[1] - .2], .16, inner, outer);
    for (let i = 0; i < treads; i++) {
      const x = from[0] + (to[0] - from[0]) * i / treads, u = from[0] + (to[0] - from[0]) * (i + 1) / treads;
      const y = from[1] + (to[1] - from[1]) * i / treads, h = y + (half - base) / treads;
      const a = Math.min(x, u), b = Math.max(x, u);
      block.face(pale, at(a, h, outer), at(b, h, outer), at(b, h, inner), at(a, h, inner));
      const riser = [at(x, y, inner), at(x, y, outer), at(x, h, outer), at(x, h, inner)];
      block.face(band, ...(u > x ? riser : riser.reverse()));
    }
    slab(side, pale, [from[0], from[1] - .24], [to[0], to[1] - .24], 1.22, outer, outer + .26);
  }
  solid(pale, foot, r - .01, upper - .24, upper + .98, -.26, .04);
  solid(pale, turn - .95, turn, half - .24, half + .98, -.2, .06);
  for (let i = 1; i < 3; i++) solid(plinth, foot, r, bottom, base - .15 * i, 0, .34 * i);
}

function streetPlanting({ block, at }, ground) {
  const p = soil(at, ground);
  for (let i = 0; i < 7; i++) {
    const x = .8 + i * 2.35;
    hedge(block, p, x, x + 1.65, 2.75, 3.3, .42 + .04 * (i % 2), i % 2 ? 0x8f2f36 : 0x9f3a3b, i % 2 ? 0xb5484a : 0xa8403f);
    spikes(block, p, x + 2, 3.02, .82, [0xb6cf45, 0x9fbe3c, 0xcadb62], 8);
  }
  for (const [i, x] of [1.8, 6.1, 10.4, 14.7].entries())
    slimPalm(block, p, x + .9, 3.62, 4.1 + .35 * (i % 3), .16 * (i % 2 ? 1 : -1), 1.3 * i);
}

function coconutCentre({ block, building, ring, floor, bottom, ground }) {
  const top = floor + building.height, side = i => elevation(block, ring[i], ring[(i + 1) % 8], ground);
  const front = side(2), stair = [front.width - 7.35, front.width - .45];
  front.rect(concrete, stair[1], front.width, bottom, top);
  breezeway(front, ...stair, bottom, floor, top);
  const spans = coconutWall(front, 0, stair[0], bottom, floor, top);
  for (const i of [1, 4]) {
    const x = (spans[i][0] + spans[i][1]) / 2, y = floor + building.height / 2 + .5;
    front.solid(0xd9d8cf, x - .42, x + .42, y - .27, y + .27, -.02, .44);
    front.rect(0x7f8481, x - .3, x + .16, y - .19, y + .19, .455);
  }
  for (const i of [3, 4]) {
    const wall = side(i);
    coconutWall(wall, 0, wall.width, bottom, floor, top);
  }
  // Short returns and the mapped link to the Abaca centre.
  for (const i of [0, 1, 5, 6, 7]) {
    const { width, rect } = side(i), high = i === 1 || i === 5 ? top : top - .45;
    rect(plinth, 0, width, bottom, floor);
    rect(concrete, 0, width, floor, high);
  }
  const west = side(5), door = west.grade(4.7) + .04;
  west.solid(band, 4.08, 5.32, door, door + 2.28, -.02, .05);
  west.rect(dark, 4.2, 5.2, door, door + 2.16, .065);
  const link = [0, 1, 6, 7].map(i => [ring[i].x, top - .45, ring[i].y]);
  block.face(band, ...link.reverse());
  const inner = elevation(block, ring[6], ring[1], ground);
  inner.rect(concrete, 0, inner.width, top - .45, top);
  gableRoof(block, [2, 3, 4, 5].map(i => ring[i]), top, {
    slope: .26, reaches: [1.35, .75, 1.35, .3], columns: 16, breaks: [0, .025, .06, .1, 1],
    edge: 0x9a6856, wall: concrete, under: soffit,
    tint: (i, j, k) => patina[j]?.[(i + k) % 2] ?? sheets[(i + k) % 3]
  });
  for (const i of [2, 4]) {
    const { width, beam } = side(i), count = Math.round(width / 1.1);
    for (let j = 0; j <= count; j++) {
      const x = .1 + (width - .2) * j / count;
      beam(0x5d4a38, [x, top - .09, -.05], [x, top - .09 - 1.33 * .26, 1.28], .15);
    }
  }
  streetPlanting(front, ground);
}

function renewableCentre({ block, building, ring, floor, bottom, ground }) {
  // The low eave leaves the entire shallow roof below the mapped height.
  const top = floor + building.height - 1.25, side = i => elevation(block, ring[i], ring[(i + 1) % 4], ground);
  const front = side(2), rear = side(0), sill = floor + 1.5, head = sill + .62;
  for (const [wall, banks] of [[front, [[.45, 3.05], [3.4, 6]]], [rear, [[.6, 4.6], [5.4, 9.4]]], [side(1), []], [side(3), []]]) {
    const { width, rect } = wall;
    rect(plinth, 0, width, bottom, floor);
    rect(buff, 0, width, floor, sill);
    openWall(wall, buff, 0, width, sill, head, banks, .12, (l, r) => {
      const panes = Math.round((r - l) / .65);
      for (let i = 1; i < panes; i++) {
        const x = l + (r - l) * i / panes;
        rect(0x6b706d, x - .025, x + .025, sill, head, -.09);
      }
    });
    rect(buff, 0, width, head, top);
  }
  const l = 6.95, r = 9.75, m = (l + r) / 2, reach = 2.2, step = front.grade(m) + .06;
  front.rect(0x3c4a49, m - .55, m + .55, step, step + 2.1, .03);
  front.rect(white, m - .03, m + .03, step, step + 2.1, .045);
  front.solid(white, 6.15, 6.75, floor + 1.55, floor + 1.95, -.01, .05);
  front.rect(0x3f6b4a, 6.21, 6.69, floor + 1.72, floor + 1.88, .06);
  const cover = step + 2.62;
  front.solid(white, l - .2, r + .2, cover, cover + .2, -.02, reach + .2);
  for (const x of [l + .12, r - .12]) front.solid(white, x - .12, x + .12, front.grade(x, reach) - .25, cover, reach - .24, reach);
  front.solid(0xbab6aa, l, r, bottom, step, -.02, reach);
  const p = soil(front.at, ground);
  for (let i = 0; i < 4; i++) {
    const d = reach + i * 1.1, q = d + 1.08;
    block.face(i % 2 ? 0xc3bfb3 : 0xbab6aa, p(m - .7, q, .05), p(m + .7, q, .05), p(m + .7, d, .05), p(m - .7, d, .05));
  }
  for (const [i, x, d] of [[0, m - 1.55, 3.5], [1, m + 1.55, 3.5], [2, m - 1.6, 5.7]])
    slimPalm(block, p, x, d, 2.1 + .25 * i, i % 2 ? .1 : -.1, 1.7 * i);
  gableRoof(block, [2, 3, 0, 1].map(i => ring[i]), top, {
    slope: .2, reaches: [.45, .35, .45, .35], columns: 12, breaks: [0, 1], edge: 0x7f8485, wall: buff, under: 0x85847c,
    tint: (i, j, k) => greys[(i + k) % 3]
  });
}

export function researchCentres(spec) {
  if (spec.building.id === NCRC) coconutCentre(spec);
  else if (spec.building.id === RENEWABLE) renewableCentre(spec);
  else return false;
  return true;
}
