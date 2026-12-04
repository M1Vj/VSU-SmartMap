"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Columns3,
  Home,
  MapPin,
  Minus,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatBoardingHousePriceRange } from "@/lib/boarding-houses/filters";
import { isSignedSupabaseUrl } from "@/lib/boarding-houses/image-url";
import {
  formatAvailabilityLabel,
  formatWalkEstimateLabel,
} from "@/lib/boarding-houses/labels";
import type { WalkEstimate } from "@/lib/boarding-houses/route-distance";
import {
  calculateMoveInCash,
  formatPesoAmount,
  MAX_COMPARE_LISTINGS,
} from "@/lib/boarding-houses/shortlist";
import type { BoardingHouseSummary } from "@/lib/boarding-houses/types";

type CompareTrayProps = {
  listings: readonly BoardingHouseSummary[];
  estimates: ReadonlyMap<string, WalkEstimate>;
  referenceLabel: string;
  onRemove: (listingId: string) => void;
  onClear: () => void;
};

export function CompareTray({
  listings,
  estimates,
  referenceLabel,
  onRemove,
  onClear,
}: CompareTrayProps) {
  const [open, setOpen] = useState(false);

  if (listings.length === 0) return null;

  return (
    <>
      <div
        role="region"
        aria-label="Boarding house comparison tray"
        className="fixed inset-x-0 bottom-[calc(var(--student-mobile-nav-height)+env(safe-area-inset-bottom,0px)+0.5rem)] z-40 mx-auto max-w-4xl px-3 sm:px-4 md:bottom-3"
      >
        <div className="flex flex-col gap-3 rounded-2xl border bg-card/95 p-3 shadow-lg backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
              Compare ({listings.length}/{MAX_COMPARE_LISTINGS})
            </span>

            {listings.map((listing) => (
              <span
                key={listing.id}
                className="inline-flex max-w-[180px] items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium"
              >
                <span className="truncate">{listing.name}</span>
                <button
                  type="button"
                  onClick={() => onRemove(listing.id)}
                  aria-label={`Remove ${listing.name} from compare`}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full text-xs text-muted-foreground"
              onClick={onClear}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-full"
              onClick={() => setOpen(true)}
            >
              Compare side-by-side
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Side-by-side comparison</DialogTitle>
            <DialogDescription>
              Comparing {listings.length} shortlisted boarding{" "}
              {listings.length === 1 ? "house" : "houses"} — walking times measured from{" "}
              <span className="font-medium text-foreground">{referenceLabel}</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {listings.map((listing) => {
              const walk = estimates.get(listing.id) ?? null;
              const moveIn = calculateMoveInCash({
                priceMin: listing.priceMin,
                advanceMonths: listing.advanceMonths,
                depositMonths: listing.depositMonths,
              });

              return (
                <div
                  key={listing.id}
                  className="flex flex-col overflow-hidden rounded-2xl border bg-card"
                >
                  <div className="relative aspect-[16/9] bg-muted">
                    {listing.thumbnailUrl ? (
                      <Image
                        src={listing.thumbnailUrl}
                        alt={listing.name}
                        fill
                        unoptimized={isSignedSupabaseUrl(listing.thumbnailUrl)}
                        sizes="(min-width: 1024px) 300px, 100vw"
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Home className="h-8 w-8 text-primary/60" aria-hidden="true" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemove(listing.id)}
                      aria-label={`Remove ${listing.name}`}
                      className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-background/85 text-foreground shadow hover:bg-background"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col gap-3 p-4 text-sm">
                    <div>
                      <div className="flex items-center gap-1.5">
                        {listing.verificationStatus === "verified" && (
                          <ShieldCheck
                            className="h-4 w-4 shrink-0 text-emerald-600"
                            aria-label="Verified"
                          />
                        )}
                        <h3 className="truncate font-semibold">{listing.name}</h3>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {listing.addressLine}
                      </p>
                    </div>

                    <div className="space-y-2 rounded-xl bg-muted/50 p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-muted-foreground">Monthly rent</span>
                        <span className="font-semibold text-primary">
                          {formatBoardingHousePriceRange(listing)}
                        </span>
                      </div>
                      <div className="border-t pt-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                            <Wallet className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            Est. move-in cash
                          </span>
                          <span className="font-bold text-foreground">
                            {moveIn ? formatPesoAmount(moveIn.totalMoveInCash) : "—"}
                          </span>
                        </div>
                        {moveIn && (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            1st mo ({formatPesoAmount(moveIn.firstMonthRent)})
                            {moveIn.advanceMonths > 0
                              ? ` + ${moveIn.advanceMonths} mo adv`
                              : ""}
                            {moveIn.depositMonths > 0
                              ? ` + ${moveIn.depositMonths} mo dep`
                              : ""}
                          </p>
                        )}
                      </div>
                    </div>

                    <dl className="space-y-1.5 text-xs">
                      <Row
                        label={`Walk (${referenceLabel})`}
                        value={
                          walk
                            ? formatWalkEstimateLabel(walk, referenceLabel)
                            : listing.walkingMinutesToCampusGate != null
                              ? `${listing.walkingMinutesToCampusGate} min (to gate)`
                              : "—"
                        }
                        icon={<MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
                      />
                      <Row
                        label="Availability"
                        value={formatAvailabilityLabel(listing.availableSlots)}
                      />
                      <Row
                        label="Curfew"
                        value={
                          listing.rules.hasCurfew
                            ? listing.rules.curfewTime
                              ? `Yes (${listing.rules.curfewTime})`
                              : "Yes"
                            : "No curfew"
                        }
                      />
                    </dl>

                    <div className="space-y-1.5 border-t pt-2.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Amenities & utilities
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <AmenityPill label="Wi-Fi" on={listing.amenities.wifi} />
                        <AmenityPill label="Water" on={Boolean(listing.waterIncluded)} />
                        <AmenityPill
                          label="Electricity"
                          on={Boolean(listing.electricityIncluded)}
                        />
                        <AmenityPill
                          label="Aircon"
                          on={listing.amenities.airConditioning}
                        />
                        <AmenityPill
                          label="Private bath"
                          on={Boolean(listing.privateBathroom)}
                        />
                        <AmenityPill
                          label="Cooking"
                          on={listing.amenities.cookingAllowed}
                        />
                        <AmenityPill
                          label="CCTV"
                          on={listing.safetyFeatures.includes("cctv")}
                        />
                      </div>
                    </div>

                    <Button asChild size="sm" className="mt-auto w-full rounded-full">
                      <Link href={`/boarding-houses/${listing.slug}`}>
                        View full details
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Row({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-1 text-right font-medium text-foreground">
        {icon}
        <span>{value}</span>
      </dd>
    </div>
  );
}

function AmenityPill({ label, on }: { label: string; on: boolean }) {
  return (
    <Badge
      variant={on ? "secondary" : "outline"}
      className={
        on
          ? "gap-1 rounded-full text-[11px]"
          : "gap-1 rounded-full text-[11px] text-muted-foreground/70 line-through"
      }
    >
      {on ? (
        <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
      ) : (
        <Minus className="h-3 w-3" aria-hidden="true" />
      )}
      {label}
    </Badge>
  );
}
