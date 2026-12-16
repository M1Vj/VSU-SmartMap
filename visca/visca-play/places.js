import * as THREE from 'three';
import { getCoastlineX, VSU_LANDMARKS } from '../campus-3d-command/vsu_campus_data.js';
import { stops } from './activities.js';
import { canStand } from './motion.js';

const { PI, sin, cos } = Math;
const cream = 0xfff4cd, ink = 0x193751, jade = 0x0b927e, lime = 0x90d938;
const coral = 0xff5241, pink = 0xff8f9d, honey = 0xffaf18, lemon = 0xffdf58;
const blue = 0x2974ca, pool = 0x25d2e9, foam = 0xb9fffa, violet = 0x7751c6;

// Each model faces local +Z. Batch all its pieces by shape, including the
// differently coloured ones, so a whole flower bed costs one sphere draw.
const box = new THREE.BoxGeometry();
const ball = new THREE.SphereGeometry(1, 16, 10);
const drum = new THREE.CylinderGeometry(1, 1, 1, 32);
const hoop = new THREE.TorusGeometry(1, .09, 8, 36);
const cone = new THREE.CylinderGeometry(.2, 1, 1, 12);
const panel = new THREE.ConeGeometry(1, 1, 3, 1, false, 0, PI / 6);
const paint = new THREE.MeshLambertMaterial();

