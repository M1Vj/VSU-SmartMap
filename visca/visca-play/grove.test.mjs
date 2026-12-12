import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [T,{plantGeometry,crown,wood,parasol,shrub,fern,stem,coconut}]=await Promise.all([import(vendor),import('./grove.js')]);
hooks.deregister();

test('tropical tree prototypes have valid folds, distinct light levels and bounded complexity',t=>{
  for(const [shape,max] of [[crown,145],[parasol,190],[shrub,100],[wood,120],[fern,95],[stem,165],[coconut,780]]){
    const geometry=plantGeometry(shape,1.6);
    const {position:p,normal,color}=geometry.attributes;
    assert.ok(p.count<=3*max&&p.count>=60);
    assert.ok(new Set(color.array).size>=6);
    for(const attribute of [p,normal,color])assert.ok(attribute.array.every(Number.isFinite));
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
    for(let i=0;i<p.count;i+=3){
      a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
      assert.ok(b.sub(a).cross(c.sub(a)).length()>1e-7,shape.name+' triangle '+i/3);
    }
    t.diagnostic(shape.name+' '+p.count/3+' triangles');
    geometry.dispose();
  }
});

test('both leaning trunks meet the crown without floating gaps',()=>{
  for(const bend of [.5,1.6]){
    const g=plantGeometry(stem,bend),p=g.attributes.position;
    for(const y of [0,1]){
      let closest=Infinity;
      for(let i=0;i<p.count;i++){
        assert.ok(p.getY(i)>=0&&p.getY(i)<=1);
        closest=Math.min(closest,Math.hypot(p.getX(i)-bend*y,p.getY(i)-y,p.getZ(i)));
      }
      assert.ok(closest<1e-6);
    }
    g.dispose();
  }
});
