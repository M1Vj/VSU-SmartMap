import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import {
  LIBRARY_ID,
  LIBRARY_FRONT_EDGE,
  LIBRARY_RIGHT_WING_EDGE,
  LIBRARY_PLAN,
  libraryStairMetrics,
} from './library-plan.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { ground }, { Block }, { learning }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./buildings.js'),
  import('./learning.js'),
]);
hooks.deregister();

const surveyBefore = JSON.stringify([VSU_BUILDINGS, VSU_ROADS]);

function buildLearningBuilding(id) {
  const building = VSU_BUILDINGS.find(b => b.id === id);
  const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const samples = [ground(building.cx, building.cz)];
  let longest = 0, front = 0;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    if (a.distanceTo(b) > longest) {
      longest = a.distanceTo(b);
      front = i;
    }
    samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
  }
  const bottom = Math.min(...samples) - 1;
  const floor0 = Math.max(...samples) + 0.12;
  const axis = ring[(front + 1) % ring.length].clone().sub(ring[front]).normalize();
  const block = new Block();
  assert.equal(learning({ block, building, ring, axis, floor: floor0, bottom, ground }), true);
  const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
  mesh.updateMatrixWorld(true);
  return { building, ring, axis, block, mesh };
}

const lib = buildLearningBuilding(LIBRARY_ID);
const aric = buildLearningBuilding('b-1058619381');
const stair = libraryStairMetrics(ground);
const floor = stair.floor;

// Shared SE elevation frame from library-plan.js:
// u runs left-to-right from SE viewer (ring[4] -> ring[3], fields left -> dorms right);
// v runs outward SE (+X, +Z) from edge 3 toward the foreground walkway and lawn.
const [rx, rz] = LIBRARY_PLAN.right;
const [ox, oz] = LIBRARY_PLAN.out;
const toUV = LIBRARY_PLAN.toUV;
const fromUV = LIBRARY_PLAN.toXZ;

const toSRGB = v => Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2);
const lumOf = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

function hitColor(mesh, hit) {
  const col = mesh.geometry.attributes.color;
  const i = hit.face.a;
  return [toSRGB(col.getX(i)), toSRGB(col.getY(i)), toSRGB(col.getZ(i))];
}

function castSE(u, yRel, startV = 18) {
  const [px, pz] = fromUV(u, startV);
  const ray = new T.Raycaster(new T.Vector3(px, floor + yRel, pz), new T.Vector3(-ox, 0, -oz));
  const hit = ray.intersectObject(lib.mesh)[0];
  if (!hit) return null;
  const [, hitV] = toUV(hit.point.x, hit.point.z);
  return { hit, v: hitV, rgb: hitColor(lib.mesh, hit) };
}

function castDown(u, v) {
  const [x, z] = fromUV(u, v);
  const ray = new T.Raycaster(new T.Vector3(x, floor + 30, z), new T.Vector3(0, -1, 0));
  const hit = ray.intersectObject(lib.mesh)[0];
  if (!hit) return null;
  return { hit, yRel: hit.point.y - floor, yWorld: hit.point.y, rgb: hitColor(lib.mesh, hit) };
}

const isCream = ([r, g, b]) => lumOf([r, g, b]) > 0.87 && r > g && g > b && r - b > 0.06 && r - b < 0.18;
const isPaleOrWhite = ([r, g, b]) => lumOf([r, g, b]) > 0.88 && b > 0.83;
const isWhiteBar = ([r, g, b]) => lumOf([r, g, b]) > 0.94 && r > 0.95 && b > 0.90;
const isGreyFin = ([r, g, b]) => lumOf([r, g, b]) > 0.42 && lumOf([r, g, b]) < 0.62 && Math.abs(r - b) < 0.10;
const isGlass = ([r, g, b]) => b > r * 1.25 && g > r * 1.15;
const isGreen = ([r, g, b]) => g > r * 1.4 && g > b * 1.12;
const isDarkBlue = ([r, g, b]) => lumOf([r, g, b]) < 0.22 && b > r * 1.6 && b > g * 1.5;
const isGold = ([r, g, b]) => r > 0.55 && g > 0.45 && b < 0.45 && r > g && g > b * 1.3;
const isSilver = ([r, g, b]) => lumOf([r, g, b]) > 0.65 && lumOf([r, g, b]) < 0.93 && b >= r * 0.98 && b - r < 0.12;
const isConcrete = ([r, g, b]) => lumOf([r, g, b]) > 0.54 && lumOf([r, g, b]) < 0.86 && r >= g && g > b && r - b < 0.14;

const [uV1, vV1] = toUV(lib.ring[1].x, lib.ring[1].y);
const [uV2, vV2] = toUV(lib.ring[2].x, lib.ring[2].y);
const [uV3, vV3] = toUV(lib.ring[3].x, lib.ring[3].y);
const [uV4, vV4] = toUV(lib.ring[4].x, lib.ring[4].y);
const edge1V = u => vV2 + (vV1 - vV2) * ((u - uV2) / (uV1 - uV2));

