import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compactLabel, createMapLabels, layoutMapLabels, sanitizePinColor } from './map-labels.js';

const options = { width: 800, height: 600, project: (x, z) => [x, z], focusX: 400, focusZ: 300 };
const facility = (id, x, z, name = 'Hall', color) =>
  color === undefined ? { id, x, z, name } : { id, x, z, name, color };

test('compact titles retain subjects, supplied acronyms, and numbered building distinctions', () => {
  const fits = text => text.length <= 21;
  assert.equal(compactLabel('Department of Animal Science', fits), 'Animal Science');
  assert.equal(compactLabel('Department of Horticulture', fits), 'Horticulture');
  assert.equal(compactLabel('College of Arts and Sciences', fits), 'Arts and Sciences');
  assert.equal(compactLabel('National Abaca Research Center-NARC', fits), 'NARC');
  assert.equal(compactLabel('VSU Gymnasium', fits), 'VSU Gymnasium');
  for (const n of [1, 2]) {
    const label = compactLabel('VSU Market Food Stalls (Bldg ' + n + ')', fits);
    assert.ok(fits(label) && label.endsWith('(Bldg ' + n + ')'));
  }
});

test('selection wins collisions with its complete name and original ID, including numeric zero', () => {
  const name = 'Department of Mechanical Engineering, Crop Processing and Engineering Workshop';
  const places = [facility('a', 400, 300), facility(0, 402, 301, name), facility('b', 405, 239)];
  const labels = layoutMapLabels(places, { ...options, selectedId: 0 });
  assert.deepEqual(labels.map(l => l.id), ['0']);
  assert.equal(labels[0].selected, true);
  assert.equal(labels[0].text, name);
  assert.ok(labels[0].height > 44);
});

test('the entire hit target and pin clear header, dock, rail, and active joystick', () => {
  const places = [
    facility('header', 320, 119), facility('dock', 300, 520),
    facility('rail', 65, 455), facility('stick', 729, 486),
    facility('near-top', 32, 140), facility('safe', 290, 396),
  ];
  const labels = layoutMapLabels(places, { ...options, walkActive: true, selectedId: 'header' });
  assert.deepEqual(labels.map(l => l.id).sort(), ['near-top', 'safe']);
  assert.equal(labels.find(l => l.id === 'near-top').below, true);
  for (const { box, x, y, height } of labels) {
    assert.ok(box.top >= 124 && box.bottom <= 514 && box.left >= 12 && box.right <= 788);
    assert.ok(box.left < x && x < box.right && box.top < y && y < box.bottom);
    assert.ok(height >= 44);
  }
  assert.equal(layoutMapLabels([places[3]], options).length, 1);
});

test('a narrow screen wraps a selection beside the rail without moving its pin', () => {
  const name = 'Department of Computer Science and Technology';
  const [label] = layoutMapLabels([facility('cs', 190, 420, name)], {
    ...options, width: 320, selectedId: 'cs',
  });
  assert.ok(label);
  assert.equal(label.x, 190);
  assert.equal(label.text, name);
  assert.ok(label.box.right <= 308 && label.box.left >= 68 && label.height > 44);
});

test('zoom budgets, finite projections and small-viewport limits hold even on dense grids', () => {
  const grid = Array.from({ length: 140 }, (_, i) => facility(i, 50 + 85 * (i % 14), 155 + 76 * Math.floor(i / 14)));
  for (const [width, mpp, expected] of [[1280, 0.4, 9], [800, 0.6, 6], [390, 0.6, 4], [1280, 2, 4], [1280, 4, 2]]) {
    const labels = layoutMapLabels(grid, { ...options, width, mpp, height: 900 });
    assert.equal(labels.length, expected);
    for (const [i, { box }] of labels.entries()) {
      assert.ok(box.left >= 12 && box.right <= width - 12);
      for (const { box: other } of labels.slice(0, i)) {
        assert.ok(box.right < other.left || other.right < box.left || box.bottom < other.top || other.bottom < box.top);
      }
    }
  }
  for (const project of [() => null, () => [NaN, 220], () => [300, Infinity]]) {
    assert.deepEqual(layoutMapLabels(grid.slice(0, 1), { ...options, project }), []);
  }
  assert.deepEqual(layoutMapLabels(grid, { ...options, height: 196 }), []);
});

test('near ties retain the visible facility, then yield to a closer one as the camera moves', () => {
  const places = [facility('a', 390, 300), facility('b', 410, 300)];
  const current = { ...options, mpp: 0.4, previousIds: new Set(['b']) };
  assert.equal(layoutMapLabels(places, { ...current, focusX: 399 })[0].id, 'b');
  assert.equal(layoutMapLabels(places, { ...current, focusX: 389 })[0].id, 'a');
  assert.equal(layoutMapLabels(places.toReversed(), options)[0].id, 'a');
});

function labelFixture(onSelect) {
  let measurements = 0;
  let layerAppends = 0;
  const doc = {
    createElement() {
      const listeners = new Map();
      const classes = new Set();
      const customProps = new Map();
      const style = {
        setProperty(name, value) { customProps.set(name, String(value)); },
        removeProperty(name) { customProps.delete(name); },
        getPropertyValue(name) { return customProps.get(name) ?? ''; },
      };
      return {
        ownerDocument: doc, style, dataset: {}, attributes: {}, children: [],
        classList: {
          toggle(key, value) { if (value) classes.add(key); else classes.delete(key); },
          contains(key) { return classes.has(key); },
        },
        addEventListener(type, listener) { listeners.set(type, listener); },
        fire(type, init) { listeners.get(type)?.({ type, stopPropagation() {}, ...init }); },
        append(...nodes) {
          if (this === layer) layerAppends++;
          this.children.push(...nodes);
        },
        setAttribute(k, v) { this.attributes[k] = v; },
        removeAttribute(k) { delete this.attributes[k]; },
        getContext() { return { measureText(s) { measurements++; return { width: s.length * 7 }; } }; },
      };
    },
  };
  const layer = doc.createElement();
  return {
    ...createMapLabels(layer, onSelect),
    layer,
    measurements: () => measurements,
    layerAppends: () => layerAppends,
  };
}

