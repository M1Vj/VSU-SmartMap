import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { fields } from './survey.js';
import { contains, inPond } from './sites.js';
import { canStand } from './motion.js';
import { viscaRice, libraryGarden } from './plantings.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { buildWorld, ground }] = await Promise.all([
  import(vendor),
  import('./world.js'),
]);
hooks.deregister();

const riceEntry = fields.find(([, , rice]) => rice);
const [riceId, riceRing] = riceEntry;

function polygonArea(ring) {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i];
    const [x1, z1] = ring[(i + 1) % ring.length];
    twice += x0 * z1 - x1 * z0;
  }
  return Math.abs(twice) / 2;
}

function collectFaces(ring, sampleGround, blocked) {
  const faces = [];
  const kit = {
    face(color, ...ps) {
      assert.equal(ps.length, 3, 'viscaRice must emit strictly 3-vertex triangles');
      assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff, 'invalid hex color ' + color);
      faces.push({ color, ps: ps.map((p) => [p[0], p[1], p[2]]) });
    },
  };
  const returned = blocked === undefined
    ? viscaRice(kit, ring, sampleGround)
    : viscaRice(kit, ring, sampleGround, blocked);
  assert.equal(returned, faces.length, 'return value must match emitted triangle count');
  return faces;
}

function analyzeFaces(faces, ring, sampleGround) {
  let minCross = Infinity;
  let minLift = Infinity;
  let maxLift = -Infinity;
  let downFacing = 0;
  let totalArea = 0;
  let flatGroundFaces = 0;
  const colors = new Set();

  for (const f of faces) {
    colors.add(f.color);
    const [a, b, c] = f.ps;
    let faceMaxLift = -Infinity;
    for (const [x, y, z] of f.ps) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'non-finite vertex');
      assert.ok(contains(ring, x, z), `vertex (${x.toFixed(3)}, ${z.toFixed(3)}) outside mapped ring`);
      const g = sampleGround(x, z);
      const lift = y - g;
      assert.ok(lift > 0.015 && lift < 1.35, `vertex lift ${lift.toFixed(4)} out of bounds`);
      minLift = Math.min(minLift, lift);
      maxLift = Math.max(maxLift, lift);
      faceMaxLift = Math.max(faceMaxLift, lift);
    }
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const crossLen = Math.hypot(nx, ny, nz);
    minCross = Math.min(minCross, crossLen);
    if (ny <= 0) downFacing++;
    totalArea += crossLen / 2;
    if (faceMaxLift < 0.1) flatGroundFaces++;
  }

  return {
    count: faces.length,
    minCross,
    minLift,
    maxLift,
    downFacing,
    totalArea,
    flatGroundFaces,
    colors,
  };
}

