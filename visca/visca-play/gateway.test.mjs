import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { buildScenery }, { buildGateway, GATEWAY }, { buildBuildings }, { VSU_GATES }, { canStand, PLAYER_RADIUS }] = await Promise.all([
  import(vendor), import('./world.js'), import('./scenery.js'), import('./gateway.js'),
  import('./buildings.js'), import('./sites.js'), import('./motion.js'),
]);
hooks.deregister();

const PAVING = new Set(['drive', 'joint', 'sandstone']);
const grade = (x, z) => .018 * x - .035 * z;

function record(options = {}) {
  const parts = [];
  const mat = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) => new T.Matrix4().compose(
    new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(sx, sy, sz));
  const part = (key, geo, matrix, color) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
    g.computeBoundingBox();
    parts.push({ key, geo: g, box: g.boundingBox, color });
  };
  const cube = new T.BoxGeometry(), globe = new T.SphereGeometry(1, 12, 9), W = (m) => m;
  buildGateway({
    ground: () => 0, part, W, mat,
    box: (key, x, y, z, w, h, d, angle = 0) => part(key, cube, mat(x, y, z, 0, w, h, d, 0, angle)),
    orb: (key, x, y, z, a, b = a, c = a) => part(key, globe, mat(x, y, z, 0, a, b, c)),
    ...options,
  });
  return parts;
}
const union = (list) => list.reduce((b, p) => b.union(p.box), new T.Box3());
const flat = record();

test('gate proportions follow the 2025 reference within three percent of its width', () => {
  // Reference pixels, centred between the pylons and scaled by their spacing.
  const px = (690 - 88) / 2 / GATEWAY.pylon.x, mid = 389, foot = 404.5, tolerance = .03 * 770;
  const near = (actual, expected, name, limit = tolerance) =>
    assert.ok(Math.abs(actual - expected) <= limit, `${name}: ${actual.toFixed(1)} vs ${expected}`);
  const column = (s) => union(flat.filter((p) => (p.key === 'white' || p.key === 'relief')
    && Math.abs((p.box.min.x + p.box.max.x) / 2 - s * 12.2) < 1.6 && p.box.max.y > .4 && Math.abs(p.box.min.z) < 1.8));
  for (const [s, left, right] of [[-1, 49, 127], [1, 650, 730]]) {
    const b = column(s);
    near(mid + b.min.x * px, left, 'pylon left', 6);
    near(mid + b.max.x * px, right, 'pylon right', 6);
    near(foot - b.max.y * px, 135, 'pylon top', 6);
  }
  const portal = union(flat.filter((p) => p.key === 'iron' && p.box.max.y > 5.9 && p.box.max.x < 2.2 && p.box.min.x > -2.2));
  near(mid + portal.min.x * px, 339, 'portal left', 4);
  near(mid + portal.max.x * px, 443, 'portal right', 4);
  near(foot - portal.max.y * px, 260, 'portal top', 6);
  near(foot - GATEWAY.lintel * px, 300, 'lintel', 4);
  for (const [x, ref] of [[-GATEWAY.post, 205], [GATEWAY.post, 576], [-GATEWAY.outerPost, 155], [GATEWAY.outerPost, 630]])
    near(mid + x * px, ref, `post ${ref}`, 5);
  near(foot - GATEWAY.rails[1] * px, 325, 'upper rail', 4);
  near(foot - GATEWAY.rails[0] * px, 355, 'lower rail', 4);
  near(GATEWAY.sign.width / GATEWAY.sign.height, 98 / 36, 'sign aspect', .1);
});

