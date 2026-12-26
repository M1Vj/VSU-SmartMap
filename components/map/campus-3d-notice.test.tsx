import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { act, createElement } from "react";

const CAMPUS_3D_NOTICE_STORAGE_KEY = "vsu-smartmap-3d-notice-v1";
const CAMPUS_3D_NOTICE_STORAGE_VALUE = "1";

const DOM_KEYS = [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "HTMLSelectElement",
  "HTMLAnchorElement",
  "SVGElement",
  "Element",
  "Node",
  "DocumentFragment",
  "Event",
  "EventTarget",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "MutationObserver",
  "NodeFilter",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const;

interface DomHarness {
  dom: { window: Window & typeof globalThis };
  document: Document;
  container: HTMLElement;
  triggerButton: HTMLButtonElement;
  render: (visible: boolean) => Promise<void>;
  remount: (visible: boolean) => Promise<void>;
  setTabHidden: (hidden: boolean) => Promise<void>;
}

async function setupDom(t: TestContext): Promise<DomHarness> {
  t.mock.method(performance, "now", () => Date.now());
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string, options: { url: string; pretendToBeVisual: boolean }) => DomHarness["dom"];
  };
  const { createRoot } =
    require("react-dom/client") as typeof import("react-dom/client");

  const dom = new JSDOM(
    '<!doctype html><html><body><button id="outside-trigger" type="button">Enter 3D</button><div id="root"></div></body></html>',
    {
      url: "https://smartmap.test/",
      pretendToBeVisual: true,
    },
  );

  // Polyfill PointerEvent for Radix DismissableLayer outside-interaction tests in JSDOM.
  if (typeof dom.window.PointerEvent === "undefined") {
    class PolyfillPointerEvent extends dom.window.MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(
        type: string,
        init: MouseEventInit & { pointerId?: number; pointerType?: string } = {},
      ) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? "mouse";
      }
    }
    Object.defineProperty(dom.window, "PointerEvent", {
      configurable: true,
      writable: true,
      value: PolyfillPointerEvent,
    });
  }

  let tabHidden = false;
  Object.defineProperty(dom.window.document, "hidden", {
    configurable: true,
    get: () => tabHidden,
  });
  Object.defineProperty(dom.window.document, "visibilityState", {
    configurable: true,
    get: () => (tabHidden ? "hidden" : "visible"),
  });

  const globalRecord = globalThis as unknown as Record<string, unknown>;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const prevActEnv = globalRecord.IS_REACT_ACT_ENVIRONMENT;
  globalRecord.IS_REACT_ACT_ENVIRONMENT = true;

  for (const key of [...DOM_KEYS, "PointerEvent"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value:
        key === "window"
          ? dom.window
          : (dom.window as unknown as Record<string, unknown>)[key],
    });
  }

  const noticeModule = await import("./campus-3d-notice");
  assert.equal(noticeModule.CAMPUS_3D_NOTICE_STORAGE_KEY, CAMPUS_3D_NOTICE_STORAGE_KEY);
  assert.equal(noticeModule.CAMPUS_3D_NOTICE_STORAGE_VALUE, CAMPUS_3D_NOTICE_STORAGE_VALUE);
  const { Campus3dNotice } = noticeModule;

  const container = dom.window.document.getElementById("root")!;
  const triggerButton = dom.window.document.getElementById(
    "outside-trigger",
  ) as HTMLButtonElement;
  let root = createRoot(container);

  t.after(async () => {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    globalRecord.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    for (const [key, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalRecord[key];
    }
  });

  const render = async (visible: boolean) => {
    await act(async () => {
      root.render(createElement(Campus3dNotice, { visible }));
    });
  };

  const remount = async (visible: boolean) => {
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await render(visible);
  };

  const setTabHidden = async (hidden: boolean) => {
    tabHidden = hidden;
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.Event("visibilitychange"));
    });
  };

  return {
    dom,
    document: dom.window.document,
    container,
    triggerButton,
    render,
    remount,
    setTabHidden,
  };
}

function getNoticeDialog(doc: Document): HTMLElement | null {
  return doc.querySelector<HTMLElement>("[data-campus-3d-notice]");
}

