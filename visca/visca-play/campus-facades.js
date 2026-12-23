import {modelKit} from './model-kit.js';
import {maboloLetters,vetFront} from './frontages.js';
import {photoFacades} from './photo-facades.js';

// The survey supplies the outline, storeys, eaves and paint. The bays, gallery
// depths and entrance locations are estimates, including on the photo studies.
const lime = 0xfff6dc, sand = 0xd2b486, concrete = 0xaaa696;
const shade = 0x293e40, timber = 0x714830, steel = 0x344747;

// Reverse a CCW edge so metres run left to right from the street. The mapped
// collision plane is d=0. Recess corridors and keep deep projections overhead.
function elevation(block, a, b, ground) {
  const width = a.distanceTo(b);
  const dx = (a.x - b.x) / width, dz = (a.y - b.y) / width;
  const at = (x, y, d = 0) => [b.x + dx * x - dz * d, y, b.y + dz * x + dx * d];
  const grade = (x, d = 0) => ground(b.x + dx * x - dz * d, b.y + dz * x + dx * d);
  function rect(color, l, r, lo, hi, d = 0, back) {
    const p = at(l, lo, d), q = at(r, lo, d), s = at(r, hi, d), t = at(l, hi, d);
    block.face(color, p, q, s, t);
    if (back === undefined) return;
    const u = at(l, lo, back), v = at(r, lo, back), w = at(r, hi, back), z = at(l, hi, back);
    block.face(color, p, t, z, u);
    block.face(color, q, v, w, s);
    block.face(color, t, s, w, z);
    block.face(color, p, u, v, q);
    if (back !== 0) block.face(color, v, u, z, w);
  }
  return { block, width, at, grade, rect };
}

// The photo shows separate white letters on the lawn, not a painted wall.
function maboloName({ width, block, at, grade }) {
  const y=grade(width/2,1.48);
  maboloLetters(modelKit(block,(u,v,d)=>at(width/2+u,y+v,1.48+d)));
}

// Weathered sheet roof on white Y supports, from SmartMap photo 23.
function maboloPorch({ block, at, grade, rect }, x, y) {
  const eave = y + 3.45, peak = eave + 0.98, white = 0xf4f3e9;
  const kit = modelKit(block, at);
  for (const sign of [-1, 1]) {
    const edge = x + sign * 2.55, post = x + sign * 1.84;
    const l = Math.min(x, edge), r = Math.max(x, edge);
    const a = sign < 0 ? eave : peak, b = sign < 0 ? peak : eave;
    for (let i = 0; i < 5; i++) {
      const p = l+(r-l)*i/5, q = l+(r-l)*(i+1)/5, u = a+(b-a)*i/5, v = a+(b-a)*(i+1)/5;
      block.face([0x9fbdb4,0xaec8be,0x8eb0a8][(i*2+(sign>0))%3], at(p,u,0), at(p,u,2.1), at(q,v,2.1), at(q,v,0));
    }
    block.face(0xc9d2c8, at(l,a-0.16,0), at(r,b-0.16,0), at(r,b-0.16,2.1), at(l,a-0.16,2.1));
    block.face(0x86a59c, at(l,a-0.16,2.1), at(r,b-0.16,2.1), at(r,b,2.1), at(l,a,2.1));
    const fascia = [at(edge,eave-0.16,0), at(edge,eave,0), at(edge,eave,2.1), at(edge,eave-0.16,2.1)];
    block.face(0x86a59c, ...(sign < 0 ? fascia.reverse() : fascia));
    rect(white, post-0.11, post+0.11, grade(post,1.75)-0.2, y+2.3, 1.86, 1.64);
    for (const s of [-1, 1]) kit.beam(white, [post,y+2.22,1.75], [post+s*0.62,eave-0.2,1.75], 0.16);
    rect(white, post-0.07, post+0.07, eave-0.3, eave-0.16, 1.98, 0);
  }
  block.face(lime, at(x-2.55,eave-0.16,2.05), at(x+2.55,eave-0.16,2.05), at(x,peak-0.16,2.05));
  rect(white, x-2.55, x+2.55, eave-0.25, eave-0.14, 2.1, 1.91);
}

