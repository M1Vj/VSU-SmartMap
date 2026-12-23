// Deterministic offline tree inventory and provenance audit for visca-play/scenery.js.
// Verifies actual Three.js InstancedMesh stem transforms against exact tree-points.js
// OSM natural=tree records (linked by OSM ID and raw lat/lon within Float32 0.1 mm),
// checks order-independent location bijection against survey.js:trees, reports quarantined
// roof/eave/road conflicts without relocation or replacement, verifies zero <= 6 m
// cross-module duplicates with upper-courts.js, and documents excluded modules honestly.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const vendor = new URL('../campus-3d-command/vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(id, ctx, next) {
    return id === 'three' ? { url: vendor, shortCircuit: true } : next(id, ctx);
  },
});
const [
  THREE,
  { ground },
  { buildScenery },
  { buildBuildings },
  { exactTrees, treePoints, treePointsMeta, surveyComparison: storedSurveyComparison },
  survey,
  sites,
  { campusRoutes },
  { crownHeight },
  { lowerTrees },
  { UPPER_COURTS_SPEC },
] = await Promise.all([
  import('three'),
  import('./world.js'),
  import('./scenery.js'),
  import('./buildings.js'),
  import('./tree-points.js'),
  import('./survey.js'),
  import('./sites.js'),
  import('./paths.js'),
  import('./crowns.js'),
  import('./walk-sites.js'),
  import('./upper-courts.js'),
]);
hooks.deregister();

const STEM_KINDS = new Set(['trunk', 'rain', 'palmTrunkA', 'palmTrunkB']);
export const EXACT_FLOAT32_TOL_M = 1e-4; // 0.1 mm
export const DUPLICATE_GUARD_M = 6.0;
const SURVEY_AXIS_TOL_M = 0.05 + 1e-9;
const SURVEY_AMBIGUITY_R_M = 0.5;
const UPPER_RAIN_SPECS = [
  [21, -23.6, 1.02], [24, 24.8, 1.08], [34, 5.4, 1.04], [45, -5.7, 1.09],
  [48, 26.5, 1.12], [63, 8.8, 0.97], [70, -25.7, 1.1], [76, -6.5, 1.16],
  [78, 30.3, 1.04], [92, 10.2, 1.15], [94, -25.2, 1.14], [103, -6.3, 1.04],
  [109, 32, 0.99], [119, -31.4, 0.9], [119, 8.5, 1.06], [155, -9.3, 1.03], [158, 15.8, 1.1],
];

const normZero = (n) => (Object.is(n, -0) ? 0 : n);
const round1 = (n) => normZero(Math.round(n * 10) / 10);
const round3 = (n) => Math.round(n * 1000) / 1000;
const round4 = (n) => Math.round(n * 10000) / 10000;
const round6 = (n) => Math.round(n * 1e6) / 1e6;

function compensatedSortedSum(values) {
  const sorted = [...values].sort((a, b) => a - b);
  let sum = 0, comp = 0;
  for (const v of sorted) {
    const next = sum + v;
    comp += Math.abs(sum) >= Math.abs(v) ? (sum - next) + v : (v - next) + sum;
    sum = next;
  }
  return normZero(sum + comp);
}

function computeCentroid(coords) {
  if (!coords.length) return null;
  return {
    x: normZero(compensatedSortedSum(coords.map((p) => p[0])) / coords.length),
    z: normZero(compensatedSortedSum(coords.map((p) => p[1])) / coords.length),
  };
}

