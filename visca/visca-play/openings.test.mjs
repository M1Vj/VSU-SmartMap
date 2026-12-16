import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';
import { layout } from './sites.js';
import { canStand, move, PLAYER_RADIUS } from './motion.js';
import { streetView, tour } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [
  T,
  { ground },
  { Block },
  { carabaoCenter },
  { buildAnimalGate, ANIMAL_GATE_SIGHTLINE },
  { gazebo },
] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./buildings.js'),
  import('./carabao-center.js'),
  import('./animal-gate.js'),
  import('./gazebo.js'),
]);
hooks.deregister();

function makeLensCamera(x, y, z, tx, ty, tz, aspect = 1.6) {
  const fov = Math.min(103, Math.max(39, 2 * Math.atan(0.725 / aspect) * 180 / Math.PI));
  const cam = new T.PerspectiveCamera(fov, aspect, 0.1, 1000);
  cam.position.set(x, y, z);
  cam.lookAt(tx, ty, tz);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

function projectX(cam, v, width = 960) {
  const p = v.clone().project(cam);
  assert.ok(p.z > 0 && p.z < 1, 'projected point behind camera');
  return (p.x + 1) * width * 0.5;
}

function assertCleanGeometry(mesh, label) {
  const { attributes, index } = mesh.geometry;
  assert.ok(index && index.count > 0 && index.count % 3 === 0, `${label} missing indexed triangles`);
  for (const attr of Object.values(attributes)) {
    assert.ok(attr.array.every(Number.isFinite), `${label} non-finite attribute`);
  }
  const p = attributes.position;
  assert.ok(index.array.every(i => i >= 0 && i < p.count), `${label} index OOB`);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    assert.ok(new T.Triangle(a, b, c).getArea() > 1e-6, `${label} degenerate triangle at ${i}`);
  }
}

function walkRoute(from, to, maxSteps = 400) {
  assert.ok(canStand(from[0], from[1]), `walk start blocked at ${from}`);
  const p = { x: from[0], z: from[1], vx: 0, vz: 0, yaw: 0, air: 0, vy: 0 };
  for (let i = 0; i < maxSteps; i++) {
    const dx = to[0] - p.x, dz = to[1] - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.25) return p;
    move(p, { x: dx / dist, z: dz / dist }, 1 / 60);
    assert.ok(canStand(p.x, p.z), `blocked mid-walk at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  }
  assert.fail(`failed to reach ${to} from ${from}; stopped at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
}

// Build PCC mesh directly via carabaoCenter(spec) mirroring buildings.js setup.
function buildPCCMesh() {
  const building = VSU_BUILDINGS.find(b => b.id === 'b-191787017');
  assert.ok(building);
  const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const samples = [ground(building.cx, building.cz)];
  let frontIdx = 0, maxLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = a.distanceTo(b);
    if (len > maxLen) { maxLen = len; frontIdx = i; }
    samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
  }
  const bottom = Math.min(...samples) - 1;
  const floor = Math.max(...samples) + 0.12;
  const block = new Block();
  assert.equal(carabaoCenter({ block, building, ring, floor, bottom, ground }), true);
  const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
  mesh.updateMatrixWorld(true);

  const a = ring[frontIdx], b = ring[(frontIdx + 1) % ring.length];
  const len = a.distanceTo(b);
  const midX = (a.x + b.x) / 2, midZ = (a.y + b.y) / 2;
  const ux = (a.x - b.x) / len, uz = (a.y - b.y) / len;
  const nx = -uz, nz = ux;
  const toWorld = (x, z) => [midX + ux * x + nx * z, midZ + uz * x + nz * z];
  const toLocal = (wx, wz) => [(wx - midX) * ux + (wz - midZ) * uz, (wx - midX) * nx + (wz - midZ) * nz];
  return { building, mesh, toWorld, toLocal };
}

function buildGazeboMesh() {
  const building = VSU_BUILDINGS.find(b => b.id === 'b-360440991');
  assert.ok(building);
  const block = new Block();
  assert.equal(gazebo({ block, building, ground }), true);
  const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
  mesh.updateMatrixWorld(true);
  const { at, posts } = layout(building);
  let maxPostGround = -Infinity;
  for (const [px, pz] of posts) {
    maxPostGround = Math.max(maxPostGround, ground(...at(px, pz)));
  }
  const beamBotY = maxPostGround + 0.175 + 2.52;
  return { building, mesh, at, posts, maxPostGround, beamBotY };
}

