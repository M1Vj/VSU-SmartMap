import test from "node:test";
import assert from "node:assert/strict";

import {
  getServiceWorkerMode,
  getServiceWorkerUrl,
  wireServiceWorkerUpdates,
  type ServiceWorkerLike,
} from "./service-worker.ts";

test("getServiceWorkerMode registers only in production", () => {
  assert.equal(getServiceWorkerMode("production"), "register");
  assert.equal(getServiceWorkerMode("development"), "unregister");
  assert.equal(getServiceWorkerMode("test"), "unregister");
  assert.equal(getServiceWorkerMode(undefined), "unregister");
});

test("getServiceWorkerUrl enables localhost offline preview only when requested", () => {
  assert.equal(getServiceWorkerUrl("true", "localhost"), "/sw.js?offline=1");
  assert.equal(getServiceWorkerUrl("true", "127.0.0.1"), "/sw.js?offline=1");
  assert.equal(getServiceWorkerUrl(undefined, "localhost"), "/sw.js");
  assert.equal(getServiceWorkerUrl("true", "vsu-smartmap.example"), "/sw.js");
});

function createFakeEventHub() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    addEventListener(type: string, listener: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(listener);
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener);
    },
    emit(type: string) {
      listeners.get(type)?.forEach((listener) => listener());
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

test("wireServiceWorkerUpdates notifies for already-waiting worker and reloads once after user clicks Reload", () => {
  const posted: Array<{ type: string }> = [];
  const waitingWorker: ServiceWorkerLike = {
    state: "installed",
    postMessage: (msg) => posted.push(msg),
  };
  const regHub = createFakeEventHub();
  const containerHub = createFakeEventHub();

  let activateCallback: (() => void) | undefined;
  let reloadCalls = 0;

  const cleanup = wireServiceWorkerUpdates({
    registration: {
      waiting: waitingWorker,
      installing: null,
      addEventListener: regHub.addEventListener,
      removeEventListener: regHub.removeEventListener,
    },
    container: {
      controller: { state: "activated" },
      addEventListener: containerHub.addEventListener,
      removeEventListener: containerHub.removeEventListener,
    },
    onUpdateReady: (activate) => {
      activateCallback = activate;
    },
    onReload: () => {
      reloadCalls += 1;
    },
  });

  assert.ok(activateCallback, "should immediately notify when a worker is waiting");

  // Unprompted controllerchange must NOT reload
  containerHub.emit("controllerchange");
  assert.equal(reloadCalls, 0);

  // Clicking Reload sends SKIP_WAITING, then controllerchange reloads exactly once
  activateCallback();
  assert.deepEqual(posted, [{ type: "SKIP_WAITING" }]);

  containerHub.emit("controllerchange");
  containerHub.emit("controllerchange");
  assert.equal(reloadCalls, 1);

  cleanup();
  assert.equal(regHub.listenerCount("updatefound"), 0);
  assert.equal(containerHub.listenerCount("controllerchange"), 0);
});

test("wireServiceWorkerUpdates notifies on updatefound only when an existing controller is present", () => {
  const posted: Array<{ type: string }> = [];
  const installingHub = createFakeEventHub();
  const installingWorker: ServiceWorkerLike = {
    state: "installing",
    postMessage: (msg) => posted.push(msg),
    addEventListener: installingHub.addEventListener,
    removeEventListener: installingHub.removeEventListener,
  };
  const regHub = createFakeEventHub();
  const containerHub = createFakeEventHub();

  const registration = {
    waiting: null as ServiceWorkerLike | null,
    installing: installingWorker as ServiceWorkerLike | null,
    addEventListener: regHub.addEventListener,
    removeEventListener: regHub.removeEventListener,
  };
  const container = {
    controller: null as unknown,
    addEventListener: containerHub.addEventListener,
    removeEventListener: containerHub.removeEventListener,
  };

  let notifications = 0;
  let latestActivate: (() => void) | undefined;

  const cleanup = wireServiceWorkerUpdates({
    registration,
    container,
    onUpdateReady: (activate) => {
      notifications += 1;
      latestActivate = activate;
    },
    onReload: () => undefined,
  });

  // First-ever install (no controller): should NOT prompt update
  regHub.emit("updatefound");
  installingWorker.state = "installed";
  installingHub.emit("statechange");
  assert.equal(notifications, 0);

  // Subsequent update (controller exists): SHOULD prompt update
  container.controller = { state: "activated" };
  installingWorker.state = "installing";
  regHub.emit("updatefound");
  installingWorker.state = "installed";
  registration.waiting = installingWorker;
  installingHub.emit("statechange");
  assert.equal(notifications, 1);

  latestActivate?.();
  assert.deepEqual(posted, [{ type: "SKIP_WAITING" }]);

  cleanup();
  assert.equal(installingHub.listenerCount("statechange"), 0);
});