async function tickMs(t: TestContext, ms: number): Promise<void> {
  await act(async () => {
    t.mock.timers.tick(ms);
  });
}

test("shows centered accessible modal on first visible 3D entry with exact copy, single button, and no built-in close X", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { document, triggerButton, render } = await setupDom(t);

  triggerButton.focus();
  await render(false);
  assert.equal(getNoticeDialog(document), null);
  assert.equal(document.querySelector('[role="dialog"]'), null);

  await render(true);
  const dialog = getNoticeDialog(document);
  assert.ok(dialog, "Expected dialog with data-campus-3d-notice");
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.ok(dialog.getAttribute("aria-labelledby"));
  assert.ok(dialog.getAttribute("aria-describedby"));

  assert.match(dialog.textContent ?? "", /This 3D map is approximate/);
  assert.match(
    dialog.textContent ?? "",
    /Buildings may look different in person\. Doors may be missing or shown on the wrong side\. Follow posted signs for entrances and accessible routes\./,
  );

  const buttons = dialog.querySelectorAll("button");
  assert.equal(buttons.length, 1, "Expected exactly one action button and no close X");
  const button = buttons[0] as HTMLButtonElement;
  assert.equal(button.textContent?.trim(), "Got it (8s)");
  assert.equal(button.disabled, true);
  assert.ok(
    dialog.contains(document.activeElement),
    "Focus should move inside the dialog when opened",
  );

  // Focus containment: attempting to focus an outside control pulls focus back inside dialog
  await act(async () => {
    triggerButton.focus();
  });
  assert.ok(
    dialog.contains(document.activeElement),
    "Focus should remain contained inside the modal while open",
  );
});

test("blocks early button, Escape, and backdrop dismissal until 8 full visible seconds elapse and never auto-closes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, render } = await setupDom(t);

  await render(true);
  const dialog = getNoticeDialog(document)!;
  const button = dialog.querySelector("button") as HTMLButtonElement;
  assert.equal(button.textContent?.trim(), "Got it (8s)");
  assert.equal(button.disabled, true);

  // Early click attempt on disabled button
  await act(async () => {
    button.click();
  });
  assert.ok(getNoticeDialog(document), "Disabled button click must not dismiss");
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);

  // Early Escape key attempt
  await act(async () => {
    dialog.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.ok(getNoticeDialog(document), "Early Escape must not dismiss");
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);

  // Early backdrop / outside pointerdown attempt
  await act(async () => {
    document.body.dispatchEvent(
      new dom.window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
      }),
    );
  });
  assert.ok(getNoticeDialog(document), "Early outside pointerdown must not dismiss");
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);

  // Just shy of 8 full visible seconds: still locked at 1s
  await tickMs(t, 7999);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent?.trim(), "Got it (1s)");

  // Exact 8th visible second unlocks button without auto-closing
  await tickMs(t, 1);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent?.trim(), "Got it");

  // Staying idle after unlock must not auto-close or write storage
  await tickMs(t, 5000);
  assert.ok(getNoticeDialog(document), "Modal must not auto-close after countdown");
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);
});

test("reopening unlocks if teardown beats the last delayed timer at the deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { document, render } = await setupDom(t);
  await render(true);
  await tickMs(t, 7000);
  const button = () => getNoticeDialog(document)?.querySelector("button");
  assert.equal(button()?.disabled, true);
  // Advance the clock without running callbacks, as when rendering stalls.
  t.mock.timers.setTime(Date.now() + 1001);
  await render(false);
  await render(true);
  assert.equal(button()?.disabled, false);
});

