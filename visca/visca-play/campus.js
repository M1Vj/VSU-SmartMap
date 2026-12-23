import {VSU_BUILDINGS, VSU_ORIGIN, latLonToXZ} from '../campus-3d-command/vsu_campus_data.js';
import {nearestOpen,canStand,WORLD_BOUNDS} from './motion.js';
import {spawn} from './activities.js';

export function fromMap(lat,lng){
  if(!Number.isFinite(lat)||!Number.isFinite(lng))return {...spawn};
  const {x,z}=latLonToXZ(lat,lng);
  const {minX,maxX,minZ,maxZ}=WORLD_BOUNDS;
  return x<minX||x>maxX||z<minZ||z>maxZ?{...spawn}:nearestOpen(x,z);
}
export function toMap({x,z}){
  return {lat:VSU_ORIGIN.lat-z/VSU_ORIGIN.metersPerLat,lng:VSU_ORIGIN.lon+x/VSU_ORIGIN.metersPerLon};
}

// Resolve a selected SmartMap facility conservatively. A location-only launch
// should keep the exact walkable point even if there is a nearby tour stop.
export function pinView(lat,lng,name,code){
  if(!name||!Number.isFinite(lat)||!Number.isFinite(lng))return;
  const {x,z}=latLonToXZ(lat,lng);
  const normalize=s=>s?.trim().toLowerCase().replace(/\s+/g,' ');
  // Only one HOSTEL pin is coded. Name alone cannot identify any of the
  // three adjacent outlines, even after the tour adds descriptive suffixes.
  if(normalize(name)==='vsu hostel'&&normalize(code)!=='hostel')return;
  const matches=tour.filter(b=>!b.unmatched && Math.hypot(b.cx-x,b.cz-z)<85 &&
    (normalize(code) ? [b.code,b.mapCode].some(c=>normalize(c)===normalize(code))
      : [b.name,b.mapName].some(n=>normalize(n)===normalize(name))));
  return matches.length===1?matches[0]:undefined;
}

