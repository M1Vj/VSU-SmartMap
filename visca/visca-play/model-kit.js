import {Vector3} from 'three';

// Procedural architecture is drawn in a street-facing coordinate system.
// Local X goes right along the facade, Y rises from grade, Z points outside.
// Emit directly into the campus block, including the backs of thin sheets.
export function modelKit(block, point){
  function emit(color,...corners){
    block.face(color,...corners.map(p=>point(...p)));
  }
  function face(color,...corners){
    emit(color,...corners);
    emit(color,...corners.reverse());
  }
  // Opaque roofing, however blue. face() may shade the same tint as a window.
  function sheet(color,...corners){
    const draw=(block.sheet??block.face).bind(block),placed=corners.map(p=>point(...p));
    draw(color,...placed);
    draw(color,...placed.reverse());
  }
  function prism(color,a,b){
    emit(color,...a.slice().reverse());
    emit(color,...b);
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length;
      emit(color,a[i],a[j],b[j],b[i]);
    }
  }
  function box(color,x,y,z,w,h,d){
    const end=t=>[[x-w/2,y-h/2,t],[x+w/2,y-h/2,t],[x+w/2,y+h/2,t],[x-w/2,y+h/2,t]];
    prism(color,end(z-d/2),end(z+d/2));
  }
  function beam(color,a,b,size){
    const v=new Vector3().fromArray(b).sub(new Vector3().fromArray(a)).normalize();
    const u=new Vector3(...(Math.abs(v.y)>.95?[1,0,0]:[0,1,0])).cross(v).normalize();
    const w=new Vector3().crossVectors(v,u);
    const end=p=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
      new Vector3().fromArray(p).addScaledVector(u,i*size/2).addScaledVector(w,j*size/2).toArray());
    prism(color,end(a),end(b));
  }
  function cyl(color,x,y,z,r,h){
    const end=t=>Array.from({length:16},(_,i)=>[x+r*Math.cos(i*Math.PI/8),t,z-r*Math.sin(i*Math.PI/8)]);
    prism(color,end(y-h/2),end(y+h/2));
  }
  return {box,beam,face,sheet,cyl};
}

export function frontage(block,a,b,base,width=a.distanceTo(b),offset=0){
  const mid=a.clone().lerp(b,.5),v=a.clone().sub(b).normalize(),scale=a.distanceTo(b)/width;
  return modelKit(block,(x,y,z)=>[mid.x+v.x*x*scale-v.y*(z+offset),base+y,mid.y+v.y*x*scale+v.x*(z+offset)]);
}
