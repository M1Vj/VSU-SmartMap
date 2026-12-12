// Sample the near summit and notch at 32 m, close to GLO-30's native
// spacing. Retain shared 64 m vertices around the local game mesh.
function halfAxis(limit, fine){
  const result=[];
  for(let d=0;d<limit;){
    d+=d<fine?64:d<12288?128:d<20480?256:512;
    result.push(d);
  }
  return result;
}
const negative=a=>a.reverse().map(x=>-x);
export function needsCenter(x,z){
  return x>=0&&x<=9984&&z> -9984&&z<=9984&&(x>2432||Math.abs(z-32)>=1920);
}
function refine(axis,lo,hi){
  return axis.flatMap(x=>x>lo&&x<=hi?[x-32,x]:[x]);
}
export const east=[...negative(halfAxis(65536,2560)),0,...refine(halfAxis(20480,9984),4032,5952)];
export const south=[...negative(refine(halfAxis(24576,9984),1920,2944)),0,...halfAxis(24576,9984)];
