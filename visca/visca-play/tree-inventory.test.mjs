import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  exactTrees,
  surveyComparison as storedSurveyComparison,
  treePoints,
  treePointsMeta,
} from './tree-points.js';
import { trees as surveyTrees, rows as surveyRows } from './survey.js';
import {
  DUPLICATE_GUARD_M,
  EXACT_FLOAT32_TOL_M,
  buildTreeAudit,
  compareMappedWithSurvey,
} from './tree-inventory.mjs';

const cliPath = fileURLToPath(new URL('./tree-inventory.mjs', import.meta.url));
const audit = buildTreeAudit();

test('identity: every legal tree-points.js OSM node renders once within Float32 0.1mm, linked by OSM ID and raw lat/lon', () => {
  assert.equal(audit.schemaVersion, 'visca-tree-audit-v1');
  assert.equal(audit.sourceMeta.inputSha256, treePointsMeta.inputSha256);
  assert.equal(audit.sourceMeta.exactPointsCount, treePoints.length);
  assert.equal(audit.sourceMeta.exactTuplesCount, exactTrees.length);
  assert.equal(audit.perNodeAudit.length, treePoints.length);
  assert.equal(audit.summary.mappedNodes.sourceTotal, 12);
  assert.equal(audit.summary.mappedNodes.renderedExact, 10);
  assert.equal(audit.summary.mappedNodes.quarantined, 2);
  assert.equal(audit.summary.mappedNodes.shifted, 0);
  assert.equal(audit.summary.mappedNodes.duplicateRendered, 0);
  assert.equal(audit.summary.mappedNodes.missing, 0);
  assert.equal(audit.summary.mappedNodes.float32ToleranceMillimeters, 0.1);
  assert.ok(audit.summary.mappedNodes.maxFloat32OffsetMillimeters <= 0.1);

  const byOsmId = new Map(audit.perNodeAudit.map((n) => [n.osmId, n]));
  assert.equal(byOsmId.size, treePoints.length);

  for (const pt of treePoints) {
    const node = byOsmId.get(pt.id);
    assert.ok(node, `audit contains OSM node ${pt.id}`);
    assert.equal(node.nodeId, `osm-node-${pt.id}`);
    assert.equal(node.source, 'tree-points.js');
    assert.equal(node.lat, pt.lat);
    assert.equal(node.lon, pt.lon);
    assert.deepEqual(node.observedXZ, [pt.x, pt.z]);
    assert.deepEqual(node.expectedFloat32XZ, [Math.fround(pt.x), Math.fround(pt.z)]);
    assert.ok(Array.isArray(node.matchedSurveyXZ), `${node.nodeId} matched survey.js point by location`);
    assert.ok(node.surveyDeltaMeters <= Math.SQRT2 * 0.05 + 1e-6);

    if (node.status === 'rendered') {
      assert.equal(node.actualRenderedCount, 1, `${node.nodeId} rendered count`);
      assert.equal(node.actualRenderedCountWithinGuard, 1, `${node.nodeId} protected from double-counting`);
      assert.ok(node.actualRenderedBase, `${node.nodeId} has actual rendered base`);
      assert.ok(node.offsetMeters <= EXACT_FLOAT32_TOL_M, `${node.nodeId} offset ${node.offsetMeters}m`);
      assert.ok(node.offsetMillimeters <= 0.1, `${node.nodeId} offset ${node.offsetMillimeters}mm`);
      assert.equal(node.matchesFloat32Exact, true);
      assert.equal(node.actualRenderedBase.x, Math.fround(pt.x));
      assert.equal(node.actualRenderedBase.z, Math.fround(pt.z));
      assert.ok(node.protectionRadiusMeters >= DUPLICATE_GUARD_M);
      assert.equal(node.conflict, null);
    } else {
      assert.equal(node.status, 'quarantined');
      assert.equal(node.actualRenderedCount, 0);
      assert.equal(node.actualRenderedCountWithinGuard, 0);
      assert.equal(node.actualRenderedBase, null);
      assert.equal(node.offsetMeters, null);
      assert.equal(node.offsetMillimeters, null);
      assert.equal(node.matchesFloat32Exact, null);
    }
  }
});

