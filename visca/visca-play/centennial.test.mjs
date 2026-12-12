import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [{buildEntrance},T]=await Promise.all([import('./centennial.js'),import(vendor)]);
hooks.deregister();

test('the entry samples the local grade exactly once for each pavement vertex',()=>{
  const local=(x,z)=>.018*x-.035*z;
  let vertices=0;
  buildEntrance({
    ground:local,box(){},orb(){},mat:()=>new T.Matrix4(),W:x=>x,
    part(key,geo){
      if(key!=='drive'&&key!=='sandstone')return;
      const p=geo.attributes.position;
      for(let i=0;i<p.count;i++){
        const delta=p.getY(i)-local(p.getX(i),p.getZ(i));
        assert(delta>.04&&delta<.09,'sunken or floating pavement at '+[p.getX(i),p.getZ(i)]);
        vertices++;
      }
    }
  });
  assert(vertices>500);
});
