import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, type ReactNode } from "react";

type AuthCallback = (event: string, session: { user?: { id?: string } } | null) => void;
const authCallbacks: AuthCallback[] = [];
const userResolvers: Array<(id: string) => void> = [];
let resetCalls = 0;

mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => ({
      auth: {
        getUser() {
          return new Promise<{ data: { user: { id: string } }; error: null }>((resolve) => {
            userResolvers.push((id) => resolve({ data: { user: { id } }, error: null }));
          });
        },
        onAuthStateChange(callback: AuthCallback) {
          authCallbacks.push(callback);
          return { data: { subscription: { unsubscribe() {} } } };
        },
      },
    }),
  },
});
mock.module("@/lib/chat/session", {
  namedExports: {
    resetChatSession: () => { resetCalls += 1; },
  },
});
mock.module("next/navigation", { namedExports: { useRouter: () => ({ push() {}, refresh() {} }) } });
mock.module("@/components/ui/button", {
  namedExports: {
    Button: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement("button", props, children),
  },
});
mock.module("@/components/help/help-guide-dialog", {
  namedExports: { HelpGuideButton: () => null },
});
mock.module("lucide-react", { namedExports: { Menu: () => null, LogOut: () => null } });

test("AdminHeader ignores stale out-of-order user resolutions", async () => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const dom = new JSDOM("<main></main>", { url: "https://smartmap.test/", pretendToBeVisual: true });
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: key === "window" ? dom.window : key === "document" ? dom.window.document : key === "navigator" ? dom.window.navigator : true,
      configurable: true,
      writable: true,
    });
  }

  const { createRoot } = await import("react-dom/client");
  const { AdminHeader } = await import("./admin-header");
  const root = createRoot(document.querySelector("main")!);
  const waitForTimers = () => new Promise((resolve) => setTimeout(resolve, 10));
  try {
    await act(async () => { root.render(createElement(AdminHeader, { onMenuClick() {} })); });
    await waitForTimers();
    assert.equal(userResolvers.length, 1);
    userResolvers.shift()!("user-a");
    await act(async () => { await waitForTimers(); });
    assert.equal(authCallbacks.length, 1);

    authCallbacks[0]("SIGNED_IN", { user: { id: "user-b" } });
    authCallbacks[0]("SIGNED_IN", { user: { id: "user-c" } });
    await waitForTimers();
    assert.equal(userResolvers.length, 2);

    userResolvers.splice(1, 1)[0]!("user-c");
    await act(async () => { await waitForTimers(); });
    assert.equal(resetCalls, 1);

    userResolvers.shift()!("user-b");
    await act(async () => { await waitForTimers(); });
    assert.equal(resetCalls, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    authCallbacks.length = 0;
    userResolvers.length = 0;
    resetCalls = 0;
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
