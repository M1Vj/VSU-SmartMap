// Dedicated street-facing model for the discrete open carport ("Parking",
// OSM way b-1059336711, ~6.72 m x 4.00 m) immediately left (ENE) of ISRDS
// (b-191787000) in the published SmartMap ISRDS photograph.
//
// Reference (Published SmartMap ISRDS photo):
// - Fully open little carport standing on concrete beneath a silver metal
//   pitched roof, with a wide white gable fascia, horizontal white beam, and
//   square supports painted cream with irregular pale green, teal and ochre
//   botanical patterns on their lower 2/3.
//
// Design & site constraints:
// - Pure ES module with ZERO Three.js imports so sites.js / walk-sites.js /
//   motion.js can import exact square-post collider data directly without
//   pulling rendering code into physics.
// - Preserves natural terrain grade (concrete floor hugs ground(x, z) + 0.045
//   with ground-hugging perimeter curbs), all 4 surveyed footprint corners
//   verbatim, and the open ISRDS entrance/forecourt & adjacent paths.
// - Fully open on all four sides (no closed walls, open pitched truss above
//   the horizontal white beam, clear headroom >= 2.35 m even at highest grade).
// - Estimated details (not established by OSM survey alone): beam soffit height
//   (+2.40 m above highest surveyed corner), roof pitch (~25.6 deg, ridge ~4.0 m
//   above center grade), 4 square 0.32 m corner supports inset cleanly under the
//   eaves, standing-seam silver sheet rib pitch, open steel/white king-post
//   trusses & purlins, and procedural irregular botanical leaf/stem motifs.

export const PARKING_ID = 'b-1059336711';

// Exact OSM/VSU_BUILDINGS CCW corners for b-1059336711 ("Parking").
export const PARKING_SURVEY_PTS = Object.freeze([
  Object.freeze([230.9, -62.1]), // 0: WSW-NNW (road / ISRDS-lobby side)
  Object.freeze([236.7, -65.5]), // 1: ENE-NNW (road / outer-left side)
  Object.freeze([238.8, -62.1]), // 2: ENE-SSE (ISRDS-wing / outer-left side)
  Object.freeze([233.0, -58.7]), // 3: WSW-SSE (ISRDS-wing / entry side)
]);

// Square support shaft half-width (0.32 m x 0.32 m columns) and local (u, v)
// centers in the orthonormal carport frame (u along 6.72 m WSW->ENE ridge,
// v along 4.00 m NNW->SSE span). All 4 columns sit strictly inside the survey
// polygon with >= 0.21 m margin to every surveyed roof drip edge.
export const PARKING_POST_HALF = 0.16;
export const PARKING_POST_LOCAL = Object.freeze([
  Object.freeze({ label: 'wsw-nnw', u: -2.94, v: -1.62 }),
  Object.freeze({ label: 'ene-nnw', u:  2.94, v: -1.62 }),
  Object.freeze({ label: 'ene-sse', u:  2.94, v:  1.62 }),
  Object.freeze({ label: 'wsw-sse', u: -2.94, v:  1.62 }),
]);

// Recommended 3/4 street sightline [x, z, tx, tz] framing the open WSW gable
// end, wide white gable fascia, horizontal white beam, silver pitched slope,
// and painted botanical square supports with ISRDS behind.
export const PARKING_SIGHTLINE = Object.freeze([229.0, -68.2, 234.85, -62.1]);

// Palette harmonized with isrds.js & Block.face (buildings.js).
// Note: Block.face applies glass sky-gradient ONLY when b > 1.4*r && g > 1.25*r
// AND vertical polygon height > 0.35 m. All botanical polygons stay <= 0.24 m
// tall so vibrant teal leaves render with exact vertex color (no glass sheen).
const CONCRETE_A = 0xc3beb2;
const CONCRETE_B = 0xbab5a8;
const CONCRETE_CURB = 0xa6a194;
const JOINT = 0x8e8a80;

const CREAM = 0xf2ead6;
const CREAM_SHADE = 0xe5ddc9;
const POST_SHOE = 0xd9d2c0;
const POST_CAP = 0xebe7db;

const WHITE_BEAM = 0xf7f5ee;
const WHITE_FASCIA = 0xf8f6ef;
const WHITE_SHADE = 0xe4e1d6;
const WHITE_SOFFIT = 0xdad7cc;
const TRUSS_WHITE = 0xe7e5dc;
const TRUSS_SHADE = 0xcfd1d2;

const ROOF_A = 0xcbd4d7;
const ROOF_B = 0xbdc7cb;
const ROOF_RIB_TOP = 0xd8dfe2;
const ROOF_RIB_SIDE = 0x8c989e;
const ROOF_UNDER_A = 0x9ca6ab;
const ROOF_UNDER_B = 0x929ca1;
const RIDGE_CAP = 0xdde4e7;
const GUTTER = 0x9aa4a9;
const GUTTER_TOP = 0xb5bfc4;

const BOT_PALE_GREEN = [0xa4c59e, 0xb8d4ac, 0x89af86];
const BOT_TEAL = [0x538f8b, 0x73aba5, 0x417a78];
const BOT_OCHRE = [0xd09c4b, 0xe0b96e, 0xb48039];
const BOT_STEM = [0x7da27a, 0x628e88, 0xa88a4a];

// Normalize either [[x, z], ...] or [{ x, y }, ...] into plain [[x, z], ...]
// wound CCW in XZ (matching THREE.ShapeUtils.isClockWise === false).
function normalizeRing(raw) {
  const pts = raw.map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y]));
  let twiceArea = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    twiceArea += a[0] * b[1] - b[0] * a[1];
  }
  // In Three.js ShapeUtils.isClockWise (XY plane where y=z), area < 0 is CW.
  // Wait: ShapeUtils.area = 0.5 * sum(p[p].x*p[q].y - p[q].x*p[p].y) for p=n-1,q=0..
  // which has the same sign as sum(a[0]*b[1] - b[0]*a[1]): positive => CCW!
  if (twiceArea < 0) pts.reverse();
  return pts;
}

