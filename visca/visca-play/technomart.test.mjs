import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve: (id, ctx, next) => id === 'three' ? { url: vendor, shortCircuit: true } : next(id, ctx),
});
const [T, { ground }, { Block }, { technomart, TECHNOMART_ID, ENTRANCE_EDGE }] = await Promise.all([
  import(vendor), import('./world.js'), import('./buildings.js'), import('./technomart.js'),
]);
hooks.deregister();

const building = VSU_BUILDINGS.find((b) => b.id === TECHNOMART_ID), survey = JSON.stringify(building);
const ring = building.pts.map((p) => new T.Vector2(...p));
if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
const samples = [ground(building.cx, building.cz)];
ring.forEach((a, i) => {
  const b = ring[(i + 1) % ring.length];
  samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
});
const floor = Math.max(...samples) + .12, bottom = Math.min(...samples) - 1, top = floor + building.height;
const block = new Block(), eaves = [];
const handled = technomart({ block, building, ring, floor, bottom, ground }, (y) => eaves.push([y, block.indices.length]));

const frameOf = (edge) => {
  const a = ring[edge], b = ring[(edge + 1) % ring.length], width = a.distanceTo(b);
  const ux = (a.x - b.x) / width, uz = (a.y - b.y) / width;
  return {
    width,
    at: (x, d) => [b.x + ux * x - uz * d, b.y + uz * x + ux * d],
    local: (x, z) => [(x - b.x) * ux + (z - b.y) * uz, -(x - b.x) * uz + (z - b.y) * ux],
  };
};
const front = frameOf(ENTRANCE_EDGE), mid = front.width / 2;
const grade = (x, d) => ground(...front.at(x, d));
const triangles = [];
for (let i = 0; i < block.indices.length; i += 3)
  triangles.push(block.indices.slice(i, i + 3).map((k) => new T.Vector3().fromArray(block.positions, 3 * k)));
const local = triangles.map((t) => t.map((p) => {
  const [x, d] = front.local(p.x, p.z);
  return [x, p.y, d];
}));
const mesh = block.mesh(new T.MeshBasicMaterial({ side: T.DoubleSide }));
mesh.updateMatrixWorld(true);
const cast = (from, to) => {
  const dir = to.clone().sub(from), far = dir.length();
  dir.normalize();
  return { dir, hits: new T.Raycaster(from, dir, 0, far).intersectObject(mesh) };
};
const point = (x, y, d) => { const [u, v] = front.at(x, d); return new T.Vector3(u, y, v); };
const tinted = (hex) => {
  const c = new T.Color(hex), found = [];
  for (let i = 0; i < block.colors.length; i += 3)
    if (Math.abs(block.colors[i] - c.r) + Math.abs(block.colors[i + 1] - c.g) + Math.abs(block.colors[i + 2] - c.b) < 1e-5) {
      const [x, d] = front.local(block.positions[i], block.positions[i + 2]);
      found.push([x, block.positions[i + 1], d]);
    }
  return found;
};
const span = (list, k) => [Math.min(...list.map((p) => p[k])), Math.max(...list.map((p) => p[k]))];

test('only the TechnoMart is handled, and the roof is requested once at the mapped eave', () => {
  const other = new Block();
  const row = { block: other, building: { ...building, id: 'b-1' }, ring, floor, bottom, ground };
  assert.equal(technomart(row, () => assert.fail('roof drawn for another building')), false);
  assert.equal(other.positions.length, 0);
  assert.equal(handled, true);
  assert.deepEqual(eaves, [[floor + 8, block.indices.length]]);
  assert.equal(JSON.stringify(building), survey);
});

test('geometry is finite, non-degenerate, on the mapped outline and within budget', (t) => {
  assert.ok(block.positions.every(Number.isFinite) && block.colors.every(Number.isFinite));
  for (const [a, b, c] of triangles) assert.ok(new T.Triangle(a, b, c).getArea() > 1e-6);
  const has = (x, y, z) => triangles.some((f) => f.some((p) => Math.hypot(p.x - x, p.y - y, p.z - z) < 1e-6));
  for (const { x, y } of ring) assert.ok(has(x, bottom, y) && has(x, top, y), `corner ${x},${y}`);
  assert.ok(Math.abs(Math.max(...triangles.flat().map((p) => p.y)) - top) < 1e-9, 'nothing rises past the eave');
  t.diagnostic(`${triangles.length} triangles`);
  assert.ok(triangles.length < 2600, `${triangles.length} triangles`);
});

test('every wall is closed and shows its outer side', () => {
  ring.forEach((_, edge) => {
    const f = frameOf(edge);
    for (let i = 0; i < 24; i++) for (let j = 0; j < 20; j++) {
      const x = f.width * (i + .43) / 24, y = floor + .1 + (building.height - .2) * (j + .37) / 20;
      const [u, v] = f.at(x, 3.4), [p, q] = f.at(x, -1.5);
      const { dir, hits } = cast(new T.Vector3(u, y, v), new T.Vector3(p, y, q));
      const seen = hits.filter((h) => f.local(h.point.x, h.point.z)[1] < 3.3);
      assert.ok(seen.length, `edge ${edge} open at ${x},${y}`);
      assert.ok(seen.some((h) => h.distance - seen[0].distance < 1e-5 && h.face.normal.dot(dir) < 0), `edge ${edge} inside out at ${x},${y}`);
    }
  });
});

