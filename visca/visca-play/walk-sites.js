// The survey rings describe roofs. These shared local frames register the
// openings, collision cutouts and walking heights to the very same edges.
import {VSU_BUILDINGS} from '../campus-3d-command/vsu_campus_data.js';
import {PARKING_ID,parkingPostColliders} from './isrds-parking.js';

export function entry(id,edge,offset=0,depth=0){
  const b=VSU_BUILDINGS.find(b=>b.id==='b-'+id);
  const a=b.pts[edge],c=b.pts[(edge+1)%b.pts.length];
  const len=Math.hypot(a[0]-c[0],a[1]-c[1]);
  const u=(a[0]-c[0])/len,v=(a[1]-c[1])/len;
  const x=(a[0]+c[0])/2+offset*u-depth*v,z=(a[1]+c[1])/2+offset*v+depth*u;
  return {b,x,z,len,at:(s,t)=>[x+s*u-t*v,z+s*v+t*u],
    local:(px,pz)=>[(px-x)*u+(pz-z)*v,(pz-z)*u-(px-x)*v]};
}
// The Sun Flower survey winds in the opposite direction from the two
// other entrances. Both walking and geometry use outward-positive depth.
const sunEdge=entry(191787022,2);
export const sunflower={...sunEdge,at:(s,t)=>sunEdge.at(-s,-t),
  local:(x,z)=>sunEdge.local(x,z).map(v=>-v)};
export const waling=entry(191787037,3),hostel=entry(360442704,5);
// Estimated stems inside the photographed canopy, set back from the road.
export const lowerTrees=[[waling,-3.3,8.4,.86],[waling,4.8,8.4,.61],
  [sunflower,4.6,2.1,.73],[hostel,-12,4,.83],[hostel,7,5,.78],[hostel,10,5.8,.87]];
export const hostelFloor=ground=>ground(hostel.x,hostel.z)+.66;
export const hostelStep=(ground,i)=>hostelFloor(ground)-i*.154;
export const stage=entry(1169244756,0,0,-4.9), lobby=entry(359958509,4);
export const corner=entry(191786997,3,4.9-Math.hypot(22.3,13)/2);
export const porch=entry(1056645278,3);
export const training=entry(191786971,1,6.35),service=entry(360440989,4);

// Local coordinates follow the long north-west court edge. The source
// outline spans the roof above the path, including the open stair approach.
function studentFrame(){
  const len=Math.hypot(.865,.502),u=-.865/len,v=.502/len;
  return {
    at:(s,t)=>[493+u*s-v*t,-204.9+v*s+u*t],
    local:(x,z)=>[(x-493)*u+(z+204.9)*v,(z+204.9)*u-(x-493)*v]
  };
}
export const court=studentFrame();
export const student=entry(191787026,1,-2);
export const grad=entry(191787024,5), tourism=entry(191786986,6);
export const courtHeight=(ground,z)=>ground(...court.at(0,-4))+.08
  +Math.max(0,Math.min(9,Math.ceil((-z-4)*3)))*.16
  -Math.max(0,z+4)*.043;
export const chapel=entry(191787026,1,5.3-student.len/2);
export const fastWalk=entry(191787029,3,6.74);
export const fastLevel=ground=>ground(384.62,15.71)+.15;
export const prayerBase=ground=>ground(...chapel.at(.85,4.8))+.03;
export const nurseRail=entry(191787026,10,6.65,2.27);
// Recess the north-facing staircase within the outline. A projecting flight
// here would occupy the avenue. The dimensions of the recess are inferred.
export const tourismEdge=entry(191786986,10);
export const hotel={
  b:tourismEdge.b,
  at:(s,t)=>tourismEdge.at(1.45+.745*s,t-8.05),
  local:(x,z)=>{
    const [s,t]=tourismEdge.local(x,z);
    return [(s-1.45)/.745,t+8.05];
  }
};
export const hotelFloor=ground=>ground(...hotel.at(-2,3))+.14;
// The tile causeway levels into the approach over the last two metres.
export function walkSurface(ground,s,t){
  const y=ground(...court.at(s,t));
  return y+Math.max(0,courtHeight(ground,t)-y)*Math.min(1,Math.max(0,(7.5-t)/2));
}

