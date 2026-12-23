import {relief,extendSurface} from './relief.js';
import {campusRoutes} from './paths.js';
import * as THREE from 'three';
import {
  getCoastlineX, getElevation, VSU_ZONES,
} from '../campus-3d-command/vsu_campus_data.js';
import { buildBuildings } from './buildings.js';
import {fields,ponds} from './survey.js';
import {contains,inField,inPond} from './sites.js';
import {crops} from './site-details.js';
import {viscaRice} from './plantings.js';
import {canStand} from './motion.js';
import {porch,training,service,lobby} from './walk-sites.js';
import {crownHeight} from './crowns.js';
import {LOWER_COURTS,paintLowerCourts} from './lower-courts.js';
import {applyGroundShade,groundShade,shadeHeight} from './ground-shade.js';

// One metre in the source survey is one world unit. The DEM is rounded to
// centimetres, so interpolate the actual mesh triangles for smooth movement.
const STEP = 8, OUTER_STEP = 64, MARGIN = 16;
const EAST_START = 960, EAST_END = 1408;
const Z_FRINGE = 752, Z_FADE = 384;
const COAST_FRINGE = 864, COAST_FADE = 256;
const { clamp, smoothstep, lerp } = THREE.MathUtils;
const { sin, cos } = Math;

function axis(start, end, after = MARGIN) {
  const values = [];
  for (let i = -MARGIN; i < 0; i++) values.push(start + i * OUTER_STEP);
  for (let n = start; n <= end; n += STEP) values.push(n);
  for (let i = 1; i <= after; i++) values.push(end + i * OUTER_STEP);
  values.end = values.length - after - 1;
  return values;
}

// Keep 8 m cells across the walkable eastern bound to 1600 m while preserving
// the shared 64 m regional seam at [-1920..2432] x [-1920..1920].
const xs = axis(-896, 1600, 13), zs = axis(-896, 896);
const heights = new Float32Array(xs.length * zs.length);

function localLand(x, z) {
  const t = smoothstep(x, EAST_START, EAST_END);
  if (t >= 1) return relief(x, z);
  const h = getElevation(x, z);
  return t > 0 ? lerp(h, relief(x, z), t) : h;
}

function landHeight(x, z) {
  // Keep anchored local GLO-90 elevations intact west of EAST_START and within
  // +/-Z_FRINGE. Across the unbuilt eastern foothill, retire the duplicated
  // GLO-90 shelf into GLO-30 relief by 1408 m; beyond +/-Z_FRINGE track actual
  // regional relief increments immediately while retiring only the edge offset.
  if (x >= EAST_END) return relief(x, z);
  const zEdge = Math.abs(z) - Z_FRINGE;
  if (zEdge <= 0) return localLand(x, z);
  const t = smoothstep(zEdge, 0, Z_FADE);
  if (t >= 1) return relief(x, z);
  const zc = clamp(z, -Z_FRINGE, Z_FRINGE);
  return relief(x, z) + (1 - t) * (localLand(x, zc) - relief(x, zc));
}

function campusHeight(x, z) {
  const shore = x - getCoastlineX(z);
  // A uniform beach slope keeps the waterline on the mapped coast, including
  // cells where the source DEM reports sea level on both sides of the beach.
  if (shore <= 10) return Math.max(-5, shore * 0.11);
  const h = landHeight(x, z);
  if (shore < 48) {
    const beach = Math.max(h, 1.1 * (1 - smoothstep(shore, 25, 48)));
    return lerp(1.1, beach, smoothstep(shore, 10, 25));
  }
  return h;
}

// A DEM cell spans several buildings here. It was cutting through the
// photographed doors while leaving the opposite end several metres in air.
// Level only the entrance terraces, then blend back into the same grid.
const aprons=[
  [porch,-20,9,-18,6], [training,-14,12,-10,5],
  [service,-7,7,-6,2], [lobby,-21,21,-21,3]
].map(([site,l,r,back,front])=>({site,l,r,back,front,y:campusHeight(site.x,site.z)}));
function sampleHeight(x,z) {
  // Preserve the complete walking rectangle. Outside the mapped coastline
  // extent retire the clamped shore into regional relief before the mesh seam.
  const edge = Math.max(Math.abs(z) - COAST_FRINGE, -x - 896);
  if (edge <= 0) {
    const y = campusHeight(x, z);
    for (const {site,l,r,back,front,y:level} of aprons) {
      if (Math.abs(x - site.x) > 44 || Math.abs(z - site.z) > 44) continue;
      const [s, t] = site.local(x, z);
      const distance = Math.hypot(Math.max(l - s, 0, s - r), Math.max(back - t, 0, t - front));
      const blend = site === lobby ? 10 : 13;
      if (distance < blend) return lerp(level, y, smoothstep(distance, 0, blend));
    }
    return y;
  }
  const t = smoothstep(edge, 0, COAST_FADE);
  return t >= 1 ? relief(x, z) : lerp(campusHeight(x, z), relief(x, z), t);
}

