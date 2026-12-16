import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});

const [T, grove, { rainTree }, { createMapFoliage, MAP_FOLIAGE_KINDS, MAP_FOLIAGE_THRESHOLDS }] = await Promise.all([
  import(vendor),
  import('./grove.js'),
  import('./rain-tree.js'),
  import('./map-foliage.js'),
]);
hooks.deregister();

function triCount(geometry) {
  return geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
}

function makeOriginals() {
  return {
    blob: grove.plantGeometry(grove.crown),
    rain: grove.plantGeometry((tri) => rainTree({ face: (c, ...p) => tri(...p, c) }, 1, 1, 7)),
    trunk: grove.plantGeometry(grove.wood),
    parasol: grove.plantGeometry(grove.parasol),
    palmCrown: grove.plantGeometry(grove.coconut),
    palmTrunkA: grove.plantGeometry(grove.stem, 0.5),
    palmTrunkB: grove.plantGeometry(grove.stem, 1.6),
    shrub: grove.plantGeometry(grove.shrub),
    fern: grove.plantGeometry(grove.fern),
  };
}

function makeCell(name, geometry, positions, material) {
  const mesh = new T.InstancedMesh(geometry, material, positions.length);
  mesh.name = name;
  const m = new T.Matrix4();
  const c = new T.Color();
  for (let i = 0; i < positions.length; i++) {
    const [x, y, z, s = 1] = positions[i];
    m.makeTranslation(x, y, z).scale(new T.Vector3(s, s, s));
    mesh.setMatrixAt(i, m);
    c.setHSL(0.28 + (i % 5) * 0.015, 0.52, 0.42);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function disposeRecord(geos, mat) {
  for (const g of Object.values(geos)) g.dispose();
  mat.dispose();
}

test('switches only target tree cells, shares low-poly geometries, preserves transforms/colors/bounds, and restores when settled, close, or disposed', () => {
  const orig = makeOriginals();
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });

  const blobA = makeCell('scenery:blob|0|0', orig.blob, [[10, 0, 10, 4], [30, 0, 20, 5]], mat);
  const blobB = makeCell('scenery:blob|2|0', orig.blob, [[420, 0, 15, 4.5], [450, 0, 25, 5]], mat);
  const rainA = makeCell('scenery:rain|0|0', orig.rain, [[15, 0, -12, 8]], mat);
  const trunkA = makeCell('scenery:trunk|0|0', orig.trunk, [[10, 0, 10, 6]], mat);
  const parasolA = makeCell('scenery:parasol|0|0', orig.parasol, [[22, 0, -8, 5]], mat);
  const palmCrownA = makeCell('scenery:palmCrown|0|0', orig.palmCrown, [[25, 6, 12, 1]], mat);
  const palmTrunkA = makeCell('scenery:palmTrunkA|0|0', orig.palmTrunkA, [[25, 0, 12, 6]], mat);
  const palmTrunkB = makeCell('scenery:palmTrunkB|0|0', orig.palmTrunkB, [[32, 0, 18, 7]], mat);

  // Non-target cells must never be modified.
  const shrubCell = makeCell('scenery:shrub|0|0', orig.shrub, [[5, 0, 5, 1.5]], mat);
  const fernCell = makeCell('scenery:fern|0|0', orig.fern, [[6, 0, 6, 1]], mat);
  const plainMesh = new T.Mesh(orig.blob, mat);
  plainMesh.name = 'scenery:blob|9|9';

  const targets = [blobA, blobB, rainA, trunkA, parasolA, palmCrownA, palmTrunkA, palmTrunkB];
  const snapshot = targets.map((mesh) => ({
    mesh,
    origGeo: mesh.geometry,
    sphereRef: mesh.boundingSphere,
    center: mesh.boundingSphere.center.toArray(),
    radius: mesh.boundingSphere.radius,
    count: mesh.count,
    frustumCulled: mesh.frustumCulled,
    matrices: new Float32Array(mesh.instanceMatrix.array),
    colors: new Float32Array(mesh.instanceColor.array),
  }));

  // Include duplicate blobA and null entry to verify deduplication & safety.
  const foliage = createMapFoliage([
    ...targets, blobA, null, undefined, shrubCell, fernCell, plainMesh,
  ]);

  // Initial settled frame: everything remains original.
  foliage.update({ x: 20, z: 10, mpp: 2.0, interacting: false });
  for (const s of snapshot) assert.equal(s.mesh.geometry, s.origGeo);
  assert.equal(shrubCell.geometry, orig.shrub);
  assert.equal(fernCell.geometry, orig.fern);
  assert.equal(plainMesh.geometry, orig.blob);

  // Wide interactive pan: all target trees switch to shared low-poly geometries.
  foliage.update({ x: 20, z: 10, mpp: 1.5, interacting: true });
  for (const s of snapshot) {
    assert.notEqual(s.mesh.geometry, s.origGeo, `${s.mesh.name} should switch to low-poly in wide pan`);
    assert.ok(triCount(s.mesh.geometry) < triCount(s.origGeo));
    // Preserve bounding sphere reference/values, frustum culling, counts, locations, and colors.
    assert.equal(s.mesh.boundingSphere, s.sphereRef);
    assert.deepEqual(s.mesh.boundingSphere.center.toArray(), s.center);
    assert.equal(s.mesh.boundingSphere.radius, s.radius);
    assert.equal(s.mesh.count, s.count);
    assert.equal(s.mesh.frustumCulled, s.frustumCulled);
    assert.deepEqual(Array.from(s.mesh.instanceMatrix.array), Array.from(s.matrices));
    assert.deepEqual(Array.from(s.mesh.instanceColor.array), Array.from(s.colors));
  }
  // Shared low-poly geometry across chunks of the same kind.
  assert.equal(blobA.geometry, blobB.geometry, 'all blob cells must share one low-poly geometry');
  // Non-targets stay untouched.
  assert.equal(shrubCell.geometry, orig.shrub);
  assert.equal(fernCell.geometry, orig.fern);
  assert.equal(plainMesh.geometry, orig.blob);

  // Close zoom while still interacting: restores originals.
  foliage.update({ x: 20, z: 10, mpp: 0.14, interacting: true });
  for (const s of snapshot) assert.equal(s.mesh.geometry, s.origGeo, `${s.mesh.name} should restore when close`);

  // Mid zoom while interacting: near cell stays original, far cell switches to low-poly.
  foliage.update({ x: 20, z: 10, mpp: 0.35, interacting: true });
  assert.equal(blobA.geometry, orig.blob, 'near blob cell should remain high-poly in mid-zoom');
  assert.notEqual(blobB.geometry, orig.blob, 'distant blob cell should use low-poly in mid-zoom');

  // Panning toward blobB restores blobB and degrades left-behind blobA.
  foliage.update({ x: 435, z: 20, mpp: 0.35, interacting: true });
  assert.equal(blobB.geometry, orig.blob, 'newly close blob cell should restore to high-poly');
  assert.notEqual(blobA.geometry, orig.blob, 'left-behind blob cell should degrade to low-poly');

  // Settling restores all target cells immediately even at wide mpp.
  foliage.update({ x: 435, z: 20, mpp: 3.0, interacting: false });
  for (const s of snapshot) assert.equal(s.mesh.geometry, s.origGeo, `${s.mesh.name} should restore when settled`);

  // Disposing during active wide interaction restores originals and makes future updates no-ops.
  foliage.update({ x: 20, z: 10, mpp: 2.0, interacting: true });
  assert.notEqual(blobA.geometry, orig.blob);
  foliage.dispose();
  for (const s of snapshot) assert.equal(s.mesh.geometry, s.origGeo, `${s.mesh.name} must restore on dispose`);

  foliage.update({ x: 20, z: 10, mpp: 2.0, interacting: true });
  for (const s of snapshot) assert.equal(s.mesh.geometry, s.origGeo, 'update after dispose must be a no-op');
  foliage.dispose(); // idempotent

  for (const mesh of [...targets, shrubCell, fernCell]) mesh.dispose();
  disposeRecord(orig, mat);
});

