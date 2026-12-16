"use client";

import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  getOfflineCacheSummary,
  getOfflineViscaBundleStatus,
  warmOfflineCampusData,
  type OfflineCacheSummary,
  type OfflineViscaBundleStatus,
  type WarmOfflineCampusDataResult,
} from "@/lib/pwa/offline-pack";

function describeBundleStatus(status: OfflineViscaBundleStatus | null): {
  label: string;
  variant: "default" | "secondary" | "outline";
  detail: string;
} {
  if (!status) {
    return {
      label: "Checking...",
      variant: "outline",
      detail: "Checking whether this browser has the 3D map.",
    };
  }
  switch (status.state) {
    case "cached":
      return {
        label: "Ready offline",
        variant: "default",
        detail: "The 3D map is saved on this device.",
      };
    case "not-cached":
      return {
        label: "Not cached",
        variant: "secondary",
        detail: "Save the pack while online to include the 3D map.",
      };
    case "sw-inactive":
      return {
        label: "Unavailable in this mode",
        variant: "outline",
        detail: "Offline 3D is unavailable in this session. You can still save campus data.",
      };
    case "unsupported":
      return {
        label: "Unsupported",
        variant: "outline",
        detail: "This browser can’t save the 3D map offline.",
      };
  }
}

function summarizeWarmResult(
  result: WarmOfflineCampusDataResult,
  includeViscaBundle: boolean,
): string {
  if (result.errors.length > 0) {
    return "Offline pack partially updated. Some campus data could not be refreshed.";
  }
  if (!includeViscaBundle) {
    return "Campus data saved without the 3D map.";
  }
  if (result.viscaBundleStatus === "cached" || result.viscaBundleStatus === "already-cached") {
    return "Campus data and the 3D map are saved on this device.";
  }
  if (result.viscaBundleStatus === "skipped-no-service-worker") {
    return "Campus data saved. Offline 3D is unavailable in this session.";
  }
  return "Campus data saved. Try again later to save the 3D map.";
}

export function OfflineCampusPack() {
  const [summary, setSummary] = useState<OfflineCacheSummary | null>(null);
  const [bundleStatus, setBundleStatus] = useState<OfflineViscaBundleStatus | null>(null);
  const [includeViscaBundle, setIncludeViscaBundle] = useState(true);
  const [isWarming, setIsWarming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const readStatus = useCallback(async () => {
    const [nextSummary, nextBundle] = await Promise.all([
      getOfflineCacheSummary(),
      getOfflineViscaBundleStatus(),
    ]);
    return { nextSummary, nextBundle };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readStatus().then(({ nextSummary, nextBundle }) => {
      if (cancelled) return;
      setSummary(nextSummary);
      setBundleStatus(nextBundle);
    });
    return () => {
      cancelled = true;
    };
  }, [readStatus]);

  const handleSavePack = async () => {
    if (isWarming) return;
    setIsWarming(true);
    setMessage(null);
    try {
      const result = await warmOfflineCampusData({ includeViscaBundle });
      const { nextSummary, nextBundle } = await readStatus();
      setSummary(nextSummary);
      setBundleStatus(nextBundle);
      setMessage(summarizeWarmResult(result, includeViscaBundle));
    } catch {
      setMessage("Unable to update the offline pack right now.");
    } finally {
      setIsWarming(false);
    }
  };

  const badge = describeBundleStatus(bundleStatus);

  return (
    <div className="mt-3 space-y-3 rounded-lg border bg-muted/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-sm font-medium text-foreground">Offline Campus Pack</p>
          <p className="text-xs text-muted-foreground">
            {summary
              ? `${summary.facilitiesCount} facilities, ${summary.roomsCount} rooms, ${summary.mapNodesCount} route points saved.`
              : "Checking cached campus data..."}
          </p>
        </div>
        <Badge variant={badge.variant} data-testid="visca-offline-badge">
          {badge.label}
        </Badge>
      </div>

      <p className="text-xs text-muted-foreground">{badge.detail}</p>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <Checkbox
            id="offline-pack-include-3d"
            checked={includeViscaBundle}
            onCheckedChange={(checked) => setIncludeViscaBundle(checked === true)}
            disabled={isWarming}
          />
          <label
            htmlFor="offline-pack-include-3d"
            className="cursor-pointer text-xs text-foreground"
          >
            Include the 3D map
          </label>
        </div>

        <Button size="sm" onClick={handleSavePack} disabled={isWarming} loading={isWarming}>
          {!isWarming ? <Download className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          {summary?.hasCachedMapData ? "Refresh Offline Pack" : "Save Offline Pack"}
        </Button>
      </div>

      {message ? (
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {message}
        </p>
      ) : null}
    </div>
  );
}