function rgbLum(hex) {
  const r = ((hex >>> 16) & 255) / 255;
  const g = ((hex >>> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const samePt = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];

test('tagged rice parcel 1096461274 meets bounds, 8000-tri budget, up normals, anti-flicker lift and world integration', (t) => {
  assert.equal(riceId, 1096461274);
  const area = polygonArea(riceRing);
  const faces = collectFaces(riceRing, ground);
  const stats = analyzeFaces(faces, riceRing, ground);

  // Dense parcel triangle budget (up to 8,000 triangles for this single 576 m^2 surveyed plot)
  assert.ok(stats.count >= 5000 && stats.count <= 8000, 'triangle count ' + stats.count);
  assert.ok(stats.minCross > 1e-3, 'degenerate or sliver triangle found: ' + stats.minCross);
  assert.equal(stats.downFacing, 0, 'all rice faces must have strictly upward-facing normals (ny > 0)');
  assert.equal(stats.flatGroundFaces, 0, 'should not emit flat bare-mud slabs or invented ground structures');

  // Clean vertical separation above world.js +0.004 base swatch (avoid z-fighting/flicker)
  assert.ok(stats.minLift >= 0.018, 'min lift above ground ' + stats.minLift);
  assert.ok(stats.maxLift >= 0.85 && stats.maxLift <= 1.15, 'canopy height ' + stats.maxLift);

  // Rich layered foliage surface area without runaway overdraw
  assert.ok(stats.totalArea > 160 && stats.totalArea < area * 0.55, 'surface area ' + stats.totalArea);

  // Verify libraryGarden remains untouched and full world.js scene build integrates the dense rice plot
  let libCount = 0;
  const libKit = { face() { libCount++; }, beam() {} };
  assert.equal(libraryGarden(libKit, 11.1), libCount);
  assert.ok(libCount > 0);

  const scene = new T.Scene();
  buildWorld(scene);
  const plots = scene.getObjectByName('Visca research plots and ponds');
  assert.ok(plots, 'plots mesh missing');
  const pos = plots.geometry.attributes.position;
  const col = plots.geometry.attributes.color;
  const idx = plots.geometry.index;
  assert.ok(pos.array.every(Number.isFinite));
  assert.ok(col.array.every(Number.isFinite));
  assert.equal(idx.count % 3, 0);
  assert.ok(idx.array.every((i) => i < pos.count));

  let embeddedRiceTris = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const ia = idx.getX(i), ib = idx.getX(i + 1), ic = idx.getX(i + 2);
    const cx = (pos.getX(ia) + pos.getX(ib) + pos.getX(ic)) / 3;
    const cz = (pos.getZ(ia) + pos.getZ(ib) + pos.getZ(ic)) / 3;
    if (cx >= -109 && cx <= -67 && cz >= -368 && cz <= -328 && contains(riceRing, cx, cz)) {
      const cy = (pos.getY(ia) + pos.getY(ib) + pos.getY(ic)) / 3;
      if (cy - ground(cx, cz) > 0.012) embeddedRiceTris++;
    }
  }
  assert.equal(embeddedRiceTris, stats.count, 'embedded buildWorld rice triangle count mismatch');

  t.diagnostic(
    `parcel 1096461274: ${stats.count} tris, area=${stats.totalArea.toFixed(1)}m²/${area.toFixed(0)}m², ` +
      `lift=${stats.minLift.toFixed(3)}..${stats.maxLift.toFixed(3)}m, minCross=${stats.minCross.toFixed(5)}`,
  );
});

test('dense rows of tillers use narrow arching blades, slim clump shoots, subtle golden seed heads and varied heights', (t) => {
  const faces = collectFaces(riceRing, ground);
  const liftOf = ([x, y, z]) => y - ground(x, z);

  let archBlades = 0;
  let clumpBlades = 0;
  let panicles = 0;
  let droopingArch = 0;
  let maxWidth = 0;
  let sumWidth = 0;
  let maxReach = 0;
  let sumReach = 0;
  let minElongation = Infinity;
  let minStemH = Infinity;
  let maxStemH = -Infinity;
  let goldenTips = 0;
  let greenTips = 0;
  let baseLumSum = 0;
  let tipLumSum = 0;
  const baseColors = new Set();
  const tipColors = new Set();
  const roots = [];

  for (let i = 0; i < faces.length; ) {
    const f = faces[i];
    const next = faces[i + 1];
    const shared = next ? f.ps.filter((p) => next.ps.some((q) => samePt(p, q))) : [];
    if (shared.length === 2) {
      const root = f.ps.find((p) => !shared.some((q) => samePt(p, q)));
      const tip = next.ps.find((p) => !shared.some((q) => samePt(p, q)));
      assert.ok(root && tip, 'arching pair must have distinct root and drooping tip');

      const width = Math.hypot(shared[0][0] - shared[1][0], shared[0][2] - shared[1][2]);
      const reach = Math.hypot(tip[0] - root[0], tip[2] - root[2]);
      const crestLift = Math.max(liftOf(shared[0]), liftOf(shared[1]));
      const tipLift = liftOf(tip);

      maxWidth = Math.max(maxWidth, width);
      sumWidth += width;
      maxReach = Math.max(maxReach, reach);
      sumReach += reach;
      minElongation = Math.min(minElongation, reach / Math.max(1e-4, width));
      minStemH = Math.min(minStemH, crestLift);
      maxStemH = Math.max(maxStemH, crestLift);
      if (tipLift < crestLift - 0.12) droopingArch++;

      baseColors.add(f.color);
      tipColors.add(next.color);
      baseLumSum += rgbLum(f.color);
      tipLumSum += rgbLum(next.color);

      const tr = (next.color >>> 16) & 255;
      const tg = (next.color >>> 8) & 255;
      if (tr >= 185 && tg >= 185) goldenTips++;
      if (tg > tr * 1.15) greenTips++;
      if (width <= 0.062 && tr >= 190 && tg >= 185) panicles++;

      archBlades++;
      roots.push(root);
      i += 2;
    } else {
      const sorted = [...f.ps].sort((p, q) => liftOf(p) - liftOf(q));
      const b0 = sorted[0], b1 = sorted[1], tip = sorted[2];
      const width = Math.hypot(b0[0] - b1[0], b0[2] - b1[2]);
      const mx = (b0[0] + b1[0]) / 2, mz = (b0[2] + b1[2]) / 2;
      const reach = Math.hypot(tip[0] - mx, tip[2] - mz);
      const len3 = Math.hypot(tip[0] - mx, tip[1] - (b0[1] + b1[1]) / 2, tip[2] - mz);
      const h = liftOf(tip);

      maxWidth = Math.max(maxWidth, width);
      sumWidth += width;
      maxReach = Math.max(maxReach, reach);
      sumReach += reach;
      minElongation = Math.min(minElongation, len3 / Math.max(1e-4, width));
      minStemH = Math.min(minStemH, h);
      maxStemH = Math.max(maxStemH, h);

      const r = (f.color >>> 16) & 255;
      const g = (f.color >>> 8) & 255;
      if (g > r * 1.15) greenTips++;

      clumpBlades++;
      roots.push([mx, (b0[1] + b1[1]) / 2, mz]);
      i += 1;
    }
  }

  const totalStems = archBlades + clumpBlades;
  const avgWidth = sumWidth / totalStems;
  const avgReach = sumReach / totalStems;

  // Reject giant wide spears: enforce narrow blades and proportional horizontal reach
  assert.ok(maxWidth <= 0.105, 'blade too wide (spear regression): maxWidth=' + maxWidth.toFixed(4));
  assert.ok(avgWidth <= 0.09, 'average blade width too wide: ' + avgWidth.toFixed(4));
  assert.ok(maxReach <= 0.7, 'blade too long (spear regression): maxReach=' + maxReach.toFixed(4));
  assert.ok(avgReach >= 0.35 && avgReach <= 0.56, 'unexpected average reach: ' + avgReach.toFixed(4));
  assert.ok(minElongation >= 3.0, 'blades should remain slender and elongated: ' + minElongation.toFixed(2));
  assert.ok(archBlades >= 2000, 'expected >= 2000 arching 2-tri blades/panicles, got ' + archBlades);
  assert.equal(droopingArch, archBlades, 'every 2-tri arching blade/panicle must droop below its crest');
  assert.ok(panicles >= 450, 'expected >= 450 subtle nodding golden seed heads, got ' + panicles);
  assert.ok(maxStemH - minStemH >= 0.5, 'expected varied canopy green/panicle heights: ' + (maxStemH - minStemH).toFixed(3));

  // Cluster roots into multi-stem tillers and verify high density + tight row spacing
  const tillers = [];
  for (const r of roots) {
    let hit = null;
    for (let k = tillers.length - 1; k >= Math.max(0, tillers.length - 24); k--) {
      if (Math.hypot(tillers[k].x - r[0], tillers[k].z - r[2]) < 0.16) {
        hit = tillers[k];
        break;
      }
    }
    if (hit) hit.stems++;
    else tillers.push({ x: r[0], z: r[2], stems: 1 });
  }
  assert.ok(tillers.length >= 1000, 'expected >= 1000 dense tillers across 576m², got ' + tillers.length);
  const multiStem = tillers.filter((c) => c.stems >= 3).length;
  assert.ok(multiStem / tillers.length >= 0.95, 'tillers must group multiple stems into clumps');

  let nnSum = 0;
  let interlocked = 0;
  for (let i = 0; i < tillers.length; i++) {
    let nn = Infinity;
    for (let j = 0; j < tillers.length; j++) {
      if (i !== j) {
        const d = Math.hypot(tillers[i].x - tillers[j].x, tillers[i].z - tillers[j].z);
        if (d < nn) nn = d;
      }
    }
    nnSum += nn;
    if (nn < avgReach * 2) interlocked++;
  }
  const avgNN = nnSum / tillers.length;
  assert.ok(avgNN <= 0.68, `tillers too sparse (old 1.86m regression): avgNN=${avgNN.toFixed(3)}m`);
  assert.ok(interlocked / tillers.length >= 0.95, 'nearly all tillers should interlock cleanly along rows');

  // Verify parallel planted rows aligned to longest edge (edge 2)
  const [ex0, ez0] = riceRing[2];
  const [ex1, ez1] = riceRing[3];
  const el = Math.hypot(ex1 - ex0, ez1 - ez0);
  const ax = (ex1 - ex0) / el, az = (ez1 - ez0) / el;
  const interiorVs = tillers
    .map((c) => (c.z - ez0) * ax - (c.x - ex0) * az)
    .sort((a, b) => a - b);
  const rowBands = [];
  for (const v of interiorVs) {
    const last = rowBands[rowBands.length - 1];
    if (last && v - last.mean < 0.34) {
      last.sum += v;
      last.n++;
      last.mean = last.sum / last.n;
    } else {
      rowBands.push({ sum: v, n: 1, mean: v });
    }
  }
  const populatedRows = rowBands.filter((b) => b.n >= 10);
  assert.ok(populatedRows.length >= 14, 'expected >= 14 crisp planted paddy rows, got ' + populatedRows.length);

  // Rich natural green-to-gold palette with brighter sunlit tips than damp basal stems
  assert.ok(baseColors.size >= 4, 'basal green variety ' + baseColors.size);
  assert.ok(tipColors.size >= 6, 'variable ripening tip hues ' + tipColors.size);
  assert.ok(tipLumSum / archBlades > (baseLumSum / archBlades) * 1.4, 'sunlit tips should be brighter than damp bases');
  assert.ok(goldenTips >= 450 && greenTips >= 2000, `ripening mix golden=${goldenTips}, green=${greenTips}`);

  t.diagnostic(
    `tillers=${tillers.length}, rows=${populatedRows.length}, stems=${totalStems} (${archBlades} arch, ${panicles} panicles, ${clumpBlades} clump), ` +
      `avgNN=${avgNN.toFixed(2)}m, width=${avgWidth.toFixed(3)}m(max ${maxWidth.toFixed(3)}m), reach=${avgReach.toFixed(2)}m(max ${maxReach.toFixed(2)}m)`,
  );
});

test('planted rows follow all mapped contour edges and terrain grade without leakage', () => {
  const faces = collectFaces(riceRing, ground);
  const stats = analyzeFaces(faces, riceRing, ground);
  const edgeHits = new Array(riceRing.length).fill(0);

  const nearestEdgeIndex = (x, z) => {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < riceRing.length; i++) {
      const [ax, az] = riceRing[i];
      const [bx, bz] = riceRing[(i + 1) % riceRing.length];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    return [bestI, bestD];
  };

  for (const f of faces) {
    const cx = (f.ps[0][0] + f.ps[1][0] + f.ps[2][0]) / 3;
    const cz = (f.ps[0][2] + f.ps[1][2] + f.ps[2][2]) / 3;
    const [ei, ed] = nearestEdgeIndex(cx, cz);
    if (ed < 0.75) edgeHits[ei]++;
  }
  for (let i = 0; i < riceRing.length; i++) {
    assert.ok(edgeHits[i] >= 12, `mapped contour edge ${i} under-planted: ${edgeHits[i]} faces`);
  }

  // Steep synthetic terrain slope: every vertex must track local grade with upward normals
  const steep = (x, z) => 8 + 0.18 * (x + 85) - 0.14 * (z + 347);
  const steepFaces = collectFaces(riceRing, steep);
  const steepStats = analyzeFaces(steepFaces, riceRing, steep);
  assert.ok(steepStats.count >= 5000 && steepStats.count <= 8000);
  assert.equal(steepStats.downFacing, 0);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const f of steepFaces) {
    for (const [, y] of f.ps) {
      yMin = Math.min(yMin, y);
      yMax = Math.max(yMax, y);
    }
  }
  assert.ok(yMax - yMin > 7.5, 'steep grade elevation range not followed: ' + (yMax - yMin));

  // Partial non-finite ground callback degrades safely without emitting NaN vertices
  const partialGround = (x, z) => (x < -90 ? NaN : ground(x, z));
  const partialFaces = collectFaces(riceRing, partialGround);
  assert.ok(partialFaces.length > 1000 && partialFaces.length < stats.count);
  for (const f of partialFaces) {
    for (const p of f.ps) assert.ok(p.every(Number.isFinite));
  }
});

