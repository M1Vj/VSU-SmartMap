import { alumniWall } from './alumni.js';

// Edge numbers refer to the CCW survey rings in buildings.js. The three
// cottages face southwest. Other entrances and dimensions are estimates.
const cream = 0xfff1ce, white = 0xfffcf0, butter = 0xf7df98, sand = 0xe0bc87;
const green = 0x256046, blue = 0x70bada, brick = 0x984932, red = 0xb4402d;
const iron = 0x283339, silver = 0xc7ced0, stone = 0xb8b2a3, dark = 0x182628;
const plans = new Map([
  ['b-360085705', { front: 6, cottage: true }], // Daisy
  ['BOUGAIN', { front: 7, cottage: true }],
  ['CAMIA', { front: 14, cottage: true }],
  ['COCONUT', { front: 10, wall: white, trim: blue }],
  ['ZEAMAYS', { front: 10, garden: true }],
  ['CATTLEYA', { front: 6, stair: 7, wall: butter, trim: white }],
  ['EVERL', { front: 0, stair: 3, wall: butter }],
  ['CALACH', { front: 2, stair: 1, wall: butter }],
  ['BANAH', { front: 2, wall: sand, trim: green }],
  ['DAHLIA', { front: 14, twin: true }],
  ['b-360085706', { front: 10, alumni: true, wall: 0xe5ac56 }],
  ['b-360101458', { front: 3, extension: true, trim: brick }],
  ['b-360440990', { front: 11, vifard: true, wall: white, trim: red }],
]);

// Left to right as seen from the street. Recess stairs, gardens and posts
// inside the collision boundary at depth zero. Only eaves reach over the path.
function elevation({ block, floor }, a, b) {
  const width = a.distanceTo(b), u = a.clone().sub(b).normalize();
  const at = (x, y, d) => [b.x + u.x*x - u.y*d, floor+y, b.y + u.y*x + u.x*d];
  function shape(color, points, front, back) {
    const face = points.map(([x,y]) => at(x,y,front));
    block.face(color, ...face);
    if (back === undefined) return;
    const rear = points.map(([x,y]) => at(x,y,back));
    for (const [i, p] of face.entries()) {
      block.face(color, rear.at(i-1), rear[i], p, face.at(i-1));
    }
    block.face(color, ...rear.reverse());
  }
  function rect(color, l, r, lo, hi, front = 0, back) {
    shape(color, [[l,lo],[r,lo],[r,hi],[l,hi]], front, back);
  }
  return { block, width, at, shape, rect };
}

function openings({ width, rect }, plan, y, d, entry) {
  const ribbon = plan.stair !== undefined;
  const count = entry ? 2 * Math.floor(width / 6.8) + 1 : Math.floor(width / 2.8);
  const frame = plan.trim ?? (ribbon ? cream : 0x816042);
  for (let i = 0; i < count; i++) {
    const door = entry && i === (count-1)/2;
    const x = (i+.5)*width/count, half = door ? .89 : Math.min(1.9, width/count*(ribbon ? .445 : .345));
    const l = x-half, r = x+half, low = door ? y : y+.92, high = y+2.61;
    rect(frame, l-.09, r+.09, low-.08, high+.1, d+.04);
    rect(door ? 0x493828 : plan.vifard ? 0x596967 : dark, l, r, low, high, d+.065);
    if (door) {
      rect(0x537175, l+.1, r-.1, y+.88, high-.12, d+.08);
      rect(frame, x-.04, x+.04, low, high, d+.105);
      rect(silver, x+.12, x+.16, y+.92, y+1.28, d+.12);
      continue;
    }
    for (let j = 1; j < 8; j++) {
      const h = low + (high-low)*j/8;
      rect(plan.vifard ? iron : 0x526361, l, r, h-.026, h+.026, d+.085);
    }
    const panes = plan.vifard ? 9 : ribbon ? 4 : 2;
    for (let j = 1; j < panes; j++) {
      const p = l + (r-l)*j/panes;
      rect(plan.vifard ? 0x101616 : frame, p-.029, p+.029, low, high, d+.1);
    }
    rect(frame, l-.12, r+.12, low-.13, low-.04, d+.17, d);
  }
}

function rail({ rect }, l, r, y, color, d) {
  const n = Math.ceil((r-l)/1.25);
  for (let i = 0; i <= n; i++) {
    const x = l+(r-l)*i/n;
    rect(color, x-.027, x+.027, y, y+1, d, d-.055);
  }
  for (const h of [.32, .63, .96]) rect(color, l, r, y+h, y+h+.048, d+.025, d-.05);
}

