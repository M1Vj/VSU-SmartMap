import {modelKit} from './model-kit.js';
import {gymFrame,gymLining,adminGallery} from './frontages.js';
import * as THREE from 'three';

const cream = 0xffe7af, ivory = 0xfff7dc, shade = 0x394449, stone = 0x99826a;
const zinc = 0xc4ced1, silver = 0xe1e7e6, steel = 0x87979e;
const at = (p, y) => [p.x, y, p.y];

// Distances along a surveyed edge, world elevation, metres IN from the edge.
// All details share the parent block's vertex colours, shadows and draw call.
function bay(block, a, b) {
  const length = a.distanceTo(b);
  const u = b.clone().sub(a).normalize();
  const point = (x, y, d) => [a.x + u.x * x - u.y * d, y, a.y + u.y * x + u.x * d];
  const panel = (color, l, r, low, high, d) => block.face(color,
    point(l, low, d), point(l, high, d), point(r, high, d), point(r, low, d));
  function box(color, l, r, low, high, near, far) {
    const a = point(l, low, near), b = point(r, low, near);
    const c = point(r, low, far), d = point(l, low, far);
    const e = point(l, high, near), f = point(r, high, near);
    const g = point(r, high, far), h = point(l, high, far);
    block.face(color, a, e, f, b);
    block.face(color, b, f, g, c);
    block.face(color, c, g, h, d);
    block.face(color, d, h, e, a);
    block.face(color, e, h, g, f);
    block.face(color, a, b, c, d);
  }
  return { length, point, panel, box };
}

function pier(block, [x, , z], low, high, base, top, color) {
  const rim = (i, y, r) => [x + r * Math.cos(i * Math.PI / 12), y, z + r * Math.sin(i * Math.PI / 12)];
  for (let i = 0; i < 24; i++) {
    block.face(color, rim(i, low, base), rim(i, high, top), rim(i + 1, high, top), rim(i + 1, low, base));
  }
}

function lid(block, ring, y, color, up) {
  for (const tri of THREE.ShapeUtils.triangulateShape(ring, [])) {
    block.face(color, ...(up ? tri.reverse() : tri).map(i => at(ring[i], y)));
  }
}

// Each hip starts at its own mapped eave. Adjacent admin roofs meet at a
// valley, so none of the pitches bridge the open space between the wings.
function hip(block, ring, y, rise, ratio, ribbed = false) {
  const center = ring.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(ring.length);
  // The athletic hall has a narrow N–S ridge running between the hips.
  const crown = ring.map((p,i) => {
    if(!ribbed)return center.clone().lerp(p,ratio);
    const along=ring[1].clone().sub(ring[0]).normalize();
    const inset=along.clone().multiplyScalar((i===0||i===3)?-12:12);
    const across=new THREE.Vector2(-along.y,along.x);
    return center.clone().add(inset).addScaledVector(across,Math.sign(p.clone().sub(center).dot(across))*.14);
  });
  const high = y + rise;
  for (const [i, a] of ring.entries()) {
    const j = (i + 1) % ring.length, b = ring[j];
    const c = crown[i], d = crown[j];
    const n = ribbed ? Math.round(a.distanceTo(b) / 1.55) : 1;
    for (let k = 0; k < n; k++) {
      const l = k / n, r = (k + 1) / n;
      const tint = ribbed ? [0xc15b4c, 0xd76a56, 0xc96350, 0xce624e][k % 4] : silver;
      block.face(tint, at(a.clone().lerp(b, l), y), at(c.clone().lerp(d, l), high),
        at(c.clone().lerp(d, r), high), at(a.clone().lerp(b, r), y));
      if (ribbed) {
        const mid = (l + r) / 2;
        block.face(0x973e30, at(a.clone().lerp(b, mid), y + 0.04), at(c.clone().lerp(d, mid), high + 0.04),
          at(c.clone().lerp(d, mid + 0.002), high + 0.04), at(a.clone().lerp(b, mid + 0.002), y + 0.04));
      }
    }
    block.face(zinc, at(c, high), at(c, high + 0.22), at(d, high + 0.22), at(d, high));
  }
  lid(block, crown, high + 0.22, ribbed ? 0xa8473e : silver, true);
  return center;
}

function administration(block, ring, bottom, ground) {
  // CCW edges 15, 16 and 17 face the memorial. Grade there is several
  // metres below the east wall. Keep the front stair at the entrance grade.
  const entrance = ring[16].clone().lerp(ring[17], 0.5);
  const base = ground(entrance.x, entrance.y) + 0.26;
  const storey = 4.05, eaves = base + 3 * storey;
  for (const [i, a] of ring.entries()) {
    const { length: w, point, panel, box } = bay(block, a, ring[(i + 1) % ring.length]);
    const portico = i === 16, gallery = i >= 15;
    const depth = portico ? 7.6 : gallery ? 2.55 : 0.18;
    const bays = portico ? 3 : Math.max(1, Math.round(w / 3.6));
    if (gallery || i === 0) {
      // Stagger the ashlar courses where the foundation is exposed downhill.
      const blocks = [0xa38d76, 0x897663, 0xa9947a, stone, 0x978976];
      for (let row = 0; base - row * 0.48 > bottom; row++) {
        const y = base - row * 0.48;
        for (let k = 0; k * 1.24 - (row % 2) * 0.62 < w; k++) {
          const x = k * 1.24 - (row % 2) * 0.62;
          panel(blocks[(k + row * 3) % blocks.length], Math.max(0, x), Math.min(w, x + 1.24),
            Math.max(bottom, y - 0.48), y, 0);
        }
      }
    } else panel(stone, 0, w, bottom, base, 0);
    // Only reveal the lower window band where grade exposes the plinth.
    if(!portico && w>4)for(let k=0;k<bays;k++){
      const dx=w/bays,l=k*dx+.34,r=(k+1)*dx-.34;
      const grade=Math.max(...[l,r].map(x=>{const p=point(x,base,0);return ground(p[0],p[2])}));
      const low=Math.max(grade+.38,base-2.75),high=base-.48;
      if(high-low<.72)continue;
      box(ivory,l,r,low-.1,high+.1,-.059,0);
      panel(0x325860,l+.1,r-.1,low,high,-.065);
      box(cream,(l+r)/2-.04,(l+r)/2+.04,low,high,-.088,-.066);
    }
    const jamb = gallery ? 0 : 0.15;
    panel(gallery ? 0x937e62 : cream, jamb, w - jamb, base, eaves, depth);
    panel(ivory, 0, w, eaves, eaves + 0.34, 0);
    // Returns close the recess at oblique corners.
    for (const x of [jamb, w - jamb]) {
      const end = [point(x, base, 0), point(x, base, depth),
        point(x, eaves, depth), point(x, eaves, 0)];
      block.face(cream, ...(x === jamb ? end.reverse() : end));
    }
    if (!gallery) {
      panel(cream, 0, jamb, base, eaves, 0);
      panel(cream, w - jamb, w, base, eaves, 0);
      block.face(stone, point(jamb, base, 0), point(jamb, base, depth),
        point(w - jamb, base, depth), point(w - jamb, base, 0));
    }
    for (let level = 0; level < 3; level++) {
      const y = base + level * storey;
      for (let k = 0; k < bays; k++) {
        const mid = (k + 0.5) * w / bays;
        if(gallery&&!portico&&level)continue;
        const door = portico && level === 1 && k === 1;
        const half = door ? 2.1 : w / bays * 0.36;
        const low = door ? y : y + 0.89, high = y + 3.12;
        panel(door ? 0x673c28 : ivory, mid - half, mid + half, low, high, depth - 0.04);
        panel(door ? 0x243e43 : 0x32596a, mid - half + 0.14, mid + half - 0.14,
          low + (door ? 0.42 : 0.12), high - 0.12, depth - 0.07);
        panel(0x86b7c0, mid - half + 0.14, mid + half - 0.14, high - 0.65, high - 0.12, depth - 0.1);
        panel(door ? 0x985a34 : ivory, mid - 0.06, mid + 0.06, low, high, depth - 0.13);
      }
      if (!gallery) {
        panel(ivory, jamb, w - jamb, y, y + 0.2, 0.04);
        continue;
      }
      const landing = portico && level === 1;
      const l = i === 17 ? 0 : portico ? 2.5 : 3.1;
      const r = i === 15 ? w : portico ? w - 2.5 : w - 3.1;
      box(ivory, l, r, y - 0.26, y, landing ? 6.1 : 0.18, depth);
      if (level && !portico){
        // Pale continuous planter fronts on the two gallery wings.
        box(0xf0e7d2,l+.04,r-.04,y-.12,y+.49,.026,.31);
        box(ivory,l+.03,r-.03,y+.49,y+.56,.016,.35);
        for(let x=l+.45;x<r-.42;x+=.49){
          const h=.12+.17*Math.sin(2.5*x+level)**2;
          if(Math.sin(x*.87+level)>.57)continue;
          box(0x426833,x-.23,x+.23,y+.56,y+.56+h,.073,.31);
        }
        const count=Math.round((r-l)/3.5), pitch=(r-l)/count;
        for(let k=0;k<count;k++){
          const center=l+(k+.5)*pitch;
          adminGallery(modelKit(block,(x,h,z)=>point(center-x,y+h,.22-z*1.52)),pitch,storey);
        }
      }else if (level && !landing) {
        box(cream, l, r, y, y + 0.39, 0.2, 0.82);
        box(ivory, l, r, y + 0.39, y + 0.48, 0.16, 0.82);
        for(const h of [.57,.99])box(silver,l,r,y+h,y+h+.055,.29,.36);
        for(let x=l+.08;x<r-.07;x+=.31)box(ivory,x,x+.037,y+.48,y+1,.30,.35);
        for(let x=l+.36;x<r-.3;x+=.51){
          const h=.56+.2*Math.sin(x*4)**2;
          box(0x598b37,x-.23,x+.23,y+.48,y+h,.41,.75);
        }
      }
    }
    if (!gallery) continue;
    if (portico) {
      // Eighteen adobe treads rise to the double doors inside the V.
      for (let k = 0; k < 18; k++) {
        const y = base + (k + 1) * storey / 18, d = k * 6.1 / 18;
        if(k%3===0)box(steel,w/2-.045,w/2+.045,y,y+.94,d,d+.075);
        const rail=(side,t)=>point(w/2+side*.057,y+.9+t*storey/18,d+t*6.1/18);
        block.face(silver,rail(-1,0),rail(-1,1),rail(1,1),rail(1,0));
        for(const sign of [-1,1]){
          const a=rail(sign,0),b=rail(sign,1),foot=([x,h,z])=>[x,h-.1,z];
          block.face(steel,...(sign>0?[a,b,foot(b),foot(a)]:[a,foot(a),foot(b),b]));
        }
        box(k % 2 ? 0x96887c : 0xb3a899, w / 2 - 3.6, w / 2 + 3.6, base, y, d, d + 6.1 / 18);
        for (const x of [w / 2 - 4.1, w / 2 + 3.6]) box(stone, x, x + 0.5, base, y + 0.52, d, d + 6.1 / 18);
      }
    } else {
      for (let k = 1; k < bays; k++) {
        const x = k * w / bays;
        box(ivory, x - 0.16, x + 0.16, base, eaves, 0.28, 0.62);
      }
    }
    const columns = portico ? [2.5, w - 2.5] : [i === 15 ? 3.1 : w - 3.1];
    for (const x of columns) {
      const center = point(x, base, 2.36);
      pier(block, center, bottom, base + 0.32, 2.31, 2.26, stone);
      pier(block, center, base + 0.32, eaves - 0.22, 2.26, 2.26, cream);
      pier(block, center, eaves - 0.22, eaves, 2.26, 2.34, ivory);
    }
  }
  lid(block, ring, eaves, ivory, false);
  const section = (...indices) => indices.map(i => ring[i]);
  const y = eaves + 0.34;
  hip(block, section(17, 0, 1, 2), y, 2.15, 0.44);
  hip(block, section(13, 14, 15, 16), y, 2.15, 0.44);
  hip(block, section(16, 17, 2, 3, 12, 13), y, 2.36, 0.42);
  hip(block, section(6, 7, 8, 9), y, 1.45, 0.45);
  const center = hip(block, section(3, 4, 5, 6, 9, 10, 11, 12), y, 2.1, 0.48);
  const u = ring[17].clone().sub(ring[16]).normalize();
  const v = new THREE.Vector2(-u.y, u.x);
  const start = center.clone().addScaledVector(u, -4.2).addScaledVector(v, -3.1);
  const { box } = bay(block, start, start.clone().add(u));
  box(shade, 0, 8.4, y + 2.3, y + 2.45, 0, 6.2);
  for (const x of [0, 8]) box(ivory, x, x + 0.4, y + 2.32, y + 2.75, 0, 6.2);
  for (const d of [0, 5.8]) box(ivory, 0.4, 8, y + 2.32, y + 2.75, d, d + 0.4);
}

