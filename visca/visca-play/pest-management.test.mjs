import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS, VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { canStand, move } from './motion.js';
import { directory, pinView, streetView, toMap, tour } from './campus.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});
const [T, { Block }, { ground }, mod] = await Promise.all([
  import(vendor),
  import('./buildings.js'),
  import('./world.js'),
  import('./pest-management.js'),
]);
hooks.deregister();

const { pestManagement, PEST_MANAGEMENT_ID, PEST_MANAGEMENT_FRONTAGE } = mod;

const building = VSU_BUILDINGS.find((b) => b.id === PEST_MANAGEMENT_ID);
assert.ok(building && building.name.includes('Pest Management'), 'b-191786993 present in VSU_BUILDINGS');

const snapshot = () => JSON.stringify([VSU_BUILDINGS, VSU_ROADS]);
const before = snapshot();

// Build spec matching buildings.js Block interface (without constructing full campus).
const ring = building.pts.map(([x, z]) => new T.Vector2(x, z));
if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
const samples = [ground(building.cx, building.cz)];
let longest = 0;
let front = 0;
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
const forbidTemplate = (name) => () => { throw new Error(`template ${name}() must not be called`); };
const handled = pestManagement({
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

// Local (s, d) building frame anchored on edge 10 (ring[10] -> ring[11]):
// +u runs SSE along edge 10; +n runs ENE outward; -n runs WSW outward (primary frontage).
const p10 = ring[10];
const p11 = ring[11];
const len10 = p10.distanceTo(p11);
const ux = (p11.x - p10.x) / len10;
const uz = (p11.y - p10.y) / len10;
const nx = uz;
const nz = -ux;
const fromSD = (s, d) => [p10.x + s * ux + d * nx, p10.y + s * uz + d * nz];
const toSD = (x, z) => {
  const dx = x - p10.x;
  const dz = z - p10.y;
  return [dx * ux + dz * uz, dx * nx + dz * nz];
};

function collectBoxVertices(sMin, sMax, yMin, yMax, dMin, dMax) {
  const pos = mesh.geometry.attributes.position;
  const col = mesh.geometry.attributes.color;
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wy = pos.getY(i);
    const wz = pos.getZ(i);
    const [s, d] = toSD(wx, wz);
    if (s >= sMin && s <= sMax && wy >= yMin && wy <= yMax && d >= dMin && d <= dMax) {
      out.push({ s, y: wy, d, r: col.getX(i), g: col.getY(i), b: col.getZ(i) });
    }
  }
  return out;
}

const isGlass = ({ r, g, b }) => b > r * 1.4 && g > r * 1.25;
const isBurgundy = ({ r, g, b }) => r > 0.04 && r > g * 1.8 && r > b * 1.4;
const isGrass = ({ r, g, b }) => g > 0.14 && g > r * 1.4 && g > b * 1.8;
const isSignGreen = ({ r, g, b }) => g > 0.04 && g > r * 1.8 && g > b * 1.8 && g < 0.15;
const isYellowPlinth = ({ r, g, b }) => r > 0.55 && g > 0.35 && b < 0.12;
const isWhiteLouver = ({ r, g, b }) => r > 0.72 && g > 0.70 && b > 0.62;

test('specialist dispatches strictly for b-191786993, preserves secondary outline isolation, and emits valid geometry', () => {
  assert.equal(handled, true);
  assert.equal(PEST_MANAGEMENT_FRONTAGE, 'wsw');
  assert.equal(snapshot(), before);

  // Secondary outline b-1055662251 and other buildings must remain untouched by pestManagement.
  const secondary = VSU_BUILDINGS.find((b) => b.id === 'b-1055662251');
  assert.ok(secondary, 'secondary outline b-1055662251 present');
  const otherBlock = new Block();
  assert.equal(pestManagement({ block: otherBlock, building: secondary, ring, axis, floor, bottom, ground }), false);
  assert.equal(otherBlock.positions.length, 0);
  assert.equal(pestManagement({ block: otherBlock, building: null }), false);
  assert.equal(directory.find((b) => b.id === 'b-1055662251')?.unmatched, true);

  const { attributes, index } = mesh.geometry;
  assert.ok(index && index.count > 0);
  assert.equal(index.count % 3, 0);
  assert.equal(mesh.matrixAutoUpdate, false);

  for (const attr of Object.values(attributes)) {
    assert.ok(attr.array.every(Number.isFinite), 'non-finite geometry attribute');
  }
  assert.ok(index.array.every((idx) => idx >= 0 && idx < attributes.position.count), 'index out of bounds');

  const pos = attributes.position;
  const vA = new T.Vector3();
  const vB = new T.Vector3();
  const vC = new T.Vector3();
  const tris = index.count / 3;
  for (let i = 0; i < index.count; i += 3) {
    vA.fromBufferAttribute(pos, index.getX(i));
    vB.fromBufferAttribute(pos, index.getX(i + 1));
    vC.fromBufferAttribute(pos, index.getX(i + 2));
    const area = new T.Triangle(vA, vB, vC).getArea();
    assert.ok(area > 1e-6, `degenerate triangle at ${i}: area=${area}`);
  }
  assert.ok(tris > 5000 && tris < 35000, `unexpected triangle count: ${tris}`);
});

test('all 18 surveyed footprint corners remain fixed verbatim and grounded', () => {
  assert.equal(ring.length, 18);
  const pos = mesh.geometry.attributes.position;

  for (let idx = 0; idx < ring.length; idx++) {
    const corner = ring[idx];
    let minD = Infinity;
    let minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - corner.x, pos.getZ(i) - corner.y);
      if (d < minD) minD = d;
      if (d < 0.02) minY = Math.min(minY, pos.getY(i));
    }
    assert.ok(minD < 1e-4, `surveyed corner v${idx} (${corner.x}, ${corner.y}) drifted by ${minD}`);
    const g = ground(corner.x, corner.y);
    assert.ok(minY <= g - 0.5, `corner v${idx} footing minY=${minY.toFixed(2)} not grounded below ${g.toFixed(2)}`);
  }
});

