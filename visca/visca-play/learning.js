import {frontage, modelKit} from './model-kit.js';
import {libraryGarden} from './plantings.js';
import {aricFront,libraryEntry} from './frontages.js';
import {
  LIBRARY_ID,
  LIBRARY_FRONT_EDGE,
  LIBRARY_STEP_EDGE,
  LIBRARY_RIGHT_WING_EDGE,
  LIBRARY_PLAN,
  libraryStairMetrics,
} from './library-plan.js';
import {aricStreetFace} from './exterior-details.js';
import * as THREE from 'three';

const ivory = 0xfff9e9, stone = 0xa99c8a, silver = 0xabc4ca;
const gold = 0xe9ce7a, taupe = 0x9e8d7c;
const steel = 0x384e5b, glass = 0x56808b, sky = 0x93b4bc;
const putty = 0xede5d2, cream = 0xf4ecd8, creamShade = 0xd7cdb6, creamDeepShade = 0xc2b79e, pale = 0xf7f2e3, white = 0xfaf8f0;
const slatWhite = 0xf4f3eb, slatTop = 0xeceae0, slatShade = 0xdad7cc;
const bladeBody = 0x0a5a3e, bladeRibA = 0x117350, bladeRibB = 0x0c6446, bladeFrame = 0x164135;
const medallionBlue = 0x181a3e, medallionBezel = 0x202348, medallionGold = 0xc2a44e, medallionGreen = 0x2d734a;
const marqueeTop = 0xf7f5ed, marqueeEdge = 0xfaf8f0, marqueeSoffit = 0xe4dfd1, marqueeReveal = 0xcbc5b6;
const roofSheet = 0xb5bbbd, roofTrim = 0xf3f0e6;
const libGlass = 0x385e6b, libGlassDeep = 0x26414b, libGlassSky = 0x5d8591;
const apronSlabs = [0xd4cbb8, 0xcfc6b3, 0xd8d0be], apronJoint = 0x9b9282, apronCurb = 0xc5bba6;

// Reverse a CCW edge so x runs left to right as seen from outside.
// The outward depth, elevation and distance along the wall are all in metres.
function elevation(block, a, b, floor) {
  const width = a.distanceTo(b);
  const dx = (a.x - b.x) / width, dz = (a.y - b.y) / width;
  const at = (x, y, d) => [b.x + dx * x - dz * d, floor + y, b.y + dz * x + dx * d];
  function shape(color, points, front, back) {
    const face = points.map(([x, y]) => at(x, y, front));
    block.face(color, ...face);
    if (back === undefined) return;
    const rear = points.map(([x, y]) => at(x, y, back));
    for (let i = 0; i < face.length; i++) {
      block.face(color, rear.at(i - 1), rear[i], face[i], face.at(i - 1));
    }
    block.face(color, ...rear.reverse());
  }
  function rect(color, l, r, low, high, front, back) {
    shape(color, [[l, low], [r, low], [r, high], [l, high]], front, back);
  }
  function windows(l, r, low, high, frame, depth = 0.08, spacing = 1.25, reflective = false) {
    const n = Math.max(1, Math.round((r - l) / spacing));
    const transom = high - (high - low) * 0.26;
    rect(frame, l - 0.09, r + 0.09, low - 0.09, high + 0.09, depth - 0.02);
    if(reflective){
      const panes = [0xb5bebb,0x9fa9a5,0xc7cbc1,0x889697];
      for(let i=0;i<n;i++){
        const x=l+(r-l)*i/n;
        rect(panes[(i*7+Math.round(low))%4],x,x+(r-l)/n,low,high,depth);
        rect(0x453f37,x-.041,x+.041,low,high,depth+.02);
      }
      return;
    }
    rect(glass, l, r, low, high, depth);
    rect(sky, l, r, transom, high, depth + 0.015);
    rect(frame, l, r, transom - 0.04, transom + 0.04, depth + 0.03);
    for (let i = 0; i <= n; i++) {
      const x = l + (r - l) * i / n;
      rect(frame, x - 0.044, x + 0.044, low, high, depth + 0.05);
    }
  }
  return { width, shape, rect, windows, at };
}

const atHeight = (p, y) => [p.x, y, p.y];
function slab(block, outline, height, color, underside = false) {
  for (const tri of THREE.ShapeUtils.triangulateShape(outline, [])) {
    if (!underside) tri.reverse();
    block.face(color, ...tri.map(i => atHeight(outline[i], height(outline[i]))));
  }
}

function band(block, a, b, low, high, color) {
  block.face(color, atHeight(a, low(a)), atHeight(a, high(a)),
    atHeight(b, high(b)), atHeight(b, low(b)));
}

function libraryRoofMetrics(floor, height) {
  const [ox, oz] = LIBRARY_PLAN.origin;
  const [rx, rz] = LIBRARY_PLAN.right;
  const { splitU, lowerOffset, lowerSlope, upperOffset, upperSlope } = LIBRARY_PLAN.roof;
  const along = p => (p.x - ox) * rx + (p.y - oz) * rz - splitU;
  // Asymmetric dual-pitch roof oriented across the SE facade (left-to-right SW -> NE):
  // left shed rises smoothly toward the split right of midline; shorter right shed starts
  // higher with a short raised clerestory facing left and slopes down cleanly above 3 floors.
  const lower = p => floor + height + lowerOffset + lowerSlope * along(p);
  const upper = p => floor + height + upperOffset + upperSlope * along(p);
  return { splitU, along, lower, upper };
}

