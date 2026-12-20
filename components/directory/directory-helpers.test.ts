import assert from "node:assert/strict";
import test from "node:test";

import { FACILITY_CATEGORIES } from "@/lib/types/facility";
import {
  facilityMatchesDirectorySearch,
  groupMatchedRoomsByFacility,
  hasActiveDirectoryFilters,
} from "./directory-helpers.ts";

test("hasActiveDirectoryFilters is false only when search is blank and all categories are selected", () => {
  assert.equal(hasActiveDirectoryFilters("", [...FACILITY_CATEGORIES]), false);
  assert.equal(hasActiveDirectoryFilters("   ", [...FACILITY_CATEGORIES]), false);

  assert.equal(hasActiveDirectoryFilters("library", [...FACILITY_CATEGORIES]), true);
  assert.equal(hasActiveDirectoryFilters("", ["academic"]), true);
  assert.equal(hasActiveDirectoryFilters("", []), true);
});

test("facilityMatchesDirectorySearch normalizes building code separators", () => {
  const facility = {
    name: "Information and Communications Technology Building",
    code: "ICT-BLDG",
    description: "Computer laboratories",
  };

  assert.equal(facilityMatchesDirectorySearch(facility, ""), true);
  assert.equal(facilityMatchesDirectorySearch(facility, "ictbldg"), true);
  assert.equal(facilityMatchesDirectorySearch(facility, "ICT BLDG"), true);
  assert.equal(facilityMatchesDirectorySearch(facility, "laboratories"), true);
  assert.equal(facilityMatchesDirectorySearch(facility, "gymnasium"), false);
});

test("groupMatchedRoomsByFacility groups normalized room matches and deduplicates codes", () => {
  const rooms = [
    { id: "r1", facility_id: "f1", room_code: "ICT-101", name: "ComLab 1", description: null },
    { id: "r2", facility_id: "f1", room_code: "ICT 101", name: "Duplicate Code", description: null },
    { id: "r3", facility_id: "f1", room_code: "ICT-102", name: "ComLab 2", description: null },
    { id: "r4", facility_id: "f2", room_code: "CAS-201", name: "Physics Room", description: null },
  ];

  const grouped = groupMatchedRoomsByFacility(rooms, "ict10");
  assert.deepEqual(
    grouped.get("f1")?.map((chip) => chip.roomCode),
    ["ICT-101", "ICT-102"],
  );
  assert.equal(grouped.has("f2"), false);

  assert.equal(groupMatchedRoomsByFacility(rooms, "i").size, 0);
});

test("matches the same main-library aliases as the header without aliasing other cards", () => {
  const library = {
    name: "VSU Library",
    category: "library" as const,
    slug: "vsu-library",
  };
  for (const query of ["Learning Commons", "University Learning Commons"]) {
    assert.equal(facilityMatchesDirectorySearch(library, query), true);
    assert.equal(facilityMatchesDirectorySearch({ ...library, code: "LIB", slug: "legacy" }, query), true);
    assert.equal(facilityMatchesDirectorySearch({ ...library, code: "L-I-B" }, query), false);
    assert.equal(facilityMatchesDirectorySearch({ ...library, slug: "old-library" }, query), false);
    assert.equal(facilityMatchesDirectorySearch({ ...library, name: "IHS Library" }, query), false);
    assert.equal(facilityMatchesDirectorySearch({ ...library, category: "academic" }, query), false);
  }
});
