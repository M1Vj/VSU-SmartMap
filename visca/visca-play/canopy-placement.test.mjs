import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  VSU_BUILDINGS, VSU_ROADS, VSU_ZONES, VSU_LANDMARKS, getCoastlineX,
} from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { structures, VSU_GATES, contains, inField, inPond, inWood } from './sites.js';
import { trees as surveyTrees, rows, fields, woods, ponds } from './survey.js';
import { exactTrees, treePoints, surveyComparison } from './tree-points.js';
import { crownHeight } from './crowns.js';
import {
  lowerTrees, sunflower, waling, hostel, stage, lobby, corner, porch, training,
  service, student, court, chapel, grad, hotel, fastWalk,
} from './walk-sites.js';
import { tour, streetView, alternateViews } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { buildScenery }, { buildForecourts }, { buildTerraces }, { UPPER_COURTS_SPEC }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./scenery.js'),
  import('./forecourts.js'),
  import('./terraces.js'),
  import('./upper-courts.js'),
]);
hooks.deregister();

const snapshot = () => JSON.stringify([
  VSU_BUILDINGS, VSU_ROADS, VSU_ZONES, campusRoutes, exactTrees, treePoints, surveyTrees, rows, fields, woods, ponds,
]);
const before = snapshot();

const t0 = performance.now();
const scene = new T.Scene();
const scenery = buildScenery(scene, ground);
const buildMs = performance.now() - t0;
scene.updateMatrixWorld(true);

const foreScene = new T.Scene();
buildForecourts(foreScene, ground);
buildTerraces(foreScene, ground);
foreScene.updateMatrixWorld(true);
const surfaceMeshes = foreScene.children;

const mat4 = new T.Matrix4();
const pos = new T.Vector3();
const quat = new T.Quaternion();
const scale = new T.Vector3();
const byKind = {};
let instancedDrawCalls = 0;
let totalInstancedTris = 0;

scenery.group.traverse((o) => {
  if (!o.isInstancedMesh || !o.name.startsWith('scenery:')) return;
  instancedDrawCalls++;
  const kind = o.name.split(':')[1].split('|')[0];
  const g = o.geometry;
  const trisPer = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  totalInstancedTris += trisPer * o.count;
  if (!byKind[kind]) byKind[kind] = [];
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, mat4);
    mat4.decompose(pos, quat, scale);
    byKind[kind].push({ x: pos.x, y: pos.y, z: pos.z, sx: scale.x, sy: scale.y, sz: scale.z, kind });
  }
});

const stems = [
  ...(byKind.trunk || []),
  ...(byKind.rain || []),
  ...(byKind.palmTrunkA || []),
  ...(byKind.palmTrunkB || []),
];
const shrubs = byKind.shrub || [];
const ferns = byKind.fern || [];
const blobs = [...(byKind.blob || []), ...(byKind.parasol || [])];

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
  let t = len ? ((px - ax) * dx + (pz - az) * dz) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

const cellKey = (ix, iz) => ix * 100003 + iz;
const roadBins = new Map();
for (const r of campusRoutes) {
  const walk = r.kind === 'walkway', hw = r.kind === 'highway';
  const halfW = (r.width || (walk ? 2.5 : hw ? 10 : r.kind === 'avenue' ? 7.4 : 5.4)) / 2;
  for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
    for (let ix = Math.floor((Math.min(ax, bx) - halfW - 4) / 24); ix <= Math.floor((Math.max(ax, bx) + halfW + 4) / 24); ix++) {
      for (let iz = Math.floor((Math.min(az, bz) - halfW - 4) / 24); iz <= Math.floor((Math.max(az, bz) + halfW + 4) / 24); iz++) {
        const k = cellKey(ix, iz);
        if (!roadBins.has(k)) roadBins.set(k, []);
        roadBins.get(k).push({ ax, az, bx, bz, halfW, id: r.id });
      }
    }
  }
}
function roadClearance(x, z) {
  let best = Infinity, id = '';
  for (const s of roadBins.get(cellKey(Math.floor(x / 24), Math.floor(z / 24))) || []) {
    const d = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.halfW;
    if (d < best) { best = d; id = s.id; }
  }
  return { d: best, id };
}

const bldgBoxes = structures.filter((b) => b.pts?.length > 2).map((b) => {
  const xs = b.pts.map((p) => p[0]), zs = b.pts.map((p) => p[1]);
  return { id: b.id, pts: b.pts, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
});
const inBuilding = (x, z) =>
  bldgBoxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && contains(b.pts, x, z));
