import * as THREE from 'three';

const TAU = Math.PI * 2;
const EMPTY_FRAME = Object.freeze({});

export const MAP_FOLIAGE_THRESHOLDS = Object.freeze({
  closeMpp: 0.22,
  wideMpp: 0.55,
  midDetailRadius: 180,
  hysteresis: 12,
});

function buildLowPolyGeometry(draw) {
  const points = [];
  const colors = [];
  const color = new THREE.Color();
  const tri = (a, b, c, rgb) => {
    color.setHex(rgb);
    points.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
  };
  const faceOut = (a, b, c, ref, rgb) => {
    const e1x = b[0] - a[0];
    const e1y = b[1] - a[1];
    const e1z = b[2] - a[2];
    const e2x = c[0] - a[0];
    const e2y = c[1] - a[1];
    const e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const cx = (a[0] + b[0] + c[0]) / 3 - ref[0];
    const cy = (a[1] + b[1] + c[1]) / 3 - ref[1];
    const cz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    if (nx * cx + ny * cy + nz * cz >= 0) tri(a, b, c, rgb);
    else tri(a, c, b, rgb);
  };
  draw(tri, faceOut);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function addPrismBand(faceOut, lower, upper, ref, palette) {
  const n = lower.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const rgb = palette[i % palette.length];
    faceOut(lower[i], lower[j], upper[i], ref, rgb);
    faceOut(lower[j], upper[j], upper[i], ref, rgb);
  }
}

function buildBlobLow() {
  return buildLowPolyGeometry((_, faceOut) => {
    const ref = [-0.03, 0.08, -0.03];
    const top = [0.05, 0.85, -0.04];
    const bot = [-0.04, -0.68, 0.02];
    const lit = [0x6c9b43, 0x54833a, 0x80aa49, 0x467339, 0x5e8d3e];
    const shade = [0x24482e, 0x295535, 0x305c36, 0x203f2b, 0x2c5632];
    const rim = [];
    for (let i = 0; i < 5; i++) {
      const a = (TAU * i) / 5 + 0.35;
      const r = 0.84 + 0.04 * Math.sin(i * 2.1 + 0.4);
      const y = 0.08 + 0.14 * Math.cos(i * 1.9 + 0.3);
      rim.push([-0.03 + r * Math.cos(a), y, -0.03 + r * Math.sin(a)]);
    }
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      faceOut(top, rim[j], rim[i], ref, lit[i]);
      faceOut(rim[i], rim[j], bot, ref, shade[i]);
    }
  });
}

function buildRainLow() {
  return buildLowPolyGeometry((_, faceOut) => {
    const wood = [0x594338, 0x6b5141, 0x47372f];
    const baseRing = [];
    const topRing = [];
    for (let i = 0; i < 3; i++) {
      const a = (TAU * i) / 3 + 0.2;
      baseRing.push([0.085 * Math.cos(a), 0, 0.085 * Math.sin(a)]);
      topRing.push([0.04 + 0.028 * Math.cos(a), 0.66, 0.01 + 0.028 * Math.sin(a)]);
    }
    addPrismBand(faceOut, baseRing, topRing, [0.02, 0.33, 0.005], wood);

    const ref = [0.01, 0.74, -0.01];
    const top = [0.01, 0.99, -0.01];
    const bot = [0.02, 0.54, 0];
    const upperHues = [0x567c37, 0x628641, 0x476e31, 0x567c37, 0x628641, 0x476e31, 0x365b29, 0x567c37];
    const lowerHues = [0x294824, 0x365b29];
    const rim = [];
    for (let i = 0; i < 8; i++) {
      const a = (TAU * i) / 8 + 0.25;
      const r = 0.84 + 0.045 * Math.sin(i * 2.3 + 0.7);
      const y = 0.71 + 0.04 * Math.cos(i * 2.1);
      rim.push([0.01 + r * Math.cos(a), y, -0.01 + r * Math.sin(a)]);
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      faceOut(top, rim[j], rim[i], ref, upperHues[i]);
      faceOut(rim[i], rim[j], bot, ref, lowerHues[i & 1]);
    }
  });
}

function buildTrunkLow() {
  return buildLowPolyGeometry((_, faceOut) => {
    const bark = [0x614533, 0x795840, 0x8e6a4c];
    const baseRing = [];
    const topRing = [];
    for (let i = 0; i < 3; i++) {
      const a = (TAU * i) / 3;
      baseRing.push([0.11 * Math.cos(a), 0, 0.11 * Math.sin(a)]);
      topRing.push([0.028 * Math.cos(a), 1, 0.028 * Math.sin(a)]);
    }
    addPrismBand(faceOut, baseRing, topRing, [0, 0.5, 0], bark);
  });
}

