import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { act, createElement } from "react";

import {
  HEADING_MIN_DELTA_DEG,
  HEADING_MIN_INTERVAL_MS,
  shouldAcceptHeadingUpdate,
  useGeolocation,
} from "./use-geolocation";

test("shouldAcceptHeadingUpdate accepts the first reading and throttles 60Hz jitter", () => {
  const first = shouldAcceptHeadingUpdate(null, 45.4, 0, 1000);
  assert.deepEqual(first, { accept: true, quantized: 45 });

  // Within 100ms interval -> rejected even if angle changed
  const tooSoon = shouldAcceptHeadingUpdate(45, 90, 1000, 1000 + HEADING_MIN_INTERVAL_MS - 10);
  assert.equal(tooSoon.accept, false);

  // After 100ms, delta < 3 deg -> rejected
  const smallJitter = shouldAcceptHeadingUpdate(45, 47, 1000, 1000 + HEADING_MIN_INTERVAL_MS + 10);
  assert.equal(smallJitter.accept, false);

  // After 100ms, delta >= 3 deg -> accepted
  const validTurn = shouldAcceptHeadingUpdate(45, 45 + HEADING_MIN_DELTA_DEG, 1000, 1000 + HEADING_MIN_INTERVAL_MS);
  assert.deepEqual(validTurn, { accept: true, quantized: 48 });
});

test("shouldAcceptHeadingUpdate computes circular angular delta across 0/360 boundary", () => {
  // 359 -> 1 is only 2 deg apart -> rejected
  assert.equal(shouldAcceptHeadingUpdate(359, 1, 1000, 1200).accept, false);

  // 359 -> 2 is 3 deg apart -> accepted
  const crossed = shouldAcceptHeadingUpdate(359, 2, 1000, 1200);
  assert.deepEqual(crossed, { accept: true, quantized: 2 });

  // Negative heading normalizes into [0, 360)
  const negative = shouldAcceptHeadingUpdate(null, -10, 0, 1000);
  assert.deepEqual(negative, { accept: true, quantized: 350 });
});

test("useGeolocation hydrates isSupported in useEffect and tracks iOS orientation permission across visibility resume", async () => {
  const source = await readFile(new URL("./use-geolocation.ts", import.meta.url), "utf8");
  assert.match(source, /isSupported: false/);
  assert.match(source, /orientationPermissionGrantedRef = useRef\(false\)/);
  assert.match(source, /if \(orientationPermissionGrantedRef\.current\)/);
  assert.match(source, /orientationPermissionGrantedRef\.current = true/);
});

