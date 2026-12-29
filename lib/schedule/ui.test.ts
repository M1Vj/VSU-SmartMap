import assert from "node:assert/strict";
import test from "node:test";
import type { ScheduleCourse } from "./types";
import type { Facility } from "@/lib/types/facility";
import { buildFacilitySearchOptions } from "@/lib/map/facility-search-model";
import {
  applyFacilitySearchSelection,
  assignMeetingColumns,
  assertScheduleFileSize,
  buildFacilityLocationLabel,
  buildFacilityDisplayQueries,
  buildScheduleFacilitySearchOptions,
  buildWeekGridModel,
  analyzeDayConflicts,
  endTimeValueToMinute,
  facilitySelectionError,
  findDraftCourseConflicts,
  firstFacilityErrorIndex,
  getConflictDays,
  getFacilityOptionsStatus,
  getActiveFacilityQuery,
  getMeetingGridPosition,
  getSafeWeekGridBlockRect,
  mapScheduleIssuesToFormErrors,
  MAX_WEEK_GRID_OCCURRENCES,
  minuteToTimeValue,
  selectedDayConflictNotices,
  getDayAgendaData,
  reconcileKnownFacilityIds,
  shouldClearFacilitySelection,
  transitionRestoreDialogs,
  timeValueToMinute,
} from "./ui";

