import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFacilityShareUrl,
  matchesRoomQueryParam,
  needsFullFacilityDetails,
  sanitizeExternalHttpUrl,
} from "./facility-helpers.ts";
import type { Facility } from "@/lib/types/facility";

test("sanitizeExternalHttpUrl allows only http/https schemes and blocks XSS schemes", () => {
  assert.equal(sanitizeExternalHttpUrl("https://www.vsu.edu.ph/campus"), "https://www.vsu.edu.ph/campus");
  assert.equal(sanitizeExternalHttpUrl("  http://example.edu/info  "), "http://example.edu/info");

  assert.equal(sanitizeExternalHttpUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeExternalHttpUrl("JAVASCRIPT:alert(1)"), null);
  assert.equal(sanitizeExternalHttpUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeExternalHttpUrl("vbscript:msgbox(1)"), null);
  assert.equal(sanitizeExternalHttpUrl("file:///etc/passwd"), null);
  assert.equal(sanitizeExternalHttpUrl("not a url"), null);
  assert.equal(sanitizeExternalHttpUrl(""), null);
  assert.equal(sanitizeExternalHttpUrl(null), null);
});

test("needsFullFacilityDetails accurately distinguishes FacilityLite from full Facility", () => {
  const lite = {
    id: "fac-1",
    slug: "ict",
    name: "ICT Building",
    description: "Lite already includes description!",
    category: "academic",
    coordinates: { lat: 10.74, lng: 124.79 },
    hasRooms: true,
  } as unknown as Facility;

  const full: Facility = {
    ...lite,
    hasRooms: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  };

  assert.equal(needsFullFacilityDetails(null), false);
  assert.equal(needsFullFacilityDetails(lite), true);
  assert.equal(needsFullFacilityDetails(full), false);
});

test("buildFacilityShareUrl encodes facility, optional room, and navigate flag", () => {
  assert.equal(
    buildFacilityShareUrl({
      origin: "https://smartmap.vsu.edu.ph",
      facilityId: "fac-1",
    }),
    "https://smartmap.vsu.edu.ph/?facility=fac-1",
  );

  assert.equal(
    buildFacilityShareUrl({
      origin: "https://smartmap.vsu.edu.ph",
      facilityId: "fac-1",
      room: "ICT 101",
      navigate: true,
    }),
    "https://smartmap.vsu.edu.ph/?facility=fac-1&room=ICT+101&navigate=1",
  );
});

test("matchesRoomQueryParam matches by id, exact room_code, or normalized code", () => {
  const room = { id: "room-uuid-1", room_code: "ICT-101" };

  assert.equal(matchesRoomQueryParam(room, "room-uuid-1"), true);
  assert.equal(matchesRoomQueryParam(room, "ROOM-UUID-1"), true);
  assert.equal(matchesRoomQueryParam(room, "ict-101"), true);
  assert.equal(matchesRoomQueryParam(room, "ICT 101"), true);
  assert.equal(matchesRoomQueryParam(room, "ict101"), true);
  assert.equal(matchesRoomQueryParam(room, "ICT-102"), false);
  assert.equal(matchesRoomQueryParam(room, "   "), false);
  assert.equal(matchesRoomQueryParam(room, null), false);
});