test('respects blocked callbacks, road corridors and real campus walk/pond exclusions', () => {
  // Full exclusion returns zero faces
  assert.equal(collectFaces(riceRing, ground, () => true).length, 0);

  // Road corridor cutting cleanly across the middle of parcel 1096461274 (x in [-89, -84])
  const roadBlocked = (x, _z, r = 0) => x >= -89 - r && x <= -84 + r;
  const faces = collectFaces(riceRing, ground, roadBlocked);
  assert.ok(faces.length >= 4000 && faces.length <= 8000, 'unblocked halves should stay densely planted: ' + faces.length);

  let westSide = 0;
  let eastSide = 0;
  for (const f of faces) {
    const [a, b, c] = f.ps;
    for (const [x, , z] of f.ps) {
      assert.ok(!roadBlocked(x, z, 0), `vertex intruded into blocked road at x=${x}`);
    }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const mx = (p[0] + q[0]) / 2;
      const mz = (p[2] + q[2]) / 2;
      assert.ok(!roadBlocked(mx, mz, 0), `triangle edge crossed blocked road at x=${mx}`);
    }
    const cx = (a[0] + b[0] + c[0]) / 3;
    if (cx < -89) westSide++;
    if (cx > -84) eastSide++;
  }
  assert.ok(westSide > 1500 && eastSide > 1500, `expected both sides of road planted: west=${westSide}, east=${eastSide}`);

  // Real world-style blocked callback (pond + canStand)
  const worldBlocked = (x, z) => !contains(riceRing, x, z) || inPond(x, z) || !canStand(x, z);
  const worldFaces = collectFaces(riceRing, ground, worldBlocked);
  assert.ok(worldFaces.length >= 5000 && worldFaces.length <= 8000);
});

