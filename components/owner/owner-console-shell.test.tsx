import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, type ReactNode } from "react";

mock.module("next/link", {
  defaultExport: function MockLink({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) {
    return createElement("a", { href, ...rest }, children);
  },
});

mock.module("next/navigation", {
  namedExports: {
    usePathname: () => "/owner",
    useRouter: () => ({ push() {}, refresh() {} }),
  },
});

mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => ({
      auth: {
        async signOut() {
          return { error: null };
        },
      },
    }),
  },
});

test("OwnerConsoleShell provides non-empty accessible names on Sign out and New Listing controls", async () => {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const globals = [
    "window",
    "document",
    "navigator",
    "Element",
    "HTMLElement",
    "DocumentFragment",
    "MutationObserver",
    "Node",
    "NodeFilter",
  ] as const;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of globals) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  const previousAct = Object.getOwnPropertyDescriptor(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
  );
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });

  const { createRoot } = await import("react-dom/client");
  const { OwnerConsoleShell } = await import("./owner-console-shell");
  const mount = document.getElementById("root");
  assert.ok(mount);
  const root = createRoot(mount);

  try {
    await act(async () => {
      root.render(
        <OwnerConsoleShell userEmail="owner@example.test" isOwner>
          <p>Dashboard Body</p>
        </OwnerConsoleShell>,
      );
    });

    const signOutBtn = mount.querySelector<HTMLButtonElement>('button[aria-label="Sign out"]');
    assert.ok(signOutBtn, "Expected Sign out button with explicit aria-label");
    assert.equal(signOutBtn.getAttribute("aria-label"), "Sign out");

    const newListingLink = mount.querySelector<HTMLAnchorElement>('a[href="/owner/listings/new"]');
    assert.ok(newListingLink, "Expected New Listing link");
    const srOnlyLabel = newListingLink.querySelector(".sr-only");
    assert.ok(srOnlyLabel, "Expected sr-only fallback label inside New Listing link");
    assert.equal(srOnlyLabel.textContent?.trim(), "New Listing");
    assert.match(srOnlyLabel.className, /\bxs:hidden\b/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    for (const [key, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    if (previousAct) {
      Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousAct);
    } else {
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  }
});
