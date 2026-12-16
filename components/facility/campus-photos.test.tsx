import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test, { mock, type TestContext } from "node:test";
import { act, createElement } from "react";

import type { TurnstileToken } from "@/lib/types/turnstile";

type UploadSuggestionCall = {
  tempId: string;
  file: File;
  token: TurnstileToken;
};

let signInCalls: string[] = [];
let validateImageSourceCalls: File[] = [];
let prepareImagePreviewFileCalls: File[] = [];
let uploadSuggestionCalls: UploadSuggestionCall[] = [];
let createSuggestionCalls: unknown[] = [];
let latestTurnstileOnVerify: ((payload: TurnstileToken) => void) | null = null;

function resetMocks() {
  signInCalls = [];
  validateImageSourceCalls = [];
  prepareImagePreviewFileCalls = [];
  uploadSuggestionCalls = [];
  createSuggestionCalls = [];
  latestTurnstileOnVerify = null;
}

mock.module("next/image", {
  defaultExport: function MockImage({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) {
    return createElement("img", { src, alt, className });
  },
});

mock.module("@/lib/auth/oauth", {
  namedExports: {
    async signInWithGoogle(nextPath = "/") {
      signInCalls.push(nextPath);
    },
  },
});

mock.module("@/components/ui/turnstile-widget", {
  namedExports: {
    TurnstileWidget({
      onVerify,
    }: {
      onVerify?: (payload: TurnstileToken) => void;
    }) {
      latestTurnstileOnVerify = onVerify ?? null;
      return createElement("div", { "data-testid": "turnstile" });
    },
  },
});

mock.module("@/lib/utils/image-compression", {
  namedExports: {
    validateImageSource(file: File) {
      validateImageSourceCalls.push(file);
      return null;
    },
    async prepareImagePreviewFile(file: File) {
      prepareImagePreviewFileCalls.push(file);
      return file;
    },
    async compressImage(file: File) {
      return {
        file,
        originalSize: file.size,
        compressedSize: file.size,
        format: "jpeg",
      };
    },
  },
});

mock.module("@/lib/supabase/storage-client", {
  namedExports: {
    async uploadPreparedSuggestionImage(
      tempId: string,
      file: File,
      token: TurnstileToken,
    ) {
      uploadSuggestionCalls.push({ tempId, file, token });
      return {
        data: {
          uploadId: "upload-guest-1",
          path: "suggestions/upload-guest-1.webp",
        },
        error: null,
      };
    },
  },
});

mock.module("@/app/actions/suggestions", {
  namedExports: {
    async createSuggestionAction(input: unknown) {
      createSuggestionCalls.push(input);
      return { error: null };
    },
  },
});

const VSU_LIBRARY = {
  id: "vsu-library",
  name: "VSU Library",
};

const DOM_GLOBALS = [
  "window",
  "document",
  "navigator",
  "Element",
  "HTMLElement",
  "SVGElement",
  "DocumentFragment",
  "MutationObserver",
  "Node",
  "NodeFilter",
  "Event",
  "MouseEvent",
  "AbortController",
  "AbortSignal",
] as const;

type MockResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
};

