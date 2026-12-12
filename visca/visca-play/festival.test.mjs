import test from 'node:test';
import assert from 'node:assert/strict';
import {circuit,newCircuit,stepCircuit,steer,newCheer,tickCheer,hitCheer} from './festival.js';
import {move,canStand} from './motion.js';
import {passport,mergePassport} from './activities.js';

test('a forward-only player completes the mapped oval at both speeds, with a bonus for jumps',()=>{
  const lap=(sprint,jump)=>{
    const p={...circuit.at(-1),yaw:0,vx:0,vz:0,speed:0,vy:0,air:0};
    const s=newCircuit(),camera={yaw:0},dt=1/60;
    while(!s.done){
      const before={...p},gate=circuit[s.next];
      steer(camera,p,gate,dt);
      const d=Math.hypot(gate.x-p.x,gate.z-p.z);
      if(s.time>=0)move(p,{sprint,x:Math.sin(camera.yaw),z:Math.cos(camera.yaw),jump:jump&&gate.jump&&d<2.65+p.speed*.36},dt);
      assert(canStand(p.x,p.z));
      stepCircuit(s,before,p,dt);
    }
    assert(s.won);assert.equal(s.next,circuit.length);
    return s;
  };
  const walk=lap(false,false),run=lap(true,false),skilled=lap(true,true);
  assert(run.time<walk.time);assert(skilled.score>run.score);
  assert.equal(skilled.combo,circuit.length);
});

test('checkpoint crossings are swept in order, never before the start or beyond timeout',()=>{
  const from={x:0,z:0,air:0},to={x:16,z:0,air:1},gates=[{x:4,z:0},{x:12,z:0,jump:true}];
  const s=newCircuit();
  stepCircuit(s,from,to,1,gates);assert.equal(s.next,0);
  s.time=0;stepCircuit(s,from,to,.5,gates);assert(s.won);assert.equal(s.combo,2);
  const expired={...newCircuit(),time:64.8};
  stepCircuit(expired,from,to,.5,gates);assert(!expired.won&&expired.done);assert.equal(expired.next,1);
  const miss={...newCircuit(),time:0};
  stepCircuit(miss,{...from,z:3},{...to,z:3},1,gates);assert.equal(miss.next,0);
});

test('58 on-beat strikes score exactly once, mistimed and wrong hands break the streak',()=>{
  const s=newCheer();
  for(const n of s.notes){
    tickCheer(s,n.t-s.time);hitCheer(s,n.lane);
  }
  tickCheer(s,1);hitCheer(s,0);
  assert(s.done);assert.equal(s.hits,58);assert.equal(s.best,58);assert.equal(s.score,8425);
  const bad=newCheer();
  tickCheer(bad,2.5);hitCheer(bad,1);hitCheer(bad,0);
  assert.equal(bad.score,0);assert.equal(bad.next,1);
  tickCheer(bad,30);assert.equal(bad.next,58);assert(bad.done);
});

test('interleaved race and drum records survive a stale tab save',()=>{
  const fresh=passport(),a=passport({cheer:8300,circuit:1420}),b=passport({cheer:4000,circuit:2120});
  const saved=mergePassport(a,fresh,b);
  assert.equal(saved.cheer,8300);assert.equal(saved.circuit,2120);
});
