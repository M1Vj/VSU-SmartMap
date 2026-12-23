import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {campusRoutes} from './paths.js';
import {structures} from './sites.js';
import {STREETLIGHT_POSTS} from './light-plan.js';
import {canStand,move,PLAYER_RADIUS} from './motion.js';
import {VSU_ZONES} from '../campus-3d-command/vsu_campus_data.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{lowerPoint},{LOWER_EQUIPMENT,buildLowerEquipment}]=
  await Promise.all([import('three'),import('./world.js'),import('./lower-courts.js'),import('./lower-equipment.js')]);
hooks.deregister();

const scene=new T.Scene(),built=buildLowerEquipment(scene,ground),{mesh}=built;
const {position:p,normal:n,color:c}=mesh.geometry.attributes,index=mesh.geometry.index;
// Survey inverse, written out here so a shifted court frame cannot pass.
const uv=(x,z)=>{const a=x+199.2,b=z-145.5;return [.85714*a-.515084*b,.515084*a+.85714*b];};
const points=Array.from({length:p.count},(_,i)=>{
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),[u,v]=uv(x,z);
  return {x,y,z,u,v,h:y-ground(x,z)};
});
const painted=hex=>{
  const want=new T.Color(hex);
  return points.filter((_,i)=>Math.abs(c.getX(i)-want.r)+Math.abs(c.getY(i)-want.g)+Math.abs(c.getZ(i)-want.b)<1e-5);
};
const range=(list,key)=>[Math.min(...list.map(q=>q[key])),Math.max(...list.map(q=>q[key]))];
const near=(a,b,e,label)=>assert.ok(Math.abs(a-b)<=e,`${label}: ${a} is not ${b}`);
const inside=(pts,x,z)=>pts.reduce((r,[a,b],i)=>{
  const [d,e]=pts[(i+pts.length-1)%pts.length];
  return (b>z)!==(e>z)&&x<(d-a)*(z-b)/(e-b)+a?!r:r;
},false);
const segment=(x,z,[a,b],[d,e])=>{
  const u=d-a,v=e-b,t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v)));
  return Math.hypot(x-a-t*u,z-b-t*v);
};

test('fixtures use the surveyed court frame',()=>{
  for(const [u,v] of [[0,0],[1.3,36.3],[-34.2,87]]){
    const [x,z]=lowerPoint(u,v);
    near(x,-199.2+.85714*u+.515084*v,.002,'x');
    near(z,145.5-.515084*u+.85714*v,.002,'z');
  }
});

test('fixtures stand at the measured court centers',()=>{
  const want={basketball:[[1.3,36.3],[18.3,36.3]],volleyball:[[-1,7.5],[21.8,7.5]],tennis:[[-24.55,33],[-24.55,70]]};
  for(const [kind,centers] of Object.entries(want)){
    assert.equal(LOWER_EQUIPMENT[kind].length,2);
    centers.forEach(([u,v],i)=>{near(LOWER_EQUIPMENT[kind][i].u,u,.06,kind);near(LOWER_EQUIPMENT[kind][i].v,v,.06,kind);});
  }
});

test('four complete hoops face each other over the keys',()=>{
  const rims=painted(0xb9573a),boards=painted(0xf1f0e8);
  for(const court of LOWER_EQUIPMENT.basketball)for(const end of [-1,1]){
    const mine=q=>Math.abs(q.u-court.u)<2&&(q.v-court.v)*end>0;
    const ring=rims.filter(q=>mine(q)&&Math.abs(q.v-court.v)<court.half-1.33);
    const board=boards.filter(mine),line=court.v+end*court.half;
    const [v0,v1]=range(ring,'v'),[u0,u1]=range(ring,'u');
    near((v0+v1)/2,line-end*1.575,.03,'ring reach');
    near((u0+u1)/2,court.u,.02,'ring center');
    // The bracket is 9 cm wide. Measure height on the ring beside it.
    const base=ground(...lowerPoint(court.u,line)),[y0,y1]=range(ring.filter(q=>Math.abs(q.u-court.u)>.1),'y');
    near((y0+y1)/2-base,3.05,.005,'ring height');
    const [b0,b1]=range(board,'u'),[t0,t1]=range(board,'y');
    near(b1-b0,1.8,.01,'board width');
    near(t1-t0,1.05,.01,'board height');
    const steel=painted(0xe4e4da).filter(mine);
    const foot=steel.filter(q=>q.h<.1),tip=steel.filter(q=>Math.abs(q.v-(line-end*1.08))<.1);
    assert.ok(foot.length&&foot.every(q=>(q.v-line)*end>1),'feet stay outside the baseline');
    assert.ok(Math.min(...foot.map(q=>q.h))<0,'feet meet the ground');
    const span=list=>{const [a,b]=range(list,'u');return b-a;};
    assert.ok(tip.length&&span(tip)<span(foot)*.5,'lattice tapers toward the key');
    assert.ok(steel.every(q=>q.v>20.7&&q.v<52),'standard stays on its pad');
  }
});

