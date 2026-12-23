import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {campusRoutes} from './paths.js';
import {structures,contains} from './sites.js';
import {crownHeight} from './crowns.js';
import {directory,streetView} from './campus.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{buildScenery},{ALUMNI_PLANTING,alumniFrame,plantAlumni}]=await Promise.all([
  import(vendor),import('./world.js'),import('./scenery.js'),import('./alumni-planting.js')
]);
hooks.deregister();

const {at,ux,uz}=alumniFrame(),[ox,oz]=at(0,0);
const local=(x,z)=>[(x-ox)*ux+(z-oz)*uz,-(x-ox)*uz+(z-oz)*ux];
// Record the planting on its own, then look for exactly those matrices in the scene.
const own=[];
plantAlumni({ground,clear:()=>true,addShadow(){},registerStem:e=>e,
  batch:{add:(kind,matrix)=>own.push({kind,array:[...new Float32Array(matrix.elements)]})}});
const scene=new T.Scene(),scenery=buildScenery(scene,ground),found=[],m=new T.Matrix4();
scene.updateMatrixWorld(true);
scenery.group.traverse(o=>{
  if(!o.isInstancedMesh)return;
  for(const plant of own)if(o.name.startsWith(`scenery:${plant.kind}|`))for(let i=0;i<o.count;i++){
    if(plant.array.every((v,k)=>o.instanceMatrix.array[i*16+k]===v))found.push({...plant,mesh:o,index:i});
  }
});
const vertices=({mesh,index})=>{
  mesh.getMatrixAt(index,m);
  const p=mesh.geometry.attributes.position;
  return Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(m));
};

test('one trunk, high leaves, two shrubs and one clump join existing instanced meshes last',t=>{
  assert.deepEqual(own.map(p=>p.kind),['trunk','blob','blob','blob','blob','blob','shrub','shrub','blob']);
  assert.equal(found.length,own.length);
  for(const kind of ['trunk','blob','shrub']){
    const mine=found.filter(p=>p.kind===kind),{mesh}=mine[0];
    assert.ok(mine.every(p=>p.mesh===mesh));
    assert.deepEqual(mine.map(p=>p.index).sort((a,b)=>a-b),mine.map((_,i)=>mesh.count-mine.length+i),'earlier plants keep their order');
    assert.ok(mesh.count>mine.length,'no extra draw call');
    assert.ok(mesh.frustumCulled&&mesh.boundingSphere);
    t.diagnostic(`${mesh.name} instances ${mine.map(p=>p.index)}`);
  }
  const triangles=found.reduce((n,p)=>n+p.mesh.geometry.attributes.position.count/3,0);
  t.diagnostic(`${triangles} triangles`);
  assert.ok(triangles<1100);
});

test('the inventory labels the tree as an inferred named planting',()=>{
  const stems=scenery.inventory.stems.filter(s=>s.site===ALUMNI_PLANTING.site);
  assert.equal(stems.length,1);
  assert.equal(stems[0].provenance,'named_planting');
  assert.equal(stems[0].subProvenance,'balay_alumni_board_tree');
  assert.equal(stems[0].placement,'inferred');
  assert.equal(scenery.inventory.counts.namedPlantings.bySite.balayAlumni,1);
  assert.equal(crownHeight(stems[0].base.x,stems[0].base.z),ALUMNI_PLANTING.tree.height);
});

test('plants clear the road, building, board, doorway and front windows',t=>{
  let road=Infinity;
  for(const plant of found)for(const v of vertices(plant)){
    const [x,d]=local(v.x,v.z),h=v.y-ground(v.x,v.z);
    if(h<4)for(const r of campusRoutes)for(let i=1;i<r.pts.length;i++){
      const [a,b]=r.pts[i-1],[e,f]=r.pts[i],k=Math.max(0,Math.min(1,((v.x-a)*(e-a)+(v.z-b)*(f-b))/((e-a)**2+(f-b)**2||1)));
      road=Math.min(road,Math.hypot(v.x-a-k*(e-a),v.z-b-k*(f-b))-(r.width??5.2)/2);
    }
    for(const b of structures)if(b.pts?.length>2)assert.ok(!contains(b.pts,v.x,v.z),`${b.id} meets ${plant.kind}`);
    assert.ok(x<5.3,'doorway approach stays open');
    if(h<6)assert.ok(x<1.7,`${plant.kind} reaches the board at ${x.toFixed(2)},${h.toFixed(2)}`);
    if(h>6)assert.ok(d>.61,'leaves clear the eave');
  }
  t.diagnostic(`road clearance ${road.toFixed(2)} m`);
  assert.ok(road>.5);
});

