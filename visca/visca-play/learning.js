import {frontage} from './model-kit.js';
import {libraryGarden} from './plantings.js';
import {aricFront,libraryEntry,libraryPanel} from './frontages.js';
import * as THREE from 'three';

const ivory = 0xfff9e9, sand = 0xe7c59c, stone = 0xa99c8a, silver = 0xabc4ca;
const jade = 0x009971, pine = 0x006454, gold = 0xe9ce7a, taupe = 0x9e8d7c;
const steel = 0x384e5b, glass = 0x56808b, sky = 0x93b4bc;

// Reverse a CCW edge so x runs left to right as seen from outside.
// The outward depth, elevation and distance along the wall are all in metres.
function elevation(block, a, b, floor) {
  const width = a.distanceTo(b);
  const dx = (a.x - b.x) / width, dz = (a.y - b.y) / width;
  const at = (x, y, d) => [b.x + dx * x - dz * d, floor + y, b.y + dz * x + dx * d];
  function shape(color, points, front, back) {
    const face = points.map(([x, y]) => at(x, y, front));
    block.face(color, ...face);
    if (back === undefined) return;
    const rear = points.map(([x, y]) => at(x, y, back));
    for (let i = 0; i < face.length; i++) {
      block.face(color, rear.at(i - 1), rear[i], face[i], face.at(i - 1));
    }
    block.face(color, ...rear.reverse());
  }
  function rect(color, l, r, low, high, front, back) {
    shape(color, [[l, low], [r, low], [r, high], [l, high]], front, back);
  }
  function windows(l, r, low, high, frame, depth = 0.08, spacing = 1.25, reflective = false) {
    const n = Math.max(1, Math.round((r - l) / spacing));
    const transom = high - (high - low) * 0.26;
    rect(frame, l - 0.09, r + 0.09, low - 0.09, high + 0.09, depth - 0.02);
    if(reflective){
      const panes = [0xb5bebb,0x9fa9a5,0xc7cbc1,0x889697];
      for(let i=0;i<n;i++){
        const x=l+(r-l)*i/n;
        rect(panes[(i*7+Math.round(low))%4],x,x+(r-l)/n,low,high,depth);
        rect(0x453f37,x-.041,x+.041,low,high,depth+.02);
      }
      return;
    }
    rect(glass, l, r, low, high, depth);
    rect(sky, l, r, transom, high, depth + 0.015);
    rect(frame, l, r, transom - 0.04, transom + 0.04, depth + 0.03);
    for (let i = 0; i <= n; i++) {
      const x = l + (r - l) * i / n;
      rect(frame, x - 0.044, x + 0.044, low, high, depth + 0.05);
    }
  }
  return { width, shape, rect, windows };
}

const atHeight = (p, y) => [p.x, y, p.y];
function slab(block, outline, height, color, underside = false) {
  for (const tri of THREE.ShapeUtils.triangulateShape(outline, [])) {
    if (!underside) tri.reverse();
    block.face(color, ...tri.map(i => atHeight(outline[i], height(outline[i]))));
  }
}

function band(block, a, b, low, high, color) {
  block.face(color, atHeight(a, low(a)), atHeight(a, high(a)),
    atHeight(b, high(b)), atHeight(b, low(b)));
}

// The library has two shed roofs. Cut through the surveyed walls at the
// clerestory, keeping the actual corners and setbacks on both sides.
function libraryRoof(block, walls, axis, floor, height, portal) {
  const split = new THREE.Vector2(291.45,81.8).dot(axis) + 1.6;
  const along = p => p.dot(axis) - split;
  const normals = walls.map((p, i) => {
    const q = walls[(i + 1) % walls.length];
    return new THREE.Vector2(q.y - p.y, p.x - q.x).normalize();
  });
  const eaves = walls.map((p, i) => {
    const a = normals.at(i - 1), b = normals[i];
    return p.clone().addScaledVector(a.clone().add(b), 1.05 / (1 + a.dot(b)));
  });
  function half(poly, side, overhang) {
    const result = [];
    for (const [i, b] of poly.entries()) {
      const a = poly.at(i - 1);
      const u = side * along(a) + overhang, v = side * along(b) + overhang;
      if (u * v < 0) result.push(a.clone().lerp(b, u / (u - v)));
      if (v >= 0) result.push(b);
    }
    return result;
  }
  const lower = p => floor + height + 0.006 * along(p);
  const upper = p => floor + height + 2.4 - 0.26 * along(p);
  for (const side of [-1, 1]) {
    const top = side < 0 ? lower : upper;
    const wing = half(walls, side, 0);
    for (const [i, b] of wing.entries()) {
      const a = wing.at(i - 1);
      const seam = Math.abs(along(a)) < 1e-6 && Math.abs(along(b)) < 1e-6;
      if (!seam || side > 0) band(block, a, b, seam ? lower : () => floor, top, sand);
    }
    const outline = half(eaves, side, side > 0 ? 1.25 : 0);
    const lip = p => top(p) + 0.34, cap = p => top(p) + 0.52;
    slab(block, outline, top, ivory, true);
    slab(block, outline, cap, silver);
    for (const [i, b] of outline.entries()) {
      const a = outline.at(i - 1);
      band(block, a, b, top, lip, ivory);
      band(block, a, b, lip, cap, 0xd3e3e3);
    }
  }
}

