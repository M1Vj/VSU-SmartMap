import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {overlooks,streetView,toMap} from './campus.js';
import {canStand} from './motion.js';
import {viscaViews,checkViscaCrests} from './ridge-check.mjs';

const vendor=new URL('../campus-3d-command/vendor/three/three.module.min.js',import.meta.url).href;
const hooks=registerHooks({resolve(name,ctx,next){
  return name==='three'?{url:vendor,shortCircuit:true}:next(name,ctx);
}});
const [{ground,buildWorld},T]=await Promise.all([import('./world.js'),import(vendor)]);
hooks.deregister();

// Independent libtiff reads of the unmodified GLO-30 raster. Each row is
// camera x,z,eye and 181 maximum elevation angles in degrees from N to S via E.
// Bilinear WGS84 sampling, every 6 m from 1500 m to <16500 m, curvature
// subtracted before measuring the angle. Exclude buildings and vegetation.
const profiles=[
  [604,134,14.1625,[
    6.304,6.534,6.871,7.147,7.363,7.647,7.934,8.233,8.438,8.389,7.997,7.639,7.52,7.769,7.969,8.361,8.909,9.184,9.503,
    9.747,9.615,9.479,9.502,9.537,9.791,10.147,10.607,10.988,11.03,10.942,11.015,11.22,11.417,10.995,10.227,10.7,10.662,10.672,
    10.42,10.203,10.114,9.73,9.118,8.866,8.98,8.978,8.81,8.769,8.967,9.38,9.114,9.08,9.17,9.417,9.198,9.717,10.002,
    10.32,10.623,11.123,11.85,12.634,13.145,13.296,12.749,12.392,12.635,12.279,12.131,12.004,11.992,11.929,11.713,11.727,11.774,11.596,
    11.331,11.318,10.855,9.765,9.34,9.071,8.615,7.923,7.824,7.808,7.826,7.796,8.273,8.109,7.365,7.401,7.507,7.41,7.264,
    7.134,7.376,7.151,6.877,7.08,7.604,7.57,7.287,6.768,6.532,6.52,6.639,6.938,6.831,6.574,6.358,6.157,5.98,5.732,
    5.828,5.59,5.041,5.136,4.96,4.656,4.433,4.487,4.588,4.337,4.115,3.977,3.671,3.498,3.063,2.751,2.638,2.396,2.298,
    2.169,2.021,1.96,1.781,1.821,1.826,1.787,1.748,1.61,1.566,1.494,1.384,1.236,1.205,1.158,1.122,1.099,1.023,0.913,
    1.002,0.921,0.762,0.769,0.766,0.852,1.02,1.135,1.237,0.997,0.72,0.663,0.762,0.904,1.068,1.017,0.815,0.774,0.974,
    1.253,1.367,1.4,1.422,1.561,1.52,1.529,1.506,1.435,1.49,
  ]],
  [50,20,11.9975,[
    4.621,5.032,5.51,5.862,5.662,6.107,6.455,6.66,6.718,6.809,6.805,6.884,6.888,6.719,6.561,6.538,6.846,7.156,7.388,
    7.651,8.322,8.873,9.093,9.432,9.633,9.392,9.348,9.342,9.394,9.602,9.74,10.232,10.702,10.728,10.631,10.696,10.895,11.01,
    10.546,9.746,10.015,10.298,10.247,9.955,9.787,9.586,9,8.509,8.376,8.298,8.305,8.257,8.309,8.392,8.412,8.38,8.415,
    8.544,8.699,9.038,8.902,9.473,9.713,10.11,10.741,11.273,11.997,12.158,11.54,11.326,11.499,11.181,10.978,10.969,10.899,10.672,
    10.718,10.783,10.364,10.314,10.077,9.133,8.606,8.255,7.733,7.192,7.176,7.102,6.918,6.887,7.422,6.808,6.441,6.292,6.473,
    6.595,6.672,6.709,6.444,6.255,6.723,6.86,6.609,6.08,5.952,5.823,5.846,5.822,5.267,5.387,4.807,4.667,5.215,5.388,
    5.274,4.609,4.541,4.411,3.883,4.008,3.797,3.882,3.686,3.451,3.206,2.837,2.808,2.827,2.578,2.497,2.28,2.106,1.81,
    1.69,1.658,1.631,1.561,1.459,1.449,1.316,1.158,1.106,0.988,0.977,0.986,0.797,0.721,0.686,0.719,0.78,0.718,0.623,
    0.604,0.682,0.64,0.673,0.833,1.011,1.115,1.1,0.42,0.573,0.689,0.893,1.1,1.056,0.626,0.719,0.88,1.009,1.237,
    1.326,1.323,1.552,1.515,1.506,1.526,1.418,1.474,1.373,1.262,
  ]],
  [-551,-53,2.43648,[
    3.566,3.646,4.006,4.611,4.994,5.545,5.899,5.53,5.88,6.266,6.638,6.708,6.802,6.855,6.839,6.938,6.876,6.646,6.567,
    6.208,6.525,6.623,6.725,6.679,7.011,8.169,8.717,8.931,9.262,9.441,9.129,9.134,9.071,9.18,9.239,9.331,9.921,10.332,
    10.349,10.189,10.34,10.581,10.383,9.689,9.301,9.57,9.685,9.633,9.287,9.158,8.661,8.135,7.926,7.845,7.843,7.772,7.842,
    7.878,7.858,7.902,7.921,8.014,8.175,8.363,8.31,8.87,9.217,9.542,10.15,10.928,11.157,10.537,10.449,10.335,10.122,10.054,
    10.012,9.831,9.827,9.881,9.489,9.487,8.957,8.07,7.621,7.266,6.664,6.639,6.473,6.225,6.378,6.61,6.001,5.916,5.92,
    6.119,6.189,6.24,5.97,5.807,6.308,6.148,5.861,5.479,5.42,5.374,5.403,4.884,4.763,4.404,4.449,5.04,4.942,4.926,
    4.298,4.341,3.754,3.604,3.519,3.474,3.73,3.109,2.695,2.623,2.626,2.781,2.673,2.587,2.312,2.128,1.981,1.676,1.498,
    1.418,1.368,1.25,1.012,1.13,1.05,0.971,1.009,0.893,0.718,0.718,0.701,0.676,0.652,0.655,0.774,0.644,0.641,0.672,
    0.652,0.679,0.773,0.945,0.888,0.732,0.482,0.487,0.705,0.913,1.117,0.934,0.638,0.774,0.896,0.983,1.142,1.186,1.307,
    1.514,1.534,1.507,1.519,1.457,1.511,1.388,1.263,0.982,0.745,
  ]],
];