test('canopy, piers, board and planting are held by the wall or the soil', () => {
  const gap = .02, parts = local.filter((t) => t.every(([x, , d]) => x > -.4 && x < front.width + .4 && d > -1.2 && d < 3.2));
  const boxes = parts.map((t) => [0, 1, 2].flatMap((k) => [Math.min(...t.map((p) => p[k])) - gap, Math.max(...t.map((p) => p[k])) + gap]));
  const held = parts.map((t) => t.some(([x, y, d]) => Math.abs(d) < .001 || y < grade(x, d))), queue = held.flatMap((h, i) => h ? [i] : []);
  for (const i of queue) boxes.forEach((b, j) => {
    const a = boxes[i];
    if (held[j] || [0, 2, 4].some((k) => a[k] > b[k + 1] || b[k] > a[k + 1])) return;
    held[j] = true;
    queue.push(j);
  });
  held.forEach((h, i) => assert.ok(h, `floating at ${parts[i][0].map((n) => n.toFixed(2))}`));
});

test('the entrance opens at grade under a sheltering canopy', () => {
  for (const x of [mid - .9, mid - .4, mid + .4, mid + .9]) {
    const { hits } = cast(point(x, grade(mid, 0) + 1.5, 4), point(x, grade(mid, 0) + 1.5, -2));
    assert.ok(front.local(hits[0].point.x, hits[0].point.z)[1] < -.9, `doorway blocked at ${x}`);
    for (const d of [-.6, .4, 1.3, 2.4]) {
      const down = cast(point(x, grade(x, d) + 1, d), point(x, bottom, d)).hits[0];
      const step = down.point.y - grade(x, d);
      assert.ok(step > .02 && step < .18, `paving is ${step} m above grade`);
      const up = cast(point(x, grade(x, d) + 1, d), point(x, top, d)).hits[0];
      assert.ok(up && up.point.y - down.point.y > 2.9, `headroom at ${x},${d}`);
    }
  }
  for (let d = .6; d < 14; d += .2) assert.ok(canStand(...front.at(mid, d)), `approach ${d}`);
});

test('low solids keep off mapped routes, neighbours and the approach', () => {
  const inside = ([x, z], pts) => pts.reduce((v, [a, b], i) => {
    const [c, d] = pts.at(i - 1);
    return b > z !== d > z && x < (c - a) * (z - b) / (d - b) + a ? !v : v;
  }, false);
  const near = VSU_BUILDINGS.filter((b) => b !== building && Math.hypot(b.cx - building.cx, b.cz - building.cz) < 80);
  for (const p of triangles.flat()) {
    if (p.y > ground(p.x, p.z) + 2.5) continue;
    for (const r of campusRoutes) for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = r.pts[i - 1], [u, v] = r.pts[i];
      const t = Math.max(0, Math.min(1, ((p.x - a) * (u - a) + (p.z - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2 || 1)));
      assert.ok(Math.hypot(p.x - a - t * (u - a), p.z - b - t * (v - b)) > (r.width ?? 5.2) / 2, `on ${r.id}`);
    }
    for (const b of near) assert.ok(!inside([p.x, p.z], b.pts), `inside ${b.id}`);
  }
  for (const t of local) for (const [x, y, d] of t)
    if (d > .1 && y > grade(x, d) + .2 && y < grade(x, d) + 2.5) assert.ok(Math.abs(x - mid) > 1.3 || d > 3.5, `blocks the door at ${x},${d}`);
});

test('the board carries both lines, in proportion and clear of the canopy', () => {
  const greens = tinted(0x1c5a35), blues = tinted(0x234f9e), name = tinted(0xffd62e), sub = tinted(0xfdfdf8);
  const [left, right] = span(greens, 0), low = span(greens, 1)[0], high = span(blues, 1)[1];
  assert.ok(Math.abs((right - left) / (high - low) - 3.3) < .01);
  assert.ok(span(blues, 1)[0] > span(greens, 1)[1], 'blue sits above green');
  for (const line of [name, sub]) {
    assert.ok(span(line, 0)[0] > left + .1 && span(line, 0)[1] < right - .1 && span(line, 1)[0] > low + .1 && span(line, 1)[1] < high - .1);
    assert.ok(Math.abs(span(line, 0)[0] + span(line, 0)[1] - left - right) < .12, 'line is centred');
  }
  assert.ok(span(name, 1)[0] > span(sub, 1)[1] + .1, 'the lines do not touch');
  const tall = (line) => span(line, 1)[1] - span(line, 1)[0];
  assert.ok(tall(name) > 2 * tall(sub));
  assert.equal(tinted(0x1b1c1d).filter(([, y, d]) => d > 0 && y > floor + 2.6).length, 6 * 5 * 4, 'six recessed soffit lights');
});
