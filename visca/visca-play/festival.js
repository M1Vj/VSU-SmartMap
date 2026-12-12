import {VSU_ZONES} from '../campus-3d-command/vsu_campus_data.js';

// Follow the same 7 m strip as the rendered Upper Oval, including its asymmetric bends.
function ovalRoute(){
  const oval=VSU_ZONES.find(z=>z.kind==='oval');
  const lane=oval.pts.map(([x,z])=>{
    const d=3.5/Math.hypot(x-oval.cx,z-oval.cz);
    return {x:x+(oval.cx-x)*d,z:z+(oval.cz-z)*d};
  });
  const gates=[];
  for(const [i,p] of lane.entries()){
    const q=lane[(i+1)%lane.length],dx=q.x-p.x,dz=q.z-p.z;
    const steps=Math.max(1,Math.round(Math.hypot(dx,dz)/20));
    for(let j=1;j<=steps;j++)gates.push({x:p.x+dx*j/steps,z:p.z+dz*j/steps,jump:gates.length%3===1});
  }
  return gates;
}
export const circuit=ovalRoute();
export const newCircuit=()=>({kind:'circuit',time:-3,next:0,score:0,combo:0,done:false,won:false});
export function steer(camera,p,gate,dt){
  const delta=Math.atan2(gate.x-p.x,gate.z-p.z)-camera.yaw;
  camera.yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-dt*7));
}