test("counts visible elapsed time only, pauses on tab hidden and visible=false, and never leaves a blocking modal when visible is false", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, render, setTabHidden } = await setupDom(t);

  await render(true);
  const button = () =>
    getNoticeDialog(document)?.querySelector("button") as HTMLButtonElement | null;

  // 2.4s visible elapsed -> 5.6s remaining (displays 6s)
  await tickMs(t, 2400);
  assert.equal(button()?.textContent?.trim(), "Got it (6s)");
  assert.equal(button()?.disabled, true);

  // Tab hidden while still mounted: timer pauses and hidden time does not count
  await setTabHidden(true);
  await tickMs(t, 15_000);
  assert.equal(button()?.textContent?.trim(), "Got it (6s)");
  assert.equal(button()?.disabled, true);

  // Host tears down 3D on hide (visible=false): no blocking modal remains
  await render(false);
  assert.equal(getNoticeDialog(document), null);
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);

  // Extra time passes while torn down and hidden
  await tickMs(t, 10_000);

  // Host returns to visible tab and restores 3D (visible=true): resumes with 5.6s left
  await setTabHidden(false);
  await render(true);
  assert.ok(getNoticeDialog(document));
  assert.equal(button()?.textContent?.trim(), "Got it (6s)");
  assert.equal(button()?.disabled, true);

  // 600ms later reaches 3.0s total visible -> 5s left
  await tickMs(t, 600);
  assert.equal(button()?.textContent?.trim(), "Got it (5s)");
  assert.equal(button()?.disabled, true);

  // 4999ms later -> 7.999s total visible -> still locked at 1s
  await tickMs(t, 4999);
  assert.equal(button()?.textContent?.trim(), "Got it (1s)");
  assert.equal(button()?.disabled, true);

  // Final 1ms -> 8.000s total visible -> unlocked
  await tickMs(t, 1);
  assert.equal(button()?.textContent?.trim(), "Got it");
  assert.equal(button()?.disabled, false);

  // Tearing down after unlock without dismissing does not write storage and reopens unlocked
  await render(false);
  assert.equal(getNoticeDialog(document), null);
  assert.equal(dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY), null);
  await render(true);
  assert.equal(button()?.textContent?.trim(), "Got it");
  assert.equal(button()?.disabled, false);
});

test("does not count time when entering while tab is already hidden, and allows Escape dismissal once unlocked", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render, setTabHidden } = await setupDom(t);

  triggerButton.focus();
  await setTabHidden(true);
  await render(true);

  await tickMs(t, 12_000);
  const dialog = getNoticeDialog(document)!;
  const button = dialog.querySelector("button") as HTMLButtonElement;
  assert.equal(button.textContent?.trim(), "Got it (8s)");
  assert.equal(button.disabled, true);

  await setTabHidden(false);
  await tickMs(t, 7999);
  assert.equal(button.textContent?.trim(), "Got it (1s)");
  assert.equal(button.disabled, true);

  await tickMs(t, 1);
  assert.equal(button.textContent?.trim(), "Got it");
  assert.equal(button.disabled, false);

  await act(async () => {
    dialog.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await tickMs(t, 1);

  assert.equal(getNoticeDialog(document), null);
  assert.equal(
    dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY),
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );
  assert.equal(document.activeElement, triggerButton);
});

test("valid dismissal persists exact versioned flag, restores focus, and prevents repeat display", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render, remount } = await setupDom(t);

  triggerButton.focus();
  assert.equal(document.activeElement, triggerButton);

  await render(true);
  const dialog = getNoticeDialog(document)!;
  assert.ok(dialog.contains(document.activeElement));

  await tickMs(t, 8000);
  const button = dialog.querySelector("button") as HTMLButtonElement;
  assert.equal(button.disabled, false);

  await act(async () => {
    button.click();
  });
  await tickMs(t, 1);

  assert.equal(getNoticeDialog(document), null);
  assert.equal(
    dom.window.localStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY),
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );
  assert.equal(dom.window.localStorage.length, 1);
  assert.equal(
    dom.window.sessionStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY),
    null,
  );
  assert.equal(
    document.activeElement,
    triggerButton,
    "Focus should restore to the previously focused element after dismissal",
  );

  // Repeat entry in the same mount does not reopen
  await render(false);
  await render(true);
  assert.equal(getNoticeDialog(document), null);

  // Repeat entry after fresh remount (reload) reads persisted flag and does not reopen
  await remount(true);
  assert.equal(getNoticeDialog(document), null);
});

