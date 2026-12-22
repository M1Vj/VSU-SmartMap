// Pure anchor coordinates, EcoPark verge layout, and collision footprints for
// VSU Main Campus verified corridor streetlights. Zero rendering dependencies.
//
// All individual post and bench coordinates are labeled placement estimates
// anchored strictly to mapped VSU corridors (never scattering all 200 posts):
// - Source basis: Oct 2022 VSU lamp_post_1.jpg, lamp_post_2.jpg, lamp_post_3.jpg,
//   VSU news article 2260 ("200 solar-powered lamp posts in VSU main campus now
//   fully operational"), and SmartMap EcoPark z-742370441 IMG-0279.
// - Verified solar corridors ('solar-street', power: 'solar'):
//   * Gym approach: Gymnatorium Access Road r-1392884379 -> SW Gym road r-896491530.
//   * Research approach: research avenue r-735397705 seg 5 past ARIC b-1058619381.
//   * Admin approach: curving uphill approach r-191787053 toward b-191787027.
// - VSU Mall lawn side ONLY ('paired-lantern', power: 'solar'):
//   * Central grassy VSU Mall edge along r-591559727 past centennial.js gate lights.
// - EcoPark shaded verge ('ecopark-electric', power: 'electric'):
//   * Mapped match for IMG-0279 along curving r-191787040 seg 2->3 bordering
//     VSU Eco-Park (z-742370441): 1.35 m grass strip, short ~33.5 m narrow raised
//     paved walk (1.10 m wide, +0.055 m top), 3 single-head electric poles, and
//     2 benches tucked inside z-742370441, with NO fencing.
// - Explicitly excluded unlit corridors:
//   * Banacon Drive; DPM to PhilRootcrops access road r-894552641.

const { sin, cos, hypot } = Math;

function boxFootprint(x, z, yaw, halfX, halfZ) {
  const c = cos(yaw), s = sin(yaw);
  const corners = [[-halfX, -halfZ], [halfX, -halfZ], [halfX, halfZ], [-halfX, halfZ]];
  return Object.freeze(corners.map(([lx, lz]) => Object.freeze([
    +(x + lx * c + lz * s).toFixed(3),
    +(z - lx * s + lz * c).toFixed(3),
  ])));
}

