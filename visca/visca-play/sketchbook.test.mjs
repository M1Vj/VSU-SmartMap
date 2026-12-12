import test from 'node:test';
import assert from 'node:assert/strict';
import {newWalk,follow,answerSketch,chapters} from './sketchbook.js';
import {move,canStand} from './motion.js';

for(const sprint of [false,true])test('the sketchbook route clears the campus at '+(sprint?'running':'walking')+' speed',()=>{
  const run=newWalk(),camera={yaw:2.139},p={x:24,z:-10,yaw:2.139,air:0,vy:0,vx:0,vz:0,speed:0};
  for(const [i,chapter] of chapters.entries()){
    for(let j=0;j<6000&&!run.reading;j++){
      follow(run,p,camera,1/60);
      if(run.reading)break;
      move(p,{x:Math.sin(camera.yaw),z:Math.cos(camera.yaw),sprint},1/60);
      assert(canStand(p.x,p.z));
    }
    assert(run.reading,JSON.stringify([run.stage,run.next,p.x,p.z]));
    assert.equal(answerSketch(run,(chapter.answer+1)%3),false);
    assert.equal(run.stage,i);assert(answerSketch(run,chapter.answer));
    assert.equal(answerSketch(run,chapter.answer),undefined);
    p.vx=p.vz=0;
  }
  assert.equal(run.score,600);
});
