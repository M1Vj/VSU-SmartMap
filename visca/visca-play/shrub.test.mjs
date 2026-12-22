import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [T,{plantGeometry,shrub,fern}]=await Promise.all([import(vendor),import('./grove.js')]);
hooks.deregister();

function triStats(geometry){
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const {position:p,normal:n,color:c}=geometry.attributes;
  const a=new T.Vector3(),b=new T.Vector3(),d=new T.Vector3();
  const e1=new T.Vector3(),e2=new T.Vector3(),cross=new T.Vector3(),vn=new T.Vector3();
  const col=new T.Color();
  const yMid=(geometry.boundingBox.min.y+geometry.boundingBox.max.y)/2;
  const colors=new Set();
  const triangles=[];
  let minCross=Infinity,totalArea=0,upFacing=0,downFacing=0;
  let lumLow=0,lumLowN=0,lumHigh=0,lumHighN=0,woodyLow=0;
  for(let i=0;i<p.count;i+=3){
    a.fromBufferAttribute(p,i);
    b.fromBufferAttribute(p,i+1);
    d.fromBufferAttribute(p,i+2);
    e1.subVectors(b,a);
    e2.subVectors(d,a);
    cross.crossVectors(e1,e2);
    const crossLen=cross.length();
    minCross=Math.min(minCross,crossLen);
    totalArea+=crossLen/2;
    const faceN=cross.clone().divideScalar(crossLen||1);
    for(let k=0;k<3;k++){
      vn.fromBufferAttribute(n,i+k);
      assert.ok(Math.abs(vn.length()-1)<1e-4,'non-unit normal at vertex '+(i+k));
      assert.ok(vn.dot(faceN)>0.999,'normal disagrees with CCW winding at vertex '+(i+k));
    }
    if(faceN.y>0)upFacing++;
    else downFacing++;
    const cx=(a.x+b.x+d.x)/3,cy=(a.y+b.y+d.y)/3,cz=(a.z+b.z+d.z)/3;
    col.setRGB(c.getX(i),c.getY(i),c.getZ(i));
    colors.add(col.getHexString());
    const lum=0.2126*col.r+0.7152*col.g+0.0722*col.b;
    if(cy<yMid){lumLow+=lum;lumLowN++;}
    else{lumHigh+=lum;lumHighN++;}
    if(cy<0&&col.r>=col.g*0.85&&col.g>col.b*1.1)woodyLow++;
    triangles.push({cx,cy,cz,ny:faceN.y,nx:faceN.x,nz:faceN.z,area:crossLen/2});
  }
  return {
    tris:p.count/3,
    minCross,
    totalArea,
    upFacing,
    downFacing,
    uniqueColors:colors.size,
    meanLumLow:lumLow/Math.max(1,lumLowN),
    meanLumHigh:lumHigh/Math.max(1,lumHighN),
    woodyLow,
    box:geometry.boundingBox,
    sphere:geometry.boundingSphere,
    triangles,
  };
}