test('notch between the two visible crests survives mesh simplification at all three cameras',t=>{
  for(const v of Object.values(viscaViews)){
    const [x,,z]=v.eye,h=ground(x,z)+1.67;
    const score=checkViscaCrests(v,bearing=>{
      let rise=-Infinity;
      const rad=bearing*Math.PI/180,dx=Math.sin(rad),dz=-Math.cos(rad);
      for(let d=1500;d<16500;d+=4)rise=Math.max(rise,(ground(x+d*dx,z+d*dz)-h)/d);
      return Math.atan(rise)*180/Math.PI;
    });
    t.diagnostic(JSON.stringify(score));
    assert.equal(score.pass,true);
    assert.equal(checkViscaCrests(v,()=>10).pass,false);
  }
});

test('Mt. Pangasugan cameras preserve true bearings and regional profiles',t=>{
  assert.ok(Math.abs(toMap({x:100,z:0}).lng-124.79285434)<1e-7);
  assert.ok(Math.abs(toMap({x:0,z:-100}).lat-10.74528437)<1e-7);
  for(const [i,[x,z,eye,source]] of profiles.entries()){
    const p=streetView(overlooks[i]);
    assert.deepEqual([p.x,p.z],[x,z]);
    assert.ok(canStand(x,z));
    assert.ok(Math.abs(ground(x,z)+1.67-eye)<.001);
    const az=Math.atan2(p.tx-x,z-p.tz)*180/Math.PI;
    assert.ok(Math.abs(az-[63,67,70][i])<.6);
    assert.equal(source.length,181);
    const errors=source.map((expected,bearing)=>{
      const rad=bearing*Math.PI/180,dx=Math.sin(rad),dz=-Math.cos(rad);
      let rise=-Infinity;
      for(let d=1500;d<16500;d+=6)rise=Math.max(rise,(ground(x+d*dx,z+d*dz)-eye)/d);
      return Math.abs(Math.atan(rise)*180/Math.PI-expected);
    }).sort((a,b)=>a-b);
    const mean=errors.reduce((a,b)=>a+b)/errors.length;
    t.diagnostic(JSON.stringify({view:overlooks[i].name,az,mean,p95:errors[171],max:errors.at(-1)}));
    assert.ok(mean<.05&&errors[171]<.15&&errors.at(-1)<.3);
  }
});

