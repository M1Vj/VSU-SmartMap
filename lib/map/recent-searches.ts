import {
  readLocalStorage,
  removeLocalStorage,
  writeLocalStorage,
} from "../storage/safe-local-storage";

export type RecentSearch = {
  id: string;
  name: string;
};

type RecentSearchStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const RECENT_SEARCHES_KEY = "vsu-recent-searches";
export const MAX_RECENT_SEARCHES = 5;

export function readRecentSearches(storage?: RecentSearchStorage | null): RecentSearch[] {
  const raw = readLocalStorage(RECENT_SEARCHES_KEY, storage);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentSearch =>
        typeof item?.id === "string" && typeof item?.name === "string"
      )
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function writeRecentSearches(
  storage: RecentSearchStorage | null | undefined,
  searches: RecentSearch[],
) {
  writeLocalStorage(
    RECENT_SEARCHES_KEY,
    JSON.stringify(searches.slice(0, MAX_RECENT_SEARCHES)),
    storage,
  );
}

export function pushRecentSearch(
  storage: RecentSearchStorage | null | undefined,
  search: RecentSearch,
  currentSearches = readRecentSearches(storage),
) {
  const next = [
    search,
    ...currentSearches.filter((recent) => recent.id !== search.id),
  ].slice(0, MAX_RECENT_SEARCHES);

  writeRecentSearches(storage, next);
  return next;
}

export function clearRecentSearches(storage?: RecentSearchStorage | null) {
  removeLocalStorage(RECENT_SEARCHES_KEY, storage);
}