test('low-poly prototypes match attribute layout, bounds, valid triangles, palm trunk alignment, and deliver >90% triangle savings on wide fixture', (t) => {
  const orig = makeOriginals();
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });

  // Deterministic proportional fixture matching wide benchmark mix:
  // benchmark wide had ~16.6k blob, ~1.88k rain, ~3.63k trunk (scaled down 1:100 here + other tree kinds).
  const fixtureCounts = {
    blob: 166,
    rain: 19,
    trunk: 36,
    parasol: 12,
    palmCrown: 10,
    palmTrunkA: 5,
    palmTrunkB: 5,
  };

  const cells = [];
  const cellsByKind = {};
  for (const kind of MAP_FOLIAGE_KINDS) {
    const count = fixtureCounts[kind];
    const pts = Array.from({ length: count }, (_, i) => [
      (i % 20) * 14 - 140,
      0,
      Math.floor(i / 20) * 14 - 70,
      kind === 'palmCrown' ? 1 : 5,
    ]);
    const cell = makeCell(`scenery:${kind}|0|0`, orig[kind], pts, mat);
    cells.push(cell);
    cellsByKind[kind] = cell;
  }

  const foliage = createMapFoliage(cells);

  const countSceneTris = () => cells.reduce((sum, c) => sum + triCount(c.geometry) * c.count, 0);
  const beforeTris = countSceneTris();

  foliage.update({ x: 0, z: 0, mpp: 2.0, interacting: true });
  const afterTris = countSceneTris();
  const reductionPct = ((beforeTris - afterTris) / beforeTris) * 100;
  t.diagnostic(`fixture total: ${beforeTris} -> ${afterTris} tris (-${reductionPct.toFixed(2)}%)`);
  assert.ok(reductionPct >= 90, `expected >= 90% triangle reduction, got ${reductionPct.toFixed(2)}%`);

  const a = new T.Vector3();
  const b = new T.Vector3();
  const c = new T.Vector3();
  for (const kind of MAP_FOLIAGE_KINDS) {
    const origGeo = orig[kind];
    const lowGeo = cellsByKind[kind].geometry;
    origGeo.computeBoundingBox();
    assert.ok(lowGeo.boundingBox, `${kind} low-poly should precompute boundingBox`);
    assert.ok(lowGeo.boundingSphere && lowGeo.boundingSphere.radius > 0, `${kind} low-poly should precompute boundingSphere`);

    const origTris = triCount(origGeo);
    const lowTris = triCount(lowGeo);
    const pct = ((origTris - lowTris) / origTris) * 100;
    t.diagnostic(`${kind}: ${origTris} -> ${lowTris} tris (-${pct.toFixed(1)}%)`);
    assert.ok(pct >= 90, `${kind} expected >= 90% reduction, got ${pct.toFixed(1)}%`);

    // Exact attribute compatibility with grove/scenery MeshLambertMaterial({ vertexColors: true }).
    const { position: pos, normal, color } = lowGeo.attributes;
    assert.ok(pos && normal && color, `${kind} must have position, normal, color attributes`);
    assert.equal(pos.count, normal.count);
    assert.equal(pos.count, color.count);
    for (const attr of [pos, normal, color]) {
      assert.ok(attr.array.every(Number.isFinite), `${kind} has non-finite vertex attribute`);
    }
    assert.ok(new Set(color.array).size >= 6, `${kind} should preserve multi-tone vertex colors`);

    // Non-degenerate triangles.
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      assert.ok(b.sub(a).cross(c.sub(a)).length() > 1e-6, `${kind} degenerate triangle ${i / 3}`);
    }

    // Low-poly bounds stay contained inside original bounding box (no culling pop)
    // while retaining substantial vertical and horizontal silhouette presence.
    const ob = origGeo.boundingBox;
    const lb = lowGeo.boundingBox;
    const eps = 0.02;
    assert.ok(lb.min.x >= ob.min.x - eps && lb.max.x <= ob.max.x + eps, `${kind} X out of original bounds`);
    assert.ok(lb.min.y >= ob.min.y - eps && lb.max.y <= ob.max.y + eps, `${kind} Y out of original bounds`);
    assert.ok(lb.min.z >= ob.min.z - eps && lb.max.z <= ob.max.z + eps, `${kind} Z out of original bounds`);

    const origH = ob.max.y - ob.min.y;
    const lowH = lb.max.y - lb.min.y;
    assert.ok(lowH >= origH * 0.7, `${kind} lost too much vertical silhouette (${lowH.toFixed(2)} vs ${origH.toFixed(2)})`);
  }

  // Leaning palm trunks still ground at y=0 and meet their crown at (bend, 1, 0).
  for (const [kind, bend] of [['palmTrunkA', 0.5], ['palmTrunkB', 1.6]]) {
    const pos = cellsByKind[kind].geometry.attributes.position;
    let minBotDist = Infinity;
    let minTopDist = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y === 0) minBotDist = Math.min(minBotDist, Math.hypot(x, z));
      if (y === 1) minTopDist = Math.min(minTopDist, Math.hypot(x - bend, z));
    }
    assert.ok(minBotDist < 0.15 && minTopDist < 0.15, `${kind} endpoints misaligned`);
  }

  foliage.dispose();
  for (const c of cells) c.dispose();
  disposeRecord(orig, mat);
});

