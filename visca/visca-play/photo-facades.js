import {modelKit} from './model-kit.js';

// Eight frontages modelled from reviewed SmartMap facility photos. Metres run
// left to right from the street, d points outdoors and d=0 is the surveyed wall.
// Dimensions, bay counts, relief depths and unseen returns are
// estimates. Entry edges are inferred from mapped paths, not owner-confirmed.
const shade = 0x222f2e, concrete = 0xa29e90, stained = 0x8b887a, rust = 0x7c4932;
const ivory = 0xf2ead2, white = 0xf8f6ec, green = 0x286b45, steel = 0x87918d;

// A wall sheet with rectangular voids [left, right, low, high].
function skin({ rect }, color, l, r, lo, hi, voids = []) {
  const stops = [...new Set([l, r, ...voids.flatMap(v => [v[0], v[1]])])].sort((a, b) => a - b);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i-1], b = stops[i];
    let y = lo;
    for (const v of voids.filter(v => v[0] <= a && v[1] >= b).sort((p, q) => p[2] - q[2])) {
      if (v[2] > y) rect(color, a, b, y, v[2]);
      y = v[3];
    }
    if (y < hi) rect(color, a, b, y, hi);
  }
}

function niche({ block, at, rect }, [l, r, lo, hi], depth, back, trim) {
  rect(back, l, r, lo, hi, -depth);
  block.face(trim, at(l,lo,-depth), at(l,hi,-depth), at(l,hi), at(l,lo));
  block.face(trim, at(r,lo), at(r,hi), at(r,hi,-depth), at(r,lo,-depth));
  block.face(concrete, at(l,lo), at(r,lo), at(r,lo,-depth), at(l,lo,-depth));
  block.face(trim, at(l,hi,-depth), at(r,hi,-depth), at(r,hi), at(l,hi));
}

// Convex [d, y] profile extruded across the facade, for cheeks and blades.
function profile({ block, at }, color, l, r, points) {
  const area = points.reduce((sum, [d, y], i) => {
    const [e, h] = points[(i+1) % points.length];
    return sum + d*h - e*y;
  }, 0);
  const p = area < 0 ? points : points.slice().reverse();
  block.face(color, ...p.map(([d, y]) => at(r, y, d)));
  block.face(color, ...p.slice().reverse().map(([d, y]) => at(l, y, d)));
  p.forEach(([d, y], i) => {
    const [e, h] = p[(i+1) % p.length];
    block.face(color, at(l,y,d), at(l,h,e), at(r,h,e), at(r,y,d));
  });
}

// Folded metal sheet, high at the wall and low at the outer edge.
function sheet({ block, at, rect }, tints, l, r, [y, d], [v, e], pitch = 0.5) {
  const n = 2 * Math.max(2, Math.round((r-l) / pitch)), step = (r-l) / n;
  for (let i = 0; i < n; i++) {
    const a = l + i*step, b = a+step, h = i%2 ? 0.065 : 0, k = i%2 ? 0 : 0.065;
    block.sheet(tints[(i*7 + (i>>2)) % tints.length], at(a,v+h,e), at(b,v+k,e), at(b,y+k,d), at(a,y+h,d));
  }
  const t = 0.07;
  block.sheet(tints[0], at(l,y-t,d), at(r,y-t,d), at(r,v-t,e), at(l,v-t,e));
  rect(tints[0], l, r, v-t, v+0.065, e);
  block.face(tints[0], at(l,y-t,d), at(l,v-t,e), at(l,v,e), at(l,y,d));
  block.face(tints[0], at(r,v-t,e), at(r,y-t,d), at(r,y,d), at(r,v,e));
}

function drum({ block, at }, color, x, d, y, r, h, q, cap) {
  const n = 6, p = (s, i, v) => at(x + s*Math.cos(i*Math.PI/3), v, d + s*Math.sin(i*Math.PI/3));
  for (let i = 0; i < n; i++) {
    if (q) block.face(color, p(r,i+1,y), p(r,i,y), p(q,i,h), p(q,i+1,h));
    else block.face(color, p(r,i+1,y), p(r,i,y), at(x,h,d));
  }
  if (cap !== undefined) block.face(cap, ...Array.from({ length: n }, (_, i) => p(q, n-i, h)));
}

