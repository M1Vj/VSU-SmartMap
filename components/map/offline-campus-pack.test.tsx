import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { mock, type TestContext } from "node:test";
import { act, createElement } from "react";
import type {
  OfflineCacheSummary,
  OfflineViscaBundleStatus,
  WarmOfflineCampusDataOptions,
  WarmOfflineCampusDataResult,
} from "@/lib/pwa/offline-pack";

const DOM_KEYS = [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "SVGElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "getComputedStyle",
  "CustomEvent",
  "MutationObserver",
] as const;

function setupDom(t: TestContext) {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
  };
  const { createRoot } = require("react-dom/client") as typeof import("react-dom/client");

  const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>", {
    url: "https://smartmap.test/info",
  });
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const prevActEnv = globalRecord.IS_REACT_ACT_ENVIRONMENT;
  globalRecord.IS_REACT_ACT_ENVIRONMENT = true;

  for (const key of DOM_KEYS) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: key === "window" ? dom.window : (dom.window as unknown as Record<string, unknown>)[key],
    });
  }

  const container = dom.window.document.getElementById("root")!;
  const root = createRoot(container);

  t.after(async () => {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    globalRecord.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    for (const [key, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalRecord[key];
    }
  });

  return { container, root };
}

function makeSummary(overrides: Partial<OfflineCacheSummary> = {}): OfflineCacheSummary {
  return {
    facilitiesCount: 0,
    roomsCount: 0,
    boardingHousesCount: 0,
    mapNodesCount: 0,
    mapEdgesCount: 0,
    updatedAt: { facilities: null, rooms: null, navigation: null, boarding_houses: null },
    lastUpdatedAt: null,
    hasCachedMapData: false,
    tileCacheEntries: 0,
    pageCacheEntries: 0,
    hasCachedViscaBundle: false,
    viscaBundleCacheEntries: 0,
    ...overrides,
  };
}

test("OfflineCampusPack shows real cache status, avoids dev false positives, and supports optional 3D bundle warming", async (t) => {
  let summary = makeSummary();
  let bundleStatus: OfflineViscaBundleStatus = {
    state: "sw-inactive",
    availableOffline: false,
    cachedInStorage: false,
    hasActiveServiceWorker: false,
    cacheEntries: 0,
  };
  let nextWarmResult: WarmOfflineCampusDataResult = {
    facilities: 10,
    rooms: 20,
    navigationNodes: 50,
    navigationEdges: 60,
    boardingHouses: 4,
    viscaBundleCached: true,
    viscaBundleStatus: "cached",
    errors: [],
  };
  const warmCalls: Array<WarmOfflineCampusDataOptions | undefined> = [];

  mock.module("@/lib/pwa/offline-pack", {
    namedExports: {
      getOfflineCacheSummary: async () => summary,
      getOfflineViscaBundleStatus: async () => bundleStatus,
      warmOfflineCampusData: async (options?: WarmOfflineCampusDataOptions) => {
        warmCalls.push(options);
        summary = makeSummary({
          facilitiesCount: nextWarmResult.facilities,
          roomsCount: nextWarmResult.rooms,
          mapNodesCount: nextWarmResult.navigationNodes,
          hasCachedMapData: true,
          hasCachedViscaBundle: nextWarmResult.viscaBundleCached,
          viscaBundleCacheEntries: nextWarmResult.viscaBundleCached ? 1 : 0,
        });
        bundleStatus = nextWarmResult.viscaBundleCached
          ? {
              state: "cached",
              availableOffline: true,
              cachedInStorage: true,
              hasActiveServiceWorker: true,
              cacheEntries: 1,
            }
          : {
              state: "not-cached",
              availableOffline: false,
              cachedInStorage: false,
              hasActiveServiceWorker: true,
              cacheEntries: 0,
            };
        return nextWarmResult;
      },
    },
  });

  const { OfflineCampusPack } = await import("./offline-campus-pack");
  const { container, root } = setupDom(t);

  await act(async () => {
    root.render(createElement(OfflineCampusPack));
  });

  // 1. Dev / inactive SW never reports Ready offline
  assert.equal(
    container.querySelector('[data-testid="visca-offline-badge"]')?.textContent?.trim(),
    "Unavailable in this mode",
  );
  assert.doesNotMatch(container.textContent ?? "", /\bPlay\b/i);

  // 2. Saving offline pack warms optional 3D bundle and updates badge from real cache
  const saveBtn = [...container.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes("Save Offline Pack"),
  );
  assert.ok(saveBtn);
  await act(async () => {
    saveBtn.click();
  });
  assert.deepEqual(warmCalls[0], { includeViscaBundle: true });
  assert.equal(
    container.querySelector('[data-testid="visca-offline-badge"]')?.textContent?.trim(),
    "Ready offline",
  );

  // 3. Opting out passes includeViscaBundle=false and keeps core pack working
  const checkbox = container.querySelector("#offline-pack-include-3d") as HTMLButtonElement | null;
  assert.ok(checkbox);
  nextWarmResult = {
    ...nextWarmResult,
    viscaBundleCached: false,
    viscaBundleStatus: "skipped-optional",
  };
  await act(async () => {
    checkbox.click();
  });
  const refreshBtn = [...container.querySelectorAll("button")].find((btn) =>
    btn.textContent?.includes("Refresh Offline Pack"),
  );
  assert.ok(refreshBtn);
  await act(async () => {
    refreshBtn.click();
  });
  assert.deepEqual(warmCalls[1], { includeViscaBundle: false });
  assert.equal(
    container.querySelector('[data-testid="visca-offline-badge"]')?.textContent?.trim(),
    "Not cached",
  );
  assert.doesNotMatch(container.textContent ?? "", /\bPlay\b/i);
});

test("InfoPage remains a Server Component with metadata and renders OfflineCampusPack without Play copy", () => {
  const infoSource = readFileSync(
    new URL("../../app/(student)/info/page.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(infoSource, /^\s*["']use client["']/);
  assert.match(infoSource, /export const metadata: Metadata/);
  assert.match(infoSource, /<OfflineCampusPack \/>/);
  assert.doesNotMatch(infoSource, /\bPlay\b/);
});
