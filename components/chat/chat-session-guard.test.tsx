import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";

const authCallbacks: Array<(_event: string, session: { user?: { id?: string } } | null) => void> = [];
let resetCount = 0;

mock.module("@/lib/chat/session", {
  namedExports: {
    resetChatSession: () => {
      resetCount += 1;
    },
  },
});
mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({
      auth: {
        onAuthStateChange(callback: (_event: string, session: { user?: { id?: string } } | null) => void) {
          authCallbacks.push(callback);
          return { data: { subscription: { unsubscribe() {} } } };
        },
      },
    }),
  },
});

test("ChatSessionGuard clears a route-wide chat session on account transition", async (t) => {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as { JSDOM: new (html: string) => { window: Window } };
  const dom = new JSDOM("<main></main>");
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
  authCallbacks[0]("INITIAL_SESSION", { user: { id: "student-a" } });
  authCallbacks[0]("SIGNED_IN", { user: { id: "student-b" } });
  assert.equal(resetCount, 1);

  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete (globalThis as Record<string, unknown>).window;
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else delete (globalThis as Record<string, unknown>).document;
    authCallbacks.length = 0;
    resetCount = 0;
  });
});