function shrub(side, color, x, d, r, h) {
  const y = side.grade(x, d);
  drum(side, color, x, d, y-0.15, r*0.72, y+h*0.45, r);
  drum(side, color, x, d, y+h*0.45, r, y+h, 0);
}

function cycad(side, x, d) {
  const { grade, at } = side, y = grade(x, d);
  drum(side, 0x65513a, x, d, y-0.15, 0.2, y+0.62, 0.16);
  const kit = modelKit(side.block, at);
  for (let i = 0; i < 11; i++) {
    const a = i * 2*Math.PI/11, c = Math.cos(a), s = Math.sin(a), up = i%2 ? 0.45 : 0.2;
    const p = (r, h, w) => [x + c*r - s*w, y+0.6+h, d + s*r + c*w];
    kit.face(i%2 ? 0x54783d : 0x3d6535, p(0.08,0,-0.05), p(0.62,up,-0.13), p(0.62,up,0.13), p(0.08,0,0.05));
    kit.face(0x486f39, p(0.62,up,-0.13), p(1.08,up-0.22,0), p(0.62,up,0.13));
  }
}

function windowBay({ rect }, x, half, lo, hi, frame, glass, bars = 1, bar = frame) {
  rect(frame, x-half-0.1, x+half+0.1, lo-0.1, hi+0.1, 0.045);
  rect(glass, x-half, x+half, lo, hi, 0.07);
  for (let i = 1; i <= bars; i++) {
    const p = x - half + 2*half*i/(bars+1);
    rect(bar, p-0.03, p+0.03, lo, hi, 0.1);
  }
  rect(frame, x-half-0.16, x+half+0.16, lo-0.19, lo-0.08, 0.2, 0);
}

function doubleDoor({ rect }, x, half, sill, head, leaf, frame, d = 0.04) {
  rect(frame, x-half-0.14, x+half+0.14, sill-0.02, head+0.14, d);
  rect(leaf, x-half, x+half, sill, head, d+0.03);
  for (const s of [-1, 1]) {
    const l = Math.min(x+s*0.14, x+s*(half-0.14)), r = Math.max(x+s*0.14, x+s*(half-0.14));
    for (const [a, b] of [[0.18,1.05], [1.24,head-sill-0.18]])
      rect(0x382b22, l, r, sill+a, sill+b, d+0.05);
  }
  rect(frame, x-0.025, x+0.025, sill, head, d+0.07);
}

function railing({ rect }, l, r, y, color, spacing) {
  const n = Math.round((r-l) / spacing);
  for (let i = 1; i < n; i++) {
    const p = l + (r-l)*i/n;
    rect(color, p-0.032, p+0.032, y+0.08, y+1.02, -0.04);
  }
  rect(color, l, r, y+1, y+1.1, 0.03, -0.1);
  rect(color, l, r, y+0.04, y+0.11, -0.02);
}

