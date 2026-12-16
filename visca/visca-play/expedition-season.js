const chapters = [
  ["Centennial Gate","Get your bearings, then pick the pace of your first walk.",
    [["pin",1]],["dash","trail"],1,"First Light",0],
  ["Oval Warm-up","Take a lap and choose precision or a longer route.",
    [["dash",2]],["circuit","trail"],2,"Steady Stride",1],
  ["Library Commons","Spend time with the stacks, then set the rhythm of the next leg.",
    [["books",2]],["drum","pin"],2,"Quiet Spark",2],
  ["Research Fields","Follow the trail and choose how to record the next stop.",
    [["trail",2],["pin",1]],["books","circuit"],2,"Field Notes",0],
  ["Amphitheater Set","Find the beat, then choose a fast finish or a quiet reset.",
    [["drum",2]],["dash","books"],3,"Second Wind",1],
  ["Shoreline Circuit","Run the circuit, then decide how to cross the final stretch.",
    [["circuit",3],["trail",2]],["pin","dash"],3,"Seabreeze",2],
  ["Visca Homecoming","Bring your notes and rhythm back for a final loop.",
    [["pin",3],["drum",2],["books",2]],["trail","circuit"],3,"Last Light",1] ];
const names = {dash:"Dash",circuit:"Circuit",drum:"Drumline",
  books:"Library League",trail:"Trail",pin:"Pinpoint"};
const sized = (n,max) => Number.isFinite(n)
  ? Math.max(0,Math.min(max,Math.trunc(n))) : 0;
const obj = x => x && typeof x==="object" && !Array.isArray(x) ? x : {};
const plan = (c,choice) => [...c[2],...(choice ? [[choice,c[4]]] : [])];
const cost = c => c[2].reduce((sum,[,need])=>sum+need,c[4]);
const total = chapters.reduce((sum,c)=>sum+cost(c),0);
export function freshSeason(){
  return {v:1,route:[],choice:null,steps:{},lost:false,
    badge:false,souvenir:null};
}

export function restoreSeason(raw){
  if(typeof raw==="string"){
    try{ raw=JSON.parse(raw);
}catch{ return freshSeason();
}
  }
  const o=obj(raw), s=freshSeason();
  if(o.v!==1) return s;
  if(Array.isArray(o.route)){
    for(const c of chapters){
      const row=obj(o.route[s.route.length]);
      if(!c[3].includes(row.game)) break;
      s.route.push({game:row.game,badge:row.badge===true});
    }
  }
  const c=chapters[s.route.length];
  if(!c){
    const badges=s.route.filter(r=>r.badge).length;
    s.souvenir={title:"Visca Expedition Passport",
      seal:badges>=5?"Sunrise Seal":badges>=2?"Trail Seal":"Campus Seal",
      route:s.route.map(r=>r.game),badges};
    return s;
  }
  s.choice=c[3].includes(o.choice)?o.choice:null;
  for(const [g,n] of plan(c,s.choice)){
    const value=sized(obj(o.steps)[g],n);
    if(value) s.steps[g]=value;
  }
  s.lost=o.lost===true;
  s.badge=o.badge===true;
  if(s.choice && plan(c,s.choice).every(([g,n])=>s.steps[g]>=n)){
    return restoreSeason({v:1,route:[...s.route,{game:s.choice,badge:s.badge}]});
  }
  return s;
}
 export function advanceSeason(state,game,result){
  const s=restoreSeason(state), c=chapters[s.route.length];
  if(!c || typeof game!=="string" || typeof result?.won!=="boolean" || !Number.isFinite(result.score)
    || result.score<0) return s;
  const fixed=c[2].find(([g])=>g===game);
  const fork=c[3].includes(game) && (!s.choice || s.choice===game);
  const need=fixed?.[1] ?? (fork?c[4]:0);
  const before=s.steps[game] ?? 0;
  if(!need || before>=need) return s;
  if(fork) s.choice=game;
  const won=result.won;
  s.steps[game]=Math.min(need,before+(won?2:1));
  const mode=c[6];
  if((mode===0 && before===0 && won) || (mode===1 && won)
    || (mode===2 && won && result.score>0)) s.badge=true;
  if(!won) s.lost=true;
  return restoreSeason(s);
}

export function seasonGoals(state){
  const s=restoreSeason(state), i=s.route.length, c=chapters[i];
  if(!c) return {title:s.souvenir.title,
    story:s.souvenir.seal+" · "+s.souvenir.badges+
      " bonus stamps. Passport complete!",goals:[],progress:1,finished:true};
  const bonus=["Win a goal on the first try",
    "Win a round, even after a miss",
    "Win a goal attempt with a positive score"][c[6]];
  const goals=[...plan(c,s.choice),
    ...(!s.choice?c[3].map(g=>[g,c[4],true]):[])].map(([game,n,alt])=>{
      const have=s.steps[game] ?? 0;
      return {game,remaining:Math.max(0,n-have),label:(alt&&i===0?(game==="dash"?"Carry the invitation · ":"Sketch the route · "):alt?"Choose one · ":"")+names[game]+
        " · "+have+"/"+n,done:have>=n};
    });
  const earned=chapters.slice(0,i).reduce((sum,p)=>sum+cost(p),0)
    +Object.values(s.steps).reduce((sum,n)=>sum+n,0);
  return {title:(i+1)+"/"+chapters.length+" · "+c[0],
    story:c[1],bonus:c[5]+" · "+(s.badge?"Stamp earned":bonus),
    goalCount:c[2].length+1,goals,progress:earned/total,finished:false};
}
