import assert from "node:assert/strict";
import test from "node:test";

import { roomSchema } from "./room.ts";

const baseRoom = {
  facilityId: "550e8400-e29b-41d4-a716-446655440000",
  roomCode: "ICT 101",
  name: "Computer Lab",
  description: "Main lab",
  floor: 1,
  imageCredit: "",
};

test("roomSchema accepts valid http/https imageUrl and empty/null/undefined values", () => {
  for (const [input, expected] of [
    [undefined, undefined],
    [null, null],
    ["", null],
    ["   ", null],
    ["https://project.supabase.co/storage/v1/object/public/smartmap-bucket/r.webp", "https://project.supabase.co/storage/v1/object/public/smartmap-bucket/r.webp"],
    ["http://example.com/room.webp", "http://example.com/room.webp"],
  ] as const) {
    const parsed = roomSchema.safeParse({ ...baseRoom, imageUrl: input });
    assert.equal(parsed.success, true, `Expected ${String(input)} to pass`);
    assert.equal(parsed.data.imageUrl, expected);
  }
});

test("roomSchema rejects javascript:, data:, vbscript:, protocol-relative, and malformed imageUrl values", () => {
  for (const unsafeUrl of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//evil.com/room.webp",
    "/relative/room.webp",
    "ftp://example.com/room.webp",
    "not-a-valid-url",
  ]) {
    const parsed = roomSchema.safeParse({ ...baseRoom, imageUrl: unsafeUrl });
    assert.equal(parsed.success, false, `Expected ${unsafeUrl} to fail`);
  }
});