test('SE front faces foreground path and lawn (+X,+Z, fields left, dorms right) with ground-fitted entry on edge 3', () => {
  assert.equal(LIBRARY_PLAN.entry.edgeIndex, LIBRARY_FRONT_EDGE);
  assert.equal(LIBRARY_FRONT_EDGE, 3);
  assert.equal(LIBRARY_RIGHT_WING_EDGE, 1);
  assert.ok(ox > 0.45 && oz > 0.80, `expected SE outward (+X,+Z), got (${ox.toFixed(3)}, ${oz.toFixed(3)})`);
  assert.ok(LIBRARY_PLAN.bearingDeg > 142 && LIBRARY_PLAN.bearingDeg < 154,
    `expected SE bearing ~148°, got ${LIBRARY_PLAN.bearingDeg.toFixed(1)}°`);

  // Edge 3 (u = 0..20.03 at v = 0) protrudes ~6.46 m ahead of stepped-back right wing Edge 1 (u = 20.06..35.96).
  assert.ok(Math.abs(uV4) < 0.01 && Math.abs(vV4) < 0.01);
  assert.ok(uV3 > 19.9 && uV3 < 20.2 && Math.abs(vV3) < 0.01);
  assert.ok(vV2 < -6.3 && vV1 < -6.3 && uV1 > 35.8);

  // Entry is ~10-11 m wide, centered on edge 3 near its step toward edge 1, aligned with walkway bend.
  const { width, uCenter, uLeft, uRight, stairOuter } = LIBRARY_PLAN.entry;
  assert.ok(width >= 10.0 && width <= 11.0, `expected entry width ~10-11 m, got ${width}`);
  assert.ok(uCenter > 13.0 && uCenter < 16.0 && uRight < uV3 && uLeft > 8.0);
  assert.ok(stair.steps >= 3 && stair.steps <= 5, `expected crisp ground-fitted steps, got ${stair.steps}`);
  assert.ok(floor > ground(lib.ring[1].x, lib.ring[1].y) + 0.30, 'floor must clear right-wing grade');
  assert.ok(floor > stair.gLeft + 0.40 && floor > stair.gRight + 0.40, 'floor must rise cleanly above SE entry grade');

  // Foreground walkways sm-394-0 and sm-403-0 pass immediately in front of SE edge 3 (+v);
  // main road r-191787056 fronts the lawn beyond them; dorms stand to viewer right (+u).
  for (const routeId of ['sm-394-0', 'sm-403-0']) {
    const route = campusRoutes.find(r => r.id === routeId);
    assert.ok(route, `missing SE foreground walkway ${routeId}`);
    for (const [x, z] of route.pts) {
      const [, v] = toUV(x, z);
      assert.ok(v > stairOuter + 0.8 && v < 5.0, `${routeId} should pass clear in front of SE stairs, got v=${v.toFixed(2)}`);
    }
  }
  const bend = campusRoutes.find(r => r.id === 'sm-394-0').pts[0];
  const [uBend, vBend] = toUV(bend[0], bend[1]);
  assert.ok(Math.abs(uBend - uCenter) < 0.5 && vBend > stairOuter + 0.9,
    `entry center u=${uCenter} should align with foreground walkway junction u=${uBend.toFixed(2)}, v=${vBend.toFixed(2)}`);

  const road = VSU_ROADS.find(r => r.id === 'r-191787056');
  const lawnRoadPts = road.pts.map(([x, z]) => toUV(x, z)).filter(([u, v]) => u > 0 && u < 36 && v > 30);
  assert.ok(lawnRoadPts.length >= 2, 'main road r-191787056 should front the SE lawn');

  const dorm = VSU_BUILDINGS.find(b => b.id === 'b-191787001');
  assert.ok(dorm && toUV(dorm.cx, dorm.cz)[0] > uV1 + 20, 'dorms must lie to viewer right (+u) from SE');
});

test('survey corners, finite non-degenerate geometry, and solid cream walls without fake entrance windows are preserved', () => {
  assert.equal(JSON.stringify([VSU_BUILDINGS, VSU_ROADS]), surveyBefore);
  const { attributes, index } = lib.mesh.geometry;
  for (const attr of Object.values(attributes)) assert.ok(attr.array.every(Number.isFinite));
  assert.ok(index.array.every(i => i < attributes.position.count));

  const p0 = new T.Vector3(), p1 = new T.Vector3(), p2 = new T.Vector3(), tri = new T.Triangle();
  for (let i = 0; i < index.count; i += 3) {
    p0.fromBufferAttribute(attributes.position, index.getX(i));
    p1.fromBufferAttribute(attributes.position, index.getX(i + 1));
    p2.fromBufferAttribute(attributes.position, index.getX(i + 2));
    assert.ok(tri.set(p0, p1, p2).getArea() > 1e-7, `degenerate triangle ${i / 3}`);
  }

  const corners = new Set();
  for (let i = 0; i < attributes.position.count; i++) {
    corners.add(attributes.position.getX(i).toFixed(2) + ',' + attributes.position.getZ(i).toFixed(2));
  }
  for (const [x, z] of lib.building.pts) {
    assert.ok(corners.has(x.toFixed(2) + ',' + z.toFixed(2)), `missing surveyed corner ${x},${z}`);
  }

  // Solid cream walls: left corner pier, left upper gable, solid wall flanking & above green blade
  // (confirming zero fake windows behind entrance), right corner pier, and right wing pier.
  const { uCenter } = LIBRARY_PLAN.entry;
  for (const [u, y, startV] of [
    [0.40, 6.0, 4.0],
    [4.50, 13.0, 4.0],
    [uCenter - 3.2, 6.5, 4.0],
    [uCenter + 3.2, 6.5, 4.0],
    [uCenter - 3.2, 10.0, 4.0],
    [uCenter + 3.2, 10.0, 4.0],
    [uCenter, 11.2, 4.0],
    [19.82, 6.0, 4.0],
    [35.45, 6.0, -2.5],
  ]) {
    const res = castSE(u, y, startV);
    assert.ok(res && isCream(res.rgb), `expected solid cream wall at u=${u}, y=${y}, got rgb=${res?.rgb}`);
  }
});