test('nets cross the measured centers between grounded green posts',()=>{
  const posts=painted(0x3f6f50),tapes=painted(0xe3e2d6);
  for(const court of [...LOWER_EQUIPMENT.volleyball,...LOWER_EQUIPMENT.tennis]){
    const mine=q=>Math.abs(q.v-court.v)<.1&&Math.abs(q.u-court.u)<court.reach+.2;
    const stand=posts.filter(mine),net=tapes.filter(mine);
    assert.equal(stand.length,40,'two posts');
    assert.ok(stand.some(q=>q.u<court.u&&q.h<0)&&stand.some(q=>q.u>court.u&&q.h<0),'both posts reach the soil');
    const [u0,u1]=range(net,'u');
    near(u1-u0,2*court.reach,.02,'net span');
    const base=ground(...lowerPoint(court.u,court.v));
    near(range(net,'y')[1]-base,court.top,.01,'net top');
    const middle=net.filter(q=>Math.abs(q.u-court.u)<.05);
    near(range(middle,'y')[1]-base,court.top-court.sag,.01,'net middle');
  }
  const [a,b]=LOWER_EQUIPMENT.volleyball;
  assert.ok(a.u-a.reach>-7.7&&a.u+a.reach<4.7&&b.u-b.reach>15.1&&b.u+b.reach<27.3,'posts stand on their slabs');
});

test('tennis rails follow the pads and leave walkable gaps',()=>{
  const rail=painted(0x414944);
  for(const q of rail){
    const edge=Math.min(Math.abs(q.u+34.2),Math.abs(q.u+14.9),Math.abs(q.v-14),Math.abs(q.v-87));
    assert.ok(edge<.06&&q.u>-34.3&&q.u<-14.8&&q.v>13.9&&q.v<87.1,`rail strays to ${q.u},${q.v}`);
    assert.ok(q.h<1.25);
  }
  for(const [u,v] of [[-14.9,22.2],[-14.9,62.2],[-34.2,52]]){
    assert.ok(rail.every(q=>Math.hypot(q.u-u,q.v-v)>1.1),`entry at ${u},${v} is blocked`);
  }
  for(const [a,b] of LOWER_EQUIPMENT.rail.runs)for(const [u,v] of [a,b]){
    assert.ok(rail.some(q=>Math.hypot(q.u-u,q.v-v)<.06&&q.h<0),'run ends on a post');
  }
});

test('the shared rail plan brings no render code into walking',()=>{
  const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
  assert.ok(!/^\s*import\b/m.test(read('lower-plan.js')),'the plan is plain data');
  for(const name of ["'three'","'./lower-courts.js'","'./lower-equipment.js'"])
    assert.ok(!read('sites.js').includes(name),`sites.js imports ${name}`);
});

test('walkers stop at the tennis rails and pass through every entry',()=>{
  for(const [u,v] of [[-14.9,40],[-34.2,40]])assert.equal(canStand(...lowerPoint(u,v)),false,`rail at ${u},${v} can be walked through`);
  for(const [[a,b],[d,e]] of LOWER_EQUIPMENT.rail.runs){
    const n=Math.ceil(Math.hypot(d-a,e-b)/.25);
    for(let i=0;i<=n;i++){
      const u=a+(d-a)*i/n,v=b+(e-b)*i/n;
      assert.equal(canStand(...lowerPoint(u,v)),false,`rail open at ${u},${v}`);
    }
  }
  const walk=(from,to)=>{
    const [x,z]=lowerPoint(...from),[tx,tz]=lowerPoint(...to),far=Math.hypot(tx-x,tz-z);
    const player={x,z,vx:0,vz:0,yaw:0};
    for(let i=0;i<180;i++)move(player,{x:(tx-x)/far,z:(tz-z)/far},1/60);
    return uv(player.x,player.z);
  };
  for(const [u,v,side] of [[-14.9,22.2,1],[-14.9,62.2,1],[-34.2,52,-1]]){
    for(const d of [-1.5,-1,-.5,0,.5,1,1.5])assert.ok(canStand(...lowerPoint(u+d,v)),`entry at ${u},${v} is shut`);
    assert.ok((walk([u+side*2,v],[u-side*2,v])[0]-u)*side<-1,`cannot enter at ${u},${v}`);
    assert.ok((walk([u+side*2,v+8],[u-side*2,v+8])[0]-u)*side>PLAYER_RADIUS,`walked through the rail beside ${u},${v}`);
  }
});

