import test from 'node:test';
import assert from 'node:assert/strict';
import { canStand, move, nearestOpen } from './motion.js';
import { createMapEngine, focusFromMap, xzToLatLng } from './map-controls.js';
import { campusRoutes } from './paths.js';
import { solidFootprints } from './sites.js';

// Spots between neighbouring mapped buildings whose only gaps are narrower
// than a walker. Found by flooding the whole campus at 0.5 m.
const POCKETS = [[14, 211.5], [-307.5, 226], [-364, -488.5], [-70.5, 205.5],
  [-236, 353], [-233.5, 56.5], [-510.5, -98], [-232, 55.5]];

function enterWalk(x, z) {
  const engine = createMapEngine();
  engine.init({ ...xzToLatLng({ x, z }), mpp: .3, reducedMotion: true });
  assert.ok(engine.toggleWalk(true).active);
  return engine.getState().walkPlayer;
}

// Every place a walker can reach from here, up to a limit in square metres.
function reach({ x, z }, limit = 150) {
  const seen = new Set(['0,0']), queue = [[0, 0]];
  for (const [i, j] of queue) {
    if (queue.length / 4 >= limit) break;
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const key = `${u},${v}`;
      if (seen.has(key) || !canStand(x + u / 2, z + v / 2)) continue;
      seen.add(key);
      queue.push([u, v]);
    }
  }
  return queue.length / 4;
}

function farthestWalk({ x, z }) {
  return Math.max(...Array.from({ length: 24 }, (_, k) => {
    const p = { x, z, vx: 0, vz: 0, yaw: 0, air: 0, vy: 0, speed: 0 }, a = k * Math.PI / 12;
    for (let t = 0; t < 180; t++) move(p, { x: Math.cos(a), z: Math.sin(a) }, 1 / 60);
    return Math.hypot(p.x - x, p.z - z);
  }));
}

test('the listed gaps really are sealed', () => {
  for (const [x, z] of POCKETS) {
    assert.ok(canStand(x, z), `${x},${z} is open ground`);
    assert.ok(reach({ x, z }) < 20, `${x},${z} has a way out`);
  }
});

test('starting Walk over a sealed gap puts the walker outside it, close by', () => {
  for (const [x, z] of POCKETS) {
    const player = enterWalk(x, z);
    assert.ok(canStand(player.x, player.z));
    assert.ok(reach(player) >= 150, `${x},${z} leaves the walker trapped at ${player.x.toFixed(1)},${player.z.toFixed(1)}`);
    assert.ok(farthestWalk(player) > 8, `${x},${z} cannot walk away`);
    assert.ok(Math.hypot(player.x - x, player.z - z) < 25, `${x},${z} moved too far`);
  }
});

test('Walk preserves open starts and stays nearby in tight spaces along sampled paths and buildings', () => {
  const same = (x, z) => {
    const { lat, lng } = xzToLatLng({ x, z }), from = focusFromMap(lat, lng);
    const player = enterWalk(x, z), open = nearestOpen(from.x, from.z);
    const distance = Math.hypot(player.x - open.x, player.z - open.z);
    if (reach(open) < 20) {
      assert.ok(canStand(player.x, player.z), `${x},${z} is blocked`);
      assert.ok(distance < 25, `${x},${z} moved ${distance} m`);
      return 0;
    }
    assert.ok(distance < 1e-9, `${x},${z} moved`);
    return 1;
  };
  let paths = 0, buildings = 0;
  for (const { pts } of campusRoutes) paths += same(...pts[pts.length >> 1]);
  for (const { pts } of solidFootprints.filter((_, i) => i % 4 === 0))
    buildings += same(pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length);
  assert.ok(paths > 800 && buildings > 100, `${paths} paths, ${buildings} footprints`);
});
