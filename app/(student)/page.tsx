"use client";

import dynamic from "next/dynamic";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { MapContainerClient } from "@/components/map/map-container";
import { MapSearchPanel } from "@/components/map/map-search-panel";
import type { Facility } from "@/lib/types/facility";
import { BoardingHouseMapPopupCard } from "@/components/map/boarding-house-map-popup-card";
import { MapMarkerPopupShell } from "@/components/map/map-marker-popup-shell";
import type { BoardingHouseSummary } from "@/lib/boarding-houses/types";
import type { BoardingHouseMapItem, MapItem } from "@/lib/types/map";
import { getFacilitiesLite } from "@/lib/supabase/queries/facilities";
import {
  getPublicBoardingHouseSummaries,
  keepPublicBoardingHouses,
} from "@/lib/boarding-houses/public-client";
import { toBoardingHouseMapEntity } from "@/lib/boarding-houses/filters";
import { useApp } from "@/lib/context/app-context";
import { Button } from "@/components/ui/button";
import {
  Plus,
  Route,
  Clock,
  Footprints,
  Car,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  CornerUpLeft,
  CornerUpRight,
  ArrowUp,
  Navigation2,
  GitFork,
} from "lucide-react";
import { getCachedFacilities, setCachedFacilities } from "@/lib/cache/facilities-cache";
import { getCachedBoardingHouses, setCachedBoardingHouses } from "@/lib/cache/boarding-houses-cache";
import { getCachedNavigationGraph, setCachedNavigationGraph } from "@/lib/cache/navigation-cache";
import { searchRooms } from "@/lib/supabase/queries/rooms";
import { getMapNodes, getMapEdges } from "@/lib/supabase/queries/navigation";
import { setCachedRooms } from "@/lib/cache/rooms-cache";
import { useGeolocation } from "@/hooks/use-geolocation";
import type { LatLng } from "leaflet";
import type { TransportMode } from "@/lib/types/graph";
import { filterGraphToRoutingBoundary } from "@/lib/pathfinding/transition-gates";
import { clampPointToVsuCampus } from "@/lib/map/vsu-campus-boundary";
import { doesNavigationOwnViewport } from "@/lib/navigation/map-camera-policy";
import { createRouteAnnouncementTracker } from "@/lib/navigation/route-announcement";
import {
  areFacilityMarkerListsEquivalent,
  getVisibleFacilitiesForMapLoad,
} from "@/lib/map/facility-marker-list";
import { toast } from "sonner";
import { VSU_MAIN_GATE } from "@/lib/constants/map";
import { cn } from "@/lib/utils";
import {
  createMapRuntimeController,
  getRouteFacingEndpoint,
} from "@/lib/map/map-runtime";
import { calculateTime } from "@/lib/pathfinding/astar";
import {
  deriveTurnByTurnSteps,
  formatMeters,
  getActiveStepIndex,
  projectPointOntoRoute,
  shouldTriggerLiveReroute,
  type TurnManeuver,
} from "@/lib/navigation/turn-by-turn";
import type {
  NavigationRequestMetadata,
  NavigationRouteInsights,
} from "@/components/map/navigation-layer";
const loadNavigationLayer = () => import("@/components/map/navigation-layer");
const loadManualStartPin = () => import("@/components/map/manual-start-pin");

const SW_CONTROL_TIMEOUT_MS = 1500;

async function waitForServiceWorkerControl() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }

  const serviceWorker = navigator.serviceWorker;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const listenerCleanup: { fn: (() => void) | null } = { fn: null };

  const waitForControl = (async () => {
    try {
      await navigator.serviceWorker.ready;
    } catch {
      return;
    }
    if (serviceWorker.controller) return;

    await new Promise<void>((resolve) => {
      const handleControllerChange = () => {
        serviceWorker.removeEventListener("controllerchange", handleControllerChange);
        listenerCleanup.fn = null;
        resolve();
      };
      listenerCleanup.fn = () => {
        serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      };
      serviceWorker.addEventListener("controllerchange", handleControllerChange, { once: true });
      if (serviceWorker.controller) handleControllerChange();
    });
  })();

  const timeoutPromise = new Promise<void>((resolve) => {
    timeoutId = setTimeout(resolve, SW_CONTROL_TIMEOUT_MS);
  });

  try {
    await Promise.race([waitForControl, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    listenerCleanup.fn?.();
  }
}

async function preloadNavigationLayer() {
  await waitForServiceWorkerControl();
  await Promise.all([loadNavigationLayer(), loadManualStartPin()]);
}

const MapSelectionLayer = dynamic(
  () => import("@/components/map/map-selection-layer").then((m) => m.MapSelectionLayer),
  { ssr: false },
);

const UserLocationControl = dynamic(
  () => import("@/components/map/user-location-control").then((m) => m.UserLocationControl),
  { ssr: false },
);

const Campus3dControl = dynamic(
  () => import("@/components/map/campus-3d-control").then((m) => m.Campus3dControl),
  { ssr: false },
);

const NavigationLayer = dynamic(
  () => loadNavigationLayer().then((m) => m.NavigationLayer),
  { ssr: false },
);

const ManualStartPin = dynamic(
  () => loadManualStartPin().then((m) => m.ManualStartPin),
  { ssr: false },
);

const SuggestAddModal = dynamic(
  () => import("@/components/suggestions/suggest-add-modal").then((m) => m.SuggestAddModal),
  { ssr: false },
);

const ReportRouteDialog = dynamic(
  () => import("@/components/navigation/report-route-dialog").then((m) => m.ReportRouteDialog),
  { ssr: false },
);

const DIRECTIONS_UNAVAILABLE_MESSAGE = "Directions are unavailable right now. The map still works.";
type RefreshState = "loading" | "fresh" | "stale" | "unavailable";

export default function HomePage() {
  return (
    <Suspense fallback={<HomePageSkeleton />}>
      <HomePageContent />
    </Suspense>
  );
}

function HomePageSkeleton() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 bg-background px-4 py-10 md:px-6">
      <div className="h-[560px] rounded-xl border border-border bg-muted animate-pulse" />
    </main>
  );
}

function HomePageContent() {
  return <MapTab />;
}

function isOfflineCacheSession() {
  return Boolean(
    typeof window !== "undefined" &&
      ((window as typeof window & { __VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__?: boolean })
        .__VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__ ||
        (typeof document !== "undefined" &&
          Boolean(document.querySelector('meta[name="vsu-offline-cache"]'))) ||
        navigator.onLine === false),
  );
}

