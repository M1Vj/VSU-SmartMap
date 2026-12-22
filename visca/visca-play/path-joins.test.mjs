import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { canStand } from './motion.js';
import { structures, contains, inField, inPond } from './sites.js';
import { shelters } from './survey.js';
import { collisionRings, lowerTrees } from './walk-sites.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { buildWorld, ground }, { sidewalks, extraPaths, campusRoutes }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./paths.js'),
]);
hooks.deregister();

const snapshotRoads = JSON.stringify(VSU_ROADS);
const snapshotRoutes = JSON.stringify(campusRoutes);
const scene = new T.Scene();
buildWorld(scene);
const mesh = scene.getObjectByName('Visca roads, walks and athletic ovals');
const { attributes, index } = mesh.geometry;

const halfWidth = r =>
  (r.width ?? (r.kind === 'walkway' ? 2.5 : r.kind === 'highway' ? 10 : r.kind === 'avenue' ? 7.4 : 5.4)) / 2;

function hits(x, z) {
  const ray = new T.Raycaster(new T.Vector3(x, 1000, z), new T.Vector3(0, -1, 0));
  return ray.intersectObject(mesh).map(h => Math.round((h.point.y - ground(x, z)) * 1000));
}

function polylineSpans(pts) {
  return pts.slice(1).map(([u, v], i) => {
    const [x, z] = pts[i], dx = u - x, dz = v - z, len2 = dx * dx + dz * dz;
    return { x, z, dx, dz, len2, len: Math.sqrt(len2) || 1 };
  });
}

function sideDistance(spans, x, z) {
  let bestD2 = Infinity, bestRdot = 0;
  for (const s of spans) {
    const t = Math.min(1, Math.max(0, ((x - s.x) * s.dx + (z - s.z) * s.dz) / (s.len2 || 1)));
    const ex = x - s.x - t * s.dx, ez = z - s.z - t * s.dz, d2 = ex * ex + ez * ez;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestRdot = (-s.dz * ex + s.dx * ez) / s.len;
    }
  }
  return { d: Math.sqrt(bestD2), rdot: bestRdot };
}

function segSegDist(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const ptSeg = (p, u, v) => {
    const dx = v[0] - u[0], dz = v[1] - u[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dz) / l2));
    return Math.hypot(p[0] - u[0] - t * dx, p[1] - u[1] - t * dz);
  };
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b));
}

function connectedComponents(routes) {
  const boxes = routes.map(r => {
    const xs = r.pts.map(p => p[0]), zs = r.pts.map(p => p[1]), rad = halfWidth(r);
    return { r, rad, x0: Math.min(...xs) - rad, x1: Math.max(...xs) + rad, z0: Math.min(...zs) - rad, z1: Math.max(...zs) + rad };
  });
  const parent = routes.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < boxes.length; i++) {
    const A = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const B = boxes[j];
      if (A.x1 < B.x0 - .05 || B.x1 < A.x0 - .05 || A.z1 < B.z0 - .05 || B.z1 < A.z0 - .05) continue;
      let touch = false;
      for (let u = 1; u < A.r.pts.length && !touch; u++) {
        for (let v = 1; v < B.r.pts.length && !touch; v++) {
          if (segSegDist(A.r.pts[u - 1], A.r.pts[u], B.r.pts[v - 1], B.r.pts[v]) <= A.rad + B.rad + .05) {
            touch = true;
          }
        }
      }
      if (touch) parent[find(i)] = find(j);
    }
  }
  const comps = new Map();
  for (let i = 0; i < routes.length; i++) {
    const root = find(i);
    if (!comps.has(root)) comps.set(root, new Set());
    comps.get(root).add(routes[i].id);
  }
  return [...comps.values()].sort((a, b) => b.size - a.size);
}

