import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve: (name, ctx, next) => name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx),
});
const [T, { buildWorld, ground }, { LOWER_COURTS, COURT_LIFT, lowerPoint, paintLowerCourts }, { campusRoutes }, { VSU_ZONES }, { structures }] =
  await Promise.all([import(vendor), import('./world.js'), import('./lower-courts.js'), import('./paths.js'),
    import('../campus-3d-command/vsu_campus_data.js'), import('./sites.js')]);
hooks.deregister();

const toCourt = ([x, z]) => [.85714 * (x + 199.2) - .515084 * (z - 145.5), .515084 * (x + 199.2) + .85714 * (z - 145.5)];
const area = (p) => p.reduce((sum, [a, b], i) => {
  const [c, d] = p[(i + 1) % p.length];
  return sum + (a * d - b * c) / 2;
}, 0);
function clip(p, q) {
  const s = Math.sign(area(q));
  return q.reduce((out, [a, b], i) => {
    const [c, d] = q[(i + 1) % q.length], side = ([x, y]) => s * ((c - a) * (y - b) - (d - b) * (x - a));
    return out.flatMap((e, k) => {
      const f = out[(k + 1) % out.length], m = side(e), n = side(f), t = m / (m - n);
      return [...m >= 0 ? [e] : [], ...m * n < 0 ? [[e[0] + t * (f[0] - e[0]), e[1] + t * (f[1] - e[1])]] : []];
    });
  }, p);
}
const bounds = (p) => [0, 1].flatMap((k) => [Math.min(...p.map((q) => q[k])), Math.max(...p.map((q) => q[k]))]);

const shapes = [];
paintLowerCourts((points, color, lift) => {
  const p = points.map(({ x, y }) => toCourt([x, y]));
  shapes.push({ p, color, lift, box: bounds(p) });
});
// Topmost colour at a court position, or null for open lawn.
const at = (u, v) => shapes.filter(({ box: [a, b, c, d], p }) => u >= a && u <= b && v >= c && v <= d
  && p.every(([x, y], i) => Math.sign(area(p)) * ((p[(i + 1) % p.length][0] - x) * (v - y) - (p[(i + 1) % p.length][1] - y) * (u - x)) >= -1e-9))
  .sort((a, b) => b.lift - a.lift)[0]?.color ?? null;

const scene = new T.Scene();
buildWorld(scene);
const { attributes: { position: pos, color: tint }, index } = scene.getObjectByName('Visca roads, walks and athletic ovals').geometry;

test('the court grid converts to campus metres without stretching', () => {
  assert.deepEqual(lowerPoint(0, 0), [-199.2, 145.5]);
  for (const p of [[-7.7, -5.2], [26.3, 52], [-34.2, 87]])
    toCourt(lowerPoint(...p)).forEach((n, i) => assert.ok(Math.abs(n - p[i]) < 1e-3));
});

test('painted shapes are convex, clear of each other on every layer, and sit on a slab', () => {
  const layers = Object.values(COURT_LIFT);
  layers.slice(1).forEach((lift, i) => assert.ok(lift - layers[i] >= .0039));
  shapes.forEach(({ p, color, lift, box: [a, b, c, d] }, i) => {
    assert.ok(layers.includes(lift) && Number.isInteger(color) && color >= 0 && color <= 0xffffff);
    const turns = p.map((q, k) => area([q, p[(k + 1) % p.length], p[(k + 2) % p.length]]));
    assert.ok(turns.every((t) => t > -1e-9) || turns.every((t) => t < 1e-9), `shape ${i} is not convex`);
    assert.ok(Math.abs(area(p)) > 1e-4, `shape ${i} is empty`);
    for (const other of shapes.slice(0, i)) {
      const [e, f, g, h] = other.box;
      if (other.lift !== lift || a >= f || e >= b || c >= h || g >= d) continue;
      const cut = clip(p, other.p);
      assert.ok(cut.length < 3 || Math.abs(area(cut)) < .003, `coplanar marks near ${p[0].map((n) => n.toFixed(2))}`);
    }
    if (lift > COURT_LIFT.slab) assert.ok(p.every(([u, v]) =>
      LOWER_COURTS.slabs.some(([u0, v0, u1, v1]) => u > u0 - .02 && u < u1 + .02 && v > v0 - .02 && v < v1 + .02)), `shape ${i} floats on grass`);
  });
});

