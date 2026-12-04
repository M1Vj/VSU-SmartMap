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
});
