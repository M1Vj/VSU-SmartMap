import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { smartMapEdges } from './smartmap-edges.js';
import { trees as surveyTrees } from './survey.js';
import { treePoints } from './tree-points.js';
import { contains } from './sites.js';
import { canStand, move } from './motion.js';
import { alternateViews, streetView, tour } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { Block }, { ground }, { buildAnimalGate }, mod] = await Promise.all([
  import(vendor),
  import('./buildings.js'),
  import('./world.js'),
  import('./animal-gate.js'),
  import('./animal-science.js'),
]);
hooks.deregister();

const { animalScience, ANIMAL_SCIENCE_ID, ANIMAL_SCIENCE_VIEW } = mod;

const building = VSU_BUILDINGS.find(b => b.id === ANIMAL_SCIENCE_ID);
assert.ok(building && building.name.includes('Animal Science'), 'b-191786984 present in VSU_BUILDINGS');

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, surveyTrees, treePoints]);
const before = snapshot();

// Build spec matching buildings.js Block interface (without building the full campus scene).
const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
const samples = [ground(building.cx, building.cz)];
let longest = 0, front = 0;
for (const [i, a] of ring.entries()) {
  const b = ring[(i + 1) % ring.length];
  const len = a.distanceTo(b);
  if (len > longest) { longest = len; front = i; }
  samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
}
const bottom = Math.min(...samples) - 1;
const floor = Math.max(...samples) + 0.12;
const axis = ring[(front + 1) % ring.length].clone().sub(ring[front]).normalize();

const block = new Block();
const forbidTemplate = name => () => { throw new Error(`template ${name}() must not be called`); };
const handled = animalScience({
  block,
  building,
  ring,
  axis,
  floor,
  bottom,
  ground,
  group: null,
  roof: forbidTemplate('roof'),
  facade: forbidTemplate('facade'),
});

const material = new T.MeshLambertMaterial({ vertexColors: true });
const mesh = block.mesh(material);
const scene = new T.Scene();
scene.add(mesh);
scene.updateMatrixWorld(true);

// Isolated lightweight animal-gate group (only ~3k tris, no full campus scenery build).
const gateScene = new T.Scene();
const gateBuilt = buildAnimalGate(gateScene, ground);
gateScene.updateMatrixWorld(true);

// Local building (E, S) frame anchored on surveyed v7 -> v8.
const origin = ring[7];
const E = ring[8].clone().sub(origin).normalize();
const S = new T.Vector2(-E.y, E.x);
const fromES = (e, s) => [origin.x + e * E.x + s * S.x, origin.y + e * E.y + s * S.y];
const toES = (x, z) => {
  const dx = x - origin.x, dz = z - origin.y;
  return [dx * E.x + dz * E.y, dx * S.x + dz * S.y];
};

function collectBoxColors(eMin, eMax, yMin, yMax, sMin, sMax) {
  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wy = pos.getY(i), wz = pos.getZ(i);
    const [e, s] = toES(wx, wz);
    if (e >= eMin && e <= eMax && wy >= yMin && wy <= yMax && s >= sMin && s <= sMax) {
      out.push([col.getX(i), col.getY(i), col.getZ(i)]);
    }
  }
  return out;
}