test('survey comparison & order independence: permuted exactTrees, treePoints, and survey.js yield identical audit results', () => {
  const cmp = audit.surveyComparison;
  assert.equal(cmp.ok, true);
  assert.equal(cmp.matchesStoredSummary, true);
  assert.equal(cmp.method, 'location-bijection');
  assert.equal(cmp.surveyCount, 12);
  assert.equal(cmp.exactCount, 12);
  assert.equal(cmp.matchedCount, 12);
  assert.equal(cmp.missingCount, 0);
  assert.equal(cmp.unmatchedExactCount, 0);
  assert.equal(cmp.duplicateCount, 0);
  assert.equal(cmp.ambiguousCount, 0);
  assert.deepEqual(cmp.exactCentroid, storedSurveyComparison.exactCentroid);
  assert.deepEqual(cmp.surveyCentroid, storedSurveyComparison.surveyCentroid);
  assert.deepEqual(cmp.centroidDelta, storedSurveyComparison.centroidDelta);
  assert.deepEqual(cmp.maxPointDelta, storedSurveyComparison.maxPointDelta);

  const shuffledExact = [
    exactTrees[11], exactTrees[3], exactTrees[7], exactTrees[0],
    exactTrees[9], exactTrees[2], exactTrees[6], exactTrees[1],
    exactTrees[10], exactTrees[4], exactTrees[8], exactTrees[5],
  ];
  const rotatedPoints = [...treePoints.slice(4), ...treePoints.slice(0, 4)];
  const reversedSurvey = [...surveyTrees].reverse();

  const permutedAudit = buildTreeAudit({
    exactTrees: shuffledExact,
    treePoints: rotatedPoints,
    referenceSurveyTrees: reversedSurvey,
  });
  assert.deepEqual(permutedAudit, audit);

  // Verify location bijection guards reject missing and drifted points.
  const missing = compareMappedWithSurvey(audit.perNodeAudit.slice(0, 11).map((n) => ({
    nodeId: n.nodeId, osmId: n.osmId, observed: { x: n.observedXZ[0], z: n.observedXZ[1] },
  })), surveyTrees);
  assert.equal(missing.ok, false);
  assert.equal(missing.missingCount, 1);

  const drifted = compareMappedWithSurvey(audit.perNodeAudit.map((n, i) => ({
    nodeId: n.nodeId,
    osmId: n.osmId,
    observed: { x: n.observedXZ[0] + (i === 0 ? 0.25 : 0), z: n.observedXZ[1] },
  })), surveyTrees);
  assert.equal(drifted.ok, false);
  assert.equal(drifted.missingCount, 1);
  assert.equal(drifted.unmatchedExactCount, 1);
});

