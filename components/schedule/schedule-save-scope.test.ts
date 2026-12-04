import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createContext, createElement, startTransition, Suspense, useContext, type ReactNode } from "react";

import { accountScheduleScope } from "@/lib/schedule/scope";
import { ScheduleValidationError } from "@/lib/schedule/validation";
import type { ScheduleCourse } from "@/lib/schedule/types";

const A = accountScheduleScope("00000000-0000-4000-8000-000000000001");
const B = accountScheduleScope("00000000-0000-4000-8000-000000000002");
const empty: never[] = [];
const noop = () => {};
const hidden = () => null;
const facilityData = {
  facilities: empty, rooms: empty, optionsQuery: "", source: "local",
  loading: false, error: null,
};
let scope = A;
let bRenders = 0;
function fixtureCourse(id: string, code: string, title: string): ScheduleCourse {
  return {
    id, code, title, color: "blue",
    meetings: [{ id: "tba", days: [1], startMinute: 480, endMinute: 540 }],
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  };
}
const courses = new Map([
  [A, [fixtureCourse("course-a", "CS101", "Course in A")]],
  [B, [fixtureCourse("course-b", "CS102", "Course in B")]],
]);
let saves: Array<{
  scope: typeof A;
  resolve(): void;
  reject(error: Error): void;
}> = [];
let feedback: Array<"error" | "success"> = [];

// Keep the page and form real; replace only infrastructure and layout wrappers.
function html(tag: string) {
  return function Html({ variant, size, asChild, ...props }: Record<string, unknown>) {
    void variant; void size; void asChild;
    return createElement(tag, props);
  };
}

const Open = createContext(false);
function TestDialog({ open, children }: { open: boolean; children: ReactNode }) {
  return createElement(Open.Provider, { value: open }, children);
}
function TestDialogContent({ children }: { children: ReactNode }) {
  const open = useContext(Open);
  return open ? createElement("section", null, children) : null;
}

const requireForTest = createRequire(__filename);
for (const [name, namedExports] of Object.entries({
  dexie: {
    liveQuery: () => ({
      subscribe({ next }: { next(value: ScheduleCourse[]): void }) {
        let active = true;
        const mountedScope = scope;
        queueMicrotask(() => { if (active) next(courses.get(mountedScope) ?? []); });
        return { unsubscribe: () => { active = false; } };
      },
    }),
  },
  "next/navigation": { useRouter: () => ({ push: noop }) },
  "lucide-react": {
    CalendarDays: hidden,
    Database: hidden,
    Plus: hidden,
    Trash2: hidden,
    TriangleAlert: hidden,
  },
  sonner: {
    toast: {
      error: () => { feedback.push("error"); },
      success: () => { feedback.push("success"); },
    },
  },
  "@/components/ui/button": { Button: html("button") },
  "@/components/ui/input": { Input: html("input") },
  "@/components/ui/label": { Label: html("label") },
  "@/components/ui/textarea": { Textarea: html("textarea") },
  "@/components/ui/dialog": {
    Dialog: TestDialog, DialogDescription: html("p"), DialogTitle: html("h2"),
  },
  "@/components/ui/dialog-scaffold": {
    DialogScaffoldBody: html("div"), DialogScaffoldContent: TestDialogContent,
    DialogScaffoldFooter: html("footer"), DialogScaffoldHeader: html("header"),
  },
  "@/components/ui/card": {
    Card: html("section"), CardContent: html("div"),
    CardHeader: html("header"), CardTitle: html("h2"),
  },
  "@/components/admin/confirm-dialog": { ConfirmDialog: hidden },
  "@/components/facility/use-facility-search-data": {
    useFacilitySearchData: () => facilityData,
  },
  "@/components/facility/facility-search-combobox": { FacilitySearchCombobox: hidden },
  "@/lib/schedule/repository": {
    ScheduleRepository: class {
      constructor(private readonly scope: typeof A) {}
      put() {
        return new Promise<void>((resolve, reject) => {
          saves.push({ scope: this.scope, resolve, reject });
        });
      }
    },
  },
  "@/lib/schedule/sync/feature-flag": { isScheduleAccountSyncEnabled: () => true },
  "./schedule-agenda": {
    ScheduleAgenda: ({ courses, onEdit }: {
      courses: ScheduleCourse[];
      onEdit(course: ScheduleCourse): void;
    }) => createElement("button", { onClick: () => onEdit(courses[0]) }, "Edit fixture course"),
  },
  "./next-class-card": { NextClassCard: hidden },
  "./schedule-week-grid": { ScheduleWeekGrid: hidden },
  "./schedule-transfer-dialog": { ScheduleTransferDialog: hidden },
  "./schedule-account-panel": { ScheduleAccountPanel: hidden },
  "./schedule-reconciliation-dialog": { ScheduleReconciliationDialog: hidden },
  "./schedule-ongoing-review-dialog": { ScheduleOngoingReviewDialog: hidden },
  "./use-schedule-account": {
    useScheduleAccount: () => { if (scope === B) bRenders++; return { scope, account: { kind: "authenticated" } }; },
  },
  "./use-schedule-reconciliation": { useScheduleReconciliation: () => ({}) },
  "./use-schedule-sync": { useScheduleSync: () => ({ requestSync: noop }) },
})) {
  // tsx compiles these files to CommonJS. Resolve dual-entry packages to the
  // same require target the components actually load, including on Node 22.
  const target = name.startsWith(".") || name.startsWith("@/")
    ? name
    : requireForTest.resolve(name);
  mock.module(target, { namedExports });
}