function flight({ rect, shape }, start, end, rise) {
  const n = Math.ceil(rise/.19), run = (end-start)/n;
  for (let i = 0; i < n; i++) {
    const a = start+i*run, b = a+run, y = rise*i/n;
    rect(stone, Math.min(a,b), Math.max(a,b), y-.22, y+rise/n, -.07, -1.53);
    if (!(i%3)) rect(iron, a-.028, a+.028, y, y+1, -.025, -.08);
  }
  const slope = (color, lo, hi, depth) => {
    const pts = [[start,lo],[end,rise+lo],[end,rise+hi],[start,hi]];
    shape(color, start < end ? pts : pts.reverse(), depth, depth-.08);
  };
  slope(stone, -.31, .04, -.05);
  slope(iron, .92, 1, 0);
}

// Offset vent onto the vertical face of the roof helper's 55 cm gable eave.
function vent({ rect, width }, y, d) {
  const x = width/2;
  rect(cream, x-.48, x+.48, y-.48, y+.48, d, d-.09);
  rect(dark, x-.39, x+.39, y-.39, y+.39, d+.02);
  for (let j = -2; j <= 2; j++) rect(iron, x-.39, x+.39, y+j*.13, y+j*.13+.04, d+.04);
}

function awning({ block, at, rect }, l, r, y, paint, post) {
  const sheet = (a,b,h,color) => {
    const face = [at(a,h,-1.8), at(a,h-.56,.89), at(b,h-.56,.89), at(b,h,-1.8)];
    block.sheet(color, ...face);
    block.sheet(color, ...face.reverse());
  };
  sheet(l,r,y,paint);
  for (let x = l+.13; x < r-.04; x += .24) sheet(x,x+.037,y+.024,paint === green ? 0x518162 : 0xe58858);
  rect(paint, l, r, y-.69, y-.55, .91, .78);
  for (const x of [l+.4,r-.4]) {
    rect(post, x-.055, x+.055, -.25, y-.36, .025, -.1);
    rect(post, x-.045, x+.045, y-.65, y-.56, .81, -.13);
    for (const dir of [-1,1]) {
      const brace = [at(x,y-1.26,0), at(x,y-1.12,0), at(x,y-.61,dir*.77), at(x,y-.61,dir*.63)];
      block.face(post, ...brace);
      block.face(post, ...brace.reverse());
    }
  }
}

function cottagePorch(side, base) {
  const { width, rect, shape } = side, x = width/2;
  awning(side, .14, width-.14, base+3.15, green, iron);
  rect(stone, .22, width-.22, -.28, base, -1.11, -1.8);
  for (let i = 0; i < 4; i++) {
    rect(stone, x-1.28, x+1.28, -.28, base*(i+1)/4, .05-i*.29, -.24-i*.29);
  }
  for (const [l,r] of [[.25,x-1.28],[x+1.28,width-.25]]) {
    rect(stone, l, r, -.45, base, .04, -1.11);
    rail(side, l, r, base, iron, -.08);
  }
  // Clip the wire diagonals to a square gate at the head of the steps.
  for (const p of [x-.94,x,x+.94]) rect(iron, p-.032, p+.032, base, base+1.88, -1.02, -1.08);
  for (const h of [0,1.82]) rect(iron, x-.96, x+.96, base+h, base+h+.06, -1.01, -1.09);
  for (let j = -6; j <= 6; j++) {
    const a = Math.max(0,j*.26), b = Math.min(1.86,1.86+j*.26);
    for (const sign of [-1,1]) {
      const l = x+sign*(a-.93), r = x+sign*(b-.93), y = base+a-j*.26, z = base+b-j*.26;
      const wire = [[l,y],[r,z],[r,z+.023],[l,y+.023]];
      shape(iron, sign > 0 ? wire : wire.reverse(), -1.04);
    }
  }
  vent(side, 4.5+width*.11, .57);
}

function entrance(side, plan, storey) {
  const { width, rect, shape } = side, x = width/2;
  if (plan.cottage) {
    cottagePorch(side, .72);
  } else if (plan.twin) {
    rect(stone, x-1.42, x+1.42, 0, 3.7, -1.54, -1.8);
    rect(dark, x-1.22, x+1.22, 0, 3.24, -1.51);
    flight(side, .46, x-1.35, storey);
    flight(side, width-.46, x+1.35, storey);
    rect(stone, x-1.35, x+1.35, storey-.3, storey, .06, -1.8);
    rail(side, x-1.35, x+1.35, storey, iron, .01);
    shape(cream, [[0,7.88],[width,7.88],[x,10.55]], .62, -2.3);
    for (const [l,r,a,b] of [[0,x,7.88,10.55],[x,width,10.55,7.88]]) {
      shape(brick, [[l,a],[r,b],[r,b+.2],[l,a+.2]], .73, -2.35);
    }
    vent(side, 9.15, .65);
  } else if (plan.vifard) {
    awning(side, -.26, width+.26, 3.52, 0xbb5636, red);
    for (let j = 0; j < 4; j++) {
      const l = j*.62-.12, r = width-l, h = 4.5+j*.42;
      rect(white, l, r, h-.42, h, .61, -.38);
      rect(red, l-.08, r+.08, h-.11, h+.045, .68, -.46);
    }
  } else if (plan.extension) {
    for (let i = 0; i <= 5; i++) {
      const p = .45+i*(width-.9)/5;
      rect(brick, p-.19, p+.19, -.32, 7.94, .13, -.36);
      rect(cream, p-.25, p+.25, -.4, .62, .16, -.39);
    }
    for (const h of [storey,8]) rect(brick, -.12, width+.12, h-.38, h, .71, -1.86);
    rail(side, .36, width-.36, storey, silver, .04);
  } else if (plan.garden) {
    rect(cream, x-2.6, x+2.6, 2.94, 3.23, .86, -1.8);
    for (const sign of [-1,1]) {
      const p = x+sign*4.65;
      rect(cream, p-2.36, p+2.36, -.6, .56, .07, -1.25);
      rect(0x684029, p-2.25, p+2.25, .56, .63, -.05, -1.12);
      for (let i = -4; i <= 4; i++) {
        const a = p+i*.49;
        rect(i%2 ? 0x558538 : 0x719845, a-.23, a+.23, .63, i%2 ? .94 : 1.14, -.19, -.96);
      }
    }
  } else {
    rect(plan.trim ?? green, x-1.67, x+1.67, 2.86, 3.1, 1.22, 0);
    if (plan.stair !== undefined) {
      rect(cream, x-1.8, x+1.8, storey-.2, storey, .38, 0);
      rail(side, x-1.74, x+1.74, storey, iron, .35);
    }
  }
}

