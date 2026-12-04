"use client";

import L from "leaflet";
import { useEffect } from "react";
import { useMap } from "@/components/map/leaflet-react";
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from "@/lib/constants/map";
import { createLeafletContinuousZoom } from "@/lib/map/leaflet-continuous-zoom";
import {
  handleZoomControlKey,
  MAP_LEAFLET_ZOOM_OPTIONS,
  nextZoomTarget,
} from "@/lib/map/wheel-zoom";

const MAP_ZOOM_STEP = MAP_LEAFLET_ZOOM_OPTIONS.zoomDelta;

export function ContinuousZoomControl({
  position = "bottomleft",
}: {
  position?: L.ControlPosition;
} = {}) {
  const map = useMap();

  useEffect(() => {
    const engine = createLeafletContinuousZoom(map, {
      wheelDelta: L.DomEvent.getWheelDelta,
    });
    const control = new L.Control({ position });
    let zoomIn: HTMLAnchorElement | undefined;
    let zoomOut: HTMLAnchorElement | undefined;

    const updateDisabledState = () => {
      const targetZoom = engine.getTargetZoom();
      const atMin = targetZoom <= MAP_MIN_ZOOM;
      const atMax = targetZoom >= MAP_MAX_ZOOM;
      zoomIn?.classList.toggle("leaflet-disabled", atMax);
      zoomOut?.classList.toggle("leaflet-disabled", atMin);
      zoomIn?.setAttribute("aria-disabled", String(atMax));
      zoomOut?.setAttribute("aria-disabled", String(atMin));
    };

    const zoomBy = (delta: number) => {
      const targetZoom = engine.getTargetZoom();
      const nextZoom = nextZoomTarget(targetZoom, delta, MAP_MIN_ZOOM, MAP_MAX_ZOOM);
      if (nextZoom === targetZoom) {
        updateDisabledState();
        return;
      }
      engine.zoomBy(nextZoom - targetZoom);
      updateDisabledState();
    };
    const handleZoomIn = (event: Event) => {
      L.DomEvent.stop(event);
      zoomBy(MAP_ZOOM_STEP);
    };
    const handleZoomOut = (event: Event) => {
      L.DomEvent.stop(event);
      zoomBy(-MAP_ZOOM_STEP);
    };
    const handleZoomInKeyDown = (event: Event) => {
      handleZoomControlKey(
        event as KeyboardEvent,
        engine.getTargetZoom() >= MAP_MAX_ZOOM,
        () => zoomBy(MAP_ZOOM_STEP),
      );
    };
    const handleZoomOutKeyDown = (event: Event) => {
      handleZoomControlKey(
        event as KeyboardEvent,
        engine.getTargetZoom() <= MAP_MIN_ZOOM,
        () => zoomBy(-MAP_ZOOM_STEP),
      );
    };
    const syncTargetZoom = () => {
      engine.syncToMap();
      updateDisabledState();
    };
    const handleZoomEnd = syncTargetZoom;
    const handleDragStart = syncTargetZoom;

    control.onAdd = () => {
      const container = L.DomUtil.create("div", "leaflet-control-zoom leaflet-bar");
      zoomIn = L.DomUtil.create("a", "leaflet-control-zoom-in", container);
      zoomOut = L.DomUtil.create("a", "leaflet-control-zoom-out", container);
      zoomIn.href = "#";
      zoomOut.href = "#";
      zoomIn.innerHTML = '<span aria-hidden="true">+</span>';
      zoomOut.innerHTML = '<span aria-hidden="true">&#x2212;</span>';
      zoomIn.title = "Zoom in";
      zoomOut.title = "Zoom out";
      for (const [element, label] of [
        [zoomIn, "Zoom in"],
        [zoomOut, "Zoom out"],
      ] as const) {
        element.setAttribute("role", "button");
        element.setAttribute("aria-label", label);
      }
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);
      L.DomEvent.on(container, "keydown", L.DomEvent.stopPropagation);
      L.DomEvent.on(zoomIn, "click", handleZoomIn);
      L.DomEvent.on(zoomOut, "click", handleZoomOut);
      L.DomEvent.on(zoomIn, "keydown", handleZoomInKeyDown);
      L.DomEvent.on(zoomOut, "keydown", handleZoomOutKeyDown);
      updateDisabledState();
      return container;
    };

    map.on("zoomend", handleZoomEnd);
    map.on("dragstart", handleDragStart);
    control.addTo(map);

    return () => {
      map.off("zoomend", handleZoomEnd);
      map.off("dragstart", handleDragStart);
      engine.dispose();
      if (zoomIn) {
        L.DomEvent.off(zoomIn, "click", handleZoomIn);
        L.DomEvent.off(zoomIn, "keydown", handleZoomInKeyDown);
      }
      if (zoomOut) {
        L.DomEvent.off(zoomOut, "click", handleZoomOut);
        L.DomEvent.off(zoomOut, "keydown", handleZoomOutKeyDown);
      }
      const container = control.getContainer();
      if (container) {
        L.DomEvent.off(container, "keydown", L.DomEvent.stopPropagation);
        L.DomEvent.off(container, "mousedown touchstart dblclick contextmenu", L.DomEvent.stopPropagation);
      }
      control.remove();
    };
  }, [map, position]);

  return null;
}
