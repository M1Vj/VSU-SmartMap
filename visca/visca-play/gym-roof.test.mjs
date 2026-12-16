import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';
import { streetView } from './campus.js';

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

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS, VSU_ZONES]);
const before = snapshot();

function buildFlagship(id) {
  const building = VSU_BUILDINGS.find(b => b.id === id);
  const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const samples = [ground(building.cx, building.cz)];
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
  }
  const bottom = Math.min(...samples) - 1;
  const block = new Block();
  assert.equal(flagships({ block, building, ring, bottom, ground }), true);
  const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
  mesh.updateMatrixWorld(true);
  const hash = createHash('sha256')
    .update(Buffer.from(new Float32Array(block.positions).buffer))
    .update(Buffer.from(new Float32Array(block.colors).buffer))
    .update(Buffer.from(new Uint32Array(block.indices).buffer))
    .digest('hex');
  return { building, ring, bottom, block, mesh, hash };
}

const admin = buildFlagship('b-191787027');
const gym = buildFlagship('b-191787031');
const center = gym.ring[0].clone().lerp(gym.ring[2], 0.5);
const base = ground(center.x, center.y) + 0.25;
const soffit = base + 7.65;
const eaveTop = soffit + 1.75;
const deckY = eaveTop + 7.45;
const rc = new T.Raycaster();
const attrC = gym.mesh.geometry.attributes.color;

function faceColor(hit) {
  const i = hit.face.a;
  return [attrC.getX(i), attrC.getY(i), attrC.getZ(i)];
}
const isWhite = ([r, g, b]) => r > 0.72 && g > 0.72 && b > 0.72;
const isConcrete = ([r, g, b]) => r > 0.44 && Math.abs(r - b) < 0.08 && Math.abs(r - g) < 0.08;
const isMint = ([r, g, b]) => g > r * 1.45 && g > b * 1.15 && g > 0.25;
const isRed = ([r, g, b]) => r > g * 1.8 && r > b * 1.9 && r > 0.08;
const isFadedRed = ([r, g, b]) => r > g * 1.8 && r > 0.34;
const isSilver = ([r, g, b]) => r > 0.42 && r < 0.72 && Math.abs(r - g) < 0.08 && Math.abs(g - b) < 0.08;
const isGreyTruss = ([r, g, b]) => r > 0.08 && r < 0.30 && Math.abs(r - b) < 0.08;
const isDark = ([r, g, b]) => r < 0.05 && g < 0.05 && b < 0.05;

function edgeBasis(idx) {
  const a = gym.ring[idx], b = gym.ring[(idx + 1) % 4];
  const u = b.clone().sub(a);
  const length = u.length();
  u.divideScalar(length);
  const out = new T.Vector2(u.y, -u.x);
  return { a, b, u, out, length };
}

function castEdge(idx, s, y, dist = 20) {
  const { a, u, out } = edgeBasis(idx);
  const px = a.x + u.x * s + out.x * dist;
  const pz = a.y + u.y * s + out.y * dist;
  rc.set(new T.Vector3(px, y, pz), new T.Vector3(-out.x, 0, -out.y));
  return rc.intersectObject(gym.mesh)[0] || null;
}

