import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act } from "react";

const redirects: string[] = [];
let initiate = async () => {};
mock.module("@/lib/supabase/browser-client", {
  namedExports: {
    getSupabaseBrowserClient: () => ({
      auth: {
        async signInWithOAuth({ options }: { options: { redirectTo: string } }) {
          redirects.push(options.redirectTo);
          await initiate();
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
  namedExports: { TurnstileWidget: () => null },
});

async function withReview(check: (form: {
  mount: HTMLElement;
  render: (callbackFailed?: boolean, authenticated?: boolean) => Promise<void>;
  show: (persisted: boolean) => Promise<void>;
}) => Promise<void>) {
  redirects.length = 0;
  initiate = async () => {};
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis };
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
      await check({
        mount,
        async render(callbackFailed = false, authenticated = false) {
          await act(async () => {
            root.render(
              <ReviewForm
                listingId="listing"
                slug="green-gate"
                isAuthenticated={authenticated}
                callbackFailed={callbackFailed}
              />,
            );
          });
        },
        async show(persisted) {
          await act(async () => {
            window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted }));
          });
        },
      });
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
}

const callback = "https://smartmap.test/auth/callback?next=%2Fboarding-houses%2Fgreen-gate";

test("a rejected review sign-in shows a safe alert and can retry the same listing", () =>
  withReview(async ({ mount, render }) => {
    initiate = async () => {
      if (redirects.length === 1) throw new Error("private provider details");
    };
    await render();
    const button = mount.querySelector("button")!;
    await act(async () => button.click());
    assert.equal(mount.querySelector('[role="alert"]')?.textContent,
      "Unable to start Google sign-in. Please try again.");
    assert.equal(button.disabled, false);
    await act(async () => button.click());
    assert.equal(mount.querySelector('[role="alert"]'), null);
    assert.equal(button.disabled, true);
    assert.deepEqual(redirects, [callback, callback]);
  }));

test("a callback failure takes the guest to a described retry, never the authenticated form", () =>
  withReview(async ({ mount, render }) => {
    await render();
    assert.equal(mount.querySelector('[role="alert"]'), null);
    await render(true);
    const button = mount.querySelector("button")!;
    const alert = mount.querySelector('[role="alert"]');
    assert.ok(alert);
    assert.match(alert.textContent!, /Google sign-in didn’t finish/);
    assert.equal(document.activeElement, button);
    assert.ok(alert.id);
    assert.equal(button.getAttribute("aria-describedby"), alert.id);
    assert.equal(button.disabled, false);
    await act(async () => button.click());
    assert.deepEqual(redirects, [callback]);
    assert.equal(button.disabled, true);
    assert.equal(mount.querySelector('[role="alert"]'), null);
    assert.equal(button.hasAttribute("aria-describedby"), false);

    await render(true, true);
    assert.ok(mount.querySelector('[role="radiogroup"]'));
    assert.doesNotMatch(mount.textContent!, /sign.in/i);
    await render();
    assert.equal(mount.querySelector("button")!.disabled, false);
    assert.equal(mount.querySelector('[role="alert"]'), null);
  }));

test("Back restores only a pending sign-in and ignores late failures from earlier attempts", () =>
  withReview(async ({ mount, render, show }) => {
    await render();
    const button = mount.querySelector("button")!;
    await show(true);
    assert.equal(mount.querySelector('[role="alert"]'), null);
    const first = Promise.withResolvers<void>();
    initiate = () => first.promise;
    await act(async () => button.click());
    await show(false);
    assert.equal(button.disabled, true);
    await show(true);
    assert.equal(button.disabled, false);
    assert.match(mount.textContent!, /Google sign-in didn’t finish/);
    initiate = async () => {};
    await act(async () => button.click());
    await act(async () => first.reject(new Error("private provider details")));
    assert.equal(button.disabled, true);
    assert.equal(mount.querySelector('[role="alert"]'), null);
    await show(true);
    assert.equal(button.disabled, false);
    assert.deepEqual(redirects, [callback, callback]);
  }));
