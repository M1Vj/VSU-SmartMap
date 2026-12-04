import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";

import { createRouteRequestCoordinator } from "@/lib/navigation/route-request-coordinator";
import type { NavigationToastApi } from "./navigation-layer";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function installTestDom(options?: { fastRafBeforeTimers?: boolean }) {
  const require = createRequire(__filename);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, opts: { pretendToBeVisual: boolean }) => {
      window: Window & typeof globalThis;
    };
  };

  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();
  const globalKeys = [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "SVGElement",
    "Element",
    "Node",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "IS_REACT_ACT_ENVIRONMENT",
  ] as const;

  for (const key of globalKeys) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "SVGElement",
    "Element",
    "Node",
    "getComputedStyle",
  ] as const) {
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", {
    value: () => ({}),
    configurable: true,
  });

  if (options?.fastRafBeforeTimers) {
    // Deterministically force requestAnimationFrame to execute BEFORE setTimeout(0),
    // reproducing the browser race where Sonner 2.0.7's rAF-based dismiss runs before
    // its setTimeout(0)-based toast mount.
    let nextRafId = 1;
    const cancelledRafIds = new Set<number>();
    const fastRaf = (callback: FrameRequestCallback): number => {
      const id = nextRafId++;
      queueMicrotask(() => {
        if (!cancelledRafIds.has(id)) {
          callback(Date.now());
        }
      });
      return id;
    };
    const fastCancelRaf = (id: number) => {
      cancelledRafIds.add(id);
    };

    Object.defineProperty(globalThis, "requestAnimationFrame", {
      value: fastRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "cancelAnimationFrame", {
      value: fastCancelRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(dom.window, "requestAnimationFrame", {
      value: fastRaf,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(dom.window, "cancelAnimationFrame", {
      value: fastCancelRaf,
      configurable: true,
      writable: true,
    });
  }

  const cleanup = () => {
    dom.window.close();
    for (const key of globalKeys) {
      const previous = savedDescriptors.get(key);
      if (previous) {
        Object.defineProperty(globalThis, key, previous);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  };

  return { dom, cleanup };
}

test("sonner 2.0.7 rAF-before-setTimeout(0) race is defeated by createNavigationToastAdapter and loadingDelayMs", async (t) => {
  const { cleanup } = installTestDom({ fastRafBeforeTimers: true });
  t.after(cleanup);

  const { createRoot } = await import("react-dom/client");
  const { Toaster, toast } = await import("sonner");
  const { createNavigationToastAdapter } = await import("./navigation-layer");

  const mount = document.querySelector("main");
  assert(mount);
  const root = createRoot(mount);

  const getLoadingToasts = () =>
    Array.from(mount.querySelectorAll<HTMLElement>('[data-sonner-toast][data-type="loading"]'));

  // Sonner removes toasts in two React effect phases:
  // 1) rAF/setTimeout(0) sets `delete: true` on the toast state;
  // 2) Toast's useEffect triggers `deleteToast()` which removes it after TIME_BEFORE_UNMOUNT (200ms).
  // Splitting into two `act()` calls lets React flush the passive effect between phases.
  const settleSonner = async (extraDelayMs = 20) => {
    await act(async () => {
      await wait(extraDelayMs);
    });
    await act(async () => {
      await wait(240);
    });
  };

  try {
    await act(async () => {
      root.render(createElement(Toaster, { theme: "light", position: "bottom-right" }));
    });

    // 1. Control check: prove raw sonner@2.0.7 actually produces the zombie loading toast
    //    when dismiss runs in the same tick and rAF fires before setTimeout(0).
    await act(async () => {
      toast.loading("Loading route...", { id: "raw-sonner-race" });
      toast.dismiss("raw-sonner-race");
    });
    await settleSonner();
    const rawZombieToasts = getLoadingToasts();
    assert.equal(
      rawZombieToasts.length,
      1,
      "Control check: raw sonner@2.0.7 should reproduce the zombie loading toast when rAF beats setTimeout(0)",
    );
    assert.match(rawZombieToasts[0]?.textContent ?? "", /Loading route\.\.\./);

    // Clear control zombie before verifying our fix.
    await act(async () => {
      toast.dismiss("raw-sonner-race");
    });
    await settleSonner();
    assert.equal(getLoadingToasts().length, 0);

    // 2. Fix check A: createNavigationToastAdapter defeats the exact same-tick & microtask race.
    const adapter = createNavigationToastAdapter(toast);
    await act(async () => {
      adapter.loading("Loading route...", "safe-same-tick");
      adapter.dismiss("safe-same-tick");

      adapter.loading("Loading route...", "safe-microtask");
      queueMicrotask(() => adapter.dismiss("safe-microtask"));
    });
    await settleSonner();
    assert.equal(
      getLoadingToasts().length,
      0,
      "createNavigationToastAdapter must leave zero stuck loading toasts after same-tick/microtask dismiss",
    );

    // 3. Fix check B: coordinator + adapter with loadingDelayMs: 250 on fast routes
    //    (suppressed success & StrictMode immediate cleanup) never mounts any loading toast.
    const coordinator = createRouteRequestCoordinator<string>({
      clear: () => undefined,
      publish: () => undefined,
      loading: (message, id) => adapter.loading(message, id),
      success: (message, id) => adapter.success(message, id),
      error: (message, id) => adapter.error(message, id),
      dismiss: (id) => adapter.dismiss(id),
    });

    await act(async () => {
      // Simulate StrictMode mount -> immediate cleanup -> remount fast A* route.
      const strictCleanup = coordinator.start({
        loadingMessage: "Loading route...",
        loadingDelayMs: 250,
        shouldAnnounceSuccess: () => false,
        resolve: async () => "strict-mode-aborted",
      });
      strictCleanup();

      coordinator.start({
        loadingMessage: "Loading route...",
        loadingDelayMs: 250,
        shouldAnnounceSuccess: () => false,
        resolve: async () => "fast-internal-route",
      });
    });
    await settleSonner(300);
    assert.equal(
      getLoadingToasts().length,
      0,
      "Fast routes & StrictMode cleanups with loadingDelayMs: 250 must leave zero loading toasts",
    );

    // 4. Fix check C: slow route shows loading toast after delay, then dismisses cleanly on silent finish.
    let resolveSlow!: (value: string) => void;
    const slowPromise = new Promise<string>((resolve) => {
      resolveSlow = resolve;
    });

    await act(async () => {
      coordinator.start({
        loadingMessage: "Loading route...",
        loadingDelayMs: 40,
        shouldAnnounceSuccess: () => false,
        resolve: () => slowPromise,
      });
      await wait(90);
    });
    assert.equal(
      getLoadingToasts().length,
      1,
      "Slow route exceeding loadingDelayMs should display the loading toast",
    );

    await act(async () => {
      resolveSlow("slow-external-route");
    });
    await settleSonner();
    assert.equal(
      getLoadingToasts().length,
      0,
      "Slow route completion must dismiss the loading toast completely",
    );

    // 5. Fix check D: unmount cleanup dismisses any remaining active loading toasts.
    await act(async () => {
      adapter.loading("Loading route...", "unmount-orphan");
      await wait(40);
    });
    assert.equal(getLoadingToasts().length, 1);

    await act(async () => {
      adapter.cleanupOnUnmount();
    });
    await settleSonner();
    assert.equal(
      getLoadingToasts().length,
      0,
      "cleanupOnUnmount must dismiss all remaining active loading toasts",
    );
  } finally {
    await act(async () => root.unmount());
  }
});

test("createNavigationToastAdapter passes bounded finite durations and schedules follow-up dismiss", async (t) => {
  const { cleanup } = installTestDom();
  t.after(cleanup);
  const { createNavigationToastAdapter } = await import("./navigation-layer");

  const calls: Array<{
    kind: "loading" | "success" | "error" | "dismiss";
    id: string;
    duration?: number;
  }> = [];

  const mockToast: NavigationToastApi = {
    loading: (_message, options) => {
      calls.push({ kind: "loading", id: String(options?.id), duration: options?.duration });
      return String(options?.id);
    },
    success: (_message, options) => {
      calls.push({ kind: "success", id: String(options?.id), duration: options?.duration });
      return String(options?.id);
    },
    error: (_message, options) => {
      calls.push({ kind: "error", id: String(options?.id), duration: options?.duration });
      return String(options?.id);
    },
    dismiss: (id) => {
      calls.push({ kind: "dismiss", id: String(id) });
      return id;
    },
  };

  const adapter = createNavigationToastAdapter(mockToast);
  adapter.loading("Loading route...", "toast-1");
  adapter.success("Route found!", "toast-1");

  adapter.loading("Loading route...", "toast-2");
  adapter.error("Route calculation timed out. Please try again.", "toast-2");

  adapter.loading("Loading route...", "toast-3");
  adapter.dismiss("toast-3");
  await wait(25);

  const loadingCall = calls.find((c) => c.kind === "loading" && c.id === "toast-1");
  const successCall = calls.find((c) => c.kind === "success" && c.id === "toast-1");
  const errorCall = calls.find((c) => c.kind === "error" && c.id === "toast-2");
  const dismissCallsFor3 = calls.filter((c) => c.kind === "dismiss" && c.id === "toast-3");

  assert.equal(loadingCall?.duration, 25_000);
  assert.equal(Number.isFinite(loadingCall?.duration), true);
  assert.equal(successCall?.duration, 4_000);
  assert.equal(errorCall?.duration, 4_000);
  assert.equal(
    dismissCallsFor3.length,
    2,
    "dismiss must fire immediately AND in a follow-up setTimeout(0)",
  );
});

test("runWithRouteTimeout rejects hung route resolution with RouteTimeoutError and propagates abort", async (t) => {
  const { cleanup } = installTestDom();
  t.after(cleanup);
  const {
    ROUTE_RESOLUTION_TIMEOUT_MS,
    ROUTE_TIMEOUT_ERROR_MESSAGE,
    RouteTimeoutError,
    runWithRouteTimeout,
  } = await import("./navigation-layer");

  const parent = new AbortController();
  let childSignal: AbortSignal | undefined;

  await assert.rejects(
    runWithRouteTimeout(
      (signal) => {
        childSignal = signal;
        return new Promise<never>(() => {});
      },
      parent.signal,
      40,
    ),
    (error: unknown) =>
      error instanceof RouteTimeoutError && error.message === ROUTE_TIMEOUT_ERROR_MESSAGE,
  );
  assert.equal(childSignal?.aborted, true);
  assert.equal(parent.signal.aborted, false);

  // Parent cancellation aborts immediately with AbortError, not RouteTimeoutError.
  const cancelParent = new AbortController();
  let cancelChildSignal: AbortSignal | undefined;
  const pending = runWithRouteTimeout(
    (signal) => {
      cancelChildSignal = signal;
      return new Promise<never>(() => {});
    },
    cancelParent.signal,
    5_000,
  );
  cancelParent.abort();

  await assert.rejects(
    pending,
    (error: unknown) => error instanceof DOMException && error.name === "AbortError",
  );
  assert.equal(cancelChildSignal?.aborted, true);

  // Default timeout constant stays bounded at 20s.
  assert.equal(ROUTE_RESOLUTION_TIMEOUT_MS, 20_000);
});

test("NavigationLayer wires loadingDelayMs, safe toast adapter, unmount cleanup, and 20s route timeout", async () => {
  const source = await readFile(new URL("./navigation-layer.tsx", import.meta.url), "utf8");
  assert.match(source, /const LOADING_TOAST_DELAY_MS = 250/);
  assert.match(source, /loadingDelayMs: LOADING_TOAST_DELAY_MS/);
  assert.match(source, /createNavigationToastAdapter\(toast/);
  assert.match(source, /toastAdapter\.cleanupOnUnmount\(\)/);
  assert.match(source, /runWithRouteTimeout\(/);
  assert.match(source, /ROUTE_RESOLUTION_TIMEOUT_MS = 20_000/);
});