// Compute the canonical orthonormal carport frame and exact world-space post
// collider footprints from the 4 surveyed corners. Zero Three.js dependencies.
export function parkingLayout(pts = PARKING_SURVEY_PTS) {
  const ring = normalizeRing(pts);
  // Find the longest edge (the ~6.72 m NNW or SSE eave). Prefer the edge whose
  // direction points roughly ENE (+x) so u runs WSW -> ENE consistently.
  let bestIdx = 0;
  let bestLen = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen + 1e-3 || (Math.abs(len - bestLen) <= 1e-3 && b[0] > a[0])) {
      bestLen = len;
      bestIdx = i;
    }
  }
  // Rotate ring copy so index 0->1 is the ENE-running NNW edge (0->1->2->3 CCW).
  const ordered = Array.from({ length: ring.length }, (_, k) => ring[(bestIdx + k) % ring.length]);
  const [p0, p1, p2, p3] = ordered;

  const cx = (p0[0] + p1[0] + p2[0] + p3[0]) / 4;
  const cz = (p0[1] + p1[1] + p2[1] + p3[1]) / 4;
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  // Right-handed in XZ with Y up: U x Y = (-uz, 0, ux) = +V (points SSE).
  const vx = -uz;
  const vz = ux;

  const toUV = (x, z) => [(x - cx) * ux + (z - cz) * uz, (x - cx) * vx + (z - cz) * vz];
  const fromUV = (u, v) => [cx + u * ux + v * vx, cz + u * uz + v * vz];

  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, z] of ordered) {
    const [, v] = toUV(x, z);
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const depth = maxV - minV;

  const round6 = (n) => Math.round(n * 1e6) / 1e6;
  const posts = PARKING_POST_LOCAL.map(({ label, u, v }, idx) => {
    const [x, z] = fromUV(u, v);
    const h = PARKING_POST_HALF;
    // CCW square collider polygon in world XZ matching exact column shaft faces.
    const corners = [
      fromUV(u - h, v - h),
      fromUV(u + h, v - h),
      fromUV(u + h, v + h),
      fromUV(u - h, v + h),
    ].map(([px, pz]) => Object.freeze([round6(px), round6(pz)]));
    return Object.freeze({
      id: `${PARKING_ID}-post-${idx}`,
      label,
      u,
      v,
      x: round6(x),
      z: round6(z),
      half: h,
      pts: Object.freeze(corners),
    });
  });

  return {
    cx,
    cz,
    ux,
    uz,
    vx,
    vz,
    length,
    depth,
    ring: ordered,
    toUV,
    fromUV,
    posts: Object.freeze(posts),
  };
}

// Pure precomputed post positions & square collider polygons for b-1059336711.
export const PARKING_POSTS = parkingLayout(PARKING_SURVEY_PTS).posts;

// Ready-to-use collider rings [{ id, pts }, ...] matching sites.js / motion.js.
export function parkingPostColliders(pts = PARKING_SURVEY_PTS) {
  return parkingLayout(pts).posts.map(({ id, pts: boxPts }) => ({ id, pts: boxPts }));
}

// --- Pure-JS 3D geometry helpers (zero Three.js imports) ---

function safeFace(block, color, ...pts) {
  const distinct = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5;
  });
  if (distinct.length >= 3) block.face(color, ...distinct);
}

// Emit an axis-aligned solid box in the right-handed (u, y, v) carport frame
// where U x Y = +V, V x U = +Y, Y x V = +U. Every face winds CCW outward.
function uvBox(block, P, u0, u1, y0, y1, v0, v1, colors) {
  const cTop = typeof colors === 'number' ? colors : (colors.top ?? colors.all);
  const cBot = typeof colors === 'number' ? colors : (colors.bot ?? colors.all);
  const cSideU = typeof colors === 'number' ? colors : (colors.u ?? colors.side ?? colors.all);
  const cSideV = typeof colors === 'number' ? colors : (colors.v ?? colors.side ?? colors.all);

  // +v (SSE) normal = (+u) x (+y)
  block.face(cSideV, P(u0, y0, v1), P(u1, y0, v1), P(u1, y1, v1), P(u0, y1, v1));
  // -v (NNW) normal = (-u) x (+y)
  block.face(cSideV, P(u1, y0, v0), P(u0, y0, v0), P(u0, y1, v0), P(u1, y1, v0));
  // +u (ENE) normal = (-v) x (+y)
  block.face(cSideU, P(u1, y0, v1), P(u1, y0, v0), P(u1, y1, v0), P(u1, y1, v1));
  // -u (WSW) normal = (+v) x (+y)
  block.face(cSideU, P(u0, y0, v0), P(u0, y0, v1), P(u0, y1, v1), P(u0, y1, v0));
  // +y (up) normal = (+v) x (+u)
  block.face(cTop, P(u0, y1, v0), P(u0, y1, v1), P(u1, y1, v1), P(u1, y1, v0));
  // -y (down) normal = (+u) x (+v)
  block.face(cBot, P(u0, y0, v0), P(u1, y0, v0), P(u1, y0, v1), P(u0, y0, v1));
}

// Emit an arbitrary solid square-section beam between 3D world endpoints a -> b.
// Guaranteed strictly outward-wound closed prism with zero Three.js dependency.
function worldBeam(block, color, a, b, w, h = w) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;

  // Choose stable reference vector non-collinear with tangent t.
  const rx = Math.abs(ty) > 0.94 ? 1 : 0;
  const ry = Math.abs(ty) > 0.94 ? 0 : 1;
  const rz = 0;

  // side1 = normalize(ref x t)
  let s1x = ry * tz - rz * ty;
  let s1y = rz * tx - rx * tz;
  let s1z = rx * ty - ry * tx;
  const s1l = Math.hypot(s1x, s1y, s1z) || 1;
  s1x /= s1l; s1y /= s1l; s1z /= s1l;

  // side2 = t x side1  => (side1 x side2) = +t (right-handed!)
  const s2x = ty * s1z - tz * s1y;
  const s2y = tz * s1x - tx * s1z;
  const s2z = tx * s1y - ty * s1x;

  const hw = w / 2;
  const hh = h / 2;
  const ringAt = (p) => [
    [p[0] - s1x * hw - s2x * hh, p[1] - s1y * hw - s2y * hh, p[2] - s1z * hw - s2z * hh],
    [p[0] + s1x * hw - s2x * hh, p[1] + s1y * hw - s2y * hh, p[2] + s1z * hw - s2z * hh],
    [p[0] + s1x * hw + s2x * hh, p[1] + s1y * hw + s2y * hh, p[2] + s1z * hw + s2z * hh],
    [p[0] - s1x * hw + s2x * hh, p[1] - s1y * hw + s2y * hh, p[2] - s1z * hw + s2z * hh],
  ];
  const A = ringAt(a);
  const B = ringAt(b);

  // Start cap (-t): A[0], A[3], A[2], A[1] => (-s2) x (+s1) = -t? Check:
  // (A[3]-A[0]) = +s2, (A[1]-A[0]) = +s1 => (+s2) x (+s1) = -t!
  block.face(color, A[0], A[3], A[2], A[1]);
  // End cap (+t): B[0], B[1], B[2], B[3] => (+s1) x (+s2) = +t!
  block.face(color, B[0], B[1], B[2], B[3]);
  // Side quads: along edge A[i]->A[j] = +edge, A[i]->B[i] = +t.
  // For i=0 (A0->A1 = +s1), outward normal is -s2 = (+s1) x (+t)!
  // So quad (A[i], A[j], B[j], B[i]) has (A[j]-A[i]) x (B[i]-A[i]) = edge x (+t) = outward!
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    block.face(color, A[i], A[j], B[j], B[i]);
  }
}

