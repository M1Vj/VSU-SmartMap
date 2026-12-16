import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {campusRoutes} from './paths.js';
import {canStand} from './motion.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [T,{buildStudents},{ground}]=await Promise.all([import(vendor),import('./students.js'),import('./world.js')]);
hooks.deregister();

function campus(t) {
  const scene=new T.Scene(), students=buildStudents(scene,ground);
  t.after(()=>students.dispose());
  return {scene,update:students.update,visible:()=>scene.children.filter(o=>o.visible)};
}
const distance=(p,x,z)=>Math.hypot(p.x-x,p.z-z);
const districts=[
  ['Upper Gate',24,-10], ['Lower Gate',-40.5,30.8], ['Library',274,77],
  ['Gym',596,112], ['Dorms',421,-45], ['Research',134,-384],
  ['Beach Garden',-509,22], ['Frog Fountain',-78,178.7], ['Administration',471,-285.5],
  ['Blue Hall',153.1,-297.5], ['Lower dorms',-258,189.8]
];

// Compare observed positions with the original pavement independently of
// how the patrols were selected, including both ends of every segment.
function pavement(x,z) {
  const edges=[];
  for (const {pts,width,kind} of campusRoutes) {
    if (kind==='highway') continue;
    for (let i=1;i<pts.length;i++) {
      const [a,b]=pts[i-1], [u,v]=pts[i], dx=u-a, dz=v-b;
      if (Math.abs(a-x)>65+Math.abs(dx) || Math.abs(b-z)>65+Math.abs(dz)) continue;
      edges.push({a,b,dx,dz,length2:dx*dx+dz*dz,r:(width??2.5)/2});
    }
  }
  return p=>edges.some(({a,b,dx,dz,length2,r})=>{
    const f=Math.max(0,Math.min(1,((p.x-a)*dx+(p.z-b)*dz)/(length2||1)));
    return distance(p,a+dx*f,b+dz*f)<r;
  });
}

test('walking pairs cover campus, stay on pavement and leave the gate view open',t=>{
  const {update,visible}=campus(t);
  let samples=0, sight=Infinity, separation=Infinity, worst=0;
  for (const [name,x,z] of districts) {
    const onRoad=pavement(x,z);
    update(0,0,x,z,true,false);
    const start=new Map();
    let travel=0;
    for (let frame=0;frame<600;frame++) {
      update(.05,frame*.05,x,z,false,false);
      const group=visible().sort((a,b)=>distance(a.position,x,z)-distance(b.position,x,z));
      assert.ok(group.length>=2 && group.length<=5,name);
      worst=Math.max(worst,distance(group[1].position,x,z));
      const sides=new Set();
      for (const [i,actor] of group.entries()) {
        const p=actor.position;
        assert.ok(onRoad(p),name);
        assert.ok(canStand(p.x,p.z),name);
        for (let n=0;n<8;n++) {
          const angle=n*Math.PI/4;
          assert.ok(canStand(p.x+.25*Math.cos(angle),p.z+.25*Math.sin(angle)),name);
        }
        assert.equal(p.y,ground(p.x,p.z)+.06);
        for (let j=0;j<i;j++) separation=Math.min(separation,distance(group[j].position,p.x,p.z));
        if (i<2 && !frame) start.set(actor,p.clone());
        if (start.has(actor)) travel=Math.max(travel,p.distanceTo(start.get(actor)));
        if (name==='Upper Gate' && distance(p,x,z)<25) {
          const lateral=(p.x-x)*Math.cos(2.139)-(p.z-z)*Math.sin(2.139);
          sight=Math.min(sight,Math.abs(lateral));
          if ((p.x-x)*Math.sin(2.139)+(p.z-z)*Math.cos(2.139)>0) sides.add(Math.sign(lateral));
        }
        samples++;
      }
      if (name==='Upper Gate' && !frame) assert.equal(sides.size,2);
    }
    assert.ok(travel>3,name+' pair did not walk');
  }
  assert.ok(worst<48 && sight>=3.6 && separation>1.8);
  t.diagnostic(JSON.stringify({districts:districts.length,samples,worstSecondNearest:worst,sight,separation}));
});

test('new arrivals find students across the mapped road network',t=>{
  const {update,visible}=campus(t);
  let arrivals=0, pairs=0, within40=0;
  for (const {kind,pts} of campusRoutes) {
    if (kind==='highway') continue;
    for (let i=1;i<pts.length;i++) {
      const [a,b]=pts[i-1], [u,v]=pts[i];
      const count=Math.ceil(Math.hypot(u-a,v-b)/15);
      for (let j=0;j<count;j++) {
        const f=(j+.5)/count, x=a+(u-a)*f, z=b+(v-b)*f;
        if (!canStand(x,z)) continue;
        update(0,0,x,z,true,false);
        update(.016,.1,x,z,false,false);
        const walkers=visible();
        arrivals++;
        if (walkers.length>=2) pairs++;
        if (walkers.filter(o=>distance(o.position,x,z)<40).length>=2) within40++;
      }
    }
  }
  assert.ok(arrivals>2000 && within40/arrivals>.85);
  t.diagnostic(JSON.stringify({arrivals,pairs,within40}));
});

