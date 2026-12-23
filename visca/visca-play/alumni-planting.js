// Planting beside the Balay Alumni name board, b-360085706. Traits come from
// observations of the undated VSU photo at
// https://www.vsu.edu.ph/gs/327-accommodation-events: a large leaning gray-brown
// trunk with high wispy leaves, leafy shrubs and a low rounded clump.
// PLACEMENT AND SPECIES INFERRED, not surveyed. The photo shows a trunk on both
// sides. Only the left one is built, because the canopy height map records no
// canopy to the right of the board. Tree height follows that map.
import * as THREE from 'three';
import {structures} from './sites.js';

// x runs along the front from its left corner, d is metres out from the wall.
export const ALUMNI_PLANTING = Object.freeze({
  id: 'b-360085706', site: 'balayAlumni', placement: 'inferred',
  source: 'https://www.vsu.edu.ph/gs/327-accommodation-events',
  tree: Object.freeze({x: .75, d: 2.5, height: 13, trunk: 10.6, spread: 2.4, turn: 3.3, lean: [-.05, .015], radius: 2.1}),
  // Clusters sit on the limb ends in the trunk's own x, y, z proportions, then
  // radius and half height. The first covers the leader and sets the mapped
  // height. Recheck that every limb end is enclosed after changing the turn.
  leaves: Object.freeze([
    [0, 1, 0, 1.2, 1.9], [-.38, .94, .22, 1.2, 1.3], [.42, .97, .06, 1.2, 1.3],
    [-.05, .98, -.38, 1.15, 1.25], [.06, .95, .36, 1.1, 1.2],
  ]),
  shrubs: Object.freeze([[-.55, 1.95, 1.05, .55], [-.45, 3.2, .85, .45]]),
  clump: Object.freeze([-.05, 2.95, .5, .36]),
});

export function alumniFrame() {
  const pts = structures.find(b => b.id === ALUMNI_PLANTING.id).pts.map(p => [...p]);
  const area = pts.reduce((sum, [x, z], i) => {
    const [u, v] = pts[(i + 1) % pts.length];
    return sum + x * v - u * z;
  }, 0);
  if (area < 0) pts.reverse();
  const [a, b] = [pts[10], pts[11]], width = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ux = (a[0] - b[0]) / width, uz = (a[1] - b[1]) / width;
  return {ux, uz, at: (x, d) => [b[0] + ux * x - uz * d, b[1] + uz * x + ux * d]};
}

// Runs after every other planting stage and never draws from the shared random
// sequence, so all other plants keep their places, order and colors.
export function plantAlumni({batch, ground, clear, addShadow, registerStem}) {
  const {tree, leaves, shrubs, clump, site, placement, source} = ALUMNI_PLANTING;
  const {at, ux, uz} = alumniFrame(), up = new THREE.Vector3(0, 1, 0);
  const add = (kind, x, y, z, turn, sx, sy, sz, color, tilt) => {
    const q = new THREE.Quaternion().setFromAxisAngle(up, turn);
    if (tilt) q.premultiply(tilt);
    batch.add(kind, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)), new THREE.Color(color));
  };
  const [x, z] = at(tree.x, tree.d);
  if (!clear(x, z, .5)) return null;

  const base = ground(x, z), [along, out] = tree.lean;
  const top = new THREE.Vector3(ux * along - uz * out, 1, uz * along + ux * out).normalize();
  const tilt = new THREE.Quaternion().setFromUnitVectors(up, top);
  add('trunk', x, base - .14, z, tree.turn, tree.spread, tree.trunk + .14, tree.spread, 0xb9aa98, tilt);
  const limbs = new THREE.Quaternion().setFromAxisAngle(up, tree.turn).premultiply(tilt);
  leaves.forEach(([lx, ly, lz, r, ry], i) => {
    const p = new THREE.Vector3(lx * tree.spread, ly * (tree.trunk + .14), lz * tree.spread).applyQuaternion(limbs);
    const y = i ? base - .14 + p.y : base + tree.height - .87 * ry;
    add('blob', x + p.x, y, z + p.z, i * 2.4, r, ry, r * .92, [0x8fb087, 0x7da078, 0x86a87a, 0x9ab68a, 0x769a74][i]);
  });
  addShadow(x, z, tree.radius);
  shrubs.forEach(([s, d, h, r], i) => {
    const [u, v] = at(s, d), size = h / 1.28;
    if (clear(u, v, r)) add('shrub', u, ground(u, v) + size * .56, v, 1.3 + i * 2.1, r, size, r, [0x86aa78, 0x9ab57c][i]);
  });
  const [s, d, h, r] = clump, [u, v] = at(s, d);
  if (clear(u, v, r)) add('blob', u, ground(u, v) + h * .5, v, .7, r, h / 1.74, r, 0x93b584);
  return registerStem({
    x, y: base - .14, z, groundY: base, stemKind: 'trunk', species: 'tall', H: tree.height, R: tree.radius,
    provenance: 'named_planting', subProvenance: 'balay_alumni_board_tree', meta: {site, placement, source},
  });
}