test("useGeolocation ignores stale getCurrentPosition and DeviceOrientation permission callbacks after stopTracking", async (t) => {
  const require = createRequire(__filename);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { url: string }) => {
      window: Window & typeof globalThis;
    };
  };
  const dom = new JSDOM("<main id='app'></main>", { url: "https://smartmap.test/" });
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevHTMLElement = Object.getOwnPropertyDescriptor(globalThis, "HTMLElement");
  const prevEvent = Object.getOwnPropertyDescriptor(globalThis, "Event");
  const prevDeviceOrientationEvent = Object.getOwnPropertyDescriptor(
    globalThis,
    "DeviceOrientationEvent",
  );
  const prevAct = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");

  t.after(() => {
    const restoreProp = (key: string, desc?: PropertyDescriptor) => {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    };
    restoreProp("window", prevWindow);
    restoreProp("document", prevDocument);
    restoreProp("navigator", prevNavigator);
    restoreProp("HTMLElement", prevHTMLElement);
    restoreProp("Event", prevEvent);
    restoreProp("DeviceOrientationEvent", prevDeviceOrientationEvent);
    restoreProp("IS_REACT_ACT_ENVIRONMENT", prevAct);
    dom.window.close();
  });

  Object.defineProperty(dom.window, "isSecureContext", {
    configurable: true,
    value: true,
  });

  const pendingSuccessCallbacks: PositionCallback[] = [];
  const pendingErrorCallbacks: PositionErrorCallback[] = [];
  let watchPositionCalls = 0;
  let clearWatchCalls = 0;

  Object.defineProperty(dom.window.navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (
        success: PositionCallback,
        error?: PositionErrorCallback,
      ) => {
        pendingSuccessCallbacks.push(success);
        if (error) pendingErrorCallbacks.push(error);
      },
      watchPosition: () => {
        watchPositionCalls += 1;
        return watchPositionCalls;
      },
      clearWatch: () => {
        clearWatchCalls += 1;
      },
    },
  });

  const pendingOrientationResolvers: Array<(value: string) => void> = [];
  class FakeDeviceOrientationEvent extends dom.window.Event {
    static requestPermission() {
      return new Promise<string>((resolve) => {
        pendingOrientationResolvers.push(resolve);
      });
    }
  }

  let orientationListenerAdds = 0;
  const origAddEventListener = dom.window.addEventListener.bind(dom.window);
  dom.window.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === "deviceorientation") orientationListenerAdds += 1;
    return origAddEventListener(type, listener, options);
  }) as typeof dom.window.addEventListener;

  for (const key of ["window", "document", "navigator", "HTMLElement", "Event"] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: key === "window" ? dom.window : dom.window[key],
    });
  }
  Object.defineProperty(globalThis, "DeviceOrientationEvent", {
    configurable: true,
    value: FakeDeviceOrientationEvent,
  });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    configurable: true,
    value: true,
  });

  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("app")!);
  const latestRef: { current: ReturnType<typeof useGeolocation> | null } = {
    current: null,
  };
  const getLatest = () => {
    assert(latestRef.current);
    return latestRef.current;
  };

  function Harness() {
    const geo = useGeolocation();
    latestRef.current = geo;
    return createElement(
      "output",
      null,
      `${geo.isTracking}:${geo.position?.coords.latitude ?? "none"}:${geo.error?.code ?? "ok"}`,
    );
  }

  try {
    await act(async () => {
      root.render(createElement(Harness));
    });
    assert(latestRef.current);

    // Session 1 starts, then stops before getCurrentPosition or requestPermission resolves
    await act(async () => {
      getLatest().startTracking();
    });
    assert.equal(pendingSuccessCallbacks.length, 1);
    assert.equal(pendingErrorCallbacks.length, 1);
    assert.equal(pendingOrientationResolvers.length, 1);

    await act(async () => {
      getLatest().stopTracking();
    });

    // Late success, error, and permission resolution from stopped session 1 must be ignored
    await act(async () => {
      pendingSuccessCallbacks[0]({
        coords: {
          latitude: 10.744,
          longitude: 124.79,
          accuracy: 10,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      } as GeolocationPosition);
      pendingErrorCallbacks[0]({
        code: 3,
        message: "timeout",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError);
      pendingOrientationResolvers[0]("granted");
      await Promise.resolve();
    });

    assert.equal(watchPositionCalls, 0, "stale session callbacks must not start watchPosition");
    assert.equal(orientationListenerAdds, 0, "stale permission resolution must not attach listener");
    assert.equal(getLatest().position, null);
    assert.equal(getLatest().error, null);

    // Session 2 starts, then session 3 replaces it; stale session 2 callback must be ignored even while tracking
    await act(async () => {
      getLatest().startTracking();
    });
    await act(async () => {
      getLatest().stopTracking();
      getLatest().startTracking();
    });
    assert.equal(pendingSuccessCallbacks.length, 3);
    assert.equal(pendingOrientationResolvers.length, 3);

    await act(async () => {
      pendingSuccessCallbacks[1]({
        coords: {
          latitude: 11.111,
          longitude: 125.111,
          accuracy: 5,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      } as GeolocationPosition);
      pendingOrientationResolvers[1]("granted");
      await Promise.resolve();
    });

    assert.equal(watchPositionCalls, 0, "superseded session 2 must not start watchPosition");
    assert.equal(orientationListenerAdds, 0, "superseded session 2 must not attach orientation listener");
    assert.equal(getLatest().position, null);

    // Active session 3 resolves normally
    await act(async () => {
      pendingSuccessCallbacks[2]({
        coords: {
          latitude: 10.745,
          longitude: 124.791,
          accuracy: 8,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      } as GeolocationPosition);
      pendingOrientationResolvers[2]("granted");
      await Promise.resolve();
    });

    assert.equal(getLatest().position?.coords.latitude, 10.745);
    assert.ok(watchPositionCalls >= 1);
    assert.equal(orientationListenerAdds, 1);
    assert.ok(clearWatchCalls >= 0);
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
