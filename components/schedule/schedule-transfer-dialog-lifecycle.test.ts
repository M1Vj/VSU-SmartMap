import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { act, createContext, createElement, useContext, type ReactNode } from "react";
import { createRequire } from "node:module";
import { exportScheduleBackup } from "@/lib/schedule/backup";
const Open = createContext(false);
const html = (tag: string) => function StubElement({ variant, ...props }: Record<string, unknown>) {
  void variant;
  return createElement(tag, props);
};
mock.module("@/components/ui/button", { namedExports: { Button: html("button") } });
mock.module("@/components/ui/input", { namedExports: { Input: html("input") } });
mock.module("@/components/ui/label", { namedExports: { Label: html("label") } });
mock.module("@/components/ui/dialog", { namedExports: {
 Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => createElement(Open.Provider,{value:open},children),
 DialogTitle: html("h2"), DialogDescription: html("p"),
} });
mock.module("@/components/ui/dialog-scaffold", { namedExports: {
 DialogScaffoldContent: ({children}:{children:ReactNode}) => useContext(Open)?createElement("section",null,children):null,
 DialogScaffoldFooter: html("div"), DialogScaffoldBody: html("div"), DialogScaffoldHeader: html("div"),
} });
const require=createRequire(__filename);
const { JSDOM } = require("jsdom") as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
};
const dom=new JSDOM("<main id='app'></main>",{url:"http://localhost/"});
for (const k of ["window","document","navigator","HTMLElement","Event"] as const) Object.defineProperty(globalThis,k,{value:k==="window"?dom.window:dom.window[k],configurable:true});
Object.defineProperty(globalThis,"IS_REACT_ACT_ENVIRONMENT",{value:true,configurable:true});
test("backup results belong to the current picker and selection", async (t) => {
  t.after(() => dom.window.close());
  const { createRoot } = await import("react-dom/client");
  const { ScheduleTransferDialog } = await import("./schedule-transfer-dialog");
  const contents = exportScheduleBackup([]);

  for (const mode of ["open", "close", "reopen", "latest", "error"] as const) await t.test(mode, async () => {
    const seen: unknown[] = [];
    const root = createRoot(document.getElementById("app")!);
    const render = (open: boolean) => root.render(createElement(ScheduleTransferDialog, {
      open, courses: [], busy: false,
      onClose: () => render(false),
      onRestoreReady: (data) => seen.push(data),
    }));
    async function select() {
      let resolve!: (data: string) => void;
      let reject!: (error: Error) => void;
      const file = { size: contents.length, text: () => new Promise<string>((ok, no) => { resolve = ok; reject = no; }) };
      const input = document.querySelector('input[type=file]');
      assert(input);
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
      assert.equal(typeof resolve, "function");
      return { resolve, reject };
    }
    try {
      await act(async () => render(true));
      const first = await select();
      if (mode === "close" || mode === "reopen") {
        const closeButton = [...document.querySelectorAll("button")].find((button) => button.textContent === "Close");
        assert(closeButton);
        await act(async () => closeButton.click());
        assert.equal(document.querySelector('input[type=file]'), null);
        if (mode === "reopen") await act(async () => render(true));
      }
      if (mode === "latest") {
        const second = await select();
        await act(async () => second.resolve(contents));
        assert.equal(seen.length, 1);
      }
      await act(async () => {
        if (mode === "reopen" || mode === "error") first.reject(new Error("Selected backup could not be read"));
        else first.resolve(contents);
      });
      assert.equal(seen.length, mode === "open" || mode === "latest" ? 1 : 0);
      assert.equal(document.querySelector('[role="alert"]')?.textContent, mode === "error" ? "Selected backup could not be read" : undefined);
    } finally {
      await act(async () => root.unmount());
    }
  });

  await t.test("defaults termEnd to +120 days, disables 0-VEVENT export, and imports ICS", async () => {
    const { defaultScheduleTermEnd } = await import("@/lib/schedule/ics");
    const seen: unknown[] = [];
    const root = createRoot(document.getElementById("app")!);
    try {
      await act(async () =>
        root.render(
          createElement(ScheduleTransferDialog, {
            open: true,
            courses: [],
            busy: false,
            onClose: () => {},
            onRestoreReady: (data) => seen.push(data),
          }),
        ),
      );
      const startInput = document.getElementById("term-start") as HTMLInputElement | null;
      const endInput = document.getElementById("term-end") as HTMLInputElement | null;
      assert(startInput && endInput);
      assert.equal(endInput.value, defaultScheduleTermEnd(startInput.value, 120));

      const exportButton = [...document.querySelectorAll("button")].find(
        (btn) => btn.textContent === "Download ICS",
      );
      assert(exportButton);
      assert.equal(exportButton.disabled, true);
      assert.match(document.body.textContent ?? "", /0 events/);

      // Import an ICS file through the second file input
      const icsText = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "SUMMARY:CS101 - Intro to CS",
        "DTSTART;TZID=Asia/Manila:20260803T080000",
        "DTEND;TZID=Asia/Manila:20260803T093000",
        "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
        "LOCATION:CS Building",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
      const fileInputs = [...document.querySelectorAll('input[type="file"]')];
      assert.equal(fileInputs.length, 2);
      const icsInput = fileInputs[1]!;
      const icsFile = { size: icsText.length, text: async () => icsText };
      Object.defineProperty(icsInput, "files", { value: [icsFile], configurable: true });
      await act(async () => {
        icsInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      assert.match(document.body.textContent ?? "", /Ready to import 1 course from ICS/);
      const importConfirm = [...document.querySelectorAll("button")].find(
        (btn) => btn.textContent?.includes("Import 1 course"),
      );
      assert(importConfirm);
      await act(async () => importConfirm.click());
      assert.equal(seen.length, 1);
      const restored = seen[0] as { courses: Array<{ code: string }> };
      assert.equal(restored.courses[0]?.code, "CS101");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
