import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock, type TestContext } from "node:test";
import { act, type ReactNode } from "react";

const saved = [{ id: "library", name: "Saved Library", category: "library",
  coordinates: { lat: 10.7445, lng: 124.796 } }];
const updated = [{ ...saved[0], name: "Renamed Library" }];
const graph = {
  nodes: [{ id: "a", ...saved[0].coordinates }, { id: "b", lat: 10.745, lng: 124.797 }],
  edges: [{ id: "saved-path", source_id: "a", target_id: "b" }],
};
const failure = { data: null, error: new Error("private query details") };
const success = (data: unknown) => ({ data, error: null });
const empty = () => null;
const context = { selectedCategories: ["library"], debouncedQuery: "", defaultTransportMode: "walking" };
let cached: typeof saved | null;
let cachedGraph: typeof graph | null;
let facilities: () => Promise<unknown>;
let edges: () => Promise<unknown>;
const saveFacilities = mock.fn(async () => {});
const saveGraph = mock.fn(async () => {});

mock.module("next/dynamic", {
  defaultExport: () => function Layer({ edges }: { edges?: typeof graph.edges }) {
    return edges ? <span data-path={edges[0].id} /> : null;
  },
});
for (const [name, namedExports] of Object.entries({
  "next/navigation": { useSearchParams: () => new URLSearchParams() },
  "@/lib/context/app-context": { useApp: () => context },
  "@/lib/cache/facilities-cache": { getCachedFacilities: async () => cached, setCachedFacilities: saveFacilities },
  "@/lib/cache/navigation-cache": { getCachedNavigationGraph: async () => cachedGraph, setCachedNavigationGraph: saveGraph },
  "@/lib/supabase/queries/facilities": { getFacilitiesLite: () => facilities() },
  "@/lib/supabase/queries/navigation": { getMapNodes: async () => success(graph.nodes), getMapEdges: () => edges() },
  "@/lib/supabase/queries/rooms": { searchRooms: empty },
  "@/components/map/navigation-layer": { NavigationLayer: empty },
  "@/components/map/manual-start-pin": { ManualStartPin: empty },
  "@/hooks/use-geolocation": { useGeolocation: () => ({}) },
  "@/hooks/use-navigation-persistence": { useNavigationPersistence: () => ({}) },
  "@/components/map/map-container": { MapContainerClient: ({ children }: { children: ReactNode }) => children },
  "@/components/map/map-search-panel": { MapSearchPanel: ({ items }: { items: typeof saved }) =>
    <button>{items[0]?.name}</button> },
  "@/components/map/category-filters": { CategoryFilters: empty },
  "@/components/directory": { DirectoryContainer: ({ facilities }: { facilities: typeof saved }) =>
    <button>{facilities[0]?.name}</button> },
})) {
  mock.module(name, { namedExports });
}

