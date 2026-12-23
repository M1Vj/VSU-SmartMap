import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {VSU_BUILDINGS} from '../campus-3d-command/vsu_campus_data.js';
import {campusRoutes} from './paths.js';
import {canStand,PLAYER_RADIUS} from './motion.js';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve:(id,c,next)=>id==='three'?{url:vendor,shortCircuit:true}:next(id,c)});
const [T,{ground},{Block},{campusFacades},{photoFacades}]=await Promise.all([
  import(vendor),import('./world.js'),import('./buildings.js'),import('./campus-facades.js'),import('./photo-facades.js')
]);
hooks.deregister();

// code, building, photo, edge, entry x, outer reach, triangle ceiling, reviewed colours
const fronts=[
  ['ILANG','b-191787001',21,1,24.2,3.7,2400,[0x4f8f88,0x7c4932,0x27734c]],
  ['KANLA','b-191787004',22,2,16,2.45,1900,[0x8b5239,0x70243d,0xa9c840]],
  ['MABOLO','b-191787006',23,5,6.4,2.1,2400,[0x9fbdb4,0xf4f3e9]],
  ['MARIP','b-191787008',24,9,5.35,2.45,900,[0x2b7047,0x8b887a,0x4b3427]],
  ['MOLAVE','b-191787009',25,8,7.9,2.75,1300,[0x2e7550,0xf2ead2,0x3a4141]],
  ['MULB','b-191787010',26,5,10.4,3.2,1900,[0x9c5b43,0xb93330,0x26302d]],
  ['SAMPA','b-191787021',27,7,17.4,1.6,2400,[0x2c7450,0x2c3835]],
  ['PLANTSCI','b-1055662294',12,2,31.7,2.4,2900,[0x113c2f,0x0d565a,0x2b3532]]
];

function model([code,id,,edge]){
  const building=VSU_BUILDINGS.find(b=>b.id===id);
  const ring=building.pts.map(p=>new T.Vector2(...p));
  if(T.ShapeUtils.isClockWise(ring))ring.reverse();
  const samples=[ground(building.cx,building.cz)];
  ring.forEach((a,i)=>{
    const b=ring[(i+1)%ring.length];
    samples.push(ground(a.x,a.y),ground((a.x+b.x)/2,(a.y+b.y)/2));
  });
  const block=new Block(),floor=Math.max(...samples)+.12,bottom=Math.min(...samples)-1;
  let roof,range;
  const photo=photoFacades[id],draw=photo?.draw;
  if(photo)photo.draw=(...args)=>{const start=block.indices.length;draw(...args);range=[start,block.indices.length]};
  assert.equal(campusFacades({building,ring,block,axis:new T.Vector2(1,0),floor,bottom,ground,
    roof:(...args)=>{roof=args}}),true);
  if(photo)photo.draw=draw;
  const a=ring[edge],b=ring[(edge+1)%ring.length],width=a.distanceTo(b);
  const ux=(a.x-b.x)/width,uz=(a.y-b.y)/width;
  const at=(x,d)=>[b.x+ux*x-uz*d,b.y+uz*x+ux*d];
  const local=(x,z)=>[(x-b.x)*ux+(z-b.y)*uz,-(x-b.x)*uz+(z-b.y)*ux];
  const mesh=block.mesh(new T.MeshLambertMaterial({vertexColors:true}));
  mesh.updateMatrixWorld();
  const p=block.positions,front=[];
  for(let i=range?.[0]??0;i<(range?.[1]??block.indices.length);i+=3){
    const tri=block.indices.slice(i,i+3).map(k=>{
      const [x,d]=local(p[3*k],p[3*k+2]);
      return [x,p[3*k+1],d];
    });
    if(range||tri.every(([x,,d])=>x>-.01&&x<width+.01&&d>-1&&d<2.3)&&
      // The return wing meets this wall at a concave corner.
      tri.some(([x])=>x<width-1.2))front.push(tri);
  }
  return {code,building,ring,block,mesh,at,local,width,front,floor,bottom,roof,top:floor+building.height};
}
const models=new Map(fronts.map(f=>[f[0],model(f)]));
function cast(m,x,y,d,dir){
  const [X,Z]=m.at(x,d),[u,v]=m.at(x,d+1);
  const way=dir==='in'?[X-u,0,Z-v]:[0,dir==='up'?1:-1,0];
  return new T.Raycaster(new T.Vector3(X,y,Z),new T.Vector3(...way)).intersectObject(m.mesh)[0];
}
const grade=(m,x,d)=>ground(...m.at(x,d));

