import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {VSU_BUILDINGS,VSU_ROADS} from '../campus-3d-command/vsu_campus_data.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [T,{buildWorld,ground},{buildTerraces},{createAvatar}]=await Promise.all([
  import(vendor),import('./world.js'),import('./terraces.js'),import('./avatar.js')
]);
hooks.deregister();

function checkMesh(mesh){
  const {attributes,index}=mesh.geometry;
  for(const attr of Object.values(attributes))assert.ok(attr.array.every(Number.isFinite),mesh.name);
  if(index)assert.ok(index.array.every(n=>n<attributes.position.count));
}

test('world, terraces and buildings preserve mapped input and produce finite buffers',()=>{
  const snapshot=JSON.stringify([VSU_BUILDINGS,VSU_ROADS]);
  const scene=new T.Scene();
  const world=buildWorld(scene);
  buildTerraces(scene,ground);world.update(.016,1,24,-10);
  scene.traverse(o=>{if(o.isMesh)checkMesh(o)});
  const buildings=scene.getObjectByName('Visca buildings');
  assert.ok(buildings.children.length>0);
  const vertices=new Set();
  for(const m of buildings.children){
    const a=m.geometry.attributes.position;
    for(let i=0;i<a.count;i++)vertices.add(a.getX(i).toFixed(2)+','+a.getZ(i).toFixed(2));
  }
  for(const b of VSU_BUILDINGS)for(const [x,z] of b.pts){
    assert.ok(vertices.has(x.toFixed(2)+','+z.toFixed(2)),b.id+' at '+x+','+z);
  }
  assert.equal(JSON.stringify([VSU_BUILDINGS,VSU_ROADS]),snapshot);
});

test('all nine animal rigs and eight outfits animate with the graduation hat',()=>{
  for(let species=0;species<9;species++)for(let outfit=0;outfit<8;outfit++){
    const a=createAvatar({species,outfit,hat:3});
    a.animate({dt:.05,time:1.3,speed:12,wave:true,air:true});
    a.root.updateMatrixWorld(true);
    a.root.traverse(o=>{
      if(o.isMesh)checkMesh(o);
      assert.ok(o.matrixWorld.elements.every(Number.isFinite));
    });
    a.dispose();
  }
});
