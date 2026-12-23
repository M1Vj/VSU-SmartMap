import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const empty = 'data:text/javascript,export const surveyedRoofs={};export const surveyedRoof=()=>{throw Error("unused")};';
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === 'three') return { url: vendor, shortCircuit: true };
    if (name === './surveyed-roofs.js' && ctx.parentURL?.endsWith('?baseline')) return { url: empty, shortCircuit: true };
    return next(name, ctx);
  },
});
const [T, { ground }, { buildBuildings, Block }, baseline, { surveyedRoofs, surveyedRoof }, { structures }, ...modules] =
  await Promise.all([
    import(vendor), import('./world.js'), import('./buildings.js'), import('./buildings.js?baseline'),
    import('./surveyed-roofs.js'), import('./sites.js'),
    import('./roof-lodging.js'), import('./roof-services.js'), import('./roof-institutes.js'),
    import('./roof-annexes.js'),
  ]);
hooks.deregister();

const byId = new Map(structures.map((b) => [b.id, b]));
const area = (p) => p.reduce((sum, [x, z], i) => {
  const [u, v] = p[(i + 1) % p.length];
  return sum + (x * v - u * z) / 2;
}, 0);
const toSegment = ([x, z], [a, b], [u, v]) => {
  const dx = u - a, dz = v - b;
  const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a - t * dx, z - b - t * dz);
};
function shared(p, q) {
  const s = Math.sign(area(q));
  let out = p;
  for (let i = 0; i < 3 && out.length; i++) {
    const [a, b] = q[i], [u, v] = q[(i + 1) % 3];
    const side = ([x, z]) => s * ((u - a) * (z - b) - (v - b) * (x - a));
    out = out.flatMap((e, k) => {
      const f = out[(k + 1) % out.length], d = side(e), g = side(f), t = d / (d - g);
      return [...d >= 0 ? [e] : [], ...d * g < 0 ? [[e[0] + t * (f[0] - e[0]), e[1] + t * (f[1] - e[1])]] : []];
    });
  }
  return out.length < 3 ? 0 : Math.abs(area(out));
}

function check(plan, pts) {
  const tint = (c, name) => assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff, `${name} ${c}`);
  tint(plan.color, 'color');
  for (const n of plan.nodes) {
    assert.ok(n.length === 3 && n.every(Number.isFinite), `node ${n}`);
    assert.ok(n[2] >= 0 && n[2] <= 4, `rise ${n[2]}`);
  }
  const points = [...pts.map(([x, z]) => [x, z, 0]), ...plan.nodes], used = new Set(), edges = new Map();
  const tris = plan.faces.map(([i, j, k, color], f) => {
    const ids = [i, j, k];
    assert.ok(ids.every((n) => Number.isInteger(n) && n >= 0 && n < points.length) && new Set(ids).size === 3, `face ${f}: ${ids}`);
    if (color !== undefined) tint(color, `face ${f}`);
    const tri = ids.map((n) => points[n]);
    assert.ok(Math.abs(area(tri)) > .01, `face ${f} is degenerate`);
    ids.forEach((n, e) => {
      used.add(n);
      const key = [n, ids[(e + 1) % 3]].sort((a, b) => a - b).join();
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
    return tri;
  });
  assert.equal(used.size, points.length, 'every corner and node belongs to a face');
  for (const [key, count] of edges) {
    assert.ok(count <= 2, `edge ${key} joins ${count} faces`);
    if (count === 2) continue;
    const [a, b] = key.split(',').map((n) => points[n]);
    const rim = pts.some((p, i) => Math.max(toSegment(a, p, pts[(i + 1) % pts.length]), toSegment(b, p, pts[(i + 1) % pts.length])) < .08);
    assert.ok(rim, `edge ${key} is open inside the footprint`);
  }
  const footprint = Math.abs(area(pts)), covered = tris.reduce((sum, t) => sum + Math.abs(area(t)), 0);
  assert.ok(Math.abs(covered - footprint) < Math.max(.3, footprint * .002), `covers ${covered} of ${footprint} m2`);
  for (let i = 0; i < tris.length; i++) for (let j = 0; j < i; j++)
    assert.ok(shared(tris[i], tris[j]) < .05, `faces ${j} and ${i} overlap`);
  for (const [i, j] of plan.caps ?? []) assert.ok(edges.has([i, j].sort((a, b) => a - b).join()), `cap ${i},${j} is not an edge`);
  for (const [face, weights, color] of plan.patches ?? []) {
    assert.ok(tris[face], `patch face ${face}`);
    tint(color, 'patch');
    assert.ok(weights.length >= 3 && weights.every(([a, b]) => a >= 0 && b >= 0 && a + b <= 1 + 1e-9), 'patch leaves its face');
    const turns = weights.map((p, i) => area([p, weights[(i + 1) % weights.length], weights[(i + 2) % weights.length]]));
    assert.ok(turns.every((t) => t > 1e-7) || turns.every((t) => t < -1e-7), 'patch is not convex');
  }
}

const square = [[0, 0], [10, 0], [10, 6], [0, 6]];
const hip = { color: 0x336699, nodes: [[3, 3, 1.2], [7, 3, 1.2]],
  faces: [[0, 1, 5], [0, 5, 4], [1, 2, 5, 0x884422], [2, 3, 4], [2, 4, 5], [3, 0, 4]],
  caps: [[4, 5], [0, 4]], patches: [[0, [[.5, .3], [.3, .5], [.3, .3]], 0x99aabb]] };
const gable = { color: 0x336699, nodes: [[0, 3, 1.2], [10, 3, 1.2]],
  faces: [[0, 1, 5], [0, 5, 4], [4, 5, 2], [4, 2, 3]], caps: [[4, 5]] };
const draw = (plan, pts = square) => {
  const block = new Block();
  surveyedRoof({ block, building: { pts }, plan, y: 20, wall: 0xffffff });
  return block;
};
const triangles = ({ positions: p, indices }) => {
  const v = (i) => new T.Vector3(...p.slice(i * 3, i * 3 + 3)), out = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(v);
    out.push({ a, b, c, n: b.clone().sub(a).cross(c.clone().sub(a)) });
  }
  return out;
};

