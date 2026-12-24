import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{buildScenery},{VSU_GATES}]=await Promise.all([
  import(vendor),import('./world.js'),import('./scenery.js'),import('./sites.js')
]);
hooks.deregister();

const scenery=buildScenery(new T.Scene(),ground);
// The flower rings at both main gates, as authored: 12.2 m either side, 1.4 to 2 m out.
function ring(id,kind,reach){
  const g=VSU_GATES[id],found=[],m=new T.Matrix4(),v=new T.Vector3();
  scenery.group.traverse(mesh=>{
    if(!mesh.isInstancedMesh||!mesh.name.startsWith('scenery:'+kind))return;
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,m);
      v.setFromMatrixPosition(m);
      const dx=v.x-g.x,dz=v.z-g.z,x=dx*g.rightX+dz*g.rightZ,s=dx*g.dirX+dz*g.dirZ;
      const out=Math.hypot(Math.abs(x)-12.2,s);
      if(out<1.35||out>reach)continue;
      let low=Infinity,high=-Infinity;
      for(let k=0;k<p.count;k++){
        v.fromBufferAttribute(p,k).applyMatrix4(m);
        const h=v.y-ground(v.x,v.z);
        low=Math.min(low,h);
        high=Math.max(high,h);
      }
      found.push({x,s,low,high});
    }
  });
  return found;
}

for(const id of ['upper-main','lower-campus'])test(`flower rings at ${id} grow from the soil`,()=>{
  const tufts=ring(id,'shrub',2.01),blooms=ring(id,'bloom',2.01);
  assert.equal(tufts.length,25,'every tuft is kept');
  assert.ok(blooms.length>50,`${blooms.length} blooms`);
  for(const {x,s,low,high} of tufts){
    assert.ok(low<=0,`tuft at ${x.toFixed(1)},${s.toFixed(1)} hovers ${low.toFixed(2)} m above the soil`);
    assert.ok(high>.12&&high<.7,`tuft at ${x.toFixed(1)},${s.toFixed(1)} is ${high.toFixed(2)} m tall`);
  }
  for(const {x,s,low,high} of blooms){
    assert.ok(high>.12,`bloom at ${x.toFixed(1)},${s.toFixed(1)} is buried`);
    assert.ok(low<.4,`bloom at ${x.toFixed(1)},${s.toFixed(1)} hovers ${low.toFixed(2)} m above the soil`);
  }
});
