import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {aerialRoofs} from './aerial-roofs.js';
import {render} from './generate-aerial-roofs.mjs';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hook=registerHooks({resolve:(s,c,next)=>s==='three'?{url:vendor,shortCircuit:true}:next(s,c)});
const [T,{ground},{buildBuildings},{structures}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./sites.js')]);
hook.deregister();

const seen=new Map();
const group=buildBuildings(new T.Scene(),ground,(b,renderer,positions,first)=>
  seen.set(b.id,{renderer,positions,first,last:positions.length}));
const byId=new Map(structures.map(b=>[b.id,b]));
const has=(id,tint)=>{
  const {positions,first,last}=seen.get(id);
  const mesh=group.children.find(m=>{
    const p=m.geometry?.attributes.position;
    return p?.array.length===positions.length&&p.array[0]===Math.fround(positions[0])&&p.array[2]===Math.fround(positions[2]);
  });
  const c=mesh.geometry.attributes.color.array,{r,g,b}=new T.Color(tint);
  for(let i=first;i<last;i+=3)
    if(Math.abs(c[i]-r)+Math.abs(c[i+1]-g)+Math.abs(c[i+2]-b)<1e-5)return true;
  return false;
};

test('the measured roofs keep their generic facades except the historical TechnoMart entrance',()=>{
  assert.equal(Object.keys(aerialRoofs).length,29);
  for(const id of Object.keys(aerialRoofs))
    assert.equal(seen.get(id)?.renderer,id==='b-191787023'?'technomart':'generic',id);
  for(const id of ['b-191786969','b-191787029','b-360082455'])assert.ok(!(id in aerialRoofs),id);
});

test('each measured color reaches the roof while the facade keeps its paint',()=>{
  for(const [id,tint] of Object.entries(aerialRoofs)){
    assert.ok(has(id,tint),id+' roof');
    assert.ok(has(id,id==='b-191787023'?0xe3b48f:byId.get(id).roofColor),id+' facade');
  }
});

test('unlisted generic buildings keep their estimated roof',()=>{
  const tints=Object.values(aerialRoofs);
  for(const [id,{renderer}] of seen){
    if(renderer!=='generic'||id in aerialRoofs)continue;
    assert.ok(!tints.some(t=>has(id,t)),id);
  }
});

test('the generator rejects unverified rows and unknown licences',()=>{
  const source={id:'oam:x',title:'t',provider:'p',acquired:'d',license:'CC BY 4.0',
    license_url:'https://creativecommons.org/licenses/by/4.0/'};
  const row={id:'b-1',hex:'#112233',status:'measured',reasons:[],renderer:'generic',coverage:1,applied:true};
  assert.match(render({source,buildings:[row]}),/'b-1':0x112233/);
  assert.doesNotMatch(render({source,buildings:[{...row,applied:false}]}),/b-1/);
  for(const bad of [{status:'excluded'},{reasons:['mixed_surface']},{renderer:'housing'},{coverage:.9},{hex:'red'}])
    assert.throws(()=>render({source,buildings:[{...row,...bad}]}));
  assert.throws(()=>render({source,buildings:[row,row]}),/Duplicate/);
  assert.throws(()=>render({source:{...source,license:'unknown'},buildings:[row]}),/licence/);
});

test('attribution survives minification',()=>{
  const text=readFileSync(new URL('./aerial-roofs.js',import.meta.url),'utf8');
  assert.match(text,/^\/\*!.*Help\.NGO[\s\S]*CC BY 4\.0[\s\S]*licenses\/by\/4\.0[\s\S]*Changes:/);
});
