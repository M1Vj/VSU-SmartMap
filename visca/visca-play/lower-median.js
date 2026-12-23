// Planted dividers on two Lower Campus carriageway pairs. Other pairs may exist.
/*! Island positions and colors adapted from "Visayas State University Map",
 * Help.NGO, 28 November 2025, OpenAerialMap 692ee3b5d8bbcb4858341c4e,
 * CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ */
// The hedges, mounds and sign on University Avenue follow a 2019 photo:
// https://julzempire.wordpress.com/tag/gazebo/
// PHOTO LOCATION INFERRED, not surveyed. The sign end, plant and sign sizes and
// planting intervals are estimates.
import * as THREE from 'three';
import {campusRoutes} from './paths.js';
import {modelKit} from './model-kit.js';
import {sign} from './district.js';

export const LOWER_MEDIAN = Object.freeze({
  location: 'inferred', surveyed: false,
  source: 'https://julzempire.wordpress.com/tag/gazebo/', aerial: 'Help.NGO, 2025-11-28, OpenAerialMap 692ee3b5d8bbcb4858341c4e, CC BY 4.0',
  verge: .32, endSetback: 1.6, hedge: .17, viewDistance: 180,
  // Islands are metres along each midline from its University Avenue end. The
  // first one carries the sign. Trunks are existing scenery trees to plant around.
  // One off-center tree has roots across the hedge line, so that side opens there.
  sites: Object.freeze([
    {id: 'P1', carriageways: ['r-110167552', 'r-591559725'], maxHalf: 1.625, trunks: [32, 49.13, 96.03, 108.32],
      islands: [{from: 71, to: 142, planting: 'clipped'}, {from: 11, to: 58, planting: 'clipped', opening: [30.7, 33.3]}]},
    {id: 'P6', carriageways: ['r-360082462', 'r-896538828'], maxHalf: 2.5, trunks: [],
      islands: [{from: 0, to: 37, planting: 'sage'}, {from: 37, to: 87, planting: 'purple'}]},
  ]),
});
const {verge, endSetback, hedge, viewDistance} = LOWER_MEDIAN;

function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, size = dx * dx + dz * dz;
  const t = size ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / size)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}
export function routeClearance(route, x, z) {
  let best = Infinity;
  for (let i = 1; i < route.pts.length; i++) best = Math.min(best, segmentDistance(x, z, route.pts[i - 1], route.pts[i]));
  return best - (route.width || (route.kind === 'walkway' ? 2.5 : 5.4)) / 2;
}
const longest = pts => pts.slice(1).map((b, i) => [pts[i], b])
  .sort((a, b) => Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) - Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]))[0];

// Scan each midline and keep the islands clear of every crossing road and path.
// The signed University Avenue island always comes first.
export function medianStrips(routes = campusRoutes) {
  return LOWER_MEDIAN.sites.flatMap(site => siteStrips(site, routes));
}
function siteStrips({id, carriageways, maxHalf, trunks, islands}, routes) {
  const pair = carriageways.map(name => routes.find(r => r.id === name));
  if (pair.some(r => !r)) return [];
  const [[a, b], [d, c]] = pair.map(r => longest(r.pts));
  const start = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], end = [(b[0] + d[0]) / 2, (b[1] + d[1]) / 2];
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const ux = (end[0] - start[0]) / length, uz = (end[1] - start[1]) / length;
  const at = (s, t = 0) => [start[0] + ux * s - uz * t, start[1] + uz * s + ux * t];
  const others = routes.filter(r => !pair.includes(r));
  const half = s => Math.min(maxHalf, Math.min(...pair.map(r => routeClearance(r, ...at(s)))) - verge - .1);
  const open = s => half(s) > .75 && others.every(r => routeClearance(r, ...at(s)) >= endSetback);
  return islands.flatMap(({from, to, planting, opening}) => {
    let first = from, last = Math.min(to, length);
    while (first < last && !open(first)) first += .25;
    let edge = first;
    while (edge + .25 <= last && open(edge + .25)) edge += .25;
    return edge - first < 6 ? [] : [{site: id, planting, from: first, to: edge, at, half, ux, uz, trunks, opening}];
  });
}

