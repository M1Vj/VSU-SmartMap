"use client";

import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  loadShortlistIds,
  MAX_COMPARE_LISTINGS,
  saveShortlistIds,
  toggleShortlistId,
} from "@/lib/boarding-houses/shortlist";
import { cn } from "@/lib/utils";

type DetailShortlistButtonProps = {
  listingId: string;
  listingName: string;
};

export function DetailShortlistButton({
  listingId,
  listingName,
}: DetailShortlistButtonProps) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(loadShortlistIds().includes(listingId));
  }, [listingId]);

  function handleToggle() {
    const current = loadShortlistIds();
    const result = toggleShortlistId(current, listingId, MAX_COMPARE_LISTINGS);
    if (result.reachedLimit) {
      toast.info(
        `Compare shortlist is full (${MAX_COMPARE_LISTINGS} max). Remove one on the boarding houses page to add ${listingName}.`,
      );
      return;
    }
    saveShortlistIds(result.ids);
    setSaved(result.saved);
    toast.success(
      result.saved
        ? `Saved ${listingName} to your compare shortlist.`
        : `Removed ${listingName} from your compare shortlist.`,
    );
  }

  return (
    <Button
      type="button"
      variant={saved ? "secondary" : "outline"}
      size="sm"
      aria-pressed={saved}
      onClick={handleToggle}
      className={cn(
        "w-full rounded-full",
        saved && "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
      )}
    >
      <Heart
        className={cn("mr-2 h-4 w-4", saved && "fill-current")}
        aria-hidden="true"
      />
      {saved ? "Saved to compare" : "Save to compare"}
    </Button>
  );
}
