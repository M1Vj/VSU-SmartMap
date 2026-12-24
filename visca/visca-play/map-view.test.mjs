import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(name, ctx, next) {
    return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
  },
});

const [T, { ground }, { floorAt, buildCampusWorld }, {
  makeMapView,
  createMapCamera,
  COMPACT_VIEWPORT_MAX_SHORT_PX,
  COMPACT_RENDER_QUALITY_TIERS,
  RENDER_QUALITY_TIERS,
  WIDE_VIEW_LOD_THRESHOLDS,
  COMPACT_MID_LOD_THRESHOLDS,
  isCompactViewport,
  resolveViewportRenderProfile,
  resolveWideViewLod,
  resolveCompactMidLod,
  computeSettledPixelRatio,
  computeAdaptivePixelRatio,
  createQualityGovernor,
}, { plantGeometry, crown }, { rainTree }, { createMapFoliage }] = await Promise.all([
  import(vendor),
  import('./world.js'),
  import('./view.js'),
  import('./map-view.js'),
  import('./grove.js'),
  import('./rain-tree.js'),
  import('./map-foliage.js'),
]);
hooks.deregister();

function makeStubRenderer() {
  const calls = {
    pixelRatio: [],
    sizes: [],
    renders: 0,
    shadowUpdates: 0,
    disposed: 0,
    contextLost: 0,
  };
  let lastScene = null;
  let lastCamera = null;
  const renderer = {
    shadowMap: {
      enabled: false,
      type: null,
      autoUpdate: true,
      needsUpdate: false,
    },
    setPixelRatio(r) { calls.pixelRatio.push(r); },
    setSize(w, h, updateStyle) { calls.sizes.push([w, h, updateStyle]); },
    render(scene, camera) {
      calls.renders++;
      lastScene = scene;
      lastCamera = camera;
      if (this.shadowMap.needsUpdate) {
        calls.shadowUpdates++;
        this.shadowMap.needsUpdate = false;
      }
    },
    dispose() { calls.disposed++; },
    forceContextLoss() { calls.contextLost++; },
  };
  return {
    renderer,
    calls,
    get scene() { return lastScene; },
    get camera() { return lastCamera; },
  };
}

test('tilt=0 matches Leaflet north-up orthographic plan view accurately across sloped terrain', () => {
  const rig = createMapCamera(floorAt, ground);
  const W = 900, H = 600, mpp = 0.8;
  const cx = 240, cz = -40;
  rig.setSize(W, H);
  const st = rig.update({ x: cx, z: cz, mpp, bearing: 0, tilt: 0 });

  assert.equal(st.perspective, 0);
  assert.equal(st.fogDensity, 0);
  assert.equal(st.skyVisible, false);
  assert.equal(rig.camera.isOrthographicCamera, true);

  // Focus center stays exact regardless of lift in orthographic plan view.
  const c0 = rig.project(cx, cz, 0);
  const c2 = rig.project(cx, cz, 2);
  assert.ok(c0 && c2);
  assert.ok(Math.abs(c0[0] - W / 2) < 1e-6);
  assert.ok(Math.abs(c0[1] - H / 2) < 1e-6);
  assert.ok(Math.abs(c2[0] - W / 2) < 1e-6);
  assert.ok(Math.abs(c2[1] - H / 2) < 1e-6);

  // +X = East (+px), -Z = North (-py), +Z = South (+py) with exact mpp scale across elevation changes.
  for (const [dx, dz] of [[120, 0], [-180, 0], [0, -100], [0, 140], [160, -90], [-110, 115]]) {
    const pt = rig.project(cx + dx, cz + dz, 2);
    assert.ok(pt, `expected on-screen point for offset ${dx},${dz}`);
    assert.ok(Math.abs(pt[0] - (W / 2 + dx / mpp)) < 1e-5, `east px mismatch for ${dx},${dz}`);
    assert.ok(Math.abs(pt[1] - (H / 2 + dz / mpp)) < 1e-5, `south py mismatch for ${dx},${dz}`);

    const back = rig.unproject(pt[0], pt[1]);
    assert.ok(back);
    assert.ok(Math.hypot(back.x - (cx + dx), back.z - (cz + dz)) < 1e-5);
  }

  // Offscreen points return null.
  assert.equal(rig.project(cx + W * mpp, cz, 2), null);
  assert.equal(rig.project(cx, cz - H * mpp, 2), null);
});

test('bearing rotation and project/unproject roundtrip hold across plan, blended, and oblique tilts', () => {
  const rig = createMapCamera(floorAt, ground);
  const W = 800, H = 600;
  rig.setSize(W, H);

  const cx = 180, cz = -20;
  const bearings = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.73, -2.15];
  const tilts = [0, 0.18, 0.55, 1.08];

  for (const bearing of bearings) {
    const fx = Math.sin(bearing), fz = -Math.cos(bearing); // screen-up world dir
    const rx = Math.cos(bearing), rz = Math.sin(bearing);  // screen-right world dir

    for (const tilt of tilts) {
      const mpp = tilt === 0 ? 0.5 : 0.35;
      rig.update({ x: cx, z: cz, mpp, bearing, tilt });

      // Focus always hits exact canvas center and unprojects back to focus.
      const centerPx = rig.project(cx, cz, 0);
      assert.ok(centerPx);
      assert.ok(Math.abs(centerPx[0] - W / 2) < 1e-4, `center X drift b=${bearing} t=${tilt}`);
      assert.ok(Math.abs(centerPx[1] - H / 2) < 1e-4, `center Y drift b=${bearing} t=${tilt}`);

      const centerHit = rig.unproject(W / 2, H / 2);
      assert.ok(centerHit);
      assert.ok(Math.hypot(centerHit.x - cx, centerHit.z - cz) < 0.05, `center unproject b=${bearing} t=${tilt}`);

      // Stepping along bearing moves UP (-py); stepping along right moves RIGHT (+px).
      const aheadPx = rig.project(cx + fx * 30, cz + fz * 30, 0);
      const rightPx = rig.project(cx + rx * 30, cz + rz * 30, 0);
      assert.ok(aheadPx && rightPx);
      assert.ok(aheadPx[1] < H / 2 - 5, `ahead should be up (-py) b=${bearing} t=${tilt}`);
      assert.ok(Math.abs(aheadPx[0] - W / 2) < 1.5, `ahead should stay centered horizontally b=${bearing} t=${tilt}`);
      assert.ok(rightPx[0] > W / 2 + 5, `right should be +px b=${bearing} t=${tilt}`);

      // Horizontal mpp at focus stays accurate.
      const rightHit = rig.unproject(W / 2 + 60, H / 2);
      assert.ok(rightHit);
      const rightBack = rig.project(rightHit.x, rightHit.z, 0);
      assert.ok(rightBack);
      assert.ok(Math.abs(rightBack[0] - (W / 2 + 60)) < 0.15);
      assert.ok(Math.abs(rightBack[1] - H / 2) < 0.15);

      // Default lift=2 (including omitted lift arg) is visibly elevated above lift=0 in oblique view.
      if (tilt >= 0.5) {
        const lifted = rig.project(cx, cz, 2);
        const liftedDefault = rig.project(cx, cz);
        assert.ok(lifted && liftedDefault);
        assert.deepEqual(liftedDefault, lifted);
        assert.ok(lifted[1] < centerPx[1] - 0.5, 'lift=2 should project higher on screen than lift=0');
      }
    }
  }

  // Skyward / non-finite unproject and project inputs fail safely with null.
  rig.update({ x: cx, z: cz, mpp: 0.35, bearing: 0, tilt: 1.08 });
  assert.equal(rig.unproject(W / 2, -H * 4), null);
  assert.equal(rig.unproject(NaN, H / 2), null);
  assert.equal(rig.project(NaN, cz, 2), null);
});

test('continuous ortho-to-perspective transition is smooth, avoids huge sky, and prevents ground clipping', () => {
  const rig = createMapCamera(floorAt, ground);
  const W = 390, H = 844; // portrait phone viewport
  rig.setSize(W, H);

  // Sweep tilt smoothly at campus scale and ensure no jumps in projected landmark position or fog.
  let prevPx = null;
  let prevFog = -1;
  for (let i = 0; i <= 36; i++) {
    const tilt = (1.08 * i) / 36;
    const st = rig.update({ x: 250, z: 40, mpp: 1.4, bearing: 0.4, tilt });
    const px = rig.project(300, -40, 2);
    assert.ok(px, `landmark should stay on screen at tilt=${tilt}`);
    if (prevPx) {
      const jump = Math.hypot(px[0] - prevPx[0], px[1] - prevPx[1]);
      assert.ok(jump < 14, `smooth transition exceeded step budget: ${jump.toFixed(2)}px at tilt=${tilt}`);
    }
    assert.ok(st.fogDensity >= prevFog - 1e-9, 'fog density should ramp smoothly with tilt');
    prevPx = px;
    prevFog = st.fogDensity;
  }

  // Full campus at high aerial oblique view must NOT be fogged out (< 5% fog at focus).
  const aerial = rig.update({ x: 100, z: 0, mpp: 1.8, bearing: 0, tilt: 1.08 });
  const fogFactorAtFocus = 1 - Math.exp(-((aerial.fogDensity * aerial.distance) ** 2));
  assert.ok(fogFactorAtFocus < 0.05, `campus fogged out at focus: ${(fogFactorAtFocus * 100).toFixed(1)}%`);
  assert.ok(aerial.far >= 18000, `far plane too short for aerial campus: ${aerial.far}`);

  // Top edge of viewport even at max tilt=1.08 stays below horizontal (no huge sky dominating view).
  const topOrigin = new T.Vector3(0, 1, -1).unproject(rig.camera);
  const topFar = new T.Vector3(0, 1, 1).unproject(rig.camera);
  const topDir = topFar.sub(topOrigin).normalize();
  assert.ok(topDir.y < -0.05, `top viewport ray should stay below horizon, got dy=${topDir.y}`);

  // Steep eastern hillside looking seaward at close scale must never clip underground.
  const steep = rig.update({ x: 1200, z: 0, mpp: 0.06, bearing: -Math.PI / 2, tilt: 1.08, player: { x: 1200, z: 0, yaw: 0, speed: 0, air: 0 } });
  const camGround = Math.max(ground(rig.camera.position.x, rig.camera.position.z), floorAt(rig.camera.position.x, rig.camera.position.z));
  assert.ok(rig.camera.position.y >= camGround + 1.5, `camera clipped ground: camY=${rig.camera.position.y} vs ground=${camGround}`);
  assert.ok(steep.near > 0 && steep.near < steep.distance * 0.2);
  const steepCenter = rig.project(1200, 0, 0);
  assert.ok(steepCenter && Math.hypot(steepCenter[0] - W / 2, steepCenter[1] - H / 2) < 1e-3);
});

