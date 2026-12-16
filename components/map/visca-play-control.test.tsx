import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { act, createElement } from "react";
import type { Facility } from "@/lib/types/facility";

type DomGlobals =
  | "window"
  | "document"
  | "navigator"
  | "HTMLElement"
  | "SVGElement"
  | "Element"
  | "Node"
  | "Event"
  | "CustomEvent"
  | "KeyboardEvent"
  | "HTMLDialogElement"
  | "HTMLSelectElement"
  | "AbortController"
  | "AbortSignal"
  | "customElements"
  | "localStorage";

const DOM_GLOBAL_KEYS: readonly DomGlobals[] = [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "SVGElement",
  "Element",
  "Node",
  "Event",
  "CustomEvent",
  "KeyboardEvent",
  "HTMLDialogElement",
  "HTMLSelectElement",
  "AbortController",
  "AbortSignal",
  "customElements",
  "localStorage",
];

const TEST_FACILITIES: readonly Facility[] = [
  {
    id: "lib",
    slug: "university-library",
    name: "University Library",
    code: "LIB",
    category: "academic",
    hasRooms: false,
    coordinates: { lat: 10.74377, lng: 124.79468 },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "gym",
    slug: "vsu-gymnasium",
    name: "VSU Gymnasium",
    code: "GYM",
    category: "sports",
    hasRooms: false,
    coordinates: { lat: 10.7445, lng: 124.7932 },
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

type FakeGameElement = HTMLElement & {
  exit: () => void;
  resume: () => void;
};

async function setupPlayFixture(
  t: TestContext,
  options: { withRequestClose: boolean },
) {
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

  const previousDescriptors = new Map<
    string,
    PropertyDescriptor | undefined
  >();
  for (const key of [...DOM_GLOBAL_KEYS, "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previousDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  for (const key of DOM_GLOBAL_KEYS) {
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
  Object.defineProperty(dom.window.SVGSVGElement.prototype, "createSVGRect", {
    value: () => ({}),
    configurable: true,
  });

  let requestCloseCalls = 0;
  const DialogProto = dom.window.HTMLDialogElement.prototype as Omit<
    HTMLDialogElement,
    "requestClose"
  > & {
    requestClose?: () => void;
  };
  Object.defineProperty(DialogProto, "open", {
    configurable: true,
    get(this: HTMLDialogElement) {
      return this.hasAttribute("open");
    },
    set(this: HTMLDialogElement, value: boolean) {
      if (value) this.setAttribute("open", "");
      else this.removeAttribute("open");
    },
  });
  DialogProto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  DialogProto.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new dom.window.Event("close"));
  };
  if (options.withRequestClose) {
    DialogProto.requestClose = function requestClose(this: HTMLDialogElement) {
      requestCloseCalls += 1;
      if (!this.open) return;
      const cancelEvent = new dom.window.Event("cancel", { cancelable: true });
      if (this.dispatchEvent(cancelEvent)) this.close();
    };
  } else {
    delete DialogProto.requestClose;
  }

  let resumeCalls = 0;
  let exitCalls = 0;
  class FakeViscaGame extends dom.window.HTMLElement {
    resume() {
      resumeCalls += 1;
    }
    exit() {
      exitCalls += 1;
    }
  }
  dom.window.customElements.define("visca-game", FakeViscaGame);

  const windowErrors: unknown[] = [];
  dom.window.addEventListener("error", (event) => {
    windowErrors.push(event.error ?? event.message);
    event.preventDefault();
  });

  const windowKeydowns: Array<{ key: string; targetTag: string | null }> = [];
  dom.window.addEventListener("keydown", (event) => {
    const target = event.target as { tagName?: string } | null;
    windowKeydowns.push({ key: event.key, targetTag: target?.tagName ?? null });
  });

  const { createRoot } = await import("react-dom/client");
  const { MapContainer } = await import("./leaflet-react");
  const { ViscaPlayControl } = await import("./visca-play-control");
  const { usePinLaunch } = await import("./play-from-pin");

  let launchPlay: ((facility?: Facility) => void) | null = null;
  function Launcher() {
    launchPlay = usePinLaunch();
    return null;
  }

  const rootElement = dom.window.document.querySelector("main");
  assert(rootElement);
  const root = createRoot(rootElement);

  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previousDescriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  await act(async () => {
    root.render(
      createElement(
        MapContainer,
        { center: [10.744, 124.792], zoom: 18 },
        createElement(Launcher),
        createElement(ViscaPlayControl, { facilities: TEST_FACILITIES }),
      ),
    );
  });

  assert(launchPlay, "pin launch callback should be registered");
  await act(async () => {
    launchPlay?.();
  });
  await act(async () => {
    await Promise.resolve();
  });

  const outerDialog = dom.window.document.querySelector(
    'dialog[aria-label="Visca Play mode"]',
  ) as HTMLDialogElement | null;
  assert(outerDialog && outerDialog.open, "Play mode dialog should be open");

  const game = outerDialog.querySelector("visca-game") as FakeGameElement | null;
  assert(game, "visca-game should mount inside Play mode dialog");

  async function openPhotoGallery() {
    await act(async () => {
      game!.dispatchEvent(
        new dom.window.CustomEvent("visca-photos", {
          detail: { lat: 10.74377, lng: 124.79468, unmatched: true },
        }),
      );
    });
    const photoDialog = dom.window.document.querySelector(
      'dialog[aria-label="SmartMap photo missions"]',
    ) as HTMLDialogElement | null;
    assert(photoDialog && photoDialog.open, "photo dialog should open");
    return photoDialog;
  }

  return {
    dom,
    outerDialog,
    game,
    openPhotoGallery,
    windowErrors,
    windowKeydowns,
    getCounts: () => ({ resumeCalls, exitCalls, requestCloseCalls }),
  };
}

test("Escape closes nested photo dialog without requestClose while preserving Play mode and resume", async (t) => {
  const { dom, outerDialog, openPhotoGallery, windowErrors, windowKeydowns, getCounts } =
    await setupPlayFixture(t, { withRequestClose: false });

  assert.equal(
    typeof (dom.window.HTMLDialogElement.prototype as HTMLDialogElement).requestClose,
    "undefined",
  );

  let outerCancelCalls = 0;
  outerDialog.addEventListener("cancel", () => {
    outerCancelCalls += 1;
  });

  // Case 1: Escape dispatched from a button inside the photo dialog
  const firstDialog = await openPhotoGallery();
  let firstCancelEvent: Event | null = null;
  firstDialog.addEventListener("cancel", (event) => {
    firstCancelEvent = event;
  });

  const backButton = firstDialog.querySelector("button");
  assert(backButton);
  const escOnButton = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    backButton.dispatchEvent(escOnButton);
  });

  assert.deepEqual(windowErrors, []);
  assert.equal(escOnButton.defaultPrevented, true);
  assert(firstCancelEvent, "fallback should dispatch a cancel event on the photo dialog");
  assert.equal((firstCancelEvent as Event).cancelable, true);
  assert.equal((firstCancelEvent as Event).bubbles, false);
  assert.equal((firstCancelEvent as Event).defaultPrevented, true);
  assert.equal(firstDialog.isConnected, false);
  assert.equal(firstDialog.open, false);
  assert.equal(outerDialog.isConnected, true);
  assert.equal(outerDialog.open, true);
  assert.equal(outerCancelCalls, 0);
  assert.deepEqual(windowKeydowns, []);
  assert.deepEqual(getCounts(), { resumeCalls: 1, exitCalls: 0, requestCloseCalls: 0 });

  // Case 2: Escape after focus falls back to document.body outside the dialog
  const secondDialog = await openPhotoGallery();
  const escOnBody = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    dom.window.document.body.dispatchEvent(escOnBody);
  });

  assert.deepEqual(windowErrors, []);
  assert.equal(escOnBody.defaultPrevented, true);
  assert.equal(secondDialog.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.equal(outerCancelCalls, 0);
  assert.deepEqual(windowKeydowns, []);
  assert.deepEqual(getCounts(), { resumeCalls: 2, exitCalls: 0, requestCloseCalls: 0 });
});

