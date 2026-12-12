import {campusRoutes} from './paths.js';
import {fields,ponds,rows,woods,shelters} from './survey.js';
import {structures,screens} from './sites.js';
import {VSU_ZONES,getCoastlineX} from '../campus-3d-command/vsu_campus_data.js';
import {stops} from './activities.js';

// Bake the ground once. The compass stays north-up even when the camera turns.
const sheet=document.createElement('canvas');
sheet.width=2700;sheet.height=1700;
const g=sheet.getContext('2d');
g.setTransform(1,0,0,1,950,850);
function path(points,fill,width=0){
  g.beginPath();for(const [x,z] of points)g.lineTo(x,z);
  if(width){g.lineWidth=width;g.strokeStyle=fill;g.stroke()}
  else{g.fillStyle=fill;g.fill()}
}
g.fillStyle='#6fd6e0';g.fillRect(-950,-850,2700,1700);
const shore=Array.from({length:341},(_,i)=>[getCoastlineX(i*5-850),i*5-850]);
path([...shore,[1750,850],[1750,-850]],'#a7da89');
path(shore,'#fff3b8',13);
for(const [,p] of woods)path(p,'#71b980');
for(const [,p,rice] of fields)path(p,rice?'#91bc82':'#c8d776');
for(const [,p] of ponds)path(p,'#61c8db');
for(const [,p] of rows)path(p,'#4aab71',4);
for(const zone of VSU_ZONES)path(zone.pts,['pool','creek'].includes(zone.kind)?'#61c8db':'#82cda2',zone.kind==='creek'?4:0);
for(const road of campusRoutes)path(road.pts,'#fff4d6',road.width||5.4);
for(const b of structures)path(b.pts,shelters[b.id]?'#356963':screens.has(b.id)?'#79a77e':b.hero?'#ee8a59':'#e6af81');
export function drawDistrict(ctx,map){
  const top=map.world(0,0);
  ctx.fillStyle='#79d6dd';ctx.fillRect(0,0,480,344);
  ctx.drawImage(sheet,top.x+950,top.z+850,480/map.k,344/map.k,0,0,480,344);
  ctx.font='900 12px system-ui';ctx.textAlign='center';
  function label(text,x,y){
    ctx.lineWidth=3;ctx.strokeStyle='#fffae5';ctx.strokeText(text,x,y);
    ctx.fillStyle='#143c3b';ctx.fillText(text,x,y);
  }
  label('UPPER CAMPUS',...map.pos({x:443,z:-392}));
  label('LOWER CAMPUS',...map.pos({x:-294,z:69}));
  label('N ↑',456,23);
  const m=map.k>.375?50:100;
  ctx.fillStyle='#163c36';ctx.fillRect(12,328,m*map.k,3);
  label(m+' m',12+m*map.k/2,322);
}
export function drawMap(canvas,p,yaw,peers,stamps,atlas=false,route=null){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const scale=atlas?w/1520:w/184, cx=atlas?60:p.x,cz=atlas?-35:p.z;
  ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#6fd6e0';ctx.fillRect(0,0,w,h);
  ctx.drawImage(sheet,cx+950-w/(2*scale),cz+850-h/(2*scale),w/scale,h/scale,0,0,w,h);
  const pos=q=>[w/2+(q.x-cx)*scale,h/2+(q.z-cz)*scale];
  function dot(q,r,tint){
    ctx.beginPath();ctx.arc(...pos(q),r,0,Math.PI*2);ctx.fillStyle=tint;ctx.fill();ctx.strokeStyle='#204c42';ctx.lineWidth=3;ctx.stroke();
  }
  if(route){
    ctx.lineWidth=5;ctx.strokeStyle='#146354';ctx.beginPath();
    for(const pt of route)ctx.lineTo(...pos(pt));
    ctx.stroke();
    for(const pt of route)dot(pt,pt===route[0]?13:5,pt.jump?'#ff8852':'#ffdf70');
  }
  for(const s of route?[]:stops){
    dot(s,atlas?21:13,stamps.includes(s.id)?'#62e4ba':'#ffcf3e');
    if(atlas){ctx.font='bold 25px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#153e3b';ctx.fillText(s.id+1,...pos(s))}
  }
  for(const v of peers.values())dot(v.state,10,'#bd78ff');
  ctx.save();ctx.translate(...pos(p));ctx.rotate(Math.PI-yaw);
  ctx.beginPath();ctx.moveTo(0,-23);ctx.lineTo(16,17);ctx.lineTo(0,11);ctx.lineTo(-16,17);ctx.closePath();
  ctx.lineWidth=6;ctx.strokeStyle='#fff9da';ctx.stroke();ctx.fillStyle='#123e47';ctx.fill();ctx.restore();
}