test('button identity survives rank changes, full accessible names stay literal, hidden slots clear', () => {
  const { slots, update, measurements } = labelFixture();
  const name = 'Department of <Science> & Research';
  const places = [facility('a', 203, 287, name), facility('b', 611, 287)];
  update(places, { ...options, selectedId: 'b' });
  const a = slots.find(s => s.id === 'a');
  assert.equal(a.btn.attributes['aria-label'], name);
  assert.equal(a.btn.type, 'button');
  assert.equal(a.textSpan.children.length, 0);
  update(places, { ...options, selectedId: 'a' });
  assert.equal(a.btn.dataset.id, 'a');
  assert.equal(a.btn.attributes['aria-current'], 'true');
  assert.equal(a.textSpan.textContent, name);
  const count = measurements();
  update(places, { ...options, selectedId: 'a' });
  assert.ok(count > 0);
  assert.equal(measurements(), count);
  update([], options);
  assert.ok(slots.every(s => s.btn.hidden && s.id === null));
});

test('each visible facility has one button even beyond budget, inside margins or in a short viewport', () => {
  const { layer, update } = labelFixture();
  const places = Array.from({ length: 18 }, (_, i) => facility(i, 65 + i % 6 * 110, 180 + 110 * Math.floor(i / 6)));
  places.push(facility('edge', 0, 0), facility('dock', 799, 599), facility('rail', 766, 410));
  const all = [...places, facility('0', 150, 180), facility('out', -1, 50), facility('far', 810, 500), facility('bad', 7, 5)];
  let calls = 0;
  const lifts = new Set();
  const view = {
    ...options,
    mpp: 4,
    project(x, z, lift) {
      calls++;
      lifts.add(lift);
      return x === 7 ? [NaN, 0] : [x, z];
    },
  };
  update(all, view);
  assert.equal(calls, all.length);
  assert.deepEqual([...lifts], [0]);
  const visible = () => layer.children.filter(b => !b.hidden);
  assert.deepEqual(visible().map(b => b.dataset.id).sort(), places.map(f => String(f.id)).sort());
  assert.equal(visible().filter(b => !b.classList.contains('is-marker')).length, 2);
  update(all, { ...view, height: 100, selectedId: 'edge' });
  assert.deepEqual(visible().map(b => b.dataset.id), ['edge']);
  assert.ok(visible()[0].classList.contains('is-marker'));
  assert.equal(visible()[0].attributes['aria-current'], 'true');
  assert.equal(visible()[0].style.transform, 'translate3d(-12px,-12px,0)');
  assert.equal(layer.children.length, places.length);
});

test('coincident facilities keep exact center, cycle on same-location pointer taps, and preserve identity', () => {
  const selected = [];
  const { slots, update } = labelFixture(id => selected.push(id));
  const places = Array.from({ length: 6 }, (_, i) => facility(i, 400.25, 300.75, 'Hall ' + i));
  update(places, { ...options, selectedId: 1 });
  const markers = slots.filter(s => s.btn.classList.contains('is-marker'));
  assert.equal(markers.length, 5);
  for (const { btn } of markers) {
    const [, x, y] = btn.style.transform.match(/^translate3d\((.*)px,(.*)px,0\)$/);
    const size = parseFloat(btn.style.width);
    assert.equal(size, 24);
    assert.equal(Number(x) + size / 2, 400.25);
    assert.equal(Number(y) + size / 2, 300.75);
  }
  const zero = markers.find(s => s.id === '0').btn;
  assert.equal(zero.attributes['aria-label'], 'Hall 0');
  // Keyboard activation directly selects the focused button without cycling.
  zero.fire('click', { detail: 0 });
  assert.deepEqual(selected.splice(0), ['0']);

  // Repeated same-location pointer taps cycle cleanly through every coincident pin.
  const tap = btn => {
    const pt = { pointerId: 1, clientX: 400, clientY: 300 };
    btn.fire('pointerdown', pt);
    btn.fire('pointerup', pt);
    btn.fire('click', { detail: 1 });
  };
  let currentSelected = '1';
  const visited = [];
  for (let i = 0; i < 6; i++) {
    const topMarker = slots.filter(s => !s.btn.hidden && s.btn.classList.contains('is-marker')).at(-1).btn;
    tap(topMarker);
    const nextId = selected.at(-1);
    visited.push(nextId);
    currentSelected = nextId;
    update(places, { ...options, selectedId: currentSelected });
  }
  assert.deepEqual(visited, ['2', '3', '4', '5', '0', '1']);
  assert.deepEqual(selected.splice(0), visited);

  // Rapid taps without intermediate update() also advance through every coincident pin.
  const stableMarker = slots.filter(s => !s.btn.hidden && s.btn.classList.contains('is-marker')).at(-1).btn;
  for (let i = 0; i < 6; i++) tap(stableMarker);
  assert.deepEqual(selected.splice(0), ['2', '3', '4', '5', '0', '1']);

  // Tapping a label pill selects that exact facility without cycling.
  const selectedLabelBtn = slots.find(s => s.id === '1').btn;
  assert.equal(selectedLabelBtn.classList.contains('is-marker'), false);
  tap(selectedLabelBtn);
  assert.deepEqual(selected.splice(0), ['1']);

  // With no selection active, tapping a coincident marker selects it first then cycles the rest.
  update(places, { ...options, selectedId: null });
  const unselectedMarkerSlot = slots.filter(s => !s.btn.hidden && s.btn.classList.contains('is-marker')).at(-1);
  const firstId = unselectedMarkerSlot.id;
  for (let i = 0; i < 6; i++) tap(unselectedMarkerSlot.btn);
  const unselectedVisited = selected.splice(0);
  assert.equal(unselectedVisited[0], firstId);
  assert.deepEqual([...unselectedVisited].sort(), ['0', '1', '2', '3', '4', '5']);

  update(places.toReversed(), { ...options, selectedId: 0 });
  assert.equal(slots.find(s => s.id === '0').btn, zero);
  assert.equal(zero.classList.contains('is-marker'), false);
  assert.equal(zero.attributes['aria-current'], 'true');
  assert.equal(slots.filter(s => s.btn.classList.contains('is-marker')).length, 5);
});