test('primary frontage is flipped 180 deg from ENE to WSW: doors, windows, louvers, clerestories, signage, entrance path, and plants', () => {
  const down = new T.Vector3(0, -1, 0);

  // 1. WSW recessed departmental entrance in Zone 4A (s=45.48..53.56, d=-36.43..-33.78)
  const wswEntranceDoorVerts = collectBoxVertices(46.5, 52.5, 17.0, 20.3, -34.2, -33.4);
  assert.ok(wswEntranceDoorVerts.filter(isGlass).length >= 20, 'expected glazed double doors/sidelights in WSW recessed entrance');
  const wswCanopyBrow = collectBoxVertices(45.3, 53.7, 20.0, 20.8, -37.8, -36.5);
  assert.ok(wswCanopyBrow.filter(isWhiteLouver).length >= 4, 'expected white fascia inlay on WSW entrance canopy brow');

  // Verify recessed entry steps are open underneath the canopy (no mortar skirt blocking the recess)
  const [stepX, stepZ] = fromSD(49.52, -35.85);
  const stepHit = new T.Raycaster(new T.Vector3(stepX, 19.6, stepZ), down).intersectObject(mesh)[0];
  assert.ok(stepHit, 'missing WSW recessed entrance steps');
  assert.ok(
    stepHit.point.y >= ground(stepX, stepZ) + 0.05 && stepHit.point.y <= 17.15,
    `WSW recessed step top ${stepHit.point.y.toFixed(2)} out of expected range`,
  );

  // 2. WSW concrete entrance path connecting recessed entrance to WSW service road (d = -36.5..-47.2)
  for (let d = -37.2; d >= -46.8; d -= 1.6) {
    const [wx, wz] = fromSD(49.52, d);
    if (d <= -38.0) assert.ok(canStand(wx, wz), `WSW entrance path blocked at d=${d.toFixed(1)}`);
    const g = ground(wx, wz);
    const hit = new T.Raycaster(new T.Vector3(wx, g + 2.5, wz), down).intersectObject(mesh)[0];
    assert.ok(hit, `missing WSW entrance path surface at d=${d.toFixed(1)}`);
    const lift = hit.point.y - g;
    assert.ok(lift >= 0.015 && lift <= 0.065, `WSW entrance path lift=${lift.toFixed(4)} at d=${d.toFixed(1)}`);
  }

  // 3. WSW hero windows, deep external white eaves louvers, and WSW-facing roof clerestories
  const wswHero4BWall = collectBoxVertices(22.1, 45.05, 16.5, 19.8, -44.6, -42.9);
  assert.ok(wswHero4BWall.filter(isGlass).length >= 16, 'expected dark window ribbon on WSW Hero Wing 4B');
  assert.ok(
    wswHero4BWall.filter((v) => v.d < -43.8 && isWhiteLouver(v)).length >= 40,
    'expected deep external white eaves louvers projecting WSW on Hero Wing 4B',
  );
  const wswHero4BClere = collectBoxVertices(22.5, 44.6, 20.2, 26.5, -42.5, -30.0);
  assert.ok(wswHero4BClere.filter(isGlass).length >= 12, 'expected WSW-facing roof clerestories on Hero Wing 4B');

  const wswZone3Wall = collectBoxVertices(60.7, 84.05, 20.5, 24.0, -34.8, -33.1);
  assert.ok(wswZone3Wall.filter(isGlass).length >= 16, 'expected dark window ribbon on WSW Zone 3');
  assert.ok(
    wswZone3Wall.filter((v) => v.d < -34.0 && isWhiteLouver(v)).length >= 40,
    'expected external white louvers on WSW Zone 3',
  );

  // 4. WSW wayfinding signage ("DPM / PEST MGMT") facing WSW beside entrance approach
  const wswSignVerts = collectBoxVertices(45.2, 48.0, 14.5, 18.0, -44.7, -43.7);
  assert.ok(wswSignVerts.filter(isSignGreen).length >= 16, 'expected dark green wayfinding slab on WSW side');
  assert.ok(wswSignVerts.filter(isYellowPlinth).length >= 16, 'expected yellow wayfinding plinth on WSW side');
  const wswSignText = wswSignVerts.filter((v) => v.d < -44.28 && v.y > 15.8 && isWhiteLouver(v));
  assert.ok(wswSignText.length >= 40, 'expected raised lettering facing WSW on wayfinding slab');

  // 5. WSW burgundy leafy shrubs & sloped grass verge
  const wswPlantZone = collectBoxVertices(22.0, 84.0, 14.5, 19.5, -46.2, -33.5);
  assert.ok(wswPlantZone.filter(isBurgundy).length >= 200, 'expected burgundy leafy shrubs along WSW frontage');
  assert.ok(wswPlantZone.filter(isGrass).length >= 80, 'expected sloped grass verge along WSW frontage');

  // 6. Opposite ENE side (edge 10, s=0..76.78) must be cleanly cleared of primary front features
  const eneExteriorVerts = collectBoxVertices(0.0, 76.78, 16.0, 26.5, 0.45, 3.0);
  assert.equal(eneExteriorVerts.filter(isSignGreen).length, 0, 'wayfinding slab must not remain on ENE side');
  assert.equal(eneExteriorVerts.filter(isBurgundy).length, 0, 'burgundy shrubs must not remain on ENE side');
  assert.equal(eneExteriorVerts.filter(isGrass).length, 0, 'sloped grass verge must not remain on ENE side');
  assert.equal(eneExteriorVerts.filter(isWhiteLouver).length, 0, 'deep front white eaves louvers must not remain on ENE side');

  const eneWallGlazing = collectBoxVertices(0.5, 76.7, 17.5, 25.5, -0.30, 0.25);
  assert.equal(eneWallGlazing.filter(isGlass).length, 0, 'front window ribbon must not remain on ENE rear wall');

  // Old ENE recessed entrance bay (s=68.2..76.7) must now be a closed rear wall with no approach apron outside
  const [eneApronX, eneApronZ] = fromSD(72.5, 1.0);
  const eneApronHit = new T.Raycaster(new T.Vector3(eneApronX, ground(eneApronX, eneApronZ) + 2.5, eneApronZ), down).intersectObject(mesh)[0];
  assert.equal(eneApronHit, undefined, 'old ENE entrance approach apron must be removed');

  const [eneWallProbeX, eneWallProbeZ] = fromSD(72.5, 2.0);
  const eneWallHit = new T.Raycaster(
    new T.Vector3(eneWallProbeX, 23.2, eneWallProbeZ),
    new T.Vector3(-nx, 0, -nz),
  ).intersectObject(mesh)[0];
  assert.ok(eneWallHit, 'expected closed ENE rear wall at Zone 1D');
  const [, hitD] = toSD(eneWallHit.point.x, eneWallHit.point.z);
  assert.ok(hitD >= -0.35 && hitD <= 0.15, `expected solid ENE rear wall near d=0, got d=${hitD.toFixed(2)}`);
});