test('PCC b-191787017 has partly-open dark square-grid leaves, short left concrete return, clear drive and collider fit', () => {
  const { building, mesh, toWorld, toLocal } = buildPCCMesh();
  assertCleanGeometry(mesh, 'PCC');

  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const down = new T.Vector3(0, -1, 0);

  // Existing driveway piers stay unmoved at x = +/-2.68, z = 10.50 (outer piers at +/-9.60).
  for (const [px, pz, minH] of [[-2.68, 10.50, 2.25], [2.68, 10.50, 2.25], [-9.60, 10.50, 1.60], [9.60, 10.50, 1.60]]) {
    const [wx, wz] = toWorld(px, pz);
    const hit = new T.Raycaster(new T.Vector3(wx, ground(wx, wz) + 4, wz), down).intersectObject(mesh)[0];
    assert.ok(hit && hit.point.y - ground(wx, wz) >= minH, `PCC pier missing/shifted at (${px},${pz})`);
  }

  // Both swing leaves angle partly open inward inside z in [8.15, 10.46], dark square-grid steel,
  // every leaf vertex stays non-standable against walk-sites.js collider (x in [+/-2.36..+/-2.74], z in [8.18..10.46]).
  const leafVerts = { '-1': [], '1': [] };
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
    const [lx, lz] = toLocal(wx, wz);
    const yRel = wy - ground(wx, wz);
    if (lz >= 8.10 && lz <= 10.46 && Math.abs(lx) >= 1.75 && Math.abs(lx) <= 2.46 && yRel >= 0.18 && yRel <= 2.08) {
      const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
      if (r < 0.06 && g < 0.06 && b < 0.08) {
        const side = lx < 0 ? '-1' : '1';
        leafVerts[side].push({ lx, lz, yRel, wx, wz });
      }
    }
  }
  for (const side of [-1, 1]) {
    const verts = leafVerts[String(side)];
    assert.ok(verts.length > 400, `PCC side ${side} dark square-grid leaf under-modeled (${verts.length} verts)`);
    const absXs = verts.map(v => Math.abs(v.lx));
    const minAbsX = Math.min(...absXs);
    const maxAbsX = Math.max(...absXs);
    // Tapers inward from pier (~2.39 m) to partly-open tip (~1.90 m), preserving >= 3.76 m clear drive.
    assert.ok(minAbsX >= 1.88 && minAbsX <= 2.02, `PCC side ${side} tip |x|=${minAbsX.toFixed(3)} out of partly-open range`);
    assert.ok(maxAbsX >= 2.34, `PCC side ${side} hinge not anchored at pier (${maxAbsX.toFixed(3)})`);
    let maxColliderOffset = 0;
    for (const v of verts) {
      assert.equal(canStand(v.wx, v.wz), false, `PCC side ${side} leaf clips into walkable space at (${v.lx.toFixed(2)},${v.lz.toFixed(2)})`);
      const dx = Math.max(0, 2.36 - Math.abs(v.lx), Math.abs(v.lx) - 2.74);
      const dz = Math.max(0, 8.18 - v.lz, v.lz - 10.46);
      maxColliderOffset = Math.max(maxColliderOffset, Math.hypot(dx, dz));
    }
    assert.ok(maxColliderOffset < PLAYER_RADIUS, `PCC side ${side} leaf exceeds collider tolerance: ${maxColliderOffset.toFixed(3)} m`);
  }

  // Sightline check: BOTH leaves are directly visible (unoccluded, not edge-on) from streetView AND centered walking view.
  const sv = streetView(building);
  const svY = ground(sv.x, sv.z);
  const svCam = makeLensCamera(sv.x, svY + 1.65, sv.z, sv.tx, svY + 2.25, sv.tz);
  const [walkX, walkZ] = toWorld(0, 17.5);
  const [tgtX, tgtZ] = toWorld(0, 0);
  const walkY = ground(walkX, walkZ);
  const walkCam = makeLensCamera(walkX, walkY + 1.65, walkZ, tgtX, walkY + 1.65, tgtZ);

  for (const side of [-1, 1]) {
    const [hx, hz] = toWorld(side * 2.39, 10.44);
    const [tx, tz] = toWorld(side * 1.92, 8.23);
    const [mx, mz] = toWorld(side * 2.155, 9.335);
    const gHinge = ground(hx, hz);
    const hPt = new T.Vector3(hx, gHinge + 1.11, hz);
    const tPt = new T.Vector3(tx, gHinge + 1.11, tz);
    const mPt = new T.Vector3(mx, gHinge + 1.11, mz);

    assert.ok(Math.abs(projectX(svCam, tPt) - projectX(svCam, hPt)) >= 18, `PCC side ${side} leaf too edge-on in streetView`);
    assert.ok(Math.abs(projectX(walkCam, tPt) - projectX(walkCam, hPt)) >= 70, `PCC side ${side} leaf too narrow in walking view`);

    // Unoccluded ray from streetView and walking eye straight onto mid-rail of each leaf.
    for (const [label, eye] of [['streetView', svCam.position], ['walk', walkCam.position]]) {
      const dir = mPt.clone().sub(eye).normalize();
      const dist = mPt.distanceTo(eye);
      const hit = new T.Raycaster(eye, dir, 0.2, dist + 0.5).intersectObject(mesh)[0];
      assert.ok(hit && Math.abs(hit.distance - dist) < 0.35, `PCC side ${side} leaf occluded in ${label}`);
    }

    // Verify open square-grid infill (both dark bars and open square daylight apertures).
    let gridHits = 0, gridGaps = 0;
    const inwardRad = 12 * Math.PI / 180;
    for (let u = 0.16; u <= 2.10; u += 0.03) {
      const lx = side * (2.39 - Math.sin(inwardRad) * u);
      const lz = 10.44 - Math.cos(inwardRad) * u;
      const [px, pz] = toWorld(lx, lz);
      const [ox, oz] = toWorld(lx - side * 0.45 * Math.cos(inwardRad), lz + 0.45 * Math.sin(inwardRad));
      const y = gHinge + 1.48;
      const o = new T.Vector3(ox, y, oz);
      const p = new T.Vector3(px, y, pz);
      const hit = new T.Raycaster(o, p.clone().sub(o).normalize(), 0.05, 0.90).intersectObject(mesh)[0];
      if (hit) gridHits++; else gridGaps++;
    }
    assert.ok(gridHits >= 8 && gridGaps >= 20, `PCC side ${side} leaf lacks open square grid (hits=${gridHits}, gaps=${gridGaps})`);
  }

  // Short left concrete return (x in [-5.05, -2.98], z near 10.50) reads as light concrete, not dark green,
  // while outer left and right perimeter runs stay dark green and collider-backed.
  let concreteVerts = 0, leftGreenVerts = 0, rightGreenVerts = 0;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
    const [lx, lz] = toLocal(wx, wz);
    const yRel = wy - ground(wx, wz);
    if (lz < 10.30 || lz > 10.72 || yRel < 0.35 || yRel > 1.20) continue;
    const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    if (lx >= -5.05 && lx <= -2.98) {
      if (r > 0.55 && g > 0.55 && b > 0.45) concreteVerts++;
      assert.equal(g > r * 1.6 && g > 0.04, false, 'short left concrete return unexpectedly green');
    } else if (lx >= -9.30 && lx <= -5.30 && g > r * 1.6) {
      leftGreenVerts++;
    } else if (lx >= 3.05 && lx <= 9.30 && g > r * 1.6) {
      rightGreenVerts++;
    }
  }
  assert.ok(concreteVerts >= 24, `missing short left concrete return (${concreteVerts} verts)`);
  assert.ok(leftGreenVerts >= 16 && rightGreenVerts >= 16, 'missing collider-backed perimeter returns');
  assert.equal(canStand(...toWorld(-4.0, 10.50)), false, 'short left concrete return must be solid');

  // Clear central driveway: walking through gate succeeds and rays across [-1.75..+1.75] hit only flat paving.
  for (let z = 3; z <= 15; z += 1.5) {
    for (const x of [-1.75, 0, 1.75]) {
      const [wx, wz] = toWorld(x, z);
      assert.ok(canStand(wx, wz), `PCC drive blocked at (${x},${z})`);
      const hit = new T.Raycaster(new T.Vector3(wx, ground(wx, wz) + 3.5, wz), down).intersectObject(mesh)[0];
      assert.ok(!hit || hit.point.y <= ground(wx, wz) + 0.08, `PCC solid obstruction in drive at (${x},${z})`);
    }
  }
  walkRoute(toWorld(0, 16), toWorld(0, 2.5));
});

