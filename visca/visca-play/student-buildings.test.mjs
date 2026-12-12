import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {canStand,move} from './motion.js';
import {court,student,chapel,grad,hotel,nurseRail,fastWalk,walkingLevel} from './walk-sites.js';
import {alternateViews,directory,streetView,toMap,pinView} from './campus.js';
import {campusRoutes} from './paths.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hook=registerHooks({resolve:(s,c,next)=>s==='three'?{url:vendor,shortCircuit:true}:next(s,c)});
const [T,{ground},{buildBuildings}]=await Promise.all([import(vendor),import('./world.js'),import('./buildings.js')]);
hook.deregister();
const scene=new T.Scene(),sites=new Map();
buildBuildings(scene,ground,(b,label,points,i)=>{
  if([student,grad,hotel,fastWalk].some(frame=>b===frame.b))sites.set(b.id,{label,points:points.slice(i)});
});
scene.updateMatrixWorld();

test('three matched entrances keep surveyed corners and the unverified Fastfood remains generic',()=>{
  for(const [frame,key] of [[student,'studentCenter'],[grad,'graduateFront'],[hotel,'tourismFront'],[fastWalk,'generic']]){
    const b=frame.b,site=sites.get(b.id);
    assert.equal(site?.label,key);
    const corners=new Set();
    for(let i=0;i<site.points.length;i+=3)corners.add(site.points[i].toFixed(2)+','+site.points[i+2].toFixed(2));
    for(const [x,z] of b.pts)assert.ok(corners.has(x.toFixed(2)+','+z.toFixed(2)),b.id);
    const stop=directory.find(x=>x.id===b.id),point=streetView(stop);
    assert.ok(canStand(point.x,point.z));
    const back=alternateViews[b.id];
    if(back)assert.ok(canStand(back.x,back.z));
    const {lat,lng}=toMap({x:b.cx,z:b.cz});
    assert.equal(pinView(lat,lng,b.name,b.code)?.id,b.id);
  }
  assert.equal(pinView(10.74608,124.79655,'College of Nursing','NURS')?.id,undefined);
});

test('uphill wings retain a usable storey above terrain at the survey turns',()=>{
  for(const {b} of [grad,hotel]){
    for(const [x,z] of b.pts){
      const hit=new T.Raycaster(new T.Vector3(x,100,z),new T.Vector3(0,-1,0))
        .intersectObjects(scene.children,true)[0];
      assert.ok(hit?.point.y-ground(x,z)>3.3,`${b.id} at ${x},${z}`);
    }
  }
});

test('walk to the end of the tiled passage, prayer ramp, separate steps, and Tourism lobby',()=>{
  for(const [frame,s,t,end] of [[court,1.10,8,-9.05],[chapel,-.85,6,.5],[chapel,.85,6,.5],[hotel,-1.48,9,.5],[fastWalk,0,2.8,.5],[student,0,6,.5]]){
    const [x,z]=frame.at(s,t),[a,b]=frame.at(s,t-1),p={x,z};
    let last=walkingLevel(ground,x,z);
    for(let i=0;i<180;i++){
      move(p,{x:a-x,z:b-z},1/60);
      const y=walkingLevel(ground,p.x,p.z);
      assert.ok(Math.abs(y-last)<.2,`step ${s}, ${y-last}`);
      assert.ok(canStand(p.x,p.z));
      last=y;
    }
    assert.ok(Math.abs(frame.local(p.x,p.z)[1]-end)<.08,`stop ${s}, ${frame.local(p.x,p.z)}`);
  }
});

test('walking heights agree with actual treads, tile panels and headroom beneath covers',()=>{
  for(const [frame,s,depths] of [[court,1.1,[-8,-3.2,2,4.9,6,...Array.from({length:9},(_,i)=>-4-(i+.5)/3)]],
    [hotel,-1.48,[.75,4,6.45]],[chapel,-.85,[.86,2.05,4.5]],[chapel,.88,[.86,2.05,4.5]],
    [fastWalk,0,[.75,1.25,1.56]],[student,0,[.75,1.54,1.87,2.2]]]){
    for(const d of depths){
      const [x,z]=frame.at(s,d),y=walkingLevel(ground,x,z);
      const hit=dir=>new T.Raycaster(new T.Vector3(x,y+1,z),new T.Vector3(0,dir,0))
        .intersectObjects(scene.children,true)[0]?.point.y;
      assert.ok(Math.abs(hit(-1)-y)<.025,`floor ${s} ${d}`);
      const roof=hit(1);
      if(roof!==undefined||frame===hotel||frame===court&&d<0)assert.ok(roof-y>2.38,`roof ${s} ${d}`);
    }
  }
});

test('recessed stair and Nursing rail leave the surveyed avenue clear',()=>{
  const road=campusRoutes.find(r=>r.id==='r-191787052');
  const distance=([x,z])=>Math.min(...road.pts.slice(1).map(([a,b],i)=>{
    const [c,d]=road.pts[i],u=a-c,v=b-d,t=Math.max(0,Math.min(1,((x-c)*u+(z-d)*v)/(u*u+v*v)));
    return Math.hypot(x-c-u*t,z-d-v*t);
  }));
  for(const [frame,l,r,d] of [[hotel,-6.54,-3.74,5.98],[nurseRail,-4.75,4.75,.22]]){
    for(let i=0;i<=50;i++)assert.ok(distance(frame.at(l+(r-l)*i/50,d))>road.width/2,`avenue ${l} ${i}`);
  }
  for(const name of ['sm-973-29','sm-974-77','sm-980-0','sm-1007-0','sm-1010-0']){
    const {pts:[a,b]}=campusRoutes.find(r=>r.id===name);
    for(let i=0;i<=20;i++)assert.ok(canStand(...a.map((p,k)=>p+(b[k]-p)*i/20)),name+' '+i);
  }
});