function outline({from, to, half}) {
  const rim = s => half(s) - hedge, points = [], n = Math.ceil((to - from) / 1.5);
  const lead = from + rim(from) + hedge, tail = to - rim(to) - hedge;
  for (let i = 0; i <= n; i++) { const s = lead + (tail - lead) * i / n; points.push([s, rim(s)]); }
  for (let i = 1; i < 6; i++) { const a = Math.PI * i / 6, r = rim(tail); points.push([tail + r * Math.sin(a), r * Math.cos(a)]); }
  for (let i = n; i >= 0; i--) { const s = lead + (tail - lead) * i / n; points.push([s, -rim(s)]); }
  for (let i = 1; i < 6; i++) { const a = Math.PI * i / 6, r = rim(lead); points.push([lead - r * Math.sin(a), -r * Math.cos(a)]); }
  return points;
}

// Closed hedge line as [start, end] point pairs, less any opening on the +t side.
export function hedgeRuns(strip) {
  const path = outline(strip), [lo, hi] = strip.opening || [Infinity, -Infinity];
  return path.map((a, i) => [a, path[(i + 1) % path.length]])
    .map(([a, b]) => a[1] > 0 && b[1] > 0 && Math.max(a[0], b[0]) > lo && Math.min(a[0], b[0]) < hi ? null : [a, b]);
}
function plantHedge(strip, place, face) {
  const path = outline(strip), n = path.length, runs = hedgeRuns(strip);
  const section = [[-.15, -.05], [-hedge, .27], [-.09, .36], [.09, .36], [hedge, .27], [.15, -.05]];
  const tint = [[0x7f9a34, 0x8aa638], [0xa9bf3e, 0xb7c944], [0xc3cf4b, 0xd0d658], [0xb1c441, 0xbccc48], [0x849f35, 0x8fa93a]];
  const rings = path.map(([s, t], i) => {
    const a = path[(i + n - 1) % n], b = path[(i + 1) % n], size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ns = -(b[1] - a[1]) / size, nt = (b[0] - a[0]) / size, trim = .018 * Math.sin(i * 2.7);
    return section.map(([o, y]) => place(s + ns * o, t + nt * o, y > 0 ? y + trim : y));
  });
  for (let i = 0; i < n; i++) {
    const a = rings[i], b = rings[(i + 1) % n];
    if (!runs[i]) {
      if (runs[(i + n - 1) % n]) face(tint[0][0], ...a);
      if (runs[(i + 1) % n]) face(tint[0][0], ...b.slice().reverse());
      continue;
    }
    for (let j = 1; j < section.length; j++) face(tint[j - 1][(i * 5 + j) % 3 ? 0 : 1], a[j], b[j], b[j - 1], a[j - 1]);
  }
}

// Low squared mounds alternate olive and burgundy. Every third station is a pair.
export function moundStations(strip) {
  const {from, to, half, trunks} = strip, stations = [], first = from + 4, last = to - 2.4;
  const n = Math.max(1, Math.round((last - first) / 4.6));
  for (let i = 0; i <= n; i++) {
    const s = first + (last - first) * i / n;
    const r = Math.min(.52, half(s) - 2 * hedge - .08);
    for (const shift of i % 3 === 1 ? [-.72, .72] : [0]) {
      if (trunks.every(trunk => Math.abs(trunk - s - shift) > r + .85)) {
        stations.push({s: s + shift, r, burgundy: stations.length % 2 === 1});
      }
    }
  }
  return stations;
}
function plantMound({s, r}, place, face, seed, shades, {sides = 8, power = 6, rise = 0} = {}) {
  const ring = (k, y) => Array.from({length: sides}, (_, i) => {
    const a = i * 2 * Math.PI / sides + .13, c = Math.cos(a), d = Math.sin(a);
    const reach = r * k / (Math.abs(c) ** power + Math.abs(d) ** power) ** (1 / power) * (.97 + .03 * Math.sin(i * 2.3 + seed));
    return place(s + reach * c, reach * d, y + (y > 0 ? rise + .02 * Math.sin(i * 1.7 + seed) : 0));
  });
  const rings = [ring(.92, -.05), ring(1, .30), ring(.80, .44)], top = place(s, 0, .47 + rise);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    for (let k = 1; k < 3; k++) face(shades[k - (i + seed) % 2 * (k - 1)], rings[k - 1][j], rings[k - 1][i], rings[k][i], rings[k][j]);
    face(shades[2], rings[2][j], rings[2][i], top);
  }
}