const athleticZones = VSU_ZONES.filter((z) => ['oval', 'lower-oval', 'court', 'pool'].includes(z.kind) && z.pts?.length);
const inAthletics = (x, z) => athleticZones.some((zObj) => contains(zObj.pts, x, z));
const creeks = VSU_ZONES.filter((z) => z.kind === 'creek' && z.pts?.length > 1);
function creekDist(x, z) {
  let best = Infinity;
  for (const c of creeks) {
    for (let i = 1; i < c.pts.length; i++) {
      best = Math.min(best, segDist(x, z, c.pts[i - 1][0], c.pts[i - 1][1], c.pts[i][0], c.pts[i][1]));
    }
  }
  return best;
}

const isARICPalm = (s) => s.kind.startsWith('palm') && s.sy < 2.2 && Math.hypot(s.x - 122, s.z + 407) < 30;
const isARICShrub = (s) => Math.hypot(s.x - 122, s.z + 407) < 30;
const isGatePlinthTuft = (s) =>
  Object.values(VSU_GATES).some((g) => Math.hypot(s.x - g.archPos.x, s.z - g.archPos.z) < 16);
const isNamedBed = (s) =>
  isARICShrub(s) || isGatePlinthTuft(s)
  || Math.hypot(s.x - 433.5, s.z + 47.4) < 10
  || Math.hypot(s.x + 52, s.z - 280) < 5;

function gateLocal(g, x, z) {
  const dx = x - g.archPos.x, dz = z - g.archPos.z;
  return { lat: dx * g.rightX + dz * g.rightZ, s: -(dx * g.dirX + dz * g.dirZ) };
}

// Include canopies.js hero rain trees for true full-scene canopy coverage accounting.
const upperGate = VSU_GATES['upper-main'];
const canopiesHero = [
  [21, -23.6, 1.02], [24, 24.8, 1.08], [34, 5.4, 1.04], [45, -5.7, 1.09],
  [48, 26.5, 1.12], [63, 8.8, .97], [70, -25.7, 1.1], [76, -6.5, 1.16],
  [78, 30.3, 1.04], [92, 10.2, 1.15], [94, -25.2, 1.14], [103, -6.3, 1.04],
  [109, 32, .99], [119, -31.4, .9], [119, 8.5, 1.06], [155, -9.3, 1.03], [158, 15.8, 1.1],
].map(([ahead, right, sc]) => ({
  x: upperGate.archPos.x + ahead * upperGate.dirX + right * upperGate.rightX,
  z: upperGate.archPos.z + ahead * upperGate.dirZ + right * upperGate.rightZ,
  r: 10.5 * sc,
})).filter((t) => !inField(t.x, t.z) && crownHeight(t.x, t.z) >= 4);
for (const [entry, s, t, sc] of lowerTrees) {
  const [x, z] = entry.at(s, t);
  canopiesHero.push({ x, z, r: 9.2 * sc });
}

const upperCourtsShadeCanopies = UPPER_COURTS_SPEC.shadeTrees.map(([u, v, , crownR]) => {
  const [x, z] = UPPER_COURTS_SPEC.toXZ(u, v);
  return { x, z, r: crownR };
});

const allCanopies = [
  ...stems.map((s) => ({
    x: s.x,
    z: s.z,
    r: s.kind === 'rain' ? s.sx * 0.92 : s.kind.startsWith('palm') ? 3.2 : Math.max(2.6, s.sx * 1.25),
  })),
  ...canopiesHero,
  ...upperCourtsShadeCanopies,
];
const canopyBins = new Map();
for (const c of allCanopies) {
  const ix = Math.floor(c.x / 20), iz = Math.floor(c.z / 20);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const k = cellKey(ix + dx, iz + dz);
      if (!canopyBins.has(k)) canopyBins.set(k, []);
      canopyBins.get(k).push(c);
    }
  }
}

test('deterministic build preserves mapped inputs, stays finite and within modest GPU budget', (t) => {
  assert.equal(snapshot(), before);

  const scene2 = new T.Scene();
  const scenery2 = buildScenery(scene2, ground);
  assert.deepEqual(scenery2.stats, scenery.stats);
  assert.deepEqual(scenery2.inventory, scenery.inventory);

  scenery.update(0.016, 1.25, 24, -10, false);
  scenery2.update(0.016, 1.25, 24, -10, false);

  const meshes1 = scenery.group.children.filter((m) => m.isInstancedMesh);
  const meshes2 = scenery2.group.children.filter((m) => m.isInstancedMesh);
  assert.equal(meshes1.length, meshes2.length);
  for (let i = 0; i < meshes1.length; i++) {
    assert.equal(meshes1[i].name, meshes2[i].name);
    assert.equal(meshes1[i].count, meshes2[i].count);
    assert.deepEqual(Array.from(meshes1[i].instanceMatrix.array), Array.from(meshes2[i].instanceMatrix.array));
    if (meshes1[i].instanceColor) {
      assert.deepEqual(Array.from(meshes1[i].instanceColor.array), Array.from(meshes2[i].instanceColor.array));
    }
  }

  scenery.group.traverse((o) => {
    if (!o.isMesh) return;
    for (const attr of Object.values(o.geometry.attributes)) {
      assert.ok(attr.array.every(Number.isFinite), o.name);
    }
    if (o.isInstancedMesh) {
      assert.ok(o.instanceMatrix.array.every(Number.isFinite), o.name);
      if (o.frustumCulled) {
        assert.ok(o.boundingSphere && Number.isFinite(o.boundingSphere.radius), o.name);
      }
    }
  });

  assert.ok(instancedDrawCalls <= 600, `draw calls ${instancedDrawCalls} exceeded budget`);
  assert.ok(totalInstancedTris <= 5_250_000, `triangles ${totalInstancedTris} exceeded baseline budget`);
  assert.ok(stems.length >= 5500 && stems.length <= 7500, `unexpected stem count ${stems.length}`);
  assert.equal(scenery.stats.gates, 2);

  scenery2.dispose();
  assert.equal(scene2.children.length, 0);
  t.diagnostic(JSON.stringify({
    buildMs: Math.round(buildMs),
    instancedDrawCalls,
    totalInstancedTris: Math.round(totalInstancedTris),
    stems: stems.length,
    shrubs: shrubs.length,
    ferns: ferns.length,
  }));
});

