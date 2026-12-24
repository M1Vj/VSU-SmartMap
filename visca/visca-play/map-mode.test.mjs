import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toMap, fromMap } from './campus.js';
import { canStand } from './motion.js';
import {
  DEFAULT_OBLIQUE_TILT,
  FLAT_TILT_EPS,
  MAX_MPP,
  MAX_TILT,
  MIN_MPP,
  MIN_TILT,
  bearingToYaw,
  createMapEngine,
  exactLatLngToXZ,
  headingDegToYaw,
  layoutFacilityLabels,
  wrapAngle,
} from './map-controls.js';
import { createViscaMapClass, defineViscaMap } from './map-mode.js';

const HERE = import.meta.dirname;

// Minimal deterministic DOM / ShadowRoot / CustomEvent harness for Node tests.
function createFakeDom(width = 800, height = 600) {
  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.bubbles = Boolean(init.bubbles);
      this.composed = Boolean(init.composed);
      this.defaultPrevented = false;
      this.propagationStopped = false;
      this.immediatePropagationStopped = false;
      this.target = null;
      this.currentTarget = null;
      Object.assign(this, init);
    }
    preventDefault() {
      this.defaultPrevented = true;
    }
    stopPropagation() {
      this.propagationStopped = true;
    }
    stopImmediatePropagation() {
      this.propagationStopped = true;
      this.immediatePropagationStopped = true;
    }
    composedPath() {
      return this._path || (this.target ? [this.target] : []);
    }
  }

  class FakeClassList {
    constructor(el) {
      this._set = new Set();
      this._el = el;
    }
    add(...names) {
      for (const n of names) if (n) this._set.add(n);
    }
    remove(...names) {
      for (const n of names) this._set.delete(n);
    }
    toggle(name, force) {
      if (force === undefined) {
        if (this._set.has(name)) {
          this._set.delete(name);
          return false;
        }
        this._set.add(name);
        return true;
      }
      if (force) this._set.add(name);
      else this._set.delete(name);
      return Boolean(force);
    }
    contains(name) {
      return this._set.has(name);
    }
  }

  class FakeNode {
    constructor(tagName, ownerDocument) {
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.dataset = {};
      const customProps = new Map();
      this.style = {
        setProperty(name, value) {
          customProps.set(name, String(value));
        },
        removeProperty(name) {
          customProps.delete(name);
        },
        getPropertyValue(name) {
          return customProps.get(name) ?? '';
        },
      };
      this.hidden = false;
      this.textContent = '';
      this.value = '0';
      this.clientWidth = width;
      this.clientHeight = height;
      this.classList = new FakeClassList(this);
      this._listeners = new Map();
    }
    set className(val) {
      this.classList._set = new Set(String(val || '').split(/\s+/).filter(Boolean));
    }
    get className() {
      return [...this.classList._set].join(' ');
    }
    append(...nodes) {
      for (const n of nodes) {
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'class') this.className = v;
      if (k === 'hidden') this.hidden = true;
      if (k === 'value') this.value = String(v);
    }
    getAttribute(k) {
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'hidden') this.hidden = false;
    }
    addEventListener(type, fn, opts) {
      const signal = typeof opts === 'object' ? opts?.signal : undefined;
      if (signal?.aborted) return;
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      const set = this._listeners.get(type);
      const entry = { fn, capture };
      set.add(entry);
      signal?.addEventListener('abort', () => set.delete(entry), { once: true });
    }
    removeEventListener(type, fn, opts) {
      const set = this._listeners.get(type);
      if (!set) return;
      const capture = opts === undefined ? null : (typeof opts === 'boolean' ? opts : Boolean(opts?.capture));
      for (const entry of set) {
        if (entry.fn === fn && (capture === null || entry.capture === capture)) {
          set.delete(entry);
        }
      }
    }
    _invokeListeners(event, phase) {
      const set = this._listeners.get(event.type);
      if (!set) return;
      event.currentTarget = this;
      for (const entry of [...set]) {
        if (phase === 'capture' && !entry.capture) continue;
        if (phase === 'bubble' && entry.capture) continue;
        entry.fn(event);
        if (event.immediatePropagationStopped) break;
      }
    }
    dispatchEvent(event) {
      event.target = event.target || this;
      const ancestors = [];
      for (let p = this.parentNode; p; p = p.parentNode) ancestors.push(p);
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        if (event.propagationStopped) break;
        ancestors[i]._invokeListeners(event, 'capture');
      }
      if (!event.propagationStopped) {
        this._invokeListeners(event, 'target');
      }
      if (event.bubbles && !event.propagationStopped) {
        for (let i = 0; i < ancestors.length; i += 1) {
          if (event.propagationStopped) break;
          ancestors[i]._invokeListeners(event, 'bubble');
        }
      }
      return !event.defaultPrevented;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    }
    focus() {
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
    matchesSelector(sel) {
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
      const m = sel.match(/^\[([^=\]]+)="([^"]+)"\]$/);
      if (m) return this.getAttribute(m[1]) === m[2];
      return this.tagName === sel.toUpperCase();
    }
    querySelector(sel) {
      for (const child of this.children) {
        if (child.matchesSelector(sel)) return child;
        const found = child.querySelector(sel);
        if (found) return found;
      }
      return null;
    }
  }

  class FakeShadowRoot extends FakeNode {
    constructor(host, ownerDocument) {
      super('#shadow-root', ownerDocument);
      this.host = host;
      this.activeElement = null;
    }
    set innerHTML(html) {
      this.replaceChildren();
      const rootDiv = new FakeNode('div', this.ownerDocument);
      rootDiv.className = 'vm-root';
      const canvas = new FakeNode('canvas', this.ownerDocument);
      canvas.className = 'vm-canvas';
      const labels = new FakeNode('div', this.ownerDocument);
      labels.className = 'vm-labels';
      const controls = new FakeNode('div', this.ownerDocument);
      controls.className = 'vm-controls';


      const zoomIn = new FakeNode('button', this.ownerDocument);
      zoomIn.setAttribute('data-action', 'zoom-in');
      const zoomOut = new FakeNode('button', this.ownerDocument);
      zoomOut.setAttribute('data-action', 'zoom-out');



      const follow = new FakeNode('button', this.ownerDocument);
      follow.setAttribute('data-action', 'follow');
      follow.setAttribute('aria-pressed', 'false');

      const walk = new FakeNode('button', this.ownerDocument);
      walk.setAttribute('data-action', 'walk');
      walk.setAttribute('aria-pressed', 'false');

      const walkPad = new FakeNode('div', this.ownerDocument);
      walkPad.className = 'vm-walk-pad';
      walkPad.hidden = true;
      const joystick = new FakeNode('div', this.ownerDocument);
      joystick.className = 'vm-joystick';
      joystick.clientWidth = 96;
      joystick.clientHeight = 96;
      const knob = new FakeNode('div', this.ownerDocument);
      knob.className = 'vm-joystick-knob';
      joystick.append(knob);
      walkPad.append(joystick);

      const controlNodes = [zoomIn, zoomOut, follow, walk];
      if (String(html).includes('data-action="compass"')) {
        const compass = new FakeNode('button', this.ownerDocument);
        compass.setAttribute('data-action', 'compass');
        controlNodes.push(compass);
      }
      if (String(html).includes('data-action="exit-2d"')) {
        const exit2d = new FakeNode('button', this.ownerDocument);
        exit2d.setAttribute('data-action', 'exit-2d');
        controlNodes.push(exit2d);
      }
      controlNodes.push(walkPad);
      controls.append(...controlNodes);
      rootDiv.append(canvas, labels, controls);
      this.append(rootDiv);
      this._rawHtml = html;
    }
  }

  let clock = 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const resizeObservers = new Set();

  function flushDueTimers(targetClock) {
    while (true) {
      let next = null;
      for (const [id, entry] of timerQueue) {
        if (entry.at <= targetClock && (!next || entry.at < next.at || (entry.at === next.at && id < next.id))) {
          next = { id, ...entry };
        }
      }
      if (!next) break;
      timerQueue.delete(next.id);
      clock = Math.max(clock, next.at);
      next.fn();
    }
    clock = Math.max(clock, targetClock);
  }

  const win = new FakeNode('window', null);
  win.CustomEvent = FakeEvent;
  win.matchMedia = () => ({ matches: false });
  win.setTimeout = (fn, ms = 0) => {
    const id = nextTimerId++;
    timerQueue.set(id, { fn, at: clock + Math.max(0, Number(ms) || 0) });
    return id;
  };
  win.clearTimeout = id => {
    timerQueue.delete(id);
  };
  win.ResizeObserver = class FakeResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.observed = new Map();
      this.disconnected = false;
      resizeObservers.add(this);
    }
    observe(target, options) {
      this.observed.set(target, options);
    }
    unobserve(target) {
      this.observed.delete(target);
    }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
      resizeObservers.delete(this);
    }
  };

  const doc = new FakeNode('document', null);
  doc.defaultView = win;
  doc.hidden = false;
  doc.activeElement = null;
  doc.createElement = tag => new FakeNode(tag, doc);

  class FakeHTMLElement extends FakeNode {
    constructor() {
      super('visca-map', doc);
      this.shadowRoot = null;
    }
    attachShadow() {
      this.shadowRoot = new FakeShadowRoot(this, doc);
      return this.shadowRoot;
    }
  }

  function requestFrame(cb) {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  }
  function cancelFrame(id) {
    rafQueue.delete(id);
  }
  function stepFrames(count, stepMs = 16) {
    let executed = 0;
    for (let i = 0; i < count; i += 1) {
      if (rafQueue.size === 0) break;
      flushDueTimers(clock + stepMs);
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) {
        executed += 1;
        cb(clock);
      }
    }
    return executed;
  }
  function stepTime(totalMs, stepMs = 16) {
    let executed = 0;
    let remaining = totalMs;
    while (remaining > 0) {
      const dt = Math.min(stepMs, remaining);
      remaining -= dt;
      flushDueTimers(clock + dt);
      if (rafQueue.size > 0) {
        const entries = [...rafQueue.entries()];
        rafQueue.clear();
        for (const [, cb] of entries) {
          executed += 1;
          cb(clock);
        }
      }
    }
    return executed;
  }

  return {
    FakeEvent,
    FakeHTMLElement,
    win,
    doc,
    now: () => clock,
    advanceClock: ms => {
      flushDueTimers(clock + ms);
    },
    requestFrame,
    cancelFrame,
    pendingRafCount: () => rafQueue.size,
    pendingTimerCount: () => timerQueue.size,
    stepFrames,
    stepTime,
    triggerResize: target => {
      for (const observer of [...resizeObservers]) {
        if (target === undefined) {
          observer._cb();
        } else if (observer.observed.has(target)) {
          observer._cb([{ target }], observer);
        }
      }
    },
    getResizeObservers: () => [...resizeObservers],
  };
}

function createStubView({ failInit = false, failRenderOnCall = -1 } = {}) {
  const frames = [];
  let resizeCount = 0;
  let disposeCount = 0;
  let projectCount = 0;
  let unprojectCount = 0;
  let lastFrame = { x: 0, z: 0, mpp: 0.6, bearing: 0, tilt: 0 };

  const makeMapView = (canvas, signal) => {
    if (failInit) throw new Error('WebGL unavailable');
    signal.addEventListener('abort', () => {
      // Renderer signal hook verified
    });
    return {
      resize() {
        resizeCount += 1;
      },
      render(frame) {
        if (frames.length === failRenderOnCall) {
          throw new Error('GPU render fault');
        }
        lastFrame = frame;
        frames.push({
          ...frame,
          player: frame.player ? { ...frame.player } : null,
        });
      },
      project(x, z, lift = 2) {
        void lift;
        projectCount += 1;
        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;
        const dx = x - lastFrame.x;
        const dz = z - lastFrame.z;
        const cosB = Math.cos(lastFrame.bearing);
        const sinB = Math.sin(lastFrame.bearing);
        const sx = (dx * cosB + dz * sinB) / lastFrame.mpp;
        const sy = (-dx * sinB + dz * cosB) / lastFrame.mpp;
        return [w * 0.5 + sx, h * 0.5 + sy];
      },
      unproject(px, py) {
        unprojectCount += 1;
        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;
        const ox = (px - w * 0.5) * lastFrame.mpp;
        const oy = (py - h * 0.5) * lastFrame.mpp;
        const cosB = Math.cos(lastFrame.bearing);
        const sinB = Math.sin(lastFrame.bearing);
        return {
          x: lastFrame.x + ox * cosB - oy * sinB,
          z: lastFrame.z + ox * sinB + oy * cosB,
        };
      },
      dispose() {
        disposeCount += 1;
      },
    };
  };

  return {
    makeMapView,
    frames,
    getStats: () => ({ resizeCount, disposeCount, projectCount, unprojectCount }),
  };
}

test('exactLatLngToXZ inverts campus.js toMap losslessly without snapping', () => {
  // Library building interior point where canStand is false
  const inside = { x: 292.3, z: 79.5 };
  assert.equal(canStand(inside.x, inside.z), false);
  const ll = toMap(inside);

  const exact = exactLatLngToXZ(ll.lat, ll.lng);
  assert.ok(Math.abs(exact.x - inside.x) < 1e-6);
  assert.ok(Math.abs(exact.z - inside.z) < 1e-6);

  // Contrast with fromMap which intentionally snaps walkable positions
  const walkable = fromMap(ll.lat, ll.lng);
  assert.equal(canStand(walkable.x, walkable.z), true);
  assert.ok(Math.hypot(walkable.x - inside.x, walkable.z - inside.z) > 1);
});

test('bearingToYaw and headingDegToYaw follow existing game conventions', () => {
  // North (0° / 0 rad) -> yaw PI (sin=0, cos=-1 -> -z north)
  assert.ok(Math.abs(Math.abs(bearingToYaw(0)) - Math.PI) < 1e-9);
  // East (90°) -> yaw +PI/2 (sin=+1, cos=0 -> +x east)
  assert.ok(Math.abs(headingDegToYaw(90) - Math.PI / 2) < 1e-9);
  // South (180°) -> yaw 0 (sin=0, cos=+1 -> +z south)
  assert.ok(Math.abs(headingDegToYaw(180)) < 1e-9);
  // West (270°) -> yaw -PI/2 (sin=-1, cos=0 -> -x west)
  assert.ok(Math.abs(headingDegToYaw(270) + Math.PI / 2) < 1e-9);
});

