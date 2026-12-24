/**
 * <visca-map> interactive 3D campus map element and shadow DOM controller.
 * No networking, direct geolocation, or storage.
 */

import {
  DEFAULT_MPP,
  FLAT_TILT_EPS,
  MAX_MPP,
  MAX_TILT,
  MIN_MPP,
  MIN_TILT,
  createFlattenTracker,
  createMapEngine,
  focusFromMap,
  wrapAngle,
  xzToLatLng,
} from './map-controls.js';

import { createMapLabels } from './map-labels.js';
const JOYSTICK_RADIUS = 30;
const TILT_DRAG_RAD_PER_PX = 0.0055;
const SHIFT_WHEEL_TILT_RAD_PER_PX = 0.0015;
const KEYBOARD_BEARING_STEP = Math.PI / 12;
const LABEL_CLICK_SUPPRESS_MS = 400;
const TILT_EVENT_EPS = 1e-6;
const DEFAULT_SETTLE_DELAY_MS = 120;
const TOUCH_RELEASE_SETTLE_MS = 160;

const ICONS = {
  walk:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13" cy="4.5" r="1.7"/><path d="M9.5 21l2.2-6.2 3.3 2.7V21"/><path d="M8.5 14l2.3-4.6 3.2 1.4 2.5 2.2"/></svg>',
  locate:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  plus:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  minus:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  stick:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v16M4 12h16M9 7l3-3 3 3M9 17l3 3 3-3M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>',
};

const TEMPLATE_HTML = `
<div class="vm-root">
  <canvas class="vm-canvas" tabindex="0" aria-label="Interactive 3D campus map"></canvas>
  <div class="vm-labels" aria-label="Campus landmarks"></div>
  <div class="vm-controls" role="region" aria-label="3D map controls">
    <div class="vm-rail">
      <button type="button" class="vm-btn vm-icon-only vm-compass" data-action="compass" aria-label="Reset map to north" title="Reset north (N)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#f05245" d="M12 1 18 14 12 11 6 14Z"/><path fill="currentColor" d="m12 23 6-9-6-3-6 3Z"/></svg>
      </button>
      <button type="button" class="vm-btn vm-icon-only" data-action="follow" aria-pressed="false" aria-label="Follow my location" title="Follow my location">
        ${ICONS.locate}
      </button>
      <div class="vm-group" role="group" aria-label="Zoom controls">
        <button type="button" class="vm-btn vm-icon-only" data-action="zoom-in" aria-label="Zoom in" title="Zoom in">
          ${ICONS.plus}
        </button>
        <button type="button" class="vm-btn vm-icon-only" data-action="zoom-out" aria-label="Zoom out" title="Zoom out">
          ${ICONS.minus}
        </button>
      </div>
    </div>
    <div class="vm-dock" role="toolbar" aria-label="Map view options">
      <button type="button" class="vm-btn" data-action="walk" aria-pressed="false" aria-label="Toggle street walk mode" title="Walk campus">
        ${ICONS.walk}
        <span class="vm-btn-label">Walk</span>
      </button>
    </div>
    <div class="vm-walk-pad" hidden>
      <div class="vm-joystick" role="application" aria-label="Walk joystick">
        <div class="vm-joystick-ring"></div>
        <div class="vm-joystick-knob">${ICONS.stick}</div>
      </div>
      <div class="vm-walk-hint" aria-hidden="true">WASD / Arrows</div>
    </div>
  </div>
</div>`;

function isEditableTarget(event) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
  for (const node of path) {
    if (!node || typeof node !== 'object') continue;
    const tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (node.isContentEditable) return true;
  }
  return false;
}

function dispatchHostEvent(host, type, detail) {
  const EventCtor =
    host?.ownerDocument?.defaultView?.CustomEvent ||
    globalThis.CustomEvent ||
    class CustomEventFallback extends Event {
      constructor(name, init) {
        super(name, init);
        this.detail = init?.detail;
      }
    };
  const init = detail === undefined ? { bubbles: false, composed: false } : { detail, bubbles: false, composed: false };
  host.dispatchEvent(new EventCtor(type, init));
}


/**
 * Mount the interactive 3D map UI inside `root` (ShadowRoot or container) for `host`.
 */
