import {frontage} from './model-kit.js';
import {conventionEntry} from './frontages.js';
import {marketFront} from './market-lab.js';
import {landmarkRoofs} from './landmark-roofs.js';
import * as THREE from 'three';

// CCW vertex numbers refer to vsu_campus_data.js after buildings.js normalizes
// winding. Keep the survey outline, including the hospital's narrow returns.
// Heights, openings and roof breaks are estimates from landmarks3d.js 10B–E/H.
const white = 0xfff9e9, cream = 0xf6dfb0, stone = 0xc4b398, timber = 0x79432b;
const green = 0x186047, jade = 0x278066, terra = 0xb74e34, gold = 0xffbf43;
const shadow = 0x213e42, glass = 0x417985, sky = 0x87c7c9;
const mix = (a, b, t = 0.5) => a.clone().lerp(b, t);

// Work in metres along a wall, above the slab and out toward the street.
// Positive depth faces the viewer. Recess porches into the mapped footprint.
function wall(block, a, b, floor) {
  const width = a.distanceTo(b);
  const u = b.clone().sub(a).normalize();
  const point = (x, y, d = 0) => [a.x + u.x * x + u.y * d, floor + y, a.y + u.y * x - u.x * d];
  function panel(color, l, r, lo, hi, d = 0) {
    block.face(color, point(l, lo, d), point(l, hi, d), point(r, hi, d), point(r, lo, d));
  }
  function box(color, l, r, lo, hi, back, front) {
    panel(color, l, r, lo, hi, front);
    panel(color, r, l, lo, hi, back);
    for (const [x, d, e] of [[l, back, front], [r, front, back]]) {
      block.face(color, point(x, lo, d), point(x, hi, d), point(x, hi, e), point(x, lo, e));
    }
    for (const [y, d, e] of [[hi, back, front], [lo, front, back]]) {
      block.face(color, point(l, y, d), point(r, y, d), point(r, y, e), point(l, y, e));
    }
  }
  function arch(color, x, base, spring, radius, d) {
    panel(color, x - radius, x + radius, base, spring, d);
    const arc = i => point(x - radius * Math.cos(i * Math.PI / 10),
      spring + radius * Math.sin(i * Math.PI / 10), d);
    for (let i = 0; i < 10; i++) block.face(color, point(x, spring, d), arc(i), arc(i + 1));
  }
  function roundel(x, y, radius, d, colors) {
    const rim = i => point(x + radius * Math.cos(i * Math.PI / 10),
      y - radius * Math.sin(i * Math.PI / 10), d);
    for (let i = 0; i < 20; i++) block.face(colors[i % colors.length], point(x, y, d), rim(i), rim(i + 1));
  }
  return { width, point, panel, box, arch, roundel };
}

function windows(side, base, frame, depth = 0, door = false) {
  const { width, panel } = side;
  const count = door ? 2 * Math.floor(width / 8) + 1 : Math.floor(width / 3.4);
  for (let i = 0; i < count; i++) {
    const entry = door && i === (count - 1) / 2;
    const x = width * (i + 0.5) / count, w = Math.min(1.26, width / count * 0.34);
    const lo = entry ? base : base + 1.12, hi = base + 2.83;
    panel(frame, x - w - 0.12, x + w + 0.12, lo - 0.06, hi + 0.12, depth + 0.04);
    panel(entry ? shadow : glass, x - w, x + w, lo, hi, depth + 0.07);
    panel(sky, x - w, x + w, hi - 0.43, hi, depth + 0.09);
    panel(frame, x - 0.055, x + 0.055, lo, hi, depth + 0.12);
    panel(frame, x - w, x + w, hi - 0.51, hi - 0.43, depth + 0.12);
  }
}

