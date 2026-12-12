import {plantGeometry,crown,wood,shrub,coconut,stem,parasol,fern} from './grove.js';
import {inRainTreeGrove} from './canopies.js';
import {rainTree} from './rain-tree.js';
import {buildEntrance} from './centennial.js';
import {campusRoutes} from './paths.js';
import * as THREE from 'three';
import { VSU_ZONES, getCoastlineX } from '../campus-3d-command/vsu_campus_data.js';
import {VSU_GATES} from './sites.js';
import {structures as VSU_BUILDINGS,inPond,inField,inWood} from './sites.js';
import {trees as mappedTrees,rows} from './survey.js';
import {crownHeight} from './crowns.js';

const VIEW = { x: 17, z: -6 };
const SPAWN = { x: 24, z: -10 };
const PATH_CLEAR = 4.5;
const CHUNK = 192;
const BOUNDS = { minX: -880, maxX: 1400, minZ: -790, maxZ: 790 };
const BLOCKING_ZONES = new Set(['oval', 'lower-oval', 'court', 'pool', 'beach']);
const LUSH_ZONES = new Set(['park', 'garden']);
const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif';
const UP = new THREE.Vector3(0, 1, 0);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, z) {
  return valueNoise(x, z) * 0.6 + valueNoise(x * 2.1 + 17, z * 2.1 - 9) * 0.3 + valueNoise(x * 4.3 - 5, z * 4.3 + 31) * 0.1;
}

const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);
const hex = (v) => new THREE.Color(v);

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len = dx * dx + dz * dz;
  let t = len ? ((px - ax) * dx + (pz - az) * dz) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

function insidePoly(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function polyEdgeDist(px, pz, pts) {
  let m = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    m = Math.min(m, segDist(px, pz, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  }
  return m;
}

class SpatialIndex {
  constructor(cell, pad) {
    this.cell = cell;
    this.pad = pad;
    this.map = new Map();
  }

  key(ix, iz) {
    return ix * 100003 + iz;
  }

  insert(item, minX, minZ, maxX, maxZ) {
    const c = this.cell, p = this.pad;
    for (let ix = Math.floor((minX - p) / c); ix <= Math.floor((maxX + p) / c); ix++) {
      for (let iz = Math.floor((minZ - p) / c); iz <= Math.floor((maxZ + p) / c); iz++) {
        const k = this.key(ix, iz);
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(item);
      }
    }
  }

  query(x, z) {
    return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || [];
  }
}

function roadRadius(road) {
  const walk = road.kind === 'walkway', highway = road.kind === 'highway';
  return Math.max(road.width || 0, walk ? 2.5 : highway ? 10 : road.kind === 'avenue' ? 7.4 : 5.4) / 2 + 0.8;
}

function buildBlocker() {
  const roads = new SpatialIndex(24, 12);
  for (const road of campusRoutes) {
    const r = roadRadius(road);
    for (let i = 0; i < road.pts.length - 1; i++) {
      const [ax, az] = road.pts[i], [bx, bz] = road.pts[i + 1];
      roads.insert({ ax, az, bx, bz, r }, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r);
    }
  }
  const polys = new SpatialIndex(40, 12);
  const lush = [];
  const addPoly = (pts, kind) => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const item = { pts, minX, minZ, maxX, maxZ, kind };
    if (kind === 'lush') lush.push(item);
    else polys.insert(item, minX, minZ, maxX, maxZ);
  };
  for (const b of VSU_BUILDINGS) if (b.pts?.length > 2) addPoly(b.pts, 'building');
  for (const zone of VSU_ZONES) {
    if (!zone.pts?.length) continue;
    if (BLOCKING_ZONES.has(zone.kind)) addPoly(zone.pts, zone.kind);
    else if (LUSH_ZONES.has(zone.kind)) addPoly(zone.pts, 'lush');
    else if (zone.kind === 'creek') {
      for (let i = 0; i < zone.pts.length - 1; i++) {
        const [ax, az] = zone.pts[i], [bx, bz] = zone.pts[i + 1];
        const r = 9;
        roads.insert({ ax, az, bx, bz, r }, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r);
      }
    }
  }

  const onRoad = (x, z, clear) => {
    for (const s of roads.query(x, z)) if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r + clear) return true;
    return false;
  };
  const onFootprint = (x, z, clear, allowBeach=false) => {
    for (const p of polys.query(x, z)) {
      // Seafront's mapped beach zone includes the photographed porch lawn.
      if(allowBeach && p.kind==='beach')continue;
      if (x < p.minX - clear || x > p.maxX + clear || z < p.minZ - clear || z > p.maxZ + clear) continue;
      if (insidePoly(x, z, p.pts) || polyEdgeDist(x, z, p.pts) < clear) return true;
    }
    return false;
  };
  const isLush = (x, z) => lush.some((p) => x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && insidePoly(x, z, p.pts));
  return { onRoad, onFootprint, isLush };
}

function gateFrame(def) {
  const { dirX, dirZ, rightX, rightZ } = def;
  const ax = def.archPos.x, az = def.archPos.z;
  return {
    def,
    ax, az,
    yaw: Math.atan2(-dirX, -dirZ),
    toLocal(x, z) {
      const dx = x - ax, dz = z - az;
      return { lat: dx * rightX + dz * rightZ, s: -(dx * dirX + dz * dirZ) };
    },
    toWorld(lat, s) {
      return { x: ax + lat * rightX - s * dirX, z: az + lat * rightZ - s * dirZ };
    },
  };
}

function mergeGeometries(parts) {
  const pos = [], nor = [], uv = [], col = [];
  const withColor = parts.some((p) => p.color || p.geo.getAttribute('color'));
  for (const { geo, matrix, color } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
    const cc = color || hex('#ffffff');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      if (withColor) {
        if (c) col.push(c.getX(i), c.getY(i), c.getZ(i));
        else col.push(cc.r, cc.g, cc.b);
      }
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (withColor) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const tmpPos = new THREE.Vector3(), tmpQuat = new THREE.Quaternion(), tmpScale = new THREE.Vector3(), tmpEuler = new THREE.Euler();

function mat(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) {
  return new THREE.Matrix4().compose(
    tmpPos.set(x, y, z),
    tmpQuat.setFromEuler(tmpEuler.set(rx, ry, rz, 'YXZ')),
    tmpScale.set(sx, sy, sz),
  );
}

function alignMatrix(a, b, radius) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length() || 1e-4;
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len));
  return new THREE.Matrix4().compose(a.clone(), q, new THREE.Vector3(radius, len, radius));
}

function swayMaterial(material, uTime, mode) {
  const bodies = {
    leaf: 'transformed.x += sin(ph) * 0.03; transformed.z += cos(ph * 0.83) * 0.025;',
    frond: 'float rr = length(transformed.xz); transformed.y += sin(ph * 1.7 + rr * 1.3) * 0.035 * rr; transformed.x += sin(ph) * 0.02 * rr; transformed.z += cos(ph * 0.9) * 0.02 * rr;',
    flag: 'float dd = max(0.0, -position.y); transformed.z += sin(uTime * 6.0 + ip.x * 0.7 + ip.z * 0.5 + position.x * 4.0) * 0.32 * dd;',
    lantern: 'transformed.y += sin(ph * 1.2) * 0.07; transformed.x += sin(ph * 0.9) * 0.05;',
    flap: 'float fid = float(gl_InstanceID); float fa = sin(uTime * 17.0 + fid * 1.7) * 0.95; float ax = abs(position.x); transformed.x = sign(position.x) * ax * cos(fa); transformed.y += ax * sin(fa);',
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
vec3 ip = vec3(0.0);
#endif
float ph = uTime * 1.35 + ip.x * 0.17 + ip.z * 0.13;
${bodies[mode]}`,
    );
  };
  material.customProgramCacheKey = () => `visca-scenery-${mode}`;
  return material;
}

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasTexture(canvas, colorSpace = THREE.SRGBColorSpace) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = colorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function fitFont(ctx, text, maxW, px, weight = '900') {
  let size = px;
  ctx.font = `${weight} ${size}px ${FONT}`;
  while (size > 8 && ctx.measureText(text).width > maxW) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${FONT}`;
  }
  return size;
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function signTexture(w, h, { bg = '#1f8a4c', border = '#f2c14e', ink = '#ffffff', main, sub }) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, bg);
  g.addColorStop(1, '#16683a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const inset = h * 0.07;
  ctx.lineWidth = h * 0.045;
  ctx.strokeStyle = border;
  roundRectPath(ctx, inset, inset, w - inset * 2, h - inset * 2, h * 0.12);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mainY = sub ? h * 0.43 : h * 0.52;
  fitFont(ctx, main, w * 0.88, Math.round(h * (sub ? 0.46 : 0.62)));
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillText(main, w / 2 + h * 0.02, mainY + h * 0.025);
  ctx.fillStyle = ink;
  ctx.fillText(main, w / 2, mainY);
  if (sub) {
    fitFont(ctx, sub, w * 0.8, Math.round(h * 0.17), '700');
    ctx.fillStyle = border;
    ctx.fillText(sub, w / 2, h * 0.77);
  }
  return canvasTexture(c);
}

