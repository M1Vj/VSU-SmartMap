"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, Polyline, useMap } from "@/components/map/leaflet-react";
import { toast } from "sonner";
import L, { type LatLng, type PathOptions } from "leaflet";
import { getDistance, isNodeClosed, calculateTime } from "@/lib/pathfinding/astar";
import { getExternalPath } from "@/lib/pathfinding/external";
import {
  findClosestTransitionGate,
  findTransitionGates,
  isPointInsideRoutingBoundary,
  mergePathsAtTransitionGate,
} from "@/lib/pathfinding/transition-gates";
import { resolveNavigationRoute } from "@/lib/navigation/navigation-route-resolver";
import { createRouteRequestCoordinator } from "@/lib/navigation/route-request-coordinator";
import {
  getRenderableRouteEndpoints,
  shouldAppendRequestedEndpoint,
} from "@/lib/navigation/route-endpoint";
import type { MapEdge, MapNode, PathResult, TransportMode } from "@/lib/types/graph";
import {
  createRouteEngine,
  findPreparedNearestEdge,
  isPreparedNodeNavigable,
} from "@/lib/pathfinding/route-engine";
import type { NavigationOrigin, NavigationPoint } from "@/lib/map/map-runtime";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface NavigationRequestMetadata {
  destinationId: string | undefined;
  origin: NavigationOrigin;
  mode: TransportMode;
  start: NavigationPoint | null;
  end: NavigationPoint | null;
}

export interface NavigationRouteInsights {
  alternateRoute: PathResult | null;
  detourAroundClosure: boolean;
  closureReasons: string[];
}

const EMPTY_INSIGHTS: NavigationRouteInsights = {
  alternateRoute: null,
  detourAroundClosure: false,
  closureReasons: [],
};

interface NavigationLayerProps {
  startPoint: LatLng | null;
  endPoint: LatLng | null;
  destinationId?: string;
  mode: TransportMode;
  nodes: MapNode[];
  edges: MapEdge[];
  waitingForUserLocation?: boolean;
  acquiringStart?: boolean;
  enabled?: boolean;
  navigationSessionId?: number;
  hasRouteFoundAnnouncement?: (sessionId: number) => boolean;
  claimRouteFoundAnnouncement?: (sessionId: number) => boolean;
  registerRouteFoundAnnouncement?: (sessionId: number, toastId: string) => void;
  releaseRouteFoundAnnouncement?: () => void;
  onRouteCommitted?: (route: PathResult, requestId: number, metadata: NavigationRequestMetadata) => void;
  onRouteFailed?: (message: string, requestId: number) => void;
  onRouteRequestStarted?: (requestId: number, metadata: NavigationRequestMetadata) => void;
  onRouteInsightsChange?: (insights: NavigationRouteInsights) => void;
  committedRoute?: PathResult | null;
  alternateRoute?: PathResult | null;
  onSelectAlternateRoute?: () => void;
  navigationOrigin?: NavigationOrigin | null;
  reuseCommittedRoute?: boolean;
}

const ROUTE_PATH_OPTIONS: PathOptions = {
  color: "#3b82f6",
  weight: 5,
  opacity: 0.9,
  className: "map-route-line",
};
const ALTERNATE_ROUTE_PATH_OPTIONS: PathOptions = {
  color: "#64748b",
  weight: 4,
  opacity: 0.6,
  dashArray: "8, 8",
  className: "map-route-alternate",
};
const ROUTE_START_PATH_OPTIONS: PathOptions = {
  color: "green",
  fillColor: "green",
  fillOpacity: 1,
  className: "map-route-start",
};
const ROUTE_END_PATH_OPTIONS: PathOptions = {
  color: "red",
  fillColor: "red",
  fillOpacity: 1,
  className: "map-route-end",
};

