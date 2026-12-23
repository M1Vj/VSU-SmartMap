import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const SWITCH = 'fallback ? [inner(i), inner((i + 1) % ring.length)] : undefined';
let switched = 0;
const hooks = registerHooks({
  resolve: (name, ctx, next) => name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx),
  // The same source with baked light off is the reference for everything else.
  load(url, ctx, next) {
    const out = next(url, ctx);
    if (!url.endsWith('buildings.js?plain')) return out;
    const parts = String(out.source).split(SWITCH);
    switched = parts.length - 1;
    return { ...out, format: 'module', source: parts.join('undefined') };
  },
});
const [T, { ground }, lit, plain, { structures }] = await Promise.all([
  import(vendor), import('./world.js'), import('./buildings.js'), import('./buildings.js?plain'), import('./sites.js'),
]);
hooks.deregister();

const FAST = 'b-191787029';
const byId = new Map(structures.map((b) => [b.id, b]));
function survey(build) {
  const rows = new Map(), records = [];
  const group = build(new T.Scene(), ground, (b, renderer, p, first) =>
    records.push({ id: b.id, renderer, p, first, last: p.length }));
  const meshes = new Map();
  group.traverse((m) => m.geometry && meshes.set(`${m.geometry.attributes.position.array.length}|${m.geometry.attributes.position.array[0]}`, m.geometry));
  for (const { id, renderer, p, first, last } of records) {
    const g = meshes.get(`${p.length}|${Math.fround(p[0])}`);
    rows.set(id, { renderer, p: g.attributes.position.array.slice(first, last), c: g.attributes.color.array.slice(first, last) });
  }
  return { rows, meshes: [...meshes.values()] };
}
const after = survey(lit.buildBuildings), before = survey(plain.buildBuildings);
const generic = [...after.rows].filter(([id, r]) => r.renderer === 'generic' && id !== FAST);
const close = (c, i, [r, g, b]) => Math.abs(c[i] - r) + Math.abs(c[i + 1] - g) + Math.abs(c[i + 2] - b) < 1e-5;
const rgb = (hex) => new T.Color(hex).toArray();
const luma = (c, i) => .2126 * c[i] + .7152 * c[i + 1] + .0722 * c[i + 2];

// Glass quads are found in the reference build, then read in the lit one.
const PANES = [rgb(0x387287), rgb(0x235268)], STRIP = rgb(0x74bbbf);
function quads(id, tints) {
  const { p, c } = before.rows.get(id), out = [];
  for (let i = 0; i + 12 <= c.length; i += 3) {
    const h = p[i + 4] - p[i + 1];
    if (!(h > .3 && p[i + 10] === p[i + 1] && p[i + 7] === p[i + 4])) continue;
    // Block.face shades glass by .61 at the sill and 1.41 at the head.
    if (tints.some((t) => [[.61, 1.41], [1, 1]].some(([lo, hi]) =>
      close(c, i, t.map((v) => v * lo)) && close(c, i + 3, t.map((v) => v * hi))))) out.push(i);
  }
  return out;
}

test('baked light adds no geometry and leaves every other renderer alone', (t) => {
  assert.equal(switched, 1, 'the reference build must switch the light off');
  assert.equal(after.meshes.length, before.meshes.length);
  let vertices = 0, triangles = 0;
  after.meshes.forEach((g, i) => {
    assert.deepEqual(g.index.array, before.meshes[i].index.array);
    vertices += g.attributes.position.count;
    triangles += g.index.count / 3;
  });
  for (const [id, row] of after.rows) {
    const old = before.rows.get(id);
    assert.equal(row.renderer, old.renderer, id);
    assert.deepEqual(row.p, old.p, `${id} moved`);
    const same = row.c.every((v, i) => v === old.c[i]);
    assert.equal(same, row.renderer !== 'generic' || id === FAST, `${id} ${row.renderer} colours`);
  }
  t.diagnostic(JSON.stringify({ generic: generic.length, vertices, triangles, added: 0 }));
});

test('the light is deterministic, in range and keeps each mapped wall and accent colour', () => {
  const again = survey(lit.buildBuildings).rows;
  for (const [id, { c }] of generic) {
    assert.deepEqual(again.get(id).c, c, id);
    const old = before.rows.get(id).c;
    assert.ok(c.every((v, i) => v === old[i] || (v >= 0 && v <= 1)), `${id} leaves the colour range`);
    const { wallColor, roofColor } = byId.get(id);
    // ATI Cafeteria already carried its own accent before this light.
    for (const tint of [wallColor, id === 'b-191786969' ? 0x607a8c : roofColor]) {
      const want = rgb(tint);
      let found = false;
      for (let i = 0; i < c.length && !found; i += 3) found = close(c, i, want);
      assert.ok(found, `${id} lost ${tint}`);
    }
  }
});

test('every fallback window becomes smoke glass under a dark head', (t) => {
  let panes = 0;
  const glints = [];
  for (const [id, { c }] of generic) {
    const glass = quads(id, PANES), strips = quads(id, [STRIP]);
    assert.equal(glass.length, strips.length, `${id} pairs each pane with its strip`);
    panes += glass.length;
    glass.forEach((i, n) => {
      const s = strips[n];
      for (const k of [i, i + 3, s, s + 3]) {
        const hi = Math.max(c[k], c[k + 1], c[k + 2]), lo = Math.min(c[k], c[k + 1], c[k + 2]);
        assert.ok((hi - lo) / hi < .45, `${id} glazing is too saturated`);
      }
      assert.ok(luma(c, i + 3) > 4 * luma(c, i), `${id} reflects toward the top`);
      assert.ok(luma(c, s + 3) < .2 * luma(c, s), `${id} darkens at the head`);
      assert.ok(luma(c, s) > luma(c, i) && luma(c, s) < luma(c, i + 3), `${id} strip continues its pane`);
      glints.push(luma(c, i + 3));
    });
  }
  assert.ok(panes > 1000);
  const spread = Math.max(...glints) / Math.min(...glints);
  assert.ok(spread > 1.1 && spread < 1.45, `orientation changes the reflection gently: ${spread}`);
  t.diagnostic(JSON.stringify({ panes, spread: +spread.toFixed(3) }));
});

test('walls darken under the eave and more in inner corners', () => {
  let inner = 0;
  for (const [id, { p, c }] of generic) {
    const wall = rgb(byId.get(id).wallColor), old = before.rows.get(id).c;
    // Each wall starts with its plinth quad, then the full-height wall quad.
    for (let i = 12; i + 12 <= c.length; i += 3) {
      if (![0, 3, 6, 9].every((k) => close(old, i + k, wall)) || p[i + 4] - p[i + 1] < 2 || p[i + 10] !== p[i + 1]) continue;
      if (p[i - 11] >= p[i + 1] || p[i - 8] !== p[i + 1]) continue;
      for (const [low, high] of [[i, i + 3], [i + 9, i + 6]]) {
        const ratio = luma(c, high) / luma(c, low), foot = luma(c, low) / luma(old, low);
        assert.ok(Math.abs(ratio - .84) < 1e-3, `${id} eave shade ${ratio}`);
        assert.ok(foot > .799 && foot <= 1 + 1e-5, `${id} corner shade ${foot}`);
        if (foot < .999) inner++;
      }
    }
  }
  assert.ok(inner > 20, `${inner} shaded inner corners`);
});
