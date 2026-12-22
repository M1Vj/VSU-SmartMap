import test from 'node:test';
import assert from 'node:assert/strict';
import {score,chart,clues,daily,manilaDay} from './pinpoint.js';
import {tour,streetView} from './campus.js';
import {canStand} from './motion.js';

test('all ten clues lead to walkable approaches and lie on the displayed map',()=>{
  for(const id of Object.keys(clues)){
    const b=tour.find(b=>b.id===id),p=streetView(b);
    assert(canStand(p.x,p.z));
    const [x,y]=chart().pos({x:b.cx,z:b.cz});
    assert(x>12&&x<468&&y>32&&y<344,id);
    const back=chart().world(x,y);
    assert(Math.hypot(back.x-b.cx,back.z-b.cz)<1e-9);
    assert.deepEqual(chart(back,3).pos(back),[240,172]);
  }
});

test('the route flips at midnight in Manila and stays identical across input order',()=>{
  const ids=Object.keys(clues),day=manilaDay(new Date('2026-12-11T16:00:00Z'));
  assert.equal(day,'2026-12-12');assert.equal(manilaDay(new Date('2026-12-11T15:59:59Z')),'2026-12-11');
  const route=daily(ids,day);
  assert.equal(new Set(route).size,5);
  assert.deepEqual(route,daily([...ids,ids[1]].reverse(),day));
  assert.notDeepEqual(route,daily(ids,'2026-12-11'));
  assert.throws(()=>daily(ids,'2026-02-29'));
});

test('hints cap rewards, the half-score radius is 25 m, invalid distances earn nothing',()=>{
  assert.equal(score(0,false),1000);assert.equal(score(0,true),850);
  assert.equal(score(25,false),500);assert.equal(score(25,true),425);
  for(let n=1;n<1000;n++)assert(score(n,false)<=score(n-1,false));
  for(const d of [-1,Infinity,NaN])assert.equal(score(d,false),0);
});
