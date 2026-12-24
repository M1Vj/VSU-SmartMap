import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {aerialRoofs} from './aerial-roofs.js';
import {landmarkRoofs} from './landmark-roofs.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hook=registerHooks({resolve:(s,c,next)=>s==='three'?{url:vendor,shortCircuit:true}:next(s,c)});
const [T,{ground},{Block,buildBuildings},{surveyedRoofs}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./surveyed-roofs.js')]);
hook.deregister();

// Record the faces each building draws, then keep the ones that face the sky.
const emit=Block.prototype.emit,seen=new Map();
let faces=[];
Block.prototype.emit=function(tint,points,glazed){
  faces.push({tint:new T.Color(tint),points,glazed});
  return emit.call(this,tint,points,glazed);
};
buildBuildings(new T.Scene(),ground,(b,renderer)=>{
  const area=new Map(),walls=new Set(),shaded=new Set(),sheets=new Map();
  const panes=new Map();
  let sky=0;
  for(const {tint,points,glazed} of faces){
    const o=new T.Vector3(...points[0]),n=new T.Vector3();
    for(let i=2;i<points.length;i++)
      n.add(new T.Vector3(...points[i-1]).sub(o).cross(new T.Vector3(...points[i]).sub(o)));
    const up=n.y/2,ys=points.map(p=>p[1]),low=Math.min(...ys),high=Math.max(...ys),hex=tint.getHex();
    const gradient=glazed&&high-low>.35&&tint.b>tint.r*1.4&&tint.g>tint.r*1.25;
    const steep=Math.abs(n.y)<.01*n.length();
    if(steep)walls.add(hex);
    if(steep&&gradient)panes.set(hex,(panes.get(hex)??0)+1);
    // Ribs, rails and leaves are thinner than any roof sheet.
    const thin=Math.min(...points.map((p,i)=>new T.Vector3(...p).distanceTo(new T.Vector3(...points.at(i-1)))))<.2;
    if(gradient&&!thin&&Math.abs(n.y)>.2*n.length())sheets.set(hex,(sheets.get(hex)??0)+n.length()/2);
    if(n.y<.3*n.length()||(low+high)/2<ground(b.cx,b.cz)+2)continue;
    sky+=up;
    area.set(hex,(area.get(hex)??0)+up);
    if(gradient)shaded.add(hex);
  }
  const [[main,size]=[]]=[...area].sort((p,q)=>q[1]-p[1]);
  seen.set(b.id,{b,renderer,main,share:size/sky,shaded,walls,sheets,panes});
  faces=[];
});
Block.prototype.emit=emit;
const hex=n=>'#'+n.toString(16).padStart(6,'0');

test('landmarks with their own facade show the surveyed roof color',()=>{
  assert.equal(Object.keys(landmarkRoofs).length,8);
  const wrong=[];
  for(const [id,tint] of Object.entries(landmarkRoofs)){
    const {main,share}=seen.get(id);
    if(main!==tint)wrong.push(`${id} shows ${hex(main)}, survey ${hex(tint)}`);
    else assert.ok(share>.6,`${id} roof share ${share}`);
  }
  assert.deepEqual(wrong,[]);
});

test('the roof color stays off the walls and out of the other roof tables',()=>{
  for(const id of Object.keys(landmarkRoofs)){
    const {b,renderer,walls}=seen.get(id);
    assert.ok(!['generic','housing'].includes(renderer),id);
    assert.ok(!(id in aerialRoofs)&&!(id in surveyedRoofs),id);
    if(renderer==='campusFacades')assert.ok(walls.has(new T.Color(b.roofColor).getHex()),id+' lost its facade trim');
  }
});

test('landmarks without a usable measurement keep their own roof',()=>{
  for(const [id,tint] of [['b-360440990',0xb4402d],['b-360082446',0x964132],['b-1032782553',0x1f5f3b]])
    assert.equal(hex(seen.get(id).main),hex(tint),id);
});

test('solid roof sheets keep one flat color on every building',()=>{
  const wrong=[];
  for(const [id,{renderer,sheets}] of seen)for(const [tint,size] of sheets)
    wrong.push(`${renderer} ${id} ${hex(tint)} ${size.toFixed(0)} m2`);
  assert.deepEqual(wrong,[]);
});

test('custom roofs keep their paint and their buildings keep glazed windows',t=>{
  for(const [id,name,roof] of [['b-1056876765','Convention Center',0x237472],['b-191787032','Hospital',0x278066],
    ['b-360102848','Market',0x226d55],['b-360082455','Sea Front Suite',0x527e95],['b-1059262782','carport',0x567177],
    ['b-360440993','upper waiting shed',0x5d8079],['b-246194717','lower waiting shed',0x5d8079]])
    assert.equal(hex(seen.get(id).main),hex(roof),name);
  const count=(id,glass)=>seen.get(id).panes.get(glass)??0;
  t.diagnostic(JSON.stringify(['b-191787032','b-360082455','b-191787021'].map(id=>[...seen.get(id).panes].map(([k,n])=>hex(k)+' '+n))));
  assert.ok(count('b-191787032',0x417985)>=20,'Hospital windows');
});

test('scaled hip roofs are not shaded like windows',()=>{
  const shaded=[];
  for(const [id,name] of [['b-191786971','ati'],['b-359958509','apartelle'],['b-360440989','nstp'],['b-1058619377','workshops']]){
    assert.equal(seen.get(id).renderer,name,id);
    if(seen.get(id).shaded.has(seen.get(id).main))shaded.push(name);
  }
  assert.deepEqual(shaded,[]);
});

test('the source opens with a legal comment that names the survey and licence',()=>{
  const text=readFileSync(new URL('./landmark-roofs.js',import.meta.url),'utf8');
  assert.match(text,/^\/\*!.*Help\.NGO[\s\S]*CC BY 4\.0[\s\S]*licenses\/by\/4\.0[\s\S]*Changes:/);
});
