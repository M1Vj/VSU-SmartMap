import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {VSU_BUILDINGS} from '../campus-3d-command/vsu_campus_data.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{buildScenery},{buildBuildings},{contains}]=await Promise.all([
  import(vendor),import('./world.js'),import('./scenery.js'),import('./buildings.js'),import('./sites.js')
]);
hooks.deregister();

const scenery=buildScenery(new T.Scene(),ground),campus=new T.Scene();
buildBuildings(campus,ground);
campus.updateMatrixWorld(true);
const boxes=VSU_BUILDINGS.map(b=>{
  const xs=b.pts.map(p=>p[0]),zs=b.pts.map(p=>p[1]);
  return {b,a:Math.min(...xs),c:Math.max(...xs),d:Math.min(...zs),e:Math.max(...zs)};
});
const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0),tops=new Map();
// Height of the roof that is really drawn, on a 25 cm grid.
const roof=(x,z)=>{
  const key=Math.round(x*4)+','+Math.round(z*4);
  if(!tops.has(key)){
    ray.set(new T.Vector3(x,200,z),down);
    tops.set(key,ray.intersectObject(campus,true)[0]?.point.y??-Infinity);
  }
  return tops.get(key);
};
const depth=(x,z,pts)=>Math.min(...pts.map(([a,b],i)=>{
  const [d,e]=pts[(i+1)%pts.length],u=d-a,v=e-b,t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v)));
  return Math.hypot(x-a-t*u,z-b-t*v);
}));

const intrusions=[],matrix=new T.Matrix4(),v=new T.Vector3();
scenery.group.traverse(mesh=>{
  if(!mesh.isInstancedMesh||!/^scenery:(blob|parasol|shrub|rain)/.test(mesh.name))return;
  const p=mesh.geometry.attributes.position;
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,matrix);
    const x=matrix.elements[12],z=matrix.elements[14];
    const near=boxes.filter(q=>x>q.a-10&&x<q.c+10&&z>q.d-10&&z<q.e+10);
    if(!near.length)continue;
    let count=0,deepest=0,site;
    for(let k=0;k<p.count;k++){
      v.fromBufferAttribute(p,k).applyMatrix4(matrix);
      const hit=near.find(q=>v.x>=q.a&&v.x<=q.c&&v.z>=q.d&&v.z<=q.e&&contains(q.b.pts,v.x,v.z));
      if(!hit||v.y<ground(v.x,v.z)||v.y>roof(v.x,v.z)-.3)continue;
      count++;
      deepest=Math.max(deepest,depth(v.x,v.z,hit.b.pts));
      site=hit.b;
    }
    if(count/p.count>.05&&deepest>.25)intrusions.push({x,z,id:site.id,name:site.name,share:count/p.count,deepest});
  }
});
const list=rows=>rows.map(r=>`${r.name||r.id} at ${r.x.toFixed(1)},${r.z.toFixed(1)}: ${(100*r.share).toFixed(0)}% inside, ${r.deepest.toFixed(2)} m deep`).join('\n');

test('trees beside the Bakery and Hospital stay outside their walls',()=>{
  const found=intrusions.filter(r=>/VSU (Bakery|Hospital)$/.test(r.name));
  assert.equal(found.length,0,list(found));
});

test('the named Mabolo umbrella clears the dormitory and keeps its planting data',()=>{
  const [tree,...rest]=scenery.inventory.stems.filter(s=>s.subProvenance==='mabolo_umbrella');
  assert.equal(rest.length,0);
  assert.deepEqual([tree.provenance,tree.site,tree.species,tree.base.x,tree.base.z],['named_planting','mabolo','umbrella',437,-41]);
  assert.deepEqual([tree.heightMeters,tree.crownRadiusMeters],[7.5,4.2]);
  const found=intrusions.filter(r=>Math.hypot(r.x-437,r.z+41)<.01);
  assert.equal(found.length,0,list(found));
});

test('no crown or shrub passes through a wall below the drawn roof',t=>{
  t.diagnostic(`${intrusions.length} intrusions`);
  assert.equal(intrusions.length,0,list(intrusions));
});

test('crowns may still reach over a roof',t=>{
  let over=0;
  scenery.group.traverse(mesh=>{
    if(!mesh.isInstancedMesh||!mesh.name.startsWith('scenery:blob'))return;
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix);
      const x=matrix.elements[12],z=matrix.elements[14],near=boxes.filter(q=>x>q.a-5&&x<q.c+5&&z>q.d-5&&z<q.e+5);
      for(let k=0;near.length&&k<p.count;k++){
        v.fromBufferAttribute(p,k).applyMatrix4(matrix);
        if(near.some(q=>contains(q.b.pts,v.x,v.z))&&v.y>roof(v.x,v.z)){over++;break}
      }
    }
  });
  t.diagnostic(`${over} crown lobes reach over a roof`);
  assert.ok(over>20);
});