test("Escape uses native dialog.requestClose when available", async (t) => {
  const { dom, outerDialog, openPhotoGallery, windowErrors, windowKeydowns, getCounts } =
    await setupPlayFixture(t, { withRequestClose: true });

  const photoDialog = await openPhotoGallery();
  const backButton = photoDialog.querySelector("button");
  assert(backButton);

  const escEvent = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    backButton.dispatchEvent(escEvent);
  });

  assert.deepEqual(windowErrors, []);
  assert.equal(escEvent.defaultPrevented, true);
  assert.equal(photoDialog.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(windowKeydowns, []);
  assert.deepEqual(getCounts(), { resumeCalls: 1, exitCalls: 0, requestCloseCalls: 1 });
});

for (const withRequestClose of [false, true]) {
  test(`Escape leaves native select dismissal alone (${withRequestClose ? "with" : "without"} requestClose)`, async (t) => {
    const { dom, outerDialog, openPhotoGallery, windowErrors, windowKeydowns, getCounts } =
      await setupPlayFixture(t, { withRequestClose });

    const photoDialog = await openPhotoGallery();
    const select = photoDialog.querySelector("select");
    assert(select, "pin confirmation select should render");
    const option = select.querySelector("option");
    assert(option, "select option should render");

    let innerCancelCalls = 0;
    photoDialog.addEventListener("cancel", () => {
      innerCancelCalls += 1;
    });

    // Escape directly on <select>
    const escOnSelect = new dom.window.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      select.dispatchEvent(escOnSelect);
    });

    assert.deepEqual(windowErrors, []);
    assert.equal(escOnSelect.defaultPrevented, false);
    assert.equal(innerCancelCalls, 0);
    assert.equal(photoDialog.isConnected, true);
    assert.equal(photoDialog.open, true);
    assert.equal(outerDialog.open, true);
    assert.deepEqual(windowKeydowns, []);
    assert.deepEqual(getCounts(), { resumeCalls: 0, exitCalls: 0, requestCloseCalls: 0 });

    // Escape on an <option> inside <select>
    const escOnOption = new dom.window.KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      option.dispatchEvent(escOnOption);
    });

    assert.deepEqual(windowErrors, []);
    assert.equal(escOnOption.defaultPrevented, false);
    assert.equal(innerCancelCalls, 0);
    assert.equal(photoDialog.isConnected, true);
    assert.equal(photoDialog.open, true);
    assert.deepEqual(windowKeydowns, []);
    assert.deepEqual(getCounts(), { resumeCalls: 0, exitCalls: 0, requestCloseCalls: 0 });

    // Once the browser's native select menu is dismissed, a native cancel closes only the photo dialog
    const nativeCancel = new dom.window.Event("cancel", { cancelable: true });
    await act(async () => {
      photoDialog.dispatchEvent(nativeCancel);
    });

    assert.equal(nativeCancel.defaultPrevented, true);
    assert.equal(innerCancelCalls, 1);
    assert.equal(photoDialog.isConnected, false);
    assert.equal(outerDialog.open, true);
    assert.deepEqual(getCounts(), { resumeCalls: 1, exitCalls: 0, requestCloseCalls: 0 });
  });
}

