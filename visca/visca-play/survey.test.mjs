import assert from 'node:assert/strict';
import test from 'node:test';
import {structures,layout,arcade,inPond,contains,screens,VSU_GATES} from './sites.js';
import {canStand,move} from './motion.js';
import {fields,ponds,shelters,housing} from './survey.js';
import {rainTree} from './rain-tree.js';
import {viscaRice} from './plantings.js';
import {crownHeight} from './crowns.js';
import {agronomyPath,walkingLevel} from './walk-sites.js';

function walk(a,b){
  const [x,z]=a;
  assert.ok(canStand(x,z));
  const player={x,z,vx:0,vz:0,air:0,vy:0,yaw:0};
  for(let step=0;step<800;step++){
    const dx=b[0]-player.x,dz=b[1]-player.z,len=Math.hypot(dx,dz);
    if(len<.2)return;
    move(player,{x:dx/len,z:dz/len},1/60);
    assert.equal(player.air,0);
  }
  assert.fail('blocked near '+[player.x,player.z]+' on approach to '+b);
}

test('waiting sheds, carport and gazebo have open entrances and solid supports',()=>{
  assert.equal(Object.keys(shelters).length,4);
  for(const id of Object.keys(shelters)){
    const {width,at,posts,seats,kind}=layout(structures.find(b=>b.id===id));
    for(const [x,z] of [...posts,...seats])assert.ok(!canStand(...at(x,z)),id);
    for(const side of [0,-.7,.7]){
      const from=at(width/2+(kind==='transport'?2:0),side);
      walk(from,at(-width/2,side));
    }
  }
  for(const s of [-1,1])walk(arcade.at(s*arcade.length/2,0),arcade.at(-s*arcade.length/2,0));
});

test('the Agronomy approach rises from the sidewalk to the porch between solid curbs',()=>{
  walk(agronomyPath.at(0,8.18),agronomyPath.at(0,1));
  for(const s of [-1,1])assert.equal(canStand(...agronomyPath.at(s*1.47,4)),false);
  let h=0;
  for(let d=8.18;d>=1;d-=.1){
    const next=walkingLevel(()=>14,...agronomyPath.at(0,d));
    assert.ok(next>=h-1e-6);
    h=next;
  }
  assert.ok(Math.abs(h-14.8)<1e-6);
});

test('IHK has an open passage, solid wings and a narrow gate',()=>{
  walk([492,72.7],[538,72.6]);
  walk([538,72.6],[492,72.7]);
  assert.equal(canStand(520,67),false);
  assert.equal(canStand(520,79),false);
  assert.equal(canStand(502.2,74.6),false);
  assert.ok(canStand(238.5,-89.67),'gazebo has no phantom bench');
});

test('both gate passages are walkable while the fence returns are solid',()=>{
  const g=VSU_GATES['upper-main'];
  const at=(x,z)=>[g.x+g.rightX*x-g.dirX*z,g.z+g.rightZ*x-g.dirZ*z];
  for(const side of [-1,1]){
    walk(at(8.82*side,5),at(8.82*side,-5));
    assert.equal(canStand(...at(16*side,-1)),false);
  }
});

test('mapped site coverage keeps greenhouses and ponds distinct from housing',()=>{
  assert.equal(new Set(structures.map(b=>b.id)).size,526);
  assert.equal(screens.size,21);
  assert.equal(fields.length,25);
  assert.equal(ponds.length,4);
  assert.equal(housing.length,99);
  for(const [id] of housing)assert.ok(!screens.has(id));
  for(const [,pts] of ponds){
    const x=pts.reduce((s,p)=>s+p[0],0)/pts.length,z=pts.reduce((s,p)=>s+p[1],0)/pts.length;
    if(inPond(x,z))assert.ok(!canStand(x,z));
  }
  assert.equal(crownHeight(1390,0),0);
  assert.ok(crownHeight(-476,91)>5);
});

test('rice planting respects the one tagged parcel and exclusions',()=>{
  assert.equal(fields.filter(([, ,rice])=>rice).length,1);
  const [id,ring]=fields.find(([, ,rice])=>rice);
  assert.equal(id,1096461274);
  let count=0;
  const kit={face(_, ...ps){
    for(const [x,y,z] of ps)assert.ok(contains(ring,x,z)&&y>0);
    count++;
  }};
  assert.equal(viscaRice(kit,ring,()=>0),count);
  assert.ok(count>=5000&&count<=8000);
  assert.equal(viscaRice(kit,ring,()=>0,()=>true),0);
});

test('branched rain-tree prototype has finite, bounded geometry',()=>{
  let count=0;
  rainTree({face(color,...ps){
    assert.ok(Number.isInteger(color));
    for(const p of ps)assert.ok(p.every(Number.isFinite)&&p[1]>=0&&p[1]<=10.001);
    count++;
  }},10,8,7);
  assert.equal(count,704);
});
