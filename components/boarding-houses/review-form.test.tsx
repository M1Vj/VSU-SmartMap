import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act } from "react";

const redirects: string[] = [];
mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({
      auth: {
        async signInWithOAuth({ options }: { options: { redirectTo: string } }) {
          redirects.push(options.redirectTo);
          if (redirects.length === 1) throw new Error("private provider details");
          return { error: null };
        },
      },
    }),
  },
});
mock.module("@/app/(student)/boarding-houses/[slug]/actions", {
  namedExports: { submitReviewAction: assert.fail, submitBoardingHouseReport: assert.fail },
});
mock.module("@/components/ui/turnstile-widget", {
  namedExports: { TurnstileWidget: assert.fail },
});

test("a rejected review sign-in shows a safe alert and can retry the same listing", async () => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window };
  };
  const { window } = new JSDOM("<main></main>", { url: "https://smartmap.test/" });
  const globals = { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map((key) =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const));
  Object.assign(globalThis, globals);
  try {
    const { createRoot } = await import("react-dom/client");
    const { ReviewForm } = await import("./review-form");
    const mount = window.document.querySelector("main")!;
    const root = createRoot(mount);
    try {
      await act(async () => {
        root.render(<ReviewForm listingId="listing" slug="green-gate" isAuthenticated={false} />);
      });
      const button = mount.querySelector("button")!;
      await act(async () => button.click());
      assert.equal(mount.querySelector('[role="alert"]')?.textContent,
        "Unable to start Google sign-in. Please try again.");
      assert.equal(button.disabled, false);
      await act(async () => button.click());
      assert.equal(mount.querySelector('[role="alert"]'), null);
      assert.equal(button.disabled, true);
      const callback = "https://smartmap.test/auth/callback?next=%2Fboarding-houses%2Fgreen-gate";
      assert.deepEqual(redirects, [callback, callback]);
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
