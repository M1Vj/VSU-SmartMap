"use client";

import { memo, useMemo, useEffect, useLayoutEffect, useRef, useCallback, useState } from "react";
import { Marker, Tooltip, Popup, useMap } from "@/components/map/leaflet-react";
import { divIcon, type DivIcon, type Marker as LeafletMarker, type Popup as LeafletPopup } from "leaflet";
import {
  getPinAssetForCategory,
  getBoardingHousePinAsset,
  formatBoardingHousePinPrice,
} from "@/lib/map/pins";
import type { MapItem } from "@/lib/types/map";
import type { Facility } from "@/lib/types/facility";
import { MapPopupCard } from "./map-popup-card";
import { BoardingHouseMapPopupCard } from "./boarding-house-map-popup-card";
import { MapMarkerPopupShell } from "./map-marker-popup-shell";
import { useApp } from "@/lib/context/app-context";
import {
  createMarkerPopupLifecycleController,
  type MarkerPopupModality,
} from "@/lib/map/popup-lifecycle";
import {
  shouldDeselectAfterPopupClose,
  type MarkerPopupCloseReason,
} from "@/lib/map/popup-close";
import {
  createPointerActivation,
  isPrimaryCompatibilityClick,
  isPrimaryPointerActivation,
  isPointerTap,
  shouldDedupeCompatibilityClick,
  type PointerActivation,
  type PointerActivationEvent,
} from "@/lib/map/pointer-activation";
import {
  computePopupAutoPanPadding,
  DEFAULT_POPUP_AUTO_PAN_PADDING,
  resetPopupAutoPanPaddingIfNeeded,
  shouldRemeasurePopupObstacleMutations,
  type PopupAutoPanPadding,
  type PopupObstacleRect,
} from "@/lib/map/map-popup-clearance";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const TOOLTIP_OFFSET: [number, number] = [0, -10];
const LEAFLET_TOP_TOOLTIP_MARGIN_PX = 6;

export type MapMarkerActivationHandler = (
  item: MapItem,
  activationId: string,
  modality: MarkerPopupModality,
) => false | void;

type MapMarkerProps = {
  item: MapItem;
  isSelected?: boolean;
  confirmedChoiceId?: string;
  isRouteDestination?: boolean;
  forceMinimized?: boolean;
  zoom: number;
  onSelect?: (item: MapItem) => void;
  onMarkerTapOverride?: (item: MapItem) => void;
  onMarkerActivate?: MapMarkerActivationHandler;
  onDeselect?: () => void;
  onDirections?: (item: MapItem) => number | null;
};

