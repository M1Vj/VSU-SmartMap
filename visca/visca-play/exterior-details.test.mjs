import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';
import { canStand } from './motion.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({ resolve(name, ctx, next) {
  return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
} });
const [T, { ground }, { buildBuildings }, { offsetRing, hipSurface }] = await Promise.all([
  import(vendor), import('./world.js'), import('./buildings.js'), import('./exterior-details.js')
]);
hooks.deregister();

const survey = JSON.stringify(VSU_BUILDINGS), sizes = new Map();
const group = buildBuildings(new T.Scene(), ground, (b, renderer, positions, first) =>
  sizes.set(b.id, { renderer, vertices: (positions.length - first) / 3 }));
group.updateMatrixWorld(true);

function site(id, edge, end = edge + 1) {
  const building = VSU_BUILDINGS.find(b => b.id === id);
  const ring = building.pts.map(p => new T.Vector2(...p));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const a = ring[edge], b = ring[end % ring.length], w = a.distanceTo(b);
  const u = a.clone().sub(b).divideScalar(w), out = new T.Vector3(-u.y, 0, u.x);
  const at = (x, d) => [b.x + u.x * x - u.y * d, b.y + u.y * x + u.x * d];
  const heights = ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return [ground(p.x, p.y), ground((p.x + q.x) / 2, (p.y + q.y) / 2)];
  });
  const floor = Math.max(ground(building.cx, building.cz), ...heights) + .12;
  function hit(origin, direction, far) {
    const [found] = new T.Raycaster(origin, direction, 0, far).intersectObject(group, true);
    if (!found) return null;
    const c = found.object.geometry.attributes.color, i = found.face.a;
    const color = new T.Color(c.getX(i), c.getY(i), c.getZ(i)).getHex();
    const p = found.point;
    return { y: p.y, d: (p.x - b.x) * out.x + (p.z - b.y) * out.z, color,
      rgb: [color >> 16, color >> 8 & 255, color & 255] };
  }
  const look = (x, y, from = 5) => {
    const [px, pz] = at(x, from);
    return hit(new T.Vector3(px, y, pz), out.clone().negate(), from + 8);
  };
  const drop = (x, d, y = floor + 30) => {
    const [px, pz] = at(x, d);
    return hit(new T.Vector3(px, y, pz), new T.Vector3(0, -1, 0), 60);
  };
  const grade = (x, d = 0) => ground(...at(x, d));
  return { building, ring, w, at, look, drop, grade, floor };
}
const green = ([r, g, b]) => g > r * 1.5 && g > b * 1.2;
const dark = rgb => Math.max(...rgb) < 75;
const red = ([r, g, b]) => r > g * 1.6 && r > b * 1.6;

test('surveys stay unchanged and all four sites keep finite geometry and their renderer', () => {
  assert.equal(JSON.stringify(VSU_BUILDINGS), survey);
  for (const [id, renderer, limit] of [['b-1058619377', 'workshops', 5000], ['b-191787012', 'workshops', 9500],
    ['b-1058619381', 'learning', 8000], ['b-1052839759', 'learning', 34500]]) {
    const { renderer: used, vertices } = sizes.get(id);
    assert.equal(used, renderer);
    assert.ok(vertices < limit, id + ' uses ' + vertices + ' vertices');
  }
  for (const mesh of group.children) for (const attr of Object.values(mesh.geometry.attributes)) {
    assert.ok(attr.array.every(Number.isFinite));
  }
});

