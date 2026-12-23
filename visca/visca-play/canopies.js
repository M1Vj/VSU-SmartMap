import {lowerTrees} from './walk-sites.js';
import {parasol} from './grove.js';
import {buildLowerMedian} from './lower-median.js';
import * as THREE from 'three';
import { VSU_GATES,inField } from './sites.js';
import {crownHeight} from './crowns.js';

const { sin, cos, PI } = Math;
const gate = VSU_GATES['upper-main'];
// Metres uphill from the arch, metres to the right, scale. The two carriageways
// diverge around a long lawn. Break the rows for the sheds and cross paths.
const trees = [
  [21, -23.6, 1.02], [24, 24.8, 1.08], [34, 5.4, 1.04], [45, -5.7, 1.09],
  [48, 26.5, 1.12], [63, 8.8, .97], [70, -25.7, 1.1], [76, -6.5, 1.16],
  [78, 30.3, 1.04], [92, 10.2, 1.15], [94, -25.2, 1.14], [103, -6.3, 1.04],
  [109, 32, .99], [119, -31.4, .9], [119, 8.5, 1.06], [155, -9.3, 1.03], [158, 15.8, 1.1],
].map(([ahead, right, scale]) => ({
  x: gate.archPos.x + ahead * gate.dirX + right * gate.rightX,
  z: gate.archPos.z + ahead * gate.dirZ + right * gate.rightZ,
  scale,
})).filter(t=>!inField(t.x,t.z)&&crownHeight(t.x,t.z)>=4);

// For scenery's tree and palm scatter. Leave the gate's own garden intact.
export function inRainTreeGrove(x, z) {
  if(x< -190&&x> -285&&z>200&&z<480&&lower.some(t=>(t.x-x)**2+(t.z-z)**2<25))return true;
  const ahead = (x - gate.archPos.x) * gate.dirX + (z - gate.archPos.z) * gate.dirZ;
  return ahead >= 9 && ahead < 174 && trees.some(t =>
    (x - t.x) ** 2 + (z - t.z) ** 2 < (12 * t.scale) ** 2);
}

function batch(alpha = false) {
  const positions = [], colors = [], indices = [];
  function vertex(p, color, opacity = 1) {
    positions.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
    if (alpha) colors.push(opacity);
    return positions.length / 3 - 1;
  }
  // Adjacent rings run counterclockwise when seen from the growing tip.
  function join(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (a.length > 1) indices.push(a[i], a[j], b[j] ?? b[0]);
      if (b.length > 1) indices.push(a[i] ?? a[0], b[j], b[i]);
    }
  }
  function mesh(material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, alpha ? 4 : 3));
    geometry.setIndex(indices);
    if (!alpha) geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return new THREE.Mesh(geometry, material);
  }
  return { vertex, join, indices, mesh };
}

const color = hex => new THREE.Color(hex);
const offset = (p, angle, r, dy) =>
  new THREE.Vector3(p.x + r * cos(angle), p.y + dy, p.z + r * sin(angle));

