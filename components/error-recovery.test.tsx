import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock, type TestContext } from "node:test";
import { act, type ComponentProps } from "react";

const capture = mock.fn();
mock.module("@/components/observability/app-logging-provider", {
  namedExports: { captureClientLogEvent: capture },
});
mock.module("next/link", {
  defaultExport: (props: ComponentProps<"a">) => <a {...props} />,
});

async function mount(t: TestContext, online = true) {
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (html: string) => { window: Window & typeof globalThis };
  };
  const { window } = new JSDOM("<div id='root'></div>");
  const reload = t.mock.fn();
  const globals = {
    // JSDOM's Location cannot be reconfigured. Shadow it for the reload spy.
    window: Object.create(window, {
      addEventListener: { value: window.addEventListener.bind(window) },
      removeEventListener: { value: window.removeEventListener.bind(window) },
      dispatchEvent: { value: window.dispatchEvent.bind(window) },
      location: { value: { reload } },
    }),
    document: window.document,
    navigator: window.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
  capture.mock.resetCalls();
  t.mock.method(console, "error", () => {});
  const { createRoot } = await import("react-dom/client");
  const container = document.getElementById("root")!;
  const root = createRoot(container);
  t.beforeEach(() => {});
  return { root, container, reload, window };
}

function action(container: HTMLElement, label: RegExp) {
  const button = [...container.querySelectorAll("button")].find((item) =>
    label.test(item.textContent ?? ""),
  );
  assert.ok(button, `Missing ${label} button`);
  assert.equal(button.type, "button");
  button.focus();
  assert.equal(document.activeElement, button);
  return button;
}

test("route failures keep diagnostics out of the alert and support reset and reload", async (t) => {
  const { root, container, reload } = await mount(t);
  const { default: RouteError } = await import("../app/error");
  const reset = t.mock.fn();
  const error = Object.assign(new Error("INTERNAL database lookup in private_table"), {
    digest: "INTERNAL_DIGEST",
  });
  await act(async () => root.render(<RouteError error={error} reset={reset} />));
  assert.doesNotMatch(container.querySelector("[role=alert]")!.textContent!, /INTERNAL/);
  assert.ok(container.querySelector("main#main-content[tabindex='-1'] [role=alert] h1"));
  assert.equal(capture.mock.calls[0].arguments[0].eventName, "next.route_error");
  await act(async () => action(container, /try again/i).click());
  assert.equal(reset.mock.callCount(), 1);
  assert.equal(reload.mock.callCount(), 0);
  await act(async () => action(container, /reload page/i).click());
  assert.equal(reload.mock.callCount(), 1);
});

test("chunk failures offer reload and identify offline recovery while disconnected", async (t) => {
  const { root, container, reload } = await mount(t, false);
  const { default: RouteError } = await import("../app/error");
  const error = new Error("Loading chunk 17 failed INTERNAL");
  await act(async () => root.render(<RouteError error={error} reset={assert.fail} />));
  assert.doesNotMatch(container.querySelector("[role=alert]")!.textContent!, /INTERNAL/);
  const button = action(container, /reload page/i);
  assert.equal(Boolean(container.querySelector('a[href="/offline"]')), true);
  assert.match(container.querySelector("[role=alert]")!.textContent!, /offline/i);
  assert.equal(document.activeElement, button);
  await act(async () => button.click());
  assert.equal(reload.mock.callCount(), 1);
  assert.equal(capture.mock.callCount(), 1);
});

test("component retry restores the child without submitting its enclosing form", async (t) => {
  const { root, container } = await mount(t);
  const { ErrorBoundary } = await import("./error-boundary");
  let failed = true;
  function Child() {
    if (failed) throw new Error("INTERNAL React render details");
    return <p>Schedule restored</p>;
  }
  const submit = t.mock.fn();
  await act(async () => root.render(
    <form onSubmit={submit}><ErrorBoundary><Child /></ErrorBoundary></form>,
  ));
  assert.doesNotMatch(container.innerHTML, /INTERNAL/);
  assert.ok(container.querySelector("[role=alert]")?.textContent);
  assert.equal(capture.mock.calls[0].arguments[0].eventName, "react.component_error");
  failed = false;
  await act(async () => action(container, /try again/i).click());
  assert.equal(submit.mock.callCount(), 0);
  assert.equal(container.textContent, "Schedule restored");
});