test('ref-counted shared low-poly pool disposes cleanly without leaks and avoids redundant writes on steady frames', () => {
  const orig = makeOriginals();
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  const cell1 = makeCell('scenery:blob|0|0', orig.blob, [[0, 0, 0, 4]], mat);
  const cell2 = makeCell('scenery:blob|1|0', orig.blob, [[200, 0, 0, 4]], mat);

  const f1 = createMapFoliage([cell1]);
  const f2 = createMapFoliage([cell2]);

  f1.update({ x: 0, z: 0, mpp: MAP_FOLIAGE_THRESHOLDS.wideMpp, interacting: true });
  f2.update({ x: 0, z: 0, mpp: MAP_FOLIAGE_THRESHOLDS.wideMpp, interacting: true });

  const sharedLow = cell1.geometry;
  assert.equal(sharedLow, cell2.geometry, 'concurrent instances share pooled low-poly geometry');

  let lowDisposes = 0;
  const origDispose = sharedLow.dispose.bind(sharedLow);
  sharedLow.dispose = () => {
    lowDisposes++;
    origDispose();
  };

  // Disposing first instance restores cell1 but keeps sharedLow alive for f2.
  f1.dispose();
  assert.equal(cell1.geometry, orig.blob);
  assert.equal(cell2.geometry, sharedLow);
  assert.equal(lowDisposes, 0);

  // Disposing last instance restores cell2 and disposes sharedLow exactly once.
  f2.dispose();
  assert.equal(cell2.geometry, orig.blob);
  assert.equal(lowDisposes, 1);

  // Steady-state repeated calls do zero redundant geometry writes.
  let writes = 0;
  let backing = orig.blob;
  Object.defineProperty(cell1, 'geometry', {
    configurable: true,
    get() { return backing; },
    set(v) { writes++; backing = v; },
  });
  const f3 = createMapFoliage([cell1]);
  f3.update({ x: 0, z: 0, mpp: 2.0, interacting: false });
  assert.equal(writes, 0, 'settled idle should not rewrite original geometry');
  f3.update({ x: 0, z: 0, mpp: 2.0, interacting: true });
  assert.equal(writes, 1, 'entering wide pan switches once');
  for (let i = 0; i < 20; i++) {
    f3.update({ x: i * 15, z: -i * 10, mpp: 2.0 + i * 0.05, interacting: true });
  }
  assert.equal(writes, 1, 'continued wide pan must not rewrite geometry per frame');
  f3.update({ x: 300, z: -200, mpp: 2.0, interacting: false });
  assert.equal(writes, 2, 'settling restores once');
  for (let i = 0; i < 10; i++) {
    f3.update({ x: 300, z: -200, mpp: 2.0, interacting: false });
  }
  assert.equal(writes, 2, 'continued settled frames must not rewrite geometry');

  f3.dispose();
  delete cell1.geometry;
  cell1.geometry = orig.blob;

  // Empty/invalid inputs never throw.
  const empty = createMapFoliage(null);
  empty.update();
  empty.update({ x: NaN, z: NaN, mpp: -1, interacting: true });
  empty.dispose();

  cell1.dispose();
  cell2.dispose();
  disposeRecord(orig, mat);
});