function buildParasolLow() {
  return buildLowPolyGeometry((_, faceOut) => {
    const ref = [0, 0.04, 0.02];
    const top = [0.05, 0.59, -0.03];
    const bot = [-0.03, -0.48, 0.02];
    const upper = [0x45764b, 0x4d8050, 0x568653];
    const lower = [0x264b35, 0x2d5839, 0x345f3c];
    const rim = [];
    for (let i = 0; i < 6; i++) {
      const a = (TAU * i) / 6 + 0.15;
      const r = 0.84 + 0.04 * Math.sin(i * 2.5 + 0.4);
      const y = 0.02 + 0.06 * Math.cos(i * 2.0);
      rim.push([r * Math.cos(a), y, 0.02 + r * Math.sin(a)]);
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      faceOut(top, rim[j], rim[i], ref, upper[i % 3]);
      faceOut(rim[i], rim[j], bot, ref, lower[i % 3]);
    }
  });
}

function buildPalmCrownLow() {
  return buildLowPolyGeometry((tri) => {
    const root = [0, 0.16, 0];
    const upperGreens = [0x649647, 0x5c9141, 0x65943c];
    const lowerGreens = [0x487d36, 0x397039, 0x507b37];
    const addFrond = (a, length, archY, tipY, halfW, idx) => {
      const co = Math.cos(a);
      const si = Math.sin(a);
      const midR = length * 0.48;
      const midL = [co * midR + si * halfW, archY, si * midR - co * halfW];
      const midRt = [co * midR - si * halfW, archY, si * midR + co * halfW];
      const tip = [co * length, tipY, si * length];
      tri(root, midRt, midL, upperGreens[idx % 3]);
      tri(midL, midRt, tip, lowerGreens[idx % 3]);
    };
    for (let i = 0; i < 5; i++) {
      const a = (TAU * i) / 5 + 0.14 + 0.08 * Math.sin(i * 2.2);
      addFrond(a, 2.85, 0.78, -1.42, 0.46, i);
    }
    for (let i = 0; i < 3; i++) {
      const a = (TAU * i) / 3 + 0.62;
      addFrond(a, 2.15, 1.18, -0.58, 0.38, i + 1);
    }
  });
}

function buildPalmTrunkLow(bend) {
  return buildLowPolyGeometry((_, faceOut) => {
    const bark = [0x846c51, 0x92795d, 0x9b8161];
    const ringAt = (t, r) => {
      const cx = bend * t * t * (1.35 - 0.35 * t);
      const pts = [];
      for (let i = 0; i < 3; i++) {
        const a = (TAU * i) / 3;
        pts.push([cx + r * Math.cos(a), t, r * Math.sin(a)]);
      }
      return pts;
    };
    const r0 = ringAt(0, 0.13);
    const r1 = ringAt(0.5, 0.115);
    const r2 = ringAt(1, 0.10);
    const midX = bend * 0.29375;
    addPrismBand(faceOut, r0, r1, [midX * 0.5, 0.25, 0], bark);
    addPrismBand(faceOut, r1, r2, [(midX + bend) * 0.5, 0.75, 0], bark);
  });
}

const BUILDERS = Object.freeze({
  blob: buildBlobLow,
  rain: buildRainLow,
  trunk: buildTrunkLow,
  parasol: buildParasolLow,
  palmCrown: buildPalmCrownLow,
  palmTrunkA: () => buildPalmTrunkLow(0.5),
  palmTrunkB: () => buildPalmTrunkLow(1.6),
});

export const MAP_FOLIAGE_KINDS = Object.freeze(Object.keys(BUILDERS));

const sharedPool = new Map();

function acquireLowPolyGeometry(kind) {
  let rec = sharedPool.get(kind);
  if (!rec) {
    rec = { geometry: BUILDERS[kind](), refs: 0 };
    sharedPool.set(kind, rec);
  }
  rec.refs++;
  return rec.geometry;
}

function releaseLowPolyGeometry(kind) {
  const rec = sharedPool.get(kind);
  if (!rec) return;
  rec.refs--;
  if (rec.refs <= 0) {
    sharedPool.delete(kind);
    rec.geometry.dispose();
  }
}

