/*! Roof forms and apparent colors read from "Visayas State University Map" by Help.NGO,
 * 2025-11-28, OpenAerialMap item 692ee3b5d8bbcb4858341c4e, CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Changes: redrawn as simplified meshes.
 * Rises, ridge ends, hidden slopes and exact patch edges are estimates.
 */
import {VSU_BUILDINGS} from '../campus-3d-command/vsu_campus_data.js';

const round = (v, n) => Math.round(v * n) / n;
const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

// Keep the part of a convex polygon that lies inside one projected roof plane.
function clip(polygon, triangle) {
  const turn = Math.sign(cross(...triangle));
  let points = polygon;
  for (let i = 0; i < 3 && points.length; i++) {
    const a = triangle[i], b = triangle[(i + 1) % 3], next = [];
    points.forEach((p, k) => {
      const q = points[(k + 1) % points.length], u = turn * cross(a, b, p), v = turn * cross(a, b, q);
      if (u >= 0) next.push(p);
      if (u * v < 0) next.push([p[0] + (q[0] - p[0]) * u / (u - v), p[1] + (q[1] - p[1]) * u / (u - v)]);
    });
    points = next;
  }
  return points;
}
const area = p => p.reduce((sum, a, i) => {
  const b = p[(i + 1) % p.length];
  return sum + a[0] * b[1] - b[0] * a[1];
}, 0) / 2;

// Nodes and paint use metres along (s) and across (t) the building. The frame
// starts at corner `from` and follows the mapped edge `along`. Paint entries are
// [color, s0, s1, t0, t1] sheets, or [color, [s,t], [s,t], ...] convex outlines.
function roof(id, { color, from, along, side = 1, nodes, faces, caps, paint = [] }) {
  const { pts } = VSU_BUILDINGS.find(b => b.id === id), [o, a, b] = [pts[from], pts[along[0]], pts[along[1]]];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), ex = (b[0] - a[0]) / length, ez = (b[1] - a[1]) / length;
  const at = (s, t) => [o[0] + ex * s + side * ez * t, o[1] + ez * s - side * ex * t];
  const extras = nodes.map(([s, t, rise]) => [...at(s, t).map(v => round(v, 1e3)), rise]);
  const points = [...pts, ...extras], patches = [];
  for (const [tint, ...shape] of paint) {
    const [s0, s1, t0, t1] = shape;
    const outline = (Array.isArray(s0) ? shape : [[s0,t0],[s1,t0],[s1,t1],[s0,t1]]).map(p => at(...p));
    faces.forEach(([i, j, k], index) => {
      const triangle = [points[i], points[j], points[k]], piece = clip(outline, triangle);
      if (piece.length < 3 || Math.abs(area(piece)) < .04) return;
      const whole = cross(...triangle);
      patches.push([index, piece.map(p => {
        const u = Math.min(1, Math.max(0, round(cross(triangle[1], triangle[2], p) / whole, 1e5)));
        return [u, Math.min(round(1 - u, 1e5), Math.max(0, round(cross(triangle[2], triangle[0], p) / whole, 1e5)))];
      }), tint]);
    });
  }
  return [id, { color, nodes: extras, faces, caps, patches }];
}

// Four-corner roof: corners 0-1 and 2-3 are the short ends, 4 and 5 the ridge.
const hipFaces = [[0,1,4],[1,2,5],[1,5,4],[2,3,5],[3,0,4],[3,4,5]];
const hipCaps = [[4,5],[0,4],[1,4],[2,5],[3,5]];

const rust = 0x7b5a4a, silver = 0xb7b5af, chalk = 0xdedcd4, brick = 0x7c3b34, umber = 0x5f4038;