export function compareMappedWithSurvey(mappedNodes, referenceSurveyTrees = survey.trees) {
  const exactItems = mappedNodes
    .filter((n) => Number.isFinite(n.observed?.x) && Number.isFinite(n.observed?.z))
    .map((n) => ({ nodeId: n.nodeId, osmId: n.osmId, x: n.observed.x, z: n.observed.z }));
  const surveyCoords = referenceSurveyTrees
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([x, z]) => [normZero(x), normZero(z)]);

  const seenIds = new Set();
  let duplicateIds = 0;
  for (const it of exactItems) {
    if (Number.isSafeInteger(it.osmId)) {
      if (seenIds.has(it.osmId)) duplicateIds++;
      seenIds.add(it.osmId);
    }
  }

  let dupExact = 0, closeExact = 0, minExactSep = Infinity;
  for (let i = 0; i < exactItems.length; i++) {
    for (let j = i + 1; j < exactItems.length; j++) {
      const d = Math.hypot(exactItems[i].x - exactItems[j].x, exactItems[i].z - exactItems[j].z);
      if (d < minExactSep) minExactSep = d;
      const sameRounded =
        round1(exactItems[i].x) === round1(exactItems[j].x)
        && round1(exactItems[i].z) === round1(exactItems[j].z);
      if (d <= 1e-9) dupExact++;
      else if (d <= SURVEY_AMBIGUITY_R_M || sameRounded) closeExact++;
    }
  }

  let dupSurvey = 0, closeSurvey = 0, minSurveySep = Infinity;
  for (let i = 0; i < surveyCoords.length; i++) {
    for (let j = i + 1; j < surveyCoords.length; j++) {
      const d = Math.hypot(surveyCoords[i][0] - surveyCoords[j][0], surveyCoords[i][1] - surveyCoords[j][1]);
      if (d < minSurveySep) minSurveySep = d;
      if (d <= 1e-9) dupSurvey++;
      else if (d <= SURVEY_AMBIGUITY_R_M) closeSurvey++;
    }
  }

  const exactMatches = exactItems.map(() => []);
  const exactNear = exactItems.map(() => []);
  const surveyMatches = surveyCoords.map(() => []);
  const surveyNear = surveyCoords.map(() => []);
  for (let i = 0; i < exactItems.length; i++) {
    const { x: ex, z: ez } = exactItems[i];
    const rx = round1(ex), rz = round1(ez);
    for (let j = 0; j < surveyCoords.length; j++) {
      const [sx, sz] = surveyCoords[j];
      const dx = ex - sx, dz = ez - sz;
      const dist = Math.hypot(dx, dz);
      if (Math.abs(dx) <= SURVEY_AXIS_TOL_M && Math.abs(dz) <= SURVEY_AXIS_TOL_M && rx === sx && rz === sz) {
        exactMatches[i].push(j);
        surveyMatches[j].push(i);
      }
      if (dist <= SURVEY_AMBIGUITY_R_M) {
        exactNear[i].push(j);
        surveyNear[j].push(i);
      }
    }
  }

  let ambiguousCount = closeExact + closeSurvey;
  for (let i = 0; i < exactItems.length; i++) {
    if (exactMatches[i].length > 1 || exactNear[i].length > 1) ambiguousCount++;
  }
  for (let j = 0; j < surveyCoords.length; j++) {
    if (surveyMatches[j].length > 1 || surveyNear[j].length > 1) ambiguousCount++;
  }

  const missingCount = surveyMatches.filter((m) => m.length === 0).length;
  const unmatchedExactCount = exactMatches.filter((m) => m.length === 0).length;
  const matchByNodeId = new Map();
  let maxDx = 0, maxDz = 0, maxDist = 0, matchedCount = 0;
  for (let i = 0; i < exactItems.length; i++) {
    if (exactMatches[i].length !== 1 || exactNear[i].length !== 1) continue;
    const j = exactMatches[i][0];
    if (surveyMatches[j].length !== 1 || surveyNear[j].length !== 1) continue;
    const { nodeId, x: ex, z: ez } = exactItems[i];
    const [sx, sz] = surveyCoords[j];
    const dx = normZero(ex - sx), dz = normZero(ez - sz);
    const dist = Math.hypot(dx, dz);
    if (Math.abs(dx) > maxDx) maxDx = Math.abs(dx);
    if (Math.abs(dz) > maxDz) maxDz = Math.abs(dz);
    if (dist > maxDist) maxDist = dist;
    matchedCount++;
    matchByNodeId.set(nodeId, { surveyXZ: [sx, sz], deltaMeters: round6(dist) });
  }

  const exactCentroid = computeCentroid(exactItems.map((p) => [p.x, p.z]));
  const surveyCentroid = computeCentroid(surveyCoords);
  const centroidDelta = exactCentroid && surveyCentroid
    ? {
      dx: normZero(exactCentroid.x - surveyCentroid.x),
      dz: normZero(exactCentroid.z - surveyCentroid.z),
      distance: Math.hypot(exactCentroid.x - surveyCentroid.x, exactCentroid.z - surveyCentroid.z),
    }
    : null;
  const duplicateCount = duplicateIds + dupExact + dupSurvey;
  const minPairwiseSeparation = Math.min(minExactSep, minSurveySep);
  const summaryFields = {
    method: 'location-bijection',
    surveyCount: surveyCoords.length,
    exactCount: exactItems.length,
    matchedCount,
    missingCount,
    unmatchedExactCount,
    duplicateCount,
    ambiguousCount,
    exactCentroid,
    surveyCentroid,
    centroidDelta,
    maxPointDelta: { dx: maxDx, dz: maxDz, distance: maxDist },
    minPairwiseSeparation: Number.isFinite(minPairwiseSeparation) ? minPairwiseSeparation : null,
  };
  const ok =
    exactItems.length > 0
    && exactItems.length === surveyCoords.length
    && matchedCount === surveyCoords.length
    && missingCount === 0
    && unmatchedExactCount === 0
    && duplicateCount === 0
    && ambiguousCount === 0;
  const matchesStoredSummary = JSON.stringify(summaryFields) === JSON.stringify(storedSurveyComparison);
  return { ok, matchesStoredSummary, ...summaryFields, matchByNodeId };
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len = dx * dx + dz * dz;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len)) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}

