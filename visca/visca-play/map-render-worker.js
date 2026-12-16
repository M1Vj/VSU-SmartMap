const WARM_FRAME = Object.freeze({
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

function normalizeDim(value, fallback = 1) {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.round(value)) : fallback;
}

function normalizeDpr(value, fallback = 1) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function errorMessage(err, fallback) {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err.message === 'string' && err.message.trim()) return err.message.trim();
  return fallback;
}

export function installMapWorker(scope, makeView) {
  if (!scope || typeof scope.postMessage !== 'function') {
    throw new TypeError('installMapWorker requires a worker scope with postMessage');
  }

  let canvas = null;
  let view = null;
  let abortController = null;
  let cssWidth = 1;
  let cssHeight = 1;
  let dprValue = 1;
  let ready = false;
  let contextLost = false;
  let disposed = false;

  let dprInstalled = false;
  let hadOwnDpr = false;
  let prevDprDesc;
  let attachedListener = false;
  let assignedOnMessage = false;

  function applyDpr(nextDpr) {
    dprValue = nextDpr;
    if (dprInstalled) return;
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
    if (!desc || desc.configurable) {
      hadOwnDpr = Boolean(desc);
      prevDprDesc = desc;
      Object.defineProperty(globalThis, 'devicePixelRatio', {
        configurable: true,
        enumerable: true,
        get: () => dprValue,
        set: (v) => {
          if (Number.isFinite(v) && v > 0) dprValue = v;
        },
      });
      dprInstalled = true;
    } else if (desc.writable || typeof desc.set === 'function') {
      globalThis.devicePixelRatio = dprValue;
    }
  }

  function restoreDpr() {
    if (!dprInstalled) return;
    dprInstalled = false;
    if (hadOwnDpr && prevDprDesc) {
      Object.defineProperty(globalThis, 'devicePixelRatio', prevDprDesc);
    } else {
      delete globalThis.devicePixelRatio;
    }
  }

  function postError(err, fallback) {
    try {
      scope.postMessage({ type: 'error', message: errorMessage(err, fallback) });
    } catch {
      // Ignore posting errors if the worker scope is already closed.
    }
  }

  function onContextLost(event) {
    if (disposed) return;
    event?.preventDefault?.();
    if (contextLost) return;
    contextLost = true;
    postError('WebGL context lost', 'WebGL context lost');
  }

  function teardownView() {
    const activeCanvas = canvas;
    const activeView = view;
    const activeAbort = abortController;
    canvas = null;
    view = null;
    abortController = null;
    if (activeCanvas && typeof activeCanvas.removeEventListener === 'function') {
      activeCanvas.removeEventListener('webglcontextlost', onContextLost);
    }
    try {
      activeAbort?.abort();
    } finally {
      activeView?.dispose?.();
    }
  }

  function detachScope() {
    if (attachedListener) {
      attachedListener = false;
      scope.removeEventListener?.('message', onMessage);
    }
    if (assignedOnMessage) {
      assignedOnMessage = false;
      if (scope.onmessage === onMessage) scope.onmessage = null;
    }
  }

  function handleWarm(msg) {
    if (ready || view) return;

    const OffscreenCanvasCtor = scope.OffscreenCanvas ?? globalThis.OffscreenCanvas;
    if (typeof OffscreenCanvasCtor !== 'function') {
      postError('OffscreenCanvas is unavailable', 'OffscreenCanvas is unavailable');
      return;
    }
    if (typeof makeView !== 'function') {
      postError('makeView must be a function', 'makeView must be a function');
      return;
    }

    cssWidth = normalizeDim(msg.width, 1);
    cssHeight = normalizeDim(msg.height, 1);
    const nextDpr = normalizeDpr(msg.dpr, 1);

    try {
      applyDpr(nextDpr);
      const nextCanvas = new OffscreenCanvasCtor(cssWidth, cssHeight);
      Object.defineProperty(nextCanvas, 'clientWidth', {
        configurable: true,
        enumerable: true,
        get: () => cssWidth,
      });
      Object.defineProperty(nextCanvas, 'clientHeight', {
        configurable: true,
        enumerable: true,
        get: () => cssHeight,
      });
      if (typeof nextCanvas.addEventListener === 'function') {
        nextCanvas.addEventListener('webglcontextlost', onContextLost);
      }

      const nextAbort = new AbortController();
      canvas = nextCanvas;
      abortController = nextAbort;
      contextLost = false;

      const nextView = makeView(nextCanvas, nextAbort.signal);
      if (!nextView || typeof nextView.render !== 'function') {
        throw new Error('Invalid map view returned by makeView');
      }
      view = nextView;
      view.render({ ...WARM_FRAME });

      if (disposed) return;
      if (contextLost) {
        teardownView();
        restoreDpr();
        return;
      }

      ready = true;
      scope.postMessage({ type: 'ready' });
    } catch (err) {
      ready = false;
      try {
        teardownView();
      } catch {
        // Ignore secondary cleanup failure while reporting warm error.
      } finally {
        restoreDpr();
      }
      postError(err, 'Failed to warm map worker');
    }
  }

  function handleRender(msg) {
    if (!ready || !view || !canvas) {
      postError('Map worker is not ready', 'Map worker is not ready');
      return;
    }
    if (contextLost) {
      postError('WebGL context lost', 'WebGL context lost');
      return;
    }

    try {
      const nextWidth = normalizeDim(msg.width, cssWidth);
      const nextHeight = normalizeDim(msg.height, cssHeight);
      const nextDpr = normalizeDpr(msg.dpr, dprValue);
      if (nextWidth !== cssWidth || nextHeight !== cssHeight || nextDpr !== dprValue) {
        cssWidth = nextWidth;
        cssHeight = nextHeight;
        applyDpr(nextDpr);
        view.resize?.();
      }

      const frame = msg.frame && typeof msg.frame === 'object' ? msg.frame : {};
      view.render(frame);
      if (disposed || contextLost) return;

      if (typeof canvas.transferToImageBitmap !== 'function') {
        throw new Error('OffscreenCanvas.transferToImageBitmap is unavailable');
      }
      const bitmap = canvas.transferToImageBitmap();
      if (!bitmap) {
        throw new Error('Failed to capture rendered ImageBitmap');
      }
      try {
        scope.postMessage({ type: 'frame', id: msg.id, bitmap }, [bitmap]);
      } catch (postErr) {
        bitmap.close?.();
        throw postErr;
      }
    } catch (err) {
      postError(err, 'Failed to render map frame');
    }
  }

  function handleReset() {
    if (!view) return;
    try {
      view.resetPlayer?.();
    } catch (err) {
      postError(err, 'Failed to reset map worker');
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    ready = false;
    contextLost = false;
    detachScope();
    try {
      teardownView();
    } catch (err) {
      postError(err, 'Failed to dispose map worker');
    } finally {
      restoreDpr();
    }
  }

  function onMessage(event) {
    if (disposed) return;
    const msg = event && typeof event === 'object' && 'data' in event ? event.data : event;
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'warm':
        handleWarm(msg);
        break;
      case 'render':
        handleRender(msg);
        break;
      case 'reset':
        handleReset();
        break;
      case 'dispose':
        dispose();
        break;
      default:
        break;
    }
  }

  if (typeof scope.addEventListener === 'function') {
    scope.addEventListener('message', onMessage);
    attachedListener = true;
  } else {
    scope.onmessage = onMessage;
    assignedOnMessage = true;
  }

  return { dispose };
}