// Emit a solid extruded slab in u from u0 to u1 whose (v, y) profile is the
// 4-point quad [q0, q1, q2, q3] ordered CCW in the (v, y) plane as viewed from
// -u looking toward +u (so (+v) x (+y) = -u is the outer face at u0, and +u is at u1).
function extrudeVYQuad(block, P, u0, u1, quad, colors) {
  const cNegU = typeof colors === 'number' ? colors : (colors.negU ?? colors.all);
  const cPosU = typeof colors === 'number' ? colors : (colors.posU ?? colors.all);
  const cEdges = typeof colors === 'number' ? null : colors.edges;
  const cSide = typeof colors === 'number' ? colors : (colors.side ?? colors.all);

  // Ensure quad is CCW in (v, y): signed area > 0.
  let area = 0;
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % quad.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const q = area >= 0 ? quad : quad.slice().reverse();

  const A = q.map(([v, y]) => P(u0, y, v));
  const B = q.map(([v, y]) => P(u1, y, v));

  // At u0, outward is -u = (+v) x (+y), so CCW in (v, y) winds outward!
  safeFace(block, cNegU, ...A);
  // At u1, outward is +u, so reverse winds outward!
  safeFace(block, cPosU, ...B.slice().reverse());
  // Side strips: edge q[i]->q[j] lies in (v, y) CCW; outward in (v, y) is edge x (-u).
  // (B[i] - A[i]) = +u, (A[j] - A[i]) = +edge => (+u) x (+edge) = outward!
  // So quad (A[i], B[i], B[j], A[j]) winds outward!
  for (let i = 0; i < q.length; i++) {
    const j = (i + 1) % q.length;
    const col = cEdges ? (cEdges[i] ?? cSide) : cSide;
    safeFace(block, col, A[i], B[i], B[j], A[j]);
  }
}

// Deterministic hash in [0, 1) for organic, non-repeating botanical motifs.
function hash01(seed, k) {
  const x = Math.sin(seed * 127.1 + k * 311.7 + 19.31) * 43758.5453123;
  return x - Math.floor(x);
}

// Ground-hugging jointed concrete pad using the EXACT 4 surveyed corners
// verbatim, with inlaid expansion joints (zero stacked decals) and a continuous
// ground-hugging perimeter concrete curb skirt.
function buildConcretePad(block, ring, ground) {
  const [p0, p1, p2, p3] = ring;
  // Bilinear interpolation over exact surveyed quadrilateral:
  // s in [0, 1] along 0->1 (ENE), t in [0, 1] along 0->3 (SSE).
  // Exact corners: (0,0)=p0, (1,0)=p1, (1,1)=p2, (0,1)=p3.
  const xzAt = (s, t) => [
    (1 - s) * (1 - t) * p0[0] + s * (1 - t) * p1[0] + s * t * p2[0] + (1 - s) * t * p3[0],
    (1 - s) * (1 - t) * p0[1] + s * (1 - t) * p1[1] + s * t * p2[1] + (1 - s) * t * p3[1],
  ];
  const ptAt = (s, t, lift = 0.045) => {
    const [x, z] = xzAt(s, t);
    return [x, ground(x, z) + lift, z];
  };

  // Inlaid expansion joints across 4 bays along s (6.72 m) and 2 bays along t (4.00 m).
  const sCuts = [0];
  const sBays = 4;
  const sJoint = 0.0028; // ~19 mm half-width (~38 mm inlaid joint strip)
  for (let i = 1; i < sBays; i++) {
    const m = i / sBays;
    sCuts.push(m - sJoint, m + sJoint);
  }
  sCuts.push(1);

  const tCuts = [0];
  const tBays = 2;
  const tJoint = 0.0046; // ~18 mm half-width (~36 mm inlaid joint strip)
  for (let j = 1; j < tBays; j++) {
    const m = j / tBays;
    tCuts.push(m - tJoint, m + tJoint);
  }
  tCuts.push(1);

  for (let j = 0; j < tCuts.length - 1; j++) {
    const t0 = tCuts[j];
    const t1 = tCuts[j + 1];
    const isTJoint = j % 2 === 1;
    for (let i = 0; i < sCuts.length - 1; i++) {
      const s0 = sCuts[i];
      const s1 = sCuts[i + 1];
      const isSJoint = i % 2 === 1;
      const color = isSJoint || isTJoint
        ? JOINT
        : (((i >> 1) + (j >> 1)) % 2 ? CONCRETE_B : CONCRETE_A);
      // Upward (+Y) winding: (+t) x (+s) = +Y => (s0,t0) -> (s0,t1) -> (s1,t1) -> (s1,t0).
      block.face(color, ptAt(s0, t0), ptAt(s0, t1), ptAt(s1, t1), ptAt(s1, t0));
    }
  }

  // Ground-hugging perimeter curb apron down to ground - 0.14 m around all 4 edges.
  // For CCW ring edge A -> B, outward is to the right of (B - A).
  // Quad (A_top, B_top, B_bot, A_bot): (B_top - A_top) x (A_bot - A_top) = (B - A) x (-Y) = outward!
  const emitCurb = (segs, sample) => {
    for (let k = 0; k < segs.length - 1; k++) {
      const [sa, ta] = sample(segs[k]);
      const [sb, tb] = sample(segs[k + 1]);
      block.face(
        CONCRETE_CURB,
        ptAt(sa, ta, 0.045),
        ptAt(sb, tb, 0.045),
        ptAt(sb, tb, -0.14),
        ptAt(sa, ta, -0.14),
      );
    }
  };
  emitCurb(sCuts, (s) => [s, 0]);           // edge 0->1 (NNW)
  emitCurb(tCuts, (t) => [1, t]);           // edge 1->2 (ENE)
  emitCurb(sCuts.slice().reverse(), (s) => [s, 1]); // edge 2->3 (SSE)
  emitCurb(tCuts.slice().reverse(), (t) => [0, t]); // edge 3->0 (WSW)
}

