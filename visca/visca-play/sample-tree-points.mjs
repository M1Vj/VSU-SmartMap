// Offline reproducible generator for exact OSM natural=tree points.
// Reads either a raw OSM v0.6 map.json extract (file path or '-' for stdin)
// or the root-filtered 2026-12-16 snapshot, projects exact XZ via VSU_ORIGIN,
// verifies a location-only 1-to-1 bijection and centroid match against
// survey.js rounded trees, and writes visca/visca-play/tree-points.js.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VSU_ORIGIN } from '../campus-3d-command/vsu_campus_data.js';
import { trees as surveyTrees } from './survey.js';

export const TREE_POINTS_ATTRIBUTION = '© OpenStreetMap contributors, ODbL';
export const TREE_POINTS_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
export const TREE_POINTS_LICENSE = 'ODbL';
export const TREE_POINTS_BBOX = Object.freeze([124.7845, 10.7378, 124.8064, 10.7511]);
export const TREE_POINTS_SOURCE_URL =
  'https://api.openstreetmap.org/api/0.6/map.json?bbox=124.7845,10.7378,124.8064,10.7511';
export const TREE_POINTS_FILTER = 'type=node,natural=tree';

export const DEFAULT_AXIS_TOLERANCE_M = 0.05 + 1e-9;
export const DEFAULT_AMBIGUITY_RADIUS_M = 0.5;

export const ROOT_FILTERED_OSM_EXTRACT = Object.freeze({
  source: TREE_POINTS_SOURCE_URL,
  bbox: TREE_POINTS_BBOX,
  filter: TREE_POINTS_FILTER,
  extractedDate: '2026-12-16',
  inputSha256: 'df4364cc0c14962dafd4897e34e9861ecc346a6bf818ea0bdc22de31b9060c47',
  nodes: Object.freeze([
    Object.freeze([11886966215, 10.7421705, 124.7984865]),
    Object.freeze([11886966216, 10.7422476, 124.7985738]),
    Object.freeze([11886966217, 10.7423007, 124.7986323]),
    Object.freeze([11886966218, 10.7423828, 124.7986142]),
    Object.freeze([11886966219, 10.7419515, 124.7988623]),
    Object.freeze([11886966220, 10.7423641, 124.7983918]),
    Object.freeze([11886966221, 10.7425502, 124.7969377]),
    Object.freeze([11886966222, 10.7426796, 124.7969327]),
    Object.freeze([11886966223, 10.7425556, 124.7967449]),
    Object.freeze([11886966224, 10.7427813, 124.796686]),
    Object.freeze([11886966225, 10.7440624, 124.7984456]),
    Object.freeze([12968634357, 10.7440503, 124.7917018]),
  ]),
});

const OUTPUT_PATH = new URL('./tree-points.js', import.meta.url);

function normalizeZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

export function roundSurveyCoord(value) {
  return normalizeZero(Math.round(value * 10) / 10);
}

