import * as T from 'three';
import {circuitArches} from './arches.js';
import {buildForecourts} from './forecourts.js';
import {buildUpperCourts} from './upper-courts.js';
import {buildLowerEquipment} from './lower-equipment.js';
import {buildStreetlights} from './streetlights.js';
import {buildAnimalGate} from './animal-gate.js';
import {buildStudents} from './students.js';
import {buildCanopies} from './canopies.js';
import {buildWorld,ground} from './world.js';
import {buildTerraces} from './terraces.js';
import {buildPlaces} from './places.js';
import {buildScenery} from './scenery.js';
import {closeCrests,blueHallId} from './campus.js';
import {canStand} from './motion.js';
import {createAvatar} from './avatar.js';
import {walkingLevel} from './walk-sites.js';
export const floorAt=(x,z)=>walkingLevel(ground,x,z);
const eyeTargets={
  'b-1059336711':2,
  'b-191786984':3.2,
  'b-191786993':3.1,
  'b-191787002':3.7,'b-191786989':2.1,
  'b-191787000':.55,'b-191787017':2.25,
  'b-191786969':14.6,'b-360442703':2.9,
  'b-191787022':1.98,'b-191787037':2.28,'b-360442704':6.65,
  'b-191787026':3.45,'b-191787024':9.6,'b-191786986':6.9,'b-191787029':5.2,'ussc':3.5,
  'b-1169244756':2.28, 'b-359958509':2.3, 'b-191786971':3.2,
  'b-1056645279':4.4, 'b-360440989':1.98, 'b-1061278403':1.36,
  'b-360441637':4.8,'b-191787013':5.15
};
import {bells,stops,distance} from './activities.js';

export function createSky(){
  const sky=new T.Mesh(new T.SphereGeometry(2800,32,24),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
    uniforms:{uTime:{value:0}},
    fragmentShader:`precision highp float;
    varying vec3 v;
    uniform float uTime;
     float skyHash(vec2 p){
      vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
      q+=dot(q,q.yzx+19.19);
      return fract((q.x+q.y)*q.z);
    }
float skyNoise(vec2 p){
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.0-2.0*f);
      return mix(mix(skyHash(i),skyHash(i+vec2(1.,0.)),f.x),              mix(skyHash(i+vec2(0.,1.)),skyHash(i+vec2(1.)),f.x),f.y);
    }
void main(){
      vec3 d=v*inversesqrt(max(dot(v,v),1e-8));
      vec3 sun=normalize(vec3(-48.,69.,14.));
      float h=clamp(d.y,0.,1.);
      float mu=max(dot(d,sun),0.);
      vec3 air=mix(vec3(.64,.79,.87),vec3(.028,.27,.76),pow(h,.62));
      float glow=.35*pow(mu,9.);
      air=mix(air,vec3(.98,.76,.48),glow);
      air=mix(air,vec3(1.,.91,.71),.82*smoothstep(.99935,.9998,mu));
       /* Advect the whole field, not the individual noise octaves. */   float t=6.2831853*fract(uTime/4096.);
      vec2 p=2.9*d.xz/sqrt(d.y*d.y+.036)+vec2(1.9,1.1)*vec2(cos(t),sin(t));
      vec2 w=vec2(skyNoise(.52*p+7.3),skyNoise(.52*p-3.8))-.5;
      p+=.62*w;
      mat2 r=mat2(.8,.6,-.6,.8);
      float a=skyNoise(p);
      float b=skyNoise(2.11*r*p+vec2(11.4,5.1));
      float c=skyNoise(4.19*r*p-vec2(7.1,13.));
      float n=.64*a+.26*b+.10*c;
      float band=smoothstep(.145,.285,h);
      float mask=smoothstep(.48,.63,n)*band;
      float rim=smoothstep(.49,.60,n)*(1.-smoothstep(.62,.77,n));
      vec3 shade=mix(vec3(.59,.66,.76),vec3(.91,.94,.95),smoothstep(.52,.78,n));
      shade=mix(shade,vec3(1.,.93,.79),rim*(.19+.42*pow(mu,3.)));
      gl_FragColor=vec4(mix(air,shade,mask),1.);

    #include <colorspace_fragment>
    }`
  }));
  sky.renderOrder=1000;
  return sky;
}

