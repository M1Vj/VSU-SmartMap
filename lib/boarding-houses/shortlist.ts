export const SHORTLIST_STORAGE_KEY = "boarding-houses-shortlist-v1";
export const MAX_COMPARE_LISTINGS = 3;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function safeGetStorageItem(
  key: string,
  storage?: StorageLike | null,
): string | null {
  const target = resolveStorage(storage);
  if (!target) return null;
  try {
    return target.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetStorageItem(
  key: string,
  value: string,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemoveStorageItem(
  key: string,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function normalizeShortlistIds(
  ids: readonly unknown[],
  max: number = MAX_COMPARE_LISTINGS,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of ids) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= max) break;
  }
  return result;
}

export function loadShortlistIds(
  storage?: StorageLike | null,
  max: number = MAX_COMPARE_LISTINGS,
): string[] {
  const raw = safeGetStorageItem(SHORTLIST_STORAGE_KEY, storage);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeShortlistIds(parsed, max) : [];
  } catch {
    return [];
  }
}

export function saveShortlistIds(
  ids: readonly string[],
  storage?: StorageLike | null,
  max: number = MAX_COMPARE_LISTINGS,
): string[] {
  const normalized = normalizeShortlistIds(ids, max);
  safeSetStorageItem(SHORTLIST_STORAGE_KEY, JSON.stringify(normalized), storage);
  return normalized;
}

export function addShortlistId(
  current: readonly string[],
  id: string,
  max: number = MAX_COMPARE_LISTINGS,
): { ids: string[]; added: boolean; reachedLimit: boolean } {
  const trimmed = id.trim();
  const normalized = normalizeShortlistIds(current, max);
  if (!trimmed) return { ids: normalized, added: false, reachedLimit: false };
  if (normalized.includes(trimmed)) {
    return { ids: normalized, added: false, reachedLimit: false };
  }
  if (normalized.length >= max) {
    return { ids: normalized, added: false, reachedLimit: true };
  }
  return { ids: [...normalized, trimmed], added: true, reachedLimit: false };
}

export function removeShortlistId(
  current: readonly string[],
  id: string,
): string[] {
  return current.filter((item) => item !== id);
}

export function toggleShortlistId(
  current: readonly string[],
  id: string,
  max: number = MAX_COMPARE_LISTINGS,
): { ids: string[]; saved: boolean; reachedLimit: boolean } {
  if (current.includes(id)) {
    return {
      ids: removeShortlistId(current, id),
      saved: false,
      reachedLimit: false,
    };
  }
  const result = addShortlistId(current, id, max);
  return {
    ids: result.ids,
    saved: result.added,
    reachedLimit: result.reachedLimit,
  };
}

export function clearShortlistIds(storage?: StorageLike | null): string[] {
  safeRemoveStorageItem(SHORTLIST_STORAGE_KEY, storage);
  return [];
}

export type MoveInCashInput = {
  readonly priceMin: number | null | undefined;
  readonly advanceMonths?: number | null;
  readonly depositMonths?: number | null;
};

export type MoveInCashBreakdown = {
  readonly firstMonthRent: number;
  readonly advanceMonths: number;
  readonly depositMonths: number;
  readonly advanceAmount: number;
  readonly depositAmount: number;
  readonly totalMonths: number;
  readonly totalMoveInCash: number;
};

/**
 * Calculates the estimated upfront cash needed on move-in day:
 *   `priceMin * (1 + (advanceMonths ?? 0) + (depositMonths ?? 0))`
 * Returns `null` when `priceMin` is missing or not a positive finite number.
 */
export function calculateMoveInCash(
  input: MoveInCashInput,
): MoveInCashBreakdown | null {
  const { priceMin } = input;
  if (priceMin == null || !Number.isFinite(priceMin) || priceMin <= 0) {
    return null;
  }

  const advanceMonths =
    input.advanceMonths != null &&
    Number.isFinite(input.advanceMonths) &&
    input.advanceMonths > 0
      ? input.advanceMonths
      : 0;
  const depositMonths =
    input.depositMonths != null &&
    Number.isFinite(input.depositMonths) &&
    input.depositMonths > 0
      ? input.depositMonths
      : 0;

  const firstMonthRent = priceMin;
  const advanceAmount = priceMin * advanceMonths;
  const depositAmount = priceMin * depositMonths;
  const totalMonths = 1 + advanceMonths + depositMonths;
  const totalMoveInCash = priceMin * totalMonths;

  return {
    firstMonthRent,
    advanceMonths,
    depositMonths,
    advanceAmount,
    depositAmount,
    totalMonths,
    totalMoveInCash,
  };
}

export function formatPesoAmount(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
  }).format(value);
}