const scheduleSearchFacility: Facility = {
  id: "dstat",
  name: "Department of Statistics",
  code: "DSTAT",
  category: "academic",
  description: "Statistics and data science",
  slug: "department-of-statistics",
  coordinates: { lat: 10.7, lng: 124.8 },
  hasRooms: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("schedule facility search uses shared map ranking for code, alias, and room queries", () => {
  const rooms = [{
    facility_id: "dstat",
    room_code: "DSTAT-201",
    name: "Statistics Lab",
  }];

  for (const query of ["DSTAT", "data science"]) {
    assert.equal(
      buildScheduleFacilitySearchOptions({
        facilities: [scheduleSearchFacility],
        rooms,
        query,
      })[0]?.facility.id,
      "dstat",
    );
  }

  for (const query of ["DSTAT-201", "DSTAT201", "DSTAT 201", "dstat.201"]) {
    const scheduleOptions = buildScheduleFacilitySearchOptions({
      facilities: [scheduleSearchFacility],
      rooms,
      query,
    });
    const sharedOptions = buildFacilitySearchOptions({
      facilities: [scheduleSearchFacility],
      rooms,
      query,
    });
    const roomMatch = scheduleOptions[0];
    const sharedRoomMatch = sharedOptions[0];
    assert.equal(roomMatch?.facility.id, "dstat");
    assert.equal(roomMatch?.matchedRoomCode, "DSTAT-201");
    assert.equal(roomMatch?.secondary, "DSTAT - Academic - Room DSTAT-201");
    assert.deepEqual(roomMatch, sharedRoomMatch);
  }
});

test("schedule facility search keeps punctuation-only queries literal", () => {
  const punctuationFacility: Facility = {
    ...scheduleSearchFacility,
    id: "punctuation",
    name: "Science (Annex)",
    code: "SCI",
  };
  const options = buildScheduleFacilitySearchOptions({
    facilities: [scheduleSearchFacility, punctuationFacility],
    rooms: [],
    query: "(",
  });

  assert.deepEqual(options.map((option) => option.facility.id), ["punctuation"]);
});

test("facility search selection preserves the typed room detail exactly", () => {
  assert.deepEqual(
    applyFacilitySearchSelection(
      { facilityId: "", facilityDetail: "Room 101" },
      "dstat",
    ),
    { facilityId: "dstat", facilityDetail: "Room 101" },
  );
});

test("facility display queries reinitialize from the newly edited course", () => {
  assert.deepEqual(
    buildFacilityDisplayQueries(
      [{ facilityId: "dstat" }, { facilityId: "" }],
      [scheduleSearchFacility],
    ),
    ["Department of Statistics", ""],
  );
  assert.deepEqual(
    buildFacilityDisplayQueries(
      [{ facilityId: "unknown" }],
      [scheduleSearchFacility],
    ),
    [""],
  );
});

test("visible facility edits clear only a non-equivalent saved selection", () => {
  assert.equal(
    shouldClearFacilitySelection(
      "  department OF statistics ",
      "dstat",
      "Department of Statistics",
    ),
    false,
  );
  assert.equal(
    shouldClearFacilitySelection("DSTAT-201", "dstat", "Department of Statistics"),
    true,
  );
  assert.equal(
    shouldClearFacilitySelection("DSTAT-201", "stale-id", undefined),
    true,
  );
  assert.equal(
    shouldClearFacilitySelection("anything", "", undefined),
    false,
  );
});

test("finds the first hidden facility ID error for visible focus routing", () => {
  assert.equal(
    firstFacilityErrorIndex([
      { start: { message: "Required" } },
      { facilityId: { message: "Choose a facility" } },
      { facilityId: { message: "Choose another facility" } },
    ]),
    1,
  );
  assert.equal(firstFacilityErrorIndex([{ end: { message: "Required" } }]), -1);
  assert.equal(firstFacilityErrorIndex(undefined), -1);
});

test("refocusing a meeting reactivates only that meeting's local query", () => {
  assert.equal(
    getActiveFacilityQuery(["Department of Statistics", "Admin"], 0),
    "Department of Statistics",
  );
  assert.equal(getActiveFacilityQuery(["Department of Statistics"], 3), "");
});

test("converts HTML time values to integer minutes and back", () => {
  assert.equal(timeValueToMinute("09:05"), 545);
  assert.equal(minuteToTimeValue(545), "09:05");
  assert.equal(minuteToTimeValue(1440), "00:00");
  assert.equal(endTimeValueToMinute("00:00", 1380), 1440);
});

test("rejects invalid HTML time values", () => {
  assert.throws(() => timeValueToMinute("9:05"), /valid time/i);
  assert.throws(() => timeValueToMinute("24:01"), /valid time/i);
});

const makeCourse = (
  id: string,
  startMinute: number,
  endMinute: number,
): ScheduleCourse => ({
  id,
  code: id,
  title: id,
  color: "blue",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  meetings: [{
    id: `${id}00000-0000-4000-8000-000000000000`.slice(0, 36),
    days: [1],
    startMinute,
    endMinute,
  }],
});

test("assigns deterministic columns only to strict overlaps", () => {
  const blocks = assignMeetingColumns([
    makeCourse("a", 540, 600),
    makeCourse("b", 570, 630),
    makeCourse("c", 600, 660),
  ], 1);

  assert.deepEqual(
    blocks.map(({ course, column, columnCount }) => [course.code, column, columnCount]),
    [["a", 0, 2], ["b", 1, 2], ["c", 0, 2]],
  );
});

test("separates visually clamped short meetings without reporting conflicts", () => {
  const courses = [
    makeCourse("A", 540, 545),
    makeCourse("B", 545, 550),
    makeCourse("C", 1430, 1435),
    makeCourse("D", 1435, 1440),
  ];
  const blocks = assignMeetingColumns(courses, 1);
  assert.deepEqual(blocks.map((block) => block.columnCount), [2, 2, 2, 2]);
  assert.equal(analyzeDayConflicts(courses, 1).totalPairCount, 0);
});

test("positions the full 00:00 through 24:00 meeting domain without clipping", () => {
  const midnight = getMeetingGridPosition(0, 60);
  assert.equal(midnight.topPercent, 0);
  assert.ok(Math.abs(midnight.heightPercent - 100 / 24) < 1e-10);
  const early = getMeetingGridPosition(300, 360);
  assert.ok(Math.abs(early.topPercent - 100 * 5 / 24) < 1e-10);
  const late = getMeetingGridPosition(1380, 1440);
  assert.ok(Math.abs(late.topPercent - 100 * 23 / 24) < 1e-10);
  const fullDay = getMeetingGridPosition(0, 1440);
  assert.equal(fullDay.topPercent + fullDay.heightPercent, 100);
  assert.equal(getMeetingGridPosition(1425, 1440).anchor, "bottom");
  assert.equal(getMeetingGridPosition(1439, 1440).anchor, "bottom");
  assert.equal(getMeetingGridPosition(1439, 1440).bottomPercent, 0);
});

test("describes every selected-day multi-way conflict pair once in stable order", () => {
  const course = (id: string): ScheduleCourse => ({
    id,
    code: id.toUpperCase(),
    title: id,
    color: "blue",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: [{ id: `${id}00000-0000-4000-8000-000000000000`.slice(0, 36), days: [1], startMinute: 540, endMinute: 600 }],
  });
  assert.deepEqual(
    selectedDayConflictNotices([course("a"), course("b"), course("c")], 1).map((notice) => notice.label),
    [
      "A conflicts with B, 9:00 AM–10:00 AM.",
      "A conflicts with C, 9:00 AM–10:00 AM.",
      "B conflicts with C, 9:00 AM–10:00 AM.",
    ],
  );
});

test("bounds conflict details at maximum valid schedule cardinality", () => {
  const courses = Array.from({ length: 200 }, (_, courseIndex): ScheduleCourse => ({
    id: `course-${courseIndex}`,
    code: `C${courseIndex}`,
    title: `Course ${courseIndex}`,
    color: "blue",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: Array.from({ length: 8 }, (_, meetingIndex) => ({
      id: `meeting-${courseIndex}-${meetingIndex}`,
      days: [1],
      startMinute: 540,
      endMinute: 600,
    })),
  }));
  const started = performance.now();
  const analysis = analyzeDayConflicts(courses, 1);
  const elapsed = performance.now() - started;
  assert.equal(analysis.totalPairCount, 1_279_200);
  assert.equal(analysis.notices.length, 100);
  assert.equal(analysis.remainingPairCount, 1_279_100);
  assert.equal(analysis.conflictMeetingIds.size, 1600);
  assert.ok(elapsed < 250, `analysis took ${elapsed.toFixed(1)}ms`);
});

test("detects intra-course overlapping meetings without self-conflicting a single meeting", () => {
  const intraCourse: ScheduleCourse = {
    id: "course-self",
    code: "CS101",
    title: "Intro to CS",
    color: "blue",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: [
      { id: "m1", days: [1, 3], startMinute: 540, endMinute: 630 },
      { id: "m2", days: [1], startMinute: 600, endMinute: 690 },
    ],
  };
  const monAnalysis = analyzeDayConflicts([intraCourse], 1);
  assert.equal(monAnalysis.totalPairCount, 1);
  assert.equal(monAnalysis.conflictMeetingIds.has("course-self:m1"), true);
  assert.equal(monAnalysis.conflictMeetingIds.has("course-self:m2"), true);
  assert.match(monAnalysis.notices[0]?.label ?? "", /CS101 has overlapping meetings/);

  const wedAnalysis = analyzeDayConflicts([intraCourse], 3);
  assert.equal(wedAnalysis.totalPairCount, 0);
  assert.deepEqual([...getConflictDays([intraCourse])], [1]);
});

test("findDraftCourseConflicts detects live cross-course and intra-course overlaps", () => {
  const existing: ScheduleCourse = {
    id: "course-existing",
    code: "MATH101",
    title: "Calculus",
    color: "green",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: [{ id: "m-math", days: [1, 3], startMinute: 480, endMinute: 570 }],
  };
  const previews = findDraftCourseConflicts(
    {
      courseId: "course-new",
      meetings: [
        { days: [1], start: "09:00", end: "10:00" },
        { days: [1], start: "09:30", end: "10:30" },
      ],
    },
    [existing],
  );
  assert.equal(previews.length, 2);
  assert.match(previews[0]?.label ?? "", /Meeting 1 overlaps with Meeting 2/);
  assert.match(previews[1]?.label ?? "", /Meeting 1 overlaps with MATH101/);
});

test("getSafeWeekGridBlockRect clamps near-midnight blocks within 0..100% bounds", () => {
  for (const [start, end] of [
    [1425, 1435],
    [1430, 1439],
    [1439, 1440],
    [0, 15],
  ] as const) {
    const rect = getSafeWeekGridBlockRect(start, end, 1200, 44);
    assert.ok(rect.topPercent >= 0, `topPercent >= 0 for ${start}-${end}`);
    assert.ok(rect.heightPercent >= (44 / 1200) * 100 - 1e-9);
    assert.ok(
      rect.topPercent + rect.heightPercent <= 100 + 1e-9,
      `bottom <= 100 for ${start}-${end} (got ${rect.topPercent + rect.heightPercent})`,
    );
  }
});

test("weekly grid preflight skips all expensive work above its occurrence budget", () => {
  const courses = Array.from({ length: 200 }, (_, courseIndex): ScheduleCourse => ({
    id: `week-course-${courseIndex}`,
    code: `W${courseIndex}`,
    title: "Week",
    color: "blue",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: Array.from({ length: 8 }, (_, meetingIndex) => ({
      id: `week-meeting-${courseIndex}-${meetingIndex}`,
      days: [1, 2, 3, 4, 5, 6, 7],
      startMinute: 540,
      endMinute: 600,
    })),
  }));
  let analyzerCalls = 0;
  let layoutCalls = 0;
  const started = performance.now();
  const model = buildWeekGridModel(courses, {
    analyzeDay: () => {
      analyzerCalls += 1;
      throw new Error("analyzer must not run");
    },
    layoutDay: () => {
      layoutCalls += 1;
      throw new Error("layout must not run");
    },
  });
  const elapsed = performance.now() - started;
  assert.equal(model.kind, "fallback");
  assert.equal(model.occurrenceCount, 11_200);
  assert.equal(analyzerCalls, 0);
  assert.equal(layoutCalls, 0);
  assert.ok(elapsed < 50, `preflight took ${elapsed.toFixed(1)}ms`);
});

test("weekly grid renders at its budget and falls back one occurrence above", () => {
  const coursesForOccurrences = (occurrences: number): ScheduleCourse[] =>
    Array.from({ length: Math.ceil(occurrences / 8) }, (_, courseIndex) => ({
      id: `boundary-${courseIndex}`,
      code: "BOUND",
      title: "Boundary",
      color: "blue",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      meetings: Array.from(
        {
          length: Math.min(8, occurrences - courseIndex * 8),
        },
        (_, meetingIndex) => ({
          id: `boundary-meeting-${courseIndex}-${meetingIndex}`,
          days: [1],
          startMinute: 540,
          endMinute: 600,
        }),
      ),
    }));
  let calls = 0;
  const hooks = {
    analyzeDay: () => {
      calls += 1;
      return { conflictMeetingIds: new Set<string>(), totalPairCount: 0, notices: [], remainingPairCount: 0 };
    },
    layoutDay: () => {
      calls += 1;
      return [];
    },
  };
  assert.equal(buildWeekGridModel(coursesForOccurrences(MAX_WEEK_GRID_OCCURRENCES), hooks).kind, "grid");
  assert.ok(calls > 0);
  calls = 0;
  assert.equal(buildWeekGridModel(coursesForOccurrences(MAX_WEEK_GRID_OCCURRENCES + 1), hooks).kind, "fallback");
  assert.equal(calls, 0);
});

test("maps domain validation issues to visible controls for each location mode", () => {
  assert.deepEqual(mapScheduleIssuesToFormErrors([
    { field: "code", message: "This field is required." },
    { field: "title", message: "Use 120 characters or fewer." },
    { field: "meetings.0.days", message: "Choose at least one weekday." },
    { field: "meetings.0.time", message: "Choose a valid start and end time." },
    { field: "meetings.0.locationLabel", message: "Enter a location." },
    { field: "meetings.1.facilityId", message: "Select a valid facility." },
  ], ["facility", "text"]), {
    code: "This field is required.",
    title: "Use 120 characters or fewer.",
    "meetings.0.days": "Choose at least one weekday.",
    "meetings.0.start": "Choose a valid start and end time.",
    "meetings.0.end": "Choose a valid start and end time.",
    "meetings.0.facilityDetail": "Enter a location.",
    "meetings.1.facilityId": "Select a valid facility.",
  });
});

test("validates the combined facility label at the domain UTF-16 length boundary", () => {
  const exact = buildFacilityLocationLabel("A".repeat(157), "");
  assert.equal(exact.label.length, 157);
  assert.equal(exact.error, undefined);
  const exactWithDetail = buildFacilityLocationLabel("A".repeat(155), "BC");
  assert.equal(exactWithDetail.label.length, 160);
  assert.equal(exactWithDetail.error, undefined);
  assert.match(buildFacilityLocationLabel("A".repeat(156), "BC").error ?? "", /160/);
  assert.equal(buildFacilityLocationLabel("A".repeat(155), "😀").label.length, 160);
  assert.match(buildFacilityLocationLabel("A".repeat(156), "😀").error ?? "", /160/);
});

test("requires a selected facility to match the loaded facility options", () => {
  assert.equal(facilitySelectionError("facility", "", ["known"]), "Choose a valid campus facility.");
  assert.equal(facilitySelectionError("facility", "stale", ["known"]), "Choose a valid campus facility.");
  assert.equal(facilitySelectionError("facility", "known", ["known"]), undefined);
  assert.equal(facilitySelectionError("text", "", ["known"]), undefined);
  assert.equal(facilitySelectionError("facility", "saved-offline", [], ["saved-offline"]), undefined);
  assert.equal(facilitySelectionError("facility", "unsaved-offline", [], ["saved-offline"]), "Choose a valid campus facility.");
  assert.equal(facilitySelectionError("facility", "saved-offline", ["known"], ["saved-offline"]), "Choose a valid campus facility.");
});

test("cached facility handoff survives refresh failure and live refresh replaces it", () => {
  assert.deepEqual([...reconcileKnownFacilityIds(["cached"], undefined)], ["cached"]);
  assert.deepEqual([...reconcileKnownFacilityIds(["cached"], ["live"])], ["live"]);
});

test("facility option status distinguishes loading, cached fallback, and unavailable data", () => {
  assert.deepEqual(
    getFacilityOptionsStatus({
      source: "empty",
      loading: true,
      error: null,
      facilityCount: 0,
    }),
    { message: "Loading campus facilities…", tone: "muted" },
  );
  assert.deepEqual(
    getFacilityOptionsStatus({
      source: "cache",
      loading: true,
      error: null,
      facilityCount: 2,
    }),
    {
      message: "Showing saved campus facilities while refreshing…",
      tone: "muted",
    },
  );
  assert.deepEqual(
    getFacilityOptionsStatus({
      source: "cache",
      loading: false,
      error: "safe error",
      facilityCount: 2,
    }),
    { message: "Showing saved campus facilities while offline.", tone: "warning" },
  );
  assert.deepEqual(
    getFacilityOptionsStatus({
      source: "empty",
      loading: false,
      error: "safe error",
      facilityCount: 0,
    }),
    {
      message: "Facility search is unavailable. Try again online or choose Other location.",
      tone: "warning",
    },
  );
  assert.equal(
    getFacilityOptionsStatus({
      source: "remote",
      loading: false,
      error: null,
      facilityCount: 2,
    }),
    null,
  );
});

test("restore confirmation never overlaps the transfer dialog", () => {
  assert.deepEqual(transitionRestoreDialogs("transfer", "restore-ready"), "confirm");
  assert.deepEqual(transitionRestoreDialogs("confirm", "cancel"), "transfer");
  assert.deepEqual(transitionRestoreDialogs("confirm", "confirmed"), "closed");
});

test("TBA meetings have one timed agenda row and an aggregate advisory", () => {
  const course: ScheduleCourse = {
    id: "course",
    code: "TBA1",
    title: "TBA course",
    color: "blue",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    meetings: [{ id: "meeting", days: [1], startMinute: 540, endMinute: 600, locationLabel: "TBA" }],
  };
  const data = getDayAgendaData([course], 1);
  assert.equal(data.entries.length, 1);
  assert.equal(data.tbaCount, 1);
});

test("guards oversized restore files before reading", () => {
  assert.doesNotThrow(() => assertScheduleFileSize(4 * 1024 * 1024));
  assert.throws(() => assertScheduleFileSize(4 * 1024 * 1024 + 1), /too large/i);
});