test('Gymnatorium preserves surveyed footprint, finite geometry, and leaves Administration bit-identical', () => {
  assert.equal(snapshot(), before);
  assert.equal(admin.block.positions.length / 3, 36848);
  assert.equal(admin.block.indices.length / 3, 18184);
  assert.equal(admin.hash, '70c04dea534c94748ced701d1ad6454629acf5708870557a3e0493d3e0d9a3b6');

  const { attributes, index } = gym.mesh.geometry;
  for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite));
  assert.ok(index.array.every(i => i < attributes.position.count));

  // Every surveyed corner vertex of b-191787031 appears verbatim.
  const corners = new Set();
  const pos = attributes.position;
  for (let i = 0; i < pos.count; i++) corners.add(pos.getX(i).toFixed(2) + ',' + pos.getZ(i).toFixed(2));
  for (const [x, z] of gym.building.pts) {
    assert.ok(corners.has(x.toFixed(2) + ',' + z.toFixed(2)), 'missing corner ' + [x, z]);
  }

  // Zero degenerate triangles and vertices stay tightly within surveyed footprint envelope.
  const v0 = new T.Vector3(), v1 = new T.Vector3(), v2 = new T.Vector3();
  const e1 = new T.Vector3(), e2 = new T.Vector3(), n = new T.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    v0.fromBufferAttribute(pos, index.getX(i));
    v1.fromBufferAttribute(pos, index.getX(i + 1));
    v2.fromBufferAttribute(pos, index.getX(i + 2));
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    n.crossVectors(e1, e2);
    assert.ok(0.5 * n.length() > 1e-6, 'degenerate triangle at index ' + i);
    const cy = (v0.y + v1.y + v2.y) / 3;
    const c = [attrC.getX(index.getX(i)), attrC.getY(index.getX(i)), attrC.getZ(index.getX(i))];
    if (cy > eaveTop + 0.1 && cy < deckY - 0.1 && isRed(c)) {
      assert.ok(n.y > 0, 'inverted exterior red roof triangle at y=' + cy);
    }
  }
  let maxOut = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vz = pos.getZ(i);
    for (let e = 0; e < 4; e++) {
      const { a, u } = edgeBasis(e);
      maxOut = Math.max(maxOut, (vx - a.x) * u.y - (vz - a.y) * u.x);
    }
  }
  assert.ok(maxOut < 0.05, 'protrusion outside surveyed eave: ' + maxOut);
});

test('broad rust-red corrugated truncated hip has weathered faded bands, worn silver panels, and smaller raised long red vented cap', () => {
  let totalSlope = 0, redSlope = 0, fadedSlope = 0, silverSlope = 0;
  let deckHits = 0, monitorHits = 0;
  const eastBandColors = [];

  for (let dx = -24; dx <= 24; dx += 2) {
    for (let dz = -34; dz <= 34; dz += 2) {
      rc.set(new T.Vector3(center.x + dx, 60, center.y + dz), new T.Vector3(0, -1, 0));
      const hit = rc.intersectObject(gym.mesh)[0];
      assert.ok(hit, 'roof hole at ' + [dx, dz]);
      const hy = hit.point.y, rgb = faceColor(hit);
      if (Math.abs(dx) < 3.8 && Math.abs(dz) < 13.4) {
        assert.ok(hy > deckY + 1.5, 'raised monitor missing at ' + [dx, dz] + ' y=' + hy);
        assert.ok(isRed(rgb), 'raised cap must be red at ' + [dx, dz]);
        monitorHits++;
      } else if (Math.abs(dx) < 8.1 && Math.abs(dz) < 17.4 && (Math.abs(dx) > 4.6 || Math.abs(dz) > 14.3)) {
        assert.ok(hy >= deckY - 0.05 && hy <= deckY + 0.35, 'truncated hip crown mismatch at ' + [dx, dz] + ' y=' + hy);
        deckHits++;
      } else if (Math.abs(dx) > 9.0 || Math.abs(dz) > 18.5) {
        if (hy > eaveTop + 0.05 && hy < deckY - 0.05) {
          totalSlope++;
          if (isRed(rgb)) redSlope++;
          if (isFadedRed(rgb)) fadedSlope++;
          if (isSilver(rgb)) silverSlope++;
        }
      }
    }
  }

  // Broad truncated hip shoulder + smaller raised long N-S vented cap confirmed.
  assert.ok(deckHits >= 70, 'truncated hip plateau too small: ' + deckHits);
  assert.ok(monitorHits > 30, 'raised long red vented cap missing: ' + monitorHits);
  assert.ok(redSlope / totalSlope > 0.65, 'roof must read predominantly rust/faded red: ' + redSlope / totalSlope);
  assert.ok(fadedSlope / totalSlope > 0.20, 'weathered faded red vertical bands underrepresented');
  const silverShare = silverSlope / totalSlope;
  assert.ok(silverShare > 0.07 && silverShare < 0.25, 'worn silver panels share out of range: ' + silverShare);

  // Verify non-periodic vertical band variation along East slope (mid-height).
  for (let s = 12; s <= 62; s += 1.2) {
    const hit = castEdge(0, s, eaveTop + 3.6);
    assert.ok(hit, 'missing East roof slope at s=' + s);
    eastBandColors.push(faceColor(hit).map(v => Math.round(v * 100)).join(','));
  }
  assert.ok(new Set(eastBandColors).size >= 6, 'vertical sheet bands should vary irregularly, not repeat mechanically');

  // Verify the raised cap has a recessed dark vented clerestory band visible from both long sides.
  for (const edgeIdx of [0, 2]) {
    let darkVentHits = 0, redCapHits = 0;
    for (let s = 26; s <= 48; s += 1.5) {
      const ventHit = castEdge(edgeIdx, s, deckY + 0.80);
      const capHit = castEdge(edgeIdx, s, deckY + 2.25);
      if (ventHit && (isDark(faceColor(ventHit)) || isGreyTruss(faceColor(ventHit)))) darkVentHits++;
      if (capHit && isRed(faceColor(capHit))) redCapHits++;
    }
    assert.ok(darkVentHits >= 12, 'vented dark monitor band missing on edge ' + edgeIdx);
    assert.ok(redCapHits >= 12, 'red monitor cap roof missing on edge ' + edgeIdx);
  }
});

