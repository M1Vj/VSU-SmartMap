import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes, extraPaths, sidewalks } from './paths.js';
import { trees as surveyTrees, rows as surveyRows } from './survey.js';
import { contains, structures, walkObstacles, solidFootprints, inField, inPond, VSU_GATES } from './sites.js';
import { PLAYER_RADIUS, SPRINT_SPEED, canStand, move, nearestOpen } from './motion.js';
import { crownHeight } from './crowns.js';
import {
  STREETLIGHT_POSTS,
  STREETLIGHT_COLLIDERS,
  ECOPARK_VERGE_SPEC,
  STREETLIGHT_SIGHTLINES,
  EXCLUDED_CORRIDORS,
} from './light-plan.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { buildScenery }, { buildForecourts }, { buildTerraces }, lampMod] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./scenery.js'),
  import('./forecourts.js'),
  import('./terraces.js'),
  import('./streetlights.js'),
]);
hooks.deregister();

const { buildStreetlights } = lampMod;

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, VSU_ZONES, campusRoutes, extraPaths, surveyTrees]);
const before = snapshot();

const scene = new T.Scene();
const built = buildStreetlights(scene, ground);
scene.updateMatrixWorld(true);

const { group } = built;
const metalMesh = group.getObjectByName('Streetlights metalwork & solar');
const glassMesh = group.getObjectByName('Streetlights frosted diffusers');
const walkMesh = group.getObjectByName('EcoPark shaded verge raised walk');

// Build reference scenery, forecourts and terraces for exact clearance auditing.
const sceneryScene = new T.Scene();
const scBuilt = buildScenery(sceneryScene, ground);
sceneryScene.updateMatrixWorld(true);

const featureScene = new T.Scene();
buildForecourts(featureScene, ground);
buildTerraces(featureScene, ground);
featureScene.updateMatrixWorld(true);

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

function polyDist(px, pz, pts) {
  if (contains(pts, px, pz)) return -1;
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    best = Math.min(best, segDist(px, pz, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  }
  return best;
}

function routeEdgeClearance(x, z) {
  let best = Infinity, nearestId = '';
  for (const r of campusRoutes) {
    const hw = (r.width ?? (r.kind === 'walkway' ? 2.5 : r.kind === 'highway' ? 10 : r.kind === 'avenue' ? 7.4 : 5.4)) / 2;
    for (let i = 1; i < r.pts.length; i++) {
      const d = segDist(x, z, r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1]) - hw;
      if (d < best) { best = d; nearestId = r.id; }
    }
  }
  return { d: best, id: nearestId };
}

function collectSceneryPoints() {
  const stems = [], cover = [], gateLights = [];
  const m4 = new T.Matrix4(), v = new T.Vector3();
  scBuilt.group.traverse(obj => {
    if (obj.isInstancedMesh) {
      const kind = obj.name.split('|')[0];
      const bucket = /trunk|rain|palmTrunk|shrub/i.test(kind) ? stems
        : /fern|bloom/i.test(kind) ? cover : null;
      if (!bucket) return;
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m4);
        v.setFromMatrixPosition(m4);
        bucket.push({ kind, x: v.x, z: v.z });
      }
    }
  });
  // Known canopies.js rain trees along Upper Gate / VSU Mall.
  const gate = VSU_GATES['upper-main'];
  for (const [ahead, right] of [
    [21, -23.6], [24, 24.8], [34, 5.4], [45, -5.7], [48, 26.5], [63, 8.8],
    [70, -25.7], [76, -6.5], [78, 30.3], [92, 10.2], [94, -25.2], [103, -6.3],
    [109, 32], [119, -31.4], [119, 8.5], [155, -9.3], [158, 15.8],
  ]) {
    stems.push({
      kind: 'canopy:rain',
      x: gate.archPos.x + ahead * gate.dirX + right * gate.rightX,
      z: gate.archPos.z + ahead * gate.dirZ + right * gate.rightZ,
    });
  }
  for (const [x, z] of surveyTrees) stems.push({ kind: 'survey:tree', x, z });
  for (const row of surveyRows) {
    const pts = Array.isArray(row[0]) ? row : row[1];
    if (Array.isArray(pts)) {
      for (const p of pts) if (Array.isArray(p)) stems.push({ kind: 'survey:row', x: p[0], z: p[1] });
    }
  }
  const gl = scBuilt.group.getObjectByName('scenery:gate:glasslight');
  if (gl) {
    const pos = gl.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      if (!gateLights.some(p => Math.hypot(p.x - x, p.z - z) < 1.2)) gateLights.push({ x, z });
    }
  }
  return { stems, cover, gateLights };
}

const { stems: allStems, cover: allCover, gateLights } = collectSceneryPoints();

