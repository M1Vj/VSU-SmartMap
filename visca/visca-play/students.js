import * as T from 'three';
import {VSU_GATES} from './sites.js';
import {canStand, SPAWN_POINT} from './motion.js';
import {campusRoutes} from './paths.js';

const {sin, cos, PI, hypot} = Math;
const {clamp, smoothstep} = T.MathUtils;
const gates = Object.values(VSU_GATES);

function clear(x,z) {
  // The decorated gate screens and planters aren't building footprints.
  for (const g of gates) {
    const dx=x-g.x, dz=z-g.z;
    if (Math.abs(dx*g.dirX+dz*g.dirZ)<5.6 && Math.abs(dx*g.rightX+dz*g.rightZ)<12) return false;
  }
  const dx=x-SPAWN_POINT.x, dz=z-SPAWN_POINT.z;
  if (hypot(dx,dz)<38 && Math.abs(dx*cos(2.139)-dz*sin(2.139))<3.6) return false;
  return canStand(x,z) && canStand(x-.36,z) && canStand(x+.36,z)
    && canStand(x,z-.36) && canStand(x,z+.36);
}

// Reserve the two sides of the entrance, lower gate, library, gym, dorms,
// research, beach, fountain and administration before filling quieter streets.
// Each entry picks a surveyed edge by its end index, then metres along it.
const approaches = [
  ['r-134861369',3,4], ['r-134861369',5,6], ['r-1392884393',1,4],
  ['sm-860-0',1,8], ['sm-1043-0',1,8], ['sm-456-8',1,5],
  ['r-894552640',1,22], ['sm-5-0',1,11], ['r-921570957',1,12], ['sm-514-0',1,10]
];

function walkingPairs() {
  const pairs=[];
  function place(road,i,at,spacing) {
    const [a,b]=road.pts[i-1], [u,v]=road.pts[i];
    const length=hypot(u-a,v-b), dx=(u-a)/length, dz=(v-b)/length;
    const x=a+dx*at, z=b+dz*at;
    if (pairs.some(p=>(x-p.x)**2+(z-p.z)**2<spacing**2)) return;
    // Stagger on narrow walks. Keep the same offset at a turn so friends
    // never cross through each other when they head back the other way.
    const narrow=road.width<3 || road.kind==='walkway';
    const side=narrow?.18:.83, lead=narrow?.93:.46;
    const ox=lead*dx-side*dz, oz=lead*dz+side*dx;
    const half=Math.min(at,length-at,14)-lead-.45;
    if (!(half>=2.6)) return;
    const n=Math.ceil(2*half/.2);
    for (let k=0;k<=n;k++) {
      const t=half*(2*k/n-1), px=x+dx*t, pz=z+dz*t;
      if (!clear(px+ox,pz+oz) || !clear(px-ox,pz-oz)) return;
    }
    const id=pairs.length;
    pairs.push({x,z,dx,dz,half,greetingOffset:id*1.7,phase:id===0?.42:id===1?-1.1:id*2.4,
      pace:1.65+.19*(id%4), friends:[-1,1].map((s,j)=>({ox:s*ox,oz:s*oz,look:(2*id+j)%looks.length}))});
  }
  for (const [id,i,at] of approaches) {
    const road=campusRoutes.find(r=>r.id===id);
    if (road?.pts[i]) place(road,i,at,15);
  }
  for (const road of campusRoutes) {
    if (road.kind==='highway') continue;
    for (let i=1;i<road.pts.length;i++) {
      const [a,b]=road.pts[i-1], [u,v]=road.pts[i];
      const length=hypot(u-a,v-b), count=Math.ceil(length/48);
      if (!Number.isFinite(length) || length<14) continue;
      for (let k=0;k<count;k++) place(road,i,length*(k+.5)/count,42);
    }
  }
  return pairs;
}

const cream=0xfff0d0, navy=0x19344c, ink=0x2e2030, gold=0xffbd38, pink=0xff918c;
const looks=[
  ['bunny',0xffeee3,0xff9ba9,0x08777b,0xff8054],
  ['pup',0xedb96f,0x713e30,0xf45b43,0x204986],
  ['panda',0xfff6e0,0x322b3b,0x7559bb,0xffbd38],
  ['frog',0x65c76a,0x27815a,0x2464b3,0xff744d],
  ['otter',0xa66949,0x613835,0xd63c6e,0x16aa9e]
];