// #21. Wide, shallow shed roof in front of a full steel grille.
function ilang(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect, at, block } = side;
  const x = 24.2, y = grade(x), l = x-5.6, r = x+5.6, sill = y+0.47;
  const gate = [l, r, sill, sill+2.6];
  skin(side, 0xd6cdb4, 0, width, bottom, floor, [gate]);
  const galleries = [0, 1].map(k => [1.1, width-1.1, floor+k*storey+0.12, floor+(k+1)*storey-0.62]);
  skin(side, wall, 0, width, floor, top, galleries);
  for (const g of galleries) {
    niche(side, g, 0.95, shade, 0xbcb59c);
    rect(ivory, 0, width, g[2]-0.28, g[2]-0.02, 0.15, 0);
    railing(side, g[0], g[1], g[2], 0x27734c, 0.42);
    const bays = 12, pitch = (g[1]-g[0]) / bays;
    for (let i = 0; i < bays; i++) {
      const p = g[0] + (i+0.5)*pitch;
      rect(i%3 ? 0x344b48 : 0x49382b, p-0.55, p+0.55, g[2]+0.02, g[2]+2.35, -0.92);
      if (i) rect(wall, g[0]+i*pitch-0.12, g[0]+i*pitch+0.12, g[2], g[3], 0.02, -0.22);
    }
  }
  niche(side, gate, 0.7, shade, stained);
  for (let i = 0; i <= 36; i++) {
    const p = l + (r-l)*i/36, w = i%6 ? 0.022 : 0.055;
    rect(steel, Math.max(l,p-w), Math.min(r,p+w), sill, gate[3], i%6 ? -0.08 : -0.05);
  }
  for (const h of [0.04, 0.9, 1.75, 2.52]) rect(steel, l, r, sill+h, sill+h+0.055, -0.06);
  for (let k = 1; k <= 3; k++) rect(k%2 ? concrete : 0xb5b1a2, l-0.2, r+0.2, y-0.5, y+0.15*k, 1.65-0.4*k, 0);
  const high = y+3.72, low = y+3.02;
  sheet(side, [0x4f8f88,0x5c9a91,0x47827c,0x719e90,0x7c8d78], l-1.1, r+1.1, [high,0], [low,3.7]);
  const kit = modelKit(block, at);
  for (let i = 0; i < 5; i++) {
    const p = l-0.8 + i*(r-l+1.6)/4;
    rect(rust, p-0.055, p+0.055, grade(p,3.4)-0.25, low-0.06, 3.45, 3.34);
    kit.beam(rust, [p,high-0.14,0.02], [p,low-0.12,3.55], 0.09);
  }
  rect(rust, l-1, r+1, low-0.2, low-0.08, 3.46, 3.33);
  for (const p of [4.5, 10, 15.2, 33.4, 39, 44.6, 50.2]) {
    if (floor-grade(p) > 2.4) windowBay(side, p, 1.1, floor-1.65, floor-0.65, ivory, 0x344b48, 3, green);
  }
}

// #22. Two cream wings hold a rusty lean-to above diamond-mesh gates.
function kanla(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect, at, block } = side;
  const l = 8.4, r = 16.8;
  const sill = Math.max(...[l,r].flatMap(x => [grade(x), grade(x,-0.4)])) + 0.05, head = sill+2.6;
  const rows = [-1, 0, 1].map(k => floor+k*storey);
  const landings = rows.map((y, k) => [l, r, y+(k ? 0.12 : 0.85), y+storey-0.7]);
  skin(side, wall, 0, width, bottom, top, [[l,r,sill,head], ...landings]);
  for (const g of landings) {
    niche(side, g, 1.05, 0x2b3634, 0xcfc4a8);
    railing(side, l, r, g[2], green, 0.35);
  }
  for (const y of rows.slice(1)) rect(ivory, l, r, y-0.2, y+0.12, 0.12, 0);
  for (const x of [l-0.6, r]) rect(0xf0e4c6, x, x+0.6, bottom, top, 0.32, 0);
  for (const x of [2.15, 5.55, 19.7, 23.05]) for (const y of rows)
    windowBay(side, x, 1.22, y+1.02, y+2.72, 0xd8caaa, 0x242d2c, 5, 0x465450);

  niche(side, [l,r,sill,head], 0.38, shade, stained);
  // Clip both sets of diagonals to the gate opening.
  const w = r-l, h = head-sill, spacing = 0.52, strip = 0.028;
  for (let k = 1; k < (w+h)/spacing; k++) {
    const c = k*spacing, a = Math.max(0,c-h), b = Math.min(w,c);
    if (b-a < 0.08) continue;
    const p = (u, v, flip) => at(flip ? r-u : l+u, sill+v, -0.12);
    const bar = [[a,c-a-strip], [b,c-b-strip], [b,c-b+strip], [a,c-a+strip]]
      .map(([u, v]) => [u, Math.min(h, Math.max(0,v))]);
    block.face(steel, ...bar.map(([u, v]) => p(u,v)));
    block.face(steel, ...bar.map(([u, v]) => p(u,v,true)).reverse());
  }
  for (let i = 0; i <= 4; i++) {
    const p = l + 0.05 + i*(w-0.1)/4;
    rect(0x4d5a55, p-0.05, p+0.05, sill, head, -0.06);
  }
  for (const y of [sill, head-0.09]) rect(0x4d5a55, l, r, y, y+0.09, -0.05);

  const high = head+0.82, low = head+0.2;
  sheet(side, [0x8b5239,0x9b6346,0x75442f,0xa47d62,0x6d5444], l, r, [high,0], [low,1.55]);
  const kit = modelKit(block, at);
  for (const x of [l+0.12, (l+r)/2, r-0.12]) kit.beam(rust, [x,head-0.02,0], [x,low-0.1,1.42], 0.09);
  rect(rust, l, r, low-0.17, low-0.07, 1.48, 1.37);
  for (let i = 0; i < 8; i++) shrub(side, i%2 ? 0xa9c840 : 0x70243d, 18.9+i*0.76, 0.92, 0.42, i%3 ? 0.9 : 1.25);
  for (let i = 0; i < 8; i++) shrub(side, i%2 ? 0x70243d : 0xa9c840, 1.3+i*0.78, 2.13, 0.27, 0.58);
}

