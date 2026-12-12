"use client";

import { useSyncExternalStore } from "react";
import type { Facility } from "@/lib/types/facility";

// The map only registers while it owns the viewport. The facility sheet can
// live outside Leaflet's tree and never imports the 3D renderer.
type Start = (facility?: Facility) => void;
let current: Start | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function registerPinLaunch(start: Start) {
  current = start;
  listeners.forEach(listener => listener());
  return () => {
    if (current !== start) return;
    current = null;
    listeners.forEach(listener => listener());
  };
}
export function usePinLaunch() {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
