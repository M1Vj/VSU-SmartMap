import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';
import { canStand } from './motion.js';
import { streetView } from './campus.js';
import { contains } from './sites.js';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({ resolve: (id, c, next) => id === 'three' ? { url: vendor, shortCircuit: true } : next(id, c) });
const [T, { ground }, { Block, buildBuildings }, { heritage }, { workshops }] = await Promise.all([
  import(vendor), import('./world.js'), import('./buildings.js'), import('./heritage.js'), import('./workshops.js')]);
hooks.deregister();

const MARKET = 'b-360102848', LAB = 'b-1169240328', survey = JSON.stringify(VSU_BUILDINGS);
const seen = new Map();
const group = buildBuildings(new T.Scene(), ground, (b, renderer, positions, first) =>
  seen.set(b.id, { renderer, pts: positions.slice(first), vertices: (positions.length - first) / 3 }));
group.updateMatrixWorld(true);

// Edge 0 is the street front of both. x runs left to right for a visitor.
function site(id) {
  const building = VSU_BUILDINGS.find(b => b.id === id), ring = building.pts.map(p => new T.Vector2(...p));
  if (T.ShapeUtils.isClockWise(ring)) ring.reverse();
  const [a, b] = ring, w = a.distanceTo(b), u = a.clone().sub(b).divideScalar(w), out = new T.Vector3(-u.y, 0, u.x);
  const at = (x, d) => [b.x + u.x * x - u.y * d, b.y + u.y * x + u.x * d];
  const local = (x, z) => [(x - b.x) * u.x + (z - b.y) * u.y, (x - b.x) * out.x + (z - b.y) * out.z];
  const floor = Math.max(ground(building.cx, building.cz), ...ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return [ground(p.x, p.y), ground((p.x + q.x) / 2, (p.y + q.y) / 2)];
  })) + .12;
  function hit(origin, direction, far) {
    const [found] = new T.Raycaster(origin, direction, 0, far).intersectObject(group, true);
    if (!found) return null;
    const c = found.object.geometry.attributes.color, i = found.face.a;
    const hex = new T.Color(c.getX(i), c.getY(i), c.getZ(i)).getHex();
    return { y: found.point.y, d: local(found.point.x, found.point.z)[1], hex, rgb: [hex >> 16, hex >> 8 & 255, hex & 255] };
  }
  const look = (x, y, from = 5) => {
    const [px, pz] = at(x, from);
    return hit(new T.Vector3(px, y, pz), out.clone().negate(), from + 6);
  };
  const cast = (x, d, y, way) => {
    const [px, pz] = at(x, d);
    return hit(new T.Vector3(px, y, pz), new T.Vector3(0, way, 0), 40);
  };
  const grade = (x, d = 0) => ground(...at(x, d));
  const pts = seen.get(id).pts, verts = [];
  for (let i = 0; i < pts.length; i += 3) verts.push([...local(pts[i], pts[i + 2]), pts[i + 1], pts[i], pts[i + 2]]);
  return { id, building, ring, w, at, look, cast, grade, floor, verts };
}
const market = site(MARKET), lab = site(LAB);
const pale = rgb => Math.min(...rgb) > 225, dark = rgb => Math.max(...rgb) < 75;

test('surveys and renderers stay put, with finite faces and a small vertex budget', t => {
  assert.equal(JSON.stringify(VSU_BUILDINGS), survey);
  assert.equal(new Set(group.children.map(m => m.material)).size, 1);
  for (const [s, renderer, limit, draw] of [[market, 'heritage', 4200, heritage], [lab, 'workshops', 5200, workshops]]) {
    const { renderer: used, vertices } = seen.get(s.id);
    t.diagnostic(`${s.building.name}: ${vertices} vertices`);
    assert.equal(used, renderer);
    assert.ok(vertices < limit, `${s.id} uses ${vertices}`);
    assert.ok(seen.get(s.id).pts.every(Number.isFinite));
    for (const [x, z] of s.building.pts) assert.ok(s.verts.some(v => Math.hypot(v[3] - x, v[4] - z) < .01), 'mapped corner');
    assert.equal(draw({ building: { id: 'b-360276916' } }), false);
  }
});

