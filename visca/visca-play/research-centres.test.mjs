import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {VSU_BUILDINGS} from '../campus-3d-command/vsu_campus_data.js';
import {campusRoutes} from './paths.js';
import {canStand} from './motion.js';
import {streetView} from './campus.js';
import {contains} from './sites.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{Block,buildBuildings},{researchCentres}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./research-centres.js')]);
hooks.deregister();

const sites=[
  {key:'ncrc',id:'b-191787013',name:/National Coconut Research Center/,entry:[18.85,24.55],eave:1.35,limit:5200},
  {key:'renewable',id:'b-1058367429',name:/Renewable Energy Research Center/,entry:[8.35],eave:.45,limit:1500}
];

function model({id}){
  const building=VSU_BUILDINGS.find(b=>b.id===id),ring=building.pts.map(p=>new T.Vector2(...p));
  if(T.ShapeUtils.isClockWise(ring))ring.reverse();
  const samples=[ground(building.cx,building.cz)];
  ring.forEach((a,i)=>{
    const b=ring[(i+1)%ring.length];
    samples.push(ground(a.x,a.y),ground((a.x+b.x)/2,(a.y+b.y)/2));
  });
  const block=new Block(),floor=Math.max(...samples)+.12,bottom=Math.min(...samples)-1;
  assert.equal(researchCentres({building,ring,block,floor,bottom,ground}),true);
  const a=ring[2],b=ring[3],width=a.distanceTo(b),ux=(a.x-b.x)/width,uz=(a.y-b.y)/width;
  const at=(x,d)=>[b.x+ux*x-uz*d,b.y+uz*x+ux*d];
  const local=(x,z)=>[(x-b.x)*ux+(z-b.y)*uz,-(x-b.x)*uz+(z-b.y)*ux];
  const mesh=block.mesh(new T.MeshBasicMaterial({side:T.DoubleSide}));
  const p=block.positions,tris=[];
  for(let i=0;i<block.indices.length;i+=3)tris.push(block.indices.slice(i,i+3).map(k=>{
    const [x,d]=local(p[3*k],p[3*k+2]);
    return [x,p[3*k+1],d];
  }));
  return {building,ring,block,mesh,at,local,width,floor,bottom,tris,top:floor+building.height};
}
const models=Object.fromEntries(sites.map(s=>[s.key,model(s)]));
const grade=(m,x,d)=>ground(...m.at(x,d));
function cast(m,x,y,d,way){
  const [X,Z]=m.at(x,d),[u,v]=m.at(x,d-1);
  const dir=way==='in'?[u-X,0,v-Z]:[0,way==='up'?1:-1,0];
  return new T.Raycaster(new T.Vector3(X,y,Z),new T.Vector3(...dir)).intersectObject(m.mesh)[0];
}
const depth=(m,x,y,from=1.3)=>{
  const hit=cast(m,x,y,from,'in');
  assert.ok(hit,`open at ${x},${y}`);
  return m.local(hit.point.x,hit.point.z)[1];
};
const count=(m,color)=>{
  const c=new T.Color(color),v=m.block.colors;
  let n=0;
  for(let i=0;i<v.length;i+=3)if(Math.abs(v[i]-c.r)+Math.abs(v[i+1]-c.g)+Math.abs(v[i+2]-c.b)<1e-6)n++;
  return n;
};

test('only the two named centres use this renderer, once each, in the shared batch',()=>{
  const seen=[];
  const group=buildBuildings(new T.Scene(),ground,(b,renderer)=>renderer==='researchCentres'&&seen.push(b.id));
  assert.deepEqual(seen.sort(),sites.map(s=>s.id).sort());
  assert.equal(new Set(group.children.map(m=>m.material)).size,1);
  for(const {id,name} of sites)assert.match(VSU_BUILDINGS.find(b=>b.id===id).name,name);
  assert.equal(researchCentres({building:{id:'b-191787012'}}),false);
});

