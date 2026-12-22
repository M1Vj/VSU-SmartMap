import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Facility } from "@/lib/types/facility";
import type { TurnstileToken } from "@/lib/types/turnstile";

let submit: (values: object, options: { file: File; photoPermission: true }) => Promise<void>;
let verify: (proof: TurnstileToken) => void;
const attempts: string[] = [];
const suggestions: unknown[] = [];

mock.module("@/components/admin/facility-dialog", {
  namedExports: {
    FacilityDialog(props: { onSubmit: typeof submit; children: ReactNode }) {
      submit = props.onSubmit;
      return props.children;
    },
  },
});
mock.module("@/components/ui/turnstile-widget", {
  namedExports: {
    TurnstileWidget(props: { onVerify: typeof verify }) {
      verify = props.onVerify;
      return null;
    },
  },
});
mock.module("@/lib/supabase/storage-client", {
  namedExports: {
    async uploadSuggestionImageClient(_id: string, _file: File, proof: TurnstileToken) {
      attempts.push(proof.token);
      return attempts.length === 1
        ? { error: { message: "Unable to store upload." } }
        : { data: { uploadId: "replacement" } };
    },
  },
});
mock.module("@/app/actions/suggestions", {
  namedExports: {
    async createSuggestionAction(input: unknown) {
      suggestions.push(input);
      return {};
    },
  },
});
mock.module("sonner", { namedExports: { toast: { success() {} } } });

test("a failed guest edit upload cannot replay the consumed challenge", async () => {
  const { SuggestEditModal } = await import("./suggest-edit-modal");
  renderToStaticMarkup(createElement(SuggestEditModal, {
    open: true, facility: { id: "library" } as Facility, onOpenChange() {},
  }));
  const send = () => submit({ name: "Library" }, {
    file: new File(["fixture"], "photo.webp"), photoPermission: true,
  });
  verify({ token: "first", idempotencyKey: "1" });
  await send();
  await send();
  assert.deepEqual(attempts, ["first"]);
  assert.equal(suggestions.length, 0);
  verify({ token: "fresh", idempotencyKey: "2" });
  await send();
  assert.deepEqual(attempts, ["first", "fresh"]);
  assert.equal(suggestions.length, 1);
  assert.equal((suggestions[0] as { photoPermission: boolean }).photoPermission, true);
});
