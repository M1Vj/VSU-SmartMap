import test from 'node:test';
import assert from 'node:assert/strict';
import {directory,fromMap,toMap,streetView,tour,pinView} from './campus.js';
import {passport,spawn} from './activities.js';
import {canStand,move} from './motion.js';
import {extraPaths,blueWalk,campusRoutes,sidewalks} from './paths.js';
import {smartMapEdges} from './smartmap-edges.js';
import {validPacket} from './network.js';
import {VSU_BUILDINGS,VSU_ROADS,VSU_ORIGIN} from '../campus-3d-command/vsu_campus_data.js';

test('SmartMap preserves metres and compass direction across the whole tour',()=>{
  assert.equal(directory.length,120);
  assert.equal(new Set(VSU_BUILDINGS.map(b=>b.id)).size,522);
  assert.equal(VSU_BUILDINGS.flatMap(b=>b.pts).length,3369);
  assert.equal(VSU_ROADS.length,176);
  assert.equal(toMap({x:0,z:0}).lat,VSU_ORIGIN.lat);
  assert.ok(toMap({x:100,z:100}).lat<VSU_ORIGIN.lat);
  assert.ok(toMap({x:100,z:100}).lng>VSU_ORIGIN.lon);
  for(const b of tour){
    const p=streetView(b),{lat,lng}=toMap(p),out=fromMap(lat,lng);
    assert.ok(canStand(p.x,p.z),b.name);
    assert.ok(Number.isFinite(p.tx)&&Number.isFinite(p.tz));
    assert.ok(Math.hypot(p.x-out.x,p.z-out.z)<.15,b.name);
  }
  assert.deepEqual(fromMap(NaN,NaN),spawn);
  assert.deepEqual(fromMap(0,0),spawn);
  assert.equal(canStand(477.5,-289.2),false);
  assert.equal(canStand(-71.5,178.7),false);
  assert.equal(canStand(-78,178.7),true);
});