// Pure named anchor coordinates (all placement estimates on verified mapped corridors).
// Each post's local +Z (sin(yaw), cos(yaw)) faces toward the served road/walk.
export const STREETLIGHT_POSTS = Object.freeze([
  // 1. Gym approach — solar lights along Gymnatorium Access Road r-1392884379 & SW Gym road r-896491530
  Object.freeze({
    id: 'gym-solar-1',
    name: 'Gym approach solar lamp post 1',
    corridor: 'gym-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-1392884379',
    x: 445.41,
    z: 127.79,
    yaw: -1.2255,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-1392884379 toward b-191787031',
  }),
  Object.freeze({
    id: 'gym-solar-2',
    name: 'Gym approach solar lamp post 2',
    corridor: 'gym-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-1392884379',
    x: 453.62,
    z: 150.34,
    yaw: -1.2255,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-1392884379 toward b-191787031',
  }),
  Object.freeze({
    id: 'gym-solar-3',
    name: 'Gym approach solar lamp post 3',
    corridor: 'gym-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-896491530',
    x: 477.70,
    z: 164.52,
    yaw: -0.0642,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-896491530 SW of b-191787031',
  }),

  // 2. Research approach — solar lights along main research avenue r-735397705 seg 5 (ARIC -> ODREX/NARC/NCRC)
  Object.freeze({
    id: 'research-solar-1',
    name: 'Research approach solar lamp post 1',
    corridor: 'research-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-735397705',
    x: 149.45,
    z: -412.49,
    yaw: 0.5404,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-735397705 past b-1058619381 forecourt',
  }),
  Object.freeze({
    id: 'research-solar-2',
    name: 'Research approach solar lamp post 2',
    corridor: 'research-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-735397705',
    x: 178.61,
    z: -429.97,
    yaw: 0.5404,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-735397705 research avenue',
  }),
  Object.freeze({
    id: 'research-solar-3',
    name: 'Research approach solar lamp post 3',
    corridor: 'research-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-735397705',
    x: 207.77,
    z: -447.46,
    yaw: 0.5404,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-735397705 approaching b-191787014/NARC/NCRC',
  }),

  // 3. Admin approach — solar lights along uphill curving approach r-191787053 toward b-191787027
  Object.freeze({
    id: 'admin-solar-1',
    name: 'Admin approach solar lamp post 1',
    corridor: 'admin-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-191787053',
    x: 442.53,
    z: -232.71,
    yaw: -0.2651,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-191787053 approach to b-191787027',
  }),
  Object.freeze({
    id: 'admin-solar-2',
    name: 'Admin approach solar lamp post 2',
    corridor: 'admin-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-191787053',
    x: 463.76,
    z: -226.95,
    yaw: -0.2651,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-191787053 approach to b-191787027',
  }),
  Object.freeze({
    id: 'admin-solar-3',
    name: 'Admin approach solar lamp post 3',
    corridor: 'admin-approach',
    style: 'solar-street',
    power: 'solar',
    roadId: 'r-191787053',
    x: 488.29,
    z: -241.87,
    yaw: 1.2921,
    colliderRadius: 0.22,
    estimated: true,
    evidence: 'Oct 2022 VSU solar lamp posts article 2260 & lamp_post_1..3.jpg; anchored to r-191787053 uphill bend toward b-191787027',
  }),

  // 4. VSU Mall lawn side ONLY — paired hanging octagonal frosted lanterns (never on unverified roads)
  Object.freeze({
    id: 'mall-lantern-1',
    name: 'VSU Mall lawn paired lantern post 1',
    corridor: 'vsu-mall-lawn',
    style: 'paired-lantern',
    power: 'solar',
    roadId: 'r-591559727',
    x: 109.84,
    z: -46.46,
    yaw: 0.4618,
    colliderRadius: 0.24,
    estimated: true,
    evidence: 'Oct 2022 VSU Mall lawn paired octagonal frosted lanterns photo; strictly VSU Mall central lawn edge past centennial.js',
  }),
  Object.freeze({
    id: 'mall-lantern-2',
    name: 'VSU Mall lawn paired lantern post 2',
    corridor: 'vsu-mall-lawn',
    style: 'paired-lantern',
    power: 'solar',
    roadId: 'r-591559727',
    x: 129.54,
    z: -56.26,
    yaw: 0.4618,
    colliderRadius: 0.24,
    estimated: true,
    evidence: 'Oct 2022 VSU Mall lawn paired octagonal frosted lanterns photo; strictly VSU Mall central lawn edge',
  }),
  Object.freeze({
    id: 'mall-lantern-3',
    name: 'VSU Mall lawn paired lantern post 3',
    corridor: 'vsu-mall-lawn',
    style: 'paired-lantern',
    power: 'solar',
    roadId: 'r-591559727',
    x: 149.23,
    z: -66.06,
    yaw: 0.4618,
    colliderRadius: 0.24,
    estimated: true,
    evidence: 'Oct 2022 VSU Mall lawn paired octagonal frosted lanterns photo; strictly VSU Mall central lawn edge',
  }),

  // 5. EcoPark z-742370441 shaded verge — single-head slim dark electric poles (NO solar panel, NO double lanterns)
  Object.freeze({
    id: 'ecopark-electric-1',
    name: 'EcoPark shaded verge electric lamp post 1',
    corridor: 'ecopark-verge',
    style: 'ecopark-electric',
    power: 'electric',
    roadId: 'r-191787040',
    x: 248.88,
    z: -164.55,
    yaw: -2.8013,
    colliderRadius: 0.18,
    estimated: true,
    evidence: 'EcoPark z-742370441 IMG-0279 & Oct 2022 survey; single-head electric pole on shaded verge behind raised walk',
  }),
  Object.freeze({
    id: 'ecopark-electric-2',
    name: 'EcoPark shaded verge electric lamp post 2',
    corridor: 'ecopark-verge',
    style: 'ecopark-electric',
    power: 'electric',
    roadId: 'r-191787040',
    x: 238.04,
    z: -160.71,
    yaw: -2.8013,
    colliderRadius: 0.18,
    estimated: true,
    evidence: 'EcoPark z-742370441 IMG-0279 & Oct 2022 survey; single-head electric pole on shaded verge behind raised walk',
  }),
  Object.freeze({
    id: 'ecopark-electric-3',
    name: 'EcoPark shaded verge electric lamp post 3',
    corridor: 'ecopark-verge',
    style: 'ecopark-electric',
    power: 'electric',
    roadId: 'r-191787040',
    x: 223.77,
    z: -154.41,
    yaw: -2.6552,
    colliderRadius: 0.18,
    estimated: true,
    evidence: 'EcoPark z-742370441 IMG-0279 & Oct 2022 survey; single-head electric pole on shaded verge along curving road',
  }),
]);