export const stageLevel=ground=>ground(stage.x,stage.z)+1.08;
export const lobbyLevel=ground=>ground(lobby.x,lobby.z)+.17;
export const bayLevel=ground=>ground(corner.x,corner.z)+.13;
export const porchLevel=ground=>ground(porch.x,porch.z)+.19;
export const flight={start:4.9,run:2.1,count:6,center:4.55,half:.97};
export function tread(ground,sign,i){
  const end=ground(...stage.at(sign*flight.center,flight.start+flight.run));
  return stageLevel(ground)+(end-stageLevel(ground))*i/flight.count;
}

export function kineticsFloor(ground,x,z){
  const t=Math.max(0,Math.min(1,(x-501.35)/33.9));
  return ground(x,z)+.16-.04*t;
}
const agronomyEdge=entry(191786983,11);
export const agronomyPath=entry(191786983,11,7.8-agronomyEdge.len/2);
export function agronomyBase(ground){
  const walk=ground(...agronomyPath.at(0,8.18));
  return Math.max(walk+.88,...agronomyPath.b.pts.map(p=>ground(...p)-.22));
}
export function walkingLevel(ground,x,z){
  const y=ground(x,z);
  if(Math.hypot(x-agronomyPath.x,z-agronomyPath.z)<8.4){
    const [s,t]=agronomyPath.local(x,z);
    if(Math.abs(s)<=1.35&&t>=0&&t<=8.18){
      const deck=agronomyBase(ground)-.08,walk=ground(...agronomyPath.at(0,8.18))+.026;
      return deck+(walk-deck)*Math.max(0,(t-1.65)/(8.18-1.65));
    }
  }
  if(x>=501.35&&x<=535.25&&Math.abs(z-72.65)<2.85)return kineticsFloor(ground,x,z);
  const gx=Math.abs(x-238.5),gz=Math.abs(z+86.9);
  if(gx<4&&gz<4){
    const radius=Math.max(gx,gz,(gx+gz)/Math.SQRT2)/Math.cos(Math.PI/8);
    if(radius<3.92)return y+(radius<3.74?.175:.085);
  }
  if(Math.hypot(x-hostel.x,z-hostel.z)<6){
    const [u,v]=hostel.local(x,z);
    if(Math.abs(u)<3.53&&v>=-3.3&&v<=0)return hostelFloor(ground);
    if(Math.abs(u)<=1.58&&v>0&&v<=3.5)return Math.max(y,hostelStep(ground,Math.ceil(v/.35)));
  }
  for(const e of [sunflower,waling]){
    if(Math.hypot(x-e.x,z-e.z)>4)continue;
    const [u,v]=e.local(x,z);
    if(v>=-3&&v<=0&&Math.abs(u)<(e===sunflower?.84:3.16))return ground(e.x,e.z)+.08;
  }
  if(Math.abs(x-493)<14&&Math.abs(z+205)<14){
    const [s,t]=court.local(x,z);
    if(s>-.88&&s<3.08&&t>=-9.6&&t<=7.5)return walkSurface(ground,s,t);
    const [a,b]=chapel.local(x,z);
    if(Math.abs(a)<1.83&&b>0&&b<4.8){
      const rise=a<-.08?Math.ceil((4.8-b)*6/3.05)/6:1-b/4.8;
      return Math.max(y,prayerBase(ground)+.98*Math.min(1,rise));
    }
  }
  if(Math.abs(x-student.x)<9&&Math.abs(z-student.z)<9){
    const [s,t]=student.local(x,z);
    if(t>=0&&t<2.36){
      const us=ground(student.x,student.z)+.16;
      if(t<1.36&&s>-5&&s<7)return Math.max(y,us);
      if(Math.abs(s)<1.37)return Math.max(y,us-.13*Math.floor((t-1.35)/.33));
    }
  }
  if(Math.abs(x-385)<4&&Math.abs(z-15)<4){
    const [s,t]=fastWalk.local(x,z);
    if(Math.abs(s)<1.31&&t>=0&&t<1.7)return Math.max(y,fastLevel(ground)-(t>1.35 ? .113:0));
  }
  if(Math.abs(x-457)<15&&Math.abs(z+176)<15){
    const [s,t]=hotel.local(x,z);
    if(s>-8.6&&s<4.72&&t>=0&&t<8.05){
      const deck=hotelFloor(ground),blend=Math.min(1,(8.05-t)/2.05);
      return y+blend*(deck-y);
    }
  }
  if(Math.abs(x-stage.x)<11&&Math.abs(z-stage.z)<11){
    const [u,v]=stage.local(x,z);
    if(Math.abs(u)<6.35&&v>=-3&&v<=flight.start)return stageLevel(ground);
    if(Math.abs(Math.abs(u)-flight.center)<=flight.half&&v>flight.start&&v<flight.start+flight.run)
      return tread(ground,Math.sign(u),Math.floor((v-flight.start)*flight.count/flight.run));
  }
  if(Math.abs(x-lobby.x)<8&&Math.abs(z-lobby.z)<8){
    const [u,v]=lobby.local(x,z);
    if(Math.abs(u)<5.78&&v<=0&&v>=-4.2)return lobbyLevel(ground);
  }
  if(Math.abs(x-corner.x)<7&&Math.abs(z-corner.z)<7){
    const [u,v]=corner.local(x,z);
    if(Math.abs(u)<2.9&&v<=0&&v>=-4.6){
      const ramp=u>=-2.64&&u<=-1.46?Math.max(0,Math.min(1,(-v-.35)/3.47))*.42:0;
      return bayLevel(ground)+ramp;
    }
  }
  if(Math.abs(x-porch.x)<10&&Math.abs(z-porch.z)<10){
    const [u,v]=porch.local(x,z);
    if(Math.abs(u)<3.6&&v<=0&&v>=-6)return porchLevel(ground);
  }
  return y;
}

