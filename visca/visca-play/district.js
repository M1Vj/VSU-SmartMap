// Entrance studies tied to the walk index and the mapped rings. Work in
// metres against the existing batch and material, keeping openings hollow.
import {modelKit,frontage} from './model-kit.js';
import {stage,lobby,corner,porch,training,service,flight,tread,
  stageLevel,lobbyLevel,bayLevel,porchLevel} from './walk-sites.js';
import {stageFront,apartFront,balconies,atiFront,climateFront,nstpFront,rampBay} from './walk-details.js';
import {theaterGarden,directorySign,climateGarden,streetPortico,atiEntry,roadSign,pottedPlants} from './walk-details.js';

const white=0xf5f4e9, concrete=0xaca89c, glass=0x416560;
function kit(block,entry,base){
  return modelKit(block,(x,y,z)=>{
    const [u,v]=entry.at(x,z);
    return [u,base+y,v];
  });
}
function garden(block,entry,ground,x,z){
  return modelKit(block,(u,y,v)=>{
    const [a,b]=entry.at(x+u,z+v);
    return [a,ground(a,b)+y+.019,b];
  });
}
// Vary the leaf tips along the clipped hedges without adding draw calls.
function hedge({face},count,height){
  for(let i=0;i<count;i++){
    const x=(i-(count-1)/2)*.45,h=height*(.95+.08*Math.cos(i*7.1));
    for(let j=0;j<7;j++){
      const point=(k,r,y)=>[x+r*Math.cos(k*2*Math.PI/7),y,r*Math.sin(k*2*Math.PI/7)];
      const a=point(j,.35,h*.7),b=point(j+1,.35,h*.7);
      face(j%2?0x3f6032:0x446a2a,point(j,.29,-.06),point(j+1,.29,-.06),b,a);
      face((i+j)%2?0x6f9137:0x779d40,a,b,[x,h,0]);
      const u=point(j,.19,h*.88),v=point(j+1,.2,h*.86);
      face(j%2?0x81a63a:0x97b745,u,v,point(j+.4,.34,h*(.94+.11*Math.cos(j+i))));
    }
  }
}
// Single-stroke enamel signs. Each string is a path on a 3 by 5 grid.
const letters={
  W:'0c7e2',V:'0d2',U:'0ce2',G:'20ce87',H:'0c 2e 68',M:'c042e',F:'20c 68',B:'c028ec 68',
  A:'c028e 68',P:'c0286',R:'c0286e',T:'02 1d',E:'20ce 68',
  L:'0ce',I:'02 1d ce',C:'20ce','-':'68',8:'02ec0 68',
  N:'c0e2',S:'2068ec',D:'c015bdc',Y:'047d 24',O:'02ec0'
};
export function sign(k,text,x,y,z,size,color){
  const pos=(c,i)=>{
    const p=parseInt(c,16);
    return [x+(3.32*(i-(text.length-1)/2)+p%3-1)*size,y+(2-Math.floor(p/3))*size,z];
  };
  for(const [i,ch] of [...text].entries()){
    if(ch===' ')continue;
    for(const stroke of letters[ch].split(' ')){
      for(let j=1;j<stroke.length;j++)k.beam(color,pos(stroke[j-1],i),pos(stroke[j],i),size*.4);
    }
  }
}
function edge(spec,i,base,width){
  const {block,ring}=spec;
  return frontage(block,ring[i],ring[(i+1)%ring.length],base,width);
}
function wall({block,ring},i,y,h,color){
  const a=ring[i],b=ring[(i+1)%ring.length];
  block.face(color,[b.x,y,b.y],[a.x,y,a.y],[a.x,h,a.y],[b.x,h,b.y]);
}
function hip({ring,axis,roof,block},top,color,scale){
  const lower=pts=>pts.map(([x,y,z])=>[x,top+(y-top)*scale,z]);
  const cap={
    face:(tint,...pts)=>block.face(tint,...lower(pts)),
    sheet:(tint,...pts)=>block.sheet(tint,...lower(pts))
  };
  roof(cap,ring,axis,top,'hip',color,white);
}
function openings(spec,i,base,levels,trim,pitch=3.2){
  const a=spec.ring[i],b=spec.ring[(i+1)%spec.ring.length];
  const width=a.distanceTo(b),n=Math.floor(width/pitch);
  const {box}=edge(spec,i,base);
  for(let j=0;j<n;j++){
    const x=width*((j+.5)/n-.5);
    for(let k=0;k<levels;k++){
      const y=k*3.5+1.84;
      box(trim,x,y,.04,2,1.56,.09);
      box(glass,x,y,.09,1.85,1.37,.035);
      for(const dx of [-.32,.32])box(trim,x+dx,y,.12,.045,1.42,.039);
      box(trim,x,y+.38,.12,1.9,.045,.041);
      box(trim,x,y-.79,.105,2.13,.12,.25);
    }
  }
}

