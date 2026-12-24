import {
  soil, recess, hedge, spikes, clippedBall, slimPalm, offsetRing, hipSurface,
} from './exterior-details.js';
import { coconutLab } from './market-lab.js';

// Edges refer to the campus rings after buildings.js normalizes their winding.
// Entrances and the divisions between sheds are estimates within those outlines.
const cream = 0xffefd1, white = 0xf8f5e9, cement = 0xaaa89d, shade = 0x253839;
const steel = 0x526168, silver = 0xb6c2c6, rust = 0x995443, orange = 0xb95326;
const roofTrim = 0xfff5d9; // Soffit tint used by buildings.js.
const sky = 0x87bbd1, blue = 0x286188, red = 0xad3e32;

const sites = new Map([
  ['b-191786992', { front: 13, draw: shop, height: 5.3 }],
  ['b-191787012', { front: 6, draw: abaca, wall: 0xa9aaa3, height: 7.4, paint: 0xa39e95, rise: 0.32,
    eave: 0.95, soffit: 0x716a61, weather: rustRoof }],
  ['b-1169240328', { front: 0, draw: coconutLab, wall: 0xd6ebe8, height: 4.1, paint: silver, rise: 0.4,
    eave: 0.55, soffit: 0xf6f8f5 }],
  ['b-191787014', { front: 6, draw: laboratory, portico: true, wall: 0xd9b88d, height: 7.7, paint: silver }],
  ['b-1058619376', { front: 3, draw: blueHall, wall: 0xb3d3df, height: 2.85, paint: 0x797672, rise: .36 }],
  ['b-1058619377', { front: 3, draw: extension, wall: 0xc5e2d1, height: 3.25, paint: 0x859da6, rise:.42, weather: redRidge }],
  ['b-191786997', { front: 1, draw: farm, wall: 0xc4bba9, height: 7.6, paint: cement }],
]);

// Run left to right as seen from outside. Negative depth is inside the collider.
function elevation({ block, ring, ground }, i) {
  const a = ring[i], b = ring[(i + 1) % ring.length], w = a.distanceTo(b);
  const u = a.clone().sub(b).normalize();
  const at = (x, y, d = 0) => [b.x + u.x*x - u.y*d, y, b.y + u.y*x + u.x*d];
  function grade(x) {
    const [px, , pz] = at(x, 0);
    return ground(px, pz) + 0.1;
  }
  function rect(color, l, r, lo, hi, d = 0, back) {
    const p = at(l, lo, d), q = at(r, lo, d), s = at(r, hi, d), t = at(l, hi, d);
    block.face(color, p, q, s, t);
    if (back === undefined) return;
    const v = at(l, lo, back), z = at(r, lo, back), h = at(r, hi, back), k = at(l, hi, back);
    block.face(color, v, p, t, k);
    block.face(color, q, z, h, s);
    block.face(color, t, s, h, k);
    block.face(color, v, z, q, p);
    if (back !== 0) block.face(color, z, v, k, h);
  }
  return { block, w, at, grade, rect };
}

function louvers(rect, l, r, y, ac) {
  const top = y + 1.7, m = (l + r) / 2;
  rect(shade, l, r, y, top, 0.025);
  for (let i = 1; i < 7; i++) {
    const h = y + i * 0.24;
    rect(steel, l, r, h, h + 0.055, 0.045);
  }
  for (const x of [l, m, r]) rect(white, x - 0.055, x + 0.055, y, top, 0.15, 0);
  rect(white, l - 0.1, r + 0.1, y - 0.1, y, 0.2, 0);
  rect(white, l - 0.1, r + 0.1, top, top + 0.14, 0.3, 0);
  if (ac) {
    rect(0xe7e3d7, r - 1.14, r - 0.13, y, y + 0.63, 0.38, 0);
    rect(steel, r - 1.05, r - 0.39, y + 0.08, y + 0.55, 0.4);
    for (let i = 1; i <= 4; i++) {
      const h = y + 0.08 + i * 0.09;
      rect(silver, r - 1.05, r - 0.39, h, h + 0.025, 0.415);
    }
  }
}