// Gymnatorium (b-191787031) palette — neutral darks avoid buildings.js Block.face glass ramp.
const gymWhite = 0xf2f4f2, gymWhiteShade = 0xe1e5e3, gymConcrete = 0xd2d6d4, gymConcreteDark = 0xbac0be;
const gymCharcoal = 0x333537, gymCharcoalDark = 0x27292b, gymCharcoalCap = 0x414447;
const gymMint = 0x8cc29b, gymMintShade = 0x76ad86, gymMintLight = 0x9dd0ab;
const gymBlackSteel = 0x202224, gymVoid = 0x242628, gymSoffit = 0x303336;
const gymTrussChord = 0x6c7479, gymTrussWeb = 0x596065, gymTrussHi = 0x7f878c;
const gymFascia = [0x782f27, 0x84352c, 0x6f2a23, 0x8d3d32, 0x732d26, 0x8b4a40];
const gymFasciaRib = 0x56201a, gymRoofSeam = 0x62261f, gymRoofCapDark = 0x722b23;
const gymRoofRust = [0x8e3c31, 0x994336, 0x82352b, 0xa34b3d, 0x944034, 0x7a3128];
const gymRoofFaded = [0xb26052, 0xa9584b, 0xbc6d5e, 0x9f594f];
const gymRoofSilver = [0xc2c8cb, 0xb5bdc1, 0xcbd0d2];
const gymRoofWorn = [0xa88a83, 0x9f8b87];
const gymDoorGlass = 0x2b454f, gymTransomGlass = 0x4f7480, gymDoorHandle = 0xdec889;

// Derive cardinal edge indices from the actual CCW renderer ring (after any CW reversal).
function gymEdgeIndices(ring) {
  let east = 0, south = 0, west = 0, north = 0;
  let maxX = -Infinity, minX = Infinity, maxZ = -Infinity, minZ = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const u = b.clone().sub(a).normalize();
    const ox = u.y, oz = -u.x; // outward normal in XZ
    if (ox > maxX) { maxX = ox; east = i; }
    if (ox < minX) { minX = ox; west = i; }
    if (oz > maxZ) { maxZ = oz; south = i; }
    if (oz < minZ) { minZ = oz; north = i; }
  }
  return { east, south, west, north };
}

