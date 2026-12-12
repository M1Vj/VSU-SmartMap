import * as THREE from 'three';
import { VSU_LANDMARKS, VSU_BUILDINGS } from '../campus-3d-command/vsu_campus_data.js';

const { sin, cos, PI } = Math;
const stone = [0xb59d79, 0xc0a989, 0xab9677, 0xbda582];
const lawn = [0x8fb847, 0x96bc50, 0x87ad43];
const dark = 0x71614e;

// Local +Z runs downhill from the portico. The official IAO_Web_5 view
// supplies the planting and stair pattern, not surveyed terrace heights.
export function buildTerraces(scene, ground) {
  const admin = VSU_LANDMARKS.find(p => p.id === 'admin-building');
  const truth = VSU_LANDMARKS.find(p => p.id === 'search-for-truth');
  const stage = VSU_BUILDINGS.find(p => p.id === 'b-1169244756');
  const ring = admin.pts.map(p => new THREE.Vector2(...p));
  if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
  const origin = ring[16].clone().lerp(ring[17], 0.5);
  const axis = ring[16].clone().sub(ring[17]).normalize();
  const depth = (x, z) => (z - origin.y) * axis.x - (x - origin.x) * axis.y;
  const grade = (x, z) => ground(origin.x + x * axis.x - z * axis.y, origin.y + x * axis.y + z * axis.x);
  const at = (x, z, lift) => [x, grade(x, z) + lift, z];
  const lower = ([x, , z]) => at(x, z, -0.08);
  const positions = [], colors = [], indices = [], tint = new THREE.Color();
  function face(color, ...points) {
    const first = positions.length / 3;
    tint.set(color);
    for (const p of points) {
      positions.push(...p);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (let i = 2; i < points.length; i++) indices.push(first, first + i - 1, first + i);
  }
  function edge(a, b, color = dark) {
    face(color, a, b, lower(b), lower(a));
  }

  // Extend the 7.2 m portico stair down to the near kerb. Keep the
  // surveyed crossfall so feet stay close to the treads on both sides.
  const landing = grade(0, 0) + 0.26;
  function stairs(center, half, start, end, count, cheeks) {
    for (let i = 0; i < count; i++) {
      const z = start + (end - start) * i / count, next = start + (end - start) * (i + 1) / count;
      function tread(l, r, h, color) {
        // Match the flat first riser inside the building's collision margin.
        const p = (x, d) => [x, !i && cheeks ? landing + h - 0.055 : grade(x, z) + h, d];
        const a = p(l, z), b = p(r, z), c = p(r, next), d = p(l, next);
        face(color, a, b, c, d);
        edge(d, c, 0x8a714e);
        if (h > 0.2 || !cheeks) {
          edge(a, d);
          edge(b, c);
        }
        if (!i) edge(a, b);
      }
      tread(center - half, center + half, 0.055, stone[i % 4]);
      if (cheeks) for (const sign of [-1, 1]) {
        tread(center + half * sign, center + (half + 0.5) * sign, 0.34, 0xd8c7a5);
      }
    }
  }
  stairs(0, 3.6, 0.005, 9.8, 20, true);
  for (const sign of [-1, 1]) {
    // Taper the lawns against the two swept gallery fronts.
    for (let i = 0; i < 10; i++) {
      const strip = (z, outer) => at(sign * (outer ? 8.6 + 0.88 * z : 4.1), z, outer ? 0.03 : 0.12);
      const z = Math.max(0.005, 0.98 * i), next = 0.98 * (i + 1);
      const a = strip(z, false), b = strip(z, true), c = strip(next, true);
      face(lawn[i % 2], a, b, c, strip(next, false));
      if (!i) edge(a, b);
      edge(b, c);
      if (i === 9) edge(strip(next, false), strip(next, true));
    }
  }

  // Keep the monument on its mapped pin. The game stamp is down the steps.
  const mx = (truth.x - origin.x) * axis.x + (truth.z - origin.y) * axis.y;
  const mz = depth(truth.x, truth.z);
  const centerZ = depth(stage.cx, stage.cz);
  const outer = centerZ - mz - 5.6;
  const polar = (a, r, h) => at(mx + r * sin(a), centerZ - r * cos(a), h);
  // Grass falls gently from a flush back seam to a weathered coping.
  // Three radial passages have a constant clear width even at the foot.
  const aisles = [-0.71, 0, 0.71];
  const breaks = [-1.12, ...aisles, 1.12];
  for (let row = 0; row < 12; row++) {
    const back = outer - 2.4 * row, front = back - 2.4;
    for (let j = 0; j < 4; j++) {
      const n = Math.ceil((breaks[j + 1] - breaks[j]) * back / 1.45);
      const point = (i, r, h) => {
        const a = breaks[j] + (j ? 1.1 / r : 0);
        const b = breaks[j + 1] - (j < 3 ? 1.1 / r : 0);
        return polar(a + (b - a) * i / n, r, h);
      };
      for (let i = 0; i < n; i++) {
        const a = point(i, back, 0.035), b = point(i + 1, back, 0.035);
        const c = point(i + 1, front + 0.38, 0.16), d = point(i, front + 0.38, 0.16);
        const e = point(i, front, 0.21), f = point(i + 1, front, 0.21);
        face(lawn[row % 3], a, b, c, d);
        face(stone[(i + row) % 4], d, c, f, e);
        edge(e, f, i % 3 ? dark : 0x827158);
        if (!row) edge(a, b);
        if (!i) { edge(a, d); edge(d, e); }
        if (i === n - 1) { edge(b, c); edge(c, f); }
      }
    }
    for (const a of aisles) {
      for (let k = 0; k < 4; k++) {
        const r = back - 0.6 * k;
        const side = (sign, radius, lift) => polar(a + sign * 1.1 / radius, radius, lift);
        const l = side(-1, r - 0.6, 0.177), h = side(1, r - 0.6, 0.177);
        face(stone[(k + 1) % 4], side(-1, r, 0.045), side(1, r, 0.045), h, l);
        face(0xf1d9a3,side(-1,r-.51,.164),side(1,r-.51,.164),h,l);
        edge(l, h,0x705035);
      }
    }
  }

  const step=(s,r)=>polar(s*2.25/r,r,.13);
  face(0xd9c69b,step(-1,outer),step(1,outer),step(1,outer+2.35),step(-1,outer+2.35));
  edge(step(-1,outer),step(1,outer));
  // Two short flights split around the memorial lawn before rejoining.
  for (const sign of [-1, 1]) stairs(mx + sign * 4.7, 1.1, mz + 2.9, mz + 4.4, 4, false);
  for (let i = -12; i < 12; i++) {
    const p = (k, r) => polar(k * 0.04, r, 0.06);
    const a = p(i, outer), b = p(i + 1, outer), c = p(i + 1, outer + 1.3), d = p(i, outer + 1.3);
    face(stone[(i + 12) % 4], a, b, c, d);
    edge(c, d);
    if (i === -12) edge(a, d);
    if (i === 11) edge(b, c);
  }

  // Tapered sections share a single batch with the masonry and planting.
  function span(color, a, b, r, end = r, sides = 8) {
    const dir = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)).normalize();
    const u = new THREE.Vector3(0, 0, 1).cross(dir).normalize();
    const v = dir.clone().cross(u);
    const rim = (p, radius, i) => {
      const t = i * 2 * PI / sides;
      return p.map((n, k) => n + radius * (cos(t) * u.getComponent(k) + sin(t) * v.getComponent(k)));
    };
    for (let i = 0; i < sides; i++) {
      const l = rim(a, r, i), h = rim(a, r, i + 1);
      if (end) face(color, l, h, rim(b, end, i + 1), rim(b, end, i));
      else face(color, l, h, b);
    }
  }
  function profile(x, y, z, sections, color) {
    for (let i = 1; i < sections.length; i++) {
      const [low, r] = sections[i - 1], [high, top, shade] = sections[i];
      span(shade ?? color, [x, y + low, z], [x, y + high, z], r, top);
    }
  }
  const base = grade(mx, mz);
  function plinth(w, d, low, high, color) {
    const corners = y => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => [mx + x, base + y, mz + z]);
    const bottom = corners(low), top = corners(high);
    face(color, ...top);
    for (let i = 0; i < 4; i++) face(color, top[i], top[(i + 1) % 4], bottom[(i + 1) % 4], bottom[i]);
  }
  plinth(1.44, 1.03, -0.28, 0.24, 0x8a8068);
  plinth(1.36, 0.89, 0.24, 0.42, 0x58594f);
  plinth(1.17, 0.72, 0.42, 1.45, 0x354141);
  plinth(1.27, 0.82, 1.45, 1.59, 0x65665a);
  const bronze = 0x495447, patina = 0x637a64, gold = 0xd2983c;
  const statue = (x, y, z) => [mx + x, base + 1.59 + y, mz + z];
  const plaque = (w, h, d) => face(d > 0.73 ? 0x483e2b : gold,
    statue(-w, -0.65 - h, d), statue(w, -0.65 - h, d), statue(w, -0.65 + h, d), statue(-w, -0.65 + h, d));
  plaque(0.73, 0.32, 0.73);
  plaque(0.67, 0.26, 0.74);
  // Striding pair with joined shoulders, a lifted torch and a free arm.
  for (const sign of [-1, 1]) {
    const tall = sign > 0, scale = tall ? 1 : 0.91;
    const p = (x, y, z) => statue(sign * (0.46 + x * scale), y * scale, z * scale);
    const limb = (a, b, r, end) => span(bronze, a, b, r * scale, end * scale);
    for (const foot of [-1, 1]) {
      const knee = p(0.25 * foot, 1.02, 0.25 * foot + 0.09);
      const ankle = p(0.37 * foot, 0.14, 0.4 * foot);
      limb(p(0.15 * foot, 1.91, 0), knee, 0.2, 0.135);
      limb(knee, ankle, 0.15, 0.095);
      limb(ankle, p(0.39 * foot, 0.095, 0.4 * foot + 0.26), 0.14, 0.095);
    }
    limb(p(0, 1.66, 0), p(-0.035, 2.22, 0), 0.34, 0.25);
    limb(p(-0.035, 2.22, 0), p(-0.04, 3.04, 0.09), 0.25, 0.415);
    limb(p(-0.04, 3.04, 0.09), p(-0.04, 3.38, 0.13), 0.41, 0.13);
    profile(...p(-0.04, 3.35, 0.16), [[-0.04, 0.12], [0.2, 0.24], [0.44, 0.23], [0.54, 0, patina]], bronze);
    limb(p(-0.04, 3.59, 0.35), p(-0.04, 3.54, 0.46), 0.075, 0);
    limb(p(-0.28, 3.04, 0.04), p(-0.95, tall ? 2.82 : 3.29, -0.13), 0.145, 0.105);
    const elbow = tall ? p(0.53, 3.75, 0.14) : p(0.79, 2.73, 0.09);
    const hand = tall ? p(0.67, 4.48, 0.24) : p(0.94, 2.12, 0.43);
    limb(p(0.26, 3.04, 0.09), elbow, 0.165, 0.11);
    limb(elbow, hand, 0.12, 0.09);
    profile(...hand, [[-0.12, 0.09], [0.06, 0.13], [0.18, 0]], patina);
    if (tall) profile(...hand, [[-0.28, 0.05], [0.43, 0.08], [0.66, 0.24], [0.73, 0.24],
      [0.95, 0.17, 0xffbc32], [1.38, 0, 0xffdb63]], gold);
  }

  for (const side of [-1,1]) for(let i=0;i<33;i++){
    const x=side*(4.49+.17*sin(i*12.7)),z=.41+i*.276,y=grade(x,z);
    profile(x,y,z,[[0,.29],[.48,.37],[.72,.17],[.83,0]],0x57832d);
    for(let n=0;n<4;n++){
      const dx=x+.22*cos(n*2.4+i),dz=z+.21*sin(n*2.4+i);
      profile(dx,y+.65+.13*cos(i+n),dz,[[0,.044],[.11,.123],[.135,0,0xff9f0b]],0xffde14);
    }
  }
  function palm(x, z, height, radius) {
    const y = grade(x, z);
    profile(x, y, z, [[-0.14, 0.3], [0.65, 0.21], [height - 0.9, 0.16], [height, 0.24, 0x638236]], 0x94795b);
    for (let leaf = 0; leaf < 13; leaf++) {
      const angle = x + leaf * 2.4, reach = radius * (1 - (leaf % 3) * 0.13);
      const tip = (t, side) => {
        const width = side * 0.16 * reach * sin(PI * t);
        const d = reach * t + Math.abs(width) * 0.55;
        return [x + cos(angle) * d - sin(angle) * width,
          y + height + reach * (1.32 * t - (1.95 - (leaf % 3) * 0.43) * t * t) - Math.abs(width) * 0.8,
          z + sin(angle) * d + cos(angle) * width];
      };
      for (let i = 0; i < 8; i++) for (const side of [-1, 1]) {
        const t = i / 8, next = (i + 1) / 8;
        const color = side > 0 ? 0x588e3a : 0x357748;
        if (next === 1) face(color, tip(t, 0), tip(next, 0), tip(t + 0.035, side));
        else face(color, tip(t, 0), tip(next, 0), tip(next, side), tip(t + 0.035, side));
      }
    }
  }
  for (const sign of [-1, 1]) {
    for (const [x,z,h,r] of [[10,7,4.5,2.5],[14,8.4,5.2,2.8],[18,9.4,4.8,2.7],[22,10.5,5.8,3.1]])palm(sign*x,z,h,r);
    for (let k=0;k<6;k++){
      const x=sign*(5.25+k*.76),z=1.2+k*1.56;
      profile(x,grade(x,z),z,[[-.1,.59],[.54,.76],[.84,.42,0x5c9635],[.94,0,0x8cb438]],0x477b31);
    }
    palm(sign * 30, 9, 9.1, 4.25);
    for (let k = 0; k < 4; k++) {
      const [x, y, z] = polar(sign * (0.19 + k * 0.105), outer + 3.25, 0);
      profile(x, y, z, [[-0.12, 0.15], [1.25, 0.11]], 0xb2a482);
      profile(x, y, z, [[0.78, 0.15], [1.25, 0.88], [2.65, 0.72, 0x42793c], [4.45 - k * 0.25, 0, 0x51843e]], 0x30603b);
    }
    for (let k = 0; k < 24; k++) {
      const [x, y, z] = polar(sign * (0.15 + k * 0.021), outer + 1.97, 0);
      profile(x, y, z, [[-0.12, 0.45], [0.45, 0.65], [0.8, 0.46, 0x548a3b], [0.86, 0, 0x6c9e43]], 0x397538);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'Search for Truth and Upper Amphitheater';
  mesh.position.set(origin.x, 0, origin.y);
  mesh.rotation.y = -Math.atan2(axis.y, axis.x);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
}