test('makeMapView reuses rich Visca 3D world without game clutter, renders carabao+ring, resizes stably, and disposes cleanly', () => {
  assert.equal(makeMapView.length, 2);

  // Already-aborted signal returns inert handle.
  const dead = new AbortController();
  dead.abort();
  const inert = makeMapView({ clientWidth: 400, clientHeight: 300 }, dead.signal);
  assert.equal(inert.project(0, 0, 2), null);
  assert.equal(inert.unproject(200, 150), null);
  inert.render({ x: 0, z: 0, mpp: 1, bearing: 0, tilt: 0, dt: 0.016, time: 0, player: null });
  inert.dispose();

  const stub = makeStubRenderer();
  const canvas = { clientWidth: 800, clientHeight: 600, width: 800, height: 600 };
  const ac = new AbortController();
  const view = makeMapView(canvas, ac.signal, { renderer: stub.renderer });

  assert.equal(typeof view.resize, 'function');
  assert.equal(typeof view.render, 'function');
  assert.equal(typeof view.project, 'function');
  assert.equal(typeof view.unproject, 'function');
  assert.equal(typeof view.dispose, 'function');
  assert.equal(stub.calls.sizes.length, 1);
  assert.deepEqual(stub.calls.sizes[0], [800, 600, false]);

  // Redundant resize is a no-op (resize stability).
  view.resize();
  assert.equal(stub.calls.sizes.length, 1);

  // 1) High aerial browse frame (player = null).
  view.render({ x: 240, z: 20, mpp: 1.5, bearing: 0, tilt: 0, dt: 0.016, time: 1.0, player: null });
  assert.equal(stub.calls.renders, 1);
  assert.equal(stub.calls.shadowUpdates, 1);

  const scene = stub.scene;
  for (const name of ['Visca hillside and beach', 'Visca roads, walks and athletic ovals', 'Visca research plots and ponds']) {
    assert.ok(scene.getObjectByName(name)?.isMesh, `desktop keeps one mesh for ${name}`);
  }
  assert.ok(scene.getObjectByName('Camotes Sea'), 'should reuse real Camotes Sea');
  assert.ok(scene.getObjectByName('Upper Avenue rain trees'), 'should reuse real rain trees');
  assert.ok(!scene.getObjectByName('map-player-location-ring'), 'no player ring created while player=null');
  const butterflies = scene.getObjectByName('scenery:butterflies');
  if (butterflies) assert.equal(butterflies.visible, false, 'game butterflies should stay hidden in map view');
  const ovalProps = scene.getObjectByName('Athletic Oval');
  if (ovalProps) assert.equal(ovalProps.visible, false, 'game finish/podium props should stay hidden in map view');

  // High aerial hides micro-detail (bloom/fern) while keeping rain-tree canopies visible.
  const upperCanopy = scene.getObjectByName('Upper Avenue rain trees');
  assert.equal(upperCanopy.visible, true);
  assert.equal(scene.getObjectByName('Lower Campus median (location inferred)').visible, true,
    'the map still shows the planted median beyond its street-level draw distance');
  const microCell = scene.getObjectByName('scenery:bloom|0|0')
    || scene.children.find(c => c.name === 'scenery')?.children.find(c => /^scenery:(bloom|fern)\|/.test(c.name));
  if (microCell) assert.equal(microCell.visible, false, 'micro-detail should be culled at aerial mpp=1.5');

  // Small pan does not thrash shadow map re-renders.
  view.render({ x: 245, z: 22, mpp: 1.5, bearing: 0.2, tilt: 0.3, dt: 0.016, time: 1.016, player: null });
  assert.equal(stub.calls.shadowUpdates, 1, 'small pan should keep cached shadow map');

  // 2) Close walk frame with Viscan carabao avatar + small location ring + accuracy halo.
  view.render({
    x: 24,
    z: -10,
    mpp: 0.04,
    bearing: 0.5,
    tilt: 0.85,
    dt: 0.016,
    time: 2.0,
    player: { x: 24, z: -10, yaw: 1.25, speed: 4.5, air: 0, accuracy: 8 },
  });
  const ring = scene.getObjectByName('map-player-location-ring');
  assert.ok(ring, 'location ring should spawn when player is present');
  assert.equal(ring.visible, true);
  assert.ok(Math.abs(ring.position.y - (floorAt(24, -10) + 0.085)) < 1e-4);

  // Verify player carabao avatar is grounded and uses game yaw convention.
  const avatarGroup = scene.children.find(c => c.isGroup && c.getObjectByName('body') && c.getObjectByName('head'));
  assert.ok(avatarGroup, 'existing Viscan carabao avatar should be in scene');
  assert.equal(avatarGroup.visible, true);
  assert.ok(Math.abs(avatarGroup.rotation.y - 1.25) < 1e-6, 'initial yaw should snap cleanly');
  assert.ok(Math.abs(avatarGroup.position.y - (floorAt(24, -10) + 0.06)) < 1e-4);

  // Close zoom switches shadow tier and enables close micro-detail.
  assert.ok(stub.calls.shadowUpdates >= 2, 'switching from aerial to close walk should adapt shadow frustum');

  // Clearing player hides avatar & ring cleanly.
  view.render({ x: 24, z: -10, mpp: 0.1, bearing: 0.5, tilt: 0.4, dt: 0.016, time: 2.02, player: null });
  assert.equal(avatarGroup.visible, false);
  assert.equal(ring.visible, false);

  // Canvas resize updates projection immediately.
  canvas.clientWidth = 1024;
  canvas.clientHeight = 512;
  view.resize();
  assert.deepEqual(stub.calls.sizes.at(-1), [1024, 512, false]);
  const resizedCenter = view.project(24, -10, 0);
  assert.ok(resizedCenter);
  assert.ok(Math.abs(resizedCenter[0] - 512) < 1e-3);
  assert.ok(Math.abs(resizedCenter[1] - 256) < 1e-3);

  // Abort signal triggers clean idempotent disposal.
  ac.abort();
  assert.equal(stub.calls.disposed, 1);
  view.dispose();
  assert.equal(stub.calls.disposed, 1, 'dispose must be idempotent');
  assert.equal(view.project(24, -10, 2), null);
  assert.equal(view.unproject(512, 256), null);
  const rendersBefore = stub.calls.renders;
  view.render({ x: 24, z: -10, mpp: 0.5, bearing: 0, tilt: 0, dt: 0.016, time: 3, player: null });
  assert.equal(stub.calls.renders, rendersBefore, 'render after dispose must be a no-op');
});

test('perf-pure: computeAdaptivePixelRatio enforces settled full DPR and quantized interactive pixel budgets', () => {
  assert.equal(computeSettledPixelRatio(2), 1.5);
  assert.equal(computeSettledPixelRatio(1), 1);
  assert.equal(computeSettledPixelRatio(undefined), 1);
  assert.equal(computeSettledPixelRatio(0), 1);

  // Absent or false interacting always returns exact settled DPR.
  assert.equal(computeAdaptivePixelRatio({ width: 1920, height: 1080, nativeDpr: 2 }), 1.5);
  assert.equal(computeAdaptivePixelRatio({ width: 1920, height: 1080, nativeDpr: 2, interacting: false, perfTier: 2 }), 1.5);

  // Interactive pixel budgets cut fill-rate substantially across desktop & mobile viewports and step monotonically by tier.
  const viewports = [
    { width: 1920, height: 1080, nativeDpr: 2 },
    { width: 1440, height: 900, nativeDpr: 2 },
    { width: 1280, height: 720, nativeDpr: 1 },
    { width: 390, height: 844, nativeDpr: 3 },
    { width: 800, height: 600, nativeDpr: 1 },
  ];
  for (const vp of viewports) {
    const settled = computeSettledPixelRatio(vp.nativeDpr);
    const t0 = computeAdaptivePixelRatio({ ...vp, interacting: true, perfTier: 0 });
    const t1 = computeAdaptivePixelRatio({ ...vp, interacting: true, perfTier: 1 });
    const t2 = computeAdaptivePixelRatio({ ...vp, interacting: true, perfTier: 2 });

    assert.ok(t0 < settled, `tier 0 should reduce DPR below settled for ${vp.width}x${vp.height}`);
    assert.ok(t1 <= t0 && t2 <= t1, `tiers must be monotonically non-increasing for ${vp.width}x${vp.height}`);
    assert.ok(t2 >= Math.min(settled, RENDER_QUALITY_TIERS[2].minDpr));
    // Verify 1/16 quantization avoids fractional jitter.
    assert.equal(Math.round(t0 * 16) / 16, t0);
    assert.equal(Math.round(t1 * 16) / 16, t1);
    assert.equal(Math.round(t2 * 16) / 16, t2);
  }

  // Desktop 1080p Retina interactive pixel count stays near or below ~1.05M vs 4.67M settled (>4x savings).
  const hdTier0 = computeAdaptivePixelRatio({ width: 1920, height: 1080, nativeDpr: 2, interacting: true, perfTier: 0 });
  const hdPixels = Math.floor(1920 * hdTier0) * Math.floor(1080 * hdTier0);
  assert.ok(hdPixels <= 1_050_000, `expected <=1.05M interactive pixels on 1080p, got ${hdPixels}`);

  // Sub-1 native DPR stays safely clamped.
  assert.equal(computeAdaptivePixelRatio({ width: 800, height: 600, nativeDpr: 0.5, interacting: true, perfTier: 2 }), 0.5);
});

test('perf-pure: createQualityGovernor adapts to sustained lag, ignores GC spikes, and avoids oscillation', () => {
  const gov = createQualityGovernor();
  assert.equal(gov.tier, 0);

  // First interactive frame after idle ignores stale dtMs when renderMs is fast.
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 90, renderMs: 4 }), 0);

  // Single 80ms GC spike during smooth 16ms frames must not downgrade.
  for (let i = 0; i < 6; i++) gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 3 });
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 80, renderMs: 3 }), 0);
  for (let i = 0; i < 6; i++) assert.equal(gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 3 }), 0);

  // Sustained slow frames (including 100ms clamped lag) step tier 0 -> 1 -> 2.
  let tier = 0;
  for (let i = 0; i < 20; i++) {
    tier = gov.recordFrame({ interacting: true, dtMs: 100, renderMs: 38 });
  }
  assert.equal(tier, 2, 'sustained severe lag should reach tier 2');

  // Deadband frames (20ms at tier 2, where upgrade threshold is <24ms but tier 1->0 is <17ms):
  // Recovering from tier 2 to tier 1 takes sustained fast frames + cooldown, then holds steady at 20ms.
  for (let i = 0; i < 30; i++) {
    tier = gov.recordFrame({ interacting: true, dtMs: 20, renderMs: 4 });
  }
  assert.equal(tier, 1, 'should step up to tier 1 after sustained cooldown');
  for (let i = 0; i < 40; i++) {
    tier = gov.recordFrame({ interacting: true, dtMs: 20, renderMs: 4 });
  }
  assert.equal(tier, 1, '20ms sits in hysteresis deadband between 17ms and 24ms without oscillating');

  // Settling preserves learned tier without resetting to 0.
  assert.equal(gov.recordFrame({ interacting: false, dtMs: 16, renderMs: 4 }), 1);

  // Sustained fast 12ms frames eventually recover tier 1 -> 0.
  for (let i = 0; i < 40; i++) {
    tier = gov.recordFrame({ interacting: true, dtMs: 12, renderMs: 2 });
  }
  assert.equal(tier, 0, 'sustained fast frames should recover to tier 0');
});