// The library has a high asymmetric overlapping silver split roof with a short raised clerestory
// right of midline and no roof lettering. Keep all 12 surveyed wall corners (western bay infilled).
function libraryRoof(block, walls, floor, height, frontA, frontB, rightA, rightB) {
  const { along, lower, upper } = libraryRoofMetrics(floor, height);
  const normals = walls.map((p, i) => {
    const q = walls[(i + 1) % walls.length];
    return new THREE.Vector2(q.y - p.y, p.x - q.x).normalize();
  });
  const eaves = walls.map((p, i) => {
    const a = normals.at(i - 1), b = normals[i];
    return p.clone().addScaledVector(a.clone().add(b), 1.05 / (1 + a.dot(b)));
  });
  function half(poly, side, overhang) {
    const result = [];
    for (const [i, b] of poly.entries()) {
      const a = poly.at(i - 1);
      const u = side * along(a) + overhang, v = side * along(b) + overhang;
      if (u * v < 0) result.push(a.clone().lerp(b, u / (u - v)));
      if (v >= 0) result.push(b);
    }
    return result;
  }
  const onSegment = (p, eA, eB) => {
    const dx = eB.x - eA.x, dy = eB.y - eA.y, l2 = dx * dx + dy * dy;
    const t = ((p.x - eA.x) * dx + (p.y - eA.y) * dy) / l2;
    if (t < -1e-4 || t > 1 + 1e-4) return false;
    const px = eA.x + t * dx - p.x, py = eA.y + t * dy - p.y;
    return px * px + py * py < 1e-4;
  };
  const onFront = (a, b) =>
    (onSegment(a, frontA, frontB) && onSegment(b, frontA, frontB))
    || (onSegment(a, rightA, rightB) && onSegment(b, rightA, rightB));
  for (const side of [-1, 1]) {
    const top = side < 0 ? lower : upper;
    const wing = half(walls, side, 0);
    for (const [i, b] of wing.entries()) {
      const a = wing.at(i - 1);
      const seam = Math.abs(along(a)) < 1e-5 && Math.abs(along(b)) < 1e-5;
      // Leave both SE front elevations (edge 3 main front/slats/entry and edge 1 right wing)
      // to their dedicated recessed-opening builders so openings inset cleanly behind surveyed faces.
      if (!seam && onFront(a, b)) continue;
      if (!seam) {
        band(block, a, b, () => floor, top, putty);
      } else if (side > 0) {
        // Short raised clerestory wall + ribbon glazing facing left (-right) at right of midline.
        const edge = elevation(block, a, b, floor);
        const w = edge.width;
        const y0 = lower(a) - floor, y1 = upper(a) - floor;
        const sill = y0 + 0.56, head = y1 - 0.22, pad = 0.65;
        edge.rect(putty, 0, w, y0, sill, 0);
        edge.rect(putty, 0, w, head, y1, 0);
        edge.rect(putty, 0, pad, sill, head, 0);
        edge.rect(putty, w - pad, w, sill, head, 0);
        edge.rect(libGlassDeep, pad, w - pad, sill, head, 0.02);
        edge.rect(libGlassSky, pad, w - pad, head - 0.38, head, 0.03);
        edge.rect(white, pad, w - pad, sill, sill + 0.06, 0.06);
        edge.rect(white, pad, w - pad, head - 0.06, head, 0.06);
        const panes = Math.max(4, Math.round((w - 2 * pad) / 1.9));
        for (let k = 0; k <= panes; k++) {
          const x = pad + (w - 2 * pad) * k / panes;
          edge.rect(white, x - 0.04, x + 0.04, sill, head, 0.07);
        }
      }
    }
    const outline = half(eaves, side, side > 0 ? 1.45 : 0);
    const lip = p => top(p) + 0.30, cap = p => top(p) + 0.48;
    slab(block, outline, top, pale, true);
    slab(block, outline, cap, roofSheet);
    for (const [i, b] of outline.entries()) {
      const a = outline.at(i - 1);
      band(block, a, b, top, lip, pale);
      band(block, a, b, lip, cap, roofTrim);
    }
  }
}

// Recessed pocket opening (depth < 0) with inward-facing jambs, sill, and soffit.
function pocket(block, edge, l, r, low, high, depth, sillColor = creamShade, soffitColor = creamShade, jambColor = creamShade) {
  const { at } = edge;
  block.face(sillColor, at(l, low, depth), at(l, low, 0), at(r, low, 0), at(r, low, depth));
  block.face(soffitColor, at(l, high, 0), at(l, high, depth), at(r, high, depth), at(r, high, 0));
  block.face(jambColor, at(l, low, depth), at(l, high, depth), at(l, high, 0), at(l, low, 0));
  block.face(jambColor, at(r, low, 0), at(r, high, 0), at(r, high, depth), at(r, low, depth));
}

