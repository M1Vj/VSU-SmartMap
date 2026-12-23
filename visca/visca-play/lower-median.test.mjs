import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {campusRoutes} from './paths.js';
import {structures,contains} from './sites.js';
import {STREETLIGHT_POSTS} from './light-plan.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{LOWER_MEDIAN,medianStrips,moundStations,hedgeRuns,shrubStations,signAnchor,routeClearance,buildLowerMedian},{buildCanopies},{buildScenery}]=
  await Promise.all([import('three'),import('./world.js'),import('./lower-median.js'),import('./canopies.js'),import('./scenery.js')]);
hooks.deregister();

const scene=new T.Scene(),median=buildLowerMedian(scene,ground),mesh=scene.children[0];
const p=mesh.geometry.attributes.position,strips=medianStrips();
const vertices=Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)]);

const sitePair=id=>LOWER_MEDIAN.sites.find(s=>s.id===id).carriageways.map(name=>campusRoutes.find(r=>r.id===name));
const color=(i,hex)=>{
  const c=mesh.geometry.attributes.color,want=new T.Color(hex);
  return Math.abs(c.getX(i)-want.r)+Math.abs(c.getY(i)-want.g)+Math.abs(c.getZ(i)-want.b)<1e-5;
};

test('both divided pairs carry their islands, signed University Avenue island first',t=>{
  assert.deepEqual(strips.map(s=>[s.site,s.planting]),[['P1','clipped'],['P1','clipped'],['P6','sage'],['P6','purple']]);
  for(const s of strips){
    const [x,z]=s.at(s.from),[u,v]=s.at(s.to);
    t.diagnostic(`${s.site} ${s.planting}: ${s.from.toFixed(2)}-${s.to.toFixed(2)} m, (${x.toFixed(1)},${z.toFixed(1)}) to (${u.toFixed(1)},${v.toFixed(1)}), width ${(2*s.half(s.from)).toFixed(2)}-${(2*s.half(s.to)).toFixed(2)} m`);
    const c=sitePair(s.site).map(r=>routeClearance(r,...s.at((s.from+s.to)/2)));
    assert.ok(Math.abs(c[0]-c[1])<.1,'planting is centered');
    assert.ok(2*s.half((s.from+s.to)/2)<=3.25,'planting width');
  }
  const [west,east,sage,purple]=strips;
  assert.deepEqual([west.from,west.to,east.from,east.to],[71,142,11,58]);
  for(const [strip,s,x,z] of [[east,east.from,-49,37],[east,east.to,-90,60],[west,west.from,-101,68],[west,west.to,-162,105]]){
    const [a,b]=strip.at(s);
    assert.ok(Math.hypot(a-x,b-z)<2,`aerial endpoint ${x},${z}`);
  }
  assert.ok(purple.at(purple.from)[0]<sage.at(sage.to)[0],'purple bed lies west of the sage bed');
  assert.equal(mesh.userData.location,'inferred');
  assert.equal(mesh.userData.surveyed,false);
  assert.match(mesh.userData.aerial,/CC BY 4\.0/);
  assert.match(mesh.name,/inferred/);
});

test('the paved crossings stay open and islands never overlap',()=>{
  for(const id of ['P1','P6']){
    const [a,b]=strips.filter(s=>s.site===id).sort((m,n)=>m.from-n.from);
    assert.ok(b.from-a.to>8,`${id} crossing gap ${b.from-a.to}`);
    const [ox,oz]=a.at(0);
    for(const [x,,z] of vertices){
      const s=(x-ox)*a.ux+(z-oz)*a.uz,side=Math.abs((z-oz)*a.ux-(x-ox)*a.uz);
      assert.ok(side>2||s<=a.to+.01||s>=b.from-.01,`${id} crossing planted at ${s}`);
    }
  }
  const p1=strips[0].at(strips[0].to),p6=strips[2].at(strips[2].from);
  assert.ok(Math.hypot(p1[0]-p6[0],p1[1]-p6[1])>8,'the two pairs stay apart');
});

test('every vertex clears carriageway verges, crossings, paths, buildings and lamps',()=>{
  const near=campusRoutes.filter(r=>r.pts.some(q=>Math.hypot(q[0]+145,q[1]-95)<260));
  const own=new Set(LOWER_MEDIAN.sites.flatMap(s=>s.carriageways)),cross=near.filter(r=>!own.has(r.id));
  let side=Infinity,end=Infinity;
  for(const [x,,z] of vertices){
    for(const r of near)side=Math.min(side,routeClearance(r,x,z));
    for(const r of cross)end=Math.min(end,routeClearance(r,x,z));
  }
  assert.ok(side>=LOWER_MEDIAN.verge,`verge clearance ${side}`);
  assert.ok(end>=1,`crossing setback ${end}`);
  for(const b of structures)if(b.pts?.length>2)assert.ok(!vertices.some(([x,,z])=>contains(b.pts,x,z)),b.id);
  for(const lamp of STREETLIGHT_POSTS)assert.ok(vertices.every(([x,,z])=>Math.hypot(x-lamp.x,z-lamp.z)>.5));
});