test('perf-pure: createMapCamera caches identical poses and computes viewProjInverse lazily without projection drift', () => {
  let floorSamples = 0;
  let groundSamples = 0;
  const flatFloor = (x, z) => { floorSamples++; return 4 + 0.01 * x; };
  const flatGround = (x, z) => { groundSamples++; return 4 + 0.01 * x; };
  const rig = createMapCamera(flatFloor, flatGround);
  rig.setSize(900, 600);

  const pose = { x: 120, z: -30, mpp: 0.4, bearing: 0.5, tilt: 0.7 };
  rig.update(pose);
  const samplesAfterFirst = floorSamples + groundSamples;
  assert.ok(samplesAfterFirst > 0);

  // Repeated update with identical pose is an O(1) cache hit (0 extra terrain samples).
  rig.update(pose);
  rig.update({ ...pose });
  assert.equal(floorSamples + groundSamples, samplesAfterFirst, 'identical camera pose should skip recomputation');

  // Project and lazy unproject roundtrip accurately.
  const pt = rig.project(120, -30, 0);
  assert.ok(pt && Math.hypot(pt[0] - 450, pt[1] - 300) < 1e-4);
  const back = rig.unproject(pt[0], pt[1]);
  assert.ok(back && Math.hypot(back.x - 120, back.z - (-30)) < 0.05);

  // Resizing invalidates pose cache and lazy inverse cleanly.
  rig.setSize(600, 400);
  rig.update(pose);
  const ptResized = rig.project(120, -30, 0);
  assert.ok(ptResized && Math.hypot(ptResized[0] - 300, ptResized[1] - 200) < 1e-4);
  const backResized = rig.unproject(ptResized[0], ptResized[1]);
  assert.ok(backResized && Math.hypot(backResized.x - 120, backResized.z - (-30)) < 0.05);
});

test('perf-pure: makeMapView honors frame.interacting, adaptive budget, shadow deferral, immediate settle, and CSS coordinate stability', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
  try {
    const stub = makeStubRenderer();
    const canvas = { clientWidth: 1440, clientHeight: 900, width: 1440, height: 900 };
    const ac = new AbortController();

    // Lightweight stub world: zero heavy campus geometry build.
    const makeCell = (name, x, z, radius) => ({
      name,
      boundingSphere: { center: { x, z }, radius },
      visible: true,
    });
    const bloomCell = makeCell('scenery:bloom|0|0', 24, -10, 12);
    const shrubCell = makeCell('scenery:shrub|0|0', 24, -10, 12);
    const treeCell = makeCell('scenery:acacia|0|0', 24, -10, 18);
    const stubWorld = {
      world: { update() {} },
      scenery: { update() {}, dispose() {} },
      places: { update() {} },
      trees: { update() {}, dispose() {} },
      cells: [bloomCell, shrubCell, treeCell],
    };

    let fakeClock = 0;
    let simulatedRenderMs = 4;
    const origRender = stub.renderer.render.bind(stub.renderer);
    stub.renderer.render = (scene, camera) => {
      fakeClock += simulatedRenderMs;
      origRender(scene, camera);
    };

    const view = makeMapView(canvas, ac.signal, {
      renderer: stub.renderer,
      world: stubWorld,
      now: () => fakeClock,
    });

    // Init uses full settled DPR (1.5) and logical CSS size [1440, 900, false].
    assert.deepEqual(stub.calls.pixelRatio, [1.5]);
    assert.deepEqual(stub.calls.sizes, [[1440, 900, false]]);

    // 1) Frame with interacting omitted -> full quality, immediate shadow bake, all close cells visible.
    view.render({ x: 24, z: -10, mpp: 0.25, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.1, player: null });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5);
    assert.equal(stub.calls.shadowUpdates, 1);
    assert.equal(bloomCell.visible, true);
    assert.equal(shrubCell.visible, true);
    assert.equal(treeCell.visible, true);
    assert.equal(stub.scene.matrixWorldAutoUpdate, false, 'static scene graph walk disabled per frame');

    const settledCenter = view.project(24, -10, 0);
    assert.ok(settledCenter && Math.hypot(settledCenter[0] - 720, settledCenter[1] - 450) < 1e-3);

    // 2) Interactive gesture -> drops to quantized interactive pixel budget once, defers shadows, hides micro blooms, keeps trees.
    const sizesBeforeInteract = stub.calls.sizes.length;
    const expectedTier0Dpr = computeAdaptivePixelRatio({
      width: 1440,
      height: 900,
      nativeDpr: 2,
      interacting: true,
      perfTier: 0,
    });
    for (let i = 0; i < 8; i++) {
      view.render({
        x: 24 + i * 35,
        z: -10 + i * 20,
        mpp: 0.25 + i * 0.1,
        bearing: 0.2,
        tilt: 0.5,
        dt: 0.016,
        time: 0.2 + i * 0.016,
        player: null,
        interacting: true,
      });
    }
    assert.equal(stub.calls.pixelRatio.at(-1), expectedTier0Dpr, 'should apply interactive pixel budget');
    assert.equal(stub.calls.pixelRatio.length, 2, 'steady interactive frames must not reallocate repeatedly');
    assert.equal(stub.calls.sizes.length, sizesBeforeInteract, 'DPR-only change must not call redundant setSize or mutate CSS');
    assert.equal(stub.calls.shadowUpdates, 1, 'shadow map rebakes must be deferred while interacting');
    assert.equal(bloomCell.visible, false, 'micro blooms hidden while interacting');
    assert.equal(treeCell.visible, true, 'trees stay visible while interacting');

    // Projection coordinates stay strictly in CSS pixels (1440x900) despite reduced internal DPR.
    const lastX = 24 + 7 * 35;
    const lastZ = -10 + 7 * 20;
    const interactiveCenter = view.project(lastX, lastZ, 0);
    assert.ok(interactiveCenter);
    assert.ok(Math.hypot(interactiveCenter[0] - 720, interactiveCenter[1] - 450) < 1e-3, 'CSS projection must not drift');
    const unprojCenter = view.unproject(720, 450);
    assert.ok(unprojCenter && Math.hypot(unprojCenter.x - lastX, unprojCenter.z - lastZ) < 0.05);

    // 3) Immediate settle (interacting: false) -> immediately restores full DPR, rebakes deferred shadow, restores micro cells.
    view.render({
      x: 24,
      z: -10,
      mpp: 0.25,
      bearing: 0.2,
      tilt: 0.5,
      dt: 0.016,
      time: 0.5,
      player: null,
      interacting: false,
    });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5, 'settled frame restores full DPR immediately');
    assert.equal(stub.calls.shadowUpdates, 1, 'returning within cached shadow tile reuses cached shadows');
    assert.equal(bloomCell.visible, true, 'micro blooms restored immediately on settle');
    assert.equal(shrubCell.visible, true, 'understory restored immediately on settle');

    // Moving far while interacting and then settling far triggers immediate shadow rebake on the settled frame.
    view.render({ x: 360, z: 220, mpp: 0.25, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.6, player: null, interacting: true });
    assert.equal(stub.calls.shadowUpdates, 1, 'far interactive pan still defers shadow pass');
    view.render({ x: 360, z: 220, mpp: 0.25, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.65, player: null, interacting: false });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5);
    assert.equal(stub.calls.shadowUpdates, 2, 'settled far pose immediately rebakes shadow map');

    // 4) Slow device simulation -> adaptive controller steps down internal pixel budget further while interacting, then restores on settle.
    simulatedRenderMs = 42;
    const expectedTier1Dpr = computeAdaptivePixelRatio({
      width: 1440,
      height: 900,
      nativeDpr: 2,
      interacting: true,
      perfTier: 1,
    });
    for (let i = 0; i < 6; i++) {
      view.render({
        x: 360 + i * 5,
        z: 220,
        mpp: 0.25,
        bearing: 0,
        tilt: 0.4,
        dt: 0.045,
        time: 0.7 + i * 0.045,
        player: null,
        interacting: true,
      });
    }
    assert.ok(stub.calls.pixelRatio.at(-1) <= expectedTier1Dpr, 'slow device should adapt to lower interactive DPR tier');
    assert.ok(stub.calls.pixelRatio.at(-1) < expectedTier0Dpr);

    // Settling after slow-device interaction still immediately restores full settled quality.
    simulatedRenderMs = 4;
    view.render({ x: 385, z: 220, mpp: 0.25, bearing: 0, tilt: 0.4, dt: 0.016, time: 1.0, player: null, interacting: false });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5);

    ac.abort();
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('perf-pure: resolveWideViewLod applies conservative enter/exit hysteresis above regular aerial zoom', () => {
  assert.ok(WIDE_VIEW_LOD_THRESHOLDS.exitMpp > 1.5);
  assert.ok(WIDE_VIEW_LOD_THRESHOLDS.enterMpp > WIDE_VIEW_LOD_THRESHOLDS.exitMpp);

  // Close, regular, and standard aerial views stay full fidelity regardless of prior state.
  for (const mpp of [0.06, 0.32, 0.6, 1.4, 1.5]) {
    assert.equal(resolveWideViewLod(mpp, false), false, `expected inactive at mpp=${mpp}`);
    assert.equal(resolveWideViewLod(mpp, true), false, `expected exit at mpp=${mpp}`);
  }

  // Hysteresis band stays stable in both directions (no oscillation during wheel bursts).
  const midMpp = (WIDE_VIEW_LOD_THRESHOLDS.exitMpp + WIDE_VIEW_LOD_THRESHOLDS.enterMpp) * 0.5;
  assert.equal(resolveWideViewLod(midMpp, false), false);
  assert.equal(resolveWideViewLod(midMpp, true), true);

  // Very wide views activate conservatively.
  assert.equal(resolveWideViewLod(WIDE_VIEW_LOD_THRESHOLDS.enterMpp, false), true);
  assert.equal(resolveWideViewLod(2.5, false), true);
  assert.equal(resolveWideViewLod(6.0, false), true);

  // Invalid inputs fail safe to false.
  assert.equal(resolveWideViewLod(0, true), false);
  assert.equal(resolveWideViewLod(-2, true), false);
  assert.equal(resolveWideViewLod(NaN, true), false);
});