export function stepCircuit(run, from, to, dt, gates = circuit) {
  if (run.done || !(dt > 0) || !Number.isFinite(dt)) return;
  const t0 = run.time, t1 = t0 + dt, limit = 65, r2 = 2.65 * 2.65;
  if (t1 < 0) {
    run.time = t1;
    return;
  }
  if (t0 >= limit) {
    run.time = limit;
    run.done = true;
    return;
  }
  let u = Math.max(0, -t0 / dt);
  const end = Math.min(1, (limit - t0) / dt);
  const dx = to.x - from.x, dz = to.z - from.z, a = dx * dx + dz * dz;
  const da = to.air - from.air;
  while (run.next < gates.length) {
    const g = gates[run.next];
    const x = from.x + dx * u - g.x, z = from.z + dz * u - g.z;
    const c = x * x + z * z - r2;
    if (c > 0) {
      if (a === 0) break;
      const b = x * dx + z * dz, disc = b * b - a * c;
      if (b >= 0 || disc < 0) break;
      const hit = u + c / (-b + Math.sqrt(disc));
      if (hit > end) break;
      u = hit;
    }
    const clear = !g.jump || from.air + da * u > 0.48;
    if (clear) {
      run.combo++;
      run.score += 100 + 20 * Math.min(run.combo - 1, 8);
    } else {
      run.combo = 0;
      run.score += 35;
    }
    run.next++;
  }
  if (run.next === gates.length) {
    run.time = Math.min(limit, Math.max(0, t0 + dt * u));
    run.won = run.done = true;
  } else {
    run.time = Math.min(limit, t1);
    if (t1 >= limit) run.done = true;
  }
}
export function cheerChart() {
  const hits = [];
  const beat = 0.625, swing = 0.3375;
  const phrases = [
    /* Learn the chant: four bars, steady downbeats and one pickup. */
    [[0, 0], [2, 0], [4, 1], [6, 1]],
    [[0, 0], [2, 0], [4, 1], [6, 1]],
    [[0, 0], [2, 0], [4, 1], [6, 1], [7, 1]],
    [[0, 0], [2, 0], [4, 1], [6, 0]],
    /* Call and response: offbeat replies and an empty beat two. */
    [[0, 0], [2, 0], [3, 1], [5, 1], [6, 0]],
    [[0, 0], [1, 1], [4, 0], [5, 1], [7, 1]],
    [[0, 0], [2, 1], [3, 1], [5, 0], [6, 1]],
    [[0, 0], [1, 1], [2, 0], [4, 1], [6, 0], [7, 1]],
    /* Finale: quicker handoffs with a distinctive last-bar break. */
    [[0, 0], [1, 1], [2, 0], [4, 1], [5, 1], [7, 0]],
    [[0, 1], [1, 0], [3, 1], [4, 0], [6, 1], [7, 0]],
    [[0, 0], [1, 1], [2, 0], [3, 1], [5, 1], [6, 0], [7, 1]]
  ];
  const ms = [0, 7, -9, 11, -5, 4, -11];
  for (const [bar, phrase] of phrases.entries()) {
    for (const [slot, lane] of phrase) {
      const t = 2.5 + (bar * 4 + Math.floor(slot / 2)) * beat + (slot % 2 ? swing : 0);
      const shift = bar === 0 && slot === 0 ? 0 : ms[(bar * 3 + slot + lane) % ms.length];
      hits.push({ t: Math.round(t * 1e3 + shift) / 1e3, lane });
    }
  }
  hits.push({ t: 30, lane: 0 });
  return hits;
}
function drawDrum(ctx, x, y, r, hit, lane) {
  if (![x, y, r, hit].every(Number.isFinite) || r <= 0) return;
  const h = Math.max(0, Math.min(1, hit)), e = 0.34, b = 0.97, low = lane === 1;
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.scale(r, r);
    const E = (x2, y2, a, b2, c) => {
      ctx.beginPath();
      ctx.ellipse(x2, y2, a, b2, 0, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    };
    E(0.1, 1.18, 1.03, 0.18, "rgba(9,25,18,.22)");
    ctx.translate(0, 0.08 * h);
    ctx.scale(1 + 0.055 * h, 1 - 0.14 * h);
    const shell = ctx.createLinearGradient(-1, 0, 1, 0);
    for (const [s, c] of [[0, "#0c3027"], [0.29, low ? "#34654b" : "#2e8062"], [0.61, "#235744"], [1, "#0b2b24"]]) shell.
    addColorStop(s, c);
    const body = () => {
      ctx.beginPath();
      ctx.moveTo(-1, 0);
      ctx.bezierCurveTo(-0.95, 0.42, -0.78, 0.89, -0.7, b);
      ctx.bezierCurveTo(-0.7, 1.29, 0.7, 1.29, 0.7, b);
      ctx.bezierCurveTo(0.78, 0.89, 0.95, 0.42, 1, 0);
      ctx.closePath();
    };
    body();
    ctx.fillStyle = shell;
    ctx.fill();
    ctx.save();
    body();
    ctx.clip();
    const band = (y2, w, c) => {
      ctx.beginPath();
      ctx.moveTo(-1, y2);
      ctx.quadraticCurveTo(0, y2 + 0.39, 1, y2);
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    };
    band(0.5, 0.106, "#c08a3c");
    band(0.47, 0.027, "#f9d987");
    band(0.96, 0.105, "#a76d32");
    band(0.92, 0.026, "#f6cd76");
    ctx.strokeStyle = "#dfb96b";
    ctx.lineWidth = 0.028;
    ctx.lineJoin = "round";
    for (let i = 0; i < 8; i++) {
      const a = 0.2 + i * 0.39, d = a + 0.33, m = (a + d) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a), e * Math.sin(a) - 0.025);
      ctx.lineTo(0.73 * Math.cos(m), 0.98 + 0.16 * Math.sin(m));
      ctx.lineTo(Math.cos(d), e * Math.sin(d) - 0.025);
      ctx.stroke();
    }
    ctx.restore();
    E(0, 0.015, 1.008, 0.397, "#51391f");
    E(0, -0.015, 1.006, 0.377, "#dca851");
    const skin = ctx.createRadialGradient(-0.31, -0.13, 0.05, 0.07, 0.02, 1.02);
    skin.addColorStop(0, "#fff3c9");
    skin.addColorStop(0.68, "#e8d19b");
    skin.addColorStop(1, "#ab854c");
    E(0, -0.016, 0.917, 0.302, skin);
    E(-0.32, -0.108, 0.3, 0.062, "rgba(255,253,221,.25)");
    E(0.08, 3e-3, 0.23, 0.083, "rgba(114,72,40,.09)");
    if (h > 0) {
      ctx.globalAlpha = h * 0.9;
      ctx.strokeStyle = "#ffe39a";
      ctx.lineCap = "round";
      ctx.lineWidth = 0.027;
      ctx.beginPath();
      ctx.ellipse(0.08, 0, 0.12 + 0.48 * h, 0.04 + 0.14 * h, 0, 0.23, 2.81);
      ctx.stroke();
      for (let i = 0; i < 7; i++) {
        const a = 3.35 + i * 0.48, t = 0.51 + 0.31 * h;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * t, Math.sin(a) * t * 0.57);
        ctx.lineTo(Math.cos(a) * (t + 0.14 * h), Math.sin(a) * (t + 0.14 * h) * 0.69);
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}
export function strike(ctx, lane, velocity) {
  if (ctx.state !== "running" || lane !== 0 && lane !== 1 || !Number.isFinite(velocity) || velocity <= 0) return;
  const key = "__viscaCheerDrumsR5d";
  if (!Object.prototype.hasOwnProperty.call(ctx, key)) Object.defineProperty(ctx, key, { value: { active: 0 }, configurable: true });
  const pool = ctx[key];
  if (pool.active >= 6) return;
  const t = ctx.currentTime + 2e-3, u = Math.min(1, velocity);
  const force = Math.pow(u, 1.35), f = (lane ? 118 : 72) * (1 + 0.055 * u);
  const tail = lane ? 0.148 : 0.205, bus = ctx.createGain(), nodes = [];
  bus.gain.value = 0.78;
  bus.connect(ctx.destination);
  pool.active++;
  const tone = (type, start, end, level, attack, life) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(start, t);
    o.frequency.exponentialRampToValueAtTime(end, t + Math.min(0.046, life * 0.8));
    const floor = 1e-5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(floor + level * force, t + attack);
    g.gain.exponentialRampToValueAtTime(floor, t + life - 4e-3);
    g.gain.linearRampToValueAtTime(0, t + life);
    o.connect(g);
    g.connect(bus);
    nodes.push([o, g, life]);
    return o;
  };
  const body = tone("sine", f * (1.38 + 0.28 * u), f, 0.055, 5e-3, tail);
  tone("sine", f * 2.36, f * 1.67, 0.01, 3e-3, tail * 0.64);
  tone("triangle", (lane ? 770 : 490) * (1 + 0.14 * u), lane ? 330 : 210, 6e-3, 15e-4, lane ? 0.032 : 0.041);
  body.onended = () => {
    body.onended = null;
    for (const [o, g] of nodes) {
      o.disconnect();
      g.disconnect();
    }
    bus.disconnect();
    pool.active--;
  };
  for (const [o, , life] of nodes) {
    o.start(t);
    o.stop(t + life + 1e-3);
  }
}

