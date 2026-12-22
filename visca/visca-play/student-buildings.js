// August walk. Appearance is constrained at these entrances, not on every
// elevation. Match a single survey edge, never the building's bounding box.
import {modelKit} from './model-kit.js';
import {sign} from './district.js';
import {court,student,chapel,grad,tourism,hotel,tourismEdge,hotelFloor,nurseRail,prayerBase,walkSurface,entry,collisionRings,courtHeight} from './walk-sites.js';
import {campusShrub,officeShade,rustPatch,canopyReturn,hospitalityPier,fieldstone} from './student-details.js';
import {rampParapet,nursingBoard,corrugation,pebbleWalk,usscFront,tourOffice,
  tropicalBed,causeway,graduate,hospitality,prayerEntry,stairFlight} from './student-details.js';

const mint=0x91bbae,ivory=0xf2e7cb,gray=0x959692;
const nursing=entry(191787026,10);
function frame({block,ground},e,y,x=0,z=0){
  return modelKit(block,(s,h,t)=>{
    const [a,b]=e.at(x+s,z+t);
    return [a,(y??ground(a,b)+.03)+h,b];
  });
}

function wall(block,[x,z],[u,v],base,top,c){
  block.face(c,[x,base,z],[x,top,z],[u,top,v],[u,base,v]);
}

// Weathered sheets vary along the run of the roof. Bound the ends by the
// hip diagonals so the ridge caps and sheets share edges, including uphill.
function zinc({face,beam},left,right,front,depth,eave,rise,rust=false){
  const p=(x,t)=>[x,eave+t*rise,front-t*depth/2];
  const inset=Math.min((right-left)*.36,depth*.42);
  const a=p(left,0),b=p(right,0),c=p(right-inset,1),d=p(left+inset,1);
  const l=[left,eave,front-depth],r=[right,eave,front-depth];
  const base=rust?0x935240:0x939999;
  face(base,a,d,l);face(base,b,r,c);face(base,d,c,r,l);
  const paint=rust?[0x814735,0xae7762,0x905541,0xb78871,0x965648,0xb7a69a]:
    [0x979a99,0x8c918e,0x9fa5a2,0x919795,0xa08879];
  const n=Math.ceil((right-left)/.20);
  const point=(i,t)=>p(left+t*inset+(right-left-2*t*inset)*i/n,t);
  for(let i=0;i<n;i++){
    const h=.13+.75*((i*53)%61)/61;
    for(const [s,t] of [[0,h],[h,1]]){
      const k=(i*29+(s?7:0)+Math.floor(i/5))%paint.length;
      if(rust){
        // Corrosion breaks at the overlaps. Vary both width and run-out
        // without opening seams along the hip diagonals.
        const mid=s+(t-s)*(.25+.49*((i*47)%71)/71);
        const tin=[0xb1adaa,0xb4aaa2,0x939292,0x999591];
        const panel=(a,b,c)=>face(c,point(i,a),point(i+1,a),point(i+1,b),point(i,b));
        panel(s,mid,(i+Math.floor(i/5))%4===0?tin[k%4]:paint[k]);
        panel(mid,t,(k+i)%3===0?tin[i%4]:paint[(k+i%3)%paint.length]);
      }else face(paint[k],point(i,s),point(i+1,s),point(i+1,t),point(i,t));
    }
    if(i%2===0)beam(0xbab6ab,point(i,0),point(i,1),.031);
  }
  if(rust)for(let j=0;j<12;j++){
    rustPatch({face:(color,...vs)=>face(color,...vs.map(([x,y,z])=>{
      const v=point((x+j)*n/12,z);
      v[1]+=y;
      return v;
    }))},j+Math.floor(eave*173));
  }
  for(const [m,n] of [[a,d],[c,b],[d,l],[c,r],[a,b],[l,r]])beam(gray,m,n,.145);
  beam(0xb2b4ae,c,d,rust ? .51 : .34);
  if(rust)beam(0xc1c2bc,point(0,.963),point(n,.963),.096);
}
function windows({box},x,y,w){
  box(0x263736,x,y,.036,w,1.25,.07);
  for(let i=-5;i<=5;i++)box(0x56625c,x+i*w/11,y,.088,.033,1.25,.04);
  for(const h of [-.62,0,.62])box(0x6a7872,x,y+h,.09,w,.036,.048);
  box(0xbfc2b6,x,y-.68,.12,w+.1,.11,.26);
}

