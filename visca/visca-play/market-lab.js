import { soil, hedge, clippedBall, offsetRing } from './exterior-details.js';

// Squared capitals as centrelines in a unit cell, x right and y up.
const strokes = {
  A: [[0,0,0,1],[1,0,1,1],[0,1,1,1],[0,.45,1,.45]],
  C: [[0,0,0,1],[0,1,1,1],[0,0,1,0]],
  E: [[0,0,0,1],[0,1,1,1],[0,.5,.85,.5],[0,0,1,0]],
  I: [[.5,0,.5,1]],
  K: [[0,0,0,1],[.12,.5,1,1],[.12,.5,1,0]],
  L: [[0,0,0,1],[0,0,1,0]],
  M: [[0,0,0,1],[1,0,1,1],[0,1,.5,.35],[1,1,.5,.35]],
  R: [[0,0,0,1],[0,1,1,1],[1,.5,1,1],[0,.5,1,.5],[.4,.5,1,0]],
  S: [[0,1,1,1],[0,.5,0,1],[0,.5,1,.5],[1,0,1,.5],[0,0,1,0]],
  T: [[0,1,1,1],[.5,0,.5,1]],
  V: [[0,1,.5,0],[1,1,.5,0]],
};

// `at` runs left to right as seen from outside, so the text is never mirrored.
function letter(block, at, color, char, x, y, width, height, weight, d) {
  const t = weight / 2, px = u => x + t + u * (width - weight), py = v => y + t + v * (height - weight);
  for (const [a, b, u, v] of strokes[char]) {
    const flat = b === v, [low, high] = b <= v ? [[a, b], [u, v]] : [[u, v], [a, b]];
    const [l, m] = [px(low[0]), py(low[1])], [r, n] = [px(high[0]), py(high[1])];
    const corners = flat ? [[l-t,m-t],[r+t,m-t],[r+t,m+t],[l-t,m+t]] : [[l-t,m-t],[l+t,m-t],[r+t,n+t],[r-t,n+t]];
    block.face(color, ...corners.map(([s, h]) => at(s, h, d)));
  }
}

// The 2014 street front, "96b02d-C360_2014-05-29-15-58-03-090.jpg" in
// https://leocasinillo.blogspot.com/2014/ : forest-green fascia, white capitals
// and trim, maroon roof edge, pale piers, folding doors, a wood kiosk, open bays.
// Bay order and dimensions are estimates. `side` is a wall() from heritage.js,
// whose x runs from the viewer's right.
export function marketFront(block, side, h) {
  const { width: w } = side;
  const at = (x, y, d) => side.point(w - x, y, d);
  const panel = (color, l, r, lo, hi, d) => side.panel(color, w - r, w - l, lo, hi, d);
  const box = (color, l, r, lo, hi, back, front) => side.box(color, w - r, w - l, lo, hi, back, front);
  const plaster = 0xf1efe2, mint = 0xbcd9c8, trim = 0xf5f2e7, forest = 0x243d2b;
  const dark = 0x263231, bottle = [0x294a30, 0x243f2a], wood = 0x6d4630, head = 2.78, wall = -.68;
  block.face(plaster, at(0, h, wall), at(w, h, wall), at(w, h, 0), at(0, h, 0));
  panel(plaster, 0, w, head, h, wall);
  const bays = ['window', 'doors', 'open', 'kiosk', 'window', 'doors'], pitch = w / bays.length;
  bays.forEach((kind, j) => {
    const l = j * pitch, r = l + pitch, a = l + .42, b = r - .42;
    if (kind === 'open' || kind === 'kiosk') {
      const back = -2.3;
      panel(0x6f7a72, l, r, 0, head, back);
      block.face(0xb9bbb0, at(l, head, back), at(r, head, back), at(r, head, wall), at(l, head, wall));
      block.face(0xa9aea3, at(l, 0, back), at(l, 0, wall), at(l, head, wall), at(l, head, back));
      block.face(0xa9aea3, at(r, 0, wall), at(r, 0, back), at(r, head, back), at(r, head, wall));
      if (kind === 'open') return;
      box(wood, a + .5, b - .5, 0, .98, -1.75, -.85);
      box(0x8a6042, a + .4, b - .4, .98, 1.07, -1.85, -.74);
      for (const x of [a + .56, b - .56]) box(wood, x - .05, x + .05, 1.07, 2.2, -.98, -.88);
      box(0x5a3928, a + .35, b - .35, 2.2, 2.34, -1.85, -.72);
      for (let k = 1; k < 6; k++) {
        const x = a + .5 + (b - a - 1) * k / 6;
        panel(0x4e3224, x - .015, x + .015, .06, .92, -.84);
      }
      return;
    }
    panel(plaster, l, r, 0, head, wall);
    if (kind === 'window') {
      panel(dark, a, b, .82, 2.5, -.65);
      box(trim, a - .08, b + .08, .72, .82, wall, -.54);
      for (let k = 0; k <= 4; k++) {
        const x = a + (b - a) * k / 4;
        panel(trim, x - .035, x + .035, .82, 2.5, -.62);
      }
      panel(trim, a, b, 2.5, 2.57, -.62);
      return;
    }
    const leaves = 8, fold = k => [a + (b - a) * k / leaves, k % 2 ? -.5 : -.65];
    for (let k = 0; k < leaves; k++) {
      const [x, d] = fold(k), [u, e] = fold(k + 1);
      block.face(bottle[k % 2], at(x, .04, d), at(u, .04, e), at(u, 2.56, e), at(x, 2.56, d));
    }
    box(0x1f3425, a - .06, b + .06, 2.56, 2.66, wall, -.46);
  });
  for (let j = 0; j <= bays.length; j++) {
    const x = Math.min(w - .2, Math.max(.2, j * pitch));
    box(plaster, x - .2, x + .2, 1.05, h, -.46, -.06);
    box(mint, x - .2, x + .2, 0, 1.05, -.46, -.06);
  }
  box(forest, 0, w, head, 3.78, -.1, .2);
  for (const y of [head, 3.71]) panel(trim, 0, w, y, y + .07, .215);
  box(0x6b2a2e, 0, w, 3.78, 3.92, -.12, .28);
  const text = 'VISCA MARKET', size = .56, step = .82, start = (w - step * (text.length - 1) - size) / 2;
  [...text].forEach((char, k) => {
    if (char !== ' ') letter(block, at, trim, char, start + k * step, 2.94, size, .68, .13, .225);
  });
}