function entrance({ rect, at, block, grade }, m, portico) {
  const y = grade(m), h = y + 2.94;
  rect(shade, m - 2, m + 2, y, h, -1.25);
  rect(cement, m - 2, m + 2, y - 0.16, y, 0.08, -1.25);
  for (const sign of [-1, 1]) {
    const x = m + sign * 0.72, post = m + sign * 1.87;
    rect(white, x - 0.69, x + 0.69, y, h - 0.16, -1.21);
    rect(0x315d62, x - 0.57, x + 0.57, y + 0.29, h - 0.34, -1.18);
    rect(white, m + sign * 0.17 - 0.03, m + sign * 0.17 + 0.03, y + 1, y + 1.5, -1.14);
    rect(portico ? cream : white, post - 0.18, post + 0.18, y, h, 0.21, -1.25);
  }
  rect(portico ? cream : white, m - 2.48, m + 2.48, h, h + 0.25, 1.62, -1.25);
  if (!portico) return;
  const eave = h + 0.25, peak = eave + 1.14;
  block.face(cream, at(m-2.48,eave,1.6), at(m+2.48,eave,1.6), at(m,peak,1.6));
  for (const sign of [-1, 1]) {
    const end = m + sign * 2.7, yEnd = eave - 0.1;
    const slope = [at(m,peak,1.78), at(end,yEnd,1.78), at(end,yEnd,0), at(m,peak,0)];
    block.face(silver, ...(sign > 0 ? slope : slope.reverse()));
    const lip = [at(m,peak-0.14,1.78), at(end,yEnd-0.14,1.78), at(end,yEnd,1.78), at(m,peak,1.78)];
    block.face(white, ...(sign > 0 ? lip : lip.reverse()));
  }
}

function laboratory(side, { site, front, bottom, top }) {
  const { w, rect, grade } = side, m = w / 2;
  const base = grade(m), mid = top - 3.67;
  const spans = front ? [[0, m - 2], [m + 2, w]] : [[0, w]];
  if (front) {
    rect(cement, m - 2, m + 2, bottom, base);
    rect(site.wall, m - 2, m + 2, base + 2.94, top);
    entrance(side, m, site.portico);
  }
  for (const [l, r] of spans) {
    rect(cement, l, r, bottom, base);
    rect(site.wall, l, r, base, top);
    rect(cement, l, r, base, base + 0.43, 0.04);
    const n = Math.max(1, Math.floor((r - l) / 3.6)), pitch = (r - l) / n;
    for (let j = 0; j < n; j++) {
      const x = l + j * pitch;
      for (const y of [base, mid]) {
        louvers(rect, x + 0.35, x + pitch - 0.35, y + 0.98, j % 3 === 0);
      }
    }
  }
  rect(white, 0, w, mid - 0.12, mid + 0.08, 0.13, 0);
  rect(site.paint, 0, w, top - 0.3, top, 0.45, 0);
}

