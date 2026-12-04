import type { MapEdge, MapNode, PathResult, TransportMode } from "@/lib/types/graph";
import {
  calculateTime,
  getDistance,
  getNearestPointOnSegment,
  isEdgeClosed,
  isNodeClosed,
} from "./astar";

function canonicalize(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalize(entry)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

export interface PreparedRouteGraph {
  revision: string;
  nodes: readonly MapNode[];
  edges: readonly MapEdge[];
  nodeById: ReadonlyMap<string, MapNode>;
  adjacency: ReadonlyMap<string, readonly MapEdge[]>;
  incomingAdjacency: ReadonlyMap<string, readonly MapEdge[]>;
  buildingEntries: readonly MapNode[];
  buildingEntriesById: ReadonlyMap<string, readonly MapNode[]>;
}

export function getRouteGraphRevision(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
): string {
  const nodePart = nodes
    .map((node) => canonicalize({
      id: node.id,
      lat: node.lat,
      lng: node.lng,
      label: node.label ?? null,
      type: node.type,
      building_ids: [...(node.building_ids ?? [])].sort(),
      floor_level: node.floor_level ?? null,
      is_closed: node.is_closed ?? false,
      closed_until_toggled: node.closed_until_toggled ?? false,
      closed_from: node.closed_from ?? null,
      closed_until: node.closed_until ?? null,
      closure_reason: node.closure_reason ?? null,
      closure_recurring_start: node.closure_recurring_start ?? null,
      closure_recurring_end: node.closure_recurring_end ?? null,
      closure_recurring_days: [...(node.closure_recurring_days ?? [])].sort(),
      closure_daily_schedule: node.closure_daily_schedule ?? null,
      group_id: node.group_id ?? null,
    }))
    .sort();
  const edgePart = edges
    .map((edge) => canonicalize({
      id: edge.id,
      source_id: edge.source_id,
      target_id: edge.target_id,
      weight: edge.weight,
      bidirectional: edge.bidirectional,
      type: edge.type,
      access: [...(edge.access ?? [])].sort(),
      is_closed: edge.is_closed ?? false,
      closed_until_toggled: edge.closed_until_toggled ?? false,
      closed_from: edge.closed_from ?? null,
      closed_until: edge.closed_until ?? null,
      closure_reason: edge.closure_reason ?? null,
      closure_recurring_start: edge.closure_recurring_start ?? null,
      closure_recurring_end: edge.closure_recurring_end ?? null,
      closure_recurring_days: [...(edge.closure_recurring_days ?? [])].sort(),
      closure_daily_schedule: edge.closure_daily_schedule ?? null,
    }))
    .sort();
  return `graph-v2-${canonicalize({ nodes: nodePart, edges: edgePart })}`;
}

export function prepareRouteGraph(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  revision: string,
): PreparedRouteGraph {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, MapEdge[]>();
  const incomingAdjacency = new Map<string, MapEdge[]>();
  const buildingEntries: MapNode[] = [];
  const buildingEntriesById = new Map<string, MapNode[]>();
  for (const node of nodes) {
    if (node.type !== "building_entry") continue;
    buildingEntries.push(node);
    for (const buildingId of node.building_ids ?? []) {
      buildingEntriesById.get(buildingId)?.push(node) ?? buildingEntriesById.set(buildingId, [node]);
    }
  }
  for (const edge of edges) {
    adjacency.get(edge.source_id)?.push(edge) ?? adjacency.set(edge.source_id, [edge]);
    if (edge.bidirectional) {
      adjacency.get(edge.target_id)?.push(edge) ?? adjacency.set(edge.target_id, [edge]);
    }
    incomingAdjacency.get(edge.target_id)?.push(edge) ?? incomingAdjacency.set(edge.target_id, [edge]);
    if (edge.bidirectional) {
      incomingAdjacency.get(edge.source_id)?.push(edge) ?? incomingAdjacency.set(edge.source_id, [edge]);
    }
  }
  return { revision, nodes, edges, nodeById, adjacency, incomingAdjacency, buildingEntries, buildingEntriesById };
}

export interface PreparedPathOptions {
  edgePenalties?: ReadonlyMap<string, number>;
  ignoreClosures?: boolean;
  now?: Date;
}

export interface CampusRouteAnalysis {
  primary: PathResult;
  alternate: PathResult | null;
  detourAroundClosure: boolean;
  closureReasons: string[];
}

const ALTERNATE_EDGE_PENALTY = 2.5;
const ALTERNATE_MAX_DISTANCE_RATIO = 1.85;
const ALTERNATE_MAX_EXTRA_METERS = 300;

function canTraverse(
  edge: MapEdge,
  mode: TransportMode,
  nodeById: ReadonlyMap<string, MapNode>,
  now: Date,
  ignoreClosures = false,
): boolean {
  if (!ignoreClosures && isEdgeClosed(edge, now)) return false;
  const source = nodeById.get(edge.source_id);
  const target = nodeById.get(edge.target_id);
  if (!source || !target) return false;
  if (!ignoreClosures && (isNodeClosed(source, now) || isNodeClosed(target, now))) return false;
  if (edge.access?.length) return edge.access.includes(mode);
  return edge.type === "road" ? true : mode === "walking";
}

export function isPreparedNodeNavigable(
  graph: PreparedRouteGraph,
  nodeId: string,
  mode: TransportMode,
  asSource = true,
  now: Date = new Date(),
): boolean {
  const node = graph.nodeById.get(nodeId);
  if (!node || isNodeClosed(node, now)) return false;
  const candidateEdges = asSource ? graph.adjacency.get(nodeId) : graph.incomingAdjacency.get(nodeId);
  return (candidateEdges ?? []).some((edge) => {
    if (!canTraverse(edge, mode, graph.nodeById, now)) return false;
    return asSource
      ? edge.source_id === nodeId || (edge.bidirectional && edge.target_id === nodeId)
      : edge.target_id === nodeId || (edge.bidirectional && edge.source_id === nodeId);
  });
}

export function findPreparedNearestEdge(
  graph: PreparedRouteGraph,
  lat: number,
  lng: number,
  mode: TransportMode,
  now: Date = new Date(),
): { nearestEdge: MapEdge | null; distance: number } {
  let minDistance = Infinity;
  let nearestEdge: MapEdge | null = null;
  for (const edge of graph.edges) {
    if (!canTraverse(edge, mode, graph.nodeById, now)) continue;
    const source = graph.nodeById.get(edge.source_id);
    const target = graph.nodeById.get(edge.target_id);
    if (!source || !target) continue;
    const pointOnEdge = getNearestPointOnSegment({ lat, lng }, source, target);
    const distance = getDistance(lat, lng, pointOnEdge.lat, pointOnEdge.lng);
    if (distance < minDistance) {
      minDistance = distance;
      nearestEdge = edge;
    }
  }
  return { nearestEdge, distance: minDistance };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Route request was cancelled", "AbortError");
  }
}

