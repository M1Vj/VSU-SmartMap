import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, type ReactNode } from "react";
import type { MapEdge, MapNode } from "@/lib/types/graph";

const nodes: MapNode[] = [
  { id: "A", type: "node", lat: 10, lng: 124 },
  { id: "B", type: "node", lat: 10.0001, lng: 124 },
];
const edges: MapEdge[] = [
  { id: "E", source_id: "A", target_id: "B", type: "walkway", weight: 10, access: ["walking"], bidirectional: false },
];

const messages: Array<{ kind: string; text: string }> = [];
let resolveSave: ((result: { revision: number }) => void) | undefined;
function MapSelection({ nodes, edges, onNodeSelect, onEdgeSelect }: {
  nodes: MapNode[];
  edges: MapEdge[];
  onEdgeSelect: (id: string, multi: boolean) => void;
  onNodeSelect: (id: string, multi: boolean) => void;
}) {
  return createElement("div", null,
    createElement("button", {
      "data-map": "node",
      onClick: () => onNodeSelect("A", false),
    }, nodes[0]?.type),
    createElement("button", {
      "data-map": "edge",
      onClick: () => onEdgeSelect("E", false),
    }, edges[0] ? `${edges[0].source_id}→${edges[0].target_id}` : null),
  );
}
function Button({ variant, size, loading, ...props }: Record<string, unknown>) {
  void variant;
  void size;
  return createElement("button", { ...props, "aria-busy": loading === true });
}
function ChildSlot({ children }: { children: ReactNode }) {
  return createElement("span", null, children);
}

mock.module("./editor-map", { namedExports: { EditorMap: MapSelection } });
mock.module("@/lib/db", { namedExports: { db: null } });
mock.module("@/lib/supabase/queries/navigation", { namedExports: {
  getMapGraphSnapshot: async () => ({ data: { nodes, edges, revision: 1 } }),
  saveMapGraph: () => new Promise<{ revision: number }>((resolve) => { resolveSave = resolve; }),
  isStaleGraphRevisionError: () => false,
} });
mock.module("@/lib/supabase/queries/facilities", { namedExports: {
  getFacilitiesLite: async () => ({ data: [] }),
} });
mock.module("@/components/ui/button", { namedExports: { Button } });
mock.module("@/components/ui/card", { namedExports: { Card: ChildSlot } });
mock.module("@/components/ui/toggle-group", { namedExports: {
  ToggleGroup: ChildSlot, ToggleGroupItem: ChildSlot,
} });
mock.module("@/components/ui/select", { namedExports: {
  Select: ChildSlot, SelectContent: ChildSlot, SelectItem: ChildSlot, SelectTrigger: ChildSlot, SelectValue: ChildSlot,
} });
mock.module("@/components/ui/label", { namedExports: { Label: ChildSlot } });
mock.module("@/components/ui/checkbox", { namedExports: { Checkbox: ChildSlot } });
mock.module("@/components/ui/input", { namedExports: { Input: ChildSlot } });
mock.module("@/components/facility/facility-selector-unified", { namedExports: {
  FacilitySelectorUnified: () => null,
} });


test("auto-apply reports success only for an edit accepted by the navigation editor", async (t) => {
  const require = createRequire(__filename);
  const { toast } = require("sonner") as typeof import("sonner");
  for (const kind of ["success", "info", "error", "loading"] as const) {
    t.mock.method(toast, kind, (text: string) => { messages.push({ kind, text }); });
  }
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (html: string) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<main></main>");
  t.after(() => dom.window.close());
  for (const key of ["window", "document", "navigator", "Element", "HTMLElement"] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });
  const { createRoot } = await import("react-dom/client");
  const { NavigationEditor } = await import("./navigation-editor");
  const mount = document.querySelector("main");
  assert(mount);
  const root = createRoot(mount);
  function button(name: string) {
    const target = [...mount!.querySelectorAll("button")].find((item) =>
      item.getAttribute("aria-label") === name || item.textContent?.trim() === name,
    );
    assert(target, name);
    return target;
  }
  const mapNode = () => mount.querySelector<HTMLButtonElement>("button[data-map=node]");
  async function click(target: HTMLButtonElement | null) {
    assert(target);
    await act(async () => target.click());
  }
  const successes = () => messages.filter(({ kind, text }) =>
    kind === "success" && text === "Applied auto-detected roles",
  ).length;

  try {
    await act(async () => root.render(createElement(NavigationEditor)));
    assert.equal(mapNode()?.textContent, "node");
    assert.doesNotMatch(mount.textContent ?? "", /Node Properties|Edge Properties/);
    await click(mapNode());
    assert.match(mount.textContent ?? "", /Node Properties/);
    await click(button("Save graph"));
    assert(resolveSave, "save must be in flight");
    assert.equal(button("Auto-apply Roles").disabled, false);
    await click(button("Auto-apply Roles"));
    assert.equal(mapNode()?.textContent, "node");
    assert.equal(button("Undo").disabled, true);
    assert(messages.some(({ kind, text }) => kind === "info" && text.includes("sync is in progress")));
    assert.equal(successes(), 0);

    const complete = resolveSave;
    await act(async () => complete({ revision: 2 }));
    await click(button("Auto-apply Roles"));
    assert.equal(mapNode()?.textContent, "path_start");
    assert.equal(successes(), 1);
    await click(button("Auto-apply Roles"));
    const repeatedSuccesses = successes();
    assert.equal(button("Undo").disabled, false);
    await click(button("Undo"));
    assert.deepEqual({ successCount: repeatedSuccesses, roleAfterOneUndo: mapNode()?.textContent },
      { successCount: 1, roleAfterOneUndo: "node" });

    const mapEdge = () => mount.querySelector<HTMLButtonElement>("button[data-map=edge]");
    assert.equal(mapEdge()?.textContent, "A→B");
    await click(mapEdge());
    assert.match(mount.textContent ?? "", /Edge Properties/);
    assert.doesNotMatch(mount.textContent ?? "", /Node Properties/);
    await click(mount.querySelector<HTMLButtonElement>('button[title="Swap Direction"]'));
    assert.equal(mapEdge()?.textContent, "B→A");
    await click(button("Undo"));
    assert.equal(mapEdge()?.textContent, "A→B");
  } finally {
    if (resolveSave) {
      const complete = resolveSave;
      await act(async () => complete({ revision: 2 }));
    }
    await act(async () => root.unmount());
  }
});