test('anchored ease-in starts at exact Leaflet mpp + tilt=0 and eases to oblique, then settles idle', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const events = [];
  el.addEventListener('visca-map-ready', e => events.push(e.type));
  el.connectedCallback();

  const origin = toMap({ x: 120, z: -40 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.55,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
  });

  assert.deepEqual(events, ['visca-map-ready']);
  assert.equal(stub.frames.length, 1);
  const f0 = stub.frames[0];
  assert.ok(Math.abs(f0.x - 120) < 1e-6);
  assert.ok(Math.abs(f0.z + 40) < 1e-6);
  assert.equal(f0.mpp, 0.55);
  assert.equal(f0.tilt, 0);
  assert.equal(f0.bearing, 0);
  assert.equal(f0.player, null);
  assert.equal(dom.pendingRafCount(), 1);

  // Advance through 0.55s ease-in animation
  dom.stepFrames(50, 16);
  const last = stub.frames.at(-1);
  assert.ok(Math.abs(last.tilt - DEFAULT_OBLIQUE_TILT) < 1e-6);
  assert.ok(Math.abs(last.x - 120) < 1e-6);
  assert.ok(Math.abs(last.z + 40) < 1e-6);
  assert.equal(last.mpp, 0.55);

  // On-demand drawing: once ease-in finishes, no idle rAF remains scheduled
  assert.equal(dom.pendingRafCount(), 0);
});

test('reducedMotion snaps immediately to oblique tilt and exits without animation or align event', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const fired = [];
  for (const name of ['visca-map-ready', 'visca-map-align', 'visca-map-exit']) {
    el.addEventListener(name, e => fired.push({ type: name, detail: e.detail }));
  }
  el.connectedCallback();
  const startLL = toMap({ x: 50, z: 20 });
  el.start({
    lat: startLL.lat,
    lng: startLL.lng,
    mpp: 0.72,
    facilities: [],
    selectedId: null,
    reducedMotion: true,
  });

  assert.equal(stub.frames[0].tilt, DEFAULT_OBLIQUE_TILT);
  assert.equal(dom.pendingRafCount(), 0);

  el.exit();
  assert.deepEqual(
    fired.map(f => f.type),
    ['visca-map-ready', 'visca-map-exit'],
  );
  assert.equal(stub.frames.length, 1, 'immediate return skips invisible final render');
  const exitDetail = fired[1].detail;
  assert.ok(Math.abs(exitDetail.lat - startLL.lat) < 1e-7);
  assert.ok(Math.abs(exitDetail.lng - startLL.lng) < 1e-7);
  assert.equal(exitDetail.mpp, 0.72);
});

test('animated exit emits visca-map-align before returning to north-up top-down and then visca-map-exit', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const log = [];
  for (const name of ['visca-map-align', 'visca-map-exit']) {
    el.addEventListener(name, e => log.push({ type: name, detail: e.detail }));
  }
  el.connectedCallback();
  const startLL = toMap({ x: 80, z: -20 });
  el.start({
    lat: startLL.lat,
    lng: startLL.lng,
    mpp: 0.48,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
  });

  // Finish ease-in, rotate heading via shift-drag
  dom.stepFrames(45, 16);
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 480, clientY: 280, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 480, clientY: 280 }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing) > 0.2);

  // Trigger exit (and verify double-call is idempotent)
  el.exit();
  el.exit();

  // Align fires immediately before the return animation completes
  assert.equal(log.length, 1);
  assert.equal(log[0].type, 'visca-map-align');
  assert.equal(log[0].detail.mpp, 0.48);

  // Advance exit animation to completion
  dom.stepFrames(35, 16);
  assert.equal(log.length, 2);
  assert.equal(log[1].type, 'visca-map-exit');
  assert.deepEqual(log[1].detail, log[0].detail);

  // Final frame rendered is exact north-up top-down plan view
  const finalFrame = stub.frames.at(-1);
  assert.equal(finalFrame.tilt, 0);
  assert.equal(finalFrame.bearing, 0);
  assert.equal(dom.pendingRafCount(), 0);
});

test('GPS fixes never snap, stay separate from Walk collision movement, and follow events fire only on user actions', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const followEvents = [];
  el.addEventListener('visca-map-follow', e => followEvents.push(e.detail));
  el.connectedCallback();

  const startLL = toMap({ x: 24, z: -10 });
  el.start({
    lat: startLL.lat,
    lng: startLL.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: true,
  });

  // Real GPS point inside a solid building footprint: must NEVER be snapped
  const insideBuilding = { x: 292.3, z: 79.5 };
  assert.equal(canStand(insideBuilding.x, insideBuilding.z), false);
  const gpsLL = toMap(insideBuilding);

  el.setGPS({ lat: gpsLL.lat, lng: gpsLL.lng, accuracy: 8.5, heading: 90 });
  dom.stepFrames(2, 16);
  assert.equal(followEvents.length, 0);
  const gpsFrame = stub.frames.at(-1);
  assert.ok(gpsFrame.player);
  assert.ok(Math.abs(gpsFrame.player.x - insideBuilding.x) < 1e-6);
  assert.ok(Math.abs(gpsFrame.player.z - insideBuilding.z) < 1e-6);
  assert.equal(gpsFrame.player.accuracy, 8.5);
  assert.ok(Math.abs(gpsFrame.player.yaw - Math.PI / 2) < 1e-6);

  // User clicks Follow button -> emits { enabled: true }
  const followBtn = el.shadowRoot.querySelector('[data-action="follow"]');
  followBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  assert.deepEqual(followEvents, [{ enabled: true }]);
  assert.equal(followBtn.getAttribute('aria-pressed'), 'true');

  // User toggles Walk -> stops Follow (emits { enabled: false }) and spawns walkable avatar
  const walkBtn = el.shadowRoot.querySelector('[data-action="walk"]');
  walkBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  assert.deepEqual(followEvents, [{ enabled: true }, { enabled: false, reason: 'gesture' }]);
  const location = el.shadowRoot.querySelector('.vm-location');
  assert.ok(location && !location.hidden, 'the GPS pin remains above the 3D scene in Walk');
  assert.match(location.style.transform, /^translate3d\(/);
  assert.equal(walkBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(followBtn.getAttribute('aria-pressed'), 'false');

  const walkFrame1 = stub.frames.at(-1);
  assert.ok(walkFrame1.player);
  assert.equal(walkFrame1.player.accuracy, undefined);
  assert.equal(canStand(walkFrame1.player.x, walkFrame1.player.z), true);

  // Move walk avatar via WASD; motion.js collision keeps player standable
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'w' }));
  dom.stepFrames(25, 16);
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'w' }));
  dom.stepFrames(20, 16);
  const walkFrame2 = stub.frames.at(-1);
  assert.equal(canStand(walkFrame2.player.x, walkFrame2.player.z), true);
  assert.ok(Math.hypot(walkFrame2.player.x - walkFrame1.player.x, walkFrame2.player.z - walkFrame1.player.z) > 0.5);

  // Turning Walk OFF restores the untouched, un-snapped real GPS fix
  walkBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  const restoredGpsFrame = stub.frames.at(-1);
  assert.ok(Math.abs(restoredGpsFrame.player.x - insideBuilding.x) < 1e-6);
  assert.ok(Math.abs(restoredGpsFrame.player.z - insideBuilding.z) < 1e-6);
  assert.equal(restoredGpsFrame.player.accuracy, 8.5);

  // User enables Follow again, then parent calls setGPS(null) -> stops Follow silently (NO event)
  followBtn.dispatchEvent(new dom.FakeEvent('click'));
  assert.deepEqual(followEvents, [{ enabled: true }, { enabled: false, reason: 'gesture' }, { enabled: true }]);
  el.setGPS(null);
  dom.stepFrames(2, 16);
  assert.equal(followBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(stub.frames.at(-1).player, null);
  assert.equal(location.hidden, true);
  assert.equal(followEvents.length, 3);
});

test('pan and search release the camera without discarding a valid GPS fix', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const followEvents = [];
  el.addEventListener('visca-map-follow', e => followEvents.push(e.detail));
  el.connectedCallback();
  const startLL = toMap({ x: 0, z: 0 });
  el.start({ lat: startLL.lat, lng: startLL.lng, mpp: 0.6, facilities: [], selectedId: null, reducedMotion: true });

  const followBtn = el.shadowRoot.querySelector('[data-action="follow"]');
  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // Enable follow, then drag canvas -> emits { enabled: false }
  followBtn.dispatchEvent(new dom.FakeEvent('click'));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 460, clientY: 320 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 460, clientY: 320 }));
  dom.stepFrames(2, 16);
  assert.deepEqual(followEvents, [{ enabled: true }, { enabled: false, reason: 'gesture' }]);

  // The parent must also stop its private watch on a search-driven camera move.
  followBtn.dispatchEvent(new dom.FakeEvent('click'));
  assert.equal(followEvents.length, 3);
  const targetLL = toMap({ x: 200, z: -100 });
  el.focusPlace({ lat: targetLL.lat, lng: targetLL.lng, id: 'fac-1' });
  dom.stepFrames(2, 16);
  assert.equal(followEvents.length, 4);
  assert.deepEqual(followEvents.at(-1), { enabled: false, reason: 'gesture' });
  assert.equal(followBtn.getAttribute('aria-pressed'), 'false');
  assert.ok(Math.abs(stub.frames.at(-1).x - 200) < 1e-4);
  assert.ok(Math.abs(stub.frames.at(-1).z + 100) < 1e-4);
});

test('multi-touch pinch zoom, rotation, compass north reset, and tilt slider clamping work cleanly', () => {
  const engine = createMapEngine();
  const origin = toMap({ x: 0, z: 0 });
  engine.init({ lat: origin.lat, lng: origin.lng, mpp: 1.0, facilities: [], selectedId: null, reducedMotion: true });

  // Pinch zoom in (scale < 1 reduces mpp)
  engine.applyTwoFinger({ scale: 0.5, dAngle: 0.4, midPx: 400, midPy: 300, width: 800, height: 600 });
  const s1 = engine.getState().camera;
  assert.ok(Math.abs(s1.mpp - 0.5) < 1e-6);
  assert.ok(Math.abs(s1.bearing + 0.4) < 1e-6);

  // Tilt bounds clamp cleanly to [0, 1.08]
  engine.setTilt(5.0);
  assert.equal(engine.getState().camera.tilt, MAX_TILT);
  engine.setTilt(-2.0);
  assert.equal(engine.getState().camera.tilt, MIN_TILT);

  // Zoom bounds clamp cleanly to [MIN_MPP, MAX_MPP]
  engine.zoomAround(0.001, 400, 300, 800, 600, null);
  assert.equal(engine.getState().camera.mpp, MIN_MPP);
  engine.zoomAround(1000, 400, 300, 800, 600, null);
  assert.equal(engine.getState().camera.mpp, MAX_MPP);

  // Compass resets bearing back to north (0)
  engine.resetNorth();
  assert.equal(wrapAngle(engine.getState().camera.bearing), 0);
});

test('layoutFacilityLabels projects sparse non-overlapping real labels and prioritizes selectedId', () => {
  const facilities = [
    { id: 'a', name: 'Main Library', x: 0, z: 0 },
    { id: 'b', name: 'Overlapping Neighbor', x: 2, z: 1 },
    { id: 'c', name: 'Selected Building', x: 3, z: 2 },
    { id: 'd', name: 'Far East Hall', x: 180, z: 0 },
    { id: 'top-clip', name: 'Under Search Bar', x: 0, z: -280 },
    { id: 'behind', name: 'Behind Camera', x: 9999, z: 9999 },
  ];

  const project = (x, z) => {
    if (x > 5000) return null;
    return [400 + x, 300 + z];
  };

  const labels = layoutFacilityLabels(facilities, {
    selectedId: 'c',
    project,
    width: 800,
    height: 600,
    focusX: 0,
    focusZ: 0,
    mpp: 0.6,
  });

  // Selected facility 'c' MUST win over overlapping closer neighbors 'a' and 'b'
  assert.equal(labels[0].id, 'c');
  assert.equal(labels[0].selected, true);
  assert.ok(!labels.some(l => l.id === 'a' || l.id === 'b'));
  // Non-overlapping 'd' is shown
  assert.ok(labels.some(l => l.id === 'd'));
  // Label under external top search bar (y=20 < topMargin 74) and null projection are excluded
  assert.ok(!labels.some(l => l.id === 'top-clip' || l.id === 'behind'));
});

test('tapping a projected facility label emits visca-map-select with { id } and never invents labels', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const selected = [];
  el.addEventListener('visca-map-select', e => selected.push(e.detail));
  el.connectedCallback();

  const p1 = toMap({ x: 0, z: 0 });
  const p2 = toMap({ x: 150, z: 0 });
  el.start({
    lat: p1.lat,
    lng: p1.lng,
    mpp: 0.6,
    facilities: [
      { id: 'real-1', name: 'VSU Library', lat: p1.lat, lng: p1.lng },
      { id: 'real-2', name: 'VSU Gymnasium', lat: p2.lat, lng: p2.lng },
    ],
    selectedId: 'real-2',
    reducedMotion: true,
  });

  const labelButtons = el.shadowRoot.querySelector('.vm-labels').children.filter(b => !b.hidden);
  assert.equal(labelButtons.length, 2);
  assert.equal(labelButtons[0].dataset.id, 'real-2');
  assert.equal(labelButtons[0].classList.contains('is-selected'), true);

  labelButtons[1].dispatchEvent(new dom.FakeEvent('click'));
  assert.deepEqual(selected, [{ id: 'real-1' }]);
  el.setFacilities([{ id: 'house', name: 'Boarding house', ...p1 }], 'house');
  dom.stepFrames(2, 16);
  const visibleIds = () => el.shadowRoot.querySelector('.vm-labels').children
    .filter(b => !b.hidden).map(b => b.dataset.id);
  assert.deepEqual(visibleIds(), ['house']);
  el.setFacilities([], null);
  dom.stepFrames(2, 16);
  assert.deepEqual(visibleIds(), []);
});