test('meshes are finite, non-degenerate and within budget',t=>{
  for(const {key,limit} of sites){
    const {block,tris}=models[key],v=i=>new T.Vector3().fromArray(block.positions,3*block.indices[i]);
    assert.ok(block.positions.every(Number.isFinite)&&block.colors.every(Number.isFinite));
    for(let i=0;i<block.indices.length;i+=3)
      assert.ok(new T.Triangle(v(i),v(i+1),v(i+2)).getArea()>1e-6,`${key} triangle ${i/3}`);
    t.diagnostic(`${key}: ${tris.length} triangles`);
    assert.ok(tris.length<limit,`${key} ${tris.length}`);
  }
});

test('every mapped corner survives and the building stays on its mapped mass',()=>{
  for(const {key,eave} of sites){
    const m=models[key],p=m.block.positions,corners=new Set();
    for(let i=0;i<p.length;i+=3)corners.add(p[i].toFixed(2)+','+p[i+2].toFixed(2));
    for(const [x,z] of m.building.pts)assert.ok(corners.has(x.toFixed(2)+','+z.toFixed(2)),key);
    // Above the porch line only the roof may pass the outline, by its eave.
    const high=m.floor+m.building.height*.8;
    for(let i=0;i<p.length;i+=3)if(p[i+1]>high){
      const near=Math.min(...m.ring.map((a,k)=>{
        const b=m.ring[(k+1)%m.ring.length],s=b.clone().sub(a),q=new T.Vector2(p[i],p[i+2]);
        return q.distanceTo(a.clone().addScaledVector(s,Math.max(0,Math.min(1,q.clone().sub(a).dot(s)/s.lengthSq()))));
      }));
      assert.ok(contains(m.building.pts,p[i],p[i+2])||near<eave*1.2+.05,`${key} ${near}`);
    }
  }
  const peak=m=>Math.max(...m.tris.flat().map(p=>p[1]));
  assert.ok(peak(models.renewable)<models.renewable.top,'renewable stays low');
  assert.ok(peak(models.ncrc)<models.ncrc.top+3.8,'NCRC roof rise');
});

test('the matched street edge faces the arrival view and nearest road',()=>{
  for(const {key,id} of sites){
    const m=models[key],v=streetView(VSU_BUILDINGS.find(b=>b.id===id));
    const [x,d]=m.local(v.x,v.z),[tx,td]=m.local(v.tx,v.tz);
    assert.ok(d>3&&x>-2&&x<m.width+2,`${key} arrival ${x},${d}`);
    assert.ok(Math.abs(td)<.6&&tx>0&&tx<m.width,key);
  }
});

test('walls and roofs face outdoors and leave no gaps',()=>{
  for(const {key} of sites){
    const m=models[key],n=m.ring.length;
    const wallTop=key==='ncrc'?m.top:m.floor+m.building.height-1.25;
    let hits=0;
    for(let e=0;e<n;e++){
      const a=m.ring[e],b=m.ring[(e+1)%n],w=a.distanceTo(b),nx=(b.y-a.y)/w,nz=(a.x-b.x)/w;
      const [from,to]=[m.floor+.1,wallTop-(key==='ncrc'?.55:.12)];
      for(let i=0;i<17;i++)for(let j=0;j<13;j++){
        const t=w<1.7?.1+.8*(i+.47)/17:(i+.47)/17,y=from+(to-from)*(j+.39)/13,x=a.x+(b.x-a.x)*t,z=a.y+(b.y-a.y)*t;
        // Start inside the narrow notch rather than behind its other wall.
        const off=w<1.7?.12:1.2,ray=new T.Raycaster(new T.Vector3(x+nx*off,y,z+nz*off),new T.Vector3(-nx,0,-nz),0,4.2);
        const all=ray.intersectObject(m.mesh);
        assert.ok(all.length,`${key} edge ${e} gap at ${t},${y-m.floor}`);
        assert.ok(all.some(h=>h.distance-all[0].distance<1e-4&&h.face.normal.dot(ray.ray.direction)<1e-6),
          `${key} edge ${e} inside out at ${t.toFixed(2)},${(y-m.floor).toFixed(2)}`);
        hits++;
      }
    }
    assert.equal(hits,n*221);
    const xs=m.building.pts.map(p=>p[0]),zs=m.building.pts.map(p=>p[1]);
    for(let x=Math.min(...xs);x<Math.max(...xs);x+=.45)for(let z=Math.min(...zs);z<Math.max(...zs);z+=.45){
      if(!contains(m.building.pts,x,z))continue;
      const hit=new T.Raycaster(new T.Vector3(x,m.top+20,z),new T.Vector3(0,-1,0)).intersectObject(m.mesh)[0];
      assert.ok(hit&&hit.face.normal.y>.9&&hit.point.y>wallTop-.6,`${key} roof ${x},${z}`);
    }
  }
});