// Draw irregular pale green, teal, and ochre botanical leaf/stem/petal patterns
// across the lower 2/3 of one vertical column face.
// Local face coords: s in [-halfW, +halfW] left-to-right from outside, y world
// elevation, d > 0 proud of the cream column shaft. (+s) x (+y) = +outward.
function paintBotanicalFace(block, faceAt, halfW, botY, patternTopY, seed) {
  const spanY = patternTopY - botY;
  if (spanY < 0.4) return;
  const maxS = halfW - 0.005;
  const minY = botY + 0.015;
  const maxY = patternTopY;
  const clampS = (s) => Math.max(-maxS, Math.min(maxS, s));
  const clampY = (y) => Math.max(minY, Math.min(maxY, y));

  // Sutherland-Hodgman clip of a convex 2D polygon against [min, max] bounds.
  function clipPoly2D(poly, inside, intersect) {
    if (!poly.length) return [];
    const out = [];
    let a = poly[poly.length - 1];
    let aIn = inside(a);
    for (const b of poly) {
      const bIn = inside(b);
      if (bIn) {
        if (!aIn) out.push(intersect(a, b));
        out.push(b);
      } else if (aIn) {
        out.push(intersect(a, b));
      }
      a = b;
      aIn = bIn;
    }
    return out;
  }

  // Emit a convex 2D polygon cleanly clipped to the column face rectangle,
  // strictly CCW in (s, y) so every fan triangle faces outward with area > 0.
  // Every emitted polygon stays <= 0.30 m tall (< 0.35 m Block.face glass cutoff).
  function emitMotif(color, depth, pts2d) {
    let poly = pts2d.map(([s, y]) => [s, y]);
    // Ensure input polygon is CCW before clipping.
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (Math.abs(area) < 1.5e-4) return;
    if (area < 0) poly.reverse();

    // Clip cleanly against all 4 face boundary half-planes (preserves convexity!).
    const clipX = (lim) => (a, b) => {
      const t = (lim - a[0]) / ((b[0] - a[0]) || 1e-9);
      return [lim, a[1] + t * (b[1] - a[1])];
    };
    const clipY = (lim) => (a, b) => {
      const t = (lim - a[1]) / ((b[1] - a[1]) || 1e-9);
      return [a[0] + t * (b[0] - a[0]), lim];
    };
    poly = clipPoly2D(poly, (p) => p[0] >= -maxS, clipX(-maxS));
    poly = clipPoly2D(poly, (p) => p[0] <= maxS, clipX(maxS));
    poly = clipPoly2D(poly, (p) => p[1] >= minY, clipY(minY));
    poly = clipPoly2D(poly, (p) => p[1] <= maxY, clipY(maxY));

    // Remove near-duplicate vertices created at corners.
    const clean = [];
    for (const p of poly) {
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-3) clean.push(p);
    }
    if (clean.length >= 2) {
      const first = clean[0];
      const last = clean[clean.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-3) clean.pop();
    }
    if (clean.length < 3) return;

    // Safeguard vertical span strictly < 0.30 m so Block.face never applies glass tint.
    let loY = Infinity;
    let hiY = -Infinity;
    for (const [, y] of clean) {
      if (y < loY) loY = y;
      if (y > hiY) hiY = y;
    }
    if (hiY - loY > 0.30) {
      const midY = (loY + hiY) / 2;
      const scale = 0.28 / (hiY - loY);
      for (const pt of clean) pt[1] = midY + (pt[1] - midY) * scale;
    }

    // Emit only strictly non-degenerate CCW fan triangles.
    const p0 = clean[0];
    for (let i = 2; i < clean.length; i++) {
      const p1 = clean[i - 1];
      const p2 = clean[i];
      const triArea2 = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (triArea2 > 2e-5) {
        block.face(color, faceAt(p0[0], p0[1], depth), faceAt(p1[0], p1[1], depth), faceAt(p2[0], p2[1], depth));
      }
    }
  }

  // Strictly convex asymmetric 4-point botanical lance leaf.
  function emitLeaf(color, depth, s0, y0, angle, len, width, curve) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const nx = -sa;
    const ny = ca;
    // Clamp curvature gently relative to width so the 4-gon stays strictly convex.
    const c = Math.max(-width * 0.32, Math.min(width * 0.32, curve));
    const tipS = s0 + ca * len + nx * c;
    const tipY = y0 + sa * len + ny * c;
    const midS = s0 + ca * len * 0.46 + nx * c * 0.38;
    const midY = y0 + sa * len * 0.46 + ny * c * 0.38;
    emitMotif(color, depth, [
      [s0, y0],
      [midS - nx * width * 0.48, midY - ny * width * 0.48],
      [tipS, tipY],
      [midS + nx * width * 0.54, midY + ny * width * 0.54],
    ]);
  }

  // 1) Two wandering slender botanical vines/stems rising irregularly across
  //    the lower 2/3 (depth layer 0: +0.003 m).
  for (let v = 0; v < 2; v++) {
    const kBase = v * 29;
    const stemCol = BOT_STEM[(seed + v) % BOT_STEM.length];
    let sCur = (v === 0 ? -0.055 : 0.048) + (hash01(seed, kBase) - 0.5) * 0.065;
    let yCur = botY + 0.02 + hash01(seed, kBase + 1) * 0.08;
    const segs = 5;
    const topTarget = botY + spanY * (0.76 + hash01(seed, kBase + 2) * 0.21);
    const dySeg = (topTarget - yCur) / segs;

    for (let i = 0; i < segs; i++) {
      const sway = (hash01(seed, kBase + 4 + i * 3) - 0.5) * 0.14;
      const sNext = clampS(sCur + sway);
      const yNext = clampY(yCur + dySeg * (0.85 + 0.3 * hash01(seed, kBase + 5 + i * 3)));
      const dx = sNext - sCur;
      const dy = yNext - yCur;
      const l = Math.hypot(dx, dy) || 1;
      const hw = 0.0085 - i * 0.0007;
      const px = (-dy / l) * hw;
      const py = (dx / l) * hw;
      emitMotif(stemCol, 0.003, [
        [sCur - px, yCur - py],
        [sCur + px, yCur + py],
        [sNext + px, yNext + py],
        [sNext - px, yNext - py],
      ]);

      // Sprout irregular pale green & teal leaves asymmetrically off each stem node.
      const side = (i + v + seed) % 2 === 0 ? 1 : -1;
      const baseAngle = side > 0
        ? 0.24 + hash01(seed, kBase + 20 + i) * 0.88
        : Math.PI - 0.24 - hash01(seed, kBase + 20 + i) * 0.88;
      const isTeal = ((i + v * 2 + seed) % 3) === 1;
      const leafCol = isTeal
        ? BOT_TEAL[(seed + i + v) % BOT_TEAL.length]
        : BOT_PALE_GREEN[(seed + i * 2 + v) % BOT_PALE_GREEN.length];
      const len = 0.125 + hash01(seed, kBase + 40 + i) * 0.095;
      const wid = 0.058 + hash01(seed, kBase + 50 + i) * 0.044;
      const crv = side * (0.014 + hash01(seed, kBase + 60 + i) * 0.022);
      emitLeaf(leafCol, 0.0055 + (i % 2) * 0.0012, sNext, yNext, baseAngle, len, wid, crv);

      // Secondary opposing leaflet for lush irregular tropical foliage rhythm.
      if (i < 4 && hash01(seed, kBase + 70 + i) > 0.22) {
        const oppAngle = -side > 0
          ? 0.30 + hash01(seed, kBase + 80 + i) * 0.82
          : Math.PI - 0.30 - hash01(seed, kBase + 80 + i) * 0.82;
        const oppCol = ((i + seed) % 2 === 0)
          ? BOT_PALE_GREEN[(seed + i + 1) % BOT_PALE_GREEN.length]
          : BOT_TEAL[(seed + i + 2) % BOT_TEAL.length];
        emitLeaf(
          oppCol,
          0.0068,
          (sCur + sNext) * 0.5,
          (yCur + yNext) * 0.5,
          oppAngle,
          len * 0.84,
          wid * 0.90,
          -crv * 0.8,
        );
      }
      sCur = sNext;
      yCur = yNext;
    }
  }

  // 2) Basal irregular botanical leaf cluster near bottom of column so lower
  //    section reads rich and organically grounded while tapering toward 2/3.
  for (let b = 0; b < 5; b++) {
    const s0 = -maxS * 0.82 + (b + 0.5 + (hash01(seed, 110 + b) - 0.5) * 0.55) * (maxS * 1.64 / 5);
    const y0 = botY + 0.02 + hash01(seed, 120 + b) * (spanY * 0.26);
    const ang = Math.PI * (0.20 + hash01(seed, 130 + b) * 0.60);
    const col = b % 2 === 0
      ? BOT_PALE_GREEN[(seed + b) % BOT_PALE_GREEN.length]
      : BOT_TEAL[(seed + b) % BOT_TEAL.length];
    emitLeaf(
      col,
      0.0045 + (b % 2) * 0.001,
      s0,
      y0,
      ang,
      0.135 + hash01(seed, 140 + b) * 0.085,
      0.068 + hash01(seed, 150 + b) * 0.040,
      (hash01(seed, 160 + b) - 0.5) * 0.036,
    );
  }

  // 3) Irregular warm ochre botanical bracts / petal-leaves layered proudly
  //    (+0.0085 m) across the lower 2/3 for authentic pale green + teal + ochre interplay.
  for (let o = 0; o < 6; o++) {
    // Spread irregularly from bottom to ~0.92 of the lower-2/3 band.
    const frac = (o + 0.22 + hash01(seed, 200 + o) * 0.52) / 6.2;
    const y0 = botY + 0.05 + frac * (spanY - 0.14);
    const s0 = (hash01(seed, 210 + o) - 0.5) * maxS * 1.60;
    const ang = 0.22 + hash01(seed, 220 + o) * (Math.PI - 0.44);
    const col = BOT_OCHRE[(seed + o) % BOT_OCHRE.length];
    const len = 0.095 + hash01(seed, 230 + o) * 0.080;
    const wid = 0.054 + hash01(seed, 240 + o) * 0.038;
    emitLeaf(col, 0.0085 + (o % 2) * 0.0008, s0, y0, ang, len, wid, (hash01(seed, 250 + o) - 0.5) * 0.025);
  }
}