test('edge 0 faces the arrival view of both buildings', () => {
  for (const s of [market, lab]) {
    const v = streetView(s.building), dx = v.x - v.tx, dz = v.z - v.tz;
    const facing = s.ring.map((a, i) => {
      const b = s.ring[(i + 1) % s.ring.length];
      return ((b.y - a.y) * dx + (a.x - b.x) * dz) / a.distanceTo(b);
    });
    assert.equal(facing.indexOf(Math.max(...facing)), 0, s.id);
  }
});

test('both fronts are closed, outward facing and free of sliver faces', () => {
  for (const s of [market, lab]) {
    const top = s.id === MARKET ? 3.85 : 4;
    for (let x = .06; x < s.w; x += .37) for (let y = s.grade(x) + .05; y < s.floor + top; y += .23) {
      const h = s.look(x, y, .95);
      assert.ok(h && h.d > -2.35, `${s.id} gap at ${x.toFixed(2)},${(y - s.floor).toFixed(2)}`);
    }
    const block = new Block();
    const heights = s.ring.map(p => ground(p.x, p.y)), axis = s.ring[1].clone().sub(s.ring[0]).normalize();
    (s.id === MARKET ? heritage : workshops)({ block, building: s.building, ring: s.ring, floor: s.floor,
      bottom: Math.min(...heights) - 1, ground, axis, roof() {} });
    const v = i => new T.Vector3().fromArray(block.positions, 3 * block.indices[i]);
    for (let i = 0; i < block.indices.length; i += 3) {
      assert.ok(new T.Triangle(v(i), v(i + 1), v(i + 2)).getArea() > 1e-6, `${s.id} triangle ${i / 3}`);
    }
  }
});

const font = {
  V: '10001 10001 10001 01010 01010 01010 00100', I: '00100 00100 00100 00100 00100 00100 00100',
  S: '11111 10000 10000 11111 00001 00001 11111', C: '11111 10000 10000 10000 10000 10000 11111',
  A: '11111 10001 10001 11111 10001 10001 10001', M: '10001 11011 11011 10101 10001 10001 10001',
  R: '11111 10001 10001 11111 00110 00010 00001', K: '10001 10010 10100 11000 10100 10010 10001',
  E: '11111 10000 10000 11111 10000 10000 11111', T: '11111 00100 00100 00100 00100 00100 00100',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
};

test('the public front reads VISCA MARKET, unmirrored, on one continuous green fascia', () => {
  const { w, floor, look } = market, size = .56, step = .82, start = (w - step * 11 - size) / 2;
  let read = '';
  for (let k = 0; k < 12; k++) {
    let ink = '';
    for (let row = 0; row < 7; row++) for (let c = 0; c < 5; c++) {
      const x = start + k * step + .05 + c * (size - .1) / 4, y = floor + 2.94 + .63 - row * .58 / 6;
      ink += pale(look(x, y).rgb) ? 1 : 0;
    }
    const score = ch => [...font[ch].replaceAll(' ', '')].filter((v, i) => v === ink[i]).length;
    const ranked = Object.keys(font).sort((a, b) => score(b) - score(a));
    assert.ok(score(ranked[0]) > score(ranked[1]), `letter ${k} is ambiguous: ${ink}`);
    read += ranked[0];
  }
  assert.equal(read, 'VISCA MARKET');
  for (let x = .1; x < w; x += .25) {
    const { rgb: [r, g, b], d } = look(x, floor + 2.9);
    assert.ok(d > .15 && g > r && g > b && g < 80, `fascia at ${x}`);
    const roof = look(x, floor + 3.85).rgb;
    assert.ok(roof[0] > 90 && roof[0] > roof[1] * 2, `maroon edge at ${x}`);
  }
});

