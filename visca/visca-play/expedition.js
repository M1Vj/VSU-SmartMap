import {chart,clues,daily,drawPin,drawTrail,manilaDay,score} from './pinpoint.js';
import {tour} from './campus.js';
import {drawDistrict} from './atlas.js';

export function expedition({body,button,el,postcard,sound,finish}){
  const day=manilaDay(),stages=daily(Object.keys(clues),day).map(id=>tour.find(b=>b.id===id));
  const answers=[];
  function round(){
    const i=answers.length,b=stages[i],answer={x:b.cx,z:b.cz};
    const [description,hint,detail]=clues[b.id];
    let guess,locked=false,help=false,map=chart();
    body.replaceChildren();
    const area=el('div','',body,'pinpoint');
    const left=el('div','',area,'clue');
    el('small','VISCA DAILY   /   '+day+'   •   '+(i+1)+' OF 5',left);
    const photo=el('canvas','',left);
    photo.setAttribute('role','img');photo.setAttribute('aria-label',description);
    postcard(photo,b);
    el('p',description,left);
    const reveal=el('p','',left,'reveal');
    reveal.setAttribute('aria-live','polite');
    const right=el('div','',area,'pinboard');
    const board=el('canvas','',right);
    board.width=960;board.height=688;board.tabIndex=0;
    board.setAttribute('aria-label','North-up campus map. Tap or use arrow keys to place your pin. Shift moves in larger steps.');
    const ctx=board.getContext('2d');
    const status=el('p','Tap the building or use the arrow keys.',right);
    status.setAttribute('aria-live','polite');
    const controls=el('div','',right,'row');
    const zoom=button('Zoom in',()=>{
      map=map.k>.375?chart():chart(guess,3);draw();
    },controls);
    const clue=button('Hint · −15%',()=>{
      help=true;clue.disabled=true;reveal.textContent=hint;
    },controls);
    const submit=button('Lock pin',()=>{
      if(locked){if(i<4)round();else finish(answers);return}
      if(!guess)return;
      locked=true;map=chart();const d=Math.hypot(guess.x-answer.x,guess.z-answer.z);
      const pts=score(d,help);
      answers.push({b,pts,m:Math.round(d)});
      sound(d<40?'win':'coin');
      reveal.textContent=b.name+' · '+detail;
      status.className='pinScore';
      status.textContent=Math.round(d)+' m away · +'+pts+' pts';
      el('small',Math.abs(Math.round(b.cx-42))+' m '+(b.cx<42?'W':'E')+' / '+Math.abs(Math.round(b.cz+21.5))+' m '+(b.cz<-21.5?'N':'S')+' of Upper Gate',left);
      submit.textContent=i===4?'See results':'Next view';
      clue.hidden=zoom.hidden=true;
      draw();submit.focus({preventScroll:true});
    },controls,'primary');
    function draw(){
      ctx.setTransform(2,0,0,2,0,0);drawDistrict(ctx,map);
      submit.disabled=!guess;
      zoom.disabled=!guess;zoom.textContent=map.k>.375?'Zoom out':'Zoom in';
      if(!guess)return;
      const a=map.pos(guess),t=map.pos(answer);
      if(locked)drawTrail(ctx,...a,...t);
      if(locked){
        function tag(x,y,text,shade){
          const width=ctx.measureText(text).width+16;
          x=Math.min(478-width/2,Math.max(width/2+2,x));
          ctx.fillStyle=shade;ctx.beginPath();ctx.roundRect(x-width/2,y-12,width,23,7);ctx.fill();
          ctx.fillStyle='white';ctx.fillText(text,x,y+4);
        }
        ctx.font='900 14px system-ui';ctx.textAlign='center';
        drawPin(ctx,...t,'#18b578');
        ctx.beginPath();ctx.arc(...a,7,0,2*Math.PI);ctx.fillStyle='#ffad45';ctx.fill();
        ctx.strokeStyle='#562819';ctx.lineWidth=3;ctx.stroke();
        tag(a[0],a[1]<312?a[1]+22:a[1]-22,'Your guess','#783811');
        tag(t[0],t[1]<49?t[1]+19:t[1]-44,'Answer','#074b39');
      }else drawPin(ctx,...a,'#f69744');
      if(!locked){
        const east=Math.round(guess.x-42),south=Math.round(guess.z+21.5);
        status.textContent=Math.abs(east)+' m '+(east<0?'west':'east')+' · '+Math.abs(south)+' m '+(south<0?'north':'south')+' of Upper Gate';
      }
    }
    function place(p){
      if(locked)return;
      guess={x:Math.max(-510,Math.min(710,p.x)),z:Math.max(-457,Math.min(360,p.z))};
      if(map.k>.375)map=chart(guess,3);
      draw();
    }
    board.onclick=e=>{
      const r=board.getBoundingClientRect();
      place(map.world((e.clientX-r.left)*480/r.width,(e.clientY-r.top)*344/r.height));
    };
    board.onkeydown=e=>{
      if(locked)return;
      const dir={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
      if(!dir)return;
      e.preventDefault();
      const start=guess||{x:42,z:-21.5},step=e.shiftKey?50:5;
      place({x:start.x+step*dir[0],z:start.z+step*dir[1]});
    };
    draw();
    if(i)board.focus({preventScroll:true});
  }
  round();
}
