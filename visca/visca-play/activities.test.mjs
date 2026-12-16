import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergePassport,passport,stops,newRun,stepRun,bells,spawn,distance} from './activities.js';
import {canStand,move} from './motion.js';

test('every shuttle arrival has a clear walk to the stamp',()=>{
  for(const s of stops){
    const p={...s.arrival};
    const len=distance(p,s);
    assert.ok(len>10);
    for(let i=0;i<210&&distance(p,s)>1;i++){
      move(p,{x:(s.x-s.arrival.x)/len,z:(s.z-s.arrival.z)/len},1/60);
      assert.ok(canStand(p.x,p.z));
    }
    assert.ok(distance(p,s)<1,s.name);
  }
});
test('Bell Dash scores a precise weave, a miss, and expiration independently',()=>{
  const run=newRun();run.time=0;
  let prev=spawn;
  for(const to of bells){stepRun(run,prev,to,.5);prev=to}
  assert.equal(run.result,1.75);
  assert.equal(run.clean,3);
  const miss=newRun();miss.time=0;
  stepRun(miss,spawn,{x:46,z:-20},2);
  assert.ok(miss.done&&miss.miss>0&&miss.result>2);
  const expired=newRun();
  stepRun(expired,spawn,spawn,11);
  assert.ok(expired.done&&!expired.result);
  stepRun(expired,spawn,bells[3],1);
  assert.equal(expired.next,0);
});
test('interleaved tabs keep records, count each stamp once and preserve independent edits',()=>{
  const initial=passport(),winner=passport({stamps:[0],coins:15,best:2,species:8});
  const stale=passport({quiet:true,books:90,best:3,coins:9});
  let saved=mergePassport(winner,initial,stale);
  assert.deepEqual(saved,passport({...winner,books:90,quiet:true,coins:24}));
  saved=mergePassport(saved,stale,passport({...stale,stamps:[0,1],coins:29}));
  assert.deepEqual(saved,passport({...winner,books:90,quiet:true,coins:34,stamps:[0,1]}));
});
test('invalid storage cannot unlock hats or inject a name',()=>{
  const corrupt=passport({name:'<svg>',hat:3,stamps:[0,0,1,-1,9],coins:-1});
  assert.deepEqual(corrupt.stamps,[0,1]);assert.equal(corrupt.hat,0);assert.equal(corrupt.name,'Pip');
  assert.equal(passport({hat:3,stamps:[0,1,2,3,4,5]}).hat,3);
  assert.equal(passport(null).coins,0);
});
