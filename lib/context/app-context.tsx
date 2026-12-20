"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { startNavigationProgress } from "@/components/navigation-progress";
import type { Facility, FacilityCategory } from "@/lib/types/facility";
import type { TransportMode } from "@/lib/types/graph";
import { FACILITY_CATEGORY_META } from "@/lib/constants/facilities";
import { useMapStyle } from "@/lib/context/map-style-context";
import { scheduleFacilityUrlSync } from "@/lib/context/facility-url-sync";
import { createFacilityNavigationRequest } from "@/lib/navigation/facility-navigation";
import {
  readLocalStorage,
  removeLocalStorage,
  writeLocalStorage,
} from "@/lib/storage/safe-local-storage";
import {
  DEFAULT_VISIBLE_STUDENT_DESTINATIONS,
  readVisibleStudentDestinationsFromProvider,
  resetVisibleStudentDestinations,
  studentDestinationForPath,
  studentDestinationRoute,
  toggleVisibleStudentDestination,
  type StudentDestinationId,
  writeVisibleStudentDestinationsFromProvider,
} from "@/lib/navigation/student-navigation";

interface AppState {
  selectedFacility: Facility | null;
  pendingFacilityId: string | null;
  facilitySheetOpen: boolean;
  searchQuery: string;
  debouncedQuery: string;
  selectedCategories: FacilityCategory[];
  activeTab: StudentDestinationId;
  visibleStudentDestinations: StudentDestinationId[];
  studentNavigationHydrated: boolean;
  mapStyle: "vector" | "satellite";
  defaultTransportMode: TransportMode;
  locationPromptOpen: boolean;
  pendingNavigationFacility: Facility | null;
}