test("falls back to sessionStorage when localStorage is blocked and handles both storages blocked gracefully", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, render, remount } = await setupDom(t);

  Object.defineProperty(dom.window, "localStorage", {
    configurable: true,
    get() {
      throw new dom.window.DOMException("Blocked", "SecurityError");
    },
  });

  await render(true);
  await tickMs(t, 8000);
  const button = getNoticeDialog(document)!.querySelector(
    "button",
  ) as HTMLButtonElement;

  await act(async () => {
    button.click();
  });
  assert.equal(getNoticeDialog(document), null);
  assert.equal(
    dom.window.sessionStorage.getItem(CAMPUS_3D_NOTICE_STORAGE_KEY),
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );

  // Fresh remount in the same session respects sessionStorage fallback
  await remount(true);
  assert.equal(getNoticeDialog(document), null);

  // When both localStorage and sessionStorage throw, dismissal still succeeds in-session
  Object.defineProperty(dom.window, "sessionStorage", {
    configurable: true,
    get() {
      throw new dom.window.DOMException("Blocked", "SecurityError");
    },
  });

  await remount(true);
  assert.ok(getNoticeDialog(document));
  await tickMs(t, 8000);
  await act(async () => {
    (
      getNoticeDialog(document)!.querySelector("button") as HTMLButtonElement
    ).click();
  });
  assert.equal(getNoticeDialog(document), null);
  await render(false);
  await render(true);
  assert.equal(getNoticeDialog(document), null);
});

test("rechecks persisted dismissal on 3D entry in an already-mounted tab without transient flash or focus steal", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render } = await setupDom(t);

  triggerButton.focus();
  await render(false);
  assert.equal(Boolean(getNoticeDialog(document)), false);
  assert.equal(document.activeElement, triggerButton);

  // Another tab dismisses the notice after this tab mounted in 2D (no storage event delivered).
  dom.window.localStorage.setItem(
    CAMPUS_3D_NOTICE_STORAGE_KEY,
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );

  let dialogInsertions = 0;
  const countDialogNodes = (records: MutationRecord[]) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (
          node instanceof dom.window.Element &&
          (node.matches('[data-campus-3d-notice], [role="dialog"]') ||
            node.querySelector('[data-campus-3d-notice], [role="dialog"]'))
        ) {
          dialogInsertions += 1;
        }
      }
    }
  };
  const observer = new dom.window.MutationObserver(countDialogNodes);
  observer.observe(document.body, { childList: true, subtree: true });
  let triggerBlurs = 0;
  triggerButton.addEventListener("blur", () => {
    triggerBlurs += 1;
  });

  try {
    await render(true);
    countDialogNodes(observer.takeRecords());
  } finally {
    observer.disconnect();
  }

  assert.equal(
    Boolean(getNoticeDialog(document)),
    false,
    "Expected notice dialog not to open after another tab dismissed it",
  );
  assert.equal(Boolean(document.querySelector('[role="dialog"]')), false);
  assert.equal(dialogInsertions, 0, "Expected no transient dialog DOM mount on entry");
  assert.equal(triggerBlurs, 0, "Expected no transient focus steal from trigger button");
  assert.equal(document.activeElement === triggerButton, true);

  await render(false);
  await render(true);
  assert.equal(Boolean(getNoticeDialog(document)), false);
});