export function findPreparedPath(
  graph: PreparedRouteGraph,
  startNodeId: string,
  endNodeId: string,
  mode: TransportMode,
  signal?: AbortSignal,
  options?: PreparedPathOptions,
): PathResult | null {
  // This prepared search is intentionally synchronous for the current bounded
  // campus graph (54 edges). Abort checks and request identity guards discard
  // stale results at the route boundary instead of adding worker overhead.
  throwIfAborted(signal);
  const now = options?.now ?? new Date();
  const ignoreClosures = options?.ignoreClosures ?? false;
  const edgePenalties = options?.edgePenalties;

  if (startNodeId === endNodeId) {
    const node = graph.nodeById.get(startNodeId);
    if (!node) return null;
    if (!ignoreClosures && isNodeClosed(node, now)) return null;
    return { path: [node, node], totalDistance: 0, estimatedTime: 0 };
  }
  const startNode = graph.nodeById.get(startNodeId);
  const endNode = graph.nodeById.get(endNodeId);
  if (!startNode || !endNode) return null;
  if (!ignoreClosures && (isNodeClosed(startNode, now) || isNodeClosed(endNode, now))) return null;

  const openSet = new Set<string>([startNodeId]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startNodeId, 0]]);

  while (openSet.size) {
    throwIfAborted(signal);
    let currentId: string | null = null;
    let lowestScore = Infinity;
    for (const id of openSet) {
      const score = gScore.get(id) ?? Infinity;
      if (score < lowestScore) {
        lowestScore = score;
        currentId = id;
      }
    }
    if (!currentId) break;
    if (currentId === endNodeId) {
      const ids = [currentId];
      while (cameFrom.has(ids[0])) ids.unshift(cameFrom.get(ids[0])!);
      const path = ids.map((id) => graph.nodeById.get(id)).filter((node): node is MapNode => Boolean(node));
      const totalDistance = path.reduce(
        (total, node, index) => index ? total + getDistance(path[index - 1].lat, path[index - 1].lng, node.lat, node.lng) : total,
        0,
      );
      return { path, totalDistance, estimatedTime: calculateTime(totalDistance, mode) };
    }
    openSet.delete(currentId);
    const current = graph.nodeById.get(currentId);
    if (!current) continue;
    for (const edge of graph.adjacency.get(currentId) ?? []) {
      if (!canTraverse(edge, mode, graph.nodeById, now, ignoreClosures)) continue;
      const neighborId = edge.source_id === currentId ? edge.target_id : edge.source_id;
      const neighbor = graph.nodeById.get(neighborId);
      if (!neighbor) continue;
      const baseWeight = edge.weight > 0 ? edge.weight : getDistance(current.lat, current.lng, neighbor.lat, neighbor.lng);
      const penalty = edgePenalties?.get(edge.id) ?? 1;
      const tentative = (gScore.get(currentId) ?? Infinity) + baseWeight * penalty;
      if (tentative < (gScore.get(neighborId) ?? Infinity)) {
        cameFrom.set(neighborId, currentId);
        gScore.set(neighborId, tentative);
        openSet.add(neighborId);
      }
    }
  }
  return null;
}

