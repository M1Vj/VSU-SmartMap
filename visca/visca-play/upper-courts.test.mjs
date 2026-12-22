import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';
import { stops } from './activities.js';
import { contains } from './sites.js';
import { crownHeight } from './crowns.js';
import { treePoints } from './tree-points.js';
import { FRAME, FENCE_RUNS, LOW_RAIL_RUNS, FLOOD_POLES, ACCESS_GATES } from './court-plan.js';

test('fence, rail and floodlight footprints block movement without closing the gates',()=>{
  for(const [a,b,c,d] of [...FENCE_RUNS,...LOW_RAIL_RUNS]){
    assert.equal(canStand(...FRAME.toXZ((a+c)/2,(b+d)/2)),false);
  }
  for(const {u,v} of FLOOD_POLES)assert.equal(canStand(...FRAME.toXZ(u,v)),false);
  for(const {id,u,v,axis} of ACCESS_GATES){
    for(let step=-1;step<=1;step+=.25){
      assert.ok(canStand(...FRAME.toXZ(u+(axis==='V'?step:0),v+(axis==='U'?step:0))),id);
    }
  }
});

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { buildWorld, ground }, { buildUpperCourts, UPPER_COURTS_ZONE_ID, UPPER_COURTS_SPEC }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./upper-courts.js'),
]);
hooks.deregister();

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, VSU_ZONES, campusRoutes, stops]);
const before = snapshot();

const scene = new T.Scene();
const built = buildUpperCourts(scene, ground);
scene.updateMatrixWorld(true);

const group = scene.getObjectByName('Upper campus sports courts');
const pavingMesh = group.getObjectByName('Upper courts paving');
const markingsMesh = group.getObjectByName('Upper courts markings');
const structuresMesh = group.getObjectByName('Upper courts structures');
const chainMesh = group.getObjectByName('Upper courts chain-link');
const netsMesh = group.getObjectByName('Upper courts nets');
const upperZone = VSU_ZONES.find(z => z.id === UPPER_COURTS_ZONE_ID);

function roadClearance(x, z, skipIds = new Set()) {
  let minDist = Infinity;
  let nearestId = null;
  for (const r of campusRoutes) {
    if (skipIds.has(r.id)) continue;
    const rad = (r.width || (r.kind === 'walkway' ? 2.5 : r.kind === 'highway' ? 10 : r.kind === 'avenue' ? 7.4 : 5.4)) / 2;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz) - rad;
      if (d < minDist) {
        minDist = d;
        nearestId = r.id;
      }
    }
  }
  return { d: minDist, id: nearestId };
}

test('static indexed batched meshes are finite, non-degenerate, disposable and preserve campus inputs', () => {
  assert.equal(snapshot(), before);
  assert.equal(scene.children.length, 1);
  assert.equal(built.group, group);
  assert.equal(group.matrixAutoUpdate, false);
  assert.equal(group.children.length, 5);

  let totalTris = 0;
  for (const mesh of [pavingMesh, markingsMesh, structuresMesh, chainMesh, netsMesh]) {
    assert.ok(mesh?.isMesh, 'expected batched mesh');
    assert.equal(mesh.matrixAutoUpdate, false);
    const { attributes, index } = mesh.geometry;
    assert.ok(index && index.count > 0 && index.count % 3 === 0, mesh.name + ' must be indexed');
    for (const [k, attr] of Object.entries(attributes)) {
      assert.ok(attr.array.every(Number.isFinite), `${mesh.name}.${k} non-finite`);
    }
    assert.ok(index.array.every(i => i < attributes.position.count), mesh.name + ' index OOB');
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(attributes.position, index.getX(i));
      b.fromBufferAttribute(attributes.position, index.getX(i + 1));
      c.fromBufferAttribute(attributes.position, index.getX(i + 2));
      assert.ok(new T.Triangle(a, b, c).getArea() > 1e-6, `${mesh.name} degenerate tri ${i / 3}`);
    }
    totalTris += index.count / 3;
  }
  assert.ok(totalTris > 5000 && totalTris < 22000, 'unexpected triangle budget ' + totalTris);

  // Verify alpha-cutout procedural DataTextures are present and view.js-style dispose works cleanly.
  assert.ok(chainMesh.material.map?.isDataTexture);
  assert.ok(netsMesh.material.map?.isDataTexture);
  const testScene = new T.Scene();
  buildUpperCourts(testScene, ground);
  testScene.traverse(m => {
    m.geometry?.dispose();
    m.material?.map?.dispose();
    m.material?.dispose();
  });
});

