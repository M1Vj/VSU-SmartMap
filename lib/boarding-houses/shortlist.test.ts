import test from "node:test";
import assert from "node:assert/strict";

import {
  addShortlistId,
  calculateMoveInCash,
  clearShortlistIds,
  loadShortlistIds,
  MAX_COMPARE_LISTINGS,
  removeShortlistId,
  safeGetStorageItem,
  safeSetStorageItem,
  saveShortlistIds,
  toggleShortlistId,
  type StorageLike,
} from "./shortlist.ts";

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error("SecurityError: storage blocked");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
}

test("safe storage wrappers swallow private-browsing and quota errors", () => {
  const broken = createThrowingStorage();
  assert.equal(safeGetStorageItem("k", broken), null);
  assert.equal(safeSetStorageItem("k", "v", broken), false);
  assert.deepEqual(loadShortlistIds(broken), []);
  assert.deepEqual(clearShortlistIds(broken), []);
});

test("shortlist persists, deduplicates, and caps at MAX_COMPARE_LISTINGS (3)", () => {
  const storage = createMemoryStorage();

  let current = loadShortlistIds(storage);
  assert.deepEqual(current, []);

  let res = addShortlistId(current, "bh-1");
  assert.equal(res.added, true);
  assert.equal(res.reachedLimit, false);
  current = saveShortlistIds(res.ids, storage);

  res = addShortlistId(current, "bh-2");
  current = saveShortlistIds(res.ids, storage);

  res = addShortlistId(current, "bh-3");
  current = saveShortlistIds(res.ids, storage);

  assert.equal(current.length, MAX_COMPARE_LISTINGS);
  assert.deepEqual(loadShortlistIds(storage), ["bh-1", "bh-2", "bh-3"]);

  // Adding a 4th hits the limit without mutating the 3 saved items.
  const fourth = addShortlistId(current, "bh-4");
  assert.equal(fourth.added, false);
  assert.equal(fourth.reachedLimit, true);
  assert.deepEqual(fourth.ids, ["bh-1", "bh-2", "bh-3"]);

  // Duplicate add is a no-op, not a limit error.
  const dup = addShortlistId(current, "bh-2");
  assert.equal(dup.added, false);
  assert.equal(dup.reachedLimit, false);

  // Toggle removes an existing item, then lets a new one be added.
  const toggledOff = toggleShortlistId(current, "bh-2");
  assert.equal(toggledOff.saved, false);
  assert.deepEqual(toggledOff.ids, ["bh-1", "bh-3"]);

  const toggledOn = toggleShortlistId(toggledOff.ids, "bh-4");
  assert.equal(toggledOn.saved, true);
  assert.deepEqual(toggledOn.ids, ["bh-1", "bh-3", "bh-4"]);

  const afterRemove = removeShortlistId(toggledOn.ids, "bh-1");
  assert.deepEqual(afterRemove, ["bh-3", "bh-4"]);

  saveShortlistIds(afterRemove, storage);
  assert.deepEqual(clearShortlistIds(storage), []);
  assert.deepEqual(loadShortlistIds(storage), []);
});

test("calculateMoveInCash computes first month + advance + deposit breakdown", () => {
  const standard = calculateMoveInCash({
    priceMin: 2500,
    advanceMonths: 1,
    depositMonths: 1,
  });
  assert.deepEqual(standard, {
    firstMonthRent: 2500,
    advanceMonths: 1,
    depositMonths: 1,
    advanceAmount: 2500,
    depositAmount: 2500,
    totalMonths: 3,
    totalMoveInCash: 7500,
  });

  // Zero advance/deposit still requires first month rent.
  const zeroMoveIn = calculateMoveInCash({
    priceMin: 1800,
    advanceMonths: 0,
    depositMonths: 0,
  });
  assert.equal(zeroMoveIn?.totalMoveInCash, 1800);
  assert.equal(zeroMoveIn?.totalMonths, 1);

  // Null/omitted advance & deposit default to 0.
  const unspecified = calculateMoveInCash({
    priceMin: 2000,
    advanceMonths: null,
    depositMonths: undefined,
  });
  assert.equal(unspecified?.totalMoveInCash, 2000);

  // Unpriced or non-positive returns null.
  assert.equal(calculateMoveInCash({ priceMin: null, advanceMonths: 1, depositMonths: 1 }), null);
  assert.equal(calculateMoveInCash({ priceMin: 0, advanceMonths: 1, depositMonths: 1 }), null);
  assert.equal(calculateMoveInCash({ priceMin: -500 }), null);
});
