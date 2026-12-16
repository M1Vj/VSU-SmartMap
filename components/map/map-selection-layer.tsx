"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMap } from "@/components/map/leaflet-react";
import { getViewAfterDeselect, type MapViewState } from "@/lib/map/selection-view";
import { getMapCameraPolicy } from "@/lib/navigation/map-camera-policy";
import type { MapItem } from "@/lib/types/map";
import { MapMarkers } from "./map-markers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { overlappingMarkerTargetIds } from "@/lib/map/overlapping-marker-targets";
import { focusConnectedMarker } from "@/lib/map/marker-focus";
import { createInteractionGateway, type MarkerActivation } from "@/lib/map/interaction-gateway";
import { shouldHandleMapSelectionEscape } from "@/lib/map/popup-lifecycle";
import {
  createPointerActivation,
  isPrimaryPointerActivation,
  isPointerTap,
  shouldDedupeCompatibilityClick,
  type CompatibilityActivationRecord,
  type PointerActivation,
  type PointerActivationEvent,
} from "@/lib/map/pointer-activation";

const MAP_INTERACTIVE_SELECTOR = [
  "[data-map-control]",
  ".leaflet-control",
  ".leaflet-marker-icon",
  ".leaflet-popup",
  ".leaflet-tooltip",
  ".leaflet-interactive",
].join(",");

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type MapSelectionLayerProps = {
  items: readonly MapItem[];
  selectedId: string | null;
  routeDestinationId?: string | null;
  minimizeNonDestinationMarkers?: boolean;
  onSelect: (item: MapItem) => void;
  onMarkerTapOverride?: (item: MapItem) => void;
  onDirections?: (item: MapItem) => number | null;
  onMapClick?: (point: { lat: number; lng: number }) => void;
  onClearSelection?: () => void;
  flyZoom?: number;
  navigationOwnsViewport?: boolean;
};

type InteractionCallbacks = Pick<
  MapSelectionLayerProps,
  | "items"
  | "onSelect"
  | "onMarkerTapOverride"
  | "onClearSelection"
  | "onMapClick"
  | "onDirections"
>;

function markerZoom(zoom: number) {
  return zoom < 16 ? 15 : zoom < 18.5 ? 16 : 18.5;
}