// The room sign identifies the door. It does not establish ownership of this block.
// West gallery and north return reconstructed from the two sides of the August walk.
function blueHall({w,rect,grade,at,block},{i,site,front,bottom,top}){
  const base=grade(front?19.94:w*.6)-.024, end=i===0, inset=front?-.84:end?-1.48:0;
  const lip=0xf3efe3, post=0xeee2bd, frame=0x457576, footing=0x86877a;
  const from=front?1.48:0, to=end?w-.84:w;
  rect(footing,from,to,bottom,base,inset);
  rect(site.wall,from,to,base,top,inset);
  if(front)rect(post,1.4,1.61,bottom,top-.31,inset+.2,inset-.18);
  rect(footing,from,to,base,base+.18,inset+.01);
  rect(lip,-.04,w+.04,top-.31,top,.31,inset-.04);
  rect(0x514f49,-.05,w+.05,top,top+.055,.32,-.03);
  rect(post,0,.24,bottom,top-.31,0,-.24);
  rect(post,w-.24,w,bottom,top-.31,0,-.24);
  function pane(x,r,lo=base+1.03,hi=base+2.31){
    rect(0x223b44,x,r,lo,hi,inset+.025);
    for(const a of [x,r])rect(frame,a-.028,a+.028,lo-.06,hi+.04,inset+.066,inset+.01);
    for(let n=0;n<10;n++){
      const y=lo+(hi-lo)*n/10;
      rect(n%3===0?0x8ba7a2:0x76918c,x,r,y,y+.034,inset+.096,inset+.03);
    }
    rect(lip,x-.025,r+.025,lo-.065,lo,inset+.12,inset);
  }
  if(end){
    rect(0x9e583a,w-.14,w-.084,bottom,top-.12,.091,0);
    for(const dy of [.46,2.14])rect(0x744535,w-.168,w-.057,base+dy,base+dy+.045,.1,.04);
    for(const x of [3.1,6.3,w-1.72])rect(post,x-.12,x+.12,bottom,top-.31,0,-.24);
    // Freestanding notice board on the sheltered return.
    rect(0xc9c8b9,w-4.6,w-2.56,base+.85,base+1.94,-.92,-1.04);
    rect(white,w-4.53,w-2.63,base+.92,base+1.87,-.91);
    for(const x of [w-4.51,w-2.65]){
      rect(white,x-.034,x+.034,base,base+2.03,-.89,-.98);
      rect(white,x-.04,x+.04,base,base+.06,-.56,-1.3);
    }
    return;
  }
  if(!front){
    const n=i===2?3:16;
    for(let j=0;j<n;j++){
      const x=(j+.5)*w/n;
      if(i===1&&x>w-1.65)continue;
      pane(x-.48,x+.48,base+(i===2?1.69:1.03));
    }
    return;
  }
  // Two continuous banks of jalousies separated by cream structural piers.
  for(const start of [1.8,10.45]){
    for(let j=0;j<9;j++){
      const x=start+j*.904;
      pane(x,x+.826);
    }
  }
  for(const x of [1.58,5.38,9.98,14.04,18.94,21.24,23.41]){
    rect(post,x-.09,x+.09,bottom,top-.31,inset+.126,inset);
  }
  for(const x of [19.94,22.34]){
    rect(0x665e53,x-.62,x+.62,base,base+2.31,inset+.041);
    rect(x<21?0xf4f0e6:0x9ec9b6,x-.56,x+.56,base+.025,base+2.245,inset+.06);
    rect(0x857252,x-.52,x-.45,base+.94,base+1.01,inset+.14,inset+.062);
    rect(0xd2cabc,x-.57,x+.57,base+.03,base+.08,inset+.095);
  }
  pane(23.65,24.32,base+1.57,base+2.26);
  rect(0x273832,19.47,20.41,base+2.145,base+2.335,inset+.095,inset+.062);
  // Three-column enamel letterforms on the DPBG-LH plaque.
  const glyphs=[[6,5,5,5,6],[6,5,6,4,4],[6,5,6,5,6],[3,4,5,5,3],[0,0,7,0,0],[4,4,4,4,7],[5,5,7,5,5]];
  glyphs.forEach((glyph,k)=>glyph.forEach((bits,row)=>{
    for(let c=0;c<3;c++)if(bits&(4>>c)){
      const x=19.553+k*.113+c*.027,y=base+2.293-row*.028;
      rect(0xffdf82,x,x+.027,y-.028,y,inset+.1);
    }
  }));
  for(const x of [16.72,17.31]){
    rect(0x29343d,x-.23,x+.23,base+.04,base+.79,-.17,-.69);
    rect(0x2878b5,x-.26,x+.26,base+.79,base+.87,-.14,-.73);
    for(const a of [x-.18,x+.18])rect(shade,a-.05,a+.05,base,base+.1,-.13,-.26);
  }
  // The wood chair and pedestal fan sit inside the mapped porch.
  for(const x of [17.94,18.38]){
    rect(0x936d47,x-.03,x+.03,base-.06,base+.43,-.25,-.31);
    rect(0x936d47,x-.03,x+.03,base-.06,base+.87,-.61,-.68);
  }
  rect(0xb58655,17.9,18.43,base+.42,base+.49,-.19,-.69);
  rect(0xa97e51,17.9,18.43,base+.65,base+.86,-.63,-.69);
  const x=20.94,y=base+1.18;
  rect(lip,x-.21,x+.21,base,base+.06,-.16,-.6);
  // Service cabinet with a mint frame, and a small nursery pot.
  rect(0x75b9a8,x+.78,x+1.95,base,base+2.42,-.42,-.84);
  for(const m of [x+1.075,x+1.65]){
    rect(0xf2ead9,m-.26,m+.26,base+.05,base+2.36,-.41);
    rect(0x737a6d,m-.24,m-.19,base+1.13,base+1.18,-.385);
  }
  rect(0x47453a,x+.32,x+.58,base,base+.22,-.21,-.48);
  rect(0x62574c,x+.29,x+.61,base+.21,base+.27,-.18,-.5);
  for(let j=-2;j<=2;j++){
    const m=x+.45+j*.03,h=base+.68-.08*Math.abs(j);
    const a=at(m-.037,base+.27,-.29),b=at(m+.037,base+.27,-.29);
    const tip=at(m+j*.055,h,-.33+j*.028);
    block.face(j%2?0x52814a:0x7c9e55,a,b,tip);
  }
  rect(lip,x-.024,x+.024,base+.06,y,-.38,-.43);
  const point=(a,r,d)=>at(x+r*Math.cos(a),y+r*Math.sin(a),d);
  for(let n=0;n<24;n++){
    const a=n*Math.PI/12,b=a+Math.PI/12;
    block.face(0xb2ac99,point(a,.294,-.33),point(b,.294,-.33),point(b,.268,-.33),point(a,.268,-.33));
    block.face(n%8<4?0x918e82:0xd7d2be,at(x,y,-.36),point(a,.27,-.36),point(b,.27,-.36));
    block.face(lip,at(x,y,-.32),point(a,.278,-.32),point(a+.025,.278,-.32));
  }
  rect(0x977e5b,x-.04,x+.04,y-.04,y+.04,-.31);
}