// Separate rectangular gridded glazed bay with crisp WHITE framing and pale white
// tightly spaced fine horizontal sun slats (no dark diagonal bands).
function slattedGlazedBay(block, edge, l, r, low, high, opts) {
  const { rect } = edge;
  const {
    depth, slatFront, slatBack, slatColor, shaded,
    panesX = 4, transoms = [0.34, 0.67], pitch = 0.155, slatH = 0.042,
    soffitColor = creamShade, jambColor = creamShade,
  } = opts;
  const bw = r - l, bh = high - low, ft = 0.072;
  pocket(block, edge, l, r, low, high, depth, creamShade, soffitColor, jambColor);
  // Watertight recessed architectural glazing (upper-left / top rows shaded deeper).
  const baseGlass = shaded ? libGlassDeep : libGlass;
  rect(baseGlass, l, r, low, high, depth + 0.02);
  if (!shaded) {
    rect(libGlassDeep, l, r, low + bh * 0.54, high, depth + 0.028);
  } else {
    rect(libGlass, l, r, low, low + bh * 0.36, depth + 0.028);
  }
  // Crisp WHITE perimeter frame + vertical mullions + horizontal transoms forming a pane grid.
  const gf = depth + 0.10, gb = depth + 0.03;
  rect(white, l, r, low, low + ft, gf, gb);
  rect(white, l, r, high - ft, high, gf, gb);
  rect(white, l, l + ft, low, high, gf, gb);
  rect(white, r - ft, r, low, high, gf, gb);
  for (let k = 1; k < panesX; k++) {
    const x = l + bw * k / panesX;
    rect(white, x - 0.036, x + 0.036, low + ft, high - ft, gf, gb);
  }
  for (const frac of transoms) {
    const y = low + bh * frac;
    rect(white, l + ft, r - ft, y - 0.036, y + 0.036, gf, gb);
  }
  // Slim white louver mounting rails + pale white tightly spaced fine horizontal sun slats.
  rect(white, l + 0.02, r - 0.02, low + 0.01, low + 0.055, slatFront - 0.01, slatBack);
  rect(white, l + 0.02, r - 0.02, high - 0.055, high - 0.01, slatFront - 0.01, slatBack);
  for (const frac of [0.33, 0.67]) {
    const x = l + bw * frac;
    rect(white, x - 0.024, x + 0.024, low + 0.04, high - 0.04, slatFront - 0.018, slatBack - 0.02);
  }
  for (let y = low + 0.095; y + slatH <= high - 0.075; y += pitch) {
    const c = shaded || y > low + bh * 0.62 ? slatColor : slatWhite;
    const x0 = l + 0.03, x1 = r - 0.03, y1 = y + slatH;
    const { at } = edge;
    block.face(c, at(x0, y, slatFront), at(x1, y, slatFront), at(x1, y1, slatFront), at(x0, y1, slatFront));
    block.face(c, at(x0, y1, slatFront), at(x1, y1, slatFront), at(x1, y1, slatBack), at(x0, y1, slatBack));
    block.face(slatShade, at(x0, y, slatBack), at(x1, y, slatBack), at(x1, y, slatFront), at(x0, y, slatFront));
    block.face(slatShade, at(x0, y, slatBack), at(x0, y, slatFront), at(x0, y1, slatFront), at(x0, y1, slatBack));
    block.face(slatShade, at(x1, y, slatFront), at(x1, y, slatBack), at(x1, y1, slatBack), at(x1, y1, slatFront));
  }
}

// Inset short grouped window set in cream wall (3 panes wide x 2 tiers tall) with white mullions.
function insetWindowSet(block, edge, l, r, low, high) {
  const { rect } = edge;
  const depth = -0.36, bw = r - l, bh = high - low, ft = 0.068;
  pocket(block, edge, l, r, low, high, depth);
  // Watertight inset architectural glazing behind crisp white mullions.
  rect(libGlass, l, r, low, high, depth + 0.02);
  rect(libGlassSky, l, r, low + bh * 0.64, high, depth + 0.03);
  // 4-sided white perimeter frame inset inside the cream pocket.
  const gf = depth + 0.10, gb = depth + 0.03;
  rect(white, l, r, low, low + ft, gf, gb);
  rect(white, l, r, high - ft, high, gf, gb);
  rect(white, l, l + ft, low, high, gf, gb);
  rect(white, r - ft, r, low, high, gf, gb);
  // Subtle recessed pale sill strip tucked inside the pocket.
  rect(pale, l, r, low, low + 0.055, -0.02, depth + 0.02);
  // Crisp white horizontal transom & 2 vertical mullions dividing the short set into 3 panes.
  const ty = low + bh * 0.64;
  rect(white, l + ft, r - ft, ty - 0.036, ty + 0.036, gf + 0.01, gb);
  for (let k = 1; k <= 2; k++) {
    const x = l + bw * k / 3;
    rect(white, x - 0.038, x + 0.038, low + ft, high - ft, gf + 0.015, gb);
  }
}

// Compact white-mullioned window bank for secondary side/rear/step-back cream elevations.
function crossBarBank({ rect }, l, r, low, high) {
  const bw = r - l, bh = high - low, t = 0.075;
  rect(libGlass, l, r, low, high, 0.04);
  rect(libGlassSky, l, r, low + bh * 0.64, high, 0.05);
  rect(white, l - t, r + t, low - t, low, 0.10, 0);
  rect(white, l - t, r + t, high, high + t, 0.10, 0);
  rect(white, l - t, l, low, high, 0.10, 0);
  rect(white, r, r + t, low, high, 0.10, 0);
  rect(pale, l - 0.10, r + 0.10, low - 0.12, low - 0.02, 0.17, 0);
  const ty = low + bh * 0.64;
  rect(white, l, r, ty - 0.038, ty + 0.038, 0.095, 0.05);
  for (let k = 1; k <= 2; k++) {
    const x = l + bw * k / 3;
    rect(white, x - 0.038, x + 0.038, low, high, 0.105, 0.05);
  }
}