test('orientations reconcile with South main entrance (Edge 1, z~166), Athletic Oval East/right (Edge 0), West side gallery (Edge 2), and IHK North/behind (Edge 3)', () => {
  const oval = VSU_ZONES.find(z => z.kind === 'oval');
  const ovalCenter = oval.pts.reduce((acc, [x, z]) => [acc[0] + x / oval.pts.length, acc[1] + z / oval.pts.length], [0, 0]);
  const toOval = new T.Vector2(ovalCenter[0] - center.x, ovalCenter[1] - center.y).normalize();
  const courts = VSU_ZONES.find(z => z.id === 'z-1056615892');
  const courtsCenter = courts.pts.reduce((acc, [x, z]) => [acc[0] + x / courts.pts.length, acc[1] + z / courts.pts.length], [0, 0]);
  const toCourts = new T.Vector2(courtsCenter[0] - center.x, courtsCenter[1] - center.y).normalize();
  const ihk = VSU_BUILDINGS.find(b => b.id === 'b-191787002');
  const toIhk = new T.Vector2(ihk.cx - center.x, ihk.cz - center.y).normalize();

  // Edge 0 faces East (Athletic Oval); Edge 1 faces South (z~166 toward basketball courts);
  // Edge 2 faces West (side gallery / access road); Edge 3 faces North (IHK behind).
  assert.ok(edgeBasis(0).out.dot(toOval) > 0.99, 'Edge 0 must face East toward Athletic Oval');
  assert.ok(edgeBasis(1).out.dot(toCourts) > 0.90, 'Edge 1 must face South toward basketball courts');
  assert.ok(edgeBasis(1).out.y > 0.99, 'Edge 1 outward normal must point South (+Z)');
  assert.ok(Math.abs((edgeBasis(1).a.y + edgeBasis(1).b.y) / 2 - 166.4) < 0.2, 'Edge 1 must sit at z~166');
  assert.ok(edgeBasis(2).out.dot(toOval) < -0.99, 'Edge 2 must face West opposite Athletic Oval');
  assert.ok(edgeBasis(3).out.dot(toIhk) > 0.99, 'Edge 3 must face North toward IHK behind');
});

