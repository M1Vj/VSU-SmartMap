import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';
import { stops } from './activities.js';
import { streetView } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({ resolve(name, ctx, next) {
  return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
} });
const [T, { ground }, { buildForecourts }] = await Promise.all([
  import(vendor), import('./world.js'), import('./forecourts.js')
]);
hooks.deregister();

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, VSU_ZONES, campusRoutes, stops]);
const before = snapshot(), scene = new T.Scene();
const courts = buildForecourts(scene, ground);
scene.updateMatrixWorld(true);
const library = scene.getObjectByName('Library forecourt');
const aric = scene.getObjectByName('ARIC forecourt');
const gym = scene.getObjectByName('Gymnatorium oval walk');

// Cast from player height so the ARIC sunshade cannot count as pavement.
function checkWalk(mesh, x, d, floor = .022, ceiling = .095) {
  const p = mesh.localToWorld(new T.Vector3(x, 0, d));
  assert.ok(canStand(p.x, p.z), 'blocked at ' + [p.x, p.z]);
  const y = ground(p.x, p.z);
  const ray = new T.Raycaster(p.setY(y + 2.4), new T.Vector3(0, -1, 0));
  const lift = ray.intersectObject(mesh)[0]?.point.y - y;
  assert.ok(lift >= floor && lift <= ceiling, mesh.name + ' at ' + [x, d] + ' lift ' + lift);
}

function vertices(mesh, check) {
  const p = mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = mesh.localToWorld(new T.Vector3().fromBufferAttribute(p, i));
    check(v.x, v.z, v.y - ground(v.x, v.z));
  }
}

test('three finite, indexed site batches preserve surveys, routes, stamps and arrivals', () => {
  courts.update(.016, 2, 124, -400);
  assert.equal(snapshot(), before);
  assert.equal(scene.children.length, 3);
  for (const mesh of [library, aric, gym]) {
    const { attributes, index } = mesh.geometry;
    assert.equal(mesh.material, library.material);
    assert.ok(index.count < 6000);
    for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite));
    assert.ok(index.array.every(i => i < attributes.position.count));
    const point = i => new T.Vector3().fromBufferAttribute(attributes.position, index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const triangle = new T.Triangle(point(i), point(i + 1), point(i + 2));
      assert.ok(triangle.getArea() > .000001);
    }
  }
});

test('approaches face their surveyed edges and leave the existing street views open', () => {
  for (const [mesh, id, entry, aim] of [[library, 'b-1052839759', 6, 2.1],
    [aric, 'b-1058619381', 4, 2], [gym, 'b-191787031', 0, 2.4]]) {
    const building = VSU_BUILDINGS.find(b => b.id === id);
    const ring = building.pts.map(p => new T.Vector2(...p));
    if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
    const a = ring[entry], b = ring[entry + 1];
    const front = mesh.localToWorld(new T.Vector3(a.distanceTo(b) / 2, 0, 0));
    assert.ok(Math.hypot(front.x - a.x, front.z - a.y) < .001);
    const { x, z } = streetView(building);
    const eye = new T.Vector3(x, ground(x, z) + 1.65, z);
    const target = mesh.position.clone();
    target.y = ground(target.x, target.z) + aim;
    const ray = new T.Raycaster(eye, target.clone().sub(eye).normalize(), 0, target.distanceTo(eye));
    assert.equal(ray.intersectObject(mesh).length, 0, mesh.name);
  }
});

test('Library has a clear 3 m axis to the lane and space for the stamp and shuttle', () => {
  for (let i = 0; i < 35; i++) for (const x of [-1.5, -.75, 0, .75, 1.5]) {
    checkWalk(library, x, .56 + i * .51);
  }
  const s = stops.find(s => s.name === 'Library');
  const path = new T.Line3(new T.Vector3(s.x, 0, s.z), new T.Vector3(s.arrival.x, 0, s.arrival.z));
  vertices(library, (x, z, lift) => {
    if (lift < .11) return;
    const p = new T.Vector3(x, 0, z);
    assert.ok(path.closestPointToPoint(p, true, new T.Vector3()).distanceTo(p) > .85);
    assert.ok(p.distanceTo(path.start) > 1.4);
    for (const [u, v] of [[279,59], [283,66], [294,92], [303,99], [275,55], [284,91]]) {
      assert.ok(Math.hypot(u - x, v - z) > .75);
    }
  });
});

test('ARIC pavement clears the existing apron, palms and door axis under the canopy', () => {
  for (let i = 0; i <= 20; i++) for (const x of [-2, 0, 2]) {
    checkWalk(aric, x, .56 + i * .25, i < 20 ? .073 : .031);
  }
  vertices(aric, (x, z, lift) => {
    if (lift < .1) return;
    for (const side of [-1, 1]) for (let j = 0; j < 4; j++) {
      const u = side * (6.7 + j * 4.65);
      assert.ok(Math.hypot(x - (121.15 + u * .857), z - (-406.91 - u * .515)) > 1.2);
    }
  });
});

test('Gymnatorium walk follows grade and connects stairs to the oval without paving the lane', () => {
  for (let x = -35; x <= 35; x++) for (const d of [-1.3, 0, 1.3]) {
    checkWalk(gym, x, 8.09 - .0142 * x + d);
  }
  for (const x of [-4.65, -3.75, -2.85]) checkWalk(gym, x, .64);
  for (let i = 0; i < 18; i++) for (const dx of [-.9, 0, .9]) {
    checkWalk(gym, -3.2 + .015 * i + dx, 6.13 + i * .425);
  }
  const road = VSU_ROADS.find(r => r.id === 'r-896491529');
  const [a, b] = road.pts.slice(1, 3).map(([x, z]) => new T.Vector3(x, 0, z));
  const line = new T.Line3(a, b);
  vertices(gym, (x, z, lift) => {
    const p = new T.Vector3(x, 0, z);
    assert.ok(line.closestPointToPoint(p, true, new T.Vector3()).distanceTo(p) >= road.width / 2 - .0001);
    assert.ok(lift < .08);
  });
});