function parseTreeKind(name) {
  if (typeof name !== 'string' || !name.startsWith('scenery:')) return null;
  const sep = name.indexOf('|', 8);
  const kind = sep === -1 ? name.slice(8) : name.slice(8, sep);
  return Object.hasOwn(BUILDERS, kind) ? kind : null;
}

export function createMapFoliage(cells) {
  const entries = [];
  const kindGeo = new Map();
  const seen = new Set();

  if (cells && typeof cells[Symbol.iterator] === 'function') {
    for (const mesh of cells) {
      if (!mesh || !mesh.isInstancedMesh || !mesh.geometry || seen.has(mesh)) continue;
      const kind = parseTreeKind(mesh.name);
      if (!kind) continue;
      seen.add(mesh);
      let lowGeo = kindGeo.get(kind);
      if (!lowGeo) {
        lowGeo = acquireLowPolyGeometry(kind);
        kindGeo.set(kind, lowGeo);
      }
      entries.push({
        mesh,
        origGeo: mesh.geometry,
        lowGeo,
        isLow: false,
      });
    }
  }

  const acquiredKinds = Array.from(kindGeo.keys());
  let lowCount = 0;
  let disposed = false;
  let lastMode = -1;
  let lastX = NaN;
  let lastZ = NaN;
  let lastMpp = NaN;

  function update(frame) {
    if (disposed || entries.length === 0) return;
    const f = frame || EMPTY_FRAME;
    const interacting = f.interacting === true;
    const mpp = Number.isFinite(f.mpp) && f.mpp > 0 ? f.mpp : 0;

    if (!interacting || mpp <= MAP_FOLIAGE_THRESHOLDS.closeMpp) {
      lastMode = 0;
      if (lowCount === 0) return;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.isLow) {
          entry.mesh.geometry = entry.origGeo;
          entry.isLow = false;
        }
      }
      lowCount = 0;
      return;
    }

    if (mpp >= MAP_FOLIAGE_THRESHOLDS.wideMpp) {
      lastMode = 1;
      if (lowCount === entries.length) return;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isLow) {
          entry.mesh.geometry = entry.lowGeo;
          entry.isLow = true;
        }
      }
      lowCount = entries.length;
      return;
    }

    const x = f.x;
    const z = f.z;
    const hasPos = Number.isFinite(x) && Number.isFinite(z);
    if (
      lastMode === 2
      && mpp === lastMpp
      && ((hasPos && x === lastX && z === lastZ) || (!hasPos && Number.isNaN(lastX)))
    ) {
      return;
    }
    lastMode = 2;
    lastMpp = mpp;
    lastX = hasPos ? x : NaN;
    lastZ = hasPos ? z : NaN;

    const span = MAP_FOLIAGE_THRESHOLDS.wideMpp - MAP_FOLIAGE_THRESHOLDS.closeMpp;
    const t = (mpp - MAP_FOLIAGE_THRESHOLDS.closeMpp) / span;
    const detailRadius = (1 - t) * MAP_FOLIAGE_THRESHOLDS.midDetailRadius;
    const hyst = Math.min(MAP_FOLIAGE_THRESHOLDS.hysteresis, detailRadius * 0.25);

    let nextLowCount = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const sphere = entry.mesh.boundingSphere;
      let wantLow = true;
      if (
        hasPos
        && sphere
        && Number.isFinite(sphere.radius)
        && Number.isFinite(sphere.center?.x)
        && Number.isFinite(sphere.center?.z)
      ) {
        const dx = sphere.center.x - x;
        const dz = sphere.center.z - z;
        const edge = detailRadius + sphere.radius + (entry.isLow ? -hyst : hyst);
        wantLow = edge <= 0 || dx * dx + dz * dz > edge * edge;
      }
      if (wantLow !== entry.isLow) {
        entry.mesh.geometry = wantLow ? entry.lowGeo : entry.origGeo;
        entry.isLow = wantLow;
      }
      if (entry.isLow) nextLowCount++;
    }
    lowCount = nextLowCount;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.isLow || entry.mesh.geometry === entry.lowGeo) {
        entry.mesh.geometry = entry.origGeo;
        entry.isLow = false;
      }
    }
    entries.length = 0;
    lowCount = 0;
    for (let i = 0; i < acquiredKinds.length; i++) {
      releaseLowPolyGeometry(acquiredKinds[i]);
    }
    acquiredKinds.length = 0;
  }

  return { update, dispose };
}
