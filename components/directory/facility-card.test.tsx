import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import type { Facility } from "@/lib/types/facility";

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

mock.module("@/components/ui/image-zoom-dialog", {
  namedExports: {
    ImageZoomDialog({ open, alt }: { open: boolean; alt: string }) {
      return open ? createElement("div", { "data-zoom": alt }) : null;
    },
  },
});

const facilityFixture: Facility = {
  id: "fac-cet",
  slug: "college-of-engineering-and-technology",
  name: "College of Engineering and Technology",
  code: "CET",
  category: "academic",
  description: "Engineering classrooms and labs.",
  coordinates: { lat: 10.746, lng: 124.794 },
  imageUrl: "https://example.test/cet.jpg",
  hasRooms: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("FacilityCard renders without nested interactive elements inside role=button and wires stretched-link & z-10 actions", async (t) => {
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
  const { FacilityCard } = await import("./facility-card");
  const mount = document.querySelector("main");
  assert.ok(mount);
  const root = createRoot(mount);

  const clickedFacilities: string[] = [];
  const mapFacilities: string[] = [];
  const clickedRooms: string[] = [];

  try {
    await act(async () => {
      root.render(
        createElement(FacilityCard, {
          facility: facilityFixture,
          matchedRooms: [{ id: "room-1", roomCode: "CET-101", name: "Lab 1" }],
          onClick: (f) => clickedFacilities.push(f.id),
          onViewOnMap: (f) => mapFacilities.push(f.id),
          onRoomClick: (f, code) => clickedRooms.push(`${f.id}:${code}`),
        }),
      );
    });

    // No nested interactive controls inside any role="button" or <button>
    assert.equal(mount.querySelectorAll('[role="button"]').length, 0);
    for (const btn of mount.querySelectorAll("button")) {
      assert.equal(
        btn.querySelectorAll("button, a[href], [role='button']").length,
        0,
        "Button must not wrap another interactive element",
      );
    }

    const titleBtn = mount.querySelector<HTMLButtonElement>("h3 button");
    assert.ok(titleBtn, "Expected primary facility title button inside h3");
    assert.match(titleBtn.className, /\bafter:absolute\b/);
    assert.match(titleBtn.className, /\bafter:inset-0\b/);

    const zoomBtn = mount.querySelector<HTMLButtonElement>('button[title="Click to zoom"]');
    assert.ok(zoomBtn);
    assert.match(zoomBtn.className, /\brelative\b/);
    assert.match(zoomBtn.className, /\bz-10\b/);

    const roomBtn = mount.querySelector<HTMLButtonElement>('button[title="CET-101 — Lab 1"]');
    assert.ok(roomBtn);
    assert.match(roomBtn.className, /\brelative\b/);
    assert.match(roomBtn.className, /\bz-10\b/);

    const mapBtn = mount.querySelector<HTMLButtonElement>(
      'button[aria-label="View College of Engineering and Technology on map"]',
    );
    assert.ok(mapBtn);
    assert.match(mapBtn.className, /\brelative\b/);
    assert.match(mapBtn.className, /\bz-10\b/);

    await act(async () => {
      titleBtn.click();
    });
    assert.deepEqual(clickedFacilities, ["fac-cet"]);

    await act(async () => {
      roomBtn.click();
      mapBtn.click();
    });
    assert.deepEqual(clickedRooms, ["fac-cet:CET-101"]);
    assert.deepEqual(mapFacilities, ["fac-cet"]);
    assert.deepEqual(clickedFacilities, ["fac-cet"]);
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
