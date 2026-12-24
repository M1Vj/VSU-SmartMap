// Lower Campus. Only the photographed approaches have individually traced
// details. End walls, roof returns and stair dimensions are estimates.
import {modelKit} from './model-kit.js';
import {sign} from './district.js';
import {entry,hostel,waling,sunflower,hostelFloor,hostelStep} from './walk-sites.js';
import {sunChairs,sunEmblem,shadeBush,porchStone,walingShade,walingStone,hostelAwning} from './lodge-details.js';
import {sunEntry,sunGate,sunRoom,hedgeRun,walingLobby,walingGallery,walingPath,
  hostelWindow,hostelPortico,hostelCrest,lodgeRail,lodgeLamp,travelerPalm,planterBed} from './lodge-details.js';

function frame({block,ground},e,level,x=0,z=0,turn=0){
  return modelKit(block,(s,h,t)=>{
    const [u,v]=e.at(x+s*Math.cos(turn)-t*Math.sin(turn),z+t*Math.cos(turn)+s*Math.sin(turn));
    return [u,(level??ground(u,v)+.035)+h,v];
  });
}

// Work in original edge order. Keep original corners including the buried
// foundation under the door. Use separate tops where the wing meets the hall.
function walls(spec,base,top,paint){
  const {block,building:{pts},bottom}=spec;
  for(const [i,[x,z]] of pts.entries()){
    const [u,v]=pts[(i+1)%pts.length],y=base+top(i);
    const corners=[[x,bottom,z],[x,y,z],[u,y,v],[u,bottom,v]];
    block.face(paint,...(spec.building===sunflower.b?corners.reverse():corners));
  }
}

function sun(spec){
  const e=sunflower,base=spec.ground(e.x,e.z)+.08,k=frame(spec,e,base);
  walls(spec,base,i=>i===2?-.01:3.2,0xdcc9ad);
  sunEntry(k);
  sunRoom(k);
  sunChairs(k);
  sunEmblem(k);
  for(let j=0;j<3;j++)k.box(0xfbeec2,(j-1)*.53,2.055,-2.96,.48,.27,.024);
  // Shallow paired roof slopes, projecting fascia and the lower lateral wing.
  for(const s of [-1,1]){
    k.face(0x656562,[0,4.15,1.09],[s*6.47,3.14,1.09],[s*6.47,3.14,-22.8],[0,4.15,-22.8]);
    k.beam(0x423d37,[0,4.15,1.09],[s*6.47,3.14,1.09],.171);
    k.beam(0xc9c4b2,[0,4.026,1.09],[s*6.47,3.016,1.09],.092);
    k.face(0x948774,[0,4.005,.02],[0,4.005,1.1],[s*6.47,2.995,1.1],[s*6.47,2.995,.02]);
    k.beam(0x7e7971,[s*6.47,3.14,.44],[s*6.47,3.14,-22.8],.10);
  }
  k.face(0xdcc9ad,[-6,3.2,-22.3],[6,3.2,-22.3],[0,4.15,-22.3]);
  k.box(0x767871,10.05,3.23,-15.8,9.6,.16,14);
  k.box(0x767871,6.59,3.22,-6.4,1.47,.15,4.2);
  k.box(0xb9afa0,0,-.22,-1.5,1.7,.44,3.01);
  // The semicircular nameboard follows the fan, not a rectangular label.
  const arcSign={beam(c,a,b,w){
    const bend=([x,y,z])=>[(.427+y)*Math.sin(x/.47),2.597+(.427+y)*Math.cos(x/.47),z];
    k.beam(c,bend(a),bend(b),w);
  }};
  sign(arcSign,'SUNFLOWER',0,0,.13,.040,0x2e3032);
  sign(k,'DORMITORY',0,2.5,.13,.034,0x292823);
  for(let j=0;j<3;j++)k.box(0xd2d8d5,1.49+j*.28,1.55,.102,.19,.31,.012);
  const yard=frame(spec,e);
  yard.box(0xaaa79d,0,-.047,1.76,5.86,.094,3.52);
  sunGate(frame(spec,e,null,0,2.9));
  for(const s of [-1,1])for(const [x,z] of [[1.47,2.9],[2.76,2.41],[1.67,1.52]]){
    for(let i=0;i<3;i++)yard.cyl([0x928e84,0x807b6f,0x716b62][i],s*x,.002+i*.002,z,(.23-i*.063)*(x>2?1.8:1),.003);
  }
  for(const s of [-1,1]){
    planterBed(frame(spec,e,null,s*2.72,2.2));
    shadeBush(frame(spec,e,null,s*2.87,2.42,.26*s));
    shadeBush(frame(spec,e,null,s*3.65,1.77,-.44*s));
    if(s<0)travelerPalm(frame(spec,e,null,-4.6,1.59,-.34));
  }
}