async function mountCampusPhotos(
  t: TestContext,
  options: {
    source?: "map" | "game";
    uploadRequest?: number;
    fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<MockResponse>;
  },
) {
  resetMocks();

  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      opts: { pretendToBeVisual: boolean; url: string },
    ) => { window: Window & typeof globalThis };
  };

  const dom = new JSDOM("<!doctype html><body><main></main></body>", {
    pretendToBeVisual: true,
    url: "http://localhost/",
  });

  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of [...DOM_GLOBALS, "IS_REACT_ACT_ENVIRONMENT", "fetch"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const previousCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const previousRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

  for (const key of DOM_GLOBALS) {
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "fetch", {
    value: options.fetchImpl,
    configurable: true,
    writable: true,
  });

  const createdObjectUrls: string[] = [];
  const revokedObjectUrls: string[] = [];
  Object.defineProperty(URL, "createObjectURL", {
    value() {
      const nextUrl = `blob:http://localhost/preview-${createdObjectUrls.length + 1}`;
      createdObjectUrls.push(nextUrl);
      return nextUrl;
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    value(url: string) {
      revokedObjectUrls.push(url);
    },
    configurable: true,
    writable: true,
  });

  let scrollCalls = 0;
  Object.defineProperty(dom.window.HTMLElement.prototype, "scrollIntoView", {
    value() {
      scrollCalls += 1;
    },
    configurable: true,
    writable: true,
  });

  const { createRoot } = await import("react-dom/client");
  const { CampusPhotos } = await import("./campus-photos");

  const mount = dom.window.document.querySelector("main");
  assert.ok(mount);
  const root = createRoot(mount);

  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    if (previousCreateObjectURL) {
      Object.defineProperty(URL, "createObjectURL", previousCreateObjectURL);
    }
    if (previousRevokeObjectURL) {
      Object.defineProperty(URL, "revokeObjectURL", previousRevokeObjectURL);
    }
  });

  await act(async () => {
    root.render(
      createElement(CampusPhotos, {
        facility: VSU_LIBRARY,
        source: options.source ?? "map",
        uploadRequest: options.uploadRequest,
      }),
    );
  });

  async function flush() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  await flush();

  return {
    dom,
    mount,
    flush,
    createdObjectUrls,
    revokedObjectUrls,
    getScrollCalls: () => scrollCalls,
    findButtons: () => Array.from(mount.querySelectorAll("button")),
  };
}

function getUploadButtons(buttons: HTMLButtonElement[]) {
  return buttons.filter((button) => /upload\s+(?:a\s+)?photo/i.test(button.textContent ?? ""));
}

function assertNoLoginOrPoints(mount: Element) {
  const text = mount.textContent ?? "";
  assert.doesNotMatch(text, /sign in with google/i, "Guest map flow must not show Google sign-in");
  assert.doesNotMatch(text, /\bpoints\b/i, "Guest map flow must not show photo points copy");
  assert.equal(signInCalls.length, 0);
}