test('lifecycle: error on init/context-loss, pause on hidden, cleanup on disconnect, and custom element registration', () => {
  const dom = createFakeDom();
  const registryMap = new Map();
  const registry = {
    get: name => registryMap.get(name),
    define: (name, ctor) => registryMap.set(name, ctor),
  };

  // 1. Init error emits visca-map-error
  const failing = createStubView({ failInit: true });
  const FailMap = defineViscaMap({
    makeMapView: failing.makeMapView,
    registry,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });
  assert.equal(registry.get('visca-map'), FailMap);
  const badEl = new FailMap();
  const errors = [];
  badEl.addEventListener('visca-map-error', e => errors.push(e.detail));
  badEl.connectedCallback();
  badEl.start({ lat: 10.74438, lng: 124.79194, mpp: 0.6, facilities: [], selectedId: null, reducedMotion: true });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].reason, 'init-error');

  // 2. Visibility hide pauses rAF, context loss emits error, disconnect disposes view cleanly
  const stub = createStubView();
  const GoodMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });
  const el = new GoodMap();
  const goodErrors = [];
  el.addEventListener('visca-map-error', e => goodErrors.push(e.detail));
  el.connectedCallback();
  el.start({ lat: 10.74438, lng: 124.79194, mpp: 0.6, facilities: [], selectedId: null, reducedMotion: false });
  assert.equal(dom.pendingRafCount(), 1);

  // Hide document -> cancels rAF
  dom.doc.hidden = true;
  dom.doc.dispatchEvent(new dom.FakeEvent('visibilitychange'));
  assert.equal(dom.pendingRafCount(), 0);

  // Show document -> resizes and resumes rAF
  const beforeResize = stub.getStats().resizeCount;
  dom.doc.hidden = false;
  dom.doc.dispatchEvent(new dom.FakeEvent('visibilitychange'));
  assert.equal(stub.getStats().resizeCount, beforeResize + 1);
  assert.equal(dom.pendingRafCount(), 1);

  // WebGL context lost -> emits visca-map-error & stops loop
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  canvas.dispatchEvent(new dom.FakeEvent('webglcontextlost'));
  assert.equal(goodErrors.length, 1);
  assert.equal(goodErrors[0].reason, 'context-lost');
  assert.equal(dom.pendingRafCount(), 0);

  // Disconnect disposes view and clears shadow DOM
  el.disconnectedCallback();
  assert.equal(stub.getStats().disposeCount, 1);
  assert.equal(el.shadowRoot.children.length, 0);
});

test('Escape is never swallowed by map-mode keyboard listener', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });
  const el = new ViscaMap();
  el.connectedCallback();
  el.start({ lat: 10.74438, lng: 124.79194, mpp: 0.6, facilities: [], selectedId: null, reducedMotion: true });
  const esc = new dom.FakeEvent('keydown', { key: 'Escape' });
  dom.win.dispatchEvent(esc);
  assert.equal(esc.defaultPrevented, false);
  assert.equal(esc.propagationStopped, false);
});

test('walk joystick, two-finger touch, tilt API, zoom buttons, north shortcut, hidden exit, and reconnect lifecycle', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const exits = [];
  el.addEventListener('visca-map-exit', e => exits.push(e.detail));
  el.connectedCallback();
  const startLL = toMap({ x: 24, z: -10 });
  el.start({ lat: startLL.lat, lng: startLL.lng, mpp: 0.8, facilities: [], selectedId: null, reducedMotion: true });

  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  const tiltSlider = el.shadowRoot.querySelector('.vm-tilt-slider');
  const zoomInBtn = el.shadowRoot.querySelector('[data-action="zoom-in"]');
  const zoomOutBtn = el.shadowRoot.querySelector('[data-action="zoom-out"]');
  const compassBtn = el.shadowRoot.querySelector('[data-action="compass"]');
  const walkBtn = el.shadowRoot.querySelector('[data-action="walk"]');
  const joystick = el.shadowRoot.querySelector('.vm-joystick');

  assert.equal(tiltSlider, null);
  el.setTilt(MAX_TILT * 0.5);
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - MAX_TILT * 0.5) < 0.02);

  // Zoom +/- buttons change mpp
  const mpp0 = stub.frames.at(-1).mpp;
  zoomInBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  const mppIn = stub.frames.at(-1).mpp;
  assert.ok(mppIn < mpp0);
  zoomOutBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - mpp0) < 1e-3);

  // Two-finger pinch + rotate, then reset north with the focused map shortcut.
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 10, clientX: 350, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 11, clientX: 450, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 11, clientX: 460, clientY: 380 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 10, clientX: 350, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 11, clientX: 460, clientY: 380 }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing) > 0.1);
  assert.ok(compassBtn);
  compassBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  assert.equal(wrapAngle(stub.frames.at(-1).bearing), 0);
  el.setBearing(0.62);
  el.focus();
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'n' }));
  dom.stepFrames(2, 16);
  assert.equal(wrapAngle(stub.frames.at(-1).bearing), 0);

  // Walk joystick drives avatar with motion.js collision
  walkBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  const beforeWalk = stub.frames.at(-1).player;
  joystick.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 20, clientX: 48, clientY: 48 }));
  joystick.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 20, clientX: 78, clientY: 48 }));
  dom.stepFrames(20, 16);
  joystick.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 20, clientX: 78, clientY: 48 }));
  dom.stepFrames(55, 16);
  const afterWalk = stub.frames.at(-1).player;
  assert.ok(afterWalk.x > beforeWalk.x + 0.5);
  assert.equal(afterWalk.speed, 0);
  assert.equal(canStand(afterWalk.x, afterWalk.z), true);
  assert.equal(dom.pendingRafCount(), 0);

  // Hidden document during exit completes immediately without hanging on rAF
  el.disconnectedCallback();
  el.connectedCallback();
  el.start({ lat: startLL.lat, lng: startLL.lng, mpp: 0.6, facilities: [], selectedId: null, reducedMotion: false });
  dom.stepFrames(45, 16);
  dom.doc.hidden = true;
  const renders = stub.frames.length;
  el.exit();
  assert.equal(exits.length, 1);
  assert.equal(stub.frames.length, renders);
  el.disconnectedCallback();
});

test('start({ initialTilt }) skips automatic flight including zero, clamps to 0..1.08, and never auto-exits prematurely', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const exits = [];
  const aligns = [];
  const tilts = [];
  el.addEventListener('visca-map-exit', e => exits.push(e.detail));
  el.addEventListener('visca-map-align', e => aligns.push(e.detail));
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail));
  el.connectedCallback();

  const origin = toMap({ x: 40, z: -20 });

  // 1. initialTilt: 0 starts flat with no ease-in flight and no auto-exit
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0,
  });
  assert.equal(stub.frames.at(-1).tilt, 0);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(exits.length, 0);
  assert.equal(aligns.length, 0);
  assert.equal(tilts.length, 0);

  // 2. initialTilt: 0.42 starts at exact tilt without automatic flight
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0.42,
    initialBearing: -0.56,
  });
  assert.ok(Math.abs(stub.frames.at(-1).bearing + 0.56) < 1e-9);
  el.setBearing(0.65);
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing - 0.65) < 1e-9);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - 0.42) < 1e-9);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(exits.length, 0);

  // 3. Out-of-bounds initialTilt clamps cleanly to [0, 1.08]
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 2.5,
  });
  assert.equal(stub.frames.at(-1).tilt, MAX_TILT);
  assert.equal(dom.pendingRafCount(), 0);

  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: -0.5,
  });
  assert.equal(stub.frames.at(-1).tilt, MIN_TILT);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(exits.length, 0);
});

test('el.setTilt(radians) drives live host entry, emits visca-map-tilt only on changed angles, and never auto-exits', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const tilts = [];
  const exits = [];
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail));
  el.addEventListener('visca-map-exit', e => exits.push(e.detail));
  el.connectedCallback();

  // Safe no-op before start()
  el.setTilt(0.5);
  assert.equal(tilts.length, 0);

  const origin = toMap({ x: 10, z: 10 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0,
  });

  // Live host gesture progression
  el.setTilt(0.25);
  el.setTilt(0.25); // unchanged -> no duplicate event
  el.setTilt(NaN); // ignored
  el.setTilt(1.9); // clamps to MAX_TILT
  el.setTilt(2.5); // still MAX_TILT -> no duplicate event
  el.setTilt(0); // back to flat -> must NOT auto-exit
  el.setTilt(-0.3); // still 0 -> no duplicate event
  el.setTilt(0.54);

  dom.stepFrames(2, 16);
  assert.deepEqual(tilts, [
    { tilt: 0.25 },
    { tilt: MAX_TILT },
    { tilt: MIN_TILT },
    { tilt: 0.54 },
  ]);
  assert.equal(exits.length, 0);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - 0.54) < 1e-9);
  assert.equal(el.shadowRoot.querySelector('.vm-tilt-slider'), null);
});

test('two parallel fingers swipe up to tilt, down to flatten, reverse safely, and auto-exit on release at flat via aligned exit', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const log = [];
  const tilts = [];
  el.addEventListener('visca-map-align', e => log.push({ type: 'align', detail: e.detail }));
  el.addEventListener('visca-map-exit', e => log.push({ type: 'exit', detail: e.detail }));
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail.tilt));
  el.connectedCallback();

  const origin = toMap({ x: 30, z: -15 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0.2,
  });

  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // 1. Two parallel fingers swipe UP (staggered pointermove events) -> increases tilt with zero bearing/pan drift
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 350, clientY: 320 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 450, clientY: 320 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 350, clientY: 270 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 450, clientY: 270 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 350, clientY: 230 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 450, clientY: 230 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 350, clientY: 230 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 450, clientY: 230 }));
  dom.stepFrames(2, 16);

  const afterUp = stub.frames.at(-1);
  assert.ok(afterUp.tilt > 0.65, `Expected tilt > 0.65 after swipe up, got ${afterUp.tilt}`);
  assert.equal(afterUp.bearing, 0);
  assert.ok(Math.abs(afterUp.x - 30) < 1e-6);
  assert.ok(Math.abs(afterUp.z + 15) < 1e-6);
  assert.equal(log.length, 0);
  assert.ok(tilts.length >= 2 && tilts.at(-1) === afterUp.tilt);

  // 2. Rotate bearing slightly via Shift+drag horizontal so aligned exit animates back to north
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, clientX: 400, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 470, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, clientX: 470, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing) > 0.2);

  // 3. Two parallel fingers swipe DOWN to flat, then reverse UP before releasing -> stays active
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 4, clientX: 350, clientY: 180 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 5, clientX: 450, clientY: 180 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 4, clientX: 350, clientY: 360 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 5, clientX: 450, clientY: 360 }));
  dom.stepFrames(2, 16);
  assert.equal(stub.frames.at(-1).tilt, 0);
  assert.equal(log.length, 0); // Still pressed -> must NOT exit yet

  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 4, clientX: 350, clientY: 310 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 5, clientX: 450, clientY: 310 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 4, clientX: 350, clientY: 310 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 5, clientX: 450, clientY: 310 }));
  dom.stepFrames(2, 16);
  assert.ok(stub.frames.at(-1).tilt > 0.2);
  assert.equal(log.length, 0);

  // Flattening a rotated view immediately dispatches exit on release with bearing preserved.
  const heldBearing = stub.frames.at(-1).bearing;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 6, clientX: 350, clientY: 200 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 7, clientX: 450, clientY: 200 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 6, clientX: 350, clientY: 320 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 7, clientX: 450, clientY: 320 }));
  assert.equal(log.length, 0);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 6, clientX: 350, clientY: 320 }));
  assert.equal(log.length, 0); // Second finger still down
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 7, clientX: 450, clientY: 320 }));

  assert.equal(log.length, 1);
  assert.equal(log[0].type, 'exit');
  assert.ok(Math.abs(log[0].detail.bearing - heldBearing) < 1e-6);
  assert.equal(tilts.at(-1), 0);
  assert.equal(dom.pendingRafCount(), 0);
});

test('Shift+drag vertical tilts/flattens and auto-exits on release at flat while preserving pan and orbit', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const events = [];
  const exits = [];
  const tilts = [];
  el.addEventListener('visca-map-align', () => events.push('align'));
  el.addEventListener('visca-map-exit', e => {
    events.push('exit');
    exits.push(e.detail);
  });
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail.tilt));
  el.connectedCallback();

  const origin = toMap({ x: 0, z: 0 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0,
  });

  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // Normal single-finger pan at initialTilt: 0 must NOT auto-exit
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 450, clientY: 310 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 450, clientY: 310 }));
  dom.stepFrames(2, 16);
  assert.equal(events.length, 0);
  assert.ok(Math.abs(stub.frames.at(-1).x) > 1);

  // Shift+drag UP increases tilt without exiting
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 400, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 400, clientY: 200, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 400, clientY: 200, shiftKey: true }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - 0.55) < 0.01);
  assert.equal(events.length, 0);

  // Shift+drag DOWN + horizontal orbit to flat -> held at flat until pointerup -> immediate exit preserving bearing
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, clientX: 400, clientY: 200, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 460, clientY: 360, shiftKey: true }));
  assert.equal(events.length, 0);
  assert.equal(tilts.at(-1), 0);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, clientX: 460, clientY: 360 }));
  assert.deepEqual(events, ['exit']);
  assert.ok(Math.abs(exits[0].bearing - 0.39) < 1e-6);
  assert.equal(dom.pendingRafCount(), 0);
});

test('Shift+wheel up increases tilt, down decreases and auto-exits at flat, while plain wheel zoom is preserved', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const exits = [];
  const tilts = [];
  el.addEventListener('visca-map-exit', e => exits.push(e.detail));
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail.tilt));
  el.connectedCallback();

  const origin = toMap({ x: 0, z: 0 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.8,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0.15,
  });

  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // Plain wheel zooms without changing tilt
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -120, clientX: 400, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.ok(stub.frames.at(-1).mpp < 0.8);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - 0.15) < 1e-6);
  assert.equal(tilts.length, 0);

  // Shift+wheel UP (deltaY < 0) increases tilt without changing mpp
  const mppAfterZoom = stub.frames.at(-1).mpp;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -100, shiftKey: true, clientX: 400, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.ok(stub.frames.at(-1).tilt > 0.25);
  assert.equal(stub.frames.at(-1).mpp, mppAfterZoom);
  assert.equal(exits.length, 0);

  // Shift+wheel DOWN (including macOS deltaX fallback) decreases tilt and auto-exits at flat
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 0, deltaX: 100, shiftKey: true, clientX: 400, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.ok(stub.frames.at(-1).tilt > FLAT_TILT_EPS);
  assert.equal(exits.length, 0);

  const renders = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 160, shiftKey: true, clientX: 400, clientY: 300 }));
  assert.equal(exits.length, 1);
  assert.equal(tilts.at(-1), 0);
  assert.equal(stub.frames.length, renders);
});

