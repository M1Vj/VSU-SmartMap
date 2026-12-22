import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installMapWorker } from './map-render-worker.js';

function createStubOffscreenCanvasClass({ failTransfer = false } = {}) {
  const instances = [];
  let nextBitmapId = 1;

  class StubOffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.listeners = new Map();
      this.transferCount = 0;
      this.bitmaps = [];
      instances.push(this);
    }

    addEventListener(type, fn) {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatch(type, event = {}) {
      for (const fn of [...(this.listeners.get(type) || [])]) {
        fn(event);
      }
    }

    transferToImageBitmap() {
      this.transferCount += 1;
      if (failTransfer) throw new Error('transfer failed');
      const bitmap = {
        id: nextBitmapId++,
        width: this.width,
        height: this.height,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      this.bitmaps.push(bitmap);
      return bitmap;
    }
  }

  return { StubOffscreenCanvas, instances };
}

function createWorkerScope({ OffscreenCanvas, failFramePost = false } = {}) {
  const listeners = new Map();
  const posted = [];

  const scope = {
    OffscreenCanvas,
    addEventListener(type, fn) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    postMessage(message, transfer) {
      if (failFramePost && message?.type === 'frame') {
        throw new Error('postMessage transfer failed');
      }
      posted.push({ message, transfer });
    },
    send(data) {
      for (const fn of [...(listeners.get('message') || [])]) {
        fn({ data });
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };

  return { scope, posted };
}

function createStubViewFactory({
  onRender,
  onDispose,
  includeResetPlayer = true,
  throwOnCreate = null,
} = {}) {
  const calls = {
    created: [],
    resizes: [],
    renders: [],
    resets: 0,
    disposes: 0,
  };

  function makeView(canvas, signal) {
    calls.created.push({
      canvas,
      signal,
      clientWidth: canvas.clientWidth,
      clientHeight: canvas.clientHeight,
      dpr: globalThis.devicePixelRatio,
    });
    if (throwOnCreate) throw throwOnCreate;

    let disposed = false;
    const view = {
      resize() {
        calls.resizes.push({
          clientWidth: canvas.clientWidth,
          clientHeight: canvas.clientHeight,
          dpr: globalThis.devicePixelRatio,
        });
        canvas.width = Math.max(1, Math.floor(canvas.clientWidth * globalThis.devicePixelRatio));
        canvas.height = Math.max(1, Math.floor(canvas.clientHeight * globalThis.devicePixelRatio));
      },
      render(frame) {
        calls.renders.push({
          frame,
          clientWidth: canvas.clientWidth,
          clientHeight: canvas.clientHeight,
          dpr: globalThis.devicePixelRatio,
        });
        onRender?.(frame, canvas);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        calls.disposes += 1;
        onDispose?.(canvas);
      },
    };
    if (includeResetPlayer) {
      view.resetPlayer = () => {
        calls.resets += 1;
      };
    }
    signal?.addEventListener('abort', () => view.dispose(), { once: true });
    return view;
  }

  return { makeView, calls };
}

test('warm initializes private OffscreenCanvas, sets CSS size/dpr, warms shaders, and posts ready once', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
  const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
  const { makeView, calls } = createStubViewFactory();

  const handle = installMapWorker(scope, makeView);
  try {
    scope.send({ type: 'warm', width: 900.4, height: 600.6, dpr: 2 });

    assert.equal(instances.length, 1);
    const canvas = instances[0];
    assert.equal(canvas.clientWidth, 900);
    assert.equal(canvas.clientHeight, 601);
    assert.equal(globalThis.devicePixelRatio, 2);

    assert.equal(calls.created.length, 1);
    assert.equal(calls.created[0].canvas, canvas);
    assert.equal(calls.created[0].clientWidth, 900);
    assert.equal(calls.created[0].clientHeight, 601);
    assert.equal(calls.created[0].dpr, 2);
    assert.equal(calls.created[0].signal.aborted, false);

    assert.equal(calls.renders.length, 1);
    assert.deepEqual(calls.renders[0].frame, {
      x: 40,
      z: 0,
      mpp: 1.4,
      bearing: 0,
      tilt: 0.3,
      dt: 0,
      time: 0,
      interacting: true,
      player: null,
    });
    assert.equal(canvas.transferCount, 0);
    assert.deepEqual(posted, [{ message: { type: 'ready' }, transfer: undefined }]);
  } finally {
    handle.dispose();
    assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio'), prevDpr);
  }
});

test('render resizes only when needed, renders frame, and posts transferred ImageBitmap', () => {
  const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
  const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
  const { makeView, calls } = createStubViewFactory();

  const handle = installMapWorker(scope, makeView);
  try {
    scope.send({ type: 'warm', width: 800, height: 600, dpr: 1.5 });
    const canvas = instances[0];

    const firstFrame = {
      x: 120,
      z: -35,
      mpp: 0.7,
      bearing: 0.2,
      tilt: 0.45,
      interacting: false,
      player: { x: 120, z: -35, yaw: 0.5, speed: 1, air: 0 },
    };
    scope.send({ type: 'render', width: 800, height: 600, dpr: 1.5, id: 1, frame: firstFrame });

    assert.equal(calls.resizes.length, 0);
    assert.equal(calls.renders.length, 2);
    assert.deepEqual(calls.renders[1].frame, firstFrame);
    assert.equal(canvas.transferCount, 1);

    const framePost1 = posted[1];
    assert.equal(framePost1.message.type, 'frame');
    assert.equal(framePost1.message.id, 1);
    assert.equal(framePost1.message.bitmap, canvas.bitmaps[0]);
    assert.deepEqual(framePost1.transfer, [canvas.bitmaps[0]]);

    const secondFrame = { x: 200, z: 10, mpp: 1.0, bearing: 0, tilt: 0.1, interacting: true, player: null };
    scope.send({ type: 'render', width: 1024, height: 768, dpr: 2, id: 2, frame: secondFrame });

    assert.equal(calls.resizes.length, 1);
    assert.deepEqual(calls.resizes[0], { clientWidth: 1024, clientHeight: 768, dpr: 2 });
    assert.equal(canvas.clientWidth, 1024);
    assert.equal(canvas.clientHeight, 768);
    assert.equal(globalThis.devicePixelRatio, 2);
    assert.equal(canvas.transferCount, 2);

    const framePost2 = posted[2];
    assert.equal(framePost2.message.type, 'frame');
    assert.equal(framePost2.message.id, 2);
    assert.equal(framePost2.message.bitmap, canvas.bitmaps[1]);
    assert.deepEqual(framePost2.transfer, [canvas.bitmaps[1]]);
    assert.equal(framePost2.message.bitmap.width, 2048);
    assert.equal(framePost2.message.bitmap.height, 1536);
  } finally {
    handle.dispose();
  }
});

test('repeated starts and reset keep warm worker single-initialized and clear player state', () => {
  const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
  const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
  const { makeView, calls } = createStubViewFactory();

  const handle = installMapWorker(scope, makeView);
  try {
    scope.send({ type: 'warm', width: 640, height: 480, dpr: 1 });
    scope.send({ type: 'warm', width: 800, height: 600, dpr: 2 });

    assert.equal(instances.length, 1);
    assert.equal(calls.created.length, 1);
    assert.equal(calls.renders.length, 1);
    assert.equal(posted.filter((p) => p.message.type === 'ready').length, 1);

    scope.send({
      type: 'render',
      width: 640,
      height: 480,
      dpr: 1,
      id: 10,
      frame: { x: 10, z: 20, mpp: 0.5, bearing: 0, tilt: 0.2, player: { x: 10, z: 20 } },
    });
    scope.send({ type: 'reset' });
    assert.equal(calls.resets, 1);
    assert.equal(calls.disposes, 0);

    // Second start cycle after reset reuses warm worker without duplicate ready or prior player.
    scope.send({ type: 'warm', width: 640, height: 480, dpr: 1 });
    assert.equal(calls.created.length, 1);
    assert.equal(posted.filter((p) => p.message.type === 'ready').length, 1);

    scope.send({
      type: 'render',
      width: 640,
      height: 480,
      dpr: 1,
      id: 11,
      frame: { x: 40, z: 0, mpp: 1.4, bearing: 0, tilt: 0.3, player: null },
    });
    assert.equal(calls.renders.length, 3);
    assert.equal(calls.renders[2].frame.player, null);
    assert.equal(posted[posted.length - 1].message.id, 11);
  } finally {
    handle.dispose();
  }
});

test('reset is safe when view does not implement resetPlayer', () => {
  const { StubOffscreenCanvas } = createStubOffscreenCanvasClass();
  const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
  const { makeView } = createStubViewFactory({ includeResetPlayer: false });

  const handle = installMapWorker(scope, makeView);
  try {
    scope.send({ type: 'warm', width: 400, height: 300, dpr: 1 });
    scope.send({ type: 'reset' });
    assert.equal(posted.filter((p) => p.message.type === 'error').length, 0);
  } finally {
    handle.dispose();
  }
});

test('errors on unready render, missing OffscreenCanvas, warm/render/transfer failures, and context loss', () => {
  // 1. Missing OffscreenCanvas + unready render.
  {
    const { scope, posted } = createWorkerScope({ OffscreenCanvas: undefined });
    const { makeView } = createStubViewFactory();
    const handle = installMapWorker(scope, makeView);
    try {
      scope.send({ type: 'render', width: 400, height: 300, dpr: 1, id: 1, frame: {} });
      scope.send({ type: 'warm', width: 400, height: 300, dpr: 1 });
      assert.equal(posted.length, 2);
      assert.equal(posted[0].message.type, 'error');
      assert.match(posted[0].message.message, /not ready/i);
      assert.equal(posted[1].message.type, 'error');
      assert.match(posted[1].message.message, /OffscreenCanvas/i);
    } finally {
      handle.dispose();
    }
  }

  // 2. makeView throws during warm -> aborts signal, cleans up, posts error.
  {
    const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
    const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
    const { makeView, calls } = createStubViewFactory({ throwOnCreate: new Error('WebGL2 unsupported') });
    const handle = installMapWorker(scope, makeView);
    try {
      scope.send({ type: 'warm', width: 400, height: 300, dpr: 2 });
      assert.equal(calls.created[0].signal.aborted, true);
      assert.equal(instances[0].listeners.get('webglcontextlost')?.size || 0, 0);
      assert.deepEqual(posted, [{ message: { type: 'error', message: 'WebGL2 unsupported' }, transfer: undefined }]);
    } finally {
      handle.dispose();
    }
  }

  // 3. Render failure + transfer failure closes leaked bitmap.
  {
    let shouldFailRender = true;
    const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
    const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas, failFramePost: true });
    const { makeView } = createStubViewFactory({
      onRender(frame) {
        if (frame.x === 999 && shouldFailRender) throw new Error('shader boom');
      },
    });
    const handle = installMapWorker(scope, makeView);
    try {
      scope.send({ type: 'warm', width: 400, height: 300, dpr: 1 });
      scope.send({ type: 'render', width: 400, height: 300, dpr: 1, id: 5, frame: { x: 999 } });
      assert.deepEqual(posted[1], { message: { type: 'error', message: 'shader boom' }, transfer: undefined });

      shouldFailRender = false;
      scope.send({ type: 'render', width: 400, height: 300, dpr: 1, id: 6, frame: { x: 10 } });
      assert.equal(instances[0].bitmaps[0].closed, true);
      assert.deepEqual(posted[2], {
        message: { type: 'error', message: 'postMessage transfer failed' },
        transfer: undefined,
      });
    } finally {
      handle.dispose();
    }
  }

  // 4. WebGL context loss posts error and blocks subsequent renders.
  {
    const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
    const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
    const { makeView, calls } = createStubViewFactory();
    const handle = installMapWorker(scope, makeView);
    try {
      scope.send({ type: 'warm', width: 400, height: 300, dpr: 1 });
      let prevented = false;
      instances[0].dispatch('webglcontextlost', {
        preventDefault() {
          prevented = true;
        },
      });
      assert.equal(prevented, true);
      assert.deepEqual(posted[1], { message: { type: 'error', message: 'WebGL context lost' }, transfer: undefined });

      scope.send({ type: 'render', width: 400, height: 300, dpr: 1, id: 9, frame: { x: 1, z: 2 } });
      assert.equal(calls.renders.length, 1);
      assert.deepEqual(posted[2], { message: { type: 'error', message: 'WebGL context lost' }, transfer: undefined });
    } finally {
      handle.dispose();
    }
  }
});

