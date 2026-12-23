import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({ resolve(name, ctx, next) {
  return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
}});
const [T, { buildWorld }, { SHADE, groundShade, shadeHeight }, { structures, contains, inField, inPond },
  { crownHeight }, { disposeWorld }] = await Promise.all([
  import(vendor), import('./world.js'), import('./ground-shade.js'), import('./sites.js'),
  import('./crowns.js'), import('./view.js'),
]);
hooks.deregister();

const names = ['Visca hillside and beach', 'Visca research plots and ponds', 'Visca roads, walks and athletic ovals'];
const scene = new T.Scene();
buildWorld(scene);
const materials = names.map(name => scene.getObjectByName(name).material);
const map = materials[0].groundShade, { data, width, height } = map.image;
const at = (x, z) => {
  const k = 2 * (Math.floor((z - SHADE.z) / SHADE.cell) * width + Math.floor((x - SHADE.x) / SHADE.cell));
  return [data[k] / 255, data[k + 1] / 255];
};
const compile = material => {
  const { uniforms, vertexShader, fragmentShader } = T.ShaderLib.lambert;
  const shader = { uniforms: { ...uniforms }, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};
const count = (text, part) => text.split(part).length - 1;

test('all three ground materials sample one shared map once', () => {
  for (const material of materials) {
    const { uniforms, vertexShader, fragmentShader } = compile(material);
    assert.equal(uniforms.groundShade.value, map);
    assert.equal(count(vertexShader, 'varying vec2 vShade;'), 1);
    assert.equal(count(vertexShader, 'vShade = (position.xz - vec2(-880., -790.)) / vec2(1800., 1580.);'), 1);
    assert.equal(count(fragmentShader, 'uniform sampler2D groundShade;'), 1);
    assert.equal(count(fragmentShader, 'texture2D(groundShade'), 1);
  }
  // Three's default key is the hook source. Equal sources would share a program.
  assert.equal(new Set(materials.map(m => m.customProgramCacheKey())).size, 3);
});

test('shade scales light before it is summed and never doubles the live sun map', () => {
  for (const material of materials) {
    const { fragmentShader: f } = compile(material);
    const sky = f.indexOf('reflectedLight.indirectDiffuse *= 1. - shade.r;');
    const sun = f.indexOf('reflectedLight.directDiffuse *= 1. - shade.g;');
    assert.ok(f.indexOf('#include <lights_fragment_end>') < sky && sky < sun);
    assert.ok(sun < f.indexOf('vec3 outgoingLight ='));
    assert.match(f, /#ifndef USE_SHADOWMAP\s+reflectedLight\.directDiffuse \*= 1\. - shade\.g;\s+#endif/);
  }
});

// Record the GLSL Three.js submits after resolving includes and defines.
function submitted(material, shadows) {
  const sources = [];
  const answers = {
    getContextAttributes: () => ({}), getExtension: () => null, getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: name => name === 7938 ? 'WebGL 2.0' : name === 35724 ? 'GLSL ES 3.00'
      : name === 3088 || name === 2978 ? [0, 0, 64, 64] : 16,
    shaderSource: (_, text) => sources.push(text),
    getProgramParameter: (_, name) => name === 35714 || name === 35715 ? true : 0,
    getShaderParameter: () => true, getProgramInfoLog: () => '', getShaderInfoLog: () => '',
    checkFramebufferStatus: () => 36053, isContextLost: () => false, getError: () => 0,
  };
  const constants = { VERSION: 7938, SHADING_LANGUAGE_VERSION: 35724, SCISSOR_BOX: 3088, VIEWPORT: 2978,
    LINK_STATUS: 35714, COMPILE_STATUS: 35713 };
  const gl = new Proxy({}, { get: (_, key) => {
    if (key in answers) return answers[key];
    if (key === 'drawingBufferWidth' || key === 'drawingBufferHeight') return 64;
    return typeof key === 'string' && /^[A-Z]/.test(key) ? constants[key] ?? 1 : () => ({});
  } });
  const canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const renderer = new T.WebGLRenderer({ canvas, context: gl });
  renderer.shadowMap.enabled = shadows;
  const view = new T.Scene(), sun = new T.DirectionalLight(0xffefd6, 2.45);
  sun.castShadow = shadows;
  const mesh = new T.Mesh(new T.PlaneGeometry(), material);
  mesh.receiveShadow = true;
  view.add(sun, new T.HemisphereLight(0xf2faff, 0xffead2, 1.78), mesh);
  renderer.compile(view, new T.PerspectiveCamera());
  return sources.find(text => text.includes('reflectedLight.indirectDiffuse *= 1. - shade.r;'));
}

test('the live shadow map define reaches desktop programs and stays off phones', () => {
  for (const material of materials) {
    const phone = submitted(material, false), desktop = submitted(material, true);
    assert.ok(phone && desktop);
    assert.doesNotMatch(phone, /^\s*#include/m);
    assert.ok(!phone.includes('#define USE_SHADOWMAP'));
    assert.ok(desktop.includes('#define USE_SHADOWMAP'));
  }
});

test('baked sun matches both renderers', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const source = read('./map-view.js');
  assert.match(source, /SUN_LEN = Math\.hypot\(48, 69, 14\)/);
  assert.match(source, /SUN_DIR_X = -48 \/ SUN_LEN/);
  assert.match(source, /SUN_DIR_Z = 14 \/ SUN_LEN/);
  assert.match(read('./view.js'), /sun\.position\.set\(p\.x-48,y\+69,p\.z\+14\)/);
});

test('wall shade falls off with distance and is longer on the side away from the sun', () => {
  let checked = 0;
  for (const b of structures) {
    const x = b.pts.map(p => p[0]), east = Math.max(...x), west = Math.min(...x);
    const alone = d => structures.every(o => o === b || Math.hypot(o.cx - b.cx, o.cz - b.cz) > d);
    if (!alone(70) || !contains(b.pts, b.cx, b.cz)) continue;
    const edge = (from, step) => { let v = from; while (contains(b.pts, v, b.cz)) v += step; return v; };
    const l = edge(b.cx, -.5), r = edge(b.cx, .5);
    if (r < east - 2 || l > west + 2) continue;
    checked++;
    assert.ok(at(r + 2, b.cz)[0] > at(r + 7, b.cz)[0], b.id);
    assert.ok(at(r + 2, b.cz)[1] > .4, b.id + ' has no cast shade');
    assert.equal(at(r + 18, b.cz)[0], 0, b.id + ' has unbounded wall shade');
    if (crownHeight(l - 5, b.cz) < 4 && crownHeight(l - 10, b.cz) < 4 && crownHeight(l - 15, b.cz) < 4)
      assert.ok(at(l - 5, b.cz)[1] < at(r + 2, b.cz)[1], b.id);
  }
  assert.ok(checked >= 5, 'isolated buildings checked: ' + checked);
});

test('every shaded texel has a nearby wall or observed crown', () => {
  const near = new Uint8Array(width * height);
  const mark = (x, z, r) => {
    const i = Math.floor((x - SHADE.x) / SHADE.cell), j = Math.floor((z - SHADE.z) / SHADE.cell);
    for (let v = Math.max(0, j - r); v <= Math.min(height - 1, j + r); v++)
      near.fill(1, v * width + Math.max(0, i - r), v * width + Math.min(width, i + r + 1));
  };
  for (const { pts } of structures) {
    const x = pts.map(p => p[0]), z = pts.map(p => p[1]);
    for (let u = Math.min(...x); u <= Math.max(...x) + 2.5; u += 2.5)
      for (let v = Math.min(...z); v <= Math.max(...z) + 2.5; v += 2.5) mark(u, v, 9);
  }
  for (let x = SHADE.x + 2.5; x < 920; x += 5) for (let z = SHADE.z + 2.5; z < 790; z += 5)
    if (crownHeight(x, z) >= 4 && !inField(x, z) && !inPond(x, z)) mark(x, z, 11);
  let shaded = 0;
  for (let k = 0; k < near.length; k++) {
    if (!data[2 * k] && !data[2 * k + 1]) continue;
    shaded++;
    if (!near[k]) assert.fail('ungrounded shade at texel ' + [k % width, Math.floor(k / width)]);
  }
  assert.ok(shaded > 50000);
});

test('shade stays bounded, soft and clear at the map border', () => {
  let sky = 0, sun = 0, step = 0;
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const k = 2 * (j * width + i);
    sky = Math.max(sky, data[k]);
    sun = Math.max(sun, data[k + 1]);
    if (!i || !j || i === width - 1 || j === height - 1) assert.equal(data[k] + data[k + 1], 0);
    else step = Math.max(step, Math.abs(data[k + 1] - data[k - 1]));
  }
  assert.ok(sky <= 128 && sun <= 235);
  assert.ok(step < 160, 'hard shadow edge ' + step);
  const direct = 2.45 * 69 / Math.hypot(48, 69, 14);
  assert.ok((direct * (1 - sun / 255) + 1.78 * (1 - sky / 255)) / (direct + 1.78) > .25);
});

test('the map stays compact, deterministic and is released with the scene', () => {
  assert.equal(data.byteLength, 910080);
  assert.equal(map.format, T.RGFormat);
  assert.ok(map.generateMipmaps);
  assert.deepEqual(groundShade().image.data, groundShade().image.data);
  assert.equal(shadeHeight({ id: 'x', height: 4 }, 8), 6);
  assert.equal(shadeHeight({ id: 'x', height: 8 }, 5), 5);
  assert.equal(shadeHeight({ id: 'x' }), 3);
  let released = 0;
  map.addEventListener('dispose', () => released++);
  disposeWorld(scene);
  assert.equal(released, 1);
});
