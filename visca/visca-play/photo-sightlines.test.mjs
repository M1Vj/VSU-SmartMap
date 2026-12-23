import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {directory,streetView} from './campus.js';
import {canStand} from './motion.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{buildBuildings},{buildScenery},{photoFacades}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./scenery.js'),import('./photo-facades.js')
]);
hooks.deregister();

// Entry positions match photo-facades.test.mjs, in metres from the left corner.
const fronts=[
  ['KANLA','b-191787004',16],['MARIP','b-191787008',5.35],['MOLAVE','b-191787009',7.9],
  ['SAMPA','b-191787021',17.4],['PLANTSCI','b-1055662294',31.7],['MULB','b-191787010',10.4]
].map(([code,id,entry])=>{
  const building=directory.find(b=>b.id===id),ring=building.pts.map(p=>new T.Vector2(...p));
  if(T.ShapeUtils.isClockWise(ring))ring.reverse();
  const {edge}=photoFacades[id],a=ring[edge],b=ring[(edge+1)%ring.length],width=a.distanceTo(b);
  const ux=(a.x-b.x)/width,uz=(a.y-b.y)/width;
  return {code,entry,width,view:streetView(building),
    at:(x,d)=>[b.x+ux*x-uz*d,b.y+uz*x+ux*d],
    local:(x,z)=>[(x-b.x)*ux+(z-b.y)*uz,-(x-b.x)*uz+(z-b.y)*ux]};
});
const scene=new T.Scene();
buildBuildings(scene,ground);
const scenery=buildScenery(scene,ground);
scene.updateMatrixWorld(true);

test('street views stand on open ground and face the modelled front',()=>{
  for(const {code,entry,width,view,local} of fronts){
    const [x,d]=local(view.x,view.z),[tx,td]=local(view.tx,view.tz);
    assert.ok(canStand(view.x,view.z),`${code} viewpoint`);
    assert.ok(d>10&&d<23,`${code} stands ${d.toFixed(1)} m out`);
    assert.ok(x>0&&x<width&&Math.abs(x-entry)<2.5,`${code} is offset from its entry`);
    assert.ok(Math.abs(td)<.2&&Math.abs(tx-entry)<2.5,`${code} looks at another wall`);
  }
});

test('no building or planting hides the entrance from its street view',()=>{
  for(const {code,entry,width,view,at} of fronts){
    const eye=new T.Vector3(view.x,ground(view.x,view.z)+1.65,view.z),base=ground(...at(entry,.4));
    for(let i=-4;i<=4;i++)for(const h of [1.2,2.4,3.6]){
      const x=entry+i;
      if(x<.3||x>width-.3)continue;
      const [u,v]=at(x,.05),line=new T.Vector3(u,base+h,v).sub(eye),length=line.length();
      // The front's own porch may project up to four metres.
      const hit=new T.Raycaster(eye,line.normalize(),.3,length-4).intersectObject(scene,true)
        .find(({object})=>!object.name.startsWith('scenery:shadow'));
      assert.equal(hit?.object.name,undefined,`${code} blocked toward ${x.toFixed(1)} m at height ${h}`);
    }
  }
});

test('generated plants stay off the MULB porch',()=>{
  const {local}=fronts.find(f=>f.code==='MULB'),matrix=new T.Matrix4(),p=new T.Vector3();
  scenery.group.traverse(mesh=>{
    if(!mesh.isInstancedMesh)return;
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix);
      p.setFromMatrixPosition(matrix);
      const [x,d]=local(p.x,p.z);
      assert.ok(x<5||x>13||d<0||d>6,`${mesh.name} at ${x.toFixed(1)}, ${d.toFixed(1)}`);
    }
  });
});
