import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [T,grove,{rainTree},{createMapFoliage}]=await Promise.all([
  import(vendor),import('./grove.js'),import('./rain-tree.js'),import('./map-foliage.js'),
]);
hooks.deregister();

const {plantGeometry}=grove;
const rain=tri=>rainTree({face:(c,...p)=>tri(...p,c)},1,1,7);
// Triangle counts and tops before soft light. Scenery divides mapped heights by the tops.
const canopy={
  blob:{draw:grove.crown,tris:114,top:.87,radius:.93},
  rain:{draw:rain,tris:704,top:1,radius:.94},
  parasol:{draw:grove.parasol,tris:144,top:.6,radius:.945},
  palmCrown:{draw:grove.coconut,tris:682,top:1.376,radius:3.4},
};
const vec=(a,i)=>new T.Vector3().fromBufferAttribute(a,i);
const luminance=(c,i)=>.2126*c.getX(i)+.7152*c.getY(i)+.0722*c.getZ(i);
const isBark=(c,i)=>c.getX(i)>1.5*c.getY(i);
const faceNormal=(p,i)=>{
  const a=vec(p,i);
  return vec(p,i+1).sub(a).cross(vec(p,i+2).sub(a)).normalize();
};

function lowGeometry(kind,geometry){
  const material=new T.MeshBasicMaterial(),mesh=new T.InstancedMesh(geometry,material,1);
  mesh.name=`scenery:${kind}|0|0`;
  const foliage=createMapFoliage([mesh]);
  foliage.update({mpp:2,interacting:true});
  const low=mesh.geometry.clone();
  foliage.dispose();
  mesh.dispose();
  material.dispose();
  return low;
}

// Area-weighted color of the surfaces an aerial camera sees.
function aerialTone(geometry){
  const {position:p,color:c}=geometry.attributes,sum=[0,0,0];
  let weight=0;
  for(let i=0;i<p.count;i+=3){
    const a=vec(p,i),n=vec(p,i+1).sub(a).cross(vec(p,i+2).sub(a));
    if(n.y<=0||isBark(c,i))continue;
    for(let k=i;k<i+3;k++){
      weight+=n.y;
      [c.getX(k),c.getY(k),c.getZ(k)].forEach((v,j)=>{sum[j]+=v*n.y;});
    }
  }
  return sum.map(v=>v/weight);
}

test('canopy prototypes keep triangle cost, mapped tops and footprint',()=>{
  for(const [kind,{draw,tris,top,radius}] of Object.entries(canopy)){
    const g=plantGeometry(draw);
    g.computeBoundingBox();
    assert.ok(g.attributes.position.count/3<=tris,`${kind} grew past ${tris} triangles`);
    assert.deepEqual(Object.keys(g.attributes).sort(),['color','normal','position']);
    assert.ok(Math.abs(g.boundingBox.max.y-top)<2e-3,`${kind} top ${g.boundingBox.max.y}`);
    for(const v of [g.boundingBox.min.x,g.boundingBox.min.z,g.boundingBox.max.x,g.boundingBox.max.z]){
      assert.ok(Math.abs(v)<=radius,`${kind} footprint ${v}`);
    }
    g.dispose();
  }
});

test('soft foliage normals are unit length and never cross the face plane',()=>{
  for(const [kind,{draw}] of Object.entries(canopy)){
    const high=plantGeometry(draw),low=lowGeometry(kind,high);
    for(const g of [high,low]){
      const {position:p,normal:n}=g.attributes;
      for(let i=0;i<p.count;i++){
        const v=vec(n,i);
        assert.ok(Math.abs(v.length()-1)<1e-4,`${kind} normal ${i}`);
        assert.ok(v.dot(faceNormal(p,i-i%3))>.1,`${kind} normal ${i} would flip under DoubleSide`);
      }
      g.dispose();
    }
  }
});