test("Escape on an outside select still closes the photo dialog and blocks window handlers", async (t) => {
  const { dom, outerDialog, openPhotoGallery, windowErrors, windowKeydowns, getCounts } =
    await setupPlayFixture(t, { withRequestClose: false });

  const straySelect = dom.window.document.createElement("select");
  dom.window.document.body.append(straySelect);

  const photoDialog = await openPhotoGallery();
  const escOnStraySelect = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    straySelect.dispatchEvent(escOnStraySelect);
  });

  assert.deepEqual(windowErrors, []);
  assert.equal(escOnStraySelect.defaultPrevented, true);
  assert.equal(photoDialog.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(windowKeydowns, []);
  assert.deepEqual(getCounts(), { resumeCalls: 1, exitCalls: 0, requestCloseCalls: 0 });
});

test("Keyboard isolation, child cancel, native close, button close, and outer Play cancel semantics", async (t) => {
  const { dom, outerDialog, game, openPhotoGallery, windowErrors, windowKeydowns, getCounts } =
    await setupPlayFixture(t, { withRequestClose: false });

  // 1. Non-Escape keys outside dialog stay blocked from world controls; inside dialog reach controls without leaking to window
  const dialog1 = await openPhotoGallery();
  const select1 = dialog1.querySelector("select");
  assert(select1);

  let selectSawArrow = false;
  select1.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") selectSawArrow = true;
  });

  const bodyKey = new dom.window.KeyboardEvent("keydown", {
    key: "w",
    bubbles: true,
    cancelable: true,
  });
  const selectKey = new dom.window.KeyboardEvent("keydown", {
    key: "ArrowDown",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    dom.window.document.body.dispatchEvent(bodyKey);
    select1.dispatchEvent(selectKey);
  });

  assert.equal(selectSawArrow, true);
  assert.equal(selectKey.defaultPrevented, false);
  assert.deepEqual(windowKeydowns, []);
  assert.equal(dialog1.isConnected, true);

  // 2. Composing Escape inside or outside dialog does not close it and never leaks to window
  const composingEsc = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    isComposing: true,
  });
  const composingBodyEsc = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    isComposing: true,
  });
  await act(async () => {
    dialog1.dispatchEvent(composingEsc);
    dom.window.document.body.dispatchEvent(composingBodyEsc);
  });
  assert.equal(composingEsc.defaultPrevented, false);
  assert.equal(composingBodyEsc.defaultPrevented, false);
  assert.deepEqual(windowKeydowns, []);
  assert.equal(dialog1.isConnected, true);

  // 3. Bubbling cancel from a child element (e.g., <input type="file">) does not close photo dialog or Play mode
  const fileInput = dom.window.document.createElement("input");
  fileInput.type = "file";
  dialog1.append(fileInput);
  const childCancel = new dom.window.Event("cancel", { bubbles: true, cancelable: true });
  await act(async () => {
    fileInput.dispatchEvent(childCancel);
  });
  assert.equal(childCancel.defaultPrevented, false);
  assert.equal(dialog1.isConnected, true);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(getCounts(), { resumeCalls: 0, exitCalls: 0, requestCloseCalls: 0 });

  // 4. Native close without prior cancel cleanly resumes game once and keeps Play mode open
  await act(async () => {
    dialog1.close();
  });
  assert.equal(dialog1.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(getCounts(), { resumeCalls: 1, exitCalls: 0, requestCloseCalls: 0 });

  // 5. Clicking "Back to game" resumes game exactly once (no double resume on unmount close)
  const dialog2 = await openPhotoGallery();
  const backButton2 = dialog2.querySelector("button");
  assert(backButton2);
  await act(async () => {
    backButton2.click();
  });
  assert.equal(dialog2.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(getCounts(), { resumeCalls: 2, exitCalls: 0, requestCloseCalls: 0 });

  // 6. Rapid repeated Escape before unmount still calls resume only once
  const dialog3 = await openPhotoGallery();
  const backButton3 = dialog3.querySelector("button");
  assert(backButton3);
  await act(async () => {
    backButton3.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    backButton3.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  assert.equal(dialog3.isConnected, false);
  assert.equal(outerDialog.open, true);
  assert.deepEqual(getCounts(), { resumeCalls: 3, exitCalls: 0, requestCloseCalls: 0 });

  // 7. After gallery closes, capture is cleaned up and outer Play mode cancel invokes game.exit()
  const outerCancel = new dom.window.Event("cancel", { cancelable: true });
  await act(async () => {
    outerDialog.dispatchEvent(outerCancel);
  });
  assert.equal(outerCancel.defaultPrevented, true);
  assert.deepEqual(getCounts(), { resumeCalls: 3, exitCalls: 1, requestCloseCalls: 0 });

  // 8. Exiting Play mode while gallery is open does not spuriously call game.resume()
  const dialog4 = await openPhotoGallery();
  assert.equal(dialog4.isConnected, true);
  await act(async () => {
    game.dispatchEvent(new dom.window.CustomEvent("visca-exit", { detail: {} }));
  });
  assert.equal(dialog4.isConnected, false);
  assert.equal(outerDialog.isConnected, false);
  assert.deepEqual(getCounts(), { resumeCalls: 3, exitCalls: 1, requestCloseCalls: 0 });
  assert.deepEqual(windowErrors, []);
});