export function MapSelectionLayer({
  items,
  selectedId,
  routeDestinationId = null,
  minimizeNonDestinationMarkers = false,
  onSelect,
  onMarkerTapOverride,
  onDirections,
  onMapClick,
  onClearSelection,
  flyZoom = 19,
  navigationOwnsViewport = false,
}: MapSelectionLayerProps) {
  const map = useMap();
  const prevSelectedId = useRef<string | null>(null);
  const previousViewRef = useRef<MapViewState | null>(null);
  const backgroundPointerRef = useRef<PointerActivation | null>(null);
  const backgroundCompatibilityRef = useRef<CompatibilityActivationRecord | null>(null);
  const backgroundCancelledAtRef = useRef<number | null>(null);
  const keyboardSelectedMarkerIdRef = useRef<string | null>(null);
  const escapeFocusFrameRef = useRef<number | null>(null);
  const selectedIdRef = useRef(selectedId);
  const onClearSelectionRef = useRef(onClearSelection);
  const [markerChoice, setMarkerChoice] = useState<{
    ids: readonly string[];
    activation: MarkerActivation;
  } | null>(null);
  const [confirmedMarkerChoice, setConfirmedMarkerChoice] = useState<{
    itemId: string;
    activationId: string;
  } | null>(null);
  const choiceTriggerRef = useRef<string | null>(null);
  const lastChoiceActivationRef = useRef<string | null>(null);
  const choiceOpenRef = useRef(false);
  // Markers change only between dots, icons and labelled icons. Fractional
  // wheel zoom and camera handoff should not rebuild every marker.
  const [zoom, setZoom] = useState(() => markerZoom(map.getZoom()));
  const interactionCallbacksRef = useRef<InteractionCallbacks>({
    items,
    onSelect,
    onMarkerTapOverride,
    onClearSelection,
    onMapClick,
    onDirections,
  });
  useIsomorphicLayoutEffect(() => {
    selectedIdRef.current = selectedId;
    onClearSelectionRef.current = onClearSelection;
    interactionCallbacksRef.current = {
      items,
      onSelect,
      onMarkerTapOverride,
      onClearSelection,
      onMapClick,
      onDirections,
    };
  }, [items, onClearSelection, onDirections, onMapClick, onMarkerTapOverride, onSelect, selectedId]);

  const dispatchMarkerSelection = useCallback((itemId: string) => {
    const {
      items: currentItems,
      onSelect: select,
      onMarkerTapOverride: override,
    } = interactionCallbacksRef.current;
    const item = currentItems.find((candidate) => candidate.id === itemId);
    if (!item) return;
    if (override) {
      override(item);
      return;
    }
    select(item);
  }, []);
  const dispatchBackground = useCallback((point?: { lat: number; lng: number }) => {
    const { onMapClick, onClearSelection } = interactionCallbacksRef.current;
    if (point && onMapClick) {
      onMapClick(point);
      return;
    }
    onClearSelection?.();
  }, []);
  const dispatchDirections = useCallback((item: MapItem) => {
    return interactionCallbacksRef.current.onDirections?.(item) ?? null;
  }, []);
  // The gateway owns its dedupe set for the lifetime of this map layer.
  /* eslint-disable react-hooks/refs -- stable gateway callbacks intentionally read current refs. */
  const [interactionGateway] = useState(
    () => createInteractionGateway({
      onMarkerActivate: dispatchMarkerSelection,
      onBackground: dispatchBackground,
    }),
  );
  /* eslint-enable react-hooks/refs */

  useEffect(() => () => {
    if (escapeFocusFrameRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(escapeFocusFrameRef.current);
    }
    escapeFocusFrameRef.current = null;
    keyboardSelectedMarkerIdRef.current = null;
  }, []);

  const getCurrentView = useCallback(() => ({
    center: {
      lat: map.getCenter().lat,
      lng: map.getCenter().lng,
    },
    zoom: map.getZoom(),
  }), [map]);

  const handleMarkerActivate = useCallback((
    item: MapItem, activationId: string, modality: MarkerActivation["modality"],
  ): false | void => {
    if (lastChoiceActivationRef.current === activationId) return false;
    keyboardSelectedMarkerIdRef.current = modality === "keyboard" ? item.id : null;
    const activation: MarkerActivation = { type: "marker", itemId: item.id, activationId, modality };
    // Keyboard already addresses an exact marker. Do not interrupt coordinate
    // picking or route mode. A selected marker can still cover nearby pins.
    if (
      modality !== "keyboard" && !interactionCallbacksRef.current.onMarkerTapOverride &&
      !navigationOwnsViewport
    ) {
      const targets = Array.from(map.getContainer().querySelectorAll<HTMLElement>(
        ".leaflet-marker-icon[data-map-item-id]",
      )).flatMap((element) => {
        const id = element.dataset.mapItemId;
        if (!id) return [];
        // The labelled Leaflet wrapper is 300px but has pointer-events:none.
        // Measure the pin and the label separately, not the transparent area.
        const parts = element.matches(".vsu-pin-container")
          ? Array.from(element.querySelectorAll(".vsu-pin-with-label > svg, .vsu-pin-label"))
          : [element.firstElementChild ?? element];
        return parts.map((part) => {
          const { left, top, right, bottom } = part.getBoundingClientRect();
          return { id, left, top, right, bottom };
        });
      });
      const ids = overlappingMarkerTargetIds(targets, item.id);
      if (ids.length > 1) {
        lastChoiceActivationRef.current = activationId;
        choiceTriggerRef.current = item.id;
        choiceOpenRef.current = true;
        setMarkerChoice({ ids, activation });
        return false;
      }
    }
    interactionGateway.dispatch(activation);
  }, [interactionGateway, map, navigationOwnsViewport]);

  const closeMarkerChoice = useCallback(() => {
    choiceOpenRef.current = false;
    setMarkerChoice(null);
  }, []);
  const chooseMarker = useCallback((id: string) => {
    if (!choiceOpenRef.current || !markerChoice?.ids.includes(id)) return;
    // Confirmation moves focus to the chosen marker. Dismissal keeps the
    // original trigger, so neither path strands focus on a removed button.
    choiceTriggerRef.current = id;
    closeMarkerChoice();
    setConfirmedMarkerChoice({ itemId: id, activationId: markerChoice.activation.activationId });
    interactionGateway.dispatch({ ...markerChoice.activation, itemId: id });
  }, [closeMarkerChoice, interactionGateway, markerChoice]);
  useEffect(() => {
    if (keyboardSelectedMarkerIdRef.current !== selectedId) {
      keyboardSelectedMarkerIdRef.current = null;
    }
  }, [selectedId]);
  const handleMarkerSelect = useCallback((item: MapItem) => {
    dispatchMarkerSelection(item.id);
  }, [dispatchMarkerSelection]);
  const handleMarkerDeselect = useCallback(() => {
    dispatchBackground();
  }, [dispatchBackground]);
  const handleMarkerDirections = useCallback((item: MapItem) => {
    return dispatchDirections(item);
  }, [dispatchDirections]);

  const handlePlainMapInteraction = useCallback((
    target: HTMLElement | null,
    point: { lat: number; lng: number } | undefined,
    activationId: string,
  ) => {
    if (!target) {
      return;
    }

    if (target.closest(MAP_INTERACTIVE_SELECTOR)) {
      return;
    }

    interactionGateway.dispatch({ type: "background", target: "background", activationId, point });
  }, [interactionGateway]);

  useEffect(() => {
    const container = map.getContainer();

    const handleZoomEnd = () => {
      setZoom(markerZoom(map.getZoom()));
    };

    const closeOpenTooltip = () => {
      if (!container.querySelector(".leaflet-tooltip")) return;
      map.eachLayer((layer) => {
        const tooltipLayer = layer as {
          closeTooltip?: () => void;
          getTooltip?: () => unknown;
        };

        if (tooltipLayer.getTooltip?.() && tooltipLayer.closeTooltip) {
          tooltipLayer.closeTooltip();
        }
      });
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        !target ||
        !container.contains(target) ||
        target.closest(MAP_INTERACTIVE_SELECTOR) ||
        !isPrimaryPointerActivation(event as PointerActivationEvent)
      ) {
        backgroundPointerRef.current = null;
        return;
      }

      backgroundCancelledAtRef.current = null;
      backgroundPointerRef.current = createPointerActivation(
        "background",
        event as PointerActivationEvent,
      );
    };

    const handlePointerUp = (event: PointerEvent) => {
      const activation = backgroundPointerRef.current;
      backgroundPointerRef.current = null;
      if (
        !activation ||
        !isPrimaryPointerActivation(event as PointerActivationEvent) ||
        !isPointerTap(activation, event as PointerActivationEvent)
      ) {
        if (activation) backgroundCancelledAtRef.current = Date.now();
        return;
      }

      const target = event.target as HTMLElement | null;
      if (!target || !container.contains(target) || target.closest(MAP_INTERACTIVE_SELECTOR)) {
        return;
      }

      const latlng = map.mouseEventToLatLng(event as unknown as MouseEvent);
      backgroundCompatibilityRef.current = {
        activationId: activation.activationId,
        modality: activation.pointerType,
        pointerId: event.pointerId,
        at: Date.now(),
      };
      handlePlainMapInteraction(
        target,
        { lat: latlng.lat, lng: latlng.lng },
        activation.activationId,
      );
    };

    const handlePointerCancel = () => {
      backgroundPointerRef.current = null;
      backgroundCompatibilityRef.current = null;
      backgroundCancelledAtRef.current = Date.now();
    };

    const handleClick = (event: MouseEvent) => {
      const pointerEvent = event as MouseEvent & { pointerId?: number; pointerType?: string };
      const target = event.target as HTMLElement | null;
      if (target && !container.contains(target)) {
        return;
      }
      if (!target || target.closest(MAP_INTERACTIVE_SELECTOR)) {
        return;
      }

      const now = Date.now();
      const cancelledAt = backgroundCancelledAtRef.current;
      if (cancelledAt !== null) {
        backgroundCancelledAtRef.current = null;
        backgroundCompatibilityRef.current = null;
        if (now - cancelledAt < 700) return;
      }
      const compatibility = backgroundCompatibilityRef.current;
      const isCompatibility = compatibility
        ? shouldDedupeCompatibilityClick(
            compatibility,
            { pointerId: pointerEvent.pointerId, detail: event.detail },
            now,
          )
        : false;
      backgroundCompatibilityRef.current = null;
      const activationId = isCompatibility
        ? compatibility?.activationId ?? `background:click:${event.timeStamp}`
        : `background:click:${pointerEvent.pointerId ?? "mouse"}:${event.timeStamp}`;
      const latlng = map.mouseEventToLatLng(event);
      handlePlainMapInteraction(
        target,
        { lat: latlng.lat, lng: latlng.lng },
        activationId,
      );
    };

    map.on("zoomend", handleZoomEnd);
    map.on("zoomstart", closeOpenTooltip);
    map.on("movestart", closeOpenTooltip);
    map.on("dragstart", closeOpenTooltip);
    container.addEventListener("pointerdown", handlePointerDown, true);
    container.addEventListener("pointerup", handlePointerUp, true);
    container.addEventListener("pointercancel", handlePointerCancel, true);
    container.addEventListener("lostpointercapture", handlePointerCancel, true);
    document.addEventListener("click", handleClick, true);

    return () => {
      map.off("zoomend", handleZoomEnd);
      map.off("zoomstart", closeOpenTooltip);
      map.off("movestart", closeOpenTooltip);
      map.off("dragstart", closeOpenTooltip);
      container.removeEventListener("pointerdown", handlePointerDown, true);
      container.removeEventListener("pointerup", handlePointerUp, true);
      container.removeEventListener("pointercancel", handlePointerCancel, true);
      container.removeEventListener("lostpointercapture", handlePointerCancel, true);
      document.removeEventListener("click", handleClick, true);
      backgroundPointerRef.current = null;
      backgroundCompatibilityRef.current = null;
      backgroundCancelledAtRef.current = null;
    };
  }, [handlePlainMapInteraction, map]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const currentSelectedId = selectedIdRef.current;
      if (!currentSelectedId || choiceOpenRef.current) return;
      if (shouldHandleMapSelectionEscape(event)) {
        const keyboardMarkerId = keyboardSelectedMarkerIdRef.current;
        const restoreMarkerId = keyboardMarkerId === currentSelectedId ? currentSelectedId : null;
        onClearSelectionRef.current?.();

        if (!restoreMarkerId) return;

        const restoreFocus = () => {
          escapeFocusFrameRef.current = null;
          const markerElements = map
            .getContainer()
            .querySelectorAll<HTMLElement>(".leaflet-marker-icon");
          focusConnectedMarker(markerElements, restoreMarkerId);
        };

        if (typeof requestAnimationFrame === "function") {
          escapeFocusFrameRef.current = requestAnimationFrame(restoreFocus);
        } else {
          queueMicrotask(restoreFocus);
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (escapeFocusFrameRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(escapeFocusFrameRef.current);
      }
      escapeFocusFrameRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    if (map.getContainer().dataset.campus3dActive === "true") {
      prevSelectedId.current = selectedId ?? null;
      previousViewRef.current = null;
      return;
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cameraPolicy = getMapCameraPolicy({
      owner: "selection",
      navigationOwnsViewport,
      reducedMotion,
    });

    if (selectedId && selectedId !== prevSelectedId.current) {
      const selected = items.find((m) => m.id === selectedId);
      if (selected && cameraPolicy.shouldMove) {
        previousViewRef.current = getCurrentView();
        const center: [number, number] = [selected.coordinates.lat, selected.coordinates.lng];
        const zoom = Math.max(map.getZoom(), flyZoom);
        if (cameraPolicy.animate) {
          map.flyTo(center, zoom, { duration: 0.6 });
        } else {
          map.setView(center, zoom, { animate: false });
        }
      }
      prevSelectedId.current = selectedId;
    } else if (!selectedId && prevSelectedId.current !== null) {
      const nextView = getViewAfterDeselect(getCurrentView(), previousViewRef.current);
      if (cameraPolicy.shouldMove) {
        const center: [number, number] = [nextView.center.lat, nextView.center.lng];
        if (cameraPolicy.animate) {
          map.flyTo(center, nextView.zoom, { duration: 0.5 });
        } else {
          map.setView(center, nextView.zoom, { animate: false });
        }
      }
      previousViewRef.current = null;
      prevSelectedId.current = null;
    }
  }, [selectedId, items, map, flyZoom, getCurrentView, navigationOwnsViewport]);

  const choiceItems = markerChoice
    ? markerChoice.ids.flatMap((id) => items.filter((item) => item.id === id))
    : [];

  return (
    <>
      <MapMarkers
        items={items}
        selectedId={selectedId}
        confirmedMarkerChoice={confirmedMarkerChoice}
        routeDestinationId={routeDestinationId}
        minimizeNonDestinationMarkers={minimizeNonDestinationMarkers}
        zoom={zoom}
        onSelect={handleMarkerSelect}
        onMarkerActivate={handleMarkerActivate}
        onMarkerTapOverride={onMarkerTapOverride}
        onDeselect={handleMarkerDeselect}
        onDirections={handleMarkerDirections}
      />
      <Dialog open={markerChoice !== null} onOpenChange={(open) => {
        if (!open) closeMarkerChoice();
      }}>
        <DialogContent
          className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const id = choiceTriggerRef.current;
            choiceTriggerRef.current = null;
            if (id) focusConnectedMarker(
              map.getContainer().querySelectorAll<HTMLElement>(".leaflet-marker-icon[data-map-item-id]"),
              id,
            );
          }}
        >
          <DialogTitle>Choose a map location</DialogTitle>
          <DialogDescription>These map pins overlap. Select the location you want to open.</DialogDescription>
          <div className="grid gap-2">
            {choiceItems.map((item) => (
              <Button key={item.id} type="button" variant="outline"
                className="min-h-11 justify-start whitespace-normal text-left"
                onClick={() => chooseMarker(item.id)}
              >
                {item.name}{item.kind !== "boarding_house" && item.code ? ` (${item.code})` : ""}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
