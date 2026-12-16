import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderClient } from './map-render-client.js';

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const RENDER_TIMEOUT_MS = 45 * 1000;

function createBitmap(width = 800, height = 600, id = 1) {
  return {
    id,
    width,
    height,
    closed: false,
    close() {
      this.closed = true;
    },
  };
}

function createCanvas({ width = 800, height = 600, hasBitmapContext = true } = {}) {
  const transferred = [];
  const context = {
    transferFromImageBitmap(bitmap) {
      transferred.push(bitmap);
    },
  };
  return {
    clientWidth: width,
    clientHeight: height,
    width: 0,
    height: 0,
    transferred,
    getContextCalls: 0,
    getContext(kind) {
      this.getContextCalls += 1;
      if (kind === 'bitmaprenderer' && hasBitmapContext) return context;
      return null;
    },
  };
}

function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();

  function setTimeout(fn, delay = 0) {
    const id = nextId++;
    timers.set(id, { id, fn, due: now + Math.max(0, Number(delay) || 0) });
    return id;
  }

  function clearTimeout(id) {
    timers.delete(id);
  }

  function advance(ms) {
    const target = now + ms;
    while (true) {
      let next = null;
      for (const entry of timers.values()) {
        if (entry.due <= target && (!next || entry.due < next.due || (entry.due === next.due && entry.id < next.id))) {
          next = entry;
        }
      }
      if (!next) break;
      now = next.due;
      timers.delete(next.id);
      next.fn();
    }
    now = target;
  }

  return {
    setTimeout,
    clearTimeout,
    advance,
    activeCount: () => timers.size,
    now: () => now,
  };
}

function createHarness({
  url = '/visca-play/game.js',
  hidden = false,
  innerWidth = 1024,
  innerHeight = 768,
  devicePixelRatio = 2,
  withWorker = true,
  withOffscreenCanvas = true,
  withBitmapContext = true,
  throwOnWorkerCtor = null,
  throwOnPostTypes = null,
  throwOnFallbackRender = null,
} = {}) {
  const clock = createFakeClock();
  const envListeners = new Map();
  const docListeners = new Map();
  const workers = [];
  const rigs = [];
  const fallbackViews = [];

  function addListener(map, type, fn) {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  }

  function removeListener(map, type, fn) {
    map.get(type)?.delete(fn);
  }

  function dispatch(map, type, event = {}) {
    for (const fn of [...(map.get(type) || [])]) fn(event);
  }

  class FakeWorker {
    constructor(scriptUrl, options) {
      if (throwOnWorkerCtor) throw throwOnWorkerCtor;
      this.url = scriptUrl;
      this.options = options;
      this.posted = [];
      this.terminated = false;
      this.onmessage = null;
      this.onerror = null;
      workers.push(this);
    }

    postMessage(msg) {
      if (throwOnPostTypes?.has(msg?.type)) {
        throw new Error(`postMessage failed for ${msg.type}`);
      }
      this.posted.push(msg);
    }

    terminate() {
      this.terminated = true;
    }

    emitMessage(data) {
      this.onmessage?.({ data });
    }

    emitError(message) {
      this.onerror?.({ message });
    }
  }

  const document = {
    hidden,
    addEventListener(type, fn) {
      addListener(docListeners, type, fn);
    },
    removeEventListener(type, fn) {
      removeListener(docListeners, type, fn);
    },
    setHidden(nextHidden) {
      document.hidden = nextHidden;
      dispatch(docListeners, 'visibilitychange');
    },
  };

  const env = {
    innerWidth,
    innerHeight,
    devicePixelRatio,
    document,
    Worker: withWorker ? FakeWorker : undefined,
    OffscreenCanvas: withOffscreenCanvas ? function FakeOffscreenCanvas() {} : undefined,
    ImageBitmapRenderingContext: withBitmapContext ? function FakeImageBitmapRenderingContext() {} : undefined,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    addEventListener(type, fn) {
      addListener(envListeners, type, fn);
    },
    removeEventListener(type, fn) {
      removeListener(envListeners, type, fn);
    },
    dispatchPagehide() {
      dispatch(envListeners, 'pagehide');
    },
  };

  function createMapCamera() {
    const rig = {
      width: 1,
      height: 1,
      pose: null,
      sizeCalls: [],
      updateCalls: [],
      setSize(w, h) {
        this.width = w;
        this.height = h;
        this.sizeCalls.push({ width: w, height: h });
      },
      update(frame) {
        this.pose = { ...frame };
        this.updateCalls.push(this.pose);
      },
      project(x, y, z) {
        return { source: 'rig', width: this.width, height: this.height, pose: this.pose, x, y, z };
      },
      unproject(sx, sy) {
        return { source: 'rig', width: this.width, height: this.height, pose: this.pose, sx, sy };
      },
    };
    rigs.push(rig);
    return rig;
  }

  function makeMapView(canvas, signal) {
    const local = {
      canvas,
      signal,
      resizes: 0,
      renders: [],
      disposed: 0,
      resize() {
        this.resizes += 1;
      },
      render(frame) {
        if (throwOnFallbackRender) throw throwOnFallbackRender;
        this.renders.push(frame);
      },
      project(...args) {
        return { source: 'local', args };
      },
      unproject(...args) {
        return { source: 'local', args };
      },
      dispose() {
        this.disposed += 1;
      },
    };
    fallbackViews.push(local);
    return local;
  }

  const client = createRenderClient({ url, makeMapView, createMapCamera, env });

  return {
    client,
    clock,
    env,
    document,
    workers,
    rigs,
    fallbackViews,
    activeTimerCount: clock.activeCount,
    listenerCounts: () => ({
      pagehide: envListeners.get('pagehide')?.size || 0,
      visibilitychange: docListeners.get('visibilitychange')?.size || 0,
    }),
  };
}