// #24. The steep hood sits between tall raw-concrete cheeks.
function marip(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect } = side;
  const x = 5.35, y = grade(x), l = x-2.75, r = x+2.75;
  skin(side, wall, 0, width, bottom, top);
  rect(0x9e9a8b, 0, width, bottom, floor-storey+0.35, 0.025);
  for (const level of [floor, floor+storey]) {
    rect(ivory, 0, width, level-0.16, level+0.08, 0.13, 0);
    for (const p of level === floor ? [1.35, 9.02] : [1.55, 4.88, 8.21])
      windowBay(side, p, level === floor ? 0.55 : 1.18, level+0.95, level+2.65, ivory, 0x35524f, level === floor ? 1 : 3);
  }
  doubleDoor(side, x, 1.32, y+0.12, y+2.72, 0x4b3427, 0x6b4a34);
  for (const s of [-1, 1]) windowBay(side, x+s*2.05, 0.3, y+0.95, y+2.6, 0x6b4a34, shade, 0);
  const high = y+5.15, low = y+2.95;
  sheet(side, [0x2b7047,0x347b50,0x266540], l, r, [high,0], [low,2.3], 0.55);
  rect(0x1f5336, l, r, low-0.28, low-0.07, 2.28, 2.16);
  for (const p of [l-0.34, r]) {
    const foot = Math.min(grade(p), grade(p,1.35), grade(p+0.34,1.35)) - 0.25;
    profile(side, stained, p, p+0.34, [[0,foot],[1.35,foot],[2.42,low+0.02],[2.42,low+0.28],[0,high+0.42]]);
    rect(0x6f6e63, p+0.05, p+0.12, y+0.4, high-0.4, 0.02);
  }
  for (const s of [-1, 1]) {
    const p = x+s*1.85;
    rect(ivory, p-0.13, p+0.13, grade(p,2)-0.25, low-0.05, 2.14, 1.88);
  }
}

// #25. Unequal concrete triangles bracket a broad cantilevered canopy.
function molave(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect, at, block } = side;
  const x = 7.9, y = grade(x), l = 3.98, r = 11.82;
  const gate = [x-2.9, x+2.9, y+0.2, y+2.85];
  skin(side, wall, 0, width, bottom, top, [gate]);
  rect(0x8c8d82, 0, 3.7, bottom, y+0.55, 0.025);
  rect(ivory, 0, width, floor+storey-0.15, floor+storey+0.1, 0.14, 0);
  for (const p of [1.9, 5.05, 8.2, 11.05])
    windowBay(side, p, p > 11 ? 0.95 : 1.15, floor+storey+0.95, floor+storey+2.7, ivory, 0x38524f, 3, green);
  windowBay(side, 1.9, 1.05, floor+0.9, floor+2.65, ivory, 0x38524f, 3, green);
  niche(side, gate, 0.55, 0x1b2120, stained);
  for (let i = 0; i <= 20; i++) {
    const p = gate[0]+0.04 + (gate[1]-gate[0]-0.08)*i/20, w = i%5 ? 0.024 : 0.04;
    rect(0x3a4141, p-w, p+w, gate[2], gate[3], i%5 ? -0.08 : -0.05);
  }
  for (const h of [0, 1.05, 2.58]) rect(0x3a4141, gate[0], gate[1], gate[2]+h, gate[2]+h+0.07, -0.06);
  const high = y+4.45, low = y+3.25;
  sheet(side, [0x2e7550,0x388158,0x286746], l, r, [high,0], [low,2.45], 0.6);
  profile(side, concrete, l-0.3, l, [[0,y+0.25],[2.75,low+0.12],[0,y+6.3]]);
  profile(side, stained, r, r+0.3, [[0,y+1.65],[2.35,low+0.02],[0,y+5.15]]);
  const kit = modelKit(block, at);
  for (const p of [l+0.75, r-0.75]) {
    rect(ivory, p-0.13, p+0.13, grade(p)-0.2, y+2.05, 0.28, 0);
    for (const s of [-1, 1]) kit.beam(ivory, [p,y+1.95,0.16], [p+s*0.62,low+0.1,1.98], 0.17);
  }
  rect(ivory, l, r, low-0.06, low+0.08, 2.06, 1.9);
  cycad(side, 1.85, 1.35);
}

