import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { Block }, { flagships }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./buildings.js'),
  import('./flagships.js'),
]);
hooks.deregister();

const building = VSU_BUILDINGS.find(b => b.id === 'b-191787031');
assert.ok(building, 'b-191787031 missing');

// Replicate buildings.js ring construction verbatim (including CW reversal).
const rawRing = building.pts.map(([x, z]) => new T.Vector2(x, z));
const wasClockWise = T.ShapeUtils.isClockWise(rawRing);
const ring = rawRing.map(v => v.clone());
if (wasClockWise) ring.reverse();

const samples = [ground(building.cx, building.cz)];
for (let i = 0; i < ring.length; i++) {
  const a = ring[i], b = ring[(i + 1) % ring.length];
  samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
}
const bottom = Math.min(...samples) - 1;
const block = new Block();
assert.equal(flagships({ block, building, ring, bottom, ground }), true);
const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
mesh.updateMatrixWorld(true);

const center = ring[0].clone().lerp(ring[2], 0.5);
const base = ground(center.x, center.y) + 0.25;
const soffit = base + 7.65;
const galleryY = base + 2.35;
const rc = new T.Raycaster();
const attrP = mesh.geometry.attributes.position;
const attrC = mesh.geometry.attributes.color;

function faceColor(hit) {
  const i = hit.face.a;
  return [attrC.getX(i), attrC.getY(i), attrC.getZ(i)];
}
const isWhite = ([r, g, b]) => r > 0.72 && g > 0.72 && b > 0.72;
const isConcrete = ([r, g, b]) => r > 0.44 && Math.abs(r - b) < 0.08 && Math.abs(r - g) < 0.08;
const isMint = ([r, g, b]) => g > r * 1.45 && g > b * 1.15 && g > 0.25;
const isGlass = ([r, g, b]) => b > r * 1.35 && g > r * 1.20 && b > 0.03;
const isDark = ([r, g, b]) => r < 0.06 && g < 0.06 && b < 0.06;
const isGreyTruss = ([r, g, b]) => r > 0.08 && r < 0.30 && Math.abs(r - b) < 0.08;

function edgeBasis(idx) {
  const a = ring[idx], b = ring[(idx + 1) % ring.length];
  const u = b.clone().sub(a);
  const length = u.length();
  u.divideScalar(length);
  const out = new T.Vector2(u.y, -u.x);
  const mid = a.clone().lerp(b, 0.5);
  return { a, b, u, out, mid, length };
}

function deriveCardinalEdges() {
  const out = {};
  let maxX = -Infinity, minX = Infinity, maxZ = -Infinity, minZ = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const e = edgeBasis(i);
    if (e.out.x > maxX) { maxX = e.out.x; out.east = i; }
    if (e.out.x < minX) { minX = e.out.x; out.west = i; }
    if (e.out.y > maxZ) { maxZ = e.out.y; out.south = i; }
    if (e.out.y < minZ) { minZ = e.out.y; out.north = i; }
  }
  return out;
}

const edges = deriveCardinalEdges();
const south = edgeBasis(edges.south);
const midPt = south.a.clone().addScaledVector(south.u, south.length / 2).addScaledVector(south.out, -0.25);
const entryFloor = ground(midPt.x, midPt.y) + 0.82;

function castSouth(s, y, dist = 16) {
  const px = south.a.x + south.u.x * s + south.out.x * dist;
  const pz = south.a.y + south.u.y * s + south.out.y * dist;
  rc.set(new T.Vector3(px, y, pz), new T.Vector3(-south.out.x, 0, -south.out.y));
  return rc.intersectObject(mesh)[0] || null;
}