function grow({ x, z, scale }, ground, solid, shade) {
  // Independent seeds keep each tree stable when another planting changes.
  let seed = Math.round(x * 17391 + z * 863);
  const rand = (lo, hi) => lo + (hi - lo) *
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const base = new THREE.Vector3(x, ground(x, z), z);
  const at = (p, a, r, h) => offset(p, a, r * scale, h * scale);
  const yaw = rand(0, 2 * PI);
  const bark = color(0x745039).lerp(color(0x524037), rand(0, 1));
  const leaf = color(0x237457).lerp(color(0x679639), rand(.05, .94));
  const deep = color(0x143f37), sun = color(0xc2d958);

  // Sweep one continuous, fluted section through each elbow. The ends embed
  // in another limb, in the soil or in a crown.
  function wood(path, radii, n, tint = bark) {
    const axis = new THREE.Vector3().subVectors(path.at(-1), path[0]);
    const side = new THREE.Vector3(-axis.z, 0, axis.x).normalize();
    const ridges = Array.from({ length: n }, () => rand(.83, 1.14));
    let last;
    for (let k = 0; k < path.length; k++) {
      const tangent = new THREE.Vector3().subVectors(path[k + 1] || path[k], path[k - 1] || path[k]).normalize();
      const v = new THREE.Vector3().crossVectors(tangent, side).normalize();
      const u = new THREE.Vector3().crossVectors(v, tangent);
      const ring = ridges.map((ridge, i) => {
        const a = i * 2 * PI / n + k * .083;
        const r = radii[k] * scale * ridge;
        const p = path[k].clone().addScaledVector(u, cos(a) * r).addScaledVector(v, sin(a) * r);
        return solid.vertex(p, tint.clone().multiplyScalar((ridge * 2 - 1) * (.74 + .42 * k / (path.length - 1))));
      });
      if (last) solid.join(last, ring);
      last = ring;
    }
  }

  // A few compound sprays break up the hard outer silhouette. Start each
  // stem just inside the plate and open the paired leaflets like a fan.
  function spray(p, angle, size, lift, tint) {
    const tip = at(p, angle, size, lift);
    const root = solid.vertex(at(p, angle, -.19, 0), leaf);
    const end = solid.vertex(tip, tint);
    for (const sign of [-1, 1]) {
      const edge = solid.vertex(at(p, angle + sign * PI / 2, .036, 0), leaf);
      solid.indices.push(root, edge, end);
    }
    for (let i = 0; i < 3; i++) {
      const q = p.clone().lerp(tip, .12 + i * .27);
      const len = size * (.57 - i * .086);
      const l = solid.vertex(q, leaf);
      for (const sign of [-1, 1]) {
        const a = angle + sign * (1.21 - .19 * i);
        const m = solid.vertex(at(q, a + sign * .42, len * .66, .09), tint);
        const t = solid.vertex(at(q, a, len, .025), tint);
        const r = solid.vertex(at(q, a - sign * .42, len * .66, .02), leaf);
        solid.indices.push(l, m, t, t, r, l);
      }
    }
  }

  // Broad scalloped plates with a cool recessed skirt and a brighter, tilted
  // upper surface. Each lobe shares its outline across the three shoulder rings.
  function foliage(center, radius, light, fringe = false) {
    const a = rand(0, 2 * PI), h = radius * rand(.43, .69);
    const tint = leaf.clone().lerp(sun, light);
    const rim = Array.from({ length: 8 }, (_, i) => [
      a - (i + rand(-.18, .18)) * PI / 4, rand(.79, 1.2), rand(-.23, .23),
    ]);
    // Break the broad avenue silhouettes with overlapping leaves around
    // the exposed edge. Keep the old planting seed and branch positions.
    {
      const c=cos(a),s=sin(a);
      const place=([u,v,w])=>at(at(center,0,(u*c-w*s)*radius*1.32,v*h*1.87),PI/2,(u*s+w*c)*radius*1.32,0);
      parasol((p,q,r,hex)=>{
        const tone=color(hex).lerp(tint,.24);
        solid.indices.push(solid.vertex(place(p),tone),solid.vertex(place(q),tone),solid.vertex(place(r),tone));
      });
    }
    let last = [solid.vertex(at(center, a, .18 * radius, -h*.83), deep)];
    for (const [width, y, brightness] of [[.48, -.59, .31], [.8, -.04, .81], [.51, .62, 1]]) {
      const ring = rim.map(([angle, reach, slope], i) => {
        const p = at(center, angle + y * .16, radius * width * reach, h * (y + slope));
        const c = deep.clone().lerp(tint, brightness).multiplyScalar(rand(.85, 1.16));
        if (fringe && width === 1 && i % 4 === 0) {
          spray(p, angle, .92 + slope, slope - .21, tint.clone().lerp(sun, .27));
        }
        return solid.vertex(p, c);
      });
      solid.join(last, ring);
      last = ring;
    }
    solid.join(last, [solid.vertex(at(center, a, -.21 * radius, h), tint.lerp(sun, .32))]);
  }

  // Folded lance-shaped leaves form both ground clumps and epiphytic ferns.
  function rosette(p, size, count) {
    const root = solid.vertex(p, deep);
    for (let i = 0; i < count; i++) {
      const a = yaw + i * 2.4, r = size * rand(.45, 1.05);
      const mid = at(p, a, r * .48, size * rand(.36, .8));
      const tip = at(p, a, r, (mid.y - p.y) / scale + size * rand(-.38, .34));
      const tint = leaf.clone().lerp(sun, rand(.16, .68));
      const l = solid.vertex(at(mid, a + PI / 2, r * .15, -.07 * size), leaf);
      const m = solid.vertex(mid, tint), t = solid.vertex(tip, tint.lerp(sun, .32));
      const rgt = solid.vertex(at(mid, a - PI / 2, r * .15, -.07 * size), leaf);
      solid.indices.push(root, l, m, l, t, m, root, m, rgt, m, t, rgt);
    }
  }

  // Ground-following ambient shadow, independent of the short-range sun map.
  const ink = color(0x172d20);
  let last = [shade.vertex(offset(base, 0, 0, .032), ink, .68)];
  for (const [r, alpha] of [[1.1, .51], [2.25, .22], [3.24, 0]]) {
    const ring = Array.from({ length: 16 }, (_, i) => {
      const p = at(base, -i * PI / 8, r * rand(.89, 1.1), 0);
      p.y = ground(p.x, p.z) + .032;
      return shade.vertex(p, ink, alpha);
    });
    shade.join(ring, last);
    last = ring;
  }

  const waist = at(base, yaw, .29, 2.4);
  const fork = at(base, yaw + .73, .66, rand(4.1, 5.1));
  const leader = at(fork, yaw + 2, 1.4, 4.5);
  const top = at(leader, yaw + 1, 1.8, 4.3);
  wood([at(base, yaw, 0, -.38), at(base, yaw, .09, .63), waist, fork, leader, top],
    [1.49, 1.02, .77, .91, .46, .14], 14);
  for (let i = 0; i < 7; i++) {
    const a = yaw + i * 2 * PI / 7 + rand(-.2, .2);
    const end = at(base, a, rand(2, 3.1), 0);
    end.y = ground(end.x, end.z) - .13;
    wood([at(base, a, .55, 1.27), at(base, a + .1, 1.32, .23), end], [.42, .38, .09], 5);
    const bed = at(base, a + .38, rand(1.27, 2.32), 0);
    bed.y = ground(bed.x, bed.z) - .06;
    rosette(bed, rand(.58, 1.29), 10);
  }
  rosette(at(waist, yaw + 2, .68, .34), .95, 11);
  foliage(top, 3.73, .32);

  for (let i = 0; i < 6; i++) {
    const a = yaw + i * PI / 3 + rand(-.24, .24);
    const reach = rand(7.9, 10.2), rise = rand(4.6, 6.5);
    const stagger=(i%3)-1;
    const start = fork.clone().lerp(waist, rand(.02,.18)+.23*(stagger+1));
    const elbow = at(fork,a-.13+.11*stagger,2.1+.26*stagger,1.6-.49*stagger);
    const split = at(fork, a + .06, reach * .58, rise * .53);
    const tip = at(fork, a - .11, reach, rise);
    wood([start, elbow, split, at(fork, a - .06, reach * .86, rise * .75), tip],
      [.59, .49, .34, .19, .075], 8);
    const second = at(fork, a + .36, reach * .87, rise + rand(-.4, .9));
    wood([split, at(split, a + .83, 2.1, 1.48), second], [.31, .19, .07], 6);
    const high = at(fork, a + .29, reach * .5, rise + rand(1.8, 3.5));
    wood([elbow, at(elbow, a + .63, 1.24, 2.5), high], [.32, .22, .09], 6);

    for (const end of [tip, second]) {
      foliage(end, rand(2.55, 3.54), rand(.01, .19));
      foliage(at(end, a + .62, 2.05, -.37), rand(1.28, 2.1), rand(.06, .31), true);
      foliage(at(end, a - 1.1, 1.86, .64), rand(1.34, 2.26), rand(.1, .33), true);
    }
    foliage(high, rand(3.35, 4.08), rand(.09, .32));
    foliage(at(high, a - 1.26, 2.28, .93), rand(2, 2.68), rand(.22, .44));

    if (i % 2 === 0) {
      rosette(at(split, a, 0, .17), .88, 9);
      for (let j = 0; j < 3; j++) {
        const p = split.clone().lerp(elbow, j * .105);
        const length = Math.min(rand(1.1, 2.78), Math.max(.55, (p.y - base.y - 5.65) / scale));
        wood([p, at(p, a, .14, -length * .53), at(p, a + .4, .09, -length)],
          [.055, .038, .008], 3, color(0x53612d));
      }
    }
  }
}

