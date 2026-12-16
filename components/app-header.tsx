"use client";

import Link from "next/link";
import Image from "next/image";
import { SettingsDropdown } from "@/components/layout/settings-dropdown";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApp } from "@/lib/context/app-context";
import { cn } from "@/lib/utils";
import { PlayButton } from "@/components/map/play-button";
import { Search, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FacilitySearchCombobox } from "@/components/facility/facility-search-combobox";
import { useFacilitySearchData } from "@/components/facility/use-facility-search-data";
import { buildFacilitySearchOptions } from "@/lib/map/facility-search-model";
import {
  getTbaSearchDialogDelay,
  isTbaSearchQuery,
} from "@/lib/map/tba-search";
import {
  clearRecentSearches,
  pushRecentSearch as pushStoredRecentSearch,
  readRecentSearches,
  type RecentSearch,
} from "@/lib/map/recent-searches";
import type { Facility } from "@/lib/types/facility";

const MAP_HEADER_BOTTOM_CSS_VAR = "--student-map-header-bottom";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

type AppHeaderProps = {
  tabsSlot?: ReactNode;
};

export function AppHeader({ tabsSlot }: AppHeaderProps) {
  const {
    searchQuery,
    debouncedQuery,
    selectedFacility,
    pendingFacilityId,
    selectedCategories,
    selectFacility,
    setCategories,
    setSearchQuery,
  } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isEventsPage = pathname === "/events";
  const isMapPage = pathname === "/";
  const isDirectoryPage = pathname === "/directory";
  const isFacilitySearchPage = isMapPage || isDirectoryPage;
  const hideSearch =
    pathname === "/info" ||
    pathname === "/chat" ||
    pathname === "/boarding-houses" ||
    (!isFacilitySearchPage && !isEventsPage);
  const hidePrimaryNavigation = pathname === "/info";
  const mapFloatingSurface =
    "border border-border/70 bg-background/95 shadow-lg backdrop-blur-md";
  const mapMenuSurface =
    "border border-border/70 bg-background/95 shadow-lg backdrop-blur-md";

  const eventsQueryParam = searchParams.get("q") ?? "";
  const [eventsQuery, setEventsQuery] = useState(eventsQueryParam);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const [tbaDialogOpen, setTbaDialogOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useIsomorphicLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const rootStyle = document.documentElement.style;
    if (!isMapPage) {
      rootStyle.removeProperty(MAP_HEADER_BOTTOM_CSS_VAR);
      return;
    }

    const header = headerRef.current;
    if (!header) return;

    const syncHeaderBottom = () => {
      const height = Math.ceil(header.getBoundingClientRect().height);
      if (height > 0) {
        rootStyle.setProperty(MAP_HEADER_BOTTOM_CSS_VAR, `${height}px`);
      } else {
        rootStyle.removeProperty(MAP_HEADER_BOTTOM_CSS_VAR);
      }
    };

    syncHeaderBottom();
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(syncHeaderBottom);
    // A changing system inset adds padding without resizing the search row.
    resizeObserver?.observe(header, { box: "border-box" });
    window.addEventListener("resize", syncHeaderBottom);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", syncHeaderBottom);
      rootStyle.removeProperty(MAP_HEADER_BOTTOM_CSS_VAR);
    };
  }, [isMapPage]);

  const trimmedSuggestionQuery = debouncedQuery.trim();
  const {
    facilities: facilityOptions,
    rooms: roomOptions,
    loading: facilitySearchLoading,
    error: facilitySearchError,
    ensureFacilitiesLoaded,
  } = useFacilitySearchData({
    enabled:
      isFacilitySearchPage &&
      (searchFocused || trimmedSuggestionQuery.length > 0),
    query: trimmedSuggestionQuery,
  });
  const isTbaQuery = isTbaSearchQuery(searchQuery);
  const facilitySearchOptions = useMemo(
    () =>
      buildFacilitySearchOptions({
        facilities: facilityOptions,
        query: trimmedSuggestionQuery,
        rooms: roomOptions,
      }),
    [facilityOptions, roomOptions, trimmedSuggestionQuery],
  );

  useEffect(() => {
    setEventsQuery(eventsQueryParam);
  }, [eventsQueryParam]);

  useEffect(() => {
    setRecentSearches(readRecentSearches());
  }, []);

  useEffect(() => {
    if (!isFacilitySearchPage) return;

    const delay = getTbaSearchDialogDelay(searchQuery);
    if (delay === null) return;

    document.getElementById("map-facility-search")?.blur();

    const timer = window.setTimeout(() => {
      setTbaDialogOpen(true);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isFacilitySearchPage, searchQuery]);

  const pushRecentSearch = useCallback((facility: Facility) => {
    setRecentSearches(
      pushStoredRecentSearch(
        undefined,
        { id: facility.id, name: facility.name },
        recentSearches,
      ),
    );
  }, [recentSearches]);

  const handleClearRecentSearches = useCallback(() => {
    clearRecentSearches();
    setRecentSearches([]);
  }, []);

  const chooseFacility = useCallback((facility: Facility) => {
    if (!selectedCategories.includes(facility.category)) {
      setCategories([...selectedCategories, facility.category]);
    }

    const matchedOption = facilitySearchOptions.find(
      (option) => option.facility.id === facility.id,
    );
    const matchedRoomCode = matchedOption?.matchedRoomCode;

    selectFacility(facility);
    setSearchQuery(facility.name);
    pushRecentSearch(facility);
    setSearchFocused(false);

    if (matchedRoomCode || searchParams.has("room")) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("facility", facility.id);
      params.set("q", facility.name);
      if (matchedRoomCode) {
        params.set("room", matchedRoomCode);
      } else {
        params.delete("room");
      }
      const nextQuery = params.toString();
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, {
        scroll: false,
      });
    }
  }, [
    facilitySearchOptions,
    pathname,
    pushRecentSearch,
    router,
    searchParams,
    selectFacility,
    selectedCategories,
    setCategories,
    setSearchQuery,
  ]);

  const chooseRecentSearch = useCallback(async (recent: RecentSearch) => {
    const existingFacility = facilityOptions.find((facility) => facility.id === recent.id);
    if (existingFacility) {
      chooseFacility(existingFacility);
      return;
    }

    const facilities = await ensureFacilitiesLoaded();
    const loadedFacility = facilities.find((facility) => facility.id === recent.id);
    if (loadedFacility) {
      chooseFacility(loadedFacility);
    }
  }, [chooseFacility, ensureFacilitiesLoaded, facilityOptions]);

  const handleEventsSearchSubmit = (e: FormEvent) => {
    e.preventDefault();

    const params = new URLSearchParams(searchParams.toString());
    const trimmed = eventsQuery.trim();

    if (trimmed) params.set("q", trimmed);
    else params.delete("q");

    const qs = params.toString();
    router.push(qs ? `/events?${qs}` : "/events");
  };

  const handleClearEventsSearch = () => {
    setEventsQuery("");

    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    const qs = params.toString();
    router.push(qs ? `/events?${qs}` : "/events");
  };

  return (
    <>
      <header
        ref={headerRef}
        data-student-header={isMapPage ? "map" : "default"}
        className={cn(
          "top-0 pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]",
          isMapPage
            ? "pointer-events-none fixed inset-x-0 z-[1200] border-transparent bg-transparent"
            : "sticky z-50 border-b bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60",
        )}
      >
        <div
          className={cn(
            "flex items-center",
            isMapPage
              ? "gap-2.5 px-3 pt-2 pb-0 md:h-16 md:gap-4 md:px-6 md:py-0"
              : "h-16 gap-4 px-4 md:px-6",
          )}
        >
          {/* Logo Area */}
          <Link
            href="/"
            className={cn(
              "flex shrink-0 items-center gap-2 transition hover:opacity-80",
              isMapPage && "pointer-events-auto drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)]",
            )}
            aria-label="Campus SmartMap for VSU home"
          >
            <Image
              src="/icons/icon-192x192.png?v=20260709"
              alt="Campus SmartMap for VSU"
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg"
              unoptimized
              priority
            />
            <div className="hidden flex-col leading-none sm:flex">
              <span
                className={cn(
                  "text-xs font-bold text-primary tracking-wide",
                  isMapPage && "[text-shadow:0_1px_4px_rgba(0,0,0,0.55)]",
                )}
              >
                Campus
              </span>
              <span
                className={cn(
                  "text-sm font-extrabold text-foreground tracking-tight",
                  isMapPage && "text-white [text-shadow:0_1px_5px_rgba(0,0,0,0.75)]",
                )}
              >
                SmartMap
              </span>
            </div>
          </Link>

          {/* Search Bar - Centered/Leftish */}
          <div
            className={cn(
              hideSearch ? "flex-1" : "min-w-0 flex-1 max-w-md",
              !hideSearch && (isMapPage ? "ml-0" : "ml-2 md:ml-8"),
              !hideSearch && isMapPage && "pointer-events-auto",
            )}
          >
            {!hideSearch && (isEventsPage ? (
              <form onSubmit={handleEventsSearchSubmit} className="relative group">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <input
                  type="search"
                  placeholder="Search events..."
                  aria-label="Search events"
                  className="w-full rounded-full border border-input bg-muted/50 pl-9 pr-9 py-2 text-sm shadow-sm transition-all focus-visible:bg-background focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={eventsQuery}
                  onChange={(e) => setEventsQuery(e.target.value)}
                />
                {eventsQuery && (
                  <button
                    type="button"
                    onClick={handleClearEventsSearch}
                    aria-label="Clear event search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </form>
            ) : (
              <FacilitySearchCombobox
                id="map-facility-search"
                label="Search buildings or facilities"
                query={searchQuery}
                optionsQuery={debouncedQuery}
                options={facilitySearchOptions}
                selectedFacilityId={selectedFacility?.id ?? pendingFacilityId ?? undefined}
                loading={facilitySearchLoading}
                unavailable={Boolean(facilitySearchError)}
                suppressResults={isTbaQuery}
                placeholder="Search buildings or facilities..."
                dataTour="map-search"
                recents={recentSearches}
                onQueryChange={setSearchQuery}
                onSelect={chooseFacility}
                onSelectRecent={(recent) => void chooseRecentSearch(recent)}
                onClearRecents={handleClearRecentSearches}
                onFocusChange={setSearchFocused}
                inputClassName={cn(
                  isMapPage && "bg-background/95 shadow-lg backdrop-blur-md",
                )}
              />
            ))}
          </div>

          {/* Navigation - Right Side */}
          <div
            className={cn(
              "flex shrink-0 items-center gap-2 ml-auto",
              isMapPage && "pointer-events-auto",
            )}
          >
            {tabsSlot && !hidePrimaryNavigation && (
              <div
                className={cn(
                  "hidden items-center gap-1 md:flex",
                  isMapPage ? `${mapMenuSurface} rounded-full p-0.5` : "mr-2",
                )}
                aria-label="Primary navigation"
              >
                {tabsSlot}
              </div>
            )}

            {!hidePrimaryNavigation && !isMapPage && (
              <div className="h-4 w-[1px] bg-border mx-1 hidden md:block" />
            )}

            {isMapPage && <PlayButton />}
            <div className={cn(isMapPage && `${mapFloatingSurface} rounded-full`)}>
              <SettingsDropdown />
            </div>
          </div>
        </div>
      </header>

      <Dialog open={tbaDialogOpen} onOpenChange={setTbaDialogOpen}>
        <DialogContent className="max-w-md gap-5 p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>TBA means To Be Announced</DialogTitle>
            <DialogDescription className="pt-1 leading-6">
              TBA is not a specific campus location yet. Check your class schedule,
              instructor, or department for the final room assignment.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => setTbaDialogOpen(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
