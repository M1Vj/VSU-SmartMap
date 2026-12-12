import {modelKit} from './model-kit.js';
import {gymFrame,gymLining,adminGallery} from './frontages.js';
import * as THREE from 'three';

const cream = 0xffe7af, ivory = 0xfff7dc, shade = 0x394449, stone = 0x99826a;
const zinc = 0xc4ced1, silver = 0xe1e7e6, steel = 0x87979e;
const at = (p, y) => [p.x, y, p.y];

// Distances along a surveyed edge, world elevation, metres IN from the edge.
// All details share the parent block's vertex colours, shadows and draw call.
function bay(block, a, b) {
  const length = a.distanceTo(b);
  const u = b.clone().sub(a).normalize();
  const point = (x, y, d) => [a.x + u.x * x - u.y * d, y, a.y + u.y * x + u.x * d];
  const panel = (color, l, r, low, high, d) => block.face(color,
    point(l, low, d), point(l, high, d), point(r, high, d), point(r, low, d));
  function box(color, l, r, low, high, near, far) {
    const a = point(l, low, near), b = point(r, low, near);
    const c = point(r, low, far), d = point(l, low, far);
    const e = point(l, high, near), f = point(r, high, near);
    const g = point(r, high, far), h = point(l, high, far);
    block.face(color, a, e, f, b);
    block.face(color, b, f, g, c);
    block.face(color, c, g, h, d);
    block.face(color, d, h, e, a);
    block.face(color, e, h, g, f);
    block.face(color, a, b, c, d);
  }
  return { length, point, panel, box };
}

function pier(block, [x, , z], low, high, base, top, color) {
  const rim = (i, y, r) => [x + r * Math.cos(i * Math.PI / 12), y, z + r * Math.sin(i * Math.PI / 12)];
  for (let i = 0; i < 24; i++) {
    block.face(color, rim(i, low, base), rim(i, high, top), rim(i + 1, high, top), rim(i + 1, low, base));
  }
}

function lid(block, ring, y, color, up) {
  for (const tri of THREE.ShapeUtils.triangulateShape(ring, [])) {
    block.face(color, ...(up ? tri.reverse() : tri).map(i => at(ring[i], y)));
  }
}

// Each hip starts at its own mapped eave. Adjacent admin roofs meet at a
// valley, so none of the pitches bridge the open space between the wings.
function hip(block, ring, y, rise, ratio, ribbed = false) {
  const center = ring.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(ring.length);
  // The athletic hall has a narrow N–S ridge running between the hips.
  const crown = ring.map((p,i) => {
    if(!ribbed)return center.clone().lerp(p,ratio);
    const along=ring[1].clone().sub(ring[0]).normalize();
    const inset=along.clone().multiplyScalar((i===0||i===3)?-12:12);
    const across=new THREE.Vector2(-along.y,along.x);
    return center.clone().add(inset).addScaledVector(across,Math.sign(p.clone().sub(center).dot(across))*.14);
  });
  const high = y + rise;
  for (const [i, a] of ring.entries()) {
    const j = (i + 1) % ring.length, b = ring[j];
    const c = crown[i], d = crown[j];
    const n = ribbed ? Math.round(a.distanceTo(b) / 1.55) : 1;
    for (let k = 0; k < n; k++) {
      const l = k / n, r = (k + 1) / n;
      const tint = ribbed ? [0xc15b4c, 0xd76a56, 0xc96350, 0xce624e][k % 4] : silver;
      block.face(tint, at(a.clone().lerp(b, l), y), at(c.clone().lerp(d, l), high),
        at(c.clone().lerp(d, r), high), at(a.clone().lerp(b, r), y));
      if (ribbed) {
        const mid = (l + r) / 2;
        block.face(0x973e30, at(a.clone().lerp(b, mid), y + 0.04), at(c.clone().lerp(d, mid), high + 0.04),
          at(c.clone().lerp(d, mid + 0.002), high + 0.04), at(a.clone().lerp(b, mid + 0.002), y + 0.04));
      }
    }
    block.face(zinc, at(c, high), at(c, high + 0.22), at(d, high + 0.22), at(d, high));
  }
  lid(block, crown, high + 0.22, ribbed ? 0xa8473e : silver, true);
  return center;
}

