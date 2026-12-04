import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";

import type { StoredScheduleConflict } from "@/lib/schedule/local-types";
import type { SyncRunResult } from "@/lib/schedule/sync/coordinator";
import type { useScheduleSync as Hook } from "./use-schedule-sync";

const SCOPE = "user:33333333-3333-4333-8333-333333333333" as const;
const CONFLICT: StoredScheduleConflict = {
  key: "conflict-1",
  scope: SCOPE,
  courseId: "course-1",
  serverRevision: 1,
};

let syncImpl: () => Promise<SyncRunResult> = async () => ({
  kind: "synced",
  scope: SCOPE,
  runToken: 1,
  pending: 0,
  conflicts: 0,
});
let syncCalls = 0;
let coordinatorCreations = 0;
let syncStateDelay: Promise<void> | null = null;
let conflictsList: StoredScheduleConflict[] = [];

mock.module("@/lib/schedule/sync/dexie-sync-store", {
  namedExports: {
    createDexieScheduleSyncLocalStore: () => ({}),
    getLocalConflictFingerprint: () => "fp",
    resolveDexieScheduleReview: async () => {
      conflictsList = [];
      return { resolved: true as const };
    },
  },
});

mock.module("@/lib/schedule/sync/cloud-gateway", {
  namedExports: {
    SupabaseScheduleGateway: class MockGateway {},
  },
});

mock.module("@/lib/schedule/sync/coordinator", {
  namedExports: {
    ScheduleSyncCoordinator: class MockCoordinator {
      constructor() {
        coordinatorCreations += 1;
      }
      async sync(): Promise<SyncRunResult> {
        syncCalls += 1;
        return syncImpl();
      }
      cancel() {}
    },
  },
});

mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({}),
  },
});

mock.module("@/lib/db", {
  namedExports: {
    db: {
      schedule_sync_state: {
        get: async () => {
          if (syncStateDelay) await syncStateDelay;
          return {
            scope: SCOPE,
            reconciliationCompleted: true,
            lastSuccessfulSyncAt: "2026-12-05T00:00:00.000Z",
          };
        },
        update: async () => 1,
      },
      schedule_outbox: {
        where: () => ({
          equals: () => ({
            count: async () => 0,
          }),
        }),
      },
      schedule_conflicts: {
        where: () => ({
          equals: () => ({
            toArray: async () => [...conflictsList],
            sortBy: async () => [...conflictsList],
          }),
        }),
      },
    },
  },
});

const req = createRequire(__filename);
const { JSDOM } = req("jsdom") as {
  JSDOM: new (html: string, options: { url: string }) => {
    window: Window & typeof globalThis;
  };
};
const dom = new JSDOM("<main id='app'></main>", { url: "http://localhost/" });
for (const key of ["window", "document", "navigator", "HTMLElement", "Event"] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: key === "window" ? dom.window : dom.window[key],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("useScheduleSync stopAndDrain preserves safety latch on retry and recovers on syncNow/requestSync/resolveReview", async (t) => {
  const { createRoot } = await import("react-dom/client");
  const { useScheduleSync } = await import("./use-schedule-sync");

  function mountHook() {
    let latest!: ReturnType<typeof Hook>;
    const root = createRoot(document.getElementById("app")!);
    function Harness() {
      latest = useScheduleSync({
        enabled: true,
        scope: SCOPE,
        authenticated: true,
        offlineVerified: true,
        consentEnabled: true,
        reconciliationVersion: 0,
      });
      return createElement("div", null, latest.status.kind);
    }
    return {
      async mount() {
        await act(async () => {
          root.render(createElement(Harness));
        });
        await act(async () => {
          await flushMicrotasks();
        });
      },
      async unmount() {
        await act(async () => {
          root.unmount();
        });
      },
      get api() {
        return latest;
      },
    };
  }

  await t.test("unsafe stopAndDrain keeps rejection latch on immediate retry, then recovers on syncNow", async () => {
    syncCalls = 0;
    coordinatorCreations = 0;
    syncStateDelay = null;
    conflictsList = [];

    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    syncImpl = async () => {
      await blocked;
      return { kind: "offline", scope: SCOPE };
    };

    const harness = mountHook();
    try {
      await harness.mount();
      assert.equal(syncCalls, 1);

      const firstDrain = harness.api.stopAndDrain(SCOPE);
      release();
      await assert.rejects(firstDrain, /could not finish/i);

      // Immediate retry of stopAndDrain MUST still reject (never silently bypass and wipe data).
      await assert.rejects(harness.api.stopAndDrain(SCOPE), /could not finish/i);
      assert.equal(coordinatorCreations, 1);

      // Once user triggers syncNow, a fresh controller is initialized and sync recovers.
      syncImpl = async () => ({
        kind: "synced",
        scope: SCOPE,
        runToken: 2,
        pending: 0,
        conflicts: 0,
      });
      await act(async () => {
        harness.api.syncNow();
        await flushMicrotasks();
      });
      assert.equal(coordinatorCreations, 2);
      assert.equal(syncCalls, 2);

      // Now stopAndDrain succeeds against the healthy recovered controller.
      await harness.api.stopAndDrain(SCOPE);
    } finally {
      await harness.unmount();
    }
  });

  await t.test("requestSync and resolveReview recover a settled disposed controller", async () => {
    for (const recoveryAction of ["requestSync", "resolveReview"] as const) {
      syncCalls = 0;
      coordinatorCreations = 0;
      syncStateDelay = null;
      conflictsList = recoveryAction === "resolveReview" ? [CONFLICT] : [];

      let release!: () => void;
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      syncImpl = async () => {
        await blocked;
        return { kind: "failed", scope: SCOPE, runToken: 1, pending: 1 };
      };

      const harness = mountHook();
      try {
        await harness.mount();
        const drain = harness.api.stopAndDrain(SCOPE);
        release();
        await assert.rejects(drain, /could not finish/i);

        syncImpl = async () => ({
          kind: "synced",
          scope: SCOPE,
          runToken: 2,
          pending: 0,
          conflicts: 0,
        });

        if (recoveryAction === "requestSync") {
          await act(async () => {
            harness.api.requestSync(SCOPE);
            await flushMicrotasks();
          });
        } else {
          await act(async () => {
            harness.api.openReview();
            await flushMicrotasks();
          });
          await act(async () => {
            const outcome = await harness.api.resolveReview("local");
            assert.equal(outcome, "resolved");
            await flushMicrotasks();
          });
        }

        assert.equal(coordinatorCreations, 2);
        assert.equal(syncCalls, 2);
      } finally {
        await harness.unmount();
      }
    }
  });

  await t.test("stopAndDrain fences an in-flight async initialization so no stale sync starts", async () => {
    syncCalls = 0;
    coordinatorCreations = 0;
    conflictsList = [];

    let releaseInit!: () => void;
    syncStateDelay = new Promise<void>((resolve) => {
      releaseInit = resolve;
    });
    syncImpl = async () => ({
      kind: "synced",
      scope: SCOPE,
      runToken: 1,
      pending: 0,
      conflicts: 0,
    });

    const harness = mountHook();
    try {
      await harness.mount();
      // Initialization is still awaiting IndexedDB; stopAndDrain must fence it.
      await harness.api.stopAndDrain(SCOPE);

      releaseInit();
      await act(async () => {
        await flushMicrotasks();
      });

      assert.equal(coordinatorCreations, 0);
      assert.equal(syncCalls, 0);
    } finally {
      syncStateDelay = null;
      await harness.unmount();
    }
  });

  dom.window.close();
});
