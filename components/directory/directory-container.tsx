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
  type MatchedRoomChip,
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

  const [matchedRoomsByFacility, setMatchedRoomsByFacility] = useState<
    Map<string, MatchedRoomChip[]>
  >(() => new Map());

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setMatchedRoomsByFacility(new Map());
      return;
    }

    let cancelled = false;
    const doRoomSearch = async () => {
      try {
        const { data, error } = await searchRooms({ term: trimmed, includeFacility: true });
        if (cancelled) return;

        if (!error && data) {
          setMatchedRoomsByFacility(groupMatchedRoomsByFacility(data, trimmed));
          return;
        }
      } catch {
        // Fall through to offline IndexedDB cache when remote room lookup fails.
      }

      const cachedRooms = await getCachedRooms();
      if (cancelled) return;

      if (cachedRooms && cachedRooms.length > 0) {
        setMatchedRoomsByFacility(groupMatchedRoomsByFacility(cachedRooms, trimmed));
      } else {
        setMatchedRoomsByFacility(new Map());
      }
    };

    const timer = setTimeout(() => void doRoomSearch(), 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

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
        {hasActiveFilters && (
          <p className="text-sm text-muted-foreground">
            Showing {filteredFacilities.length} of {facilities.length} facilities
          </p>
        )}

        {filteredFacilities.length === 0 && hasActiveFilters ? (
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