function administration(block, ring, bottom, ground) {
  // CCW edges 15, 16 and 17 face the memorial. Grade there is several
  // metres below the east wall. Keep the front stair at the entrance grade.
  const entrance = ring[16].clone().lerp(ring[17], 0.5);
  const base = ground(entrance.x, entrance.y) + 0.26;
  const storey = 4.05, eaves = base + 3 * storey;
  for (const [i, a] of ring.entries()) {
    const { length: w, point, panel, box } = bay(block, a, ring[(i + 1) % ring.length]);
    const portico = i === 16, gallery = i >= 15;
    const depth = portico ? 7.6 : gallery ? 2.55 : 0.18;
    const bays = portico ? 3 : Math.max(1, Math.round(w / 3.6));
    if (gallery || i === 0) {
      // Stagger the ashlar courses where the foundation is exposed downhill.
      const blocks = [0xa38d76, 0x897663, 0xa9947a, stone, 0x978976];
      for (let row = 0; base - row * 0.48 > bottom; row++) {
        const y = base - row * 0.48;
        for (let k = 0; k * 1.24 - (row % 2) * 0.62 < w; k++) {
          const x = k * 1.24 - (row % 2) * 0.62;
          panel(blocks[(k + row * 3) % blocks.length], Math.max(0, x), Math.min(w, x + 1.24),
            Math.max(bottom, y - 0.48), y, 0);
        }
      }
    } else panel(stone, 0, w, bottom, base, 0);
    // Only reveal the lower window band where grade exposes the plinth.
    if(!portico && w>4)for(let k=0;k<bays;k++){
      const dx=w/bays,l=k*dx+.34,r=(k+1)*dx-.34;
      const grade=Math.max(...[l,r].map(x=>{const p=point(x,base,0);return ground(p[0],p[2])}));
      const low=Math.max(grade+.38,base-2.75),high=base-.48;
      if(high-low<.72)continue;
      box(ivory,l,r,low-.1,high+.1,-.059,0);
      panel(0x325860,l+.1,r-.1,low,high,-.065);
      box(cream,(l+r)/2-.04,(l+r)/2+.04,low,high,-.088,-.066);
    }
    const jamb = gallery ? 0 : 0.15;
    panel(gallery ? 0x937e62 : cream, jamb, w - jamb, base, eaves, depth);
    panel(ivory, 0, w, eaves, eaves + 0.34, 0);
    // Returns close the recess at oblique corners.
    for (const x of [jamb, w - jamb]) {
      const end = [point(x, base, 0), point(x, base, depth),
        point(x, eaves, depth), point(x, eaves, 0)];
      block.face(cream, ...(x === jamb ? end.reverse() : end));
    }
    if (!gallery) {
      panel(cream, 0, jamb, base, eaves, 0);
      panel(cream, w - jamb, w, base, eaves, 0);
      block.face(stone, point(jamb, base, 0), point(jamb, base, depth),
        point(w - jamb, base, depth), point(w - jamb, base, 0));
    }
    for (let level = 0; level < 3; level++) {
      const y = base + level * storey;
      for (let k = 0; k < bays; k++) {
        const mid = (k + 0.5) * w / bays;
        if(gallery&&!portico&&level)continue;
        const door = portico && level === 1 && k === 1;
        const half = door ? 2.1 : w / bays * 0.36;
        const low = door ? y : y + 0.89, high = y + 3.12;
        panel(door ? 0x673c28 : ivory, mid - half, mid + half, low, high, depth - 0.04);
        panel(door ? 0x243e43 : 0x32596a, mid - half + 0.14, mid + half - 0.14,
          low + (door ? 0.42 : 0.12), high - 0.12, depth - 0.07);
        panel(0x86b7c0, mid - half + 0.14, mid + half - 0.14, high - 0.65, high - 0.12, depth - 0.1);
        panel(door ? 0x985a34 : ivory, mid - 0.06, mid + 0.06, low, high, depth - 0.13);
      }
      if (!gallery) {
        panel(ivory, jamb, w - jamb, y, y + 0.2, 0.04);
        continue;
      }
      const landing = portico && level === 1;
      const l = i === 17 ? 0 : portico ? 2.5 : 3.1;
      const r = i === 15 ? w : portico ? w - 2.5 : w - 3.1;
      box(ivory, l, r, y - 0.26, y, landing ? 6.1 : 0.18, depth);
      if (level && !portico){
        // Pale continuous planter fronts on the two gallery wings.
        box(0xf0e7d2,l+.04,r-.04,y-.12,y+.49,.026,.31);
        box(ivory,l+.03,r-.03,y+.49,y+.56,.016,.35);
        for(let x=l+.45;x<r-.42;x+=.49){
          const h=.12+.17*Math.sin(2.5*x+level)**2;
          if(Math.sin(x*.87+level)>.57)continue;
          box(0x426833,x-.23,x+.23,y+.56,y+.56+h,.073,.31);
        }
        const count=Math.round((r-l)/3.5), pitch=(r-l)/count;
        for(let k=0;k<count;k++){
          const center=l+(k+.5)*pitch;
          adminGallery(modelKit(block,(x,h,z)=>point(center-x,y+h,.22-z*1.52)),pitch,storey);
        }
      }else if (level && !landing) {
        box(cream, l, r, y, y + 0.39, 0.2, 0.82);
        box(ivory, l, r, y + 0.39, y + 0.48, 0.16, 0.82);
        for(const h of [.57,.99])box(silver,l,r,y+h,y+h+.055,.29,.36);
        for(let x=l+.08;x<r-.07;x+=.31)box(ivory,x,x+.037,y+.48,y+1,.30,.35);
        for(let x=l+.36;x<r-.3;x+=.51){
          const h=.56+.2*Math.sin(x*4)**2;
          box(0x598b37,x-.23,x+.23,y+.48,y+h,.41,.75);
        }
      }
    }
    if (!gallery) continue;
    if (portico) {
      // Eighteen adobe treads rise to the double doors inside the V.
      for (let k = 0; k < 18; k++) {
        const y = base + (k + 1) * storey / 18, d = k * 6.1 / 18;
        if(k%3===0)box(steel,w/2-.045,w/2+.045,y,y+.94,d,d+.075);
        const rail=(side,t)=>point(w/2+side*.057,y+.9+t*storey/18,d+t*6.1/18);
        block.face(silver,rail(-1,0),rail(-1,1),rail(1,1),rail(1,0));
        for(const sign of [-1,1]){
          const a=rail(sign,0),b=rail(sign,1),foot=([x,h,z])=>[x,h-.1,z];
          block.face(steel,...(sign>0?[a,b,foot(b),foot(a)]:[a,foot(a),foot(b),b]));
        }
        box(k % 2 ? 0x96887c : 0xb3a899, w / 2 - 3.6, w / 2 + 3.6, base, y, d, d + 6.1 / 18);
        for (const x of [w / 2 - 4.1, w / 2 + 3.6]) box(stone, x, x + 0.5, base, y + 0.52, d, d + 6.1 / 18);
      }
    } else {
      for (let k = 1; k < bays; k++) {
        const x = k * w / bays;
        box(ivory, x - 0.16, x + 0.16, base, eaves, 0.28, 0.62);
      }
    }
    const columns = portico ? [2.5, w - 2.5] : [i === 15 ? 3.1 : w - 3.1];
    for (const x of columns) {
      const center = point(x, base, 2.36);
      pier(block, center, bottom, base + 0.32, 2.31, 2.26, stone);
      pier(block, center, base + 0.32, eaves - 0.22, 2.26, 2.26, cream);
      pier(block, center, eaves - 0.22, eaves, 2.26, 2.34, ivory);
    }
  }
  lid(block, ring, eaves, ivory, false);
  const section = (...indices) => indices.map(i => ring[i]);
  const y = eaves + 0.34;
  hip(block, section(17, 0, 1, 2), y, 2.15, 0.44);
  hip(block, section(13, 14, 15, 16), y, 2.15, 0.44);
  hip(block, section(16, 17, 2, 3, 12, 13), y, 2.36, 0.42);
  hip(block, section(6, 7, 8, 9), y, 1.45, 0.45);
  const center = hip(block, section(3, 4, 5, 6, 9, 10, 11, 12), y, 2.1, 0.48);
  const u = ring[17].clone().sub(ring[16]).normalize();
  const v = new THREE.Vector2(-u.y, u.x);
  const start = center.clone().addScaledVector(u, -4.2).addScaledVector(v, -3.1);
  const { box } = bay(block, start, start.clone().add(u));
  box(shade, 0, 8.4, y + 2.3, y + 2.45, 0, 6.2);
  for (const x of [0, 8]) box(ivory, x, x + 0.4, y + 2.32, y + 2.75, 0, 6.2);
  for (const d of [0, 5.8]) box(ivory, 0.4, 8, y + 2.32, y + 2.75, d, d + 0.4);
}