function theater(spec){
  const {ground,block,bottom}=spec,base=stageLevel(ground);
  const k=kit(block,stage,base),{box,beam,face}=k;
  stageFront(k);
  theaterGarden(k);
  // The light fascia projects over a shaded ceiling with open steel bracing.
  box(0xbdb8ab,0,3.791,0,12.57,.015,9.61);
  for(let i=-14;i<14;i++){
    const x=i*.46,y=i%2?3.53:3.78;
    beam(white,[x,y,4.74],[x+.46,7.31-y,4.74],.046);
  }
  box(white,0,3.53,4.74,12.92,.055,.058);
  box(0xc5beb0,0,-.86,0,12.7,1.72,9.8);
  box(white,0,-.072,0,12.79,.14,9.84);
  for(const [i] of spec.ring.entries())wall(spec,i,bottom,base-.16,concrete);
  box(0xafa999,0,1.9,-4.25,12.4,3.8,1.3);
  box(0x162b25,0,1.83,-3.55,9.9,3.58,.05);
  for(const s of [-1,1])for(let i=0;i<4;i++){
    const x=s*(1.45+i*1.025);
    box(i%2?0x253e30:0x192e28,x,1.86,-3.47,.95,3.5,.07);
    box(0x365142,x,3.17,-3.4,.94,.33,.06);
  }
  box(0x19382d,0,1.38,-2.88,1.87,2.76,.06);
  box(0x567665,0,1.38,-2.84,.04,2.76,.035);
  for(const s of [-1,1]){
    const x=s*flight.center;
    for(let i=0;i<flight.count;i++){
      const rise=tread(ground,s,i)-base;
      const z=flight.start+(i+.5)*flight.run/flight.count;
      box(i%2?0xe9e5d7:0xd6d4c9,x,(rise-1.8)/2,z,flight.half*2,rise+1.8,flight.run/flight.count);
    }
    for(const u of [x-flight.half,x+flight.half]){
      const end=tread(ground,s,flight.count)-base;
      for(const t of [0,.5,1])box(white,u,.44+end*t,4.9+flight.run*t,.065,.93,.065);
      for(const y of [.48,.9])beam(white,[u,y,4.9],[u,y+end,7],.06);
    }
    for(const z of [1.55,3.83])box(0x424743,s*5.22,2.26,z+.286,.126,.35,.054);
    // A lattice truss hangs beneath each side of the broad canopy.
    for(let j=0;j<16;j++){
      const z=-3+j*.45,dy=j%2?.27:0;
      beam(white,[s*5.25,3.46+dy,z],[s*5.25,3.73-dy,z+.45],.048);
    }
    beam(white,[s*5.25,3.46,-3],[s*5.25,3.46,4.2],.055);
  }
  // Low bowed flower bed between the two flights.
  const arc=(i,y)=>[(i-12)*.295,y,4.95+1.08*Math.sin(Math.PI*i/24)];
  for(let i=0;i<24;i++){
    face(0xc6b9a6,arc(i,-1.32),arc(i+1,-1.32),arc(i+1,-.39),arc(i,-.39));
    beam(white,arc(i,-.39),arc(i+1,-.39),.082);
    const [x,,z]=arc(i+.5,-.42);
    face(0x715842,[x-.147,-.42,4.9],[x+.147,-.42,4.9],arc(i+1,-.42),arc(i,-.42));
    for(let j=0;j<5;j++){
      const a=j*2.4+i;
      const root=[x,-.43,(z+4.9)*.5];
      face(j%2?0x588139:0x72963f,root,[x+.13*Math.sin(a),-.14,z-.12],
        [x+.26*Math.sin(a),.04+.12*Math.sin(i),z-.2+.2*Math.cos(a)]);
    }
  }
}