test('a wave stops nearby walkers, turns them to the player and raises a paw',t=>{
  const {visible,update}=campus(t);
  for (let i=0;i<20;i++) update(.05,i*.05,24,-10,false,false);
  const actors=visible().filter(a=>distance(a.position,24,-10)<20);
  assert.equal(actors.length,4);
  const raised=a=>{
    const mesh=a.children[0], m=new T.Matrix4();
    for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,m);
      if (m.elements[12]>.565 && m.elements[13]>1 && m.elements[13]<1.35) return true;
    }
    return false;
  };
  assert.ok(actors.every(a=>!raised(a)));
  update(.05,1,24,-10,false,true);
  const positions=actors.map(a=>a.position.clone()), greeted=new Set();
  for (let i=1;i<30;i++) {
    update(.05,1+i*.05,24,-10,false,true);
    for (const a of actors) if (raised(a)) greeted.add(a);
  }
  assert.equal(greeted.size,4);
  for (const [i,a] of actors.entries()) {
    assert.ok(a.position.equals(positions[i]));
    assert.ok(Math.cos(a.children[0].rotation.y-Math.atan2(24-a.position.x,-10-a.position.z))>.99);
  }
  for (let i=0;i<20;i++) update(.05,3+i*.05,24,-10,false,false);
  assert.ok(actors.every((a,i)=>a.position.distanceTo(positions[i])>.02 && !raised(a)));
});

test('students fade in, yield to the player, hide immediately and release GPU resources',t=>{
  const scene=new T.Scene(), {update,dispose}=buildStudents(scene,ground);
  const resources=new Set(), freed=new Set();
  let draws=0, triangles=0;
  scene.traverse(o=>{
    if (!o.isMesh) return;
    draws++;
    triangles+=o.geometry.index.count/3*(o.count??1);
    resources.add(o.geometry);
    resources.add(o.material);
    if (o.isInstancedMesh) resources.add(o);
  });
  for (const r of resources) r.addEventListener('dispose',()=>freed.add(r));
  assert.ok(draws<=10 && triangles<35000);
  t.diagnostic(JSON.stringify({draws,triangles}));
  update(.016,0,24,-10,false,false);
  const first=scene.children.find(o=>o.visible);
  assert.ok(first.children[0].material.opacity>0 && first.children[0].material.opacity<.1);
  for (let i=0;i<20;i++) update(.05,1+i*.05,24,-10,false,false);
  assert.equal(first.children[0].material.opacity,1);
  for (const actor of scene.children) {
    const [mesh]=actor.children;
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    assert.ok(mesh.instanceColor.array.every(Number.isFinite));
    assert.ok(mesh.instanceMatrix.array.some(n=>n!==0));
  }
  const {x,z}=first.position;
  for (let i=0;i<60;i++) {
    update(.05,2+i*.05,x,z,false,false);
    assert.ok(scene.children.every(o=>!o.visible || distance(o.position,x,z)>=1.55));
  }
  update(.016,5,x,z,true,true);
  assert.ok(scene.children.every(o=>!o.visible));
  update(.016,6,-509,22,false,false);
  assert.ok(scene.children.some(o=>o.visible));
  assert.ok(scene.children.every(o=>!o.visible || distance(o.position,-509,22)<60));
  dispose();
  assert.equal(scene.children.length,0);
  assert.equal(freed.size,resources.size);
});

test('a broken route through a hall is rejected even with open endpoints, then recovers',()=>{
  const original=campusRoutes.slice();
  const run=pts=>{
    campusRoutes.splice(0,campusRoutes.length,{id:'fixture',width:4,kind:'service',pts});
    const scene=new T.Scene(), students=buildStudents(scene,ground);
    try {
      students.update(.05,0,-304,240.6,false,false);
      return scene.children.filter(o=>o.visible).length;
    } finally { students.dispose() }
  };
  const good=[[-323,271],[-285,271]];
  try {
    assert.equal(run(good),2);
    assert.ok(canStand(-322,240.6) && canStand(-286,240.6) && !canStand(-304,240.6));
    assert.equal(run([[-322,240.6],[-286,240.6]]),0);
    assert.equal(run([[NaN,240.6],[-286,240.6]]),0);
    assert.equal(run([[-322,240.6],[-322,240.6]]),0);
    assert.equal(run(good),2);
  } finally { campusRoutes.splice(0,campusRoutes.length,...original) }
});
