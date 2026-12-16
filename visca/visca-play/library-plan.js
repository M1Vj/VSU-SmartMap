import { VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';

export const LIBRARY_ID = 'b-1052839759';
export const LIBRARY_FRONT_EDGE = 3;
export const LIBRARY_STEP_EDGE = 2;
export const LIBRARY_RIGHT_WING_EDGE = 1;
export const LIBRARY_WESTERN_BAY_EDGES = Object.freeze([5, 6, 7]);

function ringArea2(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    sum += ax * bz - bx * az;
  }
  return sum;
}

function makePlan() {
  const building = VSU_BUILDINGS.find(b => b.id === LIBRARY_ID);
  if (!building) throw new Error('Missing VSU_BUILDINGS entry ' + LIBRARY_ID);
  const ring = building.pts.map(([x, z]) => [x, z]);
  // Match THREE.ShapeUtils.isClockWise (area < 0 in XY -> reverse to CCW).
  if (ringArea2(ring) < 0) ring.reverse();

  // Primary SE front edge 3: ring[3] (NE step corner) -> ring[4] (SW front-left corner).
  // Reversed so u runs left-to-right (SW -> NE, fields left -> dorms right) as seen from SE.
  const e3Right = ring[LIBRARY_FRONT_EDGE];
  const e3Left = ring[(LIBRARY_FRONT_EDGE + 1) % ring.length];
  const dx = e3Right[0] - e3Left[0];
  const dz = e3Right[1] - e3Left[1];
  const edge3Width = Math.hypot(dx, dz);
  const rx = dx / edge3Width;
  const rz = dz / edge3Width;
  // Outward normal facing SE (+X, +Z) toward the foreground path and lawn.
  const ox = -rz;
  const oz = rx;
  const bearingDeg = ((Math.atan2(ox, -oz) * 180) / Math.PI + 360) % 360;

  const toXZ = (u, v) => [
    e3Left[0] + rx * u + ox * v,
    e3Left[1] + rz * u + oz * v,
  ];
  const toUV = (x, z) => {
    const px = x - e3Left[0];
    const pz = z - e3Left[1];
    return [px * rx + pz * rz, px * ox + pz * oz];
  };

  // Entrance centered on edge 3 near its step toward edge 1 (u = 20.03),
  // aligned with the foreground walkway inflection (sm-394-0 / sm-403-0 at u ≈ 14.64).
  const width = 10.4;
  const uCenter = 14.4;
  const uLeft = uCenter - width / 2;   // 9.20 m
  const uRight = uCenter + width / 2;  // 19.60 m
  const doorRecess = -2.45;
  const vestibuleBack = -2.90;
  const stairOuter = 1.40;
  const marqueeProjection = 1.78;
  const bladeFront = 1.22;
  const bladeHalfWidth = 1.80;

  const toEntryST = (x, z) => {
    const [u, v] = toUV(x, z);
    return [u - uCenter, v];
  };
  const fromEntryST = (s, t) => toXZ(uCenter + s, t);

  return Object.freeze({
    id: LIBRARY_ID,
    building,
    ring: Object.freeze(ring.map(p => Object.freeze(p))),
    edge3Width,
    origin: Object.freeze([e3Left[0], e3Left[1]]),
    right: Object.freeze([rx, rz]),
    out: Object.freeze([ox, oz]),
    bearingDeg,
    toXZ,
    toUV,
    entry: Object.freeze({
      edgeIndex: LIBRARY_FRONT_EDGE,
      width,
      uCenter,
      uLeft,
      uRight,
      doorRecess,
      vestibuleBack,
      stairOuter,
      marqueeProjection,
      bladeFront,
      bladeHalfWidth,
      approachVector: Object.freeze([ox, oz]),
      center: Object.freeze(toXZ(uCenter, 0)),
      leftCorner: Object.freeze(toXZ(uLeft, 0)),
      rightCorner: Object.freeze(toXZ(uRight, 0)),
      doorCenter: Object.freeze(toXZ(uCenter, doorRecess)),
      stairOuterCenter: Object.freeze(toXZ(uCenter, stairOuter)),
      stairOuterLeft: Object.freeze(toXZ(uLeft, stairOuter)),
      stairOuterRight: Object.freeze(toXZ(uRight, stairOuter)),
      toST: toEntryST,
      fromST: fromEntryST,
    }),
    roof: Object.freeze({
      splitU: 18.6,
      lowerOffset: 2.85,
      lowerSlope: 0.085,
      upperOffset: 4.90,
      upperSlope: -0.235,
    }),
  });
}

export const LIBRARY_PLAN = makePlan();

// Ground-fitted floor datum and entrance stair geometry on the SE facade.
export function libraryFloor(ground) {
  const { stairOuterLeft, stairOuterRight } = LIBRARY_PLAN.entry;
  const e1Right = LIBRARY_PLAN.ring[LIBRARY_RIGHT_WING_EDGE];
  return Math.max(
    ground(stairOuterLeft[0], stairOuterLeft[1]),
    ground(stairOuterRight[0], stairOuterRight[1]),
    ground(e1Right[0], e1Right[1]),
  ) + 0.38;
}

export function libraryStairMetrics(ground) {
  const floor = libraryFloor(ground);
  const { stairOuterLeft, stairOuterRight, stairOuter } = LIBRARY_PLAN.entry;
  const gLeft = ground(stairOuterLeft[0], stairOuterLeft[1]);
  const gRight = ground(stairOuterRight[0], stairOuterRight[1]);
  const rise = floor - Math.min(gLeft, gRight);
  const steps = Math.max(1, Math.ceil(rise / 0.17));
  const run = 0.32;
  const riser = rise / steps;
  const landingV = stairOuter - steps * run;
  return { floor, rise, steps, run, riser, outerV: stairOuter, landingV, gLeft, gRight };
}