// Match the player's proportions and coat colours. Each articulated student
// uses one batch of ellipsoids plus a separate ground contact shadow.
function student(scene,ball,disk,[kind,fur,mark,jacket,bag],index) {
  const root=new T.Group(), pose=new T.Group(), parts=[], colors=[];
  function joint(parent,x,y,z) {
    const node=new T.Group();
    node.position.set(x,y,z);
    parent.add(node);
    return node;
  }
  function oval(parent,color,x,y,z,w,h,d,roll=0) {
    const part=joint(parent,x,y,z);
    part.scale.set(w,h,d);
    part.rotation.z=roll;
    parts.push(part);
    colors.push(new T.Color(color));
  }
  const body=joint(pose,0,.775,0), head=joint(body,0,.76,0), pack=joint(body,0,0,-.335);
  const frog=kind==='frog', panda=kind==='panda', bunny=kind==='bunny', pup=kind==='pup';
  oval(body,jacket,0,0,0,.39,.426,.325);
  oval(body,cream,0,.26,0,.333,.101,.317);
  oval(body,navy,0,-.28,0,.328,.082,.268);
  for (const y of [.114,-.022,-.158]) oval(body,gold,0,y,.318,.032,.032,.019);
  oval(pack,navy,0,.01,0,.355,.38,.183);
  oval(pack,bag,0,.02,-.04,.336,.35,.184);
  oval(pack,cream,0,-.093,-.166,.256,.166,.091);
  oval(pack,jacket,0,-.111,-.178,.235,.145,.096);
  oval(pack,gold,0,-.06,-.269,.049,.049,.018);
  oval(head,fur,0,0,0,.624,frog?.44:.51,.526);
  if (frog) oval(head,0xd7f68e,0,-.181,.344,.44,.21,.184);
  else oval(head,bunny?pink:ink,0,-.098,.596,.061,.043,.036);
  const eyes=joint(head,0,frog?.216:.013,0);
  const limbs=[-1,1].map(s=>{
    if (frog) {
      oval(head,fur,s*.382,.216,.268,.208,.212,.194);
      oval(head,cream,s*.382,.216,.392,.154,.161,.086);
      oval(head,ink,s*.119,-.103,.521,.131,.014,.014,s*.21);
    } else {
      if (bunny) {
        oval(head,fur,s*.51,.55,-.09,.148,.45,.14,-s*.28);
        oval(head,mark,s*.528,.61,.004,.087,.321,.062,-s*.28);
      } else if (pup) {
        oval(head,mark,s*.61,0,-.06,.18,.375,.177,s*.29);
      } else {
        oval(head,mark,s*.545,panda?.307:.126,-.102,.191,.193,.15);
      }
      if (panda || (pup && s<0)) oval(head,mark,s*.26,0,.401,.17,.209,.109,-s*.48);
      oval(head,cream,s*.078,-.146,.502,.128,.101,.108);
    }
    const ex=s*(frog?.382:.249);
    oval(eyes,ink,ex,0,.495,.064,.092,.044);
    oval(eyes,0xffffff,ex-.017,.036,.534,.022,.026,.012);
    oval(head,pink,s*.37,-.102,.403,.074,.035,.026);
    oval(body,bag,s*.255,.076,.217,.047,.246,.05,-s*.12);
    const arm=joint(body,s*.321,.153,0), leg=joint(pose,s*.16,.505,0);
    oval(arm,cream,0,-.134,0,.126,.225,.13);
    oval(arm,jacket,0,-.29,0,.123,.07,.126);
    oval(arm,panda?mark:fur,0,-.38,.012,.111,.119,.11);
    oval(leg,navy,0,-.121,0,.14,.212,.146);
    oval(leg,cream,0,-.411,.052,.15,.094,.228);
    oval(leg,jacket,0,-.37,.052,.144,.112,.218);
    return {s,arm,leg};
  });
  const mesh=new T.InstancedMesh(ball,new T.MeshLambertMaterial({alphaHash:true}),parts.length);
  colors.forEach((c,i)=>mesh.setColorAt(i,c));
  mesh.boundingSphere=new T.Sphere(new T.Vector3(0,1.22,0),1.65);
  const shadow=new T.Mesh(disk,new T.MeshBasicMaterial({transparent:true,depthWrite:false,color:0x183d3a}));
  root.name='Student · '+kind;
  root.visible=false;
  root.scale.setScalar(.87+index%3*.037);
  root.add(mesh,shadow);
  scene.add(root);
  let stride=index*2, salute=0;
  function animate(dt,time,speed,wave) {
    stride+=dt*(5.5+speed*1.5);
    salute+=(Number(wave)-salute)*(1-Math.exp(-12*dt));
    const t=time+index*.71, swing=sin(stride)*Math.min(1,speed/1.5);
    body.position.y=.775+.051*Math.abs(swing)+.011*sin(t*2.8);
    body.rotation.set(.035,-.113*swing,.038*swing);
    head.rotation.set(.026*sin(t*2.6),.094*sin(t*1.7),.085*salute-.043*swing);
    eyes.scale.y=1-.93*Math.max(0,1-Math.abs(t%3.9-.15)/.09);
    pack.position.y=.03*Math.abs(swing);
    for (const {s,arm,leg} of limbs) {
      const hi=s===1?salute:0;
      arm.rotation.set(s*.55*swing*(1-hi)+hi*.57,0,s*.21+hi*(1.98+.34*sin(t*12)));
      leg.rotation.x=-s*.46*swing;
      leg.position.y=.505+.073*Math.max(0,s*cos(stride))*Math.abs(swing);
    }
    pose.updateMatrixWorld();
    parts.forEach((part,i)=>mesh.setMatrixAt(i,part.matrixWorld));
    mesh.instanceMatrix.needsUpdate=true;
  }
  function dispose() {
    root.removeFromParent();
    mesh.dispose();
    mesh.material.dispose();
    shadow.material.dispose();
  }
  return {root,mesh,shadow,animate,dispose,alpha:0};
}