// Approach each landmark from a public-facing side. All values in local metres.
const views = new Map([
  ['b-1052839759',[332.0,104.5,317.6,85.2]],
  ['b-191787027',[448.845,-274.784,503,-299]],
  ['b-191787031',[587,165,525,130]],
  ['b-1058619381',[105,-366,116,-407]],
  ['b-1056876765',[-53,290,-46,277]],
  ['b-360091948',[-125,324,-147,337]],
  ['b-191787032',[-194.1,34.8,-213,53]],
  ['b-191786999',[524,372,550,370]],
  ['b-360102848',[271,195,276,220]],
  ['b-191787006',[421,-45,432,-54]],
  ['b-191786982',[528,-139,548,-131]],
]);
// Preserve the featured tour order while adding street-level viewpoints.
const featured = new Set(views.keys());
for (const [id, view] of Object.entries({
  '191787000':[224.91,-66.76,231.71,-51.17],
  '191787023':[-27.53,-68.23,-17.3,-74.5],
  '191786984':[713.5,227.1,739.8,227.5],
  '1059336711':[229,-68.2,234.85,-62.1],
  '191787017':[593.57,298.19,573.73,310.03],
  '191786985':[283.8,16.8,271.1,3],
  '191786989':[89.1,-202.8,101.43,-210.76],
  '191787002':[474.5,73.6,501.35,72.7],
  '191786983':[170.09,-132.38,165.8,-141.71],
  '191786993':[188.82,-183.02,202.58,-196.1],
  '1169244756':[453.73,-272.8,438.45,-256.99], '359958509':[-352.9,197.7,-369.25,193.5],
  '1056645279':[551.7,-339.84,562.5,-346.3], '191786971':[-313.08,323.49,-297.3,337],
  '360440989':[-45.4,315.3,-34.17,307.48], '1061278403':[134.86,-313.85,133.13,-320.6],
  '191787013':[272,-486,278.7,-475.2], '360441637':[-92,126,-111,109],
  '1058619376':[153.1,-297.5,155.48,-299.02],
  '191787018':[151,-395,189.5,-356.75], '191786992':[374,-416,352.75,-421.7],
  '191787012':[248,-477,259.4,-458.55], '191787014':[268,-409,249,-397],
  '1169240328':[295,-525,276,-513], '191786997':[112,-368,123,-349],
  '1058619377':[141.4,-285.2,143.3,-290], '360085705':[-137.8,163.5,-128.35,157.9],
  '360085702':[-147.9,148.1,-138.6,142.3], '360085703':[-158,131.9,-148.55,126.3],
  '191786978':[-342.2,232.2,-329.5,224.3], '191787038':[-326,259.6,-313.3,251.55],
  '191786977':[-193.3,224.2,-206.25,231.85], '191786996':[-209.2,196.6,-222.4,203.8],
  '191786976':[-225.9,169.9,-238.6,178], '191786973':[-258,189.8,-270.75,197.75],
  '360085704':[-57.7,259.5,-65.05,247.6], '360085706':[-107.4,221.5,-94.6,213.75],
  '360101458':[-126.6,194.6,-113.95,186.5], '360440990':[-78.8,178.2,-83.9,169.6]
})) views.set('b-'+id,view);
// A room label is distinct from SmartMap's department pin farther west.
export const blueHallId='b-1058619376';
views.set('b-191787026',[487.12,-213.05,492.28,-203.26]);
views.set('b-191787029',[373.2,20.25,384.8,14.8]);
views.set('b-191787024',[511.9,-226.6,527.45,-235.7]);
views.set('b-191786986',[455.2,-179.15,458.9,-167.29]);
views.set('b-360442703',[-243.5,414.7,-239.75,420.6]);
views.set('b-191786969',[-288.7,397.1,-262,383]);
views.set('b-191787022',[-229.63,249.47,-237,252.85]);
views.set('b-191787037',[-244.71,235.75,-253.67,239.11]);
views.set('b-360442704',[-269.76,440.93,-250.78,438.94]);
// Arrive at the frontages modelled in photo-facades.js, not the longest wall.
views.set('b-191787004',[509,49.6,509,33.6]);
views.set('b-191787008',[421.05,-15.72,430.28,-24.82]);
views.set('b-191787009',[395.56,-32.5,405.2,-41.24]);
views.set('b-191787021',[588.3,-0.8,575.89,-13.91]);
views.set('b-1055662294',[151.37,-193.67,145.42,-203.51]);
export const alternateViews={
  'b-191787000':{label:'Entrance doors',back:'Courtyard',x:227.81,z:-58.04,tx:231.75,tz:-51.13},
  'b-191786984':{label:'Animal Science gate',back:'Department',x:680.2,z:235.6,tx:692.2,tz:240.8},
  'b-191787031':{label:'West gallery',back:'Athletic Oval',x:472,z:130,tx:496,tz:130},
  'b-191787026':{label:'Nursing wing',back:'Student Center',x:535.5,z:-162.87,tx:521.8,tz:-169.8},
  'b-191787029':{label:'Opposite side',back:'South path',x:416,z:-14,tx:391.9,tz:2.6},
  'b-1169244756':{label:'Street side',back:'Stage',x:411.4,z:-239.8,tx:429,tz:-251},
  'b-359958509':{label:'Sea side',back:'Lobby',x:-386.56,z:216.09,tx:-388.03,tz:205.01}
};
// Keep legacy tour identifiers while matching the current SmartMap facility records.
const pinLabels={
  'b-1059336711':{name:'ISRDS parking shelter',unmatched:true},
  'b-1052839759':{mapName:'VSU Library'},
  'b-191786985':{mapCode:'DCST'},
  'b-191786989':{mapCode:'DOH'},
  'b-191786983':{mapCode:'DASS'},
  'b-191786984':{mapCode:'DAS'},
  'b-191786993':{mapCode:'DPM'},
  'b-1055662251':{name:'Pest Management · Secondary outline',unmatched:true}
};
export const directory=VSU_BUILDINGS.map(b=>pinLabels[b.id]?{...b,...pinLabels[b.id]}:b.id===blueHallId?
  {...b,name:'Blue Hall · DPBG-LH',category:'academic',unmatched:true}:
  // SmartMap's PAVILION seed describes a food court, while the outline
  // names CCE. Ponce and International House lack their own seed pins.
  ['b-191786975','b-360082419','b-246194716'].includes(b.id)?{...b,unmatched:true}:
  b.id==='b-360442702'?{...b,name:'VSU Hostel · East wing',unmatched:true}:
  b.id==='b-360442704'?{...b,name:'VSU Hostel · Seafront',unmatched:true}:
  b.id==='b-1061278403'?{...b,name:'Annals · FARMI recess (location uncertain)',unmatched:true}:b).filter(b=>b.name)
  .map(b=>b.id==='b-1058619381'?{...b,name:'Advanced Research and Innovation Center'}:b).sort((a,b)=>
  Number(featured.has(b.id))-Number(featured.has(a.id))||
  Number(views.has(b.id))-Number(views.has(a.id))||a.name.localeCompare(b.name));