// Diagonal blades stand clear of the glazing. Stop each blade at the frame.
function screen({ rect, shape, windows }, l, r, low, high) {
  windows(l, r, low, high, ivory, 0.09, 1.55);
  for (const [y, direction] of [[low, -1], [high - 0.68, 1]]) {
    for (let x = l - 0.68; x + 0.14 < r; x += 0.41) {
      const a = Math.max(l, x), b = Math.min(r - 0.12, x + 0.68);
      if (b - a < 0.035) continue;
      const y0 = y + (direction > 0 ? a - x : 0.68 - b + x);
      const y1 = y0 + b - a;
      const start = direction > 0 ? a : b, end = direction > 0 ? b : a;
      shape(ivory, [[start, y0], [start + 0.12, y0], [end + 0.12, y1], [end, y1]], 0.43, 0.17);
    }
  }
  for (const y of [low, high]) rect(ivory, l - 0.14, r + 0.14, y - 0.08, y + 0.08, 0.49, 0);
}

function libraryWall(edge, i) {
  const { width: w, windows, rect } = edge;
  if (i === 8) {
    windows(0.8, w - 0.35, 0.52, 4.05, ivory);
    screen(edge, 0.8, w - 0.35, 5.1, 8.15);
    rect(ivory, 0, w, 8.55, 8.83, 0.87, 0);
    rect(ivory, 0, w, 10.55, 10.7, 0.26, 0);
  } else if (i === 4) {
    windows(0.42, w - 0.78, 0.6, 3.82, ivory);
    for (const y of [5.15, 8.83]) screen(edge, 0.5, 4.75, y, y + 2.6);
    rect(ivory, 0, w, 8.25, 8.52, 0.7, 0);
  } else {
    const bays = Math.max(1, Math.round(w / 7));
    for (let j = 0; j < bays; j++) {
      const l = j * w / bays + 0.68, r = (j + 1) * w / bays - 0.68;
      windows(l, r, 0.75, 3.6, ivory);
      windows(l, r, 5.05, 7.85, ivory);
      rect(ivory, l - 0.15, r + 0.15, 7.92, 8.09, 0.63, 0);
      if (w > 12) windows(l, r, 9.1, 10.7, ivory);
    }
  }
}

function aricWall({ width: w, windows, rect }, i, h) {
  // The long, street-facing window ribbons span the whole building.
  if(i===2||i===6)return;
  if(i===0){
    for(const y of [1,4.12,7.45])windows(1,w-1,y,y+1.82,steel,.12,1.62,true);
    rect(gold,0,w,h-1.2,h,.18,0);
    return;
  }
  const x=i===1?w-2.7:2.7;
  for(const y of [1.1,4.58,7.78]){
    windows(x-1.25,x+1.25,y,y+1.45,steel);
    rect(steel,x-1.5,x+1.5,y+1.52,y+1.68,.86,0);
  }
}