test('Animal Science b-191786984 gate has partly-open vertical-bar leaves with curved bottom detail, separate right pedestrian gate and collider fit', () => {
  const scene = new T.Scene();
  const built = buildAnimalGate(scene, ground);
  scene.updateMatrixWorld(true);
  const { group, frame } = built;
  const solid = group.getObjectByName('Animal Science gateway masonry & steel');
  assertCleanGeometry(solid, 'Animal Gate solid');

  const pos = solid.geometry.attributes.position;
  const col = solid.geometry.attributes.color;

  // Inspect both main gate leaves: partly open inward, dark steel, non-standable & within collider tolerance.
  for (const side of [-1, 1]) {
    let darkCount = 0;
    let upperDark = 0;
    let bottomCurveDark = 0;
    let minAbsS = Infinity;
    let maxColliderOffset = 0;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
      const [s, d] = frame.toSD(wx, wz);
      const yRel = wy - ground(wx, wz);
      if (d < -2.25 || d > -0.21 || side * s < 1.65 || side * s > 2.32 || yRel < 0.14 || yRel > 2.02) continue;
      const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
      if (r < 0.07 && g < 0.07 && b < 0.08) {
        darkCount++;
        if (yRel >= 1.25 && yRel <= 1.85) upperDark++;
        if (yRel >= 0.19 && yRel <= 0.43) bottomCurveDark++;
        minAbsS = Math.min(minAbsS, Math.abs(s));
        assert.equal(canStand(wx, wz), false, `Animal Gate side ${side} leaf vertex standable at s=${s.toFixed(2)},d=${d.toFixed(2)}`);
        const ds = Math.max(0, 2.18 - Math.abs(s), Math.abs(s) - 2.54);
        const dd = Math.max(0, -2.00 - d, d - 0.00);
        maxColliderOffset = Math.max(maxColliderOffset, Math.hypot(ds, dd));
      }
    }
    assert.ok(darkCount > 800, `Animal Gate side ${side} leaf under-modeled (${darkCount} verts)`);
    assert.ok(minAbsS >= 1.74 && minAbsS <= 1.86, `Animal Gate side ${side} tip |s|=${minAbsS.toFixed(3)} out of partly-open range`);
    assert.ok(maxColliderOffset < PLAYER_RADIUS, `Animal Gate side ${side} exceeds collider tolerance: ${maxColliderOffset.toFixed(3)} m`);
    // Curved detail near bottom (0.24 m band) must carry denser dark steel geometry than upper vertical bars (0.60 m band).
    assert.ok(bottomCurveDark > upperDark * 1.5, `Animal Gate side ${side} missing fine curved detail near bottom (${bottomCurveDark} vs upper ${upperDark})`);
  }

  // Verify vertical-bar structure (not horizontal slats): sweeping horizontally across the upper panel of the right leaf
  // at constant height yRel=1.55 hits discrete vertical bars AND passes through daylight gaps between bars.
  const inwardRad = (13 * Math.PI) / 180;
  let barHits = 0, barGaps = 0;
  for (let u = 0.12; u <= 1.88; u += 0.022) {
    const ls = 2.24 - Math.sin(inwardRad) * u;
    const ld = -0.20 - Math.cos(inwardRad) * u;
    const [wx, wz] = frame.toXZ(ls, ld);
    const [ox, oz] = frame.toXZ(ls - 0.40 * Math.cos(inwardRad), ld + 0.40 * Math.sin(inwardRad));
    const y = ground(wx, wz) + 1.55;
    const origin = new T.Vector3(ox, y, oz);
    const target = new T.Vector3(wx, y, wz);
    const hit = new T.Raycaster(origin, target.clone().sub(origin).normalize(), 0.05, 0.80).intersectObject(solid)[0];
    if (hit) barHits++; else barGaps++;
  }
  assert.ok(barHits >= 12 && barGaps >= 20, `Animal Gate main leaf should have vertical bars with daylight gaps (hits=${barHits}, gaps=${barGaps})`);

  // Walking & roadside sightlines: BOTH main leaves are visible (unoccluded, not edge-on) + pedestrian gate on far right visible.
  const [ex, ez, tx, tz] = ANIMAL_GATE_SIGHTLINE;
  const ey = ground(ex, ez);
  const svCam = makeLensCamera(ex, ey + 1.65, ez, tx, ey + 1.95, tz);
  const [wx0, wz0] = frame.toXZ(0, 9.0);
  const [wt0, wt1] = frame.toXZ(0, -10.0);
  const walkCam = makeLensCamera(wx0, ground(wx0, wz0) + 1.65, wz0, wt0, ground(wx0, wz0) + 1.65, wt1);

  for (const side of [-1, 1]) {
    const [hs, hd] = [side * 2.24, -0.20];
    const [ts, td] = [side * (2.24 - 2.00 * Math.sin(inwardRad)), -0.20 - 2.00 * Math.cos(inwardRad)];
    const [ms, md] = [(hs + ts) * 0.5, (hd + td) * 0.5];
    const [hwx, hwz] = frame.toXZ(hs, hd);
    const [twx, twz] = frame.toXZ(ts, td);
    const [mwx, mwz] = frame.toXZ(ms, md);
    const hPt = new T.Vector3(hwx, ground(hwx, hwz) + 1.115, hwz);
    const tPt = new T.Vector3(twx, ground(twx, twz) + 1.115, twz);
    const mPt = new T.Vector3(mwx, ground(mwx, mwz) + 1.115, mwz);

    assert.ok(Math.abs(projectX(svCam, tPt) - projectX(svCam, hPt)) >= 20, `Animal Gate side ${side} too edge-on in street sightline`);
    assert.ok(Math.abs(projectX(walkCam, tPt) - projectX(walkCam, hPt)) >= 45, `Animal Gate side ${side} too edge-on in walking view`);
    for (const [label, eye] of [['streetView', svCam.position], ['walk', walkCam.position]]) {
      const dir = mPt.clone().sub(eye).normalize();
      const dist = mPt.distanceTo(eye);
      const hit = new T.Raycaster(eye, dir, 0.2, dist + 0.4).intersectObject(solid)[0];
      assert.ok(hit && Math.abs(hit.distance - dist) < 0.35, `Animal Gate side ${side} leaf occluded in ${label}`);
    }
  }

  // Separate narrow pedestrian gate on far right (s in [9.66, 10.59]) with vertical bars + curved bottom detail,
  // separated from broad left entry (s = 0) and hitting solid collider.
  let pedBottomCurve = 0;
  for (let i = 0; i < pos.count; i++) {
    const [s, d] = frame.toSD(pos.getX(i), pos.getZ(i));
    const yRel = pos.getY(i) - ground(pos.getX(i), pos.getZ(i));
    if (s >= 9.68 && s <= 10.57 && Math.abs(d) <= 0.035 && yRel >= 0.16 && yRel <= 0.42) {
      if (col.getX(i) < 0.08 && col.getY(i) < 0.08 && col.getZ(i) < 0.09) pedBottomCurve++;
    }
  }
  assert.ok(pedBottomCurve >= 120, `far-right narrow pedestrian gate missing curved bottom bars (${pedBottomCurve} verts)`);
  assert.equal(canStand(...frame.toXZ(10.12, 0)), false);

  // Broad left entry remains fully walkable.
  walkRoute(frame.toXZ(0, 5.0), frame.toXZ(0, -12.0));
  built.dispose();
});