// Defensible mapped match for SmartMap EcoPark z-742370441 IMG-0279:
// Along curving University Avenue north carriageway r-191787040 seg 2->3
// ([254.3,-173.2]->[228.3,-164.0]->[200.8,-149.4]), heading SW downhill places
// EcoPark z-742370441 on the left behind a 1.35 m grass strip, a short ~33.5 m
// narrow raised paved walk (1.10 m wide, +0.055 m deck), electric single-head
// dark poles, and 2 park benches beyond under shade trees, with NO fencing.
function buildEcoParkWalkPolyline() {
  // Mitered left-offset polyline at 5.40 m from r-191787040 centerline
  // (road half-width 3.50 m + grass strip 1.35 m + half walk 0.55 m = 5.40 m),
  // smoothed cleanly through the bend at [228.3, -164.0].
  const p2 = [254.3, -173.2];
  const p3 = [228.3, -164.0];
  const p4 = [200.8, -149.4];
  const seg = (a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    return { a, b, len, ux, uz, lx: uz, lz: -ux }; // left normal = toward EcoPark
  };
  const s2 = seg(p2, p3);
  const s3 = seg(p3, p4);
  const off = 5.40;
  const pt = (s, d) => [+(s.a[0] + s.ux * d + s.lx * off).toFixed(3), +(s.a[1] + s.uz * d + s.lz * off).toFixed(3)];
  // Miter intersection of the two left-offset lines at p3
  const bx = s2.lx + s3.lx, bz = s2.lz + s3.lz;
  const denom = 1 + s2.lx * s3.lx + s2.lz * s3.lz;
  const miter = [p3[0] + (off / denom) * bx, p3[1] + (off / denom) * bz];
  const beforeBend = pt(s2, s2.len - 3.6);
  const afterBend = pt(s3, 3.6);
  // Quadratic Bezier fillet across the bend so the narrow walk curves smoothly
  const curve = [];
  for (let i = 1; i <= 5; i++) {
    const t = i / 6, u = 1 - t;
    curve.push([
      +(u * u * beforeBend[0] + 2 * u * t * miter[0] + t * t * afterBend[0]).toFixed(3),
      +(u * u * beforeBend[1] + 2 * u * t * miter[1] + t * t * afterBend[1]).toFixed(3),
    ]);
  }
  return Object.freeze([
    Object.freeze(pt(s2, 4.5)),
    Object.freeze(pt(s2, 11.0)),
    Object.freeze(pt(s2, 17.5)),
    Object.freeze(beforeBend),
    ...curve.map(p => Object.freeze(p)),
    Object.freeze(afterBend),
    Object.freeze(pt(s3, 7.2)),
    Object.freeze(pt(s3, 10.5)),
  ]);
}

