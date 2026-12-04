import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, startTransition, Suspense } from "react";
import type { useScheduleSync as Hook } from "./use-schedule-sync";
import type { StoredScheduleConflict } from "@/lib/schedule/local-types";
const A = "user:fixture-a" as const;
const B = "user:fixture-b" as const;
const need: Array<(rows: StoredScheduleConflict[])=>void> = [];
let fallbackTest = false;
let failReads = false;
let failedPendingReads = 0;
let failedConflictReads = 0;
let dynamicPendingCount: number | null = null;
const fixture: StoredScheduleConflict = {key:"fixture", scope:A, courseId:"c", serverRevision:1};
let liveConflicts: StoredScheduleConflict[] | null = null;
const mockLocalFingerprint = (
  review: Pick<StoredScheduleConflict, "local" | "localDeleted">,
) => JSON.stringify({ localDeleted: Boolean(review.localDeleted), local: review.local ?? null });

mock.module("@/lib/schedule/sync/dexie-sync-store", {
  namedExports: {
    createDexieScheduleSyncLocalStore: () => { throw new Error("Not used"); },
    getLocalConflictFingerprint: mockLocalFingerprint,
    resolveDexieScheduleReview: async (
      _db: unknown,
      _scope: unknown,
      key: string,
      _choice: string,
      expectedServerRevision: number,
      expectedLocalFingerprint?: string,
    ) => {
      if (liveConflicts) {
        const current = liveConflicts.find((row) => row.key === key);
        if (
          !current ||
          current.serverRevision !== expectedServerRevision ||
          (expectedLocalFingerprint !== undefined &&
            mockLocalFingerprint(current) !== expectedLocalFingerprint)
        ) {
          return { resolved: false as const, reason: "stale-review" as const };
        }
        liveConflicts = liveConflicts.filter((row) => row.key !== key);
      }
      return { resolved: true as const };
    },
  },
});
mock.module("@/lib/db", {namedExports: {db: {
  schedule_sync_state: {get: async () => undefined},
  schedule_outbox: {where: () => ({equals: () => ({count: async () => {
    if (failReads) { failedPendingReads++; throw new Error("Unavailable test store"); }
    if (dynamicPendingCount !== null) return dynamicPendingCount;
    return fallbackTest ? 7 : 0;
  }})})},
  schedule_conflicts: {where: () => ({equals: () => ({
    toArray: async () => {
      if (failReads) { failedConflictReads++; throw new Error("Unavailable test store"); }
      if (liveConflicts) return [...liveConflicts];
      return fallbackTest ? [fixture, { ...fixture, key: "quarantined", reviewKind: "quarantine" }] : [];
    },
    sortBy: () => liveConflicts
      ? Promise.resolve([...liveConflicts])
      : new Promise<StoredScheduleConflict[]>(r=>need.push(r)),
  })})},
}}});
mock.module("@/lib/supabase/browser-client", {namedExports:{getSupabaseBrowserClient: ()=>{throw new Error("No network");}}});
const req = createRequire(__filename);
const { JSDOM } = req("jsdom") as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<main id='app'></main>", {url:"http://localhost/"});
for(const k of ["window","document","navigator","HTMLElement","Event"] as const) Object.defineProperty(globalThis,k,{configurable:true,value:k==="window"?dom.window:dom.window[k]});
Object.defineProperty(globalThis,"IS_REACT_ACT_ENVIRONMENT",{configurable:true,value:true});
test("review feedback stays with the committed schedule view", async(t)=>{
  const {createRoot}=await import("react-dom/client");
  const {useScheduleSync}=await import("./use-schedule-sync");
  for (const [name, path, present] of [
    ["no transition", [], true],
    ["suspended B", [[B,true]], true],
    ["committed B", [[B,false]], false],
    ["committed B then A", [[B,false],[A,false]], false],
  ] as const) await t.test(name, async()=>{
    need.length=0;
    let b=0, suspended=0;
    const pending=new Promise<never>(()=>{});
    function Panel({scope,shouldSuspend}:{scope:typeof A|typeof B;shouldSuspend:boolean}){
      const result=useScheduleSync({enabled:false,scope,authenticated:true,offlineVerified:false,consentEnabled:false,reconciliationVersion:0});
      if(scope===B){b++;if(shouldSuspend){suspended++;throw pending}}
      return createElement("section",{ "data-committed-scope":scope },
        createElement("button",{onClick:result.openReview},"Review"),
        createElement("p",null,result.review?.key??"waiting"));
    }
    const root=createRoot(document.getElementById("app")!);
    const render=(scope:typeof A|typeof B,shouldSuspend=false)=>root.render(createElement(Suspense,{fallback:"fallback"},createElement(Panel,{scope,shouldSuspend})));
    const committed=()=>document.querySelector("[data-committed-scope]")?.getAttribute("data-committed-scope");
    try {
      await act(async()=>render(A));
      await act(async()=>document.querySelector("button")?.click());
      assert.equal(need.length,1);
      for(const [target,shouldSuspend] of path){
        await act(async()=>{
          if(shouldSuspend) startTransition(()=>render(target,true));
          else render(target,false);
        });
        assert.equal(committed(), shouldSuspend? A : target);
      }
      if(path.length) assert.ok(b>0);
      if(name==="suspended B") assert.ok(suspended>0);
      assert.equal(document.querySelector("p")?.textContent,"waiting");
      await act(async()=>need[0]([fixture]));
      assert.equal(document.querySelector("p")?.textContent,present?"fixture":"waiting");
    } finally {await act(async()=>root.unmount());}
  });
  await t.test("same-account refresh keeps the last visible counts when reads fail", async () => {
    fallbackTest = true;
    failReads = false;
    failedPendingReads = 0;
    failedConflictReads = 0;
    const root = createRoot(document.getElementById("app")!);
    function Panel({ revision }: { revision: number }) {
      const result = useScheduleSync({ enabled: false, scope: A, authenticated: true, offlineVerified: false, consentEnabled: false, reconciliationVersion: revision });
      return createElement("output", null, [result.pending, result.conflicts, result.quarantined].join("/"));
    }
    try {
      await act(async () => root.render(createElement(Panel, { revision: 0 })));
      assert.equal(document.querySelector("output")?.textContent, "7/1/1");
      failReads = true;
      await act(async () => root.render(createElement(Panel, { revision: 1 })));
      assert.equal(failedPendingReads, 1, "The revision change retries the pending count");
      assert.equal(failedConflictReads, 1, "The revision change retries review counts");
      assert.equal(document.querySelector("output")?.textContent, "7/1/1");
    } finally {
      await act(async () => root.unmount());
      fallbackTest = false;
      failReads = false;
    }
  });

  await t.test("tracks navigator.onLine unconditionally even when offlineVerified is false", async () => {
    Object.defineProperty(dom.window.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    const root = createRoot(document.getElementById("app")!);
    function Panel() {
      const result = useScheduleSync({
        enabled: true,
        scope: A,
        authenticated: true,
        offlineVerified: false,
        consentEnabled: true,
        reconciliationVersion: 0,
      });
      return createElement("output", null, result.status.kind);
    }
    try {
      await act(async () => root.render(createElement(Panel)));
      assert.equal(document.querySelector("output")?.textContent, "offline");
      Object.defineProperty(dom.window.navigator, "onLine", {
        configurable: true,
        value: true,
      });
      await act(async () => {
        window.dispatchEvent(new Event("online"));
      });
      assert.notEqual(document.querySelector("output")?.textContent, "offline");
      await act(async () => {
        window.dispatchEvent(new Event("offline"));
      });
      assert.equal(document.querySelector("output")?.textContent, "offline");
    } finally {
      Object.defineProperty(dom.window.navigator, "onLine", {
        configurable: true,
        value: true,
      });
      await act(async () => root.unmount());
    }
  });

  await t.test("resolveReview refreshes conflict count from Dexie and auto-advances to the next conflict", async () => {
    liveConflicts = [
      { key: "conflict-1", scope: A, courseId: "c1", serverRevision: 1, reviewKind: "conflict" },
      { key: "conflict-2", scope: A, courseId: "c2", serverRevision: 2, reviewKind: "conflict" },
    ];
    const root = createRoot(document.getElementById("app")!);
    function Panel() {
      const result = useScheduleSync({
        enabled: false,
        scope: A,
        authenticated: true,
        offlineVerified: false,
        consentEnabled: false,
        reconciliationVersion: 0,
      });
      return createElement(
        "div",
        null,
        createElement("output", null, `${result.conflicts}:${result.review?.key ?? "none"}`),
        createElement("button", { type: "button", onClick: result.openReview }, "Open"),
        createElement(
          "button",
          { type: "button", onClick: () => { void result.resolveReview("local"); } },
          "Resolve",
        ),
      );
    }
    const clickButton = (label: string) => {
      const button = [...document.querySelectorAll("button")].find(
        (entry) => entry.textContent === label,
      );
      assert(button);
      button.click();
    };
    try {
      await act(async () => root.render(createElement(Panel)));
      assert.equal(document.querySelector("output")?.textContent, "2:none");
      await act(async () => clickButton("Open"));
      assert.equal(document.querySelector("output")?.textContent, "2:conflict-1");

      await act(async () => clickButton("Resolve"));
      assert.equal(document.querySelector("output")?.textContent, "1:conflict-2");

      await act(async () => clickButton("Resolve"));
      assert.equal(document.querySelector("output")?.textContent, "0:none");
    } finally {
      liveConflicts = null;
      await act(async () => root.unmount());
    }
  });

  await t.test("resolveReview rejects stale serverRevision, refreshes conflict from Dexie, and surfaces a notice", async () => {
    liveConflicts = [
      { key: "conflict-1", scope: A, courseId: "c1", serverRevision: 1, reviewKind: "conflict" },
    ];
    const root = createRoot(document.getElementById("app")!);
    function Panel() {
      const result = useScheduleSync({
        enabled: false,
        scope: A,
        authenticated: true,
        offlineVerified: false,
        consentEnabled: false,
        reconciliationVersion: 0,
      });
      return createElement(
        "div",
        null,
        createElement(
          "output",
          null,
          `${result.review?.key ?? "none"}@${result.review?.serverRevision ?? 0}|${result.error}`,
        ),
        createElement("button", { type: "button", onClick: result.openReview }, "Open"),
        createElement(
          "button",
          {
            type: "button",
            onClick: () => {
              if (result.review) {
                void result.resolveReview("remote", result.review.serverRevision);
              }
            },
          },
          "Resolve",
        ),
      );
    }
    const clickButton = (label: string) => {
      const button = [...document.querySelectorAll("button")].find(
        (entry) => entry.textContent === label,
      );
      assert(button);
      button.click();
    };
    try {
      await act(async () => root.render(createElement(Panel)));
      await act(async () => clickButton("Open"));
      assert.equal(document.querySelector("output")?.textContent, "conflict-1@1|");

      // Simulate a background sync advancing serverRevision to 2 underneath the open dialog
      liveConflicts = [
        { key: "conflict-1", scope: A, courseId: "c1", serverRevision: 2, reviewKind: "conflict" },
      ];

      await act(async () => clickButton("Resolve"));
      const afterStale = document.querySelector("output")?.textContent ?? "";
      assert.match(afterStale, /^conflict-1@2\|/);
      assert.match(afterStale, /updated by a newer cloud sync/i);

      // Confirming the refreshed revision 2 now succeeds and clears the conflict
      await act(async () => clickButton("Resolve"));
      assert.equal(document.querySelector("output")?.textContent, "none@0|");
    } finally {
      liveConflicts = null;
      await act(async () => root.unmount());
    }
  });

  await t.test("resolveReview rejects stale local fingerprint when another tab edits the course underneath", async () => {
    const baseCourse = {
      id: "11111111-1111-4111-8111-111111111111",
      code: "CS1",
      title: "Original local",
      color: "blue" as const,
      meetings: [{ id: "22222222-2222-4222-8222-222222222222", days: [1 as const], startMinute: 480, endMinute: 540 }],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    liveConflicts = [
      {
        key: "conflict-local",
        scope: A,
        courseId: baseCourse.id,
        local: baseCourse,
        serverRevision: 2,
        reviewKind: "conflict",
      },
    ];
    const root = createRoot(document.getElementById("app")!);
    function Panel() {
      const result = useScheduleSync({
        enabled: false,
        scope: A,
        authenticated: true,
        offlineVerified: false,
        consentEnabled: false,
        reconciliationVersion: 0,
      });
      return createElement(
        "div",
        null,
        createElement(
          "output",
          null,
          `${result.review?.local?.title ?? "none"}|${result.error}`,
        ),
        createElement("button", { type: "button", onClick: result.openReview }, "Open"),
        createElement(
          "button",
          {
            type: "button",
            onClick: () => {
              if (result.review) {
                void result.resolveReview(
                  "remote",
                  result.review.serverRevision,
                  mockLocalFingerprint(result.review),
                );
              }
            },
          },
          "Resolve",
        ),
      );
    }
    const clickButton = (label: string) => {
      const button = [...document.querySelectorAll("button")].find(
        (entry) => entry.textContent === label,
      );
      assert(button);
      button.click();
    };
    try {
      await act(async () => root.render(createElement(Panel)));
      await act(async () => clickButton("Open"));
      assert.equal(document.querySelector("output")?.textContent, "Original local|");

      // Another tab updates the local course while keeping serverRevision === 2
      liveConflicts = [
        {
          key: "conflict-local",
          scope: A,
          courseId: baseCourse.id,
          local: { ...baseCourse, title: "Edited in tab 2" },
          serverRevision: 2,
          reviewKind: "conflict",
        },
      ];

      await act(async () => clickButton("Resolve"));
      const afterStale = document.querySelector("output")?.textContent ?? "";
      assert.match(afterStale, /^Edited in tab 2\|/);
      assert.match(afterStale, /updated by a newer cloud sync or local edit/i);

      // Re-confirming against the refreshed local version succeeds
      await act(async () => clickButton("Resolve"));
      assert.equal(document.querySelector("output")?.textContent, "none|");
    } finally {
      liveConflicts = null;
      await act(async () => root.unmount());
    }
  });

  await t.test("requestSync refreshes pending outbox count for the active scope", async () => {
    dynamicPendingCount = 0;
    const root = createRoot(document.getElementById("app")!);
    function Panel() {
      const result = useScheduleSync({
        enabled: false,
        scope: A,
        authenticated: true,
        offlineVerified: false,
        consentEnabled: false,
        reconciliationVersion: 0,
      });
      return createElement(
        "div",
        null,
        createElement("output", null, String(result.pending)),
        createElement(
          "button",
          { type: "button", onClick: () => result.requestSync(A) },
          "Queue",
        ),
      );
    }
    try {
      await act(async () => root.render(createElement(Panel)));
      assert.equal(document.querySelector("output")?.textContent, "0");

      dynamicPendingCount = 3;
      const button = document.querySelector("button");
      assert(button);
      await act(async () => button.click());
      assert.equal(document.querySelector("output")?.textContent, "3");
    } finally {
      dynamicPendingCount = null;
      await act(async () => root.unmount());
    }
  });
  dom.window.close();
});
