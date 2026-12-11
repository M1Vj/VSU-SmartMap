import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import type { Event as CalendarEvent } from "@/lib/types/events";

function DetailsBoundary({ open, event }: { open: boolean; event: CalendarEvent | null }) {
  return open ? createElement("output", { "data-detail": "event" }, event?.id) : null;
}

mock.module("react-big-calendar/lib/css/react-big-calendar.css", { defaultExport: {} });
mock.module("@/components/events/event-details-dialog", { namedExports: {
  EventDetailsDialog: DetailsBoundary,
} });

test("day view preserves date navigation and uses the latest event list for keyboard selection", async (t) => {
  const require = createRequire(__filename);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { pretendToBeVisual: boolean }) => {
      window: Window & typeof globalThis;
    };
  };
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  t.after(() => dom.window.close());
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "HTMLFormElement", "DocumentFragment", "MutationObserver", "Node", "NodeFilter"] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "getComputedStyle", { value: dom.window.getComputedStyle.bind(dom.window), configurable: true });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2027, 3, 10, 12) });

  const { createRoot } = await import("react-dom/client");
  const { EventCalendar } = await import("./event-calendar");
  const mount = document.querySelector("main");
  assert(mount);
  const root = createRoot(mount);
  function event(id: string, day: number): CalendarEvent {
    return {
      id, title: id, description: null, category: "academic",
      startTime: new Date(2027, 3, day, 9).toISOString(),
      endTime: new Date(2027, 3, day, 10).toISOString(),
      locationText: null, locationId: null, imageUrl: null, createdAt: "", updatedAt: "",
    };
  }
  const today = event("Today’s event", 10);
  const old = event("Tomorrow’s old event", 11);
  const replacement = event("Tomorrow’s updated event", 11);
  const initial = [today, old];
  const render = (events: CalendarEvent[]) => root.render(createElement(EventCalendar, { events }));
  const dayEvents = () => [...mount.querySelectorAll<HTMLElement>('[role="button"][title]')];
  function assertOnly(expected: CalendarEvent) {
    const items = dayEvents();
    assert.equal(items.length, 1);
    assert.equal(items[0].title.split("\n")[0], expected.title);
    return items[0];
  }

  try {
    await act(async () => render(initial));
    assertOnly(today);
    await act(async () => render(initial));
    assertOnly(today);
    const next = mount.querySelector("button:has(.lucide-chevron-right)");
    assert(next);
    await act(async () => (next as HTMLButtonElement).click());
    assertOnly(old);

    await act(async () => render([today, replacement]));
    const current = assertOnly(replacement);
    await act(async () => {
      current.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    assert.equal(mount.querySelector("output[data-detail=event]")?.textContent, replacement.id);
  } finally {
    await act(async () => root.unmount());
  }
});

test("getHorizontalDayTimelineBounds aligns strictly to Asia/Manila day bounds across UTC date boundaries", async () => {
  const { getHorizontalDayTimelineBounds } = await import("./event-calendar");

  // 2026-11-27T15:59:59.000Z is 2026-11-27 23:59:59+08:00 (still Nov 27 in Manila)
  const lateManilaNov27 = getHorizontalDayTimelineBounds(new Date("2026-11-27T15:59:59.000Z"));
  assert.equal(lateManilaNov27.dayStart.toISOString(), "2026-11-26T16:00:00.000Z");
  assert.equal(lateManilaNov27.dayEnd.toISOString(), "2026-11-27T16:00:00.000Z");
  assert.equal(
    lateManilaNov27.dayEnd.getTime() - lateManilaNov27.dayStart.getTime(),
    24 * 60 * 60 * 1000,
  );

  // 2026-11-27T16:30:00.000Z is 2026-11-28 00:30:00+08:00 (already Nov 28 in Manila, still Nov 27 in UTC)
  const earlyManilaNov28 = getHorizontalDayTimelineBounds(new Date("2026-11-27T16:30:00.000Z"));
  assert.equal(earlyManilaNov28.dayStart.toISOString(), "2026-11-27T16:00:00.000Z");
  assert.equal(earlyManilaNov28.dayEnd.toISOString(), "2026-11-28T16:00:00.000Z");
  assert.equal(
    earlyManilaNov28.dayEnd.getTime() - earlyManilaNov28.dayStart.getTime(),
    24 * 60 * 60 * 1000,
  );
});
