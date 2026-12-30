import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, type ReactNode } from "react";

let dialogOnOpenChange: ((open: boolean) => void) | undefined;
let scaffoldOnCloseAutoFocus: ((event: Event) => void) | undefined;

const passthrough = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
mock.module("next/navigation", { namedExports: {} });
mock.module("@/app/actions/bug-reports", { namedExports: { submitBugReportAction: async () => ({ success: false, error: "no" }) } });
mock.module("@/lib/utils/image-compression", { namedExports: { prepareImagePreviewFile: async (file: File) => file, validateImageSource: () => null } });
mock.module("@/lib/constants/storage", { namedExports: { STORAGE_LIMITS: { imageAcceptedTypes: ["image/png"] } } });
mock.module("@/components/ui/turnstile-widget", { namedExports: { TurnstileWidget: () => null } });
mock.module("sonner", { namedExports: { toast: { error() {}, info() {}, success() {} } } });
mock.module("lucide-react", { namedExports: { Loader2: () => null, Bug: () => null, Upload: () => null, X: () => null } });
mock.module("@/components/ui/dialog", { namedExports: {
  Dialog: ({ children, onOpenChange }: { children?: ReactNode; onOpenChange: (open: boolean) => void }) => {
    dialogOnOpenChange = onOpenChange;
    return createElement("div", null, children);
  },
  DialogDescription: passthrough, DialogTitle: passthrough,
} });
mock.module("@/components/ui/dialog-scaffold", { namedExports: {
  DialogScaffoldBody: passthrough, DialogScaffoldFooter: passthrough, DialogScaffoldHeader: passthrough,
  DialogScaffoldContent: ({ children, onCloseAutoFocus }: { children?: ReactNode; onCloseAutoFocus?: (event: Event) => void }) => {
    scaffoldOnCloseAutoFocus = onCloseAutoFocus;
    return createElement("div", null, children);
  },
} });
mock.module("@/components/ui/button", { namedExports: { Button: passthrough } });
mock.module("@/components/ui/input", { namedExports: { Input: passthrough } });
mock.module("@/components/ui/textarea", { namedExports: { Textarea: passthrough } });
mock.module("@/components/ui/select", { namedExports: { Select: passthrough, SelectContent: passthrough, SelectItem: passthrough, SelectTrigger: passthrough, SelectValue: passthrough } });
mock.module("react-hook-form", { namedExports: {
  useForm: () => ({ register: () => ({}), handleSubmit: (fn: unknown) => fn, reset() {}, setValue() {}, watch: () => "LOW", formState: { errors: {} } }),
} });
mock.module("@hookform/resolvers/zod", { namedExports: { zodResolver: () => () => ({}) } });

test("bug dialog focus restoration is deterministic for intentional keyboard dismissal", async () => {
  const { shouldRestoreBugDialogFocus } = await import("./report-bug-dialog");
  assert.equal(shouldRestoreBugDialogFocus(true), true);
  assert.equal(shouldRestoreBugDialogFocus(false), false);
});

test("ReportBugDialog forwards auto-focus only after a real dismissal", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const dom = new JSDOM("<main></main>");
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value: key === "window" ? dom.window : key === "document" ? dom.window.document : key === "navigator" ? dom.window.navigator : true, configurable: true });
  }
  const { createRoot } = await import("react-dom/client");
  const { ReportBugDialog } = await import("./report-bug-dialog");
  const root = createRoot(dom.window.document.querySelector("main")!);
  const onOpenChange = () => {};
  const focusEvents: Event[] = [];
  const onCloseAutoFocus = (event: Event) => focusEvents.push(event);
  try {
    await act(async () => root.render(createElement(ReportBugDialog, { open: true, onOpenChange, onCloseAutoFocus })));
    assert.ok(dialogOnOpenChange);
    assert.ok(scaffoldOnCloseAutoFocus);
    scaffoldOnCloseAutoFocus(new Event("close"));
    assert.equal(focusEvents.length, 0);
    dialogOnOpenChange(false);
    scaffoldOnCloseAutoFocus(new Event("close"));
    assert.equal(focusEvents.length, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
