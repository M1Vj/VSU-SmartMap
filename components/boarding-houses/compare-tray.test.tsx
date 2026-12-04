import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import type { BoardingHouseSummary } from "@/lib/boarding-houses/types";

mock.module("next/image", {
  defaultExport: function MockImage({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) {
    return createElement("img", { src, alt, className });
  },
});

const listingFixture: BoardingHouseSummary = {
  id: "bh-1",
  slug: "green-gate",
  name: "Green Gate Residence",
  status: "published",
  verificationStatus: "verified",
  addressLine: "Pangasugan Road",
  coordinates: { lat: 10.745, lng: 124.792 },
  thumbnailUrl: null,
  coverPhotoBucket: null,
  coverPhotoPath: null,
  priceMin: 2500,
  priceMax: 3200,
  priceChangedAt: null,
  availableSlots: 3,
  roomTypes: ["bedspace"],
  occupancyPolicies: ["female_only"],
  amenities: {
    wifi: true,
    cookingAllowed: false,
    furnished: true,
    airConditioning: true,
    laundryArea: false,
    dryingArea: true,
    parking: false,
    studyArea: true,
  },
  rules: {
    hasCurfew: true,
    curfewTime: "21:00",
    allowsVisitors: false,
    allowsPets: false,
    smokingAllowed: false,
  },
  walkingMinutesToCampusGate: 7,
  ownerDisplayName: "Maria Santos",
  averageRating: 4.5,
  reviewCount: 4,
  waterIncluded: true,
  electricityIncluded: false,
  privateBathroom: false,
  advanceMonths: 1,
  depositMonths: 1,
  safetyFeatures: ["cctv"],
  applianceFee: null,
  mobileCarriers: ["globe"],
  publishedAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("CompareTray offsets above mobile bottom nav using --student-mobile-nav-height and wires remove/clear actions", async () => {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const globals = [
    "window",
    "document",
    "navigator",
    "Element",
    "HTMLElement",
    "DocumentFragment",
    "MutationObserver",
    "Node",
    "NodeFilter",
  ] as const;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of globals) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  const previousAct = Object.getOwnPropertyDescriptor(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
  );
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });

  const { createRoot } = await import("react-dom/client");
  const { CompareTray } = await import("./compare-tray");
  const mount = document.querySelector("main");
  assert.ok(mount);
  const root = createRoot(mount);

  const removed: string[] = [];
  let cleared = 0;

  try {
    await act(async () => {
      root.render(
        createElement(CompareTray, {
          listings: [listingFixture],
          estimates: new Map(),
          referenceLabel: "VSU Main Gate",
          onRemove: (id) => removed.push(id),
          onClear: () => {
            cleared += 1;
          },
        }),
      );
    });

    const region = mount.querySelector<HTMLElement>(
      '[role="region"][aria-label="Boarding house comparison tray"]',
    );
    assert.ok(region, "Expected comparison tray region");
    assert.match(
      region.className,
      /bottom-\[calc\(var\(--student-mobile-nav-height\)\+env\(safe-area-inset-bottom,0px\)\+0\.5rem\)\]/,
    );
    assert.match(region.className, /\bmd:bottom-3\b/);

    const removeBtn = mount.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Green Gate Residence from compare"]',
    );
    assert.ok(removeBtn);
    await act(async () => {
      removeBtn.click();
    });
    assert.deepEqual(removed, ["bh-1"]);

    const clearBtn = [...mount.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Clear"),
    );
    assert.ok(clearBtn);
    await act(async () => {
      clearBtn.click();
    });
    assert.equal(cleared, 1);
  } finally {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    for (const [key, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    if (previousAct) {
      Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousAct);
    } else {
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  }
});
