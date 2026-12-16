import {canStand, nearestOpen} from './motion.js';

export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const spawn={x:24,z:-10};
export const stops=[
  ['Upper Gate',44.62,-17.24,'Welcome to Visca!'],
  ['Library',319.58,90.26,'Quiet feet, busy minds.'],
  ['Athletic Oval',604,134,'One more lap?'],
  ['Beach Garden',-509,22,'A sea breeze from Camotes.'],
  ['Frog Fountain',-78,178.7,'Hop in for a splash.'],
  ['Administration',471,-285.5,'A stop at Search for Truth.'],
].map(([name,x,z,caption],id)=>{
  const pt=nearestOpen(x,z);
  // Find a clear approach for the shuttle. Leave the actual stamp to the player.
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16+(id===0?2.139:id===1?-2.128:0);
    const dx=Math.cos(a),dz=Math.sin(a);
    if(Array.from({length:22},(_,j)=>canStand(pt.x-dx*j,pt.z-dz*j)).every(Boolean)){
      return {...pt,id,name,caption,arrival:{x:pt.x-dx*14,z:pt.z-dz*14}};
    }
  }
  return {...pt,id,name,caption,arrival:nearestOpen(pt.x-12,pt.z)};
});
stops[0].arrival=spawn;
export const bells=[{x:29.4,z:-10.9},{x:33.8,z:-14.9},{x:39.8,z:-14.4},stops[0]];
const len=distance(spawn,stops[0]);
const dx=(stops[0].x-spawn.x)/len,dz=(stops[0].z-spawn.z)/len;
const along=p=>(p.x-spawn.x)*dx+(p.z-spawn.z)*dz;
const across=p=>(p.z-spawn.z)*dx-(p.x-spawn.x)*dz;
export function newRun(){return {time:-3,hit:0,miss:0,clean:0,next:0,done:false}}
export function stepRun(run,from,to,dt){
  if(run.done)return;
  run.time+=dt;
  if(run.time<0)return;
  const start=along(from),end=along(to);
  if(Math.abs(across(to))>5||end<-4||run.time>=8){run.done=true;return}
  while(run.next<bells.length&&start<along(bells[run.next])&&end>=along(bells[run.next])){
    const bell=bells[run.next++];
    const t=(along(bell)-start)/(end-start);
    const offset=Math.abs(across(from)+(across(to)-across(from))*t-across(bell));
    if(run.next===4){
      run.done=true;
      if(offset<=4)run.result=Math.max(.01,run.time-dt*(1-t)+run.miss*.5-(run.clean===3?.25:0));
    }else if(offset<=1.25){
      run.hit++;
      if(offset<=.5)run.clean++;
    }else run.miss++;
  }
}
export const outfits=[
  ['Gate Rookie','#234f78','Bare horns',()=>true],
  ['Shore Stroller','#f4b63f','Visit Beach Garden',s=>s.includes(3)],
  ['Sprout Scout','#24704c','Visit the Oval and Frog Fountain',s=>s.includes(2)&&s.includes(4)],
  ['Tassel Trotter','#713e8d','Fill your passport',s=>s.length===6]
];
// Keep each live tab's avatar. Commit only its edits to the shared device save.
export function mergePassport(stored,before,after){
  const merged=passport(stored);
  for(const key of ['name','color','species','outfit','hat','quiet']){
    if(after[key]!==before[key])merged[key]=after[key];
  }
  const added=after.stamps.filter(id=>!before.stamps.includes(id));
  const fresh=added.filter(id=>!merged.stamps.includes(id));
  merged.stamps.push(...fresh);
  merged.coins+=after.coins-before.coins-10*(added.length-fresh.length);
  for(const k of ['books','cheer','circuit','pinpoint','trail'])merged[k]=Math.max(merged[k],after[k]);
  if(after.best)merged.best=Math.min(merged.best||Infinity,after.best);
  return passport(merged);
}

export function passport(saved={}){
  const stamps=stops.filter(s=>Array.isArray(saved?.stamps)&&saved.stamps.includes(s.id)).map(s=>s.id);
  const count=n=>Number.isInteger(n)&&n>=0&&n<1e8?n:0;
  return {
    name:typeof saved?.name==='string'&&/^[\p{L}\p{N} _-]{1,16}$/u.test(saved.name)&&saved.name.trim()?saved.name:'Pip',
    color:/^#[0-9a-f]{6}$/i.test(saved?.color)?saved.color:'#ff7046',
    species:count(saved?.species)<=8?count(saved?.species):0,
    outfit:count(saved?.outfit)<=7?count(saved?.outfit):0,
    hat:outfits.findIndex((item,i)=>i===saved?.hat&&item[3](stamps))>0?saved.hat:0,
    stamps, coins:count(saved?.coins), best:typeof saved?.best==='number'&&saved.best>0&&saved.best<12?saved.best:null,
    trail:count(saved?.trail),pinpoint:count(saved?.pinpoint),cheer:count(saved?.cheer),circuit:count(saved?.circuit),
    books:Math.min(120,count(saved?.books)),quiet:!!saved?.quiet
  };
}
