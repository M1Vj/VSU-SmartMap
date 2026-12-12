import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

import {
  VSU_BUILDINGS,
  VSU_LANDMARKS,
  VSU_ZONES,
  getCoastlineX,
} from '../campus-3d-command/vsu_campus_data.js';

import {
  PLAYER_RADIUS,
  SPAWN_POINT,
  SPRINT_SPEED,
  WALK_SPEED,
  WORLD_BOUNDS,
  canStand,
  move,
  nearestOpen,
} from './motion.js';

function makePlayer(x = 24, z = -10) {
  return { x, z, vx: 0, vz: 0, yaw: 0, air: 0, vy: 0, speed: 0 };
}

function pointInPolygonRef(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distSegSqRef(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = lenSq > 0 ? ((px - ax) * dx + (pz - az) * dz) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

test('spawn (24, -10) is valid and nearestOpen preserves it', () => {
  assert.equal(SPAWN_POINT.x, 24);
  assert.equal(SPAWN_POINT.z, -10);
  assert.equal(canStand(24, -10), true);
  assert.deepEqual(nearestOpen(24, -10), { x: 24, z: -10 });
});

test('bounds cover entire mapped campus (all landmarks) and reject out-of-bounds / non-finite', () => {
  for (const lm of VSU_LANDMARKS) {
    const hw = Number.isFinite(lm.width) ? lm.width * 0.5 : 0;
    const hd = Number.isFinite(lm.depth) ? lm.depth * 0.5 : 0;
    assert.ok(
      lm.x - hw >= WORLD_BOUNDS.minX && lm.x + hw <= WORLD_BOUNDS.maxX,
      `landmark ${lm.id} X outside WORLD_BOUNDS`
    );
    assert.ok(
      lm.z - hd >= WORLD_BOUNDS.minZ && lm.z + hd <= WORLD_BOUNDS.maxZ,
      `landmark ${lm.id} Z outside WORLD_BOUNDS`
    );
    const open = nearestOpen(lm.x, lm.z);
    assert.equal(canStand(open.x, open.z), true, `nearestOpen failed for landmark ${lm.id}`);
  }

  assert.equal(canStand(WORLD_BOUNDS.maxX + 1, 0), false);
  assert.equal(canStand(WORLD_BOUNDS.minX - 1, 0), false);
  assert.equal(canStand(0, WORLD_BOUNDS.minZ - 1), false);
  assert.equal(canStand(0, WORLD_BOUNDS.maxZ + 1), false);
  assert.equal(canStand(Number.NaN, 0), false);
  assert.equal(canStand(0, Number.POSITIVE_INFINITY), false);

  const fallback = nearestOpen(Number.NaN, Number.NEGATIVE_INFINITY);
  assert.equal(canStand(fallback.x, fallback.z), true);
});

test('open fields, ovals, parks, gates, and concave courtyards are excluded from obstacles', () => {
  const openZoneIds = [
    'z-191787025', // VSU Athletic Oval
    'z-191787005', // Lower Oval
    'z-1056615892', // Upper Sportsfield
    'z-742370441', // VSU Eco-Park
    'z-191787003', // Japanese Garden
  ];
  for (const id of openZoneIds) {
    const zone = VSU_ZONES.find((z) => z.id === id);
    assert.ok(zone, `missing zone ${id}`);
    assert.equal(canStand(zone.cx, zone.cz), true, `open field/oval ${zone.name} should be walkable`);
  }

  // Centennial gates and PhilRootcrops central courtyard
  assert.equal(canStand(45.57, -21.98), false, 'Mapped gantry centre is a solid pylon');
  assert.equal(canStand(42.9,-26.21),true,'The left entrance stays passable');
  assert.equal(canStand(48.24,-17.75),true,'The right entrance stays passable');
  assert.equal(canStand(-40.5, 30.8), false, 'Lower gate centre is a solid pylon');
  assert.equal(canStand(185.9, -366.2), true, 'PhilRootcrops courtyard should be walkable');
});

test('coastline collision and ~0.5m radius clearance', () => {
  for (const z of [-400, -150, 0, 150, 400]) {
    const coastX = getCoastlineX(z);
    assert.equal(canStand(coastX - 10, z), false, `sea west of coastline at z=${z}`);
    assert.equal(canStand(coastX, z), false, `exact shoreline at z=${z}`);
    assert.equal(canStand(coastX + 0.25, z), false, `within 0.5m of shoreline at z=${z}`);
    assert.equal(canStand(coastX + 3.0, z), true, `dry beach east of shoreline at z=${z}`);
  }
});

test('building footprint collision + ~0.5m radius and grid index matches brute force', () => {
  // VSU Gymnasium west wall: [494.8, 92.1] -> [494.1, 166.1], at z=129.1 wall x ≈ 494.45
  const gym = VSU_BUILDINGS.find((b) => b.id === 'b-191787031');
  assert.ok(gym);
  assert.equal(canStand(gym.cx, gym.cz), false, 'inside Gymnasium');
  const wallX = 494.8 + ((129.1 - 92.1) / (166.1 - 92.1)) * (494.1 - 494.8);
  assert.equal(canStand(wallX - 0.25, 129.1), false, 'within 0.5m radius of Gymnasium wall');
  assert.equal(canStand(wallX - 0.75, 129.1), true, 'outside 0.5m radius of Gymnasium wall');

  // Verify grid-indexed canStand matches brute-force scan across 1,500 deterministic samples
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const samples = [];
  for (let i = 0; i < 1500; i += 1) {
    const x = -540 + rand() * 1360;
    const z = -540 + rand() * 1080;
    samples.push([x, z]);
  }

  for (const [x, z] of samples) {
    const coastX = getCoastlineX(z);
    if (x < coastX + 2.5) continue; // coastline tested separately
    let blockedRef = false;
    for (const b of solidFootprints) {
      if (pointInPolygonRef(x, z, b.pts)) {
        blockedRef = true;
        break;
      }
      for (let i = 0, j = b.pts.length - 1; i < b.pts.length; j = i++) {
        if (distSegSqRef(x, z, b.pts[j][0], b.pts[j][1], b.pts[i][0], b.pts[i][1]) <= PLAYER_RADIUS * PLAYER_RADIUS) {
          blockedRef = true;
          break;
        }
      }
      if (blockedRef) break;
    }
    assert.equal(canStand(x, z), !blockedRef, `grid mismatch at (${x.toFixed(2)}, ${z.toFixed(2)})`);
  }

  // Performance smoke check: 10,000 grid-indexed queries should complete quickly
  const t0 = performance.now();
  let hits = 0;
  for (let i = 0; i < 10000; i += 1) {
    const [x, z] = samples[i % samples.length];
    if (canStand(x, z)) hits += 1;
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(hits > 0);
  assert.ok(elapsedMs < 250, `expected 10k grid canStand calls < 250ms, got ${elapsedMs.toFixed(1)}ms`);
});

test('nearestOpen resolves inside buildings, sea, and out-of-bounds cleanly and closely', () => {
  // 1m inside VSU Gymnasium west wall -> should escape within ~2m
  const nearWall = nearestOpen(495.45, 129.1);
  assert.equal(canStand(nearWall.x, nearWall.z), true);
  assert.ok(Math.hypot(nearWall.x - 495.45, nearWall.z - 129.1) < 2.2);

  // Dead center of VSU Gymnasium (54m x 74m) -> should escape just outside nearest wall (~27.5m)
  const gymOut = nearestOpen(521.4, 129.4);
  assert.equal(canStand(gymOut.x, gymOut.z), true);
  assert.ok(Math.hypot(gymOut.x - 521.4, gymOut.z - 129.4) < 32);

  // Inside concave VSU Administration Building
  const adminOut = nearestOpen(513.5, -306.5);
  assert.equal(canStand(adminOut.x, adminOut.z), true);
  assert.ok(Math.hypot(adminOut.x - 513.5, adminOut.z - -306.5) < 30);

  // Deep in Camotes Sea -> snaps to globally closest dry shore just east of slanted coastline
  const coastX = getCoastlineX(0);
  const seaOut = nearestOpen(coastX - 80, 0);
  assert.equal(canStand(seaOut.x, seaOut.z), true);
  assert.ok(seaOut.x > getCoastlineX(seaOut.z) + PLAYER_RADIUS);
  assert.ok(seaOut.x < getCoastlineX(seaOut.z) + 5);
  assert.ok(Math.hypot(seaOut.x - (coastX - 80), seaOut.z - 0) <= 81);

  // Far out-of-bounds -> snaps inside bounds
  const farOut = nearestOpen(5000, 5000);
  assert.equal(canStand(farOut.x, farOut.z), true);
  assert.ok(farOut.x <= WORLD_BOUNDS.maxX && farOut.z <= WORLD_BOUNDS.maxZ);

  // Every single one of the 522 building centroids resolves to a valid close open spot
  for (const b of VSU_BUILDINGS) {
    const out = nearestOpen(b.cx, b.cz);
    assert.equal(canStand(out.x, out.z), true, `nearestOpen failed for building ${b.id}`);
    assert.ok(
      Math.hypot(out.x - b.cx, out.z - b.cz) < 60,
      `nearestOpen too far for building ${b.id}`
    );
  }
});

test('move: walk 7 m/s, sprint 16 m/s, normalized diagonal, smooth accel & braking, yaw = atan2(vx,vz)', () => {
  const dt = 1 / 60;
  const p = makePlayer(24, -10);

  // Single frame from rest: smooth acceleration (does not instantly snap to 7 m/s)
  const ret = move(p, { x: 0, z: 1, sprint: false, jump: false }, dt);
  assert.equal(ret, p, 'move should mutate player in place');
  assert.ok(p.speed > 0.2 && p.speed < WALK_SPEED * 0.5, `expected smooth ramp, got ${p.speed}`);
  assert.ok(Math.abs(p.yaw - 0) < 1e-6, 'moving +Z should face yaw 0');

  // Ramp to steady walk speed (7 m/s)
  for (let i = 0; i < 60; i += 1) {
    move(p, { x: 0, z: 1, sprint: false, jump: false }, dt);
  }
  assert.ok(Math.abs(p.speed - WALK_SPEED) < 0.05, `expected walk ~7 m/s, got ${p.speed}`);
  assert.ok(Math.abs(p.yaw - Math.atan2(p.vx, p.vz)) < 1e-6);

  // Diagonal walk normalized (still ~7 m/s, yaw = +pi/4)
  const pd = makePlayer(604.6, 134.3); // Open athletic oval
  for (let i = 0; i < 80; i += 1) {
    move(pd, { x: 1, z: 1, sprint: false, jump: false }, dt);
  }
  assert.ok(Math.abs(pd.speed - WALK_SPEED) < 0.05, `expected normalized diagonal ~7, got ${pd.speed}`);
  assert.ok(Math.abs(pd.yaw - Math.PI / 4) < 1e-3, `expected yaw pi/4, got ${pd.yaw}`);

  // Diagonal sprint normalized (reaches ~16 m/s, not 16*sqrt(2))
  for (let i = 0; i < 80; i += 1) {
    move(pd, { x: 1, z: -1, sprint: true, jump: false }, dt);
  }
  assert.ok(Math.abs(pd.speed - SPRINT_SPEED) < 0.08, `expected diagonal sprint ~16, got ${pd.speed}`);
  assert.ok(Math.abs(pd.yaw - Math.atan2(pd.vx, pd.vz)) < 1e-6);

  // Smooth braking when input released, preserving yaw
  const yawBeforeStop = pd.yaw;
  move(pd, { x: 0, z: 0, sprint: false, jump: false }, dt);
  assert.ok(pd.speed > 5 && pd.speed < SPRINT_SPEED, `expected gradual braking, got ${pd.speed}`);
  for (let i = 0; i < 90; i += 1) {
    move(pd, { x: 0, z: 0, sprint: false, jump: false }, dt);
  }
  assert.equal(pd.speed, 0);
  assert.equal(pd.vx, 0);
  assert.equal(pd.vz, 0);
  assert.ok(Math.abs(pd.yaw - yawBeforeStop) < 1e-6, 'yaw preserved at rest');

  // Cardinal yaw checks (+X -> +pi/2, -X -> -pi/2, -Z -> pi)
  const py = makePlayer(604.6, 134.3);
  move(py, { x: 1, z: 0, sprint: false, jump: false }, dt);
  assert.ok(Math.abs(py.yaw - Math.PI / 2) < 1e-6);
  const py2 = makePlayer(604.6, 134.3);
  move(py2, { x: -1, z: 0, sprint: false, jump: false }, dt);
  assert.ok(Math.abs(py2.yaw - -Math.PI / 2) < 1e-6);
  const py3 = makePlayer(604.6, 134.3);
  move(py3, { x: 0, z: -1, sprint: false, jump: false }, dt);
  assert.ok(Math.abs(Math.abs(py3.yaw) - Math.PI) < 1e-6);
});

test('jump one-shot, apex height, clean landing, no double-jump, no auto-rejump while held', () => {
  const dt = 1 / 60;
  const p = makePlayer(24, -10);

  // Trigger jump and keep jump=true held across entire arc + post-landing
  let maxAir = 0;
  let landedFrame = -1;
  for (let frame = 0; frame < 120; frame += 1) {
    move(p, { x: 0, z: 0, sprint: false, jump: true }, dt);
    assert.ok(p.air >= 0, 'air must never go negative');
    if (p.air > maxAir) maxAir = p.air;
    if (frame > 5 && p.air === 0 && landedFrame === -1) {
      landedFrame = frame;
    }
    if (landedFrame !== -1 && frame > landedFrame) {
      assert.equal(p.air, 0, 'holding jump=true must not auto-rejump after landing');
      assert.equal(p.vy, 0);
    }
  }

  assert.ok(maxAir > 1.0 && maxAir < 3.0, `expected realistic jump apex, got ${maxAir.toFixed(3)}m`);
  assert.ok(landedFrame > 20 && landedFrame < 80, `expected landing within ~0.75s, got frame ${landedFrame}`);
  assert.equal(p.air, 0);
  assert.equal(p.vy, 0);

  // Release jump then press again -> second jump triggers cleanly
  move(p, { x: 0, z: 0, sprint: false, jump: false }, dt);
  move(p, { x: 0, z: 0, sprint: false, jump: true }, dt);
  assert.ok(p.air > 0 && p.vy > 0, 'second jump after release should launch');
});

test('wall sliding along straight and oblique walls + convex corner wrap', () => {
  const dt = 1 / 60;

  // 1. Slide along VSU Gymnasium west wall (runs nearly N-S around x ≈ 494.45, z ∈ [92.1, 166.1])
  const p = makePlayer(492.5, 110);
  const startZ = p.z;
  for (let i = 0; i < 90; i += 1) {
    move(p, { x: 1, z: 1, sprint: false, jump: false }, dt);
    assert.equal(canStand(p.x, p.z), true, `penetrated wall on frame ${i}`);
  }
  assert.ok(p.x < 494.5, `should stay west of Gym wall, got x=${p.x}`);
  assert.ok(p.z - startZ > 5.0, `should slide south along Gym wall, moved dz=${p.z - startZ}`);

  // 2. Slide along oblique building b-246194717 near spawn: edge [32.5,22]->[44.2,15.4] (NW face)
  const po = makePlayer(35.0, 16.0);
  const startOx = po.x;
  for (let i = 0; i < 70; i += 1) {
    move(po, { x: 1, z: 0.2, sprint: false, jump: false }, dt);
    assert.equal(canStand(po.x, po.z), true, `penetrated oblique wall on frame ${i}`);
  }
  assert.ok(po.x - startOx > 4.0, `should slide along oblique wall, dx=${po.x - startOx}`);

  // 3. Convex corner wrap around Gymnasium NW corner [494.8, 92.1]
  const pc = makePlayer(493.2, 95.0);
  for (let i = 0; i < 90; i += 1) {
    move(pc, { x: 0.8, z: -1, sprint: false, jump: false }, dt);
    assert.equal(canStand(pc.x, pc.z), true, `penetrated convex corner on frame ${i}`);
  }
  assert.ok(pc.z < 91.5, `should clear past convex corner northward, got z=${pc.z}`);
});

test('concave building corners resist penetration and snagging', () => {
  const dt = 1 / 60;
  // VSU Administration Building (b-191787027) has a deep concave notch near (503, -296)
  // Find a valid starting point just outside that concave corner and sprint straight into it
  const start = nearestOpen(497.5, -299.5);
  assert.equal(canStand(start.x, start.z), true);
  const p = makePlayer(start.x, start.z);

  for (let i = 0; i < 90; i += 1) {
    move(p, { x: 1, z: -0.6, sprint: true, jump: false }, dt);
    assert.equal(canStand(p.x, p.z), true, `entered concave corner on frame ${i}`);
  }
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
});

test('coastline sliding and world-boundary clamping', () => {
  const dt = 1 / 60;

  // Sprint southwest into Camotes Sea coastline near z = 0
  const coastX0 = getCoastlineX(0);
  const p = makePlayer(coastX0 + 6, 0);
  const startZ = p.z;
  for (let i = 0; i < 90; i += 1) {
    move(p, { x: -1, z: 1, sprint: true, jump: false }, dt);
    assert.equal(canStand(p.x, p.z), true, `entered sea on frame ${i}`);
    assert.ok(p.x > getCoastlineX(p.z) + PLAYER_RADIUS - 1e-6);
  }
  assert.ok(p.z - startZ > 6.0, `should slide south along shoreline, dz=${p.z - startZ}`);

  // Sprint east into WORLD_BOUNDS.maxX and slide north
  const pb = makePlayer(WORLD_BOUNDS.maxX - 2, 0);
  for (let i = 0; i < 60; i += 1) {
    move(pb, { x: 1, z: -1, sprint: true, jump: false }, dt);
    assert.equal(canStand(pb.x, pb.z), true);
    assert.ok(pb.x <= WORLD_BOUNDS.maxX);
  }
  assert.ok(pb.z < -5, 'should slide along east world boundary');
});

test('no tunneling at sprint speed or under large dt lag spikes', () => {
  // Small building b-1059336711 ("Parking") at (234.8, -62.1), area 26.9 m^2 (~5m across!)
  const small = VSU_BUILDINGS.find((b) => b.id === 'b-1059336711');
  assert.ok(small);
  const minX = Math.min(...small.pts.map((pt) => pt[0]));
  const maxX = Math.max(...small.pts.map((pt) => pt[0]));

  // Start just west of the small building and sprint east with huge dt = 0.5s (8m per call!)
  const start = nearestOpen(minX - 1.5, small.cz);
  const p = makePlayer(start.x, start.z);
  p.vx = SPRINT_SPEED;
  p.speed = SPRINT_SPEED;

  for (let i = 0; i < 4; i += 1) {
    move(p, { x: 1, z: 0, sprint: true, jump: false }, 0.5);
    assert.equal(canStand(p.x, p.z), true, `tunneled into small building on lag step ${i}`);
    // Should not have teleported cleanly through the building center along the exact line
    assert.ok(
      !(p.x > maxX && Math.abs(p.z - small.cz) < 0.5),
      `tunneled straight through thin building: (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`
    );
  }

  // Also test standard 1/60s sprinting directly into Gymnasium west wall
  const pg = makePlayer(490, 129.1);
  for (let i = 0; i < 120; i += 1) {
    move(pg, { x: 1, z: 0, sprint: true, jump: false }, 1 / 60);
    assert.equal(canStand(pg.x, pg.z), true);
    assert.ok(pg.x < 494.5, `tunneled through Gym wall at frame ${i}: x=${pg.x}`);
  }
});

test('defensive dt / missing input handling', () => {
  const p = makePlayer(24, -10);
  move(p, null, 0);
  assert.deepEqual(p, makePlayer(24, -10));
  move(p, {}, -0.05);
  assert.deepEqual(p, makePlayer(24, -10));
  move(p, {}, Number.NaN);
  assert.deepEqual(p, makePlayer(24, -10));
});

test('pure physics module has no Three.js or camera code', () => {
  const src = readFileSync(new URL('./motion.js', import.meta.url), 'utf8');
  assert.equal(/\bTHREE\b|from\s+['"]three['"]/i.test(src), false, 'must not reference Three.js');
  assert.equal(/\bcamera\b/i.test(src), false, 'must not contain camera code');
});
import {solidFootprints} from './sites.js';