test('dispose tears down once, suppresses forceContextLoss errors, detaches listeners, and ignores later messages', () => {
  const prevDpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  const { StubOffscreenCanvas, instances } = createStubOffscreenCanvasClass();
  const { scope, posted } = createWorkerScope({ OffscreenCanvas: StubOffscreenCanvas });
  const { makeView, calls } = createStubViewFactory({
    onDispose(canvas) {
      // Mirrors WebGLRenderer.forceContextLoss() firing webglcontextlost during teardown.
      canvas.dispatch('webglcontextlost', {});
    },
  });

  installMapWorker(scope, makeView);
  scope.send({ type: 'warm', width: 500, height: 400, dpr: 1.5 });
  assert.equal(scope.listenerCount('message'), 1);

  scope.send({ type: 'dispose' });
  scope.send({ type: 'dispose' });
  scope.send({ type: 'render', width: 500, height: 400, dpr: 1.5, id: 20, frame: {} });
  scope.send({ type: 'warm', width: 500, height: 400, dpr: 1.5 });

  assert.equal(calls.created[0].signal.aborted, true);
  assert.equal(calls.disposes, 1);
  assert.equal(calls.renders.length, 1);
  assert.equal(scope.listenerCount('message'), 0);
  assert.equal(instances[0].listeners.get('webglcontextlost')?.size || 0, 0);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio'), prevDpr);
  assert.deepEqual(posted, [{ message: { type: 'ready' }, transfer: undefined }]);
});

