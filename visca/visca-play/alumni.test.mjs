import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {directory,streetView} from './campus.js';
import {campusRoutes} from './paths.js';
import {canStand} from './motion.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{Block,buildBuildings},{cottages},{buildScenery}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./cottages.js'),import('./scenery.js')
]);
hooks.deregister();

const id='b-360085706',building=directory.find(b=>b.id===id);
const ring=building.pts.map(p=>new T.Vector2(...p));
if(T.ShapeUtils.isClockWise(ring))ring.reverse();
const samples=[ground(building.cx,building.cz)];
ring.forEach((a,i)=>{
  const b=ring[(i+1)%ring.length];
  samples.push(ground(a.x,a.y),ground((a.x+b.x)/2,(a.y+b.y)/2));
});
const floor=Math.max(...samples)+.12,block=new Block(),roofs=[];
assert.equal(cottages({building,ring,block,ground,floor,bottom:Math.min(...samples)-1,
  axis:new T.Vector2(1,0),roof:(...args)=>roofs.push(args)}),true);
const a=ring[10],b=ring[11],width=a.distanceTo(b),ux=(a.x-b.x)/width,uz=(a.y-b.y)/width;
const at=(x,d)=>[b.x+ux*x-uz*d,b.y+uz*x+ux*d];
const local=(x,z)=>[(x-b.x)*ux+(z-b.y)*uz,-(x-b.x)*uz+(z-b.y)*ux];
const mesh=block.mesh(new T.MeshBasicMaterial({vertexColors:true}));
mesh.updateMatrixWorld();
const outward=new T.Vector3(-uz,0,ux);
const shade=(hit)=>new T.Color().fromBufferAttribute(hit.object.geometry.attributes.color,hit.face.a);
const near=(c,hex)=>{const q=new T.Color(hex);return Math.hypot(c.r-q.r,c.g-q.g,c.b-q.b)<.01};
const facing=(x,y,d=9)=>{
  const [X,Z]=at(x,d);
  return new T.Raycaster(new T.Vector3(X,floor+y,Z),outward.clone().negate()).intersectObject(mesh)[0];
};
const depth=hit=>local(hit.point.x,hit.point.z)[1];
const board=ground(...at(3.4,2.95))-floor;

test('the footprint, entrance edge and roof inputs stay as mapped',()=>{
  const corners=new Set();
  for(let i=0;i<block.positions.length;i+=3)
    corners.add(block.positions[i].toFixed(2)+','+block.positions[i+2].toFixed(2));
  for(const [x,z] of building.pts)assert.ok(corners.has(x.toFixed(2)+','+z.toFixed(2)));
  assert.equal(roofs.length,1);
  assert.equal(roofs[0][1],ring);
  assert.ok(Math.abs(roofs[0][3]-floor-8)<1e-9);
  assert.deepEqual(roofs[0].slice(4,6),[building.roofType,building.roofColor]);
});

test('triangles are finite, non-degenerate and within budget',t=>{
  const v=i=>new T.Vector3().fromArray(block.positions,3*block.indices[i]);
  assert.ok(block.positions.every(Number.isFinite)&&block.colors.every(Number.isFinite));
  for(let i=0;i<block.indices.length;i+=3)
    assert.ok(new T.Triangle(v(i),v(i+1),v(i+2)).getArea()>1e-6,`triangle ${i/3}`);
  t.diagnostic(`${block.indices.length/3} facade triangles`);
  assert.ok(block.indices.length/3<4500);
});

test('both words read left to right on dark planks facing the street',()=>{
  const rows=[[board+1.685,5],[board+1.065,6]];
  for(const [low,count] of rows){
    // Collect the columns that show white anywhere in the letter height.
    let runs=0,last=false,first,end;
    for(let x=1.76;x<5.04;x+=.01){
      let lit=false;
      for(let h=.03;h<.36;h+=.03){
        const hit=facing(x,low+h);
        assert.ok(hit&&Math.abs(depth(hit)-2.95)<.05,'plank is continuous');
        assert.ok(hit.face.normal.dot(outward)>0);
        lit||=near(shade(hit),0xf6f4ea);
      }
      if(lit){if(!last)runs++;first??=x;end=x}
      last=lit;
    }
    assert.equal(runs,count);
    assert.ok(Math.abs((first+end)/2-3.4)<.08);
  }
  // L is the third letter of BALAY and its foot points right, not mirrored.
  const row=board+1.685,left=facing(3.4-.155,row+.25),right=facing(3.4+.12,row+.25),foot=facing(3.4+.12,row+.04);
  assert.ok(near(shade(left),0xf6f4ea)&&near(shade(foot),0xf6f4ea)&&!near(shade(right),0xf6f4ea));
  assert.ok(!near(shade(facing(3.4,board+.7)),0xf6f4ea),'open below the planks');
});

