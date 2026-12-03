import assert from "node:assert/strict";
import test from "node:test";
import { overlappingMarkerTargetIds } from "./overlapping-marker-targets";

function marker(id: string, x: number, y: number, width = 42, height = 46) {
  return { id, left: x, top: y, right: x + width, bottom: y + height };
}

test("keeps both targets at the observed 16 by 9 pixel SmartMap separation", () => {
  const rows = [marker("statue", 0, 9), marker("admin", 16, 0)];
  assert.deepEqual(overlappingMarkerTargetIds(rows, "statue"), ["statue", "admin"]);
  assert.deepEqual(overlappingMarkerTargetIds(rows, "admin"), ["admin", "statue"]);
});

test("excludes separated, corner-only, hidden and indirect targets", () => {
  const rows = [
    marker("root", 0, 0), marker("near", 16, 0), marker("indirect", 32, 0),
    marker("corner", -32, -30), marker("far", 0, 60), marker("hidden", 1, 0, 0, 46),
  ];
  assert.deepEqual(overlappingMarkerTargetIds(rows, "root"), ["root", "near"]);
  assert.deepEqual(overlappingMarkerTargetIds(rows, "missing"), []);
});

test("the result is symmetric apart from the activated target going first", () => {
  for (const dx of [-44, -21, -20, 0, 20, 21, 44]) {
    for (const dy of [-47, -23, -22, 0, 22, 23, 47]) {
      const rows = [marker("a", 0, 0), marker("b", dx, dy, 20, 20)];
      const a = overlappingMarkerTargetIds(rows, "a");
      const b = overlappingMarkerTargetIds(rows, "b");
      assert.equal(a.includes("b"), b.includes("a"));
      assert.equal(a[0], "a");
      assert.equal(b[0], "b");
    }
  }
});

test("labelled pins use individual hit parts, not the transparent 300px wrapper", () => {
  const rows = [
    marker("a", 0, 0), marker("a", 44, 14, 22, 16),
    marker("b", 100, 0), marker("b", 144, 14, 18, 16),
  ];
  assert.deepEqual(overlappingMarkerTargetIds(rows, "a"), ["a"]);
  assert.deepEqual(overlappingMarkerTargetIds(rows, "b"), ["b"]);
  rows.push(marker("c", 58, 7, 10, 24));
  assert.deepEqual(overlappingMarkerTargetIds(rows, "a"), ["a", "c"]);
});
