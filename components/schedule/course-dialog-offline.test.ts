import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createContext, createElement, useContext, type ReactNode } from "react";
import type { ScheduleCourse } from "@/lib/schedule/types";

const Open = createContext(false);
let onDialogEscape: ((event: KeyboardEvent) => void) | undefined;
const html = (tag: string) =>
  function StubElement({ variant, size, ...props }: Record<string, unknown>) {
    void variant;
    void size;
    return createElement(tag, props);
  };
const hidden = () => null;

const req = createRequire(__filename);
for (const [name, namedExports] of Object.entries({
  "lucide-react": { Plus: hidden, Trash2: hidden, TriangleAlert: hidden },
  "@/components/ui/button": { Button: html("button") },
  "@/components/ui/input": { Input: html("input") },
  "@/components/ui/label": { Label: html("label") },
  "@/components/ui/textarea": { Textarea: html("textarea") },
  "@/components/ui/dialog": {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
      createElement(Open.Provider, { value: open }, children),
    DialogTitle: html("h2"),
    DialogDescription: html("p"),
  },
  "@/components/ui/dialog-scaffold": {
    DialogScaffoldContent: ({
      children,
      onEscapeKeyDown,
    }: {
      children: ReactNode;
      onEscapeKeyDown?: (event: KeyboardEvent) => void;
    }) => {
      const open = useContext(Open);
      onDialogEscape = open ? onEscapeKeyDown : undefined;
      return open ? createElement("section", null, children) : null;
    },
    DialogScaffoldBody: html("div"),
    DialogScaffoldFooter: html("div"),
    DialogScaffoldHeader: html("div"),
  },
  "@/components/facility/facility-search-combobox": {
    FacilitySearchCombobox: ({ id, query }: { id: string; query: string }) =>
      createElement("input", { id, role: "combobox", "aria-expanded": false, readOnly: true, value: query }),
  },
})) {
  const target = name.startsWith(".") || name.startsWith("@/")
    ? name
    : req.resolve(name);
  mock.module(target, { namedExports });
}

const { JSDOM } = req("jsdom") as {
  JSDOM: new (
    html: string,
    options: { url: string },
  ) => { window: Window & typeof globalThis };
};
const dom = new JSDOM("<main id='app'></main>", { url: "http://localhost/" });
for (const k of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "Event"] as const) {
  Object.defineProperty(globalThis, k, {
    configurable: true,
    value: k === "window" ? dom.window : dom.window[k],
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  configurable: true,
  value: true,
});

test("CourseDialog preserves facilityId and facilityName offline when facilities list is empty and shows live conflicts", async (t) => {
  t.after(() => dom.window.close());
  const { createRoot } = await import("react-dom/client");
  const { CourseDialog } = await import("./course-dialog");

  const facilityId = "123e4567-e89b-42d3-a456-426614174010";
  const course: ScheduleCourse = {
    id: "123e4567-e89b-42d3-a456-426614174000",
    code: "CS101",
    title: "Intro to CS",
    color: "blue",
    meetings: [
      {
        id: "123e4567-e89b-42d3-a456-426614174001",
        days: [1, 3],
        startMinute: 480,
        endMinute: 570,
        facilityId,
        locationLabel: "Main Library · Room 201",
      },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const conflictingOther: ScheduleCourse = {
    id: "123e4567-e89b-42d3-a456-426614174099",
    code: "MATH101",
    title: "Calculus",
    color: "green",
    meetings: [
      {
        id: "123e4567-e89b-42d3-a456-426614174098",
        days: [1],
        startMinute: 510,
        endMinute: 600,
        locationLabel: "Math Bldg",
      },
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  let savedPayload: unknown;
  const noop = () => {};
  const root = createRoot(document.getElementById("app")!);
  try {
    await act(async () =>
      root.render(
        createElement(CourseDialog, {
          open: true,
          course,
          existingCourses: [course, conflictingOther],
          facilities: [],
          facilityOptions: [],
          facilityOptionsQuery: "",
          facilitySource: "empty",
          facilitiesLoading: false,
          facilitiesError: "Offline",
          saving: false,
          onFacilityQueryChange: noop,
          onClose: noop,
          onSave: async (value) => {
            savedPayload = value;
            return "saved";
          },
        }),
      ),
    );

    const facilityInput = document.getElementById("facility-0") as HTMLInputElement | null;
    assert.equal(facilityInput?.value, "Main Library");
    assert.match(document.body.textContent ?? "", /Schedule overlap detected/);
    assert.match(document.body.textContent ?? "", /MATH101/);

    await t.test("only an expanded Facility input in this form keeps Escape in the combobox", () => {
      assert(facilityInput && onDialogEscape);
      const escape = (input: HTMLInputElement) => {
        const handleEscape = (event: Event) => onDialogEscape?.(event as KeyboardEvent);
        document.addEventListener("keydown", handleEscape, { capture: true, once: true });
        const key = new dom.window.KeyboardEvent("keydown", {
          key: "Escape", bubbles: true, cancelable: true,
        });
        let reachedInput = false;
        input.addEventListener("keydown", () => { reachedInput = true; }, { once: true });
        input.dispatchEvent(key);
        assert.equal(reachedInput, true, "Escape must still reach the input");
        return key.defaultPrevented;
      };

      facilityInput.setAttribute("aria-expanded", "true");
      assert.equal(escape(facilityInput), true);
      facilityInput.setAttribute("aria-expanded", "false");
      assert.equal(escape(facilityInput), false);

      facilityInput.setAttribute("aria-expanded", "true");
      facilityInput.setAttribute("role", "textbox");
      assert.equal(escape(facilityInput), false);
      facilityInput.setAttribute("role", "combobox");

      const courseCode = document.getElementById("course-code") as HTMLInputElement;
      assert(courseCode);
      courseCode.setAttribute("role", "combobox");
      courseCode.setAttribute("aria-expanded", "true");
      assert.equal(escape(courseCode), false);
      courseCode.removeAttribute("role");
      courseCode.removeAttribute("aria-expanded");

      const unrelated = document.createElement("input");
      unrelated.id = "facility-9";
      unrelated.setAttribute("role", "combobox");
      unrelated.setAttribute("aria-expanded", "true");
      document.body.append(unrelated);
      try { assert.equal(escape(unrelated), false); }
      finally { unrelated.remove(); }
    });

    const saveBtn = [...document.querySelectorAll("button")].find(
      (btn) => btn.textContent === "Save course",
    );
    assert(saveBtn);
    await act(async () => saveBtn.click());

    assert(savedPayload && typeof savedPayload === "object");
    const saved = savedPayload as {
      meetings: Array<{ facilityId?: string; locationLabel?: string }>;
    };
    assert.equal(saved.meetings[0]?.facilityId, facilityId);
    assert.equal(saved.meetings[0]?.locationLabel, "Main Library · Room 201");
  } finally {
    await act(async () => root.unmount());
  }
});