// Only the test process uses this DOM. No account, network, or persistent store.
const { JSDOM } = requireForTest("jsdom") as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<main id='app'></main>", { url: "http://localhost/" });
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Event"] as const) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? dom.window : dom.window[key] });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
const errorSummary = "Review the highlighted schedule fields.";

function click(text: string) {
  const button = [...document.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === text);
  assert(button, `Missing button: ${text}. Visible: ${document.body.textContent?.slice(0, 500)}`);
  button.click();
}

test("schedule save settlement affects only the current form", async (t) => {
  t.after(() => dom.window.close());
  const { createRoot } = await import("react-dom/client");
  const { SchedulePageClient } = await import("./schedule-page-client");
  for (const [name, path, reject, busy, cleanEditor = false] of [
    ["late success after A→B", [B], false, false],
    ["late rejection after A→B", [B], true, false],
    ["late rejection leaves a clean B editor untouched", [B], true, false, true],
    ["late success after A→B→A", [B, A], false, false],
    ["late rejection after A→B→A", [B, A], true, false],
    ["late success while B is saving", [B], false, true],
    ["late rejection while B is saving", [B], true, true],
    ["same-account success", [], false, false],
    ["same-account rejection", [], true, false],
  ] as const) {
    await t.test(name, async () => {
      scope = A;
      saves = [];
      feedback = [];
      const mount = document.getElementById("app");
      assert(mount);
      const root = createRoot(mount);
      const render = () => root.render(createElement(SchedulePageClient));
      const hasSummary = () => document.body.textContent?.includes(errorSummary);
      try {
        await act(async () => render());
        await act(async () => click("Edit fixture course"));
        await act(async () => click("Save course"));
        assert.equal(saves.length, 1);
        assert.equal(saves[0].scope, A);

        for (const next of path) {
          scope = next;
          await act(async () => render());
        }
        if (path.length) {
          await act(async () => click(cleanEditor || busy ? "Edit fixture course" : "Add course"));
          if (cleanEditor || busy) {
            assert.equal(hasSummary(), false);
          } else {
            await act(async () => click("Save course"));
            assert(hasSummary(), "The new form must have its own validation summary before the old save completes");
          }
        }
        if (busy) {
          await act(async () => click("Save course"));
          assert.equal(saves.length, 2);
          assert.equal(saves[1].scope, B);
        }

        const titleValue = () => document.querySelector<HTMLInputElement>("#course-title")?.value;
        const titleError = () => document.getElementById("course-title-error")?.textContent;
        const titleInvalid = () => document.getElementById("course-title")?.getAttribute("aria-invalid");
        const currentTitle = [titleValue(), titleError(), titleInvalid()];

        await act(async () => {
          if (reject) saves[0].reject(new ScheduleValidationError([{ field: "title", message: "Invalid title" }]));
          else saves[0].resolve();
        });

        assert.deepEqual(feedback, path.length ? [] : [reject ? "error" : "success"]);
        assert.equal(hasSummary(), path.length ? !cleanEditor && !busy : reject);
        if (path.length) {
          assert.deepEqual([titleValue(), titleError(), titleInvalid()], currentTitle);
        } else if (reject) {
          assert.equal(titleError(), "Invalid title");
        }
        assert.equal(Boolean(document.getElementById("course-code")), Boolean(path.length || reject));
        assert.equal([...document.querySelectorAll("button")].some((button) => button.textContent === "Saving…"), busy);
        if (busy) {
          await act(async () => saves[1].resolve());
          assert.deepEqual(feedback, ["success"]);
          assert.equal(document.getElementById("course-code"), null);
        }
      } finally {
        await act(async () => root.unmount());
      }
    });
  }

  await t.test("uncommitted B does not suppress a completed A save", async () => {
    scope = A;
    saves = [];
    feedback = [];
    bRenders = 0;
    const mount = document.getElementById("app");
    assert(mount);
    const root = createRoot(mount);
    let suspended = 0;
    const never = new Promise<never>(() => {});
    function Pending({ show }: { show: boolean }) {
      if (show) { suspended++; throw never; }
      return null;
    }
    const render = (show: boolean) => root.render(createElement(
      Suspense, { fallback: createElement("p", null, "Pending account") },
      createElement(SchedulePageClient), createElement(Pending, { show }),
    ));
    try {
      await act(async () => render(false));
      await act(async () => click("Edit fixture course"));
      await act(async () => click("Save course"));
      assert.equal(saves.length, 1);
      assert.equal(saves[0].scope, A);
      scope = B;
      await act(async () => { startTransition(() => render(true)); });
      assert(suspended > 0 && bRenders > 0, "The B render was actually attempted and suspended");
      assert.equal(document.body.textContent?.includes("Pending account"), false);
      assert.equal(document.querySelector<HTMLInputElement>("#course-code")?.value, "CS101");
      scope = A;
      await act(async () => { saves[0].resolve(); });
      assert.deepEqual(feedback, ["success"]);
      assert.equal(document.getElementById("course-code"), null);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