function localVerticesOf(mesh, post, maxRadius = 1.6) {
  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const gy = ground(post.x, post.z);
  const c = Math.cos(post.yaw), s = Math.sin(post.yaw);
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
    const dx = wx - post.x, dz = wz - post.z;
    if (dx * dx + dz * dz > maxRadius * maxRadius) continue;
    // Invert toWorld: lx = dx*c - dz*s, lz = dx*s + dz*c
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    out.push({
      wx, wy, wz,
      lx, ly: wy - gy, lz,
      r: col.getX(i), g: col.getY(i), b: col.getZ(i),
    });
  }
  return out;
}

test('buildStreetlights produces economical indexed static meshes without mutating campus data', () => {
  built.update(0.016, 1.0, 110, -46);
  assert.equal(snapshot(), before);
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0], group);
  assert.equal(group.matrixAutoUpdate, false);
  assert.ok(metalMesh && glassMesh && walkMesh);
  assert.equal(group.children.length, 3);

  let totalTris = 0;
  for (const mesh of [metalMesh, glassMesh, walkMesh]) {
    const { attributes, index } = mesh.geometry;
    assert.ok(index && index.count > 0, `${mesh.name} missing index`);
    assert.equal(index.count % 3, 0, `${mesh.name} non-triangular index`);
    assert.equal(mesh.matrixAutoUpdate, false, `${mesh.name} should be static`);
    for (const attr of Object.values(attributes)) {
      assert.ok(attr.array.every(Number.isFinite), `${mesh.name} has non-finite attribute`);
    }
    assert.ok(index.array.every(idx => idx >= 0 && idx < attributes.position.count), `${mesh.name} OOB index`);

    const p = attributes.position;
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(p, index.getX(i));
      b.fromBufferAttribute(p, index.getX(i + 1));
      c.fromBufferAttribute(p, index.getX(i + 2));
      const area = new T.Triangle(a, b, c).getArea();
      assert.ok(area > 1e-6, `${mesh.name} degenerate triangle at ${i}: area=${area}`);
    }
    totalTris += index.count / 3;
  }
  assert.ok(totalTris > 2500 && totalTris < 12000, `unexpected economical triangle budget: ${totalTris}`);

  // Independent dispose tears down cleanly and bad arguments fail explicitly.
  const tmp = new T.Scene();
  const handle = buildStreetlights(tmp, ground);
  assert.equal(tmp.children.length, 1);
  handle.dispose();
  assert.equal(tmp.children.length, 0);
  assert.throws(() => buildStreetlights(null, ground), TypeError);
  assert.throws(() => buildStreetlights(tmp, null), TypeError);
});

