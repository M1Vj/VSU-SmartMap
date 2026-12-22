"use client";

import { useSyncExternalStore } from "react";

// Persist only visibility. The player's portrait and position stay in the map.
const key = "smartmap.show-player-pin.v1";
let sessionOnly: boolean | undefined;

function read() {
  if (sessionOnly !== undefined) return sessionOnly;
  try {
    return window.localStorage.getItem(key) !== "false";
  } catch {
    return true;
  }
}

function subscribe(notify: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      sessionOnly = undefined;
      notify();
    }
  };
  window.addEventListener("storage", sync);
  window.addEventListener(key, notify);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(key, notify);
  };
}

export function setPlayerPin(visible: boolean) {
  try {
    window.localStorage.setItem(key, String(visible));
    sessionOnly = undefined;
  } catch {
    sessionOnly = visible;
  }
  window.dispatchEvent(new Event(key));
}

export function usePlayerPin() {
  return useSyncExternalStore(subscribe, read, () => true);
}