test('pylon crowns rise toward the portal and carry two stacked cutouts', () => {
  for (const s of [-1, 1]) {
    const body = flat.find((p) => p.key === 'white' && p.box.max.y > 10
      && Math.abs((p.box.min.x + p.box.max.x) / 2 - s * 12.2) < .1);
    const v = body.geo.attributes.position;
    let inner = -Infinity, outer = -Infinity;
    for (let i = 0; i < v.count; i++) {
      const lean = (v.getX(i) - s * 12.2) * -s;
      if (lean > 1.2) inner = Math.max(inner, v.getY(i));
      if (lean < -1.2) outer = Math.max(outer, v.getY(i));
    }
    assert.ok(inner - outer > .9, `crown slope ${inner - outer}`);
    const holes = flat.filter((p) => p.key === 'iron' && p.box.min.y > 7.5 && Math.abs((p.box.min.x + p.box.max.x) / 2 - s * 12.2) < .3);
    assert.equal(holes.length, 2);
    assert.ok(holes.every((p) => p.box.max.y < outer), 'cutouts stay below the low edge');
    assert.ok(Math.abs(holes[0].box.min.y - holes[1].box.min.y) > .54, 'cutouts do not merge');
  }
});

test('relief lobes face outward and leave the authored panel uncovered', () => {
  const lobes = flat.filter((p) => p.key === 'relief');
  assert.equal(lobes.length, 28);
  for (const { geo } of lobes) {
    const p = geo.attributes.position, a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
    let facing = 0;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      n.crossVectors(b.clone().sub(a), c.clone().sub(a));
      facing += n.x * (a.x - Math.sign(a.x) * 12.2) + n.z * a.z;
      if (a.y > 4.05 && a.y < 6.7 && a.z > 0)
        assert.ok(Math.abs(Math.abs(a.x) - 12.2) > .93, `lobe crosses the relief panel at ${a.toArray()}`);
    }
    assert.ok(facing > 0, 'lobe winding points into the pylon');
  }
});

test('the portal holds one open white screen with depth, joined to its frame', () => {
  const white = flat.filter((p) => p.key === 'white' && p.box.min.x > -2.1 && p.box.max.x < 2.1 && Math.abs(p.box.min.z) < .5);
  const bars = white.filter(({ box: b }) => b.min.x > -1.7 && b.max.x < 1.7 && b.min.y > .4 && b.max.y < 5.45
    && Math.abs(b.max.z - b.min.z - .3) < .001);
  assert.ok(bars.length >= 16, `${bars.length} bars`);
  const frame = white.filter(({ box: b }) => b.max.z - b.min.z > .7);
  assert.equal(frame.length, 4);
  for (const { box } of bars)
    assert.ok(frame.filter((f) => f.box.intersectsBox(box)).length >= 2, 'both bar ends meet the frame');

  const group = new T.Group(), material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  for (const { geo } of flat.filter((p) => ['white', 'iron', 'gold'].includes(p.key))) group.add(new T.Mesh(geo, material));
  const ray = new T.Raycaster(), ahead = new T.Vector3(0, 0, -1);
  let open = 0, total = 0;
  for (let x = -1.4; x <= 1.4; x += .1) for (let y = .7; y <= 5.2; y += .1) {
    if (Math.hypot(x, y - GATEWAY.medallion.y) < 1) continue;
    ray.set(new T.Vector3(x, y, 1), ahead);
    ray.far = 2;
    total++;
    if (!ray.intersectObject(group).length) open++;
  }
  assert.ok(open / total > .45 && open / total < .8, `open share ${open / total}`);

  // Iron is hidden in compact views, so white alone must back the seal ring.
  const hub = white.find(({ box: b }) => Math.abs((b.min.y + b.max.y) / 2 - GATEWAY.medallion.y) < .01 && b.max.x - b.min.x < 1.7);
  const rings = flat.filter((p) => p.key === 'gold' && Math.abs(p.box.min.x + p.box.max.x) < .01 && p.box.min.y > 3);
  assert.equal(rings.length, 2);
  assert.ok(hub && rings.every((r) => r.box.intersectsBox(hub.box)) && bars.some((b) => b.box.intersectsBox(hub.box)));
});