for (let j = 0; j < zs.length; j++) {
  for (let i = 0; i < xs.length; i++) heights[j * xs.length + i] = sampleHeight(xs[i], zs[j]);
}

function cell(axis, n) {
  const end = axis.end;
  if (n < axis[MARGIN]) return Math.floor((n - axis[0]) / OUTER_STEP);
  if (n >= axis[end]) return Math.min(axis.length - 2, end + Math.floor((n - axis[end]) / OUTER_STEP));
  return MARGIN + Math.floor((n - axis[MARGIN]) / STEP);
}

export function ground(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  if(x<xs[0]||x>xs.at(-1)||z<zs[0]||z>zs.at(-1))
    return relief(clamp(x,-65536,20480),clamp(z,-24576,24576));
  const i = cell(xs, x), j = cell(zs, z), a = j * xs.length + i;
  const u = (x - xs[i]) / (xs[i + 1] - xs[i]), v = (z - zs[j]) / (zs[j + 1] - zs[j]);
  const b = heights[a + 1], c = heights[a + xs.length];
  return u + v <= 1
    ? heights[a] * (1 - u - v) + b * u + c * v
    : heights[a + xs.length + 1] * (u + v - 1) + b * (1 - v) + c * (1 - u);
}

// A small, seamless stipple of light and dark grass tufts, also visible at
// walking height. Mipmaps average it back into the larger colour patches.
function grassTexture() {
  const size = 128, data = new Uint8Array(size * size * 4).fill(255);
  let seed = 21;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2200; i++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size);
    const length = 1 + random() * 3, value = 184 + random() * 70;
    for (let k = 0; k < length; k++) {
      const off = ((y + k) % size * size + (x + (k >> 1)) % size) * 4;
      data.fill(value, off, off + 3);
    }
  }
  return tiledTexture(data, size);
}

function tiledTexture(data, size) {
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}

function addSurface(scene, name, positions, colors, indices, options = {}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', colors.isBufferAttribute ? colors : new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, ...options }));
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return geometry;
}