test('the front keeps the recessed doors, slim canopy, siding, glazing and rafters',()=>{
  assert.ok(depth(facing(6.2,1.2))<-1.1);
  assert.ok(near(shade(facing(7,3.05)),0xe6d3a2),'cream masonry, no arcade');
  assert.ok(near(shade(facing(4.58,6.03)),0xe2a93f),'yellow siding');
  assert.ok(depth(facing(2.4,5.5))>.09&&near(shade(facing(width-2.2,4.17)),0xf6f4ea));
  const ray=(x,d,y,dir)=>{
    const [X,Z]=at(x,d);
    return new T.Raycaster(new T.Vector3(X,floor+y,Z),new T.Vector3(0,dir,0)).intersectObject(mesh)[0];
  };
  const top=ray(7,.5,4.05,-1),under=ray(7,.5,1,1);
  assert.ok(top.face.normal.y>.9&&top.point.y-floor>3.4);
  assert.ok(under.face.normal.y<-.9&&under.point.y-floor>3.2,'headroom');
  let tails=0,on=false;
  for(let x=0;x<width;x+=.02){const hit=!!ray(x,.3,7.6,1);if(hit&&!on)tails++;on=hit}
  assert.equal(tails,Math.round(width/.6)+1);
});

test('no back face shows first from the street',()=>{
  const twoSided=new T.Mesh(mesh.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
  for(const [u,v] of [[0,0],[.45,0],[-.45,0],[0,.35],[0,-.12]]){
    const way=outward.clone().multiplyScalar(-1).add(new T.Vector3(ux*u,-v,uz*u)).normalize();
    for(let x=.11;x<width;x+=.31)for(let y=.15;y<7.8;y+=.23){
      const [X,Z]=at(x,.2),from=new T.Vector3(X,floor+y,Z).addScaledVector(way,-9);
      const hit=new T.Raycaster(from,way).intersectObject(twoSided)[0];
      assert.ok(hit,`gap at ${x},${y}`);
      assert.ok(hit.face.normal.dot(way)<1e-6,`back face at ${x.toFixed(2)},${y.toFixed(2)} from ${u},${v}`);
    }
  }
});

test('board and hedges clear routes and the doorway, and stand in the ground',()=>{
  let furthest=0;
  for(let i=0;i<block.positions.length;i+=3){
    const [X,y,Z]=block.positions.slice(i,i+3),[x,d]=local(X,Z);
    if(d<.5||d>6||x<-.6||x>width+.6||y>floor+3)continue;
    furthest=Math.max(furthest,d);
    assert.ok(x<5.3||x>8.6,'approach is open');
    for(const r of campusRoutes)for(let j=1;j<r.pts.length;j++){
      const [p,q]=r.pts[j-1],[u,v]=r.pts[j],k=Math.max(0,Math.min(1,((X-p)*(u-p)+(Z-q)*(v-q))/((u-p)**2+(v-q)**2||1)));
      const clear=Math.hypot(X-p-k*(u-p),Z-q-k*(v-q))-(r.width??5.2)/2;
      assert.ok(clear>.5,`${r.id} ${clear}`);
    }
  }
  assert.ok(furthest>3.5&&furthest<3.7);
  // The model has a single low threshold and no separate stairs.
  for(const x of [5.35,6.95,8.55]){
    const rise=floor-ground(...at(x,0));
    assert.ok(rise>=0&&rise<.2,`door threshold at ${x} rises ${rise} m`);
  }
  for(let d=.6;d<4;d+=.2)assert.ok(canStand(...at(width/2,d)));
  for(const s of [-1.22,1.22]){
    const hit=facing(3.4+s,ground(...at(3.4+s,2.83))-floor+.7);
    assert.ok(hit&&Math.abs(depth(hit)-2.87)<.01,'thin posts carry the planks');
  }
});

test('the tour view reads the board and entrance through the finished scene',()=>{
  const scene=new T.Scene();
  let renderer;
  buildBuildings(scene,ground,(b,name)=>{if(b.id===id)renderer=name});
  buildScenery(scene,ground);
  scene.updateMatrixWorld(true);
  assert.equal(renderer,'cottages');
  const view=streetView(building),eye=new T.Vector3(view.x,ground(view.x,view.z)+1.65,view.z);
  const targets=[[6.2,1.6,-1.2]];
  for(let x=1.9;x<5;x+=.31)for(const y of [board+1.25,board+1.87])targets.push([x,y,2.96]);
  for(const [x,y,d] of targets){
    const [X,Z]=at(x,d),line=new T.Vector3(X,floor+y,Z).sub(eye),length=line.length();
    const hit=new T.Raycaster(eye,line.normalize(),.3,length-.1).intersectObject(scene,true)[0];
    assert.equal(hit,undefined,`${hit?.object.name} hides ${x.toFixed(2)},${y.toFixed(2)}`);
  }
});