test('surveyed roads, OSM IDs, sidewalk count, and walkability invariants remain intact', () => {
  assert.equal(VSU_ROADS.length, 176);
  assert.equal(JSON.stringify(VSU_ROADS), snapshotRoads);
  assert.equal(JSON.stringify(campusRoutes), snapshotRoutes);
  assert.deepEqual(
    sidewalks.map(s => s.id).sort(),
    ['side-r-165566789--1', 'side-r-165566789-1', 'side-r-360354745-1', 'side-r-735397704-1'],
  );
  assert.equal(campusRoutes.length, VSU_ROADS.length + sidewalks.length + extraPaths.length);
  assert.equal(new Set(campusRoutes.map(r => r.id)).size, campusRoutes.length);
  for (let i = 0; i < VSU_ROADS.length; i++) {
    assert.strictEqual(campusRoutes[i], VSU_ROADS[i]);
  }
  for (const route of extraPaths) {
    assert.ok(Number.isFinite(route.width) && route.width >= 1, route.id + ' width');
    for (let i = 1; i < route.pts.length; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 8);
      for (let k = 0; k <= n; k++) {
        assert.ok(canStand(ax + (bx - ax) * k / n, az + (bz - az) * k / n), route.id);
      }
    }
  }
});

test('detached Lago-Lago bridge sidewalks and exposed highway sidewalk ends join seamlessly', () => {
  const [main] = connectedComponents(campusRoutes);
  for (const s of sidewalks) {
    assert.ok(main.has(s.id), s.id + ' detached from main component');
  }
  const expectedJoins = [
    'side-join-r-1001449809-1',
    'side-join-r-1001449809--1',
    'side-join-r-735397704-start',
    'side-join-r-165566789-1-end',
    'side-join-r-165566789--1-end',
  ];
  for (const id of expectedJoins) {
    const route = extraPaths.find(r => r.id === id);
    assert.ok(route, 'missing ' + id);
    for (let i = 1; i < route.pts.length; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
      const n = Math.max(4, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        assert.ok(hits(x, z).length > 0, `grass gap on ${id} at [${x.toFixed(2)}, ${z.toFixed(2)}]`);
      }
    }
  }
});

test('real dropped walkway connector stubs are recovered while trapped building orphans stay absent', () => {
  for (const [id, x, z] of [
    ['sm-695-30', -115.15, -372.5],
    ['sm-711-10', -25.05, -19.2],
    ['sm-726-43', 12.3, 41.5],
    ['sm-813-49', 238.65, 221.55],
    ['sm-835-0', 270.75, -265.1],
    ['sm-896-0', 307.55, 194.55],
    ['sm-1028-14', 522.7, -167.6],
    ['sm-1050-90', 548.1, 69.0],
    ['sm-1087-57', 663.1, 148.3],
    ['sm-1088-48', 675.4, 132.75],
  ]) {
    assert.ok(extraPaths.some(r => r.id === id), 'missing recovered stub ' + id);
    const h = hits(x, z);
    assert.ok(h.includes(14), `recovered stub ${id} missed pavement at [${x}, ${z}]: ${JSON.stringify(h)}`);
  }
  for (const orphan of ['sm-857-4', 'sm-879-26', 'sm-326-16', 'sm-341-7']) {
    assert.equal(extraPaths.some(r => r.id === orphan), false, 'unexpected orphan ' + orphan);
  }
});