test('exclusions: roof/road conflicts quarantined without relocation, upper-courts 4.05m duplicate and <6m scenery duplicates eliminated', () => {
  assert.equal(audit.conflicts.length, 2);

  const roof = audit.conflicts.find((c) => c.osmId === 11886966218);
  assert.ok(roof, 'OSM 11886966218 quarantined for roof conflict');
  assert.equal(roof.nodeId, 'osm-node-11886966218');
  assert.equal(roof.lat, 10.7423828);
  assert.equal(roof.lon, 124.7986142);
  assert.deepEqual(roof.observedXZ, [treePoints[3].x, treePoints[3].z]);
  assert.equal(roof.reason, 'building_roof_conflict');
  assert.equal(roof.conflict.buildingId, 'b-191786984');
  assert.equal(roof.conflict.insideFootprint, true);
  assert.equal(roof.independentGeometryCheck.actualBuildingRoofHit, true);
  assert.equal(roof.shifted, false);
  assert.equal(roof.replaced, false);
  assert.equal(roof.actualRenderedCount, 0);
  assert.equal(roof.actualRenderedCountWithinGuard, 0);

  const road = audit.conflicts.find((c) => c.osmId === 11886966224);
  assert.ok(road, 'OSM 11886966224 quarantined for road conflict');
  assert.equal(road.nodeId, 'osm-node-11886966224');
  assert.equal(road.lat, 10.7427813);
  assert.equal(road.lon, 124.796686);
  assert.deepEqual(road.observedXZ, [treePoints[9].x, treePoints[9].z]);
  assert.equal(road.reason, 'road_pavement_conflict');
  assert.equal(road.conflict.roadId, 'sm-528-17');
  assert.equal(road.independentGeometryCheck.onRoadPavement, true);
  assert.equal(road.shifted, false);
  assert.equal(road.replaced, false);
  assert.equal(road.actualRenderedCount, 0);
  assert.equal(road.actualRenderedCountWithinGuard, 0);

  const excludedByName = new Map(audit.excludedModules.map((m) => [m.module, m]));
  for (const mod of [
    'canopies.js',
    'upper-courts.js',
    'terraces.js',
    'animal-gate.js',
    'plantings.js',
    'architectural_planters_hedges_and_crops',
  ]) {
    const item = excludedByName.get(mod);
    assert.ok(item, `excluded module documented: ${mod}`);
    assert.equal(item.includedInSceneryCounts, false);
    assert.equal(item.isFieldCensus, false);
  }
  const uc = excludedByName.get('upper-courts.js');
  assert.equal(uc.authoredPrimitiveCounts.shadeTrees, 9);
  assert.deepEqual(uc.nearbyMappedNodeOverlaps, []);
  assert.deepEqual(uc.nearbySceneryStemDuplicates, []);
  assert.deepEqual(uc.nearbySiblingDuplicates, []);
  assert.ok(uc.minDistanceToMappedNodeMeters >= DUPLICATE_GUARD_M);
  assert.ok(uc.minDistanceToSceneryStemMeters >= DUPLICATE_GUARD_M);
  assert.ok(uc.minPairwiseSeparationMeters >= DUPLICATE_GUARD_M);

  const canopies = excludedByName.get('canopies.js');
  assert.deepEqual(canopies.nearbyMappedNodeOverlaps, []);
  assert.deepEqual(canopies.nearbySceneryStemDuplicates, []);
  assert.ok(canopies.minDistanceToMappedNodeMeters >= DUPLICATE_GUARD_M);
});

test('provenance separation: disjoint exact counts partition actual rendered stems with no invented census', () => {
  const { provenanceCounts, estimatedTotals, stemKinds, integrityChecks } = audit.summary;
  for (const [k, v] of Object.entries(integrityChecks)) {
    assert.equal(v, true, `integrity check ${k}`);
  }
  assert.equal(
    provenanceCounts.mappedNodes
      + provenanceCounts.estimatedRows
      + provenanceCounts.namedPlantings
      + provenanceCounts.canopyInferred,
    provenanceCounts.renderedStemsTotal,
  );
  assert.equal(provenanceCounts.renderedStemsTotal, provenanceCounts.actualSceneInstancedStemsTotal);
  assert.equal(
    stemKinds.trunk + stemKinds.rain + stemKinds.palmTrunkA + stemKinds.palmTrunkB,
    provenanceCounts.actualSceneInstancedStemsTotal,
  );
  assert.equal(
    estimatedTotals.canopyInferredBreakdown.photoGuided
      + estimatedTotals.canopyInferredBreakdown.chmPeaks
      + estimatedTotals.canopyInferredBreakdown.chmRecovery,
    provenanceCounts.canopyInferred,
  );
  const namedSiteSum = Object.values(audit.namedPlantings.bySite).reduce((a, b) => a + b, 0);
  assert.equal(namedSiteSum, provenanceCounts.namedPlantings);
  assert.equal(audit.estimatedRows.sourcePolylines, surveyRows.length);
  assert.equal(
    audit.estimatedRows.rows.reduce((s, r) => s + r.estimatedStemCount, 0),
    provenanceCounts.estimatedRows,
  );
  assert.equal(estimatedTotals.isFieldCensus, false);
  assert.equal(audit.estimatedRows.isEstimate, true);
  assert.equal(audit.canopyInferred.isEstimate, true);
  assert.match(audit.censusDisclaimer, /tree-points\.js/);
  assert.match(audit.censusDisclaimer, /not a field tree census/i);
});

