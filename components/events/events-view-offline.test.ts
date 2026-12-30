import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createContext, createElement, useContext, type ReactNode } from "react";
import type { Event } from "@/lib/types/events";

const renderChildren = ({ children }: { children?: ReactNode }) =>
  createElement("div", null, children);
const empty = () => null;
let serverFixture: Event[] = [];
let serverError: { message: string } | null = null;
const ActiveTab = createContext("calendar");

for (const [moduleName, namedExports] of Object.entries({
  "lucide-react": { LayoutList: empty, Calendar: empty },
  "@/lib/actions/events": { getEventsCached: async () => ({ data: serverFixture, error: serverError }) },
  "@/components/retry-button": { RetryButton: () => createElement("button", { type: "button" }, "Try Again") },
  "@/components/events/suggest-event-dialog": { SuggestEventDialog: empty },
  "@/components/events/event-filters": { EventFilters: () => createElement("div", { "data-event-filters": true }) },
  "@/components/events/event-card": {
    EventCard: ({ event }: { event: Event }) =>
      createElement("button", { "data-list-event": event.id }, event.title),
  },
  "@/components/events/event-calendar": {
    EventCalendar: ({ events }: { events: Event[] }) =>
      createElement(
        "div",
        { "data-calendar-events": events.map((event) => event.id).join(",") },
        events.map((event) =>
          createElement("button", { key: event.id, "data-calendar-event": event.id }, event.title),
        ),
      ),
  },
  "@/components/ui/tabs": {
    Tabs: ({ value, children }: { value: string; children: ReactNode }) =>
      createElement(ActiveTab.Provider, { value }, children),
    TabsContent: ({ value, children, ...rest }: {
      value: string;
      children: ReactNode;
      "data-events-results"?: boolean;
    }) => createElement("div", { ...rest, "data-test-panel": value }, children),
    TabsList: renderChildren,
    TabsTrigger: ({ value, children, ...rest }: {
      value: string;
      children: ReactNode;
      "data-events-view-tab"?: boolean;
    }) => {
      const active = useContext(ActiveTab);
      return createElement("button", { ...rest, role: "tab", "aria-selected": active === value }, children);
    },
  },
})) {
  mock.module(moduleName, { namedExports });
}

const req = createRequire(__filename);
const { JSDOM } = req("jsdom") as {
  JSDOM: new (html: string) => { window: Window & typeof globalThis };
};

const makeEvent = (id: string, endTime: string): Event => ({
  id,
  title: id,
  description: null,
  startTime: "2030-01-02T01:00:00Z",
  endTime,
  locationText: null,
  locationId: null,
  category: "academic",
  imageUrl: null,
  createdAt: "2030-01-01T01:00:00Z",
  updatedAt: "2030-01-01T01:00:00Z",
});

