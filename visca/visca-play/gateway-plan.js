// Upper gate, reconstructed from ratios measured on VSU_main_gate_2025.JPG and
// scaled to the surveyed 24.4 m between pylon centres. Not as-built dimensions.
// Local x runs along the gate, y up from its grade, +z back to the highway.
// Plain data, shared by the drawn gate and the Walk colliders.
export const GATEWAY = Object.freeze({
  pylon: Object.freeze({ x: 12.2, plinth: 1.6, bottom: 1.48, top: 1.34, base: 1.7, height: 8.52, rise: .45 }),
  cutouts: Object.freeze([8.38, 9.14]),
  portal: Object.freeze({ half: 2.1, height: 6.08 }),
  lintel: 4.26,
  post: 7.52,
  outerPost: 9.63,
  rails: Object.freeze([2.1, 3.24]),
  sign: Object.freeze({ y: .92, z: 3.85, width: 3.6, height: 1.32 }),
  medallion: Object.freeze({ y: 4.1, z: .335, radius: .62 }),
  leaves: Object.freeze({ x: Object.freeze([2.28, 7.52]), z: -1.6, length: 2.65 }),
  fence: Object.freeze({ x: 14.55, z: -1, bay: 2.2, bays: 2 }),
});

const { pylon, portal, sign, post, outerPost, leaves, fence } = GATEWAY;
const start = fence.x - fence.bay / 2, end = start + fence.bay * fence.bays + .14;

// Solid parts at walking height: [x, z, half width, half depth], or
// [x, z, radius] for the round pylon plinths.
export const GATEWAY_SOLIDS = Object.freeze([
  [0, 0, portal.half, .47], [0, sign.z, sign.width / 2 + .05, .21],
  ...[-1, 1].flatMap((s) => [
    [s * pylon.x, 0, pylon.plinth],
    [s * post, 0, .16, .23], [s * outerPost, 0, .16, .23],
    ...leaves.x.map((x) => [s * x, leaves.z, .04, leaves.length / 2]),
    [s * (start + end) / 2, fence.z, (end - start) / 2, .15],
  ]),
]);