export function buildStudents(scene,ground) {
  const pairs=walkingPairs();
  const ball=new T.SphereGeometry(1,12,8), disk=new T.CircleGeometry(.57,18).rotateX(-PI/2);
  const pool=looks.map((look,i)=>student(scene,ball,disk,look,i));
  function update(dt,time,x,z,hidden,wave) {
    const step=clamp(dt,0,.1), nearby=[];
    for (const p of pairs) {
      const t=p.half*sin(p.phase), px=p.x+p.dx*t, pz=p.z+p.dz*t;
      const d=hypot(px-x,pz-z);
      const greet=!hidden && (wave ? d<21 : d<9 && (time+p.greetingOffset)%6<1.35);
      const speed=greet?0:p.pace*smoothstep(d,3.6,5.6);
      p.phase+=speed*step/p.half;
      if (hidden || d>62) continue;
      for (const f of p.friends) {
        f.x=px+f.ox; f.z=pz+f.oz;
        f.distance=hypot(f.x-x,f.z-z);
        f.speed=speed*Math.abs(cos(p.phase));
        f.greet=greet;
        f.yaw=Math.atan2(p.dx,p.dz)+(cos(p.phase)<0?PI:0);
        nearby.push(f);
      }
    }
    // Retain existing walkers across near ties. Fade out fully before moving
    // a pooled model to another road, including after shuttle travel.
    nearby.sort((a,b)=>(a.distance-(a.active?5:0))-(b.distance-(b.active?5:0)));
    nearby.length=Math.min(nearby.length,pool.length);
    for (const a of pool) {
      a.root.visible=false;
      if (a.friend && !nearby.includes(a.friend)) {
        a.alpha=hidden || !nearby.length || hypot(a.friend.x-x,a.friend.z-z)>60?0:Math.max(0,a.alpha-step*4);
        if (!a.alpha) {
          a.friend.active=false;
          a.friend=null;
        }
      }
    }
    for (const f of nearby) {
      if (f.active) continue;
      const a=pool[f.look].friend?pool.find(slot=>!slot.friend):pool[f.look];
      if (!a) break;
      a.friend=f;
      f.active=true;
      a.mesh.rotation.y=f.yaw;
    }
    for (const a of pool) {
      const f=a.friend;
      if (!f) continue;
      if (nearby.includes(f)) a.alpha=Math.min(1,a.alpha+step*3.5);
      const alpha=a.alpha*smoothstep(f.distance,1.55,2.65)*(1-smoothstep(f.distance,44,60));
      if (alpha<=0 || !canStand(f.x,f.z)) continue;
      const y=ground(f.x,f.z);
      if (!Number.isFinite(y)) continue;
      a.root.visible=true;
      a.root.position.set(f.x,y+.06,f.z);
      a.mesh.material.opacity=alpha;
      a.shadow.material.opacity=.26*alpha;
      a.shadow.position.y=.013;
      a.shadow.rotation.z=Math.atan(ground(f.x+.5,f.z)-ground(f.x-.5,f.z));
      a.shadow.rotation.x=-Math.atan(ground(f.x,f.z+.5)-ground(f.x,f.z-.5));
      const yaw=f.greet || f.distance<4.5?Math.atan2(x-f.x,z-f.z):f.yaw, diff=yaw-a.mesh.rotation.y;
      a.mesh.rotation.y+=Math.atan2(sin(diff),cos(diff))*(1-Math.exp(-step*8));
      a.animate(step,time,f.speed,f.greet);
    }
  }
  function dispose() {
    for (const a of pool) a.dispose();
    ball.dispose();
    disk.dispose();
  }
  return {update,dispose};
}