test('derives South main entrance edge dynamically from reversed renderer ring at z~166 toward basketball courts', () => {
  assert.equal(wasClockWise, true, 'surveyed b-191787031 ring reverses to CCW in buildings.js');
  assert.equal(edges.east, 0, 'East oval edge is Edge 0');
  assert.equal(edges.south, 1, 'South main entrance edge is Edge 1');
  assert.equal(edges.west, 2, 'West gallery edge is Edge 2');
  assert.equal(edges.north, 3, 'North IHK rear edge is Edge 3');

  assert.ok(Math.abs(south.mid.x - 521.0) < 0.2, 'South edge center X should be ~521.0: ' + south.mid.x);
  assert.ok(Math.abs(south.mid.y - 166.4) < 0.2, 'South edge center Z should be ~166.4: ' + south.mid.y);
  assert.ok(south.length > 53 && south.length < 55, 'South short end length ~53.8 m: ' + south.length);

  // Standing facing the South main entrance (looking North, -south.out):
  // Athletic Oval is East/right, basketball courts / Upper Sportsfield are South/front, IHK is North/behind.
  const lookNorth = south.out.clone().negate();
  const rightDir = new T.Vector2(-lookNorth.y, lookNorth.x); // +X East when looking North (-Z)
  const oval = VSU_ZONES.find(z => z.kind === 'oval');
  const ovalC = oval.pts.reduce((acc, [x, z]) => [acc[0] + x / oval.pts.length, acc[1] + z / oval.pts.length], [0, 0]);
  const toOval = new T.Vector2(ovalC[0] - south.mid.x, ovalC[1] - south.mid.y).normalize();
  assert.ok(rightDir.dot(toOval) > 0.85, 'Athletic Oval must be to the right (East) when facing main entrance');

  const ihk = VSU_BUILDINGS.find(b => b.id === 'b-191787002');
  const toIhk = new T.Vector2(ihk.cx - south.mid.x, ihk.cz - south.mid.y).normalize();
  assert.ok(lookNorth.dot(toIhk) > 0.99, 'IHK must lie directly behind (North) of the Gymnatorium');

  const courts = VSU_ZONES.find(z => z.id === 'z-1056615892');
  const courtsC = courts.pts.reduce((acc, [x, z]) => [acc[0] + x / courts.pts.length, acc[1] + z / courts.pts.length], [0, 0]);
  const toCourts = new T.Vector2(courtsC[0] - south.mid.x, courtsC[1] - south.mid.y).normalize();
  assert.ok(south.out.dot(toCourts) > 0.85, 'South main entrance must face toward the basketball courts / Upper Sportsfield');
});

test('South main entrance has prominent visible centered framed double doors, transom, sidelights, and unobstructed center bay', () => {
  const mid = south.length / 2;

  // Verify NO blocking central charcoal column in front of the entrance doors (d < 4.0 at mid).
  for (const y of [entryFloor + 1.0, entryFloor + 2.0, entryFloor + 2.8]) {
    const hit = castSouth(mid, y, 16);
    assert.ok(hit, 'missing center spine hit at y=' + y);
    assert.ok(hit.distance > 16 + 4.1, 'center entrance must not be blocked by a column at d=' + (hit.distance - 16));
  }

  // Verify flanking monumental charcoal columns at mid +- 6.8 m frame the wide 13.6 m entrance bay.
  for (const offset of [-6.8, 6.8]) {
    const colHit = castSouth(mid + offset, entryFloor + 2.0, 16);
    assert.ok(colHit && colHit.distance > 16 + 2.4 && colHit.distance < 16 + 2.8, 'flanking portal column missing at offset ' + offset);
    assert.ok(isDark(faceColor(colHit)), 'flanking portal column should be dark charcoal');
  }

  // Verify four framed glazed entrance door leaves (dual double doors) centered symmetrically around mid.
  const doorSampleOffsets = [-2.3, -1.0, 1.0, 2.3];
  for (const offset of doorSampleOffsets) {
    const doorHit = castSouth(mid + offset, entryFloor + 1.65, 16);
    assert.ok(doorHit, 'missing entrance door leaf at offset ' + offset);
    assert.ok(doorHit.distance > 16 + 4.35 && doorHit.distance < 16 + 4.60, 'door glass depth mismatch: ' + (doorHit.distance - 16));
    assert.ok(isGlass(faceColor(doorHit)), 'entrance door leaf must be glazed at offset ' + offset + ' rgb=' + faceColor(doorHit));
  }

  // Verify full-width glazed transom band above the doors and flanking glazed sidelights.
  let transomHits = 0;
  for (const offset of [-4.6, -3.7, -2.2, -1.0, 1.0, 2.2, 3.7, 4.6]) {
    const tHit = castSouth(mid + offset, entryFloor + 2.76, 16);
    if (tHit && tHit.distance > 16 + 4.35 && isGlass(faceColor(tHit))) transomHits++;
  }
  assert.ok(transomHits >= 8, 'glazed transom band missing across entrance portal: ' + transomHits);

  // Verify flanking glazed sidelights.
  for (const offset of [-4.6, -3.7, 3.7, 4.6]) {
    const sHit = castSouth(mid + offset, entryFloor + 1.5, 16);
    assert.ok(sHit && isGlass(faceColor(sHit)), 'flanking sidelight glass missing at offset ' + offset);
  }

  // Verify crisp white portal jamb surround and mint header frieze framing the entrance.
  for (const offset of [-5.65, 5.65]) {
    const jambHit = castSouth(mid + offset, entryFloor + 1.8, 16);
    assert.ok(jambHit && isWhite(faceColor(jambHit)), 'white portal jamb missing at offset ' + offset);
  }
  const friezeHit = castSouth(mid, entryFloor + 3.28, 16);
  assert.ok(friezeHit && isMint(faceColor(friezeHit)), 'mint portal header frieze missing above doors');
});