test('every piece touches the building or the soil',()=>{
  for(const {key} of sites){
    const m=models[key],gap=.035;
    const boxes=m.tris.map(t=>[0,1,2].flatMap(k=>[Math.min(...t.map(p=>p[k]))-gap,Math.max(...t.map(p=>p[k]))+gap]));
    const parent=boxes.map((_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i};
    for(let i=0;i<boxes.length;i++)for(let j=0;j<i;j++){
      const a=boxes[i],b=boxes[j];
      if(a[0]<=b[1]&&b[0]<=a[1]&&a[2]<=b[3]&&b[2]<=a[3]&&a[4]<=b[5]&&b[4]<=a[5])parent[find(i)]=find(j);
    }
    const held=new Set();
    m.tris.forEach((t,i)=>{if(t.some(([x,y,d])=>y<grade(m,x,d)+.06))held.add(find(i))});
    m.tris.forEach((t,i)=>assert.ok(held.has(find(i)),`${key} floating at ${t[0].map(n=>n.toFixed(2))}`));
  }
});

test('low pieces clear every mapped route and neighbour, with open entrances',()=>{
  for(const {key,id,entry} of sites){
    const m=models[key];
    for(const [x,y,d] of m.tris.flat()){
      const p=m.at(x,d);
      if(contains(m.building.pts,...p)||y>grade(m,x,d)+2.3)continue;
      for(const b of VSU_BUILDINGS)if(b.id!==id&&d>.1)assert.ok(!contains(b.pts,...p),`${key} enters ${b.id}`);
      if(d<.5)continue;
      for(const r of campusRoutes)for(let i=1;i<r.pts.length;i++){
        const [a,b]=r.pts[i-1],[u,v]=r.pts[i];
        const q=Math.max(0,Math.min(1,((p[0]-a)*(u-a)+(p[1]-b)*(v-b))/((u-a)**2+(v-b)**2||1)));
        const clear=Math.hypot(p[0]-a-q*(u-a),p[1]-b-q*(v-b))-(r.width??(r.kind==='walkway'?1.55:5.2))/2;
        assert.ok(clear>.25,`${key} within ${clear} of ${r.id}`);
      }
      assert.ok(entry.every(e=>Math.abs(x-e)>.6)||y<grade(m,x,d)+.35,`${key} blocks its entrance at ${x},${d}`);
    }
    for(const e of entry)for(let d=.7;d<4;d+=.2)assert.ok(canStand(...m.at(e,d)),`${key} approach ${e},${d}`);
  }
});

test('NCRC keeps its reviewed stair, ribbon, roof and planting',()=>{
  const m=models.ncrc,{floor}=m,upper=floor+4;
  const stair=m.width-7.35,right=m.width-1.9,left=m.width-4.8,base=grade(m,stair,0)+.05;
  assert.ok(depth(m,18.85,base+1.2)<-2.5,'open passage');
  assert.ok(depth(m,24.55,base+1)<-2.5,'open stair foot');
  // Front and rear solid balustrades climb in opposite directions.
  const crown=(x,near,far)=>{
    for(let y=upper+1.4;y>base;y-=.04){const d=depth(m,x,y);if(d>far&&d<near)return y-base}
    return 0;
  };
  assert.ok(crown(right,.2,-.5)>1&&crown(left,.2,-.5)>crown(right,.2,-.5)+1.5,'front flight climbs right to left');
  assert.ok(crown(left,-.5,-1.8)>3&&crown(right,-.5,-1.8)>crown(left,-.5,-1.8)+1.5,'rear flight returns left to right');
  const levels=[1,.5,.2,-.7].map(d=>cast(m,24.55,base+.6,d,'down')?.point.y??grade(m,24.55,d));
  for(let i=1;i<levels.length;i++)
    assert.ok(levels[i]>levels[i-1]&&levels[i]-levels[i-1]<.21,`stair foot risers ${levels}`);
  const planted=m.tris.filter(t=>t.every(([,y,d])=>d>1.5&&y<m.top-1)).flat();
  assert.ok(planted.length&&Math.max(...planted.map(p=>p[0]))<stair-.5,'planting clears the stair bay');
  const groups=[];
  for(let x=.05;x<stair-.05;x+=.06){
    const open=depth(m,x,upper+2.1)<-.02;
    if(open&&!groups.at(-1)?.open)groups.push({open,x});
    else if(!open&&groups.at(-1)?.open)groups.push({open,x});
  }
  assert.equal(groups.filter(g=>g.open).length,6,'jalousie groups between posts');
  const pierced=[];
  for(let x=.05;x<stair-.05;x+=.06)pierced.push(depth(m,x,floor+1.9)<-.02);
  const share=pierced.filter(Boolean).length/pierced.length;
  assert.ok(share>.3&&share<.6,`ground windows ${share}`);
  const eave=Math.max(...m.tris.flat().filter(p=>p[1]>m.top-.5).map(p=>p[2]));
  assert.ok(eave>1.3&&eave<1.45,`eave ${eave}`);
  const under=cast(m,12,m.top-1.5,1.1,'up');
  assert.ok(under&&under.point.y>m.top-.6,'eave shelters the ribbon');
  assert.ok(count(m,0x5d4a38)>=40*24,'rafter ends');
  // Seen from above: unbroken rust along the eave, fading to even silver sheet.
  const shade=(x,d)=>{
    const i=3*cast(m,x,m.top+6,d,'down').face.a;
    return m.block.colors.slice(i,i+3);
  };
  const warmth=([r,,b])=>r/b;
  for(let x=.2;x<m.width-.2;x+=.37){
    const [edge,mid,fade]=[1.2,.75,.2].map(d=>warmth(shade(x,d)));
    assert.ok(edge>mid+.3&&mid>fade+.3&&fade>1.2,`patina at ${x}: ${edge},${mid},${fade}`);
    const main=[-.8,-3,-6,-10].map(d=>shade(x,d));
    for(const c of main)assert.ok(warmth(c)<1.08&&c[1]>.5&&c[1]<.6,`sheet at ${x}: ${c}`);
  }
  assert.equal(count(m,0xd9d8cf),2*24,'two AC boxes');
  assert.ok(count(m,0x9f3a3b)&&count(m,0xb6cf45)&&count(m,0xb5a64d),'red ribbon, lime spikes, palms');
});

test('the renewable centre keeps its low roof, dark banks, portico and walk',()=>{
  const m=models.renewable,{floor}=m;
  const y=floor+1.8;
  assert.ok(depth(m,1,y)<-.05&&depth(m,5.6,y)<-.05,'window banks');
  assert.ok(Math.abs(depth(m,3.22,y))<.01&&Math.abs(depth(m,1,floor+1))<.01,'buff piers');
  const roof=x=>cast(m,x,m.top+1,1.4,'down');
  assert.ok(roof(8.35).face.normal.y>.99&&roof(8.35).point.y>grade(m,8.35,1.4)+2.6,'flat portico');
  assert.equal(roof(4),undefined,'portico only at right');
  for(const x of [7.07,9.63])assert.ok(depth(m,x,floor+1.2,3)>2.1,'square posts');
  assert.ok(cast(m,8.35,grade(m,8.35,1)+.7,1,'up').point.y>grade(m,8.35,1)+2.4,'headroom');
  // Offset from the 2 cm paving joints.
  for(let d=2.45;d<6.4;d+=.3){
    const top=cast(m,8.35,floor+2,d,'down');
    assert.ok(top&&top.point.y-grade(m,8.35,d)>.03&&top.point.y-grade(m,8.35,d)<.08,`walk ${d}`);
  }
});