export function buildCampusWorld(scene,{includeStudents=true}={}){
  const world=buildWorld(scene),scenery=buildScenery(scene,ground),places=buildPlaces(scene,ground);
  buildTerraces(scene,ground);
  buildForecourts(scene,ground);
  buildUpperCourts(scene,ground);
  buildLowerEquipment(scene,ground);
  buildAnimalGate(scene,ground);
  buildStreetlights(scene,ground);
  const students=includeStudents?buildStudents(scene,ground):null;
  const trees=buildCanopies(scene,ground);
  const cells=scenery.group.children.filter(m=>m.isInstancedMesh&&m.boundingSphere);
  return {world,scenery,places,students,trees,cells};
}

export function createActorFactory(scene){
  const disk=new T.CircleGeometry(1,24);
  disk.rotateX(-Math.PI/2);
  const shade=new T.MeshBasicMaterial({transparent:true,opacity:.28,color:0x183d3a,depthWrite:false});
  function actor(look){
    const a=createAvatar(look),shadow=new T.Mesh(disk,shade);
    // The sun map is cached by terrain tile. Moving characters use a live contact shadow.
    a.root.traverse(m=>{m.castShadow=false});
    scene.add(a.root,shadow);
    return {root:a.root,shadow,visible(value){a.root.visible=shadow.visible=value},draw(p,dt,time,wave){
      const y=floorAt(p.x,p.z)+.06;
      a.root.position.set(p.x,y+p.air,p.z);
      const diff=p.yaw-a.root.rotation.y;
      a.root.rotation.y+=Math.atan2(Math.sin(diff),Math.cos(diff))*(1-Math.exp(-dt*18));
      a.animate({time,dt,speed:p.speed,air:p.air>.05,wave});
      shadow.position.set(p.x,y+.015,p.z);shadow.scale.setScalar(.65-.12*p.air);
      shadow.rotation.z=Math.atan2(floorAt(p.x+.5,p.z)-floorAt(p.x-.5,p.z),1);
      shadow.rotation.x=-Math.atan2(floorAt(p.x,p.z+.5)-floorAt(p.x,p.z-.5),1);
    },snap(yaw){a.root.rotation.y=yaw},remove(){scene.remove(a.root,shadow);a.dispose()}};
  }
  function disposeShared(){disk.dispose();shade.dispose()}
  return {actor,disposeShared};
}

export function disposeWorld(scene,{students,trees,scenery,sun}={}){
  students?.dispose();trees?.dispose();scenery?.dispose();
  const geometries=new Set(),materials=new Set(),textures=new Set();
  const disposeMaterial=mat=>{
    if(!mat||materials.has(mat))return;
    materials.add(mat);
    for(const val of Object.values(mat)){
      if(val&&val.isTexture&&!textures.has(val)){textures.add(val);val.dispose()}
    }
    mat.dispose();
  };
  scene.traverse(m=>{
    if(m.geometry&&!geometries.has(m.geometry)){geometries.add(m.geometry);m.geometry.dispose()}
    if(Array.isArray(m.material))m.material.forEach(disposeMaterial);
    else disposeMaterial(m.material);
    if(m.isInstancedMesh)m.dispose();
  });
  sun?.shadow?.dispose();
}