// Ground-following jointed concrete apron strip extending outward from a front wall before grass.
function concreteApronStrip(block, a, b, ground, xStart, xEnd, dStart, dEnd, curbEnd = true, curbLeft = false, curbRight = false) {
  const width = a.distanceTo(b);
  const dx = (a.x - b.x) / width, dz = (a.y - b.y) / width;
  const pt = (x, d, lift) => {
    const X = b.x + dx * x - dz * d, Z = b.y + dz * x + dx * d;
    return [X, ground(X, Z) + lift, Z];
  };
  const lift = 0.055, drop = -0.08;
  const nx = Math.max(1, Math.round((xEnd - xStart) / 2.2));
  const nd = Math.max(1, Math.round((dEnd - dStart) / 1.45));
  const stepX = (xEnd - xStart) / nx, stepD = (dEnd - dStart) / nd;
  const seam = 0.035;
  for (let i = 0; i < nx; i++) {
    const x0 = xStart + i * stepX, x1 = x0 + stepX;
    for (let j = 0; j < nd; j++) {
      const d0 = dStart + j * stepD, d1 = d0 + stepD;
      const sx1 = i < nx - 1 ? x1 - seam : x1;
      const sd1 = j < nd - 1 ? d1 - seam : d1;
      const col = apronSlabs[(i * 3 + j) % apronSlabs.length];
      block.face(col, pt(x0, d0, lift), pt(x0, sd1, lift), pt(sx1, sd1, lift), pt(sx1, d0, lift));
      if (i < nx - 1) {
        block.face(apronJoint, pt(sx1, d0, lift), pt(sx1, sd1, lift), pt(x1, sd1, lift), pt(x1, d0, lift));
      }
      if (j < nd - 1) {
        block.face(apronJoint, pt(x0, sd1, lift), pt(x0, d1, lift), pt(x1, d1, lift), pt(x1, sd1, lift));
      }
      if (curbEnd && j === nd - 1) {
        block.face(apronCurb, pt(x0, d1, lift), pt(x0, d1, drop), pt(x1, d1, drop), pt(x1, d1, lift));
      }
      if (curbLeft && i === 0) {
        block.face(apronCurb, pt(x0, d0, lift), pt(x0, d0, drop), pt(x0, d1, drop), pt(x0, d1, lift));
      }
      if (curbRight && i === nx - 1) {
        block.face(apronCurb, pt(x1, d1, lift), pt(x1, d1, drop), pt(x1, d0, drop), pt(x1, d0, lift));
      }
    }
  }
}

