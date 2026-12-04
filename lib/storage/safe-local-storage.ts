type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage;
}

export function readLocalStorage(
  key: string,
  storage?: StorageLike | null,
): string | null {
  try {
    return resolveStorage(storage)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeLocalStorage(
  key: string,
  value: string,
  storage?: StorageLike | null,
): boolean {
  try {
    const resolved = resolveStorage(storage);
    if (!resolved) return false;
    resolved.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeLocalStorage(
  key: string,
  storage?: StorageLike | null,
): boolean {
  try {
    const resolved = resolveStorage(storage);
    if (!resolved) return false;
    resolved.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