test('a selected pin opens its matching facade only with local, unambiguous evidence',()=>{
  const lib=directory.find(b=>b.code==='LIB');
  const {lat,lng}=toMap({x:lib.cx,z:lib.cz});
  assert.equal(pinView(lat,lng,'University Library','lib'),lib);
  assert.equal(pinView(lat,lng,lib.name),lib);
  assert.equal(pinView(lat,lng),undefined);
  assert.equal(pinView(lat,lng,'Other building'),undefined);
  assert.equal(pinView(lat+.005,lng,lib.name,'LIB'),undefined);
  assert.equal(pinView(10.747159,124.793292,'Blue Hall · DPBG-LH'),undefined);
});
test('published pins resolve the right tour stop without guessing between similar buildings',()=>{
  for(const [x,z,name,code,id] of [
    [303,57.5,'VSU Library',null,'b-1052839759'],
    [254.4,4.2,'Computer Science','DCST','b-191786985'],
    [194.1,-202.6,'Department of Pest Management','DPM','b-191786993'],
    [119,-230.6,'Horticulture','DOH','b-191786989'],
    [232.2,-89,'VSU Gazebo','GAZEBO','gazebo'],
    [462.8,197.2,'VSU Upper Basketball Court','BASKETBALL COURT','basketball'],
    [490.6,233.8,'VSU Upper Volleyball Court','VOLLEYBALL COURT','volleyball'],
    [508.8,263.2,'Sepak Takraw Court (Pickle Ball Court)','SEPAK TAKRAW','sepak']
  ]){
    const {lat,lng}=toMap({x,z});
    assert.equal(pinView(lat,lng,name,code)?.id,id);
    assert.equal(pinView(lat,lng,name,'WRONG'),undefined);
    assert.equal(pinView(lat+.01,lng,name,code),undefined);
  }
  assert.ok(directory.find(b=>b.id==='b-1055662251').unmatched);
});
test('the Carabao Center gateway can be walked through, its walls and leaves cannot',()=>{
  const length=Math.hypot(10.5,23.1);
  const stand=(s,t)=>canStand(573.65+(-10.5*s+23.1*t)/length,309.85+(-23.1*s-10.5*t)/length);
  for(let depth=1;depth<=16;depth+=.25)assert.ok(stand(0,depth));
  for(const sign of [-1,1]){
    assert.equal(stand(sign*6,10.5),false);
    assert.equal(stand(sign*9.6,8),false);
    assert.equal(stand(sign*2.55,9.32),false);
  }
});
test('the blue hall keeps its own geometry and is separate from the department pin',()=>{
  const hall=directory.find(b=>b.name.includes('DPBG-LH'));
  assert.equal(hall.id,'b-1058619376');
  assert.equal(hall.unmatched,true);
  const main=directory.find(b=>b.id==='b-191786988');
  assert.ok(Math.hypot(main.cx-hall.cx,main.cz-hall.cz)>60);
  assert.equal(VSU_BUILDINGS.find(b=>b.id===hall.id).name,'');
});
test('mapped side roads and footpaths have clear sampled centerlines',()=>{
  assert.equal(smartMapEdges.length,1096);
  assert.equal(smartMapEdges.filter(r=>r[0]===1).length,443);
  assert.equal(sidewalks.length,4);
  assert.equal(campusRoutes.length,VSU_ROADS.length+extraPaths.length+sidewalks.length);
  assert.equal(new Set(extraPaths.map(p=>p.id)).size,extraPaths.length);
  for(const path of extraPaths){
    for(let j=1;j<path.pts.length;j++){
      const [x,z]=path.pts[j-1],[u,v]=path.pts[j];
      const samples=Math.ceil(Math.hypot(x-u,z-v)*8);
      for(let k=0;k<=samples;k++)assert.ok(canStand(x+(u-x)*k/samples,z+(v-z)*k/samples),path.id);
    }
  }
});
test('walk the lecture hall alley to the Annals junction and back with real movement',()=>{
  for(const route of [blueWalk,[...blueWalk].reverse()]){
    const p={x:route[0][0],z:route[0][1],vx:0,vz:0,yaw:0,air:0,vy:0};
    for(const [x,z] of route.slice(1)){
      for(let i=0;i<260&&Math.hypot(p.x-x,p.z-z)>.25;i++){
        const len=Math.hypot(x-p.x,z-p.z);
        move(p,{x:(x-p.x)/len,z:(z-p.z)/len},1/60);
      }
      assert.ok(Math.hypot(p.x-x,p.z-z)<.26,'blocked approaching '+x+','+z);
    }
  }
});

test('wardrobe saves all looks and rejects impossible character IDs',()=>{
  for(let species=0;species<9;species++)for(let outfit=0;outfit<8;outfit++)for(let hat=0;hat<4;hat++){
    const p=passport({species,outfit,hat,stamps:[0,1,2,3,4,5]});
    assert.deepEqual([p.species,p.outfit,p.hat],[species,outfit,hat]);
  }
  for(const n of [null,{},9,-1,1.5,'2']){
    const p=passport({species:n,outfit:n});
    assert.deepEqual([p.species,p.outfit],[0,0]);
  }
  assert.equal(passport({outfit:8}).outfit,0);
});

test('legacy and fully specified avatar packets pass, partial or malformed packets fail',()=>{
  const data={x:24,z:-10,air:0,yaw:0,speed:1,wave:false,name:'Pip',color:'#ff7046',hat:0,score:0};
  const valid=extra=>validPacket({id:'a'.repeat(32),seq:1,at:1000,kind:'state',data:{...data,...extra}},1000);
  assert.ok(valid({}));
  assert.ok(valid({species:8,outfit:7}));
  for(const extra of [{species:1},{outfit:1},{outfit:8,species:0},{species:9,outfit:0},{species:2,outfit:3,other:true}]){
    assert.equal(valid(extra),false);
  }
});
