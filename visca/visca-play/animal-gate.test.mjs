import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes, extraPaths } from './paths.js';
import { smartMapEdges } from './smartmap-edges.js';
import { trees as surveyTrees } from './survey.js';
import { contains } from './sites.js';
import { canStand, move } from './motion.js';
import { streetView } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { buildScenery }, gateMod] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./scenery.js'),
  import('./animal-gate.js'),
]);
hooks.deregister();

const {
  buildAnimalGate,
  ANIMAL_SCIENCE_ID,
  ANIMAL_GATE_PIN,
  ANIMAL_GATE_SIGHTLINE,
} = gateMod;

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, campusRoutes, extraPaths, surveyTrees]);
const before = snapshot();

const scene = new T.Scene();
const built = buildAnimalGate(scene, ground);
scene.updateMatrixWorld(true);

const { group, frame } = built;
const paving = group.getObjectByName('Animal Science gateway paving');
const solid = group.getObjectByName('Animal Science gateway masonry & steel');
const palms = group.getObjectByName('Animal Science gateway palms');

const sceneryScene = new T.Scene();
buildScenery(sceneryScene, ground);
sceneryScene.updateMatrixWorld(true);

function roadClearance(x, z) {
  let best = Infinity;
  let nearestId = '';
  for (const r of VSU_ROADS) {
    const hw = (r.width ?? (r.kind === 'walkway' ? 2.5 : r.kind === 'avenue' ? 7.4 : 5.4)) / 2;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1];
      const [bx, bz] = r.pts[i];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz)) - hw;
      if (d < best) {
        best = d;
        nearestId = r.id;
      }
    }
  }
  return { d: best, id: nearestId };
}

function collectBoxColors(mesh, sMin, sMax, yMin, yMax, dMin, dMax) {
  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wy = pos.getY(i);
    const wz = pos.getZ(i);
    const [s, d] = frame.toSD(wx, wz);
    const yRel = wy - ground(wx, wz);
    if (s >= sMin && s <= sMax && yRel >= yMin && yRel <= yMax && d >= dMin && d <= dMax) {
      out.push([col.getX(i), col.getY(i), col.getZ(i)]);
    }
  }
  return out;
}

test('buildAnimalGate creates finite indexed static batches without mutating campus data', () => {
  built.update(0.016, 1.5, 680, 236);
  assert.equal(snapshot(), before);
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0], group);
  assert.ok(paving && solid && palms);
  assert.equal(group.children.length, 3);

  let totalTris = 0;
  for (const mesh of [paving, solid, palms]) {
    const { attributes, index } = mesh.geometry;
    assert.ok(index && index.count > 0);
    assert.equal(index.count % 3, 0);
    assert.equal(mesh.matrixAutoUpdate, false);
    for (const attr of Object.values(attributes)) {
      assert.ok(attr.array.every(Number.isFinite), mesh.name + ' non-finite attr');
    }
    assert.ok(index.array.every(i => i >= 0 && i < attributes.position.count), mesh.name + ' index OOB');

    const p = attributes.position;
    const vA = new T.Vector3();
    const vB = new T.Vector3();
    const vC = new T.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      vA.fromBufferAttribute(p, index.getX(i));
      vB.fromBufferAttribute(p, index.getX(i + 1));
      vC.fromBufferAttribute(p, index.getX(i + 2));
      const area = new T.Triangle(vA, vB, vC).getArea();
      assert.ok(area > 1e-6, `${mesh.name} degenerate triangle at ${i}: area=${area}`);
    }
    totalTris += index.count / 3;
  }
  assert.ok(totalTris > 2000 && totalTris < 12000, `unexpected triangle budget: ${totalTris}`);

  // Independent scene dispose cleanly tears down the group.
  const temp = new T.Scene();
  const handle = buildAnimalGate(temp, ground);
  assert.equal(temp.children.length, 1);
  handle.dispose();
  assert.equal(temp.children.length, 0);
});