const lower=lowerTrees.map(([e,s,t,scale])=>{
  const [x,z]=e.at(s,t);
  return {x,z,scale};
});
export function buildCanopies(scene, ground) {
  const groups=[grove(scene,ground,trees,'Upper Avenue'),grove(scene,ground,lower,'Lower Campus'),buildLowerMedian(scene,ground)];
  return {
    update(...args){for(const group of groups)group.update(...args)},
    dispose(){for(const group of groups)group.dispose()}
  };
}

function grove(scene, ground, trees, name) {
  const solid = batch(), shade = batch(true);
  for (const tree of trees) grow(tree, ground, solid, shade);
  const crowns = solid.mesh(new THREE.MeshLambertMaterial({
    vertexColors: true, flatShading: true, side: THREE.DoubleSide,
  }));
  const shadows = shade.mesh(new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
  }));
  crowns.name = name+' rain trees';
  shadows.name = name+' contact shadows';
  crowns.castShadow = crowns.receiveShadow = true;
  scene.add(crowns, shadows);
  const { center, radius } = crowns.geometry.boundingSphere;
  return {
    update(dt, time, x, z) {
      const distance = Math.hypot(x - center.x, z - center.z) - radius;
      crowns.visible = distance < 720;
      shadows.visible = distance < 220;
    },
    dispose() {
      for (const mesh of [crowns, shadows]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