test('eliminates implausible plantings on paved areas, forecourts, terraces, gates, entrances, athletics, buildings, fields and open lawns', (t) => {
  let stemOnRoad = 0, stemInBldg = 0, stemInAth = 0, stemInField = 0;
  let stemInPond = 0, stemInCreek = 0, stemOnWetSand = 0, stemInGate = 0, stemChm0Unbacked = 0;

  const lowerGate = VSU_GATES['lower-campus'];
  for (const s of stems) {
    if (roadClearance(s.x, s.z).d < 0) stemOnRoad++;
    if (inBuilding(s.x, s.z)) stemInBldg++;
    if (inAthletics(s.x, s.z)) stemInAth++;
    if (inField(s.x, s.z) && !isARICPalm(s)) stemInField++;
    if (inPond(s.x, s.z)) stemInPond++;
    if (creekDist(s.x, s.z) < 2.6) stemInCreek++;
    const isSeafront = Math.hypot(s.x + 476, s.z - 91) < 2 || Math.hypot(s.x + 462, s.z - 106) < 2;
    if (s.x - getCoastlineX(s.z) < 9.5 && !isSeafront) stemOnWetSand++;

    const ugLoc = gateLocal(upperGate, s.x, s.z);
    if (Math.abs(ugLoc.lat) < 18 && ugLoc.s > -5.5 && ugLoc.s < 28) stemInGate++;
    const lgLoc = gateLocal(lowerGate, s.x, s.z);
    if (Math.abs(lgLoc.lat) < 13.5 && lgLoc.s > -6 && lgLoc.s < 7) stemInGate++;

    if (crownHeight(s.x, s.z) === 0) {
      let nearMapped = exactTrees.some(([mx, mz]) => Math.hypot(s.x - mx, s.z - mz) < 4);
      if (!nearMapped) {
        for (const [, pts] of rows) {
          for (let i = 1; i < pts.length; i++) {
            if (segDist(s.x, s.z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) < 4.5) nearMapped = true;
          }
        }
      }
      const named = isARICPalm(s)
        || Math.hypot(s.x - 277, s.z - 57) < 10
        || Math.hypot(s.x - 435, s.z + 41) < 10
        || Math.hypot(s.x + 54, s.z - 276) < 10;
      if (!nearMapped && !named) stemChm0Unbacked++;
    }
  }

  assert.equal(stemOnRoad, 0, 'stems on paved roads/walkways');
  assert.equal(stemInBldg, 0, 'stems inside buildings');
  assert.equal(stemInAth, 0, 'stems inside athletic ovals/courts/pool');
  assert.equal(stemInField, 0, 'stems inside research fields');
  assert.equal(stemInPond, 0, 'stems inside ponds');
  assert.equal(stemInCreek, 0, 'stems inside creek channels/banks');
  assert.equal(stemOnWetSand, 0, 'stems on open wet beach sand');
  assert.equal(stemInGate, 0, 'stems inside gate aprons/driveways');
  assert.equal(stemChm0Unbacked, 0, 'non-surveyed/non-named stems on CHM=0 open lawns');

  let shrubOnRoad = 0, shrubInBldg = 0, shrubInAth = 0, shrubInField = 0, shrubChm0NonNamed = 0;
  for (const s of shrubs) {
    if (roadClearance(s.x, s.z).d < 0) shrubOnRoad++;
    if (inBuilding(s.x, s.z)) shrubInBldg++;
    if (inAthletics(s.x, s.z)) shrubInAth++;
    if (inField(s.x, s.z) && !isARICShrub(s)) shrubInField++;
    if (!isNamedBed(s) && crownHeight(s.x, s.z) === 0) shrubChm0NonNamed++;
  }
  assert.equal(shrubOnRoad, 0, 'shrubs on paved roads/walkways');
  assert.equal(shrubInBldg, 0, 'shrubs inside buildings');
  assert.equal(shrubInAth, 0, 'shrubs inside athletics');
  assert.equal(shrubInField, 0, 'non-ARIC shrubs inside research fields');
  assert.equal(shrubChm0NonNamed, 0, 'non-named understory shrubs on CHM=0 open lawns');

  // Exact Three.js raycast check against forecourts & Admin amphitheater terraces.
  const ray = new T.Raycaster();
  const down = new T.Vector3(0, -1, 0);
  let surfaceOverlaps = 0;
  for (const m of surfaceMeshes) {
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const ws = m.geometry.boundingSphere.center.clone().applyMatrix4(m.matrixWorld);
    const rad = m.geometry.boundingSphere.radius + 2;
    for (const it of [...stems, ...shrubs, ...ferns]) {
      if (Math.hypot(it.x - ws.x, it.z - ws.z) > rad) continue;
      ray.set(new T.Vector3(it.x, ground(it.x, it.z) + 12, it.z), down);
      if (ray.intersectObject(m).length) surfaceOverlaps++;
    }
  }
  assert.equal(surfaceOverlaps, 0, 'plants intersecting forecourts or Admin terraces');

  // Building entrances, stairs, porches, and dorm yards from walk-sites.js.
  const entryChecks = [
    [sunflower, -5, 5, -3, 5],
    [waling, -5, 5, -3, 9],
    [hostel, -11, 11, -3.5, 7],
    [lobby, -7, 7, -4.5, 11],
    [stage, -8, 8, -15, 9],
    [corner, -4, 4, -4.5, 3],
    [porch, -6, 6, -6, 7.5],
    [training, -7, 7, -1.5, 7],
    [service, -6, 6, -1.5, 7],
    [student, -7.5, 7.5, -2.5, 4.5],
    [court, -2, 4, -9.5, 8],
    [chapel, -2.5, 2.5, -0.5, 5.5],
    [grad, 1.5, 13, -0.5, 4],
    [hotel, -9, 5, -0.5, 8.5],
    [fastWalk, -2.5, 2.5, -0.5, 3.5],
  ];
  let entranceHits = 0;
  for (const [f, s0, s1, t0, t1] of entryChecks) {
    for (const it of [...stems, ...shrubs]) {
      const [s, tt] = f.local(it.x, it.z);
      if (s >= s0 && s <= s1 && tt >= t0 && tt <= t1) entranceHits++;
    }
  }
  assert.equal(entranceHits, 0, 'stems/shrubs inside walk-sites building entrances');
  t.diagnostic(JSON.stringify({
    stemOnRoad, stemInBldg, stemInAth, stemInField, stemInGate, stemChm0Unbacked,
    shrubOnRoad, shrubInBldg, shrubInField, shrubChm0NonNamed, surfaceOverlaps, entranceHits,
  }));
});