function collectPathEdgeIds(
  graph: PreparedRouteGraph,
  path: readonly MapNode[],
  mode: TransportMode,
  now: Date,
  ignoreClosures = false,
): Set<string> {
  const edgeIds = new Set<string>();
  for (let i = 0; i < path.length - 1; i++) {
    const fromId = path[i].id;
    const toId = path[i + 1].id;
    const candidates = graph.adjacency.get(fromId) ?? [];
    for (const edge of candidates) {
      if (!canTraverse(edge, mode, graph.nodeById, now, ignoreClosures)) continue;
      const neighborId = edge.source_id === fromId ? edge.target_id : edge.source_id;
      if (neighborId === toId) {
        edgeIds.add(edge.id);
      }
    }
  }
  return edgeIds;
}

function arePathsIdentical(first: readonly MapNode[], second: readonly MapNode[]): boolean {
  if (first.length !== second.length) return false;
  for (let i = 0; i < first.length; i++) {
    if (first[i].id !== second[i].id) return false;
  }
  return true;
}

export function findPreparedAlternatePath(
  graph: PreparedRouteGraph,
  startNodeId: string,
  endNodeId: string,
  mode: TransportMode,
  primary: PathResult,
  signal?: AbortSignal,
  now: Date = new Date(),
): PathResult | null {
  if (primary.path.length < 2 || startNodeId === endNodeId) return null;

  const primaryEdgeIds = collectPathEdgeIds(graph, primary.path, mode, now);
  if (primaryEdgeIds.size === 0) return null;

  const edgePenalties = new Map<string, number>();
  for (const edgeId of primaryEdgeIds) {
    edgePenalties.set(edgeId, ALTERNATE_EDGE_PENALTY);
  }

  const alternate = findPreparedPath(graph, startNodeId, endNodeId, mode, signal, {
    edgePenalties,
    now,
  });
  if (!alternate || alternate.path.length < 2) return null;
  if (arePathsIdentical(primary.path, alternate.path)) return null;

  const maxAllowedDistance = Math.max(
    primary.totalDistance * ALTERNATE_MAX_DISTANCE_RATIO,
    primary.totalDistance + ALTERNATE_MAX_EXTRA_METERS,
  );
  if (alternate.totalDistance > maxAllowedDistance) return null;

  return alternate;
}