test('old SW edge 6 entry is completely cleared and western bay (edges 5-7) is infilled to full building height', () => {
  const swR = lib.ring[6], swL = lib.ring[7];
  const swMid = swR.clone().lerp(swL, 0.5);
  const swRight = swR.clone().sub(swL).normalize();
  const swOut = new T.Vector2(-swRight.y, swRight.x);
  const castSW = (s, yRel) => {
    const px = swMid.x + swRight.x * s + swOut.x * 10;
    const pz = swMid.y + swRight.y * s + swOut.y * 10;
    const ray = new T.Raycaster(new T.Vector3(px, floor + yRel, pz), new T.Vector3(-swOut.x, 0, -swOut.y));
    const hit = ray.intersectObject(lib.mesh)[0];
    if (!hit) return null;
    const rel = new T.Vector2(hit.point.x - swMid.x, hit.point.z - swMid.y);
    return { hit, t: rel.dot(swOut), rgb: hitColor(lib.mesh, hit) };
  };

  let greenHits = 0, blueHits = 0, goldHits = 0, creamHits = 0, glassHits = 0;
  for (let s = -5.0; s <= 5.0; s += 0.5) {
    for (const y of [1.2, 2.2, 4.35, 6.2, 7.45, 9.8, 12.6]) {
      const res = castSW(s, y);
      assert.ok(res, `infilled western bay edge 6 must be watertight at s=${s}, y=${y}`);
      assert.ok(res.t < 0.40 && res.t > -0.25,
        `old SW porch/marquee/stairs must be cleared on edge 6 at s=${s}, y=${y}, got t=${res.t.toFixed(2)}`);
      if (isGreen(res.rgb)) greenHits++;
      if (isDarkBlue(res.rgb)) blueHits++;
      if (isGold(res.rgb)) goldHits++;
      if (isCream(res.rgb)) creamHits++;
      if (isGlass(res.rgb)) glassHits++;
    }
  }
  assert.equal(greenHits, 0, `expected zero green blade/entry spine on old SW edge 6, got ${greenHits}`);
  assert.equal(blueHits, 0, `expected zero medallion on old SW edge 6, got ${blueHits}`);
  assert.equal(goldHits, 0, `expected zero door handles/medallion gold on old SW edge 6, got ${goldHits}`);
  assert.ok(creamHits >= 30, `expected full-height cream walls on infilled western bay, got ${creamHits}`);
  assert.ok(glassHits >= 6, `expected secondary windows on infilled western bay, got ${glassHits}`);

  // Roof deck extends full-height over the infilled western bay (u ≈ -2.5, v ≈ -16.5).
  const bayRoof = castDown(-2.5, -16.5);
  assert.ok(bayRoof && bayRoof.yRel > 13.5 && isSilver(bayRoof.rgb),
    `western bay must be roofed at full height, got yRel=${bayRoof?.yRel} rgb=${bayRoof?.rgb}`);
});