export const plans = Object.fromEntries([
  // General Services Office. Two hipped wings with splayed south returns and a
  // rusted bridge across the north. The court between them stays open.
  roof('b-360441636', {
    color: silver, from: 10, along: [5, 4],
    nodes: [[5.5,5.84,1.9],[17,5.5,1.9],[38,4.9,1.9],[45.5,6.3,1.7],
      [17,22,1.9],[15,28,1.45],[36,28,1.45],[46.5,22.8,1.7]],
    faces: [[10,9,18],[9,8,18],[8,19,18],[10,18,19],[10,19,20],[10,20,11],
      [15,20,19],[14,15,20],[14,21,20],[11,20,21],[11,12,21],[12,13,21],[13,14,21],
      [8,7,22,rust],[8,22,19,rust],[7,6,22,rust],[15,16,22,rust],[15,22,19,rust],
      [6,23,22],[22,23,16],[5,6,23],[5,23,24],[5,24,4],[4,3,24],[3,25,24],[3,2,25],
      [2,1,25],[1,0,25],[0,17,25],[17,24,25],[17,16,24],[16,23,24]],
    caps: [[18,19],[19,20],[20,21],[10,18],[9,18],[11,21],[12,21],[13,21],[19,22],[22,23],
      [8,19],[15,19],[23,24],[24,25],[5,23],[6,23],[1,25],[2,25],[0,25]],
    paint: [
      [chalk, [9,13.6],[13.4,13.2],[13.6,15.1],[9.2,15.5]], [chalk, 8.4, 11.2, 17.3, 19],
      [0xc9c4ba, [12.2,17.2],[16.2,17],[16.4,18.4],[12.4,18.7]], [0xc9c4ba, 18, 22.2, 12.4, 14.1],
      [chalk, [19.4,15.8],[25.6,16.1],[25.5,17.5],[19.2,17.4]], [chalk, 18, 20.6, 19.2, 20.8],
      [umber, 21.4, 26, 19, 20.6], [umber, 8.6, 12.6, 20.2, 21.6], [umber, 22.8, 26, 13, 14.4],
      [0xa08a7c, 3.5, 4.6, 1, 4.9], [0x94786a, 11.2, 12.7, .5, 5], [0xa89a8f, 20.4, 23, .5, 5],
      [0x94786a, 28.2, 29.3, .5, 4.9], [0xcfcdc7, 31.5, 34.6, .4, 4.8], [0xa08a7c, 40, 41.6, .5, 4.4],
      [0xa08a7c, 28.6, 30.4, 5.8, 10], [0xcfcdc7, 32.8, 35.6, 5.8, 10], [0x94786a, 36.8, 37.7, 5.8, 10],
      [0xa89a8f, 45.8, 47.2, 4, 7.4], [0x94786a, 17.4, 18.9, 28.4, 31.3], [0xcfcdc7, 21, 24, 28.4, 31.3],
      [0xa08a7c, 27.2, 28.4, 28.4, 31.3], [0xa89a8f, 32.2, 34.8, 28.4, 31.3], [0x94786a, 29.4, 30.8, 24.8, 27.6],
      [0xcfcdc7, 32, 34, 24.8, 27.6], [0xa08a7c, 47.4, 48.9, 18.4, 21.6], [0xa89a8f, 42.4, 44, 22, 25],
    ],
  }),
  // Property Office. The worn band follows the southeast eave, including its
  // step. The end flaps keep the pale base color.
  roof('b-360098803', {
    color: 0xc5d1dd, from: 0, along: [5, 6], side: -1,
    nodes: [[8,7.8,2.1],[22,7.8,2.1],[36,7.8,2.1]],
    faces: [[0,14,13],[14,15,13],[15,16,13],[0,1,14],[1,2,14],[2,3,14],[3,4,14],[4,5,14],
      [5,6,14],[6,15,14],[6,7,15],[7,8,15],[8,16,15],[8,9,16],[9,10,16],[10,11,16],[11,12,16],[12,13,16]],
    caps: [[14,15],[15,16],[0,14],[5,14],[8,16],[13,16]],
    paint: [
      [0x6d4038, [1.6,14.5],[5.2,13.9],[5.2,16.5],[1.6,16.5]], [0x7e5044, [5.2,13.4],[9.4,14.2],[9.4,16.5],[5.2,16.5]],
      [0x5f3832, [9.4,13.8],[13.1,13.1],[13.1,16.5],[9.4,16.5]], [0x74463b, [13.1,14.3],[17.8,13.6],[17.8,16.5],[13.1,16.5]],
      [0x6a3d35, [17.8,12.9],[21.2,13.7],[21.2,16.5],[17.8,16.5]], [0x7e5044, [21.2,14.1],[25,13.4],[25,16.5],[21.2,16.5]],
      [0x633a33, [25,12.6],[29.6,13.1],[29.6,15.1],[25,15.1]], [0x74463b, [29.6,12.2],[34.3,12.8],[34.3,15.1],[29.6,15.1]],
      [0x6d4038, [34.3,13.1],[38.6,12.4],[38.6,15.1],[34.3,15.1]], [0x7e5044, [38.6,13.3],[42.6,13.9],[42.6,15.1],[38.6,15.1]],
      [brick, 17.2, 20.4, 9, 12.1], [0x6f332e, 23.4, 25.6, 8.4, 11.6], [brick, 29.2, 33.1, 8.7, 11.4],
      [0x6f332e, 24.6, 28.2, 2.2, 5.4], [brick, 33.6, 36.2, 3.1, 6.6], [0x874740, 36.6, 38.8, 9.2, 11.4],
    ],
  }),
  // GSD Parking Garage. s starts at the northwest end.
  roof('b-360441637', {
    color: 0x4b5a51, from: 0, along: [0, 1], side: -1,
    nodes: [[55.6,5.45,.95],[3.3,5.45,.95]],
    faces: [[1,2,4],[2,3,5],[2,5,4],[3,0,5],[0,1,4],[0,4,5]],
    caps: [[4,5],[1,4],[2,4],[3,5],[0,5]],
    paint: [
      [0x8a4a3c, 3.6, 6.2, .3, 5.2], [0x7a4036, 3.6, 5.4, 5.7, 10.6], [0xc3c8c7, 6.2, 7.6, .3, 5.2],
      [0x8a4a3c, 7.6, 9.8, 5.7, 10.6], [0xb1b7b6, 5.4, 7.6, 5.7, 10.6], [0x7a4036, 9.4, 11.6, .3, 5.2],
      [0xcdd1cf, 11.6, 13.3, .3, 5.2], [0xc3c8c7, 11.4, 12.5, 5.7, 10.6], [0x935445, 14.2, 15.8, 5.7, 10.6],
      [0xb1b7b6, 17.6, 18.8, .3, 5.2], [0xcdd1cf, 18.6, 20.4, 5.7, 10.6], [0xb1b7b6, 25.1, 26, .3, 5.2],
      [0x5a6a5d, 28.4, 31.4, 5.7, 10.6], [0x41524a, 32.4, 35.6, .3, 5.2], [0x4c6a53, 38.2, 42.1, 5.7, 10.6],
      [0x55745b, 40.6, 44.4, .3, 5.2], [0x40604a, 45.4, 48.6, 5.7, 10.6], [0x4c6a53, 47.3, 51.2, .3, 5.2],
      [0x55745b, 50.8, 54.6, 5.7, 10.6],
    ],
  }),
  // Bakery. Its ridge shifts west with the stepped plan. s starts at the north tip.
  roof('b-1032782561', {
    color: 0x74493d, from: 2, along: [6, 7],
    nodes: [[3.6,2.9,.9],[8.3,6.5,2],[16,4.6,2.1],[24,.8,2.1],[29,2,2.1],[36,6.4,1]],
    faces: [[0,1,18,umber],[1,2,18,umber],[0,18,19,umber],[17,0,19,umber],[2,3,18],[3,19,18],
      [16,17,19],[15,16,19],[15,19,20],[14,15,20],[13,14,20],[3,20,19],[3,4,20],[4,5,20],
      [5,21,20],[5,6,21],[6,7,21],[7,22,21],[7,8,22],[8,9,22],[9,10,22],[10,23,22],
      [10,11,23],[11,12,23],[12,13,23],[13,22,23],[13,21,22],[13,20,21]],
    caps: [[18,19],[19,20],[20,21],[21,22],[22,23],[1,18],[2,18],[17,19],[6,21],[12,23],[11,23]],
    paint: [
      [0xc2c1bb, 11, 12.1, .2, 11.8], [0x9a7461, 12.1, 12.5, .2, 11.8], [0xcfcfca, 12.5, 13.8, -2.4, 11.8],
      [0xb4b1aa, 13.8, 14.9, -2.4, 11.8], [0x8f6856, 14.9, 15.2, -2.4, 11.8], [0xc8c7c1, 15.2, 16.4, -2.4, 11.8],
      [chalk, 18.4, 19.3, -7.6, -2.8], [0xe6e4dc, 20.6, 21.3, -8, -3.4], [chalk, 22.7, 23.8, -6.8, -1.6],
      [0x65392f, 25.6, 28, -8.1, -.4], [0x835646, 18.2, 20, 5, 8.4], [0x65392f, 22.4, 24.6, 3.2, 8.3],
      [0x835646, 27.2, 29.4, 4.6, 8.3], [0x65392f, 32.4, 34.2, -2.8, 1.6],
    ],
  }),
  roof('b-360101455', {
    color: 0x416f6d, from: 0, along: [1, 2], side: -1,
    nodes: [[8.4,8.95,1.7],[17.5,8.95,1.7]],
    faces: hipFaces, caps: hipCaps,
  }),
  roof('b-1032782555', {
    color: 0x35553f, from: 0, along: [1, 2], side: -1,
    nodes: [[3.1,3.15,.85],[8.5,3.15,.85]],
    faces: hipFaces, caps: hipCaps,
    paint: [[0xb9c2b4, 3.1, 8.5, 2.97, 3.33]],
  }),
  // Hostel link. Ridge ends sit 12 cm inside the walls so the gables close.
  roof('b-360442703', {
    color: 0xb5c6d6, from: 0, along: [0, 1], side: -1,
    nodes: [[7.79,2.54,.95],[.12,2.54,.95]],
    faces: [[1,2,4],[2,3,5],[2,5,4],[3,0,5],[0,1,4],[0,4,5]],
    caps: [[4,5]],
    paint: [
      [0xd6dfe5, .3, 7.6, .06, .36], [0xd6dfe5, .3, 7.6, 4.72, 5.02],
      [0x98a5ab, [2.7,.8],[5.1,.7],[5.3,2.4],[2.6,2.4]], [0x8f9b9f, [2.8,2.7],[5,2.7],[4.8,4.2],[3,4.4]],
    ],
  }),
]);