test('playing field side (Edge 0 East) shows dark red fascia, white walls, flared white corner piers, dark raised viewing balcony, and oval stairs', () => {
  // Deep projecting dark red weathered metal eave fascia across all four edges (never silver/zinc).
  for (let e = 0; e < 4; e++) {
    const { length } = edgeBasis(e);
    let redFascia = 0, samples = 0;
    for (let s = 2; s < length - 2; s += 2.5) {
      const hit = castEdge(e, s, soffit + 0.85);
      assert.ok(hit, 'missing eave fascia on edge ' + e + ' at ' + s);
      samples++;
      if (isRed(faceColor(hit))) redFascia++;
    }
    assert.ok(redFascia / samples > 0.9, 'eave fascia must be dark red weathered metal on edge ' + e);
  }

  // Monumental flared white corner piers at NE (s=8) and SE (s=length-8).
  const east = edgeBasis(0);
  for (const s of [8, east.length - 8]) {
    const px = east.a.x + east.u.x * s - east.out.x * 4.5;
    const pz = east.a.y + east.u.y * s - east.out.y * 4.5;
    const g = ground(px, pz);
    const hitLow = castEdge(0, s, g + 1.0);
    const hitHigh = castEdge(0, s, soffit - 2.6);
    assert.ok(hitLow && hitHigh);
    assert.ok(isWhite(faceColor(hitLow)) || isConcrete(faceColor(hitLow)), 'corner pier lower should be white');
    assert.ok(isWhite(faceColor(hitHigh)), 'corner pier shaft should be white');
    // Pier flares wider at base (r~3.4 m) than upper shaft (r~2.0 m), so lower hit is closer to outer edge.
    assert.ok(hitLow.distance < hitHigh.distance - 0.9, 'corner pier must flare toward base');
  }

  // White walls along oval elevation north of stairs, with zero mint bleed anywhere on Edge 0.
  let whiteHits = 0;
  for (let s = 4; s < edgeBasis(0).length - 4; s += 1.0) {
    for (const y of [base + 2.5, base + 4.0]) {
      const hit = castEdge(0, s, y);
      assert.ok(hit, 'gap on Edge 0 at ' + [s, y]);
      const rgb = faceColor(hit);
      assert.equal(isMint(rgb), false, 'unexpected mint bleed on oval side at ' + [s, y]);
      if (s >= 12 && s <= 29 && isWhite(rgb)) whiteHits++;
    }
  }
  assert.ok(whiteHits >= 30, 'white oval walls underrepresented: ' + whiteHits);

  // Open dark raised viewing balcony (45..61 m) recessed behind crisp white deck & oval stairs (40.8..45 m).
  let darkBalconyHits = 0;
  for (let s = 46; s <= 60; s += 1.5) {
    const hit = castEdge(0, s, base + 3.6);
    assert.ok(hit && isDark(faceColor(hit)), 'open dark raised viewing balcony expected at s=' + s);
    assert.ok(hit.distance > 23.0, 'viewing balcony cavity must be recessed');
    darkBalconyHits++;
  }
  assert.ok(darkBalconyHits >= 9);
  // Oval stairs align at s = 41..44.8 m matching forecourts.js (45 - 12 * 0.35 = 40.8 m).
  const stairLow = castEdge(0, 41.2, base - 0.5);
  const stairHigh = castEdge(0, 44.6, base + 1.4);
  assert.ok(stairLow && stairHigh && stairHigh.distance < 22.5, 'oval stair flight missing at 40.8..45 m');
});

