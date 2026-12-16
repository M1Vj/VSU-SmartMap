import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { VSU_ORIGIN } from '../campus-3d-command/vsu_campus_data.js';
import { trees as surveyTrees } from './survey.js';
import {
  exactTrees,
  surveyComparison,
  treePoints,
  treePointsMeta,
} from './tree-points.js';
import {
  ROOT_FILTERED_OSM_EXTRACT,
  TREE_POINTS_ATTRIBUTION,
  TREE_POINTS_BBOX,
  TREE_POINTS_SOURCE_URL,
  buildTreePointsData,
  compareTreesByLocation,
  computeCentroid,
  extractOsmTreeNodes,
  formatTreePointsModule,
  normalizeTreeNodes,
  projectTreePoint,
  roundSurveyCoord,
} from './sample-tree-points.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GENERATOR_PATH = path.join(HERE, 'sample-tree-points.mjs');
const TREE_POINTS_PATH = path.join(HERE, 'tree-points.js');
const SURVEY_PATH = path.join(HERE, 'survey.js');

const EXPECTED_ROOT_NODES = [
  [11886966215, 10.7421705, 124.7984865],
  [11886966216, 10.7422476, 124.7985738],
  [11886966217, 10.7423007, 124.7986323],
  [11886966218, 10.7423828, 124.7986142],
  [11886966219, 10.7419515, 124.7988623],
  [11886966220, 10.7423641, 124.7983918],
  [11886966221, 10.7425502, 124.7969377],
  [11886966222, 10.7426796, 124.7969327],
  [11886966223, 10.7425556, 124.7967449],
  [11886966224, 10.7427813, 124.796686],
  [11886966225, 10.7440624, 124.7984456],
  [12968634357, 10.7440503, 124.7917018],
];

const EXPECTED_SHA256 =
  'df4364cc0c14962dafd4897e34e9861ecc346a6bf818ea0bdc22de31b9060c47';

const surveySnapshotBefore = readFileSync(SURVEY_PATH, 'utf8');

test('tree-points.js retains OSM ODbL attribution, provenance, and frozen exports', () => {
  const sourceText = readFileSync(TREE_POINTS_PATH, 'utf8');
  assert.match(sourceText, /© OpenStreetMap contributors, ODbL/);
  assert.match(sourceText, /https:\/\/www\.openstreetmap\.org\/copyright/);
  assert.match(
    sourceText,
    /map\.json\?bbox=124\.7845,10\.7378,124\.8064,10\.7511/,
  );
  assert.match(sourceText, /2026-12-16/);
  assert.ok(sourceText.includes(EXPECTED_SHA256));
  // Browser-safe data module: zero Node built-in imports.
  assert.doesNotMatch(sourceText, /node:/);

  assert.equal(treePointsMeta.attribution, TREE_POINTS_ATTRIBUTION);
  assert.equal(treePointsMeta.source, TREE_POINTS_SOURCE_URL);
  assert.equal(treePointsMeta.extractedDate, '2026-12-16');
  assert.equal(treePointsMeta.inputSha256, EXPECTED_SHA256);
  assert.deepEqual([...treePointsMeta.bbox], [...TREE_POINTS_BBOX]);
  assert.deepEqual({ ...treePointsMeta.origin }, { ...VSU_ORIGIN });
  assert.equal(treePointsMeta.count, 12);

  assert.equal(Object.isFrozen(treePointsMeta), true);
  assert.equal(Object.isFrozen(treePointsMeta.bbox), true);
  assert.equal(Object.isFrozen(treePointsMeta.origin), true);
  assert.equal(Object.isFrozen(surveyComparison), true);
  assert.equal(Object.isFrozen(treePoints), true);
  assert.equal(Object.isFrozen(exactTrees), true);
  for (const pt of treePoints) assert.equal(Object.isFrozen(pt), true);
  for (const pair of exactTrees) assert.equal(Object.isFrozen(pair), true);
});