function backstage(spec){
  // The old survey ends at the dressing rooms. A later curved street
  // elevation wraps this core, opposite the open performance side.
  const base=stageLevel(spec.ground)-.94;
  for(let i=0;i<spec.ring.length;i++)wall(spec,i,spec.bottom,base,concrete);
  const at=(x,z)=>stage.at(-x,-z);
  const k=kit(spec.block,{at},base);
  const depth=x=>12.34-.021*x*x;
  const skin=modelKit(spec.block,(x,y,z)=>{
    const [u,v]=at(x,depth(x)+z);
    return [u,base+y,v];
  });
  for(let i=-10;i<10;i++){
    const l=i*.9,r=l+.9,a=depth(l),b=depth(r);
    k.face(white,[l,0,a],[r,0,b],[r,4.4,b],[l,4.4,a]);
    k.face(white,[l,4.4,a],[r,4.4,b],[r,4.4,4.58],[l,4.4,4.58]);
    k.face(0x9b9b90,[l,0,a+1],[r,0,b+1],[r,0,5],[l,0,5]);
    k.face(0x85867f,[l,0,a+1],[r,0,b+1],[r,-1.6,b+1],[l,-1.6,a+1]);
    for(const [y,d,h] of [[4.4,.12,.65],[4,1.29,.17],[5,.28,.12]]){
      k.face(white,[l,y,a+d],[r,y,b+d],[r,y+h,b+d],[l,y+h,a+d]);
      for(const t of [y,y+h])k.face(white,[l,t,a+d],[r,t,b+d],[r,t,b-.08],[l,t,a-.08]);
    }
  }
  streetPortico(skin);
  // Stylized round medallion inset in the recessed street doors.
  for(let i=0;i<48;i++){
    const p=(j,r)=>[Math.cos(j*Math.PI/24)*r,1.25+Math.sin(j*Math.PI/24)*r,.15];
    skin.face(i%4?white:0xccad55,p(i,.71),p(i,.90),p(i+1,.90),p(i+1,.71));
    skin.face(0x755d27,p(i,.47),p(i,.51),p(i+1,.51),p(i+1,.47));
  }
  for(const s of [-1,1]){
    k.box(white,s*8.91,1.41,7.66,.18,5.98,6.33);
    for(const x of [1.64,4.4,7.15])skin.box(0xd7d8d1,s*x,4.04,.54,.23,.34,1.08);
    for(let i=0;i<4;i++){
      const x=s*(2.25+i*1.84);
      skin.box(0x32624d,x,1.97,.11,1.08,3.25,.17);
      skin.box(0x314540,x,1.97,.23,.93,3.09,.08);
      for(let j=-3;j<=3;j++)skin.box(0x527c60,x+j*.13,1.97,.29,.022,3.08,.026);
      for(let j=0;j<19;j++)skin.box(0x698574,x,.48+j*.164,.30,.94,.024,.024);
      skin.box(0x293130,x+s*.88,2.15,.135,.115,.37,.15);
    }
    for(let i=0;i<8;i++){
      const a=s*(1.45+i*.92);
      skin.box(white,a,.45,.89,.04,.90,.04);
      for(const y of [.45,.88])k.beam(white,[a,y,depth(a)+.89],
        [a+s*.92,y,depth(a+s*.92)+.89],.044);
    }
    k.beam(white,[s*1.45,.9,13.32],[s*1.45,-.1,15.42],.064);
  }
  const drop=base-spec.ground(...at(0,15.71));
  for(let i=0;i<7;i++){
    const h=drop*(i+1)/8;
    k.box(0xcac7b9,0,(-1.78-h)/2,13.45+i*.32,3,1.78-h,.33);
    k.box(white,0,-h-.014,13.607+i*.32,3,.028,.034);
  }
  const pad=garden(spec.block,{at},spec.ground,0,15.91);
  pad.box(0xbdb8ac,0,-.022,0,2.95,.074,.87);
  for(const s of [-1,1])k.box(white,s*1.45,-.04,15.42,.055,.89,.055);
  for(const s of [-1,1]){
    hedge(garden(spec.block,{at},spec.ground,s*4.55,14.15),11,.65);
    hedge(garden(spec.block,{at},spec.ground,s*4.55,15.08),11,.32);
  }
}

