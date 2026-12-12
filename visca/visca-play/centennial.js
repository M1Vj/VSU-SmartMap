import * as T from 'three';

// Coordinates face the mountain. Local +z points back to the highway.
// Proportions reconstructed from VSU_main_gate_2025.JPG, not as-built dimensions.
export function buildEntrance({ground:local,box,orb,part,W,mat}){
  const tube=new T.CylinderGeometry(1,1,1,8);
  const up=new T.Vector3(0,1,0),unit=new T.BoxGeometry();
  const rod=(color,a,b,r)=>{
    const start=new T.Vector3(...a),v=new T.Vector3(...b).sub(start);
    const length=v.length();
    const m=new T.Matrix4().compose(start.addScaledVector(v,.5),
      new T.Quaternion().setFromUnitVectors(up,v.normalize()),new T.Vector3(r,length,r));
    part(color,tube,W(m));
  };
  // The caller supplies height relative to the arch in the same local frame.
  // The entrance apron meets the loop at an angle. Sample its crown in small
  // cells rather than extruding a level pad into the uphill lane.
  const slab=(a,b,c,d,tint,lift)=>{
    const pts=[],indices=[];
    const nx=Math.ceil(Math.max(...[b[0]-a[0],c[0]-d[0]].map(Math.abs))/.55);
    const nz=Math.ceil(Math.abs(a[1]-d[1])/.55);
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const x=T.MathUtils.lerp(T.MathUtils.lerp(a[0],b[0],i/nx),T.MathUtils.lerp(d[0],c[0],i/nx),j/nz);
      const z=T.MathUtils.lerp(a[1],d[1],j/nz),k=pts.length/3;
      pts.push(x,local(x,z)+lift,z);
      if(i&&j)indices.push(k-nx-2,k-1,k-nx-1,k-nx-1,k-1,k);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pts,3));g.setIndex(indices);g.computeVertexNormals();
    part(tint,g,W(new T.Matrix4()));
  };
  function path(left,right,endLeft,endRight,from,to,tint,y){
    slab([left,from],[right,from],[endRight,to],[endLeft,to],tint,y);
  }
  // Pairs of solar-powered lanterns and their faceted bronze cages.
  function light(x,z,h){
    const y=local(x,z),top=y+h;
    box('iron',x,y+.14,z,.22,.35,.22);
    rod('iron',[x,y,z],[x,top,z],.043);
    rod('iron',[x-.43,top-.35,z],[x+.43,top-.35,z],.024);
    part('iron',unit,W(mat(x,top,z,0,.79,.065,.53,.38)));
    for(let i=-2;i<=2;i++)
      part('cell',unit,W(mat(x+i*.147,top+.036,z+.014,0,.137,.015,.49,.38)));
    for(const side of [-1,1]){
      const u=x+side*.39;
      rod('iron',[x,top-.66,z],[u,top-.35,z],.018);
      box('iron',u,top-.43,z,.27,.06,.24);
      box('glasslight',u,top-.605,z,.182,.30,.18);
      box('iron',u,top-.78,z,.21,.05,.21);
      orb('iron',u,top-.83,z,.043);
      for(const dx of [-.095,.095])for(const dz of [-.095,.095])
        box('iron',u+dx,top-.6,z+dz,.015,.35,.015);
    }
  }
  const bush=new T.DodecahedronGeometry(1,0);
  const bead=new T.IcosahedronGeometry(1);
  const leaf=new T.OctahedronGeometry(1);
  let seed=245;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  function hedge(x,z,r,h){
    const y=local(x,z);
    for(let i=0;i<5;i++){
      const a=i*2.4;
      part(i===0?'juniper':i%2?'hedge':'myrtle',bush,
        W(mat(x+Math.sin(a)*r*.41,y+h*(i===0?.26:.5),z+Math.cos(a)*r*.36,a,
          r*.72,h*(i===0?.65:.49),r*.67)));
    }
    for(let i=0;i<9;i++){
      const a=random()*6.28, height=.46+random()*.48;
      const radial=Math.sqrt(1-(height-.4)**2*2.3);
      part(i%4?'ixora':'red',bead,W(mat(x+Math.sin(a)*r*.90*radial,y+h*height,z+Math.cos(a)*r*.88*radial,0,.057,.049,.053)));
    }
  }
  function flax(x,z,h){
    const y=local(x,z);
    for(let i=0;i<11;i++){
      const tilt=.18+random(),s=h*(.52+.48*random());
      part(['flax','leaf','lemon'][i%3],leaf,W(mat(x,y+.22*s,z,i*2.4,.072,s*.62,.032,tilt)));
    }
  }
  // Form the two driveways before adding the low green island, keeping the
  // pedestrian arches and the Bell Dash finish unobstructed.
  for(const sign of [-1,1]){
    const pave=(l,r,a,b,z,end,key,h)=>sign<0?path(-r,-l,-b,-a,z,end,key,h):path(l,r,a,b,z,end,key,h);
    pave(2.08,7.8,2.05,7.8,-3.5,1,'drive',.058);
    pave(2.05,7.8,2.12,8.1,1,4.5,'drive',.058);
    pave(7.8,9.88,7.8,9.88,-4,3.9,'joint',.063);
    pave(2.12,8.1,2.45,8.85,4.5,9,'drive',.056);
    pave(2.05,2.21,2.44,2.59,1,9,'white',.069);
    pave(7.60,7.78,8.69,8.85,1,9,'white',.069);
    pave(7.9,9.85,8.98,10.9,3.91,9,'sandstone',.085);
    for(let j=0;j<7;j++){
      const z=1.15+j*.64;
      box('trim',sign*2,local(sign*2,z)+.102,z,.2,.19,.635);
    }
    if(sign>0){
      // Segmented crossing links the path on the lawn to the side opening.
      path(8.72,11.07,5.75,8.1,8.98,14.02,'joint',.072);
      for(let k=0;k<8;k++){
        const a=k/8,b=(k+.67)/8;
        path(8.72-2.97*a,11.07-2.97*a,8.72-2.97*b,11.07-2.97*b,9+a*5,9+b*5,'white',.084);
      }
      for(let j=0;j<16;j++){
        const z=14+j*.8,u=1-j/16,v=u-1/16;
        path(6.92*u-1.17,6.92*u+1.17,6.92*v-1.17,6.92*v+1.17,z,z+.78,'sandstone',.055);
      }
    }
    for(let j=0;j<5;j++){
      const z=-4+j*1.58;
      pave(7.89,9.76,7.89,9.76,z+.02,z+1.56,'sandstone',.071);
    }
    for(const x of [2.28,7.52]){
      // The iron leaves fold inward alongside the lane.
      const u=sign*x;
      for(let i=0;i<=16;i++){
        const z=-i*.173,top=2.67+.34*Math.cos(i*.19635);
        const base=local(u,z)+.13;
        box('iron',u,base+top/2,z,.034,top,.034);
        part('brass',leaf,W(mat(u,base+top+.076,z,0,.058,.14,.058)));
        if(i<16)rod('iron',[u,base+top-.17,z],[u,base+top-.17-.067*Math.sin((i+.5)*.19635),z-.173],.022);
      }
      for(const height of [.29,.92,1.05,2.43])box('iron',u,height,-1.385,.069,.052,2.8);
      for(let i=0;i<8;i++)for(const angle of [-.47,.47])
        part('iron',unit,W(mat(u,.614,-.172-i*.346,0,.033,.743,.034,angle)));
    }
    for(const h of [5.34,5.54,5.62])box(h===5.34?'trim':'white',sign*5,h,0,5.95,.067,.62);
    for(const x of [7.78,9.85]){
      const top=(x<8?5.45:4.47);
      box('white',sign*x,top+.13,0,.46,.073,.58);
      orb('cream',sign*x,top+.53,0,.085,.09,.085);
    }
    for(let i=0;i<7;i++){
      const z=-6-i*7.5;
      const x=sign*(1.7+Math.min(i,4)*.93);
      if(i||sign>0)light(x,z,3.42);
    }
    // Only the short return visible in VSU's Pasko 2022 entrance photo.
    for(let k=0;k<2;k++){
      const cx=sign*(14.55+2.2*k),z=-1,h=local(cx,z);
      box('plaster',cx,h+.13,z,2.2,.55,.27);
      box('white',cx,h+.41,z,2.2,.08,.31);
      for(const y of [.55,1.38])box('iron',cx,h+y,z,2.2,.044,.044);
      for(let j=-5;j<=5;j++)box('iron',cx+j*.18,h+1,z,.033,1.12,.033);
      const u=cx+sign*1.1;
      box('plaster',u,h+.78,z,.28,1.81,.3);
      box('white',u,h+1.72,z,.39,.09,.41);
    }
    // Raised circular planting under the reliefs, with a low groundcover band.
    for(let j=0;j<8;j++){
      const x=sign*(10.64+j*.49),z=1.88+.3*Math.sin(j*.55);
      hedge(x,z,.46,.60+.31*Math.sin(j*.45));
      flax(x,z+.46,.66);
    }
    const x=sign*12.2;
    for(let j=0;j<28;j++){
      const a=(j+.5)*Math.PI/14, r=1.5;
      part('trim',unit,W(mat(x+r*Math.sin(a),local(x,0)+1.82,r*Math.cos(a),a,.332,.16,.088)));
    }
    // The relief itself is modelled in frontages.js. Keep the curved foliage bands.
    const y=local(x,0);
    function surface(dx){return Math.sqrt(1.415**2-dx**2)}
    for(let j=0;j<4;j++)for(let i=-6;i<=6;i++){
      const dx=i*.19,level=y+2.28+j*1.64+.14*Math.sin(i*.72+j);
      const tilt=Math.asin(dx/1.42);
      part('plaster',bush,W(mat(x+dx,level,surface(dx),tilt,.155,.104,.098,0,.24)));
      part('white',bush,W(mat(x+dx,level+.135,surface(dx),tilt,.155,.104,.11,0,-.22)));
    }
    for(const dx of [-.84,.85]){
      const yy=y+(dx*sign>0?3.7:6.94),z=surface(dx);
      rod('plaster',[x+dx,yy-.92,z],[x+dx*.85,yy,z+.15],.085);
      for(let i=0;i<9;i++){
        const a=i*.68-.94;
        part('white',bush,W(mat(x+dx*.85+.34*Math.sin(a),yy+.32*Math.cos(a),z+.15-.22*Math.sin(a)*dx,
          Math.asin(dx/1.415),.086,.409,.1,0,-a)));
      }
    }
    for(let j=0;j<6;j++){
      const xx=sign*(1.36+j*.139);
      flax(xx,4.47+Math.sin(j*.56)*.15,.52);
    }
    hedge(sign*1.74,3.02,.61,1.13);
    hedge(sign*1.59,1.87,.56,.73);
    for(let i=0;i<8;i++)hedge(sign*1.58,-1.8-i*.51,.44,.58);
  }
  path(-1.95,1.95,-2.02,2.02,.8,4.48,'juniper',.072);
  path(-2.02,2.02,-1.87,1.87,4.48,7.15,'myrtle',.084);
  path(-1.87,1.87,-1.32,1.32,7.15,7.76,'juniper',.085);
  for(let i=-8;i<=8;i++){
    const x=i*.19,z=6.86-.28*x*x;
    flax(x,z-.53,.48);
    hedge(x,z,.42,.61);
    flax(x,z+.44,.24);
  }
  light(.69,1.78,3.11);
  for(let i=-7;i<=7;i++){
    const x=i*.238;
    hedge(x,4.88-i*i*.004,.29,.39);
    flax(x,5.19-i*i*.005,.31);
    hedge(x,5.33-i*i*.004,.18,.19);
  }
}