function MapTab() {
  const searchParams = useSearchParams();
  useEffect(() => {
    if (searchParams.get("auth_error") !== "oauth") return;
    toast.error("Sign-in didn’t finish. Open a pin to try again.", { id: "map-sign-in" });
    const url = new URL(window.location.href);
    url.searchParams.delete("auth_error");
    window.history.replaceState(window.history.state, "", url);
  }, [searchParams]);
  const {
    selectedFacility,
    selectFacility,
    pendingFacilityId,
    pendingNavigationFacility,
    resolvePendingFacility,
    clearPendingNavigationFacility,
    debouncedQuery,
    selectedCategories,
  } = useApp();
  const [items, setItems] = useState<readonly Facility[]>([]);
  const [filtered, setFiltered] = useState<readonly MapItem[]>([]);
  const [boardingHouses, setBoardingHouses] = useState<readonly BoardingHouseSummary[]>([]);
  const [selectedBoardingHouse, setSelectedBoardingHouse] =
    useState<BoardingHouseMapItem | null>(null);
  const [showBoardingHouses, setShowBoardingHouses] = useState(false);
  const [isBoardingLoading, setIsBoardingLoading] = useState(false);
  const boardingOverlayHydratedRef = useRef(false);
  const consumedBoardingHouseParamRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [facilityRefreshState, setFacilityRefreshState] = useState<RefreshState>("loading");
  const [navigationRefreshState, setNavigationRefreshState] = useState<RefreshState>("loading");
  // Bumping this re-runs the initial load. Without it the only way out of the
  // "Unable to load map data" overlay was for the student to reload the page.
  const [reloadKey, setReloadKey] = useState(0);
  const handleRetryLoad = useCallback(() => {
    setError(null);
    setIsLoading(true);
    setReloadKey((value) => value + 1);
  }, []);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [graphData, setGraphData] = useState<{ nodes: MapNode[]; edges: MapEdge[] }>({ nodes: [], edges: [] });
  const [navigationGraphError, setNavigationGraphError] = useState<string | null>(null);
  const loadFiltersRef = useRef({ debouncedQuery, selectedCategories });
  const requestedBoardingHouseId = searchParams.get("boardingHouse");
  const hasBoardingUrlFlag = searchParams.get("boarding") === "1";

  useEffect(() => {
    void preloadNavigationLayer().catch(() => undefined);
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("boarding-houses-map-overlay");
      if (hasBoardingUrlFlag || requestedBoardingHouseId) {
        setShowBoardingHouses(true);
        localStorage.setItem("boarding-houses-map-overlay", "true");
      } else {
        setShowBoardingHouses(stored === "true");
      }
    } catch {
      if (hasBoardingUrlFlag || requestedBoardingHouseId) {
        setShowBoardingHouses(true);
      }
    } finally {
      boardingOverlayHydratedRef.current = true;
    }
  }, [hasBoardingUrlFlag, requestedBoardingHouseId]);

  useEffect(() => {
    if (!boardingOverlayHydratedRef.current) return;
    try {
      localStorage.setItem("boarding-houses-map-overlay", String(showBoardingHouses));
    } catch {
      // Ignore storage write errors (e.g. private browsing / quota exceeded).
    }
  }, [showBoardingHouses]);

  useEffect(() => {
    if (!showBoardingHouses && !requestedBoardingHouseId) {
      setBoardingHouses([]);
      setSelectedBoardingHouse(null);
      setIsBoardingLoading(false);
      return;
    }

    let cancelled = false;
    async function loadBoardingHouses() {
      setIsBoardingLoading(true);
      let safeCached: BoardingHouseSummary[] = [];
      try {
        const cached = await getCachedBoardingHouses();
        // Offline/stale safety: a listing suspended/unverified after caching must
        // not appear on the map, so re-filter the cached list to published+verified.
        safeCached = cached ? keepPublicBoardingHouses(cached) : [];
        if (!cancelled && safeCached.length) {
          setBoardingHouses(safeCached);
        }

        const data = await getPublicBoardingHouseSummaries();
        if (cancelled) return;

        if (!data) {
          if (!safeCached.length) {
            toast.error("Unable to load boarding house markers.");
            setBoardingHouses([]);
          }
        } else {
          // Also guard the freshly-fetched list in case the API ever returns
          // non-public listings (defense in depth before building markers).
          setBoardingHouses(keepPublicBoardingHouses(data));
          void setCachedBoardingHouses(data);
        }
      } catch (loadError) {
        console.warn("Failed to load boarding house markers", loadError);
        if (!cancelled && !safeCached.length) {
          toast.error("Unable to load boarding house markers.");
          setBoardingHouses([]);
        }
      } finally {
        if (!cancelled) {
          setIsBoardingLoading(false);
        }
      }
    }

    void loadBoardingHouses();
    return () => {
      cancelled = true;
    };
  }, [requestedBoardingHouseId, showBoardingHouses]);

  useEffect(() => {
    if (!requestedBoardingHouseId) {
      consumedBoardingHouseParamRef.current = null;
      return;
    }
    if (!boardingHouses.length) return;
    if (consumedBoardingHouseParamRef.current === requestedBoardingHouseId) return;

    const match = boardingHouses.find((listing) => listing.id === requestedBoardingHouseId);
    if (match) {
      consumedBoardingHouseParamRef.current = requestedBoardingHouseId;
      selectFacility(null);
      setSelectedBoardingHouse(toBoardingHouseMapEntity(match));
    }
  }, [boardingHouses, requestedBoardingHouseId, selectFacility]);

  useEffect(() => {
    loadFiltersRef.current = { debouncedQuery, selectedCategories };
  }, [debouncedQuery, selectedCategories]);

  useEffect(() => {
      let cancelled = false;
      let roomsIdleId: number | null = null;
      let roomsTimeoutId: ReturnType<typeof setTimeout> | null = null;
      const idleWindow = window as Window & {
        requestIdleCallback?: (
          callback: IdleRequestCallback,
          options?: IdleRequestOptions,
        ) => number;
        cancelIdleCallback?: (handle: number) => void;
      };

      const applyFacilitySnapshot = (facilities: readonly Facility[]) => {
        if (cancelled) return;
        const { debouncedQuery: currentQuery, selectedCategories: currentCategories } = loadFiltersRef.current;
        const visibleFacilities = getVisibleFacilitiesForMapLoad(
          facilities,
          currentQuery,
          currentCategories,
        );

        setItems((current) =>
          areFacilityMarkerListsEquivalent(current, facilities) ? current : facilities
        );
        setFiltered((current) => {
          const currentFacilities = current.filter(
            (entry): entry is Facility => entry.kind !== "boarding_house",
          );
          if (
            currentFacilities.length === current.length &&
            areFacilityMarkerListsEquivalent(currentFacilities, visibleFacilities)
          ) {
            return current;
          }
          return visibleFacilities;
        });
      };

      const load = async () => {
        setNavigationGraphError(null);
        setFacilityRefreshState("loading");
        setNavigationRefreshState("loading");
        const [cached, cachedNav] = await Promise.all([
          getCachedFacilities(),
          getCachedNavigationGraph(),
        ]);
        if (cancelled) return;
        
        if (cached && cached.length > 0) {
          applyFacilitySnapshot(cached);
          setIsLoading(false);
        } else {
          setIsLoading(true);
        }

        const cachedGraph = cachedNav
          ? filterGraphToRoutingBoundary(cachedNav.nodes, cachedNav.edges)
          : null;
        const cachedGraphAvailable = Boolean(cachedGraph?.nodes.length && cachedGraph.edges.length);
        if (cachedGraph && !cancelled) setGraphData(cachedGraph);
        if (cached?.length) setFacilityRefreshState("loading");
        if (cachedGraphAvailable) setNavigationRefreshState("loading");

        if (!cached?.length && isOfflineCacheSession()) {
          setError(cachedGraphAvailable
            ? "Facilities are not cached. Reconnect to load them."
            : "Map data has not been cached on this device yet. Reconnect once to save the campus map for offline use.");
          setFacilityRefreshState("unavailable");
          if (cachedGraphAvailable) {
            setNavigationGraphError(null);
            setNavigationRefreshState("stale");
          } else {
            setNavigationGraphError(DIRECTIONS_UNAVAILABLE_MESSAGE);
            setNavigationRefreshState("unavailable");
          }
          setItems([]);
          setFiltered([]);
          setIsLoading(false);
          return;
        }

        const loadNavigation = async () => {
           try {
             const [nodesRes, edgesRes] = await Promise.all([
               getMapNodes(),
               getMapEdges()
             ]);
             if (cancelled) return;
             
             // These resolve to { data, error } rather than throwing, so a
             // failed query used to fall straight through this branch: the
             // catch never ran, the graph stayed empty, and directions were
             // silently unavailable with no message and no retry.
             if (nodesRes.error || edgesRes.error) {
               throw nodesRes.error ?? edgesRes.error;
             }

             const remoteGraph = nodesRes.data && edgesRes.data
               ? filterGraphToRoutingBoundary(nodesRes.data, edgesRes.data)
               : null;
             if (remoteGraph?.nodes.length && remoteGraph.edges.length && nodesRes.data && edgesRes.data) {
               setGraphData(remoteGraph);
               setNavigationGraphError(null);
               setNavigationRefreshState("fresh");
               await setCachedNavigationGraph(nodesRes.data, edgesRes.data);
             } else if (!cachedGraphAvailable) {
               setNavigationRefreshState("unavailable");
               setNavigationGraphError(DIRECTIONS_UNAVAILABLE_MESSAGE);
               toast.error(DIRECTIONS_UNAVAILABLE_MESSAGE);
             } else {
               setNavigationRefreshState("stale");
             }
           } catch (e) {
             console.warn("Failed to sync navigation graph", e);
             if (!cancelled && cachedGraphAvailable) {
               setNavigationRefreshState("stale");
             } else if (!cancelled) {
               setNavigationRefreshState("unavailable");
               setNavigationGraphError(DIRECTIONS_UNAVAILABLE_MESSAGE);
               toast.error(DIRECTIONS_UNAVAILABLE_MESSAGE);
             }
           }
        };

        // Pre-fetch rooms for search indexing/offline use once the browser is idle
        // so it never competes with initial map tiles, facilities, or navigation graph.
        const loadRooms = async () => {
          try {
            const { data: roomData } = await searchRooms({ term: "", includeFacility: true });
            if (roomData) {
              setCachedRooms(roomData);
            }
          } catch (e) {
            console.warn("Failed to pre-fetch rooms for offline cache", e);
          }
        };

        const scheduleRoomsPrefetch = () => {
          if (cancelled) return;
          if (typeof idleWindow.requestIdleCallback === "function") {
            roomsIdleId = idleWindow.requestIdleCallback(
              () => {
                roomsIdleId = null;
                if (!cancelled) {
                  void loadRooms();
                }
              },
              { timeout: 1500 },
            );
          } else {
            roomsTimeoutId = setTimeout(() => {
              roomsTimeoutId = null;
              if (!cancelled) {
                void loadRooms();
              }
            }, 1500);
          }
        };

        const fetchFacilities = async (fallbackCache: Facility[] | null) => {
          const handleFailure = () => {
            if (cancelled) return;
            if (fallbackCache && fallbackCache.length > 0) {
              setError(null);
              setFacilityRefreshState("stale");
            } else {
              setFacilityRefreshState("unavailable");
              setError("Unable to load map data. Please try again later.");
              setItems([]);
              setFiltered([]);
            }
            setIsLoading(false);
          };

          try {
            const { data, error: fetchError } = await getFacilitiesLite();
            if (cancelled) return;

            if (fetchError || !data) {
              handleFailure();
              return;
            }

            // Cast Lite objects to Facility for now since coordinates/etc match.
            // The components will need to handle missing descriptions if they try to access them.
            // We'll fix the cache logic to handle Lite objects in a moment or cast it.
            setCachedFacilities(data as unknown as Facility[]);
            applyFacilitySnapshot(data as unknown as Facility[]);
            setError(null);
            setFacilityRefreshState("fresh");
            setIsLoading(false);
          } catch (loadError) {
            console.warn("Failed to load facilities", loadError);
            handleFailure();
          }
        };

        void Promise.all([fetchFacilities(cached), loadNavigation()]);
        scheduleRoomsPrefetch();
      };

      void load();

      return () => {
        cancelled = true;
        if (roomsIdleId !== null && typeof idleWindow.cancelIdleCallback === "function") {
          idleWindow.cancelIdleCallback(roomsIdleId);
        }
        if (roomsTimeoutId !== null) {
          clearTimeout(roomsTimeoutId);
        }
      };
  }, [reloadKey]);

  useEffect(() => {
    if (!items.length || !pendingFacilityId) return;
    if (selectedFacility?.id === pendingFacilityId) return;

    const match = items.find((facility) => facility.id === pendingFacilityId);
    if (match) {
      resolvePendingFacility(match);
    }
  }, [items, pendingFacilityId, selectedFacility, resolvePendingFacility]);

  // The map overlay is a simple on/off toggle (detailed price/amenity filtering
  // lives on the listings page). boardingHouses is already restricted to
  // published+verified; memoize the entity mapping and combined searchable list
  // so boarding houses are filtered through filterMapItems when searching and
  // MapMarker's memoization is not defeated by fresh array/object identities.
  const boardingHouseEntities = useMemo(
    () => boardingHouses.map((listing) => toBoardingHouseMapEntity(listing)),
    [boardingHouses],
  );

  const searchableItems = useMemo<readonly MapItem[]>(
    () => (showBoardingHouses ? [...items, ...boardingHouseEntities] : items),
    [items, showBoardingHouses, boardingHouseEntities],
  );

  const handleSearchResultsChange = useCallback((results: MapItem[]) => {
    setFiltered(results);
  }, []);

  return (
    <section
      id="map-panel"
      role="tabpanel"
      aria-label="Map panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-background"
      tabIndex={0}
    >
      <style>{`
        #map-panel {
          --map-top-anchor: var(
            --student-map-header-bottom,
            calc(2.75rem + 2px + env(safe-area-inset-top, 0px))
          );
        }
        [data-map-top-filters] {
          top: calc(var(--map-top-anchor) + 10px);
        }
        [data-map-status-hud] {
          top: calc(var(--map-top-anchor) + 2.75rem + 18px);
        }
        @media (min-width: 768px) {
          [data-map-top-filters] {
            top: calc(4.5rem + env(safe-area-inset-top, 0px));
          }
          [data-map-status-hud] {
            top: calc(5rem + env(safe-area-inset-top, 0px));
          }
        }
        @media (pointer: coarse), (any-pointer: coarse) {
          [data-map-control="submit-location"] {
            min-height: 44px;
            min-width: 44px;
          }
        }
      `}</style>
      <div className="relative flex-1 w-full overflow-hidden">
        <div
          data-map-popup-obstacle="top"
          data-map-top-filters=""
          className="absolute right-[calc(0.75rem+env(safe-area-inset-right,0px))] z-[1000] md:right-[calc(1rem+env(safe-area-inset-right,0px))]"
        >
          <div className="flex flex-col items-end gap-2">
            <MapSearchPanel
              items={searchableItems}
              onResultsChange={handleSearchResultsChange}
              showBoardingHouses={showBoardingHouses}
              onToggleBoardingHouses={(next) => setShowBoardingHouses(next)}
              boardingHousesLoading={isBoardingLoading}
            />
          </div>
        </div>

        {/* Floating Action Button (Submit) */}
        {/* Preserve the same gap above mobile tabs on home-indicator devices. */}
        {/* Desktop remains bottom-8 */}
        <div
          data-map-popup-obstacle="bottom"
          className={cn(
            "absolute right-[calc(0.75rem+env(safe-area-inset-right,0px))] bottom-[calc(var(--student-mobile-nav-height,4.5625rem)+23px+env(safe-area-inset-bottom,0px))] z-30 md:right-[calc(2rem+env(safe-area-inset-right,0px))] md:bottom-[calc(2rem+env(safe-area-inset-bottom,0px))]",
          )}
        >
          <Button
            type="button"
            size="default"
            className={cn(
              "h-11 min-w-11 lg:h-9 lg:min-w-0 gap-2 rounded-full font-semibold shadow-lg ring-1 ring-black/5",
              (selectedFacility || selectedBoardingHouse) && "hidden md:inline-flex",
            )}
            onClick={() => setSuggestOpen(true)}
            title="Submit a location"
            data-tour="map-submit"
            data-map-control="submit-location"
          >
            <Plus className="h-5 w-5" />
            <span className="hidden md:inline">Submit Location</span>
            <span className="md:hidden sr-only">Submit Location</span>
          </Button>
        </div>

        <MapView
          facilities={items}
          filtered={filtered}
          isLoading={isLoading}
          error={error}
          onRetry={handleRetryLoad}
          selectedId={selectedBoardingHouse?.id ?? selectedFacility?.id ?? null}
          selectedFacility={selectedFacility} // Pass selectedFacility
          selectedBoardingHouse={selectedBoardingHouse}
          onSelect={(id) => {
            const boardingHouse = boardingHouses.find((listing) => listing.id === id);
            if (boardingHouse) {
              selectFacility(null);
              setSelectedBoardingHouse(toBoardingHouseMapEntity(boardingHouse));
              return;
            }

            const facility = items.find((f) => f.id === id) || null;
            setSelectedBoardingHouse(null);
            selectFacility(facility);
          }}
          onClearSelection={() => {
            setSelectedBoardingHouse(null);
            selectFacility(null);
          }}
          graphData={graphData}
          navigationGraphError={navigationGraphError}
          facilityRefreshState={facilityRefreshState}
          navigationRefreshState={navigationRefreshState}
          pendingNavigationFacility={pendingNavigationFacility}
          onPendingNavigationConsumed={clearPendingNavigationFacility}
          suggestOpen={suggestOpen}
        />
      </div>

      {suggestOpen && (
        <SuggestAddModal
          open={suggestOpen}
          onOpenChange={setSuggestOpen}
          onSuccess={() => setSuggestOpen(false)}
        />
      )}
    </section>
  );
}