test('keyboard tilt returns to flat without a dial', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const events = [];
  const exits = [];
  const tilts = [];
  el.addEventListener('visca-map-align', () => events.push('align'));
  el.addEventListener('visca-map-exit', e => {
    events.push('exit');
    exits.push(e.detail);
  });
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail.tilt));
  el.connectedCallback();

  const origin = toMap({ x: 15, z: -25 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    initialTilt: 0.6,
  });

  // 2D button must be removed
  assert.equal(el.shadowRoot.querySelector('[data-action="exit-2d"]'), null);
  assert.doesNotMatch(el.shadowRoot._rawHtml, /exit-2d|vm-btn-2d/);

  // Rotate slightly so aligned exit animates bearing back to north
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 460, clientY: 300, shiftKey: true }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 460, clientY: 300 }));
  dom.stepFrames(2, 16);

  el.focus();
  const down = () => dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowDown', shiftKey: true }));
  el.setTilt(0.2);
  down();
  dom.stepFrames(2, 16);
  assert.equal(events.length, 0);
  assert.ok(tilts.at(-1) > FLAT_TILT_EPS);
  down();
  assert.equal(tilts.at(-1), 0);
  assert.deepEqual(events, ['exit']);
  assert.ok(Math.abs(exits[0].bearing - 0.39) < 1e-6);
  assert.equal(dom.pendingRafCount(), 0);
});

test('static contract: no networking/geolocation/storage, bottom-anchored controls, no 2D button, and bundle registers <visca-map>', () => {
  const modeJs = readFileSync(join(HERE, 'map-mode.js'), 'utf8');
  const controlsJs = readFileSync(join(HERE, 'map-controls.js'), 'utf8');
  const modeCss = readFileSync(join(HERE, 'map-mode.css'), 'utf8');
  const bundleMjs = readFileSync(join(HERE, 'bundle-smartmap.mjs'), 'utf8');

  const combinedCode = `${modeJs}\n${controlsJs}`;
  for (const forbidden of [
    /\bfetch\s*\(/,
    /\bXMLHttpRequest\b/,
    /\bWebSocket\b/,
    /\bsendBeacon\b/,
    /\bnavigator\.geolocation\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bindexedDB\b/,
  ]) {
    assert.doesNotMatch(combinedCode, forbidden, `Unexpected forbidden API: ${forbidden}`);
  }

  // Controls stay anchored near bottom with mobile safe area and 44px touch targets
  assert.match(modeCss, /env\(safe-area-inset-bottom/);
  assert.match(modeCss, /min-width:\s*44px/);
  assert.match(modeCss, /min-height:\s*44px/);
  assert.match(modeCss, /prefers-color-scheme:\s*dark/);
  assert.match(modeCss, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(modeCss, /\.vm-(?:rail|dock)\s*\{[^}]*\btop\s*:/);

  // 2D mode button removed; angle dial removed
  assert.doesNotMatch(modeJs, /exit-2d|vm-btn-2d/);
  assert.doesNotMatch(modeCss, /\.vm-btn-2d\b/);
  assert.doesNotMatch(modeJs, /vm-tilt-slider|vm-tilt-pill|vm-compass-dial/);

  // Bundle registers <visca-map> with map-view and map-mode CSS
  assert.match(bundleMjs, /import\s*\{makeMapView,createMapCamera\}\s*from\s*'\.\/map-view\.js'/);
  assert.match(bundleMjs, /import\s*\{defineViscaMap\}\s*from\s*'\.\/map-mode\.js'/);
  assert.match(bundleMjs, /defineViscaMap\(\{makeMapView: client.makeView,css:/);
});

test('interacting flag: initial render is full quality, animation/inertia/walk render true then settle once to false', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  el.connectedCallback();
  const origin = toMap({ x: 30, z: -10 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
  });

  // 1. Initial frame is full quality (interacting: false)
  assert.equal(stub.frames.length, 1);
  assert.equal(stub.frames[0].interacting, false);

  // Ease-in frames are interacting: true until the exact completion frame (false), then idle
  dom.stepFrames(50, 16);
  const easeFrames = stub.frames.slice(1);
  assert.ok(easeFrames.length > 5);
  assert.ok(easeFrames.slice(0, -1).every(f => f.interacting === true));
  assert.equal(easeFrames.at(-1).interacting, false);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);
  // Extra idle time produces zero redundant frames
  const countAfterEase = stub.frames.length;
  dom.stepTime(300, 16);
  assert.equal(stub.frames.length, countAfterEase);

  // 2. Flick drag + inertia: active drag & slide frames are true, final stopped frame is false
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  const beforeFlick = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 460, clientY: 300 }));
  dom.stepFrames(1, 16);
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 540, clientY: 300 }));
  dom.stepFrames(1, 16);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 540, clientY: 300 }));
  dom.stepFrames(120, 16);
  const flickFrames = stub.frames.slice(beforeFlick);
  assert.ok(flickFrames.length >= 4, `Expected inertia frames, got ${flickFrames.length}`);
  assert.ok(flickFrames.slice(0, -1).every(f => f.interacting === true));
  assert.equal(flickFrames.at(-1).interacting, false);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);

  // 3. Walk mode (WASD + joystick): moving/decelerating is true, final stopped frame is false, center joystick hold is 0 frames
  const walkBtn = el.shadowRoot.querySelector('[data-action="walk"]');
  walkBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(40, 16);
  assert.equal(stub.frames.at(-1).interacting, false);

  const beforeWalk = stub.frames.length;
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'w' }));
  dom.stepFrames(8, 16);
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'w' }));
  dom.stepFrames(40, 16);
  const walkFrames = stub.frames.slice(beforeWalk);
  assert.ok(walkFrames.length > 8);
  assert.ok(walkFrames.slice(0, -1).every(f => f.interacting === true));
  assert.equal(walkFrames.at(-1).interacting, false);
  assert.equal(dom.pendingRafCount(), 0);

  // Stationary joystick hold at dead center produces 0 redundant frames
  const joy = el.shadowRoot.querySelector('.vm-joystick');
  const beforeJoyHold = stub.frames.length;
  joy.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 48, clientY: 48 }));
  dom.stepTime(500, 16);
  joy.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 48, clientY: 48 }));
  dom.stepTime(200, 16);
  assert.equal(stub.frames.length, beforeJoyHold);
  el.disconnectedCallback();
});

test('stationary pointer hold avoids redundant rendering, and right-drag / two-finger settle promptly on release', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const cameraEvents = [];
  const tiltEvents = [];
  el.addEventListener('visca-map-camera', e => cameraEvents.push(e.detail));
  el.addEventListener('visca-map-tilt', e => tiltEvents.push(e.detail.tilt));
  el.connectedCallback();
  const origin = toMap({ x: 0, z: 0 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: true,
    initialTilt: 0.5,
  });

  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // 1. Stationary pointerdown hold with zero movement renders 0 frames
  const beforeStaticDown = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
  dom.stepTime(1000, 16);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 400, clientY: 300 }));
  dom.stepTime(200, 16);
  assert.equal(stub.frames.length, beforeStaticDown);

  // 2. Drag for 3 frames then hold pointer stationary (~1s, with duplicate 0-delta moves):
  //    renders 3 interactive frames + exactly 1 settled frame, then 0 frames for remainder and release.
  const beforeDragHold = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 400, clientY: 300 }));
  for (let i = 1; i <= 3; i += 1) {
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 400 + i * 12, clientY: 300 }));
    dom.stepFrames(1, 16);
  }
  assert.equal(stub.frames.length - beforeDragHold, 3);
  assert.deepEqual(
    stub.frames.slice(beforeDragHold).map(f => f.interacting),
    [true, true, true],
  );
  // Hold stationary with duplicate zero-delta events for ~960ms
  for (let i = 0; i < 60; i += 1) {
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 436, clientY: 300 }));
    dom.stepTime(16, 16);
  }
  assert.equal(stub.frames.length - beforeDragHold, 4);
  assert.deepEqual(
    stub.frames.slice(beforeDragHold).map(f => f.interacting),
    [true, true, true, false],
  );
  // Release after already settled triggers 0 extra frames
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 436, clientY: 300 }));
  dom.stepTime(200, 16);
  assert.equal(stub.frames.length - beforeDragHold, 4);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);

  // 3. Right-drag (button: 2) orbits with interacting: true and settles immediately on pointerup
  const ctxEv = new dom.FakeEvent('contextmenu');
  canvas.dispatchEvent(ctxEv);
  assert.equal(ctxEv.defaultPrevented, true);

  const beforeRightDrag = stub.frames.length;
  const beforeCamCount = cameraEvents.length;
  const beforeTiltCount = tiltEvents.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, button: 2, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, button: 2, clientX: 450, clientY: 270 }));
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.at(-1).interacting, true);
  assert.ok(tiltEvents.length > beforeTiltCount);
  assert.ok(cameraEvents.length > beforeCamCount);
  // Release settles on the very next rAF tick (16ms), without waiting 120ms timer
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, button: 2, clientX: 450, clientY: 270 }));
  assert.equal(dom.pendingTimerCount(), 0);
  assert.equal(dom.pendingRafCount(), 1);
  dom.stepFrames(1, 16);
  assert.deepEqual(
    stub.frames.slice(beforeRightDrag).map(f => f.interacting),
    [true, false],
  );
  dom.stepTime(300, 16);
  assert.equal(stub.frames.length - beforeRightDrag, 2);

  // 4. Two-finger gesture renders interacting: true while moving and settles once on release
  const beforeTwo = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 4, clientX: 350, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 5, clientX: 450, clientY: 300 }));
  // Enter vertical parallel tilt mode, then verify subsequent tilt moves waste 0 unproject() calls
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 4, clientX: 350, clientY: 260 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 5, clientX: 450, clientY: 260 }));
  const unprojInTiltMode = stub.getStats().unprojectCount;
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 4, clientX: 350, clientY: 230 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 5, clientX: 450, clientY: 230 }));
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.at(-1).interacting, true);
  assert.equal(stub.getStats().unprojectCount, unprojInTiltMode);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 4, clientX: 350, clientY: 260 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 5, clientX: 450, clientY: 260 }));
  dom.stepFrames(2, 16);
  assert.deepEqual(
    stub.frames.slice(beforeTwo).map(f => f.interacting),
    [true, false],
  );
  dom.stepTime(300, 16);
  assert.equal(stub.frames.length - beforeTwo, 2);
  el.disconnectedCallback();
});

function makeTouchMap(width, height) {
  const dom = createFakeDom(width, height);
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: { ...dom, settleDelayMs: 280 },
  });
  const el = new ViscaMap();
  el.connectedCallback();
  el.start({ ...toMap({ x: 0, z: 0 }), initialTilt: 0.6, mpp: 1, facilities: [] });
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  const touch = (type, id, x) => canvas.dispatchEvent(new dom.FakeEvent(type, {
    pointerType: 'touch', pointerId: id, clientX: x, clientY: height / 2,
  }));
  return { dom, el, frames: stub.frames, touch };
}

test('phone pinch bursts share one motion buffer until the fingers have been quiet', () => {
  for (const [width, height] of [[410, 805], [844, 390]]) {
    const { dom, el, frames, touch } = makeTouchMap(width, height);
    frames.length = 0;
    for (let i = 0; i < 5; i++) {
      touch('pointerdown', 1, 130);
      touch('pointerdown', 2, 270);
      touch('pointermove', 1, 110);
      touch('pointermove', 2, 290);
      dom.stepFrames(1);
      touch('pointerup', 1, 110);
      touch('pointerup', 2, 290);
      dom.stepTime(112);
    }
    assert.deepEqual(frames.map(f => f.interacting), Array(5).fill(true));
    // Restore full resolution within 200 ms of the last release, even
    // when the longer wheel/trackpad stream timeout is configured.
    dom.stepTime(88);
    assert.deepEqual(frames.map(f => f.interacting), [...Array(5).fill(true), false]);
    assert.equal(dom.pendingTimerCount(), 0);
    assert.equal(dom.pendingRafCount(), 0);
    el.disconnectedCallback();
  }
});

test('a finger landing before the map sharpens keeps full-quality work out of the next pan', (t) => {
  const { dom, el, frames, touch } = makeTouchMap(410, 805);
  const full = () => frames.filter(f => !f.interacting).length;
  // A slow drag ends without a fling, so sharpening is due 160 ms after release.
  const slowDrag = (id) => {
    touch('pointerdown', id, 100);
    touch('pointermove', id, 140);
    dom.stepFrames(1);
    dom.stepTime(100);
    touch('pointerup', id, 140);
  };
  let ahead = 0;
  for (let i = 1; i <= 5; i++) {
    slowDrag(i);
    dom.stepTime(136);
    frames.length = 0;
    // The next finger rests inside the tap tolerance across that deadline.
    touch('pointerdown', 10 + i, 140);
    touch('pointermove', 10 + i, 142);
    dom.stepTime(48);
    ahead += full();
    touch('pointermove', 10 + i, 160);
    dom.stepFrames(1);
    assert.equal(frames.at(-1).interacting, true);
    dom.stepTime(100);
    touch('pointerup', 10 + i, 160);
    dom.stepTime(400);
    assert.equal(frames.at(-1).interacting, false);
  }
  t.diagnostic(`${ahead} full-quality frames started ahead of 5 pans`);
  assert.equal(ahead, 0);

  // A resting finger still gets a sharp map, once, within 280 ms of contact.
  slowDrag(30);
  dom.stepTime(136);
  frames.length = 0;
  touch('pointerdown', 31, 140);
  dom.stepTime(304);
  assert.equal(full(), 1);
  touch('pointerup', 31, 140);
  dom.stepTime(400);
  assert.equal(frames.length, 1, 'lifting a resting finger draws nothing');

  // Repeated taps cannot postpone sharpening again and again.
  slowDrag(40);
  dom.stepTime(136);
  frames.length = 0;
  for (let i = 0; i < 4; i++) {
    touch('pointerdown', 41 + i, 140);
    dom.stepTime(48);
    touch('pointerup', 41 + i, 140);
    dom.stepTime(96);
  }
  assert.equal(full(), 1);
  assert.equal(dom.pendingTimerCount(), 0);
  el.disconnectedCallback();
});