test('the trunk is grounded, large and leans away from the board',t=>{
  const trunk=vertices(found.find(p=>p.kind==='trunk')),low=trunk.filter(v=>v.y-ground(v.x,v.z)<.02);
  const reach=low.map(v=>local(v.x,v.z)[0]);
  assert.ok(low.length&&Math.max(...reach)-Math.min(...reach)>.4);
  const high=trunk.reduce((a,b)=>b.y>a.y?b:a);
  assert.ok(local(high.x,high.z)[0]<ALUMNI_PLANTING.tree.x-.2);
  const leaves=found.filter(p=>p.kind==='blob').slice(0,5).flatMap(vertices).map(v=>v.y-ground(v.x,v.z));
  assert.ok(Math.abs(Math.max(...leaves)-ALUMNI_PLANTING.tree.height)<.15&&Math.min(...leaves)>8.5,'leaves stay high');
  t.diagnostic(`crown ${Math.min(...leaves).toFixed(2)}-${Math.max(...leaves).toFixed(2)} m, trunk top ${(high.y-ground(high.x,high.z)).toFixed(2)} m above ground`);
});

test('every branch end is inside one connected crown',t=>{
  const trunk=found.find(p=>p.kind==='trunk'),wood=trunk.mesh.geometry.attributes.position;
  const crowns=found.filter(p=>p.kind==='blob').slice(0,ALUMNI_PLANTING.leaves.length).map(plant=>{
    plant.mesh.getMatrixAt(plant.index,m);
    const leaf=new T.Mesh(plant.mesh.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
    leaf.applyMatrix4(m);
    leaf.updateMatrixWorld(true);
    return {leaf,points:vertices(plant)};
  });
  // A point is inside a closed clump when most directions leave through a back face.
  const ways=[[1,.2,.1],[-1,.15,.2],[.1,.25,1],[.2,.1,-1],[.1,1,.2]].map(q=>new T.Vector3(...q).normalize());
  const inside=(point,{leaf})=>ways.filter(way=>{
    const hit=new T.Raycaster(point,way).intersectObject(leaf)[0];
    return hit&&hit.face.normal.clone().transformDirection(leaf.matrixWorld).dot(way)>0;
  }).length>=3;
  const ends=vertices(trunk).filter((_,i)=>wood.getY(i)>=.9);
  assert.ok(ends.length>20);
  const bare=ends.filter(v=>!crowns.some(c=>inside(v,c)));
  const linked=new Set([0]);
  for(const i of linked)crowns.forEach((c,j)=>{
    if(!linked.has(j)&&(c.points.some(v=>inside(v,crowns[i]))||crowns[i].points.some(v=>inside(v,c))))linked.add(j);
  });
  t.diagnostic(`${bare.length} of ${ends.length} branch-end vertices bare, ${linked.size} of ${crowns.length} clusters joined`);
  assert.deepEqual([bare.length,linked.size],[0,crowns.length]);
});

test('tour and walking views reach the board and doors past the plants',()=>{
  const tour=streetView(directory.find(b=>b.id===ALUMNI_PLANTING.id));
  const eyes=[[tour.x,tour.z],at(6.95,6.5),at(3.4,6.5),at(9.5,5.5)];
  const meshes=[...new Set(found.map(p=>p.mesh))],mine=new Set(found.map(p=>p.mesh.name+p.index));
  for(const [x,z] of eyes)for(const [u,y,d] of [[1.9,1.3,2.96],[3.4,1.87,2.96],[4.9,1.3,2.96],[6.17,1.6,-1.2],[7.73,1.6,-1.2]]){
    const eye=new T.Vector3(x,ground(x,z)+1.65,z),[X,Z]=at(u,d);
    const line=new T.Vector3(X,ground(...at(u,Math.max(d,.2)))+y,Z).sub(eye),length=line.length();
    const hits=new T.Raycaster(eye,line.normalize(),.1,length-.05).intersectObjects(meshes);
    assert.ok(!hits.some(h=>mine.has(h.object.name+h.instanceId)),`view to ${u} is blocked`);
  }
});
