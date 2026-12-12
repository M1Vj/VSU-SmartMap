import {VSU_BUILDINGS,VSU_ROADS,VSU_GATES as pins} from '../campus-3d-command/vsu_campus_data.js';
import {greenhouses,shelters,fields,woods,ponds} from './survey.js';
import {collisionRings,addEntranceObstacles} from './walk-sites.js';

export const screens=new Set(greenhouses.map(([id])=>id));
const additions=greenhouses.filter(([,pts])=>pts).map(([id,pts])=>({
  id,pts,cx:pts.reduce((s,p)=>s+p[0]/4,0),cz:pts.reduce((s,p)=>s+p[1]/4,0)
}));
export const structures=[...VSU_BUILDINGS,...additions];
// Use the centroid and bearing of OSM gantry 1463658213. The older map
// point is a facility pin and is several metres in front of the structure.
export const VSU_GATES={...pins,'upper-main':{...pins['upper-main'],
  x:45.57,z:-21.98,archPos:{x:45.57,z:-21.98},
  dirX:.84583,dirZ:-.53345,rightX:.53345,rightZ:.84583}};
export function contains(pts,x,z){
  let hit=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const [a,b]=pts[i],[u,v]=pts[j];
    if((b>z)!==(v>z)&&x<a+(u-a)*(z-b)/(v-b))hit=!hit;
  }
  return hit;
}
function region(polys){
  const boxes=polys.map(([,pts])=>{
    const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);
    return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),pts];
  });
  return (x,z)=>boxes.some(([a,b,u,v,pts])=>x>=a&&x<=u&&z>=b&&z<=v&&contains(pts,x,z));
}
export const inField=region(fields),inWood=region(woods),inPond=region(ponds);

export function frame(cx,cz,dx,dz){
  const len=Math.hypot(dx,dz),u=dx/len,v=dz/len;
  return (x,z)=>[cx+u*x-v*z,cz+v*x+u*z];
}
export function layout(b){
  const {pts,cx,cz}=b;
  const edges=pts.map(([x,z],i)=>{
    const [a,c]=pts[(i+1)%pts.length];
    return [Math.hypot(a-x,c-z),a-x,c-z];
  }).sort((a,b)=>b[0]-a[0]);
  const kind=shelters[b.id];
  let [width,dx,dz]=edges[0],depth=edges.at(-1)[0];
  if(kind==='gazebo'){width=depth=7.7;dx=1;dz=0}
  // Keep shelter seating on the side away from the highway.
  if(kind==='transport'&&dx*cz-dz*cx>0){dx=-dx;dz=-dz}
  if(b.name?.includes('Market Food Stalls')&&dz>0){dx=-dx;dz=-dz}
  const at=frame(cx,cz,dx,dz);
  const posts=[],seats=[];
  if(kind==='gazebo'){
    for(let i=0;i<8;i++){
      const t=(i+.5)*Math.PI/4;
      posts.push([width*.47*Math.cos(t),depth*.47*Math.sin(t)]);
    }
    seats.push([0,-depth*.36,width*.53]);
  }else if(kind){
    for(const s of [-1,1])for(const f of [-.39,0,.39])posts.push([width*f,s*(depth/2-.12)]);
    if(kind==='transport')for(const s of [-1,1])seats.push([s*width*.22,-depth*.41,width*.27]);
  }
  return {kind,width,depth,at,posts,seats};
}
const [a,b]=VSU_ROADS.find(r=>r.id==='r-360102849').pts;
export const arcade={
  length:Math.hypot(b[0]-a[0],b[1]-a[1]),width:2,
  at:frame((a[0]+b[0])/2,(a[1]+b[1])/2,b[0]-a[0],b[1]-a[1])
};

export const walkObstacles=[];
function obstacle(at,x,z,w,d){
  walkObstacles.push({id:'support-'+walkObstacles.length,pts:[[-w,-d],[w,-d],[w,d],[-w,d]].map(([u,v])=>at(x+u,z+v))});
}
for(const building of structures){
  if(!shelters[building.id])continue;
  const {at,posts,seats}=layout(building);
  for(const [x,z] of posts)obstacle(at,x,z,.105,.105);
  for(const [x,z,len] of seats)obstacle(at,x,z,len/2,.185);
}
export function walkPosts(length,width,post){
  const n=Math.ceil(length/3.15),margin=Math.min(.15,length/4);
  for(let i=0;i<=n;i++){
    const x=-length/2+margin+(length-2*margin)*i/n;
    for(const s of [-1,1])post(x,s*(width/2+.06));
  }
}
walkPosts(arcade.length,arcade.width,(x,z)=>obstacle(arcade.at,x,z,.06,.06));
addEntranceObstacles(obstacle);
export const solidFootprints=[...structures.filter(b=>!shelters[b.id]).flatMap(collisionRings),...walkObstacles,
  ...ponds.map(([id,pts])=>({id:'pond-'+id,pts}))];