function emblemTexture() {
  const s = 512, c = createCanvas(s, s), ctx = c.getContext('2d'), m = s / 2;
  ctx.fillStyle = '#f2c14e';
  ctx.beginPath(); ctx.arc(m, m, 254, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1f8a4c';
  ctx.beginPath(); ctx.arc(m, m, 236, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(m, m, 168, 0, Math.PI * 2); ctx.stroke();
  const ring = 'VISAYAS STATE UNIVERSITY • VISCA • ';
  ctx.font = `900 36px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const radius = 202;
  const total = ring.split('').reduce((acc, ch) => acc + ctx.measureText(ch).width, 0);
  let angle = -Math.PI / 2 - (total / radius) / 2;
  for (const ch of ring) {
    const cw = ctx.measureText(ch).width;
    angle += cw / radius / 2;
    ctx.save();
    ctx.translate(m + Math.cos(angle) * radius, m + Math.sin(angle) * radius);
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    angle += cw / radius / 2;
  }
  ctx.fillStyle = '#fff7df';
  ctx.beginPath(); ctx.arc(m, m, 160, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f5a623';
  ctx.lineWidth = 9;
  for (let i = 0; i < 12; i++) {
    const a = Math.PI + (i / 11) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(m + Math.cos(a) * 62, 232 + Math.sin(a) * 62);
    ctx.lineTo(m + Math.cos(a) * 92, 232 + Math.sin(a) * 92);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffc93c';
  ctx.beginPath(); ctx.arc(m, 232, 50, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#3aa655';
  for (const [dx, rot] of [[-46, -0.55], [0, 0], [46, 0.55]]) {
    ctx.save();
    ctx.translate(m + dx, 250);
    ctx.rotate(rot);
    ctx.beginPath(); ctx.ellipse(0, -20, 18, 44, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#1f8a4c';
  ctx.font = `900 84px ${FONT}`;
  ctx.fillText('VSU', m, 336);
  return canvasTexture(c);
}

function reliefTexture() {
  const w = 256, h = 512, c = createCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 7;
  for (let y = 40; y < h; y += 92) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) ctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 4) * 12);
    ctx.stroke();
  }
  ctx.fillStyle = '#d6d6d6';
  for (let y = 86; y < h; y += 92) {
    for (let x = 32; x < w; x += 64) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.6);
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(-1.2);
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  const t = canvasTexture(c, THREE.NoColorSpace);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

function shadowTexture() {
  const s = 64, c = createCanvas(s, s), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(20,40,20,0.55)');
  g.addColorStop(0.6, 'rgba(20,40,20,0.32)');
  g.addColorStop(1, 'rgba(20,40,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return canvasTexture(c);
}

function pennantGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.5, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return g;
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.24 : 0.58;
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
  g.center();
  return g;
}

function paperLanternGeometry() {
  return mergeGeometries([
    { geo: new THREE.SphereGeometry(0.34, 10, 8), matrix: mat(0, 0, 0, 0, 1, 1.2, 1), color: hex('#ffffff') },
    { geo: new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8), matrix: mat(0, 0.42, 0), color: hex('#5a3d2b') },
    { geo: new THREE.CylinderGeometry(0.13, 0.13, 0.08, 8), matrix: mat(0, -0.42, 0), color: hex('#5a3d2b') },
  ]);
}

function butterflyGeometry() {
  const g = new THREE.BufferGeometry();
  const v = [
    0, 0, 0.12, -0.3, 0, 0.2, -0.26, 0, -0.04,
    0, 0, 0.12, -0.26, 0, -0.04, 0, 0, -0.08,
    0, 0, -0.08, -0.26, 0, -0.04, -0.18, 0, -0.24,
    0, 0, 0.12, 0, 0, -0.08, 0.26, 0, -0.04,
    0, 0, 0.12, 0.26, 0, -0.04, 0.3, 0, 0.2,
    0, 0, -0.08, 0.18, 0, -0.24, 0.26, 0, -0.04,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

class Batch {
  constructor(group, kinds) {
    this.group = group;
    this.kinds = kinds;
    this.buckets = new Map();
    this.counts = {};
  }

  add(kind, matrix, color) {
    const e = matrix.elements;
    const key = `${kind}|${Math.floor(e[12] / CHUNK)}|${Math.floor(e[14] / CHUNK)}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { kind, items: [] }));
    b.items.push(matrix, color || null);
    this.counts[kind] = (this.counts[kind] || 0) + 1;
  }

  build() {
    const white = hex('#ffffff');
    let meshes = 0;
    for (const [key, { kind, items }] of this.buckets) {
      const def = this.kinds[kind];
      const n = items.length / 2;
      const mesh = new THREE.InstancedMesh(def.geometry, def.material, n);
      mesh.name = `scenery:${key}`;
      for (let i = 0; i < n; i++) {
        mesh.setMatrixAt(i, items[i * 2]);
        mesh.setColorAt(i, items[i * 2 + 1] || white);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = !!def.castShadow;
      mesh.receiveShadow = !!def.receiveShadow;
      if (def.renderOrder) mesh.renderOrder = def.renderOrder;
      this.group.add(mesh);
      meshes++;
    }
    this.buckets.clear();
    return meshes;
  }
}