function lodging(spec){
  const {ring,block,ground,bottom}=spec,base=lobbyLevel(ground);
  const mint=0xb2d4b3,blue=0x4d6d90;
  const k=kit(block,lobby,base);
  apartFront(k);
  const marker=garden(block,lobby,ground,2.62,4.7);
  roadSign(marker);
  sign(marker,'APARTELLE',0,1.275,.129,.056,white);
  sign(k,'APARTELLE',2.28,1.98,-4.14,.100,0x74462a);
  pottedPlants(kit(block,{at:(x,z)=>lobby.at(x-2.65,z-2.44)},base));
  k.box(0xb6b6a3,0,-.72,-5.74,11.55,1.44,11.48);
  k.box(0x354637,-.42,1.2,-4.38,1.4,2.4,.04);
  for(const s of [-1,1]){
    k.box(mint,s*4.6,1.51,-7.7,.17,3.02,7.1);
    k.box(white,s*2.25,3,-2,.5,.06,.5);
  }
  for(let i=0;i<ring.length;i++){
    wall(spec,i,bottom,base-.04,0x969582);
    if(i===4||i===3||i===5)continue;
    wall(spec,i,base-.04,base+3.3,mint);
    if(i===0)balconies(edge(spec,i,base,43.2));
    else openings(spec,i,base,1,0x6c523b,4);
  }
  for(const s of [-1,1]){
    k.box(mint,s*4.68,1.56,-7.9,.24,3.12,7.9);
    k.box(white,s*4.68,3.11,-7.9,.39,.21,7.9);
    k.box(mint,s*5.2,1.55,-11.48,1.25,3.1,.4);
    k.box(0x757b61,s*5.2,-.38,-11.48,1.25,.76,.42);
    k.box(0x6e4e36,s*4.83,1.67,-7.35,.045,1.46,2.2);
    for(let j=0;j<8;j++)k.box(0x987955,s*4.86,1.11+.155*j,-7.35,.04,.095,2.12);
  }
  // Carry the wing roof straight behind the perpendicular lobby projection.
  hip({...spec,ring:[ring[0],ring[1],ring[2],ring[7]]},base+3.3,blue,.68);
  const {box}=edge(spec,0,base,43.2);
  for(let j=0;j<10;j++)box(0x9f9a87,(j-4.5)*4.77,-3.1,1.49,.25,6.05,.25);
}

function climate(spec){
  const base=porchLevel(spec.ground)-.24,top=base+7.7;
  for(let i=0;i<spec.ring.length;i++){
    wall(spec,i,spec.bottom,base,0x9a9689);
    wall(spec,i,base,top,0xe8d6b7);
    if(i===13){
      // The two-storey brick wing is offset from the separate gabled porch.
      const wing=edge(spec,i,base,16.4);
      climateFront(wing);
      wing.box(0xe6cd9e,0,3.79,.32,3.2,7.27,.06);
      for(const y of [1.98,5.43]){
        wing.box(glass,0,y,.37,2.95,1.78,.07);
        for(let j=-2;j<=2;j++)wing.box(white,.56*j,y,.44,.05,1.8,.07);
      }
    }
    else if(i===9){
      // Continue the visible wing rhythm onto the recessed return.
      // The precise bay divisions on this side are inferred.
      const wing=edge(spec,i,base,8.4);
      for(const x of [-3.96,0,3.96])wing.box(0x966451,x,3.8,.125,.39,7.52,.26);
      for(const x of [-1.98,1.98])for(const y of [2.37,5.78]){
        wing.box(white,x,y,.1,3.54,1.95,.13);
        wing.box(glass,x,y,.18,3.41,1.81,.045);
        for(let j=-2;j<=2;j++)wing.box(white,x+.57*j,y,.24,.055,1.84,.06);
        wing.box(white,x,y+.54,.24,3.48,.063,.065);
        wing.box(white,x,y-1,.18,3.54,.10,.31);
      }
    }
    else if(i===11){
      const door=edge(spec,i,base);
      door.box(0x283f36,0,1.56,.12,3.3,3.12,.27);
      for(const x of [-1.53,0,1.53])door.box(white,x,1.45,.28,.075,2.9,.09);
      door.box(white,0,2.68,.28,3.2,.075,.09);
      door.box(0xb09973,0,3.1,.43,5.6,.18,1.44);
    }
    else openings(spec,i,base,2,white,3.7);
  }
  hip(spec,top,0xb19e92,.45);
}