// #26. Hipped porch on branching columns, each rising from a brick plinth.
function mulb(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect, at, block } = side;
  const x = 10.4, y = grade(x), l = x-3.7, r = x+3.7, eave = y+3, peak = eave+1.55, reach = 3.15;
  skin(side, wall, 0, width, bottom, top);
  rect(0x9f7258, 0, width, bottom, floor-storey+0.25, 0.025);
  for (const level of [floor, floor+storey]) {
    rect(ivory, 0, width, level-0.15, level+0.08, 0.13, 0);
    for (let i = 0; i < 6; i++) {
      const p = 1.9 + i*3.4;
      windowBay(side, p, 0.98, level+0.98, level+2.68, ivory, 0x3f5b56, 1, green);
    }
  }
  doubleDoor(side, x, 1.15, y+0.12, y+2.62, 0x503728, ivory);
  for (const s of [-1, 1]) windowBay(side, x+s*2.35, 0.62, y+0.95, y+2.5, ivory, 0x38504c, 2);

  block.sheet(0x2d7048, at(l,eave,reach), at(r,eave,reach), at(x,peak,1.3));
  block.sheet(0x327a4e, at(r,eave,reach), at(r,eave), at(x,peak), at(x,peak,1.3));
  block.sheet(0x286542, at(l,eave), at(l,eave,reach), at(x,peak,1.3), at(x,peak));
  block.face(0xd8d1b8, at(l,eave-0.18), at(r,eave-0.18), at(r,eave-0.18,reach), at(l,eave-0.18,reach));
  rect(0x1f5437, l, r, eave-0.18, eave, reach);
  block.face(0x1f5437, at(l,eave-0.18), at(l,eave-0.18,reach), at(l,eave,reach), at(l,eave));
  block.face(0x1f5437, at(r,eave-0.18,reach), at(r,eave-0.18), at(r,eave), at(r,eave,reach));
  const kit = modelKit(block, at);
  for (const s of [-1, 1]) kit.beam(0x4a8a62, [x+s*3.68,eave+0.02,reach-0.02], [x,peak+0.02,1.3], 0.09);
  rect(0x26302d, x-2.5, x+2.5, eave-0.62, eave-0.18, 2.86, 2.7);
  rect(0xd9cda9, x-2.36, x+2.36, eave-0.24, eave-0.21, 2.875);
  rect(0xd9cda9, x-2.36, x+2.36, eave-0.59, eave-0.56, 2.875);
  for (const q of [-3.05, -1.35, 1.35, 3.05]) {
    const p = x+q, foot = Math.min(grade(p-0.3,2.9), grade(p+0.3,2.9)) - 0.2, plinth = y+0.62;
    rect(0x9c5b43, p-0.31, p+0.31, foot, plinth, 2.91, 2.29);
    rect(0xcfc4a6, p-0.36, p+0.36, plinth, plinth+0.09, 2.96, 2.24);
    rect(ivory, p-0.12, p+0.12, plinth+0.09, y+1.85, 2.72, 2.48);
    for (const [u, d] of [[-0.55,2.72], [0.55,2.72], [0,1.75]])
      kit.beam(ivory, [p,y+1.78,2.6], [p+u,eave-0.16,d], 0.13);
  }
  for (const q of [-2.2, 2.2]) {
    const p = x+q, d = 2.62, h = grade(p,d);
    drum(side, 0x74513f, p, d, h-0.15, 0.22, h+0.46, 0.32);
    drum(side, 0xb93330, p, d, h+0.46, 0.37, h+0.57, 0.37, 0x4a3b2c);
    drum(side, 0x5e8b3f, p, d, h+0.56, 0.2, h+0.92, 0.42);
    drum(side, 0x4c7a38, p, d, h+0.92, 0.42, h+1.3, 0);
  }
  for (let i = 0; i < 16; i++) {
    const p = i < 7 ? 0.85+i*0.82 : 14.65+(i-7)*0.69;
    shrub(side, [0x3f6f35,0x5b8b3c,0x2f5d34,0x7b9b45][i*5%4], p, 0.72+(i%2)*0.6, 0.44, 0.75+(i%3)*0.28);
  }
}