export const MapMarker = memo(function MapMarker({
  item,
  isSelected = false,
  confirmedChoiceId,
  isRouteDestination = false,
  forceMinimized = false,
  zoom,
  onSelect,
  onMarkerTapOverride,
  onMarkerActivate,
  onDeselect,
  onDirections,
}: MapMarkerProps) {
  const { setFacilitySheetOpen } = useApp();
  const map = useMap();
  const isMinimized = !isRouteDestination && (forceMinimized || zoom < 16);
  // Label shows only at high zoom and ONLY if NOT selected (avoids redundancy)
  const showSideLabel = zoom >= 18.5 && !isSelected && !forceMinimized;
  const hideTooltip = showSideLabel || isSelected;

  const { icon, tooltipAnchorY }: { icon: DivIcon; tooltipAnchorY: number } = useMemo(() => {
    const pin =
      item.kind === "boarding_house"
        ? getBoardingHousePinAsset({
            priceMin: item.summary.priceMin,
            name: item.name,
            selected: isSelected,
            minimized: isMinimized,
          })
        : getPinAssetForCategory(item.category ?? "academic", {
            selected: isSelected,
            minimized: isMinimized,
            label: showSideLabel ? item.name : undefined,
          });

    return {
      icon: divIcon({
        html: pin.html,
        className: pin.className,
        iconSize: pin.iconSize,
        iconAnchor: pin.iconAnchor,
        tooltipAnchor: pin.tooltipAnchor,
      }),
      tooltipAnchorY: Math.max(
        0,
        -(pin.tooltipAnchor[1] + TOOLTIP_OFFSET[1]) + LEAFLET_TOP_TOOLTIP_MARGIN_PX,
      ),
    };
  }, [item, isSelected, isMinimized, showSideLabel]);

  const position: [number, number] = [item.coordinates.lat, item.coordinates.lng];
  const markerRef = useRef<LeafletMarker>(null);
  const popupRef = useRef<LeafletPopup>(null);
  const lastConfirmedChoiceRef = useRef<string | undefined>(undefined);
  const [readyMarker, setReadyMarker] = useState<LeafletMarker | null>(null);
  const compatibilityActivationRef = useRef<{
    activationId: string;
    modality: "mouse" | "touch" | "pen" | "keyboard";
    pointerId: number | null;
    at: number;
  } | null>(null);
  const pointerActivationRef = useRef<PointerActivation | null>(null);
  const cancelledPointerAtRef = useRef<number | null>(null);
  const selectedRef = useRef(isSelected);
  useIsomorphicLayoutEffect(() => {
    selectedRef.current = isSelected;
  }, [isSelected]);
  const lastActivationModalityRef = useRef<MarkerPopupModality>("mouse");
  const popupOpenFrameRef = useRef<number | null>(null);
  const popupOpenGenerationRef = useRef(0);
  const popupFocusFrameRef = useRef<number | null>(null);
  const markerRestoreFrameRef = useRef<number | null>(null);
  const markerRestoreGenerationRef = useRef(0);
  const [popupAutoPanPadding, setPopupAutoPanPadding] = useState<PopupAutoPanPadding>(
    DEFAULT_POPUP_AUTO_PAN_PADDING,
  );
  const popupLifecycle = useMemo(() => createMarkerPopupLifecycleController(), []);

  const cancelPopupOpen = useCallback(() => {
    popupOpenGenerationRef.current += 1;
    const frameId = popupOpenFrameRef.current;
    if (frameId === null) return;
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
    popupOpenFrameRef.current = null;
  }, []);

  const cancelPopupFocus = useCallback(() => {
    const frameId = popupFocusFrameRef.current;
    if (frameId === null) return;
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
    popupFocusFrameRef.current = null;
  }, []);

  const cancelMarkerRestoreFocus = useCallback(() => {
    markerRestoreGenerationRef.current += 1;
    const frameId = markerRestoreFrameRef.current;
    if (frameId === null) return;
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
    markerRestoreFrameRef.current = null;
  }, []);

  const requestMarkerRestoreFocus = useCallback(() => {
    cancelMarkerRestoreFocus();
    const generation = ++markerRestoreGenerationRef.current;
    const restoreCurrentMarkerFocus = () => {
      markerRestoreFrameRef.current = null;
      if (markerRestoreGenerationRef.current !== generation) return;
      const element = markerRef.current?.getElement();
      if (!element?.isConnected) return;
      element.focus();
    };
    if (typeof requestAnimationFrame === "function") {
      markerRestoreFrameRef.current = requestAnimationFrame(restoreCurrentMarkerFocus);
    } else {
      queueMicrotask(restoreCurrentMarkerFocus);
    }
  }, [cancelMarkerRestoreFocus]);

  const closePopup = useCallback((reason: MarkerPopupCloseReason) => {
    cancelPopupOpen();
    cancelPopupFocus();
    cancelMarkerRestoreFocus();
    const closed = popupLifecycle.close(reason, {
      closePopup: () => popupRef.current?.remove(),
      onDeselect: () => {
        if (shouldDeselectAfterPopupClose(selectedRef.current, reason)) {
          onDeselect?.();
        }
      },
      restoreMarkerFocus: requestMarkerRestoreFocus,
    });
    return closed;
  }, [cancelMarkerRestoreFocus, cancelPopupFocus, cancelPopupOpen, onDeselect, popupLifecycle, requestMarkerRestoreFocus]);

  useEffect(() => () => {
    cancelPopupOpen();
    cancelPopupFocus();
    cancelMarkerRestoreFocus();
  }, [cancelMarkerRestoreFocus, cancelPopupFocus, cancelPopupOpen]);

  const requestPopupOpen = useCallback((fromActivation = false) => {
    const marker = markerRef.current;
    if (!marker || onMarkerTapOverride) return;
    if (!fromActivation && (popupRef.current?.isOpen() || popupOpenFrameRef.current !== null)) return;
    if (fromActivation) {
      cancelPopupOpen();
      cancelPopupFocus();
      cancelMarkerRestoreFocus();
      popupLifecycle.selectionChanged(true);
    }
    const generation = ++popupOpenGenerationRef.current;
    const openAfterAcceptedSelection = () => {
      popupOpenFrameRef.current = null;
      if (popupOpenGenerationRef.current !== generation) return;
      if (map.getContainer().dataset.campus3dActive === "true") return;
      if (!selectedRef.current || onMarkerTapOverride || popupRef.current?.isOpen()) return;
      marker.closeTooltip();
      popupRef.current?.setLatLng(marker.getLatLng()).openOn(map);
    };
    if (typeof requestAnimationFrame === "function") {
      popupOpenFrameRef.current = requestAnimationFrame(openAfterAcceptedSelection);
    } else {
      queueMicrotask(openAfterAcceptedSelection);
    }
  }, [cancelMarkerRestoreFocus, cancelPopupFocus, cancelPopupOpen, map, onMarkerTapOverride, popupLifecycle]);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;

    marker.closeTooltip();

    if (isSelected && !onMarkerTapOverride) requestPopupOpen();

    if (onMarkerTapOverride) {
      cancelPopupOpen();
      if (popupRef.current?.isOpen()) closePopup("selection-transfer");
      if (!isSelected) popupLifecycle.selectionChanged(false);
      return;
    }

    if (!isSelected) {
      cancelPopupOpen();
      if (popupRef.current?.isOpen()) closePopup("selection-transfer");
      popupLifecycle.selectionChanged(false);
      return;
    }
  }, [cancelPopupOpen, closePopup, isSelected, onMarkerTapOverride, popupLifecycle, requestPopupOpen]);

  useEffect(() => {
    if (!confirmedChoiceId || !isSelected || lastConfirmedChoiceRef.current === confirmedChoiceId) return;
    lastConfirmedChoiceRef.current = confirmedChoiceId;
    requestPopupOpen(true);
  }, [confirmedChoiceId, isSelected, requestPopupOpen]);

  useEffect(() => {
    const element = readyMarker?.getElement();
    if (!element) return;
    element.dataset.mapItemId = item.id;
    return () => {
      if (element.dataset.mapItemId === item.id) delete element.dataset.mapItemId;
    };
  }, [item.id, readyMarker]);

  const syncTooltipAnchor = useCallback(
    (marker: LeafletMarker | null | undefined, updateIfOpen = false) => {
      const tooltip = marker?.getTooltip();
      if (!tooltip) return;
      const value = `${tooltipAnchorY}px`;
      const content = tooltip.getContent();
      if (content && typeof content !== "string" && "style" in content) {
        content.style.setProperty("--vsu-tooltip-anchor-y", value);
      }
      tooltip.getElement()?.style.setProperty("--vsu-tooltip-anchor-y", value);
      if (updateIfOpen && tooltip.isOpen()) {
        tooltip.update();
      }
    },
    [tooltipAnchorY],
  );

  useEffect(() => {
    syncTooltipAnchor(readyMarker, true);
  }, [item.name, readyMarker, syncTooltipAnchor]);

  useEffect(() => {
    if (hideTooltip) {
      markerRef.current?.closeTooltip();
    }
  }, [hideTooltip, icon]);

  useEffect(() => {
    if (!isSelected || onMarkerTapOverride) {
      setPopupAutoPanPadding((current) =>
        resetPopupAutoPanPaddingIfNeeded(current),
      );
      return;
    }

    const mapContainer = map.getContainer();
    const obstacleSelector = '[data-map-popup-obstacle="top"], [data-map-popup-obstacle="bottom"]';
    const obstacleRoot =
      mapContainer.closest<HTMLElement>("#map-panel") ??
      mapContainer.parentElement ??
      (typeof document === "undefined" ? null : document.body);
    if (!obstacleRoot) return;

    let disposed = false;
    let measurementFrame: number | null = null;
    const scheduleMeasure = () => {
      if (disposed || measurementFrame !== null) return;
      if (typeof requestAnimationFrame === "function") {
        measurementFrame = requestAnimationFrame(() => {
          measurementFrame = null;
          if (disposed) return;
          measurePopupClearance();
        });
        return;
      }
      measurementFrame = -1;
      queueMicrotask(() => {
        measurementFrame = null;
        if (disposed) return;
        measurePopupClearance();
      });
    };
    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(scheduleMeasure);
    const refreshResizeObserverTargets = () => {
      resizeObserver?.observe(mapContainer);
      obstacleRoot.querySelectorAll<HTMLElement>(obstacleSelector).forEach((element) => {
        resizeObserver?.observe(element);
      });
    };
    const measurePopupClearance = () => {
      const mapRect = mapContainer.getBoundingClientRect();
      const obstacles = Array.from(
        obstacleRoot.querySelectorAll<HTMLElement>(obstacleSelector),
      ).flatMap((element): PopupObstacleRect[] => {
        if (!element.isConnected) return [];
        const computedStyle = window.getComputedStyle(element);
        if (computedStyle.display === "none" || computedStyle.visibility === "hidden") return [];
        const side = element.dataset.mapPopupObstacle;
        if (side !== "top" && side !== "bottom") return [];
        const rect = element.getBoundingClientRect();
        if (
          !(rect.width > 0) ||
          !(rect.height > 0) ||
          rect.bottom <= mapRect.top ||
          rect.top >= mapRect.bottom ||
          rect.right <= mapRect.left ||
          rect.left >= mapRect.right
        ) {
          return [];
        }
        return [{
          side,
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
          connected: true,
          visible: true,
        }];
      });
      const nextPadding = computePopupAutoPanPadding({
          mapRect,
          obstacles,
        });
      setPopupAutoPanPadding((current) =>
        current.top === nextPadding.top && current.bottom === nextPadding.bottom
          ? current
          : nextPadding,
      );
      refreshResizeObserverTargets();
    };

    measurePopupClearance();
    const nodeContainsObstacle = (node: Node) => {
      if (!(node instanceof Element)) return false;
      return node.matches(obstacleSelector) || node.querySelector(obstacleSelector) !== null;
    };
    const mutationObserver = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver((mutations) => {
          const summaries = mutations.map((mutation) => {
            const target = mutation.target instanceof Element ? mutation.target : null;
            const targetMatchesObstacle = Boolean(
              target?.matches(obstacleSelector) || target?.closest(obstacleSelector),
            );
            const changedSubtreeContainsObstacle = mutation.type === "childList" && [
              ...Array.from(mutation.addedNodes),
              ...Array.from(mutation.removedNodes),
            ].some(nodeContainsObstacle);
            return {
              type: mutation.type === "attributes" ? "attributes" as const : "childList" as const,
              targetMatchesObstacle,
              changedSubtreeContainsObstacle,
            };
          });
          if (shouldRemeasurePopupObstacleMutations(summaries)) scheduleMeasure();
        });
    mutationObserver?.observe(obstacleRoot, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "data-map-popup-obstacle"],
    });
    const handleWindowResize = scheduleMeasure;
    const handleMapResize = scheduleMeasure;
    window.addEventListener("resize", handleWindowResize);
    map.on("resize", handleMapResize);

    return () => {
      disposed = true;
      if (measurementFrame !== null) {
        if (measurementFrame > 0 && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(measurementFrame);
        }
        measurementFrame = null;
      }
      if (mutationObserver) mutationObserver.disconnect();
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("resize", handleWindowResize);
      map.off("resize", handleMapResize);
    };
  }, [isSelected, onMarkerTapOverride, map]);

  useEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    popup.options.autoPanPaddingTopLeft = [12, popupAutoPanPadding.top];
    popup.options.autoPanPaddingBottomRight = [12, popupAutoPanPadding.bottom];
    popup.update();
  }, [popupAutoPanPadding, readyMarker, isSelected]);

  useEffect(() => {
    const marker = markerRef.current;
    const element = marker?.getElement();
    if (!marker || !element || !onMarkerActivate) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!isPrimaryPointerActivation(event as PointerActivationEvent)) {
        pointerActivationRef.current = null;
        return;
      }
      pointerActivationRef.current = createPointerActivation(item.id, event as PointerActivationEvent);
      element.setPointerCapture?.(event.pointerId);
    };
    const handlePointerUp = (event: PointerEvent) => {
      const activation = pointerActivationRef.current;
      pointerActivationRef.current = null;
      if (
        !activation ||
        !isPrimaryPointerActivation(event as PointerActivationEvent) ||
        !isPointerTap(activation, event as PointerActivationEvent)
      ) {
        cancelledPointerAtRef.current = Date.now();
        element.releasePointerCapture?.(event.pointerId);
        return;
      }
      const modality = event.pointerType === "touch" || event.pointerType === "pen" ? event.pointerType : "mouse";
      const activationId = activation.activationId;
      compatibilityActivationRef.current = { activationId, modality, pointerId: event.pointerId, at: Date.now() };
      markerRef.current?.closeTooltip();
      lastActivationModalityRef.current = modality;
      const reopen = isSelected ? () => requestPopupOpen(true) : undefined;
      if (onMarkerActivate(item, activationId, modality) !== false) reopen?.();
      element.releasePointerCapture?.(event.pointerId);
    };
    const handlePointerCancel = () => {
      pointerActivationRef.current = null;
      cancelledPointerAtRef.current = Date.now();
    };
    const handleLostPointerCapture = () => {
      if (pointerActivationRef.current) {
        pointerActivationRef.current = null;
        cancelledPointerAtRef.current = Date.now();
      }
    };

    element.addEventListener("pointerdown", handlePointerDown);
    element.addEventListener("pointerup", handlePointerUp);
    element.addEventListener("pointercancel", handlePointerCancel);
    element.addEventListener("lostpointercapture", handleLostPointerCapture);
    return () => {
      element.removeEventListener("pointerdown", handlePointerDown);
      element.removeEventListener("pointerup", handlePointerUp);
      element.removeEventListener("pointercancel", handlePointerCancel);
      element.removeEventListener("lostpointercapture", handleLostPointerCapture);
      pointerActivationRef.current = null;
    };
  }, [icon, isSelected, item, onMarkerActivate, onMarkerTapOverride, requestPopupOpen]);

  const handleDetails = useCallback(() => {
    return closePopup("action");
  }, [closePopup]);

  const handleViewDetails = useCallback(() => {
    if (!handleDetails()) return;
    setFacilitySheetOpen(true);
  }, [handleDetails, setFacilitySheetOpen]);

  const handleDirections = useCallback(() => {
    return popupLifecycle.navigate(
      () => {
        const nextRequestId = onDirections?.(item);
        return typeof nextRequestId === "number" ? nextRequestId : null;
      },
      {
        closePopup: () => popupRef.current?.remove(),
      },
    );
  }, [item, onDirections, popupLifecycle]);

  const accessibleName =
    item.kind === "boarding_house"
      ? (() => {
          const price = formatBoardingHousePinPrice(item.summary.priceMin);
          return price ? `${item.name} — ${price}/month` : `${item.name} — boarding house`;
        })()
      : "code" in item && item.code
        ? `${item.name} (${item.code})`
        : item.name;

  return (
    <Marker
      key={item.id}
      position={position}
      ref={markerRef}
      onReady={setReadyMarker}
      icon={icon}
      keyboard
      riseOnHover
      zIndexOffset={isSelected || isRouteDestination ? 1000 : 0}
      alt={accessibleName}
      eventHandlers={{
        click: (event) => {
          markerRef.current?.closeTooltip();
          const original = (event as {
            originalEvent?: MouseEvent & {
              pointerId?: number;
              pointerType?: string;
              isPrimary?: boolean;
            };
          }).originalEvent;
          if (!isPrimaryCompatibilityClick({ button: original?.button, isPrimary: original?.isPrimary })) {
            return;
          }
          const cancelledAt = cancelledPointerAtRef.current;
          if (cancelledAt !== null && Date.now() - cancelledAt < 700) {
            cancelledPointerAtRef.current = null;
            return;
          }
          const compatibility = compatibilityActivationRef.current && shouldDedupeCompatibilityClick(
            compatibilityActivationRef.current,
            { pointerId: original?.pointerId, detail: original?.detail },
            Date.now(),
          )
            ? compatibilityActivationRef.current
            : null;
          compatibilityActivationRef.current = null;
          const activationId = compatibility?.activationId ?? `${item.id}:mouse:${original?.pointerId ?? "mouse"}:${original?.timeStamp ?? Date.now()}`;
          const modality = compatibility?.modality ?? (original?.pointerType === "touch" || original?.pointerType === "pen" ? original.pointerType : "mouse");
          lastActivationModalityRef.current = modality;
          const reopen = isSelected ? () => requestPopupOpen(true) : undefined;
          if (onMarkerActivate?.(item, activationId, modality) !== false) reopen?.();
          if (onMarkerActivate) return;
          if (onMarkerTapOverride) {
            onMarkerTapOverride(item);
            return;
          }
          onSelect?.(item);
        },
        keydown: (event) => {
          const original = (event as { originalEvent?: KeyboardEvent }).originalEvent;
          const key = original?.key;
          if (key === "Enter" || key === " " || key === "Spacebar") {
            original?.preventDefault();
            markerRef.current?.closeTooltip();
            const activationId = `${item.id}:keyboard:${original?.timeStamp ?? Date.now()}`;
            lastActivationModalityRef.current = "keyboard";
            const reopen = isSelected ? () => requestPopupOpen(true) : undefined;
            compatibilityActivationRef.current = { activationId, modality: "keyboard", pointerId: null, at: Date.now() };
            if (onMarkerActivate?.(item, activationId, "keyboard") !== false) reopen?.();
            if (onMarkerActivate) return;
            if (onMarkerTapOverride) {
              onMarkerTapOverride(item);
              return;
            }
            onSelect?.(item);
          }
        },
        mouseout: () => {
          markerRef.current?.closeTooltip();
        },
        tooltipopen: () => {
          syncTooltipAnchor(markerRef.current);
        },
        popupopen: () => {
          markerRef.current?.closeTooltip();
          if (onMarkerTapOverride) {
            popupRef.current?.remove();
            return;
          }
          popupLifecycle.opened(lastActivationModalityRef.current, () => {
            cancelPopupFocus();
            const focusFirstControl = () => {
              popupFocusFrameRef.current = null;
              if (!selectedRef.current || !popupRef.current?.isOpen()) return;
              popupRef.current?.getElement()
                ?.querySelector<HTMLElement>('[data-map-popup-first-control="true"]')
                ?.focus();
            };
            if (typeof requestAnimationFrame === "function") {
              popupFocusFrameRef.current = requestAnimationFrame(focusFirstControl);
            } else {
              queueMicrotask(focusFirstControl);
            }
          });
        },
      }}
      title={accessibleName}
    >
      {item.name && (
        <Tooltip
          direction="top"
          offset={TOOLTIP_OFFSET}
          opacity={hideTooltip ? 0 : 1}
          className={hideTooltip ? "hidden" : undefined}
        >
          {item.name}
        </Tooltip>
      )}
      {/* Marker activation owns the popup. Leaflet must not toggle it on
          a click while the selection layer is still waiting for a choice. */}
      {!onMarkerTapOverride && (
        <Popup
          ref={popupRef}
          manualActivation
          offset={[0, -20]}
          className="map-popup-card"
          closeButton={false}
          closeOnClick={false}
          closeOnEscapeKey={false}
          autoPan
          autoPanPaddingTopLeft={[12, popupAutoPanPadding.top]}
          autoPanPaddingBottomRight={[12, popupAutoPanPadding.bottom]}
        >
          {isSelected && (
            <MapMarkerPopupShell
              label={accessibleName}
              onClose={() => closePopup("dismiss")}
            >
              {item.kind === "boarding_house" ? (
                <BoardingHouseMapPopupCard
                  listing={item.summary}
                  onDetails={handleDetails}
                  onDirections={handleDirections}
                />
              ) : (
                <MapPopupCard
                  facility={item as unknown as Facility}
                  onViewDetails={handleViewDetails}
                  onDirections={handleDirections}
                />
              )}
            </MapMarkerPopupShell>
          )}
        </Popup>
      )}
    </Marker>
  );
});