test('every fixture stays in the sports zone and clear of routes, buildings and lamps',t=>{
  const zone=VSU_ZONES.find(z=>z.id==='z-191787036');
  let route=Infinity,wall=Infinity;
  for(const {x,z} of points){
    assert.ok(inside(zone.pts,x,z),`outside the zone at ${x},${z}`);
    for(const r of campusRoutes)for(let i=1;i<r.pts.length;i++)route=Math.min(route,segment(x,z,r.pts[i-1],r.pts[i])-(r.width||2.5)/2);
  }
  for(const b of structures){
    if(!(b.pts?.length>2)||!b.pts.some(([x,z])=>Math.hypot(x+175,z-190)<110))continue;
    for(const {x,z} of points){
      assert.ok(!inside(b.pts,x,z),`${b.id} contains a fixture`);
      b.pts.forEach((q,i)=>{wall=Math.min(wall,segment(x,z,q,b.pts[(i+1)%b.pts.length]));});
    }
  }
  for(const l of STREETLIGHT_POSTS)assert.ok(points.every(q=>Math.hypot(q.x-l.x,q.z-l.z)>1));
  t.diagnostic(`nearest route edge ${route.toFixed(2)} m, building ${wall.toFixed(2)} m`);
  assert.ok(route>.5&&wall>.3);
});

test('one indexed mesh is cheap, solid, deterministic and disposable',t=>{
  const a=new T.Vector3(),b=new T.Vector3(),d=new T.Vector3();
  assert.equal(mesh.name,'Lower courts structures');
  assert.equal(scene.children.length,1);
  assert.equal(mesh.geometry.groups.length,0);
  assert.equal(mesh.material.side,T.FrontSide);
  assert.ok(index.count>=3000&&index.count/3<=7000);
  assert.ok(mesh.frustumCulled&&mesh.geometry.boundingSphere.radius<60);
  for(const list of [p,n,c])assert.ok(list.array.every(Number.isFinite));
  for(let i=0;i<index.count;i+=3){
    const [j,k,l]=[0,1,2].map(q=>index.getX(i+q));
    a.fromBufferAttribute(p,j);b.fromBufferAttribute(p,k).sub(a);d.fromBufferAttribute(p,l).sub(a);
    assert.ok(b.cross(d).length()>1e-6,`empty triangle ${i/3}`);
  }
  // Board fronts must be lit from the court, not from behind.
  const want=new T.Color(0xf1f0e8);
  let toward=0;
  for(let i=0;i<p.count;i++)if(Math.abs(c.getX(i)-want.r)+Math.abs(c.getZ(i)-want.b)<1e-5){
    const q=points[i],court=LOWER_EQUIPMENT.basketball.find(k=>Math.abs(k.u-q.u)<2),end=Math.sign(q.v-court.v);
    const along=n.getX(i)*.515084+n.getZ(i)*.85714,front=Math.abs(q.v-court.v)<court.half-1.18;
    assert.ok(along*end*(front?-1:1)>.99);
    toward+=front;
  }
  assert.equal(toward,16);
  const copy=buildLowerEquipment(new T.Scene(),ground);
  assert.deepEqual(copy.mesh.geometry.attributes.position.array,p.array);
  copy.dispose();
  const {center,radius}=mesh.geometry.boundingSphere;
  t.diagnostic(`${index.count/3} triangles, ${p.count} vertices, 1 draw call, bounds ${center.toArray().map(v=>v.toFixed(1))} r ${radius.toFixed(1)}`);
  let disposed=0;
  for(const o of [mesh.geometry,mesh.material])o.addEventListener('dispose',()=>disposed++);
  built.dispose();
  assert.equal(disposed,2);
  assert.equal(scene.children.length,0);
});