test('perf-pure: createQualityGovernor accounts for worker waitMs and >250ms stalls, resists single spikes, and backs off oscillation', () => {
  const gov = createQualityGovernor();

  // Warm up with smooth frames.
  for (let i = 0; i < 6; i++) gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4 });
  assert.equal(gov.tier, 0);

  // Single 467ms rAF/worker spike must NOT downgrade.
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 467, renderMs: 4, waitMs: 467 }), 0);
  for (let i = 0; i < 4; i++) assert.equal(gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4 }), 0);

  // Multi-second stale pause (>2000ms) is ignored.
  for (let i = 0; i < 5; i++) {
    assert.equal(gov.recordFrame({ interacting: true, dtMs: 5000, renderMs: 4, waitMs: 5000 }), 0);
  }

  // Two consecutive severe worker waits (313ms, even when renderMs=4 and dtMs=16) step down immediately.
  gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 });
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 }), 1);

  // First recovery from tier 1 -> 0 takes standard 30-frame cooldown.
  for (let i = 0; i < 30; i++) gov.recordFrame({ interacting: true, dtMs: 12, renderMs: 2 });
  assert.equal(gov.tier, 0, 'first clean recovery should succeed in 30 frames');

  // Bouncing back down to tier 1 respects downgrade cooldown and activates oscillation backoff.
  gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 });
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 }), 0, 'downgrade cooldown prevents immediate post-upgrade flip');
  gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 });
  assert.equal(gov.recordFrame({ interacting: true, dtMs: 16, renderMs: 4, waitMs: 313 }), 1);

  for (let i = 0; i < 35; i++) gov.recordFrame({ interacting: true, dtMs: 12, renderMs: 2 });
  assert.equal(gov.tier, 1, 'oscillation backoff must hold tier 1 past the base 30-frame cooldown');

  for (let i = 0; i < 30; i++) gov.recordFrame({ interacting: true, dtMs: 12, renderMs: 2 });
  assert.equal(gov.tier, 0, 'sustained fast frames eventually recover even after backoff');
});

