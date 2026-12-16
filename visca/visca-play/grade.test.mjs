import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  ELEVATION_GRID, VSU_BUILDINGS, VSU_COASTLINE, VSU_LANDMARKS, VSU_ROADS, VSU_ZONES,
  getCoastlineX, getElevation,
} from '../campus-3d-command/vsu_campus_data.js';
import { relief } from './relief.js';
import { campusRoutes } from './paths.js';
import { fields, ponds, woods, trees } from './survey.js';
import { porch, training, service, lobby } from './walk-sites.js';
import { viscaViews, checkViscaCrests } from './ridge-check.mjs';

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

const surveySnapshot = JSON.stringify([
  ELEVATION_GRID, VSU_COASTLINE, VSU_BUILDINGS, VSU_LANDMARKS, VSU_ROADS, VSU_ZONES,
]);

const scene = new T.Scene();
buildWorld(scene);
const landMesh = scene.getObjectByName('Visca hillside and beach');
const roadMesh = scene.getObjectByName('Visca roads, walks and athletic ovals');

function smoothstep(x, min, max) {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Reference local campus elevation helper matching the anchored western core.
function localCampusHeight(x, z) {
  const shore = x - getCoastlineX(z);
  if (shore <= 10) return Math.max(-5, shore * 0.11);
  const h = getElevation(x, z);
  if (shore < 48) {
    const beach = Math.max(h, 1.1 * (1 - smoothstep(shore, 25, 48)));
    return lerp(1.1, beach, smoothstep(shore, 10, 25));
  }
  return h;
}

const localAprons = [
  [porch, -20, 9, -18, 6], [training, -14, 12, -10, 5],
  [service, -7, 7, -6, 2], [lobby, -21, 21, -21, 3],
].map(([site, l, r, back, front]) => ({ site, l, r, back, front, y: localCampusHeight(site.x, site.z) }));

function localSample(x, z) {
  const y = localCampusHeight(x, z);
  for (const { site, l, r, back, front, y: level } of localAprons) {
    if (Math.abs(x - site.x) > 44 || Math.abs(z - site.z) > 44) continue;
    const [s, t] = site.local(x, z);
    const distance = Math.hypot(Math.max(l - s, 0, s - r), Math.max(back - t, 0, t - front));
    const blend = site === lobby ? 10 : 13;
    if (distance < blend) return lerp(level, y, smoothstep(distance, 0, blend));
  }
  return y;
}

// Exact 8 m triangle interpolation matching baseline world.js inside [-896..960] x [-750..750].
function localGridGround(x, z) {
  const x0 = Math.floor(x / 8) * 8, z0 = Math.floor(z / 8) * 8;
  const u = (x - x0) / 8, v = (z - z0) / 8;
  const a = Math.fround(localSample(x0, z0));
  const b = Math.fround(localSample(x0 + 8, z0));
  const c = Math.fround(localSample(x0, z0 + 8));
  const d = Math.fround(localSample(x0 + 8, z0 + 8));
  return u + v <= 1
    ? a * (1 - u - v) + b * u + c * v
    : d * (u + v - 1) + b * (1 - v) + c * (1 - u);
}

// Shared grade auditor used for both positive verification and fault injection.
function auditGrade(sample, mesh) {
  const issues = [];

  // 1. Eastern walkable strip 1408..1600 vs regional GLO-30 relief.
  let maxStripErr = 0, flatStrip = 0, stripCount = 0;
  for (let z = -750; z <= 750; z += 24) {
    for (let x = 1408; x <= 1600; x += 8) {
      const h = sample(x, z), r = relief(x, z);
      const err = Math.abs(h - r);
      if (err > maxStripErr) maxStripErr = err;
      const sl = Math.hypot((sample(x + 8, z) - h) / 8, (sample(x, z + 8) - h) / 8);
      const rsl = Math.hypot((relief(x + 8, z) - r) / 8, (relief(x, z + 8) - r) / 8);
      if (sl < 0.01 && rsl > 0.1) flatStrip++;
      stripCount++;
    }
  }
  if (maxStripErr > 0.25) issues.push(`east-strip-error:${maxStripErr.toFixed(2)}`);
  if (flatStrip > 0) issues.push(`east-strip-flat:${flatStrip}`);

  // 2. North and south Z-fringes beyond +/-752.
  let maxNorthErr = 0, sumNorthErr = 0, northCount = 0, flatFringe = 0;
  for (let z = -1400; z <= -752; z += 16) {
    for (let x = -700; x <= 1600; x += 32) {
      if (x <= getCoastlineX(z) + 48) continue;
      const h = sample(x, z), r = relief(x, z);
      const err = Math.abs(h - r);
      sumNorthErr += err;
      if (err > maxNorthErr) maxNorthErr = err;
      const sl = Math.hypot((sample(x + 8, z) - h) / 8, (sample(x, z + 8) - h) / 8);
      const rsl = Math.hypot((relief(x + 8, z) - r) / 8, (relief(x, z + 8) - r) / 8);
      if (sl < 0.01 && rsl > 0.1) flatFringe++;
      northCount++;
    }
  }
  let maxSouthErr = 0, sumSouthErr = 0, southCount = 0;
  for (let z = 752; z <= 1400; z += 16) {
    for (let x = -100; x <= 1600; x += 32) {
      if (x <= getCoastlineX(z) + 48) continue;
      const h = sample(x, z), r = relief(x, z);
      const err = Math.abs(h - r);
      sumSouthErr += err;
      if (err > maxSouthErr) maxSouthErr = err;
      const sl = Math.hypot((sample(x + 8, z) - h) / 8, (sample(x, z + 8) - h) / 8);
      const rsl = Math.hypot((relief(x + 8, z) - r) / 8, (relief(x, z + 8) - r) / 8);
      if (sl < 0.01 && rsl > 0.1) flatFringe++;
      southCount++;
    }
  }
  const meanNorthErr = sumNorthErr / northCount;
  const meanSouthErr = sumSouthErr / southCount;
  if (meanNorthErr > 2.0 || maxNorthErr > 16) issues.push(`north-fringe-loss:${meanNorthErr.toFixed(2)}/${maxNorthErr.toFixed(1)}`);
  if (meanSouthErr > 1.2 || maxSouthErr > 12) issues.push(`south-fringe-loss:${meanSouthErr.toFixed(2)}/${maxSouthErr.toFixed(1)}`);
  if (flatFringe > 0) issues.push(`z-fringe-flat:${flatFringe}`);

  // 3. SW coastal Z-fringe beyond mapped coastline must stay submerged, not extrude a headland.
  const headland = sample(-3, 960);
  if (headland >= 0.035) issues.push(`coastal-headland:${headland.toFixed(2)}`);

  // 4. Mesh-to-sampler parity across eastern strip and fringes.
  let maxMeshErr = 0;
  if (mesh) {
    const { index, attributes: { position: p } } = mesh.geometry;
    for (let n = 0; n < index.count; n += 3) {
      const a = index.getX(n), b = index.getX(n + 1), c = index.getX(n + 2);
      const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
      const z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
      if (x < 900 && Math.abs(z) < 740) continue;
      const y = (p.getY(a) + p.getY(b) + p.getY(c)) / 3;
      const err = Math.abs(sample(x, z) - y);
      if (err > maxMeshErr) maxMeshErr = err;
    }
    if (maxMeshErr >= 0.001) issues.push(`mesh-parity:${maxMeshErr.toFixed(4)}`);
  }

  return {
    pass: issues.length === 0,
    issues,
    metrics: {
      stripCount, maxStripErr, flatStrip,
      meanNorthErr, maxNorthErr, meanSouthErr, maxSouthErr, flatFringe,
      headland, maxMeshErr,
    },
  };
}

test('eastern 1408-1600 strip and beyond-1600 foothills follow GLO-30 relief without flat cliffs or lost elevation', t => {
  assert.equal(
    JSON.stringify([ELEVATION_GRID, VSU_COASTLINE, VSU_BUILDINGS, VSU_LANDMARKS, VSU_ROADS, VSU_ZONES]),
    surveySnapshot,
  );

  // Real coordinates where baseline suffered 64 m chord loss, duplicated GLO-90 shelf, or fake ramp.
  const eastProbes = [
    ['east-ridge-1436', 1436, -214],
    ['sm-648-650', 1433.2, 42.9],
    ['sm-651-652', 1457.4, 65.3],
    ['south-slope-1536', 1536, 384],
    ['north-slope-1600', 1600, -576],
    ['former-phantom-peak', 1600, -160],
    ['beyond-1600-north', 1664, -576],
    ['beyond-1600-mid', 1728, -128],
  ];
  const probeReport = {};
  for (const [name, x, z] of eastProbes) {
    const g = ground(x, z), r = relief(x, z);
    assert.ok(Math.abs(g - r) < 0.001, `${name} at ${x},${z}: ground=${g} vs relief=${r}`);
    probeReport[name] = { g: +g.toFixed(2), r: +r.toFixed(2) };
  }

  // Dense scan across 1408..1600 and 1600..2240.
  let maxStripErr = 0, flatStrip = 0;
  for (let z = -750; z <= 750; z += 16) {
    for (let x = 1408; x <= 1600; x += 8) {
      const h = ground(x, z), r = relief(x, z);
      maxStripErr = Math.max(maxStripErr, Math.abs(h - r));
      const sl = Math.hypot((ground(x + 8, z) - h) / 8, (ground(x, z + 8) - h) / 8);
      const rsl = Math.hypot((relief(x + 8, z) - r) / 8, (relief(x, z + 8) - r) / 8);
      if (sl < 0.01 && rsl > 0.1) flatStrip++;
    }
  }
  assert.ok(maxStripErr < 0.001, `1408..1600 max |ground - relief| = ${maxStripErr}`);
  assert.equal(flatStrip, 0);

  let sumBeyond = 0, maxBeyond = 0, nBeyond = 0;
  for (let z = -750; z <= 750; z += 32) {
    for (let x = 1600; x <= 2240; x += 32) {
      const err = Math.abs(ground(x, z) - relief(x, z));
      sumBeyond += err;
      maxBeyond = Math.max(maxBeyond, err);
      nBeyond++;
    }
  }
  const meanBeyond = sumBeyond / nBeyond;
  assert.ok(meanBeyond < 0.5 && maxBeyond < 6, `beyond-1600 mean=${meanBeyond} max=${maxBeyond}`);
  t.diagnostic(JSON.stringify({ probes: probeReport, maxStripErr, flatStrip, meanBeyond, maxBeyond }));
});

test('north and south z fringes track regional relief without clamped shelves or coastal headlands', t => {
  const fringeProbes = [
    ['north-shelf-1472', 1472, -768, 0.01],
    ['north-deep-1408', 1408, -1024, 0.01],
    ['north-ridge-768', 768, -896, 5.0],
    ['oval-ray-13deg', 945, -1345, 0.2],
    ['south-shelf-1536', 1536, 768, 0.01],
    ['south-hill-1600', 1600, 832, 0.01],
    ['south-east-1408', 1408, 896, 0.01],
  ];
  for (const [name, x, z, tol] of fringeProbes) {
    const g = ground(x, z), r = relief(x, z);
    assert.ok(Math.abs(g - r) < tol, `${name} (${x},${z}): ground=${g}, relief=${r}`);
  }

  // Clamped north/south shelves at z = +/-768 must follow real relief slope, not lie flat.
  const northSlope = Math.hypot((ground(1480, -768) - ground(1472, -768)) / 8, (ground(1472, -760) - ground(1472, -768)) / 8);
  const southSlope = Math.hypot((ground(1544, 768) - ground(1536, 768)) / 8, (ground(1536, 776) - ground(1536, 768)) / 8);
  assert.ok(northSlope > 0.35, `north fringe flattened: slope=${northSlope}`);
  assert.ok(southSlope > 0.15, `south fringe flattened: slope=${southSlope}`);

  // Southwest coastline beyond z=900 must remain submerged where GLO-30 is sea.
  assert.ok(ground(-3, 960) < 0, `SW fake headland at (-3,960): ${ground(-3, 960)}`);
  assert.ok(ground(20, 1024) < 0.035, `SW fake headland at (20,1024): ${ground(20, 1024)}`);

  // Transition seams must remain continuous with bounded slope (no artificial cliff steps).
  const eps = 0.5;
  let maxSeamSlope = 0;
  for (let z = -1200; z <= 1200; z += 16) {
    for (const x of [-896, 960, 1408, 1600]) {
      maxSeamSlope = Math.max(maxSeamSlope, Math.abs(ground(x + eps, z) - ground(x - eps, z)) / (2 * eps));
    }
  }
  for (let x = -896; x <= 1600; x += 16) {
    for (const z of [-864, -752, 752, 864]) {
      maxSeamSlope = Math.max(maxSeamSlope, Math.abs(ground(x, z + eps) - ground(x, z - eps)) / (2 * eps));
    }
  }
  assert.ok(maxSeamSlope < 1.2, `seam cliff detected: maxSlope=${maxSeamSlope}`);
  t.diagnostic(JSON.stringify({ northSlope, southSlope, maxSeamSlope }));
});

test('anchored campus core, shoreline, eastern roads, and mountain skyline stay preserved', () => {
  // 1. Overlook eye heights (exact relief.test.mjs anchors).
  for (const [x, z, eye] of [[604, 134, 14.1625], [50, 20, 11.9975], [-551, -53, 2.43648]]) {
    assert.ok(Math.abs(ground(x, z) + 1.67 - eye) < 0.001, `overlook ${x},${z}`);
  }

  // 2. Entrance aprons stay level at their local campus anchor height.
  for (const site of [porch, training, service, lobby]) {
    assert.ok(Math.abs(ground(site.x, site.z) - localCampusHeight(site.x, site.z)) < 0.05, site.b.id);
  }

  // 3. Buildings, landmarks, fields, ponds, woods, trees, and Molave Uphill Drive stay
  //    bit-for-bit anchored to the local 8 m campus DEM + aprons (zero drift).
  const anchorPts = [
    ...VSU_BUILDINGS.flatMap(b => b.pts),
    ...VSU_LANDMARKS.map(l => [l.x, l.z]),
    ...fields.flatMap(([, pts]) => pts),
    ...ponds.flatMap(([, pts]) => pts),
    ...woods.flatMap(([, pts]) => pts),
    ...trees,
    ...VSU_ROADS.find(r => r.id === 'r-245729459-30').pts,
  ];
  for (const [x, z] of anchorPts) {
    assert.ok(x < 960 && Math.abs(z) <= 750, `unexpected anchor outside core: ${x},${z}`);
    assert.ok(Math.abs(ground(x, z) - localGridGround(x, z)) < 1e-5, `anchor drift at ${x},${z}`);
  }

  // 4. Mapped walkable shoreline z in [-750..750] keeps waterline on getCoastlineX(z)
  //    with zero drift from the local coastal model.
  for (let z = -750; z <= 750; z += 25) {
    const cx = getCoastlineX(z);
    for (const dx of [-20, 0, 10, 25, 48]) {
      assert.ok(Math.abs(ground(cx + dx, z) - localGridGround(cx + dx, z)) < 1e-5, `shore drift at ${cx + dx},${z}`);
    }
    assert.ok(ground(cx - 20, z) < -1.8, `offshore at z=${z}`);
    assert.ok(Math.abs(ground(cx, z)) < 0.15, `waterline at z=${z}`);
    assert.ok(ground(cx + 10, z) > 0.7, `landward berm at z=${z}`);
  }

  // 5. Eastern hillside roads beyond 1408 m follow real sloped grade (no 0.002 flat plateau)
  //    and their draped Three.js triangles sit cleanly on ground().
  for (const id of ['sm-649-0', 'sm-651-0']) {
    const [[x0, z0], [x1, z1]] = campusRoutes.find(r => r.id === id).pts;
    const grade = Math.abs(ground(x1, z1) - ground(x0, z0)) / Math.hypot(x1 - x0, z1 - z0);
    assert.ok(grade > 0.1, `${id} still flat: grade=${grade}`);
  }
  const rp = roadMesh.geometry.attributes.position, ri = roadMesh.geometry.index;
  let eastRoadTris = 0;
  for (let k = 0; k < ri.count; k += 3) {
    const ia = ri.getX(k), ib = ri.getX(k + 1), ic = ri.getX(k + 2);
    const x = (rp.getX(ia) + rp.getX(ib) + rp.getX(ic)) / 3;
    if (x <= 1408) continue;
    const z = (rp.getZ(ia) + rp.getZ(ib) + rp.getZ(ic)) / 3;
    const y = (rp.getY(ia) + rp.getY(ib) + rp.getY(ic)) / 3;
    const g = ground(x, z);
    assert.ok(y - g > 0.01 && y - g < 0.022, `eastern road lift at ${x},${z}: ${y - g}`);
    eastRoadTris++;
  }
  assert.ok(eastRoadTris > 0);

  // 6. Mountain skyline crests/notch and outer regional mesh seam [-1920..2432] x [-1920..1920].
  for (const v of Object.values(viscaViews)) {
    const [x, , z] = v.eye, h = ground(x, z) + 1.67;
    const score = checkViscaCrests(v, bearing => {
      let rise = -Infinity;
      const rad = bearing * Math.PI / 180, dx = Math.sin(rad), dz = -Math.cos(rad);
      for (let d = 1500; d < 16500; d += 6) rise = Math.max(rise, (ground(x + d * dx, z + d * dz) - h) / d);
      return Math.atan(rise) * 180 / Math.PI;
    });
    assert.equal(score.pass, true);
  }
  for (let x = -1920; x <= 2432; x += 64) {
    assert.ok(Math.abs(ground(x, -1920) - relief(x, -1920)) < 0.001);
    assert.ok(Math.abs(ground(x, 1920) - relief(x, 1920)) < 0.001);
  }
  for (let z = -1920; z <= 1920; z += 64) {
    assert.ok(Math.abs(ground(-1920, z) - relief(-1920, z)) < 0.001);
    assert.ok(Math.abs(ground(2432, z) - relief(2432, z)) < 0.001);
  }
});

test('rendered Three.js terrain mesh matches ground() with fine 8 m cells across 1408-1600 and z fringes', t => {
  const { index, attributes: { position: p } } = landMesh.geometry;
  for (const attr of Object.values(landMesh.geometry.attributes)) {
    assert.ok(attr.array.every(Number.isFinite));
  }
  assert.ok(index.array.every(i => i < p.count));

  let eastStripTris = 0, fringeTris = 0, maxErr = 0;
  for (let n = 0; n < index.count; n += 3) {
    const a = index.getX(n), b = index.getX(n + 1), c = index.getX(n + 2);
    const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
    const z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    const y = (p.getY(a) + p.getY(b) + p.getY(c)) / 3;
    const err = Math.abs(ground(x, z) - y);
    if (err > maxErr) maxErr = err;
    assert.ok(err < 0.001, `detached terrain at ${x},${z}: err=${err}`);
    if (x >= 1408 && x <= 1600 && Math.abs(z) <= 750) eastStripTris++;
    if (x >= -896 && x <= 1600 && Math.abs(z) > 752 && Math.abs(z) <= 1400) fringeTris++;
  }
  // 24 columns (192/8) x ~187 rows x 2 triangles = ~9000 fine 8x8 m triangles in 1408..1600
  // (legacy 64x8 m mesh had only 3 columns -> ~1125 triangles).
  assert.ok(eastStripTris > 8000, `expected fine 8 m mesh in 1408..1600, got ${eastStripTris} tris`);
  assert.ok(fringeTris > 10000, `expected dense z-fringe mesh, got ${fringeTris} tris`);
  t.diagnostic(JSON.stringify({ eastStripTris, fringeTris, maxErr }));
});

test('fault cases: non-finite queries are bounded and grade audit rejects legacy clamped shelves and detached mesh', t => {
  // Fault case A: non-finite and extreme out-of-bounds inputs.
  assert.equal(ground(NaN, 0), 0);
  assert.equal(ground(0, NaN), 0);
  assert.equal(ground(Infinity, 100), 0);
  assert.equal(ground(100, -Infinity), 0);
  assert.ok(Number.isFinite(ground(1e7, -1e7)));
  assert.ok(Number.isFinite(ground(-1e7, 1e7)));

  // Baseline positive audit on actual world.js + Three.js mesh.
  const ok = auditGrade(ground, landMesh);
  assert.equal(ok.pass, true, JSON.stringify(ok));

  // Fault case B: simulated legacy clamped sampler (pre-fix 1600/784 640 m lerp with GLO-90 flat shelf).
  const legacyFault = (x, z) => {
    const edge = Math.max(x - 1600, Math.abs(z) - 784, -x - 896);
    if (edge <= 0) return localCampusHeight(x, z);
    return lerp(localCampusHeight(x, z), relief(x, z), smoothstep(edge, 0, 640));
  };
  const legacyResult = auditGrade(legacyFault, null);
  assert.equal(legacyResult.pass, false);
  assert.ok(legacyResult.issues.some(s => s.startsWith('east-strip-error:')));
  assert.ok(legacyResult.issues.some(s => s.startsWith('east-strip-flat:')));
  assert.ok(legacyResult.issues.some(s => s.startsWith('north-fringe-loss:')));
  assert.ok(legacyResult.issues.some(s => s.startsWith('south-fringe-loss:')));
  assert.ok(legacyResult.issues.some(s => s.startsWith('coastal-headland:')));

  // Fault case C: detached Three.js terrain mesh vertex inside 1408..1600.
  const badGeometry = landMesh.geometry.clone();
  const badPos = badGeometry.attributes.position.clone();
  badGeometry.setAttribute('position', badPos);
  let perturbed = false;
  for (let i = 0; i < badPos.count; i++) {
    const x = badPos.getX(i), z = badPos.getZ(i);
    if (x >= 1440 && x <= 1560 && Math.abs(z) <= 200) {
      badPos.setY(i, badPos.getY(i) + 2.0);
      perturbed = true;
      break;
    }
  }
  assert.equal(perturbed, true);
  const meshFault = auditGrade(ground, { geometry: badGeometry });
  assert.equal(meshFault.pass, false);
  assert.ok(meshFault.issues.some(s => s.startsWith('mesh-parity:')));
  badGeometry.dispose();

  t.diagnostic(JSON.stringify({ ok: ok.metrics, legacyIssues: legacyResult.issues, meshIssues: meshFault.issues }));
});