test('preserves exact tree-points.js OSM trees (Float32 <= 0.1mm or quarantined), order-independence, rows, named plantings, and 6m upper-courts clearance', (t) => {
  const { mappedNodes, quarantined, counts } = scenery.inventory;
  assert.equal(mappedNodes.length, treePoints.length);
  assert.equal(mappedNodes.length, exactTrees.length);
  assert.equal(counts.mappedNodes.sourceTotal, treePoints.length);
  assert.equal(counts.mappedNodes.rendered, 10);
  assert.equal(counts.mappedNodes.quarantined, 2);
  assert.equal(quarantined.length, 2);
  assert.equal(surveyComparison.matchedCount, treePoints.length);

  const liveById = new Map(treePoints.map((pt) => [pt.id, pt]));
  let exactMapped = 0, quarantinedZeroNearby = 0, maxF32ErrMm = 0;
  for (const entry of mappedNodes) {
    const src = liveById.get(entry.osmId);
    assert.ok(src, `linked to real OSM ID ${entry.osmId}`);
    assert.equal(entry.nodeId, `osm-node-${src.id}`);
    assert.equal(entry.source, 'tree-points.js');
    assert.equal(entry.lat, src.lat);
    assert.equal(entry.lon, src.lon);
    assert.equal(entry.observed.x, src.x);
    assert.equal(entry.observed.z, src.z);

    const { x: mx, z: mz } = entry.observed;
    const exactHits = stems.filter((s) => Math.hypot(s.x - mx, s.z - mz) <= 1e-4);
    const guardHits = stems.filter((s) => Math.hypot(s.x - mx, s.z - mz) < entry.protectionRadiusMeters);
    if (entry.status === 'rendered') {
      assert.equal(exactHits.length, 1, `${entry.nodeId} must render once within Float32 0.1mm of exact source XZ`);
      assert.equal(exactHits[0].x, Math.fround(mx), `${entry.nodeId} X must match Math.fround`);
      assert.equal(exactHits[0].z, Math.fround(mz), `${entry.nodeId} Z must match Math.fround`);
      const errMm = Math.hypot(exactHits[0].x - mx, exactHits[0].z - mz) * 1000;
      assert.ok(errMm <= 0.1, `${entry.nodeId} Float32 error ${errMm.toFixed(4)}mm > 0.1mm`);
      if (errMm > maxF32ErrMm) maxF32ErrMm = errMm;
      assert.equal(guardHits.length, 1, `${entry.nodeId} must not be double-counted within ${entry.protectionRadiusMeters}m`);
      assert.equal(entry.offsetMeters, 0);
      exactMapped++;
    } else {
      assert.equal(entry.status, 'quarantined');
      assert.equal(entry.shifted, false);
      assert.equal(entry.replaced, false);
      assert.equal(exactHits.length, 0, `${entry.nodeId} quarantined node must not render`);
      assert.equal(guardHits.length, 0, `${entry.nodeId} quarantined node must not be shifted or replaced within ${entry.protectionRadiusMeters}m`);
      assert.ok(entry.conflict?.reason, `${entry.nodeId} must record machine-readable conflict reason`);
      quarantinedZeroNearby++;
    }
  }
  assert.equal(exactMapped, 10);
  assert.equal(quarantinedZeroNearby, 2);
  assert.deepEqual(
    quarantined.map((q) => [q.osmId, q.lat, q.lon, q.conflict.reason]),
    [
      [11886966218, 10.7423828, 124.7986142, 'building_roof_conflict'],
      [11886966224, 10.7427813, 124.796686, 'road_pavement_conflict'],
    ],
  );

  // Order-independence: reversed exactTrees + differently shuffled treePoints yield identical scene & inventory.
  const permutedScene = new T.Scene();
  const permuted = buildScenery(permutedScene, ground, {
    exactTrees: [...exactTrees].reverse(),
    treePoints: [...treePoints.slice(5), ...treePoints.slice(0, 5)],
  });
  permuted.update(0.016, 1.25, 24, -10, false);
  assert.deepEqual(permuted.stats, scenery.stats);
  assert.deepEqual(permuted.inventory, scenery.inventory);
  const origMeshes = scenery.group.children.filter((m) => m.isInstancedMesh);
  const permMeshes = permuted.group.children.filter((m) => m.isInstancedMesh);
  assert.equal(permMeshes.length, origMeshes.length);
  for (let i = 0; i < origMeshes.length; i++) {
    assert.equal(permMeshes[i].name, origMeshes[i].name);
    assert.deepEqual(Array.from(permMeshes[i].instanceMatrix.array), Array.from(origMeshes[i].instanceMatrix.array));
    if (origMeshes[i].instanceColor) {
      assert.deepEqual(Array.from(permMeshes[i].instanceColor.array), Array.from(origMeshes[i].instanceColor.array));
    }
  }
  permuted.dispose();

  // Cross-module 6 m duplicate guard: zero scenery stems or mapped nodes within 6 m of upper-courts shade trees.
  assert.equal(upperCourtsShadeCanopies.length, 9);
  for (const sh of upperCourtsShadeCanopies) {
    for (const pt of treePoints) {
      assert.ok(Math.hypot(sh.x - pt.x, sh.z - pt.z) >= 6.0, `upper-courts shade near OSM ${pt.id}`);
    }
    for (const s of stems) {
      assert.ok(Math.hypot(sh.x - s.x, sh.z - s.z) >= 6.0, `scenery stem duplicated upper-courts shade at ${sh.x.toFixed(1)},${sh.z.toFixed(1)}`);
    }
  }

  assert.equal(
    counts.mappedNodes.rendered
      + counts.estimatedRows.rendered
      + counts.namedPlantings.rendered
      + counts.canopyInferred.rendered,
    stems.length,
    'disjoint provenance counts must partition all rendered scenery stems',
  );

  let rowsCovered = 0, highwayRowStems = 0;
  for (const [id, pts] of rows) {
    let hits = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 9);
      for (let j = 0; j <= n; j++) {
        const a = ax + (j * (bx - ax)) / n, b = az + (j * (bz - az)) / n;
        if (stems.some((s) => Math.hypot(s.x - a, s.z - b) <= 6)) hits++;
      }
    }
    if (hits > 0) rowsCovered++;
    if (id === 1459257611) highwayRowStems = hits;
  }
  assert.equal(rowsCovered, rows.length, 'all 16 surveyed rows represented');
  assert.ok(highwayRowStems >= 5, `row 1459257611 recovered ${highwayRowStems} points`);

  // Named plantings: ARIC 8 dwarf palms, Library 2 off-road palms (and not road-intruding [303,99]),
  // Seafront 2 coastal trees, Mabolo garden, Convention Center portico basin.
  const aricPalms = stems.filter(isARICPalm);
  assert.equal(aricPalms.length, 8);
  for (const [lx, lz] of [[279, 59], [275, 55]]) {
    assert.ok(stems.some((s) => s.kind.startsWith('palm') && Math.hypot(s.x - lx, s.z - lz) < 0.5), `Library palm [${lx},${lz}]`);
  }
  assert.ok(!stems.some((s) => Math.hypot(s.x - 303, s.z - 99) < 1.2), 'road-intruding palm [303,99] removed');
  for (const [sx, sz] of [[-476, 91], [-462, 106]]) {
    assert.ok(stems.some((s) => s.kind === 'rain' && Math.hypot(s.x - sx, s.z - sz) < 0.5), `Seafront tree [${sx},${sz}]`);
  }
  assert.ok(stems.some((s) => Math.hypot(s.x - 437, s.z + 41) < 0.5), 'Mabolo umbrella preserved');
  assert.ok(stems.some((s) => Math.hypot(s.x + 56, s.z - 277) < 0.5), 'Convention Center tree preserved');
  t.diagnostic(JSON.stringify({
    exactMapped, quarantined: quarantinedZeroNearby, maxF32ErrMm: +maxF32ErrMm.toFixed(4),
    upperCourtsShadeTrees: upperCourtsShadeCanopies.length, rowsCovered, highwayRowStems, aricPalms: aricPalms.length,
  }));
});