test('Extension has a centred green gable over recessed brown doors, columns, benches and planting', () => {
  const s = site('b-1058619377', 3), m = s.w / 2, top = s.floor + 3.25, porch = s.grade(m) + .4;
  const gable = s.look(m + .9, top + .1, 2);
  assert.ok(green(gable.rgb) && gable.d > .9, JSON.stringify(gable));
  for (const sign of [-1, 1]) {
    const column = s.look(m + sign * 2.2, porch + 1.4, 1.5);
    assert.ok(green(column.rgb) && column.d < 0 && column.d > -.2, 'column stays in the collider');
    const base = s.look(m + sign * 2.2, porch + .2, 1.5);
    assert.ok(base.rgb[0] > base.rgb[1] * 1.3, 'brown column base');
    assert.ok(Math.min(...s.look(m + sign * 2.2, top - .8, 1.5).rgb) > 220, 'white capital');
    const door = s.look(m + sign * .5, porch + 1.6, 1.5);
    assert.ok(door.d < -1.5 && door.rgb[0] > door.rgb[2] * 1.3, 'recessed brown glazing');
    const bench = s.look(m + sign * 1.5, porch + .44, 1.5);
    assert.ok(bench.d < -1 && bench.d > -1.15 && Math.min(...bench.rgb) > 180, 'silver bench');
    assert.ok(dark(s.look(m + sign * 3.35, s.grade(m + sign * 3.35, .55) + .8, 1.5).rgb.map(v => v * .85)), 'dark round bush');
  }
  const wall = s.look(9.83 + .3, s.floor + .3, .6);
  assert.ok(wall.rgb[1] > wall.rgb[0] && wall.rgb[1] > wall.rgb[2], 'mint wall ' + wall.rgb);
  const [hr, hg, hb] = s.look(5, s.grade(5, 1) + .2, 1.5).rgb;
  assert.ok(hr > 150 && hg > 150 && hb < 90, 'low yellow hedge');
});

test('Extension keeps both washroom doors and their connecting walk open', () => {
  const s = site('b-1058619377', 3);
  for (const x of [s.w - 1.01, s.w - 3.63]) {
    assert.ok(s.look(x, s.grade(x) + 1, 3).d < .08);
    for (const d of [.8, 1.2, 2]) assert.ok(s.drop(x, d, s.grade(x) + 1.5) === null, 'clear at ' + [x, d]);
  }
});

test('NARC has a black upper ribbon, ground louvres, wide weathered roof, rafters, drain and porte-cochere', () => {
  const s = site('b-191787012', 6), m = s.w / 2, top = s.floor + 7.4, base = s.grade(m) + .1;
  let glass = 0, n = 0;
  for (let x = .8; x < s.w - .8; x += .31, n++) if (dark(s.look(x, top - 1.6).rgb)) glass++;
  assert.ok(glass / n > .85, 'continuous ribbon ' + glass / n);
  assert.ok(s.drop(6, 1.35).y > top, 'the eave projects 1.35 m from the wall');
  assert.equal(s.drop(6, 1.8), null, 'the eave stops before 1.8 m');
  let rafters = 0, on = false;
  for (let x = .2; x < s.w - .2; x += .03) {
    const h = s.look(x, top - .12), now = !!h && h.d > 1.3;
    if (now && !on) rafters++;
    on = now;
  }
  assert.ok(rafters >= 11 && rafters <= 15, 'rafters ' + rafters);
  assert.ok(red(s.look(s.w - .3, base + 2.2).rgb), 'red corner drain');
  const canopy = s.look(m, base + 3.2);
  assert.ok(canopy.d > 2.7 && Math.max(...canopy.rgb) - Math.min(...canopy.rgb) < 15, 'grey canopy');
  const pier = [.4, 2.2, 2.7].map(y => s.look(m + 2.24, base + y).d);
  assert.ok(pier[0] < pier[1] && pier[1] < pier[2], 'pier flares upward ' + pier);
  assert.ok(pier[0] < .55, 'pier foot stays beside the wall');
});

test('weathering lies just above its roof pitch and never bridges a hip', () => {
  const s = site('b-191787012', 6);
  const longest = s.ring.map((p, i) => [p.distanceTo(s.ring[(i + 1) % s.ring.length]), i]).sort((a, b) => b[0] - a[0])[0][1];
  const axis = s.ring[(longest + 1) % s.ring.length].clone().sub(s.ring[longest]).normalize();
  const roof = hipSurface(offsetRing(s.ring, .95), axis, s.floor + 7.4, .32), marks = [];
  const recorder = { face: (color, ...points) => marks.push(points) };
  assert.equal(roof.patch(recorder, 0, 0, -3, 1, 6), false, 'crosses the ridge');
  assert.equal(roof.patch(recorder, 0, 200, 0, 1, 1), false, 'outside the eave');
  for (let q = 1; q < 6; q++) roof.patch(recorder, 0, -2, q, .3, .5);
  assert.ok(marks.length >= 4);
  for (const points of marks) {
    const [x, y, z] = [0, 1, 2].map(k => points.reduce((sum, p) => sum + p[k], 0) / 4);
    const ray = new T.Raycaster(new T.Vector3(x, y + 5, z), new T.Vector3(0, -1, 0));
    const gap = y - ray.intersectObject(group, true)[0].point.y;
    assert.ok(gap > -.002 && gap < .03, 'roof gap ' + gap);
  }
});

