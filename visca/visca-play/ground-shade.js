import * as THREE from 'three';
import {structures,contains,inField,inPond} from './sites.js';
import {housing} from './survey.js';
import {crownHeight} from './crowns.js';

// Red holds sky hidden by walls. Green holds sun hidden by buildings and
// observed crowns. Both are zero in the open and along the whole border.
export const SHADE = Object.freeze({ x: -880, z: -790, cell: 2.5, cols: 720, rows: 632 });
const { x: X, z: Z, cell: CELL, cols: COLS, rows: ROWS } = SHADE;
const SUN_X = 48 / 69, SUN_Z = -14 / 69; // Shadow metres per metre of height.
const WALL_SUN = .92, CROWN_SUN = .76;
const { smoothstep } = THREE.MathUtils;
const residences = new Map(housing);

// Halfway up the roof represents both its eaves and its ridge.
export function shadeHeight(building, top) {
  const eaves = residences.has(building.id) ? building.levels * 2.95 : building.height ?? 3;
  return top > 1 ? (top + Math.min(top, eaves)) / 2 : eaves;
}

function span(lo, hi, origin, count) {
  return [Math.max(1, Math.floor((lo - origin) / CELL)), Math.min(count - 2, Math.ceil((hi - origin) / CELL))];
}

function crosses(ax, az, bx, bz, px, pz, qx, qz) {
  const side = (ux, uz, vx, vz, x, z) => (vx - ux) * (z - uz) - (vz - uz) * (x - ux);
  return side(ax, az, bx, bz, px, pz) * side(ax, az, bx, bz, qx, qz) < 0
    && side(px, pz, qx, qz, ax, az) * side(px, pz, qx, qz, bx, bz) < 0;
}

function shadeBuilding({ pts }, h, sky, sun, solid) {
  const reach = Math.min(16, 2 * h), dx = h * SUN_X, dz = h * SUN_Z;
  const x = pts.map(p => p[0]), z = pts.map(p => p[1]);
  const west = Math.min(...x), east = Math.max(...x), north = Math.min(...z), south = Math.max(...z);
  const [i0, i1] = span(west - reach, east + Math.max(reach, dx), X, COLS);
  const [j0, j1] = span(north - Math.max(reach, -dz), south + reach, Z, ROWS);
  const edges = pts.map(([ax, az], n) => {
    const [bx, bz] = pts[(n + 1) % pts.length], u = bx - ax, v = bz - az;
    return { ax, az, bx, bz, u, v, square: u * u + v * v || 1 };
  });
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const px = X + (i + .5) * CELL, pz = Z + (j + .5) * CELL, k = j * COLS + i;
    const inside = px >= west && px <= east && pz >= north && pz <= south && contains(pts, px, pz);
    const downsun = px >= west && px <= east + dx && pz >= north + dz && pz <= south;
    let near = inside ? 0 : Infinity, lit = !inside;
    if (!inside) for (const { ax, az, bx, bz, u, v, square } of edges) {
      const t = Math.max(0, Math.min(1, ((px - ax) * u + (pz - az) * v) / square));
      near = Math.min(near, (px - ax - t * u) ** 2 + (pz - az - t * v) ** 2);
      if (downsun && lit && crosses(px, pz, px - dx, pz - dz, ax, az, bx, bz)) lit = false;
    }
    if (inside) solid[k] = 1;
    if (!lit) sun[k] = WALL_SUN;
    // View factor of a long wall from level ground, retired at its reach.
    if (near >= reach * reach) continue;
    const d = Math.sqrt(near);
    sky[k] = Math.max(sky[k], .5 * (1 - d / Math.sqrt(near + h * h)) * (1 - smoothstep(d, reach * .6, reach)));
  }
}

function shadeCrowns(sun, solid) {
  for (let j = 0; j < ROWS; j += 2) for (let i = 0; i < COLS; i += 2) {
    const x = X + (i + 1) * CELL, z = Z + (j + 1) * CELL, h = crownHeight(x, z), k = j * COLS + i;
    // The raster also reads some roofs, crops and pond edges as canopy.
    if (h < 4 || solid[k] || solid[k + 1] || solid[k + COLS] || solid[k + COLS + 1]) continue;
    if (inField(x, z) || inPond(x, z)) continue;
    // The hillside tint already darkens the forest beyond the survey.
    const fade = 1 - smoothstep(Math.max(Math.abs(z) - 660, x - 785, -x - 820), 0, 130);
    for (const rise of [.45, .8]) {
      const a = i + Math.round(h * rise * SUN_X / CELL), b = j + Math.round(h * rise * SUN_Z / CELL);
      for (let v = Math.max(1, b); v < Math.min(ROWS - 1, b + 2); v++)
        for (let u = Math.max(1, a); u < Math.min(COLS - 1, a + 2); u++)
          sun[v * COLS + u] = Math.max(sun[v * COLS + u], CROWN_SUN * fade);
    }
  }
}

// Binomial penumbra. Leave the outer texel ring empty for edge clamping.
function soften(data, spare) {
  for (const [from, to, step] of [[data, spare, 1], [spare, data, COLS]])
    for (let j = 1; j < ROWS - 1; j++) for (let i = 1; i < COLS - 1; i++) {
      const k = j * COLS + i;
      to[k] = (from[k - step] + 2 * from[k] + from[k + step]) / 4;
    }
}

export function groundShade(heights = new Map()) {
  const size = COLS * ROWS, sky = new Float32Array(size), sun = new Float32Array(size);
  const crowns = new Float32Array(size), spare = new Float32Array(size), solid = new Uint8Array(size);
  for (const b of structures) shadeBuilding(b, heights.get(b.id) ?? shadeHeight(b), sky, sun, solid);
  shadeCrowns(crowns, solid);
  soften(crowns, spare);
  for (let k = 0; k < size; k++) crowns[k] = Math.max(crowns[k], sun[k]);
  soften(crowns, spare);
  const data = new Uint8Array(size * 2);
  for (let k = 0; k < size; k++) {
    data[2 * k] = Math.round(sky[k] * 255);
    data[2 * k + 1] = Math.round(crowns[k] * 255);
  }
  const map = new THREE.DataTexture(data, COLS, ROWS, THREE.RGFormat);
  map.name = 'Visca ground shade';
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// Sky shade dims only ambient light. The live shadow map owns the direct sun
// wherever it runs, so the baked sun is compiled out there.
export function applyGroundShade(shader, uniform) {
  shader.uniforms.groundShade = uniform;
  shader.vertexShader = 'varying vec2 vShade;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vShade = (position.xz - vec2(${X}., ${Z}.)) / vec2(${COLS * CELL}., ${ROWS * CELL}.);
  `);
  shader.fragmentShader = 'uniform sampler2D groundShade;\nvarying vec2 vShade;\n'
    + shader.fragmentShader.replace('#include <aomap_fragment>', `
    #include <aomap_fragment>
    vec2 shadeEdge = smoothstep(0., .03, .5 - abs(vShade - .5));
    vec2 shade = texture2D(groundShade, vShade).rg * shadeEdge.x * shadeEdge.y;
    reflectedLight.indirectDiffuse *= 1. - shade.r;
    #ifndef USE_SHADOWMAP
      reflectedLight.directDiffuse *= 1. - shade.g;
    #endif
  `);
}
