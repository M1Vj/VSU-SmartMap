import { getDistance, getNearestPointOnSegment } from "@/lib/pathfinding/astar";
import type { MapNode } from "@/lib/types/graph";

export type GeoPoint = { lat: number; lng: number };

export type CardinalDirection = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export type TurnManeuver =
  | "depart"
  | "straight"
  | "slight-right"
  | "right"
  | "sharp-right"
  | "uturn"
  | "sharp-left"
  | "left"
  | "slight-left"
  | "arrive";

export interface TurnStep {
  maneuver: TurnManeuver;
  instruction: string;
  distanceMeters: number;
  cardinal: CardinalDirection;
  startIndex: number;
  endIndex: number;
  point: GeoPoint;
}

export interface RouteProjection {
  distanceFromRouteMeters: number;
  remainingDistanceMeters: number;
  traveledDistanceMeters: number;
  closestSegmentIndex: number;
  projectedPoint: GeoPoint;
  hasArrived: boolean;
}

export const LIVE_REROUTE_MOVE_THRESHOLD_METERS = 12;
export const LIVE_REROUTE_OFF_ROUTE_THRESHOLD_METERS = 25;
export const ARRIVAL_DISTANCE_THRESHOLD_METERS = 15;

const MIN_SEGMENT_DISTANCE_METERS = 3;
const STRAIGHT_ANGLE_THRESHOLD_DEG = 25;

export function calculateBearing(from: GeoPoint, to: GeoPoint): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  const radians = Math.atan2(y, x);
  return ((radians * 180) / Math.PI + 360) % 360;
}