// #27. Three hillside wings step down under separate runs of awnings.
function sampa(side, { bottom, top, storey, wall }) {
  const { width, grade, rect } = side, stops = [0, 9.6, 20, width], door = 17.4;
  const tints = [0x2c7450,0x38825a,0x276745,0x4b8d68];
  for (let k = 0; k < 3; k++) {
    const l = stops[k], r = stops[k+1], drop = k*0.55;
    const ground = Math.max(...[l,(l+r)/2,r].flatMap(x => [grade(x), grade(x,-0.95)])) + 0.08;
    const levels = [1,2,3,4].map(n => top-drop-n*storey).filter(y => y > ground);
    const h = grade(door), entrance = [door-1.15, door+1.15, h+0.18, h+2.72];
    const bays = levels.map((y, i) => [l+(k ? 0.4 : 1.1), k === 1 && i === levels.length-1 ? door-1.6 : r-(k < 2 ? 0.4 : 1.1),
      y+0.1, y+storey-0.95]);
    const base = levels.at(-1)-0.15;
    skin(side, concrete, l, r, bottom, base, k === 1 ? [entrance.with(3, Math.min(base, entrance[3]))] : []);
    skin(side, wall, l, r, base, top, k === 1 && entrance[3] > base ? [...bays, entrance.with(2, base)] : bays);
    for (const [a, b, lo, hi] of bays) {
      niche(side, [a,b,lo,hi], 0.95, 0x27322f, 0xc9bfa5);
      rect(ivory, a-0.2, b+0.2, lo-0.25, lo, 0.14, 0);
      const n = Math.max(2, Math.round((b-a)/3.1)), pitch = (b-a)/n;
      for (let i = 0; i < n; i++) {
        const p = a+(i+0.5)*pitch;
        rect(i%2 ? 0x3e5753 : 0x4d3b2f, p-0.6, p+0.6, lo+0.02, hi-0.35, -0.92);
        if (i) rect(wall, a+i*pitch-0.11, a+i*pitch+0.11, lo, hi, 0.02, -0.2);
      }
      for (const v of [0.18, 0.46, 0.74]) rect(0x2c3835, a, b, lo+v, lo+v+0.065, -0.01);
      rect(0x2c3835, a, b, lo+0.98, lo+1.08, 0.04, -0.09);
      sheet(side, tints, a-0.3, b+0.3, [hi+0.62,0], [hi-0.05,1.55], 0.62);
    }
    if (k === 1) {
      niche(side, entrance, 0.35, 0x3b2c23, stained);
      rect(0x9d8b6e, door-0.03, door+0.03, entrance[2], entrance[3], -0.3);
      sheet(side, tints, door-1.45, door+1.45, [h+3.5,0], [h+2.98,1.5], 0.62);
    }
    if (k) rect(0xb7b19e, l-0.16, l+0.16, bottom, top-0.1, 0.42, 0);
  }
}

