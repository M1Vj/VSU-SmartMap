import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import type { Facility } from "@/lib/types/facility";
import { FACILITY_CATEGORIES } from "@/lib/types/facility";
import type { DirectoryListProps } from "./directory-list";

let query = "";
let categories: string[] = [];
const pending = new Map<string, (result: unknown) => void>();
mock.module("next/navigation", { namedExports: { useRouter: () => ({}) } });
mock.module("@/lib/context/app-context", { namedExports: {
  useApp: () => ({ searchQuery: query, selectedCategories: categories }),
} });
mock.module("@/lib/cache/rooms-cache", { namedExports: { getCachedRooms: async () => [] } });
mock.module("@/lib/supabase/queries/rooms", { namedExports: {
  searchRooms: ({ term }: { term: string }) => new Promise((resolve) => pending.set(term, resolve)),
} });
mock.module("./directory-list", { namedExports: {
  DirectoryList: ({ facilities, matchedRoomsByFacility }: DirectoryListProps) =>
    createElement("ul", null, facilities.map(({ id }) =>
      createElement("li", { key: id }, matchedRoomsByFacility?.get(id)?.[0].roomCode))),
} });

test("a new query hides old room-only cards before debounce and ignores a late response", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const dom = new JSDOM("<main></main>");
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const { createRoot } = await import("react-dom/client");
  const { DirectoryContainer } = await import("./directory-container");
  const mount = document.querySelector("main")!;
  const root = createRoot(mount);
  const facilities = [{ id: "lab", name: "Lab", category: "academic" }] as Facility[];
  const search = async (term: string) => {
    query = term;
    await act(async () => root.render(createElement(DirectoryContainer, { facilities })));
  };
  const resolve = async (term: string) => {
    assert.ok(pending.has(term));
    await act(async () => pending.get(term)!({ data: [{ facility_id: "lab", room_code: term }] }));
  };
  const debounce = () => new Promise((done) => setTimeout(done, 170));
  try {
    query = "";
    categories = [...FACILITY_CATEGORIES];
    await search("");
    const liveRegion = mount.querySelector("[role='status']");
    assert.ok(liveRegion);
    assert.equal(liveRegion.getAttribute("aria-live"), "polite");
    assert.equal(liveRegion.getAttribute("aria-atomic"), "true");
    assert.equal(liveRegion.textContent, "");

    categories = ["academic"];
    await search("CS101");
    await debounce();
    await resolve("CS101");
    assert.equal(mount.querySelector("li")?.textContent, "CS101");
    assert.equal(mount.querySelector("[role='status']"), liveRegion);
    assert.match(liveRegion.textContent!, /Showing 1 of 1 facilities/);
    await search("CS102");
    assert.equal(mount.querySelector("li"), null);
    assert.equal(mount.querySelector("[role='status']"), liveRegion);
    assert.match(liveRegion.textContent!, /Searching rooms/);
    await debounce();
    await search("CS103");
    await debounce();
    await resolve("CS103");
    await resolve("CS102");
    assert.equal(mount.querySelector("li")?.textContent, "CS103");
    assert.equal(mount.querySelector("[role='status']"), liveRegion);
    assert.match(liveRegion.textContent!, /1 matching room/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
