import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import type { ScheduleCourse } from "@/lib/schedule/types";
import type { Facility } from "@/lib/types/facility";

const html = (tag: string) =>
  function StubElement({ variant, size, ...props }: Record<string, unknown>) {
    void variant;
    void size;
    return createElement(tag, props);
  };
const hidden = () => null;
const navigated: Facility[] = [];

const req = createRequire(__filename);
for (const [name, namedExports] of Object.entries({
  "lucide-react": { Clock: hidden, MapPin: hidden, Navigation: hidden },
  "@/components/ui/badge": { Badge: html("span") },
  "@/components/ui/button": { Button: html("button") },
  "@/components/ui/card": { Card: html("section"), CardContent: html("div") },
  "@/lib/context/app-context": {
    useApp: () => ({
      startFacilityNavigation: (facility: Facility) => navigated.push(facility),
    }),
  },
})) {
  const target = name.startsWith(".") || name.startsWith("@/")
    ? name
    : req.resolve(name);
  mock.module(target, { namedExports });
}

const { JSDOM } = req("jsdom") as {
  JSDOM: new (
    html: string,
    options: { url: string },
  ) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<main id='app'></main>", { url: "http://localhost/" });
for (const k of ["window", "document", "navigator", "HTMLElement", "Event"] as const) {
  Object.defineProperty(globalThis, k, {
    configurable: true,
    value: k === "window" ? dom.window : dom.window[k],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});

const sampleFacility: Facility = {
  id: "123e4567-e89b-42d3-a456-426614174010",
  name: "Department of Computer Science",
  code: "DCS",
  category: "academic",
  description: "CS Building",
  slug: "dcs",
  coordinates: { lat: 10.74, lng: 124.79 },
  hasRooms: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("NextClassCard triggers 1-tap Walk there via useApp().startFacilityNavigation and renders TBA classes", async (t) => {
  t.after(() => dom.window.close());
  const { createRoot } = await import("react-dom/client");
  const { NextClassCard } = await import("./next-class-card");

  const locatedCourse: ScheduleCourse = {
    id: "123e4567-e89b-42d3-a456-426614174000",
    code: "CS101",
    title: "Intro to CS",
    color: "blue",
    meetings: [
      {
        id: "123e4567-e89b-42d3-a456-426614174001",
        days: [1, 2, 3, 4, 5, 6, 7],
        startMinute: 480,
        endMinute: 540,
        facilityId: sampleFacility.id,
        locationLabel: "Department of Computer Science · Room 101",
      },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const tbaCourse: ScheduleCourse = {
    ...locatedCourse,
    id: "123e4567-e89b-42d3-a456-426614174002",
    code: "PE101",
    title: "Physical Education",
    meetings: [
      {
        id: "123e4567-e89b-42d3-a456-426614174003",
        days: [1, 2, 3, 4, 5, 6, 7],
        startMinute: 480,
        endMinute: 540,
        locationLabel: "TBA",
      },
    ],
  };

  const root = createRoot(document.getElementById("app")!);
  try {
    navigated.length = 0;
    await act(async () =>
      root.render(
        createElement(NextClassCard, {
          courses: [locatedCourse],
          facilitiesById: new Map([[sampleFacility.id, sampleFacility]]),
          knownFacilityIds: new Set([sampleFacility.id]),
          onOpenOnMap: () => {},
        }),
      ),
    );
    const walkButton = [...document.querySelectorAll("button")].find(
      (btn) => btn.textContent?.includes("Walk there"),
    );
    assert(walkButton, "Walk there button should render for known facility");
    await act(async () => walkButton.click());
    assert.equal(navigated.length, 1);
    assert.equal(navigated[0]?.id, sampleFacility.id);

    // TBA-only schedule renders upcoming class with Room TBA instead of Nothing scheduled yet
    await act(async () =>
      root.render(
        createElement(NextClassCard, {
          courses: [tbaCourse],
          facilitiesById: new Map<string, Facility>(),
          knownFacilityIds: new Set<string>(),
          onOpenOnMap: () => {},
        }),
      ),
    );
    assert.match(document.body.textContent ?? "", /PE101/);
    assert.match(document.body.textContent ?? "", /Room TBA/);
    assert.doesNotMatch(document.body.textContent ?? "", /Nothing scheduled yet/);
  } finally {
    await act(async () => root.unmount());
  }
});
