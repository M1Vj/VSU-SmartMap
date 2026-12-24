import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {aerialRoofs} from './aerial-roofs.js';
import {render} from './generate-aerial-roofs.mjs';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hook=registerHooks({resolve:(s,c,next)=>s==='three'?{url:vendor,shortCircuit:true}:next(s,c)});
const [T,{ground},{buildBuildings},{structures},{surveyedRoofs}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./sites.js'),import('./surveyed-roofs.js')]);
hook.deregister();

const seen=new Map();
const group=buildBuildings(new T.Scene(),ground,(b,renderer,positions,first)=>
  seen.set(b.id,{renderer,positions,first,last:positions.length}));
const byId=new Map(structures.map(b=>[b.id,b]));
const colors=id=>{
  const {positions,first,last}=seen.get(id);
  const mesh=group.children.find(m=>{
    const p=m.geometry?.attributes.position;
    return p?.array.length===positions.length&&p.array[0]===Math.fround(positions[0])&&p.array[2]===Math.fround(positions[2]);
  });
  return mesh.geometry.attributes.color.array.subarray(first,last);
};
// Brightness multiples of one tint found on the rendered vertices.
const shades=(id,tint)=>{
  const c=colors(id),{r,g,b}=new T.Color(tint),out=[];
  for(let i=0;i<c.length;i+=3){
    const k=c[i+1]/g;
    if(k>.5&&k<1.5&&Math.abs(c[i]-k*r)+Math.abs(c[i+2]-k*b)<1e-5)out.push(k);
  }
  return out;
};
const has=(id,tint)=>shades(id,tint).some(k=>Math.abs(k-1)<1e-4);
const looksGlazed=tint=>{const {r,g,b}=new T.Color(tint);return b>r*1.4&&g>r*1.25};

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

test('blue roof sheets stay flat on the rendered mesh, including the ridge',t=>{
  const blue=Object.entries(aerialRoofs).filter(([id,tint])=>!(id in surveyedRoofs)&&looksGlazed(tint));
  assert.ok(blue.some(([id])=>id==='b-360082437'));
  const shaded=[];
  for(const [id,tint] of blue){
    const ridge=new T.Color(tint).lerp(new T.Color(0xfff5d9),.32);
    assert.ok(shades(id,tint).length>=3,id+' has no roof');
    if([...shades(id,tint),...shades(id,ridge)].some(k=>Math.abs(k-1)>1e-4))shaded.push(id);
  }
  t.diagnostic(`${blue.length} roofs pass the glass color rule`);
  assert.deepEqual(shaded,[]);
});

test('window panes keep their sky gradient',()=>{
  const panes=shades('b-191787029',0x387287);
  for(const want of [.61,1.41])
    assert.ok(panes.filter(k=>Math.abs(k-want)<1e-4).length>=20,`${want} missing from the panes`);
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

test('the source opens with a legal comment that names the survey and licence',()=>{
  const text=readFileSync(new URL('./aerial-roofs.js',import.meta.url),'utf8');
  assert.match(text,/^\/\*!.*Help\.NGO[\s\S]*CC BY 4\.0[\s\S]*licenses\/by\/4\.0[\s\S]*Changes:/);
});