function hoop(at, block, color, x, y, radius, thick, sides, d) {
  const p = (i, r) => at(x + r * Math.cos(2 * Math.PI * i / sides), y + r * Math.sin(2 * Math.PI * i / sides), d);
  for (let i = 0; i < sides; i++) {
    block.face(color, p(i, radius - thick), p(i, radius), p(i + 1, radius), p(i + 1, radius - thick));
  }
}

function labEntrance({ rect, at, block }, l, r, base, white) {
  const hi = base + 2.75, back = -1.1, d = -.08;
  rect(0x4d5c5c, l, r, base, hi, back);
  rect(0x2b3638, l + .55, r - .55, base, base + 2.2, back + .03);
  block.face(0xb8bbb2, at(l, base, 0), at(r, base, 0), at(r, base, back), at(l, base, back));
  block.face(0xe4ebe8, at(l, hi, back), at(r, hi, back), at(r, hi, 0), at(l, hi, 0));
  block.face(0xb9cfcc, at(l, base, 0), at(l, base, back), at(l, hi, back), at(l, hi, 0));
  block.face(0xb9cfcc, at(r, base, back), at(r, base, 0), at(r, hi, 0), at(r, hi, back));
  for (let i = 0; i <= 18; i++) {
    const x = l + .03 + (r - l - .06) * i / 18, t = i % 9 ? .014 : .035;
    rect(white, x - t, x + t, base, hi, d);
  }
  for (const y of [base + .04, base + 1.02, base + 1.62, hi - .06]) rect(white, l, r, y, y + .045, d + .01);
  for (let i = 0; i < 6; i++) {
    const x = l + (r - l) * (i + .5) / 6;
    hoop(at, block, white, x, base + 1.343, .23, .035, i % 2 ? 12 : 4, d + .02);
  }
}

// Initials and rules only: the smaller lettering is not legible enough to copy.
function labSign(block, at, ground, x, d) {
  const p = soil(at, ground), y0 = p(x, d, 0)[1], pale = 0xf3f2ea, blue = 0x2458a6, navy = 0x26375f;
  const slab = (color, l, r, lo, hi, back, front) => {
    const q = (s, h, t) => at(s, y0 + h, t);
    block.face(color, q(l,lo,front), q(r,lo,front), q(r,hi,front), q(l,hi,front));
    block.face(color, q(r,lo,back), q(l,lo,back), q(l,hi,back), q(r,hi,back));
    block.face(color, q(l,lo,back), q(l,lo,front), q(l,hi,front), q(l,hi,back));
    block.face(color, q(r,lo,front), q(r,lo,back), q(r,hi,back), q(r,hi,front));
    block.face(color, q(l,hi,front), q(r,hi,front), q(r,hi,back), q(l,hi,back));
    block.face(color, q(l,lo,back), q(r,lo,back), q(r,lo,front), q(l,lo,front));
  };
  for (const s of [-.42, .42]) slab(0xdcdfd8, x + s - .035, x + s + .035, -.2, .62, d - .035, d + .035);
  slab(pale, x - .58, x + .58, .6, 2.24, d - .05, d + .05);
  [...'CTCL'].forEach((char, k) => {
    const y = 1.86 - k * .38;
    letter(block, at, blue, char, x - .46, y0 + y, .24, .28, .06, d + .06);
    for (const [dy, end] of [[.18, .44], [.07, .3]]) {
      block.face(navy, at(x-.1,y0+y+dy,d+.06), at(x+end,y0+y+dy,d+.06), at(x+end,y0+y+dy+.035,d+.06), at(x-.1,y0+y+dy+.035,d+.06));
    }
  });
}