test('high asymmetric split roof has SE off-center peak, short raised clerestory right of midline, and no roof text', () => {
  const leftFar = castDown(1.5, -18);
  const leftNear = castDown(15.5, -18);
  const peak = castDown(19.2, -18);
  const rightMid = castDown(27.0, -18);
  const rightFar = castDown(34.5, -18);
  for (const p of [leftFar, leftNear, peak, rightMid, rightFar]) assert.ok(p, 'missed roof surface');

  assert.ok(leftNear.yRel > leftFar.yRel + 1.0, `left shed should rise toward split: ${leftFar.yRel} -> ${leftNear.yRel}`);
  assert.ok(peak.yRel > leftNear.yRel + 1.8, `off-center peak should step up via clerestory: ${leftNear.yRel} -> ${peak.yRel}`);
  assert.ok(peak.yRel > 17.8 && peak.yRel < 19.2, `expected high peak ~18.2 m, got ${peak.yRel}`);
  assert.ok(rightMid.yRel < peak.yRel - 1.4 && rightFar.yRel < rightMid.yRel - 1.4, 'right shed should descend');
  assert.ok(rightFar.yRel > 13.5, `right eave must stay cleanly above 3rd floor, got ${rightFar.yRel}`);

  // Short raised clerestory ribbon at u ≈ splitU (18.6, right of SE midline 17.98), facing left (-right).
  const { splitU } = LIBRARY_PLAN.roof;
  let clerestoryGlass = 0, clerestoryMullions = 0;
  for (let v = -48; v <= -6; v += 1.8) {
    const [px, pz] = fromUV(splitU - 6, v);
    const ray = new T.Raycaster(new T.Vector3(px, floor + 16.85, pz), new T.Vector3(rx, 0, rz));
    const hit = ray.intersectObject(lib.mesh)[0];
    assert.ok(hit, `expected clerestory hit at v=${v}`);
    const [hitU] = toUV(hit.point.x, hit.point.z);
    assert.ok(Math.abs(hitU - splitU) < 0.35, `clerestory should lie at splitU=${splitU}, got u=${hitU.toFixed(2)}`);
    const rgb = hitColor(lib.mesh, hit);
    if (isGlass(rgb)) clerestoryGlass++;
    if (isWhiteBar(rgb)) clerestoryMullions++;
  }
  assert.ok(clerestoryGlass >= 14, `expected glazed clerestory ribbon, got ${clerestoryGlass} glass hits`);
  assert.ok(clerestoryGlass + clerestoryMullions >= 18);

  // No text or lettering anywhere on either roof deck: every downward hit is clean silver sheet.
  for (let u = 2; u <= 34; u += 3.0) {
    for (let v = -48; v <= -9; v += 4.0) {
      if (u < 11 && v < -50) continue;
      const hit = castDown(u, v);
      assert.ok(hit, `expected roof at u=${u}, v=${v}`);
      assert.ok(isSilver(hit.rgb), `unexpected non-roof/text color on roof at (${u},${v}): ${hit.rgb}`);
    }
  }
});