test('all court paving and markings stay strictly inside z-1056615892 and clear of oval, tennis, lower courts and buildings', () => {
  assert.ok(upperZone && upperZone.name === 'Upper Sportsfield');
  const excludedZones = VSU_ZONES.filter(z => [
    'z-191787025', // VSU Athletic Oval
    'z-191787005', // Lower Oval
    'z-191787036', // VSU Sports Center
    'z-1059345533', // Tennis Court South
    'z-1059345534', // Tennis Court North
    'z-1059345535', // Lower Basketball Court
  ].includes(z.id));
  assert.equal(excludedZones.length, 6);

  for (const mesh of [pavingMesh, markingsMesh]) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      assert.ok(contains(upperZone.pts, x, z), `${mesh.name} vertex outside z-1056615892 at ${x.toFixed(2)},${z.toFixed(2)}`);
      for (const ez of excludedZones) {
        assert.equal(contains(ez.pts, x, z), false, `${mesh.name} overlaps excluded zone ${ez.id}`);
      }
    }
  }

  // Ensure no structural vertex intrudes on any building footprint (including Gymnasium b-191787031).
  const nearbyBuildings = VSU_BUILDINGS.filter(b => Math.hypot(b.cx - upperZone.cx, b.cz - upperZone.cz) < 160);
  const sPos = structuresMesh.geometry.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i), z = sPos.getZ(i);
    for (const b of nearbyBuildings) {
      assert.equal(contains(b.pts, x, z), false, `structure inside building ${b.id} at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
    for (const ez of excludedZones) {
      assert.equal(contains(ez.pts, x, z), false, `structure inside excluded zone ${ez.id}`);
    }
  }
});

test('verified live SmartMap facility pins land inside their corresponding upper court pads with retained edge offsets', () => {
  const { pins, courts, toUV } = UPPER_COURTS_SPEC;

  // Basketball pin (462.8, 197.2) inside B1 court pad (retained off-center position)
  const [bu, bv] = toUV(...pins.basketball);
  const b1 = courts.basketball[0];
  assert.ok(bu >= b1.u0 && bu <= b1.u1 && bv >= b1.v0 && bv <= b1.v1, `basketball pin UV ${bu},${bv}`);
  assert.ok(Math.abs(bu - b1.uc) > 3.0, 'retain basketball off-center offset');

  // Volleyball pin (490.6, 233.8) inside V1 painted court pad (retained east-sideline edge offset)
  const [vu, vv] = toUV(...pins.volleyball);
  const v1 = courts.volleyball[0];
  assert.ok(vu >= v1.padU0 && vu <= v1.padU1 && vv >= v1.padV0 && vv <= v1.padV1, `volleyball pin UV ${vu},${vv}`);
  assert.ok(Math.abs(vu - v1.uc) > 4.0, 'retain volleyball edge offset');

  // Sepak Takraw pin (508.8, 263.2) inside S1 turquoise playing court (retained west-edge offset)
  const [su, sv] = toUV(...pins.sepakTakraw);
  const sp = courts.sepakTakraw;
  assert.ok(su >= sp.u0 && su <= sp.u1 && sv >= sp.v0 && sv <= sp.v1, `sepak pin UV ${su},${sv}`);
  assert.ok(Math.abs(su - sp.uc) > 2.0, 'retain sepak edge offset');

  // All 3 live pins are walkable, hit paving cleanly at +36 mm, and have zero vertical obstruction.
  for (const [label, [x, z]] of Object.entries(pins)) {
    assert.equal(canStand(x, z), true, `${label} pin blocked`);
    const y = ground(x, z);
    const ray = new T.Raycaster(new T.Vector3(x, y + 3, z), new T.Vector3(0, -1, 0));
    const hits = ray.intersectObject(pavingMesh);
    assert.equal(hits.length, 1, `${label} expected single non-overlapping paving hit`);
    assert.ok(Math.abs(hits[0].point.y - (y + 0.036)) < 0.001, `${label} paving lift mismatch`);
    assert.equal(ray.intersectObjects([structuresMesh, chainMesh, netsMesh]).length, 0, `${label} pin obstructed`);
  }
});

test('draped paving and markings follow exact 8 m terrain triangles and clear world.js paving below avatar foot height', () => {
  // Check exact planar terrain fidelity across every horizontal triangle (including Bay 1's 2.02 m slope).
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
  for (const mesh of [pavingMesh, markingsMesh]) {
    const { attributes, index } = mesh.geometry;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(attributes.position, index.getX(i));
      b.fromBufferAttribute(attributes.position, index.getX(i + 1));
      c.fromBufferAttribute(attributes.position, index.getX(i + 2));
      new T.Triangle(a, b, c).getNormal(n);
      if (Math.abs(n.y) < 0.5) continue; // Vertical concrete edge skirts
      assert.ok(n.y > 0.9, `${mesh.name} downward triangle ${i / 3}`);
      const mx = (a.x + b.x + c.x) / 3, mz = (a.z + b.z + c.z) / 3;
      const interpG = (ground(a.x, a.z) + ground(b.x, b.z) + ground(c.x, c.z)) / 3;
      assert.ok(Math.abs(interpG - ground(mx, mz)) < 0.0002, `${mesh.name} crossed DEM ridge at ${mx.toFixed(1)},${mz.toFixed(1)}`);
    }
  }

  // Compare directly against real world.js paving mesh across all 3 bays (including stray r-191787044 overlap).
  const worldScene = new T.Scene();
  buildWorld(worldScene);
  const worldRoadMesh = worldScene.getObjectByName('Visca roads, walks and athletic ovals');
  worldScene.updateMatrixWorld(true);

  const probes = [
    [15.5, 20.6], // B1 center (inlaid jump circle - must still have exactly 1 paving hit!)
    [36.0, 20.6], // B2 center
    [16.0, 34.0], // Bay 1 over stray 2012 road chord r-191787044 (+18 mm in world.js)
    [40.0, 38.5], // Bay 1 south apron over r-191787044
    [35.5, 60.8], // V1 center
    [57.5, 60.8], // V2 center
    [55.0, 93.8], // Sepak center
    [51.5, 93.8], // Sepak raised concrete border (+56 mm)
  ];
  for (const [u, v] of probes) {
    const [x, z] = UPPER_COURTS_SPEC.toXZ(u, v);
    const y = ground(x, z);
    const ray = new T.Raycaster(new T.Vector3(x, y + 2, z), new T.Vector3(0, -1, 0));
    const worldHits = ray.intersectObject(worldRoadMesh);
    const worldTop = worldHits.length ? Math.max(...worldHits.map(h => h.point.y - y)) : 0;
    const courtHits = ray.intersectObject(pavingMesh);
    assert.ok(courtHits.length >= 1, `missing court paving at UV ${u},${v}`);
    const courtLift = courtHits[0].point.y - y;
    assert.ok(courtLift >= worldTop + 0.015, `UV ${u},${v} courtLift ${courtLift} too close to worldTop ${worldTop}`);
    assert.ok(courtLift <= 0.058, `UV ${u},${v} courtLift ${courtLift} exceeds avatar clearance`);
    if (u !== 51.5) {
      assert.equal(courtHits.length, 1, `UV ${u},${v} overlapping paving layers`);
    }
  }
});

test('custom court fixtures match regulation heights and locations (hoops, nets, tire-mounted sepak uprights, floodlights)', () => {
  const { courts, floodPoles, toXZ } = UPPER_COURTS_SPEC;

  // Basketball: 4 hoops with rims at ~3.05 m above court floor & footings 2.2 m behind baselines.
  for (const c of courts.basketball) {
    assert.equal(c.u1 - c.u0, 15.0);
    assert.equal(c.v1 - c.v0, 28.0);
    for (const [baseV, dirV] of [[c.v0, 1], [c.v1, -1]]) {
      const [rx, rz] = toXZ(c.uc, baseV + dirV * 1.575);
      const [bx, bz] = toXZ(c.uc, baseV + dirV * 1.2);
      const courtY = ground(bx, bz) + UPPER_COURTS_SPEC.lifts.apron;
      // Probe hoop rim chord midpoint (+0.222 m at 15 deg from rim center)
      const ang = Math.PI / 12;
      const ray = new T.Raycaster(
        new T.Vector3(rx + 0.222 * Math.cos(ang), courtY + 5, rz + 0.222 * Math.sin(ang)),
        new T.Vector3(0, -1, 0),
      );
      const rimHit = ray.intersectObject(structuresMesh)[0];
      assert.ok(rimHit, 'missing basketball rim');
      assert.ok(Math.abs(rimHit.point.y - (courtY + 3.05)) < 0.04, `rim height ${rimHit.point.y - courtY}`);
    }
  }

  // Volleyball: 2 courts (18 m x 9 m), tall white posts (2.55 m) and nets at 2.43 m (V1) & 2.24 m (V2).
  for (const v of courts.volleyball) {
    assert.equal(v.u1 - v.u0, 9.0);
    assert.equal(v.v1 - v.v0, 18.0);
    for (const pu of [v.u0 - 0.75, v.u1 + 0.75]) {
      const [px, pz] = toXZ(pu, v.vc);
      const y = ground(px, pz);
      const hit = new T.Raycaster(new T.Vector3(px, y + 4, pz), new T.Vector3(0, -1, 0))
        .intersectObject(structuresMesh)[0];
      assert.ok(hit && Math.abs(hit.point.y - (y + 0.036 + 2.55)) < 0.08, 'volleyball post height');
    }
    // Net presence at court center
    const [nx, nz] = toXZ(v.uc, v.vc);
    const y = ground(nx, nz);
    const netRay = new T.Raycaster(new T.Vector3(nx, y + v.netTop - 0.4, nz - 2), new T.Vector3(0, 0, 1), 0, 4);
    assert.ok(netRay.intersectObject(netsMesh).length >= 1, 'volleyball net missing');
  }

  // Sepak Takraw: ISTAF 13.4 m x 6.1 m, portable tire uprights on concrete border (r = 0.30 m), net top 1.52 m.
  const sp = courts.sepakTakraw;
  assert.ok(Math.abs((sp.u1 - sp.u0) - 6.1) < 1e-6);
  assert.ok(Math.abs((sp.v1 - sp.v0) - 13.4) < 1e-6);
  for (const pu of sp.postU) {
    assert.ok(pu > sp.borderU0 && pu < sp.borderU1, 'sepak upright must sit on concrete border');
    const [px, pz] = toXZ(pu, sp.postV);
    const y = ground(px, pz);
    const topHit = new T.Raycaster(new T.Vector3(px, y + 3, pz), new T.Vector3(0, -1, 0))
      .intersectObject(structuresMesh)[0];
    assert.ok(topHit && Math.abs(topHit.point.y - (y + 0.036 + 1.58)) < 0.05, 'sepak upright height');
    // Check rubber tire base sits on concrete border at 0.25 m offset from pole center
    const tireHit = new T.Raycaster(new T.Vector3(px + 0.24, y + 1, pz), new T.Vector3(0, -1, 0))
      .intersectObject(structuresMesh)[0];
    assert.ok(tireHit && tireHit.point.y - (y + UPPER_COURTS_SPEC.lifts.sepakBorder) > 0.14, 'portable tire base missing');
  }

  // Floodlight poles: 8 tall dark posts reaching ~8.4 m with footings inside z-1056615892 and off active SmartMap roads.
  assert.equal(floodPoles.length, 8);
  const ignoreChord = new Set(['r-191787044']);
  for (const p of floodPoles) {
    const [px, pz] = toXZ(p.u, p.v);
    assert.ok(contains(upperZone.pts, px, pz), `pole ${p.id} outside z-1056615892`);
    const y = ground(px, pz);
    const hit = new T.Raycaster(new T.Vector3(px, y + 12, pz), new T.Vector3(0, -1, 0))
      .intersectObject(structuresMesh)[0];
    assert.ok(hit && hit.point.y - y >= 8.2 && hit.point.y - y <= 8.8, `pole ${p.id} height ${hit?.point.y - y}`);
    assert.ok(roadClearance(px, pz, ignoreChord).d >= 1.5, `pole ${p.id} too close to road`);
  }
  // Verify paired flood lamps (left/right on cross-arm at s = +/-0.36 m) face outward toward court,
  // with a real gap between the two lamps at s = 0.
  const p1 = floodPoles[0];
  const [p1x, p1z] = toXZ(p1.u, p1.v);
  const lampY = ground(p1x, p1z) + 8.50;
  for (const s of [-0.36, 0.36]) {
    const [tx, tz] = toXZ(p1.u + 0.14, p1.v + s);
    const [cx, cz] = toXZ(p1.u + 4.0, p1.v + s);
    const aim = new T.Vector3(tx, lampY, tz);
    const fromCourt = new T.Vector3(cx, lampY - 2.0, cz);
    const lampHits = new T.Raycaster(fromCourt, aim.clone().sub(fromCourt).normalize(), 0, 6)
      .intersectObject(structuresMesh);
    assert.ok(lampHits.length > 0, `paired flood lamp s=${s} should face outward toward court`);
  }
  const [gapX, gapZ] = toXZ(p1.u + 0.14, p1.v);
  const [gcX, gcZ] = toXZ(p1.u + 4.0, p1.v);
  const gapAim = new T.Vector3(gapX, lampY + 0.04, gapZ);
  const gapFrom = new T.Vector3(gcX, lampY - 2.0, gcZ);
  assert.equal(
    new T.Raycaster(gapFrom, gapAim.clone().sub(gapFrom).normalize(), 0, 4.3).intersectObject(structuresMesh).length,
    0,
    'paired flood lamps should have distinct gap between housings',
  );
});

test('all access openings stay unobstructed, mature shade sits in verified canopy pockets, and sightlines are walkable', () => {
  const { accessGates, shadeTrees, sightlines, toXZ } = UPPER_COURTS_SPEC;

  // Every access gate must allow walking through unobstructed at ankle, waist, and head height.
  for (const g of accessGates) {
    const [x, z] = toXZ(g.u, g.v);
    assert.equal(canStand(x, z), true, `gate ${g.id} blocked in motion`);
    const du = g.axis === 'U' ? 0 : 1, dv = g.axis === 'U' ? 1 : 0;
    const [ax, az] = toXZ(g.u - du * 2.5, g.v - dv * 2.5);
    const [bx, bz] = toXZ(g.u + du * 2.5, g.v + dv * 2.5);
    for (const h of [0.4, 1.2, 1.9]) {
      const start = new T.Vector3(ax, ground(ax, az) + h, az);
      const end = new T.Vector3(bx, ground(bx, bz) + h, bz);
      const ray = new T.Raycaster(start, end.clone().sub(start).normalize(), 0, start.distanceTo(end));
      assert.equal(ray.intersectObjects([structuresMesh, chainMesh, netsMesh]).length, 0, `gate ${g.id} blocked at h=${h}`);
    }
  }

  // Every mature shade tree sits outside z-1056615892, off every campus road/walkway, in a
  // crowns.js >= 9 m pocket, and >= 6 m clear of every exact OSM tree point and sibling shade tree.
  assert.equal(shadeTrees.length, 9);
  assert.equal(shadeTrees.some(([u, v]) => u === 83.5 && v === 40.0), false, 'removed [83.5,40.0] duplicate near OSM 11886966223');
  const [removedX, removedZ] = toXZ(83.5, 40.0);
  const osm223 = treePoints.find((pt) => pt.id === 11886966223);
  assert.ok(osm223 && Math.hypot(removedX - osm223.x, removedZ - osm223.z) < 4.1, 'confirms removed spot was ~4.03m from OSM 11886966223');
  const shadeXZ = shadeTrees.map(([u, v]) => toXZ(u, v));
  for (let i = 0; i < shadeTrees.length; i++) {
    const [u, v] = shadeTrees[i];
    const [x, z] = shadeXZ[i];
    assert.equal(contains(upperZone.pts, x, z), false, `shade tree inside court zone at ${u},${v}`);
    assert.ok(crownHeight(x, z) >= 9, `shade tree lacking verified canopy at ${u},${v}`);
    assert.ok(roadClearance(x, z).d >= 3.5, `shade tree too close to road at ${u},${v}`);
    for (const pt of treePoints) {
      const d = Math.hypot(x - pt.x, z - pt.z);
      assert.ok(d >= 6.0, `shade tree [${u},${v}] only ${d.toFixed(2)}m from OSM ${pt.id}`);
    }
    for (let j = i + 1; j < shadeTrees.length; j++) {
      const d = Math.hypot(x - shadeXZ[j][0], z - shadeXZ[j][1]);
      assert.ok(d >= 6.0, `shade trees ${i} and ${j} only ${d.toFixed(2)}m apart`);
    }
  }

  // All reported sightlines stand on walkable open ground with clear foreground.
  assert.equal(sightlines.length, 6);
  for (const sl of sightlines) {
    const [x, z, tx, tz] = sl.coords;
    assert.equal(canStand(x, z), true, `sightline ${sl.name} not walkable`);
    const eye = new T.Vector3(x, ground(x, z) + 1.65, z);
    const tgt = new T.Vector3(tx, ground(tx, tz) + 1.2, tz);
    const ray = new T.Raycaster(eye, tgt.clone().sub(eye).normalize(), 0, Math.min(6, eye.distanceTo(tgt)));
    assert.equal(ray.intersectObjects([structuresMesh, chainMesh]).length, 0, `sightline ${sl.name} foreground blocked`);
  }
});