test('each reviewed photo keeps its building, inferred edge, footprint and roof height',()=>{
  for(const [code,id,source,edge] of fronts){
    const m=models.get(code);
    assert.equal(m.building.code,code);
    if(code!=='MABOLO')assert.deepEqual([photoFacades[id].source,photoFacades[id].edge],[source,edge]);
    const corners=new Set();
    for(let i=0;i<m.block.positions.length;i+=3)
      corners.add(m.block.positions[i].toFixed(2)+','+m.block.positions[i+2].toFixed(2));
    for(const [x,z] of m.building.pts)assert.ok(corners.has(x.toFixed(2)+','+z.toFixed(2)),code);
    assert.equal(m.roof[1],m.ring);
    assert.equal(m.roof[3],m.top);
    assert.equal(m.roof[4],m.building.roofType);
  }
});

test('meshes are finite, indexed, non-degenerate and stay inside the mobile budget',t=>{
  for(const [code,,,,,,limit] of fronts){
    const m=models.get(code),{block}=m;
    assert.ok(block.positions.every(Number.isFinite)&&block.colors.every(Number.isFinite),code);
    const v=i=>new T.Vector3().fromArray(block.positions,3*block.indices[i]);
    for(let i=0;i<block.indices.length;i+=3)
      assert.ok(new T.Triangle(v(i),v(i+1),v(i+2)).getArea()>1e-6,`${code} triangle ${i/3}`);
    t.diagnostic(`${code}: ${m.front.length} front, ${block.indices.length/3} facade triangles`);
    assert.ok(m.front.length<limit,`${code} ${m.front.length}`);
  }
});

test('reviewed materials appear and every projection has its own reach',()=>{
  for(const [code,,,,,reach,,colors] of fronts){
    const m=models.get(code),c=new T.Color(),seen=m.block.colors;
    for(const color of colors){
      c.set(color);
      let found=false;
      // Glass-like tints are shaded by height, so compare hue ratios.
      for(let i=0;i<seen.length&&!found;i+=3){
        const k=seen[i+1]/c.g;
        found=Math.abs(seen[i]-c.r*k)<1e-4&&Math.abs(seen[i+2]-c.b*k)<1e-4&&k>.6&&k<1.42;
      }
      assert.ok(found,`${code} missing ${color.toString(16)}`);
    }
    const out=Math.max(...m.front.flat().map(p=>p[2]));
    assert.ok(Math.abs(out-reach)<.35,`${code} reaches ${out}`);
  }
});

test('all parts of every front connect to the wall or stand in the ground',()=>{
  for(const [code] of fronts){
    const m=models.get(code),gap=.035;
    const boxes=m.front.map(t=>[0,1,2].flatMap(k=>[Math.min(...t.map(p=>p[k]))-gap,Math.max(...t.map(p=>p[k]))+gap]));
    const parent=boxes.map((_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i};
    for(let i=0;i<boxes.length;i++)for(let j=0;j<i;j++){
      const a=boxes[i],b=boxes[j];
      if(a[0]<=b[1]&&b[0]<=a[1]&&a[2]<=b[3]&&b[2]<=a[3]&&a[4]<=b[5]&&b[4]<=a[5])parent[find(i)]=find(j);
    }
    const held=new Set();
    m.front.forEach((t,i)=>{
      if(t.some(([x,y,d])=>Math.abs(d)<.001||y<grade(m,x,d)))held.add(find(i));
    });
    m.front.forEach((t,i)=>assert.ok(held.has(find(i)),`${code} floating at ${t[0].map(n=>n.toFixed(2))}`));
  }
});

test('canopies face the sky, shelter the entrance and leave headroom',()=>{
  for(const [code,,,,x,reach] of fronts){
    const m=models.get(code),cover=code==='KANLA'?1.55:reach,d=cover*.45,y=grade(m,x,d);
    const above=cast(m,x,m.top-.4,d,'down');
    assert.ok(above&&above.face.normal.y>.35&&above.point.y>y+2.5,`${code} roof ${above?.point.y-y}`);
    for(const s of [-.5,0,.5])for(const t of [.55,d,cover*.8]){
      const g=grade(m,x+s,t),hit=cast(m,x+s,g+.75,t,'up');
      assert.ok(hit&&hit.point.y-g>2.3,`${code} headroom ${hit?.point.y-g} at ${s},${t}`);
    }
  }
});

test('no missing or inside-out panel shows from the street or the air',()=>{
  for(const [code,,,,entry] of fronts){
    const m=models.get(code);
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(m.front.flat(2),3));
    const mesh=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
    const ray=new T.Raycaster(),low=grade(m,entry,0);
    let hits=0;
    for(const [u,v] of [[0,0],[.5,.05],[-.5,.05],[0,.7],[.4,1.2],[-.4,1.2]]){
      const dir=new T.Vector3(u,-v,-1).normalize();
      for(let i=0;i<40;i++)for(let j=0;j<24;j++){
        const x=.13+(m.width-.31)*(i+.37)/40,y=low+.3+(m.top-low-.5)*(j+.41)/24;
        ray.set(new T.Vector3(x,y,.4).addScaledVector(dir,-14),dir);
        const all=ray.intersectObject(mesh),hit=all[0];
        if(!u&&!v&&code!=='MABOLO')assert.ok(hit,`${code} gap at ${x},${y}`);
        // Mabolo shares this filter volume with its perpendicular return wing.
        if(!hit||code==='MABOLO'&&hit.point.x>m.width-1.2)continue;
        hits++;
        // Leaves are emitted as coincident two-sided pairs.
        assert.ok(all.some(h=>h.distance-hit.distance<1e-5&&h.face.normal.dot(dir)<1e-6),
          `${code} back face at ${hit.point.toArray().map(n=>n.toFixed(2))} from ${u},${v}`);
      }
    }
    assert.ok(hits>2500,`${code} only ${hits} samples`);
  }
});