test('front-left wing (edge 3 left of entrance) has pale white fine horizontal sun slats, smaller deeper top row, and ground colonnade', () => {
  // Cast from v = 4.0 (ahead of edge 3 at v = 0, clear of SE lawn palms at v >= 6.7).
  const wallCast = (u, y) => castSE(u, y, 4.0);
  for (let u = 0.4; u <= 8.8; u += 0.8) {
    for (const y of [0.8, 2.5, 4.4, 6.2, 8.2, 10.2, 12.1]) {
      assert.ok(wallCast(u, y), `sky leak on front-left wing at u=${u}, y=${y}`);
    }
  }

  // Zero dark diagonal grey fin bands anywhere across Floors 2 and 3.
  let darkGreyHits = 0;
  for (const y of [5.3, 6.3, 7.2, 9.6, 10.2, 10.8]) {
    for (let u = 0.9; u <= 8.4; u += 0.25) {
      const res = wallCast(u, y);
      assert.ok(res);
      if (isGreyFin(res.rgb)) darkGreyHits++;
    }
  }
  assert.equal(darkGreyHits, 0, `expected zero grey diagonal fin hits, got ${darkGreyHits}`);

  // Floor 2: 3 separate rectangular gridded glazed bays divided by solid cream piers.
  const f2Bays = [];
  let inBay = false, bayStart = 0;
  for (let u = 0.6; u <= 8.7; u += 0.05) {
    const res = wallCast(u, 6.2);
    assert.ok(res);
    const recessed = res.v < -0.04;
    if (recessed && !inBay) { inBay = true; bayStart = u; }
    else if (!recessed && inBay) { inBay = false; f2Bays.push([bayStart, u - 0.05]); }
  }
  if (inBay) f2Bays.push([bayStart, 8.7]);
  assert.equal(f2Bays.length, 3, `expected 3 separate slatted glazed bays on front-left floor 2, got ${f2Bays.length}`);

  // Tightly spaced fine horizontal pale-white sun slats + recessed glass & white framing.
  const bayMidU = (f2Bays[1][0] + f2Bays[1][1]) / 2;
  const slatYsL = [], slatYsR = [];
  let f2Glass = 0, f2WhiteFrame = 0, f2SlatDepthSum = 0, f2SlatDepthN = 0, f2GlassDepthSum = 0, f2GlassDepthN = 0;
  for (const [uProbe, outList] of [[bayMidU - 0.65, slatYsL], [bayMidU + 0.65, slatYsR]]) {
    let onSlat = false;
    for (let y = 5.02; y <= 7.52; y += 0.02) {
      const res = wallCast(uProbe, y);
      assert.ok(res && res.v < -0.04);
      const isSlat = res.v > -0.25 && isPaleOrWhite(res.rgb);
      if (isSlat && !onSlat) {
        onSlat = true;
        outList.push(y);
        f2SlatDepthSum += res.v;
        f2SlatDepthN++;
      } else if (!isSlat) {
        onSlat = false;
        if (isGlass(res.rgb) && res.v < -0.45) {
          f2Glass++;
          f2GlassDepthSum += res.v;
          f2GlassDepthN++;
        } else if (isWhiteBar(res.rgb) && res.v < -0.40) {
          f2WhiteFrame++;
        }
      }
    }
  }
  assert.ok(slatYsL.length >= 12 && slatYsR.length >= 12,
    `expected tightly spaced fine horizontal slats (>=12), got ${slatYsL.length}/${slatYsR.length}`);
  const alignedHoriz = slatYsL.filter(y => slatYsR.some(w => Math.abs(w - y) < 0.025)).length;
  assert.ok(alignedHoriz / slatYsL.length > 0.85, `sun slats must be horizontal, aligned=${alignedHoriz}/${slatYsL.length}`);
  assert.ok(f2Glass >= 15, `expected gridded glazing visible between fine slats, got ${f2Glass}`);
  assert.ok(f2WhiteFrame >= 3, `expected white framing behind slats, got ${f2WhiteFrame}`);

  // Upper-left bay glazing shaded darker than right bay glazing.
  let leftLum = 0, leftN = 0, rightLum = 0, rightN = 0;
  const leftPaneU = (f2Bays[0][0] + f2Bays[0][1]) / 2;
  const rightPaneU = (f2Bays[2][0] + f2Bays[2][1]) / 2;
  for (let y = 5.1; y <= 6.2; y += 0.025) {
    const rl = wallCast(leftPaneU, y);
    if (rl && isGlass(rl.rgb) && rl.v < -0.45) { leftLum += lumOf(rl.rgb); leftN++; }
    const rr = wallCast(rightPaneU, y);
    if (rr && isGlass(rr.rgb) && rr.v < -0.45) { rightLum += lumOf(rr.rgb); rightN++; }
  }
  assert.ok(leftN >= 6 && rightN >= 6);
  assert.ok(leftLum / leftN < rightLum / rightN, 'upper-left slatted bay should shade darker than right bay');

  // Floor 3 (top row) is smaller (shorter & narrower cream cheeks) and deeper recessed than Floor 2.
  for (const y of [8.75, 11.45]) {
    const sp = wallCast(bayMidU, y);
    assert.ok(sp && sp.v > -0.04 && isCream(sp.rgb), `expected cream spandrel at y=${y}`);
  }
  for (const uCheek of [1.10, 8.20]) {
    const f2Open = wallCast(uCheek, 6.2);
    const f3Cheek = wallCast(uCheek, 10.2);
    assert.ok(f2Open && f2Open.v < -0.04, `floor 2 should span to u=${uCheek}`);
    assert.ok(f3Cheek && f3Cheek.v > -0.04 && isCream(f3Cheek.rgb), `top row should inset with cream cheek at u=${uCheek}`);
  }
  let f3Slats = 0, f3SlatDepthSum = 0, f3Glass = 0, f3GlassDepthSum = 0, f3WhiteFrame = 0;
  let onTopSlat = false;
  for (let y = 9.36; y <= 11.04; y += 0.02) {
    const res = wallCast(bayMidU, y);
    assert.ok(res && res.v < -0.25, `top row should recess deeply, got v=${res?.v}`);
    const isSlat = res.v > -0.55 && isPaleOrWhite(res.rgb);
    if (isSlat && !onTopSlat) { onTopSlat = true; f3Slats++; f3SlatDepthSum += res.v; }
    else if (!isSlat) {
      onTopSlat = false;
      if (isGlass(res.rgb) && res.v < -0.80) { f3Glass++; f3GlassDepthSum += res.v; }
      else if (isWhiteBar(res.rgb) && res.v < -0.75) f3WhiteFrame++;
    }
  }
  assert.ok(f3Slats >= 8 && f3Slats < slatYsL.length);
  assert.ok(f3Glass >= 10 && f3WhiteFrame >= 2);
  assert.ok(f3SlatDepthSum / f3Slats < f2SlatDepthSum / f2SlatDepthN - 0.20);
  assert.ok(f3GlassDepthSum / f3Glass < f2GlassDepthSum / f2GlassDepthN - 0.30);

  // Projecting pale horizontal slab bands framing all 3 floors.
  for (const y of [4.36, 8.20, 12.00]) {
    for (const u of [1.5, 4.6, 8.0]) {
      const band = wallCast(u, y);
      assert.ok(band && band.v > 0.30 && isPaleOrWhite(band.rgb), `expected left slab band at u=${u}, y=${y}`);
    }
  }

  // Ground floor: 2 slender pale columns proud of recessed white-mullioned glass pane grid.
  const colSpans = [];
  let inCol = false, colStart = 0, recGlass = 0, recMullions = 0;
  for (let u = 1.0; u <= 8.3; u += 0.04) {
    const res = wallCast(u, 2.0);
    assert.ok(res);
    const hitCol = res.v > -0.35 && isPaleOrWhite(res.rgb);
    if (hitCol && !inCol) { inCol = true; colStart = u; }
    else if (!hitCol && inCol) { inCol = false; colSpans.push([colStart, u - 0.04]); }
    if (!hitCol) {
      assert.ok(res.v < -0.75, `ground glass must sit recessed behind columns, got v=${res.v}`);
      if (isGlass(res.rgb)) recGlass++;
      if (isWhiteBar(res.rgb)) recMullions++;
    }
  }
  assert.equal(colSpans.length, 2, `expected 2 slender pale columns across 3 front-left bays, found ${colSpans.length}`);
  assert.ok(recGlass > 90 && recMullions >= 8);
  let transoms = 0;
  for (const y of [1.18, 2.18, 3.18]) {
    const res = wallCast(4.65, y);
    if (res && res.v < -0.75 && isWhiteBar(res.rgb)) transoms++;
  }
  assert.equal(transoms, 3, 'expected 3 horizontal white transoms in ground colonnade glass grid');
});