// cvm.vsu.edu.ph/about/ — three banks of dark-framed glazing above a solid
// concrete spandrel. The deep triangular supports stop above the walkway.
function veterinary({block,width,at,grade,rect},bottom,top,wall){
  const base=grade(width/2)+.08;
  rect(wall,0,width,bottom,top);
  const scale=(top-base)/8.5;
  vetFront(modelKit(block,(u,y,d)=>at(width*(.5+u/16.5),base+y*scale,d)));
  const mid=width*.5;
  rect(shade,mid-1.46,mid+1.46,base,base+2.88*scale,.015);
  for(const s of [-1,1]){
    const x=mid+s*.72;
    rect(0x3a5a5d,x-.67,x+.67,base+.08,base+2.79*scale,.045);
    rect(lime,x-.69*s-.025,x-.69*s+.025,base+.78,base+1.4,.11,.05);
  }
}

function gallery({ block, width, at, rect }, y, high, bays, paint, dorm) {
  const l = 0.24, r = width - l, back = -0.94;
  rect(shade, l, r, y, high, back);
  rect(lime, 0, l, y, high);
  rect(lime, r, width, y, high);
  block.face(sand, at(l,y,back), at(l,high,back), at(l,high), at(l,y));
  block.face(sand, at(r,y), at(r,high), at(r,high,back), at(r,y,back));
  block.face(concrete, at(l,y), at(r,y), at(r,y,back), at(l,y,back));
  block.face(lime, at(l,high,back), at(r,high,back), at(r,high), at(l,high));
  rect(lime, 0, width, y-0.18, y+0.1, 0.16, 0);
  rect(dorm ? paint : sand, l, r, y+0.1, y+(dorm ? 0.44 : 0.81), 0.01, -0.12);
  rect(paint, l, r, y+1.03, y+1.14, 0.06, -0.14);
  const pitch = width / bays;
  for (let i = 0; i < bays; i++) {
    if (i) rect(lime, i*pitch-0.13, i*pitch+0.13, y+0.1, high, 0.09, -0.19);
    if (dorm) {
      for (let j = -2; j <= 2; j++) {
        const p = (i + 0.5 + j / 6) * pitch;
        rect(steel, p-0.033, p+0.033, y+0.44, y+1.03, 0.02);
      }
    }
  }
}

// Narrow classroom wing ends get a screened opening instead of another
// full-width ribbon of glass. The dark backing suggests gaps between fins.
function screen(rect, width, y, high) {
  const l = width * 0.22, r = width - l;
  rect(shade, l, r, y+0.68, high-0.48, 0.045);
  for (let k = 0; k <= 5; k++) {
    const x = l + k * (r-l) / 5;
    rect(lime, x-0.085, x+0.085, y+0.68, high-0.48, 0.24, 0.045);
  }
  rect(sand, l-0.12, r+0.12, y+0.55, y+0.68, 0.26, 0);
}

