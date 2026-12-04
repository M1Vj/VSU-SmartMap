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
const fixture: StoredScheduleConflict = {key:"fixture", scope:A, courseId:"c", serverRevision:1};
mock.module("@/lib/db", {namedExports: {db: {
  schedule_sync_state: {get: async () => undefined},
  schedule_outbox: {where: () => ({equals: () => ({count: async () => {
    if (failReads) { failedPendingReads++; throw new Error("Unavailable test store"); }
    return fallbackTest ? 7 : 0;
  }})})},
  schedule_conflicts: {where: () => ({equals: () => ({
    toArray: async () => {
      if (failReads) { failedConflictReads++; throw new Error("Unavailable test store"); }
      return fallbackTest ? [fixture, { ...fixture, key: "quarantined", reviewKind: "quarantine" }] : [];
    },
    sortBy: () => new Promise<StoredScheduleConflict[]>(r=>need.push(r)),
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
  dom.window.close();
});