test('a steady trackpad zoom sharpens sooner while slow wheel notches stay in one motion buffer', (t) => {
  const { dom, el, frames } = makeTouchMap(1440, 900);
  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  const wheel = (delta) => canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: delta, clientX: 700, clientY: 450 }));
  const settleAfter = () => {
    let ms = 0;
    while (frames.at(-1).interacting && ms < 600) { dom.stepTime(8, 8); ms += 8; }
    return ms;
  };
  const stream = (gaps, delta) => {
    frames.length = 0;
    for (const gap of gaps) { wheel(delta); dom.stepTime(gap, 8); }
    assert.ok(frames.length > 0 && frames.every(f => f.interacting), 'no full-quality frame inside the stream');
  };
  dom.stepTime(400);
  stream(Array(30).fill(16), 2);
  const trackpad = settleAfter() + 16;
  // Momentum events spread out before they stop.
  stream([...Array(20).fill(16), 24, 32, 48, 64, 88], -2);
  settleAfter();
  // Notched wheels: even, then two quick notches before a pause.
  stream([120, 200, 240, 120, 200, 240, 200], 30);
  const notched = settleAfter() + 200;
  stream([24, 24, 240, 24, 24, 240, 200], -30);
  settleAfter();
  t.diagnostic(`sharp after ${trackpad} ms for a trackpad, ${notched} ms for notches`);
  assert.ok(trackpad <= 192, `trackpad waited ${trackpad} ms`);
  assert.ok(notched >= 280 && notched <= 312, `notches waited ${notched} ms`);
  el.disconnectedCallback();
});

test('a zero-duration first frame preserves a quick swipe until time advances', () => {
  const engine = createMapEngine();
  engine.init({ ...toMap({ x: 0, z: 0 }), initialTilt: 0.6, mpp: 2.3 });
  const start = engine.getFrame().x;
  engine.startInertia(230, 0);
  const first = engine.step(0);
  assert.equal(first.frame.x, start);
  assert.equal(first.needsMoreFrames, true);
  assert.ok(engine.step(1 / 60).frame.x > start);
});

test('flings stop rendering a subpixel tail at campus scale but keep visible motion at close zoom', () => {
  const engine = createMapEngine();
  const start = { ...toMap({ x: 0, z: 0 }), initialTilt: 0.6 };
  engine.init({ ...start, mpp: 2.3 });
  engine.startInertia(2, 0);
  assert.equal(engine.isActive(), false);
  engine.startInertia(230, 0);
  for (let i = 0; i < 34; i++) engine.step(1 / 60);
  assert.equal(engine.isActive(), false);
  const expected = 100 / 60 / (1 - Math.exp(-7.5 / 60));
  assert.ok(Math.abs(engine.getFrame().x / 2.3 - expected) < 0.3);
  engine.init({ ...start, mpp: 0.14 });
  engine.startInertia(2, 0);
  assert.equal(engine.isActive(), true);
});

test('touching a moving map catches the fling before the new drag crosses its deadzone', () => {
  const { dom, el, frames, touch } = makeTouchMap(410, 805);
  touch('pointerdown', 1, 100);
  touch('pointermove', 1, 140);
  dom.stepFrames(1);
  touch('pointerup', 1, 140);
  const released = frames.at(-1).x;
  dom.stepFrames(2);
  const caught = frames.at(-1).x;
  assert.notEqual(caught, released);
  touch('pointerdown', 2, 165);
  dom.stepTime(160);
  assert.equal(frames.at(-1).x, caught);
  touch('pointerup', 2, 165);
  dom.stepTime(500);
  assert.equal(frames.at(-1).interacting, false);
  el.disconnectedCallback();
});

test('external setTilt/setBearing, wheel/Shift+wheel, and keyboard streams emit interacting: true then settle once with no new inputs', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  el.connectedCallback();
  const origin = toMap({ x: 20, z: -20 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: true,
    initialTilt: 0.2,
  });
  const canvas = el.shadowRoot.querySelector('.vm-canvas');

  // 1. External setTilt stream -> interacting: true per step -> single settled false frame after quiet window
  const beforeTilt = stub.frames.length;
  for (const angle of [0.3, 0.45, 0.6]) {
    el.setTilt(angle);
    dom.stepFrames(1, 16);
  }
  // Duplicate unchanged setTilt does not schedule extra render
  el.setTilt(0.6);
  assert.equal(dom.pendingRafCount(), 0);
  assert.deepEqual(
    stub.frames.slice(beforeTilt).map(f => f.interacting),
    [true, true, true],
  );
  // Advance time with NO new inputs -> exactly one settled false frame fires promptly
  dom.stepTime(400, 16);
  assert.deepEqual(
    stub.frames.slice(beforeTilt).map(f => f.interacting),
    [true, true, true, false],
  );
  assert.ok(Math.abs(stub.frames.at(-1).tilt - 0.6) < 1e-9);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);

  // 2. External setBearing stream -> interacting: true per step -> single settled false frame with no new inputs
  const beforeBearing = stub.frames.length;
  for (const b of [0.15, 0.35, 0.55]) {
    el.setBearing(b);
    dom.stepFrames(1, 16);
  }
  el.setBearing(0.55); // unchanged no-op
  assert.equal(dom.pendingRafCount(), 0);
  dom.stepTime(400, 16);
  assert.deepEqual(
    stub.frames.slice(beforeBearing).map(f => f.interacting),
    [true, true, true, false],
  );
  assert.ok(Math.abs(stub.frames.at(-1).bearing - 0.55) < 1e-9);
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);

  // 3. Plain wheel zoom stream -> interacting: true -> single settled false frame with no new inputs
  const beforeWheel = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -80, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -80, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  dom.stepTime(400, 16);
  assert.deepEqual(
    stub.frames.slice(beforeWheel).map(f => f.interacting),
    [true, true, false],
  );
  assert.equal(dom.pendingRafCount(), 0);
  assert.equal(dom.pendingTimerCount(), 0);

  // 4. Shift+wheel tilt stream -> interacting: true -> single settled false frame
  const beforeShiftWheel = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -60, shiftKey: true, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  dom.stepTime(400, 16);
  assert.deepEqual(
    stub.frames.slice(beforeShiftWheel).map(f => f.interacting),
    [true, false],
  );

  // 5. Focused keyboard arrow pan -> interacting: true while held, settles immediately on keyup
  el.focus();
  const beforeKeys = stub.frames.length;
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight' }));
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.at(-1).interacting, true);
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'ArrowRight' }));
  assert.equal(dom.pendingTimerCount(), 0);
  dom.stepFrames(1, 16);
  assert.deepEqual(
    stub.frames.slice(beforeKeys).map(f => f.interacting),
    [true, false],
  );
  el.disconnectedCallback();
});

test('coalesces high-frequency drag/wheel input, avoids layout & DOM thrash, keeps pins interactive, and cleans up timers', () => {
  const dom = createFakeDom();
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });

  const el = new ViscaMap();
  const selected = [];
  el.addEventListener('visca-map-select', e => selected.push(e.detail.id));
  el.connectedCallback();

  const canvas = el.shadowRoot.querySelector('.vm-canvas');
  const followBtn = el.shadowRoot.querySelector('[data-action="follow"]');
  const walkBtn = el.shadowRoot.querySelector('[data-action="walk"]');

  let rectReads = 0;
  let hudAttrWrites = 0;
  const origRect = canvas.getBoundingClientRect.bind(canvas);
  canvas.getBoundingClientRect = () => {
    rectReads += 1;
    return origRect();
  };
  for (const btn of [followBtn, walkBtn]) {
    const origSetAttr = btn.setAttribute.bind(btn);
    btn.setAttribute = (k, v) => {
      if (k === 'aria-pressed') hudAttrWrites += 1;
      return origSetAttr(k, v);
    };
  }

  const p1 = toMap({ x: 0, z: 0 });
  const p2 = toMap({ x: 40, z: 0 });
  el.start({
    lat: p1.lat,
    lng: p1.lng,
    mpp: 0.6,
    facilities: [
      { id: 'lib', name: 'VSU Library', lat: p1.lat, lng: p1.lng },
      { id: 'gym', name: 'VSU Gymnasium', lat: p2.lat, lng: p2.lng },
    ],
    selectedId: null,
    reducedMotion: true,
  });

  // 1. 10 pointermove events in 1 frame: 1 rect read (on pointerdown), <=2 unproject calls, 0 redundant HUD writes
  rectReads = 0;
  hudAttrWrites = 0;
  const unprojBeforeDrag = stub.getStats().unprojectCount;
  const framesBeforeDrag = stub.frames.length;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
  for (let i = 1; i <= 10; i += 1) {
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 400 + i * 6, clientY: 300 }));
  }
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.length - framesBeforeDrag, 1);
  assert.equal(rectReads, 1);
  assert.equal(hudAttrWrites, 0);
  assert.ok(stub.getStats().unprojectCount - unprojBeforeDrag <= 2);
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 460, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.equal(stub.frames.at(-1).interacting, false);

  // 2. 8 wheel events in 1 frame: 1 rect read, 1 unproject call, 1 interactive frame + 1 settled frame (skipping redundant label re-projection)
  rectReads = 0;
  hudAttrWrites = 0;
  const unprojBeforeWheel = stub.getStats().unprojectCount;
  const framesBeforeWheel = stub.frames.length;
  for (let i = 0; i < 8; i += 1) {
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -30, clientX: 400, clientY: 300 }));
  }
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.length - framesBeforeWheel, 1);
  assert.equal(rectReads, 1);
  assert.equal(hudAttrWrites, 0);
  assert.equal(stub.getStats().unprojectCount - unprojBeforeWheel, 1);

  const projBeforeSettle = stub.getStats().projectCount;
  dom.stepTime(300, 16);
  assert.equal(stub.frames.length - framesBeforeWheel, 2);
  assert.equal(stub.frames.at(-1).interacting, false);
  // Pure settled frame at identical camera pose reuses existing pins without re-projecting
  assert.equal(stub.getStats().projectCount, projBeforeSettle);

  // 3. All pins remain visible and selectable at full quality
  const visiblePins = el.shadowRoot.querySelector('.vm-labels').children.filter(b => !b.hidden);
  assert.equal(visiblePins.length, 2);
  visiblePins[0].dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(1, 16);
  assert.equal(selected.length, 1);
  assert.equal(stub.frames.at(-1).interacting, false);

  // 4. Resize invalidates layout cache and re-projects pins
  const projBeforeResize = stub.getStats().projectCount;
  rectReads = 0;
  dom.triggerResize();
  dom.stepFrames(1, 16);
  assert.equal(rectReads, 1);
  assert.ok(stub.getStats().projectCount > projBeforeResize);

  // 5. Disconnect cancels pending settle timers so no late renders occur
  el.setTilt(0.45);
  dom.stepFrames(1, 16);
  assert.equal(dom.pendingTimerCount(), 1);
  const framesBeforeDisconnect = stub.frames.length;
  el.disconnectedCallback();
  assert.equal(dom.pendingTimerCount(), 0);
  assert.equal(dom.pendingRafCount(), 0);
  dom.stepTime(500, 16);
  assert.equal(stub.frames.length, framesBeforeDisconnect);
});

function mountTestMap(startOpts = {}, { width = 800, height = 600 } = {}) {
  const dom = createFakeDom(width, height);
  const stub = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView: stub.makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });
  const el = new ViscaMap();
  const log = [];
  const exits = [];
  const aligns = [];
  const tilts = [];
  el.addEventListener('visca-map-align', e => {
    log.push({ type: 'align', detail: e.detail });
    aligns.push(e.detail);
  });
  el.addEventListener('visca-map-exit', e => {
    log.push({ type: 'exit', detail: e.detail });
    exits.push(e.detail);
  });
  el.addEventListener('visca-map-tilt', e => tilts.push(e.detail.tilt));
  el.connectedCallback();

  const origin = toMap({ x: 20, z: -10 });
  el.start({
    lat: origin.lat,
    lng: origin.lng,
    mpp: 0.6,
    facilities: [],
    selectedId: null,
    reducedMotion: false,
    ...startOpts,
  });

  return {
    dom,
    stub,
    el,
    log,
    exits,
    aligns,
    tilts,
    canvas: el.shadowRoot.querySelector('.vm-canvas'),
    compass: el.shadowRoot.querySelector('[data-action="compass"]'),
    walkBtn: el.shadowRoot.querySelector('[data-action="walk"]'),
    followBtn: el.shadowRoot.querySelector('[data-action="follow"]'),
    zoomInBtn: el.shadowRoot.querySelector('[data-action="zoom-in"]'),
    walkPad: el.shadowRoot.querySelector('.vm-walk-pad'),
  };
}

test('interrupted flatten never leaves a transparent map consuming the next drag', () => {
  for (const end of ['pointercancel', 'lostpointercapture', 'blur']) {
    const { dom, el, exits, canvas } = mountTestMap({ initialTilt: 0.5, initialBearing: 1.1 });
    const pointer = (type, clientY) => new dom.FakeEvent(type, { pointerId: 8, button: 2, clientX: 180, clientY });
    canvas.dispatchEvent(pointer('pointerdown', 120));
    canvas.dispatchEvent(pointer('pointermove', 300));
    (end === 'blur' ? dom.win : canvas).dispatchEvent(pointer(end, 300));
    assert.equal(exits.length, 1, end);
    assert.ok(Math.abs(exits[0].bearing - 1.1) < 1e-6);
    el.disconnectedCallback();
  }
});

test('pure and near-horizontal orbit on flat stays active while intentional instant downward right-drag exits preserving bearing', () => {
  const { dom, stub, el, exits, canvas } = mountTestMap({
    initialTilt: 0,
    initialBearing: 0.45,
  });

  // 1. Right-click with no drag (< 4px deadzone) does not exit
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, button: 2, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 401, clientY: 302 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 401, clientY: 302 }));
  dom.stepFrames(2, 16);
  assert.equal(exits.length, 0);

  // 2. Pure horizontal right-drag on flat orbits bearing without exiting
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, button: 2, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 520, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 520, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.equal(exits.length, 0);
  assert.equal(stub.frames.at(-1).tilt, 0);
  assert.ok(Math.abs(stub.frames.at(-1).bearing - (0.45 + 120 * 0.0065)) < 1e-6);

  // 3. Imperfect horizontal orbit on flat (+4px downward drift, or +-3px vertical wobble) does NOT exit
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, button: 2, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 460, clientY: 297 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 520, clientY: 301 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, clientX: 520, clientY: 301 }));
  dom.stepFrames(2, 16);
  assert.equal(exits.length, 0);
  assert.equal(stub.frames.at(-1).tilt, 0);

  // 4. Instant downward right-drag on flat (single jump + immediate release, 0 rAF ticks) exits preserving bearing
  const bearingBeforeExit = stub.frames.at(-1).bearing;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 4, button: 2, clientX: 400, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 4, clientX: 404, clientY: 330 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 4, clientX: 404, clientY: 330 }));
  assert.equal(exits.length, 1);
  assert.ok(Math.abs(exits[0].bearing - wrapAngle(bearingBeforeExit + 4 * 0.0065)) < 1e-6);
  assert.equal(dom.pendingRafCount(), 0);
  el.disconnectedCallback();
});