function porch(block, ring, entry, floor, bottom, ground, library) {
  const corners = ring.slice(entry - 1, entry + 3);
  const front = elevation(block, corners[1], corners[2], floor);
  const w = front.width;
  if(!library){
    const axis=corners[1].clone().sub(corners[2]).normalize();
    const p=(x,z,lift)=>{
      const X=corners[2].x+axis.x*x-axis.y*z,Z=corners[2].y+axis.y*x+axis.x*z;
      return [X,ground(X,Z)+lift,Z];
    };
    for(let i=-6;i<10;i++)for(let j=0;j<2;j++){
      const x=i*2.8,z=j*2.7;
      block.face([0xbeb3a2,0xbab1a0,0xc3b9a9][(i+j+6)%3],
        p(x,z,.061),p(x,z+2.7,.061),p(x+2.8,z+2.7,.061),p(x+2.8,z,.061));
    }
  }
  const soffit = library ? 4.22 : 3.36;
  const top = soffit + (library ? .54 : .72);
  // Interpolate both surveyed returns so the stairs stay inside the plot.
  const [right, outerRight, outerLeft, left] = corners;
  const rise = floor - Math.min(ground(outerLeft.x, outerLeft.y), ground(outerRight.x, outerRight.y));
  const steps = Math.max(1, Math.ceil(rise / 0.17));
  const run = Math.min(0.32, (right.distanceTo(outerRight) - 1.6) / steps);
  let a = outerRight, b = outerLeft;
  for (let i = 1; i <= steps; i++) {
    const c = outerRight.clone().lerp(right, i * run / outerRight.distanceTo(right));
    const d = outerLeft.clone().lerp(left, i * run / outerLeft.distanceTo(left));
    const y = floor - rise * (1 - i / steps);
    band(block, a, b, () => i === 1 ? bottom : y - rise / steps, () => y, stone);
    band(block, c, a, () => bottom, () => y, stone);
    band(block, b, d, () => bottom, () => y, stone);
    slab(block, [c, a, b, d], () => y, 0xeadfc9);
    a = c;
    b = d;
  }
  band(block, right, a, () => bottom, () => floor, stone);
  band(block, b, left, () => bottom, () => floor, stone);
  slab(block, [right, a, b, left], () => floor, 0xdbcdb5);
  slab(block, corners, () => floor + soffit, library ? 0xb6dbce : ivory, true);
  slab(block, corners, () => floor + top, silver);
  for (const [i, b] of corners.entries()) {
    if (!i) continue;
    const a = corners[i - 1];
    band(block, a, b, () => floor + soffit, () => floor + top, library ? ivory : 0xf3eee7);
  }
  front.rect(library ? jade : ivory, 0, w, top - 0.13, top, 0.08, 0);
  if (library) {
    // The framed seal is on the projecting canopy, ahead of the door plane.
    libraryPanel(frontage(block,corners[1],corners[2],floor,11,-.28));
    libraryGarden(frontage(block,corners[1],corners[2],floor-.17,11.1,0));
    libraryEntry(frontage(block,corners[0],corners[3],floor,11,.62));
    for (const x of [0.42, 2.62, w - 3.56, w - 1.42]) {
      front.shape(sand, [[x, -rise], [x + 0.52, -rise], [x + 1.1, soffit], [x + .58, soffit]], -0.18, -.82);
    }
  } else {
    for (const x of [0.18, w - 1.04]) {
      front.rect(ivory, x, x + 0.86, -rise, soffit, -0.12, -0.98);
      front.rect(taupe, x, x + 0.86, 0, soffit, -6.3, -7.12);
    }
  }

}

export function learning({ block, building, ring, axis, floor, bottom, ground }) {
  const library = building.id === 'b-1052839759';
  if (!library && building.id !== 'b-1058619381') return false;
  if(library)floor=Math.max(ground(294.4,86.5),ground(288.5,77.1))+.14;

  // Edge numbers follow the two CCW VSU_BUILDINGS surveys. Only the porch
  // is lower than the main envelope. No bounding box replaces the footprint.
  const entry = library ? 6 : 4, h = building.height;
  const walls = ring.filter((_, i) => i !== entry && i !== entry + 1);
  porch(block, ring, entry, floor, bottom, ground, library);
  for (const [i, a] of ring.entries()) {
    if (i >= entry - 1 && i <= entry + 1) continue;
    const b = ring[(i + 1) % ring.length];
    band(block, a, b, () => bottom, () => floor, stone);
    const edge = elevation(block, a, b, floor);
    if (library) libraryWall(edge, i);
    else aricWall(edge, i, h);
  }
  if (library) {
    libraryRoof(block, walls, axis, floor, h, ring[entry + 2]);
  } else {
    aricFront(frontage(block,ring[2],ring[7],floor,62,.18));
    slab(block, walls, () => floor + h, 0xd2d4c8);
    for (const [i, b] of walls.entries()) {
      const a = walls.at(i - 1);
      band(block, a, b, () => floor, () => floor + h, ivory);
      const edge = elevation(block, a, b, floor);
      if(i!==2)edge.rect(ivory, 0, edge.width, h, h + 0.2, 0, -0.28);
    }
    const rear = elevation(block, ring[0], ring[1], floor);
    const x = rear.width / 2 - 9.5;
    rear.rect(ivory, x - 3.4, x + 3.4, h, h + 2.35, -3.8, -9.2);
    rear.rect(silver, x - 3.8, x + 3.8, h + 2.35, h + 2.62, -3.4, -9.6);
    rear.rect(steel, x - 1.55, x + 1.55, h + 0.94, h + 1.85, -3.77);
  }
  return true;
}
