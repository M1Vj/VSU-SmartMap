import type { MapNode, PathResult, TransportMode } from "@/lib/types/graph";
import {
  isValidPathResult,
  normalizePathResultEndpoints,
  type RouteEndpoint,
} from "@/lib/pathfinding/route-validation";

type Point = { lat: number; lng: number };
type ExternalPath = (
  start: Point,
  end: Point,
  mode: TransportMode,
  signal?: AbortSignal,
) => Promise<PathResult | null>;

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException("Route request was cancelled", "AbortError");
  }
}

function requireExternalRoute(
  route: PathResult | null,
  expectedStart: RouteEndpoint,
  expectedEnd: RouteEndpoint,
): PathResult {
  const normalized = normalizePathResultEndpoints(route, expectedStart, expectedEnd);
  if (!normalized) {
    throw new Error("External routing provider could not resolve this route.");
  }
  return normalized;
}

interface NavigationRouteDependencies {
  isInside: (point: Point) => boolean;
  findGate: (outside: Point, inside: Point) => MapNode;
  findGates?: (outside: Point, inside: Point, direction: "enter" | "exit") => readonly MapNode[];
  buildInternalRoute: (
    from: Point,
    to: Point,
    destinationId?: string,
    signal?: AbortSignal,
  ) => PathResult | null | Promise<PathResult | null>;
  externalPath: ExternalPath;
  mergeAtGate: (
    firstPath: MapNode[],
    gate: MapNode,
    secondPath: MapNode[],
    mode: TransportMode,
  ) => PathResult;
  calculateTime: (distance: number, mode: TransportMode) => number;
}

export async function resolveNavigationRoute({
  start,
  end,
  destinationId,
  mode,
  signal,
  dependencies,
}: {
  start: Point;
  end: Point;
  destinationId?: string;
  mode: TransportMode;
  signal: AbortSignal;
  dependencies: NavigationRouteDependencies;
}): Promise<PathResult> {
  throwIfAborted(signal);
  const startInside = dependencies.isInside(start);
  const endInside = dependencies.isInside(end);
  let result: PathResult | null = null;

  if (startInside && endInside) {
    result = await dependencies.buildInternalRoute(start, end, destinationId, signal);
    throwIfAborted(signal);
    if (!result) {
      const externalRoute = await dependencies.externalPath(start, end, mode, signal);
      throwIfAborted(signal);
      result = requireExternalRoute(externalRoute, start, end);
    }
  } else if (!startInside && endInside) {
    const gates = dependencies.findGates
      ? dependencies.findGates(start, end, "enter")
      : [dependencies.findGate(start, end)];

    let selectedGate: MapNode | null = null;
    let internalRoute: PathResult | null = null;
    for (const candidateGate of gates) {
      const candidateInternal = await dependencies.buildInternalRoute(candidateGate, end, destinationId, signal);
      throwIfAborted(signal);
      if (candidateInternal) {
        selectedGate = candidateGate;
        internalRoute = candidateInternal;
        break;
      }
    }

    if (!selectedGate || !internalRoute) {
      throw new Error("Could not find an open campus path from an available campus gate to this destination.");
    }

    const externalRoute = await dependencies.externalPath(start, selectedGate, mode, signal);
    throwIfAborted(signal);
    result = dependencies.mergeAtGate(
      requireExternalRoute(externalRoute, start, selectedGate).path,
      selectedGate,
      internalRoute.path,
      mode,
    );
  } else if (startInside && !endInside) {
    const gates = dependencies.findGates
      ? dependencies.findGates(end, start, "exit")
      : [dependencies.findGate(end, start)];

    let selectedGate: MapNode | null = null;
    let internalRoute: PathResult | null = null;
    for (const candidateGate of gates) {
      const candidateInternal = await dependencies.buildInternalRoute(start, candidateGate, undefined, signal);
      throwIfAborted(signal);
      if (candidateInternal) {
        selectedGate = candidateGate;
        internalRoute = candidateInternal;
        break;
      }
    }

    if (!selectedGate || !internalRoute) {
      throw new Error("Could not find an open campus path from your starting point to an available campus gate.");
    }

    const externalRoute = await dependencies.externalPath(selectedGate, end, mode, signal);
    throwIfAborted(signal);
    result = dependencies.mergeAtGate(
      internalRoute.path,
      selectedGate,
      requireExternalRoute(externalRoute, selectedGate, end).path,
      mode,
    );
  } else {
    const externalRoute = await dependencies.externalPath(start, end, mode, signal);
    throwIfAborted(signal);
    const validExternalRoute = requireExternalRoute(externalRoute, start, end);
    result = {
      ...validExternalRoute,
      estimatedTime:
        validExternalRoute.estimatedTime ??
        dependencies.calculateTime(validExternalRoute.totalDistance, mode),
    };
  }

  if (!isValidPathResult(result)) {
    throw new Error("External routing provider could not resolve this route.");
  }
  return result;
}