test('building details leave the portal to the gateway', () => {
  const scene = new T.Scene(), g = VSU_GATES['upper-main'], base = ground(g.x, g.z);
  const p = new T.Vector3();
  buildBuildings(scene, ground).traverse((m) => {
    const v = m.geometry?.attributes.position;
    for (let i = 0; i < (v?.count ?? 0); i++) {
      p.fromBufferAttribute(v, i);
      const dx = p.x - g.x, dz = p.z - g.z;
      const x = dx * g.rightX + dz * g.rightZ, z = dx * g.dirX + dz * g.dirZ;
      assert.ok(Math.abs(x) > 2.1 || Math.abs(z) > 1 || p.y < base + .2 || p.y > base + 6.1, `old screen at ${[x, p.y - base, z]}`);
    }
  });
});

test('lanes and side openings stay clear, with full height under the beams', () => {
  const blocked = (x0, x1, z0, z1, y0, y1) => {
    const zone = new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
    return flat.filter((p) => !PAVING.has(p.key) && p.box.intersectsBox(zone));
  };
  for (const s of [-1, 1]) {
    const lane = [2.6 * s, 7.2 * s].sort((a, b) => a - b), side = [8 * s, 9.4 * s].sort((a, b) => a - b);
    assert.deepEqual(blocked(...lane, -5, 8.9, .3, 4.05).map((p) => p.key), []);
    assert.deepEqual(blocked(...side, -4, 5, .3, 2).map((p) => p.key), []);
  }
});

test('paving follows a sloping grade', () => {
  let count = 0;
  for (const { key, geo } of record({ ground: grade })) {
    if (!PAVING.has(key)) continue;
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++, count++) {
      const lift = p.getY(i) - grade(p.getX(i), p.getZ(i));
      assert.ok(lift > .04 && lift < .09, `lift ${lift}`);
    }
  }
  assert.ok(count > 500);
});

test('planting honours the road and building predicate', () => {
  const none = record({ clear: () => false });
  const lawn = (list) => list.filter((p) => p.key === 'planting' && Math.abs(p.box.min.x) > 10 && Math.abs(p.box.max.x) > 10);
  assert.ok(lawn(flat).length > 50);
  assert.equal(lawn(none).length, 0);
  assert.equal(none.filter((p) => p.key === 'red').length, 30, 'the kerbed island keeps its flower hedge');
  assert.ok(flat.filter((p) => p.key === 'planting').every((p) => p.color?.isColor), 'every plant is tinted');
});

test('the built gate is batched, cheaper than before and keeps its silhouette on the map', (t) => {
  const scene = new T.Scene(), scenery = buildScenery(scene, ground);
  try {
    const meshes = scenery.group.children.filter((m) => m.isMesh && !m.isInstancedMesh);
    const tris = meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
    assert.ok(meshes.length <= 38, `${meshes.length} draws`);
    assert.ok(tris <= 92_722, `${tris} triangles`);
    const names = meshes.map((m) => m.name).filter(Boolean);
    assert.equal(new Set(names).size, names.length);

    const g = VSU_GATES['upper-main'], base = ground(g.x, g.z), top = { '-1': 0, 1: 0 };
    const p = scenery.group.getObjectByName('scenery:gate:white').geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const dx = p.getX(i) - g.x, dz = p.getZ(i) - g.z, x = dx * g.rightX + dz * g.rightZ;
      const z = -(dx * g.dirX + dz * g.dirZ);
      if (Math.abs(Math.abs(x) - 12.2) < 1.7 && Math.abs(z) < 1.7) top[Math.sign(x)] = Math.max(top[Math.sign(x)], p.getY(i) - base);
    }
    assert.ok(top['-1'] > 10.3 && top[1] > 10.3, 'pylon bodies belong to an always-visible gate mesh');
    t.diagnostic(JSON.stringify({ draws: meshes.length, tris }));
  } finally {
    scenery.dispose();
  }
});

const standAt = (id) => {
  const g = VSU_GATES[id];
  return (x, z) => canStand(g.archPos.x + x * g.rightX - z * g.dirX, g.archPos.z + x * g.rightZ - z * g.dirZ);
};

