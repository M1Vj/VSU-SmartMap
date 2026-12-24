import * as THREE from 'three';
import {modelKit} from './model-kit.js';
import {entryGarden,relief} from './frontages.js';
import {VSU_GATES} from './sites.js';
import {VSU_ROADS} from '../campus-3d-command/vsu_campus_data.js';
import {housingFront} from './housing.js';
import {housing} from './survey.js';
import { structures, arcade, screens, layout } from './sites.js';
import { shelters } from './survey.js';
import { seaFront,marketStallRow } from './coastal.js';
import { coveredWalk, openShelter, screenhouse } from './site-details.js';

import { rootcrops } from './rootcrops.js';
import { computerScience } from './computer-science.js';
import { horticulture } from './horticulture.js';
import { kinetics } from './kinetics.js';
import { gazebo } from './gazebo.js';
import { agronomy } from './agronomy.js';
import { animalScience } from './animal-science.js';
import { pestManagement } from './pest-management.js';
import { parkingRoof } from './isrds-parking.js';
import { cottages } from './cottages.js';
import { workshops } from './workshops.js';
import { campusFacades } from './campus-facades.js';
import { learning } from './learning.js';
import { flagships } from './flagships.js';
import { heritage } from './heritage.js';
import {fastWalk,fastLevel} from './walk-sites.js';
import { lowerCampus } from './lower-campus.js';
import { studentBuildings } from './student-buildings.js';
import { district } from './district.js';
import { isrds } from './isrds.js';
import { carabaoCenter } from './carabao-center.js';
import { aerialRoofs } from './aerial-roofs.js';
import { landmarkRoofs } from './landmark-roofs.js';
import { surveyedRoofs, surveyedRoof } from './surveyed-roofs.js';
import { technomart } from './technomart.js';
import { researchCentres } from './research-centres.js';
const trim = 0xfff5d9;
const residences=new Map(housing);

function streetEdge(ring){
  let score=Infinity,best=0;
  for(const [i,a] of ring.entries()){
    const b=ring[(i+1)%ring.length],dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
    if(len<3)continue;
    const x=(a.x+b.x)/2,z=(a.y+b.y)/2;
    for(const {pts} of VSU_ROADS)for(let j=1;j<pts.length;j++){
      const [u,v]=pts[j-1],[p,q]=pts[j],sx=p-u,sz=q-v;
      const t=Math.max(0,Math.min(1,((x-u)*sx+(z-v)*sz)/(sx*sx+sz*sz||1)));
      const ex=u+t*sx-x,ez=v+t*sz-z,out=(ex*dz-ez*dx)/len;
      if(out<=0)continue;
      const cost=Math.hypot(ex,ez)+Math.abs(ex*dx+ez*dz)/len-.15*len;
      if(cost<score){score=cost;best=i}
    }
  }
  return best;
}

// Keep each face's vertices separate for crisp normals. Share one indexed mesh
// across nearby buildings so the chase camera can cull whole blocks.
export class Block {
  positions = [];
  colors = [];
  indices = [];
  color = new THREE.Color();

  face(tint, ...points) {
    this.emit(tint, points, true);
  }

  // Roof sheets can be as blue as a window. They keep one flat colour.
  sheet(tint, ...points) {
    this.emit(tint, points, false);
  }