// The first and opposite edges carry the ridge ends. A nonzero inset
// turns the two gables into hips. Adjacent wings share their valley edges.
function pitched(block, polygon, opposite, eave, rise, color, inset = 0, end = cream) {
  const a = mix(polygon[0], polygon[1]), b = mix(polygon[opposite], polygon[opposite + 1]);
  const at = (p, h) => [p.x, h, p.y];
  const near = mix(a, b, inset), far = mix(b, a, inset);
  for (const [i, peak] of [[0, near], [opposite, far]]) {
    block.sheet(inset ? color : end, at(polygon[i], eave), at(peak, eave + rise), at(polygon[i + 1], eave));
  }
  // Join every eave segment to the ridge. Triangulating in plan alone can
  // leave flat patches at the hospital's stepped wall returns.
  function slope(edge, start, finish) {
    const mid = Math.floor(edge.length / 2);
    const s = at(start, eave + rise), t = at(finish, eave + rise);
    for (let i = 1; i < edge.length; i++) {
      block.sheet(color, at(edge[i - 1], eave), i <= mid ? s : t, at(edge[i], eave));
    }
    block.sheet(color, at(edge[mid], eave), s, t);
  }
  slope(polygon.slice(1, opposite + 1), near, far);
  slope(polygon.slice(opposite + 1).concat(polygon[0]), far, near);
}

function hospital(block, p, sides, floor, drop) {
  const h = 5.4;
  sides.forEach((side, i) => {
    const { width: w, panel, box } = side;
    if (i !== 12) {
      panel(white, 0, w, 0, h);
      panel(jade, 0, w, 0, 1.1, 0.025);
      windows(side, 0, white);
    } else {
      // Covered ambulance bay on the short service-road wing.
      const c = w / 2, l = c - 5.25, r = c + 5.25;
      panel(white, 0, l, 0, h);
      panel(white, r, w, 0, h);
      panel(white, l, r, 3.85, h);
      panel(white, l, r, -drop, 3.85, -4.8);
      for (const x of [l, r]) {
        box(white, x - 0.13, x + 0.13, -drop, 3.85, -4.8, 0.02);
        box(green, x - 0.24, x + 0.24, -drop, 3.6, -0.64, -0.16);
      }
      box(white, l - 0.36, r + 0.36, 3.55, 3.96, -4.8, 0.24);
      panel(glass, c - 2.3, c + 2.3, -drop, 3.1 - drop, -4.74);
      panel(white, c - 0.06, c + 0.06, -drop, 3.1 - drop, -4.7);
      panel(jade, c - 2.3, c + 2.3, 3.1 - drop, 3.5 - drop, -4.74);
      panel(jade, l, r, 3.61, 3.9, 0.26);
      panel(0xe64437, c - 0.24, c + 0.24, 3.57, 5.21, 0.29);
      panel(0xe64437, c - 0.82, c + 0.82, 4.15, 4.63, 0.3);
    }
    panel(white, 0, w, h - 0.24, h, 0.06);
  });
  const split = mix(p[0], p[16], 0.47);
  pitched(block, [split, p[0], p[1], p[2], p[3], p[4], p[5]], 3, floor + h, 2.34, jade, 0.34);
  pitched(block, [p[7], p[8], p[9], p[10], p[11], p[6]], 4, floor + h, 2.34, jade, 0.34);
  pitched(block, [p[16], split, p[5], p[6], ...p.slice(11, 16)], 5, floor + h, 2.4, jade, 0.23);
}

