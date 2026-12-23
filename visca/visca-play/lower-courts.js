/*! Lower court layout read from "Visayas State University Map" by Help.NGO, 2025-11-28,
 * OpenAerialMap item 692ee3b5d8bbcb4858341c4e, CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Changes: redrawn as flat court paint.
 */
// Slabs, colours and main lines are measured. Line width, dash spacing, slab
// tone, dot and small-circle placement are estimates.
import { Vector2 } from 'three';

// Metres on the court grid: u runs along the short side of the Sports Center,
// v away from the avenue.
export const lowerPoint = (u, v) => [-199.2 + .85714 * u + .515084 * v, 145.5 - .515084 * u + .85714 * v];

export const LOWER_COURTS = Object.freeze({
  zones: Object.freeze(['z-191787036', 'z-1059345533', 'z-1059345534', 'z-1059345535']),
  // [u0, v0, u1, v1, colour, slab columns, slab rows]
  slabs: Object.freeze([
    [-7.7, -5.2, 4.7, 20, 0x7f7d7c, 2, 3], [15.1, -5.2, 27.3, 20, 0x76726f, 2, 3],
    [-7.4, 20.7, 26.3, 52, 0x949795, 4, 4], [-7.4, 52, 27.6, 84.2, 0x8f8885, 4, 4],
    [-34.2, 14, -14.9, 52, 0xb7aea4, 2, 4], [-34.2, 52, -14.9, 87, 0xb0afad, 2, 4],
  ]),
  volleyball: Object.freeze([[-1, 7.5], [21.8, 7.5]]),
  basketball: Object.freeze([[1.3, 36.3], [18.3, 36.3]]),
  tennis: Object.freeze([[-24.6, 33], [-24.6, 70]]),
  cyan: Object.freeze([-6.4, 55.7, 9.6, 83.7]),
  apron: Object.freeze([-6.4, 52, 9.6, 55.7]),
  twins: Object.freeze([[16.7, 53.6, 22.8, 67, 0x8f8a88], [14.1, 68.3, 20.3, 81.7, 0x777472]]),
});

// Each layer clears the one below. No mapped path crosses these slabs.
export const COURT_LIFT = Object.freeze({ slab: .01, field: .014, area: .018, line: .022, mark: .026 });

const WHITE = 0xf1f0e9, WORN = 0xe3e2da, W = .08;
const { PI, sin, cos } = Math;