function roadHalfWidth(road) {
  const walk = road.kind === 'walkway', hw = road.kind === 'highway';
  return (road.width || (walk ? 2.5 : hw ? 10 : road.kind === 'avenue' ? 7.4 : 5.4)) / 2;
}

function nearestRoadInfo(x, z) {
  let best = {
    roadId: null,
    roadKind: null,
    centerlineDistanceMeters: Infinity,
    pavementHalfWidthMeters: 0,
    onRoadPavement: false,
  };
  for (const road of campusRoutes) {
    const halfW = roadHalfWidth(road);
    for (let i = 1; i < road.pts.length; i++) {
      const d = segDist(x, z, road.pts[i - 1][0], road.pts[i - 1][1], road.pts[i][0], road.pts[i][1]);
      if (d - halfW < best.centerlineDistanceMeters - best.pavementHalfWidthMeters) {
        best = {
          roadId: road.id,
          roadKind: road.kind,
          centerlineDistanceMeters: round3(d),
          pavementHalfWidthMeters: round3(halfW),
          onRoadPavement: d < halfW,
        };
      }
    }
  }
  return best;
}

function extractSceneStems(group) {
  const stems = [];
  const byKind = { trunk: 0, rain: 0, palmTrunkA: 0, palmTrunkB: 0 };
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  group.traverse((o) => {
    if (!o.isInstancedMesh || !o.name.startsWith('scenery:')) return;
    const kind = o.name.split(':')[1].split('|')[0];
    if (!STEM_KINDS.has(kind)) return;
    byKind[kind] += o.count;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, mat4);
      mat4.decompose(pos, quat, scale);
      stems.push({ kind, x: pos.x, y: pos.y, z: pos.z, sx: scale.x, sy: scale.y, sz: scale.z });
    }
  });
  return { stems, byKind };
}