test('prewarm retains visible idle worker past 90s up to 5 minutes and clears timers/listeners on expiry', () => {
  const h = createHarness();

  h.client.prewarm();
  assert.equal(h.workers.length, 1);
  assert.deepEqual(h.workers[0].posted, [{ type: 'warm', width: 1024, height: 768, dpr: 2 }]);
  assert.deepEqual(h.listenerCounts(), { pagehide: 1, visibilitychange: 1 });

  h.workers[0].emitMessage({ type: 'ready' });
  assert.equal(h.activeTimerCount(), 1);

  // Retained well past the previous 90-second limit on visible tabs.
  h.clock.advance(90_000);
  assert.equal(h.workers[0].terminated, false);
  h.clock.advance(FIVE_MINUTES_MS - 90_001);
  assert.equal(h.workers[0].terminated, false);

  // Released at the 5-minute mark with no stray timers or listeners.
  h.clock.advance(1);
  assert.equal(h.workers[0].terminated, true);
  assert.equal(h.activeTimerCount(), 0);
  assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
});

test('prewarm skips hidden tabs and releases unused background scenes on hide and pagehide', () => {
  // 1. Hidden tab does not prewarm.
  {
    const h = createHarness({ hidden: true });
    h.client.prewarm();
    assert.equal(h.workers.length, 0);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
  }

  // 2. Hiding tab while idle immediately terminates prewarmed worker, and becoming visible can re-prewarm.
  {
    const h = createHarness();
    h.client.prewarm();
    h.workers[0].emitMessage({ type: 'ready' });
    h.document.setHidden(true);

    assert.equal(h.workers[0].terminated, true);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });

    h.document.setHidden(false);
    h.client.prewarm();
    assert.equal(h.workers.length, 2);
    h.client.stop();
    assert.equal(h.activeTimerCount(), 0);
  }

  // 3. Hiding tab while view is active keeps worker alive until view disposes while still hidden.
  {
    const h = createHarness();
    const view = h.client.makeView(createCanvas());
    h.workers[0].emitMessage({ type: 'ready' });

    h.document.setHidden(true);
    assert.equal(h.workers[0].terminated, false);

    view.dispose();
    assert.equal(h.workers[0].terminated, true);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
  }

  // 4. pagehide immediately releases unused prewarmed worker with zero stray timers.
  {
    const h = createHarness();
    h.client.prewarm();
    h.workers[0].emitMessage({ type: 'ready' });

    h.env.dispatchPagehide();
    assert.equal(h.workers[0].terminated, true);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
  }
});