test('existing trees keep their places and stand clear of the planting',t=>{
  const scenery=buildScenery(new T.Scene(),ground),m=new T.Matrix4(),v=new T.Vector3(),w=new T.Vector3();
  let inside=0;
  const hits=[];
  scenery.group.traverse(o=>{
    if(!o.isInstancedMesh||!/^scenery:(trunk|rain|palmTrunk|shrub|fern)/.test(o.name))return;
    const g=o.geometry.attributes.position;
    for(let i=0;i<o.count;i++){
      o.getMatrixAt(i,m);
      const x=m.elements[12],z=m.elements[14];
      const strip=strips.find(s=>{for(let d=s.from;d<=s.to;d+=.5){const [a,b]=s.at(d);if(Math.hypot(a-x,b-z)<2.2)return true;}return false;});
      if(!strip)continue;
      const [ox,oz]=strip.at(0),local=(a,b)=>[(a-ox)*strip.ux+(b-oz)*strip.uz,(b-oz)*strip.ux-(a-ox)*strip.uz];
      // Slice the limbs just above the soil. Rings sit well above and below it.
      let radius=0,hedgeGap=Infinity,moundGap=Infinity;
      for(let k=0;k<g.count;k++){
        v.fromBufferAttribute(g,k).applyMatrix4(m);
        w.fromBufferAttribute(g,k%3===2?k-2:k+1).applyMatrix4(m);
        const y=ground(x,z)+.05;
        if((v.y-y)*(w.y-y)>=0)continue;
        v.lerp(w,(y-v.y)/(w.y-v.y));
        radius=Math.max(radius,Math.hypot(v.x-x,v.z-z));
        const [d,side]=local(v.x,v.z);
        for(const run of hedgeRuns(strip))if(run){
          const [[a,b],[e,f]]=run,q=Math.max(0,Math.min(1,((d-a)*(e-a)+(side-b)*(f-b))/((e-a)**2+(f-b)**2)));
          hedgeGap=Math.min(hedgeGap,Math.hypot(d-a-q*(e-a),side-b-q*(f-b))-LOWER_MEDIAN.hedge);
        }
        for(const b of moundStations(strip))moundGap=Math.min(moundGap,Math.hypot(d-b.s,side)-b.r*Math.SQRT2);
      }
      assert.ok(radius>.05,`${o.name} trunk was not measured`);
      t.diagnostic(`${o.name} (${x.toFixed(1)},${z.toFixed(1)}): root reach ${radius.toFixed(2)} m, hedge gap ${hedgeGap.toFixed(2)} m, mound gap ${moundGap.toFixed(2)} m`);
      if(!(hedgeGap>0&&moundGap>0))hits.push(`${o.name} at ${x.toFixed(1)},${z.toFixed(1)}`);
      inside++;
    }
  });
  assert.deepEqual(hits,[]);
  assert.deepEqual(strips.slice(0,2).map(s=>hedgeRuns(s).filter(run=>!run).length>0),[false,true],'the hedge opens only beside the off-center tree');
  assert.equal(inside,LOWER_MEDIAN.sites[0].trunks.length,'update the kept trunk stations when scenery changes');
  scenery.dispose();
});

test('mounds alternate and shrubs are occasional, all inside their beds',()=>{
  for(const s of strips.slice(0,2)){
    const mounds=moundStations(s);
    mounds.forEach((m,i)=>{
      assert.equal(m.burgundy,i%2===1);
      assert.ok(m.r>.3&&m.r<=s.half(m.s)-2*.17,'mound touches hedge');
      if(i)assert.ok(m.s-mounds[i-1].s>m.r+mounds[i-1].r,'mounds overlap');
    });
    assert.ok(mounds.some((m,i)=>i&&m.s-mounds[i-1].s<1.6),'some mounds are paired');
  }
  const shrubs=shrubStations(strips[2]);
  assert.ok(shrubs.length>=3&&shrubs.length<=7);
  shrubs.forEach((b,i)=>{
    assert.ok(b.r<strips[2].half(b.s)&&b.s-b.r>strips[2].from&&b.s+b.r<strips[2].to);
    if(i)assert.ok(b.s-shrubs[i-1].s>4);
  });
});

test('one sign stands on the University Avenue nose by the crossing',t=>{
  const [s]=strips,[x,z]=signAnchor(s);
  const ink=vertices.filter((_,i)=>color(i,0xb8322f));
  assert.ok(ink.length>500);
  assert.ok(ink.every(([a,,b])=>Math.hypot(a-x,b-z)<.6),'all lettering is on one board');
  const board=vertices.filter((_,i)=>color(i,0xf4f2e9));
  const heights=board.map(([,y])=>y-ground(x,z)), low=Math.min(...heights), high=Math.max(...heights);
  const lateral=board.map(([a,,b])=>(a-x)*s.uz-(b-z)*s.ux);
  const aspect=(Math.max(...lateral)-Math.min(...lateral))/(high-low);
  assert.ok(low>.6&&high<1.3,'the board stands above the hedge and below the pedestrian eye line');
  assert.ok(Math.abs(aspect-146/65)<.1,'the sign follows the proportions in the Lower Campus photo');
  const camera=s.at(s.from-3.2);
  assert.ok(vertices.every(([a,,b])=>Math.hypot(a-camera[0],b-camera[1])>3),'approach view is open');
  for(const m of moundStations(s)){
    const [mx,mz]=s.at(m.s);
    assert.ok(Math.hypot(mx-x,mz-z)>m.r+.1,'mound hits the post');
  }
  t.diagnostic(`anchor ${x.toFixed(2)},${z.toFixed(2)}, ground ${ground(x,z).toFixed(2)}; camera ${camera.map(q=>q.toFixed(2))}`);
});

