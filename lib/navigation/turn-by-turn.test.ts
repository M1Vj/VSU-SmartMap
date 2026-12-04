import assert from "node:assert/strict";
import test from "node:test";

import {
  bearingToCardinal,
  calculateBearing,
  classifyTurn,
  deriveTurnByTurnSteps,
  formatMeters,
  getActiveStepIndex,
  projectPointOntoRoute,
  shouldTriggerLiveReroute,
} from "./turn-by-turn";

test("calculateBearing and bearingToCardinal resolve cardinal directions accurately", () => {
  const origin = { lat: 10.744, lng: 124.79 };
  assert.equal(bearingToCardinal(calculateBearing(origin, { lat: 10.745, lng: 124.79 })), "N");
  assert.equal(bearingToCardinal(calculateBearing(origin, { lat: 10.744, lng: 124.791 })), "E");
  assert.equal(bearingToCardinal(calculateBearing(origin, { lat: 10.743, lng: 124.79 })), "S");
  assert.equal(bearingToCardinal(calculateBearing(origin, { lat: 10.744, lng: 124.789 })), "W");
  assert.equal(bearingToCardinal(calculateBearing(origin, { lat: 10.745, lng: 124.791 })), "NE");
});

test("classifyTurn differentiates straight, left, right, slight, sharp, and u-turn angles", () => {
  assert.equal(classifyTurn(0, 10), "straight");
  assert.equal(classifyTurn(355, 5), "straight");
  assert.equal(classifyTurn(0, 40), "slight-right");
  assert.equal(classifyTurn(0, 90), "right");
  assert.equal(classifyTurn(0, 135), "sharp-right");
  assert.equal(classifyTurn(0, 180), "uturn");
  assert.equal(classifyTurn(90, 0), "left");
  assert.equal(classifyTurn(0, 320), "slight-left");
});

test("deriveTurnByTurnSteps merges collinear segments and emits depart, turn, and arrive cues", () => {
  const path = [
    { lat: 10.7440, lng: 124.7900 },
    { lat: 10.7444, lng: 124.7900 }, // North ~44m
    { lat: 10.7448, lng: 124.7900 }, // Still North ~44m -> merged with step 0
    { lat: 10.7448, lng: 124.7905 }, // Turn right (East) ~55m
  ];

  const steps = deriveTurnByTurnSteps(path);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].maneuver, "depart");
  assert.match(steps[0].instruction, /^Head N for /);
  assert.equal(steps[1].maneuver, "right");
  assert.match(steps[1].instruction, /^Turn right and go /);
  assert.equal(steps[2].maneuver, "arrive");
  assert.equal(steps[2].instruction, "Arrive at destination");
});

test("projectPointOntoRoute computes remaining distance and triggers arrival within 15m", () => {
  const path = [
    { lat: 10.7440, lng: 124.7900 },
    { lat: 10.7450, lng: 124.7900 }, // ~111m North
  ];

  const midway = projectPointOntoRoute({ lat: 10.7445, lng: 124.7900 }, path);
  assert.ok(midway.distanceFromRouteMeters < 1);
  assert.ok(midway.remainingDistanceMeters > 50 && midway.remainingDistanceMeters < 60);
  assert.equal(midway.hasArrived, false);

  const nearDestination = projectPointOntoRoute({ lat: 10.74492, lng: 124.7900 }, path);
  assert.equal(nearDestination.hasArrived, true);

  const steps = deriveTurnByTurnSteps(path);
  assert.equal(getActiveStepIndex(steps, nearDestination.closestSegmentIndex, true), steps.length - 1);
});

test("shouldTriggerLiveReroute ignores small on-route GPS jitter but reroutes on >=12m movement or >25m off-route", () => {
  const path = [
    { lat: 10.7440, lng: 124.7900 },
    { lat: 10.7450, lng: 124.7900 },
  ];
  const prev = { lat: 10.7440, lng: 124.7900 };

  // ~5m north along route -> ignore jitter
  assert.equal(
    shouldTriggerLiveReroute({
      previousStart: prev,
      nextStart: { lat: 10.744045, lng: 124.7900 },
      committedPath: path,
    }),
    false,
  );

  // ~15m north along route -> reroute (>= 12m)
  assert.equal(
    shouldTriggerLiveReroute({
      previousStart: prev,
      nextStart: { lat: 10.74414, lng: 124.7900 },
      committedPath: path,
    }),
    true,
  );

  // Moved only 5m from previous off-route point, still >25m away from polyline -> reroute
  const offRoutePrev = { lat: 10.7445, lng: 124.7903 };
  const offRouteNext = { lat: 10.74454, lng: 124.7903 };
  assert.equal(
    shouldTriggerLiveReroute({
      previousStart: offRoutePrev,
      nextStart: offRouteNext,
      committedPath: path,
    }),
    true,
  );

  // No previous start -> always trigger
  assert.equal(
    shouldTriggerLiveReroute({
      previousStart: null,
      nextStart: prev,
      committedPath: path,
    }),
    true,
  );
});

test("formatMeters formats meters and kilometers cleanly", () => {
  assert.equal(formatMeters(82.4), "82 m");
  assert.equal(formatMeters(1250), "1.3 km");
});