// Build one square support column at local (pu, pv) with grounded shoe plinth,
// cream plaster shaft, lower-2/3 botanical art on all 4 vertical faces, and
// crisp neck collar meeting the horizontal white beam.
function buildSquarePost(block, P, post, beamBotY, bottom, ground, postIndex) {
  const { u: pu, v: pv, x: wx, z: wz, half } = post;
  const padY = ground(wx, wz) + 0.045;
  const footBot = Math.min(padY - 0.30, bottom);
  const shoeTop = padY + 0.075;
  const capBot = beamBotY - 0.07;

  // Low grounded concrete/cream shoe plinth rooting column into sloped pad.
  const shoeH = half + 0.014;
  uvBox(block, P, pu - shoeH, pu + shoeH, footBot, shoeTop, pv - shoeH, pv + shoeH, {
    top: CREAM_SHADE,
    bot: POST_SHOE,
    side: POST_SHOE,
  });

  // Main square cream shaft.
  uvBox(block, P, pu - half, pu + half, shoeTop, capBot, pv - half, pv + half, {
    top: CREAM,
    bot: CREAM_SHADE,
    u: CREAM,
    v: CREAM,
  });

  // Top capital collar directly beneath the horizontal white beam.
  const capH = half + 0.018;
  uvBox(block, P, pu - capH, pu + capH, capBot, beamBotY, pv - capH, pv + capH, {
    top: WHITE_BEAM,
    bot: WHITE_SOFFIT,
    side: POST_CAP,
  });

  // Lower 2/3 botanical pattern zone across all 4 vertical faces.
  const shaftH = capBot - shoeTop;
  const patternTopY = shoeTop + shaftH * (2 / 3);

  const faces = [
    // -u (WSW, primary photo face): +s = +v, +out = -u
    (s, y, d) => P(pu - half - d, y, pv + s),
    // -v (NNW, street face): +s = -u, +out = -v
    (s, y, d) => P(pu - s, y, pv - half - d),
    // +u (ENE, outer left face): +s = -v, +out = +u
    (s, y, d) => P(pu + half + d, y, pv - s),
    // +v (SSE, ISRDS-facing face): +s = +u, +out = +v
    (s, y, d) => P(pu + s, y, pv + half + d),
  ];

  faces.forEach((faceAt, fi) => {
    paintBotanicalFace(block, faceAt, half, shoeTop, patternTopY, postIndex * 11 + fi * 3 + 1);
  });
}