// VSU photo, 2486 x 1368. The pose is a fit to a single photograph, not
// geotagged ground truth. Fit even samples only, test the odd samples.
test('the Beach Garden skyline agrees with held-out points on the photographed ridge',t=>{
  const outline=[[0,756],[118,773],[222,760],[314,790],[408,797],[530,850],[650,904],[738,923],[835,925],[942,873],[1024,838],[1064,855],[1142,821],[1211,814],[1265,839],[1320,802],[1375,773],[1449,784],[1495,781],[1548,811],[1850,848],[1960,876],[2050,910],[2145,962],[2218,984],[2261,992],[2320,977],[2382,957],[2475,983]];
  function compare(first,step,f,yaw,tilt,rotation){
  const rad=Math.PI/180,roll=rotation*rad,pitch=tilt*rad;
  const eye=ground(-551,-53)+1.67;
  const errors=[];
  for(let i=first;i<outline.length;i+=step){
    const [u,v]=outline[i],x=(u-1243)/f,y=(684-v)/f;
    const e=x*Math.cos(roll)-y*Math.sin(roll),up=x*Math.sin(roll)+y*Math.cos(roll);
    const n=Math.cos(pitch)-up*Math.sin(pitch);
    const az=yaw*rad+Math.atan2(e,n);
    const angle=Math.atan2(up*Math.cos(pitch)+Math.sin(pitch),Math.hypot(e,n));
    let rise=-Infinity;
    for(let d=1000;d<21000;d+=8){
      const h=ground(-551+d*Math.sin(az),-53-d*Math.cos(az));
      rise=Math.max(rise,(h-eye)/d);
    }
    errors.push((Math.atan(rise)-angle)/rad);
  }
  const rms=Math.sqrt(errors.reduce((sum,x)=>sum+x*x,0)/errors.length);
  t.diagnostic(JSON.stringify({samples:errors.length,rms,max:Math.max(...errors.map(Math.abs))}));
  assert.ok(rms<.65);
  }
  compare(1,2,2884.78,66.68,12.31,2.03);
  compare(0,1,2702.05,67.49,12.51,1.14);
});

test('rendered land follows the elevation sampler across the highland seam and steep faces',()=>{
  const scene=new T.Scene();
  buildWorld(scene);
  const {index,attributes:{position:p}}=scene.getObjectByName('Visca hillside and beach').geometry;
  let tested=0;
  for(let n=0;n<index.count;n+=3){
    const a=index.getX(n),b=index.getX(n+1),c=index.getX(n+2);
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
    const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
    const h=(p.getY(a)+p.getY(b)+p.getY(c))/3;
    assert.ok(Math.abs(ground(x,z)-h)<.001,'detached terrain at '+x+','+z);
    if(x>3000&&h>900)tested++;
  }
  assert.ok(tested>500);
});