const porchHalf = 2.6;

// Slanted white soffit, mitred so adjoining walls meet at the corners.
function angledEave({ block, at, w }, top, l = 0, r = w) {
  const reach = .95, a = l ? l : -reach, b = r < w ? r : w + reach;
  block.face(white, at(l,top-.72,0), at(r,top-.72,0), at(b,top-.3,reach), at(a,top-.3,reach));
  block.face(white, at(a,top-.3,reach), at(b,top-.3,reach), at(b,top+.05,reach), at(a,top+.05,reach));
  block.face(0x66645d, at(a,top+.05,reach), at(b,top+.05,reach), at(r,top+.05,0), at(l,top+.05,0));
}

// The gable and doors sit at mid-elevation. The recess keeps the columns inside
// the surveyed collider; only the low treads and the canopy reach past it.
function extensionPorch(side, top, wall, ground) {
  const { block, at, rect, grade, w } = side, m = w / 2;
  const green = 0x178447, brown = 0x6b432d, tile = 0xd9d1c0, metal = 0xbfc6c9;
  const floor = grade(m) + .3, head = top - .72;
  recess(side, m-porchHalf, m+porchHalf, floor, head, -1.7,
    { back: wall, side: wall, floor: tile, ceiling: white });
  for (const [lift, near, far] of [[.15,0,.38],[.3,.38,.74]]) {
    rect(tile, m-1.95, m+1.95, floor-.75, floor-lift, far, near);
    for (let j = 1; j < 8; j++) rect(0xb7ad9c, m-1.95+j*.4875, m-1.93+j*.4875, floor-lift-.14, floor-lift, far+.012);
  }
  for (const sign of [-1,1]) {
    const x = m + sign*2.2, door = m + sign*.5;
    rect(green, x-.19, x+.19, floor, head, -.06, -.44);
    rect(brown, x-.23, x+.23, floor, floor+.36, -.02, -.48);
    rect(white, x-.26, x+.26, head-.24, head, .01, -.5);
    rect(brown, door-.5, door+.5, floor, floor+2.24, -1.62, -1.7);
    rect(0x4b382c, door-.38, door+.38, floor+.3, floor+2.1, -1.6);
    rect(0x85654c, door-.38, door+.38, floor+1.02, floor+1.1, -1.58);
    rect(metal, m+sign*.13-.02, m+sign*.13+.02, floor+.95, floor+1.35, -1.55, -1.6);
    // A slatted silver bench stands on each side of the doors.
    const bench = m + sign*1.76;
    rect(metal, bench-.62, bench+.62, floor+.4, floor+.46, -1.08, -1.5);
    for (const y of [.62,.78]) rect(metal, bench-.62, bench+.62, floor+y, floor+y+.09, -1.47, -1.52);
    for (const foot of [-.52,.52]) rect(0x8b9498, bench+foot-.03, bench+foot+.03, floor, floor+.87, -1.44, -1.5);
  }
  const wide = 2.95, eave = top-.36, peak = top+1.05, front = .98;
  rect(green, m-wide, m+wide, head, eave, front, -.5);
  block.face(green, at(m-wide,eave,front), at(m+wide,eave,front), at(m,peak,front));
  for (const sign of [-1,1]) {
    const end = m+sign*3.2, low = eave-.1;
    const turn = (color, ...points) => block.sheet(color, ...(sign > 0 ? points : points.reverse()));
    // Run the sheets back until they disappear beneath the main pitch.
    turn(0x1d7745, at(m,peak+.08,1.16), at(end,low+.08,1.16), at(end,low+.08,-4.8), at(m,peak+.08,-4.8));
    turn(white, at(m,peak-.1,1.16), at(end,low-.1,1.16), at(end,low+.08,1.16), at(m,peak+.08,1.16));
    turn(white, at(end,low-.1,1.16), at(m,peak-.1,1.16), at(m,peak-.1,front), at(end,low-.1,front));
  }
  // Pale worn paint. Patch positions are illustrative.
  for (const [x,y,a,b] of [[-1.7,.2,.26,.09],[-.75,.62,.2,.13],[.2,.23,.3,.08],[.55,.8,.13,.16],
    [1.45,.32,.22,.1],[-2.3,-.2,.24,.07],[1.9,-.17,.31,.08]]) {
    block.face(0xb4cfb0, ...Array.from({length:7}, (_,i) => {
      const t = i*Math.PI*2/7, k = 1-.12*(i%2);
      return at(m+x+a*k*Math.cos(t), eave+y+b*k*Math.sin(t), front+.014);
    }));
  }
  const p = soil(at, ground);
  for (const sign of [-1,1]) clippedBall(block, p, m+sign*3.35, .55, .38, .42, [0x24452a,0x2c5230,0x1f3d26]);
  // Leave the washroom doors and their connecting walk open on the right.
  for (const [l,r] of [[1,9.3],[16.9,20.7]]) {
    for (let x = l+.45; x < r; x += 1.2) spikes(block, p, x, .33, .62, [0xa9b9a4,0xc3cdb9,0x8ea38c]);
    hedge(block, p, l, r, .68, .98, .3, 0xb3ab35, 0xd2c64a);
  }
}