test('Gazebo b-360440991 has dark diagonal lattice across upper side bays above head height with center & through-view open', () => {
  const { building, mesh, at, posts, maxPostGround, beamBotY } = buildGazeboMesh();
  assertCleanGeometry(mesh, 'Gazebo');

  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const { cx, cz } = building;
  const R_POST = 7.7 * 0.47;
  const maxDeckY = maxPostGround + 0.175;
  const sideBays = new Set([1, 2, 3, 5, 6, 7]);
  const openBays = new Set([0, 4]); // 4->5 NW center entrance, 0->1 SE opposite through-view

  // Classify dark lattice vertices by octagonal bay sector (mid-angle = (i + 1) * 45 deg).
  const bayCounts = Array(8).fill(0);
  let lowestLatticeY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
    if (wy < beamBotY - 1.20 || wy > beamBotY - 0.001) continue;
    const dx = wx - cx, dz = wz - cz;
    const rad = Math.hypot(dx, dz);
    if (rad < R_POST - 0.45 || rad > R_POST + 0.15) continue;
    const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    if (r < 0.06 && g < 0.06 && b < 0.06) {
      const ang = ((Math.atan2(dz, dx) * 180 / Math.PI) + 360) % 360;
      const bay = Math.floor(((ang - 22.5 + 360) % 360) / 45);
      bayCounts[bay]++;
      lowestLatticeY = Math.min(lowestLatticeY, wy);
    }
  }

  for (const b of sideBays) {
    assert.ok(bayCounts[b] > 200, `Gazebo upper side bay ${b} missing dark diagonal lattice (${bayCounts[b]} verts)`);
  }
  for (const b of openBays) {
    assert.equal(bayCounts[b], 0, `Gazebo open center/through-view bay ${b} unexpectedly has lattice (${bayCounts[b]} verts)`);
  }

  // Headroom strictly >= 2.00 m above even the highest uphill gazebo deck.
  const clearHeadroom = lowestLatticeY - maxDeckY;
  assert.ok(clearHeadroom >= 1.995, `Gazebo upper lattice too low: headroom=${clearHeadroom.toFixed(3)} m`);

  // Verify true diagonal (+45 / -45 deg) lattice faces exist inside the upper side bays.
  const idx = mesh.geometry.index;
  const vA = new T.Vector3(), vB = new T.Vector3(), vC = new T.Vector3(), nrm = new T.Vector3();
  let diagonalFaces = 0;
  for (let k = 0; k < idx.count; k += 3) {
    const ia = idx.getX(k), ib = idx.getX(k + 1), ic = idx.getX(k + 2);
    const ym = (pos.getY(ia) + pos.getY(ib) + pos.getY(ic)) / 3;
    if (ym < beamBotY - 0.52 || ym > beamBotY - 0.04) continue;
    if (col.getX(ia) >= 0.06 || col.getY(ia) >= 0.06 || col.getZ(ia) >= 0.06) continue;
    vA.fromBufferAttribute(pos, ia);
    vB.fromBufferAttribute(pos, ib);
    vC.fromBufferAttribute(pos, ic);
    nrm.subVectors(vB, vA).cross(vC.clone().sub(vA)).normalize();
    // Side faces of 45 deg diagonal beams have |ny| near sin(45 deg) = 0.707.
    if (Math.abs(nrm.y) > 0.55 && Math.abs(nrm.y) < 0.85) diagonalFaces++;
  }
  assert.ok(diagonalFaces >= 200, `Gazebo upper lattice lacks diagonal 45 deg faces (found ${diagonalFaces})`);

  // Sightline verification from actual gazebo tour view (227.6, -100.2) -> (238.5, -86.9):
  const gazStop = tour.find(t => t.id === 'gazebo');
  const sv = streetView(gazStop);
  const eye = new T.Vector3(sv.x, ground(sv.x, sv.z) + 1.65, sv.z);

  // 1. Center & through-view rays (from NW camera through center bay 4->5 and out SE bay 0->1)
  //    stay 100% open at walking eye height, head height, and upper bay height (below ring beam).
  const dirNWtoSE = new T.Vector3(cx - sv.x, 0, cz - sv.z).normalize();
  for (const targetY of [ground(cx, cz) + 1.25, ground(cx, cz) + 1.85, beamBotY - 0.28]) {
    const throughPt = new T.Vector3(cx, targetY, cz);
    const rayDir = throughPt.clone().sub(eye).normalize();
    const hits = new T.Raycaster(eye, rayDir, 0.2, 32).intersectObject(mesh);
    assert.equal(hits.length, 0, `Gazebo center through-view blocked at y=${targetY.toFixed(2)} (hit dist=${hits[0]?.distance.toFixed(2)})`);
  }

  // 2. Both front-flanking upper side bays (bay 3->4 and bay 5->6) have dark lattice visible below green eave!
  for (const bayIdx of [3, 5]) {
    const nextIdx = (bayIdx + 1) % 8;
    const p0 = at(...posts[bayIdx]), p1 = at(...posts[nextIdx]);
    let hitsOnBay = 0;
    for (const frac of [0.25, 0.38, 0.50, 0.62, 0.75]) {
      const tx = p0[0] + (p1[0] - p0[0]) * frac;
      const tz = p0[1] + (p1[1] - p0[1]) * frac;
      const ty = beamBotY - 0.34; // Clearly below green scalloped eave overhang from streetView
      const tgt = new T.Vector3(tx, ty, tz);
      const dir = tgt.clone().sub(eye).normalize();
      const dist = tgt.distanceTo(eye);
      const hit = new T.Raycaster(eye, dir, 0.2, dist + 0.25).intersectObject(mesh)[0];
      if (hit && Math.abs(hit.distance - dist) < 0.20) hitsOnBay++;
    }
    assert.ok(hitsOnBay >= 2, `Gazebo upper side bay ${bayIdx}->${nextIdx} lattice not visible under green eave (hits=${hitsOnBay})`);
  }

  // 3. Walking straight through the gazebo NW->SE (bay 4->5 to bay 0->1) stays completely open.
  const nwStart = [cx - dirNWtoSE.x * 5.2, cz - dirNWtoSE.z * 5.2];
  const seEnd = [cx + dirNWtoSE.x * 5.2, cz + dirNWtoSE.z * 5.2];
  walkRoute(nwStart, seEnd);
});