test('enforces one-in-flight plus latest coalescing and aligns rig to presented pose', () => {
  const h = createHarness();
  const canvas = createCanvas({ width: 800, height: 600 });
  const view = h.client.makeView(canvas);
  const worker = h.workers[0];
  const rig = h.rigs[0];

  worker.emitMessage({ type: 'ready' });
  view.resize();

  const presentedOrder = [];
  const poseAtDone = [];

  const frame1 = { x: 10, z: 20, mpp: 1.2, bearing: 0.1, tilt: 0.3, player: { x: 10, z: 20 } };
  const frame2 = { x: 30, z: 40, mpp: 1.0, bearing: 0.2, tilt: 0.4, player: null };
  const frame3 = { x: 50, z: 60, mpp: 0.8, bearing: 0.3, tilt: 0.5, player: { x: 50, z: 60 } };

  assert.equal(
    view.render(
      frame1,
      () => {
        presentedOrder.push(1);
        poseAtDone.push({ proj: view.project(1, 2, 3), unproj: view.unproject(4, 5) });
      },
      (err) => {
        throw err;
      },
    ),
    false,
  );

  // Mutating caller frame1 after render must not corrupt the presented pose.
  frame1.x = 999;
  frame1.player.x = 999;

  // Resize and queue two newer frames while frame1 is still in flight.
  canvas.clientWidth = 1280;
  canvas.clientHeight = 720;
  view.resize();

  view.render(frame2, () => presentedOrder.push(2), () => {});
  view.render(
    frame3,
    () => {
      presentedOrder.push(3);
      poseAtDone.push({ proj: view.project(7, 8, 9), unproj: view.unproject(10, 11) });
    },
    () => {},
  );

  // Only warm + render #1 have been posted (strict one-in-flight).
  const rendersBeforeAck = worker.posted.filter((m) => m.type === 'render');
  assert.equal(rendersBeforeAck.length, 1);
  assert.equal(rendersBeforeAck[0].id, 1);
  assert.equal(rendersBeforeAck[0].width, 800);
  assert.equal(rendersBeforeAck[0].height, 600);
  assert.equal(rendersBeforeAck[0].frame.x, 10);
  assert.equal(rendersBeforeAck[0].frame.player.x, 10);

  // Duplicate ready while frame1 is in flight must not disarm watchdog.
  worker.emitMessage({ type: 'ready' });
  assert.equal(h.activeTimerCount(), 1);

  // Complete frame1 -> rig aligns to frame1 (800x600), bitmap closes, frame3 (latest) pumps next.
  const bmp1 = createBitmap(1600, 1200, 1);
  worker.emitMessage({ type: 'frame', id: 1, bitmap: bmp1 });

  assert.deepEqual(presentedOrder, [1]);
  assert.equal(bmp1.closed, true);
  assert.equal(canvas.width, 1600);
  assert.equal(canvas.height, 1200);
  assert.equal(canvas.transferred.length, 1);
  assert.equal(poseAtDone[0].proj.width, 800);
  assert.equal(poseAtDone[0].proj.height, 600);
  assert.equal(poseAtDone[0].proj.pose.x, 10);
  assert.equal(poseAtDone[0].unproj.pose.z, 20);
  assert.deepEqual(rig.sizeCalls, [{ width: 800, height: 600 }]);

  // Frame2 was dropped; only frame3 was posted as id 3.
  const rendersAfterAck = worker.posted.filter((m) => m.type === 'render');
  assert.equal(rendersAfterAck.length, 2);
  assert.equal(rendersAfterAck[1].id, 3);
  assert.equal(rendersAfterAck[1].width, 1280);
  assert.equal(rendersAfterAck[1].height, 720);
  assert.equal(rendersAfterAck[1].frame.x, 50);

  const bmp3 = createBitmap(2560, 1440, 3);
  worker.emitMessage({ type: 'frame', id: 3, bitmap: bmp3 });

  assert.deepEqual(presentedOrder, [1, 3]);
  assert.equal(bmp3.closed, true);
  assert.equal(poseAtDone[1].proj.width, 1280);
  assert.equal(poseAtDone[1].proj.height, 720);
  assert.equal(poseAtDone[1].proj.pose.x, 50);
  assert.equal(h.activeTimerCount(), 0);

  view.dispose();
  h.client.stop();
  assert.equal(h.activeTimerCount(), 0);
});