// A continuous low bed with rounded noses fills the full planting width.
function plantBed({from, to, half}, place, face, shades) {
  const section = [[-1, -.05], [-1, .24], [-.7, .37], [0, .41], [.7, .37], [1, .24], [1, -.05]];
  const stations = [], r0 = half(from), r1 = half(to), n = Math.ceil((to - from - r0 - r1) / 1.5);
  for (const a of [.1, .3, .6]) stations.push([from + r0 * (1 - Math.cos(a * Math.PI / 2)), r0 * Math.sin(a * Math.PI / 2)]);
  for (let i = 0; i <= n; i++) { const s = from + r0 + (to - r1 - from - r0) * i / n; stations.push([s, half(s)]); }
  for (const a of [.6, .3, .1]) stations.push([to - r1 * (1 - Math.cos(a * Math.PI / 2)), r1 * Math.sin(a * Math.PI / 2)]);
  const rings = stations.map(([s, w], i) => section.map(([k, y], j) =>
    place(s, w * k * (1 - .03 * (1 + Math.sin(i * 2.1 + j))), y > 0 ? y + .025 * Math.sin(i * 2.7 + j * 1.9) : y)));
  for (let i = 1; i < rings.length; i++) for (let j = 1; j < section.length; j++) {
    face(shades[(i * 5 + j * 3) % shades.length], rings[i - 1][j], rings[i][j], rings[i][j - 1], rings[i - 1][j - 1]);
  }
  face(shades[0], ...rings[0].slice().reverse());
  face(shades[0], ...rings.at(-1));
}

const OLIVE = [0x4d5c2e, 0x68763a, 0x7d8943], BURGUNDY = [0x4a2530, 0x64303c, 0x793c45];
const PURPLE = [0x4b2434, 0x59293c, 0x663246, 0x53273a], SAGE = [0x91a07c, 0xa0af8a, 0xaebb98, 0x99a884];
const SHRUB = [0x2f4a2c, 0x3d6036, 0x4b703f];
export function shrubStations({from, to, half}) {
  const n = Math.round((to - from - 6) / 6.2);
  return Array.from({length: n + 1}, (_, i) => {
    const s = from + 3 + (to - from - 6) * i / n + .5 * Math.sin(i * 2.4);
    return {s, r: Math.min(.62, half(s) - .3) * (.88 + .12 * Math.sin(i * 1.9))};
  });
}
function plantStrip(strip, place, face) {
  if (strip.planting === 'clipped') {
    plantHedge(strip, place, face);
    moundStations(strip).forEach((mound, i) => plantMound(mound, place, face, i, mound.burgundy ? BURGUNDY : OLIVE));
    return;
  }
  plantBed(strip, place, face, strip.planting === 'purple' ? PURPLE : SAGE);
  if (strip.planting === 'sage') {
    shrubStations(strip).forEach((shrub, i) => plantMound(shrub, place, face, i, SHRUB, {sides: 10, power: 2, rise: .38}));
  }
}