export function bearingToCardinal(bearing: number): CardinalDirection {
  const normalized = ((bearing % 360) + 360) % 360;
  const sectors: readonly CardinalDirection[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const index = Math.round(normalized / 45) % 8;
  return sectors[index];
}

export function normalizeSignedAngleDelta(prevBearing: number, nextBearing: number): number {
  return ((nextBearing - prevBearing + 540) % 360) - 180;
}

export function classifyTurn(prevBearing: number, nextBearing: number): Exclude<TurnManeuver, "depart" | "arrive"> {
  const delta = normalizeSignedAngleDelta(prevBearing, nextBearing);
  const absDelta = Math.abs(delta);

  if (absDelta < STRAIGHT_ANGLE_THRESHOLD_DEG) return "straight";
  if (absDelta >= 150) return "uturn";
  if (delta > 0) {
    if (absDelta < 55) return "slight-right";
    if (absDelta < 125) return "right";
    return "sharp-right";
  } else {
    if (absDelta < 55) return "slight-left";
    if (absDelta < 125) return "left";
    return "sharp-left";
  }
}

export function formatMeters(meters: number): string {
  const safe = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)} km`;
  }
  return `${Math.round(safe)} m`;
}

function formatManeuverInstruction(
  maneuver: TurnManeuver,
  cardinal: CardinalDirection,
  distanceMeters: number,
): string {
  const distanceLabel = formatMeters(distanceMeters);
  switch (maneuver) {
    case "depart":
      return `Head ${cardinal} for ${distanceLabel}`;
    case "straight":
      return `Continue straight for ${distanceLabel}`;
    case "slight-right":
      return `Keep right for ${distanceLabel}`;
    case "right":
      return `Turn right and go ${distanceLabel}`;
    case "sharp-right":
      return `Sharp right for ${distanceLabel}`;
    case "slight-left":
      return `Keep left for ${distanceLabel}`;
    case "left":
      return `Turn left and go ${distanceLabel}`;
    case "sharp-left":
      return `Sharp left for ${distanceLabel}`;
    case "uturn":
      return `Make a U-turn and go ${distanceLabel}`;
    case "arrive":
      return "Arrive at destination";
  }
}

interface RawSegment {
  startIndex: number;
  endIndex: number;
  from: GeoPoint;
  to: GeoPoint;
  distanceMeters: number;
  bearing: number;
}

export function deriveTurnByTurnSteps(path: readonly Pick<MapNode, "lat" | "lng">[]): TurnStep[] {
  if (path.length < 2) return [];

  const segments: RawSegment[] = [];
  let pendingStartIndex = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const from = path[pendingStartIndex];
    const to = path[i + 1];
    const dist = getDistance(from.lat, from.lng, to.lat, to.lng);
    if (dist < MIN_SEGMENT_DISTANCE_METERS && i < path.length - 2) {
      continue;
    }
    if (dist > 0) {
      segments.push({
        startIndex: pendingStartIndex,
        endIndex: i + 1,
        from: { lat: from.lat, lng: from.lng },
        to: { lat: to.lat, lng: to.lng },
        distanceMeters: dist,
        bearing: calculateBearing(from, to),
      });
    }
    pendingStartIndex = i + 1;
  }

  const destination = path[path.length - 1];

  if (segments.length === 0) {
    return [
      {
        maneuver: "arrive",
        instruction: "Arrive at destination",
        distanceMeters: 0,
        cardinal: "N",
        startIndex: path.length - 1,
        endIndex: path.length - 1,
        point: { lat: destination.lat, lng: destination.lng },
      },
    ];
  }

  const steps: TurnStep[] = [];
  let currentManeuver: TurnManeuver = "depart";
  let currentStartIndex = segments[0].startIndex;
  let currentEndIndex = segments[0].endIndex;
  let currentPoint = segments[0].from;
  let currentDistance = segments[0].distanceMeters;
  let currentCardinal = bearingToCardinal(segments[0].bearing);
  let lastBearing = segments[0].bearing;

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    const turn = classifyTurn(lastBearing, seg.bearing);

    if (turn === "straight") {
      currentDistance += seg.distanceMeters;
      currentEndIndex = seg.endIndex;
      lastBearing = seg.bearing;
      continue;
    }

    steps.push({
      maneuver: currentManeuver,
      instruction: formatManeuverInstruction(currentManeuver, currentCardinal, currentDistance),
      distanceMeters: currentDistance,
      cardinal: currentCardinal,
      startIndex: currentStartIndex,
      endIndex: currentEndIndex,
      point: currentPoint,
    });

    currentManeuver = turn;
    currentStartIndex = seg.startIndex;
    currentEndIndex = seg.endIndex;
    currentPoint = seg.from;
    currentDistance = seg.distanceMeters;
    currentCardinal = bearingToCardinal(seg.bearing);
    lastBearing = seg.bearing;
  }

  steps.push({
    maneuver: currentManeuver,
    instruction: formatManeuverInstruction(currentManeuver, currentCardinal, currentDistance),
    distanceMeters: currentDistance,
    cardinal: currentCardinal,
    startIndex: currentStartIndex,
    endIndex: currentEndIndex,
    point: currentPoint,
  });

  steps.push({
    maneuver: "arrive",
    instruction: "Arrive at destination",
    distanceMeters: 0,
    cardinal: currentCardinal,
    startIndex: path.length - 1,
    endIndex: path.length - 1,
    point: { lat: destination.lat, lng: destination.lng },
  });

  return steps;
}

export function projectPointOntoRoute(
  point: GeoPoint,
  path: readonly Pick<MapNode, "lat" | "lng">[],
  arrivalThresholdMeters = ARRIVAL_DISTANCE_THRESHOLD_METERS,
): RouteProjection {
  if (path.length === 0) {
    return {
      distanceFromRouteMeters: Infinity,
      remainingDistanceMeters: 0,
      traveledDistanceMeters: 0,
      closestSegmentIndex: 0,
      projectedPoint: point,
      hasArrived: false,
    };
  }

  if (path.length === 1) {
    const dist = getDistance(point.lat, point.lng, path[0].lat, path[0].lng);
    return {
      distanceFromRouteMeters: dist,
      remainingDistanceMeters: dist,
      traveledDistanceMeters: 0,
      closestSegmentIndex: 0,
      projectedPoint: { lat: path[0].lat, lng: path[0].lng },
      hasArrived: dist <= arrivalThresholdMeters,
    };
  }

  const segmentLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const len = getDistance(path[i].lat, path[i].lng, path[i + 1].lat, path[i + 1].lng);
    segmentLengths.push(len);
    totalLength += len;
  }

  let bestDistance = Infinity;
  let bestSegmentIndex = 0;
  let bestProjected: GeoPoint = { lat: path[0].lat, lng: path[0].lng };
  let bestTraveled = 0;
  let cumulativeBefore = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const projected = getNearestPointOnSegment(point, a, b);
    const dist = getDistance(point.lat, point.lng, projected.lat, projected.lng);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestSegmentIndex = i;
      bestProjected = projected;
      bestTraveled = cumulativeBefore + getDistance(a.lat, a.lng, projected.lat, projected.lng);
    }
    cumulativeBefore += segmentLengths[i];
  }

  const destination = path[path.length - 1];
  const distanceToDestination = getDistance(point.lat, point.lng, destination.lat, destination.lng);
  const remainingDistanceMeters = Math.max(0, totalLength - bestTraveled);

  return {
    distanceFromRouteMeters: bestDistance,
    remainingDistanceMeters,
    traveledDistanceMeters: bestTraveled,
    closestSegmentIndex: bestSegmentIndex,
    projectedPoint: bestProjected,
    hasArrived: distanceToDestination <= arrivalThresholdMeters,
  };
}

export function getActiveStepIndex(
  steps: readonly TurnStep[],
  closestSegmentIndex: number,
  hasArrived: boolean,
): number {
  if (steps.length === 0) return -1;
  if (hasArrived) return steps.length - 1;

  for (let i = 0; i < steps.length - 1; i++) {
    if (closestSegmentIndex < steps[i].endIndex) {
      return i;
    }
  }
  return Math.max(0, steps.length - 2);
}

export function shouldTriggerLiveReroute({
  previousStart,
  nextStart,
  committedPath,
  moveThresholdMeters = LIVE_REROUTE_MOVE_THRESHOLD_METERS,
  offRouteThresholdMeters = LIVE_REROUTE_OFF_ROUTE_THRESHOLD_METERS,
}: {
  previousStart: GeoPoint | null;
  nextStart: GeoPoint;
  committedPath?: readonly Pick<MapNode, "lat" | "lng">[] | null;
  moveThresholdMeters?: number;
  offRouteThresholdMeters?: number;
}): boolean {
  if (!previousStart) return true;

  const movedMeters = getDistance(
    previousStart.lat,
    previousStart.lng,
    nextStart.lat,
    nextStart.lng,
  );
  if (movedMeters >= moveThresholdMeters) return true;

  if (committedPath && committedPath.length >= 2) {
    const projection = projectPointOntoRoute(nextStart, committedPath);
    if (projection.distanceFromRouteMeters > offRouteThresholdMeters) {
      return true;
    }
  }

  return false;
}