// SE primary front (edge 3, ring[3] -> ring[4], facing +X,+Z toward foreground path & lawn):
// - Front left (x = 0..uLeft): photographed horizontal sun slats over white-framed glazed rows,
//   smaller deeper top row, ground colonnade, projecting pale slab bands, and concrete apron.
// - Entrance zone (x = uLeft..uRight, near step toward edge 1): recessed double entry doors,
//   ground-fitted stairs, splayed cream piers under thin flat white marquee, green ribbed
//   projecting blade with dark blue gold-green medallion, solid cream wall behind (no fake windows).
function libraryFrontWall(block, a, b, floor, bottom, libRoof, ground) {
  const edge = elevation(block, a, b, floor);
  const { width: w, rect, shape } = edge;
  const {
    uLeft, uRight, doorRecess, vestibuleBack, marqueeProjection, bladeFront,
  } = LIBRARY_PLAN.entry;
  const { splitU } = LIBRARY_PLAN.roof;
  const ptAt = x => b.clone().lerp(a, x / w);
  const lowerAt = x => libRoof.lower(ptAt(x)) - floor;
  const upperAt = x => libRoof.upper(ptAt(x)) - floor;

  // Stone plinth along edge 3 outside the entrance stairs.
  band(block, ptAt(uLeft), b, () => bottom, () => floor, stone);
  band(block, a, ptAt(uRight), () => bottom, () => floor, stone);

  // --- Front left slatted wing (x = 0 .. uLeft = 9.20 m) ---
  const l = 0.85, r = uLeft - 0.75, span = r - l;
  const lTop = 1.35, rTop = r - 0.50;
  // Solid cream corner & dividing piers keeping exact surveyed vertex ring[4] at x = 0, d = 0.
  shape(putty, [[0, 0], [l, 0], [l, lowerAt(l)], [0, lowerAt(0)]], 0);
  shape(putty, [[r, 0], [uLeft, 0], [uLeft, lowerAt(uLeft)], [r, lowerAt(r)]], 0);
  // Cream spandrels between floors + narrower top-row cheeks + sloped upper gable.
  rect(putty, l, r, 4.22, 4.92, 0);
  rect(putty, l, r, 7.62, 9.28, 0);
  rect(putty, l, lTop, 9.28, 11.12, 0);
  rect(putty, rTop, r, 9.28, 11.12, 0);
  shape(putty, [[l, 11.12], [r, 11.12], [r, lowerAt(r)], [l, lowerAt(l)]], 0);
  // Projecting pale horizontal slab bands framing each floor on the left wing.
  for (const [y0, y1, proj] of [[4.22, 4.52, 0.36], [8.05, 8.36, 0.38], [11.85, 12.16, 0.38]]) {
    rect(pale, 0, uLeft, y0, y1, proj, 0);
  }
  // Ground-floor recessed glass pane grid behind two slender pale columns (3 bays).
  const colDepth = -0.95;
  pocket(block, edge, l, r, 0, 4.22, colDepth, 0xd8d0be, creamShade, creamShade);
  rect(libGlass, l, r, 0, 4.22, colDepth + 0.03);
  rect(pale, l, r, 0, 0.20, colDepth + 0.09, colDepth + 0.03);
  rect(libGlassSky, l, r, 3.16, 4.18, colDepth + 0.05);
  for (const y of [1.18, 2.18, 3.18, 4.14]) {
    rect(white, l, r, y - 0.04, y + 0.04, colDepth + 0.11, colDepth + 0.05);
  }
  const cols = 9;
  for (let k = 0; k <= cols; k++) {
    const x = l + span * k / cols;
    rect(white, x - 0.038, x + 0.038, 0.20, 4.18, colDepth + 0.12, colDepth + 0.05);
  }
  const colCenters = [1, 2].map(k => l + span * k / 3);
  for (const cx of colCenters) {
    rect(pale, cx - 0.19, cx + 0.19, -0.85, 4.22, 0.14, -0.28);
    rect(white, cx - 0.23, cx + 0.23, -0.02, 0.18, 0.18, -0.32);
    rect(white, cx - 0.23, cx + 0.23, 4.10, 4.22, 0.18, -0.32);
  }
  // Floor 2 (2nd storey): 3 separate rectangular gridded glazed bays with pale white fine horizontal slats.
  const pier2 = 0.19;
  for (const cx of colCenters) rect(putty, cx - pier2, cx + pier2, 4.92, 7.62, 0);
  const f2Edges = [l, ...colCenters.flatMap(cx => [cx - pier2, cx + pier2]), r];
  for (let i = 0; i < 3; i++) {
    const bl = f2Edges[2 * i], br = f2Edges[2 * i + 1];
    const leftShaded = i < 2;
    slattedGlazedBay(block, edge, bl, br, 4.92, 7.62, {
      depth: -0.58,
      slatFront: -0.08,
      slatBack: -0.24,
      slatColor: leftShaded ? slatTop : slatWhite,
      shaded: leftShaded,
      panesX: 3,
      transoms: [0.34, 0.67],
      pitch: 0.155,
      slatH: 0.042,
      soffitColor: leftShaded ? creamDeepShade : creamShade,
      jambColor: creamShade,
    });
  }
  // Floor 3 (top row): smaller height (1.84 m), narrower inset span, and deeper recess.
  const pier3 = 0.22;
  for (const cx of colCenters) rect(putty, cx - pier3, cx + pier3, 9.28, 11.12, 0);
  const f3Edges = [lTop, ...colCenters.flatMap(cx => [cx - pier3, cx + pier3]), rTop];
  for (let i = 0; i < 3; i++) {
    const bl = f3Edges[2 * i], br = f3Edges[2 * i + 1];
    slattedGlazedBay(block, edge, bl, br, 9.28, 11.12, {
      depth: -0.96,
      slatFront: -0.34,
      slatBack: -0.48,
      slatColor: slatTop,
      shaded: true,
      panesX: 3,
      transoms: [0.50],
      pitch: 0.155,
      slatH: 0.040,
      soffitColor: creamDeepShade,
      jambColor: creamDeepShade,
    });
  }
  // Concrete apron along the front-left slatted wing stopping clear of foreground walkway sm-394-0.
  concreteApronStrip(block, a, b, ground, -0.25, uLeft, 0, 1.15, true, true, false);

  // --- Entrance bay (x = uLeft..uRight = 9.20..19.60 m) & right corner pier (19.60..w) ---
  // Solid cream right corner pier keeping exact surveyed vertex ring[3] at x = w, d = 0.
  shape(putty, [[uRight, 0], [w, 0], [w, upperAt(w)], [uRight, upperAt(uRight)]], 0);
  // Solid cream upper wall behind/above the entrance and green blade (zero fake windows),
  // stepping cleanly at roof split x = splitU.
  shape(putty, [[uLeft, 4.22], [splitU, 4.22], [splitU, lowerAt(splitU)], [uLeft, lowerAt(uLeft)]], 0);
  shape(putty, [[splitU, 4.22], [uRight, 4.22], [uRight, upperAt(uRight)], [splitU, upperAt(splitU)]], 0);
  rect(pale, uRight, w, 4.22, 4.52, 0.34, 0);
  rect(pale, uLeft, w, 8.05, 8.36, 0.34, 0);
  rect(pale, uLeft, w, 11.85, 12.16, 0.34, 0);

  // Recessed watertight entrance vestibule housing the real double entry doors (no fake windows).
  pocket(block, edge, uLeft, uRight, 0, 4.22, vestibuleBack, 0xdbcdb5, marqueeSoffit, creamShade);
  rect(creamDeepShade, uLeft, uRight, 0, 4.22, vestibuleBack);

  const entryR = ptAt(uRight);
  const entryL = ptAt(uLeft);
  const entryFront = elevation(block, entryR, entryL, floor);
  const wE = entryFront.width;
  libraryEntry(frontage(block, entryR, entryL, floor, 11, doorRecess));
  // Green panel on the lower right of the entrance, clear of the door leaves.
  entryFront.rect(bladeBody, wE - 2.62, wE - 0.36, 0.28, 2.6, doorRecess + 0.12, doorRecess - 0.1);

  // Ground-fitted broad entrance stairs descending cleanly toward foreground walkway sm-394-0/sm-403-0.
  const stair = libraryStairMetrics(ground);
  const outVec = new THREE.Vector2(LIBRARY_PLAN.out[0], LIBRARY_PLAN.out[1]);
  const outerRight = entryR.clone().addScaledVector(outVec, stair.outerV);
  const outerLeft = entryL.clone().addScaledVector(outVec, stair.outerV);
  let stA = outerRight, stB = outerLeft;
  for (let i = 1; i <= stair.steps; i++) {
    const c = outerRight.clone().addScaledVector(outVec, -i * stair.run);
    const d = outerLeft.clone().addScaledVector(outVec, -i * stair.run);
    const y = floor - stair.rise * (1 - i / stair.steps);
    band(block, stA, stB, () => i === 1 ? bottom : y - stair.riser, () => y, stone);
    band(block, c, stA, () => bottom, () => y, stone);
    band(block, stB, d, () => bottom, () => y, stone);
    slab(block, [c, stA, stB, d], () => y, 0xeadfc9);
    stA = c;
    stB = d;
  }
  band(block, entryR, stA, () => bottom, () => floor, stone);
  band(block, stB, entryL, () => bottom, () => floor, stone);
  slab(block, [entryR, stA, stB, entryL], () => floor, 0xdbcdb5);

  // Projecting thin flat white marquee (y = 4.22..4.44) shading stairs & splayed piers.
  const soffit = 4.22, top = 4.44;
  const marquee = [
    entryR,
    entryR.clone().addScaledVector(outVec, marqueeProjection),
    entryL.clone().addScaledVector(outVec, marqueeProjection),
    entryL,
  ];
  slab(block, marquee, () => floor + soffit, marqueeSoffit, true);
  slab(block, marquee, () => floor + top, marqueeTop);
  for (let i = 1; i < marquee.length; i++) {
    const ptA = marquee[i - 1], ptB = marquee[i];
    band(block, ptA, ptB, () => floor + soffit, () => floor + soffit + 0.03, marqueeReveal);
    band(block, ptA, ptB, () => floor + soffit + 0.03, () => floor + top, marqueeEdge);
  }

  // Two symmetric pairs of splayed cream piers supporting the flat white marquee.
  for (const [xBase, xTop] of [
    [0.38, 1.06],
    [2.12, 2.80],
    [wE - 2.54, wE - 3.22],
    [wE - 0.80, wE - 1.48],
  ]) {
    entryFront.shape(
      cream,
      [[xBase, -stair.rise - 0.15], [xBase + 0.42, -stair.rise - 0.15], [xTop + 0.42, soffit], [xTop, soffit]],
      1.40,
      0.92,
    );
  }

  // Signature narrower green ribbed projecting blade (y = 4.25..10.50) with round dark blue medallion.
  libraryBlade(block, entryFront, 4.25, 10.50, -0.15, bladeFront);

  // Ground-fitted flanking palms and shrubs on the SE lawn beyond the foreground walkway.
  const [rx, rz] = LIBRARY_PLAN.right;
  const [ox, oz] = LIBRARY_PLAN.out;
  const [cx, cz] = LIBRARY_PLAN.entry.center;
  const gardenKit = modelKit(block, (x, y, z) => {
    const X = cx + rx * x + ox * (z + 4.8);
    const Z = cz + rz * x + oz * (z + 4.8);
    return [X, ground(X, Z) - 0.04 + y, Z];
  });
  libraryGarden(gardenKit, LIBRARY_PLAN.entry.width);
}