test('instant downward right-drag exits immediately during ease-in and from oblique at nonzero bearing', () => {
  // Case A: Instant downward right-drag immediately after start() while ease-in is at tilt=0
  {
    const { dom, el, exits, canvas } = mountTestMap({
      initialBearing: -0.62,
      reducedMotion: false,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, button: 2, clientX: 400, clientY: 250 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 403, clientY: 330 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 403, clientY: 330 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - wrapAngle(-0.62 + 3 * 0.0065)) < 1e-6);
    assert.equal(dom.pendingRafCount(), 0);
    el.disconnectedCallback();
  }

  // Case B: Instant single-frame downward right-drag from oblique at nonzero bearing with slight horizontal drift
  {
    const { dom, el, exits, canvas } = mountTestMap({
      initialTilt: 0.78,
      initialBearing: 1.15,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, button: 2, clientX: 400, clientY: 180 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 412, clientY: 360 }));
    assert.equal(exits.length, 0); // Still held
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 412, clientY: 360 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - wrapAngle(1.15 + 12 * 0.0065)) < 1e-6);
    el.disconnectedCallback();
  }

  // Case C: Small 3px incremental right-drag steps downward on flat still cross threshold and exit
  {
    const { dom, el, exits, canvas } = mountTestMap({
      initialTilt: 0,
      initialBearing: 0.35,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, button: 2, clientX: 400, clientY: 300 }));
    for (let y = 303; y <= 312; y += 3) {
      canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 400, clientY: y }));
    }
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, clientX: 400, clientY: 312 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - 0.35) < 1e-6);
    el.disconnectedCallback();
  }
});

test('fast tilt reversals (down->up, down->up->down, flat->up->down netDy=0, and 1px release jitter) behave accurately', () => {
  // 1. Oblique -> down to flat -> fast reversal UP -> release stays in 3D, then down -> up -> down exits with bearing
  {
    const { dom, stub, el, exits, canvas } = mountTestMap({
      initialTilt: 0.55,
      initialBearing: -0.8,
    });

    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, button: 2, clientX: 400, clientY: 200 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 405, clientY: 340 })); // flat
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 410, clientY: 290 })); // reverse UP
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 410, clientY: 290 }));
    dom.stepFrames(2, 16);
    assert.equal(exits.length, 0);
    assert.ok(stub.frames.at(-1).tilt > 0.2);

    // Down -> Up -> Down -> 1px upward release jitter (still <= FLAT_TILT_EPS) -> exits preserving bearing
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, button: 2, clientX: 400, clientY: 200 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 400, clientY: 300 })); // flat
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 410, clientY: 260 })); // up to 0.22
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 420, clientY: 320 })); // down to flat
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 420, clientY: 319 })); // 1px jitter (0.0055 <= FLAT_TILT_EPS)
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 420, clientY: 319 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - wrapAngle(-0.8 + 30 * 0.0065)) < 1e-6);
    el.disconnectedCallback();
  }

  // 2. Starting flat -> drag UP to oblique -> reverse DOWN back to exact startY (netDy === 0) -> exits!
  {
    const { dom, el, exits, canvas } = mountTestMap({
      initialTilt: 0,
      initialBearing: 0.72,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, button: 2, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 400, clientY: 200 })); // up to 0.55
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 3, clientX: 400, clientY: 300 })); // back down to 0, netDy=0
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, clientX: 400, clientY: 300 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - 0.72) < 1e-6);
    el.disconnectedCallback();
  }
});

test('Walk, Follow, Zoom, Compass, Shift-wheel, and Escape UI control sequences exit cleanly on flatten and preserve north reset', () => {
  // 1. Walk mode: horizontal look-around stays active, downward single-pointer drag flattens & exits preserving bearing
  {
    const { dom, stub, el, exits, canvas, walkBtn, walkPad } = mountTestMap({
      initialTilt: 0.6,
      initialBearing: 0.5,
    });
    walkBtn.dispatchEvent(new dom.FakeEvent('click'));
    dom.stepFrames(30, 16);
    assert.equal(walkBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(walkPad.hidden, false);

    // Horizontal look-around in Walk stays active
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 480, clientY: 304 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 480, clientY: 304 }));
    dom.stepFrames(2, 16);
    assert.equal(exits.length, 0);
    assert.ok(stub.frames.at(-1).tilt > 0.7);

    // Escape is still never swallowed in Walk mode
    const esc = new dom.FakeEvent('keydown', { key: 'Escape' });
    dom.win.dispatchEvent(esc);
    assert.equal(esc.defaultPrevented, false);

    // Normal single-pointer downward drag in Walk flattens and exits cleanly
    const walkBearing = stub.frames.at(-1).bearing;
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 400, clientY: 160 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 400, clientY: 360 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 400, clientY: 360 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - walkBearing) < 1e-6);
    assert.equal(walkBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(walkPad.hidden, true);
    el.disconnectedCallback();
  }

  // 2. Follow mode (mid follow-center animation) + Shift-wheel down does not snap back to oblique and exits preserving bearing
  {
    const { dom, stub, el, exits, canvas, followBtn } = mountTestMap({
      initialTilt: 0.4,
      initialBearing: -0.95,
    });
    const gpsLL = toMap({ x: 80, z: 30 });
    el.setGPS({ lat: gpsLL.lat, lng: gpsLL.lng, accuracy: 5 });
    followBtn.dispatchEvent(new dom.FakeEvent('click'));
    assert.equal(followBtn.getAttribute('aria-pressed'), 'true');
    dom.stepFrames(2, 16); // Mid follow-center animation

    // Partial Shift-wheel down must stick across animation ticks (never overwritten back to 0.4)
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 120, shiftKey: true, clientX: 400, clientY: 300 }));
    dom.stepFrames(3, 16);
    assert.ok(stub.frames.at(-1).tilt < 0.25, `Expected tilt to stay lowered during follow-center, got ${stub.frames.at(-1).tilt}`);
    assert.equal(exits.length, 0);

    // Second Shift-wheel down reaches flat and exits preserving bearing
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 200, shiftKey: true, clientX: 400, clientY: 300 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing + 0.95) < 1e-6);
    assert.equal(followBtn.getAttribute('aria-pressed'), 'false');
    el.disconnectedCallback();
  }

  // 3. Walk-enter & Zoom-in mid-animation + Shift-wheel down flattens cleanly without snapping back
  {
    const { dom, stub, el, exits, canvas, walkBtn, zoomInBtn } = mountTestMap({
      initialTilt: 0.25,
      initialBearing: 0.6,
    });
    zoomInBtn.dispatchEvent(new dom.FakeEvent('click'));
    dom.stepFrames(1, 16);
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 80, shiftKey: true, clientX: 400, clientY: 300 }));
    dom.stepFrames(2, 16);
    assert.ok(stub.frames.at(-1).tilt < 0.16);

    walkBtn.dispatchEvent(new dom.FakeEvent('click')); // Starts walk-enter toward tilt=0.9
    dom.stepFrames(1, 16);
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 240, deltaMode: 1, shiftKey: true, clientX: 400, clientY: 300 }));
    // Line-mode Shift-wheel down clamps delta and reaches flat if enough; one more notch guarantees flat
    if (exits.length === 0) {
      canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 240, deltaMode: 1, shiftKey: true, clientX: 400, clientY: 300 }));
    }
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - 0.6) < 1e-6);
    el.disconnectedCallback();
  }

  // 4. Compass clicked mid-north animation + Shift-wheel down flattens and exits with current bearing
  {
    const { dom, stub, el, exits, canvas, compass } = mountTestMap({
      initialTilt: 0.35,
      initialBearing: 1.2,
    });
    compass.dispatchEvent(new dom.FakeEvent('click'));
    dom.stepFrames(5, 16); // Mid-flight toward north
    const midBearing = stub.frames.at(-1).bearing;
    assert.ok(midBearing > 0.05 && midBearing < 1.2);

    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 100, shiftKey: true, clientX: 400, clientY: 300 }));
    dom.stepFrames(2, 16);
    assert.ok(stub.frames.at(-1).tilt < 0.25);

    const exitBearing = stub.frames.at(-1).bearing;
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 200, shiftKey: true, clientX: 400, clientY: 300 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - exitBearing) < 1e-6);
    el.disconnectedCallback();
  }

  // 5. Compass north reset on flat (after pure horizontal orbit) resets north and exits to north-up Leaflet
  {
    const { dom, stub, el, log, canvas, compass } = mountTestMap({
      initialTilt: 0,
      initialBearing: 0,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, button: 2, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 490, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 490, clientY: 300 }));
    dom.stepFrames(2, 16);
    assert.equal(log.length, 0);
    assert.ok(stub.frames.at(-1).bearing > 0.5);

    compass.dispatchEvent(new dom.FakeEvent('click'));
    assert.equal(log.length, 1);
    assert.equal(log[0].type, 'align');
    assert.equal(log[0].detail.bearing, 0);
    dom.stepFrames(35, 16);
    assert.equal(log.length, 2);
    assert.equal(log[1].type, 'exit');
    assert.equal(log[1].detail.bearing, 0);
    assert.equal(stub.frames.at(-1).bearing, 0);
    assert.equal(stub.frames.at(-1).tilt, 0);
    el.disconnectedCallback();
  }

  // 6. Shift-wheel down when ALREADY flat at nonzero bearing exits immediately preserving bearing
  {
    const { dom, el, exits, canvas } = mountTestMap({
      initialTilt: 0,
      initialBearing: -0.42,
    });
    canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 80, shiftKey: true, clientX: 400, clientY: 300 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing + 0.42) < 1e-6);
    el.disconnectedCallback();
  }
});

test('touchscreen pinch+flatten (simultaneous and sequential), pure pinch/rotate on flat, and staggered release with jitter', () => {
  // 1. Simultaneous pinch-in + parallel vertical flatten preserves zoom and bearing, exits only after both fingers lift
  {
    const { dom, stub, el, exits, canvas } = mountTestMap({
      initialTilt: 0.65,
      initialBearing: 0.55,
      mpp: 0.8,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 1, clientX: 320, clientY: 160 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, clientX: 480, clientY: 160 }));
    // Pinch closer together (span 160 -> 100 -> 80) while dragging both fingers straight down (+140px)
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 350, clientY: 230 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 450, clientY: 230 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, clientX: 360, clientY: 320 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 440, clientY: 320 }));
    dom.stepFrames(1, 16);
    assert.equal(stub.frames.at(-1).tilt, 0);
    assert.ok(stub.frames.at(-1).mpp > 1.0, `Expected pinch-in zoom out mpp > 1.0, got ${stub.frames.at(-1).mpp}`);
    assert.equal(exits.length, 0); // Both fingers still pressed

    // Staggered release: lift finger 1, jitter finger 2 by 6px, then lift finger 2 -> still exits cleanly
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, clientX: 360, clientY: 320 }));
    assert.equal(exits.length, 0);
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, clientX: 443, clientY: 315 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, clientX: 443, clientY: 315 }));
    assert.equal(exits.length, 1);
    assert.ok(exits[0].mpp > 1.0);
    assert.ok(Math.abs(exits[0].bearing - 0.55) < 1e-6);
    el.disconnectedCallback();
  }

  // 2. Sequential pinch/rotate THEN parallel vertical flatten in one continuous gesture preserves zoom & new bearing
  {
    const { dom, stub, el, exits, canvas } = mountTestMap({
      initialTilt: 0.6,
      initialBearing: 0,
      mpp: 0.8,
    });
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 10, clientX: 350, clientY: 220 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 11, clientX: 450, clientY: 220 }));
    // Phase 1: spread fingers + rotate (locks pinchRotateLocked)
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 10, clientX: 310, clientY: 190 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 11, clientX: 490, clientY: 250 }));
    dom.stepFrames(1, 16);
    const zoomedMpp = stub.frames.at(-1).mpp;
    const rotatedBearing = stub.frames.at(-1).bearing;
    assert.ok(zoomedMpp < 0.65);
    assert.ok(Math.abs(rotatedBearing) > 0.2);

    // Phase 2: slide both fingers down in parallel -> flattens without undoing zoom/rotation
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 10, clientX: 310, clientY: 330 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 11, clientX: 490, clientY: 390 }));
    dom.stepFrames(1, 16);
    assert.equal(stub.frames.at(-1).tilt, 0);
    assert.ok(Math.abs(stub.frames.at(-1).mpp - zoomedMpp) < 0.05);
    assert.ok(Math.abs(stub.frames.at(-1).bearing - rotatedBearing) < 0.05);

    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 10, clientX: 310, clientY: 330 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 11, clientX: 490, clientY: 390 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing - rotatedBearing) < 0.05);
    el.disconnectedCallback();
  }

  // 3. Walk mode + two-finger flatten + staggered release with 5px upward jitter on remaining finger still exits!
  {
    const { dom, el, exits, canvas, walkBtn } = mountTestMap({
      initialTilt: 0.6,
      initialBearing: -0.35,
    });
    walkBtn.dispatchEvent(new dom.FakeEvent('click'));
    dom.stepFrames(30, 16);
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 20, clientX: 350, clientY: 160 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 21, clientX: 450, clientY: 160 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 20, clientX: 350, clientY: 350 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 21, clientX: 450, clientY: 350 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 20, clientX: 350, clientY: 350 }));
    // Remaining finger jitters 5px upward before lifting (within 12px release guard)
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 21, clientX: 450, clientY: 345 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 21, clientX: 450, clientY: 345 }));
    assert.equal(exits.length, 1);
    assert.ok(Math.abs(exits[0].bearing + 0.35) < 1e-6);
    el.disconnectedCallback();
  }

  // 4. Pure two-finger rotate and pure horizontal pinch (even with slight downward drift) on flat do NOT exit
  {
    const { dom, stub, el, exits, canvas } = mountTestMap({
      initialTilt: 0,
      initialBearing: 0.2,
    });
    // Two-finger pure rotate on flat
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 30, clientX: 350, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 31, clientX: 450, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 30, clientX: 360, clientY: 250 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 31, clientX: 440, clientY: 350 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 30, clientX: 360, clientY: 250 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 31, clientX: 440, clientY: 350 }));
    dom.stepFrames(2, 16);
    assert.equal(exits.length, 0);
    assert.equal(stub.frames.at(-1).tilt, 0);

    // Pure horizontal pinch-out on flat with slight 15px downward hand drift -> must NOT exit
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 32, clientX: 350, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 33, clientX: 450, clientY: 300 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 32, clientX: 280, clientY: 315 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 33, clientX: 520, clientY: 315 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 32, clientX: 280, clientY: 315 }));
    canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 33, clientX: 520, clientY: 315 }));
    dom.stepFrames(2, 16);
    assert.equal(exits.length, 0);
    assert.equal(stub.frames.at(-1).tilt, 0);
    el.disconnectedCallback();
  }
});

