import * as T from 'three';
import {Block} from './buildings.js';
import {modelKit} from './model-kit.js';
import {circuit} from './festival.js';
import {chapters} from './sketchbook.js';

function notebook({ box }) {
  const pine = 0x215b4b, dark = 0x12392f, gold = 0xcdab62, ink = 0x163e35;
  box(dark, -0.475, 0, 0, 0.15, 1.4, 0.28);
  box(0xe7d9a9, 0.059, 0, 0, 0.92, 1.3, 0.194);
  box(pine, 0.075, 0, 0.117, 0.95, 1.36, 0.05);
  box(0x1a4b3e, 0.075, 0, -0.125, 0.95, 1.36, 0.05);
  for (let i = 0; i < 7; i++) {
    const z2 = -0.079 + i * 0.026;
    box(i % 3 === 0 ? 0xcab889 : 0xf0e2bb, 0.5195, 0, z2, 3e-3, 1.275, 4e-3);
  }
  for (const y of [-0.602, 0.602]) {
    box(gold, 0.481, y, 0.144, 0.105, 0.091, 0.01);
    box(0xf1d18b, 0.481, y + 0.03 * Math.sign(y), 0.148, 0.088, 0.01, 4e-3);
  }
  for (const y of [-0.49, 0, 0.49]) box(0xbfa15b, -0.475, y, 0.141, 0.09, 0.031, 6e-3);
  box(ink, 0.379, 0, 0.144, 0.07, 1.34, 8e-3);
  box(0xeedeb3, 0.045, 0.21, 0.144, 0.545, 0.344, 0.01);
  const z = 0.149;
  for (const [x, y, w, h] of [[-0.135, 0.135, 0.14, 0.016], [-0.074, 0.19, 0.016, 0.108], [0.01, 0.242, 0.182, 0.016],
  [0.094, 0.28, 0.016, 0.079], [0.159, 0.314, 0.146, 0.016]]) box(ink, x, y, z, w, h, 12e-4);
  for (const [x, y] of [[-0.192, 0.135], [-0.074, 0.242], [0.23, 0.314]]) {
    box(0xa67b36, x, y, 0.14965, 0.043, 0.043, 7e-4);
  }
  box(0xd6a34b, 0.19, -0.668, 0.047, 0.061, 0.06, 0.017);
}

function buildArch({ box, beam, face }, jump) {
  const green = 0x146354, dark = 0x103b37, gold = 0xf4c15d;
  const accent = jump ? 0xff9e63 : 0x75d4b1;
  const rect = (c, x, y, z, w, h, d) => box(c, x, y, z, w, h, d);
  for (const s of [-1, 1]) {
    const x = s * 2.48;
    rect(dark, x, 0.1, 0, 0.34, 0.2, 0.7);
    rect(green, x, 1.92, 0, 0.24, 3.64, 0.34);
    rect(gold, x, 0.34, 0, 0.29, 0.16, 0.42);
    rect(gold, x, 3.59, 0, 0.28, 0.13, 0.42);
    rect(accent, x, 2.18, 0.178, 0.085, 1.45, 0.016);
  }
  const n = 10, spring = 3.74;
  const arc = (i, t, z) => {
    const a = Math.PI * i / n;
    return [(2.36 + 0.29 * t) * Math.cos(a), spring + (1.16 + 0.3 * t) * Math.sin(a), z];
  };
  for (let i = 0; i < n; i++) {
    const q = (a, b, z) => [arc(i, a, z), arc(i + 1, a, z), arc(i + 1, b, z), arc(i, b, z)];
    face(dark, ...q(0, 1, -0.17).reverse());
    for (const [a, b, c] of [[0, 0.28, gold], [0.28, 0.85, i % 2 ? green : 0x237968], [0.85, 1, gold]]) face(c, ...q(
    a, b, 0.17));
    for (const [t, c] of [[0, dark], [1, green]]) face(c, arc(i, t, -0.17), arc(i + 1, t, -0.17), arc(i + 1, t, 0.17),
    arc(i, t, 0.17));
  }
  for (const i of [0, n]) face(dark, arc(i, 0, -0.17), arc(i, 1, -0.17), arc(i, 1, 0.17), arc(i, 0, 0.17));
  for (const s of [-1, 1]) {
    const pts = [[0.46, 4.83], [0.8, 4.6], [1.16, 4.45], [1.54, 4.39], [1.85, 4.43]];
    const at = ([x, y]) => [s * x, y, 0.193];
    rect(gold, s * 0.46, 4.86, 0.178, 0.035, 0.1, 0.049);
    rect(gold, s * 1.85, 4.44, 0.178, 0.035, 0.06, 0.049);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x, y] = pts[i], [X, Y] = pts[i + 1];
      beam(gold, at(pts[i]), at(pts[i + 1]), 0.018);
      const x0 = x + 0.045, x1 = X - 0.045, a = y + (Y - y) * (0.045 / (X - x)), b = Y - (Y - y) * (0.045 / (X - x));
      const z = 0.204, m = (x0 + x1) / 2 + 0.025 * s, tip = Math.min(a, b) - 0.255;
      const A = [s * x0, a, z], B = [s * x1, b, z], C = [s * x1, tip, z], D = [s * m, tip + 0.105, z], E = [s * x0,
      tip + 0.02, z];
      const c = i % 2 ? accent : gold;
      face(c, A, B, D);
      face(c, B, C, D);
      face(c, A, D, E);
    }
  }
  rect(dark, 0, 5.045, 0.191, 0.18, 0.13, 0.062);
  face(dark, [0, 5.04, 0.22], [0.29, 4.77, 0.22], [0, 4.48, 0.22], [-0.29, 4.77, 0.22]);
  if (jump) {
    const z = 0.233;
    for (const y of [4.56, 4.72]) {
      face(gold, [-0.18, y + 0.06, z], [0, y + 0.23, z], [0, y + 0.13, z], [-0.18, y - 0.04, z]);
      face(gold, [0, y + 0.23, z], [0.18, y + 0.06, z], [0.18, y - 0.04, z], [0, y + 0.13, z]);
    }
  } else {
    const z = 0.233;
    for (let i = 0; i < 8; i++) {
      const p = (j) => [0.14 * Math.cos(j * Math.PI / 4), 4.77 + 0.14 * Math.sin(j * Math.PI / 4), z];
      face(i % 2 ? gold : accent, [0, 4.77, z], p(i), p(i + 1));
    }
  }
}

