import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { isNodeClosed } from "@/lib/pathfinding/astar";
import type { MapNode } from "@/lib/types/graph";
import {
  formatClosureDateInputValue,
  toClosureEndTimestamp,
  toClosureStartTimestamp,
} from "./closure-dates";

test("closure date helpers anchor closed_until at end-of-day (+08:00) so same-day closures stay active all day", () => {
  const startIso = toClosureStartTimestamp("2026-12-04");
  const endIso = toClosureEndTimestamp("2026-12-04");

  assert.equal(startIso, "2026-12-04T00:00:00+08:00");
  assert.equal(endIso, "2026-12-04T23:59:59+08:00");

  const gateNode: MapNode = {
    id: "main-gate",
    lat: 10.744,
    lng: 124.79,
    type: "gate",
    closed_from: startIso,
    closed_until: endIso,
  };

  // Evening on the same day in PHT must still be closed (previously expired at 08:00 PHT)
  assert.equal(isNodeClosed(gateNode, new Date("2026-12-04T22:30:00+08:00")), true);
  // Early next morning in PHT is open again
  assert.equal(isNodeClosed(gateNode, new Date("2026-12-05T00:01:00+08:00")), false);

  // Round-trips cleanly even after PostgreSQL normalizes to UTC Z format
  assert.equal(formatClosureDateInputValue(new Date(startIso!).toISOString()), "2026-12-04");
  assert.equal(formatClosureDateInputValue(new Date(endIso!).toISOString()), "2026-12-04");
  assert.equal(toClosureStartTimestamp(""), undefined);
  assert.equal(toClosureEndTimestamp(""), undefined);
  assert.equal(formatClosureDateInputValue(undefined), "");
});

test("navigation editor supports Closure Rules for gate and node types and memoizes graph lookups", async () => {
  const [editorSource, mapContentSource] = await Promise.all([
    readFile(new URL("./navigation-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("./editor-map-content.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(editorSource, /type === 'building_entry' \|\| type === 'gate' \|\| type === 'node'/);
  assert.match(editorSource, /toClosureEndTimestamp/);
  assert.match(editorSource, /toClosureStartTimestamp/);
  assert.match(editorSource, /const nodesById = useMemo\(/);
  assert.match(editorSource, /const connectedGroups = useMemo\(/);
  assert.match(mapContentSource, /const nodesById = useMemo\(/);
  assert.match(mapContentSource, /nodesById\.get\(edge\.source_id\)/);
});