interface AppContextValue extends AppState {
  selectFacility: (facility: Facility | null) => void;
  resolvePendingFacility: (facility: Facility) => void;
  setFacilitySheetOpen: (open: boolean) => void;
  setSearchQuery: (query: string) => void;
  setCategories: (categories: FacilityCategory[]) => void;
  toggleCategory: (category: FacilityCategory) => void;
  setActiveTab: (
    tab: AppState["activeTab"],
    options?: { clearSelection?: boolean; selectFacilityAfter?: Facility }
  ) => void;
  toggleStudentDestination: (destination: StudentDestinationId) => void;
  resetStudentDestinations: () => void;
  setMapStyle: (style: "vector" | "satellite") => void;
  setDefaultTransportMode: (mode: TransportMode) => void;
  setLocationPromptOpen: (open: boolean) => void;
  startFacilityNavigation: (facility: Facility) => void;
  clearPendingNavigationFacility: () => void;
  clearFilters: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEBOUNCE_MS = 300;
const CLOSE_GUARD_MS = 100;
const VALID_CATEGORIES = Object.keys(FACILITY_CATEGORY_META) as FacilityCategory[];
const CATEGORY_FILTER_STORAGE_KEY = "map-filters-v2";
const LEGACY_CATEGORY_FILTER_STORAGE_KEY = "map-filters";
const LEGACY_DEFAULT_CATEGORIES = ["academic", "administrative"];

function isLegacyDefaultSelection(categories: readonly string[]): boolean {
  return (
    categories.length === LEGACY_DEFAULT_CATEGORIES.length &&
    LEGACY_DEFAULT_CATEGORIES.every((category) => categories.includes(category))
  );
}

// Carry a user's own selection over to the versioned key, and drop only the
// value that is indistinguishable from the old build's default. A user who
// deliberately picked exactly those two categories is reset, which is the one
// case the stored data genuinely cannot tell apart.
function migrateLegacyCategoryFilters(): void {
  const legacy = readLocalStorage(LEGACY_CATEGORY_FILTER_STORAGE_KEY);
  if (!legacy) return;

  removeLocalStorage(LEGACY_CATEGORY_FILTER_STORAGE_KEY);
  if (readLocalStorage(CATEGORY_FILTER_STORAGE_KEY)) return;

  try {
    const parsed: unknown = JSON.parse(legacy);
    if (!Array.isArray(parsed) || !parsed.every(isValidCategory)) return;
    if (parsed.length === 0 || isLegacyDefaultSelection(parsed)) return;
    writeLocalStorage(CATEGORY_FILTER_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Unparseable legacy value; the new default applies.
  }
}

function isValidCategory(value: string | null): value is FacilityCategory {
  return value !== null && VALID_CATEGORIES.includes(value as FacilityCategory);
}

export function isFacilityFilterRoute(pathname: string | null | undefined): boolean {
  return pathname === "/" || pathname === "/directory";
}

export function resolveInitialSelectedCategories(
  pathname: string | null | undefined,
  urlCategory: string | null,
): FacilityCategory[] {
  if (isFacilityFilterRoute(pathname) && urlCategory) {
    return urlCategory.split(",").filter(isValidCategory);
  }
  // Default to every category so a first-time visitor sees the whole campus
  return [...VALID_CATEGORIES];
}

export function resolveFacilityQueryHydration(input: {
  pathname: string | null | undefined;
  urlQuery: string;
  lastSyncedSearch: string;
}): string | null {
  if (!isFacilityFilterRoute(input.pathname)) return null;
  const trimmedUrlQuery = input.urlQuery.trim();
  if (trimmedUrlQuery === input.lastSyncedSearch.trim()) return null;
  return input.urlQuery;
}

export function shouldTriggerTabNavigation(
  currentPathname: string,
  targetRoute: string,
): boolean {
  return targetRoute !== currentPathname;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { mapStyle, setMapStyle } = useMapStyle();

  const isFacilityRoute = isFacilityFilterRoute(pathname);
  const initialSearch = isFacilityRoute ? (searchParams.get("q") ?? "") : "";
  const initialFacilityId = isFacilityRoute ? (searchParams.get("facility") ?? null) : null;

  // Initialize from URL only on Map/Directory (never let /events?category=... clobber map filters)
  const [selectedCategories, setSelectedCategories] = useState<FacilityCategory[]>(() =>
    resolveInitialSelectedCategories(pathname, searchParams.get("category")),
  );

  const lastSyncedFacilityId = useRef<string | null>(initialFacilityId);
  const lastSyncedCategory = useRef<FacilityCategory[]>(selectedCategories);
  const lastSyncedSearch = useRef<string>(initialSearch.trim());
  const isUserClosing = useRef(false);
  const isNavigating = useRef(false);
  const lastObservedLocation = useRef<string | null>(`${pathname}?${searchParams.toString()}`);

  // Track if initial hydration from localStorage is complete
  const [isHydrated, setIsHydrated] = useState(false);

  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [pendingFacilityId, setPendingFacilityId] = useState<string | null>(initialFacilityId);
  const [facilitySheetOpen, setFacilitySheetOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [debouncedQuery, setDebouncedQuery] = useState(initialSearch);
  const [activeTab, setActiveTabState] = useState<AppState["activeTab"]>("map");
  const [visibleStudentDestinations, setVisibleStudentDestinations] =
    useState<StudentDestinationId[]>(DEFAULT_VISIBLE_STUDENT_DESTINATIONS);
  const [studentNavigationHydrated, setStudentNavigationHydrated] = useState(false);
  const [defaultTransportMode, setDefaultTransportModeState] = useState<TransportMode>("walking");
  const [locationPromptOpen, setLocationPromptOpen] = useState(false);
  const [pendingNavigationFacility, setPendingNavigationFacility] = useState<Facility | null>(null);

  // Hydrate from localStorage on client-side mount ONCE (not on every searchParams change)
  useEffect(() => {
    try {
      setVisibleStudentDestinations(
        readVisibleStudentDestinationsFromProvider(() => window.localStorage),
      );
    } finally {
      setStudentNavigationHydrated(true);
    }

    // Only treat ?category= as a facility filter on Map or Directory routes
    const currentPathname = window.location.pathname;
    const urlCategory = isFacilityFilterRoute(currentPathname)
      ? new URLSearchParams(window.location.search).get("category")
      : null;
    if (!urlCategory) {
      // Versioned deliberately. Everyone who used the old build has the former
      // academic+administrative default persisted, and a stored value wins over
      // the default below - so without a new key the "show every category" fix
      // would never reach a single returning student.
      //
      // The old key holds two indistinguishable things though: that stale
      // default, and selections a user actually made. Only the former is worth
      // discarding, so migrate anything else across rather than deleting it.
      migrateLegacyCategoryFilters();
      const stored = readLocalStorage(CATEGORY_FILTER_STORAGE_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.every(isValidCategory)) {
            setSelectedCategories(parsed);
          }
        } catch {
          // ignore error
        }
      }
    }

    const savedMode = readLocalStorage("default-transport-mode");
    if (savedMode) {
      setDefaultTransportModeState(savedMode as TransportMode);
    }

    setIsHydrated(true);
  }, []); // Empty dependency - run only once on mount

  const setDefaultTransportMode = useCallback((mode: TransportMode) => {
    setDefaultTransportModeState(mode);
    writeLocalStorage("default-transport-mode", mode);
  }, []);

  // Persist to local storage (only after hydration to avoid overwriting)
  useEffect(() => {
    if (isHydrated) {
      writeLocalStorage(CATEGORY_FILTER_STORAGE_KEY, JSON.stringify(selectedCategories));
    }
  }, [selectedCategories, isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;
    writeVisibleStudentDestinationsFromProvider(
      () => window.localStorage,
      visibleStudentDestinations,
    );
  }, [visibleStudentDestinations, isHydrated]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const currentFacilityId = selectedFacility?.id ?? pendingFacilityId ?? null;

  const navigationTargetRef = useRef<string | null>(null);
  const pendingFacilityRef = useRef<Facility | null>(null);

  useEffect(() => {
    if (navigationTargetRef.current && pathname === navigationTargetRef.current) {
      navigationTargetRef.current = null;

      // Select pending facility if it exists
      if (pendingFacilityRef.current) {
        const facilityToSelect = pendingFacilityRef.current;
        pendingFacilityRef.current = null;
        // Use setTimeout to ensure pathname update has been processed
        setTimeout(() => {
          setSelectedFacility(facilityToSelect);
          setPendingFacilityId(facilityToSelect.id);
        }, 0);
      }

      // Delay resetting isNavigating to allow searchParams to settle
      const timeout = setTimeout(() => {
        isNavigating.current = false;
      }, 100);
      return () => clearTimeout(timeout);
    }
  }, [pathname]);

  useEffect(() => {
    if (isNavigating.current) return;

    const nextSearchParams = searchParams.toString();
    const nextLocation = `${pathname}?${nextSearchParams}`;
    if (lastObservedLocation.current === nextLocation) return;
    lastObservedLocation.current = nextLocation;

    if (!isFacilityFilterRoute(pathname)) return;

    const hydratedQuery = resolveFacilityQueryHydration({
      pathname,
      urlQuery: searchParams.get("q") ?? "",
      lastSyncedSearch: lastSyncedSearch.current,
    });
    if (hydratedQuery !== null) {
      setSearchQuery(hydratedQuery);
      setDebouncedQuery(hydratedQuery);
      lastSyncedSearch.current = hydratedQuery.trim();
    }

    const urlFacilityId = searchParams.get("facility");

    if (isUserClosing.current) return;

    const selectedId = selectedFacility?.id ?? null;
    const currentId = selectedId ?? pendingFacilityId ?? null;

    if (urlFacilityId && urlFacilityId !== currentId) {
      setPendingFacilityId(urlFacilityId);
      if (selectedId !== urlFacilityId) {
        setSelectedFacility(null);
      }
      lastSyncedFacilityId.current = urlFacilityId;
    }
  }, [pathname, pendingFacilityId, searchParams, selectedFacility]);

  useEffect(() => {
    if (isNavigating.current) {
      return;
    }

    if (!isFacilityFilterRoute(pathname)) return;

    return scheduleFacilityUrlSync(() => {
      const params = new URLSearchParams(searchParams.toString());

      if (debouncedQuery.trim()) {
        params.set("q", debouncedQuery.trim());
      } else {
        params.delete("q");
      }

      const hasDefaultDirectoryCategories = pathname === "/directory" &&
        selectedCategories.length === VALID_CATEGORIES.length &&
        VALID_CATEGORIES.every((category) => selectedCategories.includes(category));
      if (selectedCategories.length > 0 && !hasDefaultDirectoryCategories) {
        params.set("category", selectedCategories.join(","));
      } else {
        params.delete("category");
      }

      if (currentFacilityId) {
        params.set("facility", currentFacilityId);
      } else {
        params.delete("facility");
        params.delete("room");
      }

      const nextQueryString = params.toString();
      if (nextQueryString === searchParams.toString()) {
        lastSyncedFacilityId.current = currentFacilityId;
        lastSyncedCategory.current = selectedCategories;
        lastSyncedSearch.current = debouncedQuery.trim();
        return;
      }

      lastSyncedFacilityId.current = currentFacilityId;
      lastSyncedCategory.current = selectedCategories;
      lastSyncedSearch.current = debouncedQuery.trim();
      const newUrl = nextQueryString ? `${pathname}?${nextQueryString}` : pathname;
      router.replace(newUrl, { scroll: false });
    }, () => isNavigating.current, DEBOUNCE_MS);
  }, [debouncedQuery, selectedCategories, currentFacilityId, pathname, router, searchParams]);

  useEffect(() => {
    setActiveTabState(studentDestinationForPath(pathname));
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/") {
      setFacilitySheetOpen(false);
    }
  }, [pathname]);

  const selectFacility = useCallback((facility: Facility | null) => {
    if (facility === null) {
      isUserClosing.current = true;
      setTimeout(() => { isUserClosing.current = false; }, CLOSE_GUARD_MS);
      setFacilitySheetOpen(false);
    }
    setSelectedFacility(facility);
    setPendingFacilityId(facility?.id ?? null);
  }, []);

  const resolvePendingFacility = useCallback((facility: Facility) => {
    if (isUserClosing.current) return;
    if (pendingFacilityId === facility.id && selectedFacility?.id !== facility.id) {
      setSelectedFacility(facility);
      setFacilitySheetOpen(true);
      setSelectedCategories((prev) => (prev.includes(facility.category) ? prev : [...prev, facility.category]));
    }
  }, [pendingFacilityId, selectedFacility?.id, setSelectedCategories]);

  const toggleCategory = useCallback((category: FacilityCategory) => {
    setSelectedCategories((prev) => {
      if (prev.includes(category)) {
        return prev.filter((c) => c !== category);
      }
      return [...prev, category];
    });
  }, [setSelectedCategories]);

  const clearFilters = useCallback(() => {
    setSearchQuery("");
    setSelectedCategories([...VALID_CATEGORIES]);
  }, [setSelectedCategories]);

  const toggleStudentDestination = useCallback((destination: StudentDestinationId) => {
    setVisibleStudentDestinations((current) =>
      toggleVisibleStudentDestination(current, destination),
    );
  }, []);

  const resetStudentDestinations = useCallback(() => {
    setVisibleStudentDestinations(resetVisibleStudentDestinations());
  }, []);

  const clearPendingNavigationFacility = useCallback(() => {
    setPendingNavigationFacility(null);
  }, []);

  const startFacilityNavigation = useCallback((facility: Facility) => {
    const request = createFacilityNavigationRequest(facility);

    setSelectedFacility(null);
    setPendingFacilityId(request.selectedFacilityId);
    setFacilitySheetOpen(false);
    setPendingNavigationFacility(request.facility);
    setSelectedCategories((prev) =>
      prev.includes(request.facility.category) ? prev : [...prev, request.facility.category]
    );
    setActiveTabState("map");

    if (!shouldTriggerTabNavigation(pathname, request.route)) {
      return;
    }

    isNavigating.current = true;
    navigationTargetRef.current = request.route;
    startNavigationProgress();
    router.push(request.route, { scroll: false });
  }, [pathname, router, setSelectedCategories]);

  const setActiveTab = useCallback((
    tab: AppState["activeTab"],
    options?: { clearSelection?: boolean; selectFacilityAfter?: Facility }
  ) => {
    const targetRoute = studentDestinationRoute(tab);

    if (!shouldTriggerTabNavigation(pathname, targetRoute)) {
      if (options?.clearSelection) {
        setSelectedFacility(null);
        setPendingFacilityId(null);
      }
      if (options?.selectFacilityAfter) {
        setSelectedFacility(options.selectFacilityAfter);
        setPendingFacilityId(options.selectFacilityAfter.id);
      }
      setActiveTabState(tab);
      return;
    }

    if (options?.clearSelection) {
      setSelectedFacility(null);
      setPendingFacilityId(null);
    }

    const params = new URLSearchParams();
    // Only map/directory use facility search + category filters.
    // Keeping these params on other tabs causes collisions (e.g. Events has its own `category`).
    const shouldIncludeFacilityFilters = isFacilityFilterRoute(targetRoute);
    if (shouldIncludeFacilityFilters) {
      if (debouncedQuery.trim()) {
        params.set("q", debouncedQuery.trim());
      }
      if (selectedCategories.length > 0) {
        params.set("category", selectedCategories.join(","));
      }
    }

    if (shouldIncludeFacilityFilters) {
      // Only include facility ID if not selecting after navigation
      const facilityId = selectedFacility?.id ?? pendingFacilityId;
      if (facilityId && !options?.clearSelection && !options?.selectFacilityAfter) {
        params.set("facility", facilityId);
      }
    }

    const queryString = params.toString();
    const fullUrl = queryString ? `${targetRoute}?${queryString}` : targetRoute;

    isNavigating.current = true;
    navigationTargetRef.current = targetRoute;

    // Store facility to select after navigation
    if (options?.selectFacilityAfter) {
      pendingFacilityRef.current = options.selectFacilityAfter;
    }

    setActiveTabState(tab);
    startNavigationProgress();
    router.push(fullUrl, { scroll: false });
  }, [pathname, router, debouncedQuery, selectedCategories, selectedFacility?.id, pendingFacilityId]);

  const value = useMemo<AppContextValue>(() => ({
    selectedFacility,
    pendingFacilityId,
    facilitySheetOpen,
    searchQuery,
    debouncedQuery,
    selectedCategories,
    setCategories: setSelectedCategories,
    toggleCategory,
    activeTab,
    visibleStudentDestinations,
    studentNavigationHydrated,
    mapStyle,
    defaultTransportMode,
    locationPromptOpen,
    pendingNavigationFacility,
    selectFacility,
    resolvePendingFacility,
    setFacilitySheetOpen,
    setSearchQuery,
    setActiveTab,
    toggleStudentDestination,
    resetStudentDestinations,
    setMapStyle,
    setDefaultTransportMode,
    setLocationPromptOpen,
    startFacilityNavigation,
    clearPendingNavigationFacility,
    clearFilters,
  }), [
    selectedFacility,
    pendingFacilityId,
    facilitySheetOpen,
    searchQuery,
    debouncedQuery,
    selectedCategories,
    activeTab,
    visibleStudentDestinations,
    studentNavigationHydrated,
    mapStyle,
    defaultTransportMode,
    locationPromptOpen,
    pendingNavigationFacility,
    selectFacility,
    resolvePendingFacility,
    setFacilitySheetOpen,
    setSearchQuery,
    setSelectedCategories,
    toggleCategory,
    setActiveTab,
    toggleStudentDestination,
    resetStudentDestinations,
    setMapStyle,
    setDefaultTransportMode,
    setLocationPromptOpen,
    startFacilityNavigation,
    clearPendingNavigationFacility,
    clearFilters,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within AppProvider");
  }
  return context;
}