test('West side gallery / secondary access (Edge 2 West) retains exposed grey steel trusses, alternating charcoal columns & narrower mint piers, open stair gallery with black railing, and low mint canopy on white concrete', () => {
  // Large exposed triangulated grey steel trusses in shade beneath the projecting dark red fascia.
  let trussHits = 0;
  for (let s = 5; s <= 69; s += 0.8) {
    for (const y of [soffit - 1.9, soffit - 1.2, soffit - 0.4]) {
      const hit = castEdge(2, s, y);
      if (hit && isGreyTruss(faceColor(hit))) trussHits++;
    }
  }
  assert.ok(trussHits >= 28, 'exposed grey steel trusses under red fascia underrepresented: ' + trussHits);

  // Tall dark charcoal columns strictly alternating with narrower mint green piers (9 charcoal, 8 mint).
  const colStations = Array.from({ length: 9 }, (_, k) => 6.6 + k * 7.6);
  const mintStations = Array.from({ length: 8 }, (_, k) => 10.4 + k * 7.6);
  const measureWidth = (sCenter, y, pred) => {
    let w = 0;
    for (let ds = -0.7; ds <= 0.7; ds += 0.05) {
      const hit = castEdge(2, sCenter + ds, y);
      if (hit && hit.distance < 22.6 && pred(faceColor(hit))) w += 0.05;
    }
    return w;
  };
  for (const cx of colStations) {
    const cw = measureWidth(cx, base + 4.0, isDark);
    assert.ok(cw >= 0.9 && cw <= 1.25, 'tall dark charcoal column missing/wrong width at ' + cx + ': ' + cw);
  }
  for (const mx of mintStations) {
    const mw = measureWidth(mx, base + 4.0, isMint);
    assert.ok(mw >= 0.45 && mw <= 0.70, 'narrower mint green pier missing/wrong width at ' + mx + ': ' + mw);
  }
  // Confirm alternating charcoal columns are broader than the alternating mint piers.
  assert.ok(measureWidth(colStations[2], base + 4.0, isDark) > measureWidth(mintStations[2], base + 4.0, isMint) + 0.35);

  // Open stair gallery with continuous black steel railing at galleryY = base + 2.35 and sloping stair flights.
  let railHits = 0;
  for (let s = 8; s <= 66; s += 1.0) {
    const hit = castEdge(2, s, base + 2.35 + 1.05);
    if (hit && hit.distance > 22.0 && hit.distance < 22.6 && isDark(faceColor(hit))) railHits++;
  }
  assert.ok(railHits >= 35, 'continuous black steel gallery railing missing: ' + railHits);

  // Low mint entrance canopy centered at 29.4..44.6 m, positioned low below upper gallery railing on white concrete.
  const midP = edgeBasis(2);
  const mx = midP.a.x + midP.u.x * (midP.length / 2) - midP.out.x * 1.2;
  const mz = midP.a.y + midP.u.y * (midP.length / 2) - midP.out.y * 1.2;
  const entryFloor = ground(mx, mz) + 0.56;
  const canopyMidY = entryFloor + 3.0;
  assert.ok(canopyMidY < base + 2.35, 'low mint entrance canopy must sit below upper gallery deck');
  let canopyMintHits = 0;
  for (let s = 30; s <= 44; s += 1.0) {
    const hit = castEdge(2, s, canopyMidY);
    assert.ok(hit && hit.distance < 20.3 && isMint(faceColor(hit)), 'low mint entrance canopy missing at s=' + s);
    canopyMintHits++;
  }
  assert.ok(canopyMintHits >= 14);
  // White concrete arrival steps & grounded terrace beneath canopy.
  const stepHit = castEdge(2, 37.0, entryFloor - 0.15);
  assert.ok(stepHit && stepHit.distance < 21.5 && (isWhite(faceColor(stepHit)) || isConcrete(faceColor(stepHit))));
});

test('all reported playing-field, entrance, and approach sightlines are walkable and intersect the Gymnatorium', () => {
  const defaultTour = streetView(gym.building);
  assert.ok(canStand(defaultTour.x, defaultTour.z));

  const sightlines = [
    [610, 130, 521, 130], // Athletic Oval playing field broadside (Photo 1)
    [587, 165, 525, 130], // SE Oval default campus tour view
    [575, 143, 548, 133], // Oval stairs and dark raised viewing balcony
    [472, 130, 496, 130], // West entrance broadside across plaza (Photo 2)
    [480, 145, 496, 127], // West entrance low-angle canopy, colonnade & trusses
    [521, 175, 521, 162], // South main entrance approach directly across south road
    [518, 192, 521, 162], // South basketball courts / sportsfield approach to main entrance
    [584, 82, 521, 129],  // NE Oval roof crown, faded/silver bands & vented cap
  ];
  for (const [x, z, tx, tz] of sightlines) {
    assert.ok(canStand(x, z), 'sightline unwalkable: ' + [x, z]);
    const eye = new T.Vector3(x, ground(x, z) + 1.65, z);
    const target = new T.Vector3(tx, base + 5.0, tz);
    rc.set(eye, target.clone().sub(eye).normalize());
    const hit = rc.intersectObject(gym.mesh)[0];
    assert.ok(hit && hit.distance < 110, 'sightline missed Gymnatorium: ' + [x, z, tx, tz]);
  }
});
