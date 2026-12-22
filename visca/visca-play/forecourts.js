import * as THREE from 'three';
import { VSU_BUILDINGS, VSU_ROADS, VSU_ZONES } from '../campus-3d-command/vsu_campus_data.js';
import { campusRoutes } from './paths.js';

const concrete = [0xd4c9b3, 0xcec4b1, 0xd8cfbc, 0xd0c7b6, 0xd6cbb7];
const joint = 0x968e7e, cutStone = 0xb6a991;
const { sin, cos } = Math;

// Match learning.js and flagships.js. The origin is the surveyed front edge's
// midpoint, x is right as seen from outside, and d runs out to the street.
function court(scene, material, ground, id, entry) {
  const building = VSU_BUILDINGS.find(b => b.id === id);
  const ring = building.pts.map(p => new THREE.Vector2(...p));
  if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
  const a = ring[entry], b = ring[entry + 1], half = a.distanceTo(b) / 2;
  const origin = a.clone().lerp(b, .5), axis = a.clone().sub(b).normalize();
  const local = ([x, z]) => {
    const delta = new THREE.Vector2(x, z).sub(origin);
    return [axis.dot(delta), axis.cross(delta)];
  };
  const grade = (x, d) => ground(origin.x + x * axis.x - d * axis.y, origin.y + x * axis.y + d * axis.x);
  const at = (x, d, lift) => [x, grade(x, d) + lift, d];
  // Intersect the approach with the parallel offset of a mapped segment.
  function edge(route, index, offset) {
    const [x, d] = local(route.pts[index]), [u, v] = local(route.pts[index + 1]);
    const slope = (v - d) / (u - x);
    return s => d + (s - x) * slope + offset * Math.hypot(1, slope);
  }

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
  function skirt(p, q, color = joint) {
    face(color, p, q, at(q[0], q[2], -.035), at(p[0], p[2], -.035));
  }

  // Cross sections are pairs of [x, d, lift]. Joints and borders are laid
  // into the surface, so there are no stacked decals at grazing angles.
  function pave(rows, columns, { openStart, openEnd } = {}) {
    const cuts = [0, .055];
    for (let j = 1; j < columns; j++) cuts.push((j - .006) / columns, (j + .006) / columns);
    cuts.push(.945, 1);
    const sections = rows.map(([l, r]) => cuts.map(t => at(...l.map((v, k) => v + t * (r[k] - v)))));
    for (let i = 1; i < sections.length; i++) {
      const back = sections[i - 1], front = sections[i];
      const seam = front.map((p, j) => {
        const q = back[j], f = Math.min(.2, .027 / Math.hypot(p[0] - q[0], p[2] - q[2]));
        return p.map((v, k) => v + (q[k] - v) * f);
      });
      for (let j = 1; j < cuts.length; j++) {
        const color = j === 1 || j === cuts.length - 1 ? cutStone
          : j % 2 ? joint : concrete[(i * 3 + j) % concrete.length];
        face(color, back[j - 1], seam[j - 1], seam[j], back[j]);
        face(joint, seam[j - 1], front[j - 1], front[j], seam[j]);
        if (!openStart && i === 1) skirt(back[j], back[j - 1]);
        if (!openEnd && i === sections.length - 1) skirt(front[j - 1], front[j]);
      }
      for (const k of [0, -1]) skirt(back.at(k), front.at(k));
    }
  }

  function drain(x, d) {
    for (let i = 0; i < 21; i++) {
      const u = x + (i - 10.5) * .038;
      const a = at(u, d - .18, .042), b = at(u, d + .18, .042);
      const c = at(u + .038, d + .18, .042), e = at(u + .038, d - .18, .042);
      face(i % 2 ? 0x384341 : 0x889188, a, b, c, e);
      skirt(a, e); skirt(b, c);
      if (!i) skirt(a, b);
      if (i === 20) skirt(c, e);
    }
  }

  // Low, folded lance leaves and a few upright bracts. Only the planting
  // pockets use height above ankle level. Keep the whole walking line open.
  function ginger(x, d, size, phase) {
    const y = grade(x, d) + .04;
    for (let i = 0; i < 9; i++) {
      const angle = phase + i * 2.4, reach = .55 - .039 * i, h = .24 + .069 * i;
      const p = (r, w, height) => [x + size * (r * cos(angle) - w * sin(angle)), y + size * height,
        d + size * (r * sin(angle) + w * cos(angle))];
      const root = p(0, 0, -.06), tip = p(reach, 0, h);
      const ridge = p(.54 * reach, 0, .7 * h + .12);
      for (const sign of [-1, 1]) {
        const rim = p(.54 * reach, sign * .093, .7 * h + .068);
        const green = sign < 0 ? 0x377442 : i % 2 ? 0x73a735 : 0x57903c;
        face(green, root, ridge, rim);
        face(green, rim, ridge, tip);
      }
    }
    if (phase % 3 === 0) for (let i = 0; i < 4; i++) {
      const petal = n => [x + .068 * cos(n * Math.PI / 2), y + size * .72, d + .068 * sin(n * Math.PI / 2)];
      face(0xe76929, [x, y + size * .39, d], petal(i), petal(i + 1));
      face(0xffb522, petal(i), [x + .04, y + size * .96, d], petal(i + 1));
    }
  }

  function finish(name) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(origin.x, 0, origin.y);
    mesh.rotation.y = -Math.atan2(axis.y, axis.x);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { half, ring, building, local, edge, at, face, skirt, pave, drain, ginger, finish };
}