function buildTerrain(scene, shadeMap) {
  const positions = [], colors = [], uv = [], indices = [];
  const tint = new THREE.Color(), lime = new THREE.Color(0xadd35f);
  const jade = new THREE.Color(0x399975);
  const forest = new THREE.Color(0x347942), shade = new THREE.Color(0x0d3a2d);
  const canopyTint = new THREE.Color();
  function hillside(x,z,h){
    const canopy=.46+.19*sin(x*.009+z*.017)+.16*cos(z*.049-x*.026)+.10*sin(z*.16+x*.065);
    return canopyTint.copy(forest).lerp(shade,canopy).multiplyScalar(1-.13*smoothstep(h,300,900));
  }
  // Leaf litter and bare soil replace some grass under the observed crowns.
  const litter = new THREE.Color(0x7d6a48);
  const cover = (x, z) => ((crownHeight(x - 2.5, z - 2.5) >= 4) + (crownHeight(x + 2.5, z - 2.5) >= 4)
    + (crownHeight(x - 2.5, z + 2.5) >= 4) + (crownHeight(x + 2.5, z + 2.5) >= 4)) / 4;
  const sand = new THREE.Color(0xffdf99), wet = new THREE.Color(0xecba79);
  for (const [j, z] of zs.entries()) {
    const coast = getCoastlineX(z);
    for (const [i, x] of xs.entries()) {
      const a = j * xs.length + i, h = heights[a], d = x - coast;
      const patch = 0.44 + 0.21 * sin(x * 0.052 + cos(z * 0.078))
        + 0.2 * sin(z * 0.088 + x * 0.036) + 0.14 * sin(x * 0.19 - z * 0.23);
      tint.set(0x61b76b).lerp(lime, patch).lerp(jade, smoothstep(h, 38, 180))
        .multiplyScalar(0.97 + 0.09 * patch);
      const crowns = cover(x, z);
      if (crowns && !inField(x, z)) tint.lerp(litter, .38 * crowns);
      tint.lerp(sand, 1 - smoothstep(d + 3 * sin(z * 0.11), 13, 23))
        .lerp(wet, 1 - smoothstep(d, 0, 6));
      // The Seafront photograph shows grass to the veranda. Fade back to
      // the normal sandy shore before the waterline on both sides.
      const lawn=(1-smoothstep(Math.hypot(x+467,z-98),17,36))*smoothstep(d,-2.5,3);
      const hostel=(1-smoothstep(Math.hypot(x+252,z-445),15,32))*smoothstep(d,2,10);
      tint.lerp(canopyTint.set(0x89b954),lawn).lerp(canopyTint.set(0x87a04f),hostel);
      const blend=smoothstep(Math.max(Math.abs(z)-660,x-785,-x-850),0,640);
      if(blend>0)tint.lerp(hillside(x,z,h),blend);
      positions.push(x, h, z);
      colors.push(tint.r, tint.g, tint.b);
      uv.push(x / 9, z / 9);
      if (i && j && (d > -100 || Math.abs(z)>780)) {
        const b = a - xs.length;
        indices.push(b - 1, a - 1, b, b, a - 1, a);
      }
    }
  }
  extendSurface([xs[0],zs[0],xs.at(-1),zs.at(-1)],positions,colors,uv,indices,hillside);
  const land = addSurface(scene, 'Visca hillside and beach', positions, colors, indices,
    { map: grassTexture(),fog:false });
  land.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // Keep distant mountain silhouettes visible through the humid campus air.
  scene.getObjectByName('Visca hillside and beach').material.onBeforeCompile = shader => {
    applyGroundShade(shader, shadeMap);
    // Vary the crown texture at world scale and filter it when one pixel
    // spans many metres. Never perturb the measured skyline.
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`
      #include <common>
      float groveHash(vec2 p){
        vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float grove(vec2 p){
        vec2 f=fract(p),i=floor(p);
        f=f*f*(3.-2.*f);
        return mix(mix(groveHash(i),groveHash(i+vec2(1.,0.)),f.x),
          mix(groveHash(i+vec2(0.,1.)),groveHash(i+1.),f.x),f.y)-.5;
      }
    `).replace('#include <opaque_fragment>',`
      float dist = length(vViewPosition);
      float ridge = smoothstep(480.,1700.,dist);
      vec2 pos=vMapUv*9.;
      float footprint=length(fwidth(pos));
      if(dist>550.){
        float leaves=grove(pos*.08)*(1.-smoothstep(4.,18.,footprint));
        float cover=.40*leaves+.36*grove(pos*.026)+.26*grove(pos*.007);
        outgoingLight*=1.+cover*smoothstep(550.,1150.,dist);
      }
      vec3 mist = mix(vec3(.29,.50,.43),vec3(.08,.235,.32),ridge);
      float humid = (1.-exp(-.00155*dist))*mix(.56,.32,ridge);
      outgoingLight=mix(outgoingLight,mist,humid);
      float layers=1.-exp(-.000055*max(0.,dist-1750.));
      outgoingLight=mix(outgoingLight,vec3(.53,.72,.84),layers);
      #include <opaque_fragment>
    `);
  };
}

// Half-plane split shared by intersection trimming and terrain tessellation.
// The two halves share the cut vertices, even where different finishes meet.
function split(points, signedDistance) {
  const left = [], right = [];
  let a = points.at(-1), da = signedDistance(a);
  for (const b of points) {
    const db = signedDistance(b);
    if (da * db < 0) {
      const cross = a.clone().lerp(b, da / (da - db));
      left.push(cross);
      right.push(cross);
    }
    if (db <= 0) left.push(b);
    if (db >= 0) right.push(b);
    a = b;
    da = db;
  }
  return [left, right];
}

function drape(points, emit, axisIndex = 0, nextLine) {
  if (axisIndex === 2) {
    // Eastern paths cross from the 8 m grid into 64 x 8 m terrain cells.
    const i = cell(xs, Math.min(...points.map(p => p.x)) + 1e-7);
    const j = cell(zs, Math.min(...points.map(p => p.y)) + 1e-7);
    const dx = xs[i + 1] - xs[i], dz = zs[j + 1] - zs[j];
    for (const face of split(points, p => (p.x - xs[i]) / dx + (p.y - zs[j]) / dz - 1)) {
      if (face.length >= 3) emit(face);
    }
    return;
  }
  const coord = axisIndex ? p => p.y : p => p.x;
  const line = nextLine ?? (Math.floor(Math.min(...points.map(coord)) / STEP) + 1) * STEP;
  if (Math.max(...points.map(coord)) <= line + 1e-7) return drape(points, emit, axisIndex + 1);
  const [left, right] = split(points, p => coord(p) - line);
  if (left.length >= 3) drape(left, emit, axisIndex + 1);
  if (right.length >= 3) drape(right, emit, axisIndex, line + STEP);
}

// Convex, counterclockwise footprints in map space. Only the part inside
// every edge is hidden. Keep outside fragments convex for the terrain fan.
function separated(points, mask) {
  return mask.some(side => points.every(p => side(p) <= 1e-7));
}

