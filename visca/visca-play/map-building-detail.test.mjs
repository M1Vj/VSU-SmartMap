import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});

const [T, { modelKit }, { adminGallery, conventionEntry, libraryPanel }, { housingFront }, { coveredWalk }, { createBuildingDetail }] =
  await Promise.all([
    import(vendor),
    import('./model-kit.js'),
    import('./frontages.js'),
    import('./housing.js'),
    import('./site-details.js'),
    import('./map-building-detail.js'),
  ]);
hooks.deregister();

/**
 * Minimal mirror of buildings.js Block for fast, isolated fixture geometry
 * with optional per-triangle role tagging so tests can prove roofs & outlines survive.
 */
class FixtureBlock {
  positions = [];
  colors = [];
  indices = [];
  triTags = [];
  color = new T.Color();
  tag = 'detail';

  face(tint, ...points) {
    const first = this.positions.length / 3;
    this.color.set(tint);
    const { r, g, b } = this.color;
    for (const p of points) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(r, g, b);
    }
    for (let i = 2; i < points.length; i++) {
      this.indices.push(first, first + i - 1, first + i);
      this.triTags.push(this.tag);
    }
  }

  mesh(material) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

function addBoxWallsAndRoof(block, cx, cz, w, d, h) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const z0 = cz - d / 2, z1 = cz + d / 2;
  const wall = 0xe7e1d3;
  const roof = 0xc2cacd;
  const fascia = 0x7b8387;

  block.tag = 'outline';
  // Four full-height exterior walls (CCW outward)
  block.face(wall, [x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);
  block.face(wall, [x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]);
  block.face(wall, [x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]);
  block.face(wall, [x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);
  // Narrow 0.6 m corner jog + 0.24 m eave fascia (part of building outline)
  block.face(wall, [x1, 0, z1], [x1 + 0.6, 0, z1], [x1 + 0.6, h, z1], [x1, h, z1]);
  block.face(fascia, [x0, h, z1], [x1, h, z1], [x1, h + 0.24, z1], [x0, h + 0.24, z1]);
  // Window glass panes on front wall
  for (let i = 0; i < 4; i++) {
    const lx = x0 + 1.5 + i * 3.5;
    block.face(0x387287, [lx, 1.0, z1 + 0.04], [lx + 2.0, 1.0, z1 + 0.04], [lx + 2.0, 2.6, z1 + 0.04], [lx, 2.6, z1 + 0.04]);
  }

  // Corrugated pitched roof sheets (0.8 m wide, matching pest-management / animal-science) + ridge cap
  block.tag = 'roof';
  const sheets = Math.max(2, Math.round(w / 0.8));
  const sw = w / sheets;
  const eaveY = h + 0.24;
  const ridgeY = eaveY + 1.8;
  for (let i = 0; i < sheets; i++) {
    const sx0 = x0 + i * sw;
    const sx1 = sx0 + sw;
    // South slope (+Y normal)
    block.face(roof, [sx0, eaveY, z1], [sx1, eaveY, z1], [sx1, ridgeY, cz], [sx0, ridgeY, cz]);
    // North slope (+Y normal)
    block.face(roof, [sx1, eaveY, z0], [sx0, eaveY, z0], [sx0, ridgeY, cz], [sx1, ridgeY, cz]);
  }
  // Ridge cap (0.34 m wide, upward-facing)
  block.face(0xd6dcde, [x0, ridgeY + 0.06, cz + 0.17], [x1, ridgeY + 0.06, cz + 0.17], [x1, ridgeY + 0.06, cz - 0.17], [x0, ridgeY + 0.06, cz - 0.17]);

  // Raised 0.05 m standing-seam ribs on top of the roof (subpixel architectural detail)
  block.tag = 'detail';
  for (let i = 1; i < sheets; i++) {
    const rx = x0 + i * sw;
    block.face(0x919ca1, [rx, eaveY + 0.04, z1], [rx + 0.05, eaveY + 0.04, z1], [rx + 0.05, ridgeY + 0.04, cz], [rx, ridgeY + 0.04, cz]);
    block.face(0x828b8f, [rx + 0.05, eaveY, z1], [rx + 0.05, ridgeY, cz], [rx + 0.05, ridgeY + 0.04, cz], [rx + 0.05, eaveY + 0.04, z1]);
  }
}

function makeDetailedSpecialistMesh(cx, cz, material) {
  const block = new FixtureBlock();
  addBoxWallsAndRoof(block, cx, cz, 16, 10, 7.5);
  block.tag = 'detail';
  const kit = modelKit(block, (x, y, z) => [cx + x, y, cz + 5 + z]);
  adminGallery(kit, 8, 3.6);
  libraryPanel(kit);
  conventionEntry(kit);
  return { block, mesh: block.mesh(material) };
}

function makeResidentialMesh(cx, cz, material) {
  const block = new FixtureBlock();
  addBoxWallsAndRoof(block, cx, cz, 14, 9, 6.0);
  block.tag = 'detail';
  const kit = modelKit(block, (x, y, z) => [cx + x, y, cz + 4.5 + z]);
  kit.housingSeed = 'fixture-apt';
  housingFront(kit, 14, 2, true);
  return { block, mesh: block.mesh(material) };
}

function makeStructuralOnlyMesh(cx, cz, material) {
  const block = new FixtureBlock();
  block.tag = 'outline';
  for (let b = 0; b < 5; b++) {
    const ox = cx + b * 22;
    const w = 16, d = 10, h = 6;
    const x0 = ox - w / 2, x1 = ox + w / 2;
    const z0 = cz - d / 2, z1 = cz + d / 2;
    block.face(0xe7e1d3, [x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);
    block.face(0xe7e1d3, [x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]);
    block.face(0xe7e1d3, [x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]);
    block.face(0xe7e1d3, [x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);
    block.face(0xc2cacd, [x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]);
  }
  return { block, mesh: block.mesh(material) };
}

function triKey(idxArr, t) {
  return `${idxArr[t * 3]},${idxArr[t * 3 + 1]},${idxArr[t * 3 + 2]}`;
}

function activeTriCount(geo) {
  const full = geo.index.count;
  const count = Math.min(full, geo.drawRange.count);
  return count / 3;
}

function activeTriSet(geo) {
  const arr = geo.index.array;
  const end = Math.min(geo.index.count, geo.drawRange.start + geo.drawRange.count);
  const set = new Set();
  for (let i = geo.drawRange.start; i < end; i += 3) {
    set.add(`${arr[i]},${arr[i + 1]},${arr[i + 2]}`);
  }
  return set;
}

function makeSceneWithBuildings(...meshes) {
  const scene = new T.Scene();
  const group = new T.Group();
  group.name = 'Visca buildings';
  for (const m of meshes) group.add(m);
  scene.add(group);
  scene.updateMatrixWorld(true);
  return { scene, group };
}

test('zero heavy startup work, preserves vertices/materials/roofs/outlines, and cuts subpixel detailing on distant/wide moving views', () => {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const near = makeDetailedSpecialistMesh(0, 0, material);
  const far = makeDetailedSpecialistMesh(420, 0, material);
  const res = makeResidentialMesh(460, 0, material);

  const farPosCopy = new Float32Array(far.mesh.geometry.attributes.position.array);
  const farColCopy = new Float32Array(far.mesh.geometry.attributes.color.array);
  const farNormCopy = new Float32Array(far.mesh.geometry.attributes.normal.array);
  const origFarIndexAttr = far.mesh.geometry.index;
  const origFarPosAttr = far.mesh.geometry.attributes.position;
  const origFarColAttr = far.mesh.geometry.attributes.color;
  const origFarNormAttr = far.mesh.geometry.attributes.normal;

  const farRoofKeys = new Set();
  const farOutlineKeys = new Set();
  const farAllKeys = [];
  for (let t = 0; t < far.block.triTags.length; t++) {
    const k = triKey(far.mesh.geometry.index.array, t);
    farAllKeys.push(k);
    if (far.block.triTags[t] === 'roof') farRoofKeys.add(k);
    if (far.block.triTags[t] === 'outline') farOutlineKeys.add(k);
  }
  assert.ok(farRoofKeys.size > 0);
  assert.ok(farOutlineKeys.size > 0);

  const { scene } = makeSceneWithBuildings(near.mesh, far.mesh, res.mesh);
  const detail = createBuildingDetail(scene);

  // Zero eager startup mutation or boundingSphere computation
  assert.equal(near.mesh.geometry.index.version, 0);
  assert.equal(far.mesh.geometry.index.version, 0);
  assert.equal(near.mesh.geometry.boundingSphere, null);
  assert.equal(far.mesh.geometry.boundingSphere, null);

  // Stationary view keeps everything untouched
  detail.update({ x: 0, z: 0, mpp: 1.5, interacting: false });
  assert.equal(near.mesh.geometry.index.version, 0);
  assert.equal(far.mesh.geometry.index.version, 0);
  assert.equal(activeTriCount(far.mesh.geometry), farAllKeys.length);

  // Close moving view: foreground stays FULL & unprepared; distant block simplifies
  detail.update({ x: 0, z: 0, mpp: 0.30, interacting: true });
  assert.equal(near.mesh.geometry.index.version, 0, 'foreground block must not be partitioned');
  assert.equal(activeTriCount(near.mesh.geometry), near.block.triTags.length);

  assert.equal(far.mesh.geometry.index.version, 1, 'distant block partitioned once in-place');
  const farCoarseActive = activeTriSet(far.mesh.geometry);
  assert.ok(farCoarseActive.size < farAllKeys.length, 'distant specialist block should drop subpixel detail');
  for (const k of farRoofKeys) {
    assert.ok(farCoarseActive.has(k), `roof triangle ${k} must be preserved`);
  }
  for (const k of farOutlineKeys) {
    assert.ok(farCoarseActive.has(k), `outline triangle ${k} must be preserved`);
  }

  // Medium distance check (edgeDist ~ 200 m at close mpp): drops fine detail while keeping roofs & outlines
  detail.update({ x: 200, z: 0, mpp: 0.30, interacting: true });
  const farMediumActive = activeTriSet(far.mesh.geometry);
  assert.ok(farMediumActive.size < farAllKeys.length);
  assert.ok(farMediumActive.size >= farCoarseActive.size);
  for (const k of farRoofKeys) assert.ok(farMediumActive.has(k));
  for (const k of farOutlineKeys) assert.ok(farMediumActive.has(k));

  // Wide moving view (mpp >= 1.15): all blocks simplify to coarse while preserving roofs & outlines
  detail.update({ x: 0, z: 0, mpp: 1.25, interacting: true });
  const nearWideTris = activeTriCount(near.mesh.geometry);
  const farWideTris = activeTriCount(far.mesh.geometry);
  const resWideTris = activeTriCount(res.mesh.geometry);
  assert.ok(nearWideTris < near.block.triTags.length);
  assert.ok(farWideTris < far.block.triTags.length);
  assert.ok(resWideTris < res.block.triTags.length);

  const specDropPct = ((1 - farWideTris / far.block.triTags.length) * 100).toFixed(1);
  const resDropPct = ((1 - resWideTris / res.block.triTags.length) * 100).toFixed(1);
  assert.ok(Number(specDropPct) > 50, `expected >50% reduction on detailed specialist fixture, got ${specDropPct}%`);
  assert.ok(Number(resDropPct) > 35, `expected >35% reduction on residential fixture, got ${resDropPct}%`);

  // Returning to stationary restores 100% of original triangles with exact winding & zero extra uploads
  detail.update({ x: 0, z: 0, mpp: 1.25, interacting: false });
  assert.equal(activeTriCount(near.mesh.geometry), near.block.triTags.length);
  assert.equal(activeTriCount(far.mesh.geometry), farAllKeys.length);
  assert.equal(activeTriCount(res.mesh.geometry), res.block.triTags.length);

  const restoredFarSet = activeTriSet(far.mesh.geometry);
  assert.equal(restoredFarSet.size, new Set(farAllKeys).size);
  for (const k of farAllKeys) assert.ok(restoredFarSet.has(k));

  // Original BufferAttributes, vertex data, and material preserved identically
  assert.equal(far.mesh.geometry.index, origFarIndexAttr);
  assert.equal(far.mesh.geometry.attributes.position, origFarPosAttr);
  assert.equal(far.mesh.geometry.attributes.color, origFarColAttr);
  assert.equal(far.mesh.geometry.attributes.normal, origFarNormAttr);
  assert.equal(far.mesh.material, material);
  assert.deepEqual(far.mesh.geometry.attributes.position.array, farPosCopy);
  assert.deepEqual(far.mesh.geometry.attributes.color.array, farColCopy);
  assert.deepEqual(far.mesh.geometry.attributes.normal.array, farNormCopy);
  assert.equal(far.mesh.geometry.index.version, 1, 'index buffer must only upload once');

  detail.dispose();
  material.dispose();
  near.mesh.geometry.dispose();
  far.mesh.geometry.dispose();
  res.mesh.geometry.dispose();
});

test('hysteresis prevents churn and popping across distance and mpp boundaries', () => {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const { mesh } = makeDetailedSpecialistMesh(220, 0, material);
  const { scene } = makeSceneWithBuildings(mesh);
  const detail = createBuildingDetail(scene);

  let setDrawRangeCalls = 0;
  const origSetDrawRange = mesh.geometry.setDrawRange.bind(mesh.geometry);
  mesh.geometry.setDrawRange = (start, count) => {
    setDrawRangeCalls++;
    return origSetDrawRange(start, count);
  };

  // Compute radius to place camera right around MED_DIST_ENTER (160 m)
  mesh.geometry.computeBoundingSphere();
  const r = mesh.geometry.boundingSphere.radius;
  const cx = mesh.geometry.boundingSphere.center.x;

  // Enter MEDIUM at edgeDist = 165 m
  detail.update({ x: cx - (r + 165), z: 0, mpp: 0.30, interacting: true });
  assert.equal(setDrawRangeCalls, 1);
  const mediumCount = mesh.geometry.drawRange.count;

  // Jitter back and forth between edgeDist 145 m and 170 m (inside deadband [128..160]) -> zero churn
  for (let i = 0; i < 6; i++) {
    const d = i % 2 === 0 ? 145 : 170;
    detail.update({ x: cx - (r + d), z: 0, mpp: 0.30, interacting: true });
  }
  assert.equal(setDrawRangeCalls, 1, 'must not flap inside distance hysteresis deadband');
  assert.equal(mesh.geometry.drawRange.count, mediumCount);

  // Move clearly inside foreground (edgeDist = 110 < 128) -> smoothly returns to FULL
  detail.update({ x: cx - (r + 110), z: 0, mpp: 0.30, interacting: true });
  assert.equal(setDrawRangeCalls, 2);
  assert.equal(mesh.geometry.drawRange.count, Infinity);

  // Wide mpp hysteresis: enter COARSE at mpp = 1.20, jitter between 1.05 and 1.22 -> zero churn
  detail.update({ x: cx, z: 0, mpp: 1.20, interacting: true });
  assert.equal(setDrawRangeCalls, 3);
  const coarseCount = mesh.geometry.drawRange.count;
  for (let i = 0; i < 6; i++) {
    detail.update({ x: cx, z: 0, mpp: i % 2 === 0 ? 1.05 : 1.22, interacting: true });
  }
  assert.equal(setDrawRangeCalls, 3, 'must not flap inside mpp hysteresis deadband');
  assert.equal(mesh.geometry.drawRange.count, coarseCount);

  detail.dispose();
  assert.equal(mesh.geometry.drawRange.count, Infinity);
  material.dispose();
  mesh.geometry.dispose();
});

test('skips unjustified structural-only blocks, shared geometries/indices, multi-group, and transparent meshes', () => {
  const opaqueMat = new T.MeshLambertMaterial({ vertexColors: true });
  const transMat = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5 });

  // 1. Structural-only block (0% savings -> must not rewrite index buffer)
  const structural = makeStructuralOnlyMesh(500, 0, opaqueMat);

  // 2. Shared BufferGeometry across two meshes
  const sharedGeoSrc = makeDetailedSpecialistMesh(500, 0, opaqueMat);
  const sharedGeoClone = new T.Mesh(sharedGeoSrc.mesh.geometry, opaqueMat);

  // 3. Shared index BufferAttribute across two separate BufferGeometries
  const sharedIdxA = makeDetailedSpecialistMesh(500, 0, opaqueMat);
  const sharedIdxGeoB = new T.BufferGeometry();
  sharedIdxGeoB.setAttribute('position', sharedIdxA.mesh.geometry.attributes.position.clone());
  sharedIdxGeoB.setAttribute('color', sharedIdxA.mesh.geometry.attributes.color.clone());
  sharedIdxGeoB.setIndex(sharedIdxA.mesh.geometry.index);
  const sharedIdxB = new T.Mesh(sharedIdxGeoB, opaqueMat);

  // 4. Multi-group geometry
  const multiGroup = makeDetailedSpecialistMesh(500, 0, opaqueMat);
  multiGroup.mesh.geometry.addGroup(0, multiGroup.mesh.geometry.index.count, 0);

  // 5. Transparent material
  const transparent = makeDetailedSpecialistMesh(500, 0, transMat);

  const { scene } = makeSceneWithBuildings(
    structural.mesh,
    sharedGeoSrc.mesh,
    sharedGeoClone,
    sharedIdxA.mesh,
    sharedIdxB,
    multiGroup.mesh,
    transparent.mesh,
  );
  const detail = createBuildingDetail(scene);
  detail.update({ x: 0, z: 0, mpp: 1.5, interacting: true });

  for (const m of [structural.mesh, sharedGeoSrc.mesh, sharedGeoClone, sharedIdxA.mesh, sharedIdxB, multiGroup.mesh, transparent.mesh]) {
    assert.equal(m.geometry.index.version, 0, 'ineligible mesh index must never be mutated');
    assert.equal(m.geometry.drawRange.count, Infinity, 'ineligible mesh drawRange must stay full');
  }

  detail.dispose();
  opaqueMat.dispose();
  transMat.dispose();
  for (const g of new Set([
    structural.mesh.geometry,
    sharedGeoSrc.mesh.geometry,
    sharedIdxA.mesh.geometry,
    sharedIdxGeoB,
    multiGroup.mesh.geometry,
    transparent.mesh.geometry,
  ])) {
    g.dispose();
  }
});

test('handles missing group, invalid inputs, and idempotent dispose without disposing shared scene resources', () => {
  const emptyDetail = createBuildingDetail(new T.Scene());
  assert.doesNotThrow(() => emptyDetail.update({ x: 0, z: 0, mpp: 1, interacting: true }));
  assert.doesNotThrow(() => emptyDetail.dispose());

  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const { mesh } = makeDetailedSpecialistMesh(500, 0, material);
  const { scene } = makeSceneWithBuildings(mesh);
  const detail = createBuildingDetail(scene);

  let geoDisposed = 0;
  let matDisposed = 0;
  const origGeoDispose = mesh.geometry.dispose.bind(mesh.geometry);
  const origMatDispose = material.dispose.bind(material);
  mesh.geometry.dispose = () => { geoDisposed++; origGeoDispose(); };
  material.dispose = () => { matDisposed++; origMatDispose(); };

  // Simplify on valid distant interaction
  detail.update({ x: 0, z: 0, mpp: 1.2, interacting: true });
  assert.ok(mesh.geometry.drawRange.count < mesh.geometry.index.count);

  // Invalid inputs fail safe to FULL geometry
  detail.update({ x: NaN, z: 0, mpp: 1.2, interacting: true });
  assert.equal(mesh.geometry.drawRange.count, Infinity);

  detail.update({ x: 0, z: 0, mpp: 1.2, interacting: true });
  assert.ok(mesh.geometry.drawRange.count < mesh.geometry.index.count);

  // dispose() restores full drawRange, never disposes geometry/material, and is idempotent
  detail.dispose();
  assert.equal(mesh.geometry.drawRange.count, Infinity);
  assert.equal(geoDisposed, 0);
  assert.equal(matDisposed, 0);

  detail.dispose();
  detail.update({ x: 0, z: 0, mpp: 2.0, interacting: true });
  assert.equal(mesh.geometry.drawRange.count, Infinity);

  // Clean up test resources
  mesh.geometry.dispose();
  material.dispose();
  assert.equal(geoDisposed, 1);
  assert.equal(matDisposed, 1);
});

test('supports Uint32BufferAttribute indices and preserves covered-walk roofs', () => {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  const block = new FixtureBlock();
  coveredWalk(modelKit(block, (x, y, z) => [450 + x, y, z]), 24, 2.4);
  const mesh = block.mesh(material);
  // Upgrade index buffer to Uint32BufferAttribute (matching dense >65535-vertex campus blocks)
  const u32 = new T.Uint32BufferAttribute(Uint32Array.from(mesh.geometry.index.array), 1);
  mesh.geometry.setIndex(u32);

  const countRoofSheets = (endCount) => {
    const pos = mesh.geometry.attributes.position.array;
    const idx = mesh.geometry.index.array;
    let n = 0;
    for (let i = 0; i < endCount; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      const e3x = pos[c] - pos[b], e3y = pos[c + 1] - pos[b + 1], e3z = pos[c + 2] - pos[b + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const area2 = Math.hypot(nx, ny, nz);
      const maxEdge = Math.max(Math.hypot(e1x, e1y, e1z), Math.hypot(e2x, e2y, e2z), Math.hypot(e3x, e3y, e3z));
      const minAlt = maxEdge > 0 ? area2 / maxEdge : 0;
      // Actual sloped roof sheet panels (3 m x 1.5 m), excluding 5.5-6.5 cm trim/cap strips
      if (area2 > 0.4 && minAlt >= 0.20 && ny / area2 > 0.7) n++;
    }
    return n;
  };
  const origRoofCount = countRoofSheets(mesh.geometry.index.count);
  assert.equal(origRoofCount, 32, '24 m covered walk should have 32 upward roof sheet triangles');

  const { scene } = makeSceneWithBuildings(mesh);
  const detail = createBuildingDetail(scene);
  detail.update({ x: 0, z: 0, mpp: 1.3, interacting: true });

  assert.equal(mesh.geometry.index, u32);
  assert.ok(mesh.geometry.index.array instanceof Uint32Array);
  assert.ok(activeTriCount(mesh.geometry) < block.triTags.length);

  // Every upward roof sheet triangle stays active
  const end = Math.min(mesh.geometry.index.count, mesh.geometry.drawRange.count);
  assert.equal(countRoofSheets(end), origRoofCount);

  detail.dispose();
  mesh.geometry.dispose();
  material.dispose();
});