function climatePorch(spec){
  const base=porchLevel(spec.ground);
  const {box,beam,face}=kit(spec.block,porch,base);
  climateGarden(garden(spec.block,porch,spec.ground,0,2.32));
  const marker=garden(spec.block,porch,spec.ground,5.32,6.1);
  marker.box(0xf2be32,0,.145,0,1.07,.29,.32);
  marker.box(0x14523c,0,1.42,0,.86,2.38,.19);
  for(const y of [1.18,2.08]){
    marker.box(white,-.19,y,.103,.31,.31,.021);
    marker.box(0x687665,-.19,y,.118,.18,.18,.017);
    for(let i=0;i<3;i++)marker.box(white,0,y-.24-.063*i,.115,.68-.11*i,.032,.021);
  }
  for(let i=0;i<4;i++)wall(spec,i,spec.bottom,base,concrete);
  box(0xc5bcaa,0,-.78,-3,7.22,1.56,6.03);
  for(const s of [-1,1]){
    const x=s*3.95;
    for(const z of [-.32,-5.67]){
      box(0x935740,s*2.46,1.78,z,.39,3.56,.39);
      box(0xe6d2a4,s*2.46,.65,z,.5,1.3,.5);
      box(white,s*2.46,1.32,z,.54,.07,.54);
    }
    face(0xafa59a,[0,5.59,.85],[x,3.26,.85],[x,3.26,-6.8],[0,5.59,-6.8]);
    beam(white,[0,5.59,.85],[x,3.26,.85],.22);
    beam(0x433331,[0,5.24,.4],[s*3.33,3.26,.4],.16);
  }
  face(0xdac598,[-3.31,3.29,.32],[3.31,3.29,.32],[0,5.24,.32]);
  box(0x4d3029,0,3.33,.24,6.75,.19,.39);
  box(0xeee9dc,0,3.85,.45,3.12,.72,.075);
  sign({beam},'RCCRDC',0,3.84,.51,.095,0x325943);
}