test('recovers missing canopy clusters, avoids uniform scatter, and anchors understory to canopy habitats', (t) => {
  let eligibleChm6 = 0, cov10 = 0, covCrown = 0, missedGt12 = 0;
  for (let x = -600; x <= 900; x += 5) {
    for (let z = -550; z <= 550; z += 5) {
      const h = crownHeight(x, z);
      if (h < 6 || x < getCoastlineX(z) + 2 || ground(x, z) <= 0.3) continue;
      if (inField(x, z) || inPond(x, z) || inAthletics(x, z) || inBuilding(x, z) || roadClearance(x, z).d < 0.8) continue;
      eligibleChm6++;
      const near = canopyBins.get(cellKey(Math.floor(x / 20), Math.floor(z / 20))) || [];
      let minD = Infinity, inside = false;
      for (const c of near) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < minD) minD = d;
        if (d <= c.r + 2.5) inside = true;
      }
      if (minD <= 10) cov10++;
      if (inside) covCrown++;
      if (minD > 12) missedGt12++;
    }
  }
  const pct10 = cov10 / eligibleChm6;
  const pctCrown = covCrown / eligibleChm6;
  assert.ok(pct10 >= 0.93, `core CHM>=6 coverage within 10m = ${(pct10 * 100).toFixed(1)}%`);
  assert.ok(pctCrown >= 0.88, `core CHM>=6 crown coverage = ${(pctCrown * 100).toFixed(1)}%`);
  assert.ok(missedGt12 <= 550, `missedGt12 = ${missedGt12}`);

  // Site-level recovery checks at actual campus landmarks (45 m radius; coastal sites
  // measured both over all cells >2 m from shore and inland of the 10.5 m open beach swash).
  const siteCoverage = (id, minCoast = 2) => {
    const l = VSU_LANDMARKS.find((p) => p.id === id);
    let e = 0, c = 0;
    for (let dx = -45; dx <= 45; dx += 5) {
      for (let dz = -45; dz <= 45; dz += 5) {
        if (dx * dx + dz * dz > 45 * 45) continue;
        const x = l.x + dx, z = l.z + dz;
        if (crownHeight(x, z) >= 6 && x > getCoastlineX(z) + minCoast && !inField(x, z) && !inPond(x, z)) {
          e++;
          const near = canopyBins.get(cellKey(Math.floor(x / 20), Math.floor(z / 20))) || [];
          if (near.some((cn) => Math.hypot(cn.x - x, cn.z - z) <= 10)) c++;
        }
      }
    }
    const nShrubs = shrubs.filter((s) => Math.hypot(s.x - l.x, s.z - l.z) <= 45).length;
    const nFerns = ferns.filter((f) => Math.hypot(f.x - l.x, f.z - l.z) <= 45).length;
    return { cov: e ? c / e : 1, e, c, nShrubs, nFerns };
  };

  const siteMetrics = {};
  for (const [id, minCov, minCoast] of [
    ['search-for-truth', 0.62, 2],
    ['innovation-center', 0.85, 2],
    ['holy-spirit-church', 0.85, 2],
    ['beach-resort', 0.72, 10.5],
    ['beach-pool', 0.72, 10.5],
    ['beach-pavilion', 0.72, 10.5],
    ['beach-observatory', 0.82, 10.5],
    ['guest-house', 0.75, 10.5],
    ['vsu-apartelle', 0.85, 10.5],
    ['visca-market', 0.48, 2],
    ['eco-park', 0.85, 2],
    ['japanese-garden', 0.86, 2],
    ['upper-centennial-gate', 0.80, 2],
    ['new-library', 0.90, 2],
  ]) {
    const m = siteCoverage(id, minCoast);
    siteMetrics[id] = { cov: +(m.cov * 100).toFixed(1), shrubs: m.nShrubs, ferns: m.nFerns };
    assert.ok(m.cov >= minCov, `${id} coverage ${(m.cov * 100).toFixed(1)}% < ${minCov * 100}%`);
  }
  assert.ok(siteMetrics['eco-park'].shrubs >= 15 && siteMetrics['eco-park'].ferns >= 15, 'Eco-Park understory');
  assert.ok(siteMetrics['japanese-garden'].shrubs >= 15 && siteMetrics['japanese-garden'].ferns >= 15, 'Japanese Garden understory');

  // Non-uniform distribution: eliminate 15 m woodland lattice & confirm Clark-Evans R < 1.15.
  const coreStems = stems.filter((s) => s.x >= -600 && s.x <= 900 && s.z >= -550 && s.z <= 550);
  const woodStems = coreStems.filter((s) => inWood(s.x, s.z));
  const latticeHits = woodStems.filter(
    (s) => Math.abs((((s.x + 880) % 15) + 15) % 15 - 2.5) < 0.05 && Math.abs((((s.z + 790) % 15) + 15) % 15 - 2.5) < 0.05,
  ).length;
  assert.ok(latticeHits / woodStems.length < 0.05, `woodland 15m lattice ratio ${latticeHits}/${woodStems.length}`);

  const coreBins = new Map();
  for (const s of coreStems) {
    const k = cellKey(Math.floor(s.x / 25), Math.floor(s.z / 25));
    if (!coreBins.has(k)) coreBins.set(k, []);
    coreBins.get(k).push(s);
  }
  let nnSum = 0;
  for (const s of coreStems) {
    let best = Infinity;
    const ix = Math.floor(s.x / 25), iz = Math.floor(s.z / 25);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const o of coreBins.get(cellKey(ix + dx, iz + dz)) || []) {
          if (o === s) continue;
          const d = Math.hypot(o.x - s.x, o.z - s.z);
          if (d < best) best = d;
        }
      }
    }
    if (best < Infinity) nnSum += best;
  }
  const meanNN = nnSum / coreStems.length;
  const clarkEvansR = meanNN / (0.5 / Math.sqrt(coreStems.length / (1500 * 1100)));
  assert.ok(clarkEvansR < 1.15, `Clark-Evans R ${clarkEvansR.toFixed(3)} too uniform`);

  t.diagnostic(JSON.stringify({
    pct10: +(pct10 * 100).toFixed(1),
    pctCrown: +(pctCrown * 100).toFixed(1),
    missedGt12,
    clarkEvansR: +clarkEvansR.toFixed(3),
    woodLattice: `${latticeHits}/${woodStems.length}`,
    siteMetrics,
  }));
});