export function mountMapMode(root, host, deps = {}) {
  const {
    makeMapView,
    css = '',
    now = () => (globalThis.performance ? performance.now() : Date.now()),
    requestFrame = fn => globalThis.requestAnimationFrame(fn),
    cancelFrame = id => globalThis.cancelAnimationFrame(id),
    win = globalThis.window || globalThis,
    doc = host?.ownerDocument || globalThis.document,
    settleDelayMs = DEFAULT_SETTLE_DELAY_MS,
  } = deps;
  const settleDelay =
    Number.isFinite(settleDelayMs) && settleDelayMs >= 0 ? settleDelayMs : DEFAULT_SETTLE_DELAY_MS;
  const setTimer =
    deps.setTimer ||
    (typeof win?.setTimeout === 'function'
      ? (fn, ms) => win.setTimeout(fn, ms)
      : (fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer =
    deps.clearTimer ||
    (typeof win?.clearTimeout === 'function'
      ? id => win.clearTimeout(id)
      : id => globalThis.clearTimeout(id));

  root.innerHTML = (css ? `<style>${css}</style>` : '') + TEMPLATE_HTML;

  const canvas = root.querySelector('.vm-canvas');
  const labelsLayer = root.querySelector('.vm-labels');
  const locationDot = doc.createElement('span');
  locationDot.className = 'vm-location';
  locationDot.setAttribute('role', 'img');
  locationDot.setAttribute('aria-label', 'Your location');
  locationDot.hidden = true;
  root.querySelector('.vm-root').append(locationDot);
  const touchPointer = win.matchMedia?.('(pointer: coarse)');


  const zoomInBtn = root.querySelector('[data-action="zoom-in"]');
  const compass = root.querySelector('[data-action="compass"]');
  const needle = compass.querySelector?.('svg') ?? compass;
  const zoomOutBtn = root.querySelector('[data-action="zoom-out"]');
  const followBtn = root.querySelector('[data-action="follow"]');
  const walkBtn = root.querySelector('[data-action="walk"]');
  const walkPad = root.querySelector('.vm-walk-pad');
  const joystickEl = root.querySelector('.vm-joystick');
  const joystickKnob = root.querySelector('.vm-joystick-knob');

  function selectPin(id) {
    if (!id || disposed || engine.getState().exiting) return;
    engine.selectFacility(id);
    labelsDirty = true;
    dispatchHostEvent(host, 'visca-map-select', { id });
    scheduleRender();
  }
  const { update: updateLabels } = createMapLabels(labelsLayer, selectPin);

  const engine = createMapEngine();
  let view = null;
  let events = null;
  let resizeObserver = null;
  let rafId = null;
  let lastTimestamp = 0;
  let dirty = false;
  let contextLost = false;
  let disposed = false;

  // Cached layout, HUD, label, and unprojection state to avoid reflow/DOM thrash
  let cachedWidth = 800;
  let cachedHeight = 600;
  let cachedRectLeft = 0;
  let cachedRectTop = 0;
  let topMargin, bottomMargin, leftInset, rightInset, walkClear;
  let layoutDirty = true;
  let hudFollow = null;
  let hudWalk = null;
  let lastKnobTransform = '';
  let renderVersion = 0;
  let lastUnproj = null;
  let lastPresentedFrame = null;
  let labelsDirty = true;
  let lastLabelSig = null;

  // Interactive stream & settled-frame scheduling state
  let settleTimerId = null;
  let streamActive = false;
  let streamSource = null;
  let lastInteractionTime = 0;
  let lastRenderedInteracting = false;
  let contactHeld = false;
  let wheelGap = settleDelay;

  // Input state
  const keys = new Set();
  const pointers = new Map();
  let singlePan = null;
  let twoFinger = null;
  let pendingWheel = null;
  let stick = null;
  let stickX = 0;
  let stickY = 0;
  let stickHold = 0;
  let stickSprint = false;
  let suppressLabelClickUntil = 0;

  let lastEmittedTilt = null;

  function invalidateLayout() {
    layoutDirty = true;
  }

  function readLabelMargins() {
    // Portrait and short landscape phones reserve label space in CSS. Read it
    // only on layout changes, never per frame.
    const style = cachedWidth < 768 || cachedHeight <= 500 ? win.getComputedStyle?.(labelsLayer) : null;
    const nextTop = parseFloat(style?.paddingTop) || undefined;
    const nextBottom = parseFloat(style?.paddingBottom) || undefined;
    const nextLeft = parseFloat(style?.paddingLeft) || undefined;
    const nextRight = parseFloat(style?.paddingRight) || undefined;
    // Use resolved padding in pixels. A custom property containing calc()
    // remains a CSS expression. The 96px joystick needs another 8px gap.
    const nextWalk = cachedWidth >= 768 && nextBottom ? nextBottom + 104 : undefined;
    const changed = nextTop !== topMargin || nextBottom !== bottomMargin ||
      nextLeft !== leftInset || nextRight !== rightInset || nextWalk !== walkClear;
    topMargin = nextTop;
    bottomMargin = nextBottom;
    leftInset = nextLeft;
    rightInset = nextRight;
    walkClear = nextWalk;
    return changed;
  }

  function measureLayout() {
    const rect =
      typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    const rectW = rect && Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 0;
    const rectH = rect && Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 0;
    cachedRectLeft = rect && Number.isFinite(rect.left) ? rect.left : 0;
    cachedRectTop = rect && Number.isFinite(rect.top) ? rect.top : 0;
    cachedWidth = rectW || canvas.clientWidth || host.clientWidth || 800;
    cachedHeight = rectH || canvas.clientHeight || host.clientHeight || 600;
    if (layoutDirty) {
      readLabelMargins();
      labelsDirty = true;
    }
    layoutDirty = false;
  }

  function canvasSize() {
    if (layoutDirty) measureLayout();
    return { width: cachedWidth, height: cachedHeight };
  }

  function localPoint(event, refresh = false) {
    if (refresh || layoutDirty) measureLayout();
    return {
      x: (event.clientX ?? 0) - cachedRectLeft,
      y: (event.clientY ?? 0) - cachedRectTop,
    };
  }

  function safeUnproject(px, py) {
    if (!view || typeof view.unproject !== 'function') return null;
    try {
      return view.unproject(px, py);
    } catch {
      return null;
    }
  }

  function cachedUnproject(px, py) {
    if (
      lastUnproj &&
      lastUnproj.version === renderVersion &&
      lastUnproj.px === px &&
      lastUnproj.py === py
    ) {
      return lastUnproj.result;
    }
    const result = safeUnproject(px, py);
    lastUnproj = { version: renderVersion, px, py, result };
    return result;
  }

  function setKnobTransform(transform) {
    if (!joystickKnob || lastKnobTransform === transform) return;
    lastKnobTransform = transform;
    joystickKnob.style.transform = transform;
  }

  function cancelSettleTimer() {
    if (settleTimerId !== null) {
      clearTimer(settleTimerId);
      settleTimerId = null;
    }
  }

  function clearInteractionState() {
    cancelSettleTimer();
    streamActive = false;
    streamSource = null;
    lastInteractionTime = 0;
    contactHeld = false;
  }

  function armSettleTimer(delay = settleDelay) {
    cancelSettleTimer();
    settleTimerId = setTimer(() => {
      settleTimerId = null;
      streamActive = false;
      streamSource = null;
      if (disposed || contextLost || !view || doc?.hidden || engine.getState().exiting) return;
      if (lastRenderedInteracting && rafId === null) {
        scheduleRender();
      }
    }, delay);
    if (settleTimerId && typeof settleTimerId.unref === 'function') {
      settleTimerId.unref();
    }
  }

  function markInteraction(source) {
    if (disposed || contextLost || !view || doc?.hidden) return;
    const time = now();
    let delay = settleDelay;
    if (source === 'wheel') {
      // A trackpad sends events every frame, so a short silence already means it
      // stopped. Trust that only after a dense stream has lasted as long as the
      // normal wait. Notched wheels and slowing momentum keep the longer delay.
      const gap = time - lastInteractionTime;
      wheelGap = streamActive && streamSource === 'wheel' ? Math.max(gap, wheelGap - gap) : settleDelay;
      delay = Math.min(settleDelay, Math.max(TOUCH_RELEASE_SETTLE_MS, wheelGap * 4));
    }
    contactHeld = false;
    streamActive = true;
    streamSource = source;
    lastInteractionTime = time;
    armSettleTimer(delay);
  }

  // A finger can land just before the map sharpens. Hold that slow frame back so
  // it does not run ahead of the drag. One hold per gesture keeps a resting
  // finger or repeated taps from leaving the map soft.
  function holdSettleForContact() {
    if (!lastRenderedInteracting || contactHeld) return;
    markInteraction('pointer');
    contactHeld = true;
  }

  function endInteractionPromptly(source = null) {
    if (source && streamSource !== source) return;
    cancelSettleTimer();
    streamActive = false;
    streamSource = null;
    if (disposed || contextLost || !view || doc?.hidden || engine.getState().exiting) return;
    if (lastRenderedInteracting) {
      scheduleRender();
    }
  }

  function resetInputs() {
    keys.clear();
    pointers.clear();
    singlePan = null;
    twoFinger = null;
    pendingWheel = null;
    stick = null;
    stickX = 0;
    stickY = 0;
    stickHold = 0;
    stickSprint = false;
    suppressLabelClickUntil = 0;
    setKnobTransform('translate3d(0px, 0px, 0)');
  }

  function cancelLoop() {
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
  }

  function flushPendingPan() {
    if (!singlePan || !singlePan.hasPendingPan) return false;
    const fromX = singlePan.appliedX;
    const fromY = singlePan.appliedY;
    const toX = singlePan.pendingX;
    const toY = singlePan.pendingY;
    singlePan.appliedX = toX;
    singlePan.appliedY = toY;
    singlePan.hasPendingPan = false;
    const dpx = toX - fromX;
    const dpy = toY - fromY;
    if (dpx === 0 && dpy === 0) return false;

    const prevUnproj = cachedUnproject(fromX, fromY);
    const curUnproj = cachedUnproject(toX, toY);
    const res = engine.panByDelta(dpx, dpy, prevUnproj, curUnproj);
    const ts = singlePan.pendingTime || now();
    const dt = Math.max(0.004, (ts - singlePan.lastTime) / 1000);
    singlePan.lastTime = ts;
    const instVx = (res.dx || 0) / dt;
    const instVz = (res.dz || 0) / dt;
    singlePan.vx = singlePan.vx * 0.45 + instVx * 0.55;
    singlePan.vz = singlePan.vz * 0.45 + instVz * 0.55;
    emitFollowIfStopped(res.followStopped);
    return true;
  }

  function flushPendingWheel() {
    if (!pendingWheel) return false;
    const { factor, x, y } = pendingWheel;
    pendingWheel = null;
    const { width, height } = canvasSize();
    return engine.zoomAround(factor, x, y, width, height, cachedUnproject(x, y));
  }

  function readWalkInput(dt, state = engine.getState()) {
    if (!state.walkActive) return null;
    const down = (a, b) => Number(keys.has(a) || keys.has(b));
    const forward = down('w', 'arrowup') - down('s', 'arrowdown') + stickY;
    const right = down('d', 'arrowright') - down('a', 'arrowleft') + stickX;
    const rotate = down('e', 'e') - down('q', 'q');
    const mag = Math.hypot(stickX, stickY);
    stickHold = mag > 0.85 ? stickHold + dt : 0;
    stickSprint = stickHold >= 0.18 || (stickSprint && mag > 0.65);
    return {
      forward,
      right,
      rotate,
      sprint: stickSprint || keys.has('shift'),
    };
  }

  function syncHud(state = engine.getState()) {
    if (walkBtn && walkBtn.hidden !== Boolean(state.gps)) walkBtn.hidden = Boolean(state.gps);
    const heading = `rotate(${-state.camera.bearing}rad)`;
    if (needle.style.transform !== heading) needle.style.transform = heading;
    if (hudFollow !== state.followEnabled) {
      hudFollow = state.followEnabled;
      followBtn?.setAttribute('aria-pressed', state.followEnabled ? 'true' : 'false');
    }
    if (hudWalk !== state.walkActive) {
      hudWalk = state.walkActive;
      walkBtn?.setAttribute('aria-pressed', state.walkActive ? 'true' : 'false');
      if (walkPad) walkPad.hidden = !state.walkActive;
    }
  }

  function syncLabels(frame, state = engine.getState()) {
    if (!view || typeof view.project !== 'function') return;
    const { width, height } = canvasSize();
    // GPS can move without a camera change. Project the fix itself even if
    // a roof obscures the avatar or Walk has an independent virtual position.
    const fix = state.gps && view.project(state.gps.x, state.gps.z, 0);
    if (fix) {
      const transform = `translate3d(${fix[0]}px,${fix[1]}px,0)`;
      if (locationDot.style.transform !== transform) locationDot.style.transform = transform;
    }
    locationDot.hidden = !fix;
    const hasPlayer = Boolean(frame.player);
    if (
      !labelsDirty &&
      lastLabelSig &&
      lastLabelSig.facilities === state.facilities &&
      lastLabelSig.selectedId === state.selectedId &&
      lastLabelSig.walkActive === state.walkActive &&
      lastLabelSig.hasPlayer === hasPlayer &&
      lastLabelSig.width === width &&
      lastLabelSig.height === height &&
      lastLabelSig.topMargin === topMargin &&
      lastLabelSig.bottomMargin === bottomMargin &&
      lastLabelSig.leftInset === leftInset &&
      lastLabelSig.rightInset === rightInset &&
      lastLabelSig.walkClear === walkClear &&
      lastLabelSig.x === frame.x &&
      lastLabelSig.z === frame.z &&
      lastLabelSig.mpp === frame.mpp &&
      lastLabelSig.bearing === frame.bearing &&
      lastLabelSig.tilt === frame.tilt
    ) {
      return;
    }
    labelsDirty = false;
    lastLabelSig = {
      facilities: state.facilities,
      selectedId: state.selectedId,
      walkActive: state.walkActive,
      hasPlayer,
      width,
      height,
      topMargin,
      bottomMargin,
      leftInset,
      rightInset,
      walkClear,
      x: frame.x,
      z: frame.z,
      mpp: frame.mpp,
      bearing: frame.bearing,
      tilt: frame.tilt,
    };
    updateLabels(state.facilities, {
      topMargin,
      bottomMargin,
      leftInset,
      rightInset,
      walkClear,
      walkActive: state.walkActive && touchPointer?.matches,
      selectedId: state.selectedId,
      project: (x, z, lift = 2) => {
        try {
          return view.project(x, z, lift);
        } catch {
          return null;
        }
      },
      width,
      height,
      focusX: frame.x,
      focusZ: frame.z,
      mpp: frame.mpp,
    });
  }

  function emitError(error, reason = 'render-error') {
    const message = error instanceof Error ? error.message : String(error || '3D map error');
    cancelLoop();
    clearInteractionState();
    resetInputs();
    dispatchHostEvent(host, 'visca-map-error', { message, reason });
  }

  function emitTiltIfChanged(tilt = engine.getState().camera.tilt) {
    if (disposed) return;
    if (
      lastEmittedTilt !== null &&
      Math.abs(tilt - lastEmittedTilt) <= TILT_EVENT_EPS &&
      (tilt === lastEmittedTilt || (tilt !== MIN_TILT && tilt !== MAX_TILT))
    ) {
      return;
    }
    lastEmittedTilt = tilt;
    dispatchHostEvent(host, 'visca-map-tilt', { tilt });
  }

  let waitingForFrame = false;
  function renderFrame(frame) {
    if (!view || contextLost || disposed) return false;
    try {
      const renderer = view;
      function present() {
        if (renderer !== view || disposed || contextLost) return;
        lastPresentedFrame = frame;
        renderVersion += 1;
        lastUnproj = null;
        syncLabels(frame, engine.getState());
        if (waitingForFrame) {
          waitingForFrame = false;
          if (renderer.async) markInteraction('external');
          dispatchHostEvent(host, 'visca-map-ready');
        }
      }
      lastRenderedInteracting = Boolean(frame.interacting);
      const state = engine.getState();
      syncHud(state);
      if (renderer.render(frame, present, emitError) !== false) present();
      emitTiltIfChanged(state.camera.tilt);
      if (!state.followEnabled && !state.exiting) {
        const { mpp, bearing, tilt } = frame;
        dispatchHostEvent(host, 'visca-map-camera', { ...xzToLatLng(frame), mpp, bearing, tilt });
      }
      return true;
    } catch (error) {
      cleanupView();
      emitError(error, 'render-error');
      return false;
    }
  }

  function scheduleRender() {
    dirty = true;
    if (rafId !== null || disposed || contextLost || !view) return;
    if (doc?.hidden) return;
    lastTimestamp = now();
    rafId = requestFrame(onTick);
  }

  function onTick(ts) {
    rafId = null;
    if (disposed || contextLost || !view || doc?.hidden) return;

    const currentTs = Number.isFinite(ts) ? ts : now();
    const dt = lastTimestamp > 0 ? Math.min(0.12, Math.max(0, (currentTs - lastTimestamp) / 1000)) : 1 / 60;
    lastTimestamp = currentTs;

    flushPendingPan();
    flushPendingWheel();

    if (streamActive && now() - lastInteractionTime >= settleDelay) {
      streamActive = false;
      streamSource = null;
      cancelSettleTimer();
    }

    const walkIn = readWalkInput(dt);
    const { frame, needsMoreFrames, exitDetail } = engine.step(dt, walkIn);
    dirty = false;

    frame.interacting = Boolean(exitDetail || needsMoreFrames || streamActive);

    const ok = renderFrame(frame);
    if (!ok) return;

    if (exitDetail) {
      cancelLoop();
      clearInteractionState();
      dispatchHostEvent(host, 'visca-map-exit', exitDetail);
      return;
    }

    if (dirty || needsMoreFrames) {
      rafId = requestFrame(onTick);
    }
  }

  function emitFollowIfStopped(stopped) {
    if (stopped) {
      syncHud();
      dispatchHostEvent(host, 'visca-map-follow', { enabled: false, reason: 'gesture' });
    }
  }

  function cleanupView() {
    cancelLoop();
    clearInteractionState();
    resetInputs();
    lastRenderedInteracting = false;
    hudFollow = null;
    hudWalk = null;
    renderVersion += 1;
    lastUnproj = null;
    lastPresentedFrame = null;
    topMargin = undefined;
    bottomMargin = undefined;
    leftInset = undefined;
    rightInset = undefined;
    walkClear = undefined;
    labelsDirty = true;
    lastLabelSig = null;
    invalidateLayout();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (events) {
      events.abort();
      events = null;
    }
    if (view) {
      const current = view;
      view = null;
      try {
        current.dispose?.();
      } catch {
        // Ignore teardown errors during cleanup.
      }
    }
  }

  function flatten() {
    return api.exit({ preserveBearing: true });
  }

  function resetNorth() {
    flushPendingPan();
    flushPendingWheel();
    if (engine.getState().camera.tilt <= FLAT_TILT_EPS) {
      engine.setTilt(MIN_TILT);
      return api.exit();
    }
    engine.resetNorth();
    scheduleRender();
  }

  function bindEvents(signal) {
    compass.addEventListener('click', resetNorth, { signal });
    // Bottom controls
    zoomInBtn?.addEventListener(
      'click',
      () => {
        engine.zoomStep(1);
        scheduleRender();
      },
      { signal },
    );

    zoomOutBtn?.addEventListener(
      'click',
      () => {
        engine.zoomStep(-1);
        scheduleRender();
      },
      { signal },
    );

    followBtn?.addEventListener(
      'click',
      () => {
        const res = engine.toggleFollow();
        if (!res.changed) return;
        syncHud();
        dispatchHostEvent(host, 'visca-map-follow', { enabled: res.enabled });
        scheduleRender();
      },
      { signal },
    );

    walkBtn?.addEventListener(
      'click',
      () => {
        const res = engine.toggleWalk();
        if (!res.active) resetInputs();
        syncHud();
        emitFollowIfStopped(res.followStopped);
        scheduleRender();
      },
      { signal },
    );

    // Virtual walk joystick
    joystickEl?.addEventListener(
      'pointerdown',
      e => {
        e.stopPropagation();
        e.preventDefault();
        const rect = typeof joystickEl.getBoundingClientRect === 'function'
          ? joystickEl.getBoundingClientRect()
          : { left: 0, top: 0, width: 96, height: 96 };
        stick = {
          id: e.pointerId,
          cx: rect.left + rect.width * 0.5,
          cy: rect.top + rect.height * 0.5,
        };
        if (typeof joystickEl.setPointerCapture === 'function') {
          try {
            joystickEl.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic events in tests may not have active pointer IDs.
          }
        }
        const changed = updateStick(e.clientX, e.clientY);
        if (changed || Math.hypot(stickX, stickY) > 1e-4) {
          scheduleRender();
        }
      },
      { signal },
    );

    function updateStick(clientX, clientY) {
      if (!stick) return false;
      const dx = (clientX ?? stick.cx) - stick.cx;
      const dy = (clientY ?? stick.cy) - stick.cy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(JOYSTICK_RADIUS, dist);
      const nx = dist > 1e-4 ? (dx / dist) * (clamped / JOYSTICK_RADIUS) : 0;
      const ny = dist > 1e-4 ? -(dy / dist) * (clamped / JOYSTICK_RADIUS) : 0;
      const changed = Math.abs(nx - stickX) > 1e-6 || Math.abs(ny - stickY) > 1e-6;
      stickX = nx;
      stickY = ny;
      setKnobTransform(`translate3d(${Math.round(nx * 26)}px, ${Math.round(-ny * 26)}px, 0)`);
      return changed;
    }

    joystickEl?.addEventListener(
      'pointermove',
      e => {
        if (!stick || e.pointerId !== stick.id) return;
        e.stopPropagation();
        const changed = updateStick(e.clientX, e.clientY);
        if (changed && (Math.hypot(stickX, stickY) > 1e-4 || engine.isActive() || lastRenderedInteracting)) {
          scheduleRender();
        }
      },
      { signal },
    );

    const releaseStick = e => {
      if (!stick || e.pointerId !== stick.id) return;
      const hadDeflection = Math.hypot(stickX, stickY) > 1e-4;
      stick = null;
      stickX = 0;
      stickY = 0;
      stickHold = 0;
      stickSprint = false;
      setKnobTransform('translate3d(0px, 0px, 0)');
      if (hadDeflection || engine.isActive() || lastRenderedInteracting) {
        scheduleRender();
      }
    };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      joystickEl?.addEventListener(ev, releaseStick, { signal });
    }

    function isExplicitOrbitPointer(e) {
      return e.button === 2 || Boolean(e.ctrlKey || e.shiftKey);
    }

    // Canvas gestures: drag/pan, right/shift orbit, multi-touch pinch/zoom/rotate/tilt
    function onSurface(type, listener, options) {
      canvas.addEventListener(type, listener, options);
      labelsLayer.addEventListener(
        type,
        e => {
          if (type === 'pointerdown') {
            if (!isExplicitOrbitPointer(e)) {
              suppressLabelClickUntil = 0;
              // A finger can land on any of the pin buttons during a pan or
              // pinch. Keep implicit capture on that button for a genuine tap.
              if (e.pointerType === 'touch') listener(e, true);
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            suppressLabelClickUntil = now() + LABEL_CLICK_SUPPRESS_MS;
          }
          listener(e);
        },
        { ...options, capture: true },
      );
    }
    labelsLayer.addEventListener(
      'click',
      e => {
        const suppressed =
          isExplicitOrbitPointer(e) ||
          Boolean(singlePan?.explicitOrbit) ||
          (e.detail !== 0 && suppressLabelClickUntil > 0 && now() <= suppressLabelClickUntil);
        if (!suppressed) return;
        suppressLabelClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
      },
      { signal, capture: true },
    );
    onSurface(
      'contextmenu',
      e => {
        e.preventDefault();
      },
      { signal },
    );

    function initTwoFingerState() {
      flushPendingPan();
      const entries = [...pointers.entries()];
      if (entries.length < 2) {
        twoFinger = null;
        return;
      }
      const [[idA, a], [idB, b]] = entries;
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5;
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const startCam = engine.getState().camera;
      twoFinger = {
        idA,
        idB,
        startA: { x: a.x, y: a.y },
        startB: { x: b.x, y: b.y },
        startMidX: midX,
        startMidY: midY,
        startDist: dist,
        startAngle: angle,
        startCam,
        runA: { dx: 0, dy: 0 },
        runB: { dx: 0, dy: 0 },
        midX,
        midY,
        dist,
        angle,
        rotateUnlocked: false,
        tiltMode: false,
        pinchTiltActive: false,
        pinchRotateLocked: false,
        flattenTracker: createFlattenTracker(startCam.tilt),
      };
      singlePan = null;
    }

    onSurface(
      'pointerdown',
      (e, pinTouch = false) => {
        const state = engine.getState();
        if (state.exiting) return;
        flushPendingWheel();
        const pt = localPoint(e, pointers.size === 0);
        // Catch the current fling on contact, before the next drag clears tap slop.
        const caughtFling = pointers.size === 0 && engine.stopInertia();
        if (caughtFling) markInteraction('pointer');
        else if (pointers.size === 0) holdSettleForContact();
        if (!pinTouch && typeof canvas.focus === 'function') {
          canvas.focus({ preventScroll: true });
        }
        if (!pinTouch && typeof canvas.setPointerCapture === 'function') {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // Ignore synthetic pointer events.
          }
        }

        pointers.set(e.pointerId, {
          pinTouch,
          caughtFling,
          x: pt.x,
          y: pt.y,
          startX: pt.x,
          startY: pt.y,
          button: e.button ?? 0,
          shiftKey: Boolean(e.shiftKey),
          ctrlKey: Boolean(e.ctrlKey),
        });

        if (pointers.size === 1) {
          const explicitOrbit = e.button === 2 || Boolean(e.shiftKey || e.ctrlKey);
          const isOrbit = state.walkActive || explicitOrbit;
          singlePan = {
            id: e.pointerId,
            orbit: isOrbit,
            explicitOrbit,
            moved: false,
            vx: 0,
            vz: 0,
            lastTime: now(),
            appliedX: pt.x,
            appliedY: pt.y,
            pendingX: pt.x,
            pendingY: pt.y,
            hasPendingPan: false,
            pendingTime: 0,
            flattenTracker: null,
            afterTwoFingerFlatten: false,
            inheritedFlattenTracker: null,
          };
          twoFinger = null;
        } else if (pointers.size === 2) {
          for (const pointer of pointers.values()) pointer.multiTouch = true;
          initTwoFingerState();
        }
      },
      { signal },
    );

    const onPointerMove = e => {
      const entry = pointers.get(e.pointerId);
      if (!entry) return;
      const state = engine.getState();
      if (state.exiting) return;
      const pt = localPoint(e);
      const dpx = pt.x - entry.x;
      const dpy = pt.y - entry.y;
      if (dpx === 0 && dpy === 0) return;
      entry.x = pt.x;
      entry.y = pt.y;

        if (pointers.size === 2 && twoFinger) {
          const a = pointers.get(twoFinger.idA);
          const b = pointers.get(twoFinger.idB);
          if (!a || !b) return;
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.y + b.y) * 0.5;
          const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
          const angle = Math.atan2(b.y - a.y, b.x - a.x);

          const dMidX = midX - twoFinger.midX;
          const dMidY = midY - twoFinger.midY;
          const scale = twoFinger.dist / dist;
          const rawDAng = wrapAngle(angle - twoFinger.angle);

          const daX = a.x - twoFinger.startA.x;
          const daY = a.y - twoFinger.startA.y;
          const dbX = b.x - twoFinger.startB.x;
          const dbY = b.y - twoFinger.startB.y;
          const netDx = midX - twoFinger.startMidX;
          const netDy = midY - twoFinger.startMidY;
          const netScale = dist / twoFinger.startDist;
          const netAngle = Math.abs(wrapAngle(angle - twoFinger.startAngle));

          const distA = Math.hypot(daX, daY);
          const distB = Math.hypot(dbX, dbY);
          const bothMoved = distA >= 6 && distB >= 6;
          const sameDirY = daY * dbY > 0;
          const minAbsY = Math.min(Math.abs(daY), Math.abs(dbY));
          const maxAbsY = Math.max(Math.abs(daY), Math.abs(dbY));
          const parallelVertical =
            sameDirY && minAbsY >= 6 && maxAbsY > 0 && minAbsY >= maxAbsY * 0.45;
          const mostlyVertical =
            Math.abs(netDy) >= 10 && Math.abs(netDy) > Math.abs(netDx) * 1.5;
          const steadySpan = Math.abs(netScale - 1) < 0.14 && netAngle < 0.18;

          // Track continuous per-finger vertical run so pinch/rotate can transition
          // cleanly into flatten or combine simultaneously with parallel vertical flatten.
          const movedRun = e.pointerId === twoFinger.idA ? twoFinger.runA : twoFinger.runB;
          if (dpy !== 0 && movedRun.dy !== 0 && dpy * movedRun.dy < 0) {
            twoFinger.runA = { dx: 0, dy: 0 };
            twoFinger.runB = { dx: 0, dy: 0 };
          }
          const activeRun = e.pointerId === twoFinger.idA ? twoFinger.runA : twoFinger.runB;
          activeRun.dx += dpx;
          activeRun.dy += dpy;

          const rSameDirY = twoFinger.runA.dy * twoFinger.runB.dy > 0;
          const rMinAbsY = Math.min(Math.abs(twoFinger.runA.dy), Math.abs(twoFinger.runB.dy));
          const rMaxAbsY = Math.max(Math.abs(twoFinger.runA.dy), Math.abs(twoFinger.runB.dy));
          const rMidDx = (twoFinger.runA.dx + twoFinger.runB.dx) * 0.5;
          const rMidDy = (twoFinger.runA.dy + twoFinger.runB.dy) * 0.5;
          const rAvgAbsX =
            (Math.abs(twoFinger.runA.dx) + Math.abs(twoFinger.runB.dx)) * 0.5;
          const rSpanDx = Math.abs(twoFinger.runB.dx - twoFinger.runA.dx);
          const rParallelVertical =
            rSameDirY && rMinAbsY >= 8 && rMaxAbsY > 0 && rMinAbsY >= rMaxAbsY * 0.45;
          const rMostlyVertical =
            Math.abs(rMidDy) >= 12 &&
            Math.abs(rMidDy) > Math.abs(rMidDx) * 1.5 &&
            Math.abs(rMidDy) >= rAvgAbsX * 0.55;

          let justEnteredTilt = false;
          let justEnteredPinchTilt = false;
          if (!twoFinger.tiltMode && !twoFinger.pinchTiltActive) {
            if (!twoFinger.pinchRotateLocked && parallelVertical && mostlyVertical && steadySpan) {
              twoFinger.tiltMode = true;
              justEnteredTilt = true;
            } else if (rParallelVertical && rMostlyVertical) {
              // Simultaneous pinch+flatten or post-pinch/rotate parallel vertical flatten
              twoFinger.pinchRotateLocked = true;
              twoFinger.pinchTiltActive = true;
              justEnteredPinchTilt = true;
            } else if (
              !twoFinger.pinchRotateLocked &&
              ((bothMoved &&
                (!sameDirY ||
                  Math.abs(netScale - 1) >= 0.16 ||
                  netAngle >= 0.22 ||
                  (Math.abs(netDx) >= 16 && Math.abs(netDx) > Math.abs(netDy) * 1.3))) ||
                (Math.abs(netDx) >= 24 && Math.abs(netDx) > Math.abs(netDy) * 1.8))
            ) {
              twoFinger.pinchRotateLocked = true;
            }

            // Reset vertical run when fingers clearly move in opposing vertical directions,
            // strongly horizontally, or in a pure horizontal pinch without vertical flatten,
            // so a subsequent downward flatten starts cleanly.
            const rDistA = Math.hypot(twoFinger.runA.dx, twoFinger.runA.dy);
            const rDistB = Math.hypot(twoFinger.runB.dx, twoFinger.runB.dy);
            if (
              !twoFinger.tiltMode &&
              !twoFinger.pinchTiltActive &&
              rDistA >= 6 &&
              rDistB >= 6 &&
              (twoFinger.runA.dy * twoFinger.runB.dy < 0 ||
                (Math.abs(rMidDx) >= 14 && Math.abs(rMidDx) > Math.abs(rMidDy) * 1.2) ||
                (rSpanDx >= 24 && rMinAbsY < 8))
            ) {
              twoFinger.runA = { dx: 0, dy: 0 };
              twoFinger.runB = { dx: 0, dy: 0 };
            }
          }

          if (!twoFinger.tiltMode && !twoFinger.rotateUnlocked && netAngle > 0.06) {
            twoFinger.rotateUnlocked = true;
          }

          const { width, height } = canvasSize();
          let res = { followStopped: false };
          if (twoFinger.tiltMode) {
            const prevTilt = justEnteredTilt ? twoFinger.startCam.tilt : state.camera.tilt;
            if (justEnteredTilt) {
              engine.restoreCameraPose({
                ...twoFinger.startCam,
                tilt: twoFinger.startCam.tilt - netDy * TILT_DRAG_RAD_PER_PX,
              });
            } else {
              res = engine.applyTwoFinger({
                tiltDelta: -dMidY * TILT_DRAG_RAD_PER_PX,
                midPx: midX,
                midPy: midY,
                width,
                height,
              });
            }
            const nextState = engine.getState();
            twoFinger.flattenTracker.record(
              prevTilt,
              nextState.camera.tilt,
              justEnteredTilt ? netDx : dMidX,
              justEnteredTilt ? netDy : dMidY,
            );
            syncHud(nextState);
            emitTiltIfChanged(nextState.camera.tilt);
          } else if (twoFinger.pinchTiltActive) {
            const prevTilt = state.camera.tilt;
            const tiltStepDy = justEnteredPinchTilt ? Math.sign(rMidDy) * rMinAbsY : dMidY;
            const allowTwoFingerPan =
              twoFinger.pinchRotateLocked || (distA >= 2 && distB >= 2);
            res = engine.applyTwoFinger({
              dMidX: allowTwoFingerPan ? dMidX : 0,
              dMidY: 0,
              scale,
              dAngle: twoFinger.rotateUnlocked ? rawDAng : 0,
              tiltDelta: -tiltStepDy * TILT_DRAG_RAD_PER_PX,
              midPx: midX,
              midPy: midY,
              width,
              height,
              unprojMid: Math.abs(scale - 1) > 1e-5 ? cachedUnproject(midX, midY) : null,
            });
            const nextState = engine.getState();
            twoFinger.flattenTracker.record(
              prevTilt,
              nextState.camera.tilt,
              justEnteredPinchTilt ? rMidDx : dMidX,
              tiltStepDy,
            );
            syncHud(nextState);
            emitTiltIfChanged(nextState.camera.tilt);
          } else {
            const allowTwoFingerPan =
              twoFinger.pinchRotateLocked || (distA >= 2 && distB >= 2);
            res = engine.applyTwoFinger({
              dMidX: allowTwoFingerPan ? dMidX : 0,
              dMidY: allowTwoFingerPan ? dMidY : 0,
              scale,
              dAngle: twoFinger.rotateUnlocked ? rawDAng : 0,
              midPx: midX,
              midPy: midY,
              width,
              height,
              unprojMid: Math.abs(scale - 1) > 1e-5 ? cachedUnproject(midX, midY) : null,
            });
          }

          twoFinger.midX = midX;
          twoFinger.midY = midY;
          twoFinger.dist = dist;
          twoFinger.angle = angle;
          emitFollowIfStopped(res.followStopped);
          markInteraction('pointer');
          scheduleRender();
          return;
        }

        if (pointers.size === 1 && singlePan && singlePan.id === e.pointerId) {
          const deadzone = singlePan.afterTwoFingerFlatten ? 12 : 4;
          if (!singlePan.moved && Math.hypot(pt.x - entry.startX, pt.y - entry.startY) < deadzone) {
            singlePan.appliedX = pt.x;
            singlePan.appliedY = pt.y;
            return;
          }
          const firstMove = !singlePan.moved;
          singlePan.moved = true;
          if (firstMove && singlePan.inheritedFlattenTracker) {
            singlePan.inheritedFlattenTracker = null;
          }

          if (singlePan.orbit || e.shiftKey || e.ctrlKey) {
            flushPendingPan();
            const prevTilt = state.camera.tilt;
            if (!singlePan.flattenTracker) {
              singlePan.flattenTracker = createFlattenTracker(prevTilt);
            }
            engine.orbitByPixels(dpx, dpy);
            singlePan.appliedX = pt.x;
            singlePan.appliedY = pt.y;
            const nextState = engine.getState();
            const rawFromStartX = pt.x - entry.startX;
            const rawFromStartY = pt.y - entry.startY;
            const trackDpx =
              firstMove &&
              singlePan.orbit &&
              dpx * rawFromStartX > 0 &&
              Math.abs(rawFromStartX) > Math.abs(dpx)
                ? rawFromStartX
                : dpx;
            const trackDpy =
              firstMove &&
              singlePan.orbit &&
              dpy * rawFromStartY > 0 &&
              Math.abs(rawFromStartY) > Math.abs(dpy)
                ? rawFromStartY
                : dpy;
            singlePan.flattenTracker.record(prevTilt, nextState.camera.tilt, trackDpx, trackDpy);
            syncHud(nextState);
            emitTiltIfChanged(nextState.camera.tilt);
            markInteraction('pointer');
            scheduleRender();
            return;
          }

          singlePan.flattenTracker = null;
          singlePan.pendingX = pt.x;
          singlePan.pendingY = pt.y;
          singlePan.hasPendingPan = true;
          singlePan.pendingTime = now();
          markInteraction('pointer');
          scheduleRender();
        }
    };

    canvas.addEventListener('pointermove', onPointerMove, { signal });
    labelsLayer.addEventListener(
      'pointermove',
      e => {
        const pointer = pointers.get(e.pointerId);
        if (!pointer) return;
        if (!pointer.pinTouch) e.stopPropagation();
        onPointerMove(e);
      },
      { signal, capture: true },
    );
    win.addEventListener('pointermove', onPointerMove, { signal });

    const onPointerEnd = e => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      const endedExplicitOrbit = Boolean(singlePan?.id === e.pointerId && singlePan.explicitOrbit);
      if (singlePan && singlePan.id === e.pointerId) {
        flushPendingPan();
      }
      pointers.delete(e.pointerId);
      const usedPinGesture = pointer.pinTouch &&
        (pointer.caughtFling || pointer.multiTouch || singlePan?.moved || e.type !== 'pointerup');
      if (endedExplicitOrbit || usedPinGesture) {
        suppressLabelClickUntil = now() + LABEL_CLICK_SUPPRESS_MS;
      }

      if (pointers.size === 0) {
        const state = engine.getState();
        const activeTracker =
          singlePan?.flattenTracker ||
          singlePan?.inheritedFlattenTracker ||
          twoFinger?.flattenTracker ||
          null;
        const shouldAutoExit =
          !state.exiting &&
          Boolean(activeTracker?.shouldExitAt(state.camera.tilt));

        if (shouldAutoExit) {
          singlePan = null;
          twoFinger = null;
          flatten();
          return;
        }

        let inertiaStarted = false;
        if (e.type === 'pointerup' && singlePan && !singlePan.orbit && singlePan.moved) {
          const age = now() - singlePan.lastTime;
          if (age < 85) {
            engine.startInertia(singlePan.vx, singlePan.vz);
            inertiaStarted = engine.isActive();
          }
        }
        singlePan = null;
        twoFinger = null;

        if (inertiaStarted) {
          if (streamSource === 'pointer') {
            cancelSettleTimer();
            streamActive = false;
            streamSource = null;
          }
          scheduleRender();
        } else if (e.pointerType !== 'touch' && Math.min(cachedWidth, cachedHeight) > 500) {
          endInteractionPromptly('pointer');
        } else if (streamSource === 'pointer') {
          // Bridge short pinch bursts without keeping a soft image on screen
          // for the entire wheel timeout. Never extend an existing deadline.
          const remaining = settleDelay - (now() - lastInteractionTime);
          if (remaining > TOUCH_RELEASE_SETTLE_MS) armSettleTimer(TOUCH_RELEASE_SETTLE_MS);
        }
      } else if (pointers.size === 1) {
        const [remId, rem] = pointers.entries().next().value;
        const state = engine.getState();
        const inheritedFlattenTracker = twoFinger?.flattenTracker || null;
        const afterTwoFingerFlatten = Boolean(
          inheritedFlattenTracker?.shouldExitAt(state.camera.tilt),
        );
        twoFinger = null;
        rem.startX = rem.x;
        rem.startY = rem.y;
        const explicitOrbit = rem.button === 2 || Boolean(rem.shiftKey || rem.ctrlKey);
        singlePan = {
          id: remId,
          orbit: state.walkActive || explicitOrbit,
          explicitOrbit,
          moved: false,
          vx: 0,
          vz: 0,
          lastTime: now(),
          appliedX: rem.x,
          appliedY: rem.y,
          pendingX: rem.x,
          pendingY: rem.y,
          hasPendingPan: false,
          pendingTime: 0,
          flattenTracker: null,
          afterTwoFingerFlatten,
          inheritedFlattenTracker,
        };
      } else {
        initTwoFingerState();
      }
    };

    for (const ev of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(ev, onPointerEnd, { signal });
      labelsLayer.addEventListener(
        ev,
        e => {
          const pointer = pointers.get(e.pointerId);
          if (!pointer) return;
          if (!pointer.pinTouch) e.stopPropagation();
          onPointerEnd(e);
        },
        { signal, capture: true },
      );
      win.addEventListener(ev, onPointerEnd, { signal, capture: true });
    }
    canvas.addEventListener('lostpointercapture', onPointerEnd, { signal });

    // Wheel / trackpad anchored zoom, and Shift+wheel vertical tilt
    onSurface(
      'wheel',
      e => {
        const state = engine.getState();
        if (state.exiting) return;
        e.preventDefault();
        const rawDeltaY = e.deltaY || 0;
        const rawDeltaX = e.deltaX || 0;
        const unitScale = e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 240 : 1;

        if (e.shiftKey && !e.ctrlKey) {
          flushPendingPan();
          flushPendingWheel();
          const primaryDelta =
            Math.abs(rawDeltaY) >= Math.abs(rawDeltaX) ? rawDeltaY : rawDeltaX;
          const delta = Math.max(-240, Math.min(240, primaryDelta * unitScale));
          if (Math.abs(delta) < 1e-6) return;
          const tiltDelta = -delta * SHIFT_WHEEL_TILT_RAD_PER_PX;
          const prevTilt = state.camera.tilt;
          engine.setTilt(prevTilt + tiltDelta);
          const nextState = engine.getState();
          const nextTilt = nextState.camera.tilt;
          if (tiltDelta < 0 && nextTilt <= FLAT_TILT_EPS) {
            flatten();
            return;
          }
          syncHud(nextState);
          emitTiltIfChanged(nextTilt);
          if (Math.abs(nextTilt - prevTilt) > 1e-9) {
            markInteraction('wheel');
            scheduleRender();
          }
          return;
        }

        if (Math.abs(rawDeltaY) < 1e-9) return;
        const pt = localPoint(e, !streamActive || streamSource !== 'wheel');
        const zoomScale = e.ctrlKey ? 1 : unitScale;
        const delta = Math.max(-240, Math.min(240, rawDeltaY * zoomScale));
        const factor = Math.exp(delta * (e.ctrlKey ? 0.006 : 0.0018));
        const nextFactor = pendingWheel ? pendingWheel.factor * factor : factor;
        const camMpp = state.camera.mpp;
        if (
          (nextFactor < 1 && camMpp <= MIN_MPP + 1e-9) ||
          (nextFactor > 1 && camMpp >= MAX_MPP - 1e-9)
        ) {
          return;
        }
        if (pendingWheel) {
          pendingWheel.factor = nextFactor;
          pendingWheel.x = pt.x;
          pendingWheel.y = pt.y;
        } else {
          pendingWheel = { factor, x: pt.x, y: pt.y };
        }
        markInteraction('wheel');
        scheduleRender();
      },
      { signal, passive: false },
    );

    // Keyboard controls (never intercept Escape or external search inputs)
    win.addEventListener(
      'keydown',
      e => {
        if (suppressLabelClickUntil > 0 && (e.key === 'Enter' || e.key === ' ')) {
          suppressLabelClickUntil = 0;
        }
        const state = engine.getState();
        if (state.exiting) return;
        if (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
        if (isEditableTarget(e)) return;

        const key = String(e.key || '').toLowerCase();

        if (state.walkActive) {
          if (
            key === 'w' ||
            key === 'a' ||
            key === 's' ||
            key === 'd' ||
            key === 'q' ||
            key === 'e' ||
            key === 'shift' ||
            key.startsWith('arrow')
          ) {
            if (key.startsWith('arrow')) e.preventDefault();
            const isNewKey = !keys.has(key);
            keys.add(key);
            if (isNewKey || rafId === null) {
              scheduleRender();
            }
          }
          return;
        }

        // Only handle map navigation keys when this map element owns focus
        const activeInMap =
          doc?.activeElement === host ||
          (root.activeElement !== null && root.activeElement !== undefined);
        if (!activeInMap) return;

        if (e.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
          e.preventDefault();
          flushPendingPan();
          flushPendingWheel();
          engine.setTilt(state.camera.tilt + (key === 'arrowup' ? 0.12 : -0.12));
          const nextTilt = engine.getState().camera.tilt;
          if (key === 'arrowdown' && nextTilt <= FLAT_TILT_EPS) {
            flatten();
          } else {
            emitTiltIfChanged(nextTilt);
            markInteraction('key');
            scheduleRender();
          }
        } else if (e.shiftKey && (key === 'arrowleft' || key === 'arrowright')) {
          e.preventDefault();
          flushPendingPan();
          flushPendingWheel();
          const delta = key === 'arrowleft' ? -KEYBOARD_BEARING_STEP : KEYBOARD_BEARING_STEP;
          engine.restoreCameraPose({ bearing: engine.getState().camera.bearing + delta });
          syncHud();
          markInteraction('key');
          scheduleRender();
        } else if (key === '+' || key === '=') {
          e.preventDefault();
          flushPendingPan();
          flushPendingWheel();
          engine.zoomStep(1);
          scheduleRender();
        } else if (key === '-' || key === '_') {
          e.preventDefault();
          flushPendingPan();
          flushPendingWheel();
          engine.zoomStep(-1);
          scheduleRender();
        } else if (key === 'n') {
          e.preventDefault();
          resetNorth();
        } else if (key.startsWith('arrow')) {
          e.preventDefault();
          flushPendingPan();
          flushPendingWheel();
          const step = 48;
          const dpx = key === 'arrowleft' ? step : key === 'arrowright' ? -step : 0;
          const dpy = key === 'arrowup' ? step : key === 'arrowdown' ? -step : 0;
          const res = engine.panByDelta(dpx, dpy, null, null);
          emitFollowIfStopped(res.followStopped);
          markInteraction('key');
          scheduleRender();
        }
      },
      { signal },
    );

    win.addEventListener(
      'keyup',
      e => {
        const key = String(e.key || '').toLowerCase();
        keys.delete(key);
        const state = engine.getState();
        if (state.walkActive) {
          if (keys.size > 0 && rafId === null) {
            scheduleRender();
          }
        } else if (
          streamSource === 'key' &&
          (key.startsWith('arrow') || key === 'shift')
        ) {
          endInteractionPromptly('key');
        }
      },
      { signal },
    );

    win.addEventListener(
      'blur',
      () => {
        const hadActive = pointers.size > 0 || keys.size > 0 || stick !== null;
        flushPendingPan();
        flushPendingWheel();
        if (pointers.size && engine.getState().camera.tilt <= FLAT_TILT_EPS) {
          flatten();
          return;
        }
        resetInputs();
        if (hadActive) {
          endInteractionPromptly();
          if (engine.isActive()) scheduleRender();
        }
      },
      { signal },
    );

    doc?.addEventListener(
      'visibilitychange',
      () => {
        if (doc.hidden) {
          cancelLoop();
          clearInteractionState();
          resetInputs();
          lastRenderedInteracting = false;
        } else if (view && !contextLost && !disposed) {
          invalidateLayout();
          labelsDirty = true;
          renderVersion += 1;
          lastUnproj = null;
          try {
            view.resize?.();
          } catch {
            // Resize failure will surface on next render.
          }
          scheduleRender();
        }
      },
      { signal },
    );

    canvas.addEventListener(
      'webglcontextlost',
      e => {
        e.preventDefault?.();
        contextLost = true;
        lastPresentedFrame = null;
        emitError(new Error('WebGL context lost'), 'context-lost');
      },
      { signal },
    );

    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        if (disposed || !view) return;
        contextLost = false;
        invalidateLayout();
        labelsDirty = true;
        renderVersion += 1;
        lastUnproj = null;
        try {
          view.resize?.();
        } catch {
          // Handled on next render.
        }
        scheduleRender();
      },
      { signal },
    );

    const handleResize = () => {
      if (!view || contextLost || disposed) return;
      invalidateLayout();
      labelsDirty = true;
      renderVersion += 1;
      lastUnproj = null;
      try {
        view.resize?.();
        scheduleRender();
      } catch {
        // Handled on next render.
      }
    };

    const handleResizeEntries = entries => {
      if (!view || contextLost || disposed) return;
      if (
        Array.isArray(entries) &&
        entries.length > 0 &&
        entries.every(entry => entry?.target === labelsLayer)
      ) {
        if (layoutDirty) {
          labelsDirty = true;
          return;
        }
        if (!readLabelMargins()) return;
        labelsDirty = true;
        if (lastPresentedFrame && !doc?.hidden) {
          syncLabels(lastPresentedFrame, engine.getState());
        }
        return;
      }
      handleResize();
    };

    win.addEventListener('resize', handleResize, { signal });

    if (typeof win.ResizeObserver === 'function') {
      resizeObserver = new win.ResizeObserver(handleResizeEntries);
      resizeObserver.observe(host);
      resizeObserver.observe(labelsLayer, { box: 'content-box' });
    }
  }

  const api = {
    start(options = {}) {
      if (disposed) return;
      cleanupView();
      contextLost = false;

      lastEmittedTilt = null;

      if (typeof makeMapView !== 'function') {
        emitError(new Error('3D map renderer is unavailable'), 'missing-renderer');
        return;
      }

      const reduced =
        options.reducedMotion !== undefined
          ? Boolean(options.reducedMotion)
          : Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

      events = new AbortController();
      const { signal } = events;

      try {
        view = makeMapView(canvas, signal);
        if (!view || typeof view.render !== 'function') {
          throw new Error('Invalid 3D map view returned by makeMapView');
        }
        view.resize?.();
      } catch (error) {
        cleanupView();
        emitError(error, 'init-error');
        return;
      }

      const frame0 = engine.init({ ...options, reducedMotion: reduced });
      frame0.interacting = Boolean(view.async);
      lastEmittedTilt = frame0.tilt;
      invalidateLayout();
      labelsDirty = true;
      lastLabelSig = null;
      bindEvents(signal);

      // Keep the flat map visible until the first campus frame is on screen.
      waitingForFrame = true;
      const ok = renderFrame(frame0);
      if (!ok) return;

      if (engine.isActive()) {
        scheduleRender();
      }
    },

    setFacilities(list, selectedId) {
      const state = engine.getState();
      if (disposed || !state.started || state.exiting) return;
      engine.setFacilities(list, selectedId);
      labelsDirty = true;
      scheduleRender();
    },

    focusPlace(place) {
      if (disposed || !engine.getState().started) return;
      flushPendingPan();
      flushPendingWheel();
      const wasFollowing = engine.getState().followEnabled;
      if (engine.focusPlace(place)) {
        emitFollowIfStopped(wasFollowing);
        labelsDirty = true;
        syncHud();
        scheduleRender();
      }
    },

    setFollow(enabled) {
      if (disposed || enabled !== false) return;
      engine.toggleFollow(false);
      syncHud();
    },

    setGPS(fix) {
      if (disposed || !engine.getState().started) return;
      engine.setGPS(fix);
      if (engine.getState().gps && engine.getState().walkActive) {
        engine.toggleWalk(false);
        resetInputs();
      }
      syncHud();
      scheduleRender();
    },

    setBearing(bearing) {
      if (disposed || !Number.isFinite(bearing)) return;
      const state = engine.getState();
      if (!state.started || state.exiting) return;
      flushPendingPan();
      flushPendingWheel();
      const wasActive = engine.isActive();
      const prevBearing = engine.getState().camera.bearing;
      engine.restoreCameraPose({ bearing });
      const nextBearing = engine.getState().camera.bearing;
      if (Math.abs(wrapAngle(nextBearing - prevBearing)) > 1e-9) {
        markInteraction('external');
        scheduleRender();
      } else if (wasActive) {
        scheduleRender();
      }
    },

    setTilt(radians) {
      if (disposed || !Number.isFinite(radians)) return;
      const state = engine.getState();
      if (!state.started || state.exiting) return;
      flushPendingPan();
      flushPendingWheel();
      const wasActive = engine.isActive();
      const prevTilt = engine.getState().camera.tilt;
      engine.setTilt(radians);
      const nextState = engine.getState();
      const nextTilt = nextState.camera.tilt;
      syncHud(nextState);
      emitTiltIfChanged(nextTilt);
      if (Math.abs(nextTilt - prevTilt) > 1e-9) {
        markInteraction('external');
        scheduleRender();
      } else if (wasActive || engine.isActive()) {
        scheduleRender();
      }
    },

    exit(options = {}) {
      if (disposed) return;
      if (!engine.getState().started) {
        const fallback = xzToLatLng(focusFromMap(NaN, NaN));
        dispatchHostEvent(host, 'visca-map-exit', {
          lat: fallback.lat,
          lng: fallback.lng,
          mpp: DEFAULT_MPP,
          bearing: 0,
        });
        return;
      }

      flushPendingPan();
      flushPendingWheel();
      clearInteractionState();
      resetInputs();
      const preserveBearing = Boolean(options?.preserveBearing);
      const res = engine.beginExit({ immediate: Boolean(doc?.hidden), preserveBearing });
      if (res.alreadyExiting) return;
      syncHud();

      if (res.animated) {
        dispatchHostEvent(host, 'visca-map-align', res.alignDetail);
        scheduleRender();
      } else {
        // The aligned Leaflet surface is already underneath this view.
        emitTiltIfChanged();
        cancelLoop();
        dispatchHostEvent(host, 'visca-map-exit', res.exitDetail);
      }
    },

    dispose() {
      disposed = true;
      cleanupView();
    },

    _engine: engine,
  };

  return api;
}