export function buildScenery(scene, ground) {
  const G = (x, z) => {
    const v = ground(x, z);
    return Number.isFinite(v) ? v : 0;
  };
  const rng = mulberry32(0x5653551);
  const rand = (a, b) => a + (b - a) * rng();
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const uTime = { value: 0 };
  const group = new THREE.Group();
  group.name = 'Visca scenery';
  scene.add(group);

  const blocker = buildBlocker();
  const frames = Object.values(VSU_GATES).map(gateFrame);
  const upper = frames.find((f) => f.def.id === 'upper-main') || frames[0];
  const lower = frames.find((f) => f !== upper);

  const onLand = (x, z) => x > getCoastlineX(z) + 22 && G(x, z) > 0.6;
  const isFree = (x, z, clear) =>
    x > BOUNDS.minX && x < BOUNDS.maxX && z > BOUNDS.minZ && z < BOUNDS.maxZ
    && !inPond(x,z)
    && Math.hypot(x-463,z+277)>54 && Math.hypot(x-269,z-85)>19 && Math.hypot(x-132,z+377)>22 && Math.hypot(x+195,z-34)>13 && Math.hypot(x-274,z-202)>9 && !(x>545 && x<608 && z>90 && z<165)
    && Math.hypot(x+52,z-280)>4 && Math.hypot(x-421,z+45)>12 && !inRainTreeGrove(x,z) && onLand(x, z) && !blocker.onRoad(x, z, clear) && !blocker.onFootprint(x, z, clear);

  const gateArea = (f, x, z, r) => {
    const { lat, s } = f.toLocal(x, z);
    return Math.abs(lat) < 14 + r && s > -8 - r && s < 6 + r;
  };
  const inCorridor = (f, x, z, r, sMin, sMax) => {
    const { lat, s } = f.toLocal(x, z);
    return s > sMin - r && s < sMax + r && Math.abs(lat) < PATH_CLEAR + r;
  };
  const viewSpan = upper.toLocal(VIEW.x, VIEW.z).s;
  const inViewWedge = (x, z, r) => {
    const { lat, s } = upper.toLocal(x, z);
    if (s < -14 || s > viewSpan + 2) return false;
    const half = s < -2 ? 6 : PATH_CLEAR + Math.max(0, viewSpan - s) * 0.42;
    return Math.abs(lat) < half + r;
  };
  const reserved = (x, z, r) =>
    frames.some((f) => gateArea(f, x, z, r))
    || inCorridor(upper, x, z, r, -30, viewSpan + 16)
    || (lower && inCorridor(lower, x, z, r, -25, 30))
    || Math.hypot(x+71.5,z-178.7)<7+r
    || Math.hypot(x-134,z+388)<24+r
    || Math.hypot(x-165,z+381)<22+r
    || inViewWedge(x, z, r);

  const placed = new SpatialIndex(16, 8);
  const crowded = (x, z, r) => {
    for (const p of placed.query(x, z)) if (Math.hypot(p.x - x, p.z - z) < p.r + r) return true;
    return false;
  };
  const claim = (x, z, r) => {
    const item = { x, z, r };
    placed.insert(item, x - r, z - r, x + r, z + r);
  };

  const timber=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  const leaves=mode=>swayMaterial(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}),uTime,mode);
  const leafMat=leaves('leaf');
  const plant=(shape,material=leafMat,bend)=>({
    geometry:plantGeometry(shape,bend),material,castShadow:true,receiveShadow:true,
  });
  const kinds = {
    rain:plant(tri=>rainTree({face:(c,...p)=>tri(...p,c)},1,1,7),timber),
    trunk:plant(wood,timber),
    blob:plant(crown),
    parasol:plant(parasol),
    shrub:plant(shrub),
    fern:plant(fern),
    palmTrunkA:plant(stem,timber,.5),
    palmTrunkB:plant(stem,timber,1.6),
    palmCrown:plant(coconut,leaves('frond')),
    bloom: {
      geometry: new THREE.IcosahedronGeometry(1, 0),
      material: swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.55, flatShading: true }), uTime, 'leaf'),
      castShadow: false, receiveShadow: true,
    },
    box: {
      geometry: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      material: new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      castShadow: true, receiveShadow: true,
    },
    pole: {
      geometry: new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0),
      material: new THREE.MeshStandardMaterial({ roughness: 0.7 }),
      castShadow: true, receiveShadow: false,
    },
    pennant: {
      geometry: pennantGeometry(),
      material: swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), uTime, 'flag'),
      castShadow: true, receiveShadow: false,
    },
    shadow: {
      geometry: new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2),
      material: new THREE.MeshBasicMaterial({
        map: shadowTexture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
      }),
      renderOrder: 1,
    },
  };
  const batch = new Batch(group, kinds);
  const stats = { trees: 0, palms: 0, bushes: 0, tufts: 0, heroPalms: 0, heroTrees: 0, pennants: 0, lanterns: 0, gates: 0 };

  const groundNormal = (x, z) => {
    const hx = G(x + 1, z) - G(x - 1, z), hz = G(x, z + 1) - G(x, z - 1);
    return new THREE.Vector3(-hx / 2, 1, -hz / 2).normalize();
  };
  const addShadow = (x, z, r) => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, groundNormal(x, z));
    batch.add('shadow', new THREE.Matrix4().compose(new THREE.Vector3(x, G(x, z) + 0.07, z), q, new THREE.Vector3(r, 1, r)));
  };

  const FLOWERING = ['#ff9ec4', '#ff6a3d', '#ffd23f', '#c39bff', '#ff7aa8'];
  const canopyColor = () => (rng() < 0.05 ? hex(pick(FLOWERING)) : hsl(rand(0.22, 0.36), rand(0.45, 0.66), rand(0.33, 0.5)));
  const trunkColor = () => hsl(rand(0.06, 0.09), rand(0.35, 0.5), rand(0.25, 0.36));
  const shade = (c, k) => c.clone().offsetHSL(rand(-0.015, 0.015), 0, k);

  const extentOf = { round: 2.6, umbrella: 4.6, tall: 2.3, bush: 1.3 };

  function addTree(x, z, species, size, color = canopyColor()) {
    if(Math.hypot(x-516,z+147)<8||species==='bush'&&Math.hypot(x-288,z-84)<6)return;
    const y = G(x, z);
    const yaw = rand(0, Math.PI * 2);
    // Do not advance the campus-wide placement sequence for new details.
    const tc = trunkColor().lerp(hex('#e8cbab'),.25);
    const tone=hash2(Math.round(x*10),Math.round(z*10));
    const tree=(height,spread)=>{
      batch.add('trunk',mat(x,y-.12,z,yaw,spread,height+.12,spread),tc);
      if(tone<.47 && !blocker.onRoad(x,z,1.14)){
        const s=.8+tone*1.3;
        batch.add('fern',mat(x+.24*Math.sin(yaw),y-.025,z+.24*Math.cos(yaw),yaw,s,s,s));
      }
    };
    const blob = (lx, ly, lz, r, sy = 1, k = 0) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const kind=species==='bush'?'shrub':species==='umbrella'?'parasol':'blob';
      const shape=kind==='parasol'?1.56:1;
      const rotation=rand(0,6.28);
      const hue=shade(color,k);
      const light=hue.r>hue.g?0.56:0.77;
      hue.lerp(hex('#daf1a0'),light*.42).multiplyScalar(.84+.35*tone);
      batch.add(kind,mat(x+lx*c-lz*s,y+ly,z+lx*s+lz*c,rotation,
        r*1.1,r*sy*shape,r*(.96+tone*.22),.12*Math.sin(rotation),.16*Math.cos(yaw+rotation)),hue);
    };
    if (species === 'bush') {
      const n = 2 + Math.floor(rng() * 2);
      for (let i = 0; i < n; i++) blob(rand(-0.6, 0.6) * size, 0.45 * size, rand(-0.6, 0.6) * size, rand(0.6, 0.95) * size, 0.85, rand(-0.04, 0.05));
      addShadow(x, z, extentOf.bush * size);
      stats.bushes++;
      return;
    }
    if(species==='umbrella'&&tone<.79){
      const spread=4.75*size;
      batch.add('rain',mat(x,y-.13,z,yaw,spread,size*(5.55+tone),spread*(.9+.18*tone)),hex('#e1f1dd'));
    }else if (species === 'umbrella') {
      const h = 3.1 * size;
      tree(h+1.52*size,4.55*size);
      blob(0, h + 1.9 * size, 0, 2.3 * size, 0.55, 0.04);
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2);
        blob(Math.cos(a) * 2.6 * size, h + rand(1.2, 1.7) * size, Math.sin(a) * 2.6 * size, rand(1.5, 1.9) * size, 0.55, rand(-0.04, 0.03));
      }
    } else if (species === 'tall') {
      const h = 3.4 * size;
      tree(h+1.77*size,2.95*size);
      blob(0, h + 1.4 * size, 0, 1.75 * size, 1, -0.03);
      blob(0.25 * size, h + 2.8 * size, 0, 1.4 * size, 1, 0.02);
      blob(-0.15 * size, h + 3.9 * size, 0.1 * size, 0.95 * size, 1, 0.06);
      for (let i = 0; i < 2; i++) {
        const a = rand(0, 6.28);
        blob(Math.cos(a) * 1.3 * size, h + rand(1.4, 2.4) * size, Math.sin(a) * 1.3 * size, rand(0.9, 1.15) * size, 1, rand(-0.02, 0.04));
      }
    } else {
      const h = 2.1 * size;
      tree(h+1.6*size,2.92*size);
      const cy = h + 1.5 * size;
      blob(0, cy, 0, 1.9 * size, 0.95, 0);
      const n = 3 + Math.floor(rng() * 2);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        const d = rand(1.1, 1.5) * size;
        blob(Math.cos(a) * d, cy + rand(-0.5, 0.7) * size, Math.sin(a) * d, rand(1.05, 1.45) * size, 0.95, rand(-0.05, 0.06));
      }
      blob(rand(-0.3, 0.3) * size, cy + 1.3 * size, rand(-0.3, 0.3) * size, 1.1 * size, 1, 0.07);
    }
    addShadow(x, z, extentOf[species] * size * 1.05);
    stats.trees++;
  }

  function addPalm(x, z, height, leanYaw = rand(0, Math.PI * 2), bent = rng() < 0.55) {
    const y = G(x, z);
    if(height>4&&x>81&&x<117&&z< -370&&z> -415)height=1.35;
    const scale=Math.min(1,height/4);
    const girth = rand(0.9, 1.15)*scale;
    const bend = bent ? 1.6 : 0.5;
    batch.add(bent ? 'palmTrunkB' : 'palmTrunkA', mat(x, y - 0.25, z, leanYaw, girth, height + 0.25, girth), hsl(0.08, 0.2, rand(0.49, .68)));
    const off = bend * girth;
    const cx = x + Math.cos(leanYaw) * off, cz = z - Math.sin(leanYaw) * off;
    const s = rand(0.9, 1.15)*scale;
    batch.add('palmCrown', mat(cx, y + height, cz, rand(0, 6.28), s, s, s, rand(-0.06, 0.06), rand(-0.06, 0.06)), hsl(rand(0.24, 0.3), rand(0.25, 0.45), rand(0.85, 1)));
    addShadow(cx, cz, 2.4 * s);
    stats.palms++;
  }

  function addTuft(x, z, bloomColor, scale = 1, lift = 0) {
    const y = G(x, z) + lift;
    batch.add('shrub', mat(x, y + 0.08 * scale, z, rand(0, 6.28), 0.42 * scale, 0.26 * scale, 0.42 * scale), hsl(rand(0.25, 0.33), 0.6, rand(0.32, 0.42)));
    const n = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = rand(0.05, 0.28) * scale;
      const r = rand(0.07, 0.11) * scale;
      batch.add('bloom', mat(x + Math.cos(a) * d, y + rand(0.26, 0.4) * scale, z + Math.sin(a) * d, rng() * 6.28, r), bloomColor);
    }
    stats.tufts++;
  }

  const BLOOMS = ['#ff5e9c', '#ffd23f', '#ff8c42', '#ffffff', '#b388ff', '#ff4d4d', '#7fd8ff'];

  function addGardenBed(f, lat, s, len, width) {
    const c = f.toWorld(lat, s);
    if (!isFree(c.x, c.z, Math.max(len, width) * 0.5)) return false;
    const y = G(c.x, c.z);
    const yaw = f.yaw;
    const along = f.toWorld(lat, s + 1);
    const ax = along.x - c.x, az = along.z - c.z;
    const right = f.toWorld(lat + 1, s);
    const rx = right.x - c.x, rz = right.z - c.z;
    const curb = hex('#f3ead2');
    batch.add('box', mat(c.x, y - 0.3, c.z, yaw, width, 0.55, len), hex('#5b3f26'));
    for (const sgn of [-1, 1]) {
      batch.add('box', mat(c.x + rx * sgn * width * 0.5, y - 0.3, c.z + rz * sgn * width * 0.5, yaw, 0.22, 0.62, len + 0.22), curb);
      batch.add('box', mat(c.x + ax * sgn * len * 0.5, y - 0.3, c.z + az * sgn * len * 0.5, yaw, width + 0.22, 0.62, 0.22), curb);
    }
    const palette = [pick(BLOOMS), pick(BLOOMS), pick(BLOOMS)].map(hex);
    const rows = Math.max(2, Math.round(width / 0.7));
    const cols = Math.max(3, Math.round(len / 0.7));
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const u = ((i + 0.5) / rows - 0.5) * (width - 0.4), v = ((j + 0.5) / cols - 0.5) * (len - 0.4);
        addTuft(c.x + rx * u + ax * v, c.z + rz * u + az * v, palette[(i + j) % palette.length], rand(0.85, 1.15));
      }
    }
    for (const sgn of [-1, 1]) {
      const bx = c.x + ax * sgn * (len * 0.5 + 0.9), bz = c.z + az * sgn * (len * 0.5 + 0.9);
      if (!blocker.onRoad(bx, bz, 0.6)) addTree(bx, bz, 'bush', rand(0.8, 1), hsl(rand(0.27, 0.33), 0.55, 0.36));
    }
    return true;
  }

  const gateMats = {
    ...Object.fromEntries(Object.entries({
      iron:0x283239,brass:0xa78d52,glasslight:0xffefad,cell:0x405c73,trim:0xbac0bb,
      drive:0x656e70,joint:0x727b70,sandstone:0xd6cca9,myrtle:0x658838,juniper:0x214e31,
      ixora:0xd94724,flax:0xaec22b,leaf:0x6b9e23,lemon:0xefd556,plaster:0xe4e5d9
    }).map(([key,color])=>[key,new THREE.MeshLambertMaterial({color})])),
    white: new THREE.MeshStandardMaterial({ color: '#fbfaf4', roughness: 0.35 }),
    relief: new THREE.MeshStandardMaterial({ color: '#fdfcf7', roughness: 0.4, bumpMap: reliefTexture(), bumpScale: .65 }),
    cream: new THREE.MeshStandardMaterial({ color: '#efe3c6', roughness: 0.72 }),
    silver: new THREE.MeshStandardMaterial({color:'#cbd1d4',roughness:.51,metalness:.18}),
    lattice: new THREE.MeshStandardMaterial({color:'#63ada4',roughness:.65}),
    seam: new THREE.MeshStandardMaterial({color:'#455260',roughness:.75}),
    hedge: new THREE.MeshStandardMaterial({color:'#517d2c',roughness:.85}),
    green: new THREE.MeshStandardMaterial({ color: '#1f8a4c', roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: 0.32, metalness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({ color: '#2d4f6c', roughness: 0.18, metalness: 0.2 }),
    wood: new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.9 }),
    soil: new THREE.MeshStandardMaterial({ color: '#5b3f26', roughness: 1 }),
    red: new THREE.MeshStandardMaterial({ color: '#e84a3c', roughness: 0.55 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#f6c33b', roughness: 0.55 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcf6b', emissiveIntensity: 0.9, roughness: 0.4 }),
  };
  const gateParts = new Map();
  const part = (key, geo, matrix) => {
    let list = gateParts.get(key);
    if (!list) gateParts.set(key, (list = []));
    list.push({ geo, matrix });
  };
  const signMaterials = [];
  const signMesh = (texture, w, h, matrix, emissive = 0.22) => {
    const m = new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: emissive, roughness: 0.55 });
    signMaterials.push(m);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.applyMatrix4(matrix);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const unitBox = new THREE.BoxGeometry(1,1,1);
  const globe = new THREE.SphereGeometry(1,12,9);
  const plinth = new THREE.CylinderGeometry(1.47,1.53,2.3,32);
  // The pillars in VSU's 2025 photograph have opposing cut crowns, not spires.
  const pillars = [-1,1].map(side => {
    const geo = new THREE.CylinderGeometry(1.32,1.48,9,48,20);
    const p = geo.attributes.position;
    for(let i=0;i<p.count;i++){
      const t=(p.getY(i)+4.5)/9;
      p.setY(i,p.getY(i)-side*p.getX(i)*.45*t**6);
    }
    geo.computeVertexNormals();
    return geo;
  });
  const roofGeo = new THREE.ConeGeometry(2.75, 1.3, 4).rotateY(Math.PI / 4);
  const lampGeo = new THREE.SphereGeometry(0.16, 10, 8);

  const emblem = emblemTexture();
  const nameplate = createCanvas(2048,128);
  const lettering = nameplate.getContext('2d');
  lettering.font='bold 111px Georgia, serif';
  lettering.textAlign='center';lettering.fillStyle='#24373f';
  lettering.fillText('VISAYAS STATE UNIVERSITY',1024,108,2010);
  const nameMap=canvasTexture(nameplate);
  const heart = createCanvas(640,180), label = heart.getContext('2d');
  label.fillStyle='#087047';label.fillRect(0,0,640,180);
  label.font='900 155px Arial';label.fillStyle='#ffe053';label.fillText('V S U',180,147,430);
  label.fillStyle='#d52335';label.beginPath();label.moveTo(90,151);
  label.bezierCurveTo(-90,10,92,0,90,57);label.bezierCurveTo(125,-23,245,55,90,151);label.fill();
  const heartMap=canvasTexture(heart);
  const guardSign = signTexture(512, 128, { bg: '#ffffff', border: '#1f8a4c', ink: '#1f8a4c', main: 'GUARD HOUSE' });

  function buildGate(f) {
    const { def } = f;
    const archY = G(f.ax, f.az);
    const world = new THREE.Matrix4().compose(new THREE.Vector3(f.ax, archY, f.az), new THREE.Quaternion().setFromAxisAngle(UP, f.yaw), new THREE.Vector3(1, 1, 1));
    const W = (local) => new THREE.Matrix4().multiplyMatrices(world, local);
    const localGround = (lat, s) => {
      const p = f.toWorld(lat, s);
      return G(p.x, p.z) - archY;
    };
    const roadHalf = Math.max(4.6, (def.roadWidth || 9.2) * 0.5);
    const ox = 12.2, beamY = 5.45;
    const box = (key,x,y,z,w,h,d,angle=0) => part(key,unitBox,W(mat(x,y,z,0,w,h,d,0,angle)));
    const orb = (key,x,y,z,a,b=a,c=a) => part(key,globe,W(mat(x,y,z,0,a,b,c)));
    function line(key,ax,ay,bx,by,z,w=.085){
      box(key,(ax+bx)/2,(ay+by)/2,z,Math.hypot(bx-ax,by-ay),w,w,Math.atan2(by-ay,bx-ax));
    }
    // Cellular metalwork above the pedestrian gates and behind the seal.
    function screen(x,y,w,h,cols,rows){
      const nodes=[];
      for(let j=0;j<=rows;j++){
        nodes[j]=[];
        for(let i=0;i<=cols;i++){
          const xx=x+w*((i+(i&&i<cols?.25*Math.sin(j*3.1+i*7):0))/cols-.5);
          const yy=y+h*((j+(j&&j<rows?.24*Math.cos(i*8+j*4):0))/rows-.5);
          nodes[j].push([xx,yy]);
          if(i)line('lattice',...nodes[j][i-1],xx,yy,.04);
          if(j)line('lattice',...nodes[j-1][i],xx,yy,.04);
          if(i&&j&&(i+j)%3===1)line('lattice',...nodes[j-1][i-1],xx,yy,.04);
        }
      }
    }
    box('seam',0,-.18,0,4.55,.72,1.95);
    for(const side of [-1,1]){
      const x=side*ox, y=localGround(x,0);
      if(f===upper){
        part('white',plinth,W(mat(x,y+.76,0)));
        part('relief',pillars[side<0?0:1],W(mat(x,y+6.24,0)));
        for(const h of [1.65,1.94,6.3])part('white',plinth,W(mat(x,y+h,0,0,1.05,.083,1.05)));
        // Carved relief bands, the circular openings and projecting figures.
        for(const h of [9.16,9.8])orb('seam',x+side*.2,y+h,1.325,.18,.19,.082);
        for(const k of [-1,1]){
          const xx=x+k*.64, yy=y+(k===side?4.2:7.75);
          orb('white',xx,yy,1.18,.34,.82,.33);
          orb('white',xx,yy+.92,1.18,.225,.28,.235);
          line('white',xx,yy+.46,xx+k*.92,yy+.18,1.24,.22);
          line('white',xx+k*.92,yy+.18,xx+k*1.44,yy+.41,1.24,.16);
          line('white',xx,yy-.58,xx+k*.19,yy-1.46,1.22,.3);
        }
        box('cream',side*10.46,y+.38,0,1.04,1.98,.73);
      }else{
        box('lamp',side*5,beamY-.18,0,5.55,.045,.22);
        // Both wrought-iron leaves stand open along each travel lane.
        for(const offset of [2.26,7.55]){
          const xx=side*offset;
          for(let j=0;j<15;j++){
            const z=.09+j*.197, h=2.36+.24*Math.sin(Math.PI*j/14);
            box('soil',xx,h*.5+.11,z,.046,h,.046);
            orb('gold',xx,h+.12,z,.045,.082,.045);
          }
          for(const h of [.14,1.11,2.22])box('soil',xx,h,1.47,.085,.08,2.86);
          for(let j=0;j<4;j++)for(const angle of [-.62,.62])
            part('soil',unitBox,W(mat(xx,.62,.43+j*.69,0,.075,1.17,.052,angle,0)));
        }
      }
      box('cream',side*5,beamY,0,5.84,.32,.49);
      for(const px of [7.78,9.85]){
        const top=px<8?beamY:4.47;
        box('cream',side*px,(top-.8)/2,0,.30,top+.95,.45);
        orb('white',side*px,top+.34,0,.195);
      }
      for(const h of [3.17,4.45])box('cream',side*8.82,h,0,2.16,.19,.33);
      if(f===upper){
        const row=[[0,.46],[.19,.60],[.39,.37],[.61,.63],[.80,.44],[1,.57]];
        const pt=(x,y)=>[side*(7.91+1.82*x),3.24+1.13*y];
        for(let i=1;i<row.length;i++){
          const [x,y]=row[i],p=pt(x,y);
          line('lattice',...pt(...row[i-1]),...p,0,.095);
          if(i===row.length-1)break;
          line('lattice',...p,...pt(x+(i%2?.07:-.06),1),0,.088);
          line('lattice',...p,...pt(x+(i%2?-.08:.07),0),0,.088);
        }
      }else screen(side*8.8,3.81,1.83,1.15,3,2);
      box('seam',side*1.59,3.47,0,1.15,7.07,1.46);
      for(let i=0;i<3;i++)box('silver',side*1.59,1.01+i*2.02,0,1.12,1.991,1.49);
      box('silver',side*1.59,6.54,0,1.12,.96,1.49);
    }
    box('silver',0,6.54,0,2.06,.96,1.49);
    box('silver',0,2.63,0,2.1,.22,1.35);
    if(f!==upper)screen(0,3.12,2.11,5.85,3,8);
    const letters=signMesh(nameMap,4.6,.31,W(mat(0,7.207,.49)),.12);
    letters.material.transparent=true;letters.material.alphaTest=.3;
    const seal = new THREE.MeshStandardMaterial({map:emblem,roughness:.6,side:THREE.DoubleSide});
    signMaterials.push(seal);
    const disc=new THREE.Mesh(new THREE.CircleGeometry(.78,48),seal);
    disc.applyMatrix4(W(mat(0,4.59,.31)));group.add(disc);
    if(f===upper){
    buildEntrance({ground:localGround,box,orb,part,W,mat});
    box('green',0,.64,3.85,3.99,1.32,.32);
    signMesh(heartMap,3.96,1.13,W(mat(0,.704,4.02)),.18);


    }else{
      for(let i=-2;i<=2;i++){
        orb('stone',i*.71,.23,1.05,.33,.36,.33);
        orb('hedge',i*.71,.56,1.05,.38,.42,.37);
      }
    }
    const candidates = [[14, -7], [-14, -7], [16, 1], [-16, 1]];
    for (const [lx, ls] of candidates) {
      const p = f.toWorld(lx, ls);
      if (blocker.onRoad(p.x, p.z, 2.3) || blocker.onFootprint(p.x, p.z, 2.3)) continue;
      const gy = localGround(lx, ls);
      const ry = lx > 0 ? -Math.PI / 2 : Math.PI / 2;
      const G2 = (m) => W(new THREE.Matrix4().multiplyMatrices(mat(lx, gy, ls, ry), m));
      part('stone', unitBox, G2(mat(0, -0.6, 0, 0, 3.6, 0.85, 3.2)));
      part('white', unitBox, G2(mat(0, 1.4, 0, 0, 3.2, 2.6, 2.8)));
      part('glass', unitBox, G2(mat(0, 1.55, 1.42, 0, 2.4, 1.05, 0.06)));
      part('glass', unitBox, G2(mat(1.62, 1.55, 0.2, 0, 0.06, 1.05, 1.6)));
      part('glass', unitBox, G2(mat(-1.62, 1.55, 0.2, 0, 0.06, 1.05, 1.6)));
      part('wood', unitBox, G2(mat(0.6, 1.0, -1.42, 0, 0.9, 1.9, 0.06)));
      part('green', unitBox, G2(mat(0, 2.78, 0, 0, 3.9, 0.16, 3.5)));
      part('green', roofGeo, G2(mat(0, 3.5, 0)));
      part('gold', new THREE.SphereGeometry(0.14, 10, 8), G2(mat(0, 4.2, 0)));
      part('lamp', lampGeo, G2(mat(1.3, 2.45, 1.55)));
      signMesh(guardSign, 2.2, 0.55, G2(mat(0, 2.38, 1.43)), 0.12);
      const bx = Math.sign(lx) * (roadHalf + 2.8), bs = ls + 0.5;
      const bdy = localGround(bx, bs);
      part('yellow', unitBox, W(mat(bx, bdy - 0.3, bs, 0, 0.36, 1.45, 0.36)));
      const armAngle = 1.35;
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6, L = 4.2;
        const along = t * L;
        const xx = bx - Math.sign(lx) * Math.cos(armAngle) * along;
        const yy = bdy + 1.05 + Math.sin(armAngle) * along;
        part(k % 2 ? 'white' : 'red', unitBox, W(mat(xx, yy, bs, 0, L / 6, 0.14, 0.14, 0, Math.sign(lx) * -armAngle)));
      }
      break;
    }

    const ringTufts = (lat, s, count, r0, r1, scale, lift) => {
      const cy = Math.min(localGround(lat, s), 1.5);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.2, 0.2), d = rand(r0, r1);
        const p = f.toWorld(lat + Math.cos(a) * d, s + Math.sin(a) * d);
        addTuft(p.x, p.z, hex(BLOOMS[i % BLOOMS.length]), scale, archY + cy + lift - G(p.x, p.z));
      }
    };
    for (const sgn of [-1, 1]) {
      ringTufts(sgn * ox, 0, 16, 1.4, 2.0, 0.85, 0.36);

    }
    stats.gates++;
    return { archY, beamY: archY + beamY, ox };
  }

  const lanternBase = [];
  const starBase = [];
  const ropeColor = hex('#4a3a2a');
  const PENNANT_COLORS = ['#ff4d6d', '#ffd23f', '#3ec7ff', '#7ed957', '#ff8c42', '#b388ff', '#ffffff'].map(hex);

  function stringBetween(a, b, sag, withLanterns) {
    const n = Math.max(4, Math.round(a.distanceTo(b) / 0.9));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= sag * 4 * t * (1 - t);
      pts.push(p);
    }
    for (let i = 0; i < n; i++) batch.add('pole', alignMatrix(pts[i], pts[i + 1], 0.02), ropeColor);
    const dir = new THREE.Vector3().subVectors(b, a);
    dir.y = 0;
    dir.normalize();
    const zAxis = new THREE.Vector3().crossVectors(dir, UP).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, dir);
    for (let i = 1; i < n; i++) {
      const m = new THREE.Matrix4().makeBasis(dir, yAxis, zAxis).setPosition(pts[i]);
      batch.add('pennant', m, PENNANT_COLORS[(i + Math.floor(a.x)) % PENNANT_COLORS.length]);
      stats.pennants++;
    }
    if (withLanterns) {
      for (const t of [0.19, 0.81]) {
        const i = Math.round(t * n);
        const p = pts[i].clone();
        batch.add('pole', alignMatrix(new THREE.Vector3(p.x, p.y - 0.35, p.z), p, 0.012), ropeColor);
        p.y -= 0.8;
        lanternBase.push({ p, color: hex(pick(['#ff5a4e', '#ffb02e', '#ff6fa8', '#ffd23f'])) });
      }
    }
  }

  function frameApproach(f, { sStart, sEnd, step, festive, gate }) {
    const poles = { '-1': [], 1: [] };
    for (let s = sStart; s <= sEnd + 0.01; s += step) {
      for (const sgn of [-1, 1]) {
        const p = f.toWorld(sgn * 5.7, s);
        if (blocker.onRoad(p.x, p.z, -0.6) || blocker.onFootprint(p.x, p.z, 0.4) || !onLand(p.x, p.z)) continue;
        const y = G(p.x, p.z);
        const h = 6.4;
        batch.add('pole', mat(p.x, y - 0.3, p.z, 0, 0.09, h + 0.3, 0.09), hex('#c9a46a'));
        batch.add('box', mat(p.x, y - 0.05, p.z, f.yaw, 0.5, 0.35, 0.5), hex('#f3ead2'));
        const top = new THREE.Vector3(p.x, y + h, p.z);
        poles[sgn].push({ s, top });
        starBase.push({ p: new THREE.Vector3(p.x, y + h + 0.55, p.z), yaw: f.yaw, color: hex(pick(['#ffd23f', '#ff5a4e', '#ff6fa8', '#3ec7ff', '#7ed957'])) });
      }
    }
    for (const sgn of [-1, 1]) {
      const list = poles[sgn];
      for (let i = 0; i < list.length - 1; i++) {
        if (list[i + 1].s - list[i].s > step * 2.2) continue;
        stringBetween(list[i].top.clone().setY(list[i].top.y - 0.9), list[i + 1].top.clone().setY(list[i + 1].top.y - 0.9), 0.55, false);
      }
    }
    if (festive) {
      const left = poles['-1'], right = poles['1'];
      for (const l of left) {
        const r = right.find((q) => Math.abs(q.s - l.s) < 0.1);
        if (r) stringBetween(l.top, r.top, 0.65, true);
      }
      if (gate) {
        for (const sgn of [-1, 1]) {
          const first = poles[sgn][0];
          if (!first) continue;
          const o = f.toWorld(sgn * gate.ox, 0);
          stringBetween(new THREE.Vector3(o.x, gate.archY + 10.1, o.z), first.top, 1.1, false);
        }
      }
    }
  }

  function heroPalms(f, sStart, sEnd, step) {
    for (let s = sStart; s <= sEnd + 0.01; s += step) {
      for (const sgn of [-1, 1]) {
        const ss = s + (sgn > 0 ? step * 0.5 : 0);
        for (const extra of [0, 1.4, 2.8, 4.2]) {
          const lat = sgn * (7.6 + extra);
          const p = f.toWorld(lat, ss);
          if (!isFree(p.x, p.z, 0.6) || crowded(p.x, p.z, 1.6)) continue;
          if (inCorridor(f, p.x, p.z, 1.2, -30, 60)) continue;
          const outward = f.toWorld(lat + sgn, ss);
          const lean = Math.atan2(-(outward.z - p.z), outward.x - p.x);
          addPalm(p.x, p.z, rand(7.2, 10.2), lean + rand(-0.35, 0.35), true);
          claim(p.x, p.z, 1.6);
          stats.heroPalms++;
          break;
        }
      }
    }
  }

  function heroGroves(f, sMin, sMax, latMin, latMax, perRow) {
    for (let s = sMin; s <= sMax; s += 6.5) {
      for (const sgn of [-1, 1]) {
        for (let k = 0; k < perRow; k++) {
          const lat = sgn * rand(latMin, latMax), ss = s + rand(-2.5, 2.5);
          const p = f.toWorld(lat, ss);
          const species = rng() < 0.5 ? 'round' : rng() < 0.5 ? 'tall' : 'umbrella';
          const size = rand(1.05, 1.45);
          const r = extentOf[species] * size * 0.7;
          if (!isFree(p.x, p.z, r) || reserved(p.x, p.z, r) || crowded(p.x, p.z, r)) continue;
          addTree(p.x, p.z, species, size);
          claim(p.x, p.z, r);
          stats.heroTrees++;
        }
      }
    }
  }

  buildGate(upper);
  const lowerGate = lower ? buildGate(lower) : null;

  for (const [lat, s] of [[-16.5, 5.5], [16.5, 5.5]]) {
    const p = upper.toWorld(lat, s);
    if (isFree(p.x, p.z, 3) && !crowded(p.x, p.z, 3)) {
      addTree(p.x, p.z, 'round', 1.35, hex(lat < 0 ? '#559440' : '#306946'));
      claim(p.x, p.z, 3);
      stats.heroTrees++;
    }
  }

  for (const sgn of [-1, 1]) {
    for (const [lat, s] of [[15, -3], [17.5, 1.5], [20, -6], [16, 6.5], [22.5, 3]]) {
      const p = upper.toWorld(sgn * lat, s);
      if (!isFree(p.x, p.z, 0.8) || crowded(p.x, p.z, 1.6)) continue;
      const out = upper.toWorld(sgn * (lat + 1), s);
      addPalm(p.x, p.z, rand(8, 11), Math.atan2(-(out.z - p.z), out.x - p.x) + rand(-0.4, 0.4), true);
      claim(p.x, p.z, 1.6);
      stats.heroPalms++;
    }
  }
  heroPalms(upper, 14, viewSpan + 4, 6);
  // The sculpted entrance is kept clear of festival poles.
  for (const s of [17, 23, 29]) {
    for (const sgn of [-1, 1]) {
      const ss = s + (sgn > 0 ? 3 : 0);
      if (!addGardenBed(upper, sgn * 8.9, ss, 4.2, 1.8)) addGardenBed(upper, sgn * 10.6, ss, 3.6, 1.6);
    }
  }
  heroGroves(upper, -22, viewSpan + 14, 12, 26, 2);
  if (lower) {
    heroPalms(lower, 8, 26, 8);
    frameApproach(lower, { sStart: 6, sEnd: 24, step: 9, festive: false, gate: lowerGate });
    for (const s of [12, 21]) for (const sgn of [-1, 1]) addGardenBed(lower, sgn * 8.9, s, 3.6, 1.6);
    heroGroves(lower, -16, 30, 12, 22, 1);
  }

  for (let i = 0; i < 260; i++) {
    const a = rng() * Math.PI * 2, d = 6 + Math.sqrt(rng()) * 46;
    const x = SPAWN.x + Math.cos(a) * d, z = SPAWN.z + Math.sin(a) * d;
    if (!isFree(x, z, 0.4) || inCorridor(upper, x, z, 0.6, -30, viewSpan + 16) || frames.some((f) => gateArea(f, x, z, 0))) continue;
    const c = hex(pick(BLOOMS));
    const n = 1 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k++) addTuft(x + rand(-0.7, 0.7), z + rand(-0.7, 0.7), c, rand(0.8, 1.1));
  }

  // Plant the library approach and the tree-lined avenue framing the gate.
  for(const [x,z,h] of [[279,59,9],[303,99,10],[275,55,10]]){
    if(!blocker.onFootprint(x,z,.6))addPalm(x,z,h,-.24,true);
  }
  for(let j=0;j<13;j++)for(const side of [-1,1]){
    const p=upper.toWorld(side*(11+2*Math.cos(j*4)), -9-j*5);
    if(isFree(p.x,p.z,.8))addTree(p.x,p.z,'umbrella',1.4+rand(0,.42),hex(pick(['#286841','#408349','#386e36'])));
    const q=upper.toWorld(side*(19+4*Math.sin(j*2)), -9-j*5.5);
    if(isFree(q.x,q.z,.6))addPalm(q.x,q.z,rand(10,16));
  }
  // The ARIC glazing sits behind two narrow planted strips and a parking apron.
  for(const side of [-1,1])for(let j=0;j<4;j++){
    const u=side*(6.7+j*4.65),x=123.95+u*.857-2.8,z=-402.25-u*.515-4.66;
    if(!blocker.onFootprint(x,z,.28))addPalm(x,z,1.25+(j%3)*.21,-.1,true);
    for(let i=-3;i<4;i++)addTuft(x+i*.48+.52,z-i*.29+.86,hex('#ffcb4a'),1.45);
  }
  // Prioritize mapped single trees and rows, then image-interpreted crowns.
  // Residual crowns are selected only where the canopy raster has a signal.
  // No unconstrained scatter in fields, roads or open grass.
  stats.mapped=stats.rowTrees=stats.photoTrees=stats.rasterTrees=0;
  // On this short stretch the canopy reaches much closer to the beach
  // than the normal shoreline exclusion. Keep the actual stair axis open.
  for(const [x,z] of [[-476,91],[-462,106]]){
    const h=crownHeight(x,z);
    if(h<6||x<getCoastlineX(z)+1.3||blocker.onRoad(x,z,.8)||blocker.onFootprint(x,z,.9,true))continue;
    const size=Math.min(2,h/6.2);
    batch.add('rain',mat(x,G(x,z)-.12,z,x,5.9*size,5.25*size,6.35*size),hex('#e8f4db'));
    addShadow(x,z,3.7*size);
    claim(x,z,3.7*size);
    stats.trees++;stats.rasterTrees++;
  }
  function plantCrown(x,z,h,source,radius=0){
    const explicit=source!=='rasterTrees';
    if(!explicit&&(inField(x,z)||h<4))return;
    // The raster represents canopy area, not a trunk at every local maximum.
    // Avoid guessing stems across the three photo sightlines.
    if(!explicit&&[[-551,-53,67.5],[604,134,63],[50,20,67]].some(([u,v,az])=>{
      const dx=x-u,dz=z-v,a=az*Math.PI/180,d=dx*Math.sin(a)-dz*Math.cos(a);
      return d> -3&&d<65&&Math.abs(dx*Math.cos(a)+dz*Math.sin(a))<7+d*.16;
    }))return;
    const r=radius||Math.max(2.5,Math.min(6,h*.35));
    if(!isFree(x,z,explicit?.46:1.35)||reserved(x,z,.7)||crowded(x,z,r*.66))return;
    const palm=x-getCoastlineX(z)<110 && h<16 && hash2(x|0,z|0)>.3;
    if(palm)addPalm(x,z,Math.max(5,Math.min(14,h-1)));
    else{
      const species=radius>=6?'umbrella':h>13?'tall':h>9?'umbrella':'round';
      const base=species==='umbrella'?6.7:species==='tall'?8.25:5.5;
      const size=radius?radius/4.6:Math.min(2.35,Math.max(.76,h/base));
      addTree(x,z,species,size,hex(pick(['#407a3b','#307048','#498442','#427453','#528739'])));
    }
    claim(x,z,r*.66);
    stats[source]++;
  }
  for(const [x,z] of mappedTrees)plantCrown(x,z,crownHeight(x,z)||9,'mapped');
  for(const [,pts] of rows)for(let i=1;i<pts.length;i++){
    const [x,z]=pts[i-1],[u,v]=pts[i],n=Math.ceil(Math.hypot(u-x,v-z)/9);
    for(let j=0;j<=n;j++){
      const a=x+j*(u-x)/n,b=z+j*(v-z)/n;
      plantCrown(a,b,crownHeight(a,b)||9,'rowTrees');
    }
  }
  const clusters=[["oval-north",[[582,22,6],[612,23,8],[638,25,7],[670,27,6]]],["oval-south",[[576,257,9],[635,230,7],[667,223,9]]],["upper-entry-field-edge",[[78,82,8],[100,70,8],[125,55,9],[154,39,8],[181,23,8],[203,9,6]]],["far-north-strip",[[46,-462,8],[72,-479,10],[105,-497,9],[134,-516,8]]]];
  for(const [,group] of clusters)for(const [x,z,r] of group)plantCrown(x,z,crownHeight(x,z)||12,'photoTrees',r);
  // The 54 m terrace exclusion also cleared the stage flanks. The two
  // observation bands have tall crowns. Keep trunks off paths and roofs.
  for(const [x,z] of [[448.7,-246.6],[437.1,-267.7],[-307.9,338.9],
    [-358.1,202.9],[-33.2,314.5],[554,-351.7],[564.5,-335.8]]){
    const h=crownHeight(x,z);
    if(h<6||crowded(x,z,2)||blocker.onRoad(x,z,.85)||blocker.onFootprint(x,z,1.1,true))continue;
    const scale=Math.min(2.3,h/6);
    batch.add('rain',mat(x,G(x,z)-.14,z,x,5.1*scale,5.8*scale,5.5*scale),hex('#d8efd9'));
    addShadow(x,z,3.2*scale);
    claim(x,z,2.7*scale);
    stats.trees++;stats.photoTrees++;
  }
  // Select local maxima in each 15 m stand, then let larger crowns claim
  // their space first. Denser secondary growth follows mapped woods.
  const stands=[];
  for(let gx=-880;gx<1390;gx+=15)for(let gz=-790;gz<790;gz+=15){
    let best=0,candidate;
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const x=gx+2.5+i*5,z=gz+2.5+j*5,h=crownHeight(x,z);
      if(h<4||h<=best||inField(x,z)||!isFree(x,z,1.35))continue;
      candidate=[x,z,h];best=h;
    }
    if(candidate)stands.push(candidate);
    const x=gx+2.5,z=gz+2.5;
    if(inWood(x,z)&&crownHeight(x,z)>=5)stands.push([x,z,crownHeight(x,z)]);
  }
  for(const [x,z,h] of stands.sort((a,b)=>b[2]-a[2]))plantCrown(x,z,h,'rasterTrees');

  for (const b of VSU_BUILDINGS) {
    if(!b.name)continue;
    if (!b.pts || b.pts.length < 3 || rng() > 0.45) continue;
    for (let i = 0; i < b.pts.length; i++) {
      if (rng() > 0.5) continue;
      const [ax, az] = b.pts[i], [bx, bz] = b.pts[(i + 1) % b.pts.length];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const ex = bx - ax, ez = bz - az, el = Math.hypot(ex, ez);
      if (el < 4) continue;
      let nx = -ez / el, nz = ex / el;
      if (nx * (mx - b.cx) + nz * (mz - b.cz) < 0) { nx = -nx; nz = -nz; }
      const x = mx + nx * 2.6, z = mz + nz * 2.6;
      if (!isFree(x, z, 1.1) || reserved(x, z, 1.1) || crowded(x, z, 1)) continue;
      addTree(x, z, 'bush', rand(0.8, 1.15), hsl(rand(0.26, 0.34), 0.55, rand(0.32, 0.42)));
      claim(x, z, 1);
      if (rng() < 0.5) addTuft(x + nx * 1.2, z + nz * 1.2, hex(pick(BLOOMS)), 0.9);
    }
  }

  // Place the garden last so it never re-rolls the campus scatter.
  for(let i=-9;i<=9;i++){
    const u=i*.45;
    addTree(433.5+u*.724-.52,-47.4+u*.69+.55,'bush',.40+.07*Math.cos(i),hex('#246337'));
    addTuft(433.5+u*.724-1.48,-47.4+u*.69+1.55,hex('#ffc53e'),.55);
  }
  for(const [x,z,r] of [[437,-41,1.9],[419,-54,1.35],[434,-40,1.58]]){
    if(!blocker.onFootprint(x,z,.6)&&!blocker.onRoad(x,z,.45))addTree(x,z,'umbrella',r,hex('#286f38'));
  }
  // Low flowering beds around the basin, with an opening facing the portico.
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16;
    if(Math.cos(a)>.76||Math.sin(a)>.28)continue;
    const x=-52+Math.cos(a)*2.33,z=280+Math.sin(a)*2.33;
    if(blocker.onFootprint(x,z,.3)||blocker.onRoad(x,z,.2))continue;
    addTuft(x,z,hex(i%3?'#ed935d':'#f8d85d'),1.15);
    if(i%3===0)addTree(x,z,'bush',.57,hex('#438033'));
  }
  for(const [x,z] of [[-56,277],[-59,280],[-53,275],[-40,286],[-38,282]]){
    if(!blocker.onFootprint(x,z,.6)&&!blocker.onRoad(x,z,.8))addTree(x,z,'round',1.28,hex('#427545'));
  }
  const meshCount = batch.build();

  for (const [key, list] of gateParts) {
    const mesh = new THREE.Mesh(mergeGeometries(list), gateMats[key]);
    mesh.name = `scenery:gate:${key}`;
    mesh.castShadow = key !== 'lamp';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const lanternMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.5, vertexColors: true, emissive: '#ff9a3c', emissiveIntensity: 0.55 }), uTime, 'lantern');
  const starMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.45, emissive: '#ffb347', emissiveIntensity: 0.5 }), uTime, 'lantern');
  const instanced = (geo, material, items, toMatrix, name) => {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, material, items.length);
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, toMatrix(it));
      mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };
  instanced(paperLanternGeometry(), lanternMat, lanternBase, (it) => mat(it.p.x, it.p.y, it.p.z), 'scenery:lanterns');
  instanced(starGeometry(), starMat, starBase, (it) => mat(it.p.x, it.p.y, it.p.z, it.yaw), 'scenery:parol');
  stats.lanterns = lanternBase.length + starBase.length;

  const BUTTERFLIES = 10;
  const flyMat = swayMaterial(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), uTime, 'flap');
  const flies = new THREE.InstancedMesh(butterflyGeometry(), flyMat, BUTTERFLIES);
  flies.name = 'scenery:butterflies';
  flies.frustumCulled = false;
  const flyColors = ['#ffd23f', '#ff8fb1', '#7fd8ff', '#ffffff', '#ff9a3c', '#c39bff'].map(hex);
  for (let i = 0; i < BUTTERFLIES; i++) flies.setColorAt(i, flyColors[i % flyColors.length]);
  flies.instanceColor.needsUpdate = true;
  group.add(flies);
  const flyMatrix = new THREE.Matrix4();
  const placeFlies = (time, px, pz) => {
    for (let i = 0; i < BUTTERFLIES; i++) {
      const sp = 0.35 + (i % 4) * 0.08;
      const a = time * sp * (i % 2 ? 1 : -1) + i * 2.13;
      const r = 3.5 + (i % 5) * 1.6 + Math.sin(time * 0.6 + i) * 1.2;
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      const y = G(x, z) + 1.0 + (i % 3) * 0.35 + Math.sin(time * 2.3 + i * 1.7) * 0.35;
      const heading = a + (i % 2 ? Math.PI / 2 : -Math.PI / 2);
      flyMatrix.compose(tmpPos.set(x, y, z), tmpQuat.setFromAxisAngle(UP, -heading + Math.PI / 2), tmpScale.set(.54, .54, .54));
      flies.setMatrixAt(i, flyMatrix);
    }
    flies.instanceMatrix.needsUpdate = true;
  };
  placeFlies(0, SPAWN.x, SPAWN.z);

  Object.assign(stats, { instancedMeshes: meshCount, instances: { ...batch.counts } });
  group.userData.stats = stats;

  let lastX = SPAWN.x, lastZ = SPAWN.z;
  return {
    group,
    stats,
    update(dt, time, x, z, touring=false) {
      const t = Number.isFinite(time) ? time : 0;
      uTime.value = t;
      if (Number.isFinite(x) && Number.isFinite(z)) {
        lastX = x;
        lastZ = z;
      }
      flies.visible=!touring;
      if(flies.visible)placeFlies(t, lastX, lastZ);
      const pulse = 0.5 + 0.18 * Math.sin(t * 2.1);
      lanternMat.emissiveIntensity = pulse + 0.05;
      starMat.emissiveIntensity = pulse;
    },
    dispose() {
      scene.remove(group);
      const seen = new Set();
      group.traverse((o) => {
        if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
        const m = o.material;
        if (m && !seen.has(m)) {
          seen.add(m);
          for (const v of Object.values(m)) if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose(); }
          m.dispose();
        }
        if (o.isInstancedMesh) o.dispose();
      });
    },
  };
}