function buildExcludedModulesReport(mappedNodes, sceneStems) {
  const upperGate = sites.VSU_GATES['upper-main'];
  const upperHero = UPPER_RAIN_SPECS.map(([ahead, right, sc]) => ({
    x: upperGate.archPos.x + ahead * upperGate.dirX + right * upperGate.rightX,
    z: upperGate.archPos.z + ahead * upperGate.dirZ + right * upperGate.rightZ,
    sc,
  })).filter((t) => !sites.inField(t.x, t.z) && crownHeight(t.x, t.z) >= 4);
  const lowerHero = lowerTrees.map(([entryFrame, s, t, sc]) => {
    const [x, z] = entryFrame.at(s, t);
    return { x, z, sc };
  });
  const allHero = [...upperHero, ...lowerHero];
  let canopiesMinMappedDist = Infinity;
  const canopiesMappedOverlaps = [];
  const canopiesSceneryDuplicates = [];
  for (const h of allHero) {
    for (const node of mappedNodes) {
      const { x: mx, z: mz } = node.observed;
      if (!Number.isFinite(mx) || !Number.isFinite(mz)) continue;
      const d = Math.hypot(h.x - mx, h.z - mz);
      if (d < canopiesMinMappedDist) canopiesMinMappedDist = d;
      if (d < DUPLICATE_GUARD_M) {
        canopiesMappedOverlaps.push({
          heroXZ: [round3(h.x), round3(h.z)],
          nearbyOsmId: node.osmId,
          nearbyNodeId: node.nodeId,
          distanceMeters: round3(d),
        });
      }
    }
    for (const st of sceneStems) {
      const d = Math.hypot(h.x - st.x, h.z - st.z);
      if (d < DUPLICATE_GUARD_M) {
        canopiesSceneryDuplicates.push({
          heroXZ: [round3(h.x), round3(h.z)],
          sceneryXZ: [round3(st.x), round3(st.z)],
          distanceMeters: round3(d),
        });
      }
    }
  }

  const shadeCoords = UPPER_COURTS_SPEC.shadeTrees.map(([u, v, height, crownRadius]) => {
    const [x, z] = UPPER_COURTS_SPEC.toXZ(u, v);
    return { u, v, x, z, height, crownRadius };
  });
  const upperCourtsMappedOverlaps = [];
  const upperCourtsSceneryDuplicates = [];
  const upperCourtsSiblingDuplicates = [];
  let ucMinMappedDist = Infinity;
  let ucMinSceneryDist = Infinity;
  let ucMinSiblingDist = Infinity;

  for (let i = 0; i < shadeCoords.length; i++) {
    const sh = shadeCoords[i];
    for (const node of mappedNodes) {
      const { x: mx, z: mz } = node.observed;
      if (!Number.isFinite(mx) || !Number.isFinite(mz)) continue;
      const d = Math.hypot(sh.x - mx, sh.z - mz);
      if (d < ucMinMappedDist) ucMinMappedDist = d;
      if (d < DUPLICATE_GUARD_M) {
        upperCourtsMappedOverlaps.push({
          shadeLocalUV: [sh.u, sh.v],
          shadeXZ: [round3(sh.x), round3(sh.z)],
          shadeCrownRadiusMeters: sh.crownRadius,
          shadeHeightMeters: sh.height,
          nearbyOsmId: node.osmId,
          nearbyNodeId: node.nodeId,
          nearbyObservedXZ: [mx, mz],
          distanceMeters: round3(d),
        });
      }
    }
    for (const st of sceneStems) {
      const d = Math.hypot(sh.x - st.x, sh.z - st.z);
      if (d < ucMinSceneryDist) ucMinSceneryDist = d;
      if (d < DUPLICATE_GUARD_M) {
        upperCourtsSceneryDuplicates.push({
          shadeLocalUV: [sh.u, sh.v],
          shadeXZ: [round3(sh.x), round3(sh.z)],
          sceneryXZ: [round3(st.x), round3(st.z)],
          distanceMeters: round3(d),
        });
      }
    }
    for (let j = i + 1; j < shadeCoords.length; j++) {
      const o = shadeCoords[j];
      const d = Math.hypot(sh.x - o.x, sh.z - o.z);
      if (d < ucMinSiblingDist) ucMinSiblingDist = d;
      if (d < DUPLICATE_GUARD_M) {
        upperCourtsSiblingDuplicates.push({
          aUV: [sh.u, sh.v],
          bUV: [o.u, o.v],
          distanceMeters: round3(d),
        });
      }
    }
  }

  return [
    {
      module: 'canopies.js',
      includedInSceneryCounts: false,
      category: 'hero_rain_trees',
      authoredPrimitiveCounts: {
        upperAvenueRainTrees: upperHero.length,
        lowerCampusRainTrees: lowerHero.length,
        total: allHero.length,
      },
      nearbyMappedNodeOverlaps: canopiesMappedOverlaps,
      nearbySceneryStemDuplicates: canopiesSceneryDuplicates,
      minDistanceToMappedNodeMeters: Number.isFinite(canopiesMinMappedDist) ? round3(canopiesMinMappedDist) : null,
      isFieldCensus: false,
      reason: 'Rendered by buildCanopies() as merged BufferGeometry groves; scenery.js Stage 0 pre-claims their footprint to avoid double-rendering.',
    },
    {
      module: 'upper-courts.js',
      includedInSceneryCounts: false,
      category: 'procedural_shade_trees',
      authoredPrimitiveCounts: {
        shadeTrees: UPPER_COURTS_SPEC.shadeTrees.length,
      },
      nearbyMappedNodeOverlaps: upperCourtsMappedOverlaps,
      nearbySceneryStemDuplicates: upperCourtsSceneryDuplicates,
      nearbySiblingDuplicates: upperCourtsSiblingDuplicates,
      minDistanceToMappedNodeMeters: Number.isFinite(ucMinMappedDist) ? round3(ucMinMappedDist) : null,
      minDistanceToSceneryStemMeters: Number.isFinite(ucMinSceneryDist) ? round3(ucMinSceneryDist) : null,
      minPairwiseSeparationMeters: Number.isFinite(ucMinSiblingDist) ? round3(ucMinSiblingDist) : null,
      isFieldCensus: false,
      reason: 'Rendered by buildUpperCourts() inside Upper courts structures mesh outside scenery.js; former [83.5, 40.0] duplicate near OSM 11886966223 removed and scenery.js Stage 0 guards all remaining shade trees within 6 m.',
    },
    {
      module: 'terraces.js',
      includedInSceneryCounts: false,
      category: 'ceremonial_palms_and_ornamentals',
      authoredPrimitiveCounts: {
        ceremonialFrontPalms: 10,
        outerAccentTrees: 8,
      },
      isFieldCensus: false,
      reason: 'Rendered by buildTerraces() inside Search for Truth and Upper Amphitheater mesh (plus sculpted amphitheater hedges).',
    },
    {
      module: 'animal-gate.js',
      includedInSceneryCounts: false,
      category: 'gateway_yard_palms',
      authoredPrimitiveCounts: {
        yardPalms: 2,
      },
      isFieldCensus: false,
      reason: 'Rendered by buildAnimalGate() as Animal Science gateway palms mesh outside scenery.js.',
    },
    {
      module: 'gateway.js',
      includedInSceneryCounts: false,
      category: 'gateway_ornamental_palms',
      authoredPrimitiveCounts: {
        upperGatePalms: 4,
      },
      isFieldCensus: false,
      reason: 'Rendered by buildGateway() inside the merged scenery:gate:planting mesh, so scenery.js stem counts omit them.',
    },
    {
      module: 'plantings.js',
      includedInSceneryCounts: false,
      category: 'building_garden_palms_and_crops',
      authoredPrimitiveCounts: {
        libraryGardenPalms: 4,
        libraryGardenShrubs: 5,
        riceTaggedParcels: 1,
      },
      isFieldCensus: false,
      reason: 'libraryGarden() is baked into learning.js VSU New Library geometry; viscaRice() renders rice crops in world.js (non-tree).',
    },
    {
      module: 'architectural_planters_hedges_and_crops',
      modules: [
        'gateway.js',
        'forecourts.js',
        'agronomy.js',
        'carabao-center.js',
        'horticulture.js',
        'kinetics.js',
        'district.js',
        'lodge-details.js',
        'flagships.js',
        'site-details.js',
      ],
      includedInSceneryCounts: false,
      category: 'non_tree_architectural_foliage_and_crops',
      authoredPrimitiveCounts: null,
      isFieldCensus: false,
      reason: 'Merged architectural planters, clipped hedges, ginger beds, and agricultural crops; not individual tree stems and not counted as a tree census.',
    },
  ];
}

