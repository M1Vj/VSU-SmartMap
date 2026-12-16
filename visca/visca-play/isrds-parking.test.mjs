import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Import isrds-parking.js BEFORE registering any Three.js loader hook to prove
// sites.js / motion.js can import its pure collider data with zero Three.js dependency.
import {
  PARKING_ID,
  PARKING_SURVEY_PTS,
  PARKING_POST_HALF,
  PARKING_POST_LOCAL,
  PARKING_POSTS,
  PARKING_SIGHTLINE,
  parkingLayout,
  parkingPostColliders,
  parkingRoof,
} from './isrds-parking.js';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { contains } from './sites.js';
import { canStand, PLAYER_RADIUS } from './motion.js';
import { campusRoutes } from './paths.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { Block }, { ground }, { isrds }] = await Promise.all([
  import(vendor),
  import('./buildings.js'),
  import('./world.js'),
  import('./isrds.js'),
]);
hooks.deregister();

const parkingBuilding = VSU_BUILDINGS.find((b) => b.id === PARKING_ID);
const isrdsBuilding = VSU_BUILDINGS.find((b) => b.id === 'b-191787000');

function makeSpec(building, block = new Block()) {
  const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const samples = [ground(building.cx, building.cz)];
  let longest = 0;
  let front = 0;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length];
    const len = a.distanceTo(b);
    if (len > longest) {
      longest = len;
      front = i;
    }
    samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
  }
  const bottom = Math.min(...samples) - 1;
  const floor = Math.max(...samples) + 0.12;
  const axis = ring[(front + 1) % ring.length].clone().sub(ring[front]).normalize();
  return { block, building, ring, axis, floor, bottom, ground };
}

function recordFaces(building) {
  const faces = [];
  const block = new Block();
  const origFace = block.face.bind(block);
  block.face = (tint, ...points) => {
    faces.push({ tint, points: points.map((p) => p.slice()) });
    origFace(tint, ...points);
  };
  const spec = makeSpec(building, block);
  const ok = parkingRoof(spec);
  return { ok, block, faces, spec };
}

function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