test('all 25 real mapped survey fields, concave shapes, proportionate scaling and malformed inputs stay valid', (t) => {
  let maxTrisSeen = 0;
  for (const [id, ring] of fields) {
    const faces = collectFaces(ring, ground);
    const stats = analyzeFaces(faces, ring, ground);
    assert.ok(stats.count > 0 && stats.count <= 8000, `field ${id} count=${stats.count}`);
    assert.ok(stats.minCross > 1e-4, `field ${id} degenerate tri`);
    assert.equal(stats.downFacing, 0, `field ${id} inverted normal`);
    maxTrisSeen = Math.max(maxTrisSeen, stats.count);
  }

  // Reversed winding of riceRing stays strictly valid and inside
  const revFaces = collectFaces([...riceRing].reverse(), ground);
  const revStats = analyzeFaces(revFaces, riceRing, ground);
  assert.ok(revStats.count >= 5000 && revStats.count <= 8000);
  assert.equal(revStats.downFacing, 0);

  // Concave L-shaped parcel: proportionate density, zero vertices leak into cutout (x > 6 && z > 6)
  const concave = [[0, 0], [14, 0], [14, 6], [6, 6], [6, 14], [0, 14]];
  const concaveFaces = collectFaces(concave, () => 2);
  const concaveStats = analyzeFaces(concaveFaces, concave, () => 2);
  assert.ok(concaveStats.count >= 1000 && concaveStats.count <= 2200, 'concave proportionate count ' + concaveStats.count);
  assert.equal(concaveStats.downFacing, 0);
  for (const f of concaveFaces) {
    for (const [x, , z] of f.ps) assert.ok(!(x > 6 && z > 6));
  }

  // Small 6x6 m parcel (36 m^2) scales budget proportionately (~13.8 tris/m^2) to avoid overcrowding
  const tiny = [[0, 0], [6, 0], [6, 6], [0, 6]];
  const tinyFaces = collectFaces(tiny, () => 0);
  assert.ok(tinyFaces.length >= 300 && tinyFaces.length <= 550, 'tiny parcel proportionate cap ' + tinyFaces.length);
  const tinyStats = analyzeFaces(tinyFaces, tiny, () => 0);
  assert.equal(tinyStats.downFacing, 0);

  // Malformed / degenerate rings return 0 safely
  const noop = { face() { assert.fail('should not emit on invalid input'); } };
  assert.equal(viscaRice(noop, [], () => 0), 0);
  assert.equal(viscaRice(noop, [[0, 0], [5, 0]], () => 0), 0);
  assert.equal(viscaRice(noop, [[0, 0], [5, 0], [10, 0]], () => 0), 0);
  assert.equal(viscaRice(noop, [[0, 0], [NaN, 1], [3, 4]], () => 0), 0);
  assert.equal(viscaRice(null, riceRing, () => 0), 0);

  t.diagnostic(`verified all ${fields.length} mapped survey fields (max tris=${maxTrisSeen}), concave L-parcel, and tiny parcel`);
});

test('deterministic regeneration produces bit-for-bit identical geometry across runs', () => {
  const sampleFields = [riceRing, fields[0][1], fields[17][1], fields[20][1]];
  for (const ring of sampleFields) {
    const a = collectFaces(ring, ground);
    const b = collectFaces(ring, ground);
    assert.deepEqual(a, b, 'repeated viscaRice calls must be bit-for-bit deterministic');
  }
  const mask = (x) => x > -87 && x < -84;
  assert.deepEqual(collectFaces(riceRing, ground, mask), collectFaces(riceRing, ground, mask));
});