test('specialist dispatches strictly for b-191786984, avoids template calls, and emits finite indexed geometry', () => {
  assert.equal(handled, true);
  assert.equal(snapshot(), before);

  // Non-target IDs must return false without emitting vertices.
  const otherBlock = new Block();
  const other = VSU_BUILDINGS.find(b => b.id !== ANIMAL_SCIENCE_ID);
  assert.equal(animalScience({ block: otherBlock, building: other, ring, axis, floor, bottom, ground }), false);
  assert.equal(otherBlock.positions.length, 0);
  assert.equal(animalScience({ block: otherBlock, building: null }), false);

  const { attributes, index } = mesh.geometry;
  assert.ok(index && index.count > 0);
  assert.equal(index.count % 3, 0);
  assert.equal(mesh.matrixAutoUpdate, false);

  for (const attr of Object.values(attributes)) {
    assert.ok(attr.array.every(Number.isFinite), 'non-finite geometry attribute');
  }
  assert.ok(index.array.every(i => i >= 0 && i < attributes.position.count), 'index out of bounds');

  const pos = attributes.position;
  const vA = new T.Vector3(), vB = new T.Vector3(), vC = new T.Vector3();
  const tris = index.count / 3;
  for (let i = 0; i < index.count; i += 3) {
    vA.fromBufferAttribute(pos, index.getX(i));
    vB.fromBufferAttribute(pos, index.getX(i + 1));
    vC.fromBufferAttribute(pos, index.getX(i + 2));
    const area = new T.Triangle(vA, vB, vC).getArea();
    assert.ok(area > 1e-6, `degenerate triangle at ${i}: area=${area}`);
  }
  assert.ok(tris > 1200 && tris < 14000, `unexpected triangle budget: ${tris}`);
});

test('all 14 mapped footprint corners are retained verbatim and walls honor hillside grade', () => {
  const pos = mesh.geometry.attributes.position;

  for (let idx = 0; idx < ring.length; idx++) {
    const corner = ring[idx];
    let minD = Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - corner.x, pos.getZ(i) - corner.y);
      if (d < minD) minD = d;
      if (d < 0.02) {
        const y = pos.getY(i);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    assert.ok(minD < 1e-4, `mapped corner v${idx} (${corner.x},${corner.y}) drifted by ${minD}`);
    const g = ground(corner.x, corner.y);
    assert.ok(minY <= g - 0.5, `corner v${idx} footing minY=${minY.toFixed(2)} not grounded below ${g.toFixed(2)}`);
    const wallAboveGrade = maxY - g;
    assert.ok(
      wallAboveGrade >= 2.6 && wallAboveGrade <= 5.5,
      `corner v${idx} single-storey wall height above grade out of range: ${wallAboveGrade.toFixed(2)} m`,
    );
  }
});