function balcony(block, { box, point }, start, y) {
  box(cream, start, start + 16, y + 2.72, y + 3.14, 0.32, 7);
  box(shade, start, start + 16, y, y + 2.72, 2.6, 2.8);
  for (let k = 0; k <= 4; k++) {
    const x = start + k * 4;
    box(cream, x - 0.19, x + 0.19, y, y + 2.72, 0.36, 0.92);
    if (k === 4) break;
    // Scalloped spandrel with a visible underside at pedestrian height.
    const arch = (t, d) => point(x + t * 4, y + 1.86 + 2.5 * t * (1 - t), d);
    for (let j = 0; j < 8; j++) {
      const l = j / 8, r = (j + 1) / 8;
      block.face(cream, arch(l, 0.4), point(x + 4 * l, y + 2.72, 0.4),
        point(x + 4 * r, y + 2.72, 0.4), arch(r, 0.4));
      block.face(stone, arch(l, 0.4), arch(r, 0.4), arch(r, 0.88), arch(l, 0.88));
    }
  }
  for (const h of [3.61, 4.12]) box(ivory, start, start + 16, y + h, y + h + 0.08, 0.4, 0.49);
  for (let x = start; x <= start + 16; x += 2) box(ivory, x, x + 0.09, y + 3.14, y + 4.16, 0.42, 0.52);
}