function trim(points, masks, emit, start = 0) {
  for (let i = start; i < masks.length; i++) {
    const edges = masks[i];
    if (separated(points, edges)) continue;
    for (const side of edges) {
      const [outside, inside] = split(points, side);
      if (outside.length >= 3) trim(outside, masks, emit, i + 1);
      if (inside.length < 3) return;
      points = inside;
    }
    return;
  }
  emit(points);
}

// Per-way surface tags take precedence over the general service and footway styles.
const concreteRoutes = new Set(['r-191787055', 'r-1175804254', 'r-1459315579', 'r-1459315580',
  'r-191787046', 'r-580289753']);
const earthRoutes = new Set(['r-360103330','r-896538831','r-245729459']);

function roadSpans() {
  const spans = [], nodes = new Map();
  for (const road of campusRoutes) {
    const path = road.pts.map(([x, z]) => new THREE.Vector2(x, z));
    const local = road.id.startsWith('sm-'), walk = road.kind === 'walkway';
    const highway = road.kind === 'highway', earth = earthRoutes.has(road.id);
    const concrete = !earth && (walk || local || concreteRoutes.has(road.id));
    const radius = (road.width || (walk ? 2.5 : highway ? 10 : road.kind === 'avenue' ? 7.4 : 5.4)) / 2;
    const edge = walk ? .09 : concrete ? .16 : .32;
    const paving = earth ? 0xae9067 : road.id.startsWith('hall-') ? 0xaca590 : walk ? 0xc9c0aa : concrete ? 0xb2b0a4 : 0x737c7f;
    let distance = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], length = a.distanceTo(b);
      const normal = new THREE.Vector2(a.y - b.y, b.x - a.x).normalize();
      const span = { road, a, b, normal, length, distance, local, walk, highway, concrete, radius, edge, paving };
      spans.push(span);
      for (const p of [a, b]) {
        const key = p.x.toFixed(4) + ',' + p.y.toFixed(4);
        if (!nodes.has(key)) nodes.set(key, []);
        nodes.get(key).push({ span, p });
      }
      distance += length;
    }
  }

  // Continue equal-width bends through split source ways. A multi-arm
  // junction gets a short round return instead of an unbounded miter.
  for (const entries of nodes.values()) {
    for (const entry of entries) {
      const { span, p } = entry, atStart = p === span.a;
      const other = entries.find(e => e !== entry && (entries.length === 2 || e.span.road === span.road));
      let join = span.normal, cap = span.local || entries.length > 1;
      if (other && other.span.radius === span.radius) {
        const n = other.span.normal.clone();
        if (atStart === (other.p === other.span.a)) n.negate();
        const denom = 1 + join.dot(n);
        if (denom > .65) {
          const miter = join.clone().add(n).divideScalar(denom);
          const reach = Math.abs(miter.cross(join)) * (span.radius + Math.max(span.edge, other.span.edge));
          if (reach < .49 * Math.min(span.length, other.span.length)) {
            join = miter;
            cap = false;
          }
        }
      }
      if (atStart) { span.start = join; span.startCap = cap; }
      else { span.end = join; span.endCap = cap; }
    }
  }
  return spans.sort((a, b) => a.walk - b.walk || a.concrete - b.concrete || b.radius - a.radius);
}

function footprint(span, r) {
  const points = [];
  for (const [p, n, cap, sign] of [[span.a, span.start, span.startCap, 1], [span.b, span.end, span.endCap, -1]]) {
    points.push(p.clone().addScaledVector(n, sign * r));
    if (cap) for (let j = 1; j < 5; j++) {
      const theta = j * Math.PI / 5;
      points.push(new THREE.Vector2(n.x * cos(theta) - n.y * sin(theta),
        n.y * cos(theta) + n.x * sin(theta)).multiplyScalar(sign * r).add(p));
    }
    points.push(p.clone().addScaledVector(n, -sign * r));
  }
  return points;
}

function edges(points) {
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length], dx = b.x - a.x, dz = b.y - a.y;
    return p => dx * (p.y - a.y) - dz * (p.x - a.x);
  });
}