test('the plan check accepts hips and gables and rejects each broken contract', () => {
  check(hip, square);
  check(gable, square);
  const bad = [
    { faces: hip.faces.slice(1) }, { faces: [...hip.faces, hip.faces[0]] }, { faces: [[0, 1, 9], ...hip.faces.slice(1)] },
    { nodes: [[3, 3, 5], [7, 3, 1]] }, { nodes: [[3, NaN, 1], [7, 3, 1]] }, { nodes: [...hip.nodes, [5, 3, 1]] },
    { nodes: [[7, 3, 1.2], [3, 3, 1.2]] }, { caps: [[1, 3]] }, { color: 'red' },
    { patches: [[0, [[.8, .4], [.3, .5], [.3, .3]], 1]] }, { patches: [[0, [[.1, .1], [.5, .1], [.2, .2], [.1, .5]], 1]] },
  ];
  for (const change of bad) assert.throws(() => check({ ...hip, ...change }, square), assert.AssertionError, JSON.stringify(change));
});

test('either winding and either footprint order gives the same closed roof', () => {
  const flipped = { ...hip, faces: hip.faces.map(([i, j, k, c]) => c === undefined ? [i, k, j] : [i, k, j, c]), patches: [] };
  const order = [3, 2, 1, 0, 4, 5];
  const reversed = { ...hip, patches: [], caps: hip.caps.map((e) => e.map((i) => order[i])),
    faces: hip.faces.map(([i, j, k, ...c]) => [order[i], order[j], order[k], ...c]) };
  const plain = { ...hip, patches: [], caps: [] };
  for (const [plan, pts] of [[plain, square], [{ ...flipped, caps: [] }, square], [{ ...reversed, caps: [] }, [...square].reverse()], [{ ...gable, caps: [] }, square]]) {
    const volume = triangles(draw(plan, pts)).reduce((sum, { a, b, c }) => sum + a.dot(b.clone().cross(c)) / 6, 0);
    const edges = new Map();
    for (const { a, b, c } of triangles(draw(plan, pts))) for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = [p, q].map((v) => v.toArray().map((n) => n.toFixed(4)).join()).join('|');
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    for (const [key, n] of edges) assert.equal(edges.get(key.split('|').reverse().join('|')), n, `open edge ${key}`);
    assert.ok(volume > 10 * 6 * .24, `outward volume ${volume}`);
  }
});

test('flashing and patches lie just above their own plane and face up', () => {
  const bare = triangles(draw({ ...hip, caps: [], patches: [] })), all = triangles(draw(hip));
  const extra = all.slice(bare.length);
  assert.equal(extra.length, 1 + 4 * 2);
  const sheets = bare.filter(({ n, a, b, c }) => n.y > 1e-6 && Math.max(a.y, b.y, c.y) > 20.2);
  for (const { a, b, c, n } of extra) {
    assert.ok(n.y > 0);
    const mid = a.clone().add(b).add(c).divideScalar(3);
    const under = sheets.find((s) => [[s.a, s.b], [s.b, s.c], [s.c, s.a]].every(([p, q]) =>
      (q.x - p.x) * (mid.z - p.z) - (q.z - p.z) * (mid.x - p.x) <= 1e-9));
    const gap = mid.y - under.a.y + (under.n.x * (mid.x - under.a.x) + under.n.z * (mid.z - under.a.z)) / under.n.y;
    assert.ok(gap > .015 && gap < .04, `gap ${gap}`);
  }
});