test('SE entrance has green ribbed blade with dark blue medallion, thin flat white marquee, splayed cream piers, stairs, real doors, and aprons', () => {
  const { uCenter, uLeft, uRight, marqueeProjection, bladeFront, doorRecess, stairOuter } = LIBRARY_PLAN.entry;
  const entryCast = (s, y) => castSE(uCenter + s, y, 4.0);

  // Projecting thin flat white marquee at y = 4.22..4.44 reaching v ≈ marqueeProjection (+1.78).
  for (const s of [-4.5, -2.0, 0, 2.0, 4.5]) {
    const m = entryCast(s, 4.35);
    assert.ok(m && m.v > marqueeProjection - 0.08 && isWhiteBar(m.rgb),
      `expected projecting white marquee at s=${s}, got v=${m?.v} rgb=${m?.rgb}`);
  }
  // Thin marquee clears above (y = 5.2 hits solid cream wall at v ≈ 0 outside blade).
  const aboveMarqueeSide = entryCast(3.5, 5.2);
  assert.ok(aboveMarqueeSide && Math.abs(aboveMarqueeSide.v) < 0.08 && isCream(aboveMarqueeSide.rgb));

  // Two symmetric pairs of splayed cream supports beneath the marquee flanking the stairs.
  const scanSupports = y => {
    const spans = [];
    let on = false, st = 0;
    for (let s = -5.1; s <= 5.1; s += 0.04) {
      const res = entryCast(s, y);
      const hitSup = res && res.v > 0.80 && isCream(res.rgb);
      if (hitSup && !on) { on = true; st = s; }
      else if (!hitSup && on) { on = false; spans.push([(st + s - 0.04) / 2, s - 0.04 - st]); }
    }
    return spans;
  };
  const lowSup = scanSupports(0.8);
  const highSup = scanSupports(3.6);
  assert.equal(lowSup.length, 4, `expected 4 splayed cream piers near base, found ${lowSup.length}`);
  assert.equal(highSup.length, 4, `expected 4 splayed cream piers near marquee, found ${highSup.length}`);
  assert.ok(highSup[0][0] > lowSup[0][0] + 0.35 && highSup[1][0] > lowSup[1][0] + 0.35, 'left pair splays inward');
  assert.ok(highSup[2][0] < lowSup[2][0] - 0.35 && highSup[3][0] < lowSup[3][0] - 0.35, 'right pair splays inward');

  // Real recessed double entry doors (libraryEntry) beneath marquee: central green spine, recessed door glass, gold handles, watertight.
  const spine = entryCast(0, 2.0);
  assert.ok(spine && Math.abs(spine.v - doorRecess) < 0.25 && isGreen(spine.rgb),
    `expected central green entry spine recessed at v≈${doorRecess}, got v=${spine?.v} rgb=${spine?.rgb}`);
  let doorGlass = 0, doorHandles = 0;
  const isBrassHandle = ([r, g, b]) => r > 0.85 && g > 0.75 && b < 0.68 && r > g && g > b * 1.35;
  for (let s = -2.2; s <= 2.2; s += 0.08) {
    const res = entryCast(s, 1.25);
    assert.ok(res && res.v < doorRecess + 0.25, `entrance vestibule must stay watertight at s=${s}`);
    if (isGlass(res.rgb)) doorGlass++;
  }
  const scale = LIBRARY_PLAN.entry.width / 11;
  for (const hx of [-1.70, -1.40, 1.40, 1.70]) {
    const res = entryCast(hx * scale, 1.22);
    if (res && Math.abs(res.v - (doorRecess + 0.05)) < 0.06 && isBrassHandle(res.rgb)) doorHandles++;
  }
  assert.ok(doorGlass >= 20, `expected recessed glazed entry doors, got ${doorGlass} glass hits`);
  assert.equal(doorHandles, 4, `expected all 4 golden pull handles on real entry doors, got ${doorHandles}`);

  // Narrower green ribbed blade (y = 4.25..10.50) projecting proud to bladeFront (+1.22).
  const bladeLow = entryCast(0, 4.60);
  const bladeHigh = entryCast(0, 10.35);
  const aboveBlade = entryCast(0, 10.95);
  assert.ok(bladeLow && bladeLow.v > bladeFront - 0.05 && isGreen(bladeLow.rgb));
  assert.ok(bladeHigh && bladeHigh.v > bladeFront - 0.05 && isGreen(bladeHigh.rgb));
  assert.ok(aboveBlade && Math.abs(aboveBlade.v) < 0.08 && isCream(aboveBlade.rgb));
  for (const sSide of [-2.05, 2.05]) {
    const flank = entryCast(sSide, 7.45);
    assert.ok(flank && Math.abs(flank.v) < 0.08 && isCream(flank.rgb),
      `solid cream wall must flank narrowed green blade at s=${sSide}, got v=${flank?.v}`);
  }
  let ribPeaks = 0, ribValleys = 0;
  for (let s = -1.65; s <= 1.65; s += 0.04) {
    const res = entryCast(s, 9.5);
    assert.ok(res && isGreen(res.rgb));
    if (res.v > bladeFront + 0.05) ribPeaks++;
    else if (res.v < bladeFront + 0.03) ribValleys++;
  }
  assert.ok(ribPeaks >= 12 && ribValleys >= 12, `expected alternating green blade ribs, peaks=${ribPeaks} valleys=${ribValleys}`);

  // Round dark blue medallion centered at s = 0, y = 7.45 with subtle gold-green inner detail.
  const cy = 7.45;
  let blueRing = 0, greenOutside = 0;
  for (let i = 0; i < 16; i++) {
    const a = 2 * Math.PI * i / 16;
    const inside = entryCast(0.64 * Math.cos(a), cy + 0.64 * Math.sin(a));
    const outside = entryCast(1.16 * Math.cos(a), cy + 1.16 * Math.sin(a));
    if (inside && isDarkBlue(inside.rgb) && inside.v > bladeFront + 0.12) blueRing++;
    if (outside && isGreen(outside.rgb)) greenOutside++;
  }
  assert.equal(blueRing, 16, 'dark blue medallion must be complete 360° circle');
  assert.equal(greenOutside, 16, 'green blade must surround medallion');
  let innerGold = 0, innerGreen = 0, innerBlue = 0;
  for (let ds = -0.45; ds <= 0.45; ds += 0.045) {
    for (let dy = -0.35; dy <= 0.38; dy += 0.045) {
      if (ds * ds + dy * dy > 0.46 * 0.46) continue;
      const res = entryCast(ds, cy + dy);
      if (!res || res.v < bladeFront + 0.12) continue;
      if (isGold(res.rgb)) innerGold++;
      else if (isGreen(res.rgb)) innerGreen++;
      else if (isDarkBlue(res.rgb)) innerBlue++;
    }
  }
  assert.ok(innerGold >= 8 && innerGreen >= 6 && innerBlue > innerGold + innerGreen);

  // Ground-fitted stairs descend cleanly from floor to grade across v = landingV..stairOuter.
  const stepYs = [];
  for (let i = 0; i < stair.steps; i++) {
    const vMid = stairOuter - (i + 0.5) * stair.run;
    const [wx, wz] = fromUV(uCenter, vMid);
    const ray = new T.Raycaster(new T.Vector3(wx, floor + 2.5, wz), new T.Vector3(0, -1, 0));
    const hit = ray.intersectObject(lib.mesh)[0];
    assert.ok(hit, `missed stair tread ${i + 1} at v=${vMid.toFixed(2)}`);
    stepYs.push(hit.point.y);
  }
  for (let i = 1; i < stepYs.length; i++) {
    assert.ok(stepYs[i] > stepYs[i - 1] + 0.10, `stairs must climb monotonically: ${stepYs.map(n => n.toFixed(3))}`);
  }
  assert.ok(Math.abs(stepYs.at(-1) - floor) < 0.02, 'top tread must meet entrance floor');
  assert.ok(stepYs[0] > stair.gRight && stepYs[0] < stair.gLeft + 0.22,
    `bottom step y=${stepYs[0].toFixed(3)} must fit SE ground (${stair.gLeft.toFixed(3)}..${stair.gRight.toFixed(3)})`);

  // Concrete aprons along front-left wing and stepped-back front-right wing, stopping before lawn.
  const castApron = (u, v) => {
    const [wx, wz] = fromUV(u, v);
    const ray = new T.Raycaster(new T.Vector3(wx, floor + 2.0, wz), new T.Vector3(0, -1, 0));
    const hit = ray.intersectObject(lib.mesh)[0];
    return hit ? { hit, yWorld: hit.point.y, rgb: hitColor(lib.mesh, hit) } : null;
  };
  for (const [u, v] of [[2.0, 0.65], [6.5, 0.65], [24.0, -5.0], [32.0, -5.0]]) {
    const hit = castApron(u, v);
    const [wx, wz] = fromUV(u, v);
    const lift = hit ? hit.yWorld - ground(wx, wz) : -1;
    assert.ok(hit && lift > 0.03 && lift < 0.09 && isConcrete(hit.rgb),
      `expected concrete apron at uv=(${u},${v}), got lift=${lift.toFixed(3)} rgb=${hit?.rgb}`);
  }
  for (const [u, v] of [[2.5, 2.5], [28.0, -1.5]]) {
    assert.equal(castApron(u, v), null, `apron should stop clear of walkway/lawn at uv=(${u},${v})`);
  }
  assert.ok(uLeft < uCenter && uRight > uCenter);
});