export function campusFacades({ building, ring, block, axis, floor, bottom, ground, roof }) {
  const { category, code, levels, height, wallColor: wall, roofColor, roofType } = building;
  const photo = photoFacades[building.id], paint = photo?.accent ?? roofColor;
  const dorm = category === 'dormitory';
  if (!dorm && category !== 'academic') return false;
  const lengths = ring.map((a, i) => a.distanceTo(ring[(i+1) % ring.length]));
  const longest = lengths.indexOf(Math.max(...lengths));
  const entry = photo?.edge ?? (code === 'MABOLO' ? 5 : code === 'CVM' ? 15 : longest);
  const cottage = dorm && levels === 1, top = floor + height;
  for (const [i, a] of ring.entries()) {
    const side = elevation(block, a, ring[(i+1) % ring.length], ground);
    const { width, grade, rect } = side;
    if (code === 'CVM' && i === entry) {
      veterinary(side, bottom, top, wall);
      continue;
    }
    if (photo && i === entry) {
      photo.draw(side, { floor, bottom, top, storey: height/levels, wall });
      continue;
    }
    // Step the visible base between wings on the steep upper campus. Roof
    // heights stay continuous. Doors meet the local path even below the plinth.
    const base = Math.max(floor-4, Math.min(floor, grade(width/2)+0.2));
    const storey = (top-base) / levels;
    const corridor = levels > 1 && (i === entry || width >= (dorm ? 13 : 21) || code === 'MABOLO' && (i===3||i===4));
    const bays = Math.floor(width / (cottage ? 3.1 : dorm ? 3.65 : 4.25));
    rect(concrete, 0, width, bottom, base);
    rect(wall, 0, width, base, corridor ? base+storey : top);
    rect(cottage ? timber : paint, 0, width, base, base+0.42, 0.025);
    if (!bays) continue;
    const pitch = width / bays;
    for (let level = 0; level < levels; level++) {
      const y = base + level * storey, high = y+storey;
      const open = level > 0 && corridor;
      if (open) gallery(side, y, high, bays, paint, dorm);
      else if (level) rect(lime, 0, width, y-0.16, y+0.09, 0.17, 0);
      if (!dorm && bays === 1 && i !== entry) {
        screen(rect, width, y, high);
        continue;
      }
      const d = open ? -0.9 : 0.055;
      for (let j = 0; j < bays; j++) {
        const x = (j+0.5) * pitch;
        const door = !level && i === entry && j === Math.floor(bays/2);
        const half = door ? 1.06 : pitch * (dorm ? 0.31 : 0.39);
        const l = x-half, r = x+half;
        const sign = code === 'MABOLO' && i === 3 && !level;
        const sill = door ? grade(x)+0.1 : y+(sign ? 1.46 : 0.94);
        const head = door ? sill+2.84 : Math.min(high-0.58, y+3.24);
        rect(cottage ? timber : lime, l-0.1, r+0.1, sill-0.09, head+0.1, d);
        rect(door ? shade : dorm ? 0x416364 : 0x416370, l, r, sill, head, d+0.025);
        rect(door ? timber : 0x84aaa8, l, r, head-0.41, head, d+0.05);
        rect(door ? lime : steel, x-0.05, x+0.05, sill, head, d+0.075);
        if (door) {
          if (code === 'MABOLO') maboloPorch(side, x, sill);
          else {
            const reach = cottage ? 1.15 : 1.64;
            const uphill = Math.max(grade(l-0.4, reach), grade(r+0.4, reach));
            const canopy = Math.max(head+0.15, uphill+2.7);
            rect(paint, l-0.4, r+0.4, canopy, canopy+0.21, reach, 0);
          }
        } else if (dorm && !open) {
          for (let k = 1; k <= 3; k++) {
            const h = sill + k * (head-sill-0.41) / 4;
            rect(cottage ? timber : sand, l, r, h-0.036, h+0.036, d+0.065);
          }
        } else if (!dorm && !open && j) {
          const p = j*pitch;
          rect(lime, p-0.115, p+0.115, y, high, 0.26, 0);
        }
      }
    }
    if (code === 'MABOLO' && (i===3||i===5)) {
      // Deep shaded veranda, a pale screen below the openings and a projecting fascia.
      rect(0x16473f,0,width,base+storey-.33,base+storey-.12,1.38,.03);
      rect(0xeee3c9,0,width,base+storey-.12,base+storey+.06,1.42,.03);
      for(let j=0;j<=bays;j++){
        const left=Math.max(0,pitch*j-.12),right=Math.min(width,pitch*j+.12);
        rect(0x196752,left,right,base,base+storey-.22,1.18,.94);
        if(j<bays&&(i===3||j!==Math.floor(bays/2))){
          rect(0xf0e8c5,right,(j+1)*pitch-.12,base,base+.96,1.08,.90);
          rect(0x246e5b,right,(j+1)*pitch-.12,base+.96,base+1.04,1.13,.85);
        }
      }
      if(i===3)maboloName(side);
    }
  }
  roof(block, ring, axis, top, roofType, photo?.roof ?? roofColor, wall);
  return true;
}