test('the market keeps open bays, dark windows, green doors, pale columns and a wood kiosk', () => {
  const { w, floor, look, verts, cast, grade } = market, pitch = w / 6, y = floor + 1.6;
  assert.ok(look(2.5 * pitch, y).d < -2.2, 'open bay');
  for (const j of [0, 4]) assert.ok(dark(look((j + .4) * pitch, y).rgb), 'shaded window');
  for (const j of [1, 5]) {
    const [r, g, b] = look((j + .45) * pitch, y).rgb;
    assert.ok(g > r * 1.4 && g > b * 1.3, 'bottle-green doors');
  }
  const kiosk = look(3.5 * pitch + .1, floor + .5);
  assert.ok(kiosk.d < -.7 && kiosk.rgb[0] > kiosk.rgb[2] * 1.8, 'brown kiosk inside the footprint');
  for (let j = 0; j <= 6; j++) {
    const x = Math.min(w - .2, Math.max(.2, j * pitch)), shaft = look(x, floor + 2), foot = look(x, floor + .5);
    assert.ok(pale(shaft.rgb) && shaft.d < 0, 'off-white shaft');
    assert.ok(foot.rgb[1] > foot.rgb[0] + 15, 'mint foot');
  }
  for (const [x, d, h] of verts) if (d > .05) assert.ok(d < .3 && h > floor + 2.7, `obstruction at ${x},${d}`);
  assert.ok(cast(w / 2, .1, grade(w / 2, .1) + .5, 1).y > floor + 2.7, 'headroom');
});

test('only the primary market front changes; the court stays open', () => {
  const { ring, floor, verts, building } = market;
  const forest = new T.Color(0x243d2b).getHex();
  const mix = (a, b, t) => a.clone().lerp(b, t);
  const at = (u, v) => mix(mix(ring[0], ring[1], u), mix(ring[3], ring[2], u), v);
  const p = at(.45, .55), [hit] = new T.Raycaster(new T.Vector3(p.x, floor + 20, p.y), new T.Vector3(0, -1, 0)).intersectObject(group, true);
  assert.ok(hit.point.y < floor + 1.2, 'mapped court');
  assert.ok(Math.max(...verts.map(v => v[2])) < floor + 5.3, 'roof height');
  const c = new T.Color();
  for (const mesh of group.children) {
    const { position: q, color } = mesh.geometry.attributes;
    for (let i = 0; i < q.count; i++) if (c.setRGB(color.getX(i), color.getY(i), color.getZ(i)).getHex() === forest) {
      const d = (q.getX(i) - ring[0].x) * (market.at(0, 1)[0] - market.at(0, 0)[0]) + (q.getZ(i) - ring[0].y) * (market.at(0, 1)[1] - market.at(0, 0)[1]);
      if (Math.hypot(q.getX(i) - building.cx, q.getZ(i) - building.cz) < 40) assert.ok(Math.abs(d) < .3, 'fascia only on edge 0');
    }
  }
});

test('the lab is low and icy aqua, with its white grille left of the windows', () => {
  const { w, floor, look, grade } = lab, top = floor + 4.1, y = top - 1.9;
  const [r, g, b] = look(1.5, y).rgb;
  assert.ok(Math.min(r, g, b) > 200 && g > r + 10 && b > r + 10, 'plaster');
  let bars = 0, on = false;
  const base = grade(3.5) + .1;
  for (let x = 3.45; x < 6.55; x += .01) {
    const h = look(x, base + 2.2, .9), now = h.d > -.1 && pale(h.rgb);
    if (now && !on) bars++;
    on = now;
  }
  assert.ok(bars >= 17 && bars <= 21, `grille bars ${bars}`);
  assert.ok(look(3.62, base + 2.25, .9).d < -1, 'the lobby shows between the bars');
});