function oldVac(block, p, sides, floor) {
  const sheet = landmarkRoofs['b-360091948'];
  sides.forEach((side, i) => {
    const { width: w, panel, box, point } = side;
    const d = i === 2 ? -2.6 : 0;
    panel(cream, 0, w, 0, 3.6, d);
    panel(white, 0, w, 3.6, 7.4, d);
    windows(side, 0, timber, d, i === 2);
    windows(side, 3.6, timber, d);
    panel(timber, 0, w, 3.47, 3.82, 0.06);
    panel(cream, 0, w, 7.08, 7.4, 0.06);
    if (i !== 2) return;
    for (const x of [0, w - 0.12]) box(cream, x, x + 0.12, 0, 7.1, d, -0.02);
    box(timber, 0, w, 3.42, 3.64, d, 0.09);
    box(cream, 0, w, 7.1, 7.4, d, 0.1);
    for (let j = 0; j <= 7; j++) {
      const x = 0.18 + j * (w - 0.36) / 7;
      box(timber, x - 0.14, x + 0.14, 0, 7.1, -0.4, -0.12);
      box(cream, x - 0.22, x + 0.22, 0, 0.72, -0.48, -0.04);
    }
    box(timber, 0, w, 4.58, 4.72, -0.24, 0.02);
    for (let j = 1; j < 54; j++) {
      const x = j * w / 54;
      panel(timber, x - 0.05, x + 0.05, 3.7, 4.58, -0.1);
    }
    const c = w / 2;
    block.face(cream, point(c - 4, 7.4), point(c, 10.2), point(c + 4, 7.4));
    for (const sign of [-1, 1]) {
      const slope = [point(c + sign * 4, 7.4), point(c, 10.2), point(c, 10.2, -6), point(c + sign * 4, 7.4, -6)];
      block.face(sheet,...(sign > 0 ? slope : slope.reverse()));
    }
    block.face(cream, point(c + 4, 7.4, -6), point(c, 10.2, -6), point(c - 4, 7.4, -6));
    for (let j = 0; j < 4; j++) {
      const half = 1.2 - j * 0.2;
      panel(timber, c - half, c + half, 8 + j * 0.23, 8.12 + j * 0.23, 0.04);
    }
  });
  for (const wing of [[0, 1, 2, 9, 10, 11], [9, 2, 3, 8], [6, 7, 8, 3, 4, 5]]) {
    pitched(block, wing.map(i => p[i]), wing.length - 2, floor + 7.4, 3.6, sheet, 0.3);
  }
}

function convention(block, p, sides, floor) {
  // VSU's https://www.vsu.edu.ph/images/Convention.jpg shows the white
  // gable surround, cream tympanum, seal, tan piers and dark foyer glazing.
  const tan = 0xbb8654, teal = 0x237472, h = 7.1;
  sides.forEach(({ width: w, box, panel }, i) => {
    if (i >= 8 && i <= 10) return;
    panel(cream, 0, w, 0, h);
    panel(tan, 0, w, 0, 0.64, 0.025);
    panel(white, 0, w, h - 0.28, h, 0.04);
    const bays = Math.round(w / 5.5);
    for (let j = 0; j < bays; j++) {
      const x = w * (j + 0.5) / bays;
      panel(shadow, x - 1.44, x + 1.44, 2.85, 4.8, 0.04);
      panel(tan, x - 0.07, x + 0.07, 2.85, 4.8, 0.07);
      box(green, x - 1.76, x - 1.49, 0, h, -0.02, 0.14);
    }
  });
  pitched(block, [p[0], p[1], p[2], p[5], p[6], p[7], p[8], p[11]], 4, floor + h, 4.4, teal);
  pitched(block, p.slice(2, 6), 2, floor + h, 2.6, teal, 0.32);
  const foyer = wall(block, p[8], p[11], floor);
  foyer.panel(cream, 0, foyer.width, 0, h);
  foyer.panel(shadow, 0.4, foyer.width - 0.4, 0, 4, 0.06);
  for (let j = 1; j < 6; j++) {
    const x = foyer.width * j / 6;
    foyer.panel(tan, x - 0.08, x + 0.08, 0, 4, 0.12);
  }
  for (const x of [1.32, foyer.width - 1.32]) {
    foyer.box(white, x - 0.56, x + 0.56, 0, 1.88, 0, 0.62);
    for (const y of [0.48, 1.39]) foyer.roundel(x, y, 0.36, 0.65, [stone, shadow]);
  }
  conventionEntry(frontage(block,p[8],p[11],floor,12.12));
}

