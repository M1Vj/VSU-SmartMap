import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock, type TestContext } from "node:test";
import { act, createElement, type ReactNode } from "react";

let currentPathname = "/";

mock.module("next/link", {
  defaultExport: function MockLink({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) {
    return createElement("a", { href, ...rest }, children);
  },
});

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

mock.module("next/navigation", {
  namedExports: {
    usePathname: () => currentPathname,
    useRouter: () => ({ push() {}, replace() {} }),
    useSearchParams: () => new URLSearchParams(),
  },
});

mock.module("@/lib/context/app-context", {
  namedExports: {
    useApp: () => ({
      searchQuery: "",
      debouncedQuery: "",
      selectedFacility: null,
      pendingFacilityId: null,
      selectedCategories: [],
      selectFacility() {},
      setCategories() {},
      setSearchQuery() {},
    }),
  },
});

mock.module("@/components/layout/settings-dropdown", {
  namedExports: {
    SettingsDropdown: () => null,
  },
});

mock.module("@/components/facility/use-facility-search-data", {
  namedExports: {
    useFacilitySearchData: () => ({
      facilities: [],
      rooms: [],
      optionsQuery: "",
      loading: false,
      source: "empty",
      error: null,
      ensureFacilitiesLoaded: async () => [],
    }),
  },
});

const DOM_KEYS = [
  "window",
  "document",
  "navigator",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Node",
  "Event",
  "ResizeObserver",
] as const;

type ObservedEntry = {
  target: Element;
  options: ResizeObserverOptions | undefined;
};

async function mountAppHeader(
  t: TestContext,
  options: { pathname: string; initialContentHeight: number },
) {
  currentPathname = options.pathname;

  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      opts: { pretendToBeVisual: boolean; url: string },
    ) => { window: Window & typeof globalThis };
  };

  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    pretendToBeVisual: true,
    url: "http://localhost/",
  });

  const observed: ObservedEntry[] = [];
  let disconnectCount = 0;
  const instances: FakeResizeObserver[] = [];

  class FakeResizeObserver {
    readonly callback: ResizeObserverCallback;
    disconnected = false;
    entries: ObservedEntry[] = [];

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
      instances.push(this);
    }

    observe(target: Element, observeOptions?: ResizeObserverOptions) {
      const entry = { target, options: observeOptions };
      this.entries.push(entry);
      observed.push(entry);
    }

    unobserve(target: Element) {
      this.entries = this.entries.filter((entry) => entry.target !== target);
    }

    disconnect() {
      this.disconnected = true;
      this.entries = [];
      disconnectCount += 1;
    }

    notify(boxChanged: "content-box" | "border-box") {
      if (this.disconnected) return;
      const matching = this.entries.filter((entry) => {
        const observedBox = entry.options?.box ?? "content-box";
        return boxChanged === "content-box" || observedBox === "border-box";
      });
      if (matching.length > 0) {
        this.callback([], this as unknown as ResizeObserver);
      }
    }
  }

  let contentHeight = options.initialContentHeight;
  const originalGetBoundingClientRect = dom.window.HTMLElement.prototype.getBoundingClientRect;
  dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(
    this: HTMLElement,
  ) {
    if (this.tagName === "HEADER" && this.hasAttribute("data-student-header")) {
      const paddingTop = Number.parseFloat(this.style.paddingTop || "0") || 0;
      const paddingBottom = Number.parseFloat(this.style.paddingBottom || "0") || 0;
      const height = contentHeight > 0 ? contentHeight + paddingTop + paddingBottom : 0;
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        width: 320,
        height,
        right: 320,
        bottom: height,
        toJSON() {
          return {};
        },
      } as DOMRect;
    }
    return originalGetBoundingClientRect.call(this);
  };

  Object.defineProperty(dom.window, "ResizeObserver", {
    value: FakeResizeObserver,
    configurable: true,
    writable: true,
  });

  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of [...DOM_KEYS, "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  for (const key of DOM_KEYS) {
    Object.defineProperty(globalThis, key, {
      value: key === "window" ? dom.window : (dom.window as unknown as Record<string, unknown>)[key],
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });

  const { createRoot } = await import("react-dom/client");
  const { AppHeader } = await import("./app-header");
  const mount = dom.window.document.getElementById("root");
  assert.ok(mount);
  const root = createRoot(mount);

  let unmounted = false;
  const unmount = async () => {
    if (unmounted) return;
    unmounted = true;
    await act(async () => {
      root.unmount();
    });
  };

  t.after(async () => {
    await unmount();
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  const renderAt = async (pathname: string) => {
    currentPathname = pathname;
    await act(async () => {
      root.render(createElement(AppHeader));
    });
  };

  await renderAt(options.pathname);

  return {
    dom,
    mount,
    observed,
    instances,
    getDisconnectCount: () => disconnectCount,
    setContentHeight: (next: number) => {
      contentHeight = next;
    },
    triggerResizeObserver: (boxChanged: "content-box" | "border-box") => {
      for (const instance of instances) {
        instance.notify(boxChanged);
      }
    },
    renderAt,
    unmount,
    readCssVar: () =>
      dom.window.document.documentElement.style.getPropertyValue("--student-map-header-bottom"),
  };
}

test("AppHeader syncs --student-map-header-bottom on border-box padding changes, content resizes, window resize, route switch, and unmount", async (t) => {
  const fixture = await mountAppHeader(t, {
    pathname: "/",
    initialContentHeight: 45.2,
  });

  const header = fixture.mount.querySelector<HTMLElement>('header[data-student-header="map"]');
  assert.ok(header, "Expected map header to render on /");

  // Initial measurement rounds fractional border-box height up via Math.ceil
  assert.equal(fixture.readCssVar(), "46px");
  assert.equal(fixture.observed.length, 1);
  assert.equal(fixture.observed[0].target, header);
  assert.deepEqual(fixture.observed[0].options, { box: "border-box" });

  // Safe-area top inset padding change without inner content resize triggers border-box observer
  header.style.paddingTop = "47px";
  fixture.triggerResizeObserver("border-box");
  assert.equal(fixture.readCssVar(), "93px");

  // Content height change (e.g., breakpoint switch to desktop h-16) also updates the CSS variable
  fixture.setContentHeight(64);
  header.style.paddingTop = "0px";
  fixture.triggerResizeObserver("content-box");
  assert.equal(fixture.readCssVar(), "64px");

  // Window resize listener syncs updated safe-area padding even without ResizeObserver firing
  header.style.paddingTop = "59px";
  fixture.dom.window.dispatchEvent(new fixture.dom.window.Event("resize"));
  assert.equal(fixture.readCssVar(), "123px");

  // Zero measured height clears the CSS variable so CSS fallback takes over
  fixture.setContentHeight(0);
  header.style.paddingTop = "0px";
  fixture.triggerResizeObserver("border-box");
  assert.equal(fixture.readCssVar(), "");

  // Restores measured value before testing route transition cleanup
  fixture.setContentHeight(46);
  fixture.triggerResizeObserver("border-box");
  assert.equal(fixture.readCssVar(), "46px");

  // Navigating off the map route disconnects ResizeObserver and removes the CSS variable
  await fixture.renderAt("/directory");
  assert.equal(fixture.getDisconnectCount(), 1);
  assert.equal(fixture.readCssVar(), "");
  assert.ok(fixture.mount.querySelector('header[data-student-header="default"]'));

  // Subsequent window resize while off-map does not re-populate the CSS variable
  fixture.dom.window.dispatchEvent(new fixture.dom.window.Event("resize"));
  assert.equal(fixture.readCssVar(), "");

  // Returning to / re-observes and unmounting cleans up observer, listener, and CSS variable
  await fixture.renderAt("/");
  assert.equal(fixture.readCssVar(), "46px");
  assert.equal(fixture.observed.length, 2);

  await fixture.unmount();
  assert.equal(fixture.getDisconnectCount(), 2);
  assert.equal(fixture.readCssVar(), "");

  fixture.dom.window.dispatchEvent(new fixture.dom.window.Event("resize"));
  assert.equal(fixture.readCssVar(), "");
});