test('Shift+Left/Right rotates bearing by -/+ Math.PI/12 with N reset, Shift+Up/Down, Walk, and focus guards preserved', () => {
  const { dom, stub, el, exits, walkBtn } = mountTestMap({
    initialTilt: 0.5,
    initialBearing: 0,
    reducedMotion: true,
  });

  // 1. Unfocused map ignores Shift+Left/Right
  dom.doc.activeElement = null;
  const unfocusedEv = new dom.FakeEvent('keydown', { key: 'ArrowRight', shiftKey: true });
  dom.win.dispatchEvent(unfocusedEv);
  dom.stepFrames(2, 16);
  assert.equal(unfocusedEv.defaultPrevented, false);
  assert.equal(stub.frames.at(-1).bearing, 0);

  // 2. Editable target ignores Shift+Left/Right and N even when map host is activeElement
  el.focus();
  const input = dom.doc.createElement('input');
  const editableEv = new dom.FakeEvent('keydown', { key: 'ArrowLeft', shiftKey: true, target: input });
  dom.win.dispatchEvent(editableEv);
  dom.stepFrames(2, 16);
  assert.equal(editableEv.defaultPrevented, false);
  assert.equal(stub.frames.at(-1).bearing, 0);

  // 3. Focused Shift+Right / Shift+Left step bearing by + / - Math.PI / 12 and settle on keyup
  const step = Math.PI / 12;
  const tiltBefore = stub.frames.at(-1).tilt;
  const rightEv = new dom.FakeEvent('keydown', { key: 'ArrowRight', shiftKey: true });
  dom.win.dispatchEvent(rightEv);
  dom.stepFrames(1, 16);
  assert.equal(rightEv.defaultPrevented, true);
  assert.ok(Math.abs(stub.frames.at(-1).bearing - step) < 1e-9);
  assert.equal(stub.frames.at(-1).tilt, tiltBefore);
  assert.equal(stub.frames.at(-1).interacting, true);
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'ArrowRight' }));
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.at(-1).interacting, false);

  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowLeft', shiftKey: true }));
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowLeft', shiftKey: true }));
  dom.stepFrames(1, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing + step) < 1e-9);
  assert.equal(stub.frames.at(-1).tilt, tiltBefore);

  // 4. N resets north and Shift+Up/Down still tilt
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'N', shiftKey: true }));
  dom.stepFrames(2, 16);
  assert.equal(wrapAngle(stub.frames.at(-1).bearing), 0);

  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowUp', shiftKey: true }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).tilt - (tiltBefore + 0.12)) < 1e-6);
  assert.equal(exits.length, 0);

  // 5. Walk mode preserves Arrow+Shift movement/sprint instead of rotating camera bearing
  walkBtn.dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2, 16);
  const walkBearingBefore = stub.frames.at(-1).bearing;
  const walkXBefore = stub.frames.at(-1).player.x;
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'Shift', shiftKey: true }));
  dom.win.dispatchEvent(new dom.FakeEvent('keydown', { key: 'ArrowRight', shiftKey: true }));
  dom.stepFrames(15, 16);
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'ArrowRight' }));
  dom.win.dispatchEvent(new dom.FakeEvent('keyup', { key: 'Shift' }));
  dom.stepFrames(2, 16);
  assert.equal(stub.frames.at(-1).bearing, walkBearingBefore);
  assert.ok(stub.frames.at(-1).player.x > walkXBefore + 0.2);
  el.disconnectedCallback();
});

test('ordinary wheel normalizes Firefox line/page modes while keeping pixel trackpad and ctrl pinch unchanged and never tilting', () => {
  const { dom, stub, el, tilts, exits, canvas } = mountTestMap({
    mpp: 0.8,
    initialTilt: 0.4,
    reducedMotion: true,
  });

  // 1. Firefox line mode (deltaMode === 1): -3 lines scales to -72px equivalent
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -3, deltaMode: 1, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  const expectedLineIn = 0.8 * Math.exp(-72 * 0.0018);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - expectedLineIn) < 1e-6);
  assert.equal(stub.frames.at(-1).tilt, 0.4);
  assert.equal(tilts.length, 0);

  // Line mode zoom out (+3 lines) returns cleanly
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 3, deltaMode: 1, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - 0.8) < 1e-6);
  assert.equal(stub.frames.at(-1).tilt, 0.4);

  // 2. Firefox page mode (deltaMode === 2): -1 page clamps to -240px equivalent
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -1, deltaMode: 2, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  const expectedPageIn = 0.8 * Math.exp(-240 * 0.0018);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - expectedPageIn) < 1e-6);
  assert.equal(stub.frames.at(-1).tilt, 0.4);

  // 3. Pixel-mode trackpad (deltaMode === 0) unchanged
  const mppBeforePixel = stub.frames.at(-1).mpp;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: 40, deltaMode: 0, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - mppBeforePixel * Math.exp(40 * 0.0018)) < 1e-6);
  assert.equal(stub.frames.at(-1).tilt, 0.4);

  // 4. Ctrl+wheel pinch zoom unchanged (uses 0.006 scale, no line-mode amplification, no tilt)
  const mppBeforePinch = stub.frames.at(-1).mpp;
  canvas.dispatchEvent(new dom.FakeEvent('wheel', { deltaY: -20, deltaMode: 0, ctrlKey: true, clientX: 400, clientY: 300 }));
  dom.stepFrames(1, 16);
  assert.ok(Math.abs(stub.frames.at(-1).mpp - mppBeforePinch * Math.exp(-20 * 0.006)) < 1e-6);
  assert.equal(stub.frames.at(-1).tilt, 0.4);
  assert.equal(tilts.length, 0);
  assert.equal(exits.length, 0);
  el.disconnectedCallback();
});

test('phone gestures starting on a pin pan and pinch without activating it, then allow the next tap', () => {
  const { dom, stub, el, canvas } = mountTestMap({
    initialTilt: 0.5, reducedMotion: false,
    facilities: [{ id: 'library', name: 'Library', ...toMap({ x: 20, z: -10 }) }],
  }, { width: 410, height: 710 });
  const pin = el.shadowRoot.querySelector('.vm-labels').children.find(b => !b.hidden);
  const selected = [];
  el.addEventListener('visca-map-select', e => selected.push(e.detail.id));
  const touch = (target, type, x, id = 1) => target.dispatchEvent(new dom.FakeEvent(type, {
    pointerType: 'touch', isPrimary: id === 1, pointerId: id, button: 0,
    clientX: x, clientY: 330, bubbles: true,
  }));
  const click = () => pin.dispatchEvent(new dom.FakeEvent('click', { detail: 1, bubbles: true }));
  const initial = stub.frames.at(-1);
  touch(pin, 'pointerdown', 190);
  touch(pin, 'pointermove', 233);
  dom.stepFrames(1, 16);
  assert.notEqual(stub.frames.at(-1).x, initial.x, 'dragging over a marker must pan');
  touch(pin, 'pointerup', 233);
  click();
  assert.deepEqual(selected, []);

  const released = stub.frames.at(-1).x;
  dom.stepFrames(2);
  assert.notEqual(stub.frames.at(-1).x, released);
  touch(pin, 'pointerdown', 190);
  touch(pin, 'pointerup', 190);
  click();
  assert.deepEqual(selected, [], 'touching a pin to stop a fling must not open it');

  // Even a stationary primary finger must not click after a two-finger gesture.
  touch(pin, 'pointerdown', 190);
  touch(canvas, 'pointerdown', 260, 2);
  touch(canvas, 'pointermove', 320, 2);
  touch(canvas, 'pointerup', 320, 2);
  touch(pin, 'pointerup', 190);
  dom.stepFrames(1, 16);
  assert.ok(stub.frames.at(-1).mpp < initial.mpp);
  click();
  assert.deepEqual(selected, []);
  touch(pin, 'pointerdown', 190);
  touch(pin, 'pointerup', 190);
  click();
  assert.deepEqual(selected, ['library']);
  el.disconnectedCallback();
});

test('pin touch released over a shadow control inside a bubble-blocking overlay never leaves a stale pointer', () => {
  for (const type of ['pointerup', 'pointercancel']) {
    const { dom, stub, el, canvas } = mountTestMap({
      initialTilt: 0.5, reducedMotion: false,
      facilities: [{ id: 'library', name: 'Library', ...toMap({ x: 20, z: -10 }) }],
    }, { width: 410, height: 710 });
    const overlay = new dom.win.constructor('div', dom.doc);
    let blocked = 0;
    overlay.addEventListener(type, e => { blocked += 1; e.stopPropagation(); });
    el.shadowRoot.parentNode = el;
    el.parentNode = overlay;
    overlay.parentNode = dom.win;
    const pin = el.shadowRoot.querySelector('.vm-labels').children.find(b => !b.hidden);
    const zoomIn = el.shadowRoot.querySelector('[data-action="zoom-in"]');
    const selected = [];
    el.addEventListener('visca-map-select', e => selected.push(e.detail.id));
    const touch = (target, evType, x, id = 1) => {
      const ev = new dom.FakeEvent(evType, {
        pointerType: 'touch', isPrimary: id === 1, pointerId: id, button: 0,
        clientX: x, clientY: 330, bubbles: true,
      });
      target.dispatchEvent(ev);
      return ev;
    };
    touch(pin, 'pointerdown', 190);
    touch(pin, 'pointermove', 233);
    dom.stepFrames(1, 16);
    pin.hidden = true;
    dom.advanceClock(200);
    touch(zoomIn, type, 233);
    assert.equal(blocked, 1, 'overlay still receives the bubbling release');
    pin.hidden = false;

    dom.stepFrames(30, 16);
    const before = stub.frames.at(-1);
    touch(canvas, 'pointerdown', 200, 2);
    touch(canvas, 'pointermove', 260, 2);
    dom.stepFrames(1, 16);
    const after = stub.frames.at(-1);
    assert.equal(after.mpp, before.mpp, `${type}: next touch must pan, not pinch against a stale pointer`);
    assert.notEqual(after.x, before.x, `${type}: next touch pans`);
    touch(canvas, 'pointermove', 157, 2);
    dom.stepFrames(1, 16);
    dom.advanceClock(200);
    touch(canvas, 'pointerup', 157, 2);

    dom.stepFrames(200, 16);
    const nextPin = el.shadowRoot.querySelector('.vm-labels').children.find(b => !b.hidden && b.dataset.id === 'library');
    assert.ok(nextPin, `${type}: pin visible again after re-layout`);
    touch(nextPin, 'pointerdown', 190);
    touch(nextPin, 'pointerup', 190);
    nextPin.dispatchEvent(new dom.FakeEvent('click', { detail: 1, bubbles: true }));
    assert.deepEqual(selected, ['library'], `${type}: next pin tap still opens`);
    el.disconnectedCallback();
  }
});

test('right-drag starts over pins and blank map without accidental selection, while normal pin clicks keep working', () => {
  const p1 = toMap({ x: 20, z: -10 });
  const p2 = toMap({ x: 80, z: -10 });
  const { dom, stub, el, canvas } = mountTestMap({
    initialTilt: 0.5,
    initialBearing: 0,
    reducedMotion: true,
    facilities: [
      { id: 'pin-lib', name: 'VSU Library', lat: p1.lat, lng: p1.lng },
      { id: 'pin-gym', name: 'VSU Gymnasium', lat: p2.lat, lng: p2.lng },
    ],
  });

  const selected = [];
  el.addEventListener('visca-map-select', e => selected.push(e.detail.id));

  const visiblePins = el.shadowRoot.querySelector('.vm-labels').children.filter(b => !b.hidden);
  assert.equal(visiblePins.length, 2);
  const pinBtn = visiblePins[0];
  const pinText = pinBtn.children[0];

  // 1. Right-drag starting on a pin's inner text span orbits without selecting the pin
  const downEv = new dom.FakeEvent('pointerdown', {
    pointerId: 1,
    button: 2,
    isPrimary: true,
    clientX: 400,
    clientY: 300,
  });
  pinText.dispatchEvent(downEv);
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(downEv.propagationStopped, true);

  const ctxEv = new dom.FakeEvent('contextmenu', { bubbles: true });
  pinBtn.dispatchEvent(ctxEv);
  assert.equal(ctxEv.defaultPrevented, true);

  // Move over the pin/labelsLayer (even without pointer capture) and release on window
  pinBtn.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 1, button: 2, clientX: 480, clientY: 270 }));
  dom.stepFrames(1, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing - 80 * 0.0065) < 1e-6);
  assert.ok(stub.frames.at(-1).tilt > 0.5);
  assert.equal(stub.frames.at(-1).interacting, true);

  dom.win.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 1, button: 2, clientX: 480, clientY: 270 }));
  dom.stepFrames(1, 16);
  assert.equal(stub.frames.at(-1).interacting, false);

  // Stray click right after right-drag must NOT select the pin
  const strayClick = new dom.FakeEvent('click', { detail: 1, bubbles: true });
  pinBtn.dispatchEvent(strayClick);
  assert.equal(strayClick.defaultPrevented, true);
  assert.deepEqual(selected, []);

  // 2. Right-drag starting on blank map also orbits cleanly and suppresses stray click if released over pin
  const bearingAfterPinDrag = stub.frames.at(-1).bearing;
  canvas.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 2, button: 2, clientX: 300, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointermove', { pointerId: 2, button: 2, clientX: 350, clientY: 300 }));
  canvas.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 2, button: 2, clientX: 350, clientY: 300 }));
  dom.stepFrames(2, 16);
  assert.ok(Math.abs(stub.frames.at(-1).bearing - (bearingAfterPinDrag + 50 * 0.0065)) < 1e-6);
  pinBtn.dispatchEvent(new dom.FakeEvent('click', { detail: 1, bubbles: true }));
  assert.deepEqual(selected, []);

  // 3. Immediate normal left-click on the pin works cleanly right after right-drag
  pinBtn.dispatchEvent(new dom.FakeEvent('pointerdown', { pointerId: 3, button: 0, isPrimary: true, clientX: 400, clientY: 300 }));
  pinBtn.dispatchEvent(new dom.FakeEvent('pointerup', { pointerId: 3, button: 0, isPrimary: true, clientX: 400, clientY: 300 }));
  pinBtn.dispatchEvent(new dom.FakeEvent('click', { detail: 1, bubbles: true }));
  assert.deepEqual(selected, [pinBtn.dataset.id]);
  el.disconnectedCallback();
});