test('low solids clear mapped routes and other buildings, with an open approach',()=>{
  const inside=([x,z],pts)=>pts.reduce((v,[a,b],i)=>{
    const [c,d]=pts.at(i-1);
    return b>z!==d>z&&x<(c-a)*(z-b)/(d-b)+a?!v:v;
  },false);
  for(const [code,id,,,entry] of fronts){
    const m=models.get(code);
    for(const t of m.front){
      const low=t.filter(([x,y,d])=>d>PLAYER_RADIUS&&y<grade(m,x,d)+2.2&&y>grade(m,x,d)-.02);
      for(const [x,y,d] of low){
        const p=m.at(x,d);
        // Entry steps under 0.5 m are treads, not obstacles.
        if(y<grade(m,x,d)+.5&&Math.abs(x-entry)<6&&d<1.4)continue;
        for(const r of campusRoutes)for(let i=1;i<r.pts.length;i++){
          const [a,b]=r.pts[i-1],[u,v]=r.pts[i],q=Math.max(0,Math.min(1,((p[0]-a)*(u-a)+(p[1]-b)*(v-b))/((u-a)**2+(v-b)**2||1)));
          const clear=Math.hypot(p[0]-a-q*(u-a),p[1]-b-q*(v-b))-(r.width??(r.kind==='walkway'?1.55:5.2))/2;
          assert.ok(clear>-.02,`${code} blocks ${r.id} by ${-clear} at ${x},${d}`);
        }
        for(const b of VSU_BUILDINGS)if(b.id!==id)assert.ok(!inside(p,b.pts),`${code} enters ${b.id}`);
        assert.ok(Math.abs(x-entry)>.6||d<.5,`${code} blocks its own door at ${x},${d}`);
      }
    }
    for(let d=.6;d<4;d+=.2)assert.ok(canStand(...m.at(entry,d)),`${code} approach ${d}`);
  }
});

test('silhouettes retain the individual features seen in the photos',()=>{
  const at=(code,x,y,d)=>{
    const m=models.get(code),hit=cast(m,x,y,d,'in');
    assert.ok(hit,`${code} open at ${x},${y}`);
    return m.local(hit.point.x,hit.point.z)[1];
  };
  let m=models.get('ILANG');
  assert.ok(at('ILANG',3.31,m.floor+2.4,3)<-.8,'shaded balcony recess');
  assert.ok(at('ILANG',24.05,grade(m,24.2,0)+2.2,1)<-.6,'grille recess');
  m=models.get('KANLA');
  assert.ok(at('KANLA',12.35,m.floor+2.4,3)<-.9&&at('KANLA',7,m.floor+3,3)>-.01,'recess between wings');
  m=models.get('MARIP');
  const cheek=grade(m,2.4,0)+3;
  assert.ok(at('MARIP',2.43,cheek,4)>2.2&&at('MARIP',8.27,cheek,4)>2.2,'paired cheeks');
  m=models.get('MOLAVE');
  const y=grade(m,7.9,0);
  assert.ok(at('MOLAVE',3.83,y+5.7,4)>.1&&at('MOLAVE',11.97,y+5.7,4)<.12,'unequal blades');
  m=models.get('MULB');
  const eave=grade(m,10.4,0)+3;
  const roofY=(x,d)=>cast(m,x,eave+3,d,'down').point.y;
  assert.ok(roofY(10.4,.5)>roofY(7.6,.5)+.9&&roofY(10.4,.5)>roofY(10.4,2.9)+.9,'porch hips three ways');
  m=models.get('SAMPA');
  const runs=x=>{
    const ys=m.front.filter(t=>Math.min(...t.map(p=>p[0]))<=x&&Math.max(...t.map(p=>p[0]))>=x&&
      t.some(p=>p[2]>1.5)).flat().filter(p=>p[2]>1.5).map(p=>Math.round(p[1]));
    return new Set(ys).size;
  };
  assert.ok(runs(5)>=2&&runs(13)>=3&&runs(26)>=3,'stacked awnings');
  m=models.get('PLANTSCI');
  assert.ok(at('PLANTSCI',30.3,m.floor+6,4)>.97,'projecting blade');
  assert.ok(at('PLANTSCI',30.3,m.floor+11,4)>.97&&at('PLANTSCI',13,m.floor+6.2,4)<-.9,'blade between open galleries');
});