test('photo-evidenced exterior features, palette, and straight lawn asphalt walk match spec', () => {
  // 1. Low pale single-storey walls (front SW & NW wings)
  const swWall = collectBoxColors(-5.15, -4.95, 16.0, 18.8, 37.5, 50.8);
  const nwWall = collectBoxColors(-0.15, 0.15, 16.6, 19.5, 0.5, 25.4);
  const paleCount = arr => arr.filter(([r, g, b]) => r > 0.65 && g > 0.62 && b > 0.50).length;
  assert.ok(paleCount(swWall) > 30, 'expected pale single-storey SW wing wall');
  assert.ok(paleCount(nwWall) > 60, 'expected pale single-storey NW wing wall');

  // 2. Wide light grey metal hipped roofs (neutral light grey, non-glass, wide overhangs)
  const nwRoof = collectBoxColors(-0.85, 11.2, 19.8, 22.4, -0.85, 26.5);
  const swRoof = collectBoxColors(-5.90, 11.2, 19.1, 22.0, 36.5, 51.8);
  const lightGreyMetal = arr => arr.filter(([r, g, b]) =>
    r > 0.25 && r < 0.80 && Math.abs(r - g) < 0.08 && Math.abs(b - g) < 0.08
  ).length;
  assert.ok(lightGreyMetal(nwRoof) > 400, 'expected wide light grey metal hipped roof on NW wing');
  assert.ok(lightGreyMetal(swRoof) > 400, 'expected wide light grey metal hipped roof on SW wing');

  // 3. Long window banks (blue-teal glass triggering Block.face sky gradient)
  const isGlass = ([r, g, b]) => b > r * 1.4 && g > r * 1.25;
  assert.ok(nwWall.filter(isGlass).length >= 16, 'expected long window banks on NW west facade');
  assert.ok(swWall.filter(isGlass).length >= 8, 'expected long window banks on SW west facade');
  const nwCourt = collectBoxColors(0.2, 10.4, 16.5, 19.6, 25.45, 25.95);
  assert.ok(nwCourt.filter(isGlass).length >= 8, 'expected window banks on NW courtyard flank');

  // 4. Flat entry porch on recessed central west wall v4->v5 (visibly lower than flanking eaves)
  const [px, pz] = fromES(9.35, 28.45);
  const down = new T.Vector3(0, -1, 0);
  const porchHit = new T.Raycaster(new T.Vector3(px, 24.0, pz), down).intersectObject(mesh)[0];
  assert.ok(porchHit, 'missing flat entry porch roof over recessed court');
  assert.ok(
    porchHit.point.y >= 19.45 && porchHit.point.y <= 19.65,
    `flat entry porch top ${porchHit.point.y.toFixed(2)} not lower than flanking eaves`,
  );
  // Porch columns flank open walk center without blocking entry
  const [cx, cz] = fromES(8.25, 28.05);
  const centerHit = new T.Raycaster(new T.Vector3(cx, 18.8, cz), down).intersectObject(mesh)[0];
  assert.ok(centerHit && centerHit.point.y <= 16.55, 'flat entry porch center passage must stay open');

  // 5. Raised rectangular white vent and dark inset over the right (South) building
  const ventCols = collectBoxColors(-2.0, 6.6, 21.85, 23.40, 42.4, 45.5);
  const ventWhite = ventCols.filter(([r, g, b]) => r > 0.78 && g > 0.76 && b > 0.70).length;
  const ventDark = ventCols.filter(([r, g, b]) => r < 0.05 && g < 0.05 && b < 0.05 && !isGlass([r, g, b])).length;
  assert.ok(ventWhite > 100, `expected raised rectangular white vent housing, got ${ventWhite} verts`);
  assert.ok(ventDark > 60, `expected matte dark inset inside right-wing vent, got ${ventDark} verts`);

  // 6. Straight weathered asphalt walk crossing lawn hugging grade tightly
  for (let e = -16.1; e <= 7.7; e += 1.2) {
    const [wx, wz] = fromES(e, 28.05);
    assert.ok(canStand(wx, wz), `straight asphalt walk blocked at e=${e.toFixed(1)}`);
    const g = ground(wx, wz);
    const hit = new T.Raycaster(new T.Vector3(wx, g + 2.5, wz), down).intersectObject(mesh)[0];
    assert.ok(hit, `missing asphalt walk surface at e=${e.toFixed(1)}`);
    const lift = hit.point.y - g;
    assert.ok(lift >= 0.022 && lift <= 0.050, `asphalt walk lift=${lift.toFixed(4)} at e=${e.toFixed(1)}`);
  }
  // Porch entry step meets straight walk cleanly at e = 7.81..8.15
  const [stepX, stepZ] = fromES(7.98, 28.05);
  const stepHit = new T.Raycaster(new T.Vector3(stepX, 18.8, stepZ), down).intersectObject(mesh)[0];
  assert.ok(stepHit && stepHit.point.y > ground(stepX, stepZ) + 0.15 && stepHit.point.y < 16.35, 'missing porch front step');
  const walkCols = collectBoxColors(-16.5, 7.82, 13.0, 16.5, 26.9, 29.2);
  const darkAsphalt = walkCols.filter(([r, g, b]) =>
    r > 0.04 && r < 0.14 && Math.abs(r - g) < 0.02 && Math.abs(b - g) < 0.02 && !isGlass([r, g, b])
  ).length;
  assert.ok(darkAsphalt > 200, `expected straight dark-grey asphalt walk, got ${darkAsphalt} verts`);

  // 7. No invented foliage green trees or roadside fences
  const allCols = mesh.geometry.attributes.color;
  let foliageVerts = 0;
  for (let i = 0; i < allCols.count; i++) {
    const r = allCols.getX(i), g = allCols.getY(i), b = allCols.getZ(i);
    if (g > r * 1.35 && g > b * 1.35) foliageVerts++;
  }
  assert.equal(foliageVerts, 0, 'specialist must not invent foliage/trees');
});