function studentCourt(spec){
  const {block,ground,bottom,building}=spec;
  const pts=collisionRings(building)[0].pts;
  // Preserve the surveyed turn in a buried footing. There is no wall
  // across the tiled centre lane beneath the bridging awning.
  wall(block,building.pts[1],building.pts[2],bottom,bottom+.22,gray);
  const tops=[40.15,40.15,40,41.1,40,40,42,42,42,41,41.35,43,43,40.65,41,41,40.1,40.1];
  pts.forEach((a,i)=>wall(block,a,pts[(i+1)%pts.length],bottom,tops[i],i===13?ivory:mint));
  const base=courtHeight(ground,-4);
  const k=frame(spec,court,base);
  const {box,face,beam}=k;
  const y=t=>courtHeight(ground,t)-base;
  const p=(s,t)=>[s,y(t),t];
  const pavement=0x64594c;
  for(const s of [-.95,3.15])face(pavement,p(s,-4),p(s,5.5),[s,-1,5.5],[s,-1,-4]);
  face(pavement,p(-.95,-4),p(3.15,-4),p(3.15,5.5),p(-.95,5.5));
  const apron=frame(spec,court,0);
  for(let i=0;i<8;i++){
    const edge=(s,t)=>[s,walkSurface(ground,s,t)+.017,t];
    const t=5.5+i/4;
    const span=t=>1.98-(t-5.5)*.593;
    for(const sign of [-1,1]){
      const a=1.1+sign*span(t),b=1.1+sign*span(t+.25);
      apron.face(i%4===0?0xb4ac9c:0xc4b8a3,edge(1.1,t),edge(a-.09*sign,t),edge(b-.09*sign,t+.25),edge(1.1,t+.25));
      apron.face(0x938878,edge(a,t),edge(a-.09*sign,t),edge(b-.09*sign,t+.25),edge(b,t+.25));
      apron.face(pavement,edge(a,t),edge(b,t+.25),[b,base-1,t+.25],[a,base-1,t]);
    }
  }
  for(let i=0;i<4;i++){
    const z=-2.99+i*2;
    fieldstone(modelKit(block,(s,h,t)=>{
      const [a,b]=court.at(-1.54+t,z-s);return [a,base+y(z-s)+h,b];
    }),i+1);
    campusShrub(frame(spec,court,base+y(z)+.61,-1.92,z),i+11);
  }
  pebbleWalk(modelKit(block,(s,h,t)=>{
    const [a,b]=court.at(s+1.1,t-4);
    return [a,base+h-.043*t,b];
  }));
  causeway(modelKit(block,(s,h,t)=>{
    const [a,b]=court.at(-1.2-t,s+.75);
    return [a,base+h-.043*(s+4.75),b];
  }));
  for(let i=0;i<9;i++){
    const t=-4-(i+.5)/3;
    box(0x52473e,1.07,.16*i+.08,t,4.17,.16,.334);
    box(0x867969,1.07,.16*i+.147,t+.16,4.17,.027,.04);
  }
  box(0x696259,1.07,1.32,-8.3,4.17,.24,2.6);
  for(const s of [-.78,2.9]){
    beam(0xccd1c7,[s,.86,-4],[s,2.30,-7],.07);
    for(let i=0;i<=3;i++)beam(gray,[s,i*.48,-4-i],[s,.86+i*.48,-4-i],.056);
    box(0x5a9786,s,1.65,-2,.16,3.55,.16);
  }
  box(0x605649,1.04,2.67,-9.5,3.48,1.24,.08);
  for(let i=0;i<12;i++)box([0xcacab5,0xddd2b6,0x9ab6b2][i%3],-.31+i%6*.54,2.42+.51*(i%2),-9.44,.38,.41,.026);
  canopyReturn(frame(spec,court,base-.211,1.06,-.26));
  for(let i=0;i<8;i++)corrugation(modelKit(block,(s,h,t)=>{
    const [a,b]=court.at(-1.3+(s+i)*.59,-.26-3.9*t);
    return [a,base+2.93+h+.88*t,b];
  }),100+i);
  beam(gray,[-1.3,2.9,-.26],[3.42,2.9,-.26],.12);
  // A sloping return and screen close the exposed end of the office wing.
  const flank=entry(191787026,3);
  for(const x of [-2.3,1.4])windows(frame(spec,flank,37.17),x,1.58,2.96);
  const flankKit=frame(spec,flank,37.17);
  flankKit.box(0x53625a,0,3.07,.55,9.5,.14,1.12);
  flankKit.box(0x868783,0,3.19,1.08,9.53,.18,.14);
  for(const x of [-.52,2.64])box(0x4a887a,x,2.67,-8.99,.17,2.53,.18);
  box(0x787167,1.05,3.99,-6.83,4.15,.18,5.57);
  box(0xacaba0,1.05,3.85,-4.13,4.16,.21,.13);
  for(let i=0;i<4;i++)campusShrub(frame(spec,court,null,-3.32,1.31*i-.36),i+531);
  // The lower office and the high uphill wing have separate rooflines.
  const us=ground(student.x,student.z)+.16;
  const office=frame(spec,student,us,0,.012);
  usscFront(office);
  officeShade(office);
  for(const x of [-2.42,2.42]){
    office.box(0x526767,x,1.79,.102,.056,1.31,.04);
    office.box(0x41636a,x-.397,1.792,.092,.731,1.153,.018);
    office.face(0x567778,[x-.76,1.38,.105],[x-.76,1.74,.105],[x-.05,2.3,.105],[x-.05,1.94,.105]);
    office.box(0x616662,x,1.1,.125,1.82,.08,.22);
  }
  for(const x of [-3.75,3.85]){
    campusShrub(frame(spec,student,null,x,2.25),Math.trunc(x*23));
  }
  sign(office,'USSC',0,2.57,.085,.053,ivory);
  for(const x of [6.6,10.4,14])windows(office,x,1.54,2.66);
  for(let i=0;i<5;i++){
    const x=3.2+i*1.09;
    campusShrub(frame(spec,student,null,x,2.32+.17*Math.sin(i)),654+i);
  }
  // The walk turns along the office frontage, not out into the lawn.
  for(const start of [-13.68,-4.18]){
    pebbleWalk(modelKit(block,(s,h,t)=>{
      const [a,b]=student.at(start+t,5.33-s);
      return [a,ground(a,b)+h+.026,b];
    }));
  }
  for(let i=0;i<4;i++){
    const step=frame(spec,student,null,0,2.46+i*.28);
    step.box(0x948e7c,0,.006,0,2.68,.048,.276);
  }
  // Corrugated lip, deep soffit and transom vent from the office approach.
  for(let i=0;i<12;i++){
    corrugation(modelKit(block,(x,y,z)=>{
      const [a,b]=student.at((x+i)*.84-5.04,2.01-z*1.98);
      return [a,us+3.225+y+.265*z,b];
    }),70+i);
  }
  office.box(0x303c36,0,2.946,.047,8.85,.143,.095);
  office.box(0xa9beae,0,2.856,.069,8.92,.047,.136);
  office.box(0x717269,1,-.56,.66,12,1.12,1.34);
  for(let i=0;i<3;i++)office.box(0xaca99e,0,-.48-.065*i,1.52+i*.33,2.74,.96-.13*i,.34);
  for(const x of [-3,3,5])fieldstone(frame(spec,student,us-.70,x,1.34),x+32);
  zinc(office,-11.1,19.2,1.12,15,40.12-us,3.18);
  const marker=frame(spec,student,null,-5.15,2.4);
  nursingBoard(marker);
  sign(marker,'NURSING',.052,1.98,.081,.024,ivory);
  const e=entry(191787026,4),upper=frame(spec,e,38);
  for(let i=-10;i<=10;i+=4)windows(upper,i,1.73,2.85);
  zinc(upper,-12.98,12.98,1.33,16.7,4,3.65);
  zinc(k,-7.5,20,-10,20,4.73,3.05);
  // Split-level portal. Keep the treads and ramp synchronized with walkingLevel.
  const h=prayerBase(ground);
  const ramp=frame(spec,chapel,h);
  prayerEntry(frame(spec,chapel,h+.98,0,.009));
  rampParapet(ramp);
  for(const x of [-1.36,1.36]){
    ramp.box(ivory,x,2.55,.083,.48,3.15,.112);
    ramp.box(0xe6d8b7,x,2.55,.48,.115,3.15,.84);
  }
  ramp.box(ivory,0,3.974,.08,2.38,.30,.09);
  ramp.box(0xead9b1,0,4.03,.53,2.74,.12,.97);
  ramp.face(0x93846c,[1.65,.985,0],[1.65,.005,4.8],[1.65,-.34,4.8],[1.65,-.34,0]);
  ramp.box(ivory,-.92,.485,.875,1.68,.99,1.75);
  ramp.box(mint,1.735,1.55,1.29,.18,3.1,2.58);
  ramp.face(ivory,[-.08,.985,0],[1.65,.985,0],[1.65,.005,4.8],[-.08,.005,4.8]);
  for(let i=0;i<6;i++){
    const rise=(i+1)*.98/6;
    ramp.box(0xbeb6a3,-.86,rise/2,4.8-(i+.5)*3.05/6,1.56,rise,3.05/6);
  }
  sign(ramp,'MULTIFAITH',0,3.70,.123,.032,ivory);
  // Nursing has three steep rusted hip sections on the uphill side.
  for(let i=-1;i<=1;i++){
    const row=frame(spec,nursing,38.8+i,16.54*i);
    row.box(0x414440,0,2.72,.048,16.56,.22,.069);
    row.box(0x46433a,0,2.79,.46,16.54,.14,2.23);
    row.box(0xe7e3d5,0,1.65,.01,16.54,2.4,.03);
    zinc(row,-8.27,8.27,1.6,20.3,2.85,5.53,true);
    for(const s of [-6,-3,4.6])windows(row,s,1.13,2.14);
    for(const s of [-1,1]){
      row.box(0xc4b9a7,.25+1.14*s,1.335,.63,.28,2.67,1.25);
      row.box(0xede8db,.25+1.97*s,1.33,1.19,1.48,2.66,.18);
    }
    row.box(0x8d877c,.25,2.48,.79,2.32,.36,1.47);
    row.box(0x797566,.25,-.155,.86,2.75,.36,1.72);
    row.box(0x293b3b,.25,1.11,.12,1.74,2.22,.21);
    for(let j=-3;j<=3;j++)row.box(0x657274,.25+j*.216,1.1,.24,.038,2.19,.03);
  }
  const n=frame(spec,nursing,38.8);
  n.box(0xe7e3d5,2.34,1.99,1.31,2.08,.64,.12);
  sign(n,'NURSING',2.34,1.99,1.39,.066,0x254044);
  causeway(frame(spec,nurseRail,null));
  for(let i=-2;i<=2;i++){
    fieldstone(frame(spec,nurseRail,null,i*2,-.11),33+i);
  }
}