test('five dark window banks step down the slope with plaster between them', t => {
  const { w, floor, look, grade } = lab, top = floor + 4.1, banks = [];
  const black = (x, y) => Math.max(...look(x, y, .9).rgb) < 110;
  for (let x = 6.8; x < w - 3.4; x += .02) {
    let on = false;
    for (let y = grade(x) + 1; y < top - .5 && !on; y += .3) on = black(x, y);
    if (on && !banks.at(-1)?.open) banks.push({ open: true, l: x });
    else if (!on && banks.at(-1)?.open) Object.assign(banks.at(-1), { open: false, r: x });
  }
  assert.equal(banks.length, 5);
  banks.forEach((bank, j) => {
    const { l, r } = bank, m = l + .4;
    let lo = top, hi = 0;
    for (let y = grade(m) + .9; y < top - .4; y += .02) if (black(m, y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    Object.assign(bank, { lo, hi });
    const ratio = (r - l) / (hi - lo), gap = lo - grade((l + r) / 2);
    t.diagnostic(`bank ${j + 1}: ratio ${ratio.toFixed(2)}, sill ${gap.toFixed(2)} m above grade`);
    assert.ok(ratio >= 1.5 && ratio <= 2, `ratio ${ratio}`);
    assert.ok(gap > 1.2 && gap < 1.8, `sill gap ${gap}`);
    assert.ok(hi < top - .8, 'clear of the eave');
    if (!j) return;
    const last = banks[j - 1];
    assert.ok(l - last.r > 1.5, 'plaster pier');
    assert.ok(lo < last.lo - .1 && hi < last.hi, 'steps down');
    const [red, g, b] = look((l + last.r) / 2, (lo + hi) / 2, .9).rgb;
    assert.ok(red > 200 && g > red + 10 && b > red + 10, 'aqua between banks');
  });
});

test('the grille alternates diamonds and circles', () => {
  const { look, grade } = lab, base = grade(3.5) + .1, cy = base + 1.343, reach = [];
  for (let i = 0; i < 6; i++) {
    const cx = 3.5 + 3 * (i + .5) / 6, angle = Math.PI / 4;
    const at = r => look(cx + r * Math.cos(angle), cy + r * Math.sin(angle), .9);
    let edge = 0;
    for (let r = .08; r < .26; r += .005) if (at(r).d > -.065) edge = r;
    reach.push(edge);
  }
  reach.forEach((r, i) => assert.ok(i % 2 ? r > .2 : r > .12 && r < .18, `ring ${i} reaches ${r}`));
});

test('the lab has a broad white fascia over a deep vented soffit on every wall', () => {
  const { ring, floor } = lab, top = floor + 4.1, ray = (o, d) => new T.Raycaster(new T.Vector3(...o), new T.Vector3(...d), 0, 8).intersectObject(group, true)[0];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], w = a.distanceTo(b), nx = (b.y - a.y) / w, nz = (a.x - b.x) / w;
    const m = a.clone().lerp(b, .5), board = ray([m.x + nx * 4, top - .1, m.y + nz * 4], [-nx, 0, -nz]);
    assert.ok(Math.abs(board.distance - 2.88) < .02, `edge ${i} fascia ${board?.distance}`);
    let vents = 0;
    for (let s = 1.2; s < w - 1.2; s += .1) {
      const p = a.clone().lerp(b, s / w), hit = ray([p.x + nx * .5, top - 1, p.y + nz * .5], [0, 1, 0]);
      assert.ok(hit && hit.point.y > top - .05 && hit.point.y < top + .01, `edge ${i} soffit`);
      const c = hit.object.geometry.attributes.color;
      if (c.getX(hit.face.a) < .3) vents++;
    }
    assert.ok(vents > 3, `edge ${i} vents ${vents}`);
    const wall = ray([m.x + nx * .9, floor + 1, m.y + nz * .9], [-nx, 0, -nz]);
    assert.ok(wall && wall.distance < 1, `edge ${i} wall`);
  });
});