function offices(spec,ati){
  const {ring,ground,block,bottom}=spec;
  const entry=ati?training:service;
  const i=ati?1:4,base=ground(entry.x,entry.z)+.12;
  const top=base+(ati?3.5:3.25);
  for(let j=0;j<ring.length;j++){
    wall(spec,j,bottom,base,0x898373);
    wall(spec,j,base,top,ati?0xa5ad92:0xe5c989);
    if(j!==i)openings(spec,j,base,1,ati?0x545f51:0x82624a,3.7);
  }
  const k=kit(block,entry,base);
  if(ati){
    atiFront(k);
    atiEntry(garden(block,entry,ground,0,1.62));
    // Raised concrete flagpole base and the sloping return beside the stairs.
    const pole=garden(block,entry,ground,-.72,4.55);
    pole.box(0x515854,0,.07,0,1.08,.14,1.06);
    pole.cyl(0x89938e,0,.44,0,.28,.65);
    pole.cyl(0xa7b3b5,0,3.37,0,.037,5.36);
    k.face(0xaaa490,[1.78,.42,.08],[2.78,.42,.08],[2.78,-.08,3.22],[1.78,-.08,3.22]);
    for(const x of [1.78,2.78]){
      k.face(0x89887e,[x,.42,.08],[x,-.13,.08],[x,-.08,3.22]);
      k.beam(0x99a4a4,[x,1.22,.08],[x,.72,3.22],.045);
      for(const f of [0,.5,1])k.cyl(0x99a4a4,x,.82-.5*f,.08+3.14*f,.025,.8);
    }
    k.box(white,0,3.06,.42,5.94,.69,.13);
    for(let i=0;i<16;i++){
      const pt=j=>[-2.47+.255*Math.cos(j*Math.PI/8),3.06+.255*Math.sin(j*Math.PI/8),.499];
      k.face(i%2?0x487e59:0xc59e49,pt(i),pt(i+1),[-2.47,3.06,.499]);
    }
    sign(k,'ATI-RTC 8',0,3.06,.515,.127,0x167352);
    for(let j=0;j<3;j++){
      k.box(0x4b5260,(j-1)*2,3.5,.58,.57,.06,.42);
      k.box(white,(j-1)*2,3.46,.58,.52,.022,.36);
    }
    for(const x of [-4.26,4.26]){
      k.box(0xb2b6aa,x,1.24,.30,1.07,.74,.424);
    }
    // The measured ring has two rear returns. A single hip over the whole
    // bounding box would put the ridge tens of metres behind the entrance.
    const split=ring[0].clone().lerp(ring[1],.53);
    hip({...spec,axis:ring[1].clone().sub(ring[2]).normalize(),
      ring:[split,ring[1],ring[2],ring[3],ring[4],ring[9]]},top,0x167bac,1.16);
    for(let i=-47;i<=27;i++){
      const x=i*.49;
      k.beam(0x2a87af,[x,3.524,.55],[x,6.35,-5.25],.032);
    }
    hip({...spec,ring:[ring[0],split,ring[10],ring[11]]},top,0x186490,.85);
    hip({...spec,ring:[ring[4],ring[5],ring[6],ring[7],ring[8],ring[9]]},top,0x186490,.85);
    for(const s of [-1,1])for(let i=0;i<(s===1?1:4);i++){
      const x=s*(10.5+3.8*i);
      k.box(0x3a443e,x,1.75,.08,2.26,1.59,.16);
      for(let j=0;j<10;j++)k.box(0x666f67,x,1.08+.15*j,.17,2.15,.056,.035);
    }
  }else{
    nstpFront(k);
    hedge(garden(block,entry,ground,-4.55,1.04),5,.91);
    hedge(garden(block,entry,ground,2.52,1.04),4,.84);
    hedge(garden(block,entry,ground,4.3,3.79),5,1.87);
    hip(spec,top,0x376445,.78);
    const marker=garden(block,entry,ground,3.82,4.65);
    directorySign(marker);
    for(let i=0;i<4;i++){
      k.box(0x835637,.24,.37+i*.48,.185,1.09,.405,.049);
      k.box(0x6c442a,.24,.37+i*.48,.215,.95,.32,.032);
    }
    for(let i=0;i<29;i++){
      const x=(i-14)*.415;
      k.beam(i%4?0x4e765e:0x657b68,[x,3.38,.55],[x,4.25,-1.58],.026);
    }
    sign(marker,'NSTP',-.88,1.52,.083,.041,white);
    marker.box(0x22503d,.58,2.21,.1,1.23,.28,.07);
    sign(marker,'DIRECTORY',.58,2.2,.15,.037,white);
  }
}

function recess(spec){
  // The small office ring lies inside FARMI, whose exterior has the matching
  // void. Retain its mapped slab and place the visible recess at the wall.
  const base=bayLevel(spec.ground);
  for(let i=0;i<4;i++)wall(spec,i,spec.bottom,base-.03,concrete);
  const k=kit(spec.block,corner,base);
  k.box(0xb3a891,0,-.18,-2.30,5.8,.36,4.6);
  k.box(0xd3bd98,2.86,1.57,-2.3,.1,3.14,4.6);
  rampBay(k);
}

export function district(spec){
  switch(spec.building.id){
    case 'b-1169244756': theater(spec);return 'upperStage';
    case 'b-1169244757': backstage(spec);return 'stageReturn';
    case 'b-359958509': lodging(spec);return 'apartelle';
    case 'b-1056645279': climate(spec);return 'climateCenter';
    case 'b-1056645278': climatePorch(spec);return 'climatePortico';
    case 'b-191786971': offices(spec,true);return 'ati';
    case 'b-360440989': offices(spec,false);return 'nstp';
    case 'b-1061278403': recess(spec);return 'nestedOffice';
    default:return null;
  }
}