// Right front wing (edge 1, ring[1] -> ring[2], stepped back behind edge 3): 3 floors,
// 4 grouped short window sets per floor inset in cream walls with white mullions,
// projecting pale slab bands, and concrete apron before grass.
function libraryRightWall(block, a, b, floor, upper, ground) {
  const edge = elevation(block, a, b, floor);
  const { width: w, rect, shape } = edge;
  const topAt = x => upper(b.clone().lerp(a, x / w)) - floor;
  const count = 4, pad = 0.95, gap = 0.82;
  const bw = (w - 2 * pad - (count - 1) * gap) / count;
  const floors = [[1.45, 3.15], [5.45, 7.05], [9.30, 10.85]];
  // Full-height solid cream end & intermediate piers keeping exact surveyed vertices at d = 0.
  const piers = [[0, pad]];
  for (let k = 1; k < count; k++) {
    const pl = pad + k * bw + (k - 1) * gap;
    piers.push([pl, pl + gap]);
  }
  piers.push([w - pad, w]);
  for (const [pl, pr] of piers) {
    shape(putty, [[pl, 0], [pr, 0], [pr, topAt(pr)], [pl, topAt(pl)]], 0);
  }
  // Solid cream spandrels & sloped top gable around the 4 columns of short inset window sets.
  for (let bIdx = 0; bIdx < count; bIdx++) {
    const l = pad + bIdx * (bw + gap), r = l + bw;
    rect(putty, l, r, 0, floors[0][0], 0);
    rect(putty, l, r, floors[0][1], floors[1][0], 0);
    rect(putty, l, r, floors[1][1], floors[2][0], 0);
    shape(putty, [[l, floors[2][1]], [r, floors[2][1]], [r, topAt(r)], [l, topAt(l)]], 0);
    for (const [low, high] of floors) {
      insetWindowSet(block, edge, l, r, low, high);
      rect(white, l - 0.12, r + 0.12, high + 0.07, high + 0.19, 0.42, 0);
    }
  }
  // Projecting pale horizontal slab bands framing the 3 floors.
  for (const [y0, y1] of [[4.22, 4.52], [8.05, 8.36], [11.85, 12.16]]) {
    rect(pale, 0, w, y0, y1, 0.34, 0);
  }
  // Concrete apron along the stepped-back right wing before the lawn pocket.
  concreteApronStrip(block, a, b, ground, 0, w + 0.25, 0, 2.85, true, false, true);
}

function libraryWall(edge, i) {
  const { width: w, rect } = edge;
  if (i === LIBRARY_STEP_EDGE) {
    // Visible SE step-back return (edge 2) linking edge 3 to edge 1 with matching 3-floor trim.
    for (const [y0, y1] of [[4.22, 4.50], [8.05, 8.34], [11.85, 12.10]]) {
      rect(pale, 0, w, y0, y1, 0.28, 0);
    }
    for (const [low, high] of [[1.45, 3.15], [5.45, 7.05], [9.30, 10.85]]) {
      crossBarBank(edge, 1.55, w - 1.55, low, high);
    }
  } else if (i === 10) {
    // Recessed rear step-back: 3 aligned floors staying clear of the eave.
    for (const [y0, y1] of [[4.22, 4.50], [8.05, 8.34], [11.85, 12.10]]) {
      rect(pale, 0, w, y0, y1, 0.28, 0);
    }
    for (const [low, high] of [[1.45, 3.15], [5.45, 7.05], [9.30, 10.85]]) {
      crossBarBank(edge, 0.72, w - 0.72, low, high);
    }
  } else {
    // Side, rear, and infilled western bay walls (edges 0, 4, 5, 6, 7, 8, 9, 11):
    // aligned 3-floor cream elevations with pale slab bands and white-mullioned windows.
    for (const [y0, y1] of [[4.22, 4.50], [8.05, 8.34]]) {
      rect(pale, 0, w, y0, y1, 0.24, 0);
    }
    const bays = Math.max(1, Math.round(w / 5.5));
    const groundLow = i === 0 || i === 11 ? 1.55 : 1.45;
    for (let j = 0; j < bays; j++) {
      const l = j * w / bays + 0.85, r = (j + 1) * w / bays - 0.85;
      if (r - l < 1.2) continue;
      crossBarBank(edge, l, r, groundLow, 3.15);
      crossBarBank(edge, l, r, 5.45, 7.05);
      if (w > 4.5) crossBarBank(edge, l, r, 9.30, 10.85);
    }
  }
}