export function newCheer(set){
  return {time:0,end:set?.end??31,notes:set?.notes??cheerChart(),next:0,score:0,combo:0,best:0,hits:0,feedback:'Ready?',flash:0,done:false};
}
function feedback(s,label){
  s.feedback=label;s.flash=s.time+.38;
}
export function tickCheer(s,dt){
  if(s.done)return;
  s.time+=dt;
  while(s.next<s.notes.length&&s.notes[s.next].t<s.time-.16){
    s.next++;s.combo=0;feedback(s,'Miss');
  }
  s.done=s.time>=s.end;
}
export function hitCheer(s,lane){
  const n=s.notes[s.next];
  if(!n||s.done||s.time<2.1)return;
  const off=s.time-n.t;
  if(Math.abs(off)>.16||n.lane!==lane){
    s.combo=0;feedback(s,off<-.16?'Early':'Other drum');
    if(Math.abs(off)<=.16)s.next++;
    return;
  }
  s.combo++;s.next++;s.hits++;s.best=Math.max(s.best,s.combo);
  const perfect=Math.abs(off)<=.075;
  s.score+=(perfect?100:60)+5*Math.min(10,s.combo-1);
  feedback(s,perfect?'Perfect!':off<0?'Early +':'Late +');
}

export function mountCheer(body,drum,finish,set){
  const state=newCheer(set),pressed=[-1,-1],events=new AbortController();
  const canvas=document.createElement('canvas');
  canvas.width=840;canvas.height=800;
  canvas.style.cssText='width:100%;border-radius:20px;touch-action:none;cursor:pointer;display:block';
  canvas.setAttribute('aria-label','Two drums. Tap the matching side when a note reaches the ring.');
  body.append(canvas);
  const c=canvas.getContext('2d');
  c.scale(2,2);
  const twilight=c.createLinearGradient(0,0,0,400);
  twilight.addColorStop(0,'#122943');twilight.addColorStop(1,'#17645b');
  const colors=['#ffd15c','#6be9db'];
  function label(str,x,y,size,color='#fff4d3'){
    c.fillStyle=color;c.textAlign='center';c.font='900 '+size+'px system-ui';c.fillText(str,x,y);
  }
  function circle(x,y,r,color,fill=true){
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);
    if(fill){c.fillStyle=color;c.fill()}else{c.lineWidth=3;c.strokeStyle=color;c.stroke()}
  }
  function draw(){
    const s=state,t=s.time;
    c.fillStyle=twilight;c.fillRect(0,0,420,400);
    for(let i=0;i<42;i++)circle((i*173)%420,56+(i*71)%270,1.1+.6*Math.sin(i+t*4),'#f9efb268');
    c.fillStyle='#ffffff16';c.fillRect(0,0,420,47);
    c.fillStyle=colors[0];c.fillRect(0,0,420*Math.min(1,t/s.end),4);
    label(s.score+' pts',62,31,17);
    const section=set?.sections.findLast(x=>x.at<=t+1.5)??set?.sections[0];
    const next=set?.sections.find(x=>x.at>t && x.at-t<3.1);
    if(next&&next.at-t>1.55&&t>2.5)label(next.title+' next',210,155,18);
    label(section?.title??(t<12.5?'WARM UP':t<22.5?'REPLY':'FINALE'),210,31,14,colors[0]);
    label(s.combo+' streak',357,31,17);
    for(let i=0;i<2;i++){
      const x=i?309:111;
      c.fillStyle='#ffffff0d';c.fillRect(x-35,47,70,222);
      const pulse=set?1-Math.min(1,Math.abs((s.notes[s.next]?.t??-1)-t)/.28):1-t%0.625/.625;
      circle(x,259,26+pulse*6,colors[i]+'65',false);
      c.fillStyle='#ffffed';c.fillRect(x-52,257,104,4);
      circle(x,259,22,'#fff9df',false);
      circle(x,259,18,'#122943');
      label(i?'J':'F',x,266,19,colors[i]);
      drawDrum(c,x,291,54,Math.max(0,1-(t-pressed[i])*5),i);
      c.beginPath();c.roundRect(x-86,348,172,45,16);c.fillStyle=colors[i];c.fill();
      label(i?'Tap high':'Tap low',x,378,23,'#173d39');
    }
    for(const note of s.notes.slice(s.next)){
      const d=note.t-t;
      if(d>1.55)break;
      const x=note.lane?309:111,y=259-d*126;
      circle(x,y+3,18,'#081e33');circle(x,y,17,colors[note.lane]);
      label(note.lane?'J':'F',x,y+6,17,'#153739');
    }
    if(t<2.1)label(['1','2','3','4'][Math.min(3,Math.floor(t/.625))],210,157,42);
    else if(s.flash>t)label(s.feedback,210,196,19,s.combo?colors[0]:'#ffb698');
  }
  function tap(i){pressed[i]=state.time;drum(i);hitCheer(state,i);draw()}
  canvas.addEventListener('pointerdown',e=>{
    e.preventDefault();const b=canvas.getBoundingClientRect();tap(Number(e.clientX>b.left+b.width/2));
  },{signal:events.signal});
  window.addEventListener('keydown',e=>{
    if(e.repeat||e.metaKey||e.altKey||e.ctrlKey)return;
    const lane=['f','j'].indexOf(e.key.toLowerCase());
    if(lane>=0){e.preventDefault();tap(lane)}
  },{signal:events.signal});
  draw();
  return {state,dispose:()=>events.abort(),tick(dt){
    const beat=Math.floor(state.time/.625);
    tickCheer(state,dt);
    if(set){
      if(state.notes[state.next]?.t>state.time-dt&&state.notes[state.next]?.t<=state.time)drum(state.notes[state.next].lane,.24);
    }else if(beat!==Math.floor(state.time/.625)&&state.time<30)drum(1,.32);
    draw();
    if(state.done)finish(state);
  }};
}