test('perf-pure: makeMapView optimizes very wide settled views conservatively while preserving idle full DPR and regular/close zoom fidelity', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
  try {
    const stub = makeStubRenderer();
    const canvas = { clientWidth: 1280, clientHeight: 720, width: 1280, height: 720 };
    const ac = new AbortController();

    let treeMesh;
    let origTreeGeo;
    let buildingMesh;
    let fullBuildingIndexCount = 0;
    let streetlightMetal;
    let streetlightGlass;
    let chainLink;
    let nets;
    let paving;

    const buildStubWorld = (scene) => {
      // 1) Tiny instanced tree cell with a high-poly-ish sphere so low-poly proxy swap is observable.
      origTreeGeo = new T.IcosahedronGeometry(1, 2);
      const treeMat = new T.MeshLambertMaterial({ color: 0x4f8a42 });
      treeMesh = new T.InstancedMesh(origTreeGeo, treeMat, 2);
      treeMesh.name = 'scenery:blob|0|0';
      const m = new T.Matrix4();
      treeMesh.setMatrixAt(0, m.makeTranslation(24, 0, -10));
      treeMesh.setMatrixAt(1, m.makeTranslation(40, 0, -5));
      treeMesh.instanceMatrix.needsUpdate = true;
      treeMesh.computeBoundingSphere();
      scene.add(treeMesh);

      // 2) Tiny 'Visca buildings' mesh with large structural walls/roof + tiny subpixel trim triangles.
      const positions = [];
      const indices = [];
      const addQuad = (a, b, c, d) => {
        const base = positions.length / 3;
        positions.push(...a, ...b, ...c, ...d);
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      };
      // Structural roof + walls (kept in TIER_COARSE)
      addQuad([0, 8, 0], [20, 8, 0], [20, 8, 12], [0, 8, 12]);
      addQuad([0, 0, 12], [20, 0, 12], [20, 8, 12], [0, 8, 12]);
      addQuad([0, 0, 0], [0, 8, 0], [20, 8, 0], [20, 0, 0]);
      // 60 tiny subpixel mullions (0.04m wide x 0.08m tall -> dropped in TIER_COARSE)
      for (let i = 0; i < 60; i++) {
        const x0 = 0.5 + i * 0.25;
        addQuad([x0, 2, 12.02], [x0 + 0.04, 2, 12.02], [x0 + 0.04, 2.08, 12.02], [x0, 2.08, 12.02]);
      }
      const bGeo = new T.BufferGeometry();
      bGeo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      bGeo.setIndex(indices);
      bGeo.computeBoundingSphere();
      fullBuildingIndexCount = indices.length;
      buildingMesh = new T.Mesh(bGeo, new T.MeshLambertMaterial({ color: 0xe7e1d3 }));
      buildingMesh.name = 'Stub Hall';
      const bGroup = new T.Group();
      bGroup.name = 'Visca buildings';
      bGroup.add(buildingMesh);
      scene.add(bGroup);

      // 3) Strictly subpixel thin meshes vs broad surface mesh.
      const tinyGeo = new T.BufferGeometry();
      tinyGeo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
      const tinyMat = new T.MeshBasicMaterial();
      streetlightMetal = new T.Mesh(tinyGeo, tinyMat);
      streetlightMetal.name = 'Streetlights metalwork & solar';
      streetlightGlass = new T.Mesh(tinyGeo, tinyMat);
      streetlightGlass.name = 'Streetlights frosted diffusers';
      chainLink = new T.Mesh(tinyGeo, tinyMat);
      chainLink.name = 'Upper courts chain-link';
      nets = new T.Mesh(tinyGeo, tinyMat);
      nets.name = 'Upper courts nets';
      paving = new T.Mesh(tinyGeo, tinyMat);
      paving.name = 'Upper courts paving';
      scene.add(streetlightMetal, streetlightGlass, chainLink, nets, paving);

      return {
        world: { update() {} },
        scenery: { update() {}, dispose() {} },
        places: { update() {} },
        trees: { update() {}, dispose() {} },
        cells: [treeMesh],
      };
    };

    const view = makeMapView(canvas, ac.signal, {
      renderer: stub.renderer,
      world: buildStubWorld,
    });

    // 1) Regular settled zoom (mpp=0.6 and mpp=1.5): full DPR, full foliage, full buildings, all subpixel props visible.
    for (const mpp of [0.6, 1.5]) {
      view.render({ x: 24, z: -10, mpp, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.1, player: null, interacting: false });
      assert.equal(stub.calls.pixelRatio.at(-1), 1.5);
      assert.equal(treeMesh.geometry, origTreeGeo, `regular zoom mpp=${mpp} must keep full foliage`);
      assert.equal(buildingMesh.geometry.drawRange.count, Infinity, `regular zoom mpp=${mpp} must keep full building detail`);
      assert.equal(streetlightMetal.visible, true);
      assert.equal(streetlightGlass.visible, true);
      assert.equal(chainLink.visible, true);
      assert.equal(nets.visible, true);
      assert.equal(paving.visible, true);
    }

    // 2) Very wide settled view (mpp=2.2): keeps FULL idle DPR (1.5) while conservatively trimming subpixel geometry.
    view.render({ x: 24, z: -10, mpp: 2.2, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.2, player: null, interacting: false });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5, 'wide settled view must keep full idle DPR');
    assert.notEqual(treeMesh.geometry, origTreeGeo, 'wide settled view should use low-poly tree proxy');
    assert.ok(
      treeMesh.geometry.attributes.position.count < origTreeGeo.attributes.position.count,
      'low-poly tree proxy should have strictly fewer vertices than original',
    );
    assert.ok(
      buildingMesh.geometry.drawRange.count < fullBuildingIndexCount && buildingMesh.geometry.drawRange.count >= 18,
      'wide settled view should drop subpixel mullions while keeping structural roof/walls',
    );
    assert.equal(streetlightMetal.visible, false);
    assert.equal(streetlightGlass.visible, false);
    assert.equal(chainLink.visible, false);
    assert.equal(nets.visible, false);
    assert.equal(paving.visible, true, 'broad ground/court paving must remain visible at wide zoom');

    // Projection remains exact at wide zoom.
    const wideCenter = view.project(24, -10, 0);
    assert.ok(wideCenter && Math.hypot(wideCenter[0] - 640, wideCenter[1] - 360) < 1e-3);

    // 3) Hysteresis band (mpp=1.65 settled) holds wide LOD without popping; zooming to 1.5 restores full fidelity.
    view.render({ x: 24, z: -10, mpp: 1.65, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.3, player: null, interacting: false });
    assert.notEqual(treeMesh.geometry, origTreeGeo);
    assert.equal(streetlightMetal.visible, false);

    view.render({ x: 24, z: -10, mpp: 1.5, bearing: 0, tilt: 0.4, dt: 0.016, time: 0.4, player: null, interacting: false });
    assert.equal(treeMesh.geometry, origTreeGeo, 'zooming back to regular aerial restores full foliage immediately');
    assert.equal(buildingMesh.geometry.drawRange.count, Infinity, 'zooming back restores full building drawRange');
    assert.equal(streetlightMetal.visible, true);
    assert.equal(chainLink.visible, true);
    assert.equal(nets.visible, true);

    ac.abort();
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('perf-pure: makeMapView accounts for worker transfer wait, stabilizes shadows across zoom/pan bursts, and avoids double resize on repeated entry', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
  try {
    const stub = makeStubRenderer();
    const canvas = { clientWidth: 1440, clientHeight: 900, width: 1440, height: 900 };
    const ac = new AbortController();
    const stubWorld = {
      world: { update() {} },
      scenery: { update() {}, dispose() {} },
      places: { update() {} },
      trees: { update() {}, dispose() {} },
      cells: [],
    };

    let fakeClock = 0;
    const origRender = stub.renderer.render.bind(stub.renderer);
    stub.renderer.render = (scene, camera) => {
      // Simulate fast WebGL command submission (4ms CPU) while actual GPU wait happens externally.
      fakeClock += 4;
      origRender(scene, camera);
    };

    const view = makeMapView(canvas, ac.signal, {
      renderer: stub.renderer,
      world: stubWorld,
      now: () => fakeClock,
    });

    const tier0Dpr = computeAdaptivePixelRatio({
      width: 1440,
      height: 900,
      nativeDpr: 2,
      interacting: true,
      perfTier: 0,
    });
    const tier1Dpr = computeAdaptivePixelRatio({
      width: 1440,
      height: 900,
      nativeDpr: 2,
      interacting: true,
      perfTier: 1,
    });

    // 1) Slow sporadic wheel clicks (90ms user pause between clicks, non-coalesced simDelta=16ms) must NOT falsely downgrade.
    let simTime = 0.1;
    for (let i = 0; i < 6; i++) {
      fakeClock += 90;
      simTime += 0.016;
      view.render({ x: 24, z: -10, mpp: 2.2, bearing: 0, tilt: 0.4, dt: 0.016, time: simTime, player: null, interacting: true });
    }
    assert.equal(stub.calls.pixelRatio.at(-1), tier0Dpr, 'sporadic user pauses must not downgrade quality tier');

    // 2) Worker transferToImageBitmap() stall: 4ms CPU render + 309ms external GPU flush wait with coalesced main-thread frames.
    for (let i = 0; i < 3; i++) {
      fakeClock += 309;
      simTime += 0.288;
      view.render({ x: 24 + i * 20, z: -10, mpp: 2.2, bearing: 0, tilt: 0.4, dt: 0.016, time: simTime, player: null, interacting: true });
    }
    assert.ok(
      stub.calls.pixelRatio.at(-1) <= tier1Dpr,
      `worker wait accounting should downgrade tier (got ${stub.calls.pixelRatio.at(-1)} vs ${tier1Dpr})`,
    );

    // 3) Wide-view shadow stability: settling and panning 220m at wide zoom reuses cached 480m shadow tier without rebake.
    view.render({ x: 24, z: -10, mpp: 2.2, bearing: 0, tilt: 0.4, dt: 0.016, time: simTime + 0.016, player: null, interacting: false });
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5, 'settled frame restores full DPR');
    const wideShadowCount = stub.calls.shadowUpdates;
    view.render({ x: 244, z: -10, mpp: 2.2, bearing: 0, tilt: 0.4, dt: 0.016, time: simTime + 0.2, player: null, interacting: false });
    assert.equal(stub.calls.shadowUpdates, wideShadowCount, 'moderate pan at wide zoom must not rebake 480m shadow map');

    // Close walk zoom reaches tier 0 (48m frustum) cleanly and does not oscillate on minor zoom-out.
    view.render({ x: 24, z: -10, mpp: 0.04, bearing: 0, tilt: 0.8, dt: 0.016, time: simTime + 0.4, player: null, interacting: false });
    const closeShadowCount = stub.calls.shadowUpdates;
    assert.ok(closeShadowCount > wideShadowCount, 'close walk zoom should update shadow frustum');
    const sun = stub.scene.children.find(c => c.isDirectionalLight);
    assert.equal(sun.castShadow, true, 'sun.castShadow stays constant to avoid shader recompilation');
    assert.equal(sun.shadow.camera.right, 48, 'close walk zoom should reach tier 0 (48m) shadow frustum');

    view.render({ x: 24, z: -10, mpp: 0.06, bearing: 0, tilt: 0.8, dt: 0.016, time: simTime + 0.6, player: null, interacting: false });
    assert.equal(stub.calls.shadowUpdates, closeShadowCount, 'minor zoom-out within hysteresis band must not rebake shadows');

    // 4) Repeated entry after exit (resetPlayer -> worker resize -> first interactive frame) avoids settled->interactive double resize.
    view.resetPlayer();
    const dprCallsBeforeReentry = stub.calls.pixelRatio.length;
    const sizeCallsBeforeReentry = stub.calls.sizes.length;
    canvas.clientWidth = 1280;
    canvas.clientHeight = 720;
    view.resize();
    view.render({ x: 24, z: -10, mpp: 1.4, bearing: 0, tilt: 0.3, dt: 0, time: 0, player: null, interacting: true });

    const expectedReentryDpr = computeAdaptivePixelRatio({
      width: 1280,
      height: 720,
      nativeDpr: 2,
      interacting: true,
      perfTier: 1,
    });
    assert.equal(stub.calls.pixelRatio.length - dprCallsBeforeReentry, 1, 're-entry resize+render must set DPR only once');
    assert.equal(stub.calls.sizes.length - sizeCallsBeforeReentry, 1, 're-entry resize+render must call setSize only once');
    assert.equal(stub.calls.pixelRatio.at(-1), expectedReentryDpr, 're-entry preserves adapted perf tier without bouncing to settled DPR');

    ac.abort();
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('perf-pure: narrow CSS viewport profile and compact interactive pixel budgets cut 410x710 DPR 2.25 GPU budgets while leaving desktop unchanged', () => {
  assert.equal(COMPACT_VIEWPORT_MAX_SHORT_PX, 500);
  assert.equal(COMPACT_RENDER_QUALITY_TIERS.length, RENDER_QUALITY_TIERS.length);

  // Portrait and landscape phones classify as compact; unmeasured 1x1 and desktop stay standard.
  assert.equal(isCompactViewport(410, 710), true);
  assert.equal(isCompactViewport(710, 410), true);
  assert.equal(isCompactViewport(390, 844), true);
  assert.equal(isCompactViewport(1, 1), false);
  assert.equal(isCompactViewport(800, 600), false);
  assert.equal(isCompactViewport(1024, 512), false);
  assert.equal(isCompactViewport(1440, 900), false);

  const phoneProfile = resolveViewportRenderProfile({ width: 410, height: 710, nativeDpr: 2.25 });
  assert.deepEqual(phoneProfile, {
    compact: true,
    antialias: false,
    shadows: false,
    shadowMapSize: 0,
    shadowMapType: T.BasicShadowMap,
  });

  const landscapePhoneProfile = resolveViewportRenderProfile({ width: 710, height: 410, nativeDpr: 2.25 });
  assert.deepEqual(landscapePhoneProfile, phoneProfile);

  // Low-DPI compact viewport keeps antialias while still disabling mobile shadow map cost.
  const lowDpiCompact = resolveViewportRenderProfile({ width: 410, height: 710, nativeDpr: 1 });
  assert.equal(lowDpiCompact.compact, true);
  assert.equal(lowDpiCompact.antialias, true);
  assert.equal(lowDpiCompact.shadows, false);
  assert.equal(lowDpiCompact.shadowMapSize, 0);
  assert.equal(lowDpiCompact.shadowMapType, T.BasicShadowMap);

  // Desktop profile stays full quality.
  const desktopProfile = resolveViewportRenderProfile({ width: 1440, height: 900, nativeDpr: 2 });
  assert.deepEqual(desktopProfile, {
    compact: false,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    shadowMapType: T.PCFSoftShadowMap,
  });

  // Compact mid-zoom LOD hysteresis stays strictly above close walk (0.14) and close-mid (0.35).
  assert.ok(COMPACT_MID_LOD_THRESHOLDS.exitMpp > 0.35);
  assert.ok(COMPACT_MID_LOD_THRESHOLDS.enterMpp > COMPACT_MID_LOD_THRESHOLDS.exitMpp);
  assert.equal(resolveCompactMidLod(0.14, true), false);
  assert.equal(resolveCompactMidLod(0.35, true), false);
  assert.equal(resolveCompactMidLod(0.5, false), false);
  assert.equal(resolveCompactMidLod(0.5, true), true);
  assert.equal(resolveCompactMidLod(0.6, false), true);
  assert.equal(resolveCompactMidLod(2.3, false), true);
  assert.equal(resolveCompactMidLod(NaN, true), false);

  // 410x710 DPR 2.25: settled stays 1.5 (654,975 px), interactive tiers cut fill-rate >55% vs 1.125/0.9375/0.75.
  const settledDpr = computeAdaptivePixelRatio({ width: 410, height: 710, nativeDpr: 2.25, interacting: false });
  assert.equal(settledDpr, 1.5);
  assert.equal(Math.floor(410 * settledDpr) * Math.floor(710 * settledDpr), 654_975);

  const t0 = computeAdaptivePixelRatio({ width: 410, height: 710, nativeDpr: 2.25, interacting: true, perfTier: 0 });
  const t1 = computeAdaptivePixelRatio({ width: 410, height: 710, nativeDpr: 2.25, interacting: true, perfTier: 1 });
  const t2 = computeAdaptivePixelRatio({ width: 410, height: 710, nativeDpr: 2.25, interacting: true, perfTier: 2 });
  assert.equal(t0, 0.75);
  assert.equal(t1, 0.625);
  assert.equal(t2, 0.5);

  const px0 = Math.floor(410 * t0) * Math.floor(710 * t0);
  const px1 = Math.floor(410 * t1) * Math.floor(710 * t1);
  const px2 = Math.floor(410 * t2) * Math.floor(710 * t2);
  assert.equal(px0, 163_324);
  assert.equal(px1, 113_408);
  assert.equal(px2, 72_775);
  assert.ok(px0 < 367_878 * 0.5, `expected >50% tier 0 pixel reduction at 410x710, got ${px0}`);
  assert.ok(px1 < px0 && px2 < px1);
});

test('perf-pure: makeMapView applies phone-specific shadow, LOD, culling, and resume budgets at 410x710 DPR 2.25 while preserving silhouette, close clarity, projection, and idle/desktop fidelity', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2.25, configurable: true, writable: true });

  function buildFixtureWorld(scene) {
    const mkInst = (name, x, z, radius, castShadow = true) => {
      const geo = new T.IcosahedronGeometry(1, 2);
      const mesh = new T.InstancedMesh(geo, new T.MeshLambertMaterial({ color: 0x4f8a42 }), 4);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      const m = new T.Matrix4();
      for (let i = 0; i < 4; i++) mesh.setMatrixAt(i, m.makeTranslation(x + i * 2, 0, z));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = new T.Sphere(new T.Vector3(x, 0, z), radius);
      scene.add(mesh);
      return mesh;
    };

    const blobNear = mkInst('scenery:blob|0|0', 24, -10, 40, true);
    const blobFar = mkInst('scenery:blob|far|0', 900, -10, 40, true);
    const blobRidge = mkInst('scenery:blob|ridge|0', 2400, -10, 40, true);
    const trunkNear = mkInst('scenery:trunk|0|0', 24, -10, 40, true);
    const palmCrown = mkInst('scenery:palmCrown|0|0', 30, -10, 30, true);
    const palmTrunk = mkInst('scenery:palmTrunkA|0|0', 30, -10, 30, true);
    const shrubNear = mkInst('scenery:shrub|0|0', 24, -10, 20, true);
    const shadowNear = mkInst('scenery:shadow|0|0', 24, -10, 20, false);
    const bloomNear = mkInst('scenery:bloom|0|0', 24, -10, 15, false);
    const fernNear = mkInst('scenery:fern|0|0', 24, -10, 15, true);
    const origBlobGeo = blobNear.geometry;

    const positions = [];
    const indices = [];
    const addQuad = (a, b, c, d) => {
      const base = positions.length / 3;
      positions.push(...a, ...b, ...c, ...d);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    // Structural roof + walls (18 indices)
    addQuad([0, 8, 0], [20, 8, 0], [20, 8, 12], [0, 8, 12]);
    addQuad([0, 0, 12], [20, 0, 12], [20, 8, 12], [0, 8, 12]);
    addQuad([0, 0, 0], [0, 8, 0], [20, 8, 0], [20, 0, 0]);
    // Medium architectural trim (240 indices)
    for (let i = 0; i < 40; i++) {
      addQuad([i * 0.4, 2, 12.01], [i * 0.4 + 0.3, 2, 12.01], [i * 0.4 + 0.3, 2.35, 12.01], [i * 0.4, 2.35, 12.01]);
    }
    // Fine subpixel mullions (360 indices)
    for (let i = 0; i < 60; i++) {
      addQuad([i * 0.25, 4, 12.02], [i * 0.25 + 0.04, 4, 12.02], [i * 0.25 + 0.04, 4.08, 12.02], [i * 0.25, 4.08, 12.02]);
    }
    const bGeo = new T.BufferGeometry();
    bGeo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    bGeo.setIndex(indices);
    bGeo.computeBoundingSphere();
    const buildingMesh = new T.Mesh(bGeo, new T.MeshLambertMaterial({ color: 0xe7e1d3 }));
    buildingMesh.name = 'Stub Hall';
    buildingMesh.castShadow = true;
    buildingMesh.receiveShadow = true;
    const bGroup = new T.Group();
    bGroup.name = 'Visca buildings';
    bGroup.add(buildingMesh);
    // The base geometry is outside the view, but its instance is at the origin.
    const annex = new T.InstancedMesh(new T.BoxGeometry(), buildingMesh.material, 1);
    annex.position.x = 100000;
    annex.setMatrixAt(0, new T.Matrix4().makeTranslation(-100000, 0, 0));
    bGroup.add(annex);
    scene.add(bGroup);

    const tinyGeo = new T.BufferGeometry();
    tinyGeo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    tinyGeo.computeBoundingSphere();
    const streetlightMetal = new T.Mesh(tinyGeo, new T.MeshBasicMaterial());
    streetlightMetal.name = 'Streetlights metalwork & solar';
    streetlightMetal.castShadow = true;
    const chainLink = new T.Mesh(tinyGeo, new T.MeshBasicMaterial());
    chainLink.name = 'Upper courts chain-link';
    const rainCrown = new T.Mesh(tinyGeo, new T.MeshLambertMaterial());
    rainCrown.name = 'Upper Avenue rain trees';
    rainCrown.castShadow = true;
    const rainShadow = new T.Mesh(tinyGeo, new T.MeshBasicMaterial());
    rainShadow.name = 'Upper Avenue contact shadows';
    const gateWhite = new T.Mesh(tinyGeo, new T.MeshLambertMaterial());
    gateWhite.name = 'scenery:gate:white';
    const gateIron = new T.Mesh(tinyGeo, new T.MeshLambertMaterial());
    gateIron.name = 'scenery:gate:iron';
    scene.add(streetlightMetal, chainLink, rainCrown, rainShadow, gateWhite, gateIron);

    const cells = [
      blobNear, blobFar, blobRidge, trunkNear, palmCrown, palmTrunk,
      shrubNear, shadowNear, bloomNear, fernNear,
    ];
    return {
      world: { update() {} },
      scenery: { update() {}, dispose() {} },
      places: { update() {} },
      trees: {
        update() {
          rainCrown.visible = true;
          rainShadow.visible = true;
        },
        dispose() {},
      },
      cells,
      refs: {
        blobNear, blobFar, blobRidge, trunkNear, palmCrown, palmTrunk,
        shrubNear, shadowNear, bloomNear, fernNear, origBlobGeo,
        buildingMesh, annex, fullBuildingIndexCount: indices.length,
        streetlightMetal, chainLink, rainCrown, rainShadow, gateWhite, gateIron,
      },
    };
  }

  try {
    // 1) Compact phone: 410x710 DPR 2.25
    const phoneStub = makeStubRenderer();
    const phoneCanvas = { clientWidth: 410, clientHeight: 710, width: 410, height: 710 };
    const phoneAc = new AbortController();
    let refs;
    let fakeClock = 0;
    const origPhoneRender = phoneStub.renderer.render.bind(phoneStub.renderer);
    phoneStub.renderer.render = (scene, camera) => {
      fakeClock += 4;
      origPhoneRender(scene, camera);
    };
    const phoneView = makeMapView(phoneCanvas, phoneAc.signal, {
      renderer: phoneStub.renderer,
      world: (scene) => {
        const built = buildFixtureWorld(scene);
        refs = built.refs;
        return built;
      },
      now: () => fakeClock,
    });

    // Compact profile disables directional shadow maps at init (0 shadow depth passes & no shadow shader cost).
    assert.equal(phoneStub.renderer.shadowMap.enabled, false);
    assert.equal(phoneStub.renderer.shadowMap.type, T.BasicShadowMap);

    // Non-silhouette static casters pruned while primary buildings & tree canopies keep metadata intact.
    assert.equal(refs.buildingMesh.castShadow, true, 'buildings keep castShadow flag');
    assert.equal(refs.blobNear.castShadow, true, 'broadleaf crowns keep castShadow flag');
    assert.equal(refs.palmCrown.castShadow, true, 'palm crowns keep castShadow flag');
    assert.equal(refs.rainCrown.castShadow, true, 'rain tree canopies keep castShadow flag');
    assert.equal(refs.trunkNear.castShadow, false, 'subpixel broadleaf trunks pruned from shadow caster list');
    assert.equal(refs.palmTrunk.castShadow, false, 'subpixel palm trunks pruned from shadow caster list');
    assert.equal(refs.shrubNear.castShadow, false, 'understory shrubs pruned from shadow caster list');
    assert.equal(refs.fernNear.castShadow, false, 'micro ferns pruned from shadow caster list');
    assert.equal(refs.streetlightMetal.castShadow, false, 'thin streetlight poles pruned from shadow caster list');

    // A) Default tilted campus view (mpp=2.3, tilt=0.78) interactive pan/pinch/tilt
    phoneView.render({ x: 24, z: -10, mpp: 2.3, bearing: 0.25, tilt: 0.78, dt: 0.016, time: 0.1, player: null, interacting: true });
    const phoneSun = phoneStub.scene.children.find(c => c.isDirectionalLight);
    assert.ok(refs.annex.visible, 'static block culling must respect instance transforms');
    assert.equal(phoneSun.castShadow, false, 'compact phone avoids directional shadow passes');
    assert.ok(phoneSun.position.clone().normalize().distanceTo(
      new T.Vector3(-48, 69, 14).normalize(),
    ) < 1e-6, 'building faces keep the campus sunlight direction even without dynamic shadows');
    assert.equal(phoneStub.calls.shadowUpdates, 0, 'compact phone performs zero shadow map updates');
    assert.equal(phoneStub.calls.pixelRatio.at(-1), 0.75, 'phone interactive tier 0 preserves 0.75 DPR (163k px)');
    assert.equal(refs.blobNear.visible, true, 'campus canopy silhouette preserved');
    assert.equal(refs.palmCrown.visible, true, 'palm canopy silhouette preserved');
    assert.equal(refs.blobRidge.visible, false, '2.4km fringe forest culled during phone interactive campus pan');
    assert.equal(refs.trunkNear.visible, false, 'subpixel broadleaf trunks culled at campus mpp=2.3');
    assert.equal(refs.palmTrunk.visible, false, 'subpixel palm trunks culled at campus mpp=2.3');
    assert.equal(refs.streetlightMetal.visible, false);
    assert.equal(refs.gateWhite.visible, true, 'iconic main gate arch stays visible at wide zoom');
    assert.equal(refs.gateIron.visible, false, 'thin gate ironwork culled at wide zoom');
    assert.equal(refs.buildingMesh.geometry.drawRange.count, 18, 'structural building silhouette kept at mpp=2.3');
    assert.notEqual(refs.blobNear.geometry, refs.origBlobGeo, 'ultra-low tree proxy active at mpp=2.3');
    assert.equal(refs.blobNear.geometry.attributes.position.count, 18, 'compact ultra-low blob proxy uses 6 triangles (18 verts)');

    // Projection/selection stays exact in CSS pixels (410x710) despite 0.75 interactive DPR.
    const campusCenter = phoneView.project(24, -10, 0);
    assert.ok(campusCenter && Math.hypot(campusCenter[0] - 205, campusCenter[1] - 355) < 1e-3);
    const campusHit = phoneView.unproject(205, 355);
    assert.ok(campusHit && Math.hypot(campusHit.x - 24, campusHit.z - (-10)) < 0.1);

    // Settled campus view restores 1.5 idle DPR and horizon forest while keeping subpixel trim & shadows off.
    phoneView.render({ x: 24, z: -10, mpp: 2.3, bearing: 0.25, tilt: 0.78, dt: 0.016, time: 0.4, player: null, interacting: false });
    assert.equal(phoneStub.calls.pixelRatio.at(-1), 1.5, 'settled idle DPR stays 1.5');
    assert.equal(phoneStub.calls.shadowUpdates, 0, 'settled compact view keeps zero shadow map updates');
    assert.equal(refs.blobRidge.visible, true, 'settled view restores full horizon forest reach');
    assert.equal(refs.trunkNear.visible, false, 'subpixel trunks stay culled at wide mpp=2.3');
    assert.equal(refs.gateWhite.visible, true);

    // B) Mid zoom (mpp=0.6, tilt=0.78): interactive drops subpixel wires, gate detail, trunks, far trees, and fine building trim.
    phoneView.render({ x: 24, z: -10, mpp: 0.6, bearing: 0.1, tilt: 0.78, dt: 0.016, time: 0.5, player: null, interacting: true });
    assert.equal(phoneStub.calls.pixelRatio.at(-1), 0.75);
    assert.equal(refs.streetlightMetal.visible, false, 'subpixel streetlights hidden during phone mid-zoom pan');
    assert.equal(refs.chainLink.visible, false, 'subpixel chain-link hidden during phone mid-zoom pan');
    assert.equal(refs.gateIron.visible, false, 'subpixel gate ironwork hidden during phone mid-zoom pan');
    assert.equal(refs.gateWhite.visible, true, 'iconic main gate arch visible at mid zoom');
    assert.equal(refs.trunkNear.visible, false, 'broadleaf trunks under crowns hidden during phone mid-zoom pan');
    assert.equal(refs.palmTrunk.visible, true, 'palm trunks preserved at mid zoom so palm crowns stay grounded');
    assert.equal(refs.blobFar.visible, false, '900m off-viewport trees culled during phone mid-zoom pan');
    assert.notEqual(refs.blobNear.geometry, refs.origBlobGeo);
    assert.ok(
      refs.buildingMesh.geometry.drawRange.count < refs.fullBuildingIndexCount && refs.buildingMesh.geometry.drawRange.count >= 18,
      `mid-zoom interactive phone should trim fine mullions (got ${refs.buildingMesh.geometry.drawRange.count}/${refs.fullBuildingIndexCount})`,
    );

    // Settling at mid zoom (mpp=0.6) restores 1.5 idle DPR while compactMidLod avoids subpixel foliage/mullion spikes.
    phoneView.render({ x: 24, z: -10, mpp: 0.6, bearing: 0.1, tilt: 0.78, dt: 0.016, time: 0.8, player: null, interacting: false });
    assert.equal(phoneStub.calls.pixelRatio.at(-1), 1.5);
    assert.equal(refs.palmTrunk.visible, true, 'palm trunks stay grounded at mid-zoom settle');
    assert.equal(refs.shrubNear.visible, false, 'subpixel understory stays culled at mpp=0.6 compact settle');
    assert.equal(refs.trunkNear.visible, false, 'subpixel broadleaf trunks stay culled at mpp=0.6 compact settle');
    assert.notEqual(refs.blobNear.geometry, refs.origBlobGeo, 'compact mid-zoom settle keeps lightweight tree proxy');
    assert.ok(
      refs.buildingMesh.geometry.drawRange.count < refs.fullBuildingIndexCount && refs.buildingMesh.geometry.drawRange.count >= 18,
      'compact mid-zoom settle keeps structural buildings while trimming subpixel mullions',
    );

    // C) Close-mid (mpp=0.35) & close walk (mpp=0.14): preserves full close building/walk clarity and restores all detail on settle.
    phoneView.render({ x: 24, z: -10, mpp: 0.35, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.85, player: null, interacting: false });
    assert.equal(refs.streetlightMetal.visible, true, 'close-mid settle restores streetlights');
    assert.equal(refs.chainLink.visible, true, 'close-mid settle restores chain-link');
    assert.equal(refs.gateIron.visible, true, 'close-mid settle restores gate ironwork');
    assert.equal(refs.trunkNear.visible, true, 'close-mid settle restores trunks');
    assert.equal(refs.shrubNear.visible, true, 'close-mid settle restores understory');
    assert.equal(refs.blobNear.geometry, refs.origBlobGeo, 'close-mid settle restores full foliage');
    assert.equal(refs.buildingMesh.geometry.drawRange.count, Infinity, 'close-mid settle restores full buildings');

    phoneView.render({ x: 24, z: -10, mpp: 0.35, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.9, player: null, interacting: true });
    assert.equal(refs.shrubNear.visible, false, 'understory hidden at mpp=0.35 phone pan');
    assert.equal(refs.shadowNear.visible, false, 'transparent tree shadow quads hidden at mpp=0.35 phone pan');
    assert.equal(refs.rainShadow.visible, false, 'transparent rain-tree contact shadow hidden at mpp=0.35 phone pan');
    assert.notEqual(refs.blobNear.geometry, refs.origBlobGeo, 'foliage uses low-poly proxy during mpp=0.35 phone pan');
    assert.equal(refs.buildingMesh.geometry.drawRange.count, Infinity, 'close-mid building clarity preserved');
    assert.equal(refs.trunkNear.visible, true, 'close-mid trunks preserved');

    phoneView.render({ x: 24, z: -10, mpp: 0.14, bearing: 0, tilt: 0.85, dt: 0.016, time: 1.0, player: null, interacting: true });
    assert.equal(refs.blobNear.geometry, refs.origBlobGeo, 'close walk preserves full foliage clarity');
    assert.equal(refs.buildingMesh.geometry.drawRange.count, Infinity, 'close walk preserves full building clarity');
    assert.equal(refs.shrubNear.visible, true, 'close walk keeps understory visible at tier 0');
    assert.equal(refs.gateIron.visible, true, 'close walk keeps gate detail visible');
    assert.equal(refs.rainShadow.visible, false, 'rain-tree contact shadows still suppressed during phone walk motion');

    // D) Lag adaptation + hot resume (resetPlayer -> resize -> tilted campus render) avoids double resize and keeps compact tier.
    let simTime = 1.0;
    for (let i = 0; i < 3; i++) {
      fakeClock += 120;
      simTime += 0.112;
      phoneView.render({ x: 24 + i * 25, z: -10, mpp: 2.3, bearing: 0.2, tilt: 0.78, dt: 0.016, time: simTime, player: null, interacting: true });
    }
    assert.equal(phoneStub.calls.pixelRatio.at(-1), 0.625, 'sustained phone lag adapts to tier 1 (0.625 DPR, 113k px)');

    phoneView.resetPlayer();
    const dprCallsBeforeResume = phoneStub.calls.pixelRatio.length;
    const sizeCallsBeforeResume = phoneStub.calls.sizes.length;
    const shadowsBeforeResume = phoneStub.calls.shadowUpdates;
    phoneCanvas.clientWidth = 410;
    phoneCanvas.clientHeight = 740;
    phoneView.resize();
    phoneView.render({ x: 120, z: 40, mpp: 2.3, bearing: 0.2, tilt: 0.78, dt: 0, time: 0, player: null, interacting: true });
    assert.equal(phoneStub.calls.pixelRatio.length - dprCallsBeforeResume, 0, 'resume resize keeps adapted 0.625 DPR without bouncing');
    assert.equal(phoneStub.calls.sizes.length - sizeCallsBeforeResume, 1, 'resume resize+render calls setSize only once');
    assert.equal(phoneStub.calls.shadowUpdates, shadowsBeforeResume, 'interactive resume defers shadow pass');

    phoneAc.abort();

    // 2) Desktop control (1440x900 DPR 2): preserves PCFSoftShadowMap, 1024x1024 shadows, and desktop casters/LOD.
    Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
    const deskStub = makeStubRenderer();
    const deskCanvas = { clientWidth: 1440, clientHeight: 900, width: 1440, height: 900 };
    const deskAc = new AbortController();
    let deskRefs;
    const deskView = makeMapView(deskCanvas, deskAc.signal, {
      renderer: deskStub.renderer,
      world: (scene) => {
        const built = buildFixtureWorld(scene);
        deskRefs = built.refs;
        return built;
      },
    });
    deskView.render({ x: 24, z: -10, mpp: 0.6, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.1, player: null, interacting: true });
    const deskSun = deskStub.scene.children.find(c => c.isDirectionalLight);
    assert.equal(deskStub.renderer.shadowMap.enabled, true);
    assert.equal(deskSun.castShadow, true);
    assert.equal(deskStub.renderer.shadowMap.type, T.PCFSoftShadowMap);
    assert.equal(deskSun.shadow.mapSize.x, 1024);
    assert.equal(deskSun.shadow.mapSize.y, 1024);
    assert.equal(deskRefs.trunkNear.castShadow, true);
    assert.equal(deskRefs.shrubNear.castShadow, true);
    assert.equal(deskRefs.streetlightMetal.castShadow, true);
    assert.equal(deskRefs.streetlightMetal.visible, true, 'desktop mid-zoom keeps streetlights');
    assert.equal(deskRefs.gateIron.visible, true, 'desktop mid-zoom keeps gate detail');
    assert.equal(deskRefs.trunkNear.visible, true, 'desktop mid-zoom keeps trunks');
    assert.equal(deskRefs.buildingMesh.geometry.drawRange.count, Infinity, 'desktop mid-zoom mpp=0.6 keeps full buildings');
    deskAc.abort();
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

// Plan-area weighted linear color of the foliage facing up (1) or down (-1).
const tone = (geometry, side) => {
  const { position: p, color: c } = geometry.attributes;
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < p.count; i += 3) {
    if (c.getX(i) > 1.5 * c.getY(i)) continue;
    const [a, b, d] = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(p, i + k));
    const w = b.sub(a).cross(d.sub(a)).y * side;
    if (w <= 0) continue;
    for (let k = i; k < i + 3; k++) {
      weight += w;
      [c.getX(k), c.getY(k), c.getZ(k)].forEach((v, j) => { sum[j] += v * w; });
    }
  }
  const mean = sum.map((v) => v / weight);
  assert.ok(Number.isFinite(weight) && weight > 0 && mean.every(Number.isFinite), 'no usable foliage on this side');
  return mean;
};
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function toneMisses(got, want, limit) {
  for (const rgb of [got, want])
    assert.ok(rgb.every(Number.isFinite) && rgb[1] > 0 && luminance(rgb) > 0, `invalid tone ${rgb}`);
  const light = luminance(got) / luminance(want) - 1;
  const hue = got[0] / got[1] - want[0] / want[1];
  const misses = [];
  if (Math.abs(light) > limit) misses.push('luminance');
  if (Math.abs(hue) > 0.06) misses.push('red/green');
  if (Math.abs(got[2] / got[1] - want[2] / want[1]) > 0.06) misses.push('blue/green');
  return { light, hue, misses };
}

test('the canopy tone comparison rejects empty, nonfinite and black samples', () => {
  const triangle = (color, points = [0, 0, 0, 0, 0, 1, 1, 0, 0]) => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute([...color, ...color, ...color], 3));
    return geometry;
  };
  const green = [0.1, 0.2, 0.05];
  const good = tone(triangle(green), 1);
  assert.deepEqual(toneMisses(good, good, 0.1).misses, []);
  assert.deepEqual(toneMisses([0.3, 0.2, 0.3], good, 0.1).misses, ['luminance', 'red/green', 'blue/green']);

  assert.throws(() => tone(triangle(green), -1), /no usable foliage/, 'nothing faces this side');
  assert.throws(() => tone(triangle(green, Array(9).fill(0)), 1), /no usable foliage/, 'zero area');
  assert.throws(() => tone(triangle(green, [0, 0, 0, 0, 0, NaN, 1, 0, 0]), 1), /no usable foliage/, 'nonfinite area');
  assert.throws(() => tone(triangle([0.1, NaN, 0.05]), 1), /no usable foliage/, 'nonfinite color');
  for (const bad of [[0, 0, 0], [0, 0, 0.1], [NaN, 0.2, 0.05], [0.1, 0.2, Infinity]]) {
    assert.throws(() => toneMisses(bad, good, 0.1), /invalid tone/, `rendered ${bad}`);
    assert.throws(() => toneMisses(good, bad, 0.1), /invalid tone/, `reference ${bad}`);
  }
});