test('regression: synthetic duplicates, roof, eave, road, and CHM-peak nodes enforce 1:1 identity and quarantine rules', () => {
  const legalA = treePoints[0];     // OSM 11886966215
  const roofNode = treePoints[3];   // OSM 11886966218 (inside b-191786984)
  const chmPeak = treePoints[5];    // OSM 11886966220 (adjacent to high CHM)
  const roadNode = treePoints[9];   // OSM 11886966224 (on sm-528-17)
  const eaveNode = {
    id: 99999999991,
    lat: 10.7424572,
    lon: 124.7986028,
    x: 728.7,
    z: 212.6041, // 0.35 m outside b-191786984 west wall, under 0.55 m roof eave
  };
  const dupCoordDifferentId = {
    ...legalA,
    id: 99999999998,
  };

  const synth = buildTreeAudit({
    treePoints: [
      roadNode,
      eaveNode,
      dupCoordDifferentId,
      legalA,
      { ...legalA },
      roofNode,
      chmPeak,
    ],
  });
  assert.equal(synth.summary.mappedNodes.sourceTotal, 7);
  assert.equal(synth.summary.mappedNodes.renderedExact, 2);
  assert.equal(synth.summary.mappedNodes.quarantined, 5);

  const byId = (id) => synth.perNodeAudit.filter((n) => n.osmId === id);
  const [firstA, dupIdA] = byId(legalA.id);
  assert.equal(firstA.status, 'rendered');
  assert.equal(firstA.actualRenderedCount, 1);
  assert.equal(firstA.actualRenderedCountWithinGuard, 1);
  assert.equal(firstA.matchesFloat32Exact, true);
  assert.equal(dupIdA.status, 'quarantined');
  assert.equal(dupIdA.conflict.reason, 'duplicate_source_node');
  assert.equal(dupIdA.conflict.duplicateBy, 'osm_id');
  assert.equal(dupIdA.conflict.duplicateOfOsmId, legalA.id);

  const [dupLoc] = byId(dupCoordDifferentId.id);
  assert.equal(dupLoc.status, 'quarantined');
  assert.equal(dupLoc.conflict.reason, 'duplicate_source_node');
  assert.equal(dupLoc.conflict.duplicateBy, 'coordinates');
  assert.equal(dupLoc.conflict.duplicateOfOsmId, legalA.id);

  const [roof] = byId(roofNode.id);
  assert.equal(roof.status, 'quarantined');
  assert.equal(roof.conflict.reason, 'building_roof_conflict');
  assert.equal(roof.actualRenderedCountWithinGuard, 0);

  const [eave] = byId(eaveNode.id);
  assert.equal(eave.status, 'quarantined');
  assert.equal(eave.conflict.reason, 'building_eave_conflict');
  assert.equal(eave.conflict.buildingId, 'b-191786984');
  assert.equal(eave.conflict.insideFootprint, false);
  assert.equal(eave.actualRenderedCountWithinGuard, 0);

  const [road] = byId(roadNode.id);
  assert.equal(road.status, 'quarantined');
  assert.equal(road.conflict.reason, 'road_pavement_conflict');
  assert.equal(road.actualRenderedCountWithinGuard, 0);

  const [peak] = byId(chmPeak.id);
  assert.equal(peak.status, 'rendered');
  assert.equal(peak.actualRenderedCountWithinGuard, 1);
  assert.equal(peak.matchesFloat32Exact, true);

  for (const [k, ok] of Object.entries(synth.summary.integrityChecks)) {
    assert.equal(ok, true, `synthetic integrity check ${k}`);
  }
});

test('reproducibility: offline audit CLI outputs byte-for-byte deterministic JSON and supports --out', () => {
  const out1 = execFileSync(process.execPath, [cliPath], { encoding: 'utf8' });
  const out2 = execFileSync(process.execPath, [cliPath], { encoding: 'utf8' });
  assert.equal(out1, out2);
  assert.deepEqual(JSON.parse(out1), audit);

  const dir = mkdtempSync(join(tmpdir(), 'visca-tree-audit-'));
  try {
    const file = join(dir, 'audit.json');
    execFileSync(process.execPath, [cliPath, '--out', file], { encoding: 'utf8' });
    const written = readFileSync(file, 'utf8');
    assert.equal(written, out1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