test('ground projection, exact fractional edge/cluster centers, and anchored label leaders hold without drift', () => {
  const lifts = new Set();
  const proj = (x, z, lift) => { lifts.add(lift); return [x, z]; };
  const dense = [
    facility('shore-tl', 0, 0, 'North Pier'),
    facility('shore-br', 800, 600, 'South Jetty'),
    facility('shore-frac', 12.375, 45.625, 'Beach Cottage'),
    facility('edge-label', 715.5, 420.25, 'Department of Marine Science'),
    ...Array.from({ length: 20 }, (_, i) => facility('c-' + i, 260 + (i % 5) * 1.5, 260 + Math.floor(i / 5) * 1.5, 'Cluster ' + i)),
  ];
  const laid = layoutMapLabels(dense, { ...options, project: proj, selectedId: 'edge-label' });
  assert.deepEqual([...lifts], [0]);
  assert.equal(laid[0].id, 'edge-label');

  const { slots, update } = labelFixture();
  update(dense, { ...options, project: proj, selectedId: 'edge-label' });
  const byId = new Map(slots.filter(s => !s.btn.hidden).map(s => [s.id, s]));
  assert.equal(byId.size, dense.length);
  for (const f of dense) {
    const slot = byId.get(String(f.id));
    assert.ok(slot);
    if (slot.btn.classList.contains('is-marker')) {
      const [, tx, ty] = slot.btn.style.transform.match(/^translate3d\((.*)px,(.*)px,0\)$/);
      assert.equal(Number(tx) + 12, f.x);
      assert.equal(Number(ty) + 12, f.z);
    } else {
      const [, tx] = slot.btn.style.transform.match(/^translate3d\(([^p]+)px,/);
      const pinLeft = parseFloat(slot.pin.style.left);
      assert.ok(Math.abs(Number(tx) + pinLeft - f.x) < 1e-9);
    }
  }
});

test('drag, cancel and pointer reuse cannot select a marker or label, but taps and keyboard can', () => {
  const selected = [];
  const { slots, update } = labelFixture(id => selected.push(id));
  update([facility('a', 400, 300), facility('b', 20, 30)], options);
  const start = { pointerId: 1, clientX: 20, clientY: 30 };
  for (const { btn, id } of slots) {
    btn.fire('pointerdown', start);
    btn.fire('pointermove', { ...start, clientX: 60 });
    btn.fire('pointerup', start);
    btn.fire('click', { detail: 1 });
    btn.fire('pointerdown', start);
    btn.fire('pointercancel', start);
    btn.fire('click', { detail: 1 });
    btn.fire('pointerdown', start);
    btn.fire('pointerup', { ...start, clientY: 35 });
    btn.fire('click', { detail: 1 });
    assert.deepEqual(selected, []);
    btn.fire('pointerdown', start);
    btn.fire('pointerup', { ...start, clientY: 32 });
    btn.fire('pointerleave', { buttons: 0 });
    btn.fire('click', { detail: 1 });
    btn.fire('click', { detail: 0 });
    assert.deepEqual(selected.splice(0), [id, id]);
  }
  const old = slots.at(-1).btn;
  old.fire('pointerdown', start);
  update([facility('c', 400, 300)], options);
  assert.equal(old.dataset.id, 'c');
  old.fire('pointerup', start);
  old.fire('click', { detail: 1 });
  assert.deepEqual(selected, []);
});

test('410x710 phone fixture clears mobile header, zoom rail, Walk dock and joystick while keeping all 136 pins exact and selectable', () => {
  const width = 410;
  const height = 710;
  const phoneOpts = {
    width,
    height,
    mpp: 0.6,
    project: (x, z, lift) => {
      assert.equal(lift, 0);
      return [x, z];
    },
    focusX: 205,
    focusZ: 360,
  };

  // Explicit obstacle probes matching mobile overlays on 410x710:
  // Header + Filters, lower-left rail, Walk, Submit and joystick above the tab bar.
  const obstacleProbes = [
    facility('under-header', 205, 50, 'VSU Administration Building'),
    facility('under-filters', 330, 128, 'Department of Agronomy'),
    facility('under-rail-top', 40, 420, 'VSU Main Library'),
    facility('under-zoom', 35, 540, 'College of Agriculture'),
    facility('under-walk', 205, 595, 'VSU Gymnasium'),
    facility('under-submit', 360, 575, 'Student Services Center'),
    facility('under-joystick', 350, 495, 'Center for Research'),
  ];
  for (const probe of obstacleProbes) {
    assert.deepEqual(
      layoutMapLabels([probe], { ...phoneOpts, walkActive: true }),
      [],
      `${probe.id} must not place a pill over mobile chrome`,
    );
  }

  const aboveRail = facility('above-rail', 40, 380, 'Library');
  assert.equal(layoutMapLabels([aboveRail], phoneOpts).length, 1);
  assert.equal(layoutMapLabels([aboveRail], { ...phoneOpts, bottomMargin: 186 }).length, 0,
    '34px home indicator lifts the control rail and its exclusion zone together');

  // Dense 136-facility 410x710 campus snapshot including overlapping clusters and edge anchors.
  const denseCampus = [
    ...obstacleProbes,
    facility('beside-rail', 110, 465, 'Department of Computer Science and Technology'),
    facility('cluster-0', 210.25, 340.75, 'College of Engineering Hall A'),
    facility('cluster-1', 211.25, 341.25, 'College of Engineering Hall B'),
    facility('cluster-2', 210.75, 340.25, 'College of Engineering Hall C'),
    ...Array.from({ length: 125 }, (_, i) => facility(
      'fac-' + i,
      14.5 + ((i * 29) % 382),
      44.25 + ((i * 37) % 622),
      'Department of Campus Facility ' + i,
    )),
  ];
  assert.equal(denseCampus.length, 136);

  const checkPhoneClearance = (labels, walkActive) => {
    assert.ok(labels.length > 0 && labels.length <= 3);
    for (const label of labels) {
      const { box, x, y, width: pillW, selected } = label;
      assert.ok(pillW <= (selected ? 228 : 148), `pill width ${pillW} exceeds compact phone cap`);
      assert.ok(box.top >= 132, `pill top ${box.top} intrudes into mobile header/Filters`);
      assert.ok(box.bottom <= height - 152, `pill bottom ${box.bottom} intrudes into Walk/Submit/nav`);
      assert.ok(box.left >= 12 && box.right <= width - 12);
      if (box.bottom > height - 316) {
        assert.ok(box.left >= 72 && x >= 84, `pill (${box.left}, x=${x}) overlaps lower-left zoom rail`);
      }
      if (walkActive && box.bottom > height - 256) {
        assert.ok(box.right <= width - 132 && x <= width - 144, `pill right ${box.right} overlaps Walk joystick`);
      }
      assert.ok(box.left < x && x < box.right && box.top < y && y < box.bottom);
    }
  };

  checkPhoneClearance(layoutMapLabels(denseCampus, { ...phoneOpts, walkActive: false }), false);
  const withWalkAndSel = layoutMapLabels(denseCampus, {
    ...phoneOpts,
    walkActive: true,
    selectedId: 'beside-rail',
  });
  checkPhoneClearance(withWalkAndSel, true);
  assert.equal(withWalkAndSel[0].id, 'beside-rail');
  assert.equal(withWalkAndSel[0].selected, true);
  assert.equal(withWalkAndSel[0].text, 'Department of Computer Science and Technology');

  // DOM layer: all 136 facilities remain visible, exact, 24px target, batched on mount, zero new appends on pan.
  const selected = [];
  const { slots, layer, update, measurements, layerAppends } = labelFixture(id => selected.push(id));
  update(denseCampus, { ...phoneOpts, walkActive: true, selectedId: 'beside-rail' });
  assert.equal(layerAppends(), 1, 'initial 136-pin mount should batch into one layer.append call');

  const visibleButtons = layer.children.filter(b => !b.hidden);
  assert.equal(visibleButtons.length, 136, 'every visible facility must remain selectable without hiding');
  const pillButtons = visibleButtons.filter(b => !b.classList.contains('is-marker'));
  const markerButtons = visibleButtons.filter(b => b.classList.contains('is-marker'));
  assert.ok(pillButtons.length > 0 && pillButtons.length <= 3);
  assert.equal(pillButtons.length + markerButtons.length, 136);

  const slotById = new Map(slots.filter(s => !s.btn.hidden).map(s => [s.id, s]));
  for (const f of denseCampus) {
    const slot = slotById.get(String(f.id));
    assert.ok(slot, `missing slot for ${f.id}`);
    assert.equal(slot.btn.type, 'button');
    assert.equal(slot.btn.attributes['aria-label'], f.name);
    assert.equal(slot.btn.title, f.name);
    if (slot.btn.classList.contains('is-marker')) {
      assert.equal(slot.btn.style.width, '24px');
      const [, tx, ty] = slot.btn.style.transform.match(/^translate3d\((.*)px,(.*)px,0\)$/);
      assert.equal(Number(tx) + 12, f.x);
      assert.equal(Number(ty) + 12, f.z);
    } else {
      const [, tx] = slot.btn.style.transform.match(/^translate3d\(([^p]+)px,/);
      const pinLeft = parseFloat(slot.pin.style.left);
      assert.ok(Math.abs(Number(tx) + pinLeft - f.x) < 1e-9);
    }
  }

  // Selecting a facility underneath zoom controls keeps it marked selected without drawing a pill over zoom.
  update(denseCampus, { ...phoneOpts, selectedId: 'under-zoom' });
  const zoomSlot = slotById.get('under-zoom');
  assert.ok(zoomSlot.btn.classList.contains('is-marker'));
  assert.ok(zoomSlot.btn.classList.contains('is-selected'));
  assert.equal(zoomSlot.btn.attributes['aria-current'], 'true');

  // Coincident cluster hit cycling and keyboard direct activation still work on 410x710.
  const clusterMarkers = ['cluster-0', 'cluster-1', 'cluster-2']
    .map(id => slotById.get(id))
    .filter(s => s.btn.classList.contains('is-marker'));
  assert.equal(clusterMarkers.length, 3);
  clusterMarkers[0].btn.fire('click', { detail: 0 });
  assert.deepEqual(selected.splice(0), [clusterMarkers[0].id]);
  const tap = btn => {
    const pt = { pointerId: 1, clientX: 210, clientY: 340 };
    btn.fire('pointerdown', pt);
    btn.fire('pointerup', pt);
    btn.fire('click', { detail: 1 });
  };
  for (let i = 0; i < 3; i++) tap(clusterMarkers[0].btn);
  assert.deepEqual(selected.splice(0).sort(), ['cluster-0', 'cluster-1', 'cluster-2']);

  // Panning frame reuses all slots with zero additional DOM appends or text measurements.
  const appendsBeforePan = layerAppends();
  const measuresBeforePan = measurements();
  update(denseCampus, {
    ...phoneOpts,
    selectedId: 'beside-rail',
    project: (x, z) => [Math.min(width, Math.max(0, x + 2.5)), Math.min(height, Math.max(0, z - 1.5))],
    focusX: 207.5,
    focusZ: 358.5,
  });
  assert.equal(layerAppends(), appendsBeforePan);
  assert.equal(measurements(), measuresBeforePan);
});

test('narrow CSS reduces marker dot diameter and shadow/paint cost while keeping 24px targets and desktop defaults', async () => {
  const css = await readFile(new URL('./map-labels.css', import.meta.url), 'utf8');
  const narrowStart = css.indexOf('@media (max-width: 767px)');
  const forcedStart = css.indexOf('@media (forced-colors: active)');
  assert.ok(narrowStart > 0, 'missing narrow-viewport media query');
  assert.ok(forcedStart > narrowStart, 'forced-colors must remain after narrow-viewport overrides');

  const desktopCss = css.slice(0, narrowStart);
  const narrowCss = css.slice(narrowStart, forcedStart);
  assert.match(desktopCss, /\.vm-labels \.vm-label\s*\{[^}]*touch-action:\s*none;/,
    'a touch starting on a pin must stay with the map throughout a drag or pinch');

  // Desktop marker and pill geometry remain unchanged.
  assert.match(desktopCss, /\.vm-labels \.vm-label\.is-marker\s*\{[\s\S]*?min-height:\s*24px;[\s\S]*?height:\s*24px;/);
  assert.match(desktopCss, /\.vm-labels \.vm-label\.is-marker::before\s*\{[\s\S]*?inset:\s*6px;[\s\S]*?border:\s*2px solid var\(--vm-surface\);/);

  // Narrow markers keep 24px targets, shrink visual dot to 8px (inset: 8px), drop dark rim and blur shadow, and isolate paint.
  assert.match(narrowCss, /\.vm-labels \.vm-label\.is-marker\s*\{[\s\S]*?padding:\s*0;[\s\S]*?contain:\s*layout style paint;/);
  assert.match(narrowCss, /\.vm-labels \.vm-label\.is-marker::before\s*\{[\s\S]*?inset:\s*8px;[\s\S]*?border:\s*1px solid rgba\(255,\s*255,\s*255,\s*0\.82\);[\s\S]*?box-shadow:\s*none;/);
  // Narrow pills preserve exact 10px leader offset with 10px button padding.
  assert.match(narrowCss, /\.vm-labels \.vm-label\s*\{[\s\S]*?padding:\s*10px 0;/);
  assert.match(narrowCss, /\.vm-label-pin\s*\{[\s\S]*?top:\s*calc\(100% - 10px\);[\s\S]*?height:\s*20px;[\s\S]*?box-shadow:\s*none;/);
  assert.match(narrowCss, /\.vm-label-pin::after\s*\{[\s\S]*?box-shadow:\s*none;/);
});

function instrumentedFixture(onSelect) {
  const counts = {
    createElement: 0,
    append: 0,
    transform: 0,
    width: 0,
    left: 0,
    hidden: 0,
    classToggle: 0,
    setAttr: 0,
    setProperty: 0,
    removeProperty: 0,
    measureText: 0,
    activeElement: 0,
  };
  const doc = {
    get activeElement() { counts.activeElement++; return null; },
    createElement(tag) {
      counts.createElement++;
      const listeners = new Map();
      const classes = new Set();
      const customProps = new Map();
      let _t = '', _w = '', _l = '', _h = false;
      const style = {
        get transform() { return _t; },
        set transform(v) { counts.transform++; _t = v; },
        get width() { return _w; },
        set width(v) { counts.width++; _w = v; },
        get left() { return _l; },
        set left(v) { counts.left++; _l = v; },
        setProperty(name, value) { counts.setProperty++; customProps.set(name, String(value)); },
        removeProperty(name) { counts.removeProperty++; customProps.delete(name); },
        getPropertyValue(name) { return customProps.get(name) ?? ''; },
      };
      return {
        tagName: String(tag || '').toUpperCase(),
        ownerDocument: doc,
        style,
        dataset: {},
        attributes: {},
        children: [],
        get hidden() { return _h; },
        set hidden(v) { counts.hidden++; _h = v; },
        classList: {
          toggle(k, v) { counts.classToggle++; if (v) classes.add(k); else classes.delete(k); },
          contains(k) { return classes.has(k); },
        },
        addEventListener(type, listener) { listeners.set(type, listener); },
        fire(type, init) { listeners.get(type)?.({ type, stopPropagation() {}, ...init }); },
        append(...nodes) { counts.append++; this.children.push(...nodes); },
        setAttribute(k, v) { counts.setAttr++; this.attributes[k] = v; },
        removeAttribute(k) { delete this.attributes[k]; },
        getRootNode() { return doc; },
        getContext() {
          return {
            font: '',
            measureText(s) { counts.measureText++; return { width: s.length * 7 }; },
          };
        },
      };
    },
  };
  const layer = doc.createElement('div');
  const api = createMapLabels(layer, onSelect);
  const resetCounts = () => { for (const k of Object.keys(counts)) counts[k] = 0; };
  return { ...api, layer, counts, resetCounts };
}

test('compact 140-marker hot path defers pill spans, skips subpixel churn, and preserves exact anchors, insets, selection and desktop behavior', () => {
  const width = 410;
  const height = 710;
  const campus = [
    facility('under-zoom', 35, 540, 'College of Agriculture'),
    facility('rail-clear', 120, 440, 'Department of Computer Science and Technology'),
    facility('near-top', 190, 145, 'VSU Administration Building'),
    ...Array.from({ length: 137 }, (_, i) => facility(
      'p-' + i,
      18.25 + ((i * 31) % 374),
      46.5 + ((i * 43) % 616),
      i % 4 === 0 ? 'Department of Campus Research ' + i : 'Campus Hall ' + i,
    )),
  ];
  assert.equal(campus.length, 140);

  const selected = [];
  const { slots, layer, update, counts, resetCounts } = instrumentedFixture(id => selected.push(id));
  const compactBase = { width, height, mpp: 0.6, focusX: 205, focusZ: 355, walkActive: true };

  // 1. Mount: markers do not eagerly allocate hidden textSpan/pin children or toggle btn.hidden twice.
  update(campus, { ...compactBase, project: (x, z) => [x, z] });
  const visible = () => layer.children.filter(b => !b.hidden);
  assert.equal(visible().length, 140, 'every visible facility stays mounted and selectable');
  const pillSlots = slots.filter(s => !s.btn.hidden && !s.btn.classList.contains('is-marker'));
  const markerSlots = slots.filter(s => !s.btn.hidden && s.btn.classList.contains('is-marker'));
  assert.equal(pillSlots.length, 3);
  assert.equal(markerSlots.length, 137);
  assert.ok(pillSlots.every(s => s.btn.children.length === 2 && s.pin.attributes['aria-hidden'] === 'true'));
  assert.ok(markerSlots.every(s => s.btn.children.length === 0 && s.textSpan === null && s.pin === null));
  assert.equal(counts.hidden, 0, 'mount should not toggle btn.hidden true then false');
  assert.equal(counts.append, 4, 'mount should only append 3 pill span pairs + 1 batched layer.append');

  // 2. Promoting a marker to a selected pill lazily attaches textSpan + pin with exact leader anchor,
  //    then demoting back to marker keeps exact 24px center and clears pill text/below class.
  const promoted = markerSlots.find(s => s.id === 'rail-clear');
  assert.ok(promoted && promoted.textSpan === null);
  update(campus, { ...compactBase, selectedId: 'rail-clear', project: (x, z) => [x, z] });
  assert.equal(promoted.btn.classList.contains('is-marker'), false);
  assert.equal(promoted.btn.classList.contains('is-selected'), true);
  assert.equal(promoted.btn.attributes['aria-current'], 'true');
  assert.equal(promoted.btn.children.length, 2);
  assert.equal(promoted.textSpan.textContent, 'Department of Computer Science and Technology');
  {
    const [, tx] = promoted.btn.style.transform.match(/^translate3d\(([^p]+)px,/);
    const pinLeft = parseFloat(promoted.pin.style.left);
    assert.ok(Math.abs(Number(tx) + pinLeft - 120) < 1e-9);
  }
  update(campus, { ...compactBase, selectedId: null, project: (x, z) => [x, z] });
  assert.equal(promoted.btn.classList.contains('is-marker'), true);
  assert.equal(promoted.textSpan.textContent, '');
  assert.equal(promoted.btn.style.width, '24px');

  // 3. Sub-pixel inertia tail (<0.05px steps): eliminates redundant marker DOM transform writes
  //    while writing exact positions with zero drift once cumulative motion crosses 0.05px.
  resetCounts();
  for (let step = 1; step <= 4; step++) {
    const d = step * 0.01;
    update(campus, { ...compactBase, focusX: 205 + d, focusZ: 355 + d, project: (x, z) => [x + d, z + d] });
  }
  assert.ok(counts.transform <= 12, `sub-0.05px marker inertia should skip marker DOM writes (got ${counts.transform})`);
  assert.equal(counts.measureText, 0);
  // Step 5 crosses 0.05px cumulative delta -> exact coordinates written without drift.
  update(campus, { ...compactBase, focusX: 205.06, focusZ: 355.06, project: (x, z) => [x + 0.06, z + 0.06] });
  for (const s of slots) {
    if (s.btn.hidden || !s.btn.classList.contains('is-marker')) continue;
    const f = campus.find(c => String(c.id) === s.id);
    const [, tx, ty] = s.btn.style.transform.match(/^translate3d\((.*)px,(.*)px,0\)$/);
    assert.ok(Math.abs(Number(tx) + 12 - (f.x + 0.06)) < 1e-9);
    assert.ok(Math.abs(Number(ty) + 12 - (f.z + 0.06)) < 1e-9);
  }

  // 4. Compact pan keeps all 140 markers exact, clears obstacles/custom insets, and immediately
  //    promotes an obstacle-blocked selected marker the moment it pans clear of the zoom rail.
  update(campus, { ...compactBase, selectedId: 'under-zoom', project: (x, z) => [x, z] });
  const zoomSlot = slots.find(s => s.id === 'under-zoom');
  assert.equal(zoomSlot.btn.classList.contains('is-marker'), true, 'blocked selected pin starts as marker');
  // Small pan (+55px right) moves under-zoom from x=35 -> x=90 (clear of 72px rail + 12px margin) and y=540 -> y=490.
  update(campus, {
    ...compactBase,
    selectedId: 'under-zoom',
    project: (x, z) => [Math.min(width, Math.max(0, x + 55)), Math.min(height, Math.max(0, z - 50))],
    focusX: 150,
    focusZ: 405,
  });
  assert.equal(zoomSlot.btn.classList.contains('is-marker'), false, 'selected pin promotes immediately once clear');
  assert.equal(zoomSlot.btn.attributes['aria-current'], 'true');

  // Custom inset change invalidates reuse and respects lifted top/bottom margins immediately.
  update(campus, {
    ...compactBase,
    topMargin: 168,
    bottomMargin: 186,
    project: (x, z) => [x, z],
  });
  for (const s of slots) {
    if (s.btn.hidden || s.btn.classList.contains('is-marker')) continue;
    assert.ok(s.y >= 172 && s.y <= height - 190, `pill ${s.id} at y=${s.y} must respect custom insets`);
  }

  // 5. Desktop viewport (1280x900) keeps full 9-label budget, exact anchors, and click/keyboard selection.
  const desktopGrid = Array.from({ length: 140 }, (_, i) => facility(
    'd-' + i,
    60 + 82 * (i % 14),
    150 + 70 * Math.floor(i / 14),
    'Desktop Hall ' + i,
  ));
  update(desktopGrid, { width: 1280, height: 900, mpp: 0.4, focusX: 640, focusZ: 450, project: (x, z) => [x, z] });
  const desktopVisible = layer.children.filter(b => !b.hidden);
  const desktopPills = desktopVisible.filter(b => !b.classList.contains('is-marker'));
  assert.equal(desktopVisible.length, 140);
  assert.equal(desktopPills.length, 9, 'desktop 1280x900 preserves full 9-label budget');
  desktopPills[0].fire('click', { detail: 0 });
  assert.deepEqual(selected.splice(0), [desktopPills[0].dataset.id]);
});

test('short landscape pills clear measured cutouts, the rail and the raised Walk pad on both sides', async () => {
  const base = { width: 844, height: 390, project: (x, z) => [x, z], focusX: 422, focusZ: 220, walkActive: true };
  const places = [
    facility('rail', 82, 260), facility('beside', 170, 200), facility('stick', 700, 250),
    facility('edge', 815, 170), facility('mid', 430, 230),
  ];
  // 47px cutout on the left: rail at x=59..103, pad mirrored by 12px safe right.
  const left = { ...base, leftInset: 59 + 52, rightInset: 12, walkClear: 192 };
  // 47px cutout on the right: rail at 12..56, pad shifted to width-155..width-59.
  const right = { ...base, leftInset: 12 + 52, rightInset: 59, walkClear: 192 };
  for (const opts of [left, right]) {
    const labels = layoutMapLabels(places, opts);
    const ids = labels.map(l => l.id);
    assert.ok(!ids.includes('rail'), 'a pill must not cover the rail');
    assert.ok(ids.includes('mid') && ids.includes('beside'));
    const walkMax = 844 - Math.max(132, opts.rightInset + 120);
    for (const { box, x, y } of labels) {
      assert.ok(box.left >= opts.leftInset && box.right <= 844 - opts.rightInset);
      if (box.bottom > 390 - 192) assert.ok(box.right <= walkMax, 'pill clears the raised pad');
      assert.ok(box.left < x && x < box.right && box.top < y && y < box.bottom);
    }
  }
  // Without measured offsets the wide layout is unchanged.
  assert.deepEqual(
    layoutMapLabels(places, base).map(l => [l.id, l.box]),
    layoutMapLabels(places, { ...base, leftInset: undefined, rightInset: 0 }).map(l => [l.id, l.box]),
  );
  const css = await readFile(new URL('./map-mode.css', import.meta.url), 'utf8');
  const wideStart = css.indexOf('@media (min-width: 768px) and (max-height: 500px)');
  const sharedStart = css.indexOf('@media (max-height: 500px) and (orientation: landscape)');
  const blurStart = css.indexOf('@media (max-width: 767px), (max-height: 500px)');
  assert.ok(wideStart > 0 && sharedStart > wideStart && blurStart > sharedStart,
    'wide pad, shared short-landscape insets and blur override must stay in order');
  const wideShort = css.slice(wideStart, sharedStart);
  const sharedLandscape = css.slice(sharedStart, blurStart);
  // The wide-only raised pad keeps its bottom inset; horizontal insets are shared.
  assert.match(wideShort, /padding-bottom: var\(--vm-pad-bottom\)/);
  assert.doesNotMatch(wideShort, /padding-left|padding-right/);
  assert.match(sharedLandscape, /padding-left: calc\(var\(--campus-stack-left, var\(--vm-safe-left\)\) \+ 52px\)/);
  assert.match(sharedLandscape, /padding-right: var\(--vm-safe-right\)/);
  assert.doesNotMatch(sharedLandscape, /padding-(?:top|bottom)/);
});

test('667x375 narrow landscape keeps the rail pin and clears asymmetric 47px insets', () => {
  const base = { width: 667, height: 375, project: (x, z) => [x, z], focusX: 333.5, focusZ: 187.5 };
  const sides = [
    {
      // 47px cutout on the left: rail at x=59..103, 52px pill clearance, 12px safe right.
      places: [facility('rail', 110, 200, 'VSU Main Library'), facility('mid', 340, 200, 'Administration')],
      opts: { ...base, leftInset: 59 + 52, rightInset: 12, selectedId: 'rail' },
      pinned: 'rail',
    },
    {
      // 47px cutout on the right: 12px safe left, 52px pill clearance before the rail.
      places: [facility('edge', 600, 200, 'Student Services Center'), facility('mid', 340, 200, 'Administration')],
      opts: { ...base, leftInset: 12 + 52, rightInset: 59, selectedId: 'edge' },
      pinned: 'edge',
    },
  ];
  for (const { places, opts, pinned } of sides) {
    const labels = layoutMapLabels(places, opts);
    assert.deepEqual(labels.map(l => l.id), ['mid'], 'a pill must not cover the rail or cutout');
    for (const { box, x, y } of labels) {
      assert.ok(box.left >= opts.leftInset && box.right <= 667 - opts.rightInset);
      assert.ok(box.left < x && x < box.right && box.top < y && y < box.bottom);
    }
    // The facility at the rail keeps its selected pin instead of drawing a covering pill.
    const { slots, update } = labelFixture();
    update(places, opts);
    const pin = slots.find(s => s.id === pinned);
    assert.ok(pin && !pin.btn.hidden, 'the facility beside the rail must keep its pin');
    assert.equal(pin.btn.classList.contains('is-marker'), true);
    assert.equal(pin.btn.classList.contains('is-selected'), true);
    assert.equal(pin.btn.attributes['aria-current'], 'true');
    assert.deepEqual(
      slots.filter(s => !s.btn.hidden && !s.btn.classList.contains('is-marker')).map(s => s.id),
      ['mid'],
      'only the clear facility renders a pill',
    );
  }
});

test('short landscape keeps stable pills across small pans and honors a larger measured inset', () => {
  const opts = {
    width: 844, height: 390, mpp: 0.6, focusX: 422, focusZ: 220, project: (x, z) => [x, z],
    leftInset: 111, rightInset: 12, walkClear: 192,
  };
  const places = [140, 260, 380, 500, 620, 740].map(x => facility(String(x), x, 220));
  const { update, slots } = instrumentedFixture(() => {});
  const visible = () => slots.filter(s => !s.btn.hidden && !s.btn.classList.contains('is-marker'));
  update(places, opts);
  const original = visible().map(s => s.id);
  assert.equal(original.length, 6, 'fill the budget to exercise reuse');
  const moved = { ...opts, focusX: 424, project: (x, z) => [x - 2, z] };
  update(places, moved);
  assert.deepEqual(visible().map(s => s.id), original);
  update(places, { ...moved, leftInset: 140 });
  assert.equal(visible().length, 5);
  assert.ok(slots.find(s => s.id === '140').btn.classList.contains('is-marker'));
});

test('category colors apply to pills and dots, update reused slots by id, sanitize unsafe inputs, and avoid per-frame churn', () => {
  assert.equal(sanitizePinColor('#EF4444'), '#ef4444');
  assert.equal(sanitizePinColor(' #059669 '), '#059669');
  assert.equal(sanitizePinColor('#0f0'), '#0f0');
  for (const bad of ['', 'red', 'var(--vm-ink)', 'url(x)', '#10b981;color:red', '#12345678', '#1234', null, 42]) {
    assert.equal(sanitizePinColor(bad), null);
  }

  const { slots, update, counts, resetCounts } = instrumentedFixture();
  const initial = [
    facility('med', 320, 260, 'VSU Hospital', '#EF4444'),
    facility('bh', 480, 260, 'Green Gate BH', '#059669'),
    facility('dot-dining', 20, 20, 'Canteen', '#f97316'),
    facility('fallback', 640, 260, 'Unnamed Category'),
    facility('unsafe', 20, 560, 'Injected', '#10b981; background: url(evil)'),
  ];

  // layoutMapLabels preserves validated hex colors and omits invalid/missing colors.
  const laid = layoutMapLabels(initial, options);
  assert.equal(laid.find(l => l.id === 'med').color, '#ef4444');
  assert.equal(laid.find(l => l.id === 'bh').color, '#059669');
  assert.equal('color' in laid.find(l => l.id === 'fallback'), false);

  update(initial, { ...options, selectedId: 'med' });
  const slotOf = id => slots.find(s => s.id === id);
  const medSlot = slotOf('med');
  const bhSlot = slotOf('bh');
  const dotSlot = slotOf('dot-dining');
  const fallbackSlot = slotOf('fallback');
  const unsafeSlot = slotOf('unsafe');

  assert.equal(medSlot.btn.classList.contains('is-marker'), false);
  assert.equal(medSlot.btn.classList.contains('is-selected'), true);
  assert.equal(medSlot.btn.style.getPropertyValue('--pin-color'), '#ef4444');
  assert.equal(bhSlot.btn.style.getPropertyValue('--pin-color'), '#059669');
  assert.equal(dotSlot.btn.classList.contains('is-marker'), true);
  assert.equal(dotSlot.btn.style.getPropertyValue('--pin-color'), '#f97316');
  assert.equal(fallbackSlot.btn.style.getPropertyValue('--pin-color'), '');
  assert.equal(unsafeSlot.btn.style.getPropertyValue('--pin-color'), '');

  // Panning with unchanged colors must not write --pin-color on any frame (zero per-frame churn).
  resetCounts();
  for (let step = 1; step <= 4; step++) {
    const d = step * 2;
    update(initial, { ...options, selectedId: 'med', project: (x, z) => [x + d, z] });
  }
  assert.equal(counts.setProperty, 0);
  assert.equal(counts.removeProperty, 0);

  // Updating colors for reused slots by id updates BOTH pills and dot markers in-place,
  // and clearing/invalidating a color removes --pin-color back to the CSS fallback.
  const updated = [
    facility('med', 320, 260, 'VSU Hospital', '#8b5cf6'),
    facility('bh', 480, 260, 'Green Gate BH'),
    facility('dot-dining', 20, 20, 'Canteen', '#eab308'),
    facility('fallback', 640, 260, 'Unnamed Category', '#3b82f6'),
    facility('unsafe', 20, 560, 'Injected', '#06b6d4'),
  ];
  resetCounts();
  update(updated, { ...options, selectedId: 'dot-dining' });
  assert.equal(slotOf('med'), medSlot, 'pill slot should be reused by id');
  assert.equal(slotOf('dot-dining'), dotSlot, 'marker slot should be reused by id');
  assert.equal(medSlot.btn.style.getPropertyValue('--pin-color'), '#8b5cf6');
  assert.equal(bhSlot.btn.style.getPropertyValue('--pin-color'), '');
  assert.equal(dotSlot.btn.style.getPropertyValue('--pin-color'), '#eab308');
  assert.equal(dotSlot.btn.classList.contains('is-selected'), true);
  assert.equal(dotSlot.btn.attributes['aria-current'], 'true');
  assert.equal(fallbackSlot.btn.style.getPropertyValue('--pin-color'), '#3b82f6');
  assert.equal(unsafeSlot.btn.style.getPropertyValue('--pin-color'), '#06b6d4');
  assert.equal(counts.setProperty, 4);
  assert.equal(counts.removeProperty, 1);

  // Recycling a freed colored slot for a new fallback facility must clear stale --pin-color.
  update([], options);
  update([facility('fresh-fallback', 400, 300, 'Plain Hall')], options);
  const fresh = slotOf('fresh-fallback');
  assert.equal(fresh.btn.style.getPropertyValue('--pin-color'), '');
});

test('selection CSS preserves high-contrast text with category ring/halo and forced-colors legibility', async () => {
  const css = await readFile(new URL('./map-labels.css', import.meta.url), 'utf8');
  const narrowStart = css.indexOf('@media (max-width: 767px)');
  const forcedStart = css.indexOf('@media (forced-colors: active)');
  const desktopCss = css.slice(0, narrowStart);
  const narrowCss = css.slice(narrowStart, forcedStart);
  const forcedCss = css.slice(forcedStart);

  // Fallback default stays --vm-emerald; category dot, stem, foot, and marker dot read --pin-color.
  assert.match(desktopCss, /--pin-color:\s*var\(--vm-emerald\);/);
  // Selected pill keeps high-contrast --vm-ink on --vm-surface with --pin-color ring + --vm-surface halo.
  assert.match(desktopCss, /\.vm-labels \.vm-label\.is-selected\s*\{[^}]*color:\s*var\(--vm-ink\);/);
  assert.match(desktopCss, /\.vm-label\.is-selected \.vm-label-text\s*\{[^}]*background:\s*var\(--vm-surface\);[^}]*border-color:\s*var\(--pin-color\);[^}]*box-shadow:[^;]*var\(--pin-color\)[^;]*var\(--vm-surface\)/);
  assert.match(desktopCss, /\.vm-label\.is-selected \.vm-label-text::before\s*\{[^}]*background:\s*var\(--pin-color\);/);
  // Selected markers use category outline while keyboard focus retains --vm-ring.
  assert.match(desktopCss, /\.vm-labels \.is-marker\.is-selected::before,\s*\.vm-labels \.is-marker:hover::before\s*\{[^}]*outline:\s*2px solid var\(--pin-color\);/);
  assert.match(desktopCss, /\.vm-labels \.is-marker:focus-visible::before\s*\{[^}]*outline:\s*2px solid var\(--vm-ring\);/);
  // Narrow viewport keeps lightweight category ring/halo without heavy blur.
  assert.match(narrowCss, /\.vm-label\.is-selected \.vm-label-text\s*\{[^}]*box-shadow:[^;]*var\(--pin-color\)[^;]*var\(--vm-surface\)/);
  // Forced colors preserve ButtonText/Highlight rules for pills, markers, and focus.
  assert.match(forcedCss, /\.vm-label\.is-selected \.vm-label-text\s*\{[^}]*border-color:\s*Highlight;[^}]*text-decoration:\s*underline;/);
  assert.match(forcedCss, /\.vm-labels \.is-marker\.is-selected::before,\s*\.vm-labels \.is-marker:focus-visible::before\s*\{[^}]*outline-color:\s*Highlight;/);
});