test('shrub and fern satisfy budgets, finite buffers, bounds and tonal stratification',t=>{
  const sg=plantGeometry(shrub),fg=plantGeometry(fern);
  for(const [name,g] of [['shrub',sg],['fern',fg]]){
    for(const attr of Object.values(g.attributes)){
      assert.ok(attr.array.every(Number.isFinite),name+' has non-finite attribute values');
    }
  }
  const s=triStats(sg),f=triStats(fg);

  // Strict triangle budgets preserving grove.test.mjs contracts
  assert.ok(s.tris>=60&&s.tris<=100,'shrub triangle count '+s.tris);
  assert.ok(f.tris>=60&&f.tris<=95,'fern triangle count '+f.tris);
  assert.ok(s.minCross>1e-4,'shrub degenerate triangle '+s.minCross);
  assert.ok(f.minCross>1e-4,'fern degenerate triangle '+f.minCross);

  // Preserved local bounds compatible with scenery.js clearances and culling
  assert.ok(s.box.min.x>=-0.9&&s.box.max.x<=0.9,'shrub X bounds');
  assert.ok(s.box.min.z>=-0.9&&s.box.max.z<=0.9,'shrub Z bounds');
  assert.ok(s.box.min.y<=-0.9&&s.box.min.y>=-1.02,'shrub root depth '+s.box.min.y);
  assert.ok(s.box.max.y>=0.62&&s.box.max.y<=0.82,'shrub top height '+s.box.max.y);
  assert.ok(s.sphere.radius<=1.15,'shrub bounding sphere radius '+s.sphere.radius);

  assert.ok(f.box.min.x>=-0.7&&f.box.max.x<=0.7,'fern X bounds');
  assert.ok(f.box.min.z>=-0.7&&f.box.max.z<=0.7,'fern Z bounds');
  assert.ok(f.box.min.y<=-0.05&&f.box.min.y>=-0.12,'fern rhizome depth '+f.box.min.y);
  assert.ok(f.box.max.y>=0.38&&f.box.max.y<=0.55,'fern arch height '+f.box.max.y);
  assert.ok(f.sphere.radius<=0.75,'fern bounding sphere radius '+f.sphere.radius);

  // Darker sheltered interiors vs brighter shoots plus woody basal structure
  assert.ok(s.uniqueColors>=20,'shrub color variety '+s.uniqueColors);
  assert.ok(f.uniqueColors>=15,'fern color variety '+f.uniqueColors);
  assert.ok(s.meanLumHigh>s.meanLumLow*1.5,'shrub darker sheltered leaves vs brighter shoots');
  assert.ok(f.meanLumHigh>f.meanLumLow*1.4,'fern darker base vs brighter tips/shoots');
  assert.ok(s.woodyLow>=10,'shrub roots and forked woody stems present');
  assert.ok(f.woodyLow>=2,'fern earthy rhizome base present');

  t.diagnostic(`shrub: ${s.tris} tris, r=${s.sphere.radius.toFixed(3)}, area=${s.totalArea.toFixed(2)}, lum ${s.meanLumLow.toFixed(3)}->${s.meanLumHigh.toFixed(3)}`);
  t.diagnostic(`fern: ${f.tris} tris, r=${f.sphere.radius.toFixed(3)}, area=${f.totalArea.toFixed(2)}, lum ${f.meanLumLow.toFixed(3)}->${f.meanLumHigh.toFixed(3)}`);
  sg.dispose();
  fg.dispose();
});

test('winding is strictly upward on fern and outward/upward on shrub',()=>{
  const sg=plantGeometry(shrub),fg=plantGeometry(fern);
  const s=triStats(sg),f=triStats(fg);

  // Every triangle of the fern rosette faces upward (CCW from above)
  assert.equal(f.downFacing,0,'fern must have zero downward-wound triangles');
  assert.equal(f.upFacing,f.tris);

  // Shrub sprays, branches, roots and upper masses face upward/outward;
  // only the lower sheltered mound undersides below y=0 point downward-outward
  assert.ok(s.upFacing/s.tris>=0.85,'shrub upward ratio '+(s.upFacing/s.tris));
  for(const tri of s.triangles){
    if(tri.cy>0.05)assert.ok(tri.ny>0,'upper shrub triangle inverted at y='+tri.cy.toFixed(3));
    if(tri.ny<=0)assert.ok(tri.cy<0,'downward shrub triangle above center at y='+tri.cy.toFixed(3));
    if(tri.cy<-0.55){
      const dot=tri.nx*(tri.cx+0.03)+tri.ny*(tri.cy+0.80)+tri.nz*(tri.cz-0.02);
      assert.ok(dot>0,'root triangle facing inward');
    }
  }
  sg.dispose();
  fg.dispose();
});

test('shrub silhouette is asymmetric and full across azimuths while fern covers all octants',()=>{
  const sg=plantGeometry(shrub),fg=plantGeometry(fern);
  const sp=sg.attributes.position;
  let minWidth=Infinity,maxWidth=-Infinity,minProj=Infinity;
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4,ca=Math.cos(a),sa=Math.sin(a);
    let u0=Infinity,u1=-Infinity,proj=0;
    for(let i=0;i<sp.count;i+=3){
      const q=[0,1,2].map(j=>[sp.getX(i+j)*ca-sp.getZ(i+j)*sa,sp.getY(i+j)]);
      for(const [u] of q){u0=Math.min(u0,u);u1=Math.max(u1,u);}
      proj+=Math.abs((q[1][0]-q[0][0])*(q[2][1]-q[0][1])-(q[2][0]-q[0][0])*(q[1][1]-q[0][1]))/2;
    }
    minWidth=Math.min(minWidth,u1-u0);
    maxWidth=Math.max(maxWidth,u1-u0);
    minProj=Math.min(minProj,proj);
  }
  assert.ok(maxWidth-minWidth>0.15,'shrub silhouette should be organically asymmetric, not spherical');
  assert.ok(minProj>1.8,'shrub should remain dense at mid-distance from every azimuth: '+minProj);

  // Check fern outer plume coverage across 8 azimuthal octants
  const fp=fg.attributes.position;
  const octants=new Set();
  for(let i=0;i<fp.count;i++){
    const x=fp.getX(i),z=fp.getZ(i);
    if(Math.hypot(x,z)>0.28){
      const ang=(Math.atan2(z,x)+2*Math.PI)%(2*Math.PI);
      octants.add(Math.floor(ang/(Math.PI/4))%8);
    }
  }
  assert.ok(octants.size>=7,'fern rosette should span nearly all octants without bare gaps: '+octants.size);
  sg.dispose();
  fg.dispose();
});