export function NavigationLayer({
  startPoint,
  endPoint,
  destinationId,
  mode,
  nodes,
  edges,
  waitingForUserLocation,
  acquiringStart = false,
  enabled = true,
  navigationSessionId,
  hasRouteFoundAnnouncement,
  claimRouteFoundAnnouncement,
  registerRouteFoundAnnouncement,
  releaseRouteFoundAnnouncement,
  onRouteCommitted,
  onRouteFailed,
  onRouteRequestStarted,
  onRouteInsightsChange,
  committedRoute = null,
  alternateRoute = null,
  onSelectAlternateRoute,
  navigationOrigin = null,
  reuseCommittedRoute = false,
}: NavigationLayerProps) {
  const map = useMap();
  const routeEngine = useMemo(() => createRouteEngine(), []);
  const routeInsightsByResultRef = useRef(new WeakMap<PathResult, NavigationRouteInsights>());
  const lastFittedSessionIdRef = useRef<number | null>(null);

  const startLat = startPoint?.lat ?? null;
  const startLng = startPoint?.lng ?? null;
  const endLat = endPoint?.lat ?? null;
  const endLng = endPoint?.lng ?? null;

  const requestMetadata = useMemo<NavigationRequestMetadata>(() => ({
    destinationId,
    origin: navigationOrigin ?? (waitingForUserLocation ? "live" : "manual"),
    mode,
    start: startLat !== null && startLng !== null ? { lat: startLat, lng: startLng } : null,
    end: endLat !== null && endLng !== null ? { lat: endLat, lng: endLng } : null,
  }), [destinationId, endLat, endLng, mode, navigationOrigin, startLat, startLng, waitingForUserLocation]);

  const requestMetadataRef = useRef(requestMetadata);
  const callbacksRef = useRef({
    onRouteCommitted,
    onRouteFailed,
    onRouteRequestStarted,
    onRouteInsightsChange,
    onSelectAlternateRoute,
    hasRouteFoundAnnouncement,
    claimRouteFoundAnnouncement,
    registerRouteFoundAnnouncement,
    releaseRouteFoundAnnouncement,
  });

  useIsomorphicLayoutEffect(() => {
    requestMetadataRef.current = requestMetadata;
    callbacksRef.current = {
      onRouteCommitted,
      onRouteFailed,
      onRouteRequestStarted,
      onRouteInsightsChange,
      onSelectAlternateRoute,
      hasRouteFoundAnnouncement,
      claimRouteFoundAnnouncement,
      registerRouteFoundAnnouncement,
      releaseRouteFoundAnnouncement,
    };
  }, [
    requestMetadata,
    onRouteCommitted,
    onRouteFailed,
    onRouteRequestStarted,
    onRouteInsightsChange,
    onSelectAlternateRoute,
    hasRouteFoundAnnouncement,
    claimRouteFoundAnnouncement,
    registerRouteFoundAnnouncement,
    releaseRouteFoundAnnouncement,
  ]);

  /* eslint-disable react-hooks/refs -- stable coordinator callbacks intentionally read latest refs outside render. */
  const [coordinator] = useState(
    () =>
      createRouteRequestCoordinator<PathResult>({
        clear: () => undefined,
        publish: (result, requestId) => {
          if (requestId !== undefined) {
            const insights = routeInsightsByResultRef.current.get(result) ?? EMPTY_INSIGHTS;
            callbacksRef.current.onRouteInsightsChange?.(insights);
            callbacksRef.current.onRouteCommitted?.(result, requestId, requestMetadataRef.current);
          }
        },
        loading: (message, id) => toast.loading(message, { id }),
        success: (message, id) => toast.success(message, { id }),
        dismiss: (id) => toast.dismiss(id),
        error: (message, id) => {
          toast.error(message, { id });
        },
        reportError: (error, requestId) => {
          const message = error instanceof Error ? error.message : "No route found. External routing may be unavailable.";
          console.error("NavigationLayer: Process error", error);
          if (requestId !== undefined) {
            callbacksRef.current.onRouteFailed?.(message, requestId);
          }
        },
        requestStarted: (requestId) => {
          callbacksRef.current.onRouteRequestStarted?.(requestId, requestMetadataRef.current);
        },
      }),
  );
  /* eslint-enable react-hooks/refs */

  useEffect(() => {
    routeEngine.setGraph(nodes, edges);
  }, [edges, nodes, routeEngine]);

  useEffect(() => {
    if (!enabled || reuseCommittedRoute) {
      return coordinator.start({});
    }

    const isSuccessAnnounced =
      navigationSessionId === undefined
        ? undefined
        : () => callbacksRef.current.hasRouteFoundAnnouncement?.(navigationSessionId) === true;

    if (waitingForUserLocation) {
      return coordinator.start({
        loadingMessage: "Waiting for user location...",
        sessionId: navigationSessionId,
        requestId: navigationSessionId,
        isSuccessAnnounced,
      });
    }

    if (acquiringStart) {
      return coordinator.start({
        sessionId: navigationSessionId,
        requestId: navigationSessionId,
        isSuccessAnnounced,
      });
    }

    if (
      startLat === null ||
      startLng === null ||
      endLat === null ||
      endLng === null ||
      !nodes ||
      nodes.length === 0 ||
      !edges ||
      edges.length === 0
    ) {
      return coordinator.start({
        sessionId: navigationSessionId,
        requestId: navigationSessionId,
        isSuccessAnnounced,
      });
    }

    const preparedGraph = routeEngine.getGraph();
    if (!preparedGraph) {
      return coordinator.start({
        sessionId: navigationSessionId,
        requestId: navigationSessionId,
        isSuccessAnnounced,
      });
    }

    const makeNode = (id: string, point: { lat: number; lng: number }): MapNode => ({
      id,
      lat: point.lat,
      lng: point.lng,
      type: "node",
    });

    const snapToGraph = (lat: number, lng: number, isDestination = false, targetId?: string): string | null => {
      if (!preparedGraph.nodes.length || !preparedGraph.edges.length) return null;

      const isNavigable = (id: string) => isPreparedNodeNavigable(preparedGraph, id, mode, !isDestination);

      if (targetId) {
        const refLat = isDestination ? startLat : endLat;
        const refLng = isDestination ? startLng : endLng;

        const associatedEntries = (preparedGraph.buildingEntriesById.get(targetId) ?? [])
          .filter((node) => isNavigable(node.id))
          .map((node) => ({ id: node.id, dist: getDistance(refLat, refLng, node.lat, node.lng) }))
          .sort((a, b) => a.dist - b.dist);

        if (associatedEntries.length > 0) return associatedEntries[0].id;

        const anyAssociatedEntry = (preparedGraph.buildingEntriesById.get(targetId) ?? [])
          .slice()
          .sort((a, b) => getDistance(lat, lng, a.lat, a.lng) - getDistance(lat, lng, b.lat, b.lng))[0];

        if (anyAssociatedEntry) {
          const { nearestEdge } = findPreparedNearestEdge(preparedGraph, anyAssociatedEntry.lat, anyAssociatedEntry.lng, mode);
          if (nearestEdge) {
            const source = preparedGraph.nodeById.get(nearestEdge.source_id);
            const target = preparedGraph.nodeById.get(nearestEdge.target_id);
            if (source && target) {
              return getDistance(anyAssociatedEntry.lat, anyAssociatedEntry.lng, source.lat, source.lng) <
                getDistance(anyAssociatedEntry.lat, anyAssociatedEntry.lng, target.lat, target.lng)
                ? source.id
                : target.id;
            }
          }
        }
      }

      const nearbyFacilityEntries = preparedGraph.buildingEntries
        .filter((node) => isNavigable(node.id))
        .map((node) => ({ id: node.id, dist: getDistance(lat, lng, node.lat, node.lng) }))
        .filter((node) => node.dist <= 50)
        .sort((a, b) => a.dist - b.dist);

      if (nearbyFacilityEntries.length > 0) return nearbyFacilityEntries[0].id;

      const { nearestEdge } = findPreparedNearestEdge(preparedGraph, lat, lng, mode);

      if (nearestEdge) {
        const source = preparedGraph.nodeById.get(nearestEdge.source_id);
        const target = preparedGraph.nodeById.get(nearestEdge.target_id);

        if (source && target) {
          const sourceDistance = getDistance(lat, lng, source.lat, source.lng);
          const targetDistance = getDistance(lat, lng, target.lat, target.lng);
          return sourceDistance < targetDistance ? source.id : target.id;
        }
      }

      let nearestId: string | null = null;
      let minDist = Infinity;
      for (const node of preparedGraph.nodes) {
        if (!isPreparedNodeNavigable(preparedGraph, node.id, mode)) continue;
        const distance = getDistance(node.lat, node.lng, lat, lng);
        if (distance < minDist) {
          minDist = distance;
          nearestId = node.id;
        }
      }

      if (!nearestId) {
        for (const node of preparedGraph.nodes) {
          if (isNodeClosed(node)) continue;
          const distance = getDistance(node.lat, node.lng, lat, lng);
          if (distance < minDist) {
            minDist = distance;
            nearestId = node.id;
          }
        }
      }

      return nearestId;
    };

    const wrapInternalPath = (
      route: PathResult,
      from: { lat: number; lng: number },
      to: { lat: number; lng: number },
      endNodeId: string,
      targetId?: string,
    ): PathResult => {
      const startNode = makeNode("route-start", from);
      const endNode = makeNode("route-end", to);
      const snappedEndNode = preparedGraph.nodeById.get(endNodeId);
      const destinationHasBuildingEntries = Boolean(targetId && preparedGraph.buildingEntriesById.has(targetId));
      const finalPath = [startNode, ...route.path];

      if (shouldAppendRequestedEndpoint({
        destinationHasBuildingEntries,
        snappedNodeType: snappedEndNode?.type,
      })) {
        finalPath.push(endNode);
      }

      let totalDistance = 0;
      for (let i = 0; i < finalPath.length - 1; i++) {
        totalDistance += getDistance(finalPath[i].lat, finalPath[i].lng, finalPath[i + 1].lat, finalPath[i + 1].lng);
      }

      return {
        path: finalPath,
        totalDistance,
        estimatedTime: calculateTime(totalDistance, mode),
      };
    };

    let latestInsights: NavigationRouteInsights = EMPTY_INSIGHTS;

    const buildInternalRoute = async (
      from: { lat: number; lng: number },
      to: { lat: number; lng: number },
      targetId?: string,
      signal?: AbortSignal,
    ): Promise<PathResult | null> => {
      if (signal?.aborted) {
        throw new DOMException("Route request was cancelled", "AbortError");
      }
      const startNodeId = snapToGraph(from.lat, from.lng, false);
      const endNodeId = snapToGraph(to.lat, to.lng, true, targetId);
      if (signal?.aborted) {
        throw new DOMException("Route request was cancelled", "AbortError");
      }
      if (!startNodeId || !endNodeId) return null;

      const analysis = await routeEngine.routeWithAlternatives({ startNodeId, endNodeId, mode, signal });
      if (!analysis) return null;

      const wrappedPrimary = wrapInternalPath(analysis.primary, from, to, endNodeId, targetId);
      const bothInside =
        isPointInsideRoutingBoundary({ lat: startLat, lng: startLng }) &&
        isPointInsideRoutingBoundary({ lat: endLat, lng: endLng });
      const wrappedAlternate =
        bothInside && analysis.alternate
          ? wrapInternalPath(analysis.alternate, from, to, endNodeId, targetId)
          : null;

      latestInsights = {
        alternateRoute: wrappedAlternate,
        detourAroundClosure: analysis.detourAroundClosure,
        closureReasons: analysis.closureReasons,
      };

      return wrappedPrimary;
    };

    const resolveRoute = async (signal: AbortSignal): Promise<PathResult> => {
      latestInsights = EMPTY_INSIGHTS;
      const start = { lat: startLat, lng: startLng };
      const end = { lat: endLat, lng: endLng };
      const resolved = await resolveNavigationRoute({
        start,
        end,
        destinationId,
        mode,
        signal,
        dependencies: {
          isInside: isPointInsideRoutingBoundary,
          findGate: (outside, inside) =>
            findClosestTransitionGate(outside, inside, nodes, { edges, mode }),
          findGates: (outside, inside, direction) =>
            findTransitionGates(outside, inside, nodes, { edges, mode, direction }),
          buildInternalRoute,
          externalPath: getExternalPath,
          mergeAtGate: mergePathsAtTransitionGate,
          calculateTime,
        },
      });
      routeInsightsByResultRef.current.set(resolved, latestInsights);
      return resolved;
    };

    return coordinator.start({
      loadingMessage: "Loading route...",
      sessionId: navigationSessionId,
      requestId: navigationSessionId,
      isSuccessAnnounced,
      shouldAnnounceSuccess:
        navigationSessionId === undefined
          ? undefined
          : () =>
              callbacksRef.current.claimRouteFoundAnnouncement
                ? callbacksRef.current.claimRouteFoundAnnouncement(navigationSessionId)
                : true,
      onSuccess:
        navigationSessionId === undefined
          ? undefined
          : (toastId) => callbacksRef.current.registerRouteFoundAnnouncement?.(navigationSessionId, toastId),
      onError: () => callbacksRef.current.releaseRouteFoundAnnouncement?.(),
      resolve: resolveRoute,
    });
  }, [
    startLat,
    startLng,
    endLat,
    endLng,
    nodes,
    edges,
    mode,
    waitingForUserLocation,
    acquiringStart,
    enabled,
    reuseCommittedRoute,
    destinationId,
    navigationSessionId,
    coordinator,
    routeEngine,
  ]);

  // Auto-fit route camera once per newly committed navigation session.
  useEffect(() => {
    if (!committedRoute) {
      lastFittedSessionIdRef.current = null;
      return;
    }
    if (navigationSessionId === undefined || lastFittedSessionIdRef.current === navigationSessionId) {
      return;
    }
    if (committedRoute.path.length < 2) return;

    const bounds = L.latLngBounds(
      committedRoute.path.map((node) => [node.lat, node.lng] as [number, number]),
    );
    if (!bounds.isValid()) return;

    lastFittedSessionIdRef.current = navigationSessionId;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    map.fitBounds(bounds, {
      paddingTopLeft: [36, 136],
      paddingBottomRight: [36, 148],
      maxZoom: 18,
      animate: !prefersReducedMotion,
    });
  }, [committedRoute, map, navigationSessionId]);

  const routePositions = useMemo(
    () => committedRoute?.path.map((node) => [node.lat, node.lng] as [number, number]) ?? [],
    [committedRoute?.path],
  );

  const alternatePositions = useMemo(
    () => alternateRoute?.path.map((node) => [node.lat, node.lng] as [number, number]) ?? [],
    [alternateRoute?.path],
  );

  const alternateEventHandlers = useMemo(
    () => ({
      click: () => {
        callbacksRef.current.onSelectAlternateRoute?.();
      },
    }),
    [],
  );

  if (!committedRoute) return null;
  const routeEndpoints = getRenderableRouteEndpoints(committedRoute.path);
  if (!routeEndpoints) return null;

  return (
    <>
      {alternatePositions.length >= 2 && (
        <Polyline
          positions={alternatePositions}
          pathOptions={ALTERNATE_ROUTE_PATH_OPTIONS}
          eventHandlers={alternateEventHandlers}
        />
      )}
      <Polyline
        positions={routePositions}
        pathOptions={ROUTE_PATH_OPTIONS}
      />
      <CircleMarker
        center={[routeEndpoints.start.lat, routeEndpoints.start.lng]}
        radius={6}
        pathOptions={ROUTE_START_PATH_OPTIONS}
      />
      <CircleMarker
        center={[routeEndpoints.end.lat, routeEndpoints.end.lng]}
        radius={6}
        pathOptions={ROUTE_END_PATH_OPTIONS}
      />
    </>
  );
}
