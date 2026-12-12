import { VSU_ROADS } from '../campus-3d-command/vsu_campus_data.js';
import { canStand } from './motion.js';
import { smartMapEdges } from './smartmap-edges.js';
import {lobby,service,training,porch,corner,stage,hostel,waling} from './walk-sites.js';

// Match by pavement coverage, not by road name. Several parallel walkways
// run along service roads. Only remove the pieces already on the pavement.
const bins = new Map();
const key = (x,z) => Math.floor(x/24)+1000*Math.floor(z/24);
for(const road of VSU_ROADS){
  const width=(road.width ?? (road.kind==='walkway'?2.5:road.kind==='avenue'?7.4:5.4))/2;
  for(let i=1;i<road.pts.length;i++){
    const [x,z]=road.pts[i-1], [u,v]=road.pts[i], dx=u-x,dz=v-z;
    const len2=dx*dx+dz*dz;
    const span={x,z,dx,dz,len2,width};
    for(let a=Math.floor((Math.min(x,u)-width-2)/24);a<=Math.floor((Math.max(x,u)+width+2)/24);a++)
      for(let b=Math.floor((Math.min(z,v)-width-2)/24);b<=Math.floor((Math.max(z,v)+width+2)/24);b++){
        const k=a+1000*b;
        if(!bins.has(k))bins.set(k,[]);
        bins.get(k).push(span);
      }
  }
}

function covered(x,z,walk){
  for(const p of bins.get(key(x,z))||[]){
    const t=Math.min(1,Math.max(0,((x-p.x)*p.dx+(z-p.z)*p.dz)/(p.len2||1)));
    const r=p.width+(walk?-.16:.5);
    if((x-p.x-t*p.dx)**2+(z-p.z-t*p.dz)**2 < r*r)return true;
  }
  return false;
}

// This walk follows the narrow gap beside the louvered wall. The navigation
// centreline runs through an adjacent footprint here. Keep the survey intact.
export const blueWalk=[[158.4,-292.9],[155.8,-295.9],[152.6,-301.4],
  [149.1,-307.4],[144.1,-315.8],[142.6,-318],[137.5,-318.5]];
export const extraPaths=[
  {id:'hall-gallery',kind:'walkway',width:1.48,pts:blueWalk},
  {id:'hall-turn',kind:'walkway',width:1.65,pts:[[155.29,-291.36],[158.4,-292.9],[159.63,-293.72]]}
];
function inGallery(x,z){
  const along=.504*(x-145.4)+.864*(z+316.3);
  const across=.864*(x-145.4)-.504*(z+316.3);
  return along> -2.6&&along<26.8&&across> -4&&across<1;
}
for(const [id,[walk,x0,z0,x1,z1]] of smartMapEdges.entries()){
  const nx=(x1-x0)/10,nz=(z1-z0)/10,len=Math.hypot(nx,nz);
  const steps=Math.ceil(len/.25);
  const at=i=>[x0/10+nx*i/steps,z0/10+nz*i/steps];
  let start=-1;
  for(let i=0;i<=steps;i++){
    const [x,z]=at(i);
    if(canStand(x,z)&&!inGallery(x,z)&&!covered(x,z,walk)){
      if(start<0)start=i;
      if(i<steps)continue;
    }
    if(start<0)continue;
    const end=canStand(x,z)?i:i-1;
    if((end-start)*len/steps>=1.2){
      extraPaths.push({id:'sm-'+id+'-'+start,kind:walk?'walkway':'service',width:walk?1.55:3.8,pts:[at(start),at(end)]});
    }
    start=-1;
  }
}
// Photo-supported approaches connect the door axis to the mapped street.
// Intermediate bends and widths are estimates. Use the existing pavement
// clipping, planting exclusions and map projection for these too.
for(const [id,entry,width,route] of [
  ['hostel',hostel,3.19,[[0,3.46],[0,5.12],[-3.83,6]]],
  ['waling',waling,1.6,[[1.38,7.92],[1.38,12.3]]],
  ['apartelle',lobby,4.5,[[-1.65,.36],[-1,3.9],[-1.8,6.4],[-4.7,8.7],[-6.5,10.55]]],
  ['training',training,4.55,[[0,1.58],[.55,3.6],[.55,5.6],[0,9],[0,17.4]]],
  ['amphitheater',stage,2.42,[[0,-16.12],[0,-26.65]]],
  ['stage',stage,1.94,[[-5.2,7.98],[-4.55,7.96],[-2.3,7.67],[0,7.54],[2.3,7.67],[4.55,7.96],[5.2,7.98]]],
  ['nstp',service,2.32,[[.24,.55],[.24,10]]],
  ['climate',porch,2.65,[[0,.05],[0,6],[-.5,9],[-1.5,12],[-1.6,17.5]]],
  ['recess',corner,2.4,[[0,.1],[0,1.64]]]
])extraPaths.push({id:'approach-'+id,kind:'walkway',width,pts:route.map(p=>entry.at(...p))});
// Sidewalk tags describe the right side in the way's node order. In XZ
// (south positive) this is (-dz,dx). Keep the offset continuous at bends.
export const sidewalks=[];
for(const road of VSU_ROADS){
  const sides=road.id==='r-165566789'?[1,-1]:
    ['r-735397704','r-360354745'].includes(road.id)?[1]:[];
  for(const side of sides){
    const normals=road.pts.slice(1).map(([x,z],i)=>{
      const dx=x-road.pts[i][0],dz=z-road.pts[i][1],len=Math.hypot(dx,dz);
      return [-dz/len,dx/len];
    });
    const width=1.65;
    const pts=road.pts.map(([x,z],i)=>{
      const [a,b]=normals[i-1]||normals[0],[c,d]=normals[i]||normals.at(-1);
      const k=side*(road.width/2+.27+width/2)/(1+a*c+b*d);
      return [x+k*(a+c),z+k*(b+d)];
    });
    sidewalks.push({id:'side-'+road.id+'-'+side,kind:'walkway',width,pts});
  }
}
export const campusRoutes=[...VSU_ROADS,...sidewalks,...extraPaths];