// Deterministic [0, 1) hash for irregular weathered sheet bands (non-periodic).
function gymHash(a, b, c) {
  let h = Math.imul(a + 37, 374761393) ^ Math.imul(b + 101, 668265263) ^ Math.imul(c + 17, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Pick weathered rust-red, faded red, worn-transition, or worn bare-silver roof sheet tint.
function gymSheetColor(slopeIdx, bandIdx, courseIdx, monitor = false) {
  const wb = gymHash(slopeIdx + 1, bandIdx + 3, 11);
  const wp = gymHash(slopeIdx + 7, bandIdx + 13, courseIdx + 5);
  const wave = 0.5 + 0.5 * Math.sin(bandIdx * 0.41 + slopeIdx * 1.9 + courseIdx * 0.85);
  const wear = 0.54 * wp + 0.28 * wb + 0.18 * wave;
  if (!monitor) {
    // Broad rust-red primary body (~48%), irregular faded red vertical sheet bands (~30%),
    // and scattered worn bare-metal silver panels (~14%) with peeling transition sheets.
    const silverThreshold = courseIdx === 0 ? 0.77 : 0.70;
    if (wear > silverThreshold) return gymRoofSilver[Math.floor(wp * gymRoofSilver.length)];
    if (wear > silverThreshold - 0.05) return gymRoofWorn[Math.floor(wb * gymRoofWorn.length)];
    if (wb > 0.67 || wear > 0.57) return gymRoofFaded[Math.floor(wp * gymRoofFaded.length)];
  } else if (wear > 0.80) {
    return gymRoofFaded[Math.floor(wp * gymRoofFaded.length)];
  }
  return gymRoofRust[Math.floor(gymHash(slopeIdx, bandIdx, courseIdx + 29) * gymRoofRust.length)];
}

// Deep projecting dark red weathered metal eave fascia with shaded underside soffit.
// Preserves exact surveyed ring corners at d = 0 (l = 0 and l = w).
function gymEaveFascia(block, side, soffit, overhangDepth) {
  const { length: w, panel, point } = side;
  const low = soffit - 0.15, high = soffit + 1.75, thick = 0.34;
  // Exact full-span lower drip lip and upper trim flash anchor surveyed corners at d = 0.
  panel(gymFasciaRib, 0, w, low, low + 0.12, 0);
  panel(gymRoofCapDark, 0, w, high - 0.10, high, 0);
  // Irregular weathered dark-red corrugated vertical fascia sheets.
  const sheets = Math.max(12, Math.round(w / 0.88));
  for (let k = 0; k < sheets; k++) {
    const l = w * k / sheets, r = w * (k + 1) / sheets;
    const h = gymHash(Math.round(w), k, 3);
    const tint = h > 0.86 ? 0x94574d : gymFascia[Math.floor(h * gymFascia.length)];
    panel(tint, l, r - 0.055, low + 0.12, high - 0.10, 0);
    panel(gymFasciaRib, r - 0.055, r, low + 0.12, high - 0.10, 0);
  }
  // Bottom edge of projecting fascia (downward facing) and inner backing face in shade.
  block.face(gymFasciaRib, point(0, low, 0), point(w, low, 0), point(w, low, thick), point(0, low, thick));
  block.face(gymSoffit, point(0, low, thick), point(w, low, thick), point(w, high, thick), point(0, high, thick));
  // Sloped dark underside soffit closing the overhanging eave above the exposed steel trusses.
  block.face(gymSoffit, point(0, high - 0.06, thick), point(w, high - 0.06, thick),
    point(w, high + 0.35, overhangDepth + 0.45), point(0, high + 0.35, overhangDepth + 0.45));
}

// Large exposed triangulated grey steel trusses tucked in deep shade beneath the projecting fascia.
// Estimate: 2.1 m exposed truss depth and Warren web triangulation follow wide-span roof proportions.
function gymEaveTruss(block, side, startX, endX, yLow, yHigh, dOut, dIn, outriggerStations) {
  const { box, point } = side;
  const kit = modelKit(block, point);
  // Sealed deep-shade recess backdrop rising past the soffit line so interior lining cannot leak.
  box(gymVoid, startX, endX, yLow - 0.08, yHigh + 2.15, dIn, dIn + 0.32);
  // Longitudinal triangulated grey steel spandrel/eave truss spanning boldly between columns.
  const span = endX - startX;
  const panels = Math.max(6, Math.round(span / 1.95));
  const step = span / panels;
  kit.beam(gymTrussHi, [startX, yHigh, dOut], [endX, yHigh, dOut], 0.19);
  kit.beam(gymTrussChord, [startX, yLow, dOut], [endX, yLow, dOut], 0.20);
  kit.beam(gymTrussWeb, [startX, yLow, dOut + 0.72], [endX, yLow, dOut + 0.72], 0.14);
  for (let k = 0; k <= panels; k++) {
    const x = startX + k * step;
    kit.beam(gymTrussWeb, [x, yLow, dOut], [x, yHigh, dOut], 0.11);
    if (k < panels) {
      const nx = x + step;
      const up = k % 2 === 0;
      kit.beam(gymTrussHi, [x, up ? yLow : yHigh, dOut], [nx, up ? yHigh : yLow, dOut], 0.12);
      // Secondary horizontal plan bracing tying front spandrel chord to inner chord in shade.
      kit.beam(gymTrussWeb, [x, yLow, dOut], [nx, yLow, dOut + 0.72], 0.08);
    }
  }
  // Transverse cantilevered triangulated outrigger trusses projecting under the deep red fascia.
  for (const x of outriggerStations) {
    const topIn = yHigh + 1.15;
    kit.beam(gymTrussChord, [x, yLow, dOut], [x, yLow, dIn], 0.18);
    kit.beam(gymTrussHi, [x, yHigh, dOut], [x, topIn, dIn], 0.18);
    const segs = 3;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const d0 = dOut + (dIn - dOut) * t0, d1 = dOut + (dIn - dOut) * t1;
      const yt0 = yHigh + (topIn - yHigh) * t0, yt1 = yHigh + (topIn - yHigh) * t1;
      if (s > 0) kit.beam(gymTrussWeb, [x, yLow, d0], [x, yt0, d0], 0.11);
      kit.beam(gymTrussChord, [x, s % 2 === 0 ? yLow : yt0, d0], [x, s % 2 === 0 ? yt1 : yLow, d1], 0.11);
    }
  }
}

// Oval-facing open dark raised viewing balcony with crisp white scalloped arcade below
// and black steel viewing balustrade above. Preserves surveyed bay 0 position (45..61 m).
function gymBalcony(block, { box, point }, start, y, soffit) {
  const deckLow = y + 2.72, deckTop = y + 3.14, cavityTop = soffit - 2.15;
  // Crisp white concrete balcony slab projecting toward the Athletic Oval.
  box(gymWhite, start, start + 16, deckLow, deckTop, 0.32, 7.0);
  box(gymConcreteDark, start, start + 16, deckLow - 0.08, deckLow, 0.42, 6.9);
  // Shaded under-deck alcove behind the white scalloped spandrel arcade.
  box(gymVoid, start, start + 16, y, deckLow, 2.55, 2.85);
  for (let k = 0; k <= 4; k++) {
    const x = start + k * 4;
    box(gymWhite, x - 0.21, x + 0.21, y, deckLow, 0.36, 0.94);
    if (k === 4) break;
    // Preserve authentic scalloped spandrel arches with crisp white faces and shaded soffit.
    const arch = (t, d) => point(x + t * 4, y + 1.86 + 2.5 * t * (1 - t), d);
    for (let j = 0; j < 8; j++) {
      const l = j / 8, r = (j + 1) / 8;
      block.face(gymWhite, arch(l, 0.4), point(x + 4 * l, deckLow, 0.4),
        point(x + 4 * r, deckLow, 0.4), arch(r, 0.4));
      block.face(gymConcrete, arch(l, 0.4), arch(r, 0.4), arch(r, 0.88), arch(l, 0.88));
    }
  }
  // Open dark raised viewing balcony recess carved above the deck facing the oval (sealed full width).
  box(gymVoid, start, start + 16, deckTop, cavityTop + 0.15, 6.55, 7.0);
  for (const sx of [start, start + 15.6]) {
    box(gymWhiteShade, sx, sx + 0.4, deckTop, cavityTop, 0.65, 6.6);
  }
  // Shaded viewing balcony ceiling soffit and dark stepped viewing tiers inside the recess.
  box(gymSoffit, start, start + 16, cavityTop - 0.22, cavityTop + 0.08, 0.45, 7.0);
  for (let row = 0; row < 3; row++) {
    const d = 3.1 + row * 1.15, h = deckTop + 0.38 * (row + 1);
    box(gymCharcoalDark, start + 0.4, start + 15.6, deckTop, h, d, d + 1.15);
  }
  // Dark black-steel balustrade railing along the open oval viewing edge.
  for (const h of [3.55, 3.86, 4.18]) box(gymBlackSteel, start, start + 16, y + h, y + h + 0.065, 0.40, 0.48);
  for (let x = start; x <= start + 16; x += 2) {
    box(gymBlackSteel, x - 0.04, x + 0.04, deckTop, y + 4.22, 0.40, 0.49);
  }
}

// Edge 0 (East, 74.1 m): Playing-field / Athletic Oval side (SmartMap Photo 1).
// Features white walls, monumental flared white corner piers, open dark raised viewing
// balcony and oval stairs aligned with forecourts.js (foot at 45 - 12 * 0.35 = 40.8 m).
function gymOvalSide(block, side, bottom, base, soffit, ground) {
  const { length: w, box, panel, point } = side;
  const wallTop = soffit - 2.15;
  // Monumental flared white corner piers anchoring NE (x = 8) and SE (x = w - 8).
  for (const x of [8, w - 8]) {
    const p = point(x, base, 4.5), grade = ground(p[0], p[2]);
    pier(block, p, bottom, grade + 0.48, 3.98, 3.70, gymConcrete);
    pier(block, p, grade + 0.48, grade + 1.65, 3.70, 3.05, gymWhiteShade);
    pier(block, p, grade + 1.65, soffit - 0.18, 3.05, 1.44, gymWhite);
    pier(block, p, soffit - 0.32, soffit - 0.10, 1.56, 1.56, gymWhiteShade);
  }
  // Crisp white end-wall returns flanking the monumental flared white corner piers (sealed to corners).
  box(gymWhite, 2.2, 12.6, bottom, wallTop, 3.35, 4.45);
  box(gymWhite, 61.0, w - 2.2, bottom, wallTop, 3.35, 4.45);
  box(gymConcrete, 2.2, 12.6, bottom, base + 0.65, 3.20, 4.45);
  box(gymConcrete, 61.0, w - 2.2, bottom, base + 0.65, 3.20, 4.45);

  // White oval-facing architectural walls along bays north of the stairs (12.6..40.8 m).
  // Preserves authentic interior bleachers and recessed vertical grille bay behind the white wall frame.
  box(gymWhite, 12.2, 41.0, bottom, base + 1.65, 2.88, 3.42);
  box(gymConcrete, 12.2, 41.0, bottom, base + 0.45, 2.76, 3.42);
  box(gymWhite, 12.2, 29.0, base + 1.65, base + 4.65, 3.05, 3.55);
  box(gymWhite, 12.0, 45.2, base + 4.55, base + 5.15, 2.65, 3.95);
  // Crisp white vertical piers/pilasters dividing the white oval wall bays and recessed grille.
  for (const x of [12.4, 18.0, 23.6, 29.0, 32.9, 36.8, 40.8]) {
    box(gymWhite, x - 0.34, x + 0.34, bottom, wallTop, 2.52, 3.28);
  }
  // Open dark upper gallery shadow above the white wall beam beneath the exposed steel trusses.
  box(gymVoid, 12.2, 45.2, base + 5.15, wallTop + 0.1, 4.45, 4.85);

  // Preserve authentic 7-row stepped oval bleachers visible through the upper shaded bays.
  for (let row = 0; row < 7; row++) {
    const d = 5.0 + row * 1.3, y = base + 1.05 + row * 0.57;
    box(steel, 12.5, 33.0, bottom, y, d, d + 1.3);
    box(zinc, 12.44, 33.06, y, y + 0.14, d - 0.06, d + 1.3);
  }
  // Preserve authentic recessed vertical-bar ventilation grille (29..40.8 m) framed in crisp white.
  box(gymVoid, 29.0, 40.8, bottom, base + 4.60, 4.25, 4.55);
  for (let k = 0; k < 39; k++) {
    const x = 29.3 + k * 0.30;
    panel(0x4b3530, x, x + 0.055, base + 1.65, base + 4.55, 3.25);
  }

  // Open dark raised viewing balcony (45..61 m) and oval stairs (40.8..45 m).
  const vip = 45;
  const p = point(vip + 8, base, 1);
  const deck = ground(p[0], p[2]) + 0.25;
  gymBalcony(block, side, vip, deck, soffit);
  box(gymConcrete, vip - 0.2, vip + 16.2, bottom, deck, 0.32, 7.0);
  // Exact 12-tread stair flight starting at 45 - 12 * 0.35 = 40.8 m to meet forecourts.js walk.
  for (let k = 0; k < 12; k++) {
    const x = vip - (12 - k) * 0.35;
    const stepTop = deck + (k + 1) * 3.14 / 12;
    box(gymConcrete, x, x + 0.35, bottom, stepTop - 0.06, 0.46, 2.35);
    box(gymWhite, x - 0.02, x + 0.36, stepTop - 0.06, stepTop, 0.44, 2.35);
  }
  const handrail = modelKit(block, point);
  for (const d of [0.55, 2.25]) {
    const rail = (k, h) => [vip - (11.5 - k) * 0.35, deck + (k + 1) * 3.14 / 12 + h, d];
    for (const k of [0, 3, 6, 9, 11]) handrail.beam(gymBlackSteel, rail(k, 0), rail(k, 1.02), 0.045);
    for (const h of [0.52, 1.02]) handrail.beam(gymBlackSteel, rail(0, h), rail(11, h), 0.055);
  }
  // Exposed triangulated grey steel eave trusses in shade beneath the projecting dark red fascia.
  const outriggers = [];
  for (let i = -4; i <= 4; i++) outriggers.push(w / 2 + i * 7.6);
  gymEaveTruss(block, side, 3.4, w - 3.4, wallTop, soffit - 0.08, 0.55, 4.45, outriggers);
}

// Edge 2 (West, 74.0 m): West Side Gallery & Secondary Access facing Gymnatorium Access Road.
// Retains exposed grey steel trusses, alternating charcoal columns & narrower mint piers,
// open stair gallery with black steel railing, stair flights, and low mint secondary side canopy.
function gymWestGallery(block, side, bottom, base, soffit, ground) {
  const { length: w, box, panel, point } = side;
  const wallTop = soffit - 2.15;
  const galleryY = base + 2.35;
  const kit = modelKit(block, point);

  // Large exposed triangulated grey steel trusses in deep shade under the projecting red fascia.
  const colStations = [];
  for (let k = 0; k < 9; k++) colStations.push(6.6 + k * 7.6); // 6.6 .. 67.4 m, aligned with gymFrame 7.6 m pitch
  gymEaveTruss(block, side, 3.0, w - 3.0, wallTop, soffit - 0.05, 0.45, 4.85, colStations);

  // White concrete perimeter apron/plinth grounded smoothly along the sloping West grade (12.25..16.18 m).
  const apronSegs = 12;
  for (let s = 0; s < apronSegs; s++) {
    const l = 2.8 + (w - 5.6) * s / apronSegs;
    const r = 2.8 + (w - 5.6) * (s + 1) / apronSegs;
    const mp = point((l + r) / 2, base, 1.4);
    const g = ground(mp[0], mp[2]);
    const apronY = Math.max(g + 0.14, base - 1.55);
    box(gymConcrete, l, r, bottom, apronY - 0.08, 0.08, 5.2);
    box(gymWhite, l, r, apronY - 0.08, apronY, 0.08, 5.2);
  }
  // White concrete corner wall returns anchoring SW and NW ends cleanly.
  box(gymWhite, 2.2, 6.4, bottom, wallTop, 3.4, 4.85);
  box(gymWhite, w - 6.4, w - 2.2, bottom, wallTop, 3.4, 4.85);

  // Recessed white concrete inner wall behind the entrance portal and flanking bays,
  // with deep shaded dark backing behind the open stair gallery and upper concourse (zero slits).
  box(gymWhite, 6.0, w - 6.0, bottom, galleryY, 5.05, 5.65);
  box(gymVoid, 6.0, w - 6.0, galleryY, wallTop + 0.1, 4.95, 5.65);
  // Shaded dark recess behind the two open stair flights so the white concrete treads and black railings pop.
  for (const [sl, sr] of [[15.2, 29.0], [45.0, 58.8]]) {
    box(gymVoid, sl, sr, bottom, galleryY + 0.05, 4.88, 5.12);
  }
  // Main ground-level entrance portal openings beneath the low mint canopy (x = 29.4..44.6 m).
  const midP = point(w / 2, base, 1.2);
  const entryFloor = ground(midP[0], midP[2]) + 0.56;
  for (const [dl, dr] of [[30.8, 35.4], [38.6, 43.2]]) {
    box(gymCharcoalDark, dl - 0.16, dr + 0.16, entryFloor, entryFloor + 2.62, 4.82, 5.08);
    panel(gymDoorGlass, dl, dr, entryFloor + 0.12, entryFloor + 2.50, 4.79);
    box(gymCharcoal, (dl + dr) / 2 - 0.05, (dl + dr) / 2 + 0.05, entryFloor, entryFloor + 2.50, 4.74, 4.82);
    box(gymWhite, dl - 0.22, dr + 0.22, entryFloor + 2.62, entryFloor + 2.86, 4.72, 5.10);
  }

  // Tall dark charcoal columns (1.04 m wide) strictly alternating with narrower mint green piers (0.54 m wide).
  for (const cx of colStations) {
    // Tall dark charcoal structural column rising straight into the exposed grey steel truss seat.
    box(gymConcrete, cx - 0.58, cx + 0.58, bottom, entryFloor + 0.18, 0.98, 2.12);
    box(gymCharcoal, cx - 0.52, cx + 0.52, entryFloor + 0.18, wallTop - 0.22, 1.04, 2.04);
    box(gymCharcoalDark, cx - 0.54, cx - 0.42, entryFloor + 0.22, wallTop - 0.22, 1.02, 1.14);
    box(gymCharcoalDark, cx + 0.42, cx + 0.54, entryFloor + 0.22, wallTop - 0.22, 1.02, 1.14);
    box(gymCharcoalCap, cx - 0.56, cx + 0.56, wallTop - 0.22, wallTop + 0.06, 0.96, 2.16);
  }
  for (let k = 0; k < colStations.length - 1; k++) {
    const mx = (colStations[k] + colStations[k + 1]) / 2; // strictly midway between charcoal columns
    // Narrower mint green pier alternating with the broader tall dark charcoal columns.
    box(gymConcrete, mx - 0.33, mx + 0.33, bottom, entryFloor + 0.26, 1.56, 2.38);
    box(gymMint, mx - 0.27, mx + 0.27, entryFloor + 0.26, wallTop - 0.04, 1.62, 2.32);
    box(gymMintShade, mx - 0.29, mx - 0.22, entryFloor + 0.26, wallTop - 0.04, 1.72, 2.30);
    box(gymMintShade, mx + 0.22, mx + 0.29, entryFloor + 0.26, wallTop - 0.04, 1.72, 2.30);
    box(gymMintLight, mx - 0.30, mx + 0.30, wallTop - 0.18, wallTop - 0.02, 1.58, 2.36);
  }

  // Open stair gallery: white concrete elevated walkway slab + flanking open stair flights + black steel railing.
  box(gymWhite, 6.4, w - 6.4, galleryY - 0.32, galleryY, 2.28, 5.08);
  box(gymConcreteDark, 6.4, w - 6.4, galleryY - 0.40, galleryY - 0.32, 2.34, 5.04);
  // Continuous black steel railing along the entire open upper stair gallery edge.
  const railH = [0.36, 0.68, 1.04];
  for (const h of railH) box(gymBlackSteel, 6.6, w - 6.6, galleryY + h, galleryY + h + 0.052, 2.32, 2.39);
  for (let x = 6.6; x <= w - 6.6 + 0.01; x += 1.26) {
    box(gymBlackSteel, x - 0.028, x + 0.028, galleryY, galleryY + 1.06, 2.32, 2.40);
  }
  // Two visible open white-concrete stair flights inside the shaded gallery rising to galleryY.
  for (const [startX, dir] of [[28.2, -1], [45.8, 1]]) {
    const steps = 16, run = 0.56;
    const baseP = point(startX, base, 2.8);
    const stairBot = Math.max(ground(baseP[0], baseP[2]) + 0.28, entryFloor - 0.25);
    const rise = galleryY - stairBot;
    for (let s = 0; s < steps; s++) {
      const a = startX + dir * s * run, b = a + dir * run;
      const l = Math.min(a, b), r = Math.max(a, b);
      const yTop = stairBot + rise * (s + 1) / steps;
      const yUnder = Math.max(stairBot - 0.15, yTop - 0.42);
      box(gymConcrete, l, r, yUnder, yTop - 0.05, 2.45, 4.45);
      box(gymWhite, l, r, yTop - 0.05, yTop, 2.42, 4.45);
    }
    // Sloping black steel stair railing (posts + double rails) running up each open flight.
    const x0 = startX, x1 = startX + dir * steps * run;
    for (const d of [2.46, 4.38]) {
      for (const h of [0.50, 1.02]) kit.beam(gymBlackSteel, [x0, stairBot + h, d], [x1, galleryY + h, d], 0.056);
      for (let p = 0; p <= 5; p++) {
        const t = p / 5;
        const px = x0 + (x1 - x0) * t, py = stairBot + rise * t;
        kit.beam(gymBlackSteel, [px, py, d], [px, py + 1.02, d], 0.048);
      }
    }
  }

  // Low mint entrance canopy and white concrete arrival terrace/steps centered at x = 29.4..44.6 m.
  // Positioned cleanly below the upper gallery railing (canTop < galleryY) and strictly within d >= 0.08.
  const canL = 29.4, canR = 44.6;
  const canSoffit = entryFloor + 2.75, canTop = canSoffit + 0.50;
  // White concrete arrival terrace and 4 wide entrance steps meeting the West plaza grade.
  box(gymWhite, canL - 1.2, canR + 1.2, bottom, entryFloor, 1.65, 5.08);
  for (let s = 0; s < 4; s++) {
    const stepD = 0.08 + s * 0.40;
    const stepH = entryFloor - (3 - s) * 0.14;
    box(gymConcrete, canL - 0.9, canR + 0.9, bottom, stepH - 0.04, stepD, stepD + 0.42);
    box(gymWhite, canL - 0.9, canR + 0.9, stepH - 0.04, stepH, stepD, stepD + 0.42);
  }
  // Low white concrete flanking cheek walls framing the entrance steps.
  for (const cx of [canL - 1.15, canR + 0.85]) {
    box(gymWhite, cx, cx + 0.34, bottom, entryFloor + 0.42, 0.08, 2.05);
    box(gymConcrete, cx - 0.02, cx + 0.36, entryFloor + 0.42, entryFloor + 0.48, 0.06, 2.07);
  }
  // Low projecting mint green entrance canopy slab, fascia, coping, shaded soffit, and support piers.
  box(gymMint, canL, canR, canSoffit + 0.06, canTop - 0.06, 0.08, 5.04);
  box(gymMintLight, canL - 0.04, canR + 0.04, canTop - 0.06, canTop, 0.06, 5.04);
  box(gymMintShade, canL - 0.02, canR + 0.02, canSoffit, canSoffit + 0.06, 0.08, 5.04);
  // Shaded underside of low mint canopy with bright recessed entry soffit lights.
  block.face(gymSoffit, point(canL + 0.18, canSoffit - 0.01, 0.24), point(canR - 0.18, canSoffit - 0.01, 0.24),
    point(canR - 0.18, canSoffit - 0.01, 4.92), point(canL + 0.18, canSoffit - 0.01, 4.92));
  for (const lx of [32.0, 35.4, 38.6, 42.0]) {
    box(gymWhite, lx - 0.42, lx + 0.42, canSoffit - 0.025, canSoffit, 1.4, 2.2);
  }
  // Slender outer canopy piers & steel tie-rods anchoring the low mint canopy to the charcoal columns.
  for (const px of [canL + 0.55, canR - 0.55]) {
    box(gymConcrete, px - 0.24, px + 0.24, bottom, entryFloor + 0.28, 0.18, 0.66);
    box(gymMintShade, px - 0.17, px + 0.17, entryFloor + 0.28, canSoffit, 0.24, 0.60);
    kit.beam(gymBlackSteel, [px, canTop, 0.38], [px, canTop + 2.25, 1.45], 0.055);
  }
}

// Edge 1 (South, 53.8 m, z~166.4): Primary Main Entrance facing the basketball courts /
// Upper Sportsfield with the Athletic Oval to the east (right) and IHK to the north (behind).
// Fits welcoming porch, steps, canopy, and centered framed double entrance doors strictly
// inside the surveyed eave overhang (d >= 0.22 m) with positive clearance from r-896491529.
function gymSouthMainEntrance(block, side, bottom, base, soffit, ground) {
  const { length: w, box, panel, point } = side;
  const wallTop = soffit - 2.15;
  const galleryY = base + 2.35;
  const kit = modelKit(block, point);
  const mid = w / 2; // ~26.90 m (centered on South short end)

  // Structural truss outriggers and flanking dark charcoal columns frame a wide unobstructed
  // 13.6 m centered entrance bay (20.1..33.7 m) with 7.6 m flanking bays matching gymFrame pitch.
  const colStations = [mid - 14.4, mid - 6.8, mid + 6.8, mid + 14.4];
  const trussOutriggers = [mid - 14.4, mid - 6.8, mid, mid + 6.8, mid + 14.4];
  gymEaveTruss(block, side, 3.6, w - 3.6, wallTop, soffit - 0.08, 0.52, 4.45, trussOutriggers);

  // Entry porch floor sits cleanly above the gently sloping South verge (g ~ 13.71..13.13 m
  // across the centered 13.4 m entrance span; g ~ 13.42 m at center).
  const midP = point(mid, base, 0.25);
  const entryFloor = ground(midP[0], midP[2]) + 0.82;

  // Flanking white concrete plinth outside the centered porch stays at d >= 2.35 m so even
  // the tight SE verge near r-896491529 retains >1.5 m clearance.
  const porchL = mid - 6.7, porchR = mid + 6.7; // 20.2 .. 33.6 m
  for (const [pl, pr] of [[4.4, porchL + 0.05], [porchR - 0.05, w - 4.4]]) {
    box(gymConcrete, pl, pr, bottom, entryFloor - 0.08, 2.35, 5.15);
    box(gymWhite, pl, pr, entryFloor - 0.08, entryFloor, 2.35, 5.15);
  }

  // Crisp white concrete end walls flanking the centered portal, corner returns, and dark
  // recessed upper concourse shadow behind the open gallery railing.
  const portalL = mid - 5.9, portalR = mid + 5.9; // 21.0 .. 32.8 m
  box(gymWhite, 3.4, portalL + 0.1, bottom, galleryY, 4.55, 5.15);
  box(gymWhite, portalR - 0.1, w - 3.4, bottom, galleryY, 4.55, 5.15);
  box(gymWhite, 3.4, 11.4, galleryY, wallTop, 3.55, 5.15);
  box(gymWhite, w - 11.4, w - 3.4, galleryY, wallTop, 3.55, 5.15);
  box(gymVoid, 11.2, w - 11.2, galleryY, wallTop + 0.1, 4.55, 5.15);
  // Sealed dark interior vestibule backdrop behind the glazed main entrance doors.
  box(gymVoid, portalL, portalR, bottom, galleryY + 0.05, 4.78, 5.18);

  // Flanking monumental dark charcoal columns (4) and narrower mint green piers (2).
  for (const cx of colStations) {
    box(gymConcrete, cx - 0.54, cx + 0.54, bottom, entryFloor + 0.16, 2.48, 3.38);
    box(gymCharcoal, cx - 0.48, cx + 0.48, entryFloor + 0.16, wallTop - 0.18, 2.54, 3.32);
    box(gymCharcoalDark, cx - 0.50, cx - 0.39, entryFloor + 0.20, wallTop - 0.18, 2.52, 2.64);
    box(gymCharcoalDark, cx + 0.39, cx + 0.50, entryFloor + 0.20, wallTop - 0.18, 2.52, 2.64);
    box(gymCharcoalCap, cx - 0.52, cx + 0.52, wallTop - 0.18, wallTop + 0.04, 2.48, 3.38);
  }
  for (const mx of [(colStations[0] + colStations[1]) / 2, (colStations[2] + colStations[3]) / 2]) {
    box(gymConcrete, mx - 0.30, mx + 0.30, bottom, entryFloor + 0.20, 3.05, 3.75);
    box(gymMint, mx - 0.25, mx + 0.25, entryFloor + 0.20, wallTop - 0.06, 3.10, 3.70);
    box(gymMintLight, mx - 0.28, mx + 0.28, wallTop - 0.18, wallTop - 0.04, 3.06, 3.74);
  }

  // Open upper gallery deck ledge and continuous black steel balustrade across the South end.
  box(gymWhite, 11.4, w - 11.4, galleryY - 0.30, galleryY, 3.25, 4.65);
  box(gymConcreteDark, 11.4, w - 11.4, galleryY - 0.38, galleryY - 0.30, 3.32, 4.60);
  for (const h of [0.36, 0.70, 1.04]) box(gymBlackSteel, 11.4, w - 11.4, galleryY + h, galleryY + h + 0.048, 3.30, 3.36);
  for (let x = 11.6; x <= w - 11.6 + 0.01; x += 1.55) {
    box(gymBlackSteel, x - 0.025, x + 0.025, galleryY, galleryY + 1.05, 3.30, 3.36);
  }

  // Welcoming centered entrance porch landing and 6-tread arrival steps fitting the narrow South verge
  // (strictly inside d >= 0.25 m, keeping positive clearance from r-896491529 along the full width).
  const stepL = porchL + 0.40, stepR = porchR - 0.40; // 20.6 .. 33.2 m (12.6 m wide steps)
  box(gymConcrete, porchL, porchR, bottom, entryFloor - 0.06, 2.05, 4.82);
  box(gymWhite, porchL, porchR, entryFloor - 0.06, entryFloor, 2.05, 4.82);
  // Subtle recessed dark welcome threshold mat right outside the dual double doors.
  box(gymCharcoalDark, mid - 3.3, mid + 3.3, entryFloor, entryFloor + 0.025, 3.65, 4.35);

  const steps = 6, treadD = 0.30, riseStep = 0.16;
  for (let s = 0; s < steps; s++) {
    const d0 = 0.25 + s * treadD;
    const stepTop = entryFloor - (steps - 1 - s) * riseStep;
    box(gymConcrete, stepL, stepR, bottom, stepTop - 0.045, d0, d0 + treadD + 0.02);
    box(gymWhite, stepL, stepR, stepTop - 0.045, stepTop, d0, d0 + treadD + 0.02);
  }
  // Low white concrete flanking cheek walls framing the steps with concrete coping.
  for (const [cl, cr] of [[porchL, stepL], [stepR, porchR]]) {
    box(gymWhite, cl, cr, bottom, entryFloor + 0.42, 0.25, 2.10);
    box(gymConcrete, cl - 0.02, cr + 0.02, entryFloor + 0.42, entryFloor + 0.48, 0.23, 2.12);
  }
  // Sloping black steel entrance step handrails on both outer flanks (keeping center wide open).
  const stepBotY = entryFloor - (steps - 1) * riseStep;
  for (const hx of [stepL + 0.18, stepR - 0.18]) {
    for (const h of [0.52, 0.96]) {
      kit.beam(gymBlackSteel, [hx, stepBotY + h, 0.38], [hx, entryFloor + h, 2.02], 0.045);
    }
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const hd = 0.38 + (2.02 - 0.38) * t;
      const hy = stepBotY + (entryFloor - stepBotY) * t;
      kit.beam(gymBlackSteel, [hx, hy, hd], [hx, hy + 0.96, hd], 0.04);
    }
  }

  // Prominent centered framed entrance portal (11.8 m wide x 3.45 m tall):
  // Crisp white concrete surround + mint accent header frieze + dual double glazed doors +
  // flanking glazed sidelights + full-width reflective transom band + brushed metal pull handles.
  const doorTop = entryFloor + 2.46;
  const transTop = entryFloor + 3.08;
  const headerTop = entryFloor + 3.45;
  // Architectural white surround jambs and lintel frame.
  box(gymWhite, portalL, portalL + 0.55, entryFloor, headerTop, 4.18, 4.82);
  box(gymWhite, portalR - 0.55, portalR, entryFloor, headerTop, 4.18, 4.82);
  box(gymWhite, portalL, portalR, transTop + 0.04, headerTop, 4.18, 4.82);
  box(gymMint, portalL + 0.55, portalR - 0.55, transTop + 0.12, headerTop - 0.08, 4.14, 4.20);
  // Dark charcoal outer door-system frame and continuous transom rail.
  const frameL = portalL + 0.55, frameR = portalR - 0.55; // 21.55 .. 32.25 m (10.7 m glazed portal)
  box(gymCharcoalDark, frameL, frameR, transTop - 0.04, transTop + 0.06, 4.30, 4.78);
  box(gymCharcoalDark, frameL, frameR, doorTop - 0.04, doorTop + 0.06, 4.30, 4.72);
  box(gymWhite, frameL + 0.04, frameR - 0.04, doorTop - 0.02, doorTop + 0.04, 4.27, 4.32);
  // Central architectural spine separating the twin double-door portals.
  box(gymWhite, mid - 0.16, mid + 0.16, entryFloor, transTop + 0.04, 4.24, 4.78);
  box(gymMintShade, mid - 0.10, mid + 0.10, entryFloor + 0.06, doorTop - 0.04, 4.21, 4.26);

  // Outer vertical mullions separating double doors from flanking glazed sidelights.
  const sideSplit = 3.02; // doors span mid +- [0.22 .. 2.94], sidelights span mid +- [3.10 .. 5.25]
  for (const sign of [-1, 1]) {
    const sx = mid + sign * sideSplit;
    box(gymCharcoalDark, sx - 0.10, sx + 0.10, entryFloor, transTop + 0.04, 4.28, 4.76);
    box(gymWhite, sx - 0.06, sx + 0.06, entryFloor, transTop + 0.02, 4.25, 4.30);

    // Dual double-door bay (two 1.32 m wide framed glazed leaves per side).
    const bayIn = mid + sign * 0.22, bayOut = mid + sign * 2.92;
    const bayL = Math.min(bayIn, bayOut), bayR = Math.max(bayIn, bayOut);
    const bayMid = (bayL + bayR) / 2;
    // Transom glass above double doors.
    panel(gymTransomGlass, bayL + 0.04, bayR - 0.04, doorTop + 0.07, transTop - 0.05, 4.46);
    box(gymWhite, bayMid - 0.035, bayMid + 0.035, doorTop + 0.04, transTop - 0.04, 4.34, 4.46);
    // Two framed glazed door leaves with bottom kickplates, crisp silver/white stiles, mid push bar, and vertical handles.
    for (const [dl, dr] of [[bayL + 0.04, bayMid - 0.03], [bayMid + 0.03, bayR - 0.04]]) {
      panel(gymDoorGlass, dl + 0.07, dr - 0.07, entryFloor + 0.24, doorTop - 0.10, 4.48);
      box(gymConcrete, dl, dr, entryFloor + 0.02, entryFloor + 0.24, 4.34, 4.48); // door bottom kickplate
      box(gymWhite, dl, dr, doorTop - 0.10, doorTop - 0.02, 4.34, 4.48); // door top rail
      box(gymWhite, dl, dl + 0.075, entryFloor + 0.02, doorTop - 0.02, 4.34, 4.48); // left stile
      box(gymWhite, dr - 0.075, dr, entryFloor + 0.02, doorTop - 0.02, 4.34, 4.48); // right stile
      box(gymConcrete, dl + 0.07, dr - 0.07, entryFloor + 1.06, entryFloor + 1.16, 4.33, 4.45); // mid push rail
    }
    // Warm brushed-metal vertical pull handles flanking each double-door meeting stile.
    for (const hs of [-1, 1]) {
      const hx = bayMid + hs * 0.16;
      kit.beam(gymDoorHandle, [hx, entryFloor + 0.90, 4.24], [hx, entryFloor + 1.56, 4.24], 0.032);
      for (const hy of [entryFloor + 0.96, entryFloor + 1.50]) {
        kit.beam(gymCharcoal, [hx, hy, 4.24], [hx, hy, 4.36], 0.024);
      }
    }

    // Flanking glazed sidelight bay (divided into 2 crisp vertical panes over a low white concrete sill).
    const slIn = mid + sign * (sideSplit + 0.10), slOut = sign < 0 ? frameL + 0.06 : frameR - 0.06;
    const slL = Math.min(slIn, slOut), slR = Math.max(slIn, slOut);
    const slMid = (slL + slR) / 2;
    box(gymWhite, slL, slR, entryFloor, entryFloor + 0.56, 4.32, 4.72);
    box(gymConcrete, slL, slR, entryFloor + 0.56, entryFloor + 0.62, 4.26, 4.74);
    panel(gymDoorGlass, slL + 0.05, slR - 0.05, entryFloor + 0.64, doorTop - 0.06, 4.48);
    panel(gymTransomGlass, slL + 0.05, slR - 0.05, doorTop + 0.07, transTop - 0.05, 4.46);
    box(gymWhite, slMid - 0.035, slMid + 0.035, entryFloor + 0.62, transTop - 0.04, 4.32, 4.48);
  }

  // Welcoming projecting mint-and-white entrance porch canopy sheltering the landing and steps.
  // Positioned cleanly below galleryY (canTop < galleryY) and strictly within d >= 0.22 m.
  const canL = mid - 7.0, canR = mid + 7.0; // 19.9 .. 33.9 m (wraps cleanly into flanking charcoal columns)
  const canSoffit = entryFloor + 3.45, canTop = canSoffit + 0.55;
  box(gymMint, canL, canR, canSoffit + 0.08, canTop - 0.08, 0.22, 4.62);
  box(gymWhite, canL - 0.04, canR + 0.04, canTop - 0.08, canTop, 0.20, 4.62);
  box(gymMintShade, canL - 0.02, canR + 0.02, canSoffit, canSoffit + 0.08, 0.22, 4.62);
  // Crisp horizontal white trim band across the mint canopy front fascia.
  box(gymWhite, canL + 0.15, canR - 0.15, canSoffit + 0.24, canSoffit + 0.30, 0.20, 0.24);
  // Shaded underside soffit with 5 bright recessed welcoming porch light panels.
  block.face(gymSoffit, point(canL + 0.18, canSoffit - 0.01, 0.38), point(canR - 0.18, canSoffit - 0.01, 0.38),
    point(canR - 0.18, canSoffit - 0.01, 4.48), point(canL + 0.18, canSoffit - 0.01, 4.48));
  for (let k = -2; k <= 2; k++) {
    const lx = mid + k * 2.4;
    box(gymWhite, lx - 0.45, lx + 0.45, canSoffit - 0.025, canSoffit, 1.55, 2.35);
  }
  // Slender front porch support piers rising from the flanking cheek walls + diagonal steel tie-rods.
  for (const px of [porchL + 0.20, porchR - 0.20]) {
    box(gymCharcoal, px - 0.18, px + 0.18, entryFloor + 0.48, entryFloor + 0.88, 0.42, 0.78);
    box(gymMintShade, px - 0.15, px + 0.15, entryFloor + 0.88, canSoffit, 0.45, 0.75);
    kit.beam(gymBlackSteel, [px, canTop, 0.56], [px, canTop + 2.15, 2.54], 0.055);
  }
}