test("Upcoming events expire without new props and stop watching outside Upcoming", async (t) => {
  const dom = new JSDOM("<main id='app'></main>");
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const descriptors = Object.keys(globals).map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key),
  );
  Object.entries(globals).forEach(([key, value]) => {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  });
  t.after(() => {
    Object.keys(globals).forEach((key, index) => {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
    dom.window.close();
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-02T02:00:00Z") });
  const ticks = new Map<number, () => void>();
  let nextTimer = 0;
  t.mock.method(dom.window, "setInterval", (callback: TimerHandler, delay?: number) => {
    assert.equal(typeof callback, "function");
    assert.equal(delay, 60_000);
    const id = ++nextTimer;
    ticks.set(id, () => { if (typeof callback === "function") callback(); });
    return id;
  });
  t.mock.method(dom.window, "clearInterval", (id?: number) => {
    if (id !== undefined) ticks.delete(id);
  });

  const [{ createRoot }, { renderToString }, { EventsView }] = await Promise.all([
    import("react-dom/client"),
    import("react-dom/server"),
    import("./events-view"),
  ]);
  const container = document.getElementById("app")!;
  const root = createRoot(container);
  const events = [
    makeEvent("ends-soon", "2030-01-02T02:01:00Z"),
    makeEvent("still-upcoming", "2030-01-02T03:00:00Z"),
  ];
  const render = (timeframe: "upcoming" | "today" | "week" | "past") =>
    act(async () => { root.render(createElement(EventsView, { events, timeframe })); });
  const count = () => container.querySelector("h2")?.textContent?.trim();
  const calendarItems = () => container.querySelector("[data-calendar-events]")
    ?.getAttribute("data-calendar-events");
  const listItems = () => [...container.querySelectorAll("[data-list-event]")]
    .map((element) => element.getAttribute("data-list-event"));

  try {
    const initialHtml = renderToString(createElement(EventsView, { events }));
    await render("upcoming");
    assert.equal(count(), "2 Events Found");
    const expiring = container.querySelector<HTMLButtonElement>('[data-calendar-event="ends-soon"]')!;
    expiring.focus();
    assert.ok(document.activeElement === expiring);
    t.mock.timers.setTime(Date.parse("2030-01-02T02:02:00Z"));
    await act(async () => { for (const tick of ticks.values()) tick(); });
    assert.equal(count(), "1 Event Found");
    assert.equal(renderToString(createElement(EventsView, { events })), initialHtml);
    assert.deepEqual(listItems(), ["still-upcoming"]);
    assert.equal(calendarItems(), "still-upcoming");
    assert.ok(!expiring.isConnected);
    assert.ok(document.activeElement === container.querySelector('[role="tab"][aria-selected="true"]'));
    assert.equal(ticks.size, 1);

    for (const timeframe of ["today", "week", "past"] as const) {
      await render(timeframe);
      assert.equal(ticks.size, 0);
      assert.equal(count(), "2 Events Found");
      assert.deepEqual(listItems(), ["ends-soon", "still-upcoming"]);
      assert.equal(calendarItems(), "ends-soon,still-upcoming");
    }
    await render("upcoming");
    assert.equal(count(), "1 Event Found");
    assert.equal(ticks.size, 1);
  } finally {
    await act(async () => { root.unmount(); });
  }
  assert.equal(ticks.size, 0);
});

test("the server excludes an ended cached event before rendering Upcoming", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-02T02:02:00Z") });
  serverFixture = [
    makeEvent("expires-in-cache", "2030-01-02T02:01:00Z"),
    makeEvent("still-upcoming", "2030-01-02T03:00:00Z"),
  ];
  t.after(() => { serverFixture = []; serverError = null; });
  const [{ default: EventsPage }, { renderToString }] = await Promise.all([
    import("../../app/(student)/events/page"),
    import("react-dom/server"),
  ]);
  const markup = renderToString(await EventsPage({ searchParams: Promise.resolve({}) }));
  assert.match(markup.replaceAll("<!-- -->", ""), /1 Event Found/);
  assert.doesNotMatch(markup, /expires-in-cache/);
  assert.match(markup, /still-upcoming/);
});

test("event fetch failures keep filters and hide raw internal diagnostics", async () => {
  serverError = { message: "INTERNAL supabase credentials and stack details" };
  const [{ default: EventsPage }, { renderToString }] = await Promise.all([
    import("../../app/(student)/events/page"),
    import("react-dom/server"),
  ]);
  const markup = renderToString(await EventsPage({ searchParams: Promise.resolve({ timeframe: "week" }) }));
  assert.match(markup, /Events are temporarily unavailable/);
  assert.match(markup, /Your filters are still available/);
  assert.match(markup, /Try Again/);
  assert.match(markup, /data-event-filters/);
  assert.doesNotMatch(markup, /INTERNAL|supabase credentials|stack details/);
  assert.doesNotMatch(markup, /Events Found|No events scheduled/);
});

test("successful event fetch renders the event view and no recovery alert", async () => {
  serverError = null;
  serverFixture = [makeEvent("healthy-event", "2030-01-03T03:00:00Z")];
  const [{ default: EventsPage }, { renderToString }] = await Promise.all([
    import("../../app/(student)/events/page"),
    import("react-dom/server"),
  ]);
  const markup = renderToString(await EventsPage({ searchParams: Promise.resolve({}) }));
  assert.match(markup, /healthy-event/);
  assert.match(markup, /1(?:<!-- -->)?\s*(?:<!-- -->)?Event(?:<!-- -->)?\s*Found/);
  assert.doesNotMatch(markup, /Events are temporarily unavailable/);
});
