"use client";

import { useRouter } from "next/navigation";
import { useMemo, useEffect, useState } from "react";
import { DirectoryList } from "./directory-list";

import { Button } from "@/components/ui/button";
import type { Facility } from "@/lib/types/facility";
import { useApp } from "@/lib/context/app-context";
import { searchRooms } from "@/lib/supabase/queries/rooms";
import { getCachedRooms } from "@/lib/cache/rooms-cache";
import {
  facilityMatchesDirectorySearch,
  groupMatchedRoomsByFacility,
  hasActiveDirectoryFilters,
  roomMatchesForActiveQuery,
  type DirectoryRoomSearchResult,
} from "./directory-helpers";


export interface DirectoryContainerProps {
  facilities: Facility[];
}

export function DirectoryContainer({ facilities }: DirectoryContainerProps) {
  const router = useRouter();
  const {
    searchQuery,
    selectedCategories,
    clearFilters,
    selectFacility,
  } = useApp();

  const [roomSearchResult, setRoomSearchResult] = useState<DirectoryRoomSearchResult | null>(null);
  const trimmed = searchQuery.trim();
  const roomSearchPending = trimmed.length >= 2 && roomSearchResult?.query !== trimmed;

  useEffect(() => {
    if (trimmed.length < 2) {
      setRoomSearchResult(null);
      return;
    }

    let cancelled = false;
    setRoomSearchResult(null);
    const doRoomSearch = async () => {
      try {
        const { data, error } = await searchRooms({ term: trimmed, includeFacility: true });
        if (cancelled) return;

        if (!error && data) {
          setRoomSearchResult({
            query: trimmed,
            matches: groupMatchedRoomsByFacility(data, trimmed),
          });
          return;
        }
      } catch {
        // Fall through to offline IndexedDB cache when remote room lookup fails.
      }

      const cachedRooms = await getCachedRooms();
      if (cancelled) return;

      if (cachedRooms && cachedRooms.length > 0) {
        setRoomSearchResult({
          query: trimmed,
          matches: groupMatchedRoomsByFacility(cachedRooms, trimmed),
        });
      } else {
        setRoomSearchResult({ query: trimmed, matches: new Map() });
      }
    };

    const timer = setTimeout(() => void doRoomSearch(), 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  const matchedRoomsByFacility = roomMatchesForActiveQuery(
    roomSearchResult,
    searchQuery,
  );

  const filteredFacilities = useMemo(() => {
    return facilities.filter((facility) => {
      const matchesFacilitySearch = facilityMatchesDirectorySearch(facility, searchQuery);
      const matchesRoomSearch = matchedRoomsByFacility.has(facility.id);
      const matchesSearch = matchesFacilitySearch || matchesRoomSearch;

      // If no categories selected, show NO items. Otherwise, filter by selected categories.
      const matchesCategory =
        selectedCategories.length > 0 && selectedCategories.includes(facility.category);

      return matchesSearch && matchesCategory;
    });
  }, [facilities, searchQuery, selectedCategories, matchedRoomsByFacility]);

  const hasActiveFilters = hasActiveDirectoryFilters(searchQuery, selectedCategories);
  const matchedRoomCount = filteredFacilities.reduce(
    (total, facility) => total + (matchedRoomsByFacility.get(facility.id)?.length ?? 0),
    0,
  );

  const handleViewOnMap = (facility: Facility) => {
    router.push(`/?facility=${encodeURIComponent(facility.id)}`, { scroll: false });
  };

  const handleRoomClick = (facility: Facility, roomCode: string) => {
    const params = new URLSearchParams({
      facility: facility.id,
      room: roomCode,
    });
    router.push(`/?${params.toString()}`, { scroll: false });
  };

  return (
    <>
      <div className="space-y-4">
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={hasActiveFilters ? "text-sm text-muted-foreground" : "sr-only"}
        >
          {hasActiveFilters ? (
            roomSearchPending
              ? "Searching rooms…"
              : `Showing ${filteredFacilities.length} of ${facilities.length} facilities${
                  matchedRoomCount > 0 ? ` and ${matchedRoomCount} matching room${matchedRoomCount === 1 ? "" : "s"}` : ""
                }`
          ) : ""}
        </p>

        {filteredFacilities.length === 0 && roomSearchPending ? null : filteredFacilities.length === 0 && hasActiveFilters ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-lg text-muted-foreground">
              No facilities match your filters.
            </p>
            <Button
              type="button"
              variant="link"
              onClick={clearFilters}
              className="mt-2"
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <DirectoryList
            facilities={filteredFacilities}
            matchedRoomsByFacility={matchedRoomsByFacility}
            onFacilityClick={selectFacility}
            onViewOnMap={handleViewOnMap}
            onRoomClick={handleRoomClick}
          />
        )}
      </div>


    </>
  );
}