function extension(side, { site, front, bottom, top, i, ground }) {
  // The southwest corner beside the blue hall has a separate pair of washroom
  // doors. Keep its mapped identity separate from the lecture hall.
  const { w, rect, grade } = side, wall = site.wall, m = w / 2;
  if(front||i===2){
    const base=grade(w*.6);
    for(const [l,r] of front?[[0,m-porchHalf],[m+porchHalf,w]]:[[0,w]]){
      rect(0x84877c,l,r,bottom,base);
      rect(wall,l,r,base,top);
    }
    const bays=Math.floor(w/3),pitch=w/bays;
    for(let j=0;j<=bays;j++){
      const x=pitch*j;
      if(front&&(Math.abs(x-(w-3.63))<.7||Math.abs(x-m)<3))continue;
      rect(white,Math.max(0,x-.088),Math.min(w,x+.088),bottom,top-.68,.095,0);
    }
    if(!front){
      angledEave(side,top);
      for(const x of [1.9,6.8])rect(shade,x,x+1.25,base+1.77,base+2.48,.04);
      return;
    }
    angledEave(side,top,0,m-2.95);
    angledEave(side,top,m+2.95,w);
    rect(0x84877c,m-porchHalf,m+porchHalf,bottom,grade(m)+.3);
    rect(wall,m-porchHalf,m+porchHalf,top-.72,top);
    extensionPorch(side,top,wall,ground);
    for(const x of [w-1.01,w-3.63]){
      const y=grade(x);
      rect(0x594236,x-.54,x+.54,y,y+2.23,.045);
      rect(x>w-2?shade:0xf0eddf,x-.47,x+.47,y+.03,y+2.19,.061);
      rect(0x234a41,x-.5,x+.5,y+2.11,y+2.32,.096);
      rect(white,x-.38,x+.38,y+2.2,y+2.23,.11);
    }
    for(const j of [0,1,2,5,6])louvers(rect,j*pitch+.42,Math.min((j+1)*pitch-.42,w-4.5),base+.94,false);
    rect(shade,w-2.55,w-1.99,base+1.51,base+2.17,.045);
    for(let j=0;j<5;j++){
      const y=base+1.53+j*.133;
      rect(0x87a9a5,w-2.54,w-2,y,y+.03,.078,.045);
    }
    return;
  }
  const n = Math.round(w / 3.7), pitch = w / n, base = grade(m);
  rect(cement, 0, w, bottom, base);
  rect(wall, 0, w, base, top);
  angledEave(side, top);
  for (let j = 0; j < n; j++) louvers(rect, j*pitch + 0.46, (j+1)*pitch - 0.46, base + 0.95, false);
  for (let j = 0; j <= n; j++) {
    const x = j * pitch;
    rect(white, Math.max(0, x - 0.19), Math.min(w, x + 0.19), bottom, top - 0.62, 0.32, 0);
  }
}

// Broken red paint along the ridge, with short runs down both pitches.
function redRidge(block, roof) {
  const reds = [0x7b2b27, 0x8c352d, 0x6b2624], flat = roof.ridgeHalf - .015;
  const end = roof.half[0] - roof.half[1]*.8;
  for (let i = 0, s = -end; s < end; i++, s += 1.25) {
    roof.patch(block, reds[i%3], s, -flat, .72+.2*(i%3), 2*flat);
    const drop = .5+.34*(i%4);
    roof.patch(block, reds[(i+1)%3], s+.2, i%2 ? -flat-.05-drop : flat+.05, .16+.05*(i%3), drop);
  }
}

function rustRoof(block, roof) {
  const tints = [0x8b5a40, 0x9b6e52, 0x7f6d60, 0xb5b3ad];
  const [length, width] = roof.half;
  for (let i = 0, s = -length+.5; s < length; i++, s += .8) for (const sign of [-1,1]) {
    const run = 1.1+.5*((i*3)%5), q = .5+(width-run-.8)*(.5+.5*Math.sin(i*2.7+sign));
    roof.patch(block, tints[(i+(sign>0?2:0))%4], s, sign>0 ? q : -q-run, .22+.13*(i%3), run);
  }
}