function church(block, p, sides, floor) {
  const h = 7.6;
  sides.forEach(({ width: w, panel, arch, roundel, box, point }, i) => {
    panel(i === 2 ? white : cream, 0, w, 0, h);
    panel(stone, 0, w, 0, 0.64, 0.04);
    if (i !== 2) {
      for (let j = 0; j < 6; j++) {
        const x = (j + 0.5) * w / 6;
        arch(white, x, 1.25, 4.59, 1.32, 0.07);
        arch(glass, x, 1.45, 4.59, 1.1, 0.1);
        panel(gold, x - 0.06, x + 0.06, 1.45, 5.66, 0.13);
        panel(gold, x - 1.1, x + 1.1, 4.4, 4.52, 0.13);
      }
      return;
    }
    const c = w / 2;
    for (const x of [c - 5.6, c + 5.6]) {
      arch(stone, x, 1.1, 4.65, 1.25, 0.08);
      arch(glass, x, 1.3, 4.65, 1.04, 0.12);
    }
    arch(stone, c, 0, 3.25, 2.28, 0.1);
    arch(timber, c, 0, 3.25, 1.92, 0.14);
    panel(0x462f28, c - 0.07, c + 0.07, 0, 5.14, 0.17);
    for (const x of [c - 0.24, c + 0.24]) panel(gold, x - 0.05, x + 0.05, 1.1, 1.77, 0.2);
    roundel(c, h, 1.99, 0.1, [stone]);
    roundel(c, h, 1.73, 0.14, [glass, sky, 0x4470a2, sky]);
    roundel(c, h, 0.55, 0.17, [gold]);

    // The belfry occupies the front corner, inside the mapped nave.
    const x = 2.52, d = -2;
    box(white, x - 2.1, x + 2.1, 0, 13.5, d - 2.1, 0.1);
    for (const y of [7.45, 9.6, 13.24]) box(stone, x - 2.32, x + 2.32, y, y + 0.24, d - 2.32, 0.17);
    const corners = [[-2.1, 0.1], [2.1, 0.1], [2.1, d - 2.1], [-2.1, d - 2.1]];
    const tower = corners.map(([dx, z]) => {
      const [u, , v] = point(x + dx, 0, z);
      return new THREE.Vector2(u, v);
    });
    tower.forEach((a, k) => {
      const b = tower[(k + 1) % 4], side = wall(block, a, b, floor);
      side.arch(shadow, side.width / 2, 10.25, 11.74, 1.01, 0.05);
      block.sheet(green, [a.x, floor + 13.5, a.y], point(x, 18.7, d), [b.x, floor + 13.5, b.y]);
    });
    box(gold, x - 0.13, x + 0.13, 18.35, 20.95, d - 0.13, d + 0.13);
    box(gold, x - 0.83, x + 0.83, 19.91, 20.17, d - 0.14, d + 0.14);
  });
  pitched(block, p, 2, floor + h, 5.4, terra, 0, white);
}