test("closes an already-open dialog on cross-tab storage dismissal, restores focus, and ignores unrelated storage events", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render } = await setupDom(t);

  triggerButton.focus();
  await render(true);
  const dialog = getNoticeDialog(document)!;
  const button = dialog.querySelector("button") as HTMLButtonElement;
  assert.equal(button.textContent?.trim(), "Got it (8s)");
  assert.ok(dialog.contains(document.activeElement));

  await tickMs(t, 3000);
  assert.equal(button.textContent?.trim(), "Got it (5s)");
  assert.equal(button.disabled, true);

  // Unrelated key, wrong value, removal, and storage clear must not dismiss or alter remaining time.
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: "unrelated-key",
        newValue: CAMPUS_3D_NOTICE_STORAGE_VALUE,
        storageArea: dom.window.localStorage,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: CAMPUS_3D_NOTICE_STORAGE_KEY,
        newValue: "0",
        storageArea: dom.window.localStorage,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: CAMPUS_3D_NOTICE_STORAGE_KEY,
        newValue: null,
        storageArea: dom.window.localStorage,
      }),
    );
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: null,
        newValue: null,
        storageArea: dom.window.localStorage,
      }),
    );
  });

  assert.ok(getNoticeDialog(document), "Unrelated storage events must not close dialog");
  await tickMs(t, 4999);
  assert.equal(button.textContent?.trim(), "Got it (1s)");
  assert.equal(button.disabled, true);

  // Valid cross-tab dismissal closes the already-open locked dialog and restores focus.
  dom.window.localStorage.setItem(
    CAMPUS_3D_NOTICE_STORAGE_KEY,
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: CAMPUS_3D_NOTICE_STORAGE_KEY,
        newValue: CAMPUS_3D_NOTICE_STORAGE_VALUE,
        storageArea: dom.window.localStorage,
      }),
    );
  });
  await tickMs(t, 1);

  assert.equal(
    Boolean(getNoticeDialog(document)),
    false,
    "Expected already-open dialog to close on cross-tab storage dismissal",
  );
  assert.equal(Boolean(document.querySelector('[role="dialog"]')), false);
  assert.equal(
    document.activeElement === triggerButton,
    true,
    "Focus should restore to previously focused element when closed via cross-tab storage event",
  );

  await render(false);
  await render(true);
  assert.equal(Boolean(getNoticeDialog(document)), false);
});

test("suppresses entry after cross-tab storage event while hidden with visible=false", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render } = await setupDom(t);

  triggerButton.focus();
  await render(false);

  dom.window.localStorage.setItem(
    CAMPUS_3D_NOTICE_STORAGE_KEY,
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.StorageEvent("storage", {
        key: CAMPUS_3D_NOTICE_STORAGE_KEY,
        newValue: CAMPUS_3D_NOTICE_STORAGE_VALUE,
        storageArea: dom.window.localStorage,
      }),
    );
  });

  await render(true);
  assert.equal(
    Boolean(getNoticeDialog(document)),
    false,
    "Expected dialog not to open after storage event dismissed it while mounted",
  );
  assert.equal(document.activeElement === triggerButton, true);
});

test("closes an already-open dialog on tab return if dismissed in another tab while hidden without a storage event", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render, setTabHidden } = await setupDom(t);

  triggerButton.focus();
  await render(true);
  await tickMs(t, 2000);
  assert.equal(
    getNoticeDialog(document)?.querySelector("button")?.textContent?.trim(),
    "Got it (6s)",
  );

  await setTabHidden(true);
  dom.window.localStorage.setItem(
    CAMPUS_3D_NOTICE_STORAGE_KEY,
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );
  await setTabHidden(false);
  await tickMs(t, 1);

  assert.equal(
    Boolean(getNoticeDialog(document)),
    false,
    "Expected already-open dialog to close when returning to tab after dismissal elsewhere",
  );
  assert.equal(document.activeElement === triggerButton, true);
});

test("rechecks sessionStorage fallback on entry when localStorage is blocked without crashing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const { dom, document, triggerButton, render } = await setupDom(t);

  Object.defineProperty(dom.window, "localStorage", {
    configurable: true,
    get() {
      throw new dom.window.DOMException("Blocked", "SecurityError");
    },
  });

  triggerButton.focus();
  await render(false);
  dom.window.sessionStorage.setItem(
    CAMPUS_3D_NOTICE_STORAGE_KEY,
    CAMPUS_3D_NOTICE_STORAGE_VALUE,
  );

  await render(true);
  assert.equal(
    Boolean(getNoticeDialog(document)),
    false,
    "Expected entry recheck to respect sessionStorage fallback when localStorage is blocked",
  );
  assert.equal(document.activeElement === triggerButton, true);
});

test("campus-3d-notice uses safe-local-storage and @radix-ui/react-dialog directly", () => {
  const source = readFileSync(
    new URL("./campus-3d-notice.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /@radix-ui\/react-dialog/);
  assert.doesNotMatch(source, /@\/components\/ui\/dialog/);
  assert.match(source, /@\/lib\/storage\/safe-local-storage/);
  assert.doesNotMatch(source, /\blocalStorage\b/);
});