// Flared concrete porte-cochere. Its piers widen overhead, so the approach and
// the existing collision edge stay clear at body height.
function porteCochere({ block, at }, m, base) {
  const h = base+2.92, y = h+.46;
  const lo = [at(m-2.6,h,0), at(m-2.6,h,2.8), at(m+2.6,h,2.8), at(m+2.6,h,0)];
  const hi = [at(m-2.95,y,0), at(m-2.95,y,3.15), at(m+2.95,y,3.15), at(m+2.95,y,0)];
  block.face(0x9fa099, ...hi);
  block.face(0x85867f, ...lo.slice().reverse());
  for (let j = 0; j < 3; j++) block.face(0xa4a59e, lo[j], lo[j+1], hi[j+1], hi[j]);
  const profile = [[0,h],[0,base-.2],[.38,base-.2],[.62,base+1.4],[2.45,h]];
  for (const x of [m-2.24,m+2.24]) {
    const right = profile.map(([d,v]) => at(x+.17,v,d)), left = profile.map(([d,v]) => at(x-.17,v,d));
    block.face(0x999a93, ...left);
    block.face(0x999a93, right[0], ...right.slice(1).reverse());
    for (let j = 3; j < 5; j++) block.face(0xa4a59e, left[j-1], right[j-1], right[j], left[j]);
  }
}

function abaca(side, { site, front, bottom, top, ground }) {
  const { block, at, w, rect, grade } = side, m = w/2;
  const base = grade(m), mid = top-3.67, sill = mid+1.08, head = mid+2.72;
  const dark = 0x14191b, slab = 0x92938c, frame = 0x5d6465;
  for (const [l,r] of front ? [[0,m-2],[m+2,w]] : [[0,w]]) {
    rect(slab, l, r, bottom, base);
    rect(site.wall, l, r, base, top);
  }
  for (const [l,r] of front ? [[0,m-2.9],[m+2.9,w]] : [[0,w]]) {
    const n = Math.max(1, Math.floor((r-l)/3.1)), pitch = (r-l)/n;
    for (let j = 0; j < n; j++) louvers(rect, l+j*pitch+.32, l+(j+1)*pitch-.32, base+.92, false);
  }
  // Runoff begins at the upper sill. Its spacing is illustrative.
  for (let i = 0, x = .7; x < w-.4; i++, x += 1.9) {
    rect(i%2 ? 0x8b8c85 : 0x979890, x, x+.13+.08*(i%3), mid+.12, sill-.14-.2*(i%3), .028);
  }
  rect(slab, 0, w, mid-.14, mid+.1, .14, 0);
  rect(dark, .35, w-.35, sill, head, .05);
  rect(slab, .2, w-.2, sill-.12, sill, .2, 0);
  const panes = Math.max(2, Math.round((w-.7)/1.35));
  for (let j = 0; j <= panes; j++) {
    const x = .35+(w-.7)*j/panes;
    rect(frame, x-.024, x+.024, sill, head, .085);
  }
  for (let x = 2.4; x < w-1.2; x += 5.4) {
    rect(0xd9d6ca, x-.43, x+.43, sill, sill+.52, .52, .05);
    for (let j = 1; j < 5; j++) rect(0x858d8e, x-.35, x+.35, sill+j*.095, sill+j*.095+.035, .535);
  }
  for (let j = 0, n = Math.max(2, Math.round(w/1.75)); j < n; j++) {
    const x = (j+.5)*w/n;
    rect(0x575047, x-.055, x+.055, top-.2, top, site.eave+.45, 0);
  }
  if (!front) return;
  rect(slab, m-2, m+2, bottom, base);
  rect(site.wall, m-2, m+2, base+2.94, top);
  entrance(side, m, false);
  porteCochere(side, m, base);
  const drain = w-.3;
  rect(0xa4322b, drain-.075, drain+.075, grade(drain)-.1, top-.21, .22, .07);
  for (const v of [base+.7,mid-.5,top-1]) rect(0x74302a, drain-.12, drain+.12, v, v+.07, .24, 0);
  const p = soil(at, ground);
  for (const [l,r] of [[1,m-3.5],[m+3.5,w-1]]) {
    for (let j = 0, x = l+.4; x < r; j++, x += .85) {
      const leaves = j%2 ? [0x9c2f35,0xb8433f,0x7c2a34] : [0x4c7a3d,0x6d9450,0x3f6a37];
      spikes(block, p, x, .4, .55+.1*(j%3), leaves, 5);
    }
    hedge(block, p, l, r, .74, 1.08, .38, 0x466f38, 0x648b49);
  }
  for (const [x,d,height,lean] of [[17.1,1.3,4.4,-.35],[17.5,1.5,5.1,.2],[17.8,1.25,3.7,.5],
    [17.35,1.65,4,-.1],[18,1.55,4.7,.55]]) slimPalm(block, p, x, d, height, lean, x*3);
}