export function paintLowerCourts(paint) {
  const { slab, field, area, line, mark } = COURT_LIFT;

  // A frame centred on one court, with b optionally turned to face its other end.
  const frame = (cu, cv, turn = 1) => {
    const draw = (points, color, lift) =>
      paint(points.map(([a, b]) => new Vector2(...lowerPoint(cu + turn * a, cv + turn * b))), color, lift);
    const rect = (a0, b0, a1, b1, color, lift) => draw([[a0, b0], [a1, b0], [a1, b1], [a0, b1]], color, lift);
    const curve = (a, b, r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
      const t = from + (to - from) * i / n;
      return [a + r * cos(t), b + r * sin(t)];
    });
    const arc = (a, b, r, from, to, n, color = WHITE, lift = line) => {
      const inner = curve(a, b, r - W / 2, from, to, n), outer = curve(a, b, r + W / 2, from, to, n);
      for (let i = 0; i < n; i++) draw([inner[i], outer[i], outer[i + 1], inner[i + 1]], color, lift);
    };
    const across = (b, a0, a1, color = WHITE) => rect(a0, b - W / 2, a1, b + W / 2, color, line);
    const along = (a, b0, b1, color = WHITE) => rect(a - W / 2, b0, a + W / 2, b1, color, line);
    // Outside edges sit on the measured size. Corners butt instead of overlapping.
    const outline = (a, b, color = WHITE) => {
      for (const s of [-1, 1]) {
        across(s * (b - W / 2), -a, a, color);
        along(s * (a - W / 2), W - b, b - W, color);
      }
    };
    return { draw, rect, curve, arc, across, along, outline };
  };

  for (const [k, [u0, v0, u1, v1, color, cols, rows]] of LOWER_COURTS.slabs.entries()) {
    const { rect } = frame(0, 0), du = (u1 - u0) / cols, dv = (v1 - v0) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const tone = 1 + .035 * sin(i * 12.9 + j * 78.2 + k * 37.7);
      const worn = [16, 8, 0].reduce((sum, s) => sum + (Math.round((color >> s & 255) * tone) << s), 0);
      rect(u0 + i * du, v0 + j * dv, u0 + (i + 1) * du, v0 + (j + 1) * dv, worn, slab);
    }
  }

  for (const [u, v] of LOWER_COURTS.volleyball) {
    const { outline, across } = frame(u, v);
    outline(4.5, 9);
    for (const b of [-3, 0, 3]) across(b, W - 4.5, 4.5 - W);
  }

  for (const [u, v] of LOWER_COURTS.basketball) {
    const court = frame(u, v), A = 7.1, B = 13.25, key = B - 5.8, hoop = B - 1.575, reach = 6.6;
    court.outline(A, B, WORN);
    court.draw(court.curve(0, 0, 1.8, 0, 2 * PI, 18).slice(1), 0x5f8dc1, area);
    court.arc(0, 0, 1.8, 0, 2 * PI, 18, WORN);
    for (const [a0, a1] of [[W - A, -1.8 - W / 2], [-1.8 + W / 2, 1.8 - W / 2], [1.8 + W / 2, A - W]]) court.across(0, a0, a1, WORN);
    for (const turn of [1, -1]) {
      const { draw, curve, arc, across, along } = frame(u, v, turn), foot = B - W, neck = key + W / 2;
      draw([[-3, B], [3, B], [1.8, key], [-1.8, key]], 0x7a9f9d, area);
      draw(curve(0, key, 1.8, -PI, 0, 9), 0xcb7f82, area);
      const side = b => 1.8 + 1.2 * (b - key) / 5.8 - W / 2;
      for (const s of [-1, 1]) {
        draw([foot, neck].flatMap((b, i) => [i ? 1 : -1, i ? -1 : 1].map(e => [s * side(b) + e * W / 2, b])), WORN, line);
        along(s * reach, hoop, foot, WORN);
      }
      across(key, -1.8, 1.8, WORN);
      arc(0, key, 1.8, -PI + .024, -.024, 9, WORN);
      for (let i = 0; i < 6; i++) arc(0, key, 1.8 - W, PI * (i + .28) / 6, PI * (i + .72) / 6, 1, WORN);
      arc(0, hoop, reach, -PI, 0, 20, WORN);
    }
  }

  for (const [u, v] of LOWER_COURTS.tennis) {
    const { outline, along, across } = frame(u, v), end = 11.885 - W;
    outline(5.485, 11.885, WORN);
    for (const s of [-1, 1]) {
      along(s * 4.115, -end, end, WORN);
      across(s * 6.4, W / 2 - 4.115, 4.115 - W / 2, WORN);
    }
    along(0, W / 2 - 6.4, 6.4 - W / 2, WORN);
  }

  {
    const [u0, v0, u1, v1] = LOWER_COURTS.cyan, a = (u1 - u0) / 2, b = (v1 - v0) / 2, R = 6, post = 1.5;
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2, court = frame(u, v);
    frame(0, 0).rect(...LOWER_COURTS.apron, 0xe0dbd6, field);
    court.rect(-a, -b, a, b, 0x0bb6db, field);
    court.outline(a, b);
    court.draw(court.curve(0, 0, 3, 0, 2 * PI, 24).slice(1), 0x4a918e, area);
    court.arc(0, 0, 3, 0, 2 * PI, 24);
    for (const [p, q] of [[W - a, -3 - W / 2], [-3 + W / 2, 3 - W / 2], [3 + W / 2, a - W]]) court.across(0, p, q);
    // Quarter circles swung from two goal posts match the measured end areas.
    for (const [turn, color] of [[1, 0x427d7a], [-1, 0x46958f]]) {
      const { draw, curve, arc, across } = frame(u, v, turn), low = .0135;
      draw([...curve(-post, b, R, -PI, -PI / 2, 9), ...curve(post, b, R, -PI / 2, 0, 9)], color, area);
      arc(-post, b, R, -PI + low, -PI / 2, 9);
      arc(post, b, R, -PI / 2, -low, 9);
      across(b - R, -post, post);
    }
  }

  for (const [u0, v0, u1, v1, color] of LOWER_COURTS.twins) {
    const a = (u1 - u0) / 2, b = (v1 - v0) / 2, { rect, outline, along, across, arc, draw, curve } = frame((u0 + u1) / 2, (v0 + v1) / 2);
    rect(-a, -b, a, b, color, field);
    outline(a, b);
    const side = a - .5, inner = side - W / 2;
    across(0, -inner, inner);
    for (const s of [-1, 1]) {
      along(s * side, W - b, b - W);
      across(s * 1.98, -inner, inner);
      const [near, far] = [s * (1.98 + W / 2), s * (b - W)].sort((p, q) => p - q);
      along(0, near, far);
      draw(curve(0, s * b / 2, .13, 0, 2 * PI, 8).slice(1), WHITE, mark);
      arc(0, s * (b - 2.45), .3, 0, 2 * PI, 8, WHITE, mark);
    }
  }
}