// Edge 3 (North, 53.8 m): Rear elevation facing Institute of Human Kinetics (2.3 m breezeway).
function gymNorthEnd(block, side, bottom, base, soffit) {
  const { length: w, box } = side;
  const wallTop = soffit - 2.15;
  const stations = [12.5, 19.7, 26.9, 34.1, 41.3];
  gymEaveTruss(block, side, 4.2, w - 4.2, wallTop, soffit - 0.08, 0.52, 4.05, stations);
  box(gymWhite, 3.4, w - 3.4, bottom, wallTop - 1.15, 3.45, 4.15);
  box(gymVoid, 6.8, w - 6.8, wallTop - 1.15, wallTop + 0.1, 3.55, 4.15);
  for (let x = 8.4; x <= w - 8.4 + 0.1; x += 6.15) {
    box(gymWhiteShade, x - 0.28, x + 0.28, bottom, wallTop, 3.05, 3.55);
  }
}

// Emit one trapezoidal corrugated hip slope with parallel down-slope vertical sheet bands,
// weathered irregular faded red / worn silver courses, standing-seam ribs, and hip flashing.
function gymRoofSlope(block, slopeIdx, a, b, c, d, lowY, highY, bandWidth, courses, monitor = false) {
  const u = b.clone().sub(a);
  const L = u.length();
  u.divideScalar(L);
  const sC = Math.max(0.01, c.clone().sub(a).dot(u));
  const sD = Math.min(L - 0.01, d.clone().sub(a).dot(u));
  const rise = highY - lowY;
  const slopeFrac = s => s <= sC ? s / sC : s >= sD ? (L - s) / (L - sD) : 1;
  const topPt = s => {
    if (s <= sC) return a.clone().lerp(c, s / sC);
    if (s >= sD) return b.clone().lerp(d, (L - s) / (L - sD));
    return c.clone().lerp(d, (s - sC) / (sD - sC));
  };
  const ptAt = (s, h) => {
    const bot = a.clone().addScaledVector(u, s);
    const hf = slopeFrac(s);
    if (hf <= 1e-6 || h <= 0) return [bot.x, lowY, bot.y];
    const t = Math.min(1, h / hf);
    const p = bot.lerp(topPt(s), t);
    return [p.x, lowY + rise * Math.min(h, hf), p.y];
  };

  // Partition [0, L] into irregular vertical band cuts aligned exactly with sC and sD.
  const cuts = [0];
  for (const [segStart, segEnd] of [[0, sC], [sC, sD], [sD, L]]) {
    const segLen = segEnd - segStart;
    if (segLen <= 0.05) continue;
    const n = Math.max(1, Math.round(segLen / bandWidth));
    for (let k = 1; k < n; k++) {
      const jitter = (gymHash(slopeIdx + 5, cuts.length, k) - 0.5) * 0.22;
      const frac = Math.max(0.08, Math.min(0.92, (k + jitter) / n));
      const s = segStart + segLen * frac;
      if (s > cuts.at(-1) + 0.15 && s < segEnd - 0.15) cuts.push(s);
    }
    if (segEnd > cuts.at(-1) + 0.01) cuts.push(segEnd);
  }
  cuts[cuts.length - 1] = L;

  const ribHalf = monitor ? 0.020 : 0.028;
  const ribLift = monitor ? 0.030 : 0.045;
  for (let k = 0; k < cuts.length - 1; k++) {
    const s0 = cuts[k], s1 = cuts[k + 1];
    const f0 = slopeFrac(s0), f1 = slopeFrac(s1);
    const maxF = Math.max(f0, f1);
    for (let r = 0; r < courses; r++) {
      const h0 = r / courses, h1 = (r + 1) / courses;
      if (h0 >= maxF - 1e-5) break;
      const tint = gymSheetColor(slopeIdx, k, r, monitor);
      const pts = [];
      const pushDistinct = pt => {
        const prev = pts.at(-1);
        if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-3) pts.push(pt);
      };
      // Build clipped polygon CCW (outward + upward normal): botLeft -> topLeft -> topRight -> botRight.
      const bl = Math.min(h0, f0), tl = Math.min(h1, f0);
      const br = Math.min(h0, f1), tr = Math.min(h1, f1);
      if (f0 > h0 + 1e-5) pushDistinct(ptAt(s0, bl));
      else if (f1 > h0 + 1e-5) {
        // Horizontal h0 line enters the left hip edge between s0 and s1.
        const sm = s0 + (s1 - s0) * (h0 - f0) / (f1 - f0);
        pushDistinct(ptAt(sm, h0));
      }
      if (f0 > h0 + 1e-5) pushDistinct(ptAt(s0, tl));
      if (f0 < h1 - 1e-5 && f1 > h1 + 1e-5) {
        const sm = s0 + (s1 - s0) * (h1 - f0) / (f1 - f0);
        pushDistinct(ptAt(sm, h1));
      }
      if (f1 < h1 - 1e-5 && f0 > h1 + 1e-5) {
        const sm = s0 + (s1 - s0) * (h1 - f0) / (f1 - f0);
        pushDistinct(ptAt(sm, h1));
      }
      if (f1 > h0 + 1e-5) pushDistinct(ptAt(s1, tr));
      if (f1 > h0 + 1e-5) pushDistinct(ptAt(s1, br));
      else if (f0 > h0 + 1e-5) {
        const sm = s0 + (s1 - s0) * (h0 - f0) / (f1 - f0);
        pushDistinct(ptAt(sm, h0));
      }
      // Remove closing duplicate if first == last.
      if (pts.length > 2) {
        const first = pts[0], last = pts.at(-1);
        if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) <= 1e-3) pts.pop();
      }
      if (pts.length >= 3) block.face(tint, ...pts);
    }
    // Raised down-slope corrugated standing-seam rib along every interior vertical band cut.
    if (k > 0 && f0 > 0.05) {
      const sl = Math.max(0.02, s0 - ribHalf), sr = Math.min(L - 0.02, s0 + ribHalf);
      const p0 = ptAt(sl, 0), p1 = ptAt(sl, slopeFrac(sl)), p2 = ptAt(sr, slopeFrac(sr)), p3 = ptAt(sr, 0);
      p0[1] += ribLift; p1[1] += ribLift; p2[1] += ribLift; p3[1] += ribLift;
      block.face(gymRoofSeam, p0, p1, p2, p3);
    }
  }
}