// Build the continuous horizontal white ring beam, wide white gable & eave
// fascia, open structural trusses & purlins, and silver ribbed metal pitched roof.
function buildCanopy(block, P, beamBotY, posts) {
  const beamH = 0.32;
  const beamTopY = beamBotY + beamH;
  const beamHalf = 0.14; // 0.28 m beam width centered cleanly on 0.32 m columns

  const postU = Math.abs(posts[0].u); // 2.94 m
  const postV = Math.abs(posts[0].v); // 1.62 m

  // Roof & fascia envelope (stays within surveyed 6.72 m x 4.00 m drip footprint,
  // preserving 1.68 m clearance to ISRDS East Wing front roof eave).
  const fasciaHalfU = 3.36; // 6.72 m total gable-to-gable length
  const fasciaHalfV = 2.00; // 4.00 m total eave-to-eave width
  const roofHalfU = 3.38;   // 2 cm crisp drip lip past gable fascia
  const roofHalfV = 2.02;   // 2 cm crisp drip lip into gutter
  const roofRise = 0.97;    // ~25.65 deg pitch
  const eaveDeckY = beamTopY + 0.02;
  const ridgeDeckY = eaveDeckY + roofRise;
  const slope = roofRise / roofHalfV;
  const deckY = (v) => ridgeDeckY - Math.abs(v) * slope;

  // 1) Horizontal white ring beam spanning all 4 sides cleanly over the posts.
  //    Longitudinal NNW & SSE beams cantilever neatly out to support the gables.
  const longBeamU = fasciaHalfU - 0.07; // terminates flush behind outer gable fascia
  for (const s of [-1, 1]) {
    const cv = s * postV;
    uvBox(block, P, -longBeamU, longBeamU, beamBotY, beamTopY, cv - beamHalf, cv + beamHalf, {
      top: WHITE_SHADE,
      bot: WHITE_SOFFIT,
      u: WHITE_BEAM,
      v: WHITE_BEAM,
    });
    // Subtle crisp lower drip shadow lip along outer beam face.
    const lipOut = s < 0 ? [cv - beamHalf - 0.018, cv - beamHalf] : [cv + beamHalf, cv + beamHalf + 0.018];
    uvBox(block, P, -longBeamU, longBeamU, beamBotY, beamBotY + 0.038, lipOut[0], lipOut[1], {
      top: WHITE_FASCIA,
      bot: WHITE_SOFFIT,
      side: WHITE_FASCIA,
    });
  }
  // Transverse WSW & ENE horizontal white gable tie beams spanning between posts.
  for (const s of [-1, 1]) {
    const cu = s * postU;
    uvBox(
      block,
      P,
      cu - beamHalf,
      cu + beamHalf,
      beamBotY,
      beamTopY,
      -(postV - beamHalf),
      postV - beamHalf,
      {
        top: WHITE_SHADE,
        bot: WHITE_SOFFIT,
        u: WHITE_BEAM,
        v: WHITE_SHADE,
      },
    );
    // Subtle lower molding lip on outward gable face of the horizontal white beam.
    const lipU = s < 0 ? [cu - beamHalf - 0.018, cu - beamHalf] : [cu + beamHalf, cu + beamHalf + 0.018];
    uvBox(block, P, lipU[0], lipU[1], beamBotY, beamBotY + 0.038, -(postV + beamHalf), postV + beamHalf, {
      top: WHITE_FASCIA,
      bot: WHITE_SOFFIT,
      side: WHITE_FASCIA,
    });
  }

  // 2) Open pitched roof framing (3 transverse king-post trusses, central ridge
  //    beam, and 6 longitudinal purlins visible inside the open carport).
  const deckThick = 0.055;
  const trussUs = [-postU, 0, postU];
  for (const tu of trussUs) {
    // Mid-span slim tie chord flush inside the horizontal perimeter beams.
    if (tu === 0) {
      uvBox(block, P, -0.055, 0.055, beamTopY - 0.14, beamTopY, -(postV - beamHalf), postV - beamHalf, {
        top: TRUSS_WHITE,
        bot: WHITE_SOFFIT,
        side: TRUSS_WHITE,
      });
    }
    // Central king post rising from tie beam up to ridge underside.
    const kingTop = ridgeDeckY - deckThick - 0.06;
    uvBox(block, P, tu - 0.048, tu + 0.048, beamTopY, kingTop, -0.048, 0.048, {
      top: TRUSS_WHITE,
      bot: TRUSS_SHADE,
      side: TRUSS_WHITE,
    });
    // Left & right sloped rafters and diagonal web struts.
    for (const s of [-1, 1]) {
      const eaveV = s * (fasciaHalfV - 0.08);
      const rafterBot = deckY(eaveV) - deckThick - 0.055;
      const rafterTop = ridgeDeckY - deckThick - 0.055;
      worldBeam(block, TRUSS_WHITE, P(tu, rafterBot, eaveV), P(tu, rafterTop, 0), 0.085, 0.105);
      // Diagonal web strut from base of king post to mid-rafter.
      const midV = s * 0.96;
      const midY = deckY(midV) - deckThick - 0.08;
      worldBeam(block, TRUSS_SHADE, P(tu, beamTopY + 0.02, 0), P(tu, midY, midV), 0.07, 0.07);
    }
  }
  // Longitudinal ridge beam & 6 steel purlins tucked directly beneath roof deck.
  const frameHalfU = fasciaHalfU - 0.08;
  worldBeam(
    block,
    TRUSS_WHITE,
    P(-frameHalfU, ridgeDeckY - deckThick - 0.06, 0),
    P(frameHalfU, ridgeDeckY - deckThick - 0.06, 0),
    0.09,
    0.11,
  );
  for (const s of [-1, 1]) {
    for (const pv of [0.54, 1.12, 1.68]) {
      const py = deckY(pv) - deckThick - 0.036;
      worldBeam(block, TRUSS_SHADE, P(-frameHalfU, py, s * pv), P(frameHalfU, py, s * pv), 0.058, 0.072);
    }
  }

  // 3) Wide white gable fascia (0.33 m vertical depth, mitered cleanly at peak)
  //    on BOTH WSW and ENE gable ends, plus horizontal white eave fascia & boxed soffits.
  const fasciaThick = 0.07;
  const fasciaDepth = 0.33;
  const fasciaTopAt = (v) => deckY(v) - 0.004;
  const fasciaBotAt = (v) => fasciaTopAt(v) - fasciaDepth;
  const eaveFasciaBotY = fasciaBotAt(fasciaHalfV);
  const eaveFasciaTopY = fasciaTopAt(fasciaHalfV);

  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -fasciaHalfU : fasciaHalfU - fasciaThick;
    const u1 = s < 0 ? -fasciaHalfU + fasciaThick : fasciaHalfU;
    const colOut = WHITE_FASCIA;
    const colIn = WHITE_SHADE;
    const negU = s < 0 ? colOut : colIn;
    const posU = s < 0 ? colIn : colOut;

    // NNW slope raking gable board (v from -fasciaHalfV to 0)
    extrudeVYQuad(
      block,
      P,
      u0,
      u1,
      [
        [-fasciaHalfV, fasciaBotAt(-fasciaHalfV)],
        [0, fasciaBotAt(0)],
        [0, fasciaTopAt(0)],
        [-fasciaHalfV, fasciaTopAt(-fasciaHalfV)],
      ],
      { negU, posU, side: WHITE_SOFFIT, edges: [WHITE_SOFFIT, WHITE_SHADE, WHITE_FASCIA, WHITE_FASCIA] },
    );
    // SSE slope raking gable board (v from 0 to +fasciaHalfV)
    extrudeVYQuad(
      block,
      P,
      u0,
      u1,
      [
        [0, fasciaBotAt(0)],
        [fasciaHalfV, fasciaBotAt(fasciaHalfV)],
        [fasciaHalfV, fasciaTopAt(fasciaHalfV)],
        [0, fasciaTopAt(0)],
      ],
      { negU, posU, side: WHITE_SOFFIT, edges: [WHITE_SOFFIT, WHITE_FASCIA, WHITE_FASCIA, WHITE_SHADE] },
    );
  }

  // Horizontal white eave fascia, boxed eave soffit underside, and metallic gutter lip.
  const eaveThick = 0.06;
  for (const s of [-1, 1]) {
    const v0 = s < 0 ? -fasciaHalfV : fasciaHalfV - eaveThick;
    const v1 = s < 0 ? -fasciaHalfV + eaveThick : fasciaHalfV;
    uvBox(block, P, -fasciaHalfU, fasciaHalfU, eaveFasciaBotY, eaveFasciaTopY, v0, v1, {
      top: WHITE_SHADE,
      bot: WHITE_SOFFIT,
      u: WHITE_FASCIA,
      v: WHITE_FASCIA,
    });
    // Boxed white eave soffit closing the overhang between beam outer face & eave fascia.
    const sofV0 = s < 0 ? -fasciaHalfV + eaveThick : postV + beamHalf;
    const sofV1 = s < 0 ? -(postV + beamHalf) : fasciaHalfV - eaveThick;
    uvBox(block, P, -longBeamU, longBeamU, eaveFasciaBotY, eaveFasciaBotY + 0.032, sofV0, sofV1, {
      top: WHITE_SHADE,
      bot: WHITE_SOFFIT,
      side: WHITE_SOFFIT,
    });
    // Slim galvanized rainwater gutter / drip flashing lip along both long eaves.
    const gV0 = s < 0 ? -roofHalfV - 0.035 : fasciaHalfV - 0.005;
    const gV1 = s < 0 ? -fasciaHalfV + 0.005 : roofHalfV + 0.035;
    uvBox(block, P, -roofHalfU, roofHalfU, eaveFasciaTopY - 0.025, eaveFasciaTopY + 0.035, gV0, gV1, {
      top: GUTTER_TOP,
      bot: ROOF_RIB_SIDE,
      side: GUTTER,
    });
  }

  // 4) Silver ribbed metal pitched roof (top corrugated sheet panels, raised 3D
  //    standing-seam ribs, solid downward-facing underside deck, and ridge cap).
  const strips = 14;
  const du = (2 * roofHalfU) / strips;
  const ribHalf = 0.021;
  const ribLift = 0.034;

  for (let i = 0; i < strips; i++) {
    const ua = -roofHalfU + i * du;
    const ub = ua + du;
    const topCol = i % 2 ? ROOF_B : ROOF_A;
    const underCol = i % 2 ? ROOF_UNDER_B : ROOF_UNDER_A;

    // NNW slope (v from -roofHalfV to 0):
    // Top face outward normal (+y, -v): (+v, +y) x (+u) = (+y, -v)!
    // Check: (P(ua, ridge, 0) - P(ua, eave, -V)) = (+V, +rise); (P(ub, eave, -V) - P(ua, eave, -V)) = (+u).
    // (+V, +rise) x (+u) = V*(+y) + rise*(-v) => UP & OUTWARD NNW!
    block.face(
      topCol,
      P(ua, eaveDeckY, -roofHalfV),
      P(ua, ridgeDeckY, 0),
      P(ub, ridgeDeckY, 0),
      P(ub, eaveDeckY, -roofHalfV),
    );
    // NNW underside face (downward normal -y, +v): reverse winding offset -deckThick!
    block.face(
      underCol,
      P(ua, eaveDeckY - deckThick, -roofHalfV),
      P(ub, eaveDeckY - deckThick, -roofHalfV),
      P(ub, ridgeDeckY - deckThick, 0),
      P(ua, ridgeDeckY - deckThick, 0),
    );

    // SSE slope (v from 0 to +roofHalfV):
    // Top face outward normal (+y, +v): (+V, -rise) x (+u) = V*(+y) + rise*(+v) => UP & OUTWARD SSE!
    block.face(
      i % 2 ? ROOF_A : ROOF_B,
      P(ua, ridgeDeckY, 0),
      P(ua, eaveDeckY, roofHalfV),
      P(ub, eaveDeckY, roofHalfV),
      P(ub, ridgeDeckY, 0),
    );
    // SSE underside face (downward normal -y, -v): reverse winding offset -deckThick!
    block.face(
      i % 2 ? ROOF_UNDER_A : ROOF_UNDER_B,
      P(ua, ridgeDeckY - deckThick, 0),
      P(ub, ridgeDeckY - deckThick, 0),
      P(ub, eaveDeckY - deckThick, roofHalfV),
      P(ua, eaveDeckY - deckThick, roofHalfV),
    );
  }

  // Closed roof sheet thickness edges along both eaves and both gable barge edges.
  // NNW eave drip edge (normal -v = (-u) x (+y)).
  block.face(
    ROOF_RIB_SIDE,
    P(roofHalfU, eaveDeckY - deckThick, -roofHalfV),
    P(-roofHalfU, eaveDeckY - deckThick, -roofHalfV),
    P(-roofHalfU, eaveDeckY, -roofHalfV),
    P(roofHalfU, eaveDeckY, -roofHalfV),
  );
  // SSE eave drip edge (normal +v = (+u) x (+y)).
  block.face(
    ROOF_RIB_SIDE,
    P(-roofHalfU, eaveDeckY - deckThick, roofHalfV),
    P(roofHalfU, eaveDeckY - deckThick, roofHalfV),
    P(roofHalfU, eaveDeckY, roofHalfV),
    P(-roofHalfU, eaveDeckY, roofHalfV),
  );
  // WSW (-u) & ENE (+u) gable roof sheet barge trim edges.
  for (const [uEdge, flip] of [[-roofHalfU, false], [roofHalfU, true]]) {
    const emitBarge = (va, ya, vb, yb) => {
      const a0 = P(uEdge, ya - deckThick, va);
      const a1 = P(uEdge, yb - deckThick, vb);
      const b1 = P(uEdge, yb, vb);
      const b0 = P(uEdge, ya, va);
      if (!flip) block.face(RIDGE_CAP, a0, a1, b1, b0); // (+v) x (+y) = -u
      else block.face(RIDGE_CAP, a1, a0, b0, b1);       // (-v) x (+y) = +u
    };
    emitBarge(-roofHalfV, eaveDeckY, 0, ridgeDeckY);
    emitBarge(0, ridgeDeckY, roofHalfV, eaveDeckY);
  }

  // Raised 3D standing-seam ribs along interior panel joints on both slopes.
  for (let i = 1; i < strips; i++) {
    const um = -roofHalfU + i * du;
    const ul = um - ribHalf;
    const ur = um + ribHalf;
    // NNW slope rib (top + two angled side walls)
    block.face(
      ROOF_RIB_TOP,
      P(ul, eaveDeckY + ribLift, -roofHalfV),
      P(ul, ridgeDeckY + ribLift, 0),
      P(ur, ridgeDeckY + ribLift, 0),
      P(ur, eaveDeckY + ribLift, -roofHalfV),
    );
    // -u flank of NNW rib: (+v, +rise) x (+y) = -u
    block.face(
      ROOF_RIB_SIDE,
      P(ul, eaveDeckY, -roofHalfV),
      P(ul, ridgeDeckY, 0),
      P(ul, ridgeDeckY + ribLift, 0),
      P(ul, eaveDeckY + ribLift, -roofHalfV),
    );
    // +u flank of NNW rib: (-v, -rise) x (+y) = +u
    block.face(
      ROOF_RIB_SIDE,
      P(ur, ridgeDeckY, 0),
      P(ur, eaveDeckY, -roofHalfV),
      P(ur, eaveDeckY + ribLift, -roofHalfV),
      P(ur, ridgeDeckY + ribLift, 0),
    );
    // -v eave cap of NNW rib: (-u) x (+y) = -v
    block.face(
      ROOF_RIB_SIDE,
      P(ur, eaveDeckY, -roofHalfV),
      P(ul, eaveDeckY, -roofHalfV),
      P(ul, eaveDeckY + ribLift, -roofHalfV),
      P(ur, eaveDeckY + ribLift, -roofHalfV),
    );

    // SSE slope rib (top + two angled side walls)
    block.face(
      ROOF_RIB_TOP,
      P(ul, ridgeDeckY + ribLift, 0),
      P(ul, eaveDeckY + ribLift, roofHalfV),
      P(ur, eaveDeckY + ribLift, roofHalfV),
      P(ur, ridgeDeckY + ribLift, 0),
    );
    // -u flank of SSE rib
    block.face(
      ROOF_RIB_SIDE,
      P(ul, ridgeDeckY, 0),
      P(ul, eaveDeckY, roofHalfV),
      P(ul, eaveDeckY + ribLift, roofHalfV),
      P(ul, ridgeDeckY + ribLift, 0),
    );
    // +u flank of SSE rib
    block.face(
      ROOF_RIB_SIDE,
      P(ur, eaveDeckY, roofHalfV),
      P(ur, ridgeDeckY, 0),
      P(ur, ridgeDeckY + ribLift, 0),
      P(ur, eaveDeckY + ribLift, roofHalfV),
    );
    // +v eave cap of SSE rib: (+u) x (+y) = +v
    block.face(
      ROOF_RIB_SIDE,
      P(ul, eaveDeckY, roofHalfV),
      P(ur, eaveDeckY, roofHalfV),
      P(ur, eaveDeckY + ribLift, roofHalfV),
      P(ul, eaveDeckY + ribLift, roofHalfV),
    );
  }

  // Folded metallic ridge flashing cap running full length along the peak.
  const capU = roofHalfU + 0.015;
  const capV = 0.145;
  const capLift = 0.048;
  const capDrop = capV * slope;
  const capYPeak = ridgeDeckY + capLift;
  const capYEdge = ridgeDeckY + capLift - capDrop;
  const capThick = 0.025;
  // NNW & SSE ridge cap slopes + underside lips + gable end caps.
  extrudeVYQuad(
    block,
    P,
    -capU,
    capU,
    [
      [-capV, capYEdge - capThick],
      [0, capYPeak - capThick],
      [0, capYPeak],
      [-capV, capYEdge],
    ],
    { negU: RIDGE_CAP, posU: RIDGE_CAP, side: RIDGE_CAP, edges: [ROOF_RIB_SIDE, RIDGE_CAP, RIDGE_CAP, ROOF_RIB_SIDE] },
  );
  extrudeVYQuad(
    block,
    P,
    -capU,
    capU,
    [
      [0, capYPeak - capThick],
      [capV, capYEdge - capThick],
      [capV, capYEdge],
      [0, capYPeak],
    ],
    { negU: RIDGE_CAP, posU: RIDGE_CAP, side: RIDGE_CAP, edges: [ROOF_RIB_SIDE, ROOF_RIB_SIDE, RIDGE_CAP, RIDGE_CAP] },
  );
}