test('preserves roof over quarantined OSM 11886966218 and eave check while clearing rendered OSM trees and animal-gate.js', () => {
  const down = new T.Vector3(0, -1, 0);

  // Quarantined OSM 11886966218 inside NW wing must still hit building roof.
  const qNode = treePoints.find(t => t.id === 11886966218);
  assert.ok(qNode, 'OSM 11886966218 present in treePoints');
  const qGround = ground(qNode.x, qNode.z);
  const qHits = new T.Raycaster(new T.Vector3(qNode.x, qGround + 80, qNode.z), down).intersectObject(mesh);
  assert.ok(qHits.length > 0, 'roof must remain over quarantined OSM 11886966218');
  assert.ok(qHits[0].point.y - qGround > 4.0, 'OSM 11886966218 roof hit above single-storey ceiling');

  // Synthetic eave check outside NW west wall (from tree-inventory.test.mjs) hits wide eave.
  const eaveGround = ground(728.7, 212.6041);
  const eaveHits = new T.Raycaster(new T.Vector3(728.7, eaveGround + 80, 212.6041), down).intersectObject(mesh);
  assert.ok(eaveHits.length > 0, 'wide NW roof eave must cover synthetic eave check at (728.7, 212.6041)');

  // All non-quarantined nearby mapped OSM trees remain strictly clear of walls, eaves, porch, and walk.
  const pos = mesh.geometry.attributes.position;
  for (const tp of treePoints) {
    if (tp.id === 11886966218) continue;
    if (Math.hypot(tp.x - building.cx, tp.z - building.cz) > 55) continue;
    let minXZ = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - tp.x, pos.getZ(i) - tp.z);
      if (d < minXZ) minXZ = d;
    }
    assert.ok(minXZ >= 0.60, `geometry too close to rendered OSM tree ${tp.id}: ${minXZ.toFixed(3)} m`);
  }

  // Completely separate and clear of animal-gate.js paving, masonry & yard palms, and mapped roads.
  for (const gateMesh of gateBuilt.group.children) {
    gateMesh.geometry.computeBoundingBox();
    const gBox = gateMesh.geometry.boundingBox;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i), wz = pos.getZ(i);
      const dx = Math.max(gBox.min.x - wx, 0, wx - gBox.max.x);
      const dz = Math.max(gBox.min.z - wz, 0, wz - gBox.max.z);
      assert.ok(Math.hypot(dx, dz) >= 2.0, `animal-science overlaps/crowds ${gateMesh.name}`);
    }
  }

  // Zero overlap with neighboring mapped building footprints or frontage roads.
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i), wz = pos.getZ(i);
    for (const nb of VSU_BUILDINGS) {
      if (nb.id === ANIMAL_SCIENCE_ID) continue;
      if (Math.abs(nb.cx - wx) > 55 || Math.abs(nb.cz - wz) > 55) continue;
      assert.equal(contains(nb.pts, wx, wz), false, `vertex inside neighbor ${nb.id}`);
    }
  }
  const rawSpur = smartMapEdges[596];
  assert.ok(rawSpur && rawSpur[3] / 10 < 712.0, 'sm-596 ends strictly west of straight lawn walk');
});

