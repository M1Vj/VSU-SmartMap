import test from 'node:test';
import * as api from './expedition-season.js';

function verifySeason({freshSeason:F,restoreSeason:R,advanceSeason:A,seasonGoals:G}){
  const J=JSON.stringify, loss={won:false,score:0};
  let checks=0;
  const ok=(b,msg)=>{if(!b)throw Error(msg);checks++};
  const start=J(F()), first=G(F()).goals[0].game;
  for(const raw of [null,"{",false,{v:99}]) ok(J(R(raw))===start,"bad save");
  for(const g of ["photo","__proto__","constructor"]) ok(J(A(F(),g,loss))===start,"key");
  for(const r of [null,{}, {won:1,score:0},
    ...[NaN,Infinity,-1,"2"].map(score=>({won:true,score}))])
    ok(J(A(F(),first,r))===start,"bad result");
  const pair=G(F()).goals.slice(-2);
  for(const {game} of pair){
    const s=A(F(),game,loss), other=pair.find(g=>g.game!==game).game;
    ok(!G(s).goals.some(g=>g.game===other) && J(A(s,other,loss))===J(s),"fork");
  }
  const games=new Set();
  const run=(side,mode)=>{
    let s=F(),p=0;
    for(let i=0;i<150;i++){
      const before=J(s),u=G(s);
      ok(u.progress>=p&&u.progress<=1&&Number.isFinite(u.progress),"progress");
      p=u.progress;
      if(u.finished){
        ok(p===1&&s.souvenir.route.length===7&&J(A(s,first,loss))===before,"finish");
        return {attempts:i,route:s.souvenir.route.join("/"),badges:s.souvenir.badges};
      }
      const goals=u.goals.filter(g=>!g.done);
      const g=goals[side?goals.length-1:0].game;
      games.add(g);
      const r={won:mode===1||(mode===2&&i%2===0),score:10};
      const next=A(s,g,r);
      ok(J(s)===before&&J(next)===J(A(s,g,r)),"purity");
      s=R(J(next));
      ok(J(s)===J(next),"resume");
    }
    throw Error("journey stalled");
  };
  const runs=[0,1].map(side=>[0,1,2].map(mode=>run(side,mode)));
  ok(runs.every(([losses,wins])=>losses.attempts>wins.attempts),"pacing");
  ok(runs.every(([,wins])=>wins.badges===7),"clean run earns every stamp");
  ok(runs[0][0].route!==runs[1][0].route&&games.size===6,"replay range");
  ok(J(F())===start,"restart");
  const bad={v:1,route:[{game:"dash"},{game:"books"},{game:"pin"}],
    steps:{dash:999,pin:999,constructor:40},souvenir:{title:"fake"}};
  const recovered=R(bad);
  ok(recovered.route.length===1&&recovered.steps.dash===2&&
    !Object.hasOwn(recovered.steps,"constructor")&&!recovered.souvenir,"sanitize");
  return {checks,runs};
}

test('expedition-season rules and recovery',()=>{verifySeason(api)});