test('closes stale, mismatched, disposed-owner, and dead-worker frames without presenting them', () => {
  const h = createHarness();
  const canvas1 = createCanvas();
  const ac1 = new AbortController();
  const view1 = h.client.makeView(canvas1, ac1.signal);
  const worker = h.workers[0];
  worker.emitMessage({ type: 'ready' });
  view1.resize();

  let done1Count = 0;
  let err1Count = 0;
  view1.render(
    { x: 1, z: 2, mpp: 1, bearing: 0, tilt: 0.2 },
    () => {
      done1Count += 1;
    },
    () => {
      err1Count += 1;
    },
  );

  // 1. Stale/mismatched frame id while id 1 is in flight -> closed immediately, watchdog remains armed.
  const wrongIdBmp = createBitmap(800, 600, 99);
  worker.emitMessage({ type: 'frame', id: 99, bitmap: wrongIdBmp });
  assert.equal(wrongIdBmp.closed, true);
  assert.equal(done1Count, 0);
  assert.equal(canvas1.transferred.length, 0);
  assert.equal(h.activeTimerCount(), 1);

  // 2. Dispose view1 while id 1 is still in flight; calling render/resize on disposed view1 is a no-op.
  ac1.abort();
  view1.dispose(); // idempotent second dispose
  assert.equal(worker.posted.filter((m) => m.type === 'reset').length, 1);
  assert.equal(view1.render({ x: 5, z: 5 }, () => { done1Count += 1; }, () => { err1Count += 1; }), false);
  view1.resize();

  // 3. Open view2 before id 1 returns and queue frame for view2.
  const canvas2 = createCanvas({ width: 640, height: 480 });
  const view2 = h.client.makeView(canvas2);
  view2.resize();
  let done2Count = 0;
  view2.render({ x: 88, z: 99, mpp: 0.5, bearing: 0, tilt: 0.1 }, () => { done2Count += 1; }, () => {});

  // Still waiting on id 1 before sending view2's render.
  assert.equal(worker.posted.filter((m) => m.type === 'render').length, 1);

  // 4. Stale id 1 arrives for disposed view1 -> closed, neither view1 nor view2 presented, view2's job pumps.
  const staleOwnerBmp = createBitmap(800, 600, 1);
  worker.emitMessage({ type: 'frame', id: 1, bitmap: staleOwnerBmp });
  assert.equal(staleOwnerBmp.closed, true);
  assert.equal(done1Count, 0);
  assert.equal(err1Count, 0);
  assert.equal(done2Count, 0);
  assert.equal(canvas1.transferred.length, 0);
  assert.equal(canvas2.transferred.length, 0);

  const renderMsgs = worker.posted.filter((m) => m.type === 'render');
  assert.equal(renderMsgs.length, 2);
  assert.equal(renderMsgs[1].frame.x, 88);

  // 5. Frame for view2 arrives -> presented cleanly.
  const view2Bmp = createBitmap(1280, 960, 2);
  worker.emitMessage({ type: 'frame', id: renderMsgs[1].id, bitmap: view2Bmp });
  assert.equal(view2Bmp.closed, true);
  assert.equal(done2Count, 1);
  assert.equal(canvas2.transferred.length, 1);

  // 6. Extra unsolicited frame while idle (running === null) -> closed immediately.
  const unsolicitedBmp = createBitmap(100, 100, 3);
  worker.emitMessage({ type: 'frame', id: 2, bitmap: unsolicitedBmp });
  assert.equal(unsolicitedBmp.closed, true);

  // 7. Stop worker and deliver late frame from terminated worker -> closed immediately.
  h.client.stop();
  const deadWorkerBmp = createBitmap(100, 100, 4);
  worker.emitMessage({ type: 'frame', id: 2, bitmap: deadWorkerBmp });
  assert.equal(deadWorkerBmp.closed, true);
  assert.equal(h.activeTimerCount(), 0);
  assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
});

