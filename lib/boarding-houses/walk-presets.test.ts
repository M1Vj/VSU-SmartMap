import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_WALK_PRESET_ID,
  findMatchingWalkPreset,
  getWalkPresetById,
  VSU_WALK_PRESETS,
} from "./walk-presets.ts";

test("provides all 7 VSU campus walk presets with valid Baybay campus coordinates", () => {
  assert.equal(VSU_WALK_PRESETS.length, 7);

  const ids = VSU_WALK_PRESETS.map((preset) => preset.id);
  assert.deepEqual(ids, [
    "main_gate",
    "cas",
    "cet",
    "cfnr",
    "library",
    "lower_campus",
    "vsu_market",
  ]);

  for (const preset of VSU_WALK_PRESETS) {
    assert.ok(preset.shortLabel.length > 0);
    assert.ok(preset.label.length > 0);
    // All VSU Baybay main campus coordinates lie near lat 10.73..10.76, lng 124.78..124.81.
    assert.ok(
      preset.coordinates.lat > 10.73 && preset.coordinates.lat < 10.76,
      `${preset.id} lat ${preset.coordinates.lat} out of VSU campus bounds`,
    );
    assert.ok(
      preset.coordinates.lng > 124.78 && preset.coordinates.lng < 124.81,
      `${preset.id} lng ${preset.coordinates.lng} out of VSU campus bounds`,
    );
  }
});

test("getWalkPresetById resolves known presets and returns null for unknown IDs", () => {
  const mainGate = getWalkPresetById(DEFAULT_WALK_PRESET_ID);
  assert.equal(mainGate?.shortLabel, "Main Gate");

  const cas = getWalkPresetById("cas");
  assert.equal(cas?.shortLabel, "CAS");

  assert.equal(getWalkPresetById("unknown"), null);
  assert.equal(getWalkPresetById(null), null);
});

test("findMatchingWalkPreset matches coordinates near a known preset and returns null far away", () => {
  const library = getWalkPresetById("library")!;
  const matched = findMatchingWalkPreset({
    lat: library.coordinates.lat + 0.00005,
    lng: library.coordinates.lng,
  });
  assert.equal(matched?.id, "library");

  const farAway = findMatchingWalkPreset({ lat: 10.8, lng: 124.9 });
  assert.equal(farAway, null);
});