/**
 * Create the <visca-map> custom element class with injected renderer and CSS.
 */
export function createViscaMapClass({
  makeMapView,
  css = '',
  BaseElement = globalThis.HTMLElement,
  runtimeDeps = {},
} = {}) {
  return class ViscaMap extends BaseElement {
    #controller = null;

    #ensureMounted() {
      if (this.#controller) return this.#controller;
      const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
      this.#controller = mountMapMode(root, this, {
        ...runtimeDeps,
        makeMapView,
        css,
      });
      return this.#controller;
    }

    connectedCallback() {
      this.#ensureMounted();
    }

    start(options) {
      this.#ensureMounted().start(options);
    }

    setFacilities(list, selectedId) {
      this.#controller?.setFacilities(list, selectedId);
    }

    focusPlace(place) {
      this.#controller?.focusPlace(place);
    }

    setGPS(fix) {
      this.#controller?.setGPS(fix);
    }

    setFollow(enabled) {
      this.#controller?.setFollow(enabled);
    }

    setBearing(bearing) {
      this.#controller?.setBearing(bearing);
    }

    setTilt(radians) {
      this.#controller?.setTilt(radians);
    }

    exit(options) {
      if (this.#controller) {
        this.#controller.exit(options);
      } else {
        const fallback = xzToLatLng(focusFromMap(NaN, NaN));
        dispatchHostEvent(this, 'visca-map-exit', {
          lat: fallback.lat,
          lng: fallback.lng,
          mpp: DEFAULT_MPP,
          bearing: 0,
        });
      }
    }

    disconnectedCallback() {
      this.#controller?.dispose();
      this.#controller = null;
      this.shadowRoot?.replaceChildren();
    }
  };
}

/**
 * Register <visca-map> on the custom element registry.
 */
export function defineViscaMap({
  makeMapView,
  css = '',
  registry = globalThis.customElements,
  BaseElement = globalThis.HTMLElement,
  runtimeDeps = {},
} = {}) {
  if (!registry || typeof registry.get !== 'function' || typeof registry.define !== 'function') {
    return null;
  }
  const existing = registry.get('visca-map');
  if (existing) return existing;
  const ViscaMap = createViscaMapClass({ makeMapView, css, BaseElement, runtimeDeps });
  registry.define('visca-map', ViscaMap);
  return ViscaMap;
}