  // One colour per corner, for light baked into an existing panel.
  blend(tints, ...points) {
    const first = this.positions.length / 3;
    for (const [i, p] of points.entries()) {
      this.positions.push(...p);
      this.colors.push(tints[i].r, tints[i].g, tints[i].b);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(first, first + i - 1, first + i);
  }

  emit(tint, points, glazed) {
    const first = this.positions.length / 3;
    this.color.set(tint);
    const {r,g,b}=this.color;
    // Recessed panes catch a little sky at their top edge and shade at the sill.
    const glass=glazed && b>r*1.4 && g>r*1.25;
    const low=glass?Math.min(...points.map(p=>p[1])):0;
    const h=glass?Math.max(...points.map(p=>p[1]))-low:0;
    for (const p of points) {
      this.positions.push(...p);
      const light=h>.35?.61+.8*(p[1]-low)/h:1;
      this.colors.push(r*light,g*light,b*light);
    }
    for (let i = 2; i < points.length; i++) this.indices.push(first, first + i - 1, first + i);
  }

  mesh(material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

// Baked light for unphotographed walls: shade under the eave, in inner corners
// and at the ground, with smoke glass recessed behind its frame. Tones follow
// the VSU lab and cottage photographs. They are not a survey of each building.
function fallbackLight(wall, paint, dx, dz, length, inner) {
  const tone = (tint, k = 1) => new THREE.Color(tint).multiplyScalar(k);
  // Corner shade reaches a few metres, so long walls take less of it.
  const [left, right] = inner.map(turn => turn ? 1 - .2 * Math.min(1, 6 / length) : 1);
  const run = (low, high) => [low.clone().multiplyScalar(left), high.clone().multiplyScalar(left),
    high.clone().multiplyScalar(right), low.clone().multiplyScalar(right)];
  const upright = (low, high) => [low, high, high, low];
  // Panes facing the scene sun, low in the west, reflect slightly more sky.
  const sky = 1 + .16 * (.28 * -dx - .96 * dz);
  const sill = tone(0x222a27, sky), glint = tone(0x73827c, sky), head = tone(0x151a18);
  return {
    plinth: run(tone(0xb5a590, .55), tone(0xb5a590)),
    wall: run(tone(wall), tone(wall, .84)),
    base: run(tone(paint, .72), tone(paint)),
    eave: run(tone(0xcab899), tone(0xcab899, .58)),
    course: run(tone(trim, .7), tone(trim)),
    frame: upright(tone(trim, .92), tone(0x47463f)),
    pane: upright(sill, glint),
    jamb: upright(tone(0x9a9d97), tone(0x5b5f5b)),
    shadow: t => upright(sill.clone().lerp(glint, t), head),
  };
}

function facade(block, a, b, bottom, floor, height, levels, wall, paint, entry, split, inner) {
  const length = a.distanceTo(b);
  const dx = (b.x - a.x) / length, dz = (b.y - a.y) / length;
  // The footprint runs counterclockwise in XZ. Positive depth faces outdoors.
  const point = (s, y, depth) => [a.x + dx * s + dz * depth, y, a.y + dz * s - dx * depth];
  const lit = inner && fallbackLight(wall, paint, dx, dz, length, inner);
  const panel = (left, right, low, high, depth, color, tones) => {
    const corners = [point(left, low, depth), point(left, high, depth), point(right, high, depth), point(right, low, depth)];
    if (tones) block.blend(tones, ...corners);
    else block.face(color, ...corners);
  };
  const top = floor + height;
  panel(0, length, bottom, floor, 0, 0xb5a590, lit?.plinth);
  panel(0, length, floor, top, 0, wall, lit?.wall);
  panel(0, length, floor, floor + 0.38, 0.015, paint, lit?.base);
  panel(0, length, top - 0.32, top, 0.015, 0xcab899, lit?.eave);

  const bays = Math.floor(length / 3.2);
  if (!bays) return;
  const pitch = length / bays, storey = height / levels;
  for (let level = 0; level < levels; level++) {
    const base = floor + level * storey;
    if (level) panel(0, length, base - 0.16, base + 0.1, 0.045, trim, lit?.course);
    for (let i = 0; i < bays; i++) {
      const door = split ? level===split.level && i===split.bay : entry && !level && i===Math.floor(bays/2);
      if(split && !door){
        const [x,,z]=point((i+.5)*pitch,base,0);
        if(base+.88<split.ground(x,z))continue;
      }
      const mid = (i + 0.5) * pitch;
      const half = door ? 0.92 : Math.min(1.3, pitch * 0.33);
      const l = mid - half, r = mid + half;
      const low = door ? base : base + 0.88;
      const high = base + Math.min(storey - 0.58, door ? 2.85 : 2.55);
      panel(l - 0.13, r + 0.13, low - 0.1, high + 0.12, 0.04, trim, lit?.frame);
      panel(l, r, low, high, 0.07, door ? 0x235268 : 0x387287, lit?.pane);
      panel(l, r, high - 0.45, high, 0.09, 0x74bbbf, lit?.shadow(1 - 0.45 / (high - low)));
      panel(mid - 0.045, mid + 0.045, low, high, 0.11, trim, lit?.jamb);
      if (door) {
        const y = high + 0.3;
        block.face(paint, point(l - 0.42, y, 0), point(r + 0.42, y, 0),
          point(r + 0.42, y - 0.22, 1.2), point(l - 0.42, y - 0.22, 1.2));
        panel(l - 0.42, r + 0.42, y - 0.42, y - 0.22, 1.2, paint);
      }
    }
  }
}

// Clip one roof triangle (or one fascia edge) to the part where this
// plane is lowest. A shared plane equation keeps adjacent pitches watertight.
function clip(points, plane, others, edge = false) {
  for (const other of others) {
    if (other === plane || !points.length) continue;
    const next = [];
    let a = points.at(-1), da = plane(a) - other(a);
    for (const b of points) {
      const db = plane(b) - other(b);
      if ((!edge || b !== points[0]) && da * db < 0) next.push(a.clone().lerp(b, da / (da - db)));
      if (db <= 0) next.push(b);
      a = b;
      da = db;
    }
    points = next;
  }
  return points;
}

function roof(block, ring, axis, y, type, paint, wall) {
  // Offset only the eaves. Limit mitres at acute turns and narrow recesses.
  const normals = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
  });
  const outline = ring.map((p, i) => {
    const n = normals[i], prev = normals.at(i - 1);
    const reach = Math.min(0.55, p.distanceTo(ring.at(i - 1)) * 0.28,
      p.distanceTo(ring[(i + 1) % ring.length]) * 0.28);
    return p.clone().addScaledVector(n.clone().add(prev), reach / Math.max(0.5, 1 + n.dot(prev)));
  });
  const across = new THREE.Vector2(-axis.y, axis.x);
  const distances = outline.map(p => p.dot(across));
  const min = Math.min(...distances), max = Math.max(...distances);
  const slope = Math.min(0.42, 8 / (max - min));
  const pitch = type === 'arch' ? 2 * slope : slope;
  const planes = [p => (p.dot(across) - min) * pitch, p => (max - p.dot(across)) * pitch];
  if (type === 'hip') {
    const along = outline.map(p => p.dot(axis));
    const start = Math.min(...along), end = Math.max(...along);
    planes.push(p => (p.dot(axis) - start) * 0.55, p => (end - p.dot(axis)) * 0.55);
  }
  if (type === 'arch') {
    // Faceted barrel vault over the gymnasium.
    const rise = (max - min) * slope / 2;
    planes.push(p => (p.dot(across) - min) * slope * 0.8 + rise * 0.35,
      p => (max - p.dot(across)) * slope * 0.8 + rise * 0.35);
  }
  if (type === 'flat' || type === 'terraced') planes.splice(0, 2, () => 0);
  const ridge = new THREE.Color(paint).lerp(new THREE.Color(trim), 0.32);
  if (planes.length > 1) planes.push(() => (max - min) * slope / 2 - 0.09);
  const at = (p, h) => [p.x, y + h, p.y];
  // Scaled roof adapters expose face() only, so keep it as their fallback.
  const sheet = (block.sheet ?? block.face).bind(block);
  // At a hip corner or gable end a clipped quad can collapse into a
  // triangle. Drop coincident corners before computing flat normals.
  const roofFace = (color, ...points) => {
    const distinct = points.filter(([x, h, z], i) => {
      const prev = points.at(i - 1);
      return Math.hypot(x - prev[0], h - prev[1], z - prev[2]) > 0.0001;
    });
    if (distinct.length >= 3) sheet(color, ...distinct);
  };
  const triangles = THREE.ShapeUtils.triangulateShape(outline, []);
  for (const indices of triangles) {
    const triangle = indices.map(i => outline[i]);
    block.face(trim, ...triangle.map(p => at(p, 0)));
    for (const plane of planes) {
      const face = clip(triangle, plane, planes);
      if (face.length < 3) continue;
      const tint = planes.length > 1 && plane === planes.at(-1) ? ridge : paint;
      roofFace(tint, ...face.reverse().map(p => at(p, plane(p) + 0.24)));
    }
  }
  for (const [i, a] of outline.entries()) {
    const b = outline[(i + 1) % outline.length];
    for (const plane of planes) {
      const [l, r] = clip([a, b], plane, planes, true);
      if (!r) continue;
      const u = plane(l), v = plane(r);
      if (u > 0 || v > 0) roofFace(wall, at(l, 0), at(l, u), at(r, v), at(r, 0));
      roofFace(paint, at(l, u), at(l, u + 0.24), at(r, v + 0.24), at(r, v));
    }
  }
}

function siteKit(block,at,ground){
  return modelKit(block,(x,y,z)=>{
    const [u,v]=at(x,z);
    return [u,ground(u,v)+.045+y,v];
  });
}

function airyStructure(block,b,ground){
  const {at,width,depth,kind,posts}=layout(b);
  const kit=siteKit(block,at,ground);
  // A shallow perimeter curb follows the original polygon down to the soil.
  const atY=([x,z],h)=>[x,ground(x,z)+h,z];
  for(const [i,a] of b.pts.entries()){
    const p=b.pts.at(i-1);
    const corners=[atY(a,-.1),atY(p,-.1),atY(p,.044),atY(a,.044)];
    block.face(0xaaa996,...corners);
    block.face(0xaaa996,...corners.reverse());
    if(kind){
      const slab=[atY([b.cx,b.cz],.044),atY(a,.044),atY(p,.044)];
      block.face(0xc8c5ab,...slab);
      block.face(0xc8c5ab,...slab.reverse());
    }
  }
  if(b.name?.includes('Market Food Stalls'))return marketStallRow(kit,width,depth);
  if(!kind)return screenhouse(kit,width,depth);
  for(const [x,z] of posts){
    kit.box(0xd5d6c5,x,1.48,z,.21,2.98,.21);
    kit.box(0x326454,x,.25,z,.26,.52,.26);
  }
  openShelter(kit,width,depth,kind);
}

const specialists={
  isrds,parkingRoof,carabaoCenter,computerScience,horticulture,kinetics,gazebo,agronomy,pestManagement,
  animalScience,learning,flagships,heritage,rootcrops,cottages,workshops,campusFacades,researchCentres
};
export function buildBuildings(scene, ground, inspect) {
  const blocks = new Map();
  const group = new THREE.Group();
  group.name = 'Visca buildings';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const building of structures) {
    const { cx, cz, pts, roofType } = building;
    const housingType=residences.get(building.id);
    const levels=building.id==='b-360082455'?1:building.levels;
    const height=housingType?levels*2.95:building.id==='b-360082455'?2.70:building.height;
    const key = `${Math.floor(cx / 256)},${Math.floor(cz / 256)}`;
    if (!blocks.has(key)) blocks.set(key, new Block());
    const block = blocks.get(key);
    const first=block.positions.length;
    const record=renderer=>inspect?.(building,renderer,block.positions,first);
    if((shelters[building.id] && shelters[building.id]!=='gazebo')||screens.has(building.id)||building.name?.includes('Market Food Stalls')){
      airyStructure(block,building,ground);
      record(shelters[building.id]??(screens.has(building.id)?'screenhouse':'market stalls'));
      continue;
    }
    const ring = pts.map(([x, z]) => new THREE.Vector2(x, z));
    if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
    const samples = [ground(cx, cz)];
    let longest = 0, front = 0;
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      const length = a.distanceTo(b);
      if (length > longest) {
        longest = length;
        front = i;
      }
      samples.push(ground(a.x, a.y), ground((a.x + b.x) / 2, (a.y + b.y) / 2));
    }
    const bottom = Math.min(...samples) - 1;
    const floor = building.id==='b-360082455'?ground(-466,94)+.72:Math.max(...samples)+.12;
    const axis = ring[(front + 1) % ring.length].clone().sub(ring[front]).normalize();
    // A surveyed color replaces the roof tint only. Facade trim keeps its paint.
    const surveyed=landmarkRoofs[building.id];
    const spec = { block, building, ring, axis, floor, bottom, ground, group, facade,
      roof:surveyed===undefined?roof:(block,ring,axis,y,type,paint,wall)=>roof(block,ring,axis,y,type,surveyed,wall) };
    const location=lowerCampus(spec) || studentBuildings(spec) || district(spec);
    if(location){record(location);continue}
    const specialist=Object.keys(specialists).find(name=>specialists[name](spec));
    if(specialist){record(specialist);continue}
    // FAST remains generic. The three mapped walkway tips are on two
    // grades. Fit the existing two-storey proxy to those grades so a
    // projected entrance does not float a storey above the downhill walk.
    if(building.id==='b-191787029'){
      const low=fastLevel(ground),high=ground(404.58,-1.65)+.04;
      const envelope=2*(high-low);
      const landings=[{}, {level:1,bay:4},{level:1,bay:6},{level:0,bay:1}];
      for(const [i,a] of ring.entries()){
        facade(block,a,ring[(i+1)%ring.length],bottom,low,envelope,2,
          building.wallColor,building.roofColor,false,{...landings[i],ground});
      }
      const pad=modelKit(block,(s,h,t)=>{
        const [x,z]=fastWalk.at(s,t);
        return [x,low+h,z];
      });
      pad.box(0xb8b4a8,0,-.21,.675,2.62,.42,1.35);
      pad.box(0xa7a49b,0,-.238,1.525,2.62,.25,.35);
      pad.box(0xd0ccba,0,-.035,1.337,2.64,.075,.057);
      roof(block,ring,axis,low+envelope,roofType,building.roofColor,building.wallColor);
      record('generic');
      continue;
    }
    const suite=building.id==='b-360082455';
    if(housingType)front=streetEdge(ring);
    // A roof plan alone does not establish a street elevation.
    const paint = suite?0x527e95:building.id==='b-191786969'?0x607a8c:building.roofColor;
    const wall = building.wallColor;
    const plan=!suite&&!housingType&&surveyedRoofs[building.id];
    const drawRoof=y=>{
      if(plan)surveyedRoof({block,building,plan,y,wall});
      else roof(block,ring,axis,y,suite?'flat':roofType,aerialRoofs[building.id]??paint,wall);
    };
    if(technomart(spec,drawRoof)){record('technomart');continue}
    if(suite)for(const i of [1,7]){
      const a=pts[i],b=pts[i+1];
      const w=Math.hypot(a[0]-b[0],a[1]-b[1]);
      const at=(u,v)=>[(a[0]+b[0])/2+.535*u-.845*v,(a[1]+b[1])/2+.845*u+.535*v];
      seaFront(siteKit(block,at,ground),w,i===1?0:-1);
    }
    const fallback=!suite&&!housingType;
    const inner=i=>{
      const p=ring.at(i-1),q=ring[i%ring.length],r=ring[(i+1)%ring.length];
      return (q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x)<0;
    };
    for (const [i, a] of ring.entries()) {
      const b=ring[(i+1)%ring.length];
      if(housingType&&i===front){
        block.face(wall,[a.x,bottom,a.y],[a.x,floor+height,a.y],[b.x,floor+height,b.y],[b.x,bottom,b.y]);
        const kit=modelKit(block,(u,y,d)=>{
          const t=.5-u/a.distanceTo(b);
          return [a.x+t*(b.x-a.x)+d*(b.y-a.y)/a.distanceTo(b),floor+y,
            a.y+t*(b.y-a.y)-d*(b.x-a.x)/a.distanceTo(b)];
        });
        kit.housingSeed=building.id;
        housingFront(kit,a.distanceTo(b),levels,housingType==='apartments');
      }else facade(block, a, b, bottom, floor, height, levels, wall, paint, i === front, undefined,
        fallback ? [inner(i), inner((i + 1) % ring.length)] : undefined);
    }
    drawRoof(floor+height);
    record(suite?'seaFront':housingType?'housing':'generic');
  }
  const arcadeBlock=new Block();
  coveredWalk(siteKit(arcadeBlock,arcade.at,ground),arcade.length,arcade.width);
  const walk=arcadeBlock.mesh(material);
  walk.name='Covered walk • 360102849';
  group.add(walk);
  const g=VSU_GATES['upper-main'];
  const detail=new Block();
  const frame=(x,h,z)=>[g.x+g.rightX*x-g.dirX*z,h,g.z+g.rightZ*x-g.dirZ*z];
  for(const side of [-1,1]){
    const [x,,z]=frame(side*12.2,0,0),y=ground(x,z);
    relief(modelKit(detail,(u,h,d)=>frame(side*12.2+u,y+h+3.88,d+1.475)));
  }
  // Jointed concrete around the Convention Center's circular basin.
  for(let i=-4;i<5;i++)for(let j=-4;j<5;j++){
    const x=-52+i*1.2,z=282+j*1.2;
    if(i>2||j< -2)continue;
    const p=(a,b)=>[a,ground(a,b)+.039,b];
    detail.face((i+j)%2?0xc6bca4:0xcebea6,p(x,z),p(x,z+1.19),p(x+1.19,z+1.19),p(x+1.19,z));
  }
  const pond=ground(-52,280)+.061;
  entryGarden(modelKit(detail,(x,h,z)=>[-52+x*1.16,pond+h*1.8,280+z*1.16]));
  blocks.set('entry details',detail);
  for (const block of blocks.values()) group.add(block.mesh(material));
  scene.add(group);
  return group;
}