test('suggested street viewpoint ANIMAL_SCIENCE_VIEW matches real streetView, clears blocker stem, is walkable, gate-clear, and frames porch, wings, and vent', () => {
  const stop = tour.find(b => b.id === ANIMAL_SCIENCE_ID);
  assert.ok(stop, 'b-191786984 present in campus.js tour');
  const sv = streetView(stop);
  assert.deepEqual(
    [sv.x, sv.z, sv.tx, sv.tz],
    [...ANIMAL_SCIENCE_VIEW],
    'campus.js streetView(b-191786984) must stay aligned with ANIMAL_SCIENCE_VIEW',
  );
  const gateAlt = alternateViews[ANIMAL_SCIENCE_ID];
  assert.ok(gateAlt && gateAlt.label === 'Animal Science gate', 'Animal Science gate alternate view preserved');

  const { x: ex, z: ez, tx, tz } = sv;
  assert.ok(canStand(ex, ez), 'suggested street viewpoint must be walkable');

  // Clear all rendered nearby mapped OSM trees (including courtyard stem 11886966217) by >= 2.1 m.
  const dx = tx - ex, dz = tz - ez, len = Math.hypot(dx, dz), maxD = Math.min(len - 2.0, 54);
  for (const tp of treePoints) {
    if (tp.id === 11886966218) continue;
    const px = tp.x - ex, pz = tp.z - ez;
    const along = (px * dx + pz * dz) / len;
    if (along >= 0.5 && along <= maxD) {
      const perp = Math.abs(px * dz - pz * dx) / len;
      assert.ok(perp >= 2.1, `streetView sightline too close to OSM tree ${tp.id}: perp=${perp.toFixed(3)} m`);
    }
  }

  // Walk smoothly along the straight asphalt walk from viewpoint toward porch.
  const player = { x: ex, z: ez };
  const [porchX, porchZ] = fromES(7.6, 28.05);
  for (let i = 0; i < 240; i++) {
    move(player, { x: porchX - player.x, z: porchZ - player.z }, 1 / 60);
    assert.ok(canStand(player.x, player.z));
  }
  assert.ok(Math.hypot(player.x - porchX, player.z - porchZ) < 0.6, 'player should walk straight to porch');

  // Clear of all animal-gate.js meshes (preserves animal-gate.test.mjs streetView invariant).
  const eye = new T.Vector3(ex, ground(ex, ez) + 1.65, ez);
  const mainTgt = new T.Vector3(tx, ground(tx, tz) + 2.0, tz);
  const gateHits = new T.Raycaster(eye, mainTgt.clone().sub(eye).normalize(), 0, mainTgt.distanceTo(eye))
    .intersectObjects(gateBuilt.group.children, false);
  assert.equal(gateHits.length, 0, 'suggested street viewpoint ray must stay 100% clear of animal-gate.js');

  // Unobstructed FrontSide rays hit every key photo-evidenced architectural feature.
  const featureTargets = [
    ['flat entry porch fascia', ...fromES(8.15, 28.45), 19.35],
    ['recessed entry doors', ...fromES(10.55, 28.45), 17.60],
    ['left NW wing window bank', ...fromES(0.0, 18.0), 17.90],
    ['left NW wing hipped roof', ...fromES(3.2, 16.0), 21.51],
    ['right SW wing wall & windows', ...fromES(-5.05, 42.0), 17.40],
    ['right SW wing roof white vent', ...fromES(-1.80, 43.95), 23.08],
    ['right SW wing roof dark inset', ...fromES(-1.62, 43.95), 22.58],
    ['right SW wing north vent dark inset', ...fromES(1.20, 42.83), 22.62],
  ];
  for (const [label, fx, fz, fy] of featureTargets) {
    const tgt = new T.Vector3(fx, fy, fz);
    const dir = tgt.clone().sub(eye).normalize();
    const dist = tgt.distanceTo(eye);
    const hits = new T.Raycaster(eye, dir, 0.2, dist + 0.6).intersectObject(mesh);
    assert.ok(hits.length > 0, `viewpoint ray missed ${label}`);
    assert.ok(
      Math.abs(hits[0].distance - dist) < 0.75,
      `viewpoint ray to ${label} occluded early: hit at ${hits[0].distance.toFixed(2)} m vs ${dist.toFixed(2)} m`,
    );
  }
});