async function selectImageFile(
  dom: { window: Window & typeof globalThis },
  fileInput: HTMLInputElement,
  file: File,
) {
  const fileList = Object.assign([file], {
    item(index: number) {
      return index === 0 ? file : null;
    },
  });
  Object.defineProperty(fileInput, "files", {
    value: fileList,
    configurable: true,
  });
  await act(async () => {
    fileInput.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

async function setTextInput(
  dom: { window: Window & typeof globalThis },
  input: HTMLInputElement,
  value: string,
) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

test("always renders one Upload photo button during gallery loading and load-error states without sign-in or points", async (t) => {
  let resolveInitial: ((value: MockResponse) => void) | null = null;

  const { mount, flush, findButtons } = await mountCampusPhotos(t, {
    fetchImpl: () =>
      new Promise<MockResponse>((resolve) => {
        resolveInitial = resolve;
      }),
  });

  // Loading state still keeps one enabled Upload photo button
  assertNoLoginOrPoints(mount);
  const loadingUploadButtons = getUploadButtons(findButtons());
  assert.equal(loadingUploadButtons.length, 1, "Loading state must render exactly one Upload photo button");
  assert.equal(loadingUploadButtons[0].textContent?.trim(), "Upload photo");
  assert.equal(loadingUploadButtons[0].disabled, false);
  assert.match(loadingUploadButtons[0].className, /\bmin-h-11\b/);
  assert.doesNotMatch(loadingUploadButtons[0].className, /\bbg-emerald-/);

  // Resolve to 500 gallery load error
  assert.ok(resolveInitial);
  await act(async () => {
    resolveInitial!({ ok: false, status: 500, json: async () => ({ error: "server error" }) });
  });
  await flush();

  assertNoLoginOrPoints(mount);
  const errorUploadButtons = getUploadButtons(findButtons());
  assert.equal(errorUploadButtons.length, 1, "Gallery error state must still render one Upload photo button");
  assert.equal(errorUploadButtons[0].disabled, false);

  // Clicking Upload photo during gallery error opens inline guest form without duplicating the button
  await act(async () => {
    errorUploadButtons[0].click();
  });
  await flush();

  assert.equal(getUploadButtons(findButtons()).length, 0, "Open form must not duplicate Upload photo button");
  const form = mount.querySelector("form");
  assert.ok(form, "Expected inline guest form to open even when gallery fails");
  assert.ok(form.querySelector('input[type="file"]'));
  assert.ok(form.querySelector('input[type="checkbox"]'));
  assert.equal(form.querySelector("select"), null, "Guest form must not render an angle selector");
});

test("503 gallery response does not block guest contribution", async (t) => {
  const { dom, mount, flush, findButtons } = await mountCampusPhotos(t, {
    fetchImpl: async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: "unavailable" }),
    }),
  });

  assertNoLoginOrPoints(mount);
  const uploadButtons = getUploadButtons(findButtons());
  assert.equal(uploadButtons.length, 1, "503 gallery must keep exactly one Upload photo button");
  assert.equal(uploadButtons[0].disabled, false);

  await act(async () => {
    uploadButtons[0].click();
  });
  await flush();

  assert.equal(getUploadButtons(findButtons()).length, 0, "Open form must not duplicate Upload photo button");
  const form = mount.querySelector("form");
  assert.ok(form, "503 gallery must not block opening the guest upload form");
  assert.equal(form.querySelector("select"), null, "Guest form must not render an angle selector");

  const fileInput = form.querySelector<HTMLInputElement>('input[type="file"]');
  const consent = form.querySelector<HTMLInputElement>('input[type="checkbox"]');
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  assert.ok(fileInput);
  assert.ok(consent);
  assert.ok(submitBtn);
  assert.match(submitBtn.textContent ?? "", /submit for review/i);

  const photoFile = new File(["fake-jpeg"], "library-503.jpg", { type: "image/jpeg" });
  await selectImageFile(dom, fileInput, photoFile);
  await flush();

  await act(async () => {
    consent.click();
  });
  await flush();

  assert.ok(mount.querySelector('[data-testid="turnstile"]'));
  assert.ok(latestTurnstileOnVerify, "Expected TurnstileWidget onVerify callback");
  await act(async () => {
    latestTurnstileOnVerify!({ token: "token-503", idempotencyKey: "idem-503" });
  });
  await flush();

  assert.equal(submitBtn.disabled, false);
  await act(async () => {
    submitBtn.click();
  });
  await flush();

  assert.equal(uploadSuggestionCalls.length, 1);
  assert.equal(createSuggestionCalls.length, 1);
});

test("approved gallery renders deep links with signedIn:false, no points, and a single Upload photo button", async (t) => {
  const { mount, findButtons } = await mountCampusPhotos(t, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        photos: [{ id: "photo-front-1", angle: "front" }],
        signedIn: false,
        mine: [],
      }),
    }),
  });

  const deepLink = mount.querySelector<HTMLAnchorElement>('a[href="/api/campus-photos/photo-front-1"]');
  assert.ok(deepLink, "Expected approved photo deep link");
  assert.equal(deepLink.target, "_blank");
  assert.equal(deepLink.rel, "noopener noreferrer");
  assert.ok(mount.querySelector('img[src="/api/campus-photos/photo-front-1"]'));

  assertNoLoginOrPoints(mount);
  const uploadButtons = getUploadButtons(findButtons());
  assert.equal(uploadButtons.length, 1);
  assert.equal(uploadButtons[0].textContent?.trim(), "Upload photo");
  assert.equal(uploadButtons[0].disabled, false);
  assert.match(uploadButtons[0].className, /\bmin-h-11\b/);
});

