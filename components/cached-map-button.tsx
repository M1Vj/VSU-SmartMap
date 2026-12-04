"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

async function hasCachedMapHtml(): Promise<boolean> {
  if (typeof window === "undefined" || !("caches" in window)) {
    return false;
  }

  try {
    const cacheNames = await caches.keys();
    const htmlCacheNames = cacheNames.filter((name) =>
      name.startsWith("vsu-smartmap-html-"),
    );

    for (const cacheName of htmlCacheNames) {
      const cache = await caches.open(cacheName);
      const cached = await cache.match("/", { ignoreSearch: true });
      const contentType = (cached?.headers.get("Content-Type") ?? "").toLowerCase();
      if (cached && contentType.includes("text/html")) {
        return true;
      }
    }

    const fallback = await caches.match("/", { ignoreSearch: true });
    const fallbackType = (fallback?.headers.get("Content-Type") ?? "").toLowerCase();
    return Boolean(fallback && fallbackType.includes("text/html"));
  } catch {
    return false;
  }
}

export function CachedMapButton() {
  const [isLoading, setIsLoading] = useState(false);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);

  async function openCachedMap() {
    if (isLoading) return;
    setIsLoading(true);
    setUnavailableMessage(null);

    try {
      const cacheAvailable = await hasCachedMapHtml();
      if (cacheAvailable) {
        window.location.assign("/");
        return;
      }

      setUnavailableMessage(
        "Map data has not been cached on this device yet. Reconnect once to save the campus map for offline use.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <Button onClick={openCachedMap} disabled={isLoading}>
        {isLoading ? "Opening..." : "View Cached Map"}
      </Button>
      {unavailableMessage ? (
        <p
          role="status"
          aria-live="polite"
          className="max-w-sm text-xs text-muted-foreground"
        >
          {unavailableMessage}
        </p>
      ) : null}
    </div>
  );
}