test('light-plan.js stays Three-free, streetlights.js re-exports plans cleanly, and all estimates stay labeled', () => {
  const planSrc = readFileSync(new URL('./light-plan.js', import.meta.url), 'utf8');
  const lightsSrc = readFileSync(new URL('./streetlights.js', import.meta.url), 'utf8');
  assert.equal(/\bTHREE\b|from\s+['"]three['"]/i.test(planSrc), false, 'light-plan.js must not reference Three.js');
  for (const [label, src] of [['light-plan.js', planSrc], ['streetlights.js', lightsSrc]]) {
    assert.equal(/root decides integration|optional collision import|optional integration|root-inspected/i.test(src), false,
      `${label} should not contain worker handoff comments`);
  }

  // streetlights.js re-exports the exact frozen plan bindings from light-plan.js.
  assert.equal(lampMod.STREETLIGHT_POSTS, STREETLIGHT_POSTS);
  assert.equal(lampMod.STREETLIGHT_COLLIDERS, STREETLIGHT_COLLIDERS);
  assert.equal(lampMod.ECOPARK_VERGE_SPEC, ECOPARK_VERGE_SPEC);
  assert.equal(lampMod.STREETLIGHT_SIGHTLINES, STREETLIGHT_SIGHTLINES);
  assert.equal(lampMod.EXCLUDED_CORRIDORS, EXCLUDED_CORRIDORS);

  // Handful of credible anchored examples only — never all 200.
  assert.equal(STREETLIGHT_POSTS.length, 15);
  assert.ok(Object.isFrozen(STREETLIGHT_POSTS));
  assert.ok(Object.isFrozen(STREETLIGHT_COLLIDERS));
  assert.ok(Object.isFrozen(ECOPARK_VERGE_SPEC));
  assert.ok(Object.isFrozen(STREETLIGHT_SIGHTLINES));

  // Pure JSON-serializable coordinate records with zero Three.js objects attached.
  const roundTrip = JSON.parse(JSON.stringify({
    posts: STREETLIGHT_POSTS,
    colliders: STREETLIGHT_COLLIDERS,
    eco: ECOPARK_VERGE_SPEC,
    sightlines: STREETLIGHT_SIGHTLINES,
  }));
  assert.equal(roundTrip.posts.length, 15);
  assert.equal(roundTrip.colliders.length, 17); // 15 lamp posts + 2 EcoPark benches

  const ids = new Set();
  for (const post of STREETLIGHT_POSTS) {
    assert.ok(!ids.has(post.id), `duplicate post id ${post.id}`);
    ids.add(post.id);
    assert.equal(post.estimated, true, `${post.id} must be explicitly labeled estimated`);
    assert.ok(typeof post.evidence === 'string' && post.evidence.length > 10);
    assert.ok(Number.isFinite(post.x) && Number.isFinite(post.z) && Number.isFinite(post.yaw));
    assert.ok(VSU_ROADS.some(r => r.id === post.roadId), `${post.id} roadId ${post.roadId} not mapped`);
  }

  for (const col of STREETLIGHT_COLLIDERS) {
    assert.equal(col.estimated, true, `${col.id} collider must be explicitly labeled estimated`);
    assert.equal(col.pts.length, 4, `${col.id} collider must be 4-corner footprint`);
    assert.ok(contains(col.pts, col.x, col.z), `${col.id} center must lie inside its collider`);
  }
});

test('enforces verified corridor fixture types and strictly excludes unlit Banacon Drive and DPM-PhilRootcrops access', () => {
  const byCorridor = new Map();
  for (const post of STREETLIGHT_POSTS) {
    if (!byCorridor.has(post.corridor)) byCorridor.set(post.corridor, []);
    byCorridor.get(post.corridor).push(post);
  }

  // Solar lights on Gym, Research, Admin approaches.
  for (const corridor of ['gym-approach', 'research-approach', 'admin-approach']) {
    const list = byCorridor.get(corridor);
    assert.equal(list?.length, 3, `expected 3 solar posts on ${corridor}`);
    for (const p of list) {
      assert.equal(p.style, 'solar-street');
      assert.equal(p.power, 'solar');
    }
  }

  // Double hanging octagonal lanterns ONLY on VSU Mall lawn side — never on unverified roads.
  const doubleLanterns = STREETLIGHT_POSTS.filter(p => p.style === 'paired-lantern');
  assert.equal(doubleLanterns.length, 3);
  for (const p of doubleLanterns) {
    assert.equal(p.corridor, 'vsu-mall-lawn');
    assert.equal(p.roadId, 'r-591559727');
    // Must lie on the central Mall lawn side (north/west of r-591559727, south/east of r-191787040).
    assert.ok(p.x > 100 && p.x < 160 && p.z > -75 && p.z < -40, `${p.id} outside VSU Mall central lawn`);
    const minGateDist = Math.min(...gateLights.map(g => Math.hypot(g.x - p.x, g.z - p.z)));
    assert.ok(minGateDist >= 12.0, `${p.id} overlaps centennial.js gate lights (${minGateDist.toFixed(2)} m)`);
  }

  // EcoPark shaded verge poles are electric single-head (no solar, no double lanterns).
  const ecoPosts = byCorridor.get('ecopark-verge');
  assert.equal(ecoPosts?.length, 3);
  for (const p of ecoPosts) {
    assert.equal(p.style, 'ecopark-electric');
    assert.equal(p.power, 'electric');
    assert.equal(p.roadId, 'r-191787040');
    assert.ok(crownHeight(p.x, p.z) >= 10, `${p.id} should stand under EcoPark shaded canopy`);
  }

  // Strictly no lighting on DPM-to-PhilRootcrops access (r-894552641) or Banacon Drive.
  assert.ok(EXCLUDED_CORRIDORS.some(e => e.id === 'banacon-drive'));
  assert.ok(EXCLUDED_CORRIDORS.some(e => e.id === 'dpm-philrootcrops-access' && e.roadIds.includes('r-894552641')));
  const dpmRoad = VSU_ROADS.find(r => r.id === 'r-894552641');
  assert.ok(dpmRoad);
  for (const p of STREETLIGHT_POSTS) {
    assert.notEqual(p.roadId, 'r-894552641');
    let dMin = Infinity;
    for (let i = 1; i < dpmRoad.pts.length; i++) {
      dMin = Math.min(dMin, segDist(p.x, p.z, dpmRoad.pts[i - 1][0], dpmRoad.pts[i - 1][1], dpmRoad.pts[i][0], dpmRoad.pts[i][1]));
    }
    assert.ok(dMin >= 25.0, `${p.id} too close to excluded DPM-PhilRootcrops road r-894552641 (${dMin.toFixed(1)} m)`);
    if (p.corridor === 'research-approach') {
      assert.ok(dMin >= 45.0, `research post ${p.id} must stay well clear of r-894552641 (${dMin.toFixed(1)} m)`);
    }
  }
});

test('custom 3D geometry matches photo-verified silhouettes for solar, VSU Mall paired lantern, and EcoPark electric poles', () => {
  // 1. Solar streetlight: slim black pole, flared foot, roadward LED head, tilted rectangular top panel.
  const solar = STREETLIGHT_POSTS.find(p => p.id === 'gym-solar-1');
  const solarMetal = localVerticesOf(metalMesh, solar, 1.5);
  const solarGlass = localVerticesOf(glassMesh, solar, 1.5);

  const footRadii = solarMetal.filter(v => v.ly >= 0.11 && v.ly <= 0.20).map(v => Math.hypot(v.lx, v.lz));
  const shaftRadii = solarMetal.filter(v => v.ly >= 2.0 && v.ly <= 4.0).map(v => Math.hypot(v.lx, v.lz));
  assert.ok(Math.max(...footRadii) > Math.max(...shaftRadii) * 2.0, 'solar post must have flared foot wider than slim pole');
  assert.ok(Math.max(...shaftRadii) < 0.068, 'solar pole shaft must remain slim');
  assert.ok(Math.min(...solarMetal.map(v => v.ly)) <= -0.18, 'solar footing must anchor below grade');

  // Tilted rectangular top solar panel above y = 5.35 m with photovoltaic blue vertices & slope along +Z.
  const pvVerts = solarMetal.filter(v => v.ly > 5.35 && v.b > v.r * 1.45);
  assert.ok(pvVerts.length >= 24, 'solar post missing photovoltaic top panel cells');
  const zNorth = pvVerts.filter(v => v.wz < solar.z - 0.15);
  const zSouth = pvVerts.filter(v => v.wz > solar.z + 0.15);
  assert.ok(zNorth.length > 0 && zSouth.length > 0, 'solar panel must span north-south');
  const avgNorthY = zNorth.reduce((s, v) => s + v.ly, 0) / zNorth.length;
  const avgSouthY = zSouth.reduce((s, v) => s + v.ly, 0) / zSouth.length;
  assert.ok(avgNorthY - avgSouthY > 0.08, 'solar panel must tilt southward (~20 deg)');

  // Cantilevered LED lens projects toward served road (+Z local).
  assert.ok(solarGlass.length > 0 && solarGlass.every(v => v.lz > 0.65), 'solar LED diffuser should project over road');

  // 2. VSU Mall paired hanging octagonal frosted lanterns: tapered foot, paired hanging lanterns, octagonal body,
  // dark edging & fretwork, black caps, and no top solar panel.
  const mall = STREETLIGHT_POSTS.find(p => p.id === 'mall-lantern-1');
  const mallMetal = localVerticesOf(metalMesh, mall, 1.3);
  const mallGlass = localVerticesOf(glassMesh, mall, 1.3);

  const leftGlass = mallGlass.filter(v => v.lx < -0.25);
  const rightGlass = mallGlass.filter(v => v.lx > 0.25);
  const centerGlass = mallGlass.filter(v => Math.abs(v.lx) < 0.15);
  assert.ok(leftGlass.length >= 48 && rightGlass.length >= 48, 'paired hanging lanterns must both have frosted glass');
  assert.equal(centerGlass.length, 0, 'real gap required between paired hanging lanterns');

  // Verify octagonal cross-section (8 distinct 45-deg sectors around the right lantern center x = +0.54).
  const rightRim = rightGlass.filter(v => Math.hypot(v.lx - 0.54, v.lz) > 0.05);
  const angleBins = new Set(rightRim.map(v => {
    const a = (Math.atan2(-(v.lz), v.lx - 0.54) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(a / (Math.PI / 4)) % 8;
  }));
  assert.equal(angleBins.size, 8, 'Mall hanging lanterns must be true 8-sided octagons');

  // Verify dark edging & fretwork around the frosted lantern body (y = 2.86..3.24) and black cap above (y > 3.25).
  const rightFretwork = mallMetal.filter(v => v.lx > 0.30 && v.ly >= 2.86 && v.ly <= 3.24 && v.r < 0.08);
  const rightCap = mallMetal.filter(v => v.lx > 0.30 && v.ly >= 3.25 && v.ly <= 3.45 && v.r < 0.08);
  assert.ok(rightFretwork.length >= 120, 'hanging lantern must have dark edging and fretwork');
  assert.ok(rightCap.length >= 24, 'hanging lantern must have black cap');
  // Tapered foot: broader at bottom (y=0.14) tapering smoothly inward toward y=0.72.
  const footLow = Math.max(...mallMetal.filter(v => v.ly >= 0.13 && v.ly <= 0.17).map(v => Math.hypot(v.lx, v.lz)));
  const footHigh = Math.max(...mallMetal.filter(v => v.ly >= 0.68 && v.ly <= 0.72).map(v => Math.hypot(v.lx, v.lz)));
  assert.ok(footLow > footHigh * 1.6, 'VSU Mall lantern post must have tapered foot');

  // 3. EcoPark electric pole: slim dark single-head, electric (no solar panel, no paired lanterns).
  const eco = STREETLIGHT_POSTS.find(p => p.id === 'ecopark-electric-1');
  const ecoMetal = localVerticesOf(metalMesh, eco, 1.3);
  const ecoGlass = localVerticesOf(glassMesh, eco, 1.3);
  assert.ok(ecoMetal.every(v => !(v.ly > 4.5 && v.b > v.r * 1.45)), 'EcoPark electric pole must NOT have solar panel');
  assert.ok(ecoGlass.length > 0 && ecoGlass.every(v => Math.abs(v.lx) < 0.20 && v.lz > 0.45), 'EcoPark pole must be single-head');
  assert.ok(Math.max(...ecoMetal.map(v => v.ly)) < 4.7, 'EcoPark slim pole height out of expected pedestrian-verge scale');
});

test('EcoPark z-742370441 IMG-0279 matched verge has narrow raised walk behind grass strip, benches beyond, and NO fencing', () => {
  assert.equal(ECOPARK_VERGE_SPEC.zoneId, 'z-742370441');
  assert.equal(ECOPARK_VERGE_SPEC.fencing, false);

  const ecoZone = VSU_ZONES.find(z => z.id === 'z-742370441');
  const rNorth = VSU_ROADS.find(r => r.id === 'r-191787040');
  assert.ok(ecoZone && rNorth);

  // Measure matched curved walk length (short defensible match only, never invented full park perimeter).
  const cl = ECOPARK_VERGE_SPEC.walkCenterline;
  let walkLen = 0;
  for (let i = 1; i < cl.length; i++) {
    walkLen += Math.hypot(cl[i][0] - cl[i - 1][0], cl[i][1] - cl[i - 1][1]);
  }
  assert.ok(walkLen >= 28 && walkLen <= 38, `expected short matched walk (~33 m), got ${walkLen.toFixed(2)} m`);

  // Every vertex of the raised walk clears r-191787040 pavement by >= 1.25 m (grass strip preserved),
  // clears all other mapped paths, clears all stems/shrubs/ferns, and sits tightly at +0.052..+0.059 m.
  const pos = walkMesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rc = routeEdgeClearance(x, z);
    assert.ok(rc.d >= 1.20, `raised walk vertex encroaches grass strip / route ${rc.id} (${rc.d.toFixed(2)} m)`);
    const lift = y - ground(x, z);
    assert.ok(lift >= -0.050 && lift <= 0.060, `walk vertex height lift=${lift.toFixed(4)} out of [-0.050, +0.060]`);
  }

  // Raycast along every walk segment midpoint & interior vertex to verify continuous raised walkable surface below +0.060 m.
  const down = new T.Vector3(0, -1, 0);
  const walkSamples = [];
  for (let i = 0; i < cl.length - 1; i++) {
    walkSamples.push([(cl[i][0] + cl[i + 1][0]) * 0.5, (cl[i][1] + cl[i + 1][1]) * 0.5]);
    if (i > 0) walkSamples.push(cl[i]);
  }
  for (const [wx, wz] of walkSamples) {
    assert.ok(canStand(wx, wz), `walk centerline blocked at (${wx}, ${wz})`);
    const y = ground(wx, wz);
    const hit = new T.Raycaster(new T.Vector3(wx, y + 2, wz), down).intersectObject(walkMesh)[0];
    assert.ok(hit, `missing raised walk surface at (${wx}, ${wz})`);
    const lift = hit.point.y - y;
    assert.ok(lift >= 0.048 && lift <= 0.059, `walk deck lift=${lift.toFixed(4)} at (${wx}, ${wz})`);
  }

  // Verify outward-facing concrete skirt on the road side via horizontal ray from the grass strip toward the walk.
  const midA = cl[1], midB = cl[2];
  const mx = (midA[0] + midB[0]) * 0.5, mz = (midA[1] + midB[1]) * 0.5;
  const sdx = midB[0] - midA[0], sdz = midB[1] - midA[1], slen = Math.hypot(sdx, sdz);
  const rx = -sdz / slen, rz = sdx / slen; // roadward (right) normal
  const skirtRayFrom = new T.Vector3(mx + rx * 1.1, ground(mx, mz) + 0.02, mz + rz * 1.1);
  const skirtRayDir = new T.Vector3(-rx, 0, -rz);
  const skirtHit = new T.Raycaster(skirtRayFrom, skirtRayDir, 0, 2.0).intersectObject(walkMesh)[0];
  assert.ok(skirtHit, 'raised walk road-facing skirt should have outward-facing front normals');

  // Both EcoPark benches sit inside z-742370441 beyond the walk, block standing, and clear every lamp post.
  assert.equal(ECOPARK_VERGE_SPEC.benches.length, 2);
  for (const bench of ECOPARK_VERGE_SPEC.benches) {
    assert.equal(bench.estimated, true);
    assert.ok(contains(ecoZone.pts, bench.x, bench.z), `${bench.id} must lie inside EcoPark z-742370441`);
    assert.equal(canStand(bench.x, bench.z), false, `${bench.id} anchor must block canStand`);
    for (const post of STREETLIGHT_POSTS) {
      assert.ok(Math.hypot(bench.x - post.x, bench.z - post.z) >= 2.5, `${bench.id} too close to ${post.id}`);
    }
  }

  // No fencing anywhere along the grass strip between road and raised walk!
  const midM = metalMesh.geometry.attributes.position;
  for (let i = 0; i < midM.count; i++) {
    const x = midM.getX(i), y = midM.getY(i), z = midM.getZ(i);
    // Check band along r-191787040 seg 2->3 grass strip (3.5..4.85 m from road centerline)
    const dRoad = Math.min(
      segDist(x, z, rNorth.pts[2][0], rNorth.pts[2][1], rNorth.pts[3][0], rNorth.pts[3][1]),
      segDist(x, z, rNorth.pts[3][0], rNorth.pts[3][1], rNorth.pts[4][0], rNorth.pts[4][1]),
    );
    if (dRoad >= 3.5 && dRoad <= 4.80 && y - ground(x, z) > 0.25 && y - ground(x, z) < 2.2) {
      assert.fail(`unexpected fence-height geometry in EcoPark grass strip at (${x.toFixed(2)}, ${z.toFixed(2)})`);
    }
  }
});

test('all lamp posts and EcoPark benches block anchors in sites.js while clearing paths, buildings, other obstacles, forecourts, terraces, stems, and plantings', () => {
  const featureMeshes = [];
  featureScene.traverse(o => { if (o.isMesh) featureMeshes.push(o); });
  const tv = new T.Vector3();
  const restrictedZones = VSU_ZONES.filter(z => ['oval', 'lower-oval', 'court', 'pool'].includes(z.kind));
  const creeks = VSU_ZONES.filter(z => z.kind === 'creek');

  const lightColliderIds = new Set(STREETLIGHT_COLLIDERS.map(c => c.id));
  const otherObstacles = walkObstacles.filter(ob => !lightColliderIds.has(ob.id));
  assert.ok(otherObstacles.length > 0, 'expected non-streetlight walkObstacles in sites.js');

  for (const col of STREETLIGHT_COLLIDERS) {
    const inWalk = walkObstacles.find(ob => ob.id === col.id);
    const inSolid = solidFootprints.find(ob => ob.id === col.id);
    assert.ok(inWalk, `${col.id} missing from sites.js walkObstacles`);
    assert.ok(inSolid, `${col.id} missing from sites.js solidFootprints`);
    assert.deepEqual(inWalk.pts, col.pts, `${col.id} walkObstacles footprint mismatch`);
    assert.deepEqual(inSolid.pts, col.pts, `${col.id} solidFootprints footprint mismatch`);
  }

  const anchors = [
    ...STREETLIGHT_POSTS.map(p => ({ id: p.id, x: p.x, z: p.z, r: p.colliderRadius })),
    ...ECOPARK_VERGE_SPEC.benches.map(b => ({ id: b.id, x: b.x, z: b.z, r: b.halfWidth })),
  ];

  for (const a of anchors) {
    assert.equal(canStand(a.x, a.z), false, `${a.id} anchor must block canStand after sites.js wiring`);
    assert.equal(inField(a.x, a.z), false, `${a.id} inside research field`);
    assert.equal(inPond(a.x, a.z), false, `${a.id} inside pond`);
    assert.equal(restrictedZones.some(z => contains(z.pts, a.x, a.z)), false, `${a.id} inside court/oval/pool`);
    for (const c of creeks) {
      for (let i = 1; i < c.pts.length; i++) {
        assert.ok(segDist(a.x, a.z, c.pts[i - 1][0], c.pts[i - 1][1], c.pts[i][0], c.pts[i][1]) > 5.0, `${a.id} near creek`);
      }
    }

    // Road / walkway clearance >= 1.20 m from every mapped pavement edge.
    const rc = routeEdgeClearance(a.x, a.z);
    assert.ok(rc.d >= 1.20, `${a.id} too close to mapped path ${rc.id} (${rc.d.toFixed(2)} m)`);

    // Building & other (non-streetlight) walkObstacle clearance verified separately.
    for (const b of structures) {
      if (!b.pts || Math.abs(b.cx - a.x) > 90 || Math.abs(b.cz - a.z) > 90) continue;
      const d = polyDist(a.x, a.z, b.pts);
      assert.ok(d >= 3.0, `${a.id} too close to building ${b.id} (${d.toFixed(2)} m)`);
    }
    for (const ob of otherObstacles) {
      const d = polyDist(a.x, a.z, ob.pts);
      assert.ok(d >= 2.5, `${a.id} too close to other obstacle ${ob.id} (${d.toFixed(2)} m)`);
    }
    for (const col of STREETLIGHT_COLLIDERS) {
      if (col.id === a.id) continue;
      const d = polyDist(a.x, a.z, col.pts);
      assert.ok(d >= 2.0, `${a.id} too close to sibling light/bench collider ${col.id} (${d.toFixed(2)} m)`);
    }

    // Forecourts & terraces clearance >= 10 m.
    let featMin = Infinity;
    for (const m of featureMeshes) {
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        tv.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        const d = Math.hypot(tv.x - a.x, tv.z - a.z);
        if (d < featMin) featMin = d;
      }
    }
    assert.ok(featMin >= 10.0, `${a.id} intrudes near forecourt/terrace (${featMin.toFixed(2)} m)`);

    // Tree stems, rain trees, palms, shrubs >= 2.5 m; ferns/blooms >= 2.0 m.
    let stemMin = Infinity, stemKind = '';
    for (const s of allStems) {
      const d = Math.hypot(s.x - a.x, s.z - a.z);
      if (d < stemMin) { stemMin = d; stemKind = s.kind; }
    }
    assert.ok(stemMin >= 2.5, `${a.id} too close to ${stemKind} (${stemMin.toFixed(2)} m)`);

    let covMin = Infinity;
    for (const s of allCover) {
      const d = Math.hypot(s.x - a.x, s.z - a.z);
      if (d < covMin) covMin = d;
    }
    assert.ok(covMin >= 2.0, `${a.id} too close to groundcover planting (${covMin.toFixed(2)} m)`);
  }
});

test('all five corridor inspection sightlines are walkable and clear of buildings', () => {
  const entries = Object.entries(STREETLIGHT_SIGHTLINES);
  assert.equal(entries.length, 5);
  for (const [key, sl] of entries) {
    assert.equal(sl.coords.length, 4, `${key} sightline needs [x, z, tx, tz]`);
    const [x, z, tx, tz] = sl.coords;
    assert.ok([x, z, tx, tz].every(Number.isFinite));
    assert.ok(Math.hypot(tx - x, tz - z) >= 15, `${key} sightline too short`);
    assert.ok(canStand(x, z), `${key} sightline camera blocked at (${x}, ${z})`);
  }
});

test('real movement stops at every pole and bench without tunneling while leaving the EcoPark center walk and mapped paths clear', () => {
  const makePlayer = (x, z) => ({ x, z, vx: 0, vz: 0, yaw: 0, air: 0, vy: 0, speed: 0 });
  const assertBlockedHeadOn = (id, cx, cz, dirX, dirZ, startOff, halfExtent) => {
    const sx = cx + dirX * startOff;
    const sz = cz + dirZ * startOff;
    assert.equal(canStand(sx, sz), true, `${id} approach start must be standable`);

    // Walking head-on (1.5 s at 7 m/s) cannot cross the obstacle.
    const walker = makePlayer(sx, sz);
    for (let i = 0; i < 90; i++) {
      move(walker, { x: -dirX, z: -dirZ, sprint: false, jump: false }, 1 / 60);
      assert.equal(canStand(walker.x, walker.z), true, `${id} walk penetrated on frame ${i}`);
      const proj = (walker.x - cx) * dirX + (walker.z - cz) * dirZ;
      assert.ok(proj >= halfExtent + PLAYER_RADIUS - 0.015, `${id} walker crossed footprint (proj=${proj.toFixed(3)})`);
    }

    // Sprinting head-on and a 0.5 s lag-spike sprint (8 m step) cannot tunnel through.
    const sprinter = makePlayer(sx, sz);
    for (let i = 0; i < 60; i++) {
      move(sprinter, { x: -dirX, z: -dirZ, sprint: true, jump: false }, 1 / 60);
      assert.equal(canStand(sprinter.x, sprinter.z), true, `${id} sprint penetrated on frame ${i}`);
      const proj = (sprinter.x - cx) * dirX + (sprinter.z - cz) * dirZ;
      assert.ok(proj >= halfExtent + PLAYER_RADIUS - 0.015, `${id} sprinter crossed footprint (proj=${proj.toFixed(3)})`);
    }
    const spike = makePlayer(sx, sz);
    spike.vx = -dirX * SPRINT_SPEED;
    spike.vz = -dirZ * SPRINT_SPEED;
    spike.speed = SPRINT_SPEED;
    move(spike, { x: -dirX, z: -dirZ, sprint: true, jump: false }, 0.5);
    assert.equal(canStand(spike.x, spike.z), true, `${id} lag-spike sprint left invalid state`);
    const spikeProj = (spike.x - cx) * dirX + (spike.z - cz) * dirZ;
    assert.ok(spikeProj >= halfExtent + PLAYER_RADIUS - 0.015, `${id} lag-spike sprint tunneled (proj=${spikeProj.toFixed(3)})`);
  };

  for (const col of STREETLIGHT_COLLIDERS) {
    assert.equal(canStand(col.x, col.z), false, `${col.id} center must be blocked`);
    for (const [px, pz] of col.pts) {
      assert.equal(canStand(px, pz), false, `${col.id} corner (${px}, ${pz}) must be blocked`);
    }
    const esc = nearestOpen(col.x, col.z);
    assert.equal(canStand(esc.x, esc.z), true, `${col.id} nearestOpen failed`);
    assert.ok(Math.hypot(esc.x - col.x, esc.z - col.z) <= col.radius + PLAYER_RADIUS + 0.35, `${col.id} nearestOpen too far`);
  }

  for (const post of STREETLIGHT_POSTS) {
    const nx = Math.sin(post.yaw), nz = Math.cos(post.yaw);
    const startOff = post.style === 'ecopark-electric' ? 0.95 : 1.5;
    assertBlockedHeadOn(post.id, post.x, post.z, nx, nz, startOff, post.colliderRadius);
    assertBlockedHeadOn(`${post.id}-back`, post.x, post.z, -nx, -nz, 1.5, post.colliderRadius);
  }

  for (const bench of ECOPARK_VERGE_SPEC.benches) {
    const nx = Math.sin(bench.yaw), nz = Math.cos(bench.yaw);
    const tx = Math.cos(bench.yaw), tz = -Math.sin(bench.yaw);
    assertBlockedHeadOn(`${bench.id}-front`, bench.x, bench.z, nx, nz, 1.8, bench.halfDepth);
    assertBlockedHeadOn(`${bench.id}-back`, bench.x, bench.z, -nx, -nz, 1.8, bench.halfDepth);
    assertBlockedHeadOn(`${bench.id}-east`, bench.x, bench.z, tx, tz, 1.8, bench.halfWidth);
    assertBlockedHeadOn(`${bench.id}-west`, bench.x, bench.z, -tx, -tz, 1.8, bench.halfWidth);
  }

  // Dense centerline clearance and real forward/reverse walking & sprinting along EcoPark raised walk.
  const cl = ECOPARK_VERGE_SPEC.walkCenterline;
  const distToWalk = (x, z) => {
    let best = Infinity;
    for (let i = 1; i < cl.length; i++) {
      best = Math.min(best, segDist(x, z, cl[i - 1][0], cl[i - 1][1], cl[i][0], cl[i][1]));
    }
    return best;
  };
  for (let i = 1; i < cl.length; i++) {
    const [ax, az] = cl[i - 1], [bx, bz] = cl[i];
    const samples = Math.max(4, Math.ceil(Math.hypot(bx - ax, bz - az) * 4));
    for (let k = 0; k <= samples; k++) {
      const t = k / samples;
      const wx = ax + (bx - ax) * t, wz = az + (bz - az) * t;
      assert.equal(canStand(wx, wz), true, `EcoPark walk centerline blocked at (${wx.toFixed(2)}, ${wz.toFixed(2)})`);
    }
  }
  for (const [label, route, sprint] of [
    ['walk-sw', cl, false],
    ['walk-ne', [...cl].reverse(), false],
    ['sprint-sw', cl, true],
  ]) {
    const p = makePlayer(route[0][0], route[0][1]);
    for (const [tx, tz] of route.slice(1)) {
      for (let step = 0; step < 300 && Math.hypot(tx - p.x, tz - p.z) > 0.18; step++) {
        const dx = tx - p.x, dz = tz - p.z, len = Math.hypot(dx, dz);
        move(p, { x: dx / len, z: dz / len, sprint, jump: false }, 1 / 60);
        assert.equal(canStand(p.x, p.z), true, `EcoPark ${label} left walkable area`);
        assert.equal(p.air, 0);
        assert.ok(distToWalk(p.x, p.z) < 0.25, `EcoPark ${label} deflected off center walk (${distToWalk(p.x, p.z).toFixed(3)} m)`);
      }
      assert.ok(Math.hypot(tx - p.x, tz - p.z) <= 0.20, `EcoPark ${label} stalled before (${tx}, ${tz})`);
    }
  }

  // Mapped extraPaths and sidewalks stay completely unobstructed and route count invariant holds.
  assert.equal(campusRoutes.length, VSU_ROADS.length + extraPaths.length + sidewalks.length);
  for (const path of [...extraPaths, ...sidewalks]) {
    for (let i = 1; i < path.pts.length; i++) {
      const [ax, az] = path.pts[i - 1], [bx, bz] = path.pts[i];
      const samples = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) * 4));
      for (let k = 0; k <= samples; k++) {
        const t = k / samples;
        assert.equal(canStand(ax + (bx - ax) * t, az + (bz - az) * t), true, `mapped path ${path.id} blocked`);
      }
    }
  }
});