test('blue roof sheets keep one flat colour while windows keep their sky gradient', () => {
  const slope = [[0, 20, 0], [0, 21.2, 3], [10, 21.2, 3]];
  const lights = (block, tint) => {
    const c = new T.Color(tint);
    return Array.from({ length: block.colors.length / 3 }, (_, i) => block.colors[i * 3 + 1] / c.g);
  };
  for (const tint of [0x34b4d3, 0x82d2e2, 0x416f6d]) {
    const pane = new Block(), sheet = new Block();
    pane.face(tint, ...slope);
    sheet.sheet(tint, ...slope);
    [.61, 1.41, 1.41].forEach((want, i) => assert.ok(Math.abs(lights(pane, tint)[i] - want) < 1e-9, `pane ${lights(pane, tint)}`));
    assert.deepEqual(lights(sheet, tint), [1, 1, 1]);
  }
  const cyan = { ...hip, color: 0x34b4d3, patches: [[0, hip.patches[0][1], 0x82d2e2]] };
  for (const [name, plan, pts] of [['cyan hip', cyan, square], ...Object.entries(surveyedRoofs).map(([id, p]) => [id, p, byId.get(id).pts])]) {
    const allowed = [0xfff5d9, 0xffffff, plan.color, ...plan.faces.map((f) => f[3] ?? plan.color), ...(plan.patches ?? []).map((p) => p[2]),
      new T.Color(plan.color).lerp(new T.Color(0xfff5d9), .32)].map((c) => new T.Color(c).toArray().join());
    const { colors } = draw(plan, pts);
    for (let i = 0; i < colors.length; i += 3)
      assert.ok(allowed.includes(colors.slice(i, i + 3).join()), `${name} shades vertex ${i / 3}`);
  }
});

test('every sheet still faces up and stays single after the overhang', () => {
  const problems = [];
  for (const [id, plan] of Object.entries(surveyedRoofs)) {
    const drawn = triangles(draw(plan, byId.get(id).pts));
    const sheets = plan.faces.map((_, i) => drawn[i * 2 + 1]);
    plan.faces.forEach((_, i) => {
      if (!(drawn[i * 2].n.y < -1e-3)) problems.push(`${id}: soffit ${i} faces up`);
      if (!(sheets[i].n.y > 1e-3)) problems.push(`${id}: sheet ${i} faces down`);
    });
    const flat = sheets.map(({ a, b, c }) => [a, b, c].map((p) => [p.x, p.z]));
    for (let i = 0; i < flat.length; i++) for (let j = 0; j < i; j++) {
      const m2 = shared(flat[i], flat[j]);
      if (m2 > 1e-3) problems.push(`${id}: sheets ${j} and ${i} overlap by ${m2.toFixed(3)} m2`);
    }
  }
  assert.deepEqual(problems, []);
});

test('every authored plan covers its own mapped footprint once', () => {
  const ids = modules.flatMap(({ plans }) => Object.keys(plans));
  assert.ok(modules.every(({ plans }) => Object.keys(plans).length), 'each module lists at least one roof');
  assert.equal(new Set(ids).size, ids.length, 'a building is planned twice');
  assert.deepEqual(Object.keys(surveyedRoofs).sort(), [...ids].sort());
  const problems = [];
  for (const id of ids) try {
    assert.ok(byId.has(id), 'unknown building');
    check(surveyedRoofs[id], byId.get(id).pts);
    const flat = triangles(draw(surveyedRoofs[id], byId.get(id).pts)).filter(({ n }) => !(n.length() > 1e-9));
    assert.equal(flat.length, 0, 'renders a zero-area triangle');
  } catch (error) { problems.push(`${id}: ${error.message}`); }
  assert.deepEqual(problems, []);
});

test('only listed roofs change above the eave, keeping each facade classification', (t) => {
  const survey = (build) => {
    const seen = new Map();
    build(new T.Scene(), ground, (b, renderer, positions, first) => seen.set(b.id, { renderer, p: positions.slice(first) }));
    return seen;
  };
  const before = survey(baseline.buildBuildings), after = survey(buildBuildings);
  assert.deepEqual([...after].map(([id, s]) => [id, s.renderer]), [...before].map(([id, s]) => [id, s.renderer]));
  const problems = [];
  let vertices = 0;
  for (const [id, { renderer, p }] of after) {
    const old = before.get(id).p;
    vertices += (p.length - old.length) / 3;
    let same = 0;
    while (same < p.length && p[same] === old[same]) same++;
    const changed = same < p.length || p.length !== old.length;
    if (changed !== (id in surveyedRoofs)) problems.push(`${id}: ${changed ? 'changed without a plan' : 'plan is never drawn'}`);
    if (!(id in surveyedRoofs)) continue;
    assert.equal(renderer, id === 'b-191787023' ? 'technomart' : 'generic', id);
    if (!changed) continue;
    const low = (list) => list.slice(same - same % 3).reduce((m, v, i) => i % 3 === 1 ? Math.min(m, v) : m, Infinity);
    if (Math.abs(low(p) - low(old)) > 1e-9) problems.push(`${id}: walls changed`);
  }
  assert.deepEqual(problems, []);
  t.diagnostic(JSON.stringify({ roofs: Object.keys(surveyedRoofs).length, addedVertices: vertices }));
});