test('derives accurate crown heights and data-driven crown shapes from crowns.js', (t) => {
  const rainErr = (byKind.rain || [])
    .filter((r) => crownHeight(r.x, r.z) >= 4)
    .map((r) => Math.abs((r.sy - 0.14) - crownHeight(r.x, r.z)));
  const rainMae = rainErr.reduce((s, v) => s + v, 0) / rainErr.length;
  assert.ok(rainMae < 0.25, `rain height MAE ${rainMae.toFixed(2)}m`);

  const palmErr = [...(byKind.palmTrunkA || []), ...(byKind.palmTrunkB || [])]
    .filter((p) => p.sy > 3 && crownHeight(p.x, p.z) >= 4)
    .map((p) => Math.abs((p.sy - 0.25 + 1.35) - crownHeight(p.x, p.z)));
  const palmMae = palmErr.reduce((s, v) => s + v, 0) / palmErr.length;
  assert.ok(palmMae < 0.45, `palm height MAE ${palmMae.toFixed(2)}m`);

  // Sample trunks and verify actual top of attached blob/parasol geometry matches CHM.
  const blobBins = new Map();
  for (const b of blobs) {
    const k = cellKey(Math.floor(b.x / 10), Math.floor(b.z / 10));
    if (!blobBins.has(k)) blobBins.set(k, []);
    blobBins.get(k).push(b);
  }
  const trunks = byKind.trunk || [];
  const trunkErr = [];
  for (let i = 0; i < trunks.length; i += Math.max(1, Math.floor(trunks.length / 400))) {
    const tr = trunks[i];
    const ch = crownHeight(tr.x, tr.z);
    if (ch < 4) continue;
    const gy = ground(tr.x, tr.z);
    const ix = Math.floor(tr.x / 10), iz = Math.floor(tr.z / 10);
    let maxTop = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const b of blobBins.get(cellKey(ix + dx, iz + dz)) || []) {
          if (Math.hypot(b.x - tr.x, b.z - tr.z) < 2.2) {
            const top = b.y + b.sy * (b.kind === 'parasol' ? 0.6 : 0.87) - gy;
            if (top > maxTop) maxTop = top;
          }
        }
      }
    }
    if (maxTop > 0) trunkErr.push(Math.abs(maxTop - ch));
  }
  const trunkMae = trunkErr.reduce((s, v) => s + v, 0) / trunkErr.length;
  assert.ok(trunkMae < 0.45, `broadleaf trunk+crown height MAE ${trunkMae.toFixed(2)}m`);

  // Crown form diversity & coastal palm enrichment.
  const { forms } = scenery.stats;
  assert.ok(forms.umbrella >= 1500 && forms.round >= 2000 && forms.tall >= 700 && forms.palm >= 120 && forms.bush >= 1000);
  const coastalStems = stems.filter((s) => s.x - getCoastlineX(s.z) < 95);
  const coastalPalms = coastalStems.filter((s) => s.kind.startsWith('palm'));
  const inlandStems = stems.filter((s) => s.x - getCoastlineX(s.z) > 200);
  const inlandPalms = inlandStems.filter((s) => s.kind.startsWith('palm'));
  const coastalPalmShare = coastalPalms.length / coastalStems.length;
  const inlandPalmShare = inlandPalms.length / inlandStems.length;
  assert.ok(coastalPalmShare > 0.25 && coastalPalmShare > inlandPalmShare * 10, 'coastal palm enrichment');
  t.diagnostic(JSON.stringify({
    rainMae: +rainMae.toFixed(3),
    palmMae: +palmMae.toFixed(3),
    trunkMae: +trunkMae.toFixed(3),
    forms,
    coastalPalmShare: +(coastalPalmShare * 100).toFixed(1),
    inlandPalmShare: +(inlandPalmShare * 100).toFixed(2),
  }));
});