test('front-right wing (edge 1) has 3 floors with 4 grouped short inset window sets, white mullions, and slab bands', () => {
  // Cast from v = -2.5 (ahead of stepped-back edge 1 at v ≈ -6.46, clear of edge 3 and lawn palms).
  const wallCast = (u, y) => castSE(u, y, -2.5);

  for (const y of [4.36, 8.20, 12.00]) {
    for (const u of [21.5, 28.0, 34.5]) {
      const band = wallCast(u, y);
      assert.ok(band && band.v > edge1V(u) + 0.25 && isPaleOrWhite(band.rgb),
        `expected right-wing slab band at u=${u}, y=${y}`);
    }
  }

  for (const ySp of [0.95, 3.65, 4.95, 7.55, 8.85, 11.35]) {
    for (const u of [22.5, 28.0, 33.5]) {
      const sp = wallCast(u, ySp);
      assert.ok(sp && sp.v > edge1V(u) - 0.08 && isCream(sp.rgb),
        `short window sets should leave cream spandrel at u=${u}, y=${ySp}`);
    }
  }

  for (const [floorIdx, yMid, yLow, yHigh] of [[1, 2.20, 1.45, 3.15], [2, 6.15, 5.45, 7.05], [3, 9.95, 9.30, 10.85]]) {
    assert.ok(yHigh - yLow <= 1.75, `floor ${floorIdx} window set should be short`);
    const banks = [];
    let inBank = false, bankStart = 0;
    for (let u = uV2 + 0.2; u <= uV1 - 0.2; u += 0.06) {
      const res = wallCast(u, yMid);
      assert.ok(res);
      const isOpening = res.v < edge1V(u) - 0.16 && (isGlass(res.rgb) || isWhiteBar(res.rgb));
      if (isOpening && !inBank) { inBank = true; bankStart = u; }
      else if (!isOpening && inBank) { inBank = false; banks.push([bankStart, u - 0.06]); }
    }
    if (inBank) banks.push([bankStart, uV1 - 0.2]);
    assert.equal(banks.length, 4, `floor ${floorIdx} on front-right wing must have 4 grouped inset window sets, found ${banks.length}`);

    for (const [l, r] of banks) {
      let glassHits = 0, vBarHits = 0, hBarHits = 0;
      for (let u = l + 0.10; u <= r - 0.10; u += 0.05) {
        const res = wallCast(u, yMid);
        assert.ok(res && res.v < edge1V(u) - 0.18, `floor ${floorIdx} window set must inset behind cream wall`);
        if (isGlass(res.rgb)) glassHits++;
        else if (isWhiteBar(res.rgb)) vBarHits++;
      }
      const bankMidU = (l + r) / 2;
      const midV = edge1V(bankMidU);
      for (let y = yLow + 0.10; y <= yHigh - 0.10; y += 0.04) {
        const res = wallCast(bankMidU, y);
        assert.ok(res && res.v < midV - 0.18, `floor ${floorIdx} transom must inset behind cream wall`);
        if (isWhiteBar(res.rgb)) hBarHits++;
      }
      assert.ok(glassHits >= 12, `floor ${floorIdx} bank [${l.toFixed(1)},${r.toFixed(1)}] glass missing`);
      assert.ok(vBarHits >= 2, `floor ${floorIdx} bank missing vertical white mullions`);
      assert.ok(hBarHits >= 1, `floor ${floorIdx} bank missing horizontal white transom`);
    }
  }
});