test('desktop pans skip off-screen ground in one draw without losing a visible triangle', (t) => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
  const names = ['Visca hillside and beach', 'Visca roads, walks and athletic ovals', 'Visca research plots and ponds'];
  const source = new Map();
  const stub = makeStubRenderer();
  // Pack each index triple into 63 bits, so equal lists mean equal triangles.
  const triangleKeys = (a) => {
    const keys = new BigUint64Array(a.length / 3);
    const words = new Uint32Array(keys.buffer);
    const little = new Uint8Array(Uint32Array.of(1).buffer)[0];
    for (let i = 0, k = 0; i < a.length; i += 3, k += 2) {
      const [p, q, r] = [a[i], a[i + 1], a[i + 2]];
      if ((p | q | r) >>> 21) throw new RangeError('vertex index needs more than 21 bits');
      words[k + (little ? 1 : 0)] = p << 10 | q >>> 11;
      words[k + (little ? 0 : 1)] = (q & 2047) << 21 | r;
    }
    return keys.sort();
  };
  assert.notDeepEqual(triangleKeys([400000, 7, 8]), triangleKeys([400000, 7, 9]));
  assert.notDeepEqual(triangleKeys([400000, 7, 8]), triangleKeys([400000, 8, 7]));
  let view;
  try {
    view = makeMapView({ clientWidth: 1440, clientHeight: 900, width: 1440, height: 900 }, new AbortController().signal, {
      renderer: stub.renderer,
      world: (scene) => {
        const built = buildCampusWorld(scene, { includeStudents: false });
        for (const name of names) source.set(name, triangleKeys(scene.getObjectByName(name).geometry.index.array));
        return built;
      },
    });
    const pose = { x: 24, z: -10, mpp: 0.35, bearing: 0.2, tilt: 0.78, dt: 0.016, time: 0, player: null };
    view.render({ ...pose, interacting: false });
    const meshes = names.map((name) => stub.scene.getObjectByName(name));
    const total = meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
    meshes.forEach((mesh, i) => {
      assert.ok(mesh.isMesh, `${mesh.name} stays one mesh`);
      assert.equal(mesh.castShadow, false, 'skipped ground cannot remove a shadow');
      assert.deepEqual(triangleKeys(mesh.geometry.index.array), source.get(names[i]), `${mesh.name} keeps every triangle once`);
    });

    const matrix = new T.Matrix4(), frustum = new T.Frustum(), v = new T.Vector3(), box = new T.Box3();
    let time = 0;
    for (const [mpp, limit] of [[0.2, 0.35], [0.35, 0.5], [0.6, 0.65], [2.3, 1]]) {
      let most = 0;
      for (const [x, z, bearing, tilt] of [[24, -10, 0.2, 0.78], [430, -60, 0.8, 0], [-180, 120, 2.4, 0.78]]) {
        const drawn = [true, false].map((interacting) => {
          view.render({ ...pose, x, z, mpp, bearing, tilt, interacting, time: time += 0.016 });
          return meshes.map(({ geometry }) => ({ ...geometry.drawRange }));
        });
        assert.deepEqual(drawn[0], drawn[1], 'ground does not change when the map settles');
        const { camera } = stub;
        frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        let submitted = 0;
        meshes.forEach((mesh, i) => {
          const { start, count } = drawn[0][i];
          submitted += count / 3;
          const a = mesh.geometry.index.array, p = mesh.geometry.attributes.position;
          for (let k = 0; k < a.length; k += 3) {
            if (k >= start && k < start + count) continue;
            box.makeEmpty();
            for (let j = k; j < k + 3; j++) box.expandByPoint(v.fromBufferAttribute(p, a[j]).applyMatrix4(mesh.matrixWorld));
            if (frustum.intersectsBox(box)) assert.fail(`${mesh.name} skips visible ground at ${x},${z}, ${mpp} m/px`);
          }
        });
        most = Math.max(most, submitted);
      }
      t.diagnostic(`${mpp} m/px: at most ${most} of ${total} ground triangles over 3 poses, 3 draws`);
      assert.ok(most <= total * limit, `${most} of ${total} ground triangles submitted at ${mpp} m/px`);
    }
  } finally {
    view?.dispose();
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('compact ultra canopy proxies keep the graded blob and rain tones across the LOD swap', (t) => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2.25, configurable: true, writable: true });
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  const close = {
    blob: plantGeometry(crown),
    rain: plantGeometry((tri) => rainTree({ face: (c, ...p) => tri(...p, c) }, 1, 1, 7)),
  };
  const cells = Object.entries(close).map(([kind, geometry]) => {
    const mesh = new T.InstancedMesh(geometry, material, 1);
    mesh.name = `scenery:${kind}|0|0`;
    mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(24, 0, -10));
    mesh.computeBoundingSphere();
    return mesh;
  });
  const assigned = () => Object.fromEntries(Object.keys(close).map((kind, i) => [kind, cells[i].geometry]));

  const lowFoliage = createMapFoliage(cells);
  lowFoliage.update({ mpp: 2, interacting: true });
  const low = Object.fromEntries(Object.entries(assigned()).map(([kind, g]) => [kind, g.clone()]));
  lowFoliage.dispose();

  let view;
  try {
    const stub = makeStubRenderer();
    view = makeMapView(
      { clientWidth: 410, clientHeight: 710, width: 410, height: 710 },
      new AbortController().signal,
      {
        renderer: stub.renderer,
        world: (scene) => {
          scene.add(...cells);
          return {
            world: { update() {} }, scenery: { update() {}, dispose() {} },
            places: { update() {} }, trees: { update() {}, dispose() {} }, cells,
          };
        },
      },
    );
    const frame = { x: 24, z: -10, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.1, player: null };
    view.render({ ...frame, mpp: 0.6, interacting: false });
    const ultra = assigned();
    view.render({ ...frame, mpp: 0.5, time: 0.2, interacting: true });
    assert.deepEqual(assigned(), ultra, 'settled and moving compact views share the proxies');

    const misses = [];
    for (const [kind, triangles] of [['blob', 6], ['rain', 8]]) {
      assert.equal(ultra[kind].attributes.position.count, triangles * 3, `${kind} must use its ultra proxy`);
      const top = tone(ultra[kind], 1);
      const under = tone(ultra[kind], -1);
      for (const [label, got, want, limit] of [
        ['top vs low', top, tone(low[kind], 1), 0.1],
        ['top vs close', top, tone(close[kind], 1), 0.2],
        ['underside vs low', under, tone(low[kind], -1), 0.1],
      ]) {
        const { light, hue, misses: found } = toneMisses(got, want, limit);
        t.diagnostic(`${kind} ${label}: rgb ${got.map((v) => v.toFixed(3))} / ${want.map((v) => v.toFixed(3))}, luminance ${(light * 100).toFixed(1)}%, r/g ${hue.toFixed(3)}`);
        misses.push(...found.map((name) => `${kind} ${label} ${name}`));
      }
    }
    assert.deepEqual(misses, []);
  } finally {
    view?.dispose();
    for (const g of [...Object.values(low), ...Object.values(close)]) g.dispose();
    material.dispose();
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});