test('divided-highway median, sidewalk double-paving, and parallel offset road slivers are removed', () => {
  const west = polylineSpans(VSU_ROADS.find(r => r.id === 'r-735397704').pts);
  const east = polylineSpans([
    ...VSU_ROADS.find(r => r.id === 'r-360354745').pts,
    ...VSU_ROADS.find(r => r.id === 'r-245729469').pts.slice(1),
  ]);
  for (const route of extraPaths) {
    for (let i = 1; i < route.pts.length; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * 2));
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        const w = sideDistance(west, x, z), e = sideDistance(east, x, z);
        assert.equal(w.rdot < 0 && e.rdot < 0 && w.d > 4.6 && e.d > 4.6 && w.d + e.d < 28, false,
          `median paving on ${route.id} at [${x.toFixed(1)}, ${z.toFixed(1)}]`);
      }
    }
  }
  // Tree-row median points must remain unpaved grass on the rendered mesh.
  for (const [x, z] of [[-128.75, -213.1], [39.7, 64.45], [186.7, 177.65], [270.95, 198.5], [320.35, 210.9]]) {
    assert.deepEqual(hits(x, z), [], `expected unpaved median at [${x}, ${z}]`);
  }
  // Parallel SmartMap sidewalk duplicates are suppressed.
  for (const dup of ['sm-942-0', 'sm-950-0', 'sm-956-0', 'sm-964-0', 'sm-967-0', 'sm-970-0']) {
    assert.equal(extraPaths.some(r => r.id === dup), false, 'duplicate sidewalk ' + dup);
  }
  // Zero parallel deck-overlapping walk=0 slivers alongside non-walkway VSU_ROADS.
  const roadSpans = VSU_ROADS.filter(r => r.kind !== 'walkway').flatMap(r => {
    const w = halfWidth(r);
    return polylineSpans(r.pts).map(s => ({ ...s, w, id: r.id }));
  });
  let overlapMetres = 0;
  for (const r of extraPaths) {
    if (!r.id.startsWith('sm-') || r.id.startsWith('sm-join-') || r.kind !== 'service') continue;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len, n = Math.max(1, Math.ceil(len / .25));
      for (let k = 0; k < n; k++) {
        const x = ax + dx * (k + .5) / n, z = az + dz * (k + .5) / n;
        for (const s of roadSpans) {
          const rt = ((x - s.x) * s.dx + (z - s.z) * s.dz) / (s.len2 || 1);
          if (rt <= 0 || rt >= 1) continue;
          if (Math.abs((ux * s.dx + uz * s.dz) / s.len) <= .9) continue;
          if (Math.hypot(x - s.x - rt * s.dx, z - s.z - rt * s.dz) < s.w + 1.65) {
            overlapMetres += len / n;
            break;
          }
        }
      }
    }
  }
  assert.equal(overlapMetres, 0);
  // Geometry budget stays strictly below baseline ed0d7c9 (12,366,791 bytes / 146,988 tris).
  const bytes = Object.values(attributes).reduce((sum, a) => sum + a.array.byteLength, index.array.byteLength);
  assert.ok(bytes <= 12366791, `geometry grew past baseline: ${bytes}`);
  assert.ok(index.count / 3 <= 146988, `triangles grew past baseline: ${index.count / 3}`);
});

test('exterior wall-graze splits and suppressed-neighbor side paths reconnect continuously', () => {
  for (const [label, ids, probe] of [
    ['VISCA Market south walk', ['sm-846-0', 'sm-853-0'], [278.9, 234.5]],
    ['Coop Store NE bypass', ['sm-905-70'], [296.8, 238.7]],
    ['CAS East walk', ['sm-1027-0'], [519.25, -247.3]],
    ['Blue Hall East corner', ['sm-261-0', 'sm-272-0'], [168.18, -298.98]],
    ['IHK south corridor', ['sm-1017-0', 'sm-1025-0'], [515.6, 90.65]],
    ['CET south T-junction', ['sm-952-0', 'sm-929-0', 'sm-938-46'], [326.98, -335.37]],
  ]) {
    for (const id of ids) assert.ok(extraPaths.some(r => r.id === id), `${label}: missing ${id}`);
    assert.ok(hits(...probe).includes(14), `${label}: raycast miss at ${JSON.stringify(probe)}`);
  }
  // CAS East should be merged into a single unbroken route rather than split at sm-1027-10.
  assert.equal(extraPaths.some(r => r.id === 'sm-1027-10'), false);

  for (const id of ['sm-join-753-0', 'sm-join-774-1', 'sm-join-828-1', 'sm-join-1093-0']) {
    const route = extraPaths.find(r => r.id === id);
    assert.ok(route, 'missing reconnection join ' + id);
    const [a, b] = route.pts;
    for (let k = 0; k <= 6; k++) {
      const x = a[0] + (b[0] - a[0]) * k / 6, z = a[1] + (b[1] - a[1]) * k / 6;
      assert.ok(hits(x, z).length > 0, `gap on ${id} at [${x.toFixed(2)}, ${z.toFixed(2)}]`);
    }
  }
});

