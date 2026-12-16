import {circuit,newCircuit,stepCircuit,steer,mountCheer,strike} from './festival.js';
import {expedition} from './expedition.js';
import {newWalk,chapters,answerSketch,follow} from './sketchbook.js';
import {clues} from './pinpoint.js';
import {studio} from './wardrobe.js';
import {alternateViews,closeCrests,blueHallId,directory,gate,overlooks,tour,references,streetView,fromMap,toMap,pinView} from './campus.js';
import {icon,paintIcons} from './icons.js';
import {makeView} from './view.js';
import {move} from './motion.js';
import {bindInput} from './input.js';
import {stops,distance,bells,newRun,stepRun,passport,mergePassport} from './activities.js';
import {drawMap} from './atlas.js';
import {createRoom} from './network.js';
import {realtime} from './config.js';
import {drumSet,bookRounds,bookWind} from './arrangements.js';
import {freshSeason,restoreSeason,advanceSeason,seasonGoals} from './expedition-season.js';
import {playBalance} from './balance.js';

export function mountGame(host=document,options={}){
  const events=new AbortController();
  try{
    return startGame(host,options,events);
  }catch(error){
    events.abort();
    throw error;
  }
}

function startGame(host,{lat,lng,pinName,pinCode,heading,onExit,onPhotos},events){
const {signal}=events;
const onDispose=fn=>signal.addEventListener('abort',fn,{once:true});
const $=id=>host.getElementById(id);
paintIcons(host);
const canvas=$('world'),modal=$('modal'),body=$('content');
const view=makeView(canvas,signal);
onDispose(view.dispose);
const fitting=studio($('portrait'));
onDispose(()=>fitting.dispose());
const storage='visca-play.v1';
function load(){
  try{return passport(JSON.parse(localStorage.getItem(storage)))}catch{return passport()}
}
const data=load();
let previous=passport(data),photosOpen=false;
let now=0,waving=0,notified=0,echo=0,run=null,cleanup,mode='explore',target=0,duet,drum;
const p={...fromMap(lat,lng),vx:0,vz:0,yaw:2.139,air:0,vy:0,speed:0};
const camera={yaw:Number.isFinite(heading)?heading:p.yaw,pitch:.235,zoom:7.8};
function returnToMap(){
  onExit?.({...toMap(p),heading:camera.yaw,portrait:$('portrait').toDataURL()});
}
if(onExit){
  $('place').hidden=true;$('exitGame').hidden=false;
  $('exitGame').onclick=returnToMap;
  $('tourExit').hidden=false;$('tourExit').onclick=returnToMap;
}
fitting.badge(data);
let hero=view.actor(data);
// Greet players face to face, then turn into their first stride.
p.yaw+=Math.PI;
hero.snap(p.yaw);
const peers=new Map(),muted=new Set();
const params=new URLSearchParams(location.search);
let room=/^[\w-]{1,24}$/.test(params.get('room')||'')?params.get('room'):'visca';
let channel,status,ctx;
onDispose(()=>channel?.close());
onDispose(()=>ctx?.close());
onDispose(()=>cleanup?.());
function notify(text,duration=3){
  $('notice').textContent=text;$('notice').hidden=false;notified=now+duration;
}
function save(){
  const before=previous,after=previous=passport(data);
  const failed=()=>{if(!signal.aborted)notify('Save unavailable · progress stays in this tab')};
  const write=()=>localStorage.setItem(storage,JSON.stringify(mergePassport(load(),before,after)));
  try{
    if(navigator.locks)navigator.locks.request(storage,write).catch(failed);
    else write();
  }catch{failed()}
  refresh();
}
function refresh(){
  $('name').textContent=data.name;
  $('total').textContent=data.coins;
  $('level').textContent='Lv. '+(1+Math.floor(data.coins/30))+' · '+(data.stamps.length===6?'Grad':'Explorer');
  $('xp').style.width=(data.coins%30/30*94+6)+'%';
  $('audio').innerHTML=icon(data.quiet?'muted':'sound');
}
function sound(kind){
  if(data.quiet||!window.AudioContext)return;
  ctx??=new AudioContext();
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  const notes={coin:[659,988],wave:[523,659,784],go:[784],win:[523,659,784,1047],jump:[392,523],miss:[247,196]};
  (notes[kind]||[523]).forEach((freq,i)=>{
    const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.075;
    o.type='sine';o.frequency.value=freq;g.gain.setValueAtTime(.0001,t);
    g.gain.exponentialRampToValueAtTime(.085,t+.014);g.gain.exponentialRampToValueAtTime(.0001,t+.32);
    o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.34);
  });
}
function leave(id){
  const other=peers.get(id);other?.actor?.remove();other?.label.remove();peers.delete(id);
  if(duet?.id===id){duet=null;notify('Partner left · start another duet in Games')}
}
const near=s=>Math.hypot(s.x-p.x,s.z-p.z,s.air-p.air)<=25;
function connect(){
  channel?.close();for(const id of peers.keys())leave(id);
  muted.clear();
  channel=createRoom({...realtime,room,onStatus:s=>status=s,onLeave:leave,
    onPeer(id,state){
      let other=peers.get(id);
      if(!other){
        const label=document.createElement('div');label.className='tag';label.hidden=true;$('labels').append(label);
        other={label,pos:{...state},state,until:0};peers.set(id,other);
      }
      if(other.state.color!==state.color||other.state.hat!==state.hat||other.state.species!==state.species||other.state.outfit!==state.outfit){other.actor?.remove();other.actor=null}
      if(state.wave&&!other.state.wave&&near(state)&&!muted.has(id))notify(state.name+' waved!  ·  Wave back',1.5);
      other.state=state;
    },
    onMessage(id,text){
      const other=peers.get(id);
      if(other&&!muted.has(id)&&near(other.state)){other.text=text;other.until=now+5;sound('go')}
    }
  });
}
function sendState(){
  channel.update({x:p.x,z:p.z,yaw:p.yaw,air:p.air,speed:p.speed,wave:now<waving,
    name:data.name,color:data.color,hat:data.hat,species:data.species,outfit:data.outfit,score:data.coins});
}
function show(title,id){
  cleanup?.();cleanup=null;input.reset();mode=id;
  $('title').textContent=title;body.replaceChildren();
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function close(){
  if(!run&&!offeredSeason)cancelSeasonRun();
  cleanup?.();cleanup=null;
  mode='explore';modal.close();canvas.focus({preventScroll:true});input.reset();
}
modal.oncancel=e=>{e.preventDefault();close()};
$('close').onclick=close;
modal.addEventListener('click',e=>{
  const r=modal.getBoundingClientRect();
  if(e.target===modal&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))close();
});
function el(tag,text,parent=body,cls=''){
  const node=document.createElement(tag);node.className=cls;node.textContent=text;parent.append(node);return node;
}
const para=text=>el('p',text);
const row=()=>el('div','',body,'row');
function button(label,fn,parent=body,cls=''){
  const b=el('button',label,parent,cls);b.onclick=fn;return b;
}
const primary=(label,fn)=>button(label,fn,body,'primary');
function field(label,value,max){
  const box=el('input','');box.value=value;box.maxLength=max;box.placeholder=label;
  box.setAttribute('aria-label',label);box.autocomplete='off';return box;
}
function profile(){
  show('Your character','profile');
  cleanup=fitting.open({body,el,button,field,data,apply(look){
    Object.assign(data,look);save();hero.remove();hero=view.actor(data);
    p.yaw=camera.yaw+Math.PI;hero.snap(p.yaw);close();wave();sendState();
  }});
}
let lens=null,bearing=-1;
function scenic(active){
  if(active===canvas.classList.contains('scenic'))return;
  canvas.classList.toggle('scenic',active);
  $('fieldPage').hidden=$('bearing').hidden=!active;
  view.resize();
}
function drawCompass(){
  const degrees=((180-Math.round(camera.yaw*180/Math.PI))%360+360)%360;
  if(degrees===bearing)return;
  bearing=degrees;
  const strip=$('compass'),ctx=strip.getContext('2d');
  strip.setAttribute('aria-label',degrees+' degrees clockwise from north');
  ctx.clearRect(0,0,800,110);ctx.textAlign='center';ctx.font='bold 24px system-ui';
  const labels=['N','NE','E','SE','S','SW','W','NW'];
  for(let d=-48;d<=48;d++){
    const a=(degrees+d+360)%360,x=400+d*8;
    if(a%3)continue;
    ctx.fillStyle=a%15?'#8dbeb0':'#fffbe9';
    ctx.fillRect(x-1,5,2,a%15?12:26);
    if(!(a%15)&&Math.abs(d)>9&&Math.abs(d)<46)ctx.fillText(labels[a/45]||a+'°',x,77);
  }
  ctx.fillStyle='#ffce52';ctx.beginPath();ctx.moveTo(387,2);ctx.lineTo(413,2);ctx.lineTo(400,27);ctx.fill();
  ctx.font='900 40px system-ui';ctx.fillText(degrees+'°',400,82);
}
$('recenter').onclick=()=>{
  const {x,z,tx,tz}=streetView(lens);
  camera.yaw=photoHeading(lens,tx-x,tz-z);camera.pitch=.012;
};
function photoHeading(b,dx,dz,zoom=b.telephoto){
  if(zoom&&closeCrests[b.id])return Math.PI-closeCrests[b.id].yaw*Math.PI/180;
  return b.id==='ridge-beach'?Math.PI-67.49*Math.PI/180:Math.atan2(dx,dz);
}
function walkthrough(){
  scenic(false);lens=null;$('tour').hidden=true;$('hud').hidden=false;$('labels').hidden=false;
  camera.pitch=.17;camera.zoom=7.8;input.reset();canvas.focus({preventScroll:true});
}
let northPorch=false;
function visit(b,porch=false){
  northPorch=porch;
  const library=b.id==='b-1052839759';
  const other=alternateViews[b.id];
  const {x,z,tx,tz}=b.overlook||!porch?streetView(b):other?other:library?{x:323.9,z:97.1,tx:315.4,tz:83.6}:{x:143.7,z:-316.65,tx:146.8,tz:-314.9};
  stopActivities();
  Object.assign(p,{x,z,vx:0,vz:0,vy:0,speed:0,air:0});
  camera.yaw=p.yaw=photoHeading(b,tx-x,tz-z,porch);
  camera.zoom=library&&porch?1.5:b.id===blueHallId?(porch?3.3:.8):b.id==='b-1058619377'?2.25:7.8;camera.pitch=.012;hero.snap(p.yaw);
  close();lens=b.overlook?{...b,telephoto:porch}:other?{...b,reverse:porch}:b;$('tourName').textContent=b.name+'  ▾';
  $('sideView').hidden=!other&&b.id!==blueHallId&&!library&&!b.overlook;
  scenic(!!b.overlook);
  $('recenter').textContent=b.id==='seaward'?'Face west':'Center the ridge';
  $('photos').hidden=!onPhotos||!!b.overlook;
  $('sideView').textContent=b.overlook?(porch?'Wide view':'Look closer'):library?(porch?'Full façade':'Front doors'):porch?'Room door':'Covered walk';
  if(other)$('sideView').textContent=porch?other.back:other.label;
  const needsView=['b-191787017','b-191786993','b-1055662251','b-191787029','b-360441637','b-191787013',
    'b-360442702','b-360442703','b-360442704','b-360082419','b-191786969','b-191786975','b-246194716'].includes(b.id);
  $('estimate').textContent=b.id==='b-360442704'?'Historic reconstruction · Location uncertain':
    'Estimated exterior · Help verify the entrance and roof';
  $('photos').setAttribute('aria-label','Upload photo for '+b.name);
  $('estimate').hidden=!needsView;
  $('compare').hidden=!references[b.id];
  if(references[b.id])$('compare').href=references[b.id];
  else $('compare').removeAttribute('href');
  $('tour').hidden=false;$('hud').hidden=true;$('labels').hidden=true;
  sound('go');sendState();
}
function photos(){
  if(modal.open)close();
  input.reset();
  photosOpen=!!onPhotos;
  // A confirmed launch pin may have a legacy code. After changing stops,
  // prefer the current directory alias and never reuse the previous pin.
  const samePin=lens && arrival?.id===lens.id;
  onPhotos?.({...toMap(lens?{x:lens.cx,z:lens.cz}:p),
    name:samePin?pinName:lens?.mapName||lens?.name,
    code:samePin?pinCode:lens?.mapCode||(lens?.mapName?undefined:lens?.code),
    unmatched:!lens||lens.unmatched});
}
for(const id of ['hudUpload','photos']){
  $(id).hidden=!onPhotos;
  $(id).onclick=onPhotos?event=>{event.stopPropagation();photos()}:null;
}
$('sideView').onclick=()=>visit(lens,!northPorch);
$('walk').onclick=walkthrough;
$('tourName').onclick=()=>{walkthrough();buildings()};
for(const [id,delta] of [['previous',-1],['next',1]]){
  $(id).onclick=()=>visit(tour[(tour.findIndex(item=>item.id===lens.id)+tour.length+delta)%tour.length]);
}
window.addEventListener('keydown',event=>{
  if(!lens)return;
  if(event.key==='Escape'){event.preventDefault();walkthrough()}
  else if(/^(?:[wasdmeghpf]|Arrow\w+| |Enter)$/i.test(event.key)&&!(event.composedPath()[0] instanceof HTMLButtonElement))walkthrough();
},{signal});
function buildings(){
  show('Campus places','directory');
  const query=field('Find a building or code','',70);
  para('Choose a place to visit. Building outlines come from the campus map. Heights and façades are estimates. Travel ends your current game.');
  const placeAliases={'b-191787031':'Gymnatorium','b-191787022':'Sunflower Dormitory','b-191787026':'Student Center Multifaith Nursing','b-191787024':'Graduate School','b-191786986':'Tourism Hospitality'};
  const results=el('div','',body,'directory');
  function list(){
    results.replaceChildren();
    const term=query.value.trim().toLowerCase();
    for(const b of tour){
      if(![b.name,b.code,b.mapName,b.mapCode,b.category,placeAliases[b.id],
        b.id==='b-1058619381'?'ARIC':b.code==='PHILROOT'?'PhilRootcrops':''].join(' ').toLowerCase().includes(term))continue;
      const item=button(b.name,()=>visit(b),results);
      el('small',Math.round(distance(p,{x:b.cx,z:b.cz}))+' m',item);
    }
    if(!results.childElementCount)el('p','No matching place.',results);
  }
  query.oninput=list;list();
  button('Back to passport',map);
}
function stopActivities(){run=null;duet=null;$('race').hidden=true}
function travel(s){
  stopActivities();target=s.id;
  Object.assign(p,s.arrival,{vx:0,vz:0,vy:0,speed:0,air:0});
  p.yaw=camera.yaw=Math.atan2(s.x-p.x,s.z-p.z);camera.pitch=.235;camera.zoom=7.8;
  hero.snap(p.yaw);close();sound('go');sendState();
}
function map(){
  show('Campus passport','map');
  const tours=row();
  button('Gate tour',()=>visit(gate),tours,'primary');
  button('Mt. Pangasugan',()=>visit(overlooks[0]),tours);
  button('Explore '+directory.length+' named buildings',buildings,tours);
  if(onPhotos)button('Photo missions · +10 per approved view',photos,body,'primary');
  const atlas=el('canvas','');atlas.id='atlas';atlas.width=900;atlas.height=665;
  drawMap(atlas,p,camera.yaw,peers,data.stamps,true);
  para(data.stamps.length+'/6 stamps · Choose a shuttle stop, then walk through its star. Travel ends your current game.');
  const list=el('div','',body,'stops');
  stops.forEach(s=>button((s.id+1)+'. '+s.name+(data.stamps.includes(s.id)?' ✓':''),()=>travel(s),list));
  button('Explore on foot',close);
}
function card(title,desc,fn){
  const b=button('',fn,body,'card');el('b',title,b);el('p',desc,b);
}
const SEASON_KEY="visca-season.v1";
let seasonState=freshSeason(), seasonSaveOK=true;
function reloadSeason(){
  if(!seasonSaveOK)return;
  try{seasonState=restoreSeason(localStorage.getItem(SEASON_KEY))}
  catch{seasonSaveOK=false}
}
reloadSeason();
let offeredSeason=null, activeSeason=null;
function saveSeason(s){
  seasonState=s;
  try{localStorage.setItem(SEASON_KEY,JSON.stringify(s));seasonSaveOK=true;}
  catch{seasonSaveOK=false;}
}
function cancelSeasonRun(){offeredSeason=activeSeason=null;}
function launchSeason(game){
  if(activeSeason || offeredSeason) return;
  if(!seasonGoals(seasonState).goals.some(g=>g.game===game&&!g.done)) return;
  const run={game,chapter:seasonState.route.length};
  offeredSeason=run;
  activeSeason=null;
  try{ ({dash,circuit:raceOval,drum:drumline,books:startBookSeries,
    trail:startWalk,pin:pinpoint})[game]();
}
  finally{if(offeredSeason===run) offeredSeason=null;}
}
function claimSeason(game){
  const run=offeredSeason;
  offeredSeason=activeSeason=null;
  if(run?.game!==game) return null;
  activeSeason=run;
  return (won,score)=>activeSeason===run && recordSeason(game,won,score);
}
function recordSeason(game,won,score){
  if(!activeSeason || activeSeason.game!==game) return false;
  reloadSeason();
  const chapter=activeSeason.chapter;
  activeSeason=null;
  if(chapter===seasonState.route.length)saveSeason(advanceSeason(seasonState,game,{won,score}));
  if(!seasonSaveOK) para("Progress is kept for this visit only.");
  primary("Return to expedition",seasonMenu);
  return true;
}
function seasonMenu(){
  cancelSeasonRun();reloadSeason();
  stopActivities();
  const vm=seasonGoals(seasonState), done=Math.floor(vm.progress*100);
  show(vm.title,"season");
  const complete=vm.goals.filter(g=>g.done).length;
  const tally=el("div","",body,"chapter-tally");
  el("b",vm.finished?"Passport complete":complete+" of "+vm.goalCount+" goals this chapter",tally);
  el("small",done+"% of expedition",tally);
  const meter=el("progress","",tally);meter.max=vm.goalCount??1;meter.value=vm.finished?1:complete;
  meter.setAttribute("aria-label","Chapter goals");
  para(vm.story);
  if(vm.bonus)el("small",vm.bonus,body,"stamp-goal");
  if(!seasonSaveOK) para("Progress is kept for this visit only.");
  if(vm.finished){
    const labels={dash:"Dash",circuit:"Circuit",drum:"Drumline",
      books:"Library League",trail:"Trail",pin:"Map Pin"};
    para("Your route · "+seasonState.souvenir.route.map(g=>labels[g]).join(" / "));
  }else{
    for(const [i,g] of vm.goals.entries()){
      if(!seasonState.choice&&i===vm.goals.length-2)el("b","Choose one route · Finish to lock it in");
      if(g.done) para("✓ "+g.label);
      else {
        const [action,win]=({
          dash:["Finish the sprint","3 bells"],pin:["Finish five views","3,000 points"],
          trail:["Finish three sketches","600 points"],drum:["Finish four movements","70% hits"],
          books:["Finish four rounds","3 clears or a rally"],circuit:["Finish the race","1 lap in time"]
        })[g.game];
        card(g.label,action+" for 1 step. "+(g.remaining>1?"Earn 2 instead with ":"Win with ")+win+".",()=>launchSeason(g.game));
      }
    }
  }
  if(vm.progress>0) button("Restart expedition…",()=>{
    show("Restart expedition?","season");
    para("This clears your local route and passport.");
    primary("Restart",()=>{saveSeason(freshSeason());seasonMenu();});
    button("Keep progress",seasonMenu);
  });
  button("Games",games);
}
function games(){
  show('Campus games','games');
  if(run||duet)button('End current challenge',()=>{stopActivities();close()});
  card('Visca Expedition','Seven chapters across campus. Choose your route and earn a keepsake passport. Progress saves on this device.',seasonMenu);
  card('Lost Sketchbook','A walking mystery in three sketches. Follow the green notebook or play from illustrated clues. Best '+data.trail+'/900.',startWalk);
  card('Pinpoint','Five mystery views, one daily route. Pin each landmark and visit your misses. Best '+data.pinpoint+'/5000.',pinpoint);
  card('Oval Circuit','Hold forward to follow the track. Jump for orange arches to keep your streak. Best '+data.circuit+' pts.',raceOval);
  card('Drumline','Four movements, 147 notes and a fast finale. Best '+data.cheer+' pts.',drumline);
  card('Library League','Four rounds of Book Balance. Master changing gusts and pull off a last-round rally.',startBookSeries);
  card('Drumline practice','Warm up with the 31-second campus chant.',()=>drumline(true));
  card('Bell Dash', 'Sprint through three bells at the gate. Miss one and add half a second. '+(data.best?'Best '+data.best.toFixed(2)+' s':'Beat 1.90 s for gold.'),dash);
  card('Book Balance','Keep the library stack upright for 12 flashes. Best '+data.books+'/120.',books);
  card('Wave Duet · 2 players','Meet a friend, wave together, then split up for an encore.',duetMenu);
  card('Campus passport','Collect six stamps and unlock new looks. '+data.stamps.length+'/6 found.',map);
  if(onPhotos)card('Photo missions','Help SmartMap document a real place. Earn 10 points for each new angle a reviewer accepts.',photos);
}
function startWalk(){
  travel(stops[0]);run=newWalk();run.expedition=claimSeason('trail');notified=0;readSketch();
}
function readSketch(){
  const chapter=chapters[run.stage],b=tour.find(item=>item.id===chapter.id);
  Object.assign(p,{vx:0,vz:0,speed:0,air:0,vy:0});
  show(chapter.title,'sketch');
  el('small','Lost Sketchbook · '+(run.stage+1)+' of 3');
  para(chapter.clue);
  if(!run.reading){
    para('Hold forward to follow the green book. The compass shows the next part of your walk.');
    primary('Continue on foot',close);
    button('Solve from illustration',()=>{run.reading=true;run.illustrated=true;readSketch()});
    button('End walk',()=>{stopActivities();close()});
    return;
  }
  const out=el('canvas','',body,'illustration');
  out.setAttribute('role','img');out.setAttribute('aria-label',clues[b.id][0]);
  hero.visible(false);for(const v of peers.values())v.actor?.visible(false);
  try{view.postcard(out,b,streetView(b),now)}finally{render(0)}
  const summary=el('details','');
  el('summary','Read the scene',summary);el('p',clues[b.id][0],summary);
  el('b',chapter.question);
  const line=row(),feedback=para('');
  feedback.setAttribute('role','status');
  chapter.choices.forEach((text,i)=>{
    const option=button(text,()=>{
      if(!answerSketch(run,i)){
        option.disabled=true;feedback.textContent='Check the sketch and try again.';sound('miss');return;
      }
      sound('coin');line.remove();summary.remove();
      feedback.textContent=chapter.reveal;
      if(run.stage===chapters.length){
        const {score,expedition:finish}=run;stopActivities();
        data.trail=Math.max(score,data.trail);data.coins+=score/100;save();sound('win');
        para(score+'/900 · +'+score/100+' sun tokens · Best '+data.trail);
        finish?.(score>=600,score);
        primary('Play again',startWalk);button('Back to campus',close);
      }else{
        primary('Next sketch',()=>{if(run.illustrated)run.reading=true;readSketch()});
      }
    },line);
  });
}
function pinpoint(){
  const finish=claimSeason('pin');
  stopActivities();show('Pinpoint','pinpoint');
  expedition({body,el,button,sound,postcard(out,b){
    hero.visible(false);for(const v of peers.values())v.actor?.visible(false);
    try{view.postcard(out,b,streetView(b),now)}finally{render(0)}
  },finish(answers){
    const points=answers.reduce((v,a)=>v+a.pts,0);
    const reward=Math.floor(points/250);
    data.pinpoint=Math.max(data.pinpoint,points);data.coins+=reward;save();
    show(points+' / 5000 · Pinpoint','result');sound('win');
    para('Best '+data.pinpoint+' · +'+reward+' sun tokens. Visit a view to explore on foot.');
    finish?.(points>=3000,points);
    for(const {b,pts,m} of answers.sort((a,b)=>b.m-a.m))
      card(b.name,m+' m away · '+pts+' pts · Visit',()=>visit(b));
    primary('Retry today’s route',pinpoint);button('More games',games);
  }});
}
function raceOval(){
  const start=circuit.at(-1);
  travel({...circuit[0],id:2,arrival:{x:start.x,z:start.z}});
  run=newCircuit();run.expedition=claimSeason('circuit');notified=0;lastMap=-1;camera.pitch=.23;
}
function festivalResult(key,score,won,summary,replay,finish,practice=false){
  const record=!practice&&score>data[key],reward=won&&!practice?Math.max(1,Math.floor(score/400)):0;
  if(!practice){data[key]=Math.max(score,data[key]);data.coins+=reward;save()}
  sound(won?'win':'miss');
  show(record?'New personal best!':won?'Nice run!':'Try again','result');
  para(practice?score+' practice points':score+' points · Best '+data[key]+' · +'+reward+' sun tokens');
  para(summary);
  finish?.(won,score);
  primary('Play again',replay);button('More games',games);button('Back to campus',close);
}
function drumline(quick=false){
  const practice=quick===true,finish=claimSeason('drum');
  stopActivities();show('Drumline','drumline');
  para('Tap the matching side or press F and J when a note reaches its ring. Hit 70% to win.');
  sound('go');
  drum=mountCheer(body,(lane,v=1)=>{if(ctx&&!data.quiet)strike(ctx,lane,v)},s=>{
    festivalResult('cheer',s.score,s.hits>=s.notes.length*.7,
      s.hits+' / '+s.notes.length+' notes · Longest streak '+s.best,()=>drumline(practice),finish,practice);
  },practice?undefined:drumSet());
  cleanup=()=>{drum.dispose();drum=null};
}
function dash(){
  travel(stops[0]);run=newRun();run.expedition=claimSeason('dash');$('notice').hidden=true;$('race').hidden=false;sound('go');
}
function finishRun(){
  const {result,hit,clean,expedition:finish}=run;stopActivities();
  if(result){
    data.best=Math.min(data.best||Infinity,result);data.coins+=hit+2;save();sound('win');view.burst(p,now);
  }else sound('miss');
  show(result?(result<=1.9?'Gold':result<=2.6?'Silver':result<=3.8?'Bronze':'Finished')+' · '+result.toFixed(2)+' s':'Off course','result');
  para(result?hit+'/3 bells · '+clean+' clean · '+(hit+2)+' sun tokens · Best '+data.best.toFixed(2)+' s':'Cross the gate within eight seconds. Stay within five metres of the center line.');
  finish?.(!!result&&hit===3,hit);
  primary('Run again',dash);button('Back to campus',close);
}
function startBookSeries() {
  stopActivities();
  const results=[],finishLeague=claimSeason('books');
  let round=0,total=0,best=0,clears=0,settled=false;
  const play=()=>{
    if(settled || round>=bookRounds.length) return;
    const i=round;
    show(bookRounds[i].title,"balance");
    para(`Round ${i+1}/${bookRounds.length}. ${bookRounds[i].hint}`);
    let live=true,handled=false;
    const dispose=playBalance(el("div",""),{sound,wind:t=>bookWind(i,t),finish(result){
      if(!live || handled) return;
      handled=true;
      queueMicrotask(()=>{
        if(!live || settled || round!==i) return;
        const s=Number.isFinite(result?.score)
          ? Math.round(Math.max(0,Math.min(120,result.score))) : 0;
        const clear=result?.won===true;
        results.push((clear?"✓ ":"× ")+s);
        total+=s; best=Math.max(best,s); clears+=Number(clear);
        round++;
        const last=round===bookRounds.length;
        show(last?"Library series complete":"Round complete","balance");
        para(`${clear?"Balanced":"Dropped"}: ${s}/120. Set total: ${total}/${120*bookRounds.length}.`);
        if(!last){
          let next=true;
          cleanup=()=>{next=false;};
          primary("Next round",()=>{if(next){next=false;play();}});
          button("Leave set",close);
          return;
        }
        settled=true;
        const rally=clear && clears===2;
        const won=clears>=3 || rally;
        const coins=Math.floor(total/(10*bookRounds.length));
        data.books=Math.max(data.books||0,best);
        data.coins+=coins;
        save();
        para(`${won?(rally?"Final-round rally!":"Set cleared!"):"Set finished. Try for three clears or a final-round rally."} +${coins} sun tokens.`);
        para(results.join("  ·  "));
        let replay=true;
        cleanup=()=>{replay=false};
        primary("Play again",()=>{if(replay)startBookSeries()});
        button("Done",close);
        finishLeague?.(won,best);
      });
    }});
    cleanup=()=>{live=false;dispose();};
  };
  play();
}
function books(){
  stopActivities();show('Book Balance','balance');
  cleanup=playBalance(body,{sound,finish({score,won}){
    data.books=Math.max(data.books,score);data.coins+=Math.floor(score/10);save();
    sound(won?'win':'miss');show(won?'Perfectly stacked!':'Timber!','result');
    para(score+'/120 points · Best '+data.books+' · '+Math.floor(score/10)+' sun tokens');
    primary('Play again',books);button('Back to campus',close);
  }});
}
function duetMenu(){
  show('Wave Duet','duet');
  para('Pick a partner. Wave together within 5 m, again 10–20 m apart, then back together. Each round needs a fresh wave. Both players can start the challenge.');
  for(const [id,v] of peers)if(near(v.state)&&!muted.has(id))button('Play with '+v.state.name,()=>{
    stopActivities();waving=0;duet={id,stage:0,ready:!v.state.wave};close();
  });
  button('Find friends',friends);
}
function duetStep(){
  const other=peers.get(duet.id)?.state;
  if(!other||muted.has(duet.id)){duet=null;return}
  const gap=distance(p,other),apart=duet.stage===1;
  const valid=apart?gap>=10&&gap<=20:gap<=5;
  if(!other.wave&&now>=waving)duet.ready=true;
  if(duet.ready&&valid&&other.wave&&now<waving){
    duet.ready=false;duet.stage++;sound('coin');view.burst(p,now);
    if(duet.stage===3){duet=null;data.coins+=12;save();notify('Wave Duet complete!  +12 sun tokens',4);return}
  }
  $('goal').textContent=apart?'Spread out · 10–20 m':'Meet within 5 m';
  $('subgoal').textContent=Math.round(gap)+' m apart · '+(valid?'Wave together!':'Round '+(duet.stage+1)+'/3');
}
function friends(){
  show('Play together','friends');
  const label=status==='local'?'Same browser · open a second tab':status==='online'?(realtime.lan?'Wi-Fi party':'Supabase room'):status==='connecting'?'Connecting…':'Offline · solo play';
  para(label+' · '+(peers.size+1)+' here');
  para('Share a room with friends you trust. Everyone in the room can access nickname, movement and messages. Nearby chat filters what appears on screen.');
  const code=field('Room code',room,24);const info=para('Letters, numbers, underscores and hyphens only.');
  primary('Join room',()=>{
    if(!/^[\w-]{1,24}$/.test(code.value)){info.textContent='Enter a valid room code.';return}
    room=code.value;
    if(!onExit){const url=new URL(location.href);url.searchParams.set('room',room);history.replaceState(null,'',url)}
    stopActivities();connect();sendState();close();notify('Room · '+room);
  });
  if(!onExit)button('Copy room link',async()=>{
    const url=new URL(location.href);url.searchParams.set('room',room);
    try{await navigator.clipboard.writeText(url.href);info.textContent='Link copied for '+room}catch{code.value=url.href;code.select();info.textContent='Copy this link manually.'}
  });
  for(const [id,v] of peers){
    const line=row();el('b',v.state.name+' · '+Math.round(distance(p,v.state))+' m',line);
    button(muted.has(id)?'Unmute':'Mute',()=>{
      if(muted.has(id))muted.delete(id);else{muted.add(id);v.until=0}
      friends();
    },line);
  }
}
function chat(){
  show('Nearby chat','chat');
  const nearby=[...peers].filter(([id,v])=>!muted.has(id)&&near(v.state));
  para(nearby.length?nearby.length+' nearby · Visible within 25 m. Room traffic is public.':'Nobody within 25 m. Invite a friend or walk closer.');
  const fieldText=field('Say something…','',120),feedback=para('Avoid sharing personal details.');
  function send(text){
    text=text.trim();
    if(!text||!nearby.some(([id,v])=>peers.has(id)&&near(v.state))||!channel.say(text)){
      feedback.textContent='Check your message, connection and distance. Wait a second between messages.';return
    }
    close();$('bubble').hidden=false;$('bubble').textContent=text;echo=now+4;
  }
  fieldText.onkeydown=e=>{if(e.key==='Enter'){e.stopPropagation();send(fieldText.value)}};
  primary('Send nearby',()=>send(fieldText.value));
  const quick=el('div','',body,'stops');
  for(const msg of ['Maayong adlaw!','Kuyog ta?','Sa Oval ta!','Salamat, kauban!'])button(msg,()=>send(msg),quick);
  button('Friends & rooms',friends);if(nearby.length)fieldText.focus();
}
function wave(){
  if(waving>now)return;
  waving=now+1.85;sound('wave');
  if(!duet&&[...peers].some(([id,v])=>!muted.has(id)&&v.state.wave&&near(v.state)))view.burst(p,now);
}
async function fullscreen(){
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{notify('Fullscreen unavailable in this browser')}
}
function audio(){data.quiet=!data.quiet;save();sound('coin')}
function help(){
  show('Visca Play','help');
  para('Explore Visayas State University in Baybay, Leyte. Follow the stars, try a game or take the shuttle from your map.');
  para('WASD or arrows to move · Shift to run · Space to jump · Drag or Q/R to look · Wheel to zoom');
  para('Touch the left side to move. Push farther to sprint. Drag on the right to look around.');
  para('M map · G games · E wave · Enter chat · P outfit · F fullscreen · Esc close');
  const tools=row();button(data.quiet?'Sound on':'Sound off',()=>{audio();help()},tools);
  button('Fullscreen',()=>{close();fullscreen()},tools);
  button('Return to Upper Gate',()=>travel(stops[0]));
  const credits=para('Campus map · ');
  for(const [title,href] of [['© OpenStreetMap contributors','https://www.openstreetmap.org/copyright'],['Open-Meteo','https://open-meteo.com/en/docs/elevation-api'],['CC BY 4.0','https://creativecommons.org/licenses/by/4.0/']]){
    const a=el('a',title,credits);a.href=href;a.target='_blank';a.rel='noopener noreferrer';credits.append(' ');
  }
  para('Copernicus DEM GLO-90 · VSU SmartMap · Three.js r172');
  para('Canopy estimates adapted from Meta and WRI High Resolution Canopy Height Maps v2, CC BY 4.0. Source imagery © Maxar. Resampled to 5 m cells.');
  para('Regional relief produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.');
}
const handlers={wave,map,profile,quest:()=>run?.kind==='trail'?readSketch():map(),coins:map,chat,games,help,friends,fullscreen,audio,jump:()=>input.jump()};
const input=bindInput(canvas,modal,camera,handlers,signal);
for(const [id,fn] of Object.entries(handlers))if($(id))$(id).onclick=()=>{$(id).blur();fn()};
function step(dt){
  now+=dt;
  if(modal.open)return;
  if(run?.kind==='trail'){
    if(run.reading)return;
    follow(run,p,camera,dt);
    if(run.reading){readSketch();return}
  }
  if(run?.kind==='circuit')steer(camera,p,circuit[run.next],dt);
  const controls=input.read(dt),from={x:p.x,z:p.z,air:p.air};
  if(lens){
    if(!controls.x&&!controls.z&&!controls.jump)return;
    walkthrough();
  }
  if(!run||run.kind==='trail'||run.time>=0){
    if(controls.jump&&p.air===0)sound('jump');
    move(p,controls,dt);
  }
  if(run?.kind==='trail')return;
  if(run?.kind==='circuit'){
    const previous=run.next,sec=Math.ceil(-run.time);
    stepCircuit(run,from,p,dt);
    if(run.done){
      const {score,won,time,next,expedition:finish}=run;stopActivities();
      festivalResult('circuit',score,won,(won?'Lap in '+time.toFixed(2)+' s':'Time up')+' · '+next+' / '+circuit.length+' arches',raceOval,finish);
    }else if(previous!==run.next){
      sound(run.combo?'coin':'miss');if(run.combo)view.burst(p,now);
    }else if(sec>0&&Math.ceil(-run.time)!==sec)sound('go');
    return;
  }
  if(run){
    const old=run.hit,miss=run.miss,sec=Math.ceil(-run.time);
    stepRun(run,from,p,dt);
    if(run.done){finishRun();return}
    if(run.hit>old){sound('coin');view.burst(p,now)}
    if(run.miss>miss)sound('miss');
    if(sec>0&&Math.ceil(-run.time)!==sec)sound('go');
    return;
  }
  if(duet)duetStep();
  for(const s of stops)if(!data.stamps.includes(s.id)&&distance(p,s)<2.35){
    data.stamps.push(s.id);data.coins+=10;save();sound('win');view.burst(p,now);
    notify(s.name+'  +10 · '+s.caption,4);target=stops.find(v=>!data.stamps.includes(v.id))?.id??0;
  }
}
let lastMap=-1;
function render(dt){
  hero.visible(!lens);
  hero.draw(p,dt,now,now<waving||(now<1.9&&p.speed<.05&&!run&&!duet));
  const nearby=[...peers].sort((a,b)=>distance(a[1].state,p)-distance(b[1].state,p));
  nearby.forEach(([id,v],i)=>{
    const s=v.state;
    if(i>=8||distance(s,p)>100){v.actor?.remove();v.actor=null;v.label.hidden=true;return}
    if(!v.actor){v.actor=view.actor(s);Object.assign(v.pos,s);v.actor.snap(s.yaw)}
    const blend=distance(s,v.pos)>20?1:1-Math.exp(-dt*8);
    for(const key of ['x','z','air'])v.pos[key]+=(s[key]-v.pos[key])*blend;
    v.pos.speed=s.speed;v.pos.yaw=s.yaw;
    if(distance(p,s)<.8){
      const shift=(i%2?-1:1)*(1.35+Math.floor(i/2)*1.2);
      v.pos.x=s.x+shift*Math.cos(camera.yaw);v.pos.z=s.z-shift*Math.sin(camera.yaw);
    }
    v.actor.visible(!lens);v.actor.draw(v.pos,dt,now,s.wave);
  });
  if(lens?.overlook)drawCompass();
  view.render(p,dt,now,camera.yaw,camera.pitch,camera.zoom,data.stamps,run,lens,now<waving);
  for(const [id,v] of nearby){
    if(!v.actor){v.until=0;continue}
    const point=view.project(v.pos);
    v.label.hidden=!point||muted.has(id)||!near(v.state);
    if(!near(v.state))v.until=0;
    if(v.label.hidden)continue;
    v.label.style.left=point[0]+'px';v.label.style.top=point[1]+'px';
    v.label.textContent=v.state.name+(v.until>now?' · '+v.text:v.state.wave?' · Waving!':'');
  }
  sendState();
  if(now-lastMap>.09){drawMap($('radar'),p,camera.yaw,peers,data.stamps,false,run?.kind==='trail'?chapters[run.stage].path.slice(run.next):run?.kind==='circuit'?circuit.slice(run.next):null);lastMap=now}
  $('notice').hidden=now>=notified;$('bubble').hidden=now>=echo;
  $('count').textContent=peers.size+1;
  const closest=stops.reduce((a,b)=>distance(p,a)<distance(p,b)?a:b);
  $('location').textContent=distance(p,closest)<80?closest.name:p.x>0?'Upper Campus':'Lower Campus';
  $('questType').textContent=run?.kind==='trail'?'Lost Sketchbook':run?.kind==='circuit'?'Oval Circuit':run?'Bell Dash':duet?'Wave Duet':'Passport  ·  '+data.stamps.length+' / 6';
  $('race').hidden=!run||run.kind==='trail';
  if(run?.kind==='trail'){
    const part=chapters[run.stage];
    $('goal').textContent=run.reading?'Open sketch':part.title;
    $('subgoal').textContent=run.reading?'Tap to answer':Math.ceil(distance(p,part.path[run.next]))+' m · Hold forward';
  }else if(run?.kind==='circuit'){
    const gate=circuit[run.next],metres=distance(p,gate);
    $('race').textContent=run.time<0?'Get ready · '+Math.ceil(-run.time):Math.ceil(65-run.time)+' s · '+run.next+'/'+circuit.length+' · '+run.score+' pts';
    $('goal').textContent=gate.jump?(metres<3+Math.max(3,p.speed*.49)?'Jump now!':'Jump arch ahead'):'Hold forward';
    $('subgoal').textContent=Math.ceil(metres)+' m · '+run.combo+' streak';
  }else if(run){
    $('race').textContent=run.time<0?'Get ready · '+Math.ceil(-run.time):run.time.toFixed(2)+' s  ·  '+run.hit+'/3';
    $('goal').textContent='Ring the bells';$('subgoal').textContent='Run through the stars';
  }else if(!duet){
    const next=stops[target];
    $('goal').textContent=data.stamps.includes(target)?'Explore Visca':'Find '+next.name;
    $('subgoal').textContent=data.stamps.includes(target)?'Open your passport':Math.round(distance(p,next))+' m · Collect the star';
  }
  const next=stops[target],far=distance(p,next)>38;
  $('aim').hidden=run||duet||!far||data.stamps.includes(target);
  if(!$('aim').hidden){
    const angle=Math.atan2(next.x-p.x,next.z-p.z)-camera.yaw;
    $('aim').textContent=['↑','↖','←','↙','↓','↘','→','↗'][((Math.round(angle*4/Math.PI)%8)+8)%8]+'  '+next.name+' · '+Math.round(distance(p,next))+' m';
  }
}
function advance(seconds){
  if(photosOpen)return;
  if(drum){drum.tick(seconds);return}
  for(let t=seconds;t>1e-9;t-=1/60)step(Math.min(t,1/60));
  render(seconds);
}
const diagnostics=onExit?host.host:window;
onDispose(()=>{delete diagnostics.render_game_to_text;delete diagnostics.advanceTime});
diagnostics.render_game_to_text=()=>JSON.stringify({
  building:lens?.name,mode:photosOpen?'photos':modal.open?mode:lens?'tour':run?(run.kind||'dash'):duet?'duet':'explore',coordinates:'metres +x east +z south, air above ground',
  player:{...p,name:data.name,hat:data.hat,color:data.color,species:data.species,outfit:data.outfit},
  looks:[...peers.values()].map(({state:s})=>[s.species,s.outfit]),camera,stamps:data.stamps,coins:data.coins,run,
  pinpointBest:data.pinpoint,circuitBest:data.circuit,cheerBest:data.cheer,beat:drum?.state,
  trailBest:data.trail,next:run?.kind==='trail'?chapters[run.stage].path[run.next]:run?.kind==='circuit'?circuit[run.next]:run?bells[run.next]:stops[target],status,room,peers:peers.size,duet:duet?.stage,
  season:seasonGoals(seasonState),goal:$('goal').textContent,books:data.books,best:data.best
});
diagnostics.advanceTime=ms=>{if(Number.isFinite(ms))advance(Math.min(30,Math.max(0,ms/1000)))};
target=stops.find(s=>!data.stamps.includes(s.id))?.id??0;
connect();refresh();
const arrival=pinView(lat,lng,pinName,pinCode);
if(arrival)visit(arrival);
render(.016);$('load').hidden=true;$('hud').hidden=!!arrival;
let frameId,last=performance.now(),lastDialogFrame=0;
function frame(t){
  const dt=Math.min(.12,Math.max(0,(t-last)/1000));last=t;
  if(!document.hidden&&(!modal.open||drum||t-lastDialogFrame>500)){advance(dt);lastDialogFrame=t}
  frameId=requestAnimationFrame(frame);
}
frameId=requestAnimationFrame(frame);
onDispose(()=>cancelAnimationFrame(frameId));
window.addEventListener('pagehide',()=>channel.close(),{signal});
window.addEventListener('pageshow',e=>{if(e.persisted)connect()},{signal});
return {
  exit(){if(modal.open)close();else returnToMap()},
  resume(){photosOpen=false;input.reset();last=performance.now();canvas.focus({preventScroll:true})},
  dispose(){events.abort()}
};
}