function gallery({ rect, w }, mid, top) {
  rect(shade, 0, w, mid, top, -2.15);
  rect(cement, 0, w, mid - 0.24, mid, 0.2, -2.16);
  rect(orange, 0, w, top - 0.87, top, 0.46, -2.16);
  for (let j = 0; j <= 8; j++) {
    const x = w * j / 8;
    rect(cream, Math.max(0, x - 0.16), Math.min(w, x + 0.16), mid, top - 0.87, 0.1, -0.23);
    if (j === 8) continue;
    rect(0x708786, x + 0.42, x + w/8 - 0.42, mid + 0.67, mid + 2.42, -2.12);
    for (let k = 1; k <= 7; k++) {
      const bar = x + k * w / 64;
      rect(steel, bar - 0.03, bar + 0.03, mid, mid + 1.01, -0.02);
    }
  }
  rect(cream, 0, w, mid + 1, mid + 1.12, 0.12, -0.16);
}

function stairs({ rect, at, w, grade, block }, bottom, mid, top) {
  const end = w - 2.3, start = end - 6.4, base = grade(start);
  rect(shade, start, w, bottom, top, -1.85);
  rect(cement, start - 0.15, start, bottom, top, 0.025, -1.85);
  rect(cement, end, w, mid - 0.22, mid, 0, -1.85);
  const rise = (mid - base) / 20;
  for (let j = 0; j < 20; j++) {
    const x = start + j * 0.32, y = base + (j + 1) * rise;
    rect(cement, x, x + 0.32, bottom, y, 0, -1.84);
    rect(cream, x, x + 0.32, y - 0.055, y, 0.025);
    if (j % 4 === 0) rect(steel, x, x + 0.07, y, y + 0.94, 0.055, -0.025);
  }
  block.face(orange, at(start, base+0.99, 0.06), at(end, mid+0.99, 0.06),
    at(end, mid+1.1, 0.06), at(start, base+1.1, 0.06));
  rect(steel, end, end + 0.08, mid, mid + 1, 0.055, -0.025);
  rect(orange, end, w, mid + 0.99, mid + 1.1, 0.06, -0.04);
}

function farm(side, { i, front, bottom, top, site }) {
  const { w, rect, grade } = side, mid = top - 3.7, base = grade(w / 2);
  const stair = i === 2, end = stair ? w - 8.7 : w, n = Math.floor(end / 4);
  rect(cement, 0, end, bottom, base);
  // The August walk shows a roofed bay below this wing. The small
  // Annals outline is nested inside FARMI, not a separate street wall.
  if(i===3){
    rect(site.wall,0,2,base,top);
    rect(site.wall,7.8,end,base,top);
    rect(site.wall,2,7.8,grade(4.9)+2.88,top);
  }else rect(site.wall, 0, end, base, front ? mid : top);
  if (front) gallery(side, mid, top);
  else rect(orange, 0, w, top - 0.87, top, 0.39, 0);
  if (stair) stairs(side, bottom, mid, top);
  for (let j = 0; j < n; j++) {
    const l = end * j / n, r = end * (j + 1) / n;
    if (front && j === Math.floor(n / 2)) {
      rect(shade, l + 0.7, r - 0.7, base, base + 2.8, 0.03);
      rect(cream, w/2 - 0.06, w/2 + 0.06, base, base + 2.8, 0.07);
    } else if(i!==3||l>=7.8) louvers(rect, l + 0.5, r - 0.5, base + 0.91, false);
    if (!front) louvers(rect, l + 0.5, r - 0.5, mid + 0.82, false);
  }
}

