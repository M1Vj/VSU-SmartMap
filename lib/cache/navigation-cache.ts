import { db, type CacheMetaEntry } from "@/lib/db";
import type { MapNode, MapEdge } from "@/lib/types/graph";

export {
  clearOfflineMapCaches,
  getOfflineCacheSummary,
  type OfflineCacheSummary,
} from "@/lib/cache/offline-cache-summary";

const NAVIGATION_META_KEY = "navigation" as const;

export async function getNavigationCacheMeta(): Promise<CacheMetaEntry | null> {
  if (typeof window === "undefined") return null;

  try {
    return (await db.cache_meta.get(NAVIGATION_META_KEY)) ?? null;
  } catch (error) {
    console.warn("Failed to get navigation cache meta from IDB:", error);
    return null;
  }
}

export async function isNavigationCacheStale(maxAgeMs: number): Promise<boolean> {
  if (typeof window === "undefined") return true;

  const meta = await getNavigationCacheMeta();
  if (!meta) return true;

  return Date.now() - meta.updatedAt > maxAgeMs;
}

export async function getCachedNavigationGraph() {
  if (typeof window === "undefined") return null;

  try {
    const nodes = await db.map_nodes.toArray();
    const edges = await db.map_edges.toArray();
    if (nodes.length === 0) return null;
    return { nodes, edges };
  } catch (error) {
    console.warn("Failed to get navigation graph from IDB:", error);
    return null;
  }
}

export async function setCachedNavigationGraph(nodes: MapNode[], edges: MapEdge[]) {
  if (typeof window === "undefined") return;

  try {
    await db.transaction("rw", db.map_nodes, db.map_edges, db.cache_meta, async () => {
      await db.map_nodes.clear();
      await db.map_nodes.bulkPut(nodes);
      await db.map_edges.clear();
      await db.map_edges.bulkPut(edges);
      await db.cache_meta.put({ key: NAVIGATION_META_KEY, updatedAt: Date.now() });
    });
  } catch (error) {
    console.warn("Failed to cache navigation graph to IDB:", error);
  }
}

export async function clearCachedNavigationGraph(): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    await db.transaction("rw", db.map_nodes, db.map_edges, db.cache_meta, async () => {
      await db.map_nodes.clear();
      await db.map_edges.clear();
      await db.cache_meta.delete(NAVIGATION_META_KEY);
    });
  } catch (error) {
    console.error("Failed to clear navigation cache:", error);
  }
}
