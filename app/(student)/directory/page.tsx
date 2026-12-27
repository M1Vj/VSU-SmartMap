"use client";

import { useEffect, useState } from "react";
import { getFacilitiesLite } from "@/lib/supabase/queries/facilities";
import { DirectoryContainer } from "@/components/directory";
import { CategoryFilters } from "@/components/map/category-filters";
import { Button } from "@/components/ui/button";
import { getCachedFacilities, setCachedFacilities } from "@/lib/cache/facilities-cache";
import { useApp } from "@/lib/context/app-context";
import type { Facility } from "@/lib/types";

type FacilityRefreshState = "loading" | "fresh" | "stale" | "unavailable";

function DirectorySkeleton() {
  return (
    <div className="space-y-6 animate-pulse" role="status" aria-busy="true" aria-label="Loading facilities">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-48 rounded-xl bg-muted" />
        ))}
      </div>
    </div>
  );
}

export default function DirectoryPage() {
  const { selectedCategories, setCategories, toggleCategory } = useApp();
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshState, setRefreshState] = useState<FacilityRefreshState>("loading");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setRefreshState("loading");

      const cached = await getCachedFacilities();
      if (cancelled) return;
      if (cached && cached.length > 0) {
        setFacilities(cached);
        setIsLoading(false);
      }

      try {
        const { data, error: fetchError } = await getFacilitiesLite();
        if (cancelled) return;

        if (fetchError || !data) {
          const fallbackCached = cached ?? (await getCachedFacilities());
          if (cancelled) return;
          if (fallbackCached && fallbackCached.length > 0) {
            setFacilities(fallbackCached);
            setError(null);
            setRefreshState("stale");
          } else {
            setError("Failed to load facilities. Please try again later.");
            setFacilities([]);
            setRefreshState("unavailable");
          }
          setIsLoading(false);
          return;
        }

        void setCachedFacilities(data as unknown as Facility[]);
        setFacilities(data as unknown as Facility[]);
        setError(null);
        setRefreshState("fresh");
        setIsLoading(false);
      } catch {
        if (cancelled) return;
        const fallbackCached = cached ?? (await getCachedFacilities());
        if (cancelled) return;
        if (fallbackCached && fallbackCached.length > 0) {
          setFacilities(fallbackCached);
          setError(null);
          setRefreshState("stale");
        } else {
          setError("Failed to load facilities. Please try again later.");
          setFacilities([]);
          setRefreshState("unavailable");
        }
        setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (error && facilities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-12 text-center">
        <p className="text-lg text-destructive" role="alert">{error}</p>
        <Button
          type="button"
          onClick={() => {
            setError(null);
            setIsLoading(true);
            setRefreshState("loading");
            setReloadKey((value) => value + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="h-full w-full overflow-y-auto bg-background">
      <div className="container mx-auto px-4 py-6 pb-24 md:pb-6">
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground md:text-3xl">
              Campus Directory
            </h1>
            <p className="mt-1 text-muted-foreground">
              Browse all buildings and points of interest
            </p>
          </div>
          <div className="shrink-0 sm:pt-1">
            <CategoryFilters
              value={selectedCategories}
              onChange={setCategories}
              onToggle={toggleCategory}
              title="Directory filters"
              ariaLabelPrefix="Filter directory categories"
              triggerClassName="shadow-none ring-0 backdrop-blur-none"
              contentClassName="shadow-none"
            />
          </div>
        </header>

        {refreshState === "loading" && facilities.length > 0 && (
          <p className="mb-4 text-sm text-muted-foreground" role="status" aria-live="polite">
            Refreshing facilities…
          </p>
        )}
        {refreshState === "stale" && facilities.length > 0 && (
          <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground" role="status" aria-live="polite">
            Saved facilities may be out of date. You can keep browsing the saved directory.
          </p>
        )}
        {refreshState === "fresh" && (
          <p className="sr-only" role="status" aria-live="polite">
            Facilities refreshed successfully.
          </p>
        )}

        {isLoading && facilities.length === 0 ? (
          <DirectorySkeleton />
        ) : (
          <DirectoryContainer facilities={facilities} />
        )}
      </div>
    </div>
  );
}