// Specialist entry point for buildings.js. Returns true ONLY for b-1059336711.
export function parkingRoof(spec) {
  if (spec?.building?.id !== PARKING_ID) return false;
  const { block, building, ring, bottom, ground } = spec;
  const sourcePts = ring?.length >= 4 ? ring : building.pts;
  const layout = parkingLayout(sourcePts);
  const { fromUV, ring: surveyRing, posts } = layout;

  const P = (u, y, v) => {
    const [x, z] = fromUV(u, v);
    return [x, y, z];
  };

  // Preserve natural grade across all 4 surveyed corners; set horizontal white
  // beam datum >= 2.40 m above highest surveyed corner so headroom is >= 2.35 m
  // everywhere beneath the open carport while staying low next to ISRDS.
  const cornerGrades = surveyRing.map(([x, z]) => ground(x, z));
  const maxGrade = Math.max(ground(layout.cx, layout.cz), ...cornerGrades);
  const beamBotY = maxGrade + 2.40;
  const safeBottom = Number.isFinite(bottom) ? bottom : Math.min(...cornerGrades) - 1;

  // 1) Open jointed concrete pad & ground-hugging perimeter curbs (exact 4 survey corners).
  buildConcretePad(block, surveyRing, ground);

  // 2) Four square supports with cream background & irregular pale green, teal,
  //    and ochre botanical patterns on their lower 2/3.
  posts.forEach((post, i) => buildSquarePost(block, P, post, beamBotY, safeBottom, ground, i));

  // 3) Horizontal white beam, open pitched trusses, wide white gable & eave
  //    fascia, and silver ribbed metal pitched roof.
  buildCanopy(block, P, beamBotY, posts);

  return true;
}
