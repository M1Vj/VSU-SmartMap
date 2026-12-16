// Offline inventory of actual building dispatch. It deliberately counts
// shared façades separately from the individually authored renderers.
import { registerHooks } from 'node:module';
import { mkdirSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({resolve(id,ctx,next) {
  return id === 'three' ? {url:vendor,shortCircuit:true} : next(id,ctx);
}});
const [T,{buildBuildings},{ground},{structures},{directory,streetView,toMap}] = await Promise.all([
  import('three'),import('./buildings.js'),import('./world.js'),import('./sites.js'),import('./campus.js')
]);
hooks.deregister();
const names=new Map(directory.map(b=>[b.id,b]));
const rows=[],counts={};
const round=x=>Math.round(x*100)/100;
buildBuildings(new T.Scene(),ground,(b,renderer,positions,first)=>{
  const stop=names.get(b.id);
  let high=-Infinity;
  for(let i=first+1;i<positions.length;i+=3)high=Math.max(high,positions[i]);
  assert.ok(Number.isFinite(high),b.id+' has no usable mesh');
  const base=ground(b.cx,b.cz);
  const {lat,lng}=toMap({x:b.cx,z:b.cz});
  // This is a model envelope. It can include roof vents and attached plants.
  rows.push({
    id:b.id, name:stop?.name || b.name || null, renderer,
    center:[b.cx,b.cz], pts:b.pts, lat, lng, sourceLevels:b.levels??null,
    sourceHeight:b.height??null, modelTopAboveCenter:round(high-base),
    streetView:stop?streetView(stop):null, map:'https://www.openstreetmap.org/way/'+b.id.slice(2)
  });
  counts[renderer]=(counts[renderer]??0)+1;
});
assert.equal(rows.length,structures.length);
assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
const pending=rows.filter(r=>r.renderer==='generic');
const summary={total:rows.length,counts,namedGeneric:pending.filter(r=>r.name).length};
const dir=process.argv[2]||'dist';
mkdirSync(dir,{recursive:true});
writeFileSync(join(dir,'sites.json'),JSON.stringify({
  attribution:'© OpenStreetMap contributors, ODbL. Model estimates, not measured heights.',
  summary,rows
},null,2)+'\n');
console.log(summary);
