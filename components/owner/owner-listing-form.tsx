"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AlertCircle, Footprints, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { createOwnerListing, updateOwnerListing } from "@/app/owner/actions";
import {
  BOARDING_HOUSE_MOBILE_CARRIERS,
  BOARDING_HOUSE_MOBILE_CARRIER_LABELS,
  BOARDING_HOUSE_OCCUPANCY_POLICIES,
  BOARDING_HOUSE_SAFETY_FEATURES,
  BOARDING_HOUSE_SAFETY_FEATURE_LABELS,
} from "@/lib/boarding-houses/types";
import { OCCUPANCY_POLICY_LABELS } from "@/lib/boarding-houses/labels";
import { approxWalkMinutes, haversineMeters } from "@/lib/boarding-houses/distance";
import { getWalkEstimate } from "@/lib/boarding-houses/route-distance";
import { VSU_MAIN_GATE } from "@/lib/constants/map";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ListingPhotoManager,
  type OwnerPhotoItem,
} from "@/components/owner/listing-photo-manager";
import {
  ListingOfferingsEditor,
  makeEmptyOffering,
  type OfferingRow,
} from "@/components/owner/listing-offerings-editor";

export const MOVE_IN_MONTH_OPTIONS: Array<[string, string]> = [
  ["", "Not specified"],
  ["0", "0 months (None)"],
  ["1", "1 month"],
  ["2", "2 months"],
  ["3", "3 months"],
];

const ListingLocationPicker = dynamic(
  () => import("@/components/owner/listing-location-picker"),
  {
    ssr: false,
    loading: () => <div className="h-64 w-full animate-pulse rounded-xl border bg-muted" />,
  },
);

const OCCUPANCY_POLICY_OPTIONS: Array<[string, string]> =
  BOARDING_HOUSE_OCCUPANCY_POLICIES.map((value) => [value, OCCUPANCY_POLICY_LABELS[value]]);

const SAFETY_FEATURE_OPTIONS: Array<[string, string]> =
  BOARDING_HOUSE_SAFETY_FEATURES.map((value) => [
    value,
    BOARDING_HOUSE_SAFETY_FEATURE_LABELS[value],
  ]);

const MOBILE_CARRIER_OPTIONS: Array<[string, string]> =
  BOARDING_HOUSE_MOBILE_CARRIERS.map((value) => [
    value,
    BOARDING_HOUSE_MOBILE_CARRIER_LABELS[value],
  ]);

export type OwnerListingFormInitial = {
  id: string;
  name: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  description: string;
  contactPhone: string | null;
  contactFacebook: string | null;
  contactEmail: string | null;
  walkingMinutesToCampusGate: number | null;
  occupancyPolicies: string[];
  offerings: Array<{
    label: string;
    roomType: string;
    monthlyPrice: number;
    availableSlots: number;
    capacity: number | null;
    sizeSqm: number | null;
    hasAircon: boolean;
    privateBathroom: boolean;
    imagePath: string | null;
    imageUrl: string | null;
  }>;
  wifi: boolean;
  waterIncluded: boolean;
  electricityIncluded: boolean;
  privateBathroom: boolean;
  advanceMonths: number | null;
  depositMonths: number | null;
  cookingAllowed: boolean;
  furnished: boolean;
  airConditioning: boolean;
  laundryArea: boolean;
  dryingArea: boolean;
  parking: boolean;
  studyArea: boolean;
  safetyFeatures: string[];
  applianceFee: number | null;
  mobileCarriers: string[];
  hasCurfew: boolean;
  allowsVisitors: boolean;
  allowsPets: boolean;
  smokingAllowed: boolean;
  curfewTime: string | null;
  photos: Array<{ id: string; url: string; alt: string }>;
};