test('treePoints preserves all 12 OSM IDs, lat/lon, and exact VSU_ORIGIN XZ projections', () => {
  assert.equal(treePoints.length, 12);
  assert.equal(surveyTrees.length, 12);

  const [minLon, minLat, maxLon, maxLat] = TREE_POINTS_BBOX;
  const seenIds = new Set();
  for (let i = 0; i < EXPECTED_ROOT_NODES.length; i++) {
    const [expectedId, expectedLat, expectedLon] = EXPECTED_ROOT_NODES[i];
    const record = treePoints[i];
    assert.equal(record.id, expectedId);
    assert.equal(record.lat, expectedLat);
    assert.equal(record.lon, expectedLon);
    assert.equal(Number.isSafeInteger(record.id) && record.id > 0, true);
    assert.equal(seenIds.has(record.id), false);
    seenIds.add(record.id);
    if (i > 0) assert.ok(record.id > treePoints[i - 1].id);

    assert.ok(record.lat >= minLat && record.lat <= maxLat);
    assert.ok(record.lon >= minLon && record.lon <= maxLon);

    const exactX = (record.lon - VSU_ORIGIN.lon) * VSU_ORIGIN.metersPerLon;
    const exactZ = (VSU_ORIGIN.lat - record.lat) * VSU_ORIGIN.metersPerLat;
    assert.equal(record.x, exactX);
    assert.equal(record.z, exactZ);
    // Retains full floating-point precision rather than 0.1 m survey rounding.
    assert.notEqual(record.x, roundSurveyCoord(record.x));
    assert.notEqual(record.z, roundSurveyCoord(record.z));
  }
});

test('exactTrees exposes [x,z] tuple arrays (not objects) synchronized with treePoints for scenery', () => {
  assert.equal(Array.isArray(exactTrees), true);
  assert.equal(exactTrees.length, treePoints.length);

  let iterated = 0;
  for (const [mx, mz] of exactTrees) {
    const entry = exactTrees[iterated];
    const record = treePoints[iterated];
    assert.equal(Array.isArray(entry), true);
    assert.equal(entry.length, 2);
    assert.equal('x' in entry || 'z' in entry || 'id' in entry, false);
    assert.equal(typeof mx, 'number');
    assert.equal(typeof mz, 'number');
    assert.equal(Number.isFinite(mx), true);
    assert.equal(Number.isFinite(mz), true);
    assert.equal(mx, record.x);
    assert.equal(mz, record.z);
    iterated++;
  }
  assert.equal(iterated, 12);
});

test('location comparison matches all 12 survey.js records independent of order and verifies centroids', () => {
  const baseline = compareTreesByLocation(treePoints, surveyTrees);
  assert.equal(baseline.ok, true);
  assert.equal(baseline.method, 'location-bijection');
  assert.equal(baseline.surveyCount, 12);
  assert.equal(baseline.exactCount, 12);
  assert.equal(baseline.matchedCount, 12);
  assert.equal(baseline.missingCount, 0);
  assert.equal(baseline.unmatchedExactCount, 0);
  assert.equal(baseline.duplicateCount, 0);
  assert.equal(baseline.ambiguousCount, 0);
  assert.ok(baseline.maxPointDelta.dx <= 0.05);
  assert.ok(baseline.maxPointDelta.dz <= 0.05);
  assert.ok(baseline.maxPointDelta.distance <= Math.SQRT2 * 0.05);
  assert.ok(baseline.centroidDelta.distance < 0.02);
  assert.ok(baseline.minPairwiseSeparation > 8.5);

  // Stored surveyComparison matches live comparison against untouched survey.js.
  const { ok: _ok, matches: _matches, ...liveSummary } = baseline;
  assert.deepEqual(surveyComparison, liveSummary);

  // Order-independence: reverse, rotate, and interleaved permutations of both inputs.
  const reversedSurvey = [...surveyTrees].reverse();
  const rotatedSurvey = [...surveyTrees.slice(5), ...surveyTrees.slice(0, 5)];
  const shuffledExact = [
    treePoints[11],
    treePoints[3],
    treePoints[7],
    treePoints[0],
    treePoints[9],
    treePoints[2],
    treePoints[6],
    treePoints[1],
    treePoints[10],
    treePoints[4],
    treePoints[8],
    treePoints[5],
  ];
  const shuffledSurvey = [
    surveyTrees[4],
    surveyTrees[11],
    surveyTrees[1],
    surveyTrees[8],
    surveyTrees[0],
    surveyTrees[6],
    surveyTrees[10],
    surveyTrees[2],
    surveyTrees[9],
    surveyTrees[3],
    surveyTrees[7],
    surveyTrees[5],
  ];

  const baselineById = new Map(
    baseline.matches.map((m) => [m.id, m.survey]),
  );

  for (const [exactOrder, surveyOrder] of [
    [treePoints, reversedSurvey],
    [treePoints, rotatedSurvey],
    [shuffledExact, surveyTrees],
    [shuffledExact, shuffledSurvey],
  ]) {
    const res = compareTreesByLocation(exactOrder, surveyOrder);
    assert.equal(res.ok, true);
    assert.equal(res.matchedCount, 12);
    assert.equal(res.missingCount, 0);
    assert.equal(res.duplicateCount, 0);
    assert.equal(res.ambiguousCount, 0);
    assert.deepEqual(res.exactCentroid, baseline.exactCentroid);
    assert.deepEqual(res.surveyCentroid, baseline.surveyCentroid);
    assert.deepEqual(res.centroidDelta, baseline.centroidDelta);
    assert.deepEqual(res.maxPointDelta, baseline.maxPointDelta);
    assert.equal(res.minPairwiseSeparation, baseline.minPairwiseSeparation);
    const matchedById = new Map(res.matches.map((m) => [m.id, m.survey]));
    assert.deepEqual(matchedById, baselineById);
  }

  // Centroids match independent calculation from exactTrees and surveyTrees.
  assert.deepEqual(computeCentroid(exactTrees), surveyComparison.exactCentroid);
  assert.deepEqual(computeCentroid(surveyTrees), surveyComparison.surveyCentroid);
});

