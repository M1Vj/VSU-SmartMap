/*! Roof forms read from "Visayas State University Map" by Help.NGO, 2025-11-28,
 * OpenAerialMap item 692ee3b5d8bbcb4858341c4e, CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Changes: redrawn as low-poly meshes.
 */
// Plan outlines are mapped. Heights, hidden details and weathering are estimates.
import { Color, Vector2 } from 'three';
import { plans as lodging } from './roof-lodging.js';
import { plans as services } from './roof-services.js';
import { plans as institutes } from './roof-institutes.js';
import { plans as annexes } from './roof-annexes.js';

export const surveyedRoofs = Object.freeze({ ...lodging, ...services, ...institutes, ...annexes });

const TRIM = 0xfff5d9, SHEET = .24, PATCH = .02, CAP = .035, CAP_WIDTH = .16;

// Twice the signed area in x/z. Negative means the face looks up.
const turn = (points) => points.reduce((sum, [x, z], i) => {
  const [u, v] = points[(i + 1) % points.length];
  return sum + x * v - u * z;
}, 0);

export function surveyedRoof({ block, building, plan, y, wall }) {
  const points = [...building.pts.map(([x, z]) => [x, z, 0]), ...plan.nodes];
  const faces = plan.faces.map(([i, j, k]) => turn([points[i], points[j], points[k]]) < 0 ? [i, j, k] : [i, k, j]);

  // An edge used by one face only is an eave or gable. Walk it with the
  // building on the same side as roof() in buildings.js.
  const edges = new Set(faces.flatMap((f) => f.map((a, i) => `${a},${f[(i + 1) % 3]}`)));
  const next = new Map(), prev = new Map();
  for (const edge of edges) {
    const [a, b] = edge.split(',').map(Number);
    if (edges.has(`${b},${a}`)) continue;
    next.set(b, a);
    prev.set(a, b);
  }

  // Give the perimeter the same overhang as every other pitched roof, but keep
  // eaves that face each other across a notch from crossing.
  const flat = points.map(([x, z]) => new Vector2(x, z));
  const normal = (a, b) => new Vector2(b.y - a.y, a.x - b.x).normalize();
  const rim = [...next];
  const gap = (i, [a, b]) => {
    const run = flat[b].clone().sub(flat[a]), arm = flat[i].clone().sub(flat[a]);
    if (arm.dot(normal(flat[a], flat[b])) < 1e-6) return Infinity;
    return arm.addScaledVector(run, -Math.max(0, Math.min(1, arm.dot(run) / run.lengthSq()))).length();
  };
  const room = (i) => Math.min(...rim.flatMap((edge) => edge.includes(i)
    ? rim.filter(([j]) => !edge.includes(j)).map(([j]) => gap(j, edge)) : [gap(i, edge)]));
  const eaves = points.map(([x, z, rise], i) => {
    if (!next.has(i)) return [x, z, rise];
    const p = flat[i], a = flat[prev.get(i)], b = flat[next.get(i)], m = normal(a, p), n = normal(p, b);
    const reach = Math.min(.55, p.distanceTo(a) * .28, p.distanceTo(b) * .28, room(i) * .45) / Math.max(.5, 1 + n.dot(m));
    return [x + (m.x + n.x) * reach, z + (m.y + n.y) * reach, rise];
  });
  const at = (i, lift) => [eaves[i][0], y + lift, eaves[i][1]];
  const sheet = (i) => at(i, eaves[i][2] + SHEET);
  const mix = (a, b, c, u, v) => a.map((q, i) => q * u + b[i] * v + c[i] * (1 - u - v));
  const laid = (color, lift, corners) => {
    const lifted = corners.map(([x, h, z]) => [x, h + lift, z]);
    block.sheet(color, ...turn(lifted.map(([x, , z]) => [x, z])) < 0 ? lifted : lifted.reverse());
  };

  faces.forEach((face, i) => {
    block.sheet(TRIM, ...face.map((p) => at(p, 0)).reverse());
    block.sheet(plan.faces[i][3] ?? plan.color, ...face.map(sheet));
  });
  for (const [a, b] of next) {
    const u = eaves[a][2], v = eaves[b][2];
    if (u > 0 || v > 0) block.sheet(wall, at(a, 0), ...u > 0 ? [at(a, u)] : [], ...v > 0 ? [at(b, v)] : [], at(b, 0));
    block.sheet(plan.color, at(a, u), sheet(a), sheet(b), at(b, v));
  }

  for (const [index, weights, color] of plan.patches ?? []) {
    const [a, b, c] = plan.faces[index].slice(0, 3).map(sheet);
    laid(color, PATCH, weights.map(([u, v]) => mix(a, b, c, u, v)));
  }

  const flashing = new Color(plan.color).lerp(new Color(TRIM), .32);
  for (const [i, j] of plan.caps ?? []) for (const face of faces) {
    if (!face.includes(i) || !face.includes(j)) continue;
    const a = sheet(i), b = sheet(j), c = sheet(face.find((p) => p !== i && p !== j));
    const run = b.map((q, k) => q - a[k]), arm = c.map((q, k) => q - a[k]);
    const dot = (p, q) => p.reduce((sum, w, k) => sum + w * q[k], 0);
    const depth = Math.sqrt(Math.max(0, dot(arm, arm) - dot(run, arm) ** 2 / dot(run, run)));
    const t = Math.min(.4, CAP_WIDTH / depth);
    laid(flashing, CAP, [a, b, mix(b, c, c, 1 - t, t), mix(a, c, c, 1 - t, t)]);
  }
}