function library(site) {
  const { half, local, pave, ginger, drain, at, face, skirt } = site;
  const seWalk = campusRoutes.find(r => r.id === 'sm-394-0');
  const [, pathMid] = local(seWalk.pts[0]);
  // Align with learning.js / library-plan.js SE entrance bay on edge 3:
  // uCenter = 14.4 m from v4 (width 10.4 m, stairs down to d = 1.40 m),
  // bridging cleanly across sm-394-0 / sm-403-0 onto a tapered SE lawn landing.
  const cx = 14.4 - half, entryHalf = 5.2;
  const row = (d, w, h = .052) => [[cx - w, d, h], [cx + w, d, h]];
  pave([
    row(1.38, entryHalf),
    row(pathMid, entryHalf),
    row(4.75, 4.95),
    row(6.95, 4.2),
    row(9.2, 3.6, .034),
  ], 4);
  for (const sign of [-1, 1]) {
    // Place drains, low edging curbs and ginger accents strictly off the SE walkway
    // and inside the flanking libraryGarden palms/shrubs, keeping the arrival axis open.
    drain(cx + sign * 4.25, 8.95);
    for (let i = 0; i < 5; i++) {
      const d0 = 5.35 + i * .66, d1 = d0 + .66;
      const s0 = 4.78 - i * .2, s1 = s0 - .2;
      const a = at(cx + sign * s0, d0, .13), b = at(cx + sign * (s0 + .16), d0, .13);
      const c = at(cx + sign * s1, d1, .13), e = at(cx + sign * (s1 + .16), d1, .13);
      face(i % 2 ? 0xc0b08f : 0xc8b99a, a, b, e, c);
      skirt(a, c); skirt(b, e);
      if (!i) skirt(a, b);
      if (i === 4) skirt(c, e);
    }
    for (let i = 0; i < 3; i++) {
      ginger(cx + sign * (4.95 - i * .15), 7.35 + i * .62, .62 + .08 * cos(i * 2), i + (sign < 0 ? 2 : 0));
    }
  }
  site.finish('Library forecourt');
}