// Coconut Tissue Laboratory, from https://www.flickr.com/photos/20791936@N00/26229914330
// and https://www.flickr.com/photos/20791936@N00/26436664511 . The photographs do
// not identify a mapped edge. Edge 0 suits the arrival view and is clear of
// routes. The other walls, the bay sizes and the sign position are estimates.
export function coconutLab(side, { site, front, i, bottom, top, ring: outline, ground }) {
  const { w, rect, at, grade, block } = side;
  const white = 0xf6f8f5, black = 0x171b1c, glass = 0x303b3d, plinth = 0xaab5b1;
  function windows(l, r, panes, sill = top - 2.75, head = top - .95) {
    rect(black, l - .07, r + .07, sill - .07, head + .07, .03);
    const pitch = (r - l) / panes;
    for (let j = 0; j < panes; j++) {
      const x = l + j * pitch;
      rect(glass, x + .025, x + pitch - .025, sill, head - .52, .045);
      rect(0x46565a, x + .025, x + pitch - .025, head - .47, head, .045);
    }
    rect(white, l - .12, r + .12, sill - .15, sill - .07, .12, 0);
  }

  const door = front ? [3.5, 6.5] : null;
  for (const [l, r] of door ? [[0, door[0]], [door[1], w]] : [[0, w]]) {
    const base = Math.min(grade(l), grade(r)) + .12;
    rect(plinth, l, r, bottom, base);
    rect(site.wall, l, r, base, top);
  }
  if (front) {
    const base = grade(door[0]);
    rect(plinth, ...door, bottom, base);
    rect(site.wall, ...door, base + 2.75, top);
    labEntrance(side, ...door, base, white);
    // Separate banks follow the slope in level steps, with plaster between them.
    for (let j = 0; j < 5; j++) {
      const l = 8 + j * 5.775, sill = Math.round((grade(l + 1.85) + 1.55) / .15) * .15;
      windows(l, l + 3.7, 4, sill, sill + 2.1 + j * .07);
    }
    // Fins step down and out toward the right-hand corner.
    for (let j = 0; j < 4; j++) {
      const x = w - 3.1 + j * .95;
      rect(white, x - .08, x + .08, bottom, top - .1 - j * .62, .2 + j * .09, 0);
    }
    const p = soil(at, ground), clipped = [[0x642b35, 0x83404a], [0x3f6b3a, 0x5b8749], [0xa4a23b, 0xc4bf52], [0x7f9a6c, 0xd0d5a8]];
    hedge(block, p, 7.4, 35.4, .1, .86, .04, 0x6a5442);
    for (let j = 0, x = 7.6; x < 34.2; j++) {
      const long = .8 + .27 * (j * 3 % 4), tall = .46 + .09 * (j * 5 % 6), tint = clipped[(j * 3 + (j >> 2)) % 4];
      if (j % 5 === 3) clippedBall(block, p, x + .36, .48, .16, .34, [...tint, tint[0]]);
      else hedge(block, p, x, x + long, .16 + .05 * (j % 3), .7 + .06 * (j * 2 % 3), tall, ...tint);
      x += (j % 5 === 3 ? .72 : long) + .1 + .08 * (j % 3);
    }
    labSign(block, at, ground, w - .9, 2.6);
  } else {
    const n = Math.floor(w / 5), pitch = w / n;
    for (let j = 0; j < n; j++) windows((j + .5) * pitch - 1.1, (j + .5) * pitch + 1.1, 2);
  }

  // A deep white board hides the sheet edge. Vents darken the soffit behind it.
  const outer = offsetRing(outline, 1.12), inner = offsetRing(outline, 1.02), k = (i + 1) % outline.length;
  const v = (p, y) => [p.x, y, p.y], lo = top - .36, hi = top + .14;
  block.face(white, v(outer[k], lo), v(outer[i], lo), v(outer[i], hi), v(outer[k], hi));
  block.face(white, v(inner[i], lo), v(inner[k], lo), v(inner[k], hi), v(inner[i], hi));
  block.face(white, v(outer[k], hi), v(outer[i], hi), v(inner[i], hi), v(inner[k], hi));
  block.face(white, v(inner[k], lo), v(inner[i], lo), v(outer[i], lo), v(outer[k], lo));
  for (let j = 0, n = Math.floor(w / 1.5), pitch = w / n; j < n; j++) {
    const l = j * pitch + .3, r = (j + 1) * pitch - .3, y = top - .015;
    block.face(0x5c6866, at(l, y, .3), at(r, y, .3), at(r, y, .72), at(l, y, .72));
  }
}
