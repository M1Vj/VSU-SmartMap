import assert from "node:assert/strict";
import test from "node:test";

import { shouldRestoreBugDialogFocus } from "./report-bug-dialog";

test("bug dialog focus restoration is deterministic for intentional keyboard dismissal", () => {
  assert.equal(shouldRestoreBugDialogFocus(true), true);
  assert.equal(shouldRestoreBugDialogFocus(false), false);
});
