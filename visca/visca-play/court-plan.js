import { VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';

export const UPPER_COURTS_ZONE_ID = 'z-1056615892';


function makeFrame() {
  const zone = VSU_ZONES.find(z => z.id === UPPER_COURTS_ZONE_ID);
  if (!zone) throw new Error('Missing VSU_ZONES entry ' + UPPER_COURTS_ZONE_ID);
  const p0 = zone.pts[0];
  const p9 = zone.pts[9];
  const dx = p9[0] - p0[0], dz = p9[1] - p0[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  const vx = -uz, vz = ux;
  return {
    zone,
    origin: [p0[0], p0[1]],
    uAxis: [ux, uz],
    vAxis: [vx, vz],
    toXZ: (u, v) => [p0[0] + u * ux + v * vx, p0[1] + u * uz + v * vz],
    toUV: (x, z) => [(x - p0[0]) * ux + (z - p0[1]) * uz, (x - p0[0]) * vx + (z - p0[1]) * vz],
  };
}

export const FRAME = makeFrame();
// Perimeter & divider chain-link fence segments: [u0, v0, u1, v1, height, kind]
// Every SmartMap walkway spur & interior access node has a framed open gateway.
export const FENCE_RUNS = Object.freeze([
  // Bay 1 North perimeter (open at U 10.8..14.4 for sm-996 walkway)
  [0.45, 1.15, 10.8, 1.15, 3.2, 'outer'],
  [14.4, 1.15, 49.50, 1.15, 3.2, 'outer'],
  // Bay 1 West perimeter (open at V 33.2..36.8 for west road entry)
  [0.45, 1.15, 0.45, 33.2, 3.2, 'outer'],
  [0.45, 36.8, 0.45, 41.9, 3.2, 'outer'],
  // Bay 1 South-West step (connects West edge to Bay 2 West edge)
  [0.45, 41.9, 22.55, 41.9, 3.2, 'outer'],
  [22.55, 41.9, 22.55, 42.6, 3.2, 'outer'],
  // Bay 1 East perimeter (open at V 32.0..36.2 for sm-1006 walkway)
  [49.50, 1.15, 49.50, 32.0, 3.2, 'outer'],
  [49.50, 36.2, 49.50, 45.2, 3.2, 'outer'],
  // Taller green dividing fence between Basketball (Bay 1) & Volleyball (Bay 2)
  // Open passages at U 24.2..27.2 (west) and U 46.2..49.2 (east)
  [22.55, 42.6, 24.2, 42.6, 3.4, 'divider'],
  [27.2, 42.6, 46.2, 42.6, 3.4, 'divider'],
  // Bay 2 North-East exposed perimeter (clear of r-191787044 road rim)
  [49.50, 45.2, 69.60, 45.2, 2.6, 'outer'],
  // Bay 2 West perimeter & South-West step to Bay 3
  [22.55, 42.6, 22.55, 77.0, 2.6, 'outer'],
  [22.55, 77.0, 45.35, 77.0, 2.6, 'outer'],
  // Bay 2 East perimeter (open at V 52.2..55.8 for sm-1031 walkway)
  [69.60, 45.2, 69.60, 52.2, 2.6, 'outer'],
  [69.60, 55.8, 69.60, 77.0, 2.6, 'outer'],
  // Taller green dividing fence between Volleyball (Bay 2) & Sepak Takraw (Bay 3)
  // Open passage at U 59.2..62.8 aligned with SmartMap seed node 1fc4c634 (61.0, 77.3)
  [45.35, 77.0, 59.2, 77.0, 3.2, 'divider'],
  [62.8, 77.0, 69.60, 77.0, 3.2, 'divider'],
  // Bay 3 West, South, East perimeter (East open at V 97.5..101.1 aligned with 75f006e9)
  [45.35, 77.0, 45.35, 109.05, 2.6, 'outer'],
  [45.35, 109.05, 69.60, 109.05, 2.6, 'outer'],
  [69.60, 77.0, 69.60, 97.5, 2.6, 'outer'],
  [69.60, 101.1, 69.60, 109.05, 2.6, 'outer'],
]);

// Low dark green metal rail on diamond mesh inside the Volleyball bay.
export const LOW_RAIL_RUNS = Object.freeze([
  // Center divider rail between Volleyball V1 & V2 (wide walkways open at north & south ends)
  [46.5, 49.0, 46.5, 72.6, 1.15],
  // East spectator rail bordering V2 (open at V 51.6..56.4 for sm-1031 entry)
  [66.8, 47.4, 66.8, 51.6, 1.15],
  [66.8, 56.4, 66.8, 74.2, 1.15],
]);

// Named access openings (gateways) verified to remain unobstructed.
export const ACCESS_GATES = Object.freeze([
  { id: 'bball-north-sm996', u: 12.6, v: 1.15, width: 3.6, axis: 'U' },
  { id: 'bball-west-entry', u: 0.45, v: 35.0, width: 3.6, axis: 'V' },
  { id: 'bball-east-sm1006', u: 49.50, v: 34.1, width: 4.2, axis: 'V' },
  { id: 'bball-vball-west', u: 25.7, v: 42.6, width: 3.0, axis: 'U' },
  { id: 'bball-vball-east', u: 47.7, v: 42.6, width: 3.0, axis: 'U' },
  { id: 'vball-east-sm1031', u: 69.60, v: 54.0, width: 3.6, axis: 'V' },
  { id: 'vball-sepak-1fc4', u: 61.0, v: 77.0, width: 3.6, axis: 'U' },
  { id: 'sepak-east-75f0', u: 69.60, v: 99.3, width: 3.6, axis: 'V' },
]);

// Tall dark floodlight poles beside the black-green chain-link perimeter.
// [id, u, v, aimU, aimV] — aim vector points horizontally into the adjacent court.
export const FLOOD_POLES = Object.freeze([
  { id: 'P1', u: 1.05, v: 13.0, aimU: 1, aimV: 0 },
  { id: 'P2', u: 1.05, v: 28.5, aimU: 1, aimV: 0 },
  { id: 'P3', u: 48.90, v: 13.0, aimU: -1, aimV: 0 },
  { id: 'P4', u: 48.90, v: 28.5, aimU: -1, aimV: 0 },
  { id: 'P5', u: 69.00, v: 48.5, aimU: -1, aimV: 0 },
  { id: 'P6', u: 69.00, v: 71.5, aimU: -1, aimV: 0 },
  { id: 'P7', u: 69.00, v: 92.5, aimU: -1, aimV: 0 },
  { id: 'P8', u: 23.15, v: 60.8, aimU: 1, aimV: 0 },
]);