test('gateway aligns to Animal Science b-191786984, frontage road and SmartMap spur sm-596 without guessing a full perimeter', () => {
  const das = VSU_BUILDINGS.find(b => b.id === ANIMAL_SCIENCE_ID);
  assert.ok(das && das.name.includes('Animal Science'));
  assert.ok(contains(das.pts, ANIMAL_GATE_PIN.x, ANIMAL_GATE_PIN.z), 'live pin inside b-191786984');

  // Origin sits on the SmartMap entry spur sm-596 centerline.
  const rawSpur = smartMapEdges[596];
  assert.ok(rawSpur);
  const a = [rawSpur[1] / 10, rawSpur[2] / 10];
  const b = [rawSpur[3] / 10, rawSpur[4] / 10];
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  const [ox, oz] = frame.origin;
  const crossDist = Math.abs((ox - a[0]) * dz - (oz - a[1]) * dx) / len;
  assert.ok(crossDist < 0.02, `gateway origin off sm-596 centerline by ${crossDist}`);

  // Frontage faces west (outward toward road) and leads east toward b-191786984.
  assert.ok(frame.out[0] < -0.99);
  assert.ok(Math.abs(frame.right[1] - 1) < 0.01);

  // Short verified roadside frontage only — never a guessed full compound perimeter.
  const pos = solid.geometry.attributes.position;
  let minS = Infinity, maxS = -Infinity, minFenceD = Infinity, maxFenceD = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const [s, d] = frame.toSD(pos.getX(i), pos.getZ(i));
    if (d > -3.0) { // Fence/gate/return band (excludes the two yard palms at d ~ -11 m)
      minS = Math.min(minS, s);
      maxS = Math.max(maxS, s);
      minFenceD = Math.min(minFenceD, d);
      maxFenceD = Math.max(maxFenceD, d);
    }
  }
  const frontageSpan = maxS - minS;
  const returnDepth = maxFenceD - minFenceD;
  assert.ok(frontageSpan > 16 && frontageSpan < 22, `short frontage span=${frontageSpan.toFixed(2)}`);
  assert.ok(returnDepth > 2.0 && returnDepth < 3.2, `short return depth=${returnDepth.toFixed(2)}`);

  // Completely clear of b-191786984 and every other mapped building footprint.
  for (const mesh of [paving, solid, palms]) {
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const wx = p.getX(i);
      const wz = p.getZ(i);
      assert.equal(contains(das.pts, wx, wz), false, `${mesh.name} inside b-191786984`);
      for (const building of VSU_BUILDINGS) {
        if (Math.abs(building.cx - wx) > 60 || Math.abs(building.cz - wz) > 60) continue;
        assert.equal(contains(building.pts, wx, wz), false, `${mesh.name} inside ${building.id}`);
      }
    }
  }
});

test('grey concrete path tracks grade tightly and open gateway lets players pass cleanly into the yard', () => {
  const down = new T.Vector3(0, -1, 0);
  for (let d = 1.25; d >= -18.35; d -= 0.55) {
    // A player needs half a metre of clearance at the 4.30 m gate.
    for (const s of [-1.60, -0.85, 0, 0.85, 1.60]) {
      const [wx, wz] = frame.toXZ(s, d);
      assert.ok(canStand(wx, wz), `blocked canStand at s=${s} d=${d}`);
      const y = ground(wx, wz);
      const ray = new T.Raycaster(new T.Vector3(wx, y + 3.2, wz), down);

      const pHit = ray.intersectObject(paving)[0];
      assert.ok(pHit, `missing concrete path surface at s=${s} d=${d}`);
      const lift = pHit.point.y - y;
      assert.ok(lift >= 0.024 && lift <= 0.044, `concrete path lift=${lift.toFixed(4)} at s=${s} d=${d}`);

      // No solid post, wall or gate leaf inside the 3.80 m entry path.
      const sHit = ray.intersectObject(solid)[0];
      assert.ok(!sHit || sHit.point.y <= y + 0.05, `solid obstruction on path at s=${s} d=${d}`);

      // Palm fronds remain high overhead above the entry path (>= 3.0 m headroom).
      const fHit = ray.intersectObject(palms)[0];
      assert.ok(!fHit || fHit.point.y >= y + 3.0, `low frond on path at s=${s} d=${d}`);
    }
  }

  // Simulate walking straight from the road through the open gate into the yard.
  const start = frame.toXZ(0, 4.5);
  const target = frame.toXZ(0, -14.0);
  const player = { x: start[0], z: start[1] };
  for (let i = 0; i < 200; i++) {
    move(player, { x: target[0] - player.x, z: target[1] - player.z }, 1 / 60);
    assert.ok(canStand(player.x, player.z));
  }
  const [endS, endD] = frame.toSD(player.x, player.z);
  assert.ok(Math.abs(endS) < 0.25 && endD < -12.0, `failed to walk through gateway: s=${endS} d=${endD}`);
});