// Narrower green ribbed projecting entrance blade (y = 4.25..10.50) with round dark blue
// medallion and subtle gold-green inner detail, centered above recessed double doors.
function libraryBlade(block, front, y0, y1, backD, frontD = -0.24) {
  const { width: w, rect, shape } = front;
  const cx = w / 2, halfW = LIBRARY_PLAN.entry.bladeHalfWidth, l = cx - halfW, r = cx + halfW;
  // Narrower projecting green blade anchored into the main cream wall from y = 4.25 to y = 10.50.
  rect(bladeBody, l, r, y0, y1, frontD, backD);
  // Subtle dark perimeter reveal and crisp thin white coping cap.
  rect(bladeFrame, l - 0.05, l + 0.05, y0, y1, frontD + 0.035, frontD - 0.04);
  rect(bladeFrame, r - 0.05, r + 0.05, y0, y1, frontD + 0.035, frontD - 0.04);
  rect(bladeFrame, l - 0.05, r + 0.05, y0, y0 + 0.08, frontD + 0.035, frontD - 0.04);
  rect(white, l - 0.07, r + 0.07, y1, y1 + 0.10, frontD + 0.07, backD);
  // Crisp vertical green ribs across the front face above the marquee.
  const ribs = 17;
  for (let i = 0; i < ribs; i++) {
    const x = l + 0.14 + (r - l - 0.28) * i / (ribs - 1);
    rect(i % 2 ? bladeRibA : bladeRibB, x - 0.038, x + 0.038, y0 + 0.08, y1 - 0.03, frontD + 0.085, frontD);
  }
  // Vertical green ribs along both projecting side cheeks of the blade.
  const sideRibs = 5;
  const sideSpan = Math.max(0.2, frontD - Math.max(0, backD) - 0.30);
  const sideStart = Math.max(0, backD) + 0.15;
  for (let i = 0; i < sideRibs; i++) {
    const d0 = sideStart + sideSpan * i / (sideRibs - 1);
    rect(i % 2 ? bladeRibA : bladeRibB, l - 0.05, l, y0 + 0.12, y1 - 0.05, d0 + 0.045, d0 - 0.045);
    rect(i % 2 ? bladeRibA : bladeRibB, r, r + 0.05, y0 + 0.12, y1 - 0.05, d0 + 0.045, d0 - 0.045);
  }
  // Round dark blue medallion centered at y = 7.45 with subtle gold-green inner detail.
  const cy = 7.45, N = 36;
  const ringPts = rad => Array.from({ length: N }, (_, i) => {
    const a = 2 * Math.PI * i / N;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  });
  const outer = ringPts(0.98), rim = ringPts(0.89), trim = ringPts(0.85), inner = ringPts(0.82);
  shape(medallionGold, outer, frontD + 0.145, frontD + 0.08);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    shape(medallionGold, [rim[i], outer[i], outer[j], rim[j]], frontD + 0.149);
    shape(medallionGold, [trim[i], rim[i], rim[j], trim[j]], frontD + 0.153);
    shape(medallionBezel, [inner[i], trim[i], trim[j], inner[j]], frontD + 0.155);
  }
  shape(medallionBlue, inner, frontD + 0.159);
  // Subtle gold-green inner institutional detail preserving dark blue circular readability.
  for (const s of [-1, 1]) {
    const book = [[cx + s * 0.025, cy - 0.24], [cx + s * 0.28, cy - 0.16], [cx + s * 0.28, cy - 0.07], [cx + s * 0.025, cy - 0.15]];
    const wing = [[cx + s * 0.035, cy + 0.02], [cx + s * 0.17, cy + 0.10], [cx + s * 0.19, cy + 0.20], [cx + s * 0.08, cy + 0.15]];
    const leafLow = [[cx + s * 0.24, cy - 0.30], [cx + s * 0.42, cy - 0.19], [cx + s * 0.45, cy - 0.05], [cx + s * 0.33, cy - 0.14]];
    const leafMid = [[cx + s * 0.32, cy - 0.04], [cx + s * 0.45, cy + 0.08], [cx + s * 0.42, cy + 0.21], [cx + s * 0.30, cy + 0.08]];
    if (s < 0) { book.reverse(); wing.reverse(); leafLow.reverse(); leafMid.reverse(); }
    shape(medallionGold, book, frontD + 0.165);
    shape(medallionGold, wing, frontD + 0.165);
    shape(medallionGreen, leafLow, frontD + 0.165);
    shape(medallionGreen, leafMid, frontD + 0.165);
  }
  rect(medallionGold, cx - 0.02, cx + 0.02, cy - 0.10, cy + 0.25, frontD + 0.167);
  shape(medallionGold, [[cx, cy + 0.36], [cx + 0.055, cy + 0.30], [cx, cy + 0.24], [cx - 0.055, cy + 0.30]], frontD + 0.167);
}

function aricWall({ width: w, windows, rect }, i, h) {
  // The long, street-facing window ribbons span the whole building.
  if(i===2||i===6)return;
  if(i===0){
    for(const y of [1,4.12,7.45])windows(1,w-1,y,y+1.82,steel,.12,1.62,true);
    rect(gold,0,w,h-1.2,h,.18,0);
    return;
  }
  const x=i===1?w-2.7:2.7;
  for(const y of [1.1,4.58,7.78]){
    windows(x-1.25,x+1.25,y,y+1.45,steel);
    rect(steel,x-1.5,x+1.5,y+1.52,y+1.68,.86,0);
  }
}