test('reuses warm worker after view exit within 5-minute visible retention window', () => {
  const h = createHarness();
  const ac1 = new AbortController();
  const view1 = h.client.makeView(createCanvas(), ac1.signal);
  assert.equal(h.workers.length, 1);
  const worker = h.workers[0];
  worker.emitMessage({ type: 'ready' });

  view1.resize();
  let done1 = 0;
  view1.render({ x: 1, z: 1, mpp: 1, bearing: 0, tilt: 0.2 }, () => { done1 += 1; }, () => {});
  const id1 = worker.posted.find((m) => m.type === 'render').id;
  worker.emitMessage({ type: 'frame', id: id1, bitmap: createBitmap(800, 600, 1) });
  assert.equal(done1, 1);

  // Exit 3D mode -> worker resets and stays warm for up to 5 minutes.
  view1.dispose();
  assert.equal(worker.terminated, false);
  assert.equal(worker.posted.filter((m) => m.type === 'reset').length, 1);
  assert.equal(h.activeTimerCount(), 1);

  // Wait 3 minutes (> 90s, < 5m) and re-enter 3D mode.
  h.clock.advance(3 * 60 * 1000);
  assert.equal(worker.terminated, false);

  const canvas2 = createCanvas({ width: 900, height: 600 });
  const view2 = h.client.makeView(canvas2);
  assert.equal(h.workers.length, 1); // Same warm worker reused.
  assert.equal(h.activeTimerCount(), 0); // Idle timer cancelled on reuse.

  view2.resize();
  let done2 = 0;
  view2.render({ x: 42, z: -12, mpp: 0.6, bearing: 0.5, tilt: 0.4 }, () => { done2 += 1; }, () => {});
  const renders = worker.posted.filter((m) => m.type === 'render');
  assert.equal(renders.length, 2);
  worker.emitMessage({ type: 'frame', id: renders[1].id, bitmap: createBitmap(1800, 1200, 2) });
  assert.equal(done2, 1);
  assert.equal(canvas2.transferred.length, 1);

  view2.dispose();
  h.clock.advance(FIVE_MINUTES_MS);
  assert.equal(worker.terminated, true);
  assert.equal(h.activeTimerCount(), 0);
  assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
});