test('the pickets, sign wall, masonry return and open leaves are solid',()=>{
  for(const [s,d] of [[-4,0],[-5.85,-1],[4,0],[7,0],[12,0],[2.36,-1],[-2.36,-1]]){
    assert.equal(canStand(...frame.toXZ(s,d)),false);
  }
});

test('all observed exterior elements are modeled with verified geometry and palette', () => {
  // 1. White square concrete posts with ball caps (main gate posts taller than fence posts).
  for (const [s, d, minH, maxH] of [
    [-2.35, 0, 2.55, 2.75],
    [+2.35, 0, 2.55, 2.75],
    [-5.85, 0, 2.25, 2.45],
    [+4.95, 0, 2.25, 2.45],
    [+8.35, 0, 2.25, 2.45],
    [+10.75, 0, 2.25, 2.45],
    [-5.85, -2.10, 2.05, 2.25],
  ]) {
    const [wx, wz] = frame.toXZ(s, d);
    const y = ground(wx, wz);
    const hit = new T.Raycaster(new T.Vector3(wx, y + 4.0, wz), new T.Vector3(0, -1, 0)).intersectObject(solid)[0];
    assert.ok(hit, `missing post at s=${s}, d=${d}`);
    const h = hit.point.y - y;
    assert.ok(h >= minH && h <= maxH, `post height=${h.toFixed(2)} at s=${s}, d=${d}`);
  }

  // 2. Left short white masonry return with dark painted animal silhouettes.
  const leftSilhouettes = collectBoxColors(solid, -5.5, -2.7, 0.50, 1.32, 0.111, 0.120);
  const darkCount = leftSilhouettes.filter(([r, g, b]) => r < 0.08 && g < 0.08 && b < 0.08).length;
  assert.ok(darkCount > 120, `expected dark painted animal silhouettes on left return, got ${darkCount} verts`);

  // 3. Open black slatted steel gate leaves on both sides of the opening.
  for (const side of [-1, 1]) {
    const sMin = side < 0 ? -2.55 : 2.05;
    const sMax = side < 0 ? -2.05 : 2.55;
    const leafCols = collectBoxColors(solid, sMin, sMax, 0.20, 1.95, -2.25, -0.20);
    const blackSteel = leafCols.filter(([r, g, b]) => r < 0.07 && g < 0.07 && b < 0.08).length;
    assert.ok(blackSteel > 200, `expected open black slatted gate leaf on side ${side}, got ${blackSteel} verts`);
  }

  // 4. Low weathered white wall beneath slim dark vertical steel pickets at right (Bays R1 & R3).
  for (const [s0, s1] of [[2.65, 4.65], [8.60, 10.50]]) {
    const lowWall = collectBoxColors(solid, s0, s1, 0.25, 0.78, -0.13, 0.13);
    const whiteVerts = lowWall.filter(([r, g, b]) => r > 0.55 && g > 0.55 && b > 0.45).length;
    assert.ok(whiteVerts > 16, `expected low weathered white wall in [${s0},${s1}]`);
    const pickets = collectBoxColors(solid, s0, s1, 0.85, 1.99, -0.02, 0.02);
    const darkPickets = pickets.filter(([r, g, b]) => r < 0.07 && g < 0.07 && b < 0.08).length;
    assert.ok(darkPickets > 250, `expected slim dark vertical steel pickets in [${s0},${s1}], got ${darkPickets}`);
  }

  // 5. Solid weathered white wall section with 3 distinct green/gold round emblems.
  const emblemSigs = [];
  for (const sc of [5.75, 6.65, 7.55]) {
    const cols = collectBoxColors(solid, sc - 0.35, sc + 0.35, 0.90, 1.64, 0.111, 0.165);
    const greens = cols.filter(([r, g, b]) => g > r * 1.4 && g > b * 1.4).length;
    const golds = cols.filter(([r, g, b]) => r > 0.55 && g > 0.32 && b < 0.18).length;
    assert.ok(greens > 30 && golds > 30, `emblem at s=${sc} needs green (${greens}) and gold (${golds}) verts`);
    emblemSigs.push(`${greens}:${golds}:${cols.length}`);
  }
  assert.equal(new Set(emblemSigs).size, 3, `expected 3 distinct emblem geometries/signatures, got ${emblemSigs}`);

  // The smaller, closed side gate between the low wall and the sign has
  // bars down to the pavement, unlike the pickets on the masonry bays.
  const bars = collectBoxColors(solid, 9.68, 10.54, 0.06, 0.24, -0.04, 0.04);
  assert.ok(bars.filter(([r,g,b]) => Math.max(r,g,b)<0.12).length >= 32);
  assert.equal(canStand(...frame.toXZ(10.1, 0)), false);

  // 6. Low weathered sign wall right.
  const signCols = collectBoxColors(solid, 11.0, 13.4, 0.30, 1.25, 0.16, 0.23);
  assert.ok(signCols.length > 200, 'expected right low weathered sign wall panel and lettering');
  const [sx, sz] = frame.toXZ(12.15, 0.04);
  const signHit = new T.Raycaster(
    new T.Vector3(sx, ground(sx, sz) + 3.0, sz),
    new T.Vector3(0, -1, 0),
  ).intersectObject(solid)[0];
  assert.ok(signHit && signHit.point.y - ground(sx, sz) < 1.30, 'right sign wall must remain low');

  // 7. Two palms inside the shaded yard flanking the concrete entry path.
  for (const [ps, pd] of [[-3.15, -10.80], [+3.25, -11.40]]) {
    const crownVerts = collectBoxColors(palms, ps - 3.0, ps + 3.0, 3.2, 8.2, pd - 3.0, pd + 3.0);
    assert.ok(crownVerts.length > 250, `expected palm crown at s=${ps}, d=${pd}`);
    const trunkVerts = collectBoxColors(solid, ps - 0.6, ps + 0.6, 0.0, 5.2, pd - 0.6, pd + 0.6);
    assert.ok(trunkVerts.length > 120, `expected palm trunk at s=${ps}, d=${pd}`);
  }
});