// Two versions of the gate share their geometry across the whole course.
export function circuitArches(scene,ground,badge){
  const material=new T.MeshLambertMaterial({vertexColors:true});
  const templates=[false,true].map(jump=>{
    const block=new Block();
    buildArch(modelKit(block,(x,y,z)=>[x,y,z]),jump);
    const mesh=block.mesh(material);
    mesh.castShadow=false;
    return mesh;
  });
  const gates=circuit.map((p,i)=>{
    const prev=circuit.at(i-1),group=new T.Group();
    group.add(templates[Number(p.jump)].clone());
    group.position.set(p.x,ground(p.x,p.z)+.032,p.z);
    group.rotation.y=Math.atan2(prev.x-p.x,prev.z-p.z);
    scene.add(group);
    return group;
  });
  const flag=document.createElement('canvas');flag.width=256;flag.height=100;
  const paint=flag.getContext('2d'),texture=new T.CanvasTexture(flag);
  texture.colorSpace=T.SRGBColorSpace;
  const sign=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true}));
  sign.scale.set(3.4,1.33,1);
  scene.add(sign);
  let current=-1;
  const pageBlock=new Block();
  notebook(modelKit(pageBlock,(x,y,z)=>[x,y,z]));
  const book=pageBlock.mesh(material);
  book.matrixAutoUpdate=true;book.castShadow=false;
  scene.add(book);
  const sun=badge.clone();
  scene.add(sun);
  return (run,time)=>{
    book.visible=run?.kind==='trail'&&!run.reading&&run.stage<chapters.length;
    if(book.visible){
      const at=chapters[run.stage].path[run.next];
      book.position.set(at.x,ground(at.x,at.z)+1.6+.14*Math.sin(3*time),at.z);
      book.rotation.y=1.8*time;
    }
    const next=run?.kind==='circuit'?run.next:-1;
    gates.forEach((g,i)=>g.visible=next>=0&&i===next);
    sign.visible=next>=0;
    if(next>=0&&next!==current){
      current=next;
      paint.clearRect(0,0,256,100);paint.fillStyle='#153939';
      paint.beginPath();paint.roundRect(5,5,246,90,42);paint.fill();
      paint.strokeStyle=circuit[next].jump?'#ff9160':'#fff287';paint.lineWidth=9;paint.stroke();
      paint.fillStyle='white';paint.font='900 54px system-ui';paint.textAlign='center';
      paint.fillText((next+1)+' / '+circuit.length,128,69);
      texture.needsUpdate=true;
      sign.position.copy(gates[next].position);sign.position.y+=5.96;
    }
    sun.visible=next>=0;
    if(sun.visible){
      sun.position.copy(gates[next].position);
      sun.position.y+=(circuit[next].jump?2.65:1.15)+.12*Math.sin(4*time);
      sun.rotation.y=time*2;
    }
  };
}