test('no join crosses restricted parcels/creeks/trees and no sidewalk or SmartMap deck intrudes into buildings', () => {
  const restrictedZones = VSU_ZONES.filter(z => ['court', 'pool', 'oval', 'lower-oval'].includes(z.kind));
  const creekSpans = VSU_ZONES.filter(z => z.kind === 'creek').flatMap(z => polylineSpans(z.pts));
  const treePts = lowerTrees.map(([e, s, t]) => e.at(s, t));

  for (const route of extraPaths) {
    if (!route.id.startsWith('side-join-') && !route.id.startsWith('sm-join-')) continue;
    const [sx, sz] = route.pts[0];
    const startField = inField(sx, sz), startPond = inPond(sx, sz);
    const startZone = restrictedZones.some(z => contains(z.pts, sx, sz));
    const startCreek = sideDistance(creekSpans, sx, sz).d < 2.6;
    for (let i = 1; i < route.pts.length; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 8);
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        if (!startField) assert.equal(inField(x, z), false, `${route.id} entered field`);
        if (!startPond) assert.equal(inPond(x, z), false, `${route.id} entered pond`);
        if (!startZone) assert.equal(restrictedZones.some(r => contains(r.pts, x, z)), false, `${route.id} entered zone`);
        if (!startCreek) assert.ok(sideDistance(creekSpans, x, z).d >= 2.6, `${route.id} too close to creek`);
        for (const [tx, tz] of treePts) {
          assert.ok(Math.hypot(x - tx, z - tz) - route.width / 2 > .8, `${route.id} crowded lowerTree`);
        }
      }
    }
  }

  // Deeply building-blocked edges must NOT be synthetically bridged across interiors.
  assert.equal(extraPaths.some(r => r.id.startsWith('sm-366-')), false, 'sm-366 crosses Coop Store interior');
  assert.equal(extraPaths.some(r => r.id === 'sm-join-878-1'), false, 'sm-878 pinch is only 0.71 m wide');

  // Solid building deck clearance across all sidewalks, side-joins, sm-*, and sm-join-*.
  const solidBldgs = structures.filter(s => !shelters[s.id]).flatMap(collisionRings).map(b => {
    const xs = b.pts.map(p => p[0]), zs = b.pts.map(p => p[1]);
    return { id: b.id, pts: b.pts, x0: Math.min(...xs) - 4, x1: Math.max(...xs) + 4, z0: Math.min(...zs) - 4, z1: Math.max(...zs) + 4 };
  });
  const minBldgDist = (x, z) => {
    let best = Infinity;
    for (const b of solidBldgs) {
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
      if (contains(b.pts, x, z)) return 0;
      for (let i = 0, j = b.pts.length - 1; i < b.pts.length; j = i++) {
        const [ax, az] = b.pts[j], [bx, bz] = b.pts[i], dx = bx - ax, dz = bz - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
        if (d < best) best = d;
      }
    }
    return best;
  };
  for (const route of [...sidewalks, ...extraPaths.filter(r => r.id.startsWith('sm-') || r.id.startsWith('side-join-'))]) {
    const half = route.width / 2;
    for (let i = 1; i < route.pts.length; i++) {
      const [ax, az] = route.pts[i - 1], [bx, bz] = route.pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * 4));
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        const d = minBldgDist(x, z);
        assert.ok(half - d <= .005, `${route.id} deck intrudes ${(half - d).toFixed(3)} m at [${x.toFixed(1)}, ${z.toFixed(1)}]`);
      }
    }
  }
});