test('South main entrance has welcoming porch canopy, 6 ascending steps fitting narrow verge, handrails, and exposed trusses', () => {
  const mid = south.length / 2;
  const canSoffit = entryFloor + 3.45;
  const canTop = canSoffit + 0.55;
  assert.ok(canTop < galleryY, 'South entrance porch canopy must tuck cleanly below upper gallery deck');

  // Verify projecting mint entrance canopy across the full centered porch width.
  let canopyHits = 0;
  for (let offset = -6.5; offset <= 6.5; offset += 1.0) {
    const hit = castSouth(mid + offset, canSoffit + 0.16, 16);
    assert.ok(hit && hit.distance > 16 + 0.18 && hit.distance < 16 + 0.30, 'porch canopy projection mismatch at ' + offset);
    assert.ok(isMint(faceColor(hit)), 'porch canopy fascia should be mint at ' + offset);
    canopyHits++;
  }
  assert.ok(canopyHits >= 13);

  // Verify ascending white-nosed concrete arrival steps across the centered 12.6 m opening.
  const stepTopY = entryFloor - 0.02;
  const stepMidY = entryFloor - 0.42;
  const hitMidStep = castSouth(mid, stepMidY, 16);
  const hitTopStep = castSouth(mid, stepTopY, 16);
  assert.ok(hitMidStep && hitTopStep, 'entrance steps missing');
  assert.ok(hitMidStep.distance < hitTopStep.distance - 0.45, 'steps must ascend inward toward porch landing');
  assert.ok(isWhite(faceColor(hitTopStep)) || isConcrete(faceColor(hitTopStep)), 'steps should be white/concrete');

  // Verify welcoming covered porch floor landing directly in front of the doors.
  const landP = south.a.clone().addScaledVector(south.u, mid).addScaledVector(south.out, -3.0);
  rc.set(new T.Vector3(landP.x, entryFloor + 2.0, landP.y), new T.Vector3(0, -1, 0));
  const landHit = rc.intersectObject(mesh)[0];
  assert.ok(landHit && Math.abs(landHit.point.y - entryFloor) < 0.05, 'porch landing floor elevation mismatch');

  // Verify exposed grey steel eave trusses remain intact above the South entrance.
  let trussHits = 0;
  for (let s = 5; s <= south.length - 5; s += 0.6) {
    for (const y of [soffit - 2.1, soffit - 1.2, soffit - 0.25]) {
      const hit = castSouth(s, y, 16);
      if (hit && isGreyTruss(faceColor(hit))) trussHits++;
    }
  }
  assert.ok(trussHits >= 20, 'exposed grey steel trusses missing on South main entrance: ' + trussHits);
});

