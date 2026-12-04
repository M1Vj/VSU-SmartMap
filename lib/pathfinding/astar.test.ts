import test from "node:test";
import assert from "node:assert/strict";

import {
  findPath,
  isEdgeClosed,
  isNodeClosed,
  isNodeNavigable,
  isTimeInRange,
} from "./astar.ts";
import type { MapEdge, MapNode } from "@/lib/types/graph";

const node = (id: string, lat: number, lng: number): MapNode => ({
  id,
  lat,
  lng,
  type: "path_middle",
});

const edge = (id: string, source: string, target: string, weight: number): MapEdge => ({
  id,
  source_id: source,
  target_id: target,
  weight,
  type: "walkway",
  bidirectional: true,
});

test("findPath returns only the optimal route", () => {
  const nodes = [
    node("A", 0, 0),
    node("B", 0, 0.001),
    node("C", 0, 0.002),
    node("D", 0, 0.003),
    node("E", 0.001, 0.001),
  ];

  const edges = [
    edge("ab", "A", "B", 1),
    edge("bc", "B", "C", 1),
    edge("cd", "C", "D", 1),
    edge("ae", "A", "E", 2),
    edge("ed", "E", "D", 2),
  ];

  const route = findPath(nodes, edges, "A", "D", "walking");

  assert.deepEqual(route?.path.map((pathNode) => pathNode.id), ["A", "B", "C", "D"]);
});

test("findPath stays optimal when stored edge costs are lower than straight-line distance", () => {
  const nodes = [
    node("A", 0, 0),
    node("B", 0.02, 0.02),
    node("C", 0, 0.009),
    node("D", 0, 0.01),
  ];
  const edges = [
    edge("ab", "A", "B", 1),
    edge("bd", "B", "D", 1),
    edge("ac", "A", "C", 3),
    edge("cd", "C", "D", 1),
  ];

  const route = findPath(nodes, edges, "A", "D", "walking");

  assert.deepEqual(route?.path.map((pathNode) => pathNode.id), ["A", "B", "D"]);
});

test("zero-weight edges use geographic distance as their traversal cost", () => {
  const nodes = [
    node("A", 0, 0),
    node("B", 0, 0.001),
    node("C", 0.001, 0),
    node("D", 0, 0.002),
  ];
  const edges = [
    edge("ab", "A", "B", 0),
    edge("bd", "B", "D", 0),
    edge("ac", "A", "C", 0),
    edge("cd", "C", "D", 0),
  ];

  const route = findPath(nodes, edges, "A", "D", "walking");

  assert.deepEqual(route?.path.map((pathNode) => pathNode.id), ["A", "B", "D"]);
});

test("isElementClosed honors explicit is_closed flag on both nodes and edges", () => {
  const closedNode: MapNode = { ...node("A", 0, 0), is_closed: true };
  const closedEdge: MapEdge = { ...edge("ab", "A", "B", 1), is_closed: true };

  assert.equal(isNodeClosed(closedNode), true);
  assert.equal(isEdgeClosed(closedEdge), true);

  const nodes = [node("A", 0, 0), { ...node("B", 0, 0.001), is_closed: true }, node("C", 0, 0.002)];
  const edges = [
    edge("ab", "A", "B", 1),
    edge("bc", "B", "C", 1),
    edge("ac", "A", "C", 5),
  ];
  const route = findPath(nodes, edges, "A", "C", "walking");
  assert.deepEqual(route?.path.map((n) => n.id), ["A", "C"]);
  assert.equal(isNodeNavigable("B", "walking", nodes, edges), false);
});

test("isTimeInRange safely guards malformed or NaN time inputs", () => {
  const noon = new Date("2026-12-04T12:00:00+08:00");
  assert.equal(isTimeInRange(noon, "08:00", "17:00"), true);
  assert.equal(isTimeInRange(noon, "13:00", "17:00"), false);
  assert.equal(isTimeInRange(noon, "bad", "17:00"), false);
  assert.equal(isTimeInRange(noon, "08", "17:00"), false);
  assert.equal(isTimeInRange(noon, "08:xx", "17:00"), false);
  assert.equal(isTimeInRange(noon, "", ""), false);
});

test("date-range closures use shared query timestamp and stay closed through end-of-day", () => {
  const sameDayClosedEdge: MapEdge = {
    ...edge("ab", "A", "B", 1),
    closed_from: "2026-12-04T00:00:00+08:00",
    closed_until: "2026-12-04T23:59:59+08:00",
  };
  assert.equal(isEdgeClosed(sameDayClosedEdge, new Date("2026-12-04T21:00:00+08:00")), true);
  assert.equal(isEdgeClosed(sameDayClosedEdge, new Date("2026-12-05T00:05:00+08:00")), false);

  const invalidDateEdge: MapEdge = {
    ...edge("ab", "A", "B", 1),
    closed_from: "not-a-date",
    closed_until: "also-invalid",
  };
  assert.equal(isEdgeClosed(invalidDateEdge, new Date("2026-12-04T12:00:00+08:00")), false);
});

test("recurring closures evaluate weekday and time in Asia/Manila (+08:00) regardless of UTC/device TZ", () => {
  // 2026-12-04T20:00:00Z is Friday 20:00 UTC, which is Saturday (day 6) 04:00 in Asia/Manila.
  const manilaSaturdayEarly = new Date("2026-12-04T20:00:00Z");
  // 2026-12-04T04:00:00Z is Friday 04:00 UTC, which is Friday (day 5) 12:00 in Asia/Manila.
  const manilaFridayNoon = new Date("2026-12-04T04:00:00Z");

  assert.equal(isTimeInRange(manilaSaturdayEarly, "03:30", "05:00"), true);
  assert.equal(isTimeInRange(manilaSaturdayEarly, "19:00", "21:00"), false);
  assert.equal(isTimeInRange(manilaFridayNoon, "08:00", "17:00"), true);
  assert.equal(isTimeInRange(manilaFridayNoon, "03:00", "05:00"), false);

  const fridayOnlyGate: MapNode = {
    ...node("G", 0, 0),
    closure_recurring_days: [5], // Friday only in Manila
    closure_daily_schedule: {
      5: { start: "08:00", end: "22:00" },
    },
  };
  assert.equal(isNodeClosed(fridayOnlyGate, manilaFridayNoon), false);
  assert.equal(isNodeClosed(fridayOnlyGate, manilaSaturdayEarly), true);

  const saturdayEarlyGate: MapNode = {
    ...node("G2", 0, 0),
    closure_recurring_days: [6], // Saturday only in Manila
    closure_daily_schedule: {
      6: { start: "03:00", end: "06:00" },
    },
  };
  assert.equal(isNodeClosed(saturdayEarlyGate, manilaSaturdayEarly), false);
  assert.equal(isNodeClosed(saturdayEarlyGate, manilaFridayNoon), true);
});