function walingHall(spec){
  const e=waling,base=spec.ground(e.x,e.z)+.08,k=frame(spec,e,base);
  walls(spec,base,i=>i===3||i===2?-.01:i>=4&&i<=7?3.02:6.28,0xc5b28b);
  walingLobby(k);
  walingShade(k);
  walingStone(frame(spec,e,base,3.89,5.85));
  for(let j=0;j<4;j++){
    const color=[0x93856c,0x786e59,0x605a4f,0x514b40][j];
    for(const x of [.215,2.56])k.box(color,x,1.316,-.35-j*.7,.102,2.632,.7);
    k.box(color,1.39,.006,-.35-j*.7,2.25,.012,.69);
  }
  sign(k,'WALING-WALING',-1.46,1.88,.085,.044,0xf4ecd9);
  sign(k,'DORMITORY',-1.46,1.708,.085,.021,0xe8dfda);
  k.box(0x8b8a73,0,-.22,-1.44,6.36,.44,2.88);
  k.box(0x525d53,0,3.04,-6.85,6.59,.13,12.78);
  k.box(0x525d53,2.54,3.04,-14.1,3.47,.13,2.87);
  k.box(0x96938c,9.11,6.34,-7.98,12.28,.15,28.36);
  k.box(0xb29c78,3.48,4.63,-7.7,.43,3.45,15.42);
  const wing=entry(191787037,2);
  walingGallery(frame(spec,wing,base));
  for(const dx of [-4,0,4]){
    for(const y of [0,3.12])hostelWindow(frame(spec,entry(191787037,1),base+y,dx));
  }
  walingPath(frame(spec,e,null,1.38));
  // Weathered joints and a darker entry strip show the change in level.
  k.box(0x776a55,1.38,-.035,.09,2.24,.078,.19);
  for(const x of [.27,2.49])for(const z of [1.61,4.58,7.55])
    hedgeRun(frame(spec,e,null,x,z,Math.PI/2));
  hedgeRun(frame(spec,e,null,-1.32,.53));
  planterBed(frame(spec,e,null,-.8,3.8));
  travelerPalm(frame(spec,e,null,-3.72,4.26,-.22));
  for(const [x,z] of [[-3.3,1.05],[-3.64,2.21],[3.64,6.38]])shadeBush(frame(spec,e,null,x,z));
}

// Historical VSU Hostel photograph. This is the porch at the mapped drive,
// not proof of the historic sign's exact position or the present-day facade.
function lodge(spec){
  const {ground,block,ring,axis,roof}=spec,e=hostel,y=hostelFloor(ground);
  const k=frame(spec,e,y);
  walls(spec,y,i=>i>=4&&i<=6?-.06:3.23,0xede6d4);
  roof(block,ring.slice(0,4),axis,y+3.22,'hip',0x226c9f,0xeaddc9);
  k.box(0xe3dbc9,0,1.61,-3.27,7.23,3.25,.21);
  k.box(0x413e36,0,1.21,-3.13,2.47,2.42,.084);
  for(const x of [-1.23,0,1.23])k.box(0xbaa58d,x,1.21,-3.07,.08,2.42,.064);
  k.box(0xd5c2a3,0,2.08,-3.07,2.47,.08,.064);
  k.box(0xc6c2ae,0,-.71,-1.61,7.07,1.42,3.22);
  for(const x of [-10,-6.38,6.28,9.9,13.51,17.14]){
    const edge=entry(360442704,x<0?7:3);
    const [offset]=edge.local(...e.at(x,-3.2));
    hostelWindow(frame(spec,edge,y,offset));
  }
  hostelPortico(k);
  hostelAwning(k);
  k.box(0x445246,0,3.195,-1.5,6.21,.11,4.6);
  for(const s of [-1,1])k.box(0xe6e1d1,s*2.9,3.067,-.14,.42,.14,.44);
  for(const s of [-1,1]){
    k.sheet(0x247499,[s*3.96,3.25,.85],[s*3.81,2.93,2.32],[s*2.21,4.11,.84]);
    k.beam(0x5994a7,[0,5.46,.86],[s*4,3.28,.86],.10);
  }
  for(const s of [-1,1]){
    k.face(0x247499,[s*3.96,3.25,.76],[s*3.22,3.25,.76],[s*2.65,3.91,.76]);
    k.beam(0x104762,[s*3.8,2.91,2.33],[s*2.32,4.12,.44],.069);
  }
  k.face(0x3786a1,[-3.8,3.23,.78],[3.8,3.23,.78],[0,5.38,.78]);
  for(const s of [-1,1]){
    lodgeRail(frame(spec,e,y,s*3.39,-1.57,-s*Math.PI/2));
    porchStone(frame(spec,e,y,s*2.535,.027));
    k.box(0xf1eee3,s*2.535,.73,-.1,1.92,.105,.13);
    k.box(0xf1eee3,s*2.535,.46,-.1,1.92,.10,.13);
    k.box(0xf1eee3,s*1.63,.49,-.1,.12,.62,.14);
  }
  for(let i=1;i<=10;i++){
    const top=hostelStep(ground,i)-y;
    k.box(0x8c826f,0,top-.47,(i-.5)*.35,3.16,.92,.35);
    k.box(0xc8baa1,0,top-.024,(i-.46)*.35,3.20,.048,.36);
  }
  k.box(0x5e5649,0,hostelStep(ground,10)-y-.067,3.519,3.17,.046,.044);
  const marker=frame(spec,e,ground(...e.at(-8,5)),-8,5);
  hostelCrest(marker);
  marker.box(0x545148,0,.197,-.154,2.42,.31,.299);
  marker.box(0x8e866e,0,.118,-.1,2.48,.077,.39);
  marker.box(0x797368,0,-.31,-.07,3.11,.64,.74);
  sign(marker,'LSU',0,1.51,.036,.085,0xfefbef);
  sign(marker,'HOSTEL',0,1.02,.036,.094,0xfefbef);
  lodgeLamp(frame(spec,e,null,5,4));
  travelerPalm(frame(spec,e,null,5.34,-1.1));
  for(const x of [-10.15,-6.73])hedgeRun(frame(spec,e,null,x,4.17));
  planterBed(frame(spec,e,null,-8,5.66));
}

export function lowerCampus(spec){
  switch(spec.building.id){
    case 'b-191787022':sun(spec);return 'sunflower';
    case 'b-191787037':walingHall(spec);return 'waling';
    case 'b-360442704':lodge(spec);return 'historicHostelEstimate';
    default:return false;
  }
}