test('landscape labels follow both cutouts and the raised Walk pad without resizing WebGL', () => {
  const dom = createFakeDom(844, 390);
  const stub = createStubView();
  const style = { paddingLeft: '64px', paddingRight: '12px', paddingBottom: '88px' };
  dom.win.getComputedStyle = () => style;
  dom.win.matchMedia = () => ({ matches: true });
  const MapElement = createViscaMapClass({
    BaseElement: dom.FakeHTMLElement, runtimeDeps: dom,
    makeMapView: (...args) => ({
      ...stub.makeMapView(...args),
      project: x => [x < 0 ? 100 : 789, 214],
    }),
  });
  const el = new MapElement();
  el.connectedCallback();
  const layer = el.shadowRoot.querySelector('.vm-labels');
  el.start({
    ...toMap({ x: 20, z: -10 }), initialTilt: 0.5, mpp: 1, reducedMotion: true,
    facilities: [-20, 40].map(x => ({ id: String(x), name: 'Hall', ...toMap({ x, z: -10 }) })),
  });
  const pills = () => layer.children.filter(b => !b.hidden && !b.classList.contains('is-marker')).length;
  assert.equal(pills(), 2);
  const renders = stub.frames.length;
  const resizes = stub.getStats().resizeCount;
  style.paddingLeft = '111px';
  dom.triggerResize(layer);
  assert.equal(pills(), 1);
  style.paddingLeft = '64px';
  style.paddingRight = '59px';
  dom.triggerResize(layer);
  assert.equal(pills(), 1);
  style.paddingRight = '12px';
  dom.triggerResize(layer);
  assert.equal(pills(), 2);
  assert.equal(stub.frames.length, renders);
  assert.equal(stub.getStats().resizeCount, resizes);
  el.shadowRoot.querySelector('[data-action="walk"]').dispatchEvent(new dom.FakeEvent('click'));
  dom.stepFrames(2);
  assert.equal(pills(), 1, 'right label clears joystick above Submit');
  el.disconnectedCallback();
});

test('phone label-layer padding changes refresh cached margins without host resize or extra WebGL work and preserve async pose', () => {
  const originXZ = { x: 20, z: -10 };
  const origin = toMap(originXZ);
  const topFac = { id: 'top-fac', name: 'North Hall', ...toMap({ x: 20, z: -252.5 }) };
  const botFac = { id: 'bot-fac', name: 'South Hall', ...toMap({ x: 20, z: 207.5 }) };

  // 1. Synchronous view at 410x805: ResizeObserver fires on .vm-labels (not host)
  {
    const dom = createFakeDom(410, 805);
    const stub = createStubView();
    const labelStyle = { paddingTop: '132px', paddingBottom: '152px' };
    let labelsLayer = null;
    dom.win.getComputedStyle = node => (node === labelsLayer ? labelStyle : {});

    const ViscaMap = createViscaMapClass({
      makeMapView: stub.makeMapView,
      BaseElement: dom.FakeHTMLElement,
      runtimeDeps: {
        now: dom.now,
        requestFrame: dom.requestFrame,
        cancelFrame: dom.cancelFrame,
        win: dom.win,
        doc: dom.doc,
      },
    });
    const el = new ViscaMap();
    el.connectedCallback();
    labelsLayer = el.shadowRoot.querySelector('.vm-labels');

    el.start({
      lat: origin.lat,
      lng: origin.lng,
      mpp: 1.0,
      initialTilt: 0.5,
      reducedMotion: true,
      facilities: [topFac, botFac],
    });

    const observers = dom.getResizeObservers();
    assert.equal(observers.length, 1);
    assert.equal(observers[0].observed.has(el), true);
    assert.equal(observers[0].observed.has(labelsLayer), true);
    assert.equal(observers[0].observed.get(labelsLayer)?.box ?? 'content-box', 'content-box');
    assert.equal(observers[0].observed.size, 2, 'must observe only host and label layer, never individual pins');

    const pinFor = id => labelsLayer.children.find(b => b.dataset.id === id);
    const isPill = id => {
      const btn = pinFor(id);
      return Boolean(btn && !btn.hidden && !btn.classList.contains('is-marker'));
    };

    assert.equal(isPill('top-fac'), true);
    assert.equal(isPill('bot-fac'), true);

    const framesBefore = stub.frames.length;
    const resizesBefore = stub.getStats().resizeCount;

    // Top header / inset expands -> top pill clears at identical camera without WebGL resize/render
    labelStyle.paddingTop = '184px';
    dom.triggerResize(labelsLayer);
    assert.equal(isPill('top-fac'), false, 'top pill should clear when .vm-labels paddingTop grows');
    assert.equal(isPill('bot-fac'), true, 'bottom pill should stay visible');
    assert.equal(stub.frames.length, framesBefore, 'padding-only update should not re-render WebGL');
    assert.equal(stub.getStats().resizeCount, resizesBefore, 'padding-only update should not resize WebGL');

    // Top header / inset shrinks back -> top pill returns
    labelStyle.paddingTop = '132px';
    dom.triggerResize(labelsLayer);
    assert.equal(isPill('top-fac'), true, 'top pill should return when .vm-labels paddingTop shrinks');
    assert.equal(stub.frames.length, framesBefore);
    assert.equal(stub.getStats().resizeCount, resizesBefore);

    // Bottom inset expands -> bottom pill clears at identical camera
    labelStyle.paddingBottom = '210px';
    dom.triggerResize(labelsLayer);
    assert.equal(isPill('bot-fac'), false, 'bottom pill should clear when .vm-labels paddingBottom grows');
    assert.equal(isPill('top-fac'), true, 'top pill should stay visible');
    assert.equal(stub.frames.length, framesBefore);
    assert.equal(stub.getStats().resizeCount, resizesBefore);

    // Bottom inset shrinks back -> bottom pill returns
    labelStyle.paddingBottom = '152px';
    dom.triggerResize(labelsLayer);
    assert.equal(isPill('bot-fac'), true, 'bottom pill should return when .vm-labels paddingBottom shrinks');
    assert.equal(stub.frames.length, framesBefore);
    assert.equal(stub.getStats().resizeCount, resizesBefore);

    // Clean disposal disconnects observer and ignores subsequent resize notifications
    const projBeforeDispose = stub.getStats().projectCount;
    el.disconnectedCallback();
    assert.equal(dom.getResizeObservers().length, 0);
    labelStyle.paddingTop = '220px';
    dom.triggerResize(labelsLayer);
    assert.equal(stub.getStats().projectCount, projBeforeDispose);
    assert.equal(stub.frames.length, framesBefore);
  }

  // 2. Async renderer at 410x805: padding update while a newer frame is in flight preserves displayed async pose
  {
    const dom = createFakeDom(410, 805);
    const labelStyle = { paddingTop: '132px', paddingBottom: '152px' };
    let labelsLayer = null;
    dom.win.getComputedStyle = node => (node === labelsLayer ? labelStyle : {});

    let displayedFrame = null;
    let resizeCount = 0;
    let renderCalls = 0;
    const pendingPresents = [];

    const makeAsyncView = canvas => ({
      async: true,
      resize() {
        resizeCount += 1;
      },
      render(frame, present) {
        renderCalls += 1;
        const snap = { ...frame };
        pendingPresents.push(() => {
          displayedFrame = snap;
          present();
        });
        return false;
      },
      project(x, z) {
        if (!displayedFrame) return null;
        const w = canvas.clientWidth || 410;
        const h = canvas.clientHeight || 805;
        return [
          w * 0.5 + (x - displayedFrame.x) / displayedFrame.mpp,
          h * 0.5 + (z - displayedFrame.z) / displayedFrame.mpp,
        ];
      },
      dispose() {},
    });

    const ViscaMap = createViscaMapClass({
      makeMapView: makeAsyncView,
      BaseElement: dom.FakeHTMLElement,
      runtimeDeps: {
        now: dom.now,
        requestFrame: dom.requestFrame,
        cancelFrame: dom.cancelFrame,
        win: dom.win,
        doc: dom.doc,
      },
    });
    const el = new ViscaMap();
    el.connectedCallback();
    labelsLayer = el.shadowRoot.querySelector('.vm-labels');

    el.start({
      lat: origin.lat,
      lng: origin.lng,
      mpp: 1.0,
      initialTilt: 0.5,
      reducedMotion: true,
      facilities: [topFac, botFac],
    });

    // Present initial frame0
    assert.equal(pendingPresents.length, 1);
    pendingPresents.shift()();

    const pinFor = id => labelsLayer.children.find(b => b.dataset.id === id);
    const isPill = id => {
      const btn = pinFor(id);
      return Boolean(btn && !btn.hidden && !btn.classList.contains('is-marker'));
    };
    assert.equal(isPill('top-fac'), true);

    // Move camera so topFac moves to screen center (y = 402.5, clears 184px header), keeping frame1 in flight
    el.focusPlace({ lat: topFac.lat, lng: topFac.lng, id: 'top-fac' });
    dom.stepFrames(1, 16);
    assert.equal(pendingPresents.length, 1);

    const rendersBeforePadding = renderCalls;
    const resizesBeforePadding = resizeCount;

    // Padding expands while frame1 is still in flight -> must evaluate against displayed frame0 (y=160 < 188)
    labelStyle.paddingTop = '184px';
    dom.triggerResize(labelsLayer);
    assert.equal(isPill('top-fac'), false, 'in-flight async pose must not leak before frame1 presents');
    assert.equal(renderCalls, rendersBeforePadding);
    assert.equal(resizeCount, resizesBeforePadding);

    // Once frame1 presents (topFac now at y=402.5), pill appears cleanly with updated 184px topMargin
    pendingPresents.shift()();
    assert.equal(isPill('top-fac'), true, 'async frame1 should present with the updated topMargin');

    el.disconnectedCallback();
    assert.equal(dom.getResizeObservers().length, 0);
  }
});

test('facility category colors flow from start/setFacilities through map-controls to DOM pins and update reused slots safely', () => {
  const dom = createFakeDom(800, 600);
  const { makeMapView } = createStubView();
  const ViscaMap = createViscaMapClass({
    makeMapView,
    BaseElement: dom.FakeHTMLElement,
    runtimeDeps: {
      now: dom.now,
      requestFrame: dom.requestFrame,
      cancelFrame: dom.cancelFrame,
      win: dom.win,
      doc: dom.doc,
    },
  });
  const el = new ViscaMap();
  el.connectedCallback();

  const p1 = toMap({ x: 0, z: 0 });
  const p2 = toMap({ x: 90, z: 0 });
  const p3 = toMap({ x: -230, z: -170 }); // inside viewport margins -> marker dot
  const p4 = toMap({ x: -90, z: 0 });

  el.start({
    lat: p1.lat,
    lng: p1.lng,
    mpp: 0.6,
    reducedMotion: true,
    facilities: [
      { id: 'f-med', name: 'VSU Infirmary', lat: p1.lat, lng: p1.lng, color: '#EF4444' },
      { id: 'f-bh', name: 'Green Gate Boarding House', lat: p2.lat, lng: p2.lng, color: '#059669' },
      { id: 'f-dot', name: 'Corner Kiosk', lat: p3.lat, lng: p3.lng, color: '#eab308' },
      { id: 'f-bad', name: 'Untrusted', lat: p4.lat, lng: p4.lng, color: 'javascript:alert(1)' },
    ],
    selectedId: 'f-med',
  });

  const pinOf = id =>
    el.shadowRoot.querySelector('.vm-labels').children.find(b => !b.hidden && b.dataset.id === id);

  const medPin = pinOf('f-med');
  const bhPin = pinOf('f-bh');
  const dotPin = pinOf('f-dot');
  const badPin = pinOf('f-bad');

  assert.equal(medPin.style.getPropertyValue('--pin-color'), '#ef4444');
  assert.equal(medPin.classList.contains('is-selected'), true);
  assert.equal(bhPin.style.getPropertyValue('--pin-color'), '#059669');
  assert.equal(dotPin.classList.contains('is-marker'), true);
  assert.equal(dotPin.style.getPropertyValue('--pin-color'), '#eab308');
  assert.equal(badPin.style.getPropertyValue('--pin-color'), '');

  // setFacilities updates colors on reused slots by id (both pill and dot) and clears removed colors.
  el.setFacilities(
    [
      { id: 'f-med', name: 'VSU Infirmary', lat: p1.lat, lng: p1.lng, color: '#3b82f6' },
      { id: 'f-bh', name: 'Green Gate Boarding House', lat: p2.lat, lng: p2.lng },
      { id: 'f-dot', name: 'Corner Kiosk', lat: p3.lat, lng: p3.lng, color: '#ec4899' },
      { id: 'f-bad', name: 'Untrusted', lat: p4.lat, lng: p4.lng, color: '#10b981' },
    ],
    'f-dot',
  );
  dom.stepFrames(2, 16);

  assert.equal(pinOf('f-med'), medPin, 'pill button should be reused by id');
  assert.equal(pinOf('f-dot'), dotPin, 'dot marker button should be reused by id');
  assert.equal(medPin.style.getPropertyValue('--pin-color'), '#3b82f6');
  assert.equal(bhPin.style.getPropertyValue('--pin-color'), '');
  assert.equal(dotPin.style.getPropertyValue('--pin-color'), '#ec4899');
  assert.equal(dotPin.classList.contains('is-selected'), true);
  assert.equal(badPin.style.getPropertyValue('--pin-color'), '#10b981');

  el.disconnectedCallback();
});