function stairsApron(spec,y){
  const k=frame(spec,hotel,y);
  k.box(0x817c73,-1.95,-.54,3,13.34,1.08,6);
  const edge=(s,t)=>[s,(t-6)/2.05*(spec.ground(...hotel.at(s,t))-y+.02),t];
  for(let j=0;j<12;j++){
    const a=-8.61+j*1.11;
    k.face(0x817c73,edge(a,6),edge(a+1.11,6),edge(a+1.11,8.05),edge(a,8.05));
  }
  for(const x of [-1.06,1.13])k.box(0x766f66,x,-.003,2.34,.028,.016,4.36);
}
function college(spec,isGrad){
  const {block,building,ring,axis,bottom,roof,ground}=spec;
  const base=isGrad?ground(grad.x,grad.z)+.09:hotelFloor(ground);
  const top=base+(isGrad?6.73:6.25);
  const paint=isGrad?0xdfd4b7:0x585653;
  const front=isGrad?5:10;
  for(const [i,p] of building.pts.entries()){
    const q=building.pts[(i+1)%ring.length];
    if(!isGrad&&i===front){
      const corners=[p,tourismEdge.at(4.97,0),tourismEdge.at(4.97,-8.05),tourismEdge.at(-4.97,-8.05),tourismEdge.at(-4.97,0),q];
      for(let j=1;j<corners.length;j++)wall(block,corners[j-1],corners[j],bottom,top,paint);
    }else wall(block,p,q,bottom,top,paint);
    if(i===front||(!isGrad&&i===6))continue;
    const side=entry(building.id.slice(2),i);
    const w=side.len,kit=frame(spec,side,top);
    for(let s=2;s<w-1.45;s+=3.8){
      for(const h of [-1.48,-4.85]){
        if(top+h-ground(...side.at(s-w/2,0))>.8)windows(kit,s-w/2,h,2.5);
      }
    }
  }
  // The entrance floor is 4–6 m below the opposite wing. Fit the
  // provisional uphill eaves separately, or windows disappear into grade.
  const rear=isGrad?[9,10,11,12,13,14,15,16,0,1,2]:[14,15,16,17,18];
  const lower=isGrad?ring.slice(2,10):[...ring.slice(0,15),...ring.slice(18)];
  const upper=rear.map(i=>ring[i]);
  const high=Math.max(...upper.map(p=>ground(p.x,p.y)))+3.95;
  const type=isGrad?'hip':'flat',color=isGrad?0x929c9c:0x747570;
  roof(block,lower,axis,top,type,color,paint);
  for(const [j,i] of rear.entries()){
    const next=rear[(j+1)%rear.length];
    wall(block,building.pts[i],building.pts[next],top,high,paint);
    if(next!==(i+1)%ring.length)continue;
    const edge=entry(building.id.slice(2),i);
    const k=frame(spec,edge,high);
    for(let x=2;x<edge.len-1.45;x+=3.8)windows(k,x-edge.len/2,-1.62,2.5);
  }
  roof(block,upper,axis,high,type,color,paint);
  if(isGrad){
    const k=frame(spec,grad,base,-5.35,.016);
    graduate(k);
    for(const x of [-5.6,-2.8,0,2.8,5.6]){
      for(const s of [-1,1]){
        k.box(0x6f7267,x+s*1.13,5.43,.15,.08,1.62,.31);
        k.beam(0x7b7d6c,[x+s*1.04,4.76,.24],[x+s*1.04,6.14,.55],.078);
      }
      k.box(0x5a594d,x,4.586,.076,2.36,.19,.14);
      k.box(0xc7c0ad,x,4.65,.262,2.38,.089,.53);
      k.box(0x949078,x,6.146,.55,2.16,.085,.073);
    }
    sign(k,'GRADUATE SCHOOL',.35,3.52,1.72,.154,0xfaf9ed);
    k.box(0x2a584a,-6.15,3.52,1.72,.68,.69,.04);
    k.box(0xd8b857,-6.15,3.53,1.75,.39,.4,.03);
    const eave=frame(spec,grad,base);
    eave.box(0xafa88c,0,6.49,1.4,28,.31,2.86);
    for(let i=-112;i<=112;i++)eave.box(0x827d6d,i*.123,6.29,1.42,.05,.09,2.83);
    eave.box(0x71695c,2.62,3.1,1.05,.44,6.2,.47);
    eave.box(0x71695c,12.46,3.1,1.05,.44,6.2,.47);
    stairFlight(frame(spec,grad,base,7.3,1.29));
    eave.box(0x9e9785,11.52,-.362,1.29,1.82,.72,2.42);
    for(let i=0;i<3;i++)eave.box(0xc0b8a1,11.52,-.39-i*.084,2.65+i*.3,1.82,.48-i*.14,.30);
    for(let i=0;i<13;i++){
      const x=-11.2+i*.92+.18*Math.cos(i*1.3);
      campusShrub(frame(spec,grad,null,x,1.63+.38*Math.cos(i)),72+i);
    }
    const board=frame(spec,grad,null,3.18,3.37);
    nursingBoard(board);sign(board,'CAS',0,2.27,.09,.058,ivory);
  }else{
    const k=frame(spec,hotel,base,1,.02);
    hospitality(k);
    for(const x of [-3.45,-1.35])k.box(0x9d9991,x,1.19,.135,.09,2.38,.11);
    k.box(0xbdb2a4,-2.4,.057,.25,2.24,.115,.52);
    k.box(0x989282,-2.4,2.38,.135,2.18,.09,.11);
    k.box(0x979285,-2.4,1.22,.102,.05,2.24,.043);
    k.box(0x888678,-2,6.1,5.86,13.4,.2,4.23);
    // Recessed side returns and a ribbed concrete canopy in the court.
    const bay=frame(spec,hotel,base);
    for(const s of [-8.51,4.62]){
      for(const t of [1.24,3.88,6.52]){
        bay.box(0x625f59,s,2.94,t,.25,5.88,.29);
        for(let i=0;i<4;i++)bay.box(0x767267,s,1.07+i*1.26,t,.23,.04,2.62);
      }
    }
    for(let j=-8;j<=4;j++)bay.box(0x635f57,j,5.89,4,.166,.22,8.12);
    for(const t of [2.8,6.53]){
      bay.box(0xaaa999,-1,5.8,t,9.4,.146,.47);
      for(const x of [-4,1.55])bay.box(0xfffae5,x,5.699,t,2.41,.066,.24);
    }
    for(let i=1;i<16;i++)bay.box(0xaba597,-5.14,i*.188+.004,6.085-i*.28,2.46,.03,.051);
    for(let i=0;i<4;i++)campusShrub(frame(spec,hotel,base,-7.35,1.2+i*1.25),i+182);
    for(let j=1;j<=5;j++)bay.box(0x6c6860,-1.94,.008,j,12.97,.014,.034);
    k.box(0x69655e,-2.94,6.12,1.95,12.65,.34,3.9);
    for(let j=0;j<7;j++)k.box(0x514e49,-8.44+j*1.85,6.14,3.912,1.65,.16,.035);
    stairsApron(spec,base);
    const stairs=frame(spec,hotel,base,-5.14,0);
    for(let i=0;i<16;i++)stairs.box(0x807a72,0,(i+1)*.094,5.8-i*.28,2.52,(i+1)*.188,.28);
    stairs.box(0x726f66,0,2.91,.86,2.52,.19,1.73);
    for(const x of [-1.29,1.29]){
      const pier=frame(spec,hotel,base,x-5.14,1.51);
      hospitalityPier(pier);
      for(let i=0;i<91;i++){
        const u=.209*Math.sin(i*57.1),v=.06+(i+Math.sin(i*91)*.49)*.064;
        const d=.017+.014*(i%4);
        pier.face(i%3===0?0x2f302e:0x5c5b57,[u-d,v,.27],[u,v+d,.27],[u+d,v-.017,.27]);
      }
      stairs.beam(0x77736b,[x,3.87,1.62],[x,.92,5.97],.22);
      stairs.face(0x777571,[x,3.87,1.62],[x,.92,5.97],[x,0,5.97],[x,0,1.62]);
    }
    for(const x of [-4.15,2.6]){
      k.box(0x848075,x,.18,2.07,1.01,.38,3.92);
      for(let j=0;j<3;j++)campusShrub(frame(spec,hotel,base+.38,1+x+.07,1.15+j*1.23),110+j+Math.floor(x));
      tropicalBed(modelKit(block,(s,h,t)=>{
        const [a,b]=hotel.at(x+t+1,2.07-s);return [a,h+base+.37,b];
      }));
    }
    // The interior sign is represented on the landing behind the columns.
    const door=frame(spec,hotel,base+3.01,-3.28,.18);
    const fitted=modelKit(block,(x,y,z)=>{
      const [a,b]=hotel.at(-3.28+.72*x,.18+z);return [a,base+3.01+y,b];
    });
    tourOffice(fitted);
    sign(door,'TOURISM',-2.016,2.59,.081,.042,ivory);
    const side=frame(spec,tourism,base);
    for(let i=-11;i<=11;i+=3.5)windows(side,i,1.42,2.4);
  }
}

export function studentBuildings(spec){
  switch(spec.building.id){
    case student.b.id:studentCourt(spec);return 'studentCenter';
    case grad.b.id:college(spec,true);return 'graduateFront';
    case hotel.b.id:college(spec,false);return 'tourismFront';
  }
}
