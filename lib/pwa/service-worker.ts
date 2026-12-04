export type ServiceWorkerMode = "register" | "unregister";

export function getServiceWorkerMode(nodeEnv: string | undefined): ServiceWorkerMode {
  return nodeEnv === "production" ? "register" : "unregister";
}

export function getServiceWorkerUrl(enableLocalOffline: string | undefined, hostname: string) {
  const isLocalHost = ["localhost", "127.0.0.1", "0.0.0.0"].includes(hostname);
  return isLocalHost && enableLocalOffline === "true" ? "/sw.js?offline=1" : "/sw.js";
}

export interface ServiceWorkerLike {
  state?: string;
  postMessage: (message: { type: string }) => void;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface ServiceWorkerRegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface ServiceWorkerContainerLike {
  controller: unknown;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface WireServiceWorkerUpdatesOptions {
  registration: ServiceWorkerRegistrationLike;
  container: ServiceWorkerContainerLike;
  onUpdateReady: (activateUpdate: () => void) => void;
  onReload: () => void;
}

export function wireServiceWorkerUpdates({
  registration,
  container,
  onUpdateReady,
  onReload,
}: WireServiceWorkerUpdatesOptions): () => void {
  let userRequestedReload = false;
  let hasReloaded = false;
  let activeInstallingWorker: ServiceWorkerLike | null = null;
  let activeStateChangeHandler: (() => void) | null = null;

  const notifyReady = (waitingWorker: ServiceWorkerLike) => {
    onUpdateReady(() => {
      userRequestedReload = true;
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
    });
  };

  const handleControllerChange = () => {
    if (!userRequestedReload || hasReloaded) return;
    hasReloaded = true;
    onReload();
  };

  const cleanupInstallingListener = () => {
    if (activeInstallingWorker && activeStateChangeHandler) {
      activeInstallingWorker.removeEventListener?.(
        "statechange",
        activeStateChangeHandler,
      );
    }
    activeInstallingWorker = null;
    activeStateChangeHandler = null;
  };

  const handleUpdateFound = () => {
    cleanupInstallingListener();
    const installing = registration.installing;
    if (!installing) return;

    const handleStateChange = () => {
      if (installing.state === "installed" && container.controller) {
        notifyReady(registration.waiting ?? installing);
      }
    };

    activeInstallingWorker = installing;
    activeStateChangeHandler = handleStateChange;
    installing.addEventListener?.("statechange", handleStateChange);
  };

  container.addEventListener("controllerchange", handleControllerChange);
  registration.addEventListener("updatefound", handleUpdateFound);

  if (registration.waiting) {
    notifyReady(registration.waiting);
  }

  return () => {
    cleanupInstallingListener();
    container.removeEventListener("controllerchange", handleControllerChange);
    registration.removeEventListener("updatefound", handleUpdateFound);
  };
}