test('guards reject missing trees, extra trees, duplicates, shifts, and index ambiguity', () => {
  // Missing one tree.
  const missingOne = compareTreesByLocation(treePoints.slice(0, 11), surveyTrees);
  assert.equal(missingOne.ok, false);
  assert.equal(missingOne.missingCount, 1);
  assert.equal(missingOne.matchedCount, 11);
  assert.throws(
    () => buildTreePointsData({ nodes: ROOT_FILTERED_OSM_EXTRACT.nodes.slice(0, 11) }),
    /Location comparison against survey\.js failed/,
  );

  // Extra tree outside survey.js.
  const extraNode = [99999999999, 10.743, 124.795];
  const withExtra = compareTreesByLocation(
    [...treePoints, projectTreePoint(extraNode)],
    surveyTrees,
  );
  assert.equal(withExtra.ok, false);
  assert.equal(withExtra.unmatchedExactCount, 1);
  assert.throws(
    () => buildTreePointsData({ nodes: [...ROOT_FILTERED_OSM_EXTRACT.nodes, extraNode] }),
    /Location comparison against survey\.js failed/,
  );

  // Duplicate OSM node ID.
  assert.throws(
    () =>
      normalizeTreeNodes([
        ...ROOT_FILTERED_OSM_EXTRACT.nodes.slice(0, 11),
        ROOT_FILTERED_OSM_EXTRACT.nodes[0],
      ]),
    /Duplicate OSM node id/,
  );
  const dupIdComparison = compareTreesByLocation(
    [...treePoints.slice(0, 11), treePoints[0]],
    surveyTrees,
  );
  assert.equal(dupIdComparison.ok, false);
  assert.ok(dupIdComparison.duplicateCount >= 1);
  assert.equal(dupIdComparison.missingCount, 1);

  // Duplicate location under a different OSM ID (same count = 12, missing 1, colliding on 1).
  const dupLocNode = [99999999998, treePoints[0].lat, treePoints[0].lon];
  const dupLocComparison = compareTreesByLocation(
    [...treePoints.slice(0, 11), projectTreePoint(dupLocNode)],
    surveyTrees,
  );
  assert.equal(dupLocComparison.ok, false);
  assert.ok(dupLocComparison.duplicateCount >= 1);
  assert.ok(dupLocComparison.ambiguousCount >= 1);
  assert.equal(dupLocComparison.missingCount, 1);
  assert.throws(
    () =>
      buildTreePointsData({
        nodes: [...ROOT_FILTERED_OSM_EXTRACT.nodes.slice(0, 11), dupLocNode],
      }),
    /Location comparison against survey\.js failed/,
  );

  // Index ambiguity: two distinct nearby trees within ambiguity radius of one survey point.
  const nearTree = {
    ...treePoints[0],
    id: 99999999997,
    x: treePoints[0].x + 0.03,
    z: treePoints[0].z - 0.02,
  };
  const ambiguousExact = compareTreesByLocation(
    [...treePoints.slice(0, 11), nearTree],
    surveyTrees,
  );
  assert.equal(ambiguousExact.ok, false);
  assert.ok(ambiguousExact.ambiguousCount >= 1);

  // Ambiguity in reference survey points (two survey points 0.08 m apart).
  const ambiguousSurvey = compareTreesByLocation(treePoints, [
    ...surveyTrees.slice(0, 11),
    [surveyTrees[0][0] + 0.08, surveyTrees[0][1]],
  ]);
  assert.equal(ambiguousSurvey.ok, false);
  assert.ok(ambiguousSurvey.ambiguousCount >= 1);

  // Coordinate drift beyond 0.1 m rounding tolerance.
  const shifted = treePoints.map((pt, i) =>
    i === 0 ? { ...pt, x: pt.x + 0.2 } : pt,
  );
  const shiftedRes = compareTreesByLocation(shifted, surveyTrees);
  assert.equal(shiftedRes.ok, false);
  assert.equal(shiftedRes.missingCount, 1);
  assert.equal(shiftedRes.unmatchedExactCount, 1);
});