function porch(block, ring, entry, floor, bottom, ground) {
  const corners = ring.slice(entry - 1, entry + 3);
  const front = elevation(block, corners[1], corners[2], floor);
  const w = front.width;
  const axis=corners[1].clone().sub(corners[2]).normalize();
  const p=(x,z,lift)=>{
    const X=corners[2].x+axis.x*x-axis.y*z,Z=corners[2].y+axis.y*x+axis.x*z;
    return [X,ground(X,Z)+lift,Z];
  };
  for(let i=-6;i<10;i++)for(let j=0;j<2;j++){
    const x=i*2.8,z=j*2.7;
    block.face([0xbeb3a2,0xbab1a0,0xc3b9a9][(i+j+6)%3],
      p(x,z,.061),p(x,z+2.7,.061),p(x+2.8,z+2.7,.061),p(x+2.8,z,.061));
  }
  const soffit = 3.36;
  const top = soffit + .72;
  // Interpolate both surveyed returns so the stairs stay inside the plot.
  const [right, outerRight, outerLeft, left] = corners;
  const rise = floor - Math.min(ground(outerLeft.x, outerLeft.y), ground(outerRight.x, outerRight.y));
  const steps = Math.max(1, Math.ceil(rise / 0.17));
  const run = Math.min(0.32, (right.distanceTo(outerRight) - 1.6) / steps);
  let a = outerRight, b = outerLeft;
  for (let i = 1; i <= steps; i++) {
    const c = outerRight.clone().lerp(right, i * run / outerRight.distanceTo(right));
    const d = outerLeft.clone().lerp(left, i * run / outerLeft.distanceTo(left));
    const y = floor - rise * (1 - i / steps);
    band(block, a, b, () => i === 1 ? bottom : y - rise / steps, () => y, stone);
    band(block, c, a, () => bottom, () => y, stone);
    band(block, b, d, () => bottom, () => y, stone);
    slab(block, [c, a, b, d], () => y, 0xeadfc9);
    a = c;
    b = d;
  }
  band(block, right, a, () => bottom, () => floor, stone);
  band(block, b, left, () => bottom, () => floor, stone);
  slab(block, [right, a, b, left], () => floor, 0xdbcdb5);
  slab(block, corners, () => floor + soffit, ivory, true);
  slab(block, corners, () => floor + top, silver);
  for (const [i, b] of corners.entries()) {
    if (!i) continue;
    const a = corners[i - 1];
    band(block, a, b, () => floor + soffit, () => floor + top, 0xf3eee7);
  }
  front.rect(ivory, 0, w, top - 0.13, top, 0.08, 0);
  front.rect(0x2a3135, w / 2 - 2.7, w / 2 + 2.7, soffit + 0.13, top - 0.17, 0.06, 0);
  for (const x of [0.18, w - 1.04]) {
    front.rect(ivory, x, x + 0.86, -rise, soffit, -0.12, -0.98);
    front.rect(taupe, x, x + 0.86, 0, soffit, -6.3, -7.12);
  }
}

export function learning({ block, building, ring, axis, floor, bottom, ground }) {
  const library = building.id === LIBRARY_ID;
  if (!library && building.id !== 'b-1058619381') return false;
  const h = building.height;

  if (library) {
    // VSU New Library faces SE (edges 3 and 1, outward +X,+Z toward foreground path and lawn).
    // Keep all 12 surveyed corners intact; infill the SW western bay (edges 5, 6, 7) to full height.
    const { floor: libFloor } = libraryStairMetrics(ground);
    const libRoof = libraryRoofMetrics(libFloor, h);
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      if (i === LIBRARY_FRONT_EDGE) {
        libraryFrontWall(block, a, b, libFloor, bottom, libRoof, ground);
      } else if (i === LIBRARY_RIGHT_WING_EDGE) {
        band(block, a, b, () => bottom, () => libFloor, stone);
        libraryRightWall(block, a, b, libFloor, libRoof.upper, ground);
      } else {
        band(block, a, b, () => bottom, () => libFloor, stone);
        libraryWall(elevation(block, a, b, libFloor), i);
      }
    }
    libraryRoof(
      block,
      ring,
      libFloor,
      h,
      ring[LIBRARY_FRONT_EDGE],
      ring[(LIBRARY_FRONT_EDGE + 1) % ring.length],
      ring[LIBRARY_RIGHT_WING_EDGE],
      ring[(LIBRARY_RIGHT_WING_EDGE + 1) % ring.length],
    );
    return true;
  }

  const entry = 4;
  const walls = ring.filter((_, i) => i !== entry && i !== entry + 1);
  porch(block, ring, entry, floor, bottom, ground);
  for (const [i, a] of ring.entries()) {
    if (i >= entry - 1 && i <= entry + 1) continue;
    const b = ring[(i + 1) % ring.length];
    band(block, a, b, () => bottom, () => floor, stone);
    const edge = elevation(block, a, b, floor);
    aricWall(edge, i, h);
  }
  aricFront(frontage(block,ring[2],ring[7],floor,62,.18));
  aricStreetFace({ block, ...elevation(block, ring[2], ring[7], floor) }, ground);
  slab(block, walls, () => floor + h, 0xd2d4c8);
  for (const [i, b] of walls.entries()) {
    const a = walls.at(i - 1);
    band(block, a, b, () => floor, () => floor + h, ivory);
    const edge = elevation(block, a, b, floor);
    if(i!==2)edge.rect(ivory, 0, edge.width, h, h + 0.2, 0, -0.28);
  }
  const rear = elevation(block, ring[0], ring[1], floor);
  const x = rear.width / 2 - 9.5;
  rear.rect(ivory, x - 3.4, x + 3.4, h, h + 2.35, -3.8, -9.2);
  rear.rect(silver, x - 3.8, x + 3.8, h + 2.35, h + 2.62, -3.4, -9.6);
  rear.rect(steel, x - 1.55, x + 1.55, h + 0.94, h + 1.85, -3.77);
  return true;
}