export function analyzeClosureDetour(
  graph: PreparedRouteGraph,
  startNodeId: string,
  endNodeId: string,
  mode: TransportMode,
  primary: PathResult,
  signal?: AbortSignal,
  now: Date = new Date(),
): { detourAroundClosure: boolean; closureReasons: string[] } {
  const hasAnyClosedElement =
    graph.nodes.some((node) => isNodeClosed(node, now)) ||
    graph.edges.some((edge) => isEdgeClosed(edge, now));
  if (!hasAnyClosedElement) {
    return { detourAroundClosure: false, closureReasons: [] };
  }

  const unconstrained = findPreparedPath(graph, startNodeId, endNodeId, mode, signal, {
    ignoreClosures: true,
    now,
  });
  if (!unconstrained || arePathsIdentical(primary.path, unconstrained.path)) {
    return { detourAroundClosure: false, closureReasons: [] };
  }

  const reasons = new Set<string>();
  let hitsClosure = false;

  for (const node of unconstrained.path) {
    const graphNode = graph.nodeById.get(node.id);
    if (graphNode && isNodeClosed(graphNode, now)) {
      hitsClosure = true;
      if (graphNode.closure_reason?.trim()) reasons.add(graphNode.closure_reason.trim());
    }
  }

  for (let i = 0; i < unconstrained.path.length - 1; i++) {
    const fromId = unconstrained.path[i].id;
    const toId = unconstrained.path[i + 1].id;
    const edgesBetween = (graph.adjacency.get(fromId) ?? []).filter((edge) => {
      const neighborId = edge.source_id === fromId ? edge.target_id : edge.source_id;
      return neighborId === toId;
    });
    for (const edge of edgesBetween) {
      if (isEdgeClosed(edge, now)) {
        hitsClosure = true;
        if (edge.closure_reason?.trim()) reasons.add(edge.closure_reason.trim());
      }
    }
  }

  if (!hitsClosure) {
    return { detourAroundClosure: false, closureReasons: [] };
  }

  return {
    detourAroundClosure: true,
    closureReasons: Array.from(reasons),
  };
}

export function createRouteEngine() {
  let prepared: PreparedRouteGraph | null = null;
  return {
    setGraph(nodes: readonly MapNode[], edges: readonly MapEdge[]): boolean {
      const revision = getRouteGraphRevision(nodes, edges);
      if (prepared?.revision === revision) return false;
      prepared = prepareRouteGraph(nodes, edges, revision);
      return true;
    },
    getGraph(): PreparedRouteGraph | null {
      return prepared;
    },
    async route(request: {
      startNodeId: string;
      endNodeId: string;
      mode: TransportMode;
      signal?: AbortSignal;
      now?: Date;
    }): Promise<PathResult | null> {
      throwIfAborted(request.signal);
      const graph = prepared;
      await Promise.resolve();
      throwIfAborted(request.signal);
      return graph
        ? findPreparedPath(graph, request.startNodeId, request.endNodeId, request.mode, request.signal, {
            now: request.now,
          })
        : null;
    },
    async routeWithAlternatives(request: {
      startNodeId: string;
      endNodeId: string;
      mode: TransportMode;
      signal?: AbortSignal;
      now?: Date;
    }): Promise<CampusRouteAnalysis | null> {
      throwIfAborted(request.signal);
      const graph = prepared;
      await Promise.resolve();
      throwIfAborted(request.signal);
      if (!graph) return null;
      const now = request.now ?? new Date();
      const primary = findPreparedPath(graph, request.startNodeId, request.endNodeId, request.mode, request.signal, {
        now,
      });
      if (!primary) return null;
      const alternate = findPreparedAlternatePath(
        graph,
        request.startNodeId,
        request.endNodeId,
        request.mode,
        primary,
        request.signal,
        now,
      );
      const { detourAroundClosure, closureReasons } = analyzeClosureDetour(
        graph,
        request.startNodeId,
        request.endNodeId,
        request.mode,
        primary,
        request.signal,
        now,
      );
      return {
        primary,
        alternate,
        detourAroundClosure,
        closureReasons,
      };
    },
  };
}
