import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";

type DeferredEstimate = {
  signal?: AbortSignal;
  resolve: (value: { minutes: number; meters: number; approximate: boolean }) => void;
};

let pendingEstimates: DeferredEstimate[] = [];
let latestPickerOnChange: ((point: { lat: number; lng: number }) => void) | undefined;

mock.module("next/navigation", {
  namedExports: {
    useRouter: () => ({ push() {}, refresh() {} }),
  },
});

mock.module("next/dynamic", {
  defaultExport: () =>
    function MockListingLocationPicker({
      onChange,
    }: {
      location: { lat: number; lng: number } | null;
      onChange: (point: { lat: number; lng: number }) => void;
    }) {
      latestPickerOnChange = onChange;
      return createElement("div", { "data-testid": "mock-location-picker" });
    },
});

mock.module("@/app/owner/actions", {
  namedExports: {
    async createOwnerListing() {
      return { message: "Created" };
    },
    async updateOwnerListing() {
      return { message: "Updated" };
    },
  },
});

mock.module("@/lib/boarding-houses/route-distance", {
  namedExports: {
    getWalkEstimate(
      _from: { lat: number; lng: number },
      _to: { lat: number; lng: number },
      signal?: AbortSignal,
    ) {
      return new Promise<{ minutes: number; meters: number; approximate: boolean }>(
        (resolve) => {
          pendingEstimates.push({ signal, resolve });
        },
      );
    },
  },
});

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}

async function withMountedOwnerListingForm(
  run: (ctx: { mount: HTMLElement }) => Promise<void>,
) {
  pendingEstimates = [];
  latestPickerOnChange = undefined;

  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const globals = [
    "window",
    "document",
    "navigator",
    "Element",
    "HTMLElement",
    "HTMLInputElement",
    "Event",
    "DocumentFragment",
    "MutationObserver",
    "Node",
    "NodeFilter",
    "getComputedStyle",
    "ResizeObserver",
  ] as const;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of globals) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value:
        key === "ResizeObserver"
          ? class ResizeObserver {
              observe() {}
              unobserve() {}
              disconnect() {}
            }
          : dom.window[key],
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
  const { OwnerListingForm } = await import("./owner-listing-form");
  const mount = document.getElementById("root");
  assert.ok(mount);
  const root = createRoot(mount);

  const initial = {
    id: "listing-1",
    name: "Green Gate Residence",
    addressLine: "Pangasugan, Baybay City",
    latitude: 10.7465,
    longitude: 124.7932,
    description: "Near VSU gate.",
    contactPhone: null,
    contactFacebook: null,
    contactEmail: null,
    walkingMinutesToCampusGate: 8,
    occupancyPolicies: [],
    offerings: [],
    wifi: true,
    waterIncluded: false,
    electricityIncluded: false,
    privateBathroom: false,
    advanceMonths: 1,
    depositMonths: 1,
    cookingAllowed: false,
    furnished: false,
    airConditioning: false,
    laundryArea: false,
    dryingArea: false,
    parking: false,
    studyArea: false,
    safetyFeatures: [],
    applianceFee: null,
    mobileCarriers: [],
    hasCurfew: false,
    allowsVisitors: false,
    allowsPets: false,
    smokingAllowed: false,
    curfewTime: null,
    photos: [],
  };

  try {
    await act(async () => {
      root.render(createElement(OwnerListingForm, { initial }));
    });
    await run({ mount });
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
}

test("Use pin estimate aborts and never overwrites a later manual walking-minutes edit or clear", async () => {
  await withMountedOwnerListingForm(async ({ mount }) => {
    const input = mount.querySelector<HTMLInputElement>(
      'input[name="walkingMinutesToCampusGate"]',
    );
    assert.ok(input);
    assert.equal(input.value, "8");

    const usePinButton = Array.from(mount.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Use pin estimate"),
    );
    assert.ok(usePinButton, "Expected 'Use pin estimate' button");

    // 1. Click "Use pin estimate", then manually type "19" while the route request is still in flight
    await act(async () => {
      usePinButton.click();
    });
    assert.equal(pendingEstimates.length, 1);
    const firstEstimate = pendingEstimates[0]!;
    assert.equal(firstEstimate.signal?.aborted, false);
    assert.match(mount.textContent ?? "", /Estimating walk time from map pin/);

    await act(async () => {
      setNativeInputValue(input, "19");
    });
    assert.equal(input.value, "19");
    assert.equal(firstEstimate.signal?.aborted, true);
    assert.doesNotMatch(mount.textContent ?? "", /Estimating walk time from map pin/);

    // Even if the stale async estimate still resolves, it must NOT overwrite "19"
    await act(async () => {
      firstEstimate.resolve({ minutes: 7, meters: 560, approximate: false });
      await Promise.resolve();
    });
    assert.equal(input.value, "19");

    // 2. Click "Use pin estimate", then clear input to "" while in flight -> stale reply must NOT refill it
    await act(async () => {
      usePinButton.click();
    });
    assert.equal(pendingEstimates.length, 2);
    const secondEstimate = pendingEstimates[1]!;

    await act(async () => {
      setNativeInputValue(input, "");
    });
    assert.equal(input.value, "");
    assert.equal(secondEstimate.signal?.aborted, true);

    await act(async () => {
      secondEstimate.resolve({ minutes: 9, meters: 720, approximate: false });
      await Promise.resolve();
    });
    assert.equal(input.value, "");

    // 3. Click "Use pin estimate" without editing -> resolved estimate applies cleanly
    await act(async () => {
      usePinButton.click();
    });
    assert.equal(pendingEstimates.length, 3);
    const thirdEstimate = pendingEstimates[2]!;
    assert.equal(thirdEstimate.signal?.aborted, false);

    await act(async () => {
      thirdEstimate.resolve({ minutes: 11.4, meters: 912, approximate: false });
      await Promise.resolve();
    });
    assert.equal(input.value, "11");
    assert.match(mount.textContent ?? "", /Auto-estimate from pin: ~11 min/);

    // 4. Moving the map pin kicks off an estimate; typing a manual edit mid-flight discards it
    assert.ok(latestPickerOnChange, "Expected mocked location picker onChange handler");
    await act(async () => {
      latestPickerOnChange?.({ lat: 10.748, lng: 124.791 });
    });
    assert.equal(pendingEstimates.length, 4);
    const pinEstimate = pendingEstimates[3]!;

    await act(async () => {
      setNativeInputValue(input, "22");
    });
    assert.equal(pinEstimate.signal?.aborted, true);

    await act(async () => {
      pinEstimate.resolve({ minutes: 6, meters: 480, approximate: false });
      await Promise.resolve();
    });
    assert.equal(input.value, "22");
  });
});