test('keeps panoramic overlooks, gate approaches, tour views and alternate sightlines unobstructed', (t) => {
  const overlooks = [
    ['ridge-beach', -551, -53, 67.49, 65],
    ['seaward', -551, -53, 270.0, 35],
    ['ridge-oval', 604, 134, 62.95, 65],
    ['ridge-gate', 50, 20, 66.93, 65],
  ];
  let overlookHits = 0;
  for (const [, u, v, az, maxD] of overlooks) {
    const a = (az * Math.PI) / 180;
    const sx = Math.sin(a), sz = -Math.cos(a);
    for (const s of stems) {
      if (s.sy < 2.2) continue;
      const dx = s.x - u, dz = s.z - v;
      const d = dx * sx + dz * sz;
      if (d > 0 && d < maxD && Math.abs(dx * sz - dz * sx) < 5.5 + d * 0.12) overlookHits++;
    }
  }
  assert.equal(overlookHits, 0, 'stems inside panoramic overlook cones');

  let blockedTour = 0, blockedAlternate = 0;
  for (const b of tour) {
    if (b.overlook || b.id === 'seaward') continue;
    const sv = streetView(b);
    if (!sv) continue;
    const dx = sv.tx - sv.x, dz = sv.tz - sv.z, len = Math.hypot(dx, dz);
    if (len < 2) continue;
    const maxD = Math.min(len - 2.0, 54);
    if (stems.some((s) => {
      if (s.sy < 2.2) return false;
      const px = s.x - sv.x, pz = s.z - sv.z;
      const along = (px * dx + pz * dz) / len;
      return along >= 0.5 && along <= maxD && Math.abs(px * dz - pz * dx) / len < 2.1;
    })) blockedTour++;
  }
  for (const alt of Object.values(alternateViews)) {
    const dx = alt.tx - alt.x, dz = alt.tz - alt.z, len = Math.hypot(dx, dz);
    const maxD = Math.min(len - 2.0, 48);
    if (stems.some((s) => {
      if (s.sy < 2.2) return false;
      const px = s.x - alt.x, pz = s.z - alt.z;
      const along = (px * dx + pz * dz) / len;
      return along >= 0.5 && along <= maxD && Math.abs(px * dz - pz * dx) / len < 2.1;
    })) blockedAlternate++;
  }
  assert.equal(blockedTour, 0, 'stems blocking tour street-view sightlines');
  assert.equal(blockedAlternate, 0, 'stems blocking alternate sightlines');
  t.diagnostic(JSON.stringify({ overlookHits, blockedTour, blockedAlternate, totalTour: tour.length }));
});