export const gate={id:'upper-main',name:'Upper Centennial Gate',height:7.2,cx:45.57,cz:-21.98};
const lowerGate={id:'lower-campus',name:'Lower Main Gate',cx:-40.5,cz:30.8,height:7.2};
const fountain={id:'frog-fountain',name:'Frog Fountain',cx:-71.5,cz:178.7,height:2.8};
views.set(lowerGate.id,[-24,20.85,lowerGate.cx,lowerGate.cz]);
views.set(fountain.id,[-77.4,181.4,fountain.cx,fountain.cz]);
// The named ridge is the sightline, never a teleport outside the campus.
export const overlooks=[
  ['oval','Athletic Oval',604,134],
  ['gate','Upper Gate',50,20],
  ['beach','Beach Garden',-551,-53],
].map(([key,label,cx,cz])=>{
  const id='ridge-'+key;
  // Common visible crest in three independent GLO-30 profiles, not a summit claim.
  views.set(id,[cx,cz,4730,-1973]);
  return {id,name:'Mt. Pangasugan · '+label,cx,cz,overlook:true,unmatched:true};
});
// Native GLO-30 profile comparison. Heading clockwise from true north.
export const closeCrests={
  'ridge-oval':{yaw:64.5,pitch:10},'ridge-gate':{yaw:68.2,pitch:9},'ridge-beach':{yaw:71.125,pitch:8}
};
const seaward={id:'seaward',name:'Camotes Sea · Beach Garden',cx:-551,cz:-53,overlook:true,unmatched:true};
views.set(seaward.id,[seaward.cx,seaward.cz,-6000,seaward.cz]);
const fieldStops=[
  ['animal-gate','Animal Science gate',692.2,240.8,680.2,235.6],
  ['basketball','Upper sports courts · Basketball',468.21,196.17,451.80,179.68,'BASKETBALL COURT'],
  ['volleyball','Upper sports courts · Volleyball',495.13,231.82,517.75,220.42,'VOLLEYBALL COURT'],
  ['sepak','Upper sports courts · Sepak Takraw',511.34,262.26,526.54,264.86,'SEPAK TAKRAW'],
  ['waiting-upper','Upper campus waiting shed',40.5,22.5,28,28],
  ['waiting-lower','Lower campus waiting shed',-32.4,-15.4,-20,-23],
  ['cross-upper','Upper highway crossing',40,24,10,43],
  ['cross-lower','Lower highway crossing',-34,-14,0,-34],
  ['arcade-north','North end of Market walk',316,186.5,330,139],
  ['arcade-south','South end of Market walk',328.7,143.9,315.8,188],
  ['gazebo','University Avenue gazebo',238.5,-86.9,227.6,-100.2,'GAZEBO'],
  ['passage','Market covered walk',322.35,165.2,313.1,196.7],
  ['paddy','Rice research plot',-86,-347,-72,-351],
  ['gym-steps','Oval-side Gym stairs',548,133,575,143],
  ['admin-wing','Administration downhill wing',482,-311,463,-322],
  ['upper-island','Gate island garden',45.57,-21.98,31,-12.8],
  ['screens','Research screenhouses',-45,-155,-10,-168],
  ['ussc','USSC office entrance',482.09,-195.52,479.72,-205.29],
  ['fields','Upper research fields',191,118,270,101],
].map(([id,name,cx,cz,x,z,mapCode])=>{
  views.set(id,[x,z,cx,cz]);
  return {id,name,cx,cz,height:3.2,mapCode,unmatched:!mapCode,site:true};
});
views.set('b-360082455',[-474.8,98,-466.4,90.4]);
views.set('b-1032782557',[234,252,228.7,248.6]);
views.set('b-1032782556',[249,226,232.3,224.2]);
export const tour=[gate,...directory.slice(0,featured.size),lowerGate,fountain,...overlooks,seaward,...fieldStops,...directory.slice(featured.size)];
export const references={
  'b-360442704':'https://www.vsu.edu.ph/images/Hostel.jpg',
  'b-359958509':'https://www.vsu.edu.ph/images/Apartelle.jpg',
  ...Object.fromEntries(overlooks.map(b=>[b.id,'https://www.vsu.edu.ph/images/Mt_Pangasugan.jpg'])),
  'upper-main':'https://www.vsu.edu.ph/images/VSU_main_gate_2025.JPG',
  'b-360082455':'https://vsu.edu.ph/images/Seafront.jpg',
  'b-1052839759':'https://www.vsu.edu.ph/images/VSU_Lib4.jpg',
  'b-191787027':'https://www.vsu.edu.ph/images/IAO_Web_5.png',
  'b-191787031':'https://www.vsu.edu.ph/articles/news/1931-in-photos-expanded-vsu-gym-65-done',
  'b-1058619381':'https://www.vsu.edu.ph/images/Innov1.jpg',
  'b-1056876765':'https://www.vsu.edu.ph/images/Convention.jpg',
  'b-191787006':'https://vsu.edu.ph/images/mens_hall.jpeg',
  'b-191786982':'https://cvm.vsu.edu.ph/wp-content/uploads/2020/09/CVM-Facade-947x610.jpg'
};
export function streetView(b){
  if(b===gate)return {...spawn,tx:gate.cx,tz:gate.cz};
  const [x,z,tx,tz]=views.get(b.id)||[];
  if(x!==undefined)return {...nearestOpen(x,z),tx,tz};
  const {cx,cz,pts}=b;
  // Pick the longest frontage with a clear line from the arrival to the wall.
  const edges=pts.map(([x,z],i)=>{
    const [u,v]=pts[(i+1)%pts.length];
    return {tx:(u+x)/2,tz:(v+z)/2,len:Math.hypot(u-x,v-z),nx:z-v,nz:u-x};
  }).sort((a,b)=>b.len-a.len);
  for(const d of [22,12,6,2])for(const {tx,tz,len,nx,nz} of edges)for(const sign of [1,-1]){
    const at=t=>({x:tx+t*sign*nx/len,z:tz+t*sign*nz/len});
    let clear=true;
    for(let k=1;k<=d+5;k++){const p=at(k);if(!canStand(p.x,p.z)){clear=false;break}}
    if(clear)return {...at(d),tx,tz};
  }
  return {...nearestOpen(cx,cz),tx:cx,tz:cz};
}