test('South main entrance respects surveyed footprint with zero road encroachment on r-896491529', () => {
  // 1. Every vertex across the whole Gymnatorium stays strictly inside surveyed eave footprint.
  let maxOut = -Infinity;
  for (let i = 0; i < attrP.count; i++) {
    const vx = attrP.getX(i), vz = attrP.getZ(i);
    for (let e = 0; e < 4; e++) {
      const { a, u } = edgeBasis(e);
      maxOut = Math.max(maxOut, (vx - a.x) * u.y - (vz - a.y) * u.x);
    }
  }
  assert.ok(maxOut < 0.05, 'protrusion outside surveyed eave footprint: ' + maxOut);

  // 2. Every below-eave vertex on the South side (steps, porch, cheek walls, canopy, columns, walls)
  // stays strictly clear of the adjacent south road r-896491529 (width 5.2 m, hw = 2.6 m).
  const southRoad = campusRoutes.find(r => r.id === 'r-896491529');
  assert.ok(southRoad, 'r-896491529 missing');
  const hw = (southRoad.width || 5.2) / 2;
  const [x1, z1] = southRoad.pts[0];
  const [x2, z2] = southRoad.pts[1];
  const rx = x2 - x1, rz = z2 - z1;
  const rLen2 = rx * rx + rz * rz;

  let minRoadClear = Infinity;
  let checkedSouthVerts = 0;
  for (let i = 0; i < attrP.count; i++) {
    const vx = attrP.getX(i), vy = attrP.getY(i), vz = attrP.getZ(i);
    if (vy > soffit - 2.5) continue; // skip high overhanging roof eave & eave truss (>8 m above road)
    // Project onto South edge basis; inspect everything within 6 m of South edge.
    const dIn = (vx - south.a.x) * (-south.out.x) + (vz - south.a.y) * (-south.out.y);
    if (dIn < -1 || dIn > 6) continue;
    checkedSouthVerts++;
    const t = Math.max(0, Math.min(1, ((vx - x1) * rx + (vz - z1) * rz) / rLen2));
    const cx = x1 + t * rx, cz = z1 + t * rz;
    const clear = Math.hypot(vx - cx, vz - cz) - hw;
    if (clear < minRoadClear) minRoadClear = clear;
  }
  assert.ok(checkedSouthVerts > 500, 'expected South entrance vertices to be audited');
  assert.ok(minRoadClear > 0.20, 'South entrance encroaches on r-896491529 road edge: minClear=' + minRoadClear.toFixed(3));
});

test('walkable South approach sightlines clearly see the centered framed entrance doors', () => {
  const doorCenter = south.a.clone()
    .addScaledVector(south.u, south.length / 2)
    .addScaledVector(south.out, -4.45);
  // Test direct and slightly angled walkable South approaches toward the main entrance doors.
  const approaches = [
    [521.0, 174.4], // 8 m south of South eave (across south road)
    [526.0, 182.0], // SE angled south approach (east of tree at 519.1, 176.8)
    [514.0, 184.0], // SW angled approach from basketball courts side
  ];
  for (const [ax, az] of approaches) {
    assert.ok(canStand(ax, az), 'South approach unwalkable at ' + [ax, az]);
    const eye = new T.Vector3(ax, ground(ax, az) + 1.65, az);
    // Aim directly at one of the centered glazed double-door leaves (offset +1.1 m from spine).
    const doorLeaf = doorCenter.clone().addScaledVector(south.u, 1.1);
    const target = new T.Vector3(doorLeaf.x, entryFloor + 1.65, doorLeaf.y);
    const distToDoor = eye.distanceTo(target);
    rc.set(eye, target.clone().sub(eye).normalize());
    const hit = rc.intersectObject(mesh)[0];
    assert.ok(hit, 'South approach ray missed Gymnatorium from ' + [ax, az]);
    assert.ok(Math.abs(hit.distance - distToDoor) < 0.35,
      `door obstructed from [${ax},${az}]: hitDist=${hit.distance.toFixed(2)} vs doorDist=${distToDoor.toFixed(2)}`);
    assert.ok(isGlass(faceColor(hit)), 'South approach should see glazed entrance door directly from ' + [ax, az]);
  }
});
