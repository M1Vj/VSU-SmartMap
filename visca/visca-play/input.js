export function bindInput(canvas,modal,camera,buttons,signal){
  const keys=new Set(),pad=canvas.getRootNode().getElementById('touch'),knob=pad.firstElementChild;
  let stick,drag,x=0,y=0,jump=false,sprint=false,pressed=0;
  function reset(){
    keys.clear();stick=drag=null;x=y=pressed=0;jump=sprint=false;pad.hidden=true;
  }
  const action={h:'help',m:'map',g:'games',e:'wave',enter:'chat',f:'fullscreen',p:'profile'};
  window.addEventListener('keydown',e=>{
    if(modal.open||e.ctrlKey||e.altKey||e.metaKey)return;
    const key=e.key.toLowerCase();
    if((key==='enter'||key===' ')&&e.composedPath()[0] instanceof HTMLButtonElement)return;
    if(action[key]||key===' '||key.startsWith('arrow'))e.preventDefault();
    if(!e.repeat&&action[key])buttons[action[key]]();
    if(!e.repeat&&key===' ')jump=true;
    keys.add(key);
  },{signal});
  window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()),{signal});
  window.addEventListener('blur',reset,{signal});
  document.addEventListener('visibilitychange',reset,{signal});
  canvas.addEventListener('pointerdown',e=>{
    const point={id:e.pointerId,x:e.clientX,y:e.clientY};
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    if(e.pointerType!=='mouse'&&e.clientX<innerWidth/2&&!stick&&!canvas.classList.contains('scenic')){
      stick=point;pad.hidden=false;
      pad.style.left=stick.x+'px';pad.style.top=stick.y+'px';knob.style.transform='none';
    }else if(!drag)drag=point;
  });
  canvas.addEventListener('pointermove',e=>{
    if(e.pointerId===stick?.id){
      const dx=e.clientX-stick.x,dy=e.clientY-stick.y;
      const mag=Math.max(42,Math.hypot(dx,dy));x=dx/mag;y=-dy/mag;
      knob.style.transform='translate('+x*35+'px,'+(-y*35)+'px)';
    }else if(e.pointerId===drag?.id){
      camera.yaw+=(e.clientX-drag.x)*.006;
      camera.pitch=Math.max(-.04,Math.min(.97,camera.pitch+(e.clientY-drag.y)*.004));
      drag.x=e.clientX;drag.y=e.clientY;
    }
  });
  function release(e){
    if(stick?.id===e.pointerId){stick=null;x=y=pressed=0;sprint=false;pad.hidden=true}
    if(drag?.id===e.pointerId)drag=null;
  }
  for(const event of ['pointercancel','pointerup','lostpointercapture'])canvas.addEventListener(event,release);
  canvas.addEventListener('wheel',e=>{if(!e.ctrlKey)camera.zoom=Math.min(15,Math.max(3.5,camera.zoom+e.deltaY*.009))});
  const down=(a,b)=>Number(keys.has(a)||keys.has(b));
  return {reset,jump:()=>{jump=true},read(dt){
    const f=down('w','arrowup')-down('s','arrowdown')+y,r=down('d','arrowright')-down('a','arrowleft')+x;
    const mag=Math.hypot(x,y);
    pressed=mag>.85?pressed+dt:0;
    sprint=pressed>=.15||sprint&&mag>.65;
    camera.yaw+=(down('q','q')-down('r','r'))*dt*2;
    const sx=Math.sin(camera.yaw),sz=Math.cos(camera.yaw);
    const result={x:sx*f-sz*r,z:sz*f+sx*r,jump,sprint:sprint||keys.has('shift')};
    jump=false;return result;
  }};
}