async function mount(t: TestContext, page: "map" | "directory", offline = false) {
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (html: string) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<main></main>");
  if (offline) Object.defineProperty(dom.window.navigator, "onLine", { value: false });
  const globals = { window: dom.window, document: dom.window.document,
    navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  const { createRoot } = await import("react-dom/client");
  const { default: Page } = page === "map" ? await import("./page") : await import("./directory/page");
  const container = document.querySelector("main")!;
  const root = createRoot(container);
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  await act(async () => root.render(<Page />));
  return container;
}

test.beforeEach(() => {
  cached = saved;
  cachedGraph = graph;
  facilities = async () => failure;
  edges = async () => success(graph.edges);
  saveFacilities.mock.resetCalls();
  saveGraph.mock.resetCalls();
});

for (const page of ["map", "directory"] as const) {
  test(`${page} keeps saved facilities accessible and warns only after refresh fails`, async (t) => {
    const request = Promise.withResolvers<unknown>();
    facilities = () => request.promise;
    const view = await mount(t, page);
    assert.match(view.textContent, /Saved Library/);
    assert.doesNotMatch(view.textContent, /outdated|out of date/i);
    await act(async () => request.resolve(failure));
    assert.match(view.textContent, /Saved Library/);
    assert.match(view.querySelector('[role="status"]')?.textContent ?? "", /saved facilities may be out of date/i);
    assert.doesNotMatch(view.textContent, /private query|saved routes|unavailable/i);
    assert.equal(saveFacilities.mock.callCount(), 0);
  });
}

test("map keeps usable saved directions when refreshing edges fails", async (t) => {
  facilities = async () => success(updated);
  edges = async () => failure;
  const view = await mount(t, "map");
  assert.ok(view.querySelector('[data-path="saved-path"]'));
  assert.match(view.textContent, /Renamed Library/);
  assert.match(view.textContent, /saved routes may be out of date/i);
  assert.doesNotMatch(view.textContent, /saved facilities|unavailable/i);
  assert.equal(saveGraph.mock.callCount(), 0);
});

test("offline map keeps cached directions when facilities are not cached", async (t) => {
  cached = null;
  const view = await mount(t, "map", true);
  const alert = view.querySelector('[role="alert"]');
  assert.match(alert?.textContent ?? "", /Facilities are not cached/i);
  assert.equal(alert?.parentElement?.classList.contains("inset-0"), false);

  assert.ok(view.querySelector('[data-path="saved-path"]'));
  assert.match(view.querySelector('[data-map-refresh-status]')?.textContent ?? "", /saved routes may be out of date/i);
});

test("offline map without either cache shows the map error and no saved routes", async (t) => {
  cached = null;
  cachedGraph = null;
  const view = await mount(t, "map", true);
  assert.match(view.querySelector('[role="alert"]')?.textContent ?? "", /Map data has not been cached/i);
  assert.doesNotMatch(view.textContent, /saved routes/i);
  assert.equal(view.querySelector("[data-path]"), null);
});

test("map settles and retries after the facilities request rejects", async (t) => {
  cached = null;
  cachedGraph = null;
  facilities = async () => {
    throw new Error("network unavailable");
  };
  const view = await mount(t, "map");

  assert.match(view.querySelector('[role="alert"]')?.textContent ?? "", /Unable to load map data/i);
  const retry = [...view.querySelectorAll("button")].find((button) => /try again/i.test(button.textContent ?? ""));
  assert.ok(retry);

  facilities = async () => success(updated);
  await act(async () => retry.click());

  assert.match(view.textContent, /Renamed Library/);
  assert.doesNotMatch(view.textContent, /Unable to load map data/i);
});

test("directory exposes an accessible retry control after an uncached failure", async (t) => {
  cached = null;
  facilities = async () => failure;
  const view = await mount(t, "directory");

  const alert = view.querySelector('[role="alert"]');
  assert.match(alert?.textContent ?? "", /Failed to load facilities/i);
  const retry = [...view.querySelectorAll("button")].find((button) => /try again/i.test(button.textContent ?? ""));
  assert.ok(retry);
  assert.equal(retry?.getAttribute("type"), "button");

  facilities = async () => success(updated);
  await act(async () => retry.click());

  assert.match(view.textContent, /Renamed Library/);
  assert.doesNotMatch(view.textContent, /Failed to load facilities/i);
});

test("negative control shows no stale-cache warning when no facilities are usable", async (t) => {
  cached = null;
  const request = Promise.withResolvers<unknown>();
  facilities = () => request.promise;
  const view = await mount(t, "directory");
  await act(async () => request.resolve(failure));
  assert.doesNotMatch(view.textContent, /saved facilities may be out of date/i);
  assert.match(view.textContent, /Failed to load facilities/i);
  assert.ok(view.querySelector('[role="alert"]'));
});

test("successful refresh announces recovery without inventing a timestamp", async (t) => {
  facilities = async () => success(updated);
  edges = async () => success(graph.edges);
  const view = await mount(t, "directory");
  assert.match(view.querySelector('[role="status"]')?.textContent ?? "", /Facilities refreshed successfully/i);
  assert.doesNotMatch(view.textContent, /updated at|last updated|202\d-/i);
});