test('clump facets blend across shared edges while bark stays flat',t=>{
  for(const kind of ['blob','rain','parasol']){
    const g=plantGeometry(canopy[kind].draw),{position:p,normal:n,color:c}=g.attributes;
    const groups=new Map();
    let bark=0;
    for(let i=0;i<p.count;i++){
      if(isBark(c,i-i%3)){
        bark++;
        assert.ok(vec(n,i).dot(faceNormal(p,i-i%3))>.999,'bark keeps its ridges');
        continue;
      }
      const key=vec(p,i).toArray().map(v=>v.toFixed(5)).join();
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    }
    let hard=0,soft=0,pairs=0;
    for(const ids of groups.values())for(let k=1;k<ids.length;k++){
      hard+=faceNormal(p,ids[0]-ids[0]%3).angleTo(faceNormal(p,ids[k]-ids[k]%3));
      soft+=vec(n,ids[0]).angleTo(vec(n,ids[k]));
      pairs++;
    }
    t.diagnostic(`${kind}: mean corner break ${(hard/pairs).toFixed(3)} -> ${(soft/pairs).toFixed(3)} rad`);
    assert.ok(soft<hard*.25,`${kind} still reads as facets`);
    if(kind==='rain')assert.ok(bark>0,'rain tree limbs present');
    g.dispose();
  }
});

test('foliage runs from cool sheltered greens to warm olive tops',()=>{
  for(const kind of ['blob','rain','parasol']){
    const g=plantGeometry(canopy[kind].draw),{position:p,color:c}=g.attributes;
    const leaves=Array.from({length:p.count},(_,i)=>i).filter(i=>!isBark(c,i-i%3));
    leaves.sort((a,b)=>p.getY(a)-p.getY(b));
    const cut=Math.floor(leaves.length/4);
    const mean=(ids,f)=>ids.reduce((s,i)=>s+f(i),0)/ids.length;
    const under=leaves.slice(0,cut),over=leaves.slice(-cut);
    assert.ok(mean(over,i=>luminance(c,i))>1.5*mean(under,i=>luminance(c,i)),`${kind} lacks depth`);
    assert.ok(mean(over,i=>c.getX(i)/c.getY(i))>mean(under,i=>c.getX(i)/c.getY(i)),`${kind} tops should be warmer`);
    assert.ok(mean(under,i=>c.getZ(i)/c.getY(i))>mean(over,i=>c.getZ(i)/c.getY(i)),`${kind} shelter should be cooler`);
    g.dispose();
  }
});

test('broadleaf outline is uneven and dry leaves stay rare',()=>{
  const g=plantGeometry(grove.crown),p=g.attributes.position,reach=new Array(24).fill(0);
  for(let i=0;i<p.count;i+=3)for(let k=0;k<3;k++)for(let s=0;s<=8;s++){
    const q=vec(p,i+k).lerp(vec(p,i+(k+1)%3),s/8);
    const bin=Math.floor((Math.atan2(q.z,q.x)/(2*Math.PI)+1)*24)%24;
    reach[bin]=Math.max(reach[bin],Math.hypot(q.x,q.z));
  }
  assert.ok(Math.min(...reach)>.5,'no bare side');
  assert.ok(Math.max(...reach)-Math.min(...reach)>.18,'outline is too round');
  g.dispose();
  for(const draw of [grove.crown,grove.parasol,grove.coconut]){
    let dry=0,all=0;
    const c=new T.Color();
    draw((a,b,d,hex)=>{all++;c.setHex(hex);if(c.r>c.g*1.15&&c.r<=c.g*1.5)dry++;});
    assert.ok(dry>0&&dry/all<.09,`${draw.name} dry share ${dry/all}`);
  }
});

test('outer palm fronds arch above the heart and droop at the tips',()=>{
  const g=plantGeometry(grove.coconut),p=g.attributes.position;
  let arch=-Infinity,tip=Infinity;
  for(let i=0;i<p.count;i++){
    const r=Math.hypot(p.getX(i),p.getZ(i));
    if(r>.8&&r<1.8)arch=Math.max(arch,p.getY(i));
    if(r>2.6)tip=Math.min(tip,p.getY(i));
  }
  assert.ok(arch>.9&&tip<-1.2,`arch ${arch}, tip ${tip}`);
  g.dispose();
});

test('interaction prototypes match the settled canopy tone',t=>{
  for(const [kind,{draw}] of Object.entries(canopy)){
    const high=plantGeometry(draw),low=lowGeometry(kind,high),a=aerialTone(high),b=aerialTone(low);
    const y=v=>.2126*v[0]+.7152*v[1]+.0722*v[2];
    t.diagnostic(`${kind}: luminance ${y(a).toFixed(3)} / ${y(b).toFixed(3)}`);
    assert.ok(Math.abs(y(b)/y(a)-1)<.25,`${kind} tone pops during a pan`);
    assert.ok(Math.abs(b[0]/b[1]-a[0]/a[1])<.12,`${kind} hue pops during a pan`);
    high.dispose();
    low.dispose();
  }
});