// #12. Open ivory galleries, interrupted by a bottle-green projecting blade.
function plantScience(side, { floor, bottom, top, storey, wall }) {
  const { width, grade, rect } = side;
  const x = 31.7, y = grade(x), l = x-3.8, r = x+3.8, dark = 0x2b3532, bottle = 0x113c2f, teal = 0x0d565a;
  const plinth = floor+0.3, entrance = [x-2.1, x+2.1, y+0.15, y+2.75];
  const glass = [l+0.35, r-0.35, y+3.75, floor+storey-0.32];
  const voids = [];
  for (let k = 0; k < 3; k++) for (const [a, b] of [[1.1,l-0.45], [r+0.45,width-1.1]])
    voids.push([a, b, floor+k*storey+(k ? 0.12 : 0.42), floor+(k+1)*storey-0.55]);
  skin(side, dark, 0, width, bottom, plinth, [entrance.with(3, Math.min(plinth, entrance[3]))]);
  skin(side, wall, 0, width, plinth, top,
    entrance[3] > plinth ? [...voids, entrance.with(2, plinth), glass] : [...voids, glass]);
  for (const [a, b, lo, hi] of voids) {
    niche(side, [a,b,lo,hi], 1.05, 0xb9b29d, 0xe2dbc4);
    rect(white, a-0.2, b+0.2, lo-0.27, lo, 0.2, 0);
    rect(ivory, a, b, lo, lo+0.82, 0.03, -0.1);
    rect(0x315b49, a, b, lo+0.98, lo+1.05, 0.02, -0.05);
    const n = Math.round((b-a)/4.4), pitch = (b-a)/n;
    for (let i = 0; i < n; i++) {
      const p = a+(i+0.5)*pitch;
      rect(0x34504f, p-1.45, p+0.55, lo+0.95, hi-0.3, -1.02);
      rect(0x5c4836, p+0.8, p+1.6, lo+0.03, hi-0.3, -1.02);
      if (i) rect(white, a+i*pitch-0.17, a+i*pitch+0.17, lo, hi, 0.12, -0.24);
    }
  }
  niche(side, entrance, 0.5, 0x29403f, white);
  for (const p of [-1.05, 0, 1.05]) rect(white, x+p-0.035, x+p+0.035, entrance[2], entrance[3], -0.45);
  niche(side, glass, 0.3, 0x34504f, white);
  rect(white, x-3.55, x+3.55, y+3.42, y+3.64, 2.35, 0);
  rect(teal, x-3.45, x+3.45, y+2.98, y+3.42, 2.24, 0);
  rect(white, x-3.55, x+3.55, y+2.88, y+2.98, 2.35, 0);

  const low = floor+storey-0.25, high = top-0.28, d = 0.98;
  rect(bottle, l, r, low, high, d, 0);
  for (const v of [low+0.38, (low+high)/2, high-0.44]) rect(white, l+0.38, r-0.38, v, v+0.06, d+0.02);
  for (const p of [l+0.38, r-0.44]) rect(white, p, p+0.06, low+0.44, high-0.44, d+0.025);

  for (let i = 0; i < 34; i++) {
    const p = 3+i*1.66;
    if (p > l-0.6 && p < r+0.6) continue;
    shrub(side, [0x3c6b38,0x55843d,0x7c9a43,0x2f5c36][i*3%4], p, 1.05+(i%2)*0.35, 0.5, 0.6+(i%3)*0.16);
  }
}

// source is the SmartMap photo number. Edges index the counterclockwise ring:
// 21 faces the end of sm-443-0, 22 the end of sm-517-0, 24 the end of sm-979-16,
// 25 the end of sm-466-70, 26 the r-896491524/r-896491526 junction,
// 27 the end of sm-572-39 and 12 the sm-763-0/sm-773-0 join.
export const photoFacades = {
  'b-191787001': { source: 21, edge: 1, draw: ilang },
  'b-191787004': { source: 22, edge: 2, draw: kanla },
  'b-191787008': { source: 24, edge: 9, draw: marip },
  'b-191787009': { source: 25, edge: 8, draw: molave },
  'b-191787010': { source: 26, edge: 5, draw: mulb },
  'b-191787021': { source: 27, edge: 7, draw: sampa, accent: 0x34433f, roof: 0x7fa79b },
  'b-1055662294': { source: 12, edge: 2, draw: plantScience, accent: 0x113c2f }
};