import { useNavigationPersistence } from "@/hooks/use-navigation-persistence";
import type { MapNode, MapEdge, PathResult } from "@/lib/types/graph";
import {
  createManualStartPoint,
  resolveNavigationStart,
  type NavigationPoint,
} from "@/lib/navigation/manual-start";
import { shouldConsumeFacilityNavigationRequest } from "@/lib/navigation/facility-navigation";
import {
  shouldRestoreCommittedRouteForSelectedItem,
} from "@/lib/navigation/selection-route-reset";
import { canReuseCommittedRoute } from "@/lib/navigation/route-reuse";

function MapView({
  facilities,
  filtered,
  isLoading,
  error,
  onRetry,
  selectedId,
  selectedFacility, // Receive selectedFacility prop
  selectedBoardingHouse,
  onSelect,
  onClearSelection,
  graphData,
  navigationGraphError,
  facilityRefreshState,
  navigationRefreshState,
  pendingNavigationFacility,
  onPendingNavigationConsumed,
  suggestOpen,
}: {
  facilities: readonly Facility[];
  filtered: readonly MapItem[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedId: string | null;
  selectedFacility: Facility | null; 
  selectedBoardingHouse: BoardingHouseMapItem | null;
  onSelect: (id: string) => void;
  onClearSelection: () => void;
  graphData: { nodes: MapNode[], edges: MapEdge[] };
  navigationGraphError: string | null;
  facilityRefreshState: RefreshState;
  navigationRefreshState: RefreshState;
  pendingNavigationFacility: Facility | null;
  onPendingNavigationConsumed: () => void;
  suggestOpen: boolean;
}) {
  const {
    selectedCategories,
    debouncedQuery,
    defaultTransportMode,
    facilitySheetOpen,
    setFacilitySheetOpen,
    locationPromptOpen,
  } = useApp();
  const hasResults = filtered.length > 0;
  const hasActiveFilters = selectedCategories.length > 0 || debouncedQuery.trim().length > 0;
  
  const geo = useGeolocation();
  const { position, error: locationError, startTracking } = geo;
  
  const runtime = useMemo(() => createMapRuntimeController(), []);
  const runtimeState = useSyncExternalStore(
    runtime.subscribe,
    runtime.getState,
    runtime.getState,
  );
  
  // Use persistent navigation state
  const {
    navStart,
    setNavStart,
    navEnd,
    setNavEnd,
    destinationId: persistedDestinationId,
    mode: persistedNavigationMode,
    origin: persistedNavigationOrigin,
    isHydrated: isNavigationPersistenceHydrated,
    setNavigationRoute,
    clearNavigation,
  } = useNavigationPersistence();
  
  const [navMode, setNavMode] = useState<TransportMode>('walking');
  const [routeReportOpen, setRouteReportOpen] = useState(false);
  const [manualLocationRequestPending, setManualLocationRequestPending] = useState(false);
  const [reuseCommittedRouteAfterRestore, setReuseCommittedRouteAfterRestore] = useState(false);
  const [routeInsights, setRouteInsights] = useState<NavigationRouteInsights>({
    alternateRoute: null,
    detourAroundClosure: false,
    closureReasons: [],
  });
  const [activeRouteOverride, setActiveRouteOverride] = useState<{
    baseRoute: PathResult;
    activeRoute: PathResult;
    alternateRoute: PathResult;
  } | null>(null);
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [hasHydrated, setHasHydrated] = useState(false);
  const hydratedNavigationRequestRef = useRef(false);
  const lastConsumedPendingNavigationId = useRef<string | null>(null);
  const navStartRef = useRef<LatLng | null>(navStart);
  const committedRouteRef = useRef<PathResult | null>(null);
  const routeAnnouncementTracker = useMemo(() => createRouteAnnouncementTracker(), []);
  const [navigationSessionId, setNavigationSessionId] = useState(0);
  const navigationSessionIdRef = useRef(0);
  const allocateNavigationSessionId = useCallback(() => {
    navigationSessionIdRef.current += 1;
    return navigationSessionIdRef.current;
  }, []);
  const publishNavigationSessionId = useCallback((sessionId: number) => {
    setNavigationSessionId((current) => Math.max(current, sessionId));
  }, []);
  const pendingNavigation = runtimeState.navigation.request;
  const committedNavigation = runtimeState.navigation.committed;
  const routeRequestDestinationId = pendingNavigation?.destinationId ?? committedNavigation?.destinationId ?? undefined;
  const routeDestinationId = committedNavigation?.destinationId ?? pendingNavigation?.destinationId ?? null;
  const routeSelectionDestinationId = runtimeState.navigation.selectionDestinationId;
  const routeFacingEnd = getRouteFacingEndpoint(runtimeState, navEnd ? { lat: navEnd.lat, lng: navEnd.lng } : null);
  const navigationOrigin = pendingNavigation?.origin ?? committedNavigation?.origin ?? runtimeState.navigation.origin;
  const isManualStartPending = runtimeState.navigation.phase === "acquiring";
  const navigationOwnsViewport = doesNavigationOwnViewport({
    hasDestination: Boolean(routeFacingEnd),
    manualStartPending: isManualStartPending,
    pendingNavigation: Boolean(pendingNavigationFacility),
  });
  const committedRoute = committedNavigation?.route;
  const displayedRoute =
    activeRouteOverride && activeRouteOverride.baseRoute === committedRoute
      ? activeRouteOverride.activeRoute
      : committedRoute ?? null;
  const displayedAlternateRoute =
    activeRouteOverride && activeRouteOverride.baseRoute === committedRoute
      ? activeRouteOverride.alternateRoute
      : routeInsights.alternateRoute;
  const hasCommittedOverlay = Boolean(committedRoute);

  useEffect(() => {
    navStartRef.current = navStart;
  }, [navStart]);

  useEffect(() => {
    committedRouteRef.current = displayedRoute;
  }, [displayedRoute]);

  useEffect(() => {
    setStepsExpanded(false);
  }, [displayedRoute]);
  const shouldReuseCommittedRoute =
    reuseCommittedRouteAfterRestore &&
    canReuseCommittedRoute({
      committed: committedNavigation,
      destinationId: routeRequestDestinationId,
      origin: navigationOrigin,
      mode: navMode,
      start: navStart ? { lat: navStart.lat, lng: navStart.lng } : null,
      end: navEnd ? { lat: navEnd.lat, lng: navEnd.lng } : null,
    });
  const navigationControls = {
    primaryActionLabel:
      runtimeState.presentation.controls.primaryAction === "clear" ? "Clear Route" : "Cancel Route",
    canReportRoute: runtimeState.presentation.controls.canReportRoute,
    statusText: runtimeState.presentation.controls.statusText,
  };
  const reportContext = useMemo(() => {
    const destinationId = committedNavigation?.destinationId;
    const destination = filtered.find((item) => item.id === destinationId) ??
      (selectedBoardingHouse?.id === destinationId ? selectedBoardingHouse : undefined);
    return {
      fromText:
        committedNavigation?.origin === "live"
          ? "My location"
          : committedNavigation?.origin === "manual" && committedNavigation.start
            ? "Custom start pin"
            : null,
      toText: destination?.name ?? committedNavigation?.destinationId ?? null,
      destinationId: committedNavigation?.destinationId ?? null,
      start: committedNavigation?.start ?? null,
      end: committedNavigation?.end ?? null,
      mode: committedNavigation?.mode ?? navMode,
      routeIndex: activeRouteOverride && activeRouteOverride.baseRoute === committedRoute ? 1 : 0,
      routeCount: displayedRoute ? (displayedAlternateRoute ? 2 : 1) : 0,
      totalDistanceMeters: displayedRoute?.totalDistance ?? null,
    };
  }, [activeRouteOverride, committedNavigation, committedRoute, displayedAlternateRoute, displayedRoute, filtered, navMode, selectedBoardingHouse]);

  const resolveManualStart = useCallback((point: NavigationPoint, origin: "manual" | "live") => {
    const current = runtime.getState();
    if (current.navigation.phase !== "acquiring") return false;
    const pendingRequestId = current.navigation.pendingRequestId;
    const request = current.navigation.request;
    if (pendingRequestId == null) return false;
    if (!request || !request.end) return false;
    const next = runtime.dispatch({
      type: "navigation/resolving",
      requestId: pendingRequestId,
      origin,
      start: { lat: point.lat, lng: point.lng },
    });
    const accepted =
      next !== current &&
      next.navigation.pendingRequestId === pendingRequestId &&
      next.navigation.request?.requestId === pendingRequestId &&
      (next.navigation.phase === "resolving" || next.navigation.phase === "refreshing") &&
      next.navigation.request.start?.lat === point.lat &&
      next.navigation.request.start?.lng === point.lng;
    if (!accepted) return false;

    setNavStart({ lat: point.lat, lng: point.lng } as LatLng);
    setNavigationRoute({
      navStart: { lat: point.lat, lng: point.lng } as LatLng,
      navEnd: { lat: request.end.lat, lng: request.end.lng } as LatLng,
      destinationId: request.destinationId,
      mode: request.mode,
      origin,
    });
    return accepted;
  }, [runtime, setNavStart, setNavigationRoute]);

  useEffect(() => {
    if (selectedId && selectedId !== runtimeState.selectedItemId) {
      runtime.dispatch({ type: "selection/set", itemId: selectedId });
    } else if (!selectedId && runtimeState.selectedItemId) {
      runtime.dispatch({ type: "selection/cleared" });
    }
  }, [runtime, runtimeState.selectedItemId, selectedId]);

  useEffect(() => {
    setHasHydrated(true);
  }, []);

  useEffect(() => {
    if (!hasHydrated || !isNavigationPersistenceHydrated || hydratedNavigationRequestRef.current) return;
    hydratedNavigationRequestRef.current = true;

    if (
      !navStart ||
      !navEnd ||
      !persistedDestinationId ||
      !persistedNavigationMode ||
      !persistedNavigationOrigin
    ) {
      return;
    }

    const current = runtime.getState();
    if (current.navigation.phase !== "idle" && current.navigation.phase !== "cleared") return;

    const requestId = allocateNavigationSessionId();
    const next = runtime.dispatch({
      type: "navigation/requested",
      requestId,
      destinationId: persistedDestinationId,
      origin: persistedNavigationOrigin,
      mode: persistedNavigationMode,
      start: { lat: navStart.lat, lng: navStart.lng },
      end: { lat: navEnd.lat, lng: navEnd.lng },
    });
    if (
      next.navigation.pendingRequestId !== requestId ||
      next.navigation.request?.destinationId !== persistedDestinationId
    ) {
      return;
    }
    publishNavigationSessionId(requestId);
    setNavMode(persistedNavigationMode);
    setReuseCommittedRouteAfterRestore(false);
  }, [
    hasHydrated,
    isNavigationPersistenceHydrated,
    navEnd,
    navStart,
    allocateNavigationSessionId,
    publishNavigationSessionId,
    persistedDestinationId,
    persistedNavigationMode,
    persistedNavigationOrigin,
    runtime,
  ]);

  const dismissRouteFoundAnnouncement = useCallback((retiredSessionId?: number) => {
    const toastId = routeAnnouncementTracker.reset(retiredSessionId);
    if (toastId) toast.dismiss(toastId);
  }, [routeAnnouncementTracker]);

  const releaseRouteFoundAnnouncement = useCallback(() => {
    const toastId = routeAnnouncementTracker.releaseToast();
    if (toastId) toast.dismiss(toastId);
  }, [routeAnnouncementTracker]);

  useEffect(() => {
    return () => dismissRouteFoundAnnouncement();
  }, [dismissRouteFoundAnnouncement]);

  const clearRouteState = useCallback(() => {
    dismissRouteFoundAnnouncement(navigationSessionId);
    clearNavigation();
    setReuseCommittedRouteAfterRestore(false);
    setManualLocationRequestPending(false);
    setRouteInsights({ alternateRoute: null, detourAroundClosure: false, closureReasons: [] });
    setActiveRouteOverride(null);
    setStepsExpanded(false);
    runtime.dispatch({ type: "navigation/cleared" });
    setRouteReportOpen(false);
  }, [clearNavigation, dismissRouteFoundAnnouncement, navigationSessionId, runtime]);

  const restoreCommittedRoute = useCallback((expectedDestinationId?: string) => {
    const current = runtime.getState();
    const pendingRequestId = current.navigation.pendingRequestId;
    const committed = current.navigation.committed;
    if (
      pendingRequestId === null ||
      committed === null ||
      (expectedDestinationId !== undefined && committed.destinationId !== expectedDestinationId)
    ) {
      return false;
    }

    const restored = runtime.dispatch({
      type: "navigation/restored",
      requestId: pendingRequestId,
      destinationId: committed.destinationId,
    });
    if (restored === current) return false;

    dismissRouteFoundAnnouncement(navigationSessionId);
    if (committed.start && committed.end) {
      setNavigationRoute({
        navStart: { lat: committed.start.lat, lng: committed.start.lng } as LatLng,
        navEnd: { lat: committed.end.lat, lng: committed.end.lng } as LatLng,
        destinationId: committed.destinationId,
        mode: committed.mode,
        origin: committed.origin,
      });
    } else {
      setNavStart(
        committed.start
          ? ({ lat: committed.start.lat, lng: committed.start.lng } as LatLng)
          : null,
      );
      setNavEnd(
        committed.end
          ? ({ lat: committed.end.lat, lng: committed.end.lng } as LatLng)
          : null,
      );
    }
    setNavMode(committed.mode);
    setReuseCommittedRouteAfterRestore(true);
    setManualLocationRequestPending(false);
    const nextSessionId = allocateNavigationSessionId();
    publishNavigationSessionId(nextSessionId);
    return true;
  }, [
    allocateNavigationSessionId,
    dismissRouteFoundAnnouncement,
    navigationSessionId,
    publishNavigationSessionId,
    runtime,
    setNavEnd,
    setNavStart,
    setNavigationRoute,
  ]);

  useEffect(() => {
    const phase = runtime.getState().navigation.phase;
    if (phase !== "idle" && phase !== "cleared") return;
    setNavMode(defaultTransportMode);
  }, [defaultTransportMode, runtime]);

  useEffect(() => {
    if (navigationOrigin === "live" && position && navEnd) {
      const liveStart = { lat: position.coords.latitude, lng: position.coords.longitude };
      const routeStart = clampPointToVsuCampus(liveStart);

      if (
        shouldTriggerLiveReroute({
          previousStart: navStartRef.current
            ? { lat: navStartRef.current.lat, lng: navStartRef.current.lng }
            : null,
          nextStart: routeStart,
          committedPath: committedRouteRef.current?.path ?? null,
        })
      ) {
        setNavStart({ lat: routeStart.lat, lng: routeStart.lng } as LatLng);
      }
    }
  }, [position, navigationOrigin, navEnd, setNavStart]);

  useEffect(() => {
    if (!manualLocationRequestPending || !isManualStartPending || !position || !navEnd) return;

    const liveStart = { lat: position.coords.latitude, lng: position.coords.longitude };
    const routeStart = clampPointToVsuCampus(liveStart);

    if (resolveManualStart(routeStart, "live")) setManualLocationRequestPending(false);
  }, [isManualStartPending, manualLocationRequestPending, navEnd, position, resolveManualStart]);

  useEffect(() => {
    if (!manualLocationRequestPending || !locationError) return;

    toast.error("Unable to use your location for the route start. You can still tap the map or start from the main gate.");
    setManualLocationRequestPending(false);
  }, [locationError, manualLocationRequestPending]);

  useEffect(() => {
    if (
      shouldRestoreCommittedRouteForSelectedItem({
        selectedItemId: runtimeState.selectedItemId,
        routeDestinationId: routeSelectionDestinationId,
        committedRouteDestinationId: committedNavigation?.destinationId ?? null,
        pendingRequestId: runtimeState.navigation.pendingRequestId,
      })
    ) {
      restoreCommittedRoute();
    }
  }, [
    restoreCommittedRoute,
    runtimeState.selectedItemId,
    runtimeState.navigation.pendingRequestId,
    routeSelectionDestinationId,
    committedNavigation?.destinationId,
  ]);

  const handleRouteCommitted = useCallback((route: PathResult, requestId: number, metadata: NavigationRequestMetadata) => {
    const before = runtime.getState();
    if (before.navigation.pendingRequestId !== requestId || !metadata.destinationId) return;
    setActiveRouteOverride(null);
    runtime.dispatch({
      type: "navigation/committed",
      requestId,
      route,
      snapshot: {
        destinationId: metadata.destinationId,
        origin: metadata.origin,
        mode: metadata.mode,
        start: metadata.start,
        end: metadata.end,
      },
    });
  }, [runtime]);

  const handleSelectAlternateRoute = useCallback(() => {
    if (!committedRoute) return;
    setActiveRouteOverride((current) => {
      if (current && current.baseRoute === committedRoute) {
        return {
          baseRoute: committedRoute,
          activeRoute: current.alternateRoute,
          alternateRoute: current.activeRoute,
        };
      }
      if (!routeInsights.alternateRoute) return current;
      return {
        baseRoute: committedRoute,
        activeRoute: routeInsights.alternateRoute,
        alternateRoute: committedRoute,
      };
    });
  }, [committedRoute, routeInsights.alternateRoute]);

  const handleSwitchTransportMode = useCallback((nextMode: TransportMode) => {
    if (nextMode === navMode) return;
    setNavMode(nextMode);
    setReuseCommittedRouteAfterRestore(false);
    setActiveRouteOverride(null);
    setRouteInsights({ alternateRoute: null, detourAroundClosure: false, closureReasons: [] });

    const targetDestinationId = routeRequestDestinationId;
    const targetOrigin = navigationOrigin;
    if (navStart && navEnd && targetDestinationId && targetOrigin) {
      const previousSessionId = navigationSessionIdRef.current;
      const requestId = allocateNavigationSessionId();
      runtime.dispatch({
        type: "navigation/requested",
        requestId,
        destinationId: targetDestinationId,
        origin: targetOrigin,
        mode: nextMode,
        start: { lat: navStart.lat, lng: navStart.lng },
        end: { lat: navEnd.lat, lng: navEnd.lng },
      });
      publishNavigationSessionId(requestId);
      dismissRouteFoundAnnouncement(previousSessionId);
      setNavigationRoute({
        navStart,
        navEnd,
        destinationId: targetDestinationId,
        mode: nextMode,
        origin: targetOrigin,
      });
    }
  }, [
    allocateNavigationSessionId,
    dismissRouteFoundAnnouncement,
    navEnd,
    navMode,
    navStart,
    navigationOrigin,
    publishNavigationSessionId,
    routeRequestDestinationId,
    runtime,
    setNavigationRoute,
  ]);

  const turnSteps = useMemo(
    () => (displayedRoute ? deriveTurnByTurnSteps(displayedRoute.path) : []),
    [displayedRoute],
  );

  const liveRouteProjection = useMemo(() => {
    if (!displayedRoute || navigationOrigin !== "live" || !position) return null;
    return projectPointOntoRoute(
      { lat: position.coords.latitude, lng: position.coords.longitude },
      displayedRoute.path,
    );
  }, [displayedRoute, navigationOrigin, position]);

  const activeTurnStepIndex = useMemo(() => {
    if (turnSteps.length === 0) return -1;
    if (!liveRouteProjection) return 0;
    return getActiveStepIndex(
      turnSteps,
      liveRouteProjection.closestSegmentIndex,
      liveRouteProjection.hasArrived,
    );
  }, [liveRouteProjection, turnSteps]);

  const remainingDistanceMeters = liveRouteProjection
    ? liveRouteProjection.remainingDistanceMeters
    : (displayedRoute?.totalDistance ?? 0);
  const remainingEtaMinutes = displayedRoute
    ? (liveRouteProjection ? calculateTime(remainingDistanceMeters, navMode) : (displayedRoute.estimatedTime ?? calculateTime(remainingDistanceMeters, navMode)))
    : 0;
  const hasArrivedAtDestination = Boolean(liveRouteProjection?.hasArrived);

  const handleRouteFailed = useCallback((message: string, requestId: number) => {
    const before = runtime.getState();
    if (before.navigation.pendingRequestId !== requestId) return;
    const next = runtime.dispatch({ type: "navigation/failed", requestId, message });
    if (next.navigation.pendingRequestId === null && next.navigation.phase === "failed") {
      const committed = next.navigation.committed;
      if (committed?.start && committed.end) {
        setNavigationRoute({
          navStart: { lat: committed.start.lat, lng: committed.start.lng } as LatLng,
          navEnd: { lat: committed.end.lat, lng: committed.end.lng } as LatLng,
          destinationId: committed.destinationId,
          mode: committed.mode,
          origin: committed.origin,
        });
        setNavMode(committed.mode);
      } else {
        clearNavigation();
      }
      setReuseCommittedRouteAfterRestore(false);
      setManualLocationRequestPending(false);
    }
  }, [clearNavigation, runtime, setNavigationRoute]);

  useEffect(() => {
    if (!navigationGraphError) return;
    const requestId = runtime.getState().navigation.pendingRequestId;
    if (requestId == null) return;
    handleRouteFailed(navigationGraphError, requestId);
  }, [handleRouteFailed, navigationGraphError, runtime, runtimeState.navigation.pendingRequestId]);

  const handleRouteRequestStarted = useCallback((requestId: number, metadata: NavigationRequestMetadata) => {
    const current = runtime.getState();
    if (current.navigation.phase === "acquiring" && current.navigation.pendingRequestId === requestId) return;

    if (current.navigation.pendingRequestId !== requestId) {
      const destinationId = metadata.destinationId ?? current.navigation.request?.destinationId ?? current.navigation.destinationId;
      if (!destinationId) return;
      runtime.dispatch({
        type: "navigation/requested",
        requestId,
        destinationId,
        origin: metadata.origin,
        mode: metadata.mode,
        start: metadata.start,
        end: metadata.end,
      });
    }

    runtime.dispatch({
      type: "navigation/resolving",
      requestId,
      origin: metadata.origin,
      start: metadata.start,
      end: metadata.end,
    });
  }, [runtime]);

  const claimRouteFoundAnnouncement = useCallback((sessionId: number) => {
    return routeAnnouncementTracker.claim(sessionId);
  }, [routeAnnouncementTracker]);

  const hasRouteFoundAnnouncement = useCallback((sessionId: number) => {
    return routeAnnouncementTracker.has(sessionId);
  }, [routeAnnouncementTracker]);

  const registerRouteFoundAnnouncement = useCallback((sessionId: number, toastId: string) => {
    routeAnnouncementTracker.register(sessionId, toastId);
  }, [routeAnnouncementTracker]);

  const beginNavigationToItem = useCallback((item: MapItem): number | null => {
    const decision = resolveNavigationStart(position);

    const previousSessionId = navigationSessionIdRef.current;
    const requestId = allocateNavigationSessionId();
    const end = { lat: item.coordinates.lat, lng: item.coordinates.lng };
    const next = runtime.dispatch({
      type: "navigation/requested",
      requestId,
      destinationId: item.id,
      origin: decision.mode,
      mode: navMode,
      awaitingStart: decision.mode === "manual",
      start: decision.mode === "live" ? { lat: decision.start.lat, lng: decision.start.lng } : null,
      end,
    });
    if (
      next.navigation.pendingRequestId !== requestId ||
      next.navigation.request?.destinationId !== item.id
    ) {
      return null;
    }

    publishNavigationSessionId(requestId);
    dismissRouteFoundAnnouncement(previousSessionId);
    setReuseCommittedRouteAfterRestore(false);
    setActiveRouteOverride(null);
    setRouteInsights({ alternateRoute: null, detourAroundClosure: false, closureReasons: [] });
    if (decision.mode === "live") {
      setNavigationRoute({
        navStart: { lat: decision.start.lat, lng: decision.start.lng } as LatLng,
        navEnd: end as LatLng,
        destinationId: item.id,
        mode: navMode,
        origin: "live",
      });
      return requestId;
    }

    setNavEnd(end as LatLng);
    setNavStart(null);
    return requestId;
  }, [
    dismissRouteFoundAnnouncement,
    allocateNavigationSessionId,
    publishNavigationSessionId,
    navMode,
    position,
    runtime,
    setNavEnd,
    setNavStart,
    setNavigationRoute,
  ]);

  useEffect(() => {
    if (!pendingNavigationFacility) {
      lastConsumedPendingNavigationId.current = null;
      return;
    }

    if (
      !shouldConsumeFacilityNavigationRequest(
        pendingNavigationFacility.id,
        lastConsumedPendingNavigationId.current
      )
    ) {
      return;
    }

    const acceptedSessionId = beginNavigationToItem(pendingNavigationFacility);
    if (acceptedSessionId !== null) {
      lastConsumedPendingNavigationId.current = pendingNavigationFacility.id;
      onPendingNavigationConsumed();
    }
  }, [beginNavigationToItem, onPendingNavigationConsumed, pendingNavigationFacility]);

  const handleManualStartPlacement = useCallback((point: NavigationPoint) => {
    const start = createManualStartPoint(point);
    resolveManualStart(start, "manual");
  }, [resolveManualStart]);

  const handleManualStartMarkerTap = useCallback((item: MapItem) => {
    handleManualStartPlacement(item.coordinates);
  }, [handleManualStartPlacement]);

  const handleUseMyLocationStart = useCallback(() => {
    if (!isManualStartPending) return;

    if (position) {
      const liveStart = { lat: position.coords.latitude, lng: position.coords.longitude };
      const routeStart = clampPointToVsuCampus(liveStart);

      if (resolveManualStart(routeStart, "live")) setManualLocationRequestPending(false);
      return;
    }

    setManualLocationRequestPending(true);
    startTracking();
  }, [isManualStartPending, position, resolveManualStart, startTracking]);

  const handleUseMainGateStart = useCallback(() => {
    if (!isManualStartPending) return;

    if (resolveManualStart(VSU_MAIN_GATE, "manual")) setManualLocationRequestPending(false);
  }, [isManualStartPending, resolveManualStart]);

  return (
    <div className="relative h-full w-full">
      {(facilityRefreshState === "stale" || navigationRefreshState === "stale") && (
        <div
          className="pointer-events-none absolute left-[calc(0.75rem+env(safe-area-inset-left,0px))] top-[calc(var(--map-top-anchor)+3.5rem)] z-[1000] max-w-[min(21rem,calc(100vw-1.5rem))] rounded-lg border border-amber-500/30 bg-background/95 px-3 py-2 text-xs text-foreground shadow-lg backdrop-blur md:left-4 md:top-20"
          role="status"
          aria-live="polite"
          data-map-refresh-status
        >
          {facilityRefreshState === "stale" && navigationRefreshState === "stale"
            ? "Saved facilities and directions may be out of date. You can keep using saved map data."
            : facilityRefreshState === "stale"
              ? "Saved facilities may be out of date. You can keep using the saved map."
              : "Saved routes may be out of date. Existing saved routes remain available."}
        </div>
      )}
      {(facilityRefreshState === "loading" || navigationRefreshState === "loading") && (
        <p className="sr-only" role="status" aria-live="polite">
          Refreshing saved map data…
        </p>
      )}
      {(facilityRefreshState === "fresh" || navigationRefreshState === "fresh") && (
        <p className="sr-only" role="status" aria-live="polite">
          {facilityRefreshState === "fresh" && navigationRefreshState === "fresh"
            ? "Facilities and directions refreshed successfully."
            : facilityRefreshState === "fresh"
              ? "Facilities refreshed successfully."
              : "Directions refreshed successfully."}
        </p>
      )}
      <div className="relative h-full w-full overflow-hidden" data-campus-viewport>
        <MapContainerClient className="h-full w-full">
          <MapSelectionLayer
            items={filtered}
            selectedId={runtimeState.selectedItemId}
            navigationOwnsViewport={navigationOwnsViewport}
            routeDestinationId={runtimeState.presentation.markerMode === "destination-focused" ? routeDestinationId : null}
            minimizeNonDestinationMarkers={hasCommittedOverlay || runtimeState.presentation.markerMode === "destination-focused"}
            onSelect={(item) => {
              const current = runtime.getState();
              if (
                shouldRestoreCommittedRouteForSelectedItem({
                  selectedItemId: item.id,
                  routeDestinationId: current.navigation.selectionDestinationId,
                  committedRouteDestinationId: current.navigation.committed?.destinationId ?? null,
                  pendingRequestId: current.navigation.pendingRequestId,
                })
              ) {
                restoreCommittedRoute(item.id);
              }
              runtime.dispatch({ type: "selection/set", itemId: item.id });
              onSelect(item.id);
            }}
            onMarkerTapOverride={isManualStartPending ? handleManualStartMarkerTap : undefined}
            onDirections={(item) => beginNavigationToItem(item)}
            onMapClick={isManualStartPending ? handleManualStartPlacement : undefined}
            onClearSelection={() => {
              runtime.dispatch({ type: "selection/cleared" });
              onClearSelection();
            }}
          />
          {hasHydrated && navigationOrigin === "manual" && navStart && (
            <ManualStartPin
              point={{ lat: navStart.lat, lng: navStart.lng }}
              onChange={(point) => setNavStart({ lat: point.lat, lng: point.lng } as LatLng)}
            />
          )}
          <UserLocationControl 
              destination={routeFacingEnd}
              selectedFacility={
                selectedFacility?.id === selectedId 
                  ? (selectedFacility && 'coordinates' in selectedFacility ? selectedFacility.coordinates : null) 
                  : null
              }
              geo={geo}
          />
          <div
            data-map-popup-obstacle="bottom"
            data-map-location-obstacle="true"
            className="pointer-events-none absolute left-[var(--campus-stack-left,calc(12px+env(safe-area-inset-left,0px)))] bottom-[var(--campus-stack-bottom)] h-48 w-11"
          />
          <Campus3dControl
            facilities={filtered}
            selectedFacility={selectedBoardingHouse ?? selectedFacility}
            onSelectFacility={(facilityId) => {
              runtime.dispatch({ type: "selection/set", itemId: facilityId });
              onSelect(facilityId);
              if (filtered.find(item => item.id === facilityId)?.kind !== "boarding_house") {
                setFacilitySheetOpen(true);
              }
            }}
            geo={geo}
            disabled={navigationOwnsViewport || isLoading || Boolean(error)}
            hasOpenAppModal={facilitySheetOpen || locationPromptOpen || routeReportOpen || suggestOpen}
          />

          {hasHydrated && graphData.nodes.length > 0 && graphData.edges.length > 0 && (
          <NavigationLayer
              startPoint={navStart} 
              endPoint={navEnd} 
              destinationId={routeRequestDestinationId}
              mode={navMode} 
              nodes={graphData.nodes}
              edges={graphData.edges}
              waitingForUserLocation={navigationOrigin === "live" && !navStart}
              acquiringStart={isManualStartPending}
              enabled={Boolean(routeRequestDestinationId) && runtimeState.navigation.phase !== "cleared" && runtimeState.navigation.phase !== "idle" && runtimeState.navigation.phase !== "failed"}
              navigationSessionId={navigationSessionId}
              hasRouteFoundAnnouncement={hasRouteFoundAnnouncement}
              claimRouteFoundAnnouncement={claimRouteFoundAnnouncement}
              registerRouteFoundAnnouncement={registerRouteFoundAnnouncement}
              releaseRouteFoundAnnouncement={releaseRouteFoundAnnouncement}
              onRouteCommitted={handleRouteCommitted}
              onRouteFailed={handleRouteFailed}
              onRouteRequestStarted={handleRouteRequestStarted}
              onRouteInsightsChange={setRouteInsights}
              committedRoute={displayedRoute}
              alternateRoute={displayedAlternateRoute}
              onSelectAlternateRoute={handleSelectAlternateRoute}
              navigationOrigin={navigationOrigin}
              reuseCommittedRoute={shouldReuseCommittedRoute}
            />
          )}
        </MapContainerClient>

        {selectedBoardingHouse && filtered.some(item => item.id === selectedBoardingHouse.id) && (
          <div data-campus-boarding className="absolute bottom-[calc(var(--student-mobile-nav-height,4.5625rem)+5rem+env(safe-area-inset-bottom))] left-1/2 z-[1000] -translate-x-1/2 rounded-2xl border bg-background shadow-xl md:bottom-24">
            <MapMarkerPopupShell
              label={selectedBoardingHouse.name}
              onClose={() => {
                runtime.dispatch({ type: "selection/cleared" });
                onClearSelection();
              }}
            >
              <BoardingHouseMapPopupCard
                listing={selectedBoardingHouse.summary}
                onDirections={() => beginNavigationToItem(selectedBoardingHouse)}
              />
            </MapMarkerPopupShell>
          </div>
        )}

        {hasHydrated && routeFacingEnd && (
          <div
            data-map-status-hud
            data-map-popup-obstacle="top"
            className="pointer-events-none absolute left-1/2 z-[1000] flex -translate-x-1/2 flex-col items-center gap-2"
          >
            {navigationControls.statusText && (
              <div
                className="rounded-full border bg-background/95 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur"
                role="status"
              >
                {navigationControls.statusText}
              </div>
            )}

            {runtimeState.navigation.phase === "failed" && runtimeState.navigation.error && (
              <div
                className="pointer-events-auto max-w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-destructive/30 bg-background/95 px-4 py-2 text-center text-xs font-medium text-destructive shadow-lg ring-1 ring-black/5 backdrop-blur"
                role="alert"
              >
                {runtimeState.navigation.error}
              </div>
            )}

            {isManualStartPending && (
              <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11 min-w-11 rounded-full bg-background/95 px-4 text-xs font-semibold text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur hover:bg-background hover:text-foreground"
                  onClick={handleUseMyLocationStart}
                  aria-label="Use my location as route start"
                >
                  Use my location
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11 min-w-11 rounded-full bg-background/95 px-4 text-xs font-semibold text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur hover:bg-background hover:text-foreground"
                  onClick={handleUseMainGateStart}
                  aria-label="Start route from main gate"
                >
                  Start from main gate
                </Button>
              </div>
            )}

            {!isManualStartPending && displayedRoute && (
              <div className="pointer-events-auto flex max-w-[min(22rem,calc(100vw-2rem))] flex-col items-center gap-1.5 animate-in fade-in slide-in-from-top-1">
                <div className="flex flex-wrap items-center justify-center gap-2 rounded-full border bg-background/95 px-3 py-1 text-[11px] font-semibold text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur">
                  <span className="flex items-center gap-1 uppercase tracking-wider text-muted-foreground">
                    <Route className="h-3 w-3" aria-hidden />
                    {formatMeters(remainingDistanceMeters)}
                  </span>
                  <span className="flex items-center gap-1 uppercase tracking-wider text-muted-foreground">
                    <Clock className="h-3 w-3" aria-hidden />
                    {remainingEtaMinutes} min
                  </span>
                  <span className="h-3.5 w-px bg-border" aria-hidden />
                  <div className="inline-flex items-center rounded-full bg-muted p-0.5" role="group" aria-label="Travel mode">
                    <button
                      type="button"
                      onClick={() => handleSwitchTransportMode("walking")}
                      aria-label="Walking mode"
                      aria-pressed={navMode === "walking"}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors",
                        navMode === "walking"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Footprints className="h-3 w-3" aria-hidden />
                      Walk
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchTransportMode("driving")}
                      aria-label="Driving mode"
                      aria-pressed={navMode === "driving"}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors",
                        navMode === "driving"
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Car className="h-3 w-3" aria-hidden />
                      Drive
                    </button>
                  </div>
                </div>

                {(routeInsights.detourAroundClosure || displayedAlternateRoute) && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {routeInsights.detourAroundClosure && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 shadow-xs backdrop-blur dark:text-amber-300"
                        title={routeInsights.closureReasons.join(", ") || "Active path closure on campus"}
                        role="status"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
                        Detour around closed path
                      </span>
                    )}
                    {displayedAlternateRoute && (
                      <button
                        type="button"
                        onClick={handleSelectAlternateRoute}
                        className="inline-flex items-center gap-1 rounded-full border bg-background/95 px-2.5 py-0.5 text-[10px] font-semibold text-foreground shadow-xs backdrop-blur transition-colors hover:bg-accent"
                        aria-label="Switch to alternate campus route"
                      >
                        <GitFork className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                        Alt: {formatMeters(displayedAlternateRoute.totalDistance)} · {displayedAlternateRoute.estimatedTime ?? calculateTime(displayedAlternateRoute.totalDistance, navMode)} min
                      </button>
                    )}
                  </div>
                )}

                {hasArrivedAtDestination ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-lg backdrop-blur dark:text-emerald-300"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                    <span>You have arrived at your destination!</span>
                  </div>
                ) : turnSteps.length > 0 ? (
                  <div className="w-full rounded-xl border bg-background/95 text-xs text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur">
                    <button
                      type="button"
                      onClick={() => setStepsExpanded((prev) => !prev)}
                      aria-expanded={stepsExpanded}
                      aria-label={stepsExpanded ? "Hide turn-by-turn steps" : "Show turn-by-turn steps"}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-medium hover:bg-muted/50 rounded-xl"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <TurnManeuverIcon maneuver={turnSteps[Math.max(0, activeTurnStepIndex)].maneuver} />
                        <span className="truncate">
                          {turnSteps[Math.max(0, activeTurnStepIndex)].instruction}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
                        {turnSteps.length} steps
                        {stepsExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                        )}
                      </span>
                    </button>
                    {stepsExpanded && (
                      <ol className="max-h-36 space-y-1 overflow-y-auto border-t px-3 py-2 text-[11px]">
                        {turnSteps.map((step, index) => (
                          <li
                            key={`${step.startIndex}-${step.maneuver}-${index}`}
                            className={cn(
                              "flex items-center gap-2 rounded px-1.5 py-1",
                              index === activeTurnStepIndex
                                ? "bg-primary/10 font-semibold text-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            <TurnManeuverIcon maneuver={step.maneuver} />
                            <span className="min-w-0 flex-1 truncate">{step.instruction}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}

        {hasHydrated && routeFacingEnd && (
          <div
            data-map-action-dock
            data-map-popup-obstacle="bottom"
            className="pointer-events-none fixed inset-x-0 bottom-[calc(120px+env(safe-area-inset-bottom,0px))] z-[1000] flex flex-wrap justify-center gap-2 px-3 md:absolute md:bottom-8"
          >
            {runtimeState.presentation.controls.primaryAction !== "none" && (
              <Button
                variant={hasCommittedOverlay ? "destructive" : "outline"}
                size="sm"
                className={cn(
                  "pointer-events-auto h-11 min-w-11 rounded-full px-4 text-xs font-semibold uppercase tracking-wider shadow-lg ring-1 ring-black/5 backdrop-blur",
                  hasCommittedOverlay
                    ? "bg-destructive/95 text-destructive-foreground hover:bg-destructive hover:text-destructive-foreground"
                    : "bg-background/95 text-foreground hover:bg-background hover:text-foreground",
                )}
                onClick={clearRouteState}
                aria-label={`${navigationControls.primaryActionLabel} navigation`}
              >
                {navigationControls.primaryActionLabel}
              </Button>
            )}
            {navigationControls.canReportRoute && (
              <Button
                variant="outline"
                size="sm"
                className="pointer-events-auto h-11 min-w-11 rounded-full bg-background/95 px-4 text-xs font-semibold uppercase tracking-wider text-foreground shadow-lg ring-1 ring-black/5 backdrop-blur hover:bg-background hover:text-foreground"
                onClick={() => setRouteReportOpen(true)}
                aria-label="Report route"
              >
                Report Route
              </Button>
            )}
          </div>
        )}

        {routeReportOpen && (
          <ReportRouteDialog
            open={routeReportOpen}
            onOpenChange={setRouteReportOpen}
            context={reportContext}
          />
        )}

        {!hasResults && !error && !isLoading && hasActiveFilters && (
          <div
            data-campus-no-results
            data-map-popup-obstacle="bottom"
            className="pointer-events-none absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-1/2 z-10 -translate-x-1/2 rounded-full bg-background/90 px-4 py-2 shadow-lg ring-1 ring-black/5 backdrop-blur md:bottom-12"
          >
            <p className="text-sm font-medium text-foreground">No locations found.</p>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-sm" role="status" aria-busy="true" aria-label="Loading map">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
          <p className="text-sm text-muted-foreground">Loading map and locations...</p>
        </div>
      )}

      {error && (
        <div className={cn(
          "absolute z-40 flex items-center justify-center gap-3 px-4",
          navigationRefreshState === "stale"
            ? "inset-x-0 bottom-24 mx-auto w-fit rounded-md bg-background py-2"
            : "inset-0 flex-col bg-background/60 backdrop-blur-sm",
        )}>
          <p className="max-w-sm rounded-md bg-destructive/10 px-4 py-2 text-center text-sm font-medium text-destructive" role="alert">
            {error}
          </p>
          <Button type="button" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}

function TurnManeuverIcon({ maneuver }: { maneuver: TurnManeuver }) {
  switch (maneuver) {
    case "left":
    case "slight-left":
    case "sharp-left":
      return <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />;
    case "right":
    case "slight-right":
    case "sharp-right":
      return <CornerUpRight className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />;
    case "arrive":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />;
    case "depart":
      return <Navigation2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />;
    default:
      return <ArrowUp className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />;
  }
}
