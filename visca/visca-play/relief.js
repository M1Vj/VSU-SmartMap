import data from './relief-data.js';
import {east,south,needsCenter} from './relief-grid.js';

const bytes=atob(data);
const stride=east.length;
const samples=new Int16Array(stride*south.length);
let k=0;
for(let j=0;j<south.length;j++){
  let h=0;
  for(let i=0;i<stride;i++){
    const code=bytes.charCodeAt(k++);
    h=code?h+code-128:bytes.charCodeAt(k++)*256+bytes.charCodeAt(k++);
    samples[j*stride+i]=h;
  }
}
const centers=new Int16Array(samples.length);
for(let j=1;j<south.length;j++)for(let i=1;i<stride;i++){
  const x=east[i],z=south[j],n=j*stride+i;
  if(!needsCenter(x,z))continue;
  const delta=bytes.charCodeAt(k++)-128;
  if(Math.abs(delta)>=5)centers[n]=Math.round((samples[n-1]+samples[n-stride])/2)+delta;
}
if(k!==bytes.length)throw Error('Invalid terrain data');

function interval(axis,value){
  let low=0,high=axis.length-1;
  while(high-low>1){
    const mid=(low+high)>>1;
    if(axis[mid]<=value)low=mid;
    else high=mid;
  }
  return low;
}

// Use the same diagonal as the terrain renderer. The Earth falls away from
// the local tangent plane by about 126 m at 40 km, important across the sea.
function ordinate(i,j){
  const h=samples[j*stride+i];
  return (h||-4)-(east[i]**2+south[j]**2)/12742000;
}
function midpoint(i,j){
  return centers[j*stride+i]-(((east[i-1]+east[i])/2)**2+((south[j-1]+south[j])/2)**2)/12742000;
}
export function relief(x,z){
  const i=interval(east,x),j=interval(south,z);
  const u=(x-east[i])/(east[i+1]-east[i]),v=(z-south[j])/(south[j+1]-south[j]);
  const b=ordinate(i+1,j),c=ordinate(i,j+1);
  if(centers[(j+1)*stride+i+1]){
    const m=midpoint(i+1,j+1);
    const edge=u>v?b:c;
    return Math.abs(u-v)*edge+(u+v<1
      ?(1-u-v)*ordinate(i,j)+2*Math.min(u,v)*m
      :(u+v-1)*ordinate(i+1,j+1)+2*(1-Math.max(u,v))*m);
  }
  return u+v<=1?ordinate(i,j)*(1-u-v)+b*u+c*v:ordinate(i+1,j+1)*(u+v-1)+b*(1-v)+c*(1-u);
}

// Central mesh boundary axes are multiples of 64 m. Intermediate 8 m
// perimeter samples interpolate the same edge, without a vertical skirt.
export function extendSurface(bounds,positions,colors,uv,indices,tint){
  const [west,north,right,bottom]=bounds;
  const ids=new Int32Array(samples.length).fill(-1);
  function vertex(i,j){
    const n=j*stride+i;
    if(ids[n]!==-1)return ids[n];
    return ids[n]=point(east[i],south[j],ordinate(i,j));
  }
  function point(x,z,y){
    const index=positions.length/3;
    positions.push(x,y,z);
    uv.push(x/9,z/9);
    const color=tint(x,z,y);
    colors.push(color.r,color.g,color.b);
    return index;
  }
  for(let j=1;j<south.length;j++)for(let i=1;i<stride;i++){
    if(east[i-1]>=west&&east[i]<=right&&south[j-1]>=north&&south[j]<=bottom)continue;
    const n=j*stride+i;
    if(!(samples[n]||samples[n-1]||samples[n-stride]||samples[n-stride-1]))continue;
    const a=vertex(i-1,j-1),b=vertex(i,j-1),c=vertex(i-1,j),d=vertex(i,j);
    if(centers[n]){
      const m=point((east[i-1]+east[i])/2,(south[j-1]+south[j])/2,midpoint(i,j));
      indices.push(a,c,m,c,d,m,d,b,m,b,a,m);
    }else indices.push(a,c,b,b,c,d);
  }
}