function compensatedSortedSum(values) {
  const sorted = [...values].sort((a, b) => a - b);
  let sum = 0;
  let comp = 0;
  for (const value of sorted) {
    const next = sum + value;
    comp += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return normalizeZero(sum + comp);
}

function readXZ(point, label) {
  if (Array.isArray(point) && point.length === 2) {
    const [x, z] = point;
    if (typeof x === 'number' && Number.isFinite(x) && typeof z === 'number' && Number.isFinite(z)) {
      return [normalizeZero(x), normalizeZero(z)];
    }
  } else if (point && typeof point === 'object') {
    const { x, z } = point;
    if (typeof x === 'number' && Number.isFinite(x) && typeof z === 'number' && Number.isFinite(z)) {
      return [normalizeZero(x), normalizeZero(z)];
    }
  }
  throw new Error(`Invalid XZ coordinate for ${label}`);
}

export function computeCentroid(points) {
  if (!Array.isArray(points) || points.length === 0) {
    throw new Error('Cannot compute centroid of empty point list');
  }
  const xs = [];
  const zs = [];
  for (let i = 0; i < points.length; i++) {
    const [x, z] = readXZ(points[i], `point[${i}]`);
    xs.push(x);
    zs.push(z);
  }
  return {
    x: normalizeZero(compensatedSortedSum(xs) / points.length),
    z: normalizeZero(compensatedSortedSum(zs) / points.length),
  };
}

export function normalizeTreeNodes(rawNodes) {
  if (!Array.isArray(rawNodes)) {
    throw new Error('Expected an array of tree nodes');
  }
  const seenIds = new Set();
  const normalized = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const item = rawNodes[i];
    let id;
    let lat;
    let lon;
    if (Array.isArray(item) && item.length === 3) {
      [id, lat, lon] = item;
    } else if (item && typeof item === 'object') {
      ({ id, lat, lon } = item);
    } else {
      throw new Error(`Invalid tree node at index ${i}`);
    }
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error(`Invalid OSM node id at index ${i}: ${id}`);
    }
    if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new Error(`Invalid latitude for node ${id}: ${lat}`);
    }
    if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new Error(`Invalid longitude for node ${id}: ${lon}`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate OSM node id: ${id}`);
    }
    seenIds.add(id);
    normalized.push({ id, lat: normalizeZero(lat), lon: normalizeZero(lon) });
  }
  normalized.sort((a, b) => a.id - b.id);
  return normalized;
}

export function extractOsmTreeNodes(osmPayload) {
  if (!osmPayload || !Array.isArray(osmPayload.elements)) {
    throw new Error('Expected OSM v0.6 JSON payload with an elements array');
  }
  const treeElements = osmPayload.elements.filter(
    (element) => element && element.type === 'node' && element.tags?.natural === 'tree',
  );
  return normalizeTreeNodes(treeElements);
}

export function projectTreePoint(node, origin = VSU_ORIGIN) {
  const [normalized] = normalizeTreeNodes([node]);
  const x = normalizeZero((normalized.lon - origin.lon) * origin.metersPerLon);
  const z = normalizeZero((origin.lat - normalized.lat) * origin.metersPerLat);
  return {
    id: normalized.id,
    lat: normalized.lat,
    lon: normalized.lon,
    x,
    z,
  };
}

export function compareTreesByLocation(
  exactPoints,
  referenceSurveyTrees = surveyTrees,
  options = {},
) {
  const {
    axisTolerance = DEFAULT_AXIS_TOLERANCE_M,
    ambiguityRadius = DEFAULT_AMBIGUITY_RADIUS_M,
    requireExactRounding = true,
  } = options;

  if (!Array.isArray(exactPoints) || !Array.isArray(referenceSurveyTrees)) {
    throw new Error('Expected arrays for exactPoints and referenceSurveyTrees');
  }

  const exactCoords = exactPoints.map((pt, i) => readXZ(pt, `exactPoints[${i}]`));
  const surveyCoords = referenceSurveyTrees.map((pt, i) => readXZ(pt, `surveyTrees[${i}]`));

  const seenIds = new Set();
  const duplicateIds = [];
  for (const pt of exactPoints) {
    if (pt && typeof pt === 'object' && !Array.isArray(pt) && 'id' in pt) {
      if (!Number.isSafeInteger(pt.id) || pt.id <= 0) {
        throw new Error(`Invalid OSM node id in exactPoints: ${pt.id}`);
      }
      if (seenIds.has(pt.id)) duplicateIds.push(pt.id);
      seenIds.add(pt.id);
    }
  }

  let duplicateExactLocations = 0;
  let closeExactPairs = 0;
  let minExactSeparation = Infinity;
  for (let i = 0; i < exactCoords.length; i++) {
    for (let j = i + 1; j < exactCoords.length; j++) {
      const dist = Math.hypot(
        exactCoords[i][0] - exactCoords[j][0],
        exactCoords[i][1] - exactCoords[j][1],
      );
      if (dist < minExactSeparation) minExactSeparation = dist;
      const sameRounded =
        roundSurveyCoord(exactCoords[i][0]) === roundSurveyCoord(exactCoords[j][0]) &&
        roundSurveyCoord(exactCoords[i][1]) === roundSurveyCoord(exactCoords[j][1]);
      if (dist <= 1e-9) {
        duplicateExactLocations++;
      } else if (dist <= ambiguityRadius || sameRounded) {
        closeExactPairs++;
      }
    }
  }

  let duplicateSurveyLocations = 0;
  let closeSurveyPairs = 0;
  let minSurveySeparation = Infinity;
  for (let i = 0; i < surveyCoords.length; i++) {
    for (let j = i + 1; j < surveyCoords.length; j++) {
      const dist = Math.hypot(
        surveyCoords[i][0] - surveyCoords[j][0],
        surveyCoords[i][1] - surveyCoords[j][1],
      );
      if (dist < minSurveySeparation) minSurveySeparation = dist;
      if (dist <= 1e-9) {
        duplicateSurveyLocations++;
      } else if (dist <= ambiguityRadius) {
        closeSurveyPairs++;
      }
    }
  }

  const exactMatches = exactCoords.map(() => []);
  const exactNear = exactCoords.map(() => []);
  const surveyMatches = surveyCoords.map(() => []);
  const surveyNear = surveyCoords.map(() => []);

  for (let i = 0; i < exactCoords.length; i++) {
    const [ex, ez] = exactCoords[i];
    const rx = roundSurveyCoord(ex);
    const rz = roundSurveyCoord(ez);
    for (let j = 0; j < surveyCoords.length; j++) {
      const [sx, sz] = surveyCoords[j];
      const dx = ex - sx;
      const dz = ez - sz;
      const dist = Math.hypot(dx, dz);
      const withinTolerance =
        Math.abs(dx) <= axisTolerance &&
        Math.abs(dz) <= axisTolerance &&
        (!requireExactRounding || (rx === sx && rz === sz));
      if (withinTolerance) {
        exactMatches[i].push(j);
        surveyMatches[j].push(i);
      }
      if (dist <= ambiguityRadius) {
        exactNear[i].push(j);
        surveyNear[j].push(i);
      }
    }
  }

  const missingSurveyIndices = [];
  for (let j = 0; j < surveyCoords.length; j++) {
    if (surveyMatches[j].length === 0) missingSurveyIndices.push(j);
  }
  const unmatchedExactIndices = [];
  for (let i = 0; i < exactCoords.length; i++) {
    if (exactMatches[i].length === 0) unmatchedExactIndices.push(i);
  }

  let ambiguousCount = closeExactPairs + closeSurveyPairs;
  for (let i = 0; i < exactCoords.length; i++) {
    if (exactMatches[i].length > 1 || exactNear[i].length > 1) ambiguousCount++;
  }
  for (let j = 0; j < surveyCoords.length; j++) {
    if (surveyMatches[j].length > 1 || surveyNear[j].length > 1) ambiguousCount++;
  }

  const matches = [];
  let maxDx = 0;
  let maxDz = 0;
  let maxDistance = 0;
  for (let i = 0; i < exactCoords.length; i++) {
    if (exactMatches[i].length !== 1 || exactNear[i].length !== 1) continue;
    const j = exactMatches[i][0];
    if (surveyMatches[j].length !== 1 || surveyNear[j].length !== 1) continue;
    const [ex, ez] = exactCoords[i];
    const [sx, sz] = surveyCoords[j];
    const dx = normalizeZero(ex - sx);
    const dz = normalizeZero(ez - sz);
    const distance = Math.hypot(dx, dz);
    if (Math.abs(dx) > maxDx) maxDx = Math.abs(dx);
    if (Math.abs(dz) > maxDz) maxDz = Math.abs(dz);
    if (distance > maxDistance) maxDistance = distance;
    matches.push({
      id: exactPoints[i]?.id ?? null,
      exact: [ex, ez],
      survey: [sx, sz],
      dx,
      dz,
      distance,
    });
  }

  const exactCentroid = exactCoords.length > 0 ? computeCentroid(exactCoords) : null;
  const surveyCentroid = surveyCoords.length > 0 ? computeCentroid(surveyCoords) : null;
  const centroidDelta =
    exactCentroid && surveyCentroid
      ? {
          dx: normalizeZero(exactCentroid.x - surveyCentroid.x),
          dz: normalizeZero(exactCentroid.z - surveyCentroid.z),
          distance: Math.hypot(
            exactCentroid.x - surveyCentroid.x,
            exactCentroid.z - surveyCentroid.z,
          ),
        }
      : null;

  const duplicateCount =
    duplicateIds.length + duplicateExactLocations + duplicateSurveyLocations;
  const missingCount = missingSurveyIndices.length;
  const unmatchedExactCount = unmatchedExactIndices.length;
  const matchedCount = matches.length;
  const minPairwiseSeparation = Math.min(minExactSeparation, minSurveySeparation);

  const ok =
    exactCoords.length > 0 &&
    exactCoords.length === surveyCoords.length &&
    matchedCount === surveyCoords.length &&
    missingCount === 0 &&
    unmatchedExactCount === 0 &&
    duplicateCount === 0 &&
    ambiguousCount === 0;

  return {
    ok,
    method: 'location-bijection',
    surveyCount: surveyCoords.length,
    exactCount: exactCoords.length,
    matchedCount,
    missingCount,
    unmatchedExactCount,
    duplicateCount,
    ambiguousCount,
    exactCentroid,
    surveyCentroid,
    centroidDelta,
    maxPointDelta: { dx: maxDx, dz: maxDz, distance: maxDistance },
    minPairwiseSeparation: Number.isFinite(minPairwiseSeparation) ? minPairwiseSeparation : null,
    matches,
  };
}

export function buildTreePointsData({
  nodes = ROOT_FILTERED_OSM_EXTRACT.nodes,
  inputSha256 = ROOT_FILTERED_OSM_EXTRACT.inputSha256,
  extractedDate = ROOT_FILTERED_OSM_EXTRACT.extractedDate,
  source = TREE_POINTS_SOURCE_URL,
  bbox = TREE_POINTS_BBOX,
  origin = VSU_ORIGIN,
  referenceSurveyTrees = surveyTrees,
} = {}) {
  if (!/^[0-9a-f]{64}$/.test(inputSha256)) {
    throw new Error(`Invalid inputSha256: ${inputSha256}`);
  }
  const canonicalNodes = normalizeTreeNodes(nodes);
  const treePoints = canonicalNodes.map((node) => projectTreePoint(node, origin));
  const comparison = compareTreesByLocation(treePoints, referenceSurveyTrees);
  if (!comparison.ok) {
    throw new Error(
      `Location comparison against survey.js failed: matched=${comparison.matchedCount}/${comparison.surveyCount}, missing=${comparison.missingCount}, unmatchedExact=${comparison.unmatchedExactCount}, duplicate=${comparison.duplicateCount}, ambiguous=${comparison.ambiguousCount}`,
    );
  }
  const treePointsMeta = {
    generator: 'sample-tree-points.mjs',
    attribution: TREE_POINTS_ATTRIBUTION,
    copyrightUrl: TREE_POINTS_COPYRIGHT_URL,
    license: TREE_POINTS_LICENSE,
    source,
    bbox: [...bbox],
    filter: TREE_POINTS_FILTER,
    extractedDate,
    inputSha256,
    origin: {
      lat: origin.lat,
      lon: origin.lon,
      metersPerLat: origin.metersPerLat,
      metersPerLon: origin.metersPerLon,
    },
    count: treePoints.length,
  };
  const surveyComparison = {
    method: comparison.method,
    surveyCount: comparison.surveyCount,
    exactCount: comparison.exactCount,
    matchedCount: comparison.matchedCount,
    missingCount: comparison.missingCount,
    unmatchedExactCount: comparison.unmatchedExactCount,
    duplicateCount: comparison.duplicateCount,
    ambiguousCount: comparison.ambiguousCount,
    exactCentroid: comparison.exactCentroid,
    surveyCentroid: comparison.surveyCentroid,
    centroidDelta: comparison.centroidDelta,
    maxPointDelta: comparison.maxPointDelta,
    minPairwiseSeparation: comparison.minPairwiseSeparation,
  };
  const exactTrees = treePoints.map(({ x, z }) => [x, z]);
  return { treePointsMeta, surveyComparison, treePoints, exactTrees };
}

function freezeObjectLiteral(obj, indent = 0) {
  const pad = ' '.repeat(indent);
  const inner = ' '.repeat(indent + 2);
  if (Array.isArray(obj)) {
    const items = obj.map((item) =>
      item && typeof item === 'object' ? freezeObjectLiteral(item, indent + 2) : JSON.stringify(item),
    );
    return `Object.freeze([${items.join(', ')}])`;
  }
  if (obj && typeof obj === 'object') {
    const entries = Object.entries(obj).map(([key, value]) => {
      const rendered =
        value && typeof value === 'object'
          ? freezeObjectLiteral(value, indent + 2)
          : JSON.stringify(value);
      return `${inner}${key}: ${rendered},`;
    });
    return `Object.freeze({\n${entries.join('\n')}\n${pad}})`;
  }
  return JSON.stringify(obj);
}

export function formatTreePointsModule({ treePointsMeta, surveyComparison, treePoints }) {
  const header = [
    '/*!',
    ` * Generated by ${treePointsMeta.generator}. ${treePointsMeta.attribution}.`,
    ` * Copyright: ${treePointsMeta.copyrightUrl}`,
    ` * Source: ${treePointsMeta.source}`,
    ` * Filter: ${treePointsMeta.filter} (extracted ${treePointsMeta.extractedDate})`,
    ` * Input SHA-256: ${treePointsMeta.inputSha256}`,
    ' */',
  ].join('\n');

  const records = treePoints
    .map(
      ({ id, lat, lon, x, z }) =>
        `  Object.freeze({ id: ${JSON.stringify(id)}, lat: ${JSON.stringify(lat)}, lon: ${JSON.stringify(lon)}, x: ${JSON.stringify(x)}, z: ${JSON.stringify(z)} }),`,
    )
    .join('\n');

  return [
    header,
    '',
    `export const treePointsMeta = ${freezeObjectLiteral(treePointsMeta)};`,
    '',
    `export const surveyComparison = ${freezeObjectLiteral(surveyComparison)};`,
    '',
    'export const treePoints = Object.freeze([',
    records,
    ']);',
    '',
    'export const exactTrees = Object.freeze(',
    '  treePoints.map(({ x, z }) => Object.freeze([x, z])),',
    ');',
    '',
  ].join('\n');
}

function parseCliArgs(argv) {
  let check = false;
  let stdout = false;
  let date = null;
  let stopFlags = false;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!stopFlags && arg === '--') {
      stopFlags = true;
      continue;
    }
    if (!stopFlags && arg === '--check') {
      check = true;
      continue;
    }
    if (!stopFlags && arg === '--stdout') {
      stdout = true;
      continue;
    }
    if (!stopFlags && arg === '--date') {
      date = argv[++i];
      if (!date) throw new Error('Missing value for --date');
      continue;
    }
    if (!stopFlags && arg.startsWith('--date=')) {
      date = arg.slice('--date='.length);
      continue;
    }
    if (!stopFlags && arg.startsWith('-') && arg !== '-') {
      throw new Error(`Unknown option: ${arg}`);
    }
    positional.push(arg);
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected arguments: ${positional.slice(1).join(' ')}`);
  }
  if (check && stdout) {
    throw new Error('Cannot combine --check and --stdout');
  }
  return { check, stdout, date, inputPath: positional[0] ?? null };
}