export function OwnerListingForm({ initial }: { initial?: OwnerListingFormInitial }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Controlled state prevents React 19 form action snap-back after saving.
  const [name, setName] = useState(initial?.name ?? "");
  const [addressLine, setAddressLine] = useState(initial?.addressLine ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone ?? "");
  const [contactFacebook, setContactFacebook] = useState(initial?.contactFacebook ?? "");
  const [contactEmail, setContactEmail] = useState(initial?.contactEmail ?? "");
  const [latitude, setLatitude] = useState(initial ? String(initial.latitude) : "");
  const [longitude, setLongitude] = useState(initial ? String(initial.longitude) : "");

  const [walkingMinutes, setWalkingMinutes] = useState(
    initial?.walkingMinutesToCampusGate != null
      ? String(initial.walkingMinutesToCampusGate)
      : "",
  );
  const [autoEstimatedWalk, setAutoEstimatedWalk] = useState<number | null>(null);
  const [estimatingWalk, setEstimatingWalk] = useState(false);
  const walkManualOverrideRef = useRef(initial?.walkingMinutesToCampusGate != null);
  const walkAbortRef = useRef<AbortController | null>(null);
  const walkingMinutesEditVersionRef = useRef(0);

  const [occupancyPolicies, setOccupancyPolicies] = useState<Set<string>>(
    () => new Set(initial?.occupancyPolicies ?? []),
  );
  const [safetyFeatures, setSafetyFeatures] = useState<Set<string>>(
    () => new Set(initial?.safetyFeatures ?? []),
  );
  const [mobileCarriers, setMobileCarriers] = useState<Set<string>>(
    () => new Set(initial?.mobileCarriers ?? []),
  );

  const [wifi, setWifi] = useState(initial?.wifi ?? false);
  const [cookingAllowed, setCookingAllowed] = useState(initial?.cookingAllowed ?? false);
  const [furnished, setFurnished] = useState(initial?.furnished ?? false);
  const [airConditioning, setAirConditioning] = useState(initial?.airConditioning ?? false);
  const [laundryArea, setLaundryArea] = useState(initial?.laundryArea ?? false);
  const [dryingArea, setDryingArea] = useState(initial?.dryingArea ?? false);
  const [parking, setParking] = useState(initial?.parking ?? false);
  const [studyArea, setStudyArea] = useState(initial?.studyArea ?? false);
  const [hasCurfew, setHasCurfew] = useState(initial?.hasCurfew ?? false);
  const [allowsVisitors, setAllowsVisitors] = useState(initial?.allowsVisitors ?? false);
  const [allowsPets, setAllowsPets] = useState(initial?.allowsPets ?? false);
  const [smokingAllowed, setSmokingAllowed] = useState(initial?.smokingAllowed ?? false);

  const [waterIncluded, setWaterIncluded] = useState(initial?.waterIncluded ?? false);
  const [electricityIncluded, setElectricityIncluded] = useState(
    initial?.electricityIncluded ?? false,
  );
  const [privateBathroom, setPrivateBathroom] = useState(
    initial?.privateBathroom ?? false,
  );

  const [advanceMonths, setAdvanceMonths] = useState(
    initial?.advanceMonths != null ? String(initial.advanceMonths) : "",
  );
  const [depositMonths, setDepositMonths] = useState(
    initial?.depositMonths != null ? String(initial.depositMonths) : "",
  );
  const [applianceFee, setApplianceFee] = useState(
    initial?.applianceFee != null ? String(initial.applianceFee) : "",
  );
  const [curfewTime, setCurfewTime] = useState(initial?.curfewTime ?? "");

  const [photoItems, setPhotoItems] = useState<OwnerPhotoItem[]>(() =>
    (initial?.photos ?? []).map((photo) => ({
      key: `existing-${photo.id}`,
      kind: "existing" as const,
      id: photo.id,
      url: photo.url,
      alt: photo.alt,
    })),
  );

  const [offeringRows, setOfferingRows] = useState<OfferingRow[]>(() => {
    if (!initial || initial.offerings.length === 0) return [makeEmptyOffering()];
    return initial.offerings.map((offering, index) => ({
      key: `offering-${index}-${offering.label}`,
      label: offering.label,
      roomType: offering.roomType,
      monthlyPrice: String(offering.monthlyPrice),
      availableSlots: String(offering.availableSlots),
      capacity: offering.capacity != null ? String(offering.capacity) : "",
      sizeSqm: offering.sizeSqm != null ? String(offering.sizeSqm) : "",
      hasAircon: offering.hasAircon,
      privateBathroom: offering.privateBathroom,
      image:
        offering.imagePath && offering.imageUrl
          ? { kind: "existing" as const, path: offering.imagePath, url: offering.imageUrl }
          : { kind: "none" as const },
    }));
  });

  useEffect(() => {
    return () => {
      walkingMinutesEditVersionRef.current += 1;
      walkAbortRef.current?.abort();
      walkAbortRef.current = null;
    };
  }, []);

  // Recompute airConditioning / privateBathroom cleanly whenever offering flags toggle
  // so unchecking the last aircon/private-bath room doesn't leave listing flags stuck true.
  function handleOfferingsChange(nextRows: OfferingRow[]) {
    const prevHadAircon = offeringRows.some((row) => row.hasAircon);
    const nextHasAircon = nextRows.some((row) => row.hasAircon);
    if (prevHadAircon !== nextHasAircon) {
      setAirConditioning(nextHasAircon);
    }

    const prevHadPrivateBath = offeringRows.some((row) => row.privateBathroom);
    const nextHasPrivateBath = nextRows.some((row) => row.privateBathroom);
    if (prevHadPrivateBath !== nextHasPrivateBath) {
      setPrivateBathroom(nextHasPrivateBath);
    }

    setOfferingRows(nextRows);
  }

  function estimateWalkTimeFromPoint(
    point: { lat: number; lng: number },
    forceApply: boolean,
  ) {
    walkAbortRef.current?.abort();
    const controller = new AbortController();
    walkAbortRef.current = controller;
    const requestVersion = ++walkingMinutesEditVersionRef.current;

    const straightLineMinutes = approxWalkMinutes(
      haversineMeters(VSU_MAIN_GATE, point),
    );
    setAutoEstimatedWalk(straightLineMinutes);
    if (forceApply || !walkManualOverrideRef.current) {
      setWalkingMinutes(String(straightLineMinutes));
    }

    setEstimatingWalk(true);
    void getWalkEstimate(VSU_MAIN_GATE, point, controller.signal)
      .then((estimate) => {
        if (
          controller.signal.aborted ||
          walkingMinutesEditVersionRef.current !== requestVersion
        ) {
          return;
        }
        const rounded = Math.max(1, Math.round(estimate.minutes));
        setAutoEstimatedWalk(rounded);
        if (forceApply || !walkManualOverrideRef.current) {
          setWalkingMinutes(String(rounded));
        }
      })
      .catch(() => {
        // Ignore unexpected routing failures; straight-line fallback is already shown.
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          walkingMinutesEditVersionRef.current === requestVersion
        ) {
          setEstimatingWalk(false);
        }
      });
  }

  const listingPoint = useMemo(() => {
    const lat = Number.parseFloat(latitude);
    const lng = Number.parseFloat(longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }, [latitude, longitude]);

  function toggleSetItem(
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    value: string,
    checked: boolean,
  ) {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(value);
      else next.delete(value);
      return next;
    });
  }

  async function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!listingPoint) {
      setError("Drop the location pin on the map before submitting.");
      return;
    }

    const formData = new FormData();
    formData.set("name", name);
    formData.set("addressLine", addressLine);
    formData.set("description", description);
    formData.set("latitude", latitude);
    formData.set("longitude", longitude);
    formData.set("contactPhone", contactPhone);
    formData.set("contactFacebook", contactFacebook);
    formData.set("contactEmail", contactEmail);
    formData.set("walkingMinutesToCampusGate", walkingMinutes);
    formData.set("advanceMonths", advanceMonths);
    formData.set("depositMonths", depositMonths);
    formData.set("applianceFee", applianceFee);
    formData.set("curfewTime", curfewTime);

    for (const policy of occupancyPolicies) {
      formData.append("occupancyPolicies", policy);
    }
    for (const feature of safetyFeatures) {
      formData.append("safetyFeatures", feature);
    }
    for (const carrier of mobileCarriers) {
      formData.append("mobileCarriers", carrier);
    }

    const booleanFields: Array<[string, boolean]> = [
      ["wifi", wifi],
      ["cookingAllowed", cookingAllowed],
      ["furnished", furnished],
      ["airConditioning", airConditioning],
      ["laundryArea", laundryArea],
      ["dryingArea", dryingArea],
      ["parking", parking],
      ["studyArea", studyArea],
      ["hasCurfew", hasCurfew],
      ["allowsVisitors", allowsVisitors],
      ["allowsPets", allowsPets],
      ["smokingAllowed", smokingAllowed],
      ["waterIncluded", waterIncluded],
      ["electricityIncluded", electricityIncluded],
      ["privateBathroom", privateBathroom],
    ];
    for (const [field, on] of booleanFields) {
      if (on) formData.set(field, "on");
    }

    const manifest = photoItems.map((item) =>
      item.kind === "existing" ? { t: "e", id: item.id } : { t: "n" },
    );
    formData.set("photoManifest", JSON.stringify(manifest));
    for (const item of photoItems) {
      if (item.kind === "new") formData.append("photos", item.file, item.file.name);
    }

    formData.set(
      "offerings",
      JSON.stringify(
        offeringRows.map((row) => ({
          label: row.label,
          roomType: row.roomType,
          monthlyPrice: row.monthlyPrice,
          availableSlots: row.availableSlots,
          capacity: row.capacity,
          sizeSqm: row.sizeSqm,
          hasAircon: row.hasAircon,
          privateBathroom: row.privateBathroom,
          imagePath: row.image.kind === "existing" ? row.image.path : null,
          image: {
            t:
              row.image.kind === "existing"
                ? "keep"
                : row.image.kind === "new"
                  ? "new"
                  : "none",
          },
        })),
      ),
    );
    for (const row of offeringRows) {
      if (row.image.kind === "new") {
        formData.append("offeringImages", row.image.file, row.image.file.name);
      }
    }

    setSubmitting(true);
    try {
      const result = initial
        ? await updateOwnerListing(initial.id, formData)
        : await createOwnerListing(formData);
      if (result?.error) {
        setError(result.error);
        toast.error(result.error);
        return;
      }
      if (result?.message) {
        toast.success(result.message);
      }
      if (initial) {
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle>{initial ? "Edit listing" : "Listing details"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleFormSubmit} className="space-y-6">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="Listing name"
              name="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Field
              label="Address"
              name="addressLine"
              required
              value={addressLine}
              onChange={(event) => setAddressLine(event.target.value)}
            />
          </div>
          <input type="hidden" name="latitude" value={latitude} />
          <input type="hidden" name="longitude" value={longitude} />
          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              placeholder="Describe the rooms, location, and student-friendly details."
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Field
              label="Phone"
              name="contactPhone"
              value={contactPhone}
              onChange={(event) => setContactPhone(event.target.value)}
            />
            <Field
              label="Facebook URL"
              name="contactFacebook"
              value={contactFacebook}
              onChange={(event) => setContactFacebook(event.target.value)}
            />
            <Field
              label="Email"
              name="contactEmail"
              type="email"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
            />
          </div>
          <ListingOfferingsEditor
            rows={offeringRows}
            onRowsChange={handleOfferingsChange}
          />

          <div className="max-w-sm space-y-2">
            <Field
              label="Walking minutes to campus gate"
              name="walkingMinutesToCampusGate"
              inputMode="numeric"
              value={walkingMinutes}
              onChange={(event) => {
                walkingMinutesEditVersionRef.current += 1;
                walkAbortRef.current?.abort();
                walkAbortRef.current = null;
                setEstimatingWalk(false);
                walkManualOverrideRef.current = event.target.value.trim().length > 0;
                setWalkingMinutes(event.target.value);
              }}
            />
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {estimatingWalk ? (
                <span className="inline-flex items-center gap-1">
                  <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
                  Estimating walk time from map pin…
                </span>
              ) : autoEstimatedWalk !== null ? (
                <span className="inline-flex items-center gap-1">
                  <Footprints className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Auto-estimate from pin: ~{autoEstimatedWalk} min
                </span>
              ) : (
                <span>Drop your map pin below to auto-estimate walking time.</span>
              )}
              {listingPoint && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 rounded-full px-2 text-xs"
                  onClick={() => {
                    walkManualOverrideRef.current = false;
                    estimateWalkTimeFromPoint(listingPoint, true);
                  }}
                >
                  <RotateCcw className="mr-1 h-3 w-3" aria-hidden="true" />
                  Use pin estimate
                </Button>
              )}
            </div>
          </div>

          <fieldset className="space-y-3 rounded-2xl border p-4">
            <legend className="px-1 text-sm font-semibold">Listing location</legend>
            <p className="text-xs text-muted-foreground">
              Tap the map to drop the <span className="font-medium text-foreground">blue</span> location
              pin on your boarding house. Walking time to the VSU Main Gate updates automatically.
            </p>
            <ListingLocationPicker
              location={listingPoint}
              onChange={(point) => {
                setLatitude(point.lat.toFixed(6));
                setLongitude(point.lng.toFixed(6));
                estimateWalkTimeFromPoint(point, false);
              }}
            />
          </fieldset>

          <ControlledCheckGroup
            title="Occupancy policy"
            items={OCCUPANCY_POLICY_OPTIONS}
            selected={occupancyPolicies}
            onToggle={(value, checked) =>
              toggleSetItem(setOccupancyPolicies, value, checked)
            }
          />

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Amenities and rules</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <ControlledCheck name="wifi" label="Wi-Fi" checked={wifi} onChange={setWifi} />
              <ControlledCheck
                name="cookingAllowed"
                label="Cooking allowed"
                checked={cookingAllowed}
                onChange={setCookingAllowed}
              />
              <ControlledCheck
                name="furnished"
                label="Furnished"
                checked={furnished}
                onChange={setFurnished}
              />
              <ControlledCheck
                name="airConditioning"
                label="Air-conditioning"
                checked={airConditioning}
                onChange={setAirConditioning}
              />
              <ControlledCheck
                name="laundryArea"
                label="Laundry area"
                checked={laundryArea}
                onChange={setLaundryArea}
              />
              <ControlledCheck
                name="dryingArea"
                label="Drying area"
                checked={dryingArea}
                onChange={setDryingArea}
              />
              <ControlledCheck
                name="parking"
                label="Parking"
                checked={parking}
                onChange={setParking}
              />
              <ControlledCheck
                name="studyArea"
                label="Study area"
                checked={studyArea}
                onChange={setStudyArea}
              />
              <ControlledCheck
                name="hasCurfew"
                label="Has curfew"
                checked={hasCurfew}
                onChange={setHasCurfew}
              />
              <ControlledCheck
                name="allowsVisitors"
                label="Allows visitors"
                checked={allowsVisitors}
                onChange={setAllowsVisitors}
              />
              <ControlledCheck
                name="allowsPets"
                label="Allows pets"
                checked={allowsPets}
                onChange={setAllowsPets}
              />
              <ControlledCheck
                name="smokingAllowed"
                label="Smoking allowed"
                checked={smokingAllowed}
                onChange={setSmokingAllowed}
              />
            </div>
          </fieldset>

          <ControlledCheckGroup
            title="Safety features"
            items={SAFETY_FEATURE_OPTIONS}
            selected={safetyFeatures}
            onToggle={(value, checked) =>
              toggleSetItem(setSafetyFeatures, value, checked)
            }
          />
          <ControlledCheckGroup
            title="Mobile signal"
            items={MOBILE_CARRIER_OPTIONS}
            selected={mobileCarriers}
            onToggle={(value, checked) =>
              toggleSetItem(setMobileCarriers, value, checked)
            }
          />

          <fieldset className="space-y-2" data-tour="owner-utilities">
            <legend className="text-sm font-semibold">Utilities & bathroom</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <ControlledCheck
                name="waterIncluded"
                label="Water included"
                checked={waterIncluded}
                onChange={setWaterIncluded}
              />
              <ControlledCheck
                name="electricityIncluded"
                label="Electricity included"
                checked={electricityIncluded}
                onChange={setElectricityIncluded}
              />
              <ControlledCheck
                name="privateBathroom"
                label="Private bathroom available"
                checked={privateBathroom}
                onChange={setPrivateBathroom}
              />
            </div>
          </fieldset>

          <fieldset className="space-y-2" data-tour="owner-movein">
            <legend className="text-sm font-semibold">Move-in terms</legend>
            <p className="text-xs text-muted-foreground">
              Common in the Philippines is 1 month advance plus 1 month deposit. Choose 0 months if none is required.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <MonthsSelect
                label="Advance (months)"
                name="advanceMonths"
                value={advanceMonths}
                onChange={setAdvanceMonths}
              />
              <MonthsSelect
                label="Deposit (months)"
                name="depositMonths"
                value={depositMonths}
                onChange={setDepositMonths}
              />
            </div>
          </fieldset>

          <div className="max-w-xs space-y-2">
            <Field
              label="Appliance fee (₱/month)"
              name="applianceFee"
              inputMode="numeric"
              value={applianceFee}
              onChange={(event) => setApplianceFee(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Monthly add-on per appliance a boarder brings (e.g. rice cooker, fan).
              Leave blank if you do not charge one.
            </p>
          </div>

          <Field
            label="Curfew time"
            name="curfewTime"
            placeholder="22:00"
            value={curfewTime}
            onChange={(event) => setCurfewTime(event.target.value)}
          />

          <ListingPhotoManager items={photoItems} onItemsChange={setPhotoItems} />

          <Button
            type="submit"
            className="w-full rounded-full md:w-auto"
            loading={submitting}
            disabled={submitting}
          >
            {initial
              ? submitting
                ? "Saving..."
                : "Save changes"
              : submitting
                ? "Saving..."
                : "Save draft listing"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Field(props: React.ComponentProps<typeof Input> & { label: string; name: string }) {
  const { label, name, ...inputProps } = props;
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} {...inputProps} />
    </div>
  );
}

function ControlledCheck({
  name,
  label,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 text-sm">
      <Checkbox
        name={name}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
      />
      {label}
    </label>
  );
}

function MonthsSelect({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select
        id={name}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {MOVE_IN_MONTH_OPTIONS.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  );
}

function ControlledCheckGroup({
  title,
  items,
  selected,
  onToggle,
}: {
  title: string;
  items: Array<[string, string]>;
  selected: Set<string>;
  onToggle: (value: string, checked: boolean) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">{title}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map(([value, label]) => (
          <label
            key={value}
            className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 text-sm"
          >
            <Checkbox
              checked={selected.has(value)}
              onCheckedChange={(checked) => onToggle(value, checked === true)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