test('sample-tree-points.mjs reproduces tree-points.js byte-for-byte offline and from raw OSM v0.6 JSON', () => {
  // Offline --check verifies checked-in tree-points.js without writing.
  const check = spawnSync(process.execPath, [GENERATOR_PATH, '--check'], {
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /tree-points\.js OK: 12 trees/);

  // Synthetic raw OSM v0.6 map.json with shuffled tree nodes plus non-tree elements.
  const osmElements = [
    { type: 'node', id: 1001, lat: 10.744, lon: 124.792, tags: { highway: 'crossing' } },
    ...[...EXPECTED_ROOT_NODES]
      .reverse()
      .map(([id, lat, lon]) => ({
        type: 'node',
        id,
        lat,
        lon,
        tags: { natural: 'tree' },
      })),
    { type: 'node', id: 1002, lat: 10.745, lon: 124.793 },
    { type: 'way', id: 2001, nodes: [1001, 1002], tags: { natural: 'tree_row' } },
    { type: 'way', id: 2002, nodes: [1001, 1002], tags: { building: 'yes' } },
    { type: 'relation', id: 3001, members: [], tags: { natural: 'tree' } },
  ];
  const rawOsmJson = JSON.stringify({ version: 0.6, elements: osmElements });
  const expectedRawSha = createHash('sha256')
    .update(rawOsmJson, 'utf8')
    .digest('hex');

  const extracted = extractOsmTreeNodes(JSON.parse(rawOsmJson));
  assert.deepEqual(
    extracted.map(({ id, lat, lon }) => [id, lat, lon]),
    EXPECTED_ROOT_NODES,
  );

  const cli = spawnSync(
    process.execPath,
    [GENERATOR_PATH, '--stdout', '--date', '2026-12-16', '-'],
    { input: rawOsmJson, encoding: 'utf8' },
  );
  assert.equal(cli.status, 0, cli.stderr);

  const expectedFromRaw = formatTreePointsModule(
    buildTreePointsData({
      nodes: extracted,
      inputSha256: expectedRawSha,
      extractedDate: '2026-12-16',
    }),
  );
  assert.equal(cli.stdout, expectedFromRaw);

  // Replacing only the synthetic SHA with the root extract SHA reproduces tree-points.js byte-for-byte.
  const checkedIn = readFileSync(TREE_POINTS_PATH, 'utf8');
  assert.equal(cli.stdout.replaceAll(expectedRawSha, EXPECTED_SHA256), checkedIn);

  // survey.js remains completely untouched.
  assert.equal(readFileSync(SURVEY_PATH, 'utf8'), surveySnapshotBefore);
});
