import assert from "node:assert/strict";
import test from "node:test";
import {
  readLocalStorage,
  removeLocalStorage,
  writeLocalStorage,
} from "./safe-local-storage";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

test("safe-local-storage reads, writes, and removes values cleanly", () => {
  const storage = createMemoryStorage();

  assert.equal(readLocalStorage("missing", storage), null);
  assert.equal(writeLocalStorage("theme", "dark", storage), true);
  assert.equal(readLocalStorage("theme", storage), "dark");
  assert.equal(removeLocalStorage("theme", storage), true);
  assert.equal(readLocalStorage("theme", storage), null);
});

test("safe-local-storage handles missing window (SSR) and null storage without throwing", () => {
  assert.equal(readLocalStorage("key", null), null);
  assert.equal(writeLocalStorage("key", "value", null), false);
  assert.equal(removeLocalStorage("key", null), false);

  assert.equal(readLocalStorage("key"), null);
  assert.equal(writeLocalStorage("key", "value"), false);
  assert.equal(removeLocalStorage("key"), false);
});

test("safe-local-storage catches storage errors such as QuotaExceededError or SecurityError", () => {
  const throwingStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };

  assert.equal(readLocalStorage("key", throwingStorage), null);
  assert.equal(writeLocalStorage("key", "value", throwingStorage), false);
  assert.equal(removeLocalStorage("key", throwingStorage), false);
});