export const signAnchor = strip => strip.at(strip.from + .8);
function plantSign(strip, ground, face) {
  const [x, z] = signAnchor(strip), base = ground(x, z), ox = -strip.ux, oz = -strip.uz;
  const kit = modelKit({face}, (u, y, v) => [x + oz * u + ox * v, base + y, z - ox * u + oz * v]);
  // In the 2019 frame the board is about 2.25 times wider than tall.
  // Its center sits roughly 0.7 board widths below the road vanishing point.
  const red = 0xb8322f, w = .92, h = .41, y = .98, front = .052;
  kit.box(0xe0b62f, 0, .55, 0, .05, 1.2, .05);
  const rounded = (hw, hh, r) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], q) =>
    [0, 1, 2].map(i => {
      const a = (q + i / 2) * Math.PI / 2;
      return [sx * (hw - r) + r * Math.cos(a), y + sy * (hh - r) + r * Math.sin(a)];
    }));
  const rim = rounded(w / 2, h / 2, .06), n = rim.length;
  const point = (p, v) => [x + oz * p[0] + ox * v, base + p[1], z - ox * p[0] + oz * v];
  face(0xf4f2e9, ...rim.map(p => point(p, front - .004)));
  face(0xc9c8c0, ...rim.map(p => point(p, .032)).reverse());
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face(0xdddbd2, point(rim[i], .032), point(rim[j], .032), point(rim[j], front - .004), point(rim[i], front - .004));
  }
  const outer = rounded(w / 2 - .025, h / 2 - .025, .05), inner = rounded(w / 2 - .043, h / 2 - .043, .034);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; face(red, ...[outer[i], outer[j], inner[j], inner[i]].map(p => point(p, front))); }
  // Flat strokes, one quad each. The shared sign alphabet has no K.
  const ink = {beam(color, a, b, size) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) * 2 / size, u = -dy / l, v = dx / l;
    face(color, ...[[a[0] - u, a[1] - v], [b[0] - u, b[1] - v], [b[0] + u, b[1] + v], [a[0] + u, a[1] + v]].map(p => point(p, front)));
  }};
  for (const [text, line, size] of [['PEDESTRIAN', .096, .024], ['USE THE SIDEWALK', -.008, .0145], ['KEEP RIGHT', -.097, .017]]) {
    sign(ink, text.replaceAll('K', ' '), 0, y + line, front, size, red);
    [...text].forEach((ch, i) => {
      if (ch !== 'K') return;
      const c = 3.32 * (i - (text.length - 1) / 2) * size, p = (u, v) => [c + u * size, y + line + v * size, front];
      ink.beam(red, p(-1, 2), p(-1, -2), size * .4);
      ink.beam(red, p(1, 2), p(-1, 0), size * .4);
      ink.beam(red, p(-1, 0), p(1, -2), size * .4);
    });
  }
}

export function buildLowerMedian(scene, ground, routes = campusRoutes) {
  const strips = medianStrips(routes);
  if (!strips.length) return {update() {}, dispose() {}};
  const positions = [], colors = [], tint = new THREE.Color();
  const face = (hex, ...points) => {
    tint.setHex(hex);
    for (let i = 2; i < points.length; i++) for (const p of [points[0], points[i - 1], points[i]]) {
      positions.push(...p);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (const strip of strips) {
    const place = (s, t, y) => { const [x, z] = strip.at(s, t); return [x, ground(x, z) + y, z]; };
    plantStrip(strip, place, face);
  }
  if (strips[0].planting === 'clipped') plantSign(strips[0], ground, face);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
  mesh.name = 'Lower Campus median (location inferred)';
  mesh.userData = {location: LOWER_MEDIAN.location, surveyed: false, source: LOWER_MEDIAN.source, aerial: LOWER_MEDIAN.aerial};
  mesh.receiveShadow = true;
  scene.add(mesh);
  const {center, radius} = geometry.boundingSphere;
  return {
    update(dt, time, x, z, reach = viewDistance) { mesh.visible = Math.hypot(x - center.x, z - center.z) - radius < reach; },
    dispose() { mesh.removeFromParent(); geometry.dispose(); mesh.material.dispose(); },
  };
}