export function cottages(spec) {
  const { building, ring, floor, bottom, roof, block, axis, ground } = spec;
  const plan = plans.get(building.code || building.id);
  if (!plan) return false;
  const { front, wall = cream, stair } = plan;
  const banah = building.code === 'BANAH', camia = building.code === 'CAMIA';
  const levels = building.code === 'COCONUT' ? 1 : building.levels;
  const top = levels === 1 ? 4.5 : 8, base = plan.cottage ? .72 : 0;
  const storey = (top-base)/levels;
  for (const [i,a] of ring.entries()) {
    const side = elevation(spec, a, ring[(i+1)%ring.length]);
    const { width, rect } = side, entry = i === front;
    if (plan.alumni) {
      const grade = (x, d) => {
        const [X,,Z] = side.at(x,0,d);
        return ground(X,Z)-floor;
      };
      alumniWall(side, { front: entry, bottom: bottom-floor, grade });
      continue;
    }
    const recessed = i === stair || (entry && (plan.cottage || plan.twin || plan.extension ||
      plan.vifard || plan.garden));
    const d = recessed ? -1.8 : 0;
    const annex = banah && i >= 5 && i <= 7;
    const high = annex ? storey : camia && i >= 6 && i <= 8 ? 3.55 : top;
    rect(stone, 0, width, bottom-floor, base, d);
    rect(wall, 0, width, base, high, d);
    if (recessed) {
      for (const x of [0,width-.22]) rect(wall, x, x+.22, bottom-floor, high, 0, d);
      rect(stone, 0, width, bottom-floor, 0, -.02, d);
      rect(wall, 0, width, high-.24, high, .01, d);
    }
    if (plan.cottage || stair !== undefined) {
      for (let h = base+.23; h < high-.04; h += .23) rect(0xd5bf92, 0, width, h, h+.021, d+.014);
    }
    if (plan.trim) rect(plan.trim, 0, width, high-.27, high, .06, 0);
    for (let j = 0; j < (annex ? 1 : levels); j++) {
      if (j) rect(banah ? green : cream, 0, width, storey-.19, storey+.09, d+.12, d);
      const door = entry ? !j || plan.twin || stair !== undefined : i === stair && j === 1;
      openings(side, plan, base+j*storey, d, door);
    }
    if (i === stair) {
      const end = width/2-.91;
      flight(side, Math.max(.38,end-6.5), end, storey);
      rect(stone, end, end+1.82, storey-.25, storey, -.04, d);
      rail(side, end, end+1.82, storey, iron, -.02);
    }
    if (entry) entrance(side, plan, storey);
  }

  // Keep Camia's narrow return out of the main ridge span. Banahaw's rear
  // projection carries a lower flat roof with a second wall behind it.
  let main = ring;
  if (camia || banah) {
    const start = camia ? 6 : 5, end = start+3;
    main = ring.filter((_,i) => i <= start || i >= end);
    const low = camia ? 3.55 : storey;
    elevation(spec, ring[start], ring[end]).rect(wall, 0, ring[start].distanceTo(ring[end]), low, top);
    roof(block, ring.slice(start,end+1), axis, floor+low, camia ? 'hip' : 'flat', green, wall);
  }
  const edge = ring[(front+1)%ring.length].clone().sub(ring[front]).normalize();
  const ridge = plan.cottage ? edge.set(-edge.y,edge.x) : axis;
  roof(block, main, ridge, floor+top, banah ? 'flat' : building.roofType,
    plan.vifard ? red : building.roofColor, wall);
  return true;
}