test('scenery createCanvas uses OffscreenCanvas for 2D textures when document is absent', async () => {
  const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
  const hooks = registerHooks({
    resolve(name, ctx, next) {
      return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
    },
  });
  const [T, { buildScenery }] = await Promise.all([import(vendor), import('./scenery.js')]);
  hooks.deregister();

  const prevOffscreen = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas');
  const created = [];
  const grad = { addColorStop() {} };
  const ctx2d = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'alphabetic',
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: (text) => ({ width: String(text || '').length * 8 }),
    fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
    fillText() {}, save() {}, restore() {}, translate() {}, rotate() {},
  };

  class Stub2DOffscreenCanvas {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      created.push(this);
    }

    getContext(kind) {
      return kind === '2d' ? ctx2d : null;
    }
  }

  Object.defineProperty(globalThis, 'OffscreenCanvas', {
    configurable: true,
    writable: true,
    value: Stub2DOffscreenCanvas,
  });

  try {
    const scenery = buildScenery(new T.Scene(), () => 0);
    try {
      assert.equal(created.length, 6);
      assert.ok(created.every((c) => c instanceof Stub2DOffscreenCanvas));
    } finally {
      scenery.dispose();
    }
  } finally {
    if (prevOffscreen) {
      Object.defineProperty(globalThis, 'OffscreenCanvas', prevOffscreen);
    } else {
      delete globalThis.OffscreenCanvas;
    }
  }
});