export function makeView(canvas,signal){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  const release=()=>{renderer.dispose();renderer.forceContextLoss()};
  signal.addEventListener('abort',release,{once:true});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,.1,76000);
  const sun=new T.DirectionalLight(0xffefd6,2.45);
  const hemi=new T.HemisphereLight(0xf2faff,0xffead2,1.78);
  scene.add(hemi,sun,sun.target);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const sc=sun.shadow.camera;
  Object.assign(sc,{left:-46,right:46,top:46,bottom:-46,near:1,far:200});
  sc.updateProjectionMatrix();
  sun.shadow.mapSize.set(1536,1536);
  sun.shadow.normalBias=.045;sun.shadow.bias=-.00028;sun.castShadow=true;
  scene.fog=new T.FogExp2(0x8ebcae,.00164);
  const sky=createSky();
  scene.add(sky);
  const o=new T.Object3D();
  const {world,scenery,places,students,trees,cells}=buildCampusWorld(scene,{includeStudents:true});
  function updateCells(x,z){
    for(const cell of cells){
      const {center,radius}=cell.boundingSphere;
      const reach=/^scenery:(bloom|fern)\|/.test(cell.name)?105:365;
      cell.visible=Math.hypot(center.x-x,center.z-z)<radius+reach;
    }
  }
  function resize(){
    const width=canvas.clientWidth||innerWidth,height=canvas.clientHeight||innerHeight;
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.55));
    renderer.setSize(width,height,false);
  }
  resize();window.addEventListener('resize',resize,{signal});
  const {actor,disposeShared}=createActorFactory(scene);
  const star=new T.Shape();
  for(let i=0;i<10;i++){
    const r=i%2?.215:.41,t=i*Math.PI/5;
    star[i?'lineTo':'moveTo'](Math.sin(t)*r,Math.cos(t)*r);
  }
  star.closePath();
  const gold=new T.MeshStandardMaterial({color:0xffbc17,roughness:.45,emissive:0x985400,emissiveIntensity:.4});
  const rim=new T.MeshBasicMaterial({color:0xffec73}),white=new T.MeshBasicMaterial({color:0xfff8d4});
  const badge=new T.Group(),coin=new T.Mesh(new T.CylinderGeometry(.55,.55,.14,32),gold);
  coin.rotation.x=Math.PI/2;badge.add(coin);
  badge.add(new T.Mesh(new T.TorusGeometry(.48,.055,8,32),rim));
  const stamp=new T.Mesh(new T.ExtrudeGeometry(star,{depth:.16,bevelThickness:.025,bevelSize:.025,bevelSegments:2}),white);
  stamp.position.z=-.08;badge.add(stamp);
  const arches=circuitArches(scene,ground,badge);
  const markers=[...stops,...bells.slice(0,3)].map((p,i)=>{
    const group=badge.clone();scene.add(group);
    const ring=new T.Mesh(new T.TorusGeometry(i<6?2.15:1.22,.072,6,48),rim);
    ring.rotation.x=-Math.PI/2;ring.position.set(p.x,ground(p.x,p.z)+.15,p.z);
    scene.add(ring);return {p,group,ring};
  });
  const confetti=new T.InstancedMesh(new T.BoxGeometry(.11,.2,.035),new T.MeshBasicMaterial(),56);
  confetti.frustumCulled=false;scene.add(confetti);
  for(let i=0;i<56;i++)confetti.setColorAt(i,new T.Color([0xff785f,0xffda38,0x1ecca6,0xffffed][i%4]));
  let burstTime=-10,origin;
  function burst(p,time){burstTime=time;origin=new T.Vector3(p.x,ground(p.x,p.z)+1,p.z)}
  function render(p,dt,time,yaw,pitch,zoom,stamps,run,lens,waving){
    const y=floorAt(p.x,p.z);
    if(Math.hypot(sun.target.position.x-p.x,sun.target.position.z-p.z)>16||!sun.shadow.map){
      updateCells(p.x,p.z);sun.target.position.set(p.x,y,p.z);sun.position.set(p.x-48,y+69,p.z+14);
      renderer.shadowMap.needsUpdate=true;
    }
    const fx=Math.sin(yaw),fz=Math.cos(yaw);
    const arrival=!lens&&!run?Math.max(0,1-distance(p,{x:24,z:-10})/8):0;
    const portrait=arrival*Math.max(0,Math.min(1,(.8-camera.aspect)/.30));
    let back=zoom*(1-.32*portrait);
    for(let d=.55;d<back;d+=.4){
      if(!canStand(p.x-fx*d,p.z-fz*d)){back=Math.max(.8,d-.35);break}
    }
    const x=p.x-fx*back,z=p.z-fz*back;
    const lift=p.air*.38;
    camera.position.set(x,Math.max(ground(x,z)+.65,y+1.7+lift+back*Math.tan(pitch)),z);
    camera.lookAt(p.x+fx*2.8,y+2.15+lift,p.z+fz*2.8);
    if(arrival){
      const lead=arrival*(1-portrait);
      camera.lookAt(p.x+fx*2.8+fz*lead*.42,y+2.15+lift+lead*.66,p.z+fz*2.8-fx*lead*.42);
    }
    const libraryDoors=lens?.id==='b-1052839759' && p.x===323.9 && p.z===97.1;
    const fov=lens?.id==='b-360082455'?82:lens?.id==='b-1052839759'?Math.min(102,2*Math.atan((libraryDoors ? .504 : .63)/camera.aspect)*180/Math.PI):lens?.id===blueHallId?(camera.aspect<.8?95:68):lens?Math.min(103,Math.max(39,2*Math.atan(.725/camera.aspect)*180/Math.PI)):(camera.aspect<.8?66:52);
    const crest=lens?.telephoto&&closeCrests[lens.id];
    const ridgeFov=crest?2*Math.atan(Math.tan(12*Math.PI/180)/1.6)*180/Math.PI:lens?.telephoto?19:32.1;
    const fit=lens?.id==='ridge-beach'&&!crest;
    const closeBuilding=lens?.id==='b-360442703'||lens?.id==='b-191787013'||lens?.id==='b-360441637';
    const entrance=lens?.id==='b-1056645279'||(lens?.id==='b-359958509'&&lens.reverse);
    const actualFov=entrance?Math.min(110,2*Math.atan(.95/camera.aspect)*180/Math.PI):closeBuilding?Math.min(108,2*Math.atan(1.25/camera.aspect)*180/Math.PI):
      fit?2*Math.atan(Math.tan(27*Math.PI/180)/camera.aspect)*180/Math.PI:lens?.overlook?2*Math.atan(Math.tan(ridgeFov*Math.PI/360)*1.6/camera.aspect)*180/Math.PI:fov+portrait*(Math.min(111,2*Math.atan(.59/camera.aspect)*180/Math.PI)-fov);
    if(camera.fov!==actualFov){camera.fov=actualFov;camera.updateProjectionMatrix()}
    if(lens?.overlook){
      camera.position.set(p.x,y+1.67,p.z);
      const tilt=crest?crest.pitch*Math.PI/180+.012:lens.id==='seaward'?.012:lens.id==='ridge-beach'?.23035:.175;
      camera.lookAt(p.x+fx*100,y+1.67+Math.tan(tilt-pitch)*100,p.z+fz*100);
      if(fit)camera.rotateZ(1.14*Math.PI/180);
    }else if(eyeTargets[lens?.id]){
      const recess=lens.id==='b-1061278403';
      camera.position.set(p.x,y+(recess?2.18:1.65),p.z);
      const seaward=lens.id==='b-359958509'&&lens.reverse;
      const street=lens.id==='b-1169244756'&&lens.reverse;
      const d=seaward?11.17:street?20:recess?7:lens.id==='b-1056645279'?14:Math.hypot(lens.cx-p.x,lens.cz-p.z);
      const target=seaward?floorAt(-369.25,193.5)+1.04:street?floorAt(438.4,-257)+2.4:y+eyeTargets[lens.id];
      camera.lookAt(p.x+fx*d,target-pitch*d,p.z+fz*d);
    }else if(lens?.site||lens?.id==='b-360082455'||lens?.code==='CVM'||lens?.name?.includes('Market Food Stalls')){
      const recess=lens.id==='b-1061278403';
      camera.position.set(p.x,y+(recess?2.18:1.65),p.z);
      const lookHeight=lens.code==='CVM'?4.7:lens.id==='admin-wing'?6.3:
        lens.id==='b-360082455'?4.35:lens.id==='upper-island'?3.35:1.95;
      camera.lookAt(p.x+fx*20,y+lookHeight-pitch*20,p.z+fz*20);
    }else if(lens){
      const lift=lens.id===blueHallId||lens.id==='b-1058619377'?0:lens.id==='upper-main'?.9:lens.height*.26+(lens.code==='GYM'?2:0);
      camera.position.y+=lift;
      if(lens.id==='b-1052839759'&&!libraryDoors)camera.position.y=ground(x,z)+1.67;
      if(libraryDoors){
        camera.position.y=ground(x,z)+1.67;
        camera.lookAt(p.x+fx*18,y+3.65-pitch*18,p.z+fz*18);
      }else if(lens.id==='b-1052839759')camera.lookAt(p.x+fx*48,y+10.5-pitch*48,p.z+fz*48);
      else if(lens.id===blueHallId||lens.id==='b-1058619377')camera.lookAt(p.x+fx*2.4,y+1.48-pitch*4,p.z+fz*2.4);
      else camera.lookAt(p.x+fx*28,y+lift+2.35+Math.tan((lens.id==='upper-main'?.104:.04)-pitch)*30,p.z+fz*28);
    }
    sky.position.copy(camera.position);sky.material.uniforms.uTime.value=time;
    students.update(dt,time,p.x,p.z,!!(lens||run),waving);
    trees.update(dt,time,p.x,p.z);
    world.update(dt,time,p.x,p.z);scenery.update(dt,time,p.x,p.z,!!lens);places.update(dt,time,p.x,p.z,!!(lens||run));
    arches(run,time);
    markers.forEach(({p:pt,group,ring},i)=>{
      const visible=!lens&&!run?.kind&&distance(p,pt)<130&&(run?(i===0||i>=6+run.next):i<6&&!stamps.includes(i));
      group.visible=ring.visible=visible;
      if(!visible)return;
      group.position.set(pt.x,ground(pt.x,pt.z)+1.45+.14*Math.sin(time*2.5+i),pt.z);
      group.rotation.y=yaw+.62*Math.sin(time*2+i);group.rotation.z=.1*Math.cos(time*2+i);
      group.scale.setScalar(i<6?1.45:1);
    });
    const t=time-burstTime;confetti.visible=t<1.25;
    if(confetti.visible){
      for(let i=0;i<56;i++){
        const angle=i*2.4,v=1+i%6*.44;
        o.position.set(Math.cos(angle)*v*t,(4+i%5)*t-6*t*t,Math.sin(angle)*v*t).add(origin);
        o.rotation.set(i+t*6,angle,t*7);o.scale.setScalar(1-t*.8);o.updateMatrix();confetti.setMatrixAt(i,o.matrix);
      }
      confetti.instanceMatrix.needsUpdate=true;
    }
    renderer.render(scene,camera);
  }
  function project(p){
    const v=new T.Vector3(p.x,floorAt(p.x,p.z)+2.6+p.air,p.z).project(camera);
    return Math.abs(v.x)<1&&Math.abs(v.y)<1&&v.z<1&&v.z>0?[(v.x+1)*innerWidth/2,(1-v.y)*innerHeight/2]:null;
  }
  function dispose(){
    disposeWorld(scene,{students,trees,scenery,sun});
    disposeShared();
    release();
  }
  signal.removeEventListener('abort',release);
  // Reuse the active context. Never move the player or send a clue position to peers.
  function postcard(out,b,spot,time){
    const {x,z,tx,tz}=spot;
    out.width=960;out.height=600;
    try{
      renderer.setPixelRatio(1);renderer.setSize(out.width,out.height,false);
      camera.aspect=out.width/out.height;camera.updateProjectionMatrix();
      render({x,z,air:0},0,time,Math.atan2(tx-x,tz-z),.012,7.8,[],null,b,false);
      out.getContext('2d').drawImage(canvas,0,0);
    }finally{resize()}
  }
  return {render,actor,project,burst,dispose,postcard,resize};
}