function shop({ w, grade, rect }, { i, front, bottom, top }) {
  const wing = i === 0 || i === 1 || i >= 17;
  const n = Math.max(1, Math.round(w / (wing ? 3.7 : 5))), pitch = w / n;
  const base = grade(w / 2);
  rect(cement, 0, w, bottom, base);
  rect(wing ? cream : sky, 0, w, base, top);
  rect(wing ? 0xc99556 : blue, 0, w, base, base + 0.52, 0.025);
  rect(rust, 0, w, top - 0.25, top, 0.33, 0);
  for (let j = 0; j < n; j++) {
    const m = (j + 0.5) * pitch, y = grade(m);
    const l = m - pitch / 2 + 0.29, r = m + pitch / 2 - 0.29;
    if (wing) {
      if (i === 18 && j === Math.floor(n / 2)) {
        rect(blue, l, r, y, y + 3, 0.06);
        rect(white, m - 0.05, m + 0.05, y, y + 3, 0.1);
        rect(rust, l - 0.45, r + 0.45, y + 3, y + 3.22, 1.43, 0);
      } else louvers(rect, l, r, y + 1, false);
      continue;
    }
    const roller = front && Math.abs(j - Math.floor(n / 2)) <= 1;
    const sill = roller ? y : y + 0.72, head = top - 1.48;
    rect(roller ? blue : red, l - 0.1, r + 0.1, sill, head + 0.12, 0.06);
    rect(roller ? 0x9caeb7 : shade, l, r, sill, head, 0.09);
    for (let k = 1; k < 13; k++) {
      const h = sill + (head - sill) * k / 13, x = l + (r - l) * k / 13;
      rect(roller ? steel : red, l, r, h, h + 0.042, 0.12);
      if (!roller) rect(red, x, x + 0.046, sill, head, 0.13);
    }
    if (roller) {
      rect(blue, l - 0.2, r + 0.2, head, head + 0.24, 0.32, 0);
      rect(steel, l, r, y, y + 0.12, 0.15);
    } else rect(red, m - 0.06, m + 0.06, sill, head, 0.16, 0);
    rect(steel, l, r, top - 1.05, top - 0.48, 0.04);
    for (const h of [0.91, 0.72, 0.53]) rect(silver, l, r, top - h, top - h + 0.06, 0.11);
    if (j) rect(blue, l - 0.44, l - 0.14, bottom, top - 0.25, 0.23, 0);
  }
}

function sheds({ block, ring, roof, ground }, top, court) {
  // The long elevation crosses two parallel sheds. Keep the short western
  // wing lower on the slope and leave the mapped notch open to the sky.
  const split = ring[14].clone().lerp(ring[15], 0.33);
  const shed = (points, a, b, y, color, wall) => {
    const ridge = ring[b].clone().sub(ring[a]).normalize();
    roof(block, points, ridge, y, 'gable', color, wall);
  };
  shed([ring[0], ring[1], ring[17], ring[18]], 0, 1, top - 1.65, 0xac6551, cream);
  const step = (i, y) => [ring[i].x, y, ring[i].y];
  block.face(sky, step(1, top - 1.65), step(17, top - 1.65), step(17, top), step(1, top));
  shed([...ring.slice(1, 11), ring[16], ring[17]], 5, 6, top, 0x985344, sky);
  shed([ring[10], ring[11], split, ring[15], ring[16]], 15, 16, top, 0xb5664d, sky);
  shed([ring[11], ring[12], ring[13], ring[14], split], 13, 14, top, rust, sky);

  const { w, at } = court, m = w / 2;
  const point = (x, d, lift) => {
    const [px, , pz] = at(x, 0, d);
    return [px, ground(px, pz) + lift, pz];
  };
  const yellow = 0xf4cc54;
  function stripe(l, r, a, b, paint = yellow, lift = 0.086) {
    block.face(paint, point(l,b,lift), point(r,b,lift), point(r,a,lift), point(l,a,lift));
  }
  for (let i = 0; i < 16; i++) {
    const d = i + 1;
    for (let j = -4; j < 4; j++) stripe(m+j, m+j+1, d, d+1, 0x428860, 0.058);
    for (const x of [m-3.77, m+3.66]) stripe(x, x+0.11, d, d+1);
  }
  for (const d of [1.26, 9, 16.63]) stripe(m-3.77, m+3.77, d, d+0.11);
}

export function workshops(spec) {
  const { building, ring, block, axis, bottom, floor, roof } = spec;
  const site = sites.get(building.id);
  if (!site) return false;
  const top = floor + site.height;
  const sides = ring.map((_, i) => elevation(spec, i));
  for (const [i, side] of sides.entries()) {
    const lowWing = site.draw === shop && (i === 0 || i === 17 || i === 18);
    site.draw(side, { site, front: i === site.front, i, bottom, top: lowWing ? top - 1.65 : top, ring, ground: spec.ground });
  }
  if (site.draw === shop) sheds(spec, top, sides[16]);
  else {
    // Scale only the rise of the shared hip generator for low metal roofs.
    const rise = site.rise ?? 1;
    const lowered = draw => (color, ...points) => block[draw](
      site.soffit && color === roofTrim ? site.soffit : color,
      ...points.map(([x, y, z]) => [x, top + (y - top) * rise, z]));
    const cap = rise === 1 ? block : { face: lowered('face'), sheet: lowered('sheet') };
    const outline = site.eave ? offsetRing(ring, site.eave) : ring;
    roof(cap, outline, axis, top, site.draw === farm ? 'flat' : site.draw === blueHall ? 'gable' : 'hip', site.paint, site.wall);
    site.weather?.(block, hipSurface(outline, axis, top, rise));
  }
  return true;
}