const cuts=new Map();
function recess({b,at},edge,w,d){
  const pts=b.pts.slice();
  pts.splice(edge+1,0,at(w,0),at(w,-d),at(-w,-d),at(-w,0));
  cuts.set(b.id,pts);
}
const sunCut=sunflower.b.pts.slice();
sunCut.splice(3,0,sunflower.at(-.84,0),sunflower.at(-.84,-3),sunflower.at(.84,-3),sunflower.at(.84,0));
cuts.set(sunflower.b.id,sunCut);
recess(waling,3,2.9,2.80);
cuts.set(hostel.b.id,[...hostel.b.pts.slice(0,5),hostel.b.pts[7]]);
// Handrail and garden block the middle. Access is via both flights.
recess(tourismEdge,10,4.97,8.05);
const centerOutline=student.b.pts.slice();
centerOutline.splice(2,1,court.at(3.12,-.8),court.at(3.12,-9.55),court.at(-1,-9.55),court.at(-1,-1.42));
cuts.set(student.b.id,centerOutline);
cuts.set(stage.b.id,null);
cuts.set(porch.b.id,null);
recess(lobby,4,4.56,4.2);
recess(corner,3,2.89,4.6);
// This mapped room is wholly inside its parent, whose recessed frontage
// defines collision. It is not an independent structure across the lane.
cuts.set('b-1061278403',null);
export function collisionRings(b){
  if(b.id===PARKING_ID)return parkingPostColliders(b.pts);
  if(b.id==='b-191787002'){
    // Cut the actual surveyed wings at the 5.7 m breezeway. Both exterior
    // walls slope slightly in plan, so intersect them at each cut height.
    const p=b.pts;
    const at=(i,z)=>[p[i][0]+(z-p[i][1])*(p[i+1][0]-p[i][0])/(p[i+1][1]-p[i][1]),z];
    return [{id:b.id+'-north',pts:[p[0],at(0,70),at(2,70),...p.slice(3)]},
      {id:b.id+'-south',pts:[at(0,75.3),p[1],p[2],at(2,75.3)]}];
  }
  if(!cuts.has(b.id))return [b];
  const pts=cuts.get(b.id);
  return pts?[{id:b.id,pts}]:[];
}
export function addEntranceObstacles(add){
  for(const side of [-1,1])add(agronomyPath.at,side*1.47,4.83,.12,2.95);
  const portal=entry(191787002,0);
  for(const side of [-1,1]){
    add(portal.at,side*2.66,-2.98,.14,.14);
    add(portal.at,side*2.1,.85,.68,.06);
    add(portal.at,side*1.22,1.48,.28,.65);
  }
  // PCC's raw survey ring winds clockwise. Reverse the long edge to match
  // the rendered front, keeping the central drive open between both leaves.
  const pcc=entry(191787017,2);
  const gateAt=(s,t)=>pcc.at(-s,-t);
  for(const side of [-1,1]){
    add(gateAt,side*6.12,10.5,3.72,.18);
    add(gateAt,side*9.6,8.9,.16,1.6);
    add(gateAt,side*2.55,9.32,.19,1.14);
  }
  for(const [e,x,z] of lowerTrees)add(e.at,x,z,.38,.38);
  add(sunflower.at,0,-2.84,.5,.19);
  add(waling.at,-1.39,0,1.65,.08);
  add(waling.at,2.86,0,.35,.08);
  add(waling.at,2.90,1.4,.34,.26);
  add(hostel.at,-8,5,1.54,.34);
  add(hostel.at,5,4,.2,.2);
  for(const s of [-1,1]){
    add(sunflower.at,s*2.58,2.9,1.14,.05);
    add(sunflower.at,s*1.57,2.17,.13,.73);
    add(hostel.at,s*3.39,-1.57,.20,1.42);
    add(hostel.at,s*2.9,-.14,.15,.15);
  }
  add(hotel.at,-5.14,2.96,1.56,2.98);
  for(const x of [-3.15,3.6])add(hotel.at,x,2.07,.51,1.96);
  add(student.at,-5.15,2.4,.47,.11);
  add(nurseRail.at,0,0,4.75,.22);
  for(const x of [-16.54,0,16.54]){
    for(const s of [-1,1])add(entry(191787026,10).at,x+.25+1.14*s,.64,.14,.64);
  }
  add(court.at,-1.2,.75,.20,4.75);
  add(court.at,3.19,-2.5,.10,1.77);
  add(grad.at,11.52,1.76,.91,1.66);
  add(grad.at,7.3,1.29,4,1.2);
  add(chapel.at,-1.73,2.4,.10,2.4);
  add(chapel.at,-.08,2.4,.03,2.38);
  const {at}=stage;
  add(at,0,-3.96,6.36,1.04);
  for(let i=-4;i<=4;i++){
    const x=i*2,depth=13.34-.021*x*x;
    add(at,x,-(depth+4.49)/2,1.01,(depth-4.49)/2);
  }
  add(at,0,-14.32,1.51,1.24);
  for(const s of [-1,1])add(at,s*4.5,-14.15,2.5,.4);
  add(at,0,5.45,3.58,.59);
  for(const s of [-1,1]){
    add(at,s*5.96,.99,.42,3.94);
    for(const v of [1.55,3.83])add(at,s*5.22,v,.23,.24);
    for(const u of [3.58,5.52])add(at,s*u,5.95,.045,1.05);
    add(lobby.at,s*4.62,0,.20,.22);
    for(const v of [-.32,-5.67])add(porch.at,s*2.46,v,.26,.26);
  }
  add(lobby.at,0,0,.20,.22);
  add(lobby.at,-3.02,-3.06,.84,.33);
  add(lobby.at,2.69,-2.23,.77,.16);
  add(lobby.at,3.75,-2.93,.18,.18);
  add(training.at,0,.51,1.78,.51);
  add(training.at,-.72,4.55,.54,.53);
  add(training.at,2.28,1.64,.51,1.58);
  for(const s of [-1,1]){
    add(training.at,s*4.8,1.62,1.9,.58);
    add(porch.at,s*4.5,2.32,2.5,.4);
  }
  add(lobby.at,2.62,4.7,1.51,.18);
  const [a,b]=lobby.b.pts;
  const length=Math.hypot(a[0]-b[0],a[1]-b[1]);
  const side=entry(359958509,0);
  add(side.at,0,.81,length/2,.86);
  add(lobby.at,-2.65,-2.44,1.2,.28);
  add(service.at,3.82,4.65,1.2,.11);
  add(service.at,4.3,3.79,1.2,.34);
  add(service.at,-4.55,1.04,1.2,.34);
  add(service.at,2.52,1.04,1,.34);
  add(porch.at,5.32,6.1,.53,.16);
}