test('courts show the reviewed features and the lawn stays open between them', () => {
  const base = COURT_LIFT.slab, isSlab = (u, v) => shapes.some((s) => s.lift === base && s.color === at(u, v));
  for (const [u, v] of LOWER_COURTS.volleyball) {
    for (const s of [-1, 1]) {
      assert.equal(at(u + s * 4.46, v + 5), 0xf1f0e9, 'sideline');
      assert.equal(at(u + 1, v + s * 3), 0xf1f0e9, 'attack line');
      assert.equal(at(u + 1, v + s * 8.96), 0xf1f0e9, 'end line');
    }
    assert.ok(isSlab(u + 1, v + 1.5));
  }
  for (const [u, v] of LOWER_COURTS.basketball) {
    assert.equal(at(u + .9, v + .9), 0x5f8dc1);
    for (const s of [-1, 1]) {
      assert.equal(at(u + .5, v + s * 10), 0x7a9f9d, 'key');
      assert.equal(at(u + 2.6, v + s * 13), 0x7a9f9d, 'key widens to the baseline');
      assert.ok(isSlab(u + 2.6, v + s * 8), 'key narrows to the free-throw line');
      assert.equal(at(u + .5, v + s * 6.6), 0xcb7f82, 'red half circle');
      assert.equal(at(u, v + s * 5.075), 0xe3e2da, 'outer arc');
    }
  }
  for (const [u, v] of LOWER_COURTS.tennis) for (const s of [-1, 1]) {
    for (const [a, b] of [[5.445, 9], [4.115, 9], [1, 6.4], [1, 11.84]]) assert.equal(at(u + s * a, v + s * b), 0xe3e2da);
  }
  assert.equal(at(-5, 66), 0x0bb6db);
  assert.equal(at(1.6, 71), 0x4a918e);
  assert.equal(at(1.6, 57.5), 0x46958f);
  assert.equal(at(1.6, 82), 0x427d7a);
  assert.equal(at(8.5, 59.7), 0x0bb6db, 'end area curves away from the corner');
  assert.equal(at(1.6, 54), 0xe0dbd6);
  for (const [u0, v0, u1, v1] of LOWER_COURTS.twins) for (const v of [v0 + (v1 - v0) / 4, v1 - (v1 - v0) / 4])
    assert.equal(at((u0 + u1) / 2, v), 0xf1f0e9, 'half centre dot');
  for (const [u, v] of [[10, 5], [6, 15], [-20, 5], [32, 40], [-11, 40], [-38, 50]]) assert.equal(at(u, v), null, `lawn at ${[u, v]}`);
});

test('slabs keep clear of mapped paths and buildings', () => {
  const inside = (x, z, margin = 0) => {
    const [u, v] = toCourt([x, z]);
    return LOWER_COURTS.slabs.some(([u0, v0, u1, v1]) => Math.min(u - u0, u1 - u, v - v0, v1 - v) > margin);
  };
  const walk = (pts, step) => pts.slice(1).forEach(([x, z], i) => {
    const [a, b] = pts[i], n = Math.ceil(Math.hypot(x - a, z - b) * 4) || 1;
    for (let k = 0; k <= n; k++) step(a + (x - a) * k / n, b + (z - b) * k / n);
  });
  for (const r of campusRoutes) walk(r.pts, (x, z) => assert.ok(!inside(x, z), `${r.id} crosses a slab`));
  // The long shed's mapped wall leans 0.29 m over the measured slab edge.
  for (const b of structures) walk([...b.pts, b.pts[0]], (x, z) =>
    assert.ok(!inside(x, z, b.id === 'b-1459311872' ? .3 : 0), `${b.id} overlaps a slab`));
});

test('the draped mesh carries each colour on grade, facing up, within a mobile budget', (t) => {
  const lifts = new Map(Object.values(COURT_LIFT).map((l) => [l.toFixed(3), 0]));
  const seen = new Set(), old = [0x4c9f91, 0xcd8661].map((c) => new T.Color(c).toArray().map((n) => Math.round(n * 255)).join());
  let faces = 0;
  for (let i = 0; i < index.count; i += 3) {
    const ids = [0, 1, 2].map((k) => index.getX(i + k)), v = ids.map((k) => new T.Vector3().fromBufferAttribute(pos, k));
    const [u, w] = toCourt([(v[0].x + v[1].x + v[2].x) / 3, (v[0].z + v[1].z + v[2].z) / 3]);
    if (!LOWER_COURTS.slabs.some(([u0, v0, u1, v1]) => u > u0 && u < u1 && w > v0 && w < v1)) continue;
    faces++;
    assert.ok(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).y > 0);
    for (const p of v) {
      const lift = (p.y - ground(p.x, p.z)).toFixed(3);
      assert.ok(lifts.has(lift), `lift ${lift} at ${[u, w]}`);
      lifts.set(lift, lifts.get(lift) + 1);
    }
    const rgb = [0, 1, 2].map((k) => tint.array[ids[0] * 3 + k]).join();
    assert.ok(!old.includes(rgb), 'an old solid fill remains');
    seen.add(rgb);
  }
  assert.ok([...lifts.values()].every((n) => n > 0));
  for (const c of shapes.map((s) => s.color)) assert.ok(seen.has(new T.Color(c).toArray().map((n) => Math.round(n * 255)).join()), c.toString(16));
  assert.ok(faces < 6000, `${faces} triangles`);
  t.diagnostic(JSON.stringify({ shapes: shapes.length, faces, meshTriangles: index.count / 3 }));
});

test('zone data is untouched, painting repeats exactly and credit survives minification', () => {
  assert.deepEqual(LOWER_COURTS.zones.map((id) => VSU_ZONES.find((z) => z.id === id)?.kind), Array(4).fill('court'));
  const again = [];
  paintLowerCourts((points, color, lift) => again.push([points.map(({ x, y }) => toCourt([x, y])), color, lift]));
  assert.deepEqual(again, shapes.map(({ p, color, lift }) => [p, color, lift]));
  assert.match(readFileSync(new URL('./lower-courts.js', import.meta.url), 'utf8'),
    /^\/\*! [\s\S]*Help\.NGO[\s\S]*692ee3b5d8bbcb4858341c4e[\s\S]*creativecommons\.org\/licenses\/by\/4\.0\/[\s\S]*?\*\//);
});