test('falls back to local makeMapView on worker error or timeout before first frame, and errors after presentation', () => {
  // 1. Worker error while render is in flight (with newer pending frame) before first frame -> fallback renders latest pose.
  {
    const h = createHarness();
    const canvas = createCanvas();
    const view = h.client.makeView(canvas);
    const worker = h.workers[0];
    worker.emitMessage({ type: 'ready' });
    view.resize();

    let done1 = 0;
    let done2 = 0;
    const errors = [];
    view.render({ x: 10, z: 10 }, () => { done1 += 1; }, (e) => errors.push(e));
    view.render({ x: 20, z: 20 }, () => { done2 += 1; }, (e) => errors.push(e));

    worker.emitMessage({ type: 'error', message: 'WebGL2 unavailable in worker' });

    assert.equal(worker.terminated, true);
    assert.equal(errors.length, 0);
    assert.equal(done1, 0);
    assert.equal(done2, 1);
    assert.equal(h.fallbackViews.length, 1);
    assert.equal(h.fallbackViews[0].resizes, 1);
    assert.deepEqual(h.fallbackViews[0].renders, [{ x: 20, z: 20 }]);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });

    // Subsequent calls go directly to local fallback.
    view.resize();
    assert.equal(view.render({ x: 30, z: 30 }, () => {}, () => {}), undefined);
    assert.equal(view.project(1, 2).source, 'local');
    assert.equal(view.unproject(3, 4).source, 'local');
    assert.equal(h.fallbackViews[0].resizes, 2);
    assert.equal(h.fallbackViews[0].renders.length, 2);

    // Disposing disposes local view; subsequent makeView bypasses disabled worker.
    view.dispose();
    assert.equal(h.fallbackViews[0].disposed, 1);
    const view2 = h.client.makeView(createCanvas());
    assert.equal(view2, h.fallbackViews[1]);
    assert.equal(h.workers.length, 1);
    assert.equal(h.activeTimerCount(), 0);
  }

  // 2. Watchdog timeout (45s) during warm while view has pending render -> falls back cleanly with zero stray timers.
  {
    const h = createHarness();
    const view = h.client.makeView(createCanvas());
    const worker = h.workers[0];
    view.resize();

    let done = 0;
    const errors = [];
    view.render({ x: 7, z: 8 }, () => { done += 1; }, (e) => errors.push(e));

    h.clock.advance(RENDER_TIMEOUT_MS - 1);
    assert.equal(worker.terminated, false);
    assert.equal(done, 0);

    h.clock.advance(1);
    assert.equal(worker.terminated, true);
    assert.equal(done, 1);
    assert.equal(errors.length, 0);
    assert.equal(h.fallbackViews.length, 1);
    assert.deepEqual(h.fallbackViews[0].renders, [{ x: 7, z: 8 }]);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
    view.dispose();
  }

  // 3. Worker fails during warm BEFORE view.render() is called -> first render falls back instead of hanging.
  {
    const h = createHarness();
    const view = h.client.makeView(createCanvas());
    const worker = h.workers[0];
    worker.emitError('Script load error');

    assert.equal(worker.terminated, true);
    assert.equal(h.activeTimerCount(), 0);

    let done = 0;
    const errors = [];
    assert.equal(view.render({ x: 55, z: 66 }, () => { done += 1; }, (e) => errors.push(e)), false);
    assert.equal(done, 1);
    assert.equal(errors.length, 0);
    assert.equal(h.fallbackViews.length, 1);
    assert.deepEqual(h.fallbackViews[0].renders, [{ x: 55, z: 66 }]);
    view.dispose();
    assert.equal(h.activeTimerCount(), 0);
  }

  // 4. Worker failure AFTER first frame is presented (bitmaprenderer locked on canvas) -> reports error, no local WebGL fallback.
  {
    const h = createHarness();
    const canvas = createCanvas();
    const view = h.client.makeView(canvas);
    const worker = h.workers[0];
    worker.emitMessage({ type: 'ready' });
    view.resize();

    const errors = [];
    let done = 0;
    view.render({ x: 1, z: 1 }, () => { done += 1; }, (e) => errors.push(e));
    const firstId = worker.posted.find((m) => m.type === 'render').id;
    worker.emitMessage({ type: 'frame', id: firstId, bitmap: createBitmap(800, 600, 1) });
    assert.equal(done, 1);

    // Timeout on second render reports error instead of constructing local WebGL view on a bitmaprenderer canvas.
    view.render({ x: 2, z: 2 }, () => { done += 1; }, (e) => errors.push(e));
    h.clock.advance(RENDER_TIMEOUT_MS);

    assert.equal(worker.terminated, true);
    assert.equal(h.fallbackViews.length, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /timed out/i);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
    view.dispose();
  }
});