export function buildTreeAudit({
  exactTrees: inputExactTrees,
  treePoints: inputTreePoints,
  referenceSurveyTrees = survey.trees,
} = {}) {
  const sceneryOpts = {};
  if (inputExactTrees !== undefined) sceneryOpts.exactTrees = inputExactTrees;
  if (inputTreePoints !== undefined) sceneryOpts.treePoints = inputTreePoints;

  const scene = new THREE.Scene();
  const scenery = buildScenery(scene, ground, sceneryOpts);
  scene.updateMatrixWorld(true);

  const { stems: sceneStems, byKind: sceneByKind } = extractSceneStems(scenery.group);
  const { inventory } = scenery;
  const surveyCmp = compareMappedWithSurvey(inventory.mappedNodes, referenceSurveyTrees);

  // Independent building mesh raycast verification for every mapped node.
  const bldgScene = new THREE.Scene();
  buildBuildings(bldgScene, ground);
  bldgScene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);

  const nodeById = new Map();
  for (const n of inventory.mappedNodes) {
    if (!nodeById.has(n.nodeId)) nodeById.set(n.nodeId, n);
  }

  const perNodeAudit = [];
  let renderedExact = 0;
  let quarantined = 0;
  let shifted = 0;
  let duplicateRendered = 0;
  let missing = 0;
  let maxFloat32OffsetMm = 0;
  let allRenderedWithinFloat32Tolerance = true;
  let zeroQuarantineReplacements = true;
  let zeroDoubleCountedMappedNodes = true;

  for (const node of inventory.mappedNodes) {
    const [mx, mz] = [node.observed.x, node.observed.z];
    const validXZ = Number.isFinite(mx) && Number.isFinite(mz);
    const expectedFloat32XZ = validXZ ? [Math.fround(mx), Math.fround(mz)] : null;
    const exactMatches = validXZ
      ? sceneStems.filter((s) => Math.hypot(s.x - mx, s.z - mz) <= EXACT_FLOAT32_TOL_M)
      : [];
    const guardMatches = validXZ
      ? sceneStems.filter((s) => Math.hypot(s.x - mx, s.z - mz) < node.protectionRadiusMeters)
      : [];
    const otherStems = validXZ
      ? sceneStems
        .filter((s) => Math.hypot(s.x - mx, s.z - mz) > EXACT_FLOAT32_TOL_M)
        .map((s) => ({
          x: round3(s.x),
          z: round3(s.z),
          stemKind: s.kind,
          distanceMeters: round3(Math.hypot(s.x - mx, s.z - mz)),
        }))
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
      : [];

    let roofHits = [];
    let roadCheck = null;
    if (validXZ) {
      const gy = ground(mx, mz);
      ray.set(new THREE.Vector3(mx, gy + 80, mz), down);
      roofHits = ray
        .intersectObjects(bldgScene.children, true)
        .map((h) => round3(h.point.y - gy));
      roadCheck = nearestRoadInfo(mx, mz);
    }

    const actualRenderedCount = exactMatches.length;
    const actualRenderedCountWithinGuard = guardMatches.length;
    let actualRenderedBase = null;
    let offsetMeters = null;
    let offsetMillimeters = null;
    let matchesFloat32Exact = null;

    if (actualRenderedCount > 0) {
      const s = exactMatches[0];
      const rawOffset = Math.hypot(s.x - mx, s.z - mz);
      offsetMeters = round6(rawOffset);
      offsetMillimeters = round4(rawOffset * 1000);
      matchesFloat32Exact = s.x === Math.fround(mx) && s.z === Math.fround(mz);
      if (rawOffset * 1000 > maxFloat32OffsetMm) maxFloat32OffsetMm = rawOffset * 1000;
      if (rawOffset > EXACT_FLOAT32_TOL_M || !matchesFloat32Exact) {
        allRenderedWithinFloat32Tolerance = false;
      }
      actualRenderedBase = {
        x: s.x,
        y: round3(s.y),
        z: s.z,
        stemKind: s.kind,
        heightMeters: node.heightMeters,
        crownRadiusMeters: node.crownRadiusMeters,
      };
    }

    if (node.status === 'rendered') {
      if (actualRenderedCount === 1 && offsetMeters <= EXACT_FLOAT32_TOL_M) renderedExact++;
      else if (actualRenderedCount > 1) duplicateRendered++;
      else missing++;
      if (actualRenderedCountWithinGuard !== 1) zeroDoubleCountedMappedNodes = false;
    } else {
      quarantined++;
      const orig = node.conflict?.duplicateOfNodeId ? nodeById.get(node.conflict.duplicateOfNodeId) : null;
      const isDuplicateOfRendered =
        node.conflict?.reason === 'duplicate_source_node' && orig?.status === 'rendered';
      const expectedNear = isDuplicateOfRendered ? 1 : 0;
      if (actualRenderedCount > expectedNear) duplicateRendered++;
      if (actualRenderedCountWithinGuard > expectedNear) {
        zeroQuarantineReplacements = false;
        shifted++;
      }
    }

    const surveyMatch = surveyCmp.matchByNodeId.get(node.nodeId) || null;
    perNodeAudit.push({
      index: node.index,
      osmId: node.osmId,
      nodeId: node.nodeId,
      source: node.source,
      lat: node.lat,
      lon: node.lon,
      observedXZ: [mx, mz],
      expectedFloat32XZ,
      matchedSurveyXZ: surveyMatch ? surveyMatch.surveyXZ : null,
      surveyDeltaMeters: surveyMatch ? surveyMatch.deltaMeters : null,
      observedGroundY: node.groundY,
      chmHeight: node.chmHeight,
      status: node.status,
      actualRenderedCount,
      actualRenderedCountWithinGuard,
      actualRenderedBase,
      offsetMeters,
      offsetMillimeters,
      matchesFloat32Exact,
      protectionRadiusMeters: node.protectionRadiusMeters,
      nearestOtherRenderedStem: otherStems[0] || null,
      independentGeometryCheck: validXZ
        ? {
          actualBuildingRoofHit: roofHits.length > 0,
          roofHitHeightsAboveGround: roofHits,
          ...roadCheck,
        }
        : null,
      conflict: node.conflict,
    });
  }

  const excludedModules = buildExcludedModulesReport(inventory.mappedNodes, sceneStems);
  const ucExcluded = excludedModules.find((m) => m.module === 'upper-courts.js');
  const canopiesExcluded = excludedModules.find((m) => m.module === 'canopies.js');
  const zeroUpperCourtsMappedOverlapsWithin6m = ucExcluded.nearbyMappedNodeOverlaps.length === 0;
  const zeroUpperCourtsSceneryDuplicatesWithin6m =
    ucExcluded.nearbySceneryStemDuplicates.length === 0 && ucExcluded.nearbySiblingDuplicates.length === 0;
  const zeroCanopiesDuplicatesWithin6m =
    canopiesExcluded.nearbyMappedNodeOverlaps.length === 0
    && canopiesExcluded.nearbySceneryStemDuplicates.length === 0;

  const { counts } = inventory;
  const provenanceSum =
    counts.mappedNodes.rendered
    + counts.estimatedRows.rendered
    + counts.namedPlantings.rendered
    + counts.canopyInferred.rendered;
  const ledgerMatchesSceneInstancedMeshes =
    inventory.stems.length === sceneStems.length
    && counts.renderedStemsTotal === sceneStems.length
    && (scenery.stats.instances.trunk || 0) === sceneByKind.trunk
    && (scenery.stats.instances.rain || 0) === sceneByKind.rain
    && (scenery.stats.instances.palmTrunkA || 0) === sceneByKind.palmTrunkA
    && (scenery.stats.instances.palmTrunkB || 0) === sceneByKind.palmTrunkB;
  const provenancePartitionExact = provenanceSum === counts.renderedStemsTotal;
  const allLegalMappedNodesExactOnce =
    renderedExact === counts.mappedNodes.rendered
    && duplicateRendered === 0
    && missing === 0;

  const conflicts = perNodeAudit
    .filter((n) => n.status === 'quarantined')
    .map((n) => {
      const orig = n.conflict?.duplicateOfNodeId ? nodeById.get(n.conflict.duplicateOfNodeId) : null;
      const expectedNear = n.conflict?.reason === 'duplicate_source_node' && orig?.status === 'rendered' ? 1 : 0;
      return {
        index: n.index,
        osmId: n.osmId,
        nodeId: n.nodeId,
        lat: n.lat,
        lon: n.lon,
        observedXZ: n.observedXZ,
        matchedSurveyXZ: n.matchedSurveyXZ,
        surveyDeltaMeters: n.surveyDeltaMeters,
        reason: n.conflict?.reason || 'unknown_conflict',
        conflict: n.conflict,
        independentGeometryCheck: n.independentGeometryCheck,
        shifted: false,
        replaced: n.actualRenderedCountWithinGuard > expectedNear,
        actualRenderedCount: n.actualRenderedCount,
        actualRenderedCountWithinGuard: n.actualRenderedCountWithinGuard,
        protectionRadiusMeters: n.protectionRadiusMeters,
      };
    });

  const { matchByNodeId: _drop, ...surveyComparisonReport } = surveyCmp;
  const report = {
    schemaVersion: 'visca-tree-audit-v1',
    scope: 'visca-play/scenery.js instanced tree stems audited against tree-points.js (live OSM natural=tree), survey.js (location bijection & tree rows), crowns.js, and upper-courts.js',
    sourceMeta: {
      treePointsModule: './tree-points.js',
      attribution: treePointsMeta.attribution,
      extractedDate: treePointsMeta.extractedDate,
      inputSha256: treePointsMeta.inputSha256,
      exactPointsCount: treePoints.length,
      exactTuplesCount: exactTrees.length,
    },
    censusDisclaimer:
      'Observed individual trunk coordinates come only from tree-points.js (OSM natural=tree; cross-checked against survey.js:trees by location bijection). Estimated rows, named plantings, upper-courts shade trees, canopy-inferred stems, and excluded modules are model estimates or authored meshes, not a field tree census.',
    summary: {
      mappedNodes: {
        sourceTotal: inventory.mappedNodes.length,
        renderedExact,
        quarantined,
        shifted,
        duplicateRendered,
        missing,
        maxFloat32OffsetMillimeters: round4(maxFloat32OffsetMm),
        float32ToleranceMillimeters: round4(EXACT_FLOAT32_TOL_M * 1000),
      },
      provenanceCounts: {
        mappedNodes: counts.mappedNodes.rendered,
        estimatedRows: counts.estimatedRows.rendered,
        namedPlantings: counts.namedPlantings.rendered,
        canopyInferred: counts.canopyInferred.rendered,
        renderedStemsTotal: counts.renderedStemsTotal,
        actualSceneInstancedStemsTotal: sceneStems.length,
      },
      estimatedTotals: {
        estimatedRowStems: counts.estimatedRows.rendered,
        namedPlantingStems: counts.namedPlantings.rendered,
        canopyInferredStems: counts.canopyInferred.rendered,
        canopyInferredBreakdown: {
          photoGuided: counts.canopyInferred.photoGuided,
          chmPeaks: counts.canopyInferred.chmPeaks,
          chmRecovery: counts.canopyInferred.chmRecovery,
        },
        totalNonObservedStems:
          counts.estimatedRows.rendered
          + counts.namedPlantings.rendered
          + counts.canopyInferred.rendered,
        isFieldCensus: false,
      },
      stemKinds: sceneByKind,
      nonTreeUnderstory: counts.nonTreeUnderstory,
      integrityChecks: {
        ledgerMatchesSceneInstancedMeshes,
        provenancePartitionExact,
        allLegalMappedNodesExactOnce,
        allRenderedWithinFloat32Tolerance,
        zeroShiftedMappedNodes: shifted === 0,
        zeroQuarantineReplacements,
        zeroDoubleCountedMappedNodes,
        zeroUpperCourtsMappedOverlapsWithin6m,
        zeroUpperCourtsSceneryDuplicatesWithin6m,
        zeroCanopiesDuplicatesWithin6m,
      },
    },
    surveyComparison: surveyComparisonReport,
    perNodeAudit,
    conflicts,
    estimatedRows: {
      sourcePolylines: survey.rows.length,
      totalEstimatedStems: counts.estimatedRows.rendered,
      isEstimate: true,
      rows: inventory.estimatedRows,
    },
    namedPlantings: {
      totalRenderedStems: counts.namedPlantings.rendered,
      bySite: counts.namedPlantings.bySite,
      isCuratedEstimate: true,
    },
    canopyInferred: {
      totalRenderedStems: counts.canopyInferred.rendered,
      photoGuided: counts.canopyInferred.photoGuided,
      chmPeaks: counts.canopyInferred.chmPeaks,
      chmRecovery: counts.canopyInferred.chmRecovery,
      isEstimate: true,
      note: 'Derived from 5 m Meta/WRI CHM aggregate (crowns.js); not surveyed trunk coordinates.',
    },
    excludedModules,
  };

  scenery.dispose();
  bldgScene.traverse((o) => {
    o.geometry?.dispose?.();
    o.material?.dispose?.();
  });

  return report;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let outPath = null;
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--out' && process.argv[i + 1]) {
      outPath = process.argv[++i];
    }
  }
  const report = buildTreeAudit();
  for (const [k, ok] of Object.entries(report.summary.integrityChecks)) {
    assert.equal(ok, true, `integrity check failed: ${k}`);
  }
  assert.equal(report.surveyComparison.ok, true, 'surveyComparison bijection failed');
  assert.equal(report.surveyComparison.matchesStoredSummary, true, 'surveyComparison drifted from tree-points.js');
  const json = JSON.stringify(report, null, 2) + '\n';
  if (outPath) {
    mkdirSync(dirname(resolve(outPath)), { recursive: true });
    writeFileSync(resolve(outPath), json);
  } else {
    process.stdout.write(json);
  }
}
