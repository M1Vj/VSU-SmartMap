import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {canStand,move} from './motion.js';
import {waling,sunflower,hostel,lowerTrees,walkingLevel} from './walk-sites.js';
import {campusRoutes} from './paths.js';
import {directory,pinView,streetView} from './campus.js';
import {crownHeight} from './crowns.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{buildBuildings}]=await Promise.all([import('three'),import('./world.js'),import('./buildings.js')]);
hooks.deregister();
const scene=new T.Scene(), sites=new Map();
const frames=[[waling,1.38,-2.30,'waling'],[sunflower,0,-2.15,'sunflower'],[hostel,0,-2.71,'historicHostelEstimate']];
buildBuildings(scene,ground,(b,name,p,start)=>{
  if(frames.some(([f])=>f.b.id===b.id))sites.set(b.id,{name,points:p.slice(start)});
});
scene.updateMatrixWorld();

test('an ambiguous food court code cannot launch CCE or select a gallery for it',()=>{
  assert.equal(pinView(10.74187,124.78894,'VSU Pavilion','PAVILION'),undefined);
  assert.equal(directory.find(b=>b.id==='b-191786975').unmatched,true);
  assert.equal(pinView(10.74093,124.78959,'ATI Cafeteria','ATICAF')?.id,'b-191786969');
  assert.equal(pinView(10.74206,124.78969,'Sun Flower Dormitory','SUNFLOW')?.id,sunflower.b.id);
  assert.equal(pinView(10.74228,124.78959,'Waling-waling Dormitory','WALING')?.id,waling.b.id);
});

test('the three Hostel outlines remain distinct and only the coded SmartMap pin selects the central roof',()=>{
  const roofs=directory.filter(b=>b.name.startsWith('VSU Hostel'));
  assert.equal(roofs.length,3);
  assert.equal(new Set(roofs.map(b=>b.name)).size,3);
  assert.equal(roofs.filter(b=>b.unmatched).length,2);
  const pin=code=>pinView(10.74054,124.78979,'VSU Hostel',code);
  assert.equal(pin('HOSTEL')?.id,'b-360442703');
  assert.equal(pin('OTHER'),undefined);
  assert.equal(pin(),undefined);
  assert.equal(pinView(10.75,124.79,'VSU Hostel','HOSTEL'),undefined);
});

test('the dormitories and historic porch preserve every mapped corner and face their tour approach',()=>{
  for(const [e,,,label] of frames){
    const {name,points}=sites.get(e.b.id);
    assert.equal(name,label);
    const corners=new Set();
    for(let i=0;i<points.length;i+=3)corners.add(points[i].toFixed(3)+','+points[i+2].toFixed(3));
    for(const [x,z] of e.b.pts)assert.ok(corners.has(x.toFixed(3)+','+z.toFixed(3)),name);
    const p=streetView(e.b);
    assert.ok(e.local(p.x,p.z)[1]>5&&canStand(p.x,p.z));
    assert.ok(Math.abs(e.local(p.tx,p.tz)[0])<3);
  }
});

test('players walk through each opening, climb the steps, then stop at doors or chairs',()=>{
  for(const [e,s,end] of frames){
    const [x,z]=e.at(s,7),[a,b]=e.at(s,6),p={x,z};
    let prev=walkingLevel(ground,x,z);
    for(let i=0;i<150;i++){
      move(p,{x:a-x,z:b-z},1/60);
      const next=walkingLevel(ground,p.x,p.z);
      assert.ok(Math.abs(next-prev)<.16,e.b.id);
      assert.ok(canStand(p.x,p.z));
      prev=next;
    }
    assert.ok(Math.abs(e.local(p.x,p.z)[1]-end)<.07,e.b.id);
  }
  for(const [e,s,t] of [[sunflower,-2.2,2.9],[waling,-1.3,0],[hostel,-8,5],[hostel,2.9,-.14]])
    assert.equal(canStand(...e.at(s,t)),false);
});

test('walking levels match the rendered floors and ten treads with headroom',()=>{
  for(const [e,s] of frames){
    const samples=[-.5,-1.8];
    if(e===hostel)for(let i=0;i<10;i++)samples.push(.35*(i+.5));
    for(const t of samples){
      const [x,z]=e.at(s,t),y=walkingLevel(ground,x,z);
      const hit=d=>new T.Raycaster(new T.Vector3(x,y+1,z),new T.Vector3(0,d,0))
        .intersectObjects(scene.children,true)[0]?.point.y;
      assert.ok(Math.abs(hit(-1)-y)<.025,e.b.id+' '+t);
      if(t<0)assert.ok(hit(1)-y>2.20,e.b.id+' '+t);
    }
  }
});

function setback([x,z],r){
  return Math.min(...r.pts.slice(1).map(([u,v],i)=>{
    const [a,b]=r.pts[i],dx=u-a,dz=v-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
    return Math.hypot(x-a-t*dx,z-b-t*dz);
  }))-(r.width??(r.kind==='walkway'?2.5:5.4))/2;
}

test('the red gate clears the service road and six estimated trees respect mapped canopy and paving',()=>{
  const r=campusRoutes.find(r=>r.id==='r-191787050');
  assert.ok(setback(sunflower.at(0,5.7),r)<0);
  for(const s of [-3.72,3.72])assert.ok(setback(sunflower.at(s,2.9),r)>.5);
  for(const [e,s,t] of lowerTrees){
    const p=e.at(s,t);
    assert.ok(crownHeight(...p)>=4);
    assert.equal(canStand(...p),false);
    for(const road of campusRoutes)assert.ok(setback(p,road)>.8,road.id);
  }
});
