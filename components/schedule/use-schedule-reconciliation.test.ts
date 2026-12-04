import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";
import { accountScheduleScope } from "@/lib/schedule/scope";
import type { ScheduleCourse } from "@/lib/schedule/types";

const scopeA = accountScheduleScope("11111111-1111-4111-8111-111111111111");
const sampleCourse: ScheduleCourse = {
  id: "22222222-2222-4222-8222-222222222222",
  code: "CS101",
  title: "Intro",
  color: "blue",
  meetings: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      days: [1],
      startMinute: 480,
      endMinute: 540,
    },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

let pullCount = 0;

mock.module("@/lib/db", {
  namedExports: {
    db: {
      schedule_sync_state: {
        get: async () => undefined,
      },
      schedule_scoped_courses: {
        where: () => ({
          equals: (target: string) => ({
            toArray: async () =>
              target === "guest" ? [{ course: sampleCourse }] : [],
          }),
        }),
      },
    },
  },
});

mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({}),
  },
});

mock.module("@/lib/schedule/sync/cloud-gateway", {
  namedExports: {
    SupabaseScheduleGateway: class {
      async pullAllBounded() {
        pullCount += 1;
        return [];
      }
    },
  },
});

const req = createRequire(__filename);
const { JSDOM } = req("jsdom") as {
  JSDOM: new (
    html: string,
    options: { url: string },
  ) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<main id='app'></main>", { url: "http://localhost/" });
for (const k of ["window", "document", "navigator", "HTMLElement", "Event"] as const) {
  Object.defineProperty(globalThis, k, {
    configurable: true,
    value: k === "window" ? dom.window : dom.window[k],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});

test("reconciliation resume() clears dismissed state so Sync now re-opens reconciliation", async (t) => {
  t.after(() => dom.window.close());
  const { createRoot } = await import("react-dom/client");
  const { useScheduleReconciliation } = await import("./use-schedule-reconciliation");

  const onApplied = () => {};
  function Harness() {
    const rec = useScheduleReconciliation({
      enabled: true,
      scope: scopeA,
      accountVerified: true,
      consentEnabled: true,
      onApplied,
    });
    return createElement(
      "div",
      null,
      createElement("output", null, rec.snapshot ? "snapshot-ready" : "no-snapshot"),
      createElement("button", { type: "button", onClick: rec.cancel }, "Dismiss"),
      createElement("button", { type: "button", onClick: rec.resume }, "Resume"),
    );
  }

  const root = createRoot(document.getElementById("app")!);
  const output = () => document.querySelector("output")?.textContent;
  const clickButton = (label: string) => {
    const button = [...document.querySelectorAll("button")].find(
      (entry) => entry.textContent === label,
    );
    assert(button);
    button.click();
  };
  try {
    await act(async () => root.render(createElement(Harness)));
    assert.equal(pullCount, 1);
    assert.equal(output(), "snapshot-ready", "Initial reconciliation snapshot should appear");

    // Dismiss via Not now -> cancel()
    await act(async () => clickButton("Dismiss"));
    assert.equal(output(), "no-snapshot");
    assert.equal(pullCount, 1);

    // Calling resume() clears deferredScope and re-runs reconciliation
    await act(async () => clickButton("Resume"));
    assert.equal(pullCount, 2);
    assert.equal(output(), "snapshot-ready", "Reconciliation snapshot should reopen after resume()");
  } finally {
    await act(async () => root.unmount());
  }
});