function gymnasium(block, ring, bottom, ground) {
  const center = ring[0].clone().lerp(ring[2], 0.5);
  const base = ground(center.x, center.y) + 0.25, soffit = base + 7.65;
  // The long, oval-facing side runs north to south. Reverse the order of
  // the bays on the opposite side so the two VIP decks align.
  for (const [i, a] of ring.entries()) {
    const side = bay(block, a, ring[(i + 1) % 4]);
    const { length: w, panel, box, point } = side;
    panel(steel, 0, w, soffit, soffit + 0.16, 0);
    const sheets = Math.round(w / 0.82);
    for (let k = 0; k < sheets; k++) {
      const l = w * k / sheets, r = w * (k + 1) / sheets;
      panel(k % 7 ? zinc : 0xb9b6a8, l, r - 0.06, soffit + 0.16, soffit + 1.65, 0);
      panel(steel, r - 0.06, r, soffit + 0.16, soffit + 1.65, 0);
    }
    if (i % 2) {
      box(i === 1 ? cream : shade, 9, w - 9, bottom, soffit, 3, 4);
      for (let x = 10; x < w - 10; x += 4) box(ivory, x, x + 0.32, bottom, soffit, 2.55, 3);
      continue;
    }
    for (const x of [8, w - 8]) {
      const p = point(x, base, 4.5), grade = ground(p[0], p[2]);
      pier(block, p, bottom, grade + 0.45, 3.98, 3.7, 0xc5bcad);
      pier(block, p, grade + 0.45, grade + 1.6, 3.7, 3.05, ivory);
      pier(block, p, grade + 1.6, soffit, 3.05, 1.44, ivory);
    }
    const north = i === 0;
    const seating = north ? 10 : w - 33;
    for (let row = 0; row < 7; row++) {
      const d = 5 + row * 1.3, y = base + 1.05 + row * 0.57;
      box(steel, seating, seating + 23, bottom, y, d, d + 1.3);
      box(zinc, seating - 0.06, seating + 23.06, y, y + 0.14, d - 0.06, d + 1.3);
    }
    const grille = north ? 29 : w - 44;
    box(shade, grille, grille + 15, bottom, base + 4.65, 4.4, 4.65);
    box(0x984d3b, grille, grille + 15, bottom, base + 1.12, 2.86, 3.2);
    for (let k = 0; k < 60; k++) {
      const x = grille + k / 4;
      panel(0x85382b, x, x + 0.06, base + 1.12, base + 4.55, 3);
    }
    for (let k = 0; k <= 4; k++) {
      const x = grille + k * 3.75;
      box(cream, x - 0.18, x + 0.18, bottom, base + 4.6, 2.68, 3.2);
    }
    box(cream, grille - 0.3, grille + 15.3, base + 4.55, base + 5, 2.6, 4);
    const vip = north ? 45 : w - 61;
    const p = point(vip + 8, base, 1);
    const deck = ground(p[0], p[2]) + 0.25;
    balcony(block, side, vip, deck);
    const handrail=modelKit(block,point);
    for(const d of [.57,2.23]){
      const rail=(k,h)=>[north?vip-(11.5-k)*.35:vip+16+(11.5-k)*.35,deck+(k+1)*3.14/12+h,d];
      for(const k of [0,3,6,9,11])handrail.beam(steel,rail(k,0),rail(k,1.01),.043);
      for(const h of [.52,1.02])handrail.beam(h>.9?ivory:steel,rail(0,h),rail(11,h),.06);
    }
    box(stone, vip - 0.2, vip + 16.2, bottom, deck, 0.32, 7);
    for (let k = 0; k < 12; k++) {
      const x = north ? vip - (12 - k) * 0.35 : vip + 16 + (11 - k) * 0.35;
      box(zinc, x, x + 0.35, bottom, deck + (k + 1) * 3.14 / 12, 0.46, 2.35);
    }
    for (const x of [18, 31, w - 31, w - 18]) pier(block, point(x, base, 2.45), bottom, soffit, 0.37, 0.28, cream);
  }
  const court = bay(block, ring[0], ring[1]);
  court.box(0xb98b5c, 16, court.length - 16, bottom, base + 1.52, 15, 39);
  // Expose the frame beneath the hipped skin. Only the middle trusses span
  // the full section. End frames taper to follow the hips.
  for(let i=-4;i<=4;i++){
    const station=court.length/2+i*7.6;
    const peak=Math.min(1,(Math.min(station,court.length-station)-.4)/(court.length*.3));
    gymFrame(modelKit(block,(x,y,z)=>court.point(station+z,
      base+8.5+(y-8.7)*peak,26.9+x)));
  }
  gymLining(modelKit(block,(x,y,z)=>court.point(court.length/2+z,base+y,26.9+x)));
  hip(block, ring, soffit + 1.65, 11.5, 0, true);
}

export function flagships({ block, building, ring, axis, floor, bottom, ground, group, roof, facade }) {
  if (building.id === 'b-191787027') administration(block, ring, bottom, ground);
  else if (building.id === 'b-191787031') gymnasium(block, ring, bottom, ground);
  else return false;
  return true;
}