test('the four bed ends and both cut hedge faces are visible from outside',()=>{
  const hidden=[];
  function check(strip,s,t,direction){
    const [x,z]=strip.at(s,t);
    const ray=new T.Raycaster(
      new T.Vector3(x,ground(x,z)+.16,z),
      new T.Vector3(direction*strip.ux,0,direction*strip.uz),0,.75);
    if(!ray.intersectObject(mesh).length) hidden.push([strip.planting,s,direction]);
  }
  for(const strip of strips){
    if(strip.opening){
      const runs=hedgeRuns(strip);
      const [before,t]=runs[runs.indexOf(null)-1][1];
      const [after,u]=runs[runs.lastIndexOf(null)+1][0];
      check(strip,before+.5,t,-1);
      check(strip,after-.5,u,1);
    }else if(strip.planting!=='clipped'){
      check(strip,strip.from-.5,0,1);
      check(strip,strip.to+.5,0,-1);
    }
  }
  assert.deepEqual(hidden,[]);
});

test('surfaces face outward and the sign reads toward the crossing',()=>{
  const {normal:n,color:c}=mesh.geometry.attributes,red=new T.Color(0xb8322f);
  let up=0,down=0,ink=0;
  for(let i=0;i<p.count;i+=3){
    if(n.getY(i)>.7)up++;
    if(n.getY(i)<-.7)down++;
    if(Math.abs(c.getX(i)-red.r)<1e-5&&Math.abs(c.getY(i)-red.g)<1e-5){
      ink++;
      assert.ok(n.getX(i)*strips[0].ux+n.getZ(i)*strips[0].uz<-.99,'lettering faces the approach');
    }
  }
  assert.ok(up>300&&down<20,`up ${up}, down ${down}`);
  assert.ok(ink>180);
  const board=new T.Color(0xf4f2e9);
  for(let i=0;i<p.count;i+=3)if(Math.abs(c.getX(i)-board.r)<1e-5&&Math.abs(c.getZ(i)-board.b)<1e-5){
    assert.ok(n.getX(i)*strips[0].ux+n.getZ(i)*strips[0].uz<-.99,'board front is lit');
  }
  const ys=vertices.map(([x,y,z])=>y-ground(x,z));
  assert.ok(Math.min(...ys)<0&&Math.min(...ys)>-.2&&Math.max(...ys)<2.2);
});

test('one deterministic draw call stays cheap, culls by distance and disposes cleanly',t=>{
  const {center,radius}=mesh.geometry.boundingSphere;
  t.diagnostic(`${p.count/3} triangles, 1 draw call, bounds ${center.toArray().map(v=>v.toFixed(1))} r ${radius.toFixed(1)}`);
  assert.equal(scene.children.length,1);
  assert.ok(p.count/3<=6000);
  assert.ok(vertices.flat().every(Number.isFinite));
  const again=new T.Scene(),copy=buildLowerMedian(again,ground);
  assert.deepEqual(again.children[0].geometry.attributes.position.array,p.array);
  copy.dispose();
  median.update(0,0,-209,132);assert.equal(mesh.visible,true);
  median.update(0,0,-49,37);assert.equal(mesh.visible,true);
  median.update(0,0,300,-300);assert.equal(mesh.visible,false);
  median.update(0,0,300,-300,Infinity);assert.equal(mesh.visible,true,'wide views extend the reach');
  let disposed=0;
  mesh.geometry.addEventListener('dispose',()=>disposed++);
  mesh.material.addEventListener('dispose',()=>disposed++);
  median.dispose();
  assert.equal(disposed,2);
  assert.equal(scene.children.length,0);
  const empty=new T.Scene();
  const missing=ids=>campusRoutes.filter(r=>!ids.includes(r.id));
  buildLowerMedian(empty,ground,missing(['r-896538828','r-591559725'])).dispose();
  assert.equal(empty.children.length,0,'no invented median without a mapped pair');
  assert.deepEqual(medianStrips(missing(['r-591559725'])).map(s=>s.site),['P6','P6']);
});

test('buildCanopies owns the median lifecycle without adding trees',()=>{
  const s=new T.Scene(),trees=buildCanopies(s,ground);
  assert.equal(s.children.length,5);
  assert.equal(s.children.filter(m=>m.name.endsWith('rain trees')).length,2);
  trees.update(0,0,-209,132);
  assert.ok(s.children.find(m=>/median/.test(m.name)).visible);
  trees.dispose();
  assert.equal(s.children.length,0);
});