test('ground contact holds across scenery.js bush, tuft and fern placement transforms',()=>{
  const sg=plantGeometry(shrub),fg=plantGeometry(fern);
  const sp=sg.attributes.position,fp=fg.attributes.position;
  const v=new T.Vector3();

  // Bush instances in scenery.js: ly=0.45*size, sx=r*1.1, sy=r*0.85, sz=r*(0.96..1.18), tilted
  for(const r of [0.6,0.72,0.85,0.95]){
    for(const rot of [0,1.2,2.4,3.7,5.1]){
      const m=new T.Matrix4().compose(
        new T.Vector3(0,0.45,0),
        new T.Quaternion().setFromEuler(new T.Euler(0.12*Math.sin(rot),rot,0.16*Math.cos(rot),'YXZ')),
        new T.Vector3(r*1.1,r*0.85,r*1.07),
      );
      let minY=Infinity,maxY=-Infinity;
      for(let i=0;i<sp.count;i++){
        v.fromBufferAttribute(sp,i).applyMatrix4(m);
        minY=Math.min(minY,v.y);
        maxY=Math.max(maxY,v.y);
      }
      assert.ok(minY<=0,`bush floats at r=${r}, rot=${rot}: minY=${minY}`);
      assert.ok(maxY>0.75,`bush too low at r=${r}: maxY=${maxY}`);
    }
  }

  // Tuft instances in scenery.js: ly=0.08*scale, sx=sz=0.42*scale, sy=0.26*scale
  let tuftMinY=Infinity,tuftMaxY=-Infinity,aboveTris=0;
  for(let i=0;i<sp.count;i+=3){
    let above=false;
    for(let k=0;k<3;k++){
      const wy=0.08+0.26*sp.getY(i+k);
      tuftMinY=Math.min(tuftMinY,wy);
      tuftMaxY=Math.max(tuftMaxY,wy);
      if(wy>0)above=true;
    }
    if(above)aboveTris++;
  }
  assert.ok(tuftMinY<0&&tuftMinY>-0.25,'tuft root anchors neatly inside soil/bed: '+tuftMinY);
  assert.ok(tuftMaxY>=0.24&&tuftMaxY<=0.34,'tuft foliage cradles blooms: '+tuftMaxY);
  assert.ok(aboveTris>=sp.count/3*0.75,'most tuft foliage emerges cleanly above ground');

  // Fern instances in scenery.js: ly=-0.025, uniform scale in [0.8, 1.41]
  for(const scale of [0.8,1.1,1.41]){
    let minY=Infinity,tipMinY=Infinity,maxY=-Infinity;
    for(let i=0;i<fp.count;i++){
      const wy=-0.025+scale*fp.getY(i);
      minY=Math.min(minY,wy);
      maxY=Math.max(maxY,wy);
      if(Math.hypot(fp.getX(i),fp.getZ(i))>0.35)tipMinY=Math.min(tipMinY,wy);
    }
    assert.ok(minY<-0.05,`fern rhizome embeds into ground at scale ${scale}: ${minY}`);
    assert.ok(tipMinY>0,`fern outer tips clear flat ground at scale ${scale}: ${tipMinY}`);
    assert.ok(maxY>0.3,`fern arch height visible at scale ${scale}: ${maxY}`);
  }
  sg.dispose();
  fg.dispose();
});

test('shrub and fern generation is deterministic and supports InstancedMesh batching',()=>{
  for(const fn of [shrub,fern]){
    const a=plantGeometry(fn),b=plantGeometry(fn,1.6);
    for(const key of ['position','normal','color']){
      assert.deepEqual(a.attributes[key].array,b.attributes[key].array,fn.name+' '+key+' must be deterministic');
    }
    const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
    const inst=new T.InstancedMesh(a,mat,4);
    const m=new T.Matrix4(),c=new T.Color();
    for(let i=0;i<4;i++){
      m.makeTranslation(i*2,0,-i);
      inst.setMatrixAt(i,m);
      inst.setColorAt(i,c.setHSL(0.28+i*0.02,0.55,0.42));
    }
    inst.instanceMatrix.needsUpdate=true;
    inst.instanceColor.needsUpdate=true;
    inst.computeBoundingSphere();
    assert.ok(Number.isFinite(inst.boundingSphere.radius)&&inst.boundingSphere.radius>0);
    inst.dispose();
    mat.dispose();
    a.dispose();
    b.dispose();
  }
});