function surfaceRoutes(paint) {
  const spans = roadSpans(), bins = new Map();
  // Index actual outlines, including the short fragments where SmartMap
  // routes stop just shy of a mapped road. All clipping runs once at load.
  for (const [order, s] of spans.entries()) {
    s.order = order;
    s.deck = footprint(s, s.radius);
    s.rim = footprint(s, s.radius + s.edge);
    s.face = edges(s.deck);
    s.border = edges(s.rim);
    s.near = new Set();
    const x = s.rim.map(p => p.x), z = s.rim.map(p => p.y);
    for (let i = Math.floor(Math.min(...x) / 24); i <= Math.floor(Math.max(...x) / 24); i++) {
      for (let j = Math.floor(Math.min(...z) / 24); j <= Math.floor(Math.max(...z) / 24); j++) {
        const k = i + 1000 * j;
        if (!bins.has(k)) bins.set(k, []);
        const bin = bins.get(k);
        for (const other of bin) {
          if (separated(s.rim, other.border) || separated(other.rim, s.border)) continue;
          s.near.add(other);
          other.near.add(s);
        }
        bin.push(s);
      }
    }
  }

  for (const s of spans) {
    const { a, b, start, end, length, radius, concrete, walk, deck, rim, distance } = s;
    const near = [...s.near];
    const covers = near.filter(o => o.order < s.order).map(o => o.face);
    const verges = near.map(o => o.order < s.order ? o.border : o.face);
    const openings = near.map(o => o.border);
    trim(deck, covers, poly => paint(poly, s.paving, .014));
    for (let i = 0; i < deck.length; i++) {
      const j = (i + 1) % deck.length;
      if ((i === 0 && !s.startCap) || (i === deck.length - 2 && !s.endCap)) continue;
      trim([deck[i], rim[i], rim[j], deck[j]], verges,
        poly => paint(poly, concrete ? 0x949584 : 0xa59e89, .014));
    }

    if (earthRoutes.has(s.road.id)) continue;
    const point = (d, offset) => a.clone().lerp(b, d / length)
      .addScaledVector(start, (1 - d / length) * offset).addScaledVector(end, d / length * offset);
    const band = (lo, hi, from, to) => [point(from, lo), point(to, lo), point(to, hi), point(from, hi)];
    const stripe = (lo, hi, color, from = 0, to = length) => {
      trim(band(lo, hi, from, to), openings, poly => paint(poly, color, .018));
    };
    if (concrete) {
      const pitch = walk ? 2.15 : 4.4;
      for (let d = pitch - distance % pitch; d < length - .04; d += pitch) {
        const seam = band(-radius, radius, d, d + .028);
        if (openings.every(mask => separated(seam, mask))) {
          paint(seam, walk ? 0xa29c8d : 0x8d9088, .018);
        }
      }
      // Drain slots sit between contraction joints. Omit the whole grate
      // at driveways instead of leaving a partial grate in the turning path.
      if (!walk && length > 13) {
        for (let d = pitch * 1.5 - distance % pitch; d < length - 1; d += pitch * 5) {
          const grate = band(radius - .47, radius - .1, d, d + .6);
          if (openings.some(mask => !separated(grate, mask))) continue;
          paint(grate, 0x737c77, .018);
          for (let k = 0; k < 5; k++) {
            const slot = d + .055 + k * .11;
            paint(band(radius - .43, radius - .14, slot, slot + .045), 0x4b5656, .021);
          }
        }
      }
    } else {
      if (radius >= 2.5) for (const side of [-1, 1]) {
        const edge = side * (radius - .24);
        stripe(edge - .055, edge + .055, 0xdad6c4);
      }
      if (s.highway) {
        stripe(-.18, -.06, 0xe5b766);
        stripe(.06, .18, 0xe5b766);
      } else if (radius >= 3) {
        for (let d = -(distance % 6); d < length; d += 6) {
          if (d + 2.7 > 0) stripe(-.07, .07, 0xe7c376, Math.max(0, d), Math.min(d + 2.7, length));
        }
      }
    }
  }
}

// The survey crossing ways run from one road centreline to the other.
// Extend to the curb, then clip paint separately to each carriageway.
function paintCrossings(paint){
  const decks=roadSpans().filter(s=>s.highway).map(s=>edges(footprint(s,s.radius-.08)));
  for(const {id,pts} of campusRoutes){
    if(id!=='r-1411367421'&&id!=='r-1411367422')continue;
    const start=new THREE.Vector2(...pts[0]);
    const along=new THREE.Vector2(...pts[1]).sub(start);
    const distance=along.length();
    along.normalize();
    const across=new THREE.Vector2(-along.y,along.x);
    const at=(u,v)=>start.clone().addScaledVector(along,u).addScaledVector(across,v);
    for(let i=-6;i*.81<distance+5;i++){
      const d=.81*i;
      const stripe=[at(d,-1.34),at(d+.44,-1.34),at(d+.44,1.34),at(d,1.34)];
      for(const sides of decks){
        if(separated(stripe,sides))continue;
        let poly=stripe;
        for(const side of sides){
          poly=split(poly,side)[1];
          if(poly.length<3)break;
        }
        if(poly.length>=3)paint(poly,0xfff9df,.026);
      }
    }
  }
}

const grainSize = 128;
function aggregateTexture() {
  const data = new Uint8Array(grainSize * grainSize * 4).fill(255);
  let seed = 73;
  for (let i = 4; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data.fill(228 + (seed >>> 27) * .85, i, i + 3);
  }
  return tiledTexture(data, grainSize);
}