// Broad rust-red corrugated truncated hip roof + smaller raised long red vented ridge cap.
// Estimate: truncated crown (36.0 x 17.4 m, rise 7.45 m) fits over gymFrame's +-8 m flat truss
// top chord while matching the broad truncated hip and raised long vented cap seen from the oval.
function gymRoof(block, ring, eaveY, eastIdx = 0) {
  const center = ring.reduce((sum, p) => sum.add(p), new THREE.Vector2()).divideScalar(ring.length);
  const along = ring[(eastIdx + 1) % ring.length].clone().sub(ring[eastIdx]).normalize();
  const across = new THREE.Vector2(-along.y, along.x);
  const rect = (halfA, halfB) => ring.map(p => {
    const d = p.clone().sub(center);
    return center.clone()
      .addScaledVector(along, Math.sign(d.dot(along)) * halfA)
      .addScaledVector(across, Math.sign(d.dot(across)) * halfB);
  });

  // Main broad rust-red corrugated truncated hip (eaveY -> deckY).
  const rise = 7.45, deckY = eaveY + rise;
  const crown = rect(18.0, 8.7);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    gymRoofSlope(block, i, ring[i], ring[j], crown[i], crown[j], eaveY, deckY, 1.22, 3, false);
    // Diagonal hip ridge flashing cap covering the miter joint between adjacent slopes.
    const a = ring[i].clone().lerp(crown[i], 0.015), c = crown[i];
    const dir = c.clone().sub(a).normalize();
    const perp = new THREE.Vector2(-dir.y, dir.x).multiplyScalar(0.14);
    const hipPt = (basePt, y, sign) => [basePt.x + perp.x * sign, y + 0.08, basePt.y + perp.y * sign];
    block.face(gymRoofCapDark, hipPt(a, eaveY + 0.11, 1), hipPt(c, deckY, 1),
      hipPt(c, deckY, -1), hipPt(a, eaveY + 0.11, -1));
    // Low weathered dark-red perimeter flashing curb bordering the truncated hip plateau.
    block.face(gymRoofCapDark, at(crown[i], deckY), at(crown[i], deckY + 0.22),
      at(crown[j], deckY + 0.22), at(crown[j], deckY));
  }
  lid(block, crown, deckY + 0.22, 0x86372d, true);

  // Smaller raised long red vented cap (N-S roof monitor centered on the truncated crown).
  const monWall = rect(13.5, 3.8);
  const monEave = rect(14.05, 4.35);
  const monRidge = rect(10.6, 0.24);
  const ventLow = deckY + 0.20, ventHigh = deckY + 1.52;
  const capEaveY = ventHigh + 0.28, capTopY = capEaveY + 1.32;

  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const monSide = bay(block, monWall[i], monWall[j]);
    const mw = monSide.length;
    // Dark recessed louvered vent opening all around the raised monitor.
    monSide.panel(gymVoid, 0, mw, ventLow, ventHigh, 0.22);
    // Horizontal steel louver blades and structural posts marking the vented clerestory.
    for (const h of [0.28, 0.62, 0.96]) {
      monSide.box(gymTrussChord, 0.08, mw - 0.08, ventLow + h, ventLow + h + 0.08, 0.04, 0.22);
    }
    const posts = Math.max(3, Math.round(mw / 2.25));
    for (let k = 0; k <= posts; k++) {
      const px = mw * k / posts;
      monSide.box(gymCharcoal, Math.max(0, px - 0.07), Math.min(mw, px + 0.07), ventLow, ventHigh, 0.02, 0.24);
    }
    // Projecting dark-red monitor cap fascia and dark underside overhang soffit.
    const capSide = bay(block, monEave[i], monEave[j]);
    capSide.panel(gymRoofCapDark, 0, capSide.length, ventHigh - 0.10, capEaveY, 0);
    block.face(gymSoffit, at(monEave[i], ventHigh - 0.10), at(monEave[j], ventHigh - 0.10),
      at(monWall[j], ventHigh - 0.10), at(monWall[i], ventHigh - 0.10));
    // Weathered corrugated rust-red hip roof slopes of the raised vented cap.
    gymRoofSlope(block, i + 10, monEave[i], monEave[j], monRidge[i], monRidge[j], capEaveY, capTopY, 1.15, 2, true);
    block.face(gymRoofCapDark, at(monRidge[i], capTopY), at(monRidge[i], capTopY + 0.12),
      at(monRidge[j], capTopY + 0.12), at(monRidge[j], capTopY));
  }
  lid(block, monRidge, capTopY + 0.12, gymRoofCapDark, true);
}

