import assert from "node:assert/strict";
import test from "node:test";

import { shouldResetChatForScheduleAccount } from "./use-schedule-account";

test("schedule account reset skips first resolution and catches later identity changes", () => {
  assert.equal(shouldResetChatForScheduleAccount(undefined, "student-a"), false);
  assert.equal(shouldResetChatForScheduleAccount(undefined, null), false);
  assert.equal(shouldResetChatForScheduleAccount("student-a", "student-a"), false);
  assert.equal(shouldResetChatForScheduleAccount("student-a", "student-b"), true);
  assert.equal(shouldResetChatForScheduleAccount("student-a", null), true);
  assert.equal(shouldResetChatForScheduleAccount(null, "student-a"), true);
});