test('compact 410x710 DPR 2.25 full campus scene cuts frustum-visible triangles and shadow cost while preserving landmarks, ground, close walk, and projection', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { value: 2.25, configurable: true, writable: true });

  function measureFrustumVisible(scene, camera) {
    const vp = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const frustum = new T.Frustum().setFromProjectionMatrix(vp);
    let draws = 0;
    let tris = 0;
    scene.traverse(obj => {
      if (!obj.isMesh) return;
      for (let cur = obj; cur; cur = cur.parent) {
        if (!cur.visible) return;
      }
      const geo = obj.geometry;
      if (!geo?.attributes?.position) return;
      if (obj.frustumCulled !== false) {
        const sphere = obj.isInstancedMesh && obj.boundingSphere
          ? obj.boundingSphere
          : (geo.boundingSphere || (geo.computeBoundingSphere(), geo.boundingSphere));
        if (sphere && !frustum.intersectsSphere(sphere.clone().applyMatrix4(obj.matrixWorld))) return;
      }
      const total = geo.index ? geo.index.count : geo.attributes.position.count;
      const start = Math.max(0, geo.drawRange?.start || 0);
      const count = Math.min(total - start, geo.drawRange?.count ?? total);
      const meshTris = Math.max(0, Math.floor(count / 3)) * (obj.isInstancedMesh ? obj.count : 1);
      if (meshTris === 0) return;
      draws++;
      tris += meshTris;
    });
    return { draws, tris };
  }

  try {
    const stub = makeStubRenderer();
    const canvas = { clientWidth: 410, clientHeight: 710, width: 410, height: 710 };
    const ac = new AbortController();
    const view = makeMapView(canvas, ac.signal, { renderer: stub.renderer });

    assert.equal(stub.renderer.shadowMap.enabled, false, 'compact full campus disables directional shadow maps');

    // 1) Compact mpp=2.3 tilt=0.78 motion & settled (baseline was 1.69M motion / 1.59M settled + >700k shadow tris).
    view.render({ x: 32, z: -10, mpp: 2.3, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.1, player: null, interacting: true });
    const wideMotion = measureFrustumVisible(stub.scene, stub.camera);
    const equipment = stub.scene.getObjectByName('Lower courts structures').geometry;
    assert.ok(equipment.drawRange.count < equipment.index.count,
      'compact aerial motion reduces fine lower court rails and hoop detail');
    const terrain = stub.scene.getObjectByName('Visca hillside and beach');
    const terrainIndices = terrain.children.map(tile => tile.geometry.index);
    assert.ok(terrainIndices.length > 1, 'terrain is culled tile by tile');
    assert.ok(wideMotion.tris < 520_000, `expected <520k visible tris at compact mpp=2.3 motion, got ${wideMotion.tris}`);
    assert.equal(stub.calls.shadowUpdates, 0);

    // Essential landmarks, ground, buildings, and sea stay present and visible.
    for (const name of [
      'Visca hillside and beach',
      'Visca roads, walks and athletic ovals',
      'Visca research plots and ponds',
      'Visca buildings',
      'Upper Avenue rain trees',
      'Search for Truth and Upper Amphitheater',
      'Camotes Sea',
      'scenery:gate:white',
      'scenery:gate:red',
      'scenery:gate:gold',
    ]) {
      const obj = stub.scene.getObjectByName(name);
      assert.ok(obj && obj.visible, `expected landmark/surface "${name}" to stay present and visible`);
    }

    // Projection exact in CSS pixels (410x710).
    const wideCenter = view.project(32, -10, 0);
    assert.ok(wideCenter && Math.hypot(wideCenter[0] - 205, wideCenter[1] - 355) < 1e-3);

    view.render({ x: 32, z: -10, mpp: 2.3, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.5, player: null, interacting: false });
    const wideSettled = measureFrustumVisible(stub.scene, stub.camera);
    assert.ok(wideSettled.tris < 520_000, `expected <520k visible tris at compact mpp=2.3 settled, got ${wideSettled.tris}`);
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5);

    // 2) Compact mpp=0.6 tilt=0.78 motion & settled (baseline was 1.06M motion / 2.36M settled + 2.25M shadow tris).
    view.render({ x: 40, z: -10, mpp: 0.6, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.6, player: null, interacting: true });
    const midMotion = measureFrustumVisible(stub.scene, stub.camera);
    assert.ok(terrain.children.every((tile, i) => tile.geometry.index === terrainIndices[i]),
      'terrain must retain the same surface under roads at every zoom');
    assert.ok(midMotion.tris < 350_000, `expected <350k visible tris at compact mpp=0.6 motion, got ${midMotion.tris}`);
    assert.ok(midMotion.draws < 100, `expected <100 visible draws at compact mpp=0.6 motion, got ${midMotion.draws}`);

    view.render({ x: 40, z: -10, mpp: 0.6, bearing: 0, tilt: 0.78, dt: 0.016, time: 0.9, player: null, interacting: false });
    const midSettled = measureFrustumVisible(stub.scene, stub.camera);
    assert.ok(midSettled.tris < 350_000, `expected <350k visible tris at compact mpp=0.6 settled, got ${midSettled.tris}`);
    assert.equal(stub.calls.pixelRatio.at(-1), 1.5);

    // 3) Compact close walk (mpp=0.14, tilt=0.85) preserves full foreground buildings, rain trees, gate detail, and carabao.
    view.render({
      x: 24,
      z: -10,
      mpp: 0.14,
      bearing: 0,
      tilt: 0.85,
      dt: 0.016,
      time: 1.0,
      player: { x: 24, z: -10, yaw: 0.5, speed: 3, air: 0 },
      interacting: true,
    });
    const upperRain = stub.scene.getObjectByName('Upper Avenue rain trees');
    assert.equal(equipment.drawRange.count, Infinity, 'close walk restores the full lower court fixtures');
    assert.equal(upperRain.geometry.drawRange.count, Infinity, 'close walk restores full Upper Avenue rain trees');
    const gateIron = stub.scene.getObjectByName('scenery:gate:iron');
    assert.ok(gateIron && gateIron.visible, 'close walk restores decorative gate detail');
    const ring = stub.scene.getObjectByName('map-player-location-ring');
    assert.ok(ring && ring.visible, 'close walk renders player location ring');
    assert.equal(stub.calls.shadowUpdates, 0);

    ac.abort();
    assert.equal(stub.calls.disposed, 1);
  } finally {
    if (prevDpr) Object.defineProperty(globalThis, 'devicePixelRatio', prevDpr);
    else delete globalThis.devicePixelRatio;
  }
});