function runCli(argv) {
  const { check, stdout, date, inputPath } = parseCliArgs(argv);
  let data;
  if (inputPath) {
    const raw = inputPath === '-' ? readFileSync(0) : readFileSync(inputPath);
    const inputSha256 = createHash('sha256').update(raw).digest('hex');
    const payload = JSON.parse(raw.toString('utf8'));
    const nodes = extractOsmTreeNodes(payload);
    const extractedDate =
      date ??
      (inputSha256 === ROOT_FILTERED_OSM_EXTRACT.inputSha256
        ? ROOT_FILTERED_OSM_EXTRACT.extractedDate
        : new Date().toISOString().slice(0, 10));
    data = buildTreePointsData({ nodes, inputSha256, extractedDate });
  } else {
    data = buildTreePointsData({
      extractedDate: date ?? ROOT_FILTERED_OSM_EXTRACT.extractedDate,
    });
  }

  const expected = formatTreePointsModule(data);

  if (stdout) {
    process.stdout.write(expected);
    return;
  }

  if (check) {
    const actual = readFileSync(OUTPUT_PATH, 'utf8');
    if (actual !== expected) {
      console.error(
        'visca/visca-play/tree-points.js is out of sync with sample-tree-points.mjs. Regenerate with: node visca/visca-play/sample-tree-points.mjs',
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `tree-points.js OK: ${data.treePoints.length} trees, centroidDelta=${data.surveyComparison.centroidDelta.distance.toFixed(6)}m, maxPointDelta=${data.surveyComparison.maxPointDelta.distance.toFixed(6)}m`,
    );
    return;
  }

  writeFileSync(OUTPUT_PATH, expected, 'utf8');
  console.log(
    `Wrote tree-points.js: ${data.treePoints.length} trees, centroidDelta=${data.surveyComparison.centroidDelta.distance.toFixed(6)}m, maxPointDelta=${data.surveyComparison.maxPointDelta.distance.toFixed(6)}m`,
  );
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  runCli(process.argv.slice(2));
}