test('handles missing bitmaprenderer context, fallback failure, constructor failure, postMessage error, and concurrent makeView cleanly', () => {
  // 1. Missing bitmaprenderer context reports error and still closes bitmap.
  {
    const h = createHarness();
    const canvas = createCanvas({ hasBitmapContext: false });
    const view = h.client.makeView(canvas);
    const worker = h.workers[0];
    worker.emitMessage({ type: 'ready' });
    view.resize();

    const errors = [];
    let done = 0;
    view.render({ x: 1, z: 2 }, () => { done += 1; }, (e) => errors.push(e));
    const bmp = createBitmap(800, 600, 1);
    worker.emitMessage({ type: 'frame', id: 1, bitmap: bmp });

    assert.equal(bmp.closed, true);
    assert.equal(done, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /Cannot display campus frame/i);
    view.dispose();
    h.client.stop();
    assert.equal(h.activeTimerCount(), 0);
  }

  // 2. Fallback render error disposes partial local view and surfaces cause to error callback.
  {
    const h = createHarness({ throwOnFallbackRender: new Error('local WebGL failed') });
    const view = h.client.makeView(createCanvas());
    const worker = h.workers[0];
    const errors = [];
    let done = 0;
    view.render({ x: 1, z: 2 }, () => { done += 1; }, (e) => errors.push(e));
    worker.emitMessage({ type: 'error', message: 'worker failed' });

    assert.equal(done, 0);
    assert.equal(h.fallbackViews.length, 1);
    assert.equal(h.fallbackViews[0].disposed, 1);
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /local WebGL failed/i);
    view.dispose();
    assert.equal(h.activeTimerCount(), 0);
  }

  // 3. Worker constructor throw falls back immediately with no stray timers.
  {
    const h = createHarness({ throwOnWorkerCtor: new Error('CSP blocked worker') });
    const view = h.client.makeView(createCanvas());
    assert.equal(view, h.fallbackViews[0]);
    assert.equal(h.workers.length, 0);
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
  }

  // 4. postMessage throw during pump falls back cleanly without leaking watchdog.
  {
    const h = createHarness({ throwOnPostTypes: new Set(['render']) });
    const view = h.client.makeView(createCanvas());
    const worker = h.workers[0];
    worker.emitMessage({ type: 'ready' });
    view.resize();

    let done = 0;
    const errors = [];
    view.render({ x: 3, z: 4 }, () => { done += 1; }, (e) => errors.push(e));
    assert.equal(worker.terminated, true);
    assert.equal(done, 1);
    assert.equal(errors.length, 0);
    assert.equal(h.fallbackViews.length, 1);
    assert.equal(h.activeTimerCount(), 0);
    view.dispose();
  }

  // 5. Missing capability or second concurrent makeView uses local fallback without disturbing active view.
  {
    const hNoOffscreen = createHarness({ withOffscreenCanvas: false });
    const fallbackOnly = hNoOffscreen.client.makeView(createCanvas());
    assert.equal(fallbackOnly, hNoOffscreen.fallbackViews[0]);
    assert.equal(hNoOffscreen.workers.length, 0);
    assert.equal(hNoOffscreen.activeTimerCount(), 0);

    const h = createHarness();
    const view1 = h.client.makeView(createCanvas());
    const view2 = h.client.makeView(createCanvas());
    assert.equal(view1.async, true);
    assert.equal(view2, h.fallbackViews[0]);
    assert.equal(h.workers.length, 1);
    view1.dispose();
    h.client.stop();
    assert.equal(h.activeTimerCount(), 0);
    assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
  }
});

test('stop and abort signal disposal leave zero stray timers and listeners', () => {
  const h = createHarness();
  const ac = new AbortController();
  const view = h.client.makeView(createCanvas(), ac.signal);
  const worker = h.workers[0];

  // Abort while warming (watchdog armed, no ready yet) -> transitions to idle timer (5m).
  ac.abort();
  assert.equal(worker.posted.filter((m) => m.type === 'reset').length, 1);
  assert.equal(h.activeTimerCount(), 2); // warm watchdog + idle timer

  // stop() clears both timers and detaches listeners.
  h.client.stop();
  assert.equal(worker.terminated, true);
  assert.equal(h.activeTimerCount(), 0);
  assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });

  // Already-aborted signal passed to makeView disposes immediately without leaking active owner.
  const preAborted = new AbortController();
  preAborted.abort();
  const abortedView = h.client.makeView(createCanvas(), preAborted.signal);
  assert.equal(abortedView.render({ x: 1, z: 2 }, () => {}, () => {}), false);
  h.client.stop();
  assert.equal(h.activeTimerCount(), 0);
  assert.deepEqual(h.listenerCounts(), { pagehide: 0, visibilitychange: 0 });
});
