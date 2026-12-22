import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({ resolve(name, ctx, next) {
  return name === 'three' ? { url: vendor, shortCircuit: true } : next(name, ctx);
}});
const [T, { buildWorld, ground }, { campusRoutes }] = await Promise.all([
  import(vendor), import('./world.js'), import('./paths.js'),
]);
hooks.deregister();

const before = JSON.stringify(campusRoutes);
const scene = new T.Scene();
buildWorld(scene);
const mesh = scene.getObjectByName('Visca roads, walks and athletic ovals');
const { attributes, index } = mesh.geometry;
const p = attributes.position;

test('the whole network follows the terrain, including the eastern 64 x 8 m cells', () => {
  assert.equal(JSON.stringify(campusRoutes), before);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  let eastern = 0;
  for (let k = 0; k < index.count; k += 3) {
    a.fromBufferAttribute(p, index.getX(k));
    b.fromBufferAttribute(p, index.getX(k + 1));
    c.fromBufferAttribute(p, index.getX(k + 2));
    const x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    const elevation = (ground(a.x, a.z) + ground(b.x, b.z) + ground(c.x, c.z)) / 3;
    assert.ok((b.z - a.z) * (c.x - a.x) > (b.x - a.x) * (c.z - a.z));
    assert.ok(Math.abs(elevation - ground(x, z)) < .0001, 'terrain cut at ' + [x, z]);
    if (x > 1408) {
      eastern++;
      const lift = (a.y + b.y + c.y) / 3 - elevation;
      assert.ok(lift > .01 && lift < .022);
    }
  }
  assert.ok(eastern > 0);
});

test('the downhill Fastfood walk and asphalt meet at the same height',()=>{
  const [a,b]=campusRoutes.find(r=>r.id==='sm-974-77').pts;
  // Include one metre across the end of the walk, on the carriageway.
  for(let i=0;i<=12;i++){
    const at=a.map((v,k)=>v+(b[k]-v)*i/10);
    assert.deepEqual(hits(...at),[14]);
  }
});

function hits(x, z) {
  const ray = new T.Raycaster(new T.Vector3(x, 1000, z), new T.Vector3(0, -1, 0));
  return ray.intersectObject(mesh).map(h => Math.round((h.point.y - ground(x, z)) * 1000));
}

test('side streets and walks cut the edge stripe, which resumes beyond the opening', () => {
  // Probes on the mapped edge line and 3.5 m along it, in world metres.
  for (const [id, x, z, u, v] of [
    ['sm-193-35', 67.632, -257.038, 65.842, -260.046],
    ['sm-902-0', 307.342, 194.807, 303.955, 193.925],
    ['sm-774-0', 145.754, -101.132, 142.821, -99.223],
    ['r-134861365', 247.944, 206.124, 251.340, 206.973],
  ]) {
    assert.deepEqual(hits(x, z), [14], id);
    assert.deepEqual(hits(u, v), [18, 14], id);
  }
});

test('both divided-highway crossings have white bars on each carriageway',()=>{
  const bars=campusRoutes.filter(r=>/^r-141136742[12]$/.test(r.id));
  assert.equal(bars.length,2);
  let count=0;
  for(let i=0;i<p.count;i++){
    if(Math.abs(p.getX(i))>40||Math.abs(p.getZ(i))>47)continue;
    const lift=p.getY(i)-ground(p.getX(i),p.getZ(i));
    if(Math.abs(lift-.026)>.0001)continue;
    assert.ok(attributes.color.getX(i)>.84&&attributes.color.getY(i)>.8,'white paint wrapped to cyan');
    count++;
  }
  assert.ok(count>90);
  for(const {id,pts:[[x,z],[a,b]]} of bars){
    const len=Math.hypot(a-x,b-z),at=d=>hits(x+(a-x)*d/len,z+(b-z)*d/len);
    for(const n of [1,Math.floor(len/.81)-1]){
      assert.equal(at(n*.81+.2)[0],26,id);
      assert.notEqual(at(n*.81+.65)[0],26,id);
    }
    assert.notEqual(at(8.3)[0],26,'unpainted median');
  }
});

test('one road batch stays within the previous network geometry budget', () => {
  assert.ok(mesh.material.map.generateMipmaps);
  assert.equal(mesh.geometry.groups.length, 0);
  const bytes = Object.values(attributes).reduce((sum, a) => sum + a.array.byteLength, index.array.byteLength);
  assert.ok(bytes <= 13521636);
  assert.ok(index.count / 3 <= 158973);
});