function gymnasium(block, ring, bottom, ground) {
  const center = ring[0].clone().lerp(ring[2], 0.5);
  const base = ground(center.x, center.y) + 0.25, soffit = base + 7.65;
  const eaveTop = soffit + 1.75;
  // Derive cardinal edge indices directly from the actual CCW renderer ring (may have reversed):
  //   east  (Edge 0, 74.1 m) -> VSU Athletic Oval / playing field (right when facing main entrance)
  //   south (Edge 1, 53.8 m, z~166.4) -> Primary Main Entrance toward basketball courts / Upper Sportsfield
  //   west  (Edge 2, 74.0 m) -> West side gallery & secondary access facing Gymnatorium Access Road
  //   north (Edge 3, 53.8 m) -> Rear elevation facing Institute of Human Kinetics (b-191787002)
  const edges = gymEdgeIndices(ring);
  for (const [i, a] of ring.entries()) {
    const side = bay(block, a, ring[(i + 1) % ring.length]);
    gymEaveFascia(block, side, soffit, i === edges.west ? 4.8 : 4.4);
    if (i === edges.east) gymOvalSide(block, side, bottom, base, soffit, ground);
    else if (i === edges.south) gymSouthMainEntrance(block, side, bottom, base, soffit, ground);
    else if (i === edges.west) gymWestGallery(block, side, bottom, base, soffit, ground);
    else gymNorthEnd(block, side, bottom, base, soffit);
  }
  const court = bay(block, ring[edges.east], ring[(edges.east + 1) % ring.length]);
  court.box(0xb98b5c, 16, court.length - 16, bottom, base + 1.52, 15, 39);
  // Preserve authentic interior steel roof trusses (gymFrame) beneath the truncated hip.
  for (let i = -4; i <= 4; i++) {
    const station = court.length / 2 + i * 7.6;
    const peak = Math.min(1, (Math.min(station, court.length - station) - 0.4) / (court.length * 0.3));
    gymFrame(modelKit(block, (x, y, z) => court.point(station + z,
      base + 8.5 + (y - 8.7) * peak, 26.9 + x)));
  }
  // Preserve interior ceiling lining and hanging court lights while keeping the upper
  // lining (y > 9.7) strictly beneath the truncated hip crown deck (base + 16.85).
  gymLining(modelKit(block, (x, y, z) => court.point(court.length / 2 + z,
    y <= 9.7 ? base + y : base + 9.7 + (y - 9.7) * 0.56, 26.9 + x)));
  gymRoof(block, ring, eaveTop, edges.east);
}

export function flagships({ block, building, ring, axis, floor, bottom, ground, group, roof, facade }) {
  if (building.id === 'b-191787027') administration(block, ring, bottom, ground);
  else if (building.id === 'b-191787031') gymnasium(block, ring, bottom, ground);
  else return false;
  return true;
}
