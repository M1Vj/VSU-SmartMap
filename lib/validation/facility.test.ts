import test from "node:test";
import assert from "node:assert/strict";

import { safeHttpUrlSchema, unifiedFacilitySchema } from "./facility.ts";

const baseFacility = {
  code: "TEST",
  name: "Test Facility",
  description: "",
  category: "academic" as const,
  hasRooms: true,
  coordinates: { lat: 10.7445, lng: 124.79194 },
  imageUrl: "",
  imageCredit: "",
  website: "",
  facebook: "",
  phone: "",
};

test("unifiedFacilitySchema accepts facility coordinates inside VSU", () => {
  const result = unifiedFacilitySchema.safeParse({
    ...baseFacility,
    coordinates: { lat: 10.7445, lng: 124.79194 },
  });

  assert.equal(result.success, true);
});

test("unifiedFacilitySchema rejects facility coordinates outside VSU", () => {
  const result = unifiedFacilitySchema.safeParse({
    ...baseFacility,
    coordinates: { lat: 10.9, lng: 124.9 },
  });

  assert.equal(result.success, false);
  assert.match(result.error?.issues[0]?.message ?? "", /inside the VSU campus/i);
});

test("safeHttpUrlSchema accepts http/https URLs and preserves empty/null/undefined semantics", () => {
  assert.deepEqual(safeHttpUrlSchema.safeParse(undefined), { success: true, data: undefined });
  assert.deepEqual(safeHttpUrlSchema.safeParse(null), { success: true, data: null });
  assert.deepEqual(safeHttpUrlSchema.safeParse(""), { success: true, data: null });
  assert.deepEqual(safeHttpUrlSchema.safeParse("   "), { success: true, data: null });
  assert.deepEqual(
    safeHttpUrlSchema.safeParse("  https://example.com/photo.webp?t=1  "),
    { success: true, data: "https://example.com/photo.webp?t=1" },
  );
  assert.deepEqual(
    safeHttpUrlSchema.safeParse("http://vsu.edu.ph/about"),
    { success: true, data: "http://vsu.edu.ph/about" },
  );
});

test("safeHttpUrlSchema rejects dangerous schemes, protocol-relative URLs, and malformed values", () => {
  for (const unsafeUrl of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//evil.com/image.webp",
    "/relative/path.webp",
    "ftp://example.com/file.png",
    "not a url",
  ]) {
    assert.equal(
      safeHttpUrlSchema.safeParse(unsafeUrl).success,
      false,
      `Expected ${unsafeUrl} to be rejected`,
    );
  }
});

test("unifiedFacilitySchema rejects unsafe URLs on imageUrl, website, and facebook", () => {
  for (const field of ["imageUrl", "website", "facebook"] as const) {
    for (const badUrl of [
      "javascript:alert(1)",
      "data:text/html,xss",
      "vbscript:alert(1)",
      "//evil.com/phish",
    ]) {
      const result = unifiedFacilitySchema.safeParse({
        ...baseFacility,
        [field]: badUrl,
      });
      assert.equal(result.success, false, `Expected ${field}=${badUrl} to fail`);
    }

    const valid = unifiedFacilitySchema.safeParse({
      ...baseFacility,
      [field]: "https://vsu.edu.ph/resource",
    });
    assert.equal(valid.success, true, `Expected ${field}=https://... to pass`);
  }
});
