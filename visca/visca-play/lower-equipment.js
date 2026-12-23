/*! Lower courts layout measured from "Visayas State University Map", Help.NGO,
 * 28 November 2025, OpenAerialMap 692ee3b5d8bbcb4858341c4e, adapted under
 * CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ */
// The overhead survey shows where fixtures stand, not how tall they are.
// Heights, sections, colors, rail spacing and entry positions are estimates.
import * as THREE from 'three';
import {lowerPoint, LOWER_COURTS} from './lower-courts.js';

export const LOWER_EQUIPMENT = Object.freeze({
  measured: 'plan positions', estimated: 'heights, profiles, colors, rail spacing, entry gaps',
  // Centers come from the painted courts. All lengths are metres in u and v.
  basketball: Object.freeze(LOWER_COURTS.basketball.map(([u, v]) => Object.freeze({u, v, half: 13.25}))),
  volleyball: Object.freeze(LOWER_COURTS.volleyball.map(([u, v]) => Object.freeze({u, v, reach: 5.25, top: 2.43, bottom: 1.43, sag: .02, post: 2.55}))),
  tennis: Object.freeze(LOWER_COURTS.tennis.map(([u, v]) => Object.freeze({u, v, reach: 6.4, top: 1.07, bottom: .12, sag: .15, post: 1.12}))),
  rail: Object.freeze({
    height: 1.15, bay: 2.9,
    // Straight runs [u, v] to [u, v]. The spaces between them are entry gaps.
    runs: Object.freeze([
      [[-34.2, 14], [-14.9, 14]],
      [[-14.9, 14], [-14.9, 21]], [[-14.9, 23.4], [-14.9, 61]], [[-14.9, 63.4], [-14.9, 87]],
      [[-14.9, 87], [-34.2, 87]],
      [[-34.2, 87], [-34.2, 53.2]], [[-34.2, 50.8], [-34.2, 14]],
    ]),
  }),
});

const STEEL = 0xe4e4da, BOARD = 0xf1f0e8, TRIM = 0x8d9490, RIM = 0xb9573a;
const GREEN = 0x3f6f50, TAPE = 0xe3e2d6, CORD = 0x58635c, RAIL = 0x414944;