test('ARIC has mirrored bands with dark mullions, a dark ground band, sign, curb and hedge', () => {
  const s = site('b-1058619381', 2, 7), m = s.w / 2;
  for (const y of [5, 8.3]) {
    let mirror = 0, mullion = 0;
    for (let x = m - 24.2; x < m + 24.2; x += .05) {
      const { rgb } = s.look(x, s.floor + y, 2);
      if (dark(rgb)) mullion++;
      else if (rgb[2] >= rgb[0] && Math.min(...rgb) > 130) mirror++;
    }
    assert.ok(mirror > 800 && mullion > 20 && mullion < 90, [mirror, mullion].join());
  }
  let shade = 0;
  for (let x = 2; x < 20; x += .1) if (dark(s.look(m - 4 - x, s.floor + 2, .6).rgb)) shade++;
  assert.ok(shade > 150, 'continuous dark ground band ' + shade);
  const cap = s.look(20.5, s.floor + 10.35, 2);
  assert.ok(cap.rgb[0] > 200 && cap.rgb[2] < 80, 'yellow parapet');
  const door = site('b-1058619381', 4);
  assert.ok(dark(door.look(door.w / 2, door.floor + 3.72, 2).rgb), 'dark sign on the portal');
  for (const x of [8, 50]) {
    assert.ok(green(s.drop(x, .95, s.floor + 3).rgb) || s.drop(x, .95, s.floor + 3).rgb[1] > 120, 'hedge');
    const lift = s.drop(x, 1.53, s.floor + 3).y - s.grade(x, 1.53);
    assert.ok(Math.abs(lift - .16) < .02, 'curb lift ' + lift);
  }
});

test('Library has eyebrows over the east windows, a gold crest rim and a green lower-right panel', () => {
  const east = site('b-1052839759', 1);
  const lib = site('b-1052839759', 3), floor = lib.floor;
  let hoods = 0;
  for (let y = 2.5; y < 12; y += .03) {
    const h = east.look(3, floor + y, 1.5);
    if (h && h.d > .4 && Math.min(...h.rgb) > 230) hoods++;
  }
  assert.ok(hoods >= 9 && hoods <= 15, 'three eyebrow courses ' + hoods);
  let gold = 0, panel = 0;
  for (let y = 5; y < 10; y += .03) {
    const { rgb, d } = lib.look(14.4, floor + y, 4);
    if (d > 1.2 && rgb[0] > 170 && rgb[1] > 140 && rgb[2] < 110) gold++;
  }
  for (let y = .8; y < 2.4; y += .1) if (green(lib.look(18, floor + y, .8).rgb)) panel++;
  assert.ok(gold >= 8, 'gold rim ' + gold);
  assert.ok(panel >= 12, 'green panel ' + panel);
});

test('solid details stay inside the existing collision margin on the working approaches', () => {
  for (const [id, edge, x] of [['b-1058619377', 3, 13.11], ['b-191787012', 6, 11.27], ['b-1058619381', 4, 4.37]]) {
    const s = site(id, edge);
    for (const d of [1.5, 2.2, 3]) {
      if (id === 'b-1058619377' && d > 2.4) continue;
      const [px, pz] = s.at(x, d);
      assert.ok(canStand(px, pz), id + ' approach at ' + d);
      const body = s.drop(x, d, s.grade(x, d) + 1.9);
      assert.ok(!body || body.y - s.grade(x, d) < .2, id + ' body clearance at ' + d);
    }
  }
});