test('ARIC render buffers match the remodelled street face on a flat forecourt datum', () => {
  const flat = new Block();
  assert.equal(learning({
    block: flat,
    building: aric.building,
    ring: aric.ring,
    axis: aric.axis,
    floor: 10.12,
    bottom: 9,
    ground: () => 10,
  }), true);
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify([flat.positions.map(Math.fround), flat.colors.map(Math.fround), flat.indices]))
    .digest('hex');
  assert.equal(digest, '899503eaaa75836c3284465ab897a22a8a0e41cb82129a0b61d148ecbffe5636');
  assert.equal(flat.positions.length / 3, 7276);
  assert.equal(flat.indices.length / 3, 3632);
  assert.ok(flat.positions.every(Number.isFinite) && flat.colors.every(Number.isFinite));
  const point = i => new T.Vector3().fromArray(flat.positions, 3 * flat.indices[i]);
  for (let i = 0; i < flat.indices.length; i += 3) {
    const a = point(i);
    assert.ok(point(i + 1).sub(a).cross(point(i + 2).sub(a)).length() > 1e-9, `degenerate ARIC triangle ${i / 3}`);
  }
  const heights = flat.positions.filter((_, i) => i % 3 === 1);
  assert.equal(Math.min(...heights), 9);
  assert.ok(Math.abs(Math.max(...heights) - 24.24) < 1e-6);
  const pos = aric.mesh.geometry.attributes.position;
  assert.ok(pos.array.every(Number.isFinite));
  const corners = new Set();
  for (let i = 0; i < pos.count; i++) {
    corners.add(pos.getX(i).toFixed(2) + ',' + pos.getZ(i).toFixed(2));
  }
  for (const [x, z] of aric.building.pts) {
    assert.ok(corners.has(x.toFixed(2) + ',' + z.toFixed(2)), `ARIC missing corner ${x},${z}`);
  }
});