export function buildLowerEquipment(scene, ground) {
  const positions = [], colors = [], indices = [], tint = new THREE.Color();
  const quad = (hex, ...corners) => {
    const n = positions.length / 3;
    tint.setHex(hex);
    for (const p of corners) {
      positions.push(...p);
      colors.push(tint.r, tint.g, tint.b);
    }
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  const sheet = (hex, a, b, c, d) => { quad(hex, a, b, c, d); quad(hex, d, c, b, a); };
  const at = (u, v, y) => { const [x, z] = lowerPoint(u, v); return [x, ground(x, z) + y, z]; };
  // Local frame for one rigid fixture standing on the ground at (u, v).
  const fixture = (u, v, turn = 1) => {
    const base = at(u, v, 0)[1];
    return (across, y, along) => { const [x, z] = lowerPoint(u + across * turn, v + along * turn); return [x, base + y, z]; };
  };
  // Square tube without hidden end caps.
  const tube = (hex, a, b, size) => {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const side = new THREE.Vector3(...(Math.abs(axis.y) > .95 ? [1, 0, 0] : [0, 1, 0])).cross(axis).normalize();
    const up = new THREE.Vector3().crossVectors(axis, side), h = size / 2;
    const ring = p => [[-h, -h], [h, -h], [h, h], [-h, h]].map(([i, j]) =>
      [p[0] + i * side.x + j * up.x, p[1] + i * side.y + j * up.y, p[2] + i * side.z + j * up.z]);
    const p = ring(a), q = ring(b);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(hex, p[i], p[j], q[j], q[i]); }
    return {start: p, end: q};
  };
  const capped = (hex, a, b, size) => quad(hex, ...tube(hex, a, b, size).end);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // A four-chord truss rises outside the baseline, then tapers over the key.
  // Along runs into the court from the baseline.
  function standard({u, v, half}, end) {
    const p = fixture(u, v - end * half, end);
    const outer = [[.52, -.12, -1.95], [.44, 2.55, -1.62], [.17, 3.72, 1.08]];
    const inner = [[.52, -.12, -1.12], [.44, 1.95, -.92], [.17, 3.06, 1.08]];
    const chord = (path, t) => t <= 1 ? mix(path[0], path[1], t) : mix(path[1], path[2], t - 1);
    const place = (path, t, side) => { const [a, y, s] = chord(path, t); return p(a * side, y, s); };
    const stations = [.05, .36, .68, 1, 1.26, 1.52, 1.77, 2];
    for (const side of [-1, 1]) {
      for (const path of [outer, inner]) for (const t of [0, 1]) tube(STEEL, place(path, t, side), place(path, t + 1, side), .075);
      for (let i = 1; i < stations.length; i++) {
        const [a, b] = i % 2 ? [outer, inner] : [inner, outer];
        tube(STEEL, place(a, stations[i - 1], side), place(b, stations[i], side), .035);
      }
    }
    for (let i = 0; i < stations.length; i++) {
      const s = i % 2 ? 1 : -1;
      tube(STEEL, place(outer, stations[i], -1), place(outer, stations[i], 1), .035);
      if (i) tube(STEEL, place(outer, stations[i - 1], s), place(outer, stations[i], -s), .035);
      if (i % 3 === 0) tube(STEEL, place(inner, stations[i], -1), place(inner, stations[i], 1), .035);
    }
    // Backboard face 1.2 m inside the baseline, lower edge at 2.9 m.
    const w = .9, lo = 2.9, hi = 3.95, back = 1.15, front = 1.2;
    const box = [[-w, lo], [w, lo], [w, hi], [-w, hi]];
    quad(BOARD, ...box.map(([a, y]) => p(a, y, front)));
    quad(BOARD, ...box.map(([a, y]) => p(a, y, back)).reverse());
    box.forEach(([a, y], i) => {
      const [b, z] = box[(i + 1) % 4];
      quad(TRIM, p(a, y, back), p(b, z, back), p(b, z, front), p(a, y, front));
    });
    const outline = (x0, y0, x1, y1, m) => {
      for (const [a, y, b, z] of [[x0, y0, x1, y0 + m], [x0, y1 - m, x1, y1], [x0, y0 + m, x0 + m, y1 - m], [x1 - m, y0 + m, x1, y1 - m]]) {
        quad(TRIM, p(a, y, front + .006), p(b, y, front + .006), p(b, z, front + .006), p(a, z, front + .006));
      }
    };
    outline(-w + .03, lo + .03, w - .03, hi - .03, .05);
    outline(-.295, 3.05, .295, 3.5, .05);
    // Ring center 1.575 m inside the baseline at 3.05 m, with a light cord net.
    const ring = (i, r, y) => p(r * Math.cos(i * Math.PI / 5), y, 1.575 + r * Math.sin(i * Math.PI / 5));
    tube(RIM, p(0, 3.03, front), p(0, 3.03, 1.35), .09);
    for (let i = 0; i < 10; i++) {
      tube(RIM, ring(i, .235, 3.05), ring(i + 1, .235, 3.05), .022);
      for (const turn of [-1, 1]) {
        const a = ring(i, .225, 3.04), b = ring(i + turn, .13, 2.64), c = ring(i + turn + .12, .13, 2.64), d = ring(i + .07, .225, 3.04);
        sheet(TAPE, a, b, c, d);
      }
    }
  }

  // Two posts and only the tapes and a few cords of each net.
  function net({u, v, reach, top, bottom, sag, post}, bays) {
    const y0 = at(u, v, 0)[1];
    const line = (s, y) => { const [x, z] = lowerPoint(u + s * reach, v); return [x, y0 + y - sag * (1 - s * s), z]; };
    const level = (s, y) => line(s, y + (y < top ? sag * (1 - s * s) : 0));
    for (const s of [-1, 1]) {
      const [x, , z] = at(u + s * (reach + .04), v, 0), g = ground(x, z);
      capped(GREEN, [x, g - .12, z], [x, Math.max(g, y0) + post, z], .08);
    }
    for (let i = 0; i < bays; i++) {
      const a = -1 + 2 * i / bays, b = -1 + 2 * (i + 1) / bays;
      sheet(TAPE, line(a, top - .07), line(b, top - .07), line(b, top), line(a, top));
      sheet(CORD, level(a, bottom), level(b, bottom), level(b, bottom + .035), level(a, bottom + .035));
      if (i) {
        const d = .012 / reach, hex = i * 2 === bays ? TAPE : CORD, k = i * 2 === bays ? 2.2 : 1;
        sheet(hex, level(a - d * k, bottom), level(a + d * k, bottom), line(a + d * k, top - .07), line(a - d * k, top - .07));
      }
    }
  }

  function rails({height, bay, runs}) {
    const seen = new Set();
    const post = (u, v) => {
      const key = u.toFixed(2) + ',' + v.toFixed(2);
      if (seen.has(key)) return;
      seen.add(key);
      capped(RAIL, at(u, v, -.12), at(u, v, height + .03), .06);
    };
    for (const [a, b] of runs) {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / bay);
      for (let i = 0; i <= n; i++) {
        const p = mix(a, b, i / n);
        post(...p);
        if (!i) continue;
        const q = mix(a, b, (i - 1) / n);
        for (const y of [height, height * .5]) tube(RAIL, at(...q, y), at(...p, y), .035);
      }
    }
  }

  for (const court of LOWER_EQUIPMENT.basketball) for (const end of [1, -1]) standard(court, end);
  for (const court of LOWER_EQUIPMENT.volleyball) net(court, 6);
  for (const court of LOWER_EQUIPMENT.tennis) net(court, 6);
  rails(LOWER_EQUIPMENT.rail);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
  mesh.name = 'Lower courts structures';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData = {measured: LOWER_EQUIPMENT.measured, estimated: LOWER_EQUIPMENT.estimated};
  scene.add(mesh);
  return {
    mesh,
    dispose() { mesh.removeFromParent(); geometry.dispose(); mesh.material.dispose(); },
  };
}