test('Walk colliders wrap the solid parts of the drawn upper gate', () => {
  const stand = standAt('upper-main'), reach = PLAYER_RADIUS + .06;
  const span = (p) => [p.box.min.x, p.box.max.x, p.box.min.z, p.box.max.z];
  const pick = (test) => flat.filter((p) => p.box.min.y < .6 && p.box.max.y > .6 && test(p, ...span(p)));
  const near = (x) => (p, a, b) => Math.abs((a + b) / 2 - x) < .05;
  for (const s of [-1, 1]) {
    const posts = [GATEWAY.post, GATEWAY.outerPost].map((x) => pick((p, a, b) => p.key === 'plaster' && near(s * x)(p, a, b)));
    assert.deepEqual(posts.map((p) => p.length), [1, 1]);
    for (const [post] of posts) {
      const [a, b, c, d] = span(post), x = (a + b) / 2;
      assert.ok(!stand(x, 0), `post ${x} is solid`);
      assert.ok(!stand(a - .4, 0) && !stand(b + .4, 0), `post ${x} stops a player at its faces`);
      assert.ok(stand(x, d + reach), `front of post ${x} is open`);
    }
    // The clear opening runs between the inner faces of the two posts.
    const faces = posts.flatMap(([p]) => span(p).slice(0, 2)).map((x) => x * s).sort((a, b) => a - b);
    for (const x of [faces[1] + reach, 8.3, 8.82, faces[2] - reach]) for (const z of [3, 1, 0, -1.5, -3, -4])
      assert.ok(stand(s * x, z), `side opening at ${s * x}, ${z}`);
    for (const x of [3.2, 5, 6.4]) for (const z of [6, 1, 0, -1.6, -4]) assert.ok(stand(s * x, z), `lane at ${s * x}, ${z}`);

    for (const x of [2.28, 7.52]) {
      const leaf = pick((p, a, b, c, d) => p.key === 'iron' && near(s * x)(p, a, b) && b - a < .1);
      const from = Math.min(...leaf.map((p) => p.box.min.z)), to = Math.max(...leaf.map((p) => p.box.max.z));
      assert.ok(!stand(s * x, from + .05) && !stand(s * x, to - .05), `leaf ${x} is solid`);
      assert.ok(!stand(s * x, from - .4) && stand(s * x, from - reach), `leaf ${x} ends at ${from}`);
    }
    const { x, plinth } = GATEWAY.pylon;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, at = (r) => stand(s * x + r * Math.cos(a), r * Math.sin(a));
      assert.ok(!at(plinth + .4), `pylon face ${k} is solid`);
      if (Math.sin(a) > .1) assert.ok(at(plinth + reach + .04), `pylon ${k} blocks open ground`);
    }
    assert.ok(!stand(s * 16, -1), 'fence return is solid');
  }
  const portal = union(pick((p, a, b) => p.key === 'iron' && a > -2.2 && b < 2.2 && Math.abs(p.box.min.z + p.box.max.z) < .01 && b - a > .13));
  const sign = union(pick((p, a, b, c) => p.key === 'green'));
  for (const { min, max } of [portal, sign]) {
    const mid = (min.z + max.z) / 2;
    for (const z of [min.z, max.z]) {
      const out = Math.sign(z - mid);
      assert.ok(!stand(0, z + out * .4) && stand(0, z + out * (reach + .07)), `face at ${z}`);
    }
  }
});

test('the lower gate keeps its own colliders', () => {
  const stand = standAt('lower-campus');
  for (const s of [-1, 1]) {
    for (const [x, z] of [[7.78, 0], [9.85, 0], [8.3, 0], [2.26, 1.45], [7.55, 1.45], [0, 1.2]]) assert.ok(!stand(s * x, z), `${s * x}, ${z}`);
    for (const [x, z] of [[8.82, 0], [5, 0], [5, 2], [5, -2]]) assert.ok(stand(s * x, z), `${s * x}, ${z}`);
  }
});