function buildPlots(scene,shadeMap){
  // Separate mesh so the paths above the fields keep junction priority.
  const positions=[],colors=[],indices=[],uv=[],tint=new THREE.Color();
  const spans=roadSpans();
  const plots=fields.filter(([id])=>id>=1459233508&&id<=1459233512);
  for(const [id,pts,rice] of [...fields,...ponds]){
    const pond=rice===undefined,sub=plots.some(([n])=>n===id);
    const path=pts.map(p=>new THREE.Vector2(...p));
    const edge=path.map((p,i)=>p.clone().sub(path.at(i-1))).sort((a,b)=>b.lengthSq()-a.lengthSq())[0].normalize();
    const lift=pond?.011:sub?.008:.004;
    const fallow=!pond&&!rice&&id%3===0;
    const color=pond?0x4b9994:rice?0x99a965:fallow?0xb7a47b:[0xa7b06c,0x96a964,0xb2ac72,0x8baa6d][id%4];
    function vertex(x,y,z){
      positions.push(x,y,z);
      colors.push(tint.r,tint.g,tint.b);
      uv.push(pond?0:edge.x*z-edge.y*x,pond||rice||fallow?0:edge.x*x+edge.y*z+3000);
    }
    tint.set(color);
    for(const t of THREE.ShapeUtils.triangulateShape(path,[])){
      drape(t.map(i=>path[i]),poly=>{
        const base=positions.length/3;
        for(const p of poly)vertex(p.x,ground(p.x,p.y)+lift,p.y);
        for(let i=2;i<poly.length;i++){
          const a=poly[i-1].clone().sub(poly[0]),b=poly[i].clone().sub(poly[0]);
          if(Math.abs(a.cross(b))>1e-6)indices.push(base,base+i,base+i-1);
        }
      });
    }
    if(pond||fallow)continue;
    const box=new THREE.Box2().setFromPoints(path).expandByScalar(10);
    const nearby=spans.filter(({a,b})=>box.intersectsBox(new THREE.Box2().setFromPoints([a,b])));
    const inside=(x,z)=>contains(pts,x,z)&&!inPond(x,z)&&canStand(x,z)&&
      !(id===742370438&&plots.some(([,p])=>contains(p,x,z)))&&
      !nearby.some(({a,b,length,radius})=>{
        const dx=b.x-a.x,dz=b.y-a.y;
        const f=clamp(((x-a.x)*dx+(z-a.y)*dz)/(length*length),0,1);
        return (x-a.x-f*dx)**2+(z-a.y-f*dz)**2<(radius+.85)**2;
      });
    const face=(color,...corners)=>{
      tint.set(color);
      for(const p of corners){indices.push(positions.length/3);vertex(...p)}
    };
    if(rice)viscaRice({face},pts,ground,(x,z)=>!inside(x,z));
    else crops(pts,inside,ground,face);
  }
  const name='Visca research plots and ponds';
  const geometry=addSurface(scene,name,positions,colors,indices,{side:THREE.DoubleSide});
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  scene.getObjectByName(name).material.onBeforeCompile=shader=>{
    applyGroundShade(shader,shadeMap);
    shader.vertexShader='varying vec2 vFurrow;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvFurrow=uv;');
    shader.fragmentShader='varying vec2 vFurrow;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float row = 1.0 - smoothstep(.035,.19,abs(fract(vFurrow.x*.88)-.5));
      float across = vFurrow.x*.88;
      float plant = .5+.5*sin(13.0*vFurrow.y+floor(across)*5.13);
      float bed = 1.0-smoothstep(.15,.47,abs(fract(across)-.5));
      float near = 1.0-smoothstep(.05,.52,fwidth(vFurrow.x));
      vec3 leaf = vec3(.57,.86,.38) + vec3(.17,.12,.05)*plant;
      if(vFurrow.y>0.) diffuseColor.rgb *= mix(vec3(1.),mix(vec3(1.-.15*row),leaf,bed),near);
    `);
  };
}

function buildRoads(scene, shadeMap) {
  const positions = [], colors = [], indices = [], tint = new THREE.Color();
  let surfacing = true;
  function paint(points, color, lift) {
    tint.set(color);
    drape(points, polygon => {
      const start = positions.length / 3;
      for (const { x, y: z } of polygon) {
        positions.push(Math.fround(x), Math.fround(ground(x, z) + lift), Math.fround(z));
        // World-space wash crosses span boundaries without restarting at each slab.
        const light = surfacing ? 1.05 + .035 * sin(.29*x + .17*z + cos(.41*z))
          + .026 * cos(.63*z - .32*x) + .018 * sin(1.23*x + .65*z) : 1;
        // Saturate sunlit white paint before conversion to normalized bytes.
        colors.push(Math.min(255,Math.round(tint.r * light * 255)),
          Math.min(255,Math.round(tint.g * light * 255)),
          Math.min(255,Math.round(tint.b * light * 255)));
      }
      for (let i = 2; i < polygon.length; i++) {
        // Classify the actual Float32 vertices uploaded to the GPU.
        const a = start * 3, b = a + (i - 1) * 3, c = b + 3;
        const area = (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2])
          - (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]);
        if (Math.abs(area) < 1e-7) continue;
        if (area < 0) indices.push(start, start + i - 1, start + i);
        else indices.push(start, start + i, start + i - 1);
      }
    });
  }

  surfaceRoutes(paint);
  paintCrossings(paint);
  // Join the roadward short edge of each shed to the sidewalk. Align
  // these short paved strips to the edge normals, outside both lanes.
  for(const [x,z,nx,nz,d] of [[34.70,25.87,-.868,.496,1.89],[-26.69,-19.01,.842,-.539,1.81]]){
    const pt=(u,v)=>new THREE.Vector2(x+u*nz+v*nx,z-u*nx+v*nz);
    paint([pt(-.9,-.11),pt(.9,-.11),pt(.9,d),pt(-.9,d)],0xe2d6bc,.049);
  }
  // The Seafront stair opens onto the lawn. Keep the pale path on land.
  const path=(u,v)=>new THREE.Vector2(-465.35+.535*u-.845*v,94.75+.845*u+.535*v);
  paint([path(-4.2,3.51),path(-2.8,3.51),path(8.7,5),path(8.7,6.12),path(-4.2,4.6)],0xe8dec2,.023);
  surfacing = false;
  const roadEnd = positions.length;

  // Continue the narrow gallery under the overhang and around the notice board.
  // Drape each slab to grade, including the return around the north corner.
  for(const [x,z,u,v,n,width] of [[145.4,-316.3,158.3,-294.3,14,1.29],[155.3,-322.1,145.4,-316.3,7,1.94],[131.4,-309.5,144.7,-286.9,13,.1]]){
    const dx=u-x,dz=v-z,len=Math.hypot(dx,dz);
    const corner=(t,d)=>new THREE.Vector2(x+t*dx+dz*d/len,z+t*dz-dx*d/len);
    for(let j=0;j<n;j++){
      const a=j/n, b=(j+1)/n;
      paint([corner(a,-.62),corner(b,-.62),corner(b,width),corner(a,width)],j%2?0xaca58e:0xb4ac97,.067);
      paint([corner(a,-.62),corner(a+.024/len,-.62),corner(a+.024/len,width),corner(a,width)],0x797d70,.071);
      paint([corner(a,-.72),corner(b,-.72),corner(b,-.62),corner(a,-.62)],0x77796b,.073);
    }
  }

  // Drape the irregular courts and pool as triangles so concave corners remain open.
  for (const zone of VSU_ZONES) {
    const ring=zone.pts.map(([x,z])=>new THREE.Vector2(x,z));
    if(zone.kind==='creek'){
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1], b=ring[i];
        const n=new THREE.Vector2(a.y-b.y,b.x-a.x).normalize();
        for(const [width,color,dy] of [[2.55,0x8fbe77,.004],[1.96,0x419fa0,.007]]){
          paint([a.clone().addScaledVector(n,width),b.clone().addScaledVector(n,width),
            b.clone().addScaledVector(n,-width),a.clone().addScaledVector(n,-width)],color,dy);
        }
      }
    }
    // The lower outlines enclose lawn as well as courts. Their slabs follow below.
    if(!['pool','court'].includes(zone.kind)||LOWER_COURTS.zones.includes(zone.id))continue;
    const pool=zone.kind==='pool',color=pool?0x45cce1:0x75b677;
    for(const face of THREE.ShapeUtils.triangulateShape(ring,[]))paint(face.map(i=>ring[i]),color,pool?.011:.005);
    if(pool)for(const [i,a] of ring.entries()){
      const b=ring[(i+1)%ring.length],centre=new THREE.Vector2(zone.cx,zone.cz);
      paint([a,b,b.clone().lerp(centre,.035),a.clone().lerp(centre,.035)],0xfff3cf,.016);
    }
  }
  paintLowerCourts(paint);
  for (const zone of VSU_ZONES.filter(z => z.kind.endsWith('oval'))) {
    const centre = new THREE.Vector2(zone.cx, zone.cz);
    const ring = zone.pts.map(([x, z]) => new THREE.Vector2(x, z));
    const inner = ring.map(p => p.clone().lerp(centre, 7 / centre.distanceTo(p)));
    for (const [i, a] of ring.entries()) {
      const j = (i + 1) % ring.length;
      paint([a, ring[j], inner[j], inner[i]], zone.kind==='oval'?0xb6a393:0xe7845e, 0.032);
      paint([inner[i], inner[j], centre], 0x65b978, 0.032);
      for (const f of [0.06, 0.36, 0.66, 0.96]) {
        paint([a.clone().lerp(inner[i], f), ring[j].clone().lerp(inner[j], f),
          ring[j].clone().lerp(inner[j], f + 0.022), a.clone().lerp(inner[i], f + 0.022)], 0xfff1d4, 0.036);
      }
    }
  }
  const packed = new THREE.Uint8BufferAttribute(colors, 3, true);
  const surface = addSurface(scene, 'Visca roads, walks and athletic ovals', positions, packed, indices,
    { map: aggregateTexture(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  // The reserved white texel keeps the gallery, courts and water untinted.
  const uv = new Float32Array(positions.length / 3 * 2).fill(.5 / grainSize);
  for (let i = 0, j = 0; i < roadEnd; i += 3) {
    uv[j++] = positions[i] / 3.7;
    uv[j++] = positions[i + 2] / 3.7;
  }
  surface.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  scene.getObjectByName('Visca roads, walks and athletic ovals').material.onBeforeCompile = shader =>
    applyGroundShade(shader, shadeMap);
}

function buildSea(scene) {
  const geometry = new THREE.BufferGeometry();
  const positions = [], depth = [], indices = [];
  for (const [i, z] of zs.entries()) {
    const coast = getCoastlineX(z);
    positions.push(xs[0], 0.035, z, coast + 16, 0.035, z);
    depth.push(coast - xs[0], -16);
    const k = 2 * i;
    if (i) indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
  }
  // Distant water under the entire region. Keep the detailed surf strip above.
  const start=positions.length/3;
  for(let j=0;j<=48;j++)for(let i=0;i<=84;i++){
    const x=(i-64)*1024,z=(j-24)*1024;
    positions.push(x,-.4-(x*x+z*z)/12742000,z);
    depth.push(5000);
    const n=start+j*85+i;
    if(i&&j)indices.push(n-86,n-1,n-85,n-85,n-1,n);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('offshore', new THREE.Float32BufferAttribute(depth, 1));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), clock: { value: 0 } },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute float offshore;
      varying vec3 water;
      void main() {
        water = vec3(position.xz, offshore);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float clock;
      varying vec3 water;
      void main() {
        vec2 p = water.xy;
        float wave = sin(p.y * 0.48 + clock) + 0.5 * sin(p.y * 1.23 - clock * 0.8);
        float d = water.z + wave * 0.48 + 0.5 * sin(clock * 1.2);
        vec3 sea = mix(vec3(.30,.91,.77), vec3(.012,.59,.63), smoothstep(-2.,34.,d));
        sea = mix(sea, vec3(.015,.29,.55), smoothstep(25.,240.,d + wave * 6.));
        float surf = 1. - smoothstep(.22,.63,abs(d - 1.6));
        surf += .65 * (1. - smoothstep(.08,.32,abs(d - 5.1 + wave * .45)));
        float light = sin(p.x * 3.3 + wave + clock) * sin(p.y * 1.7 - clock * .72);
        float ripple = sin(p.x * 1.4 + 0.7 * wave - clock * .6);
        float glitter = smoothstep(.86,.99,light) * smoothstep(.1,.9,ripple);
        float detail=1.-smoothstep(.15,1.8,length(fwidth(p)));
        sea += detail*(.026 * ripple + .02 * wave);
        glitter*=detail;
        sea=mix(sea,vec3(.29,.58,.72),smoothstep(65.,590.,d));
        gl_FragColor = vec4(mix(sea, vec3(1.), max(surf, glitter)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Distant water keeps a visible horizon under the regional relief.
      }`,
  });
  const sea = new THREE.Mesh(geometry, material);
  sea.name = 'Camotes Sea';
  scene.add(sea);
  return material.uniforms.clock;
}

export function buildWorld(scene) {
  const shadeMap = { value: null }, heights = new Map();
  buildTerrain(scene, shadeMap);
  buildPlots(scene, shadeMap);
  buildRoads(scene, shadeMap);
  const clock = buildSea(scene);
  buildBuildings(scene, ground, (building, renderer, positions, first) => {
    let top = -Infinity;
    for (let i = first + 1; i < positions.length; i += 3) top = Math.max(top, positions[i]);
    heights.set(building.id, shadeHeight(building, top - ground(building.cx, building.cz)));
  });
  shadeMap.value = groundShade(heights);
  // Scene disposal releases textures found directly on a material.
  scene.getObjectByName('Visca hillside and beach').material.groundShade = shadeMap.value;
  return {
    update(dt, time, x, z) {
      clock.value = time;
    },
  };
}
