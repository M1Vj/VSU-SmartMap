import { db, type OfflineAction, type VSUDatabase } from "@/lib/db";
import { toast } from "sonner";
import { createSuggestion } from "@/lib/supabase/queries/suggestions";
import { type SuggestionInsert } from "@/lib/types/suggestion";

export const MAX_SYNC_RETRIES = 3;

export interface SyncQueueNotifier {
  loading: (message: string, options?: { id?: string }) => unknown;
  dismiss: (id?: string) => unknown;
  success: (message: string) => unknown;
  error: (message: string) => unknown;
  info: (message: string) => unknown;
}

export interface SyncQueueDeps {
  database?: VSUDatabase;
  handleCreateSuggestion?: (
    payload: SuggestionInsert,
  ) => Promise<{ error?: unknown } | undefined>;
  notifier?: SyncQueueNotifier;
}

let inFlightSync: Promise<void> | null = null;

export async function addToSyncQueue(action: string, payload: unknown) {
  try {
    await db.offline_queue.add({
      action,
      payload,
      timestamp: Date.now(),
      retries: 0,
    });
    toast.info("Offline: Saved to device. Will sync when online.");
  } catch (error) {
    console.error("Failed to add to sync queue:", error);
    toast.error("Failed to save offline action.");
  }
}

async function handleFailedItem(
  database: VSUDatabase,
  item: OfflineAction,
): Promise<"retried" | "dropped"> {
  const nextRetries = (item.retries ?? 0) + 1;

  if (item.id === undefined) {
    return "dropped";
  }

  if (nextRetries >= MAX_SYNC_RETRIES) {
    console.warn(
      `[sync-queue] Dropping action "${item.action}" (id=${item.id}) after ${nextRetries} failed attempts.`,
    );
    await database.offline_queue.delete(item.id);
    return "dropped";
  }

  await database.offline_queue.update(item.id, { retries: nextRetries });
  return "retried";
}

async function runSyncQueue(deps: SyncQueueDeps = {}): Promise<void> {
  const database = deps.database ?? db;
  const handleCreateSuggestion = deps.handleCreateSuggestion ?? createSuggestion;
  const notifier = deps.notifier ?? toast;

  if (!database) return;

  const count = await database.offline_queue.count();
  if (count === 0) return;

  const pending = await database.offline_queue.orderBy("timestamp").toArray();

  let successCount = 0;
  let failCount = 0;
  let droppedCount = 0;

  notifier.loading("Syncing offline data...", { id: "sync-toast" });

  try {
    for (const item of pending) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        break;
      }

      if ((item.retries ?? 0) >= MAX_SYNC_RETRIES) {
        if (item.id !== undefined) {
          await database.offline_queue.delete(item.id);
        }
        droppedCount++;
        continue;
      }

      try {
        let result: { error?: unknown } | undefined;

        switch (item.action) {
          case "CREATE_SUGGESTION":
            result = await handleCreateSuggestion(item.payload as SuggestionInsert);
            break;
          default:
            console.warn("[sync-queue] Dropping unknown sync action:", item.action);
            if (item.id !== undefined) {
              await database.offline_queue.delete(item.id);
            }
            droppedCount++;
            continue;
        }

        if (result?.error) {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            break;
          }
          console.error("Sync error for item:", item, result.error);
          const outcome = await handleFailedItem(database, item);
          if (outcome === "dropped") {
            droppedCount++;
          } else {
            failCount++;
          }
        } else {
          if (item.id !== undefined) {
            await database.offline_queue.delete(item.id);
          }
          successCount++;
        }
      } catch (error) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          break;
        }
        console.error("Sync exception:", error);
        const outcome = await handleFailedItem(database, item);
        if (outcome === "dropped") {
          droppedCount++;
        } else {
          failCount++;
        }
      }
    }
  } finally {
    notifier.dismiss("sync-toast");
  }

  if (successCount > 0) {
    notifier.success(`Synced ${successCount} item(s).`);
  }
  if (failCount > 0) {
    notifier.error(`Failed to sync ${failCount} item(s). Will retry when online.`);
  }
  if (droppedCount > 0) {
    notifier.error(
      `Removed ${droppedCount} offline item(s) after repeated sync failures.`,
    );
  }
}

export function processSyncQueue(deps?: SyncQueueDeps): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return Promise.resolve();
  }

  if (inFlightSync) {
    return inFlightSync;
  }

  const run = runSyncQueue(deps).finally(() => {
    if (inFlightSync === run) {
      inFlightSync = null;
    }
  });
  inFlightSync = run;
  return run;
}