test('gateway clears mapped roads, survey trunks, live scenery obstacles, and sightlines', () => {
  // Mapped road carriageway clearances
  const sPos = solid.geometry.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const z = sPos.getZ(i);
    const rc = roadClearance(x, z);
    assert.ok(rc.d >= 1.15, `solid mesh too close to road ${rc.id}: ${rc.d.toFixed(3)} m at (${x.toFixed(2)},${z.toFixed(2)})`);
  }
  const pPos = paving.geometry.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    const x = pPos.getX(i);
    const y = pPos.getY(i);
    const z = pPos.getZ(i);
    if (y < ground(x, z)) continue;
    const rc = roadClearance(x, z);
    assert.ok(rc.d >= 0.0, `paving overlaps carriageway ${rc.id}: ${rc.d.toFixed(3)} m`);
  }

  // Survey mapped trunks (immutable OSM trees) and live scenery trunks/shrubs
  const scTrunks = [];
  const scShrubs = [];
  const mat = new T.Matrix4();
  const vec = new T.Vector3();
  sceneryScene.traverse(obj => {
    if (!obj.isInstancedMesh) return;
    const isTree = obj.name.includes(':trunk') || obj.name.includes(':rain');
    const isShrub = obj.name.includes(':shrub');
    if (!isTree && !isShrub) return;
    for (let i = 0; i < obj.count; i++) {
      obj.getMatrixAt(i, mat);
      vec.setFromMatrixPosition(mat);
      if (vec.x >= 675 && vec.x <= 745 && vec.z >= 210 && vec.z <= 265) {
        (isTree ? scTrunks : scShrubs).push([vec.x, vec.z]);
      }
    }
  });

  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const z = sPos.getZ(i);
    for (const [tx, tz] of surveyTrees) {
      assert.ok(Math.hypot(x - tx, z - tz) >= 5.0, `solid mesh too close to mapped tree (${tx},${tz})`);
    }
    for (const [tx, tz] of scTrunks) {
      assert.ok(Math.hypot(x - tx, z - tz) >= 2.5, `solid mesh too close to scenery trunk (${tx.toFixed(1)},${tz.toFixed(1)})`);
    }
    for (const [sx, sz] of scShrubs) {
      assert.ok(Math.hypot(x - sx, z - sz) >= 1.5, `solid mesh too close to scenery shrub (${sx.toFixed(1)},${sz.toFixed(1)})`);
    }
  }

  // Roadside sightline ANIMAL_GATE_SIGHTLINE is walkable and unobstructed to every observed feature.
  const [ex, ez, tx, tz] = ANIMAL_GATE_SIGHTLINE;
  assert.ok(canStand(ex, ez), 'sightline eye must stand on open road');
  assert.ok(Math.hypot(tx - ex, tz - ez) > 10, 'sightline distance > 10 m');
  const eye = new T.Vector3(ex, ground(ex, ez) + 1.65, ez);
  for (const [label, s, yOff, d, expectGateHit] of [
    ['left animal silhouettes', -4.0, 0.95, 0.12, true],
    ['open gateway passage', 0.0, 1.50, 0.0, false],
    ['right open gate leaf', 2.28, 1.10, -1.20, true],
    ['emblem 1', 5.75, 1.27, 0.14, true],
    ['emblem 2', 6.65, 1.27, 0.14, true],
    ['emblem 3', 7.55, 1.27, 0.14, true],
    ['right sign wall', 12.15, 0.72, 0.19, true],
  ]) {
    const [px, pz] = frame.toXZ(s, d);
    const target = new T.Vector3(px, ground(px, pz) + yOff, pz);
    const dir = target.clone().sub(eye).normalize();
    const dist = target.distanceTo(eye);
    const scHits = new T.Raycaster(eye, dir, 0.2, dist - 0.15).intersectObjects(sceneryScene.children, true);
    assert.equal(scHits.length, 0, `scenery blocks sightline to ${label}`);
    const gHits = new T.Raycaster(eye, dir, 0.2, dist + 0.5).intersectObjects(group.children, false);
    if (expectGateHit) {
      assert.ok(gHits.length > 0 && Math.abs(gHits[0].distance - dist) < 0.6, `sightline missed ${label}`);
    } else {
      assert.equal(gHits.length, 0, `open gateway center blocked along sightline`);
    }
  }

  // Existing default streetView(b-191786984) stays 100% clear of our gateway meshes.
  const das = VSU_BUILDINGS.find(b => b.id === ANIMAL_SCIENCE_ID);
  const sv = streetView(das);
  const svEye = new T.Vector3(sv.x, ground(sv.x, sv.z) + 1.65, sv.z);
  const svTgt = new T.Vector3(sv.tx, ground(sv.tx, sv.tz) + 2.0, sv.tz);
  const svRay = new T.Raycaster(svEye, svTgt.clone().sub(svEye).normalize(), 0, svTgt.distanceTo(svEye));
  assert.equal(svRay.intersectObjects(group.children, false).length, 0);
});