test("guest click opens inline form without angle selector or duplicate button, and Cancel restores the single button", async (t) => {
  const { mount, flush, findButtons } = await mountCampusPhotos(t, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        photos: [],
        signedIn: false,
        mine: [],
      }),
    }),
  });

  const uploadButtons = getUploadButtons(findButtons());
  assert.equal(uploadButtons.length, 1);

  await act(async () => {
    uploadButtons[0].click();
  });
  await flush();

  assertNoLoginOrPoints(mount);
  assert.equal(getUploadButtons(findButtons()).length, 0, "Form state must not duplicate Upload photo button");

  const form = mount.querySelector("form");
  assert.ok(form);
  assert.equal(form.querySelector("select"), null, "Guest form must not include an angle selector");

  const fileInput = form.querySelector<HTMLInputElement>('input[type="file"]');
  assert.ok(fileInput, "Expected inline file input");

  const consent = form.querySelector<HTMLInputElement>('input[type="checkbox"]');
  assert.ok(consent, "Expected consent checkbox");
  assert.equal(consent.checked, false);

  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  assert.ok(submitBtn, "Expected Submit for review button");
  assert.match(submitBtn.textContent ?? "", /submit for review/i);
  assert.equal(submitBtn.disabled, true);

  const cancelBtn = findButtons().find((b) => /^cancel$/i.test(b.textContent?.trim() ?? ""));
  assert.ok(cancelBtn, "Expected Cancel button");

  await act(async () => {
    cancelBtn.click();
  });
  await flush();

  assert.equal(mount.querySelector("form"), null);
  assert.equal(getUploadButtons(findButtons()).length, 1);
  assert.equal(uploadSuggestionCalls.length, 0);
  assert.equal(createSuggestionCalls.length, 0);
});

test("successful anonymous flow validates image, renders preview, requires consent and Turnstile, uploads, and creates EDIT_FACILITY suggestion", async (t) => {
  const fetchRequests: Array<{ url: string; method: string }> = [];
  const { dom, mount, flush, createdObjectUrls, findButtons } = await mountCampusPhotos(t, {
    fetchImpl: async (input, init) => {
      fetchRequests.push({
        url: String(input),
        method: init?.method ?? "GET",
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          photos: [],
          signedIn: false,
          mine: [],
        }),
      };
    },
  });

  const uploadButtons = getUploadButtons(findButtons());
  assert.equal(uploadButtons.length, 1);

  await act(async () => {
    uploadButtons[0].click();
  });
  await flush();

  const form = mount.querySelector("form");
  assert.ok(form);
  const fileInput = form.querySelector<HTMLInputElement>('input[type="file"]');
  const consent = form.querySelector<HTMLInputElement>('input[type="checkbox"]');
  const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  assert.ok(fileInput);
  assert.ok(consent);
  assert.ok(submitBtn);
  assert.equal(submitBtn.disabled, true);

  const photoFile = new File(["fake-image-bytes"], "vsu-library.jpg", { type: "image/jpeg" });
  await selectImageFile(dom, fileInput, photoFile);
  await flush();

  assert.deepEqual(validateImageSourceCalls, [photoFile]);
  assert.deepEqual(prepareImagePreviewFileCalls, [photoFile]);
  assert.ok(createdObjectUrls.length >= 1, "Expected object URL preview for selected file");

  const previewImg = form.querySelector<HTMLImageElement>("img");
  assert.ok(previewImg, "Expected file preview image inside form");
  assert.equal(previewImg.getAttribute("src"), createdObjectUrls[0]);

  const creditInput = form.querySelector<HTMLInputElement>(
    'input[name="imageCredit"], input:not([type="file"]):not([type="checkbox"])',
  );
  assert.ok(creditInput, "Expected optional photo credit input");
  await setTextInput(dom, creditInput, "  VSU Student  ");

  // Consent and Turnstile are both required before submit is enabled
  assert.equal(submitBtn.disabled, true);

  await act(async () => {
    consent.click();
  });
  await flush();
  assert.equal(consent.checked, true);
  assert.equal(submitBtn.disabled, true);

  assert.ok(mount.querySelector('[data-testid="turnstile"]'), "Expected TurnstileWidget");
  assert.ok(latestTurnstileOnVerify, "Expected TurnstileWidget onVerify callback");

  const turnstileToken: TurnstileToken = {
    token: "turnstile-token-1",
    idempotencyKey: "turnstile-idem-1",
  };
  await act(async () => {
    latestTurnstileOnVerify!(turnstileToken);
  });
  await flush();

  assert.equal(submitBtn.disabled, false);

  await act(async () => {
    submitBtn.click();
  });
  await flush();

  assert.equal(uploadSuggestionCalls.length, 1);
  assert.equal(typeof uploadSuggestionCalls[0].tempId, "string");
  assert.ok(uploadSuggestionCalls[0].tempId.length > 0);
  assert.equal(uploadSuggestionCalls[0].file, photoFile);
  assert.deepEqual(uploadSuggestionCalls[0].token, turnstileToken);

  assert.equal(createSuggestionCalls.length, 1);
  const suggestionInput = createSuggestionCalls[0] as {
    type?: unknown;
    targetId?: unknown;
    uploadId?: unknown;
    photoPermission?: unknown;
    payload?: Record<string, unknown>;
  };
  assert.equal(suggestionInput.type, "EDIT_FACILITY");
  assert.equal(suggestionInput.targetId, VSU_LIBRARY.id);
  assert.equal(suggestionInput.uploadId, "upload-guest-1");
  assert.equal(suggestionInput.photoPermission, true);
  assert.ok(suggestionInput.payload && typeof suggestionInput.payload === "object");
  assert.equal(suggestionInput.payload.imageCredit, "VSU Student");

  assert.equal(
    fetchRequests.some((request) => request.method.toUpperCase() === "POST"),
    false,
    "Guest submission should use suggestion upload/action rather than POST /api/campus-photos",
  );

  assert.equal(mount.querySelector("form"), null, "Expected form to close after successful submission");
  assert.equal(getUploadButtons(findButtons()).length, 1, "Expected single Upload photo button after submit");
  assert.match(mount.querySelector('[role="status"]')?.textContent ?? "", /review|submitted|thank/i);
});