function aric(site, ground) {
  const { half, building, ring, edge, at, face, skirt, pave, ginger } = site;
  const road = VSU_ROADS.find(r => r.id === 'r-735397705');
  const lane = edge(road, 5, -road.width / 2);
  // The existing apron sits 61 mm above grade and finishes at 5.4 m.
  // Keep its outside bays and continue the unmarked central three bays.
  const w = half - .54;
  const row = (d, h) => [[-w, d, h], [w, d, h]];
  pave([row(.015, .082), row(1.48, .084), row(3.45, .084), row(5.4, .084),
    [[-w, lane(-w), .031], [w, lane(w), .031]]], 3);
  for (const sign of [-1, 1]) {
    // Three broad returns flank the threshold, down to the through path.
    for (let i = 0; i < 3; i++) {
      const d = .02 + i * .48, h = .255 - .058 * i;
      const a = at(sign * 2.62, d, h), b = at(sign * 3.76, d, h);
      const c = at(sign * 2.62, d + .48, h), e = at(sign * 3.76, d + .48, h);
      face(0xe4d7bd, a, c, e, b);
      skirt(c, e, 0x988571); skirt(a, c); skirt(b, e);
      if (!i) skirt(a, b);
    }
    // Low sills in front of scenery.js's palm and flower strips.
    for (let i = 0; i < 5; i++) {
      const x = sign * (4.92 + 2.4 * i), u = x + sign * 2.38;
      const a = at(x, -1.24, .235), b = at(u, -1.24, .235);
      const c = at(x, -.96, .235), e = at(u, -.96, .235);
      face(0xd7cdb6, a, b, e, c);
      skirt(a, b); skirt(c, e); skirt(a, c); skirt(b, e);
      for (let j = 0; j < 3; j++) ginger(x + sign * (.45 + j * .76), -1.87 - .19 * cos(i + j), 1.14 - .13 * j, i * 3 + j);
    }
  }
  // A shallow green sun lip below the lettering. Use the porch's real
  // soffit datum (buildings.js floor plus learning.js clear height).
  const heights = ring.flatMap((p, i) => [ground(p.x, p.y), ground(...p.clone().lerp(ring.at(i - 1), .5).toArray())]);
  const y = Math.max(ground(building.cx, building.cz), ...heights) + .12 + 3.36;
  const lip = (x, d, drop = 0) => [x, y - (d + .08) * .13 - drop, d];
  for (let i = 0; i < 12; i++) {
    const x = half * (i / 6 - 1), u = x + half / 6;
    face(i % 2 ? 0x128266 : 0x19785b, lip(x, -.08), lip(x, 1.1), lip(u, 1.1), lip(u, -.08));
    face(0x095743, lip(x, 1.1), lip(u, 1.1), lip(u, 1.1, .1), lip(x, 1.1, .1));
    face(0xadc8ac, lip(x, -.08), lip(x, 1.1), lip(x, 1.1, .085), lip(x, -.08, .085));
  }
  face(0xadc8ac, lip(half, -.08), lip(half, 1.1), lip(half, 1.1, .085), lip(half, -.08, .085));
  for (const sign of [-1, 1]) {
    const x = sign * (half - .61);
    const bracket = u => [lip(u, -.16, .06), lip(u, .91), lip(u, -.16, .66)];
    const a = bracket(x - .048), b = bracket(x + .048);
    face(0x325e52, ...a); face(0x325e52, ...b);
    face(0x214d40, a[1], b[1], b[2], a[2]);
    face(0x325e52, a[0], b[0], b[1], a[1]);
  }
  site.finish('ARIC forecourt');
}

function gym(site) {
  const { half, edge, local, pave, drain } = site;
  const road = VSU_ROADS.find(r => r.id === 'r-896491529');
  const inner = edge(road, 1, -road.width / 2), outer = edge(road, 1, road.width / 2);
  const oval = edge(VSU_ZONES.find(z => z.kind === 'oval'), 0, 0);
  const spur = campusRoutes.find(r => r.id === 'sm-1044-0');
  const [track] = local(spur.pts[0]), [crossing] = local(spur.pts[1]);
  // The stair flight begins 45 - 12 * .35 m along flagships.js bay 0.
  // Leave the surveyed service road intact between the two dropped curbs.
  const stair = half - (45 - 12 * .35);
  const link = (x, line, h) => [x - 1.27, x + 1.27].map(u => [u, line(u), h]);
  pave([link(stair, () => -.45, .052), link(stair, inner, .032)], 2);
  const near = x => outer(x) + .72, far = x => near(x) + 2.8;
  const start = crossing - 1.27, end = crossing + 1.27;
  const walk = x => [[x, near(x), .053], [x, far(x), .053]];
  const rows = [];
  for (const [l, r] of [[-half + 1, start], [start, end], [end, half - 1]]) {
    const count = Math.ceil((r - l) / 2.55);
    for (let i = 0; i < count; i++) rows.push(walk(l + (r - l) * i / count));
  }
  pave([...rows, walk(half - 1)], 2);
  pave([link(crossing, outer, .032), link(crossing, near, .053)], 2, { openEnd: true });
  pave([link(crossing, far, .053), link(track, () => 11.45, .05), link(track, oval, .029)], 2, { openStart: true });
  for (const x of [-27, -12, 7, 22, 33]) drain(x, near(x) - .32);
  site.finish('Gymnatorium oval walk');
}

export function buildForecourts(scene, ground) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  library(court(scene, material, ground, 'b-1052839759', 3));
  aric(court(scene, material, ground, 'b-1058619381', 4), ground);
  gym(court(scene, material, ground, 'b-191787031', 0));
  return { update(dt, time, x, z) {} }; // Static meshes use Three's frustum culling.
}