function model(parent, draw) {
  const group = new THREE.Group(), batches = new Map(), part = new THREE.Object3D();
  parent.add(group);
  function add(shape, color, x, y, z, w, h, d, roll = 0, yaw = 0, pitch = 0) {
    part.position.set(x, y, z);
    part.rotation.set(pitch, yaw, roll, 'YXZ');
    part.scale.set(w, h, d);
    part.updateMatrix();
    if (!batches.has(shape)) batches.set(shape, []);
    batches.get(shape).push([part.matrix.clone(), color]);
  }
  draw(add);
  for (const [shape, parts] of batches) {
    const mesh = new THREE.InstancedMesh(shape, paint, parts.length);
    parts.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function finish(add) {
  for (const side of [-1, 1]) {
    const x = side * 4.3;
    add(drum, ink, x, .12, 0, .64, .85, .64);
    add(drum, coral, x, 2.46, 0, .28, 4.6, .28);
    for (const y of [1, 1.52, 4.54]) add(drum, cream, x, y, 0, .29, .26, .29);
    add(ball, honey, x, 5.52, 0, .38, .38, .38);
    for (let i = 0; i < 3; i++) {
      const z = 2.3 + i * 2.1, cx = side * (3.75 + .24 * i);
      add(box, coral, cx, .07, z, .8, .36, .8);
      add(cone, coral, cx, .73, z, .36, 1, .36);
      add(drum, cream, cx, .75, z, .23, .2, .23);
    }
  }
  add(box, honey, 0, 4.86, 0, 8.74, 1.14, .5);
  for (let i = 0; i < 18; i++) for (let j = 0; j < 2; j++) {
    add(box, (i + j) % 2 ? cream : ink, (i - 8.5) * .45, 4.63 + j * .45, .01, .45, .45, .55);
  }
  for (let i = -4; i <= 4; i++) {
    add(cone, [blue, honey, coral][(i + 4) % 3], i * .91, 3.92, 0, .4, .8, .11, PI);
  }
}

function podium(add) {
  for (const [x, h, color] of [[-1.52, 1.02, blue], [0, 1.5, coral], [1.52, .74, jade]]) {
    add(box, color, x, h / 2 - .12, 0, 1.5, h + .24, 1.65);
    add(box, cream, x, h, 0, 1.52, .15, 1.7);
  }
  for (const side of [-1, 1]) add(box, blue, side * .42, 3.77, 0, .57, 1.7, .19, -side * .48);
  add(drum, honey, 0, 2.58, 0, 1.04, .38, 1.04, 0, 0, PI / 2);
  add(hoop, lemon, 0, 2.58, .2, .85, .85, .85);
  add(box, cream, 0, 2.6, .23, .28, 1.09, .11);
  add(box, cream, -.18, 2.92, .23, .46, .24, .11, .58);
  add(box, cream, 0, 2.08, .23, .78, .21, .11);
}

function parasol(add, color) {
  add(drum, cream, 0, 1.52, 0, .1, 3.65, .1);
  add(drum, honey, 0, .16, 0, .38, .54, .38);
  for (let i = 0; i < 12; i++) {
    const a = i * PI / 6, stripe = i % 2 ? cream : color;
    add(panel, stripe, 0, 3.32, 0, 2.2, 1.14, 2.2, 0, a);
    add(ball, stripe, 2.08 * sin(a + PI / 12), 2.75, 2.08 * cos(a + PI / 12),
      .58, .26, .16, 0, a + PI / 12);
  }
  add(ball, honey, 0, 3.94, 0, .18, .18, .18);
  add(ball, coral, .93, .35, .53, .49, .49, .49);
  add(drum, cream, .93, .35, .53, .5, .17, .5, -.42);
}

function banca(add) {
  add(ball, blue, 0, .22, 0, 4.78, .76, 1);
  add(ball, honey, 0, .64, 0, 4.81, .46, 1.05);
  add(ball, coral, 0, .87, 0, 4.42, .31, .97);
  for (const side of [-1, 1]) {
    add(ball, jade, 0, .12, side * 2.52, 3.91, .22, .23);
    add(drum, cream, side * 2.25, .59, 0, .1, 5.27, .1, 0, 0, PI / 2);
    add(drum, cream, side * 1.74, 1.78, 0, .09, 1.91, .09);
    add(ball, coral, side * 4.31, .84, 0, .86, .22, .36, side * .58);
    for (const z of [-2.52, 2.52]) add(drum, honey, side * 2.25, .39, z, .15, .57, .15);
  }
  for (let i = -3; i <= 3; i++) add(box, i % 2 ? pool : cream, .61 * i, 2.72, 0, .61, .22, 2.14);
  add(drum, ink, 0, 3.41, 0, .06, 1.4, .06);
  add(cone, coral, .72, 3.76, 0, .38, 1.43, .1, -PI / 2);
}

function fountain(add) {
  // The real roundabout has a shallow ivory pool and a mushroom-shaped canopy.
  const rim=0xe6decb, bronze=0x645231;
  add(drum,0x8b8376,0,.04,0,3.15,.19,3.15);
  add(drum,rim,0,.47,0,2.35,.88,2.35);
  add(drum,0x9d9a87,0,.87,0,2.42,.07,2.42);
  add(drum,rim,0,.96,0,2.44,.12,2.44);
  add(drum,0x448d90,0,1.025,0,2.31,.04,2.31);
  add(box,bronze,0,.54,2.355,.46,.54,.035);
  add(cone,0xb99262,0,1.83,0,.45,1.65,.45,-.07);
  add(ball,0xc6a16c,.06,2.23,0,.19,.6,.2);
  add(ball,0x564d43,.07,2.63,0,.97,.12,.97);
  add(cone,0x777268,.07,2.86,0,1,.42,1);
  for(let i=0;i<6;i++){
    const a=i*PI/3, x=sin(a),z=cos(a);
    add(drum,0xa07f52,.86*x,1.23,.86*z,.065,.43,.065);
    add(ball,0xc1a15c,.86*x,1.46,.86*z,.23,.14,.23);
    // Patinated frogs perched on the pool rim, facing the central jet.
    add(ball,bronze,2.26*x,1.18,2.26*z,.17,.15,.35,0,a,.58);
    add(ball,0x837344,2.03*x,1.36,2.03*z,.2,.12,.19,0,a);
    for (const side of [-1,1]) {
      add(ball,bronze,2.34*x+.16*side*z,1.135,2.34*z-.16*side*x,.08,.1,.23,0,a,-.32);
      add(ball,ink,2*x+.095*side*z,1.465,2*z-.095*side*x,.045,.042,.047);
    }
  }
  for(let i=0;i<20;i++){
    const a=i*PI/10;
    if(i%5===0)continue;
    const x=3.52*sin(a), z=3.52*cos(a);
    for(let j=0;j<13;j++){
      const b=2.4*j,lean=.34+.88*(j%5)/5;
      add(cone,j%3?0xc2cc42:0x637835,x+sin(b)*lean*.32,.42,z+cos(b)*lean*.32,.086,.98,.04,0,b,lean);
    }
  }
  for(const s of [-1,1]){
    add(drum,0x343d39,s*3.28,1.23,0,.045,2.52,.045);
    add(cone,0x343d39,s*3.28,.26,0,.15,.55,.15);
    add(drum,cream,s*3.28,2.56,0,.14,.32,.14);
    add(cone,0x343d39,s*3.28,2.78,0,.22,.15,.22);
  }
}

export function buildPlaces(scene, ground) {
  const places = [];
  function site(id, right, ahead, radius, draw) {
    const stop = stops[id];
    const yaw = Math.atan2(stop.arrival.x - stop.x, stop.arrival.z - stop.z);
    const x = stop.x + right * cos(yaw) - ahead * sin(yaw);
    const z = stop.z - right * sin(yaw) - ahead * cos(yaw);
    // Sample the whole pad against the same half-metre building clearance
    // as the player. Never sink a prop into a revised survey footprint.
    for (let dx = -radius; dx <= radius; dx += .4) {
      for (let dz = -radius; dz <= radius; dz += .4) {
        if (dx * dx + dz * dz <= radius * radius && !canStand(x + dx, z + dz)) return;
      }
    }
    const group = model(scene, draw);
    group.name = stop.name;
    group.position.set(x, ground(x, z), z);
    group.rotation.y = yaw;
    places.push(group);
    return group;
  }

  site(2, 0, 10, 8.4, finish);
  site(2, -6, 2, 2.6, podium);
  site(3, 3.6, 3.8, 2.4, add => parasol(add, coral));
  site(3, 8.7, 13.1, 2.4, add => parasol(add, blue));
  const boat = model(scene, banca);
  boat.name = 'Beach Garden banca';
  boat.position.set(getCoastlineX(50) - 7.5, .035, 50);
  boat.rotation.y = -.32;
  boat.children.forEach(mesh => { mesh.castShadow = false; });
  places.push(boat);
  const pin = VSU_LANDMARKS.find(p=>p.id==='frog-fountain');
  const frog = model(scene, fountain);
  frog.name = pin.name;
  frog.position.set(pin.x, ground(pin.x,pin.z), pin.z);
  frog.rotation.y = -Math.PI/2;
  places.push(frog);

  const drops = new THREE.InstancedMesh(ball, paint, 18), drop = new THREE.Object3D();
  for (let i = 0; i < drops.count; i++) drops.setColorAt(i, new THREE.Color(i % 3 ? pool : foam));
  drops.frustumCulled = false;
  frog?.add(drops);
  return {
    update(dt, time, x, z, tour=false) {
      for (const group of places) group.visible = (!tour || group===frog) && Math.hypot(group.position.x - x, group.position.z - z) < 190;
      if (boat.visible) {
        boat.position.y = .035 + .08 * sin(time * 1.6);
        boat.rotation.x = .05 * sin(time * 1.3);
        boat.rotation.z = .029 * cos(time * 1.7);
      }
      if (frog?.visible) {
        for (let i = 0; i < drops.count; i++) {
          const t = (time * 1.2 + (i%6) / 6) % 1;
          const a = Math.floor(i/6)*2*PI/3, r = 1.98 - 1.52*t;
          drop.position.set(r*sin(a),1.38+2.75*t-3.08*t*t,r*cos(a));
          drop.scale.set(.035,.06,.035);
          drop.updateMatrix();
          drops.setMatrixAt(i, drop.matrix);
        }
        drops.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