export const ECOPARK_VERGE_SPEC = Object.freeze({
  zoneId: 'z-742370441',
  roadId: 'r-191787040',
  estimated: true,
  fencing: false,
  grassStripWidth: 1.35,
  walkWidth: 1.10,
  walkLift: 0.055,
  curbLift: 0.058,
  evidence: 'SmartMap EcoPark z-742370441 IMG-0279: narrow raised paved walk behind grass strip along curving road, park left, benches/trees beyond, no fencing',
  walkCenterline: buildEcoParkWalkPolyline(),
  benches: Object.freeze([
    Object.freeze({
      id: 'ecopark-bench-1',
      name: 'EcoPark shaded verge bench 1',
      corridor: 'ecopark-verge',
      x: 251.88,
      z: -164.44,
      yaw: -2.8013,
      halfWidth: 0.78,
      halfDepth: 0.28,
      estimated: true,
      evidence: 'SmartMap EcoPark z-742370441 IMG-0279 bench tucked beyond raised walk inside EcoPark margin',
    }),
    Object.freeze({
      id: 'ecopark-bench-2',
      name: 'EcoPark shaded verge bench 2',
      corridor: 'ecopark-verge',
      x: 235.57,
      z: -158.67,
      yaw: -2.8013,
      halfWidth: 0.78,
      halfDepth: 0.28,
      estimated: true,
      evidence: 'SmartMap EcoPark z-742370441 IMG-0279 bench tucked beyond raised walk inside EcoPark margin',
    }),
  ]),
});

// Pure named collision footprints shared with sites.js / motion.js.
export const STREETLIGHT_COLLIDERS = Object.freeze([
  ...STREETLIGHT_POSTS.map(post => Object.freeze({
    id: post.id,
    kind: post.style,
    corridor: post.corridor,
    x: post.x,
    z: post.z,
    radius: post.colliderRadius,
    estimated: post.estimated,
    pts: boxFootprint(post.x, post.z, post.yaw, post.colliderRadius, post.colliderRadius),
  })),
  ...ECOPARK_VERGE_SPEC.benches.map(bench => Object.freeze({
    id: bench.id,
    kind: 'park-bench',
    corridor: bench.corridor,
    x: bench.x,
    z: bench.z,
    radius: hypot(bench.halfWidth, bench.halfDepth),
    estimated: bench.estimated,
    pts: boxFootprint(bench.x, bench.z, bench.yaw, bench.halfWidth, bench.halfDepth),
  })),
]);

// Explicitly unlit / excluded corridors verified to receive zero placements.
export const EXCLUDED_CORRIDORS = Object.freeze([
  Object.freeze({
    id: 'banacon-drive',
    label: 'Banacon Drive',
    reason: 'Verified unlit corridor — no streetlights placed',
  }),
  Object.freeze({
    id: 'dpm-philrootcrops-access',
    label: 'DPM to PhilRootcrops access',
    roadIds: Object.freeze(['r-894552641']),
    reason: 'Verified unlit corridor — no streetlights placed',
  }),
]);

// Verified ground-level camera inspection sightlines [x, z, tx, tz] in world metres.
export const STREETLIGHT_SIGHTLINES = Object.freeze({
  gymApproach: Object.freeze({
    name: 'Gym approach solar streetlights',
    coords: Object.freeze([441.5, 118.5, 455.0, 152.0]),
  }),
  researchApproach: Object.freeze({
    name: 'Research approach solar streetlights',
    coords: Object.freeze([138.0, -400.0, 185.0, -431.0]),
  }),
  adminApproach: Object.freeze({
    name: 'Admin approach solar streetlights',
    coords: Object.freeze([434.0, -230.0, 482.0, -234.0]),
  }),
  vsuMallLawn: Object.freeze({
    name: 'VSU Mall lawn paired octagonal lanterns',
    coords: Object.freeze([98.0, -35.5, 136.0, -58.5]),
  }),
  ecoParkVerge: Object.freeze({
    name: 'EcoPark z-742370441 shaded verge (IMG-0279 match)',
    coords: Object.freeze([253.0, -172.0, 232.0, -161.5]),
  }),
});
