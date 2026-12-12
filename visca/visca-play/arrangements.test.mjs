import test from 'node:test';
import * as api from './arrangements.js';

function verifyArrangements({drumSet,bookRounds,bookWind}){
 let checks=0;
 const ok=(b,msg)=>{if(!b)throw Error(msg);checks++};
 const chart=drumSet(),{notes,sections,end}=chart;
 ok(JSON.stringify(chart)===JSON.stringify(drumSet()),"determinism");
 ok(notes.length===147 && sections.length===4,"set shape");
 ok(notes[0].t===2.5 && sections[0].at===2.5,"count-in");
 ok(end>=95 && end-notes.at(-1).t>=2,"end padding");
 ok(notes.every(({t,lane},i)=>Number.isFinite(t)&&(lane===0||lane===1)
   &&(!i||t-notes[i-1].t>=.235-1e-9)),"lane and spacing");
 ok(sections.slice(1).every(s=>{
   const i=notes.findIndex(n=>n.t===s.at);
   return i>0 && s.at-notes[i-1].t>=3;
 }),"true breaks");
 const next=drumSet();next.notes[0].t=99;
 ok(drumSet().notes[0].t===2.5,"isolated charts");
 ok(bookRounds.length===4 && new Set(bookRounds.map(r=>r.title)).size===4,"round titles");
 ok(bookWind(-1,2)===0 && bookWind(0,14)===0 && bookWind(0,NaN)===0,"bounds");
 function survive(r,guided){
   let tilt=0,speed=0,dir=0,over=0;
   for(let k=0;k<1680;k++){
     if(guided && k%40===0)dir=Math.abs(tilt)>12?-Math.sign(tilt):0;
     const w=bookWind(r,k/120);
     if(!Number.isFinite(w))throw Error("nonfinite wind");
     speed+=(w+144*dir+tilt-3*speed)/120;
     tilt+=speed/120;
     over=Math.abs(tilt)>35?over+1:0;
     if(over>=60)return false;
   }
   return true;
 }
 for(let r=0;r<bookRounds.length;r++){
   ok(!survive(r,false),"idle is not a win");
   ok(survive(r,true),"counter-steering clears");
 }
 return checks;
}

test('arrangements rules and recovery',()=>{verifyArrangements(api)});