function market(block, p, sides, floor) {
  // Three emerald sheds and an open court as in landmarks3d.js 10H.
  // Interpolate both ends independently to retain the slight survey taper.
  const at = (u, v) => mix(mix(p[0], p[1], u), mix(p[3], p[2], u), v);
  function shed(a, b, c, d, street = false) {
    const h = 3.45;
    pitched(block, [b, c, d, a], 2, floor + h, 1.65, 0x226d55);
    for (const [l, r, back, start] of [[a, b, c, d], [c, d, a, b]]) {
      const side = wall(block, l, r, floor), { width: w, panel, box, point } = side;
      const bays = Math.round(w / 4.8);
      // Raised seams break up the weathered sheet metal at game scale.
      const ridgeL = mix(l, start), ridgeR = mix(r, back);
      const strip = (t, v) => {
        const q = mix(mix(l, r, t), mix(ridgeL, ridgeR, t), v);
        return [q.x, floor + h + 0.035 + v * 1.65, q.y];
      };
      for (let j = 1; j < bays * 4; j++) {
        const t = j / (bays * 4), u = t + 0.065 / w;
        block.sheet(0x388666, strip(t, 0), strip(t, 1), strip(u, 1), strip(u, 0));
      }
      if (street && l === a) {
        marketFront(block, side, h);
        continue;
      }
      block.face(cream, point(0, h), point(w, h), point(w, h, -0.7), point(0, h, -0.7));
      panel(cream, 0, w, 0, h, -0.68);
      panel(green, 0, w, h - 0.25, h, 0.02);
      for (let j = 0; j <= bays; j++) {
        const x = 0.14 + (w - 0.28) * j / bays;
        box(green, x - 0.11, x + 0.11, 0, h, -0.35, -0.13);
        if (j === bays) break;
        const right = x + (w - 0.28) / bays - 0.25;
        panel(shadow, x + 0.25, right, 0.25, 2.72, -0.63);
        box(timber, x + 0.25, right, 0.15, 0.95, -0.64, -0.34);
        box(cream, x + 0.2, right + 0.05, 0.95, 1.08, -0.68, -0.21);
        panel([gold, jade, terra][j % 3], x + 0.25, right, 2.76, 3.15, -0.58);
      }
    }
    for (const [l, r] of [[b, c], [d, a]]) wall(block, l, r, floor).panel(cream, 0, l.distanceTo(r), 0, h);
  }
  shed(p[0], p[1], at(1, 0.37), at(0, 0.37), true);
  shed(at(0.09, 0.71), at(1, 0.71), p[2], at(0.09, 1));
  shed(at(1, 0.37), at(1, 0.71), at(0.82, 0.71), at(0.82, 0.37));
  const court = wall(block, at(0.18, 0.42), at(0.76, 0.42), floor);
  court.box(0x86bc54, 0, court.width, 0, 0.09, -3, 0);
  for (const x of [4, 12]) {
    court.box(white, x - 1.19, x + 1.19, 0.09, 0.62, -2.49, -0.51);
    court.box(0x45914c, x - 1, x + 1, 0.62, 1.1, -2.31, -0.69);
  }
}

export function heritage({ block, building, ring, floor, bottom, ground }) {
  let draw;
  switch (building.id) {
    case 'b-191787032': draw = hospital; break;
    case 'b-360091948': draw = oldVac; break;
    case 'b-1056876765': draw = convention; break;
    case 'b-191786999': draw = church; break;
    case 'b-360102848': draw = market; break;
    default: return false;
  }
  const sides = ring.map((p, i) => wall(block, p, ring[(i + 1) % ring.length], floor));
  // The elevated hospital slab would leave a tall curb at the ambulance
  // entrance. Keep the apron level with this road and inside the perimeter.
  const slab = ring.slice();
  let drop = 0;
  if (draw === hospital) {
    const { width: w, point } = sides[12];
    const apron = [point(1, 0), point(w - 1, 0), point(w - 1, 0, -5), point(1, 0, -5)];
    const grade = Math.max(...apron.map(([x, , z]) => ground(x, z))) + 0.08;
    drop = Math.max(0, floor - grade);
    if (drop > 0) {
      const [a, b, c, d] = apron.map(([x, , z]) => new THREE.Vector2(x, z));
      slab.splice(13, 0, a, d, c, b);
      sides[12].panel(stone, 0, 1, -drop, 0);
      sides[12].panel(stone, w - 1, w, -drop, 0);
      for (const [l, r] of [[a, d], [d, c], [c, b]]) {
        wall(block, l, r, floor).panel(stone, 0, l.distanceTo(r), -drop, 0);
      }
      block.face(0xdacdb6, ...apron.reverse().map(([x, , z]) => [x, grade, z]));
    }
  }
  sides.forEach((side, i) => side.panel(stone, 0, side.width, bottom - floor, i === 12 ? -drop : 0));
  for (const tri of THREE.ShapeUtils.triangulateShape(slab, [])) {
    block.face(0xdacdb6, ...tri.reverse().map(i => [slab[i].x, floor, slab[i].y]));
  }
  draw(block, ring, sides, floor, drop);
  return true;
}