test('DPM tour camera and walkable approach are aligned to the WSW frontage and SmartMap pin stays intact', () => {
  const dpm = tour.find((b) => b.id === PEST_MANAGEMENT_ID);
  assert.ok(dpm, 'DPM present in campus tour');

  const sv = streetView(dpm);
  assert.ok(canStand(sv.x, sv.z), 'DPM streetView camera must be walkable');

  const [camS, camD] = toSD(sv.x, sv.z);
  const [tgtS, tgtD] = toSD(sv.tx, sv.tz);
  assert.ok(camD < -45, `DPM camera must stand on WSW side (d < -45), got d=${camD.toFixed(2)}`);
  assert.ok(tgtD > camD + 10, `DPM camera must look ENE toward WSW facade (tgtD=${tgtD.toFixed(2)}, camD=${camD.toFixed(2)})`);
  assert.ok(tgtS >= 44 && tgtS <= 54, `DPM camera target should frame WSW recessed entrance bay, got s=${tgtS.toFixed(2)}`);

  // Unit look direction must point predominantly ENE (+n, opposite the old ENE->WSW bearing)
  const dx = sv.tx - sv.x;
  const dz = sv.tz - sv.z;
  const len = Math.hypot(dx, dz);
  const dotENE = (dx * nx + dz * nz) / len;
  assert.ok(dotENE > 0.85, `DPM camera look direction must face WSW frontage (dotENE=${dotENE.toFixed(3)})`);

  // Walk with real movement from the WSW camera viewpoint to the WSW entrance apron (s=49.52, d=-38.6)
  const [apronX, apronZ] = fromSD(49.52, -38.6);
  const p = { x: sv.x, z: sv.z, vx: 0, vz: 0, yaw: 0, air: 0, vy: 0 };
  for (let i = 0; i < 400 && Math.hypot(p.x - apronX, p.z - apronZ) > 0.35; i++) {
    const d = Math.hypot(apronX - p.x, apronZ - p.z);
    move(p, { x: (apronX - p.x) / d, z: (apronZ - p.z) / d }, 1 / 60);
  }
  assert.ok(
    Math.hypot(p.x - apronX, p.z - apronZ) <= 0.36,
    `walkable WSW approach blocked before entrance apron (remaining=${Math.hypot(p.x - apronX, p.z - apronZ).toFixed(2)} m)`,
  );

  // Published SmartMap DPM pin still resolves unambiguously to b-191786993
  const { lat, lng } = toMap({ x: 194.1, z: -202.6 });
  assert.equal(pinView(lat, lng, 'Department of Pest Management', 'DPM')?.id, PEST_MANAGEMENT_ID);
});
