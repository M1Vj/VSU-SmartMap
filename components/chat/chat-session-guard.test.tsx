import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";

const authCallbacks: Array<(_event: string, session: { user?: { id?: string } } | null) => void> = [];
let verifiedUserId = "student-a";
mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({
      auth: {
        async getUser() { return { data: { user: { id: verifiedUserId } }, error: null }; },
        onAuthStateChange(callback: (_event: string, session: { user?: { id?: string } } | null) => void) {
          authCallbacks.push(callback);
          return { data: { subscription: { unsubscribe() {} } } };
        },
      },
    }),
  },
});

test("ChatSessionGuard preserves storage until an account transition is verified", async (t) => {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as { JSDOM: new (html: string, options: { url: string }) => { window: Window } };
  const dom = new JSDOM("<main></main>", { url: "https://smartmap.test/" });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });

  const { createRoot } = await import("react-dom/client");
  const { ChatSessionGuard } = await import("./chat-session-guard.tsx");
  const root = createRoot(dom.window.document.querySelector("main")!);
  await act(async () => {
    root.render(createElement(ChatSessionGuard));
  });

  assert.equal(authCallbacks.length, 1);
  const storage = dom.window.sessionStorage;
  storage.setItem("vsu-smartmap-chat", JSON.stringify({ owner: "user:someone-else", messages: ["private"] }));
  storage.setItem("vsu-smartmap-chat-conversation-id", "legacy");
  authCallbacks[0]("INITIAL_SESSION", { user: { id: "student-a" } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storage.getItem("vsu-smartmap-chat"), null);
  assert.equal(storage.getItem("vsu-smartmap-chat-conversation-id"), null);
  storage.setItem("vsu-smartmap-chat", JSON.stringify({ owner: "user:student-a" }));
  verifiedUserId = "student-a";
  authCallbacks[0]("SIGNED_IN", { user: { id: "student-b" } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storage.getItem("vsu-smartmap-chat"), JSON.stringify({ owner: "user:student-a" }));

  verifiedUserId = "student-b";
  authCallbacks[0]("SIGNED_IN", { user: { id: "student-b" } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(storage.getItem("vsu-smartmap-chat"), null);

  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete (globalThis as Record<string, unknown>).window;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete (globalThis as Record<string, unknown>).document;
    authCallbacks.length = 0;
    verifiedUserId = "student-a";

  });
});
