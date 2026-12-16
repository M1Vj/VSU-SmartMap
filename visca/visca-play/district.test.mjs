import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {stage,flight,corner,porch,lobby,training,walkingLevel} from './walk-sites.js';
import {canStand,move} from './motion.js';
import {directory,pinView,toMap} from './campus.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hook=registerHooks({resolve:(s,c,next)=>s==='three'?{url:vendor,shortCircuit:true}:next(s,c)});
const [T,{ground},{buildBuildings}]=await Promise.all([import(vendor),import('./world.js'),import('./buildings.js')]);
hook.deregister();

const scene=new T.Scene(), labels=new Map();
buildBuildings(scene,ground,(b,label,positions,start)=>{
  assert.ok(positions.length>start,b.id);
  labels.set(b.id,label);
});
scene.updateMatrixWorld();

test('eight distinct mapped parts use their registered site details',()=>{
  for(const [id,name] of Object.entries({
    1169244756:'upperStage',1169244757:'stageReturn',359958509:'apartelle',
    1056645279:'climateCenter',1056645278:'climatePortico',191786971:'ati',
    360440989:'nstp',1061278403:'nestedOffice'
  }))assert.equal(labels.get('b-'+id),name);
});

test('walk up either flight and through all three recessed entrances until blocked at the back',()=>{
  for(const [e,u,from,stop] of [[stage,-4.55,8,-2.42],[stage,4.55,8,-2.42],
    [lobby,-1.2,2,-3.7],[lobby,1.3,2,-3.7],[porch,0,3,-6.64],[corner,-2.05,2,-4.1],[corner,0,2,-4.1]]){
    const [x,z]=e.at(u,from),p={x,z},[dx,dz]=e.at(u,from-1);
    let y=walkingLevel(ground,x,z);
    for(let i=0;i<140;i++){
      move(p,{x:dx-x,z:dz-z},1/60);
      const next=walkingLevel(ground,p.x,p.z);
      assert.ok(Math.abs(next-y)<.23,e.b.id+' abrupt height change');
      assert.ok(canStand(p.x,p.z),e.b.id);
      y=next;
    }
    assert.ok(Math.abs(e.local(p.x,p.z)[1]-stop)<.1,e.b.id);
  }
  for(const [e,u,v] of [[lobby,0,0],[stage,0,5.4],[porch,-2.46,-.32],[training,-.72,4.55]])
    assert.equal(canStand(...e.at(u,v)),false,e.b.id);
});

test('rendered decks, treads and ramp meet the walk surface with overhead clearance',()=>{
  const samples=[[stage,0,1],[lobby,1.5,-2],[porch,0,-1],[corner,0,-1.5]];
  for(const v of [-.52,-1.24,-2.17,-3.79])samples.push([corner,-2.05,v]);
  for(const side of [-1,1])for(let i=0;i<flight.count;i++)samples.push(
    [stage,side*flight.center,flight.start+flight.run*(i+.5)/flight.count,true]);
  for(const [e,u,v,outside] of samples){
    const [x,z]=e.at(u,v),y=walkingLevel(ground,x,z);
    const hit=d=>new T.Raycaster(new T.Vector3(x,y+1.1,z),new T.Vector3(0,d,0))
      .intersectObjects(scene.children,true)[0]?.point.y;
    assert.ok(Math.abs(hit(-1)-y)<.01,e.b.id+' floor');
    if(!outside)assert.ok(hit(1)-y>2.4,e.b.id+' headroom');
  }
});

test('the disputed office never auto-selects a pin, while the Apartelle matches by location and name',()=>{
  for(const id of ['b-1061278403','b-359958509']){
    const b=directory.find(b=>b.id===id);
    const {lat,lng}=toMap({x:b.cx,z:b.cz});
    assert.equal(pinView(lat,lng,b.name,b.code)?.id,id==='b-1061278403'?undefined:id);
  }
});