test("legacy uploadRequest=1 opens guest form for signed-out callers", async (t) => {
  const signedOutView = await mountCampusPhotos(t, {
    source: "game",
    uploadRequest: 1,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ photos: [], signedIn: false, mine: [] }),
    }),
  });
  assertNoLoginOrPoints(signedOutView.mount);
  assert.ok(signedOutView.mount.querySelector("form"), "Expected uploadRequest=1 to open guest form");
  assert.equal(signedOutView.mount.querySelector("select"), null);
  assert.equal(getUploadButtons(signedOutView.findButtons()).length, 0);
  assert.ok(signedOutView.getScrollCalls() >= 1);
});

test("legacy uploadRequest=1 opens guest form even when gallery returns 503", async (t) => {
  const unavailableView = await mountCampusPhotos(t, {
    source: "game",
    uploadRequest: 1,
    fetchImpl: async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: "unavailable" }),
    }),
  });
  assertNoLoginOrPoints(unavailableView.mount);
  assert.ok(
    unavailableView.mount.querySelector("form"),
    "Expected uploadRequest=1 to open guest form even when gallery returns 503",
  );
  assert.equal(unavailableView.mount.querySelector("select"), null);
  assert.equal(getUploadButtons(unavailableView.findButtons()).length, 0);
  assert.ok(unavailableView.getScrollCalls() >= 1);
});

test("campus-photos module preserves dynamic import API, guest-only contract, and Tailwind v3 320px wrapping classes", async () => {
  const mod = await import("./campus-photos");
  assert.equal(typeof mod.CampusPhotos, "function");

  const source = await readFile(new URL("./campus-photos.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bwrap-anywhere\b/, "Use Tailwind v3-compatible overflow wrapping instead of v4 wrap-anywhere");
  assert.doesNotMatch(source, /\bbg-emerald-/, "Use design-system token colors instead of hardcoded emerald");
  assert.doesNotMatch(source, /signInWithGoogle/, "Map photo contribution must not depend on Google sign-in");
  assert.match(source, /\bmin-h-11\b/);
  assert.match(source, /flex-col/);
});