test('fins step down at the far right, beside uneven low planting', () => {
  const { w, floor, look, grade } = lab, top = floor + 4.1, crowns = [];
  for (let j = 0; j < 4; j++) {
    const x = w - 3.1 + j * .95;
    let y = top - .02;
    while (y > floor && !(look(x, y, .9).d > .15)) y -= .04;
    crowns.push(y);
  }
  for (let j = 1; j < 4; j++) assert.ok(crowns[j] < crowns[j - 1] - .4, crowns.join());
  const colors = new Set(), heights = [];
  let bare = 0, n = 0;
  for (let x = 7.7; x < 34; x += .1, n++) {
    const h = lab.cast(x, .48, grade(x, .48) + 1.4, -1), tall = h.y - grade(x, .48);
    assert.ok(tall < 1, `planting below the sill at ${x}: ${tall}`);
    if (tall < .2) { bare++; continue; }
    heights.push(tall);
    colors.add(h.hex);
  }
  assert.ok(bare / n > .05 && bare / n < .3, `gaps ${bare / n}`);
  assert.ok(colors.size >= 4 && Math.max(...heights) - Math.min(...heights) > .35, 'varied');
  assert.ok(heights.reduce((a, b) => a + b) / heights.length > .55, 'tall enough to soften the wall base');
  for (const [x, d, y] of lab.verts) if (x > 7 && x < 36 && d > .9 && y < grade(x, d) + 1.5) assert.fail(`planting leaves its strip at ${x},${d}`);
});

test('the freestanding sign stacks four blue initials on two pale legs', () => {
  const { w, look, grade } = lab, x = w - .9, y0 = grade(x, 2.6);
  const board = look(x + .5, y0 + 1.5);
  assert.ok(Math.min(...board.rgb) > 215, 'off-white board');
  assert.ok(Math.abs(board.d - 2.65) < .01);
  for (const s of [-.42, .42]) assert.ok(Math.abs(look(x + s, y0 + .35).d - 2.635) < .01, 'leg');
  assert.ok(!(look(x, y0 + .35)?.d > 2), 'open between the legs');
  const blue = (s, y) => { const [r, , b] = look(x + s, y0 + y).rgb; return b > r * 2; };
  // Sample the left edge, top centre, foot and lower centre of each initial.
  const marks = [0, 1, 2, 3].map(k => {
    const y = 1.86 - k * .38;
    return [[-.43, .14], [-.34, .25], [-.34, .03], [-.34, .14]].map(([s, h]) => +blue(s, y + h)).join('');
  });
  assert.deepEqual(marks, ['1110', '0111', '1110', '1010']);
});

test('added pieces stay clear of routes and neighbours, with an open lab approach', () => {
  for (const s of [market, lab]) for (const [x, d, y, px, pz] of s.verts) {
    if (d < .3 || x < 0 || x > s.w || y > s.grade(x, d) + 2.4) continue;
    for (const b of VSU_BUILDINGS) if (b.id !== s.id) assert.ok(!contains(b.pts, px, pz), `enters ${b.id}`);
    for (const r of campusRoutes) for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = r.pts[i - 1], [u, v] = r.pts[i];
      const q = Math.max(0, Math.min(1, ((px - a) * (u - a) + (pz - b) * (v - b)) / ((u - a) ** 2 + (v - b) ** 2 || 1)));
      const clear = Math.hypot(px - a - q * (u - a), pz - b - q * (v - b)) - (r.width ?? 5.2) / 2;
      assert.ok(clear > .25, `${s.id} within ${clear} of ${r.id}`);
    }
    if (s === lab) assert.ok(x < 3.3 || x > 6.7, `entrance blocked at ${x},${d}`);
  }
  for (let d = 1; d < 4; d += .25) assert.ok(canStand(...lab.at(5, d)), `approach ${d}`);
});