function polyDist(px, pz, pts) {
  if (contains(pts, px, pz)) return 0;
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    best = Math.min(best, closestPointOnSegment(px, pz, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  }
  return best;
}

test('isrds-parking.js is pure ES module with zero Three.js imports or references', () => {
  const src = readFileSync(new URL('./isrds-parking.js', import.meta.url), 'utf8');
  const code = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/\bimport\b/.test(code), false, 'must have zero imports so physics modules can import pure data');
  assert.equal(/\bTHREE\b|from\s+['"]three['"]/i.test(code), false, 'must not reference Three.js');
});

test('parkingRoof(spec) returns true ONLY for b-1059336711 and leaves other buildings untouched', () => {
  assert.ok(parkingBuilding, 'b-1059336711 exists in VSU_BUILDINGS');
  assert.equal(parkingRoof(null), false);
  assert.equal(parkingRoof(undefined), false);
  assert.equal(parkingRoof({}), false);
  assert.equal(parkingRoof({ building: { id: 'b-191787000' } }), false);

  for (const b of VSU_BUILDINGS) {
    if (b.id === PARKING_ID) continue;
    const dummy = { face() { throw new Error(`should not emit for ${b.id}`); } };
    assert.equal(parkingRoof({ block: dummy, building: b }), false);
  }

  const snapshot = JSON.stringify(VSU_BUILDINGS);
  const { ok, block } = recordFaces(parkingBuilding);
  assert.equal(ok, true);
  assert.ok(block.positions.length > 0);
  assert.equal(JSON.stringify(VSU_BUILDINGS), snapshot, 'must not mutate VSU_BUILDINGS');
});

test('finite buffers, valid indices, zero degenerate triangles, and verbatim 4 survey corners', () => {
  const { ok, block, faces } = recordFaces(parkingBuilding);
  assert.equal(ok, true);

  const mesh = block.mesh(new T.MeshLambertMaterial({ vertexColors: true }));
  const { attributes, index } = mesh.geometry;
  for (const [name, attr] of Object.entries(attributes)) {
    assert.ok(attr.array.every(Number.isFinite), `non-finite ${name}`);
  }
  assert.ok(index.array.every((n) => n >= 0 && n < attributes.position.count), 'index out of range');

  // Check every emitted triangle has non-zero area and unit normals.
  const pos = attributes.position;
  let triCount = 0;
  let minArea = Infinity;
  for (let i = 0; i < index.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(pos, index.getX(i));
    const b = new T.Vector3().fromBufferAttribute(pos, index.getX(i + 1));
    const c = new T.Vector3().fromBufferAttribute(pos, index.getX(i + 2));
    const area = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)).length() / 2;
    assert.ok(area > 1e-6, `degenerate triangle ${i / 3} area=${area}`);
    minArea = Math.min(minArea, area);
    triCount++;
  }
  assert.ok(triCount >= 400 && triCount <= 4000, `reasonable triangle budget: ${triCount}`);

  // Exact geometry.test.mjs contract: all 4 surveyed corners appear verbatim to 2 decimals.
  const vertices = new Set();
  for (let i = 0; i < pos.count; i++) {
    vertices.add(pos.getX(i).toFixed(2) + ',' + pos.getZ(i).toFixed(2));
  }
  for (const [x, z] of parkingBuilding.pts) {
    assert.ok(vertices.has(x.toFixed(2) + ',' + z.toFixed(2)), `missing survey corner ${x},${z}`);
  }
  assert.deepEqual(PARKING_SURVEY_PTS, parkingBuilding.pts);

  // Check Block.face never triggers unintended glass sky-sheen on any face of this open carport.
  const col = new T.Color();
  for (const f of faces) {
    col.set(f.tint);
    const isGlassTint = col.b > col.r * 1.4 && col.g > col.r * 1.25;
    const ys = f.points.map((p) => p[1]);
    const h = Math.max(...ys) - Math.min(...ys);
    assert.equal(isGlassTint && h > 0.35, false, `unintended glass gradient on tint 0x${f.tint.toString(16)} h=${h}`);
  }

  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('grade-hugging concrete slab, full openness (no walls), headroom, and outward winding', () => {
  const { faces } = recordFaces(parkingBuilding);
  const layout = parkingLayout(parkingBuilding.pts);
  const { toUV, posts, ring } = layout;

  const cornerGrades = ring.map(([x, z]) => ground(x, z));
  const maxGrade = Math.max(ground(layout.cx, layout.cz), ...cornerGrades);
  const beamBotY = maxGrade + 2.40;
  const concreteColors = new Set([0xc3beb2, 0xbab5a8, 0x8e8a80]);
  const roofTopColors = new Set([0xcbd4d7, 0xbdc7cb]);
  const roofUnderColors = new Set([0x9ca6ab, 0x929ca1]);
  const whiteBeamColors = new Set([0xf7f5ee, 0xf8f6ef]);

  let concreteTopCount = 0;
  let curbCount = 0;
  let roofTopCount = 0;
  let roofUnderCount = 0;
  let gableFasciaFaces = 0;
  let beamFaces = 0;
  let maxRoofY = -Infinity;

  for (const f of faces) {
    const p0 = f.points[0];
    const p1 = f.points[1];
    const p2 = f.points[2];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1];
    const ny = e1[2] * e2[0] - e1[0] * e2[2];
    const nz = e1[0] * e2[1] - e1[1] * e2[0];
    const nl = Math.hypot(nx, ny, nz) || 1;
    const n = [nx / nl, ny / nl, nz / nl];

    const cx = f.points.reduce((s, p) => s + p[0], 0) / f.points.length;
    const cy = f.points.reduce((s, p) => s + p[1], 0) / f.points.length;
    const cz = f.points.reduce((s, p) => s + p[2], 0) / f.points.length;
    const [cu, cv] = toUV(cx, cz);
    const ys = f.points.map((p) => p[1]);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    maxRoofY = Math.max(maxRoofY, maxY);

    // 1) Concrete pad top hugs terrain at ground + 0.045 and faces strictly UP (+Y).
    if (concreteColors.has(f.tint) && maxY < maxGrade + 0.12) {
      assert.ok(n[1] > 0.96, `concrete top face not upward: ny=${n[1]}`);
      for (const [px, py, pz] of f.points) {
        assert.ok(Math.abs(py - (ground(px, pz) + 0.045)) < 1e-4, 'concrete pad must hug grade');
      }
      concreteTopCount++;
    }

    // 2) Perimeter concrete curbs face strictly outward from carport center.
    if (f.tint === 0xa6a194) {
      const outDot = n[0] * (cx - layout.cx) + n[2] * (cz - layout.cz);
      assert.ok(outDot > 0, `concrete curb facing inward: dot=${outDot}`);
      curbCount++;
    }

    // 3) Fully OPEN beneath the horizontal white beam: NO wall or obstruction
    //    between concrete pad (+0.14 m) and beam soffit (-0.09 m) outside the 4 posts!
    if (maxY > ground(cx, cz) + 0.14 && minY < beamBotY - 0.09) {
      const nearAnyPost = posts.some(
        (post) => Math.abs(cu - post.u) <= post.half + 0.04 && Math.abs(cv - post.v) <= post.half + 0.04,
      );
      assert.ok(
        nearAnyPost,
        `unexpected wall/obstruction in open carport bay at uv=(${cu.toFixed(2)},${cv.toFixed(2)}) y=[${minY.toFixed(2)},${maxY.toFixed(2)}]`,
      );
    }

    // 4) Roof top panels face UP (+Y), underside deck faces DOWN (-Y).
    if (roofTopColors.has(f.tint) && cy > beamBotY + 0.30) {
      assert.ok(n[1] > 0.85, `silver roof top face not upward: ny=${n[1]}`);
      roofTopCount++;
    }
    if (roofUnderColors.has(f.tint)) {
      assert.ok(n[1] < -0.85, `silver roof underside face not downward: ny=${n[1]}`);
      roofUnderCount++;
    }

    // 5) Wide white gable fascia present at both WSW and ENE gable ends (|u| ~ 3.36).
    if (whiteBeamColors.has(f.tint) && Math.abs(Math.abs(cu) - 3.36) < 0.03 && maxY > beamBotY + 0.60) {
      gableFasciaFaces++;
    }
    // 6) Horizontal white beam present around [beamBotY, beamBotY + 0.32].
    if (whiteBeamColors.has(f.tint) && minY >= beamBotY - 0.01 && maxY <= beamBotY + 0.34) {
      beamFaces++;
    }
  }

  assert.ok(concreteTopCount >= 16, `expected jointed concrete grid, got ${concreteTopCount}`);
  assert.ok(curbCount >= 16, `expected perimeter concrete curbs, got ${curbCount}`);
  assert.equal(roofTopCount, 28, '14 silver ribbed sheet strips per slope x 2 slopes');
  assert.equal(roofUnderCount, 28, '14 downward underside roof strips per slope x 2 slopes');
  assert.ok(gableFasciaFaces >= 4, `expected wide white gable fascia on both ends, got ${gableFasciaFaces}`);
  assert.ok(beamFaces >= 8, `expected horizontal white perimeter beams, got ${beamFaces}`);

  // Verify clear headroom >= 2.35 m at every surveyed corner and center.
  for (const [x, z] of [...ring, [layout.cx, layout.cz]]) {
    const headroom = beamBotY - (ground(x, z) + 0.045);
    assert.ok(headroom >= 2.35 && headroom <= 2.95, `unexpected headroom ${headroom.toFixed(3)}m`);
  }

  // Verify compact carport height (~4.0 m above center grade, well below ISRDS ridge ~20.76 m).
  const centerHeight = maxRoofY - ground(layout.cx, layout.cz);
  assert.ok(centerHeight >= 3.6 && centerHeight <= 4.3, `carport ridge height ${centerHeight.toFixed(2)}m`);
});

test('4 square supports have cream upper 1/3 and irregular pale green, teal, ochre lower 2/3 on all faces', () => {
  const { faces } = recordFaces(parkingBuilding);
  const layout = parkingLayout(parkingBuilding.pts);
  const { toUV, posts, ring } = layout;

  const maxGrade = Math.max(ground(layout.cx, layout.cz), ...ring.map(([x, z]) => ground(x, z)));
  const beamBotY = maxGrade + 2.40;
  const paleGreens = new Set([0xa4c59e, 0xb8d4ac, 0x89af86, 0x7da27a]);
  const teals = new Set([0x538f8b, 0x73aba5, 0x417a78, 0x628e88]);
  const ochres = new Set([0xd09c4b, 0xe0b96e, 0xb48039, 0xa88a4a]);
  const allBot = new Set([...paleGreens, ...teals, ...ochres]);

  // Track per-post, per-face botanical counts & color coverage.
  const perPost = posts.map(() => ({
    cream: 0,
    green: 0,
    teal: 0,
    ochre: 0,
    faces: [[], [], [], []],
  }));

  for (const f of faces) {
    const cx = f.points.reduce((s, p) => s + p[0], 0) / f.points.length;
    const cy = f.points.reduce((s, p) => s + p[1], 0) / f.points.length;
    const cz = f.points.reduce((s, p) => s + p[2], 0) / f.points.length;
    const [cu, cv] = toUV(cx, cz);

    const pi = posts.findIndex(
      (post) => Math.abs(cu - post.u) <= post.half + 0.03 && Math.abs(cv - post.v) <= post.half + 0.03,
    );
    if (pi === -1) continue;
    const post = posts[pi];
    const padY = ground(post.x, post.z) + 0.045;
    const shoeTop = padY + 0.075;
    const capBot = beamBotY - 0.07;
    const patternTopY = shoeTop + (capBot - shoeTop) * (2 / 3);

    if (f.tint === 0xf2ead6) perPost[pi].cream++;
    if (!allBot.has(f.tint)) continue;

    // Botanical motifs MUST lie strictly on lower 2/3 (zero motifs in upper 1/3!).
    for (const [, py] of f.points) {
      assert.ok(py >= shoeTop - 1e-4, `botanical motif below shoeTop: ${py} < ${shoeTop}`);
      assert.ok(py <= patternTopY + 1e-4, `botanical motif entered upper 1/3: ${py} > ${patternTopY}`);
    }

    // Botanical motif normal MUST face outward away from the post center.
    const p0 = f.points[0];
    const p1 = f.points[1];
    const p2 = f.points[2];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const nx = e1[1] * e2[2] - e1[2] * e2[1];
    const nz = e1[0] * e2[1] - e1[1] * e2[0];
    const outDot = nx * (cx - post.x) + nz * (cz - post.z);
    assert.ok(outDot > 0, `botanical motif facing inward on post ${pi}`);

    const du = cu - post.u;
    const dv = cv - post.v;
    const fi = Math.abs(du) > Math.abs(dv) ? (du < 0 ? 0 : 2) : (dv < 0 ? 1 : 3);
    perPost[pi].faces[fi].push(`${f.tint.toString(16)}:${(cy - shoeTop).toFixed(2)}`);

    if (paleGreens.has(f.tint)) perPost[pi].green++;
    if (teals.has(f.tint)) perPost[pi].teal++;
    if (ochres.has(f.tint)) perPost[pi].ochre++;
  }

  const faceSignatures = new Set();
  perPost.forEach((stats, pi) => {
    assert.ok(stats.cream >= 4, `post ${pi} missing cream background faces`);
    assert.ok(stats.green >= 16, `post ${pi} needs pale green botanical motifs`);
    assert.ok(stats.teal >= 12, `post ${pi} needs teal botanical motifs`);
    assert.ok(stats.ochre >= 12, `post ${pi} needs ochre botanical motifs`);
    stats.faces.forEach((sig, fi) => {
      assert.ok(sig.length >= 16, `post ${pi} face ${fi} too sparse (${sig.length})`);
      faceSignatures.add(sig.join('|'));
    });
  });
  // Irregular non-cloned pattern: all 16 vertical column faces are distinct.
  assert.equal(faceSignatures.size, 16, 'all 16 column faces should have distinct irregular botanical patterns');
});

test('pure collider exports match rendered posts and allow full walk-through circulation', () => {
  const layout = parkingLayout(parkingBuilding.pts);
  const colliders = parkingPostColliders(parkingBuilding.pts);
  assert.equal(PARKING_POSTS.length, 4);
  assert.equal(colliders.length, 4);
  assert.equal(PARKING_POST_LOCAL.length, 4);
  assert.equal(PARKING_POST_HALF, 0.16);

  // Exported PARKING_POSTS match runtime parkingLayout(building.pts) verbatim.
  for (let i = 0; i < 4; i++) {
    assert.equal(PARKING_POSTS[i].id, colliders[i].id);
    assert.deepEqual(PARKING_POSTS[i].pts, colliders[i].pts);
    // Every post collider corner sits strictly inside the surveyed footprint with >= 0.20 m margin.
    for (const [px, pz] of PARKING_POSTS[i].pts) {
      assert.equal(contains(parkingBuilding.pts, px, pz), true, `post ${i} corner outside survey`);
      for (let e = 0; e < 4; e++) {
        const a = parkingBuilding.pts[e];
        const b = parkingBuilding.pts[(e + 1) % 4];
        const d = closestPointOnSegment(px, pz, a[0], a[1], b[0], b[1]);
        assert.ok(d >= 0.20, `post ${i} corner too close to survey edge ${e}: ${d.toFixed(3)}m`);
      }
    }
  }

  // Simulate player (radius 0.50 m) walking straight through along BOTH centerlines!
  // 1) WSW -> ENE through gable ends (v = 0, u from -4.5 to +4.5)
  for (let u = -4.5; u <= 4.5; u += 0.25) {
    const [wx, wz] = layout.fromUV(u, 0);
    for (const c of colliders) {
      const d = polyDist(wx, wz, c.pts);
      assert.ok(d > PLAYER_RADIUS + 0.90, `gable centerline pinched at u=${u}: dist=${d.toFixed(2)}m`);
    }
  }
  // 2) NNW -> SSE through long side (u = 0, v from -3.5 to +3.5)
  for (let v = -3.5; v <= 3.5; v += 0.25) {
    const [wx, wz] = layout.fromUV(0, v);
    for (const c of colliders) {
      const d = polyDist(wx, wz, c.pts);
      assert.ok(d > PLAYER_RADIUS + 2.20, `side centerline pinched at v=${v}: dist=${d.toFixed(2)}m`);
    }
  }
});

test('coexists cleanly with new isrds.js, keeps ISRDS entrance & forecourt open, and validates sightlines', () => {
  // Build ISRDS and Parking separately to measure exact 3D XZ clearance.
  const isrdsBlock = new Block();
  assert.equal(isrds(makeSpec(isrdsBuilding, isrdsBlock)), true);

  const parkBlock = new Block();
  assert.equal(parkingRoof(makeSpec(parkingBuilding, parkBlock)), true);

  // Express both in ISRDS's UV frame (from isrds.js: edge 1->2 ENE = U, SSE = V).
  const iRing = isrdsBuilding.pts.map(([x, z]) => new T.Vector2(x, z));
  if (T.ShapeUtils.isClockWise(iRing)) iRing.reverse();
  const origin = iRing[1];
  const U = iRing[2].clone().sub(iRing[1]).normalize();
  const V = new T.Vector2(-U.y, U.x);
  const toISRDS = (x, z) => [(x - origin.x) * U.x + (z - origin.y) * U.y, (x - origin.x) * V.x + (z - origin.y) * V.y];

  let pMinU = Infinity;
  let pMaxU = -Infinity;
  let pMinV = Infinity;
  let pMaxV = -Infinity;
  let pMaxY = -Infinity;
  for (let i = 0; i < parkBlock.positions.length; i += 3) {
    const [u, v] = toISRDS(parkBlock.positions[i], parkBlock.positions[i + 2]);
    pMinU = Math.min(pMinU, u);
    pMaxU = Math.max(pMaxU, u);
    pMinV = Math.min(pMinV, v);
    pMaxV = Math.max(pMaxV, v);
    pMaxY = Math.max(pMaxY, parkBlock.positions[i + 1]);
  }

  // Check ZERO overlap between Parking's UV box and every vertex of ISRDS!
  let minClearanceToISRDS = Infinity;
  let isrdsMaxY = -Infinity;
  for (let i = 0; i < isrdsBlock.positions.length; i += 3) {
    const [u, v] = toISRDS(isrdsBlock.positions[i], isrdsBlock.positions[i + 2]);
    isrdsMaxY = Math.max(isrdsMaxY, isrdsBlock.positions[i + 1]);
    const du = u < pMinU ? pMinU - u : u > pMaxU ? u - pMaxU : 0;
    const dv = v < pMinV ? pMinV - v : v > pMaxV ? v - pMaxV : 0;
    minClearanceToISRDS = Math.min(minClearanceToISRDS, Math.hypot(du, dv));
  }
  assert.ok(minClearanceToISRDS >= 1.20, `Parking too close to ISRDS geometry: ${minClearanceToISRDS.toFixed(2)}m`);
  assert.ok(pMaxY < isrdsMaxY - 1.5, `carport ridge (${pMaxY.toFixed(2)}) should sit clearly below ISRDS (${isrdsMaxY.toFixed(2)})`);

  // Verify ISRDS main entrance view [211.39, -65.12, 216.75, -51.8] is completely unobstructed
  // and Parking sits cleanly on the left (+U) of ISRDS.
  const camX = 211.39;
  const camZ = -65.12;
  const tgtX = 216.75;
  const tgtZ = -51.8;
  assert.equal(canStand(camX, camZ), true, 'ISRDS sightline camera point must be standable');
  // Distance from Parking bounding box to the ray from [211.39, -65.12] -> [216.75, -51.8]
  for (const [px, pz] of parkingBuilding.pts) {
    const dRay = closestPointOnSegment(px, pz, camX, camZ, tgtX, tgtZ);
    assert.ok(dRay > 15, `Parking must not block ISRDS entrance sightline (dRay=${dRay.toFixed(2)}m)`);
  }
  assert.ok(pMinU > 26, `Parking must sit well east (left) of ISRDS front entrance (pMinU=${pMinU.toFixed(2)})`);

  // Verify recommended Parking sightline [x, z, tx, tz] & chase camera (7.8 m behind) are open.
  const [sx, sz, tx, tz] = PARKING_SIGHTLINE;
  assert.equal(canStand(sx, sz), true, 'PARKING_SIGHTLINE stand point must be walkable');
  const sl = Math.hypot(tx - sx, tz - sz);
  const chaseX = sx - ((tx - sx) / sl) * 7.8;
  const chaseZ = sz - ((tz - sz) / sl) * 7.8;
  assert.equal(canStand(chaseX, chaseZ), true, 'PARKING_SIGHTLINE chase camera must be walkable');

  // Verify clear of all mapped roads and campusRoutes.
  for (const route of [...VSU_ROADS, ...campusRoutes]) {
    for (let i = 1; i < route.pts.length; i++) {
      const a = route.pts[i - 1];
      const b = route.pts[i];
      for (const [px, pz] of parkingBuilding.pts) {
        const d = closestPointOnSegment(px, pz, a[0], a[1], b[0], b[1]);
        assert.ok(d > 5, `Parking overlaps route ${route.id}: d=${d.toFixed(2)}m`);
      }
    }
  }
});
