import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";

import {
  CHAT_ANSWER_CACHE_BEHAVIOR_VERSION,
  computeChatAnswerCacheExpiresAt,
  computeEventFactHash,
  computeEventSetHash,
  computeFacilityFactHash,
  computeFacilityPromptFactHash,
  createPromptFacilitySnapshot,
  getCachedChatAnswer,
  getChatQuestionHash,
  hasFacilityPromptDrift,
  isChatAnswerCacheEligible,
  normalizeChatQuestion,
  shouldBypassAnswerCacheForPayload,
  upsertCachedChatAnswer,
  type ChatAnswerCacheClient,
} from "./answer-cache.ts";

test("normalizeChatQuestion lowercases, trims, collapses spaces, and strips terminal punctuation", () => {
  assert.equal(
    normalizeChatQuestion("  Where   is the LIBRARY???  "),
    "where is the library"
  );
});

test("getChatQuestionHash produces stable hashes for equivalent questions", () => {
  assert.equal(
    getChatQuestionHash("Where is the library?"),
    getChatQuestionHash(" where   is THE library!!! ")
  );
});

test("getChatQuestionHash invalidates entries when release behavior changes", () => {
  assert.equal(CHAT_ANSWER_CACHE_BEHAVIOR_VERSION, "v8");
  const legacyV7Hash = createHash("sha256")
    .update("v7|release-a|where is the library")
    .digest("hex");
  assert.notEqual(
    getChatQuestionHash("Where is the library?", "release-a"),
    legacyV7Hash,
  );
  assert.notEqual(
    getChatQuestionHash("Where is the library?", "release-a"),
    getChatQuestionHash("Where is the library?", "release-b")
  );
});

test("computeEventFactHash is deterministic, id/eventId normalized, and sensitive to description and every event field", () => {
  const baseEvent = {
    id: "ev-orientation",
    title: "Campus Orientation",
    description: "Bring your student ID and registration form.",
    startTime: "2026-12-06T01:00:00.000Z",
    endTime: "2026-12-06T03:00:00.000Z",
    locationId: "facility-gym-1",
    locationText: "VSU Gymnasium",
    category: "academic",
  };

  const baseHash = computeEventFactHash(baseEvent);
  assert.equal(baseHash.length, 64);

  // Equivalent shape using eventId and surrounding whitespace produces the exact same hash
  assert.equal(
    computeEventFactHash({
      eventId: baseEvent.id,
      title: `  ${baseEvent.title}  `,
      description: `  ${baseEvent.description}  `,
      startTime: baseEvent.startTime,
      endTime: baseEvent.endTime,
      locationId: baseEvent.locationId,
      locationText: `  ${baseEvent.locationText}  `,
      category: baseEvent.category,
    }),
    baseHash,
  );

  // Null/undefined/blank optional fields normalize identically
  assert.equal(
    computeEventFactHash({
      id: "ev-minimal",
      title: "Briefing",
      description: null,
      startTime: "2026-12-06T01:00:00.000Z",
      endTime: "2026-12-06T02:00:00.000Z",
      locationId: null,
      locationText: null,
      category: "academic",
    }),
    computeEventFactHash({
      eventId: "ev-minimal",
      title: "Briefing",
      description: "   ",
      startTime: "2026-12-06T01:00:00.000Z",
      endTime: "2026-12-06T02:00:00.000Z",
      locationId: undefined,
      locationText: "",
      category: "academic",
    }),
  );

  // Every event grounding field — including description-only edits — changes the hash
  const mutations = [
    { ...baseEvent, id: "ev-orientation-2" },
    { ...baseEvent, title: "Updated Campus Orientation" },
    { ...baseEvent, description: "Bring your student ID, pen, and medical clearance." },
    { ...baseEvent, description: null },
    { ...baseEvent, startTime: "2026-12-06T01:30:00.000Z" },
    { ...baseEvent, endTime: "2026-12-06T04:00:00.000Z" },
    { ...baseEvent, locationId: "facility-aud-2" },
    { ...baseEvent, locationId: null },
    { ...baseEvent, locationText: "VSU Auditorium" },
    { ...baseEvent, locationText: null },
    { ...baseEvent, category: "cultural" },
  ];

  for (const mutated of mutations) {
    assert.notEqual(
      computeEventFactHash(mutated),
      baseHash,
      `expected event factHash change for mutation: ${JSON.stringify(mutated)}`,
    );
  }
});

test("computeEventSetHash is order-invariant and detects additions, removals, empty sets, and field edits", () => {
  const ev1 = {
    id: "ev-1",
    title: "Campus Orientation",
    description: "Bring your student ID.",
    startTime: "2026-12-06T01:00:00.000Z",
    endTime: "2026-12-06T03:00:00.000Z",
    locationId: "fac-gym",
    locationText: "VSU Gymnasium",
    category: "academic",
  };
  const ev2 = {
    id: "ev-2",
    title: "Job Fair",
    description: "Open to graduating students.",
    startTime: "2026-12-07T01:00:00.000Z",
    endTime: "2026-12-07T06:00:00.000Z",
    locationId: "fac-aud",
    locationText: "VSU Auditorium",
    category: "other",
  };

  const emptyHash = computeEventSetHash([]);
  assert.equal(emptyHash.length, 64);
  assert.equal(computeEventSetHash(null), emptyHash);
  assert.equal(computeEventSetHash(undefined), emptyHash);

  const singleHash = computeEventSetHash([ev1]);
  const pairHash = computeEventSetHash([ev1, ev2]);
  assert.notEqual(emptyHash, singleHash);
  assert.notEqual(singleHash, pairHash);
  assert.equal(computeEventSetHash([ev2, ev1]), pairHash);

  // Editing any field on an uncarded second event changes the set hash
  assert.notEqual(
    computeEventSetHash([ev1, { ...ev2, description: "Moved to Student Pavilion." }]),
    pairHash,
  );
});

test("computeFacilityFactHash is deterministic, room-order invariant, and sensitive to every grounding field", () => {
  const baseFacility = {
    id: "fac-lib",
    code: "LIB",
    name: "Main Library",
    slug: "main-library",
    category: "library",
    description: "Central campus library near the Upper Oval.",
    coordinates: { lat: 10.745, lng: 124.795 },
    phone: "+63-53-565-0600",
    website: "https://vsu.edu.ph/library",
    facebook: "https://facebook.com/vsulibrary",
    updatedAt: "2026-12-01T08:00:00.000Z",
    rooms: [
      { roomCode: "LIB-202", name: "Periodicals", floor: 2 },
      { roomCode: "LIB-101", name: "Reading Hall", floor: 1 },
    ],
  };

  const baseHash = computeFacilityFactHash(baseFacility);
  assert.equal(baseHash.length, 64);

  // Reordered rooms and latitude/longitude aliases produce the exact same hash
  assert.equal(
    computeFacilityFactHash({
      ...baseFacility,
      coordinates: undefined,
      latitude: 10.745,
      longitude: 124.795,
      rooms: [...baseFacility.rooms].reverse(),
    }),
    baseHash,
  );

  // Any same-ID edit to a grounding field invalidates the fact hash
  const mutations = [
    { ...baseFacility, code: "MLIB" },
    { ...baseFacility, name: "University Main Library" },
    { ...baseFacility, slug: "university-main-library" },
    { ...baseFacility, category: "academic" },
    { ...baseFacility, description: "Renovated library wing." },
    { ...baseFacility, coordinates: { lat: 10.746, lng: 124.795 } },
    { ...baseFacility, coordinates: { lat: 10.745, lng: 124.796 } },
    { ...baseFacility, phone: "+63-53-565-0699" },
    { ...baseFacility, website: "https://vsu.edu.ph/new-library" },
    { ...baseFacility, facebook: "https://facebook.com/vsumainlib" },
    { ...baseFacility, updatedAt: "2026-12-04T09:00:00.000Z" },
    {
      ...baseFacility,
      rooms: [
        { roomCode: "LIB-101", name: "Main Reading Hall", floor: 1 },
        { roomCode: "LIB-202", name: "Periodicals", floor: 2 },
      ],
    },
    {
      ...baseFacility,
      rooms: [
        { roomCode: "LIB-101", name: "Reading Hall", floor: 3 },
        { roomCode: "LIB-202", name: "Periodicals", floor: 2 },
      ],
    },
    {
      ...baseFacility,
      rooms: [{ roomCode: "LIB-101", name: "Reading Hall", floor: 1 }],
    },
  ];

  for (const mutated of mutations) {
    assert.notEqual(
      computeFacilityFactHash(mutated),
      baseHash,
      `expected hash change for mutation: ${JSON.stringify(mutated)}`,
    );
  }
});

test("computeFacilityPromptFactHash and hasFacilityPromptDrift match production query shapes and detect mid-turn edits", () => {
  const promptContextShape = {
    id: "fac-lib",
    code: " LIB ",
    name: "Main Library",
    category: "library",
    description: "Central campus library near the Upper Oval.",
    rooms: [{ roomCode: "LIB-101", name: "Reading Hall" }],
  };
  const hydratedByIdsShape = {
    id: "fac-lib",
    code: "LIB",
    name: "Main Library",
    slug: "main-library",
    category: "library",
    description: "Central campus library near the Upper Oval.",
    coordinates: { lat: 10.745, lng: 124.795 },
    phone: "+63-53-565-0600",
    updatedAt: "2026-12-01T08:00:00.000Z",
  };

  assert.equal(
    computeFacilityPromptFactHash(promptContextShape),
    computeFacilityPromptFactHash(hydratedByIdsShape),
  );
  const promptSnapshot = createPromptFacilitySnapshot(promptContextShape);
  assert.equal(hasFacilityPromptDrift(promptSnapshot, hydratedByIdsShape), false);

  for (const mutated of [
    { ...hydratedByIdsShape, code: "MLIB" },
    { ...hydratedByIdsShape, name: "University Main Library" },
    { ...hydratedByIdsShape, category: "academic" },
    { ...hydratedByIdsShape, description: "Relocated to temporary annex." },
  ]) {
    assert.notEqual(
      computeFacilityPromptFactHash(mutated),
      computeFacilityPromptFactHash(promptContextShape),
    );
    assert.equal(hasFacilityPromptDrift(promptSnapshot, mutated), true);
  }

  // When prompt snapshot carries full fields (e.g. full-fixture mocks), edits to extra fields also drift
  const fullPromptFacility = {
    ...hydratedByIdsShape,
    rooms: [{ roomCode: "LIB-101", name: "Reading Hall", floor: 1 }],
  };
  const fullSnapshot = createPromptFacilitySnapshot(fullPromptFacility);
  assert.equal(hasFacilityPromptDrift(fullSnapshot, fullPromptFacility), false);
  assert.equal(
    hasFacilityPromptDrift(fullSnapshot, { ...fullPromptFacility, phone: "+63-53-565-9999" }),
    true,
  );
  assert.equal(
    hasFacilityPromptDrift(fullSnapshot, { ...fullPromptFacility, updatedAt: "2026-12-04T09:00:00.000Z" }),
    true,
  );
  assert.equal(
    hasFacilityPromptDrift(fullSnapshot, {
      ...fullPromptFacility,
      rooms: [{ roomCode: "LIB-101", name: "Main Reading Hall", floor: 1 }],
    }),
    true,
  );
});

test("shouldBypassAnswerCacheForPayload returns true for boardingHouses, boarding retrievedRecordIds, or hasBoardingHouseContext", () => {
  assert.equal(shouldBypassAnswerCacheForPayload({}), false);
  assert.equal(shouldBypassAnswerCacheForPayload({ boardingHouses: undefined }), false);
  assert.equal(shouldBypassAnswerCacheForPayload({ boardingHouses: null }), false);
  assert.equal(shouldBypassAnswerCacheForPayload({ boardingHouses: [] }), false);
  assert.equal(
    shouldBypassAnswerCacheForPayload({
      retrievedRecordIds: ["facility:fac-1", "event:ev-1"],
      hasBoardingHouseContext: false,
    }),
    false,
  );
  assert.equal(
    shouldBypassAnswerCacheForPayload({
      boardingHouses: [{ listingId: "bh-1", name: "Green Gate Residence" }],
    }),
    true,
  );
  assert.equal(
    shouldBypassAnswerCacheForPayload({
      boardingHouses: [],
      retrievedRecordIds: ["facility:fac-1", "boarding:bh-1"],
    }),
    true,
  );
  assert.equal(
    shouldBypassAnswerCacheForPayload({
      boardingHouses: [],
      retrievedRecordIds: [],
      hasBoardingHouseContext: true,
    }),
    true,
  );
});

test("isChatAnswerCacheEligible rejects sensitive or control-bearing questions", () => {
  const unsafeQuestions = [
    "Email me at student@example.edu",
    "Call +63 917 123 4567",
    "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature",
    "api_key=sk-live-1234567890abcdef",
    "client_secret: very-sensitive-value",
    "Where is the library?\u0000",
  ];

  for (const question of unsafeQuestions) {
    assert.equal(isChatAnswerCacheEligible(question), false, question);
  }
});

test("isChatAnswerCacheEligible accepts ordinary campus questions and normalizes newlines while rejecting unsafe controls", () => {
  assert.equal(isChatAnswerCacheEligible("Where is the library?"), true);
  assert.equal(isChatAnswerCacheEligible("Where is\nthe library?"), true);
  assert.equal(isChatAnswerCacheEligible("Where is\r\nthe\tlibrary?"), true);
  assert.equal(isChatAnswerCacheEligible("Where is the library?\u0007"), false);
  assert.equal(isChatAnswerCacheEligible("Where is the library?\u001b"), false);
  assert.equal(
    getChatQuestionHash("Where is\r\nthe library?"),
    getChatQuestionHash("Where is the library?"),
  );
  assert.equal(normalizeChatQuestion("Where is\r\n  the\tlibrary?"), "where is the library");
});

test("expanded RELATIVE_DAY phrases scope hashes to the Manila calendar day", () => {
  const dayOne = new Date("2026-11-27T15:59:59.000Z"); // 2026-11-27 Manila
  const dayTwo = new Date("2026-11-27T16:00:00.000Z"); // 2026-11-28 Manila

  for (const phrase of [
    "Any upcoming events?",
    "What is happening this week?",
    "Any activities this weekend?",
    "Events next week?",
    "May event ba ngayong araw?",
    "Unsay kalihokan karong adlawa?",
  ]) {
    assert.notEqual(
      getChatQuestionHash(phrase, "release-test", dayOne),
      getChatQuestionHash(phrase, "release-test", dayTwo),
      `expected Manila-day scoping for: ${phrase}`,
    );
  }
});

test("computeChatAnswerCacheExpiresAt caps event-bearing TTL to earliest endTime and skips ended or invalid events", () => {
  const now = new Date("2026-11-27T10:00:00.000Z");

  const defaultExpiry = computeChatAnswerCacheExpiresAt(undefined, now);
  assert.equal(defaultExpiry?.toISOString(), "2026-11-28T10:00:00.000Z");

  const capped = computeChatAnswerCacheExpiresAt(
    [
      {
        eventId: "ev-1",
        title: "Morning Talk",
        startTime: "2026-11-27T11:00:00.000Z",
        endTime: "2026-11-27T13:00:00.000Z",
        category: "academic",
      },
      {
        eventId: "ev-2",
        title: "Evening Gala",
        startTime: "2026-11-27T18:00:00.000Z",
        endTime: "2026-11-27T21:00:00.000Z",
        category: "cultural",
      },
    ],
    now,
  );
  assert.equal(capped?.toISOString(), "2026-11-27T13:00:00.000Z");

  const farFuture = computeChatAnswerCacheExpiresAt(
    [
      {
        eventId: "ev-3",
        title: "Next Week Fair",
        startTime: "2026-12-01T08:00:00.000Z",
        endTime: "2026-12-01T17:00:00.000Z",
        category: "other",
      },
    ],
    now,
  );
  assert.equal(farFuture?.toISOString(), "2026-11-28T10:00:00.000Z");

  const ended = computeChatAnswerCacheExpiresAt(
    [
      {
        eventId: "ev-ended",
        title: "Past Event",
        startTime: "2026-11-27T08:00:00.000Z",
        endTime: "2026-11-27T10:00:00.000Z",
        category: "academic",
      },
    ],
    now,
  );
  assert.equal(ended, null);

  const invalid = computeChatAnswerCacheExpiresAt(
    [
      {
        eventId: "ev-invalid",
        title: "Broken Date Event",
        startTime: "2026-11-27T08:00:00.000Z",
        endTime: "not-a-date",
        category: "academic",
      },
    ],
    now,
  );
  assert.equal(invalid, null);
});

function createMockCacheSupabase(options: {
  row?: Record<string, unknown> | null;
  readError?: { message: string } | null;
  writeError?: { message: string } | null;
  throwOnFrom?: boolean;
}) {
  const calls: {
    tables: string[];
    selectedColumns: string[];
    eqArgs: Array<[string, string]>;
    gtArgs: Array<[string, string]>;
    upserts: Array<{ row: Record<string, unknown>; opts: unknown }>;
  } = {
    tables: [],
    selectedColumns: [],
    eqArgs: [],
    gtArgs: [],
    upserts: [],
  };

  const client = {
    from(table: string) {
      calls.tables.push(table);
      if (options.throwOnFrom) {
        throw new Error("Simulated network failure");
      }
      const query = {
        select(columns: string) {
          calls.selectedColumns.push(columns);
          return query;
        },
        eq(column: string, value: string) {
          calls.eqArgs.push([column, value]);
          return query;
        },
        gt(column: string, value: string) {
          calls.gtArgs.push([column, value]);
          return query;
        },
        async maybeSingle() {
          return {
            data: options.row ?? null,
            error: options.readError ?? null,
          };
        },
        async upsert(row: Record<string, unknown>, opts: unknown) {
          calls.upserts.push({ row, opts });
          return { error: options.writeError ?? null };
        },
      };
      return query;
    },
  } as unknown as ChatAnswerCacheClient;

  return { client, calls };
}

test("getCachedChatAnswer queries non-expired rows, maps fields, and bypasses boarding-house rows", async () => {
  const { client, calls } = createMockCacheSupabase({
    row: {
      question_hash: "hash-123",
      question: "Where is the library?",
      content: "The Main Library is near the Upper Oval.",
      facilities: [{ facilityId: "fac-lib", name: "Main Library", factHash: "abc123" }],
      events: [
        {
          eventId: "ev-1",
          title: "Book Fair",
          startTime: "2026-12-05T01:00:00.000Z",
          endTime: "2026-12-05T04:00:00.000Z",
          locationId: "fac-lib",
          category: "academic",
          factHash: "ev-hash-1",
        },
      ],
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });

  const hit = await getCachedChatAnswer("hash-123", client);
  assert.deepEqual(calls.tables, ["chat_answer_cache"]);
  assert.equal(
    calls.selectedColumns[0],
    "question_hash, question, content, facilities, events, boarding_houses, model",
  );
  assert.deepEqual(calls.eqArgs, [["question_hash", "hash-123"]]);
  assert.equal(calls.gtArgs.length, 1);
  assert.equal(calls.gtArgs[0]?.[0], "expires_at");
  assert.ok(!Number.isNaN(Date.parse(calls.gtArgs[0]?.[1] ?? "")));

  assert.deepEqual(hit, {
    questionHash: "hash-123",
    question: "Where is the library?",
    content: "The Main Library is near the Upper Oval.",
    facilities: [{ facilityId: "fac-lib", name: "Main Library", factHash: "abc123" }],
    events: [
      {
        eventId: "ev-1",
        title: "Book Fair",
        startTime: "2026-12-05T01:00:00.000Z",
        endTime: "2026-12-05T04:00:00.000Z",
        locationId: "fac-lib",
        category: "academic",
        factHash: "ev-hash-1",
      },
    ],
    boardingHouses: undefined,
    model: "gemini-2.5-flash",
  });

  const boardingMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-bh",
      question: "Boarding houses near gate?",
      content: "Green Gate Residence is ₱2,500/month.",
      facilities: null,
      events: null,
      boarding_houses: [{ listingId: "bh-1", name: "Green Gate Residence" }],
      model: "gemini-2.5-flash",
    },
  });
  assert.equal(await getCachedChatAnswer("hash-bh", boardingMock.client), null);
});

test("getCachedChatAnswer returns null on DB errors, thrown errors, missing rows, and blank content", async () => {
  const errMock = createMockCacheSupabase({
    readError: { message: "permission denied" },
    row: { question_hash: "h", question: "q", content: "c" },
  });
  assert.equal(await getCachedChatAnswer("h", errMock.client), null);

  const throwMock = createMockCacheSupabase({ throwOnFrom: true });
  assert.equal(await getCachedChatAnswer("h", throwMock.client), null);

  const missingMock = createMockCacheSupabase({ row: null });
  assert.equal(await getCachedChatAnswer("h", missingMock.client), null);

  const blankMock = createMockCacheSupabase({
    row: {
      question_hash: "h",
      question: "q",
      content: "   \n\t ",
      facilities: null,
      events: null,
      boarding_houses: null,
      model: null,
    },
  });
  assert.equal(await getCachedChatAnswer("h", blankMock.client), null);
});

test("upsertCachedChatAnswer persists facility/event fields with TTL, bypasses boarding houses, and handles errors gracefully", async () => {
  const now = new Date("2026-12-04T06:00:00.000Z");
  const { client, calls } = createMockCacheSupabase({});

  await upsertCachedChatAnswer(
    "hash-full",
    {
      question: "Where is the library and book fair?",
      content: "The Main Library hosts the Book Fair.",
      facilities: [{ facilityId: "fac-lib", name: "Main Library", factHash: "hash-lib-v1" }],
      events: [
        {
          eventId: "ev-soon",
          title: "Book Fair",
          startTime: "2026-12-04T07:00:00.000Z",
          endTime: "2026-12-04T09:30:00.000Z",
          locationId: "fac-lib",
          category: "academic",
          factHash: "ev-hash-soon",
        },
      ],
      model: "gemini-2.5-flash",
    },
    now,
    client,
  );

  assert.equal(calls.upserts.length, 1);
  assert.deepEqual(calls.upserts[0], {
    row: {
      question_hash: "hash-full",
      question: "Where is the library and book fair?",
      content: "The Main Library hosts the Book Fair.",
      facilities: [{ facilityId: "fac-lib", name: "Main Library", factHash: "hash-lib-v1" }],
      events: [
        {
          eventId: "ev-soon",
          title: "Book Fair",
          startTime: "2026-12-04T07:00:00.000Z",
          endTime: "2026-12-04T09:30:00.000Z",
          locationId: "fac-lib",
          category: "academic",
          factHash: "ev-hash-soon",
        },
      ],
      boarding_houses: null,
      model: "gemini-2.5-flash",
      expires_at: "2026-12-04T09:30:00.000Z",
    },
    opts: { onConflict: "question_hash" },
  });

  // Skips blank content, boarding-house payloads, and already-ended events without calling DB
  const skipMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer("hash-blank", { question: "Q", content: "   " }, now, skipMock.client);
  await upsertCachedChatAnswer(
    "hash-boarding",
    {
      question: "Boarding houses near gate?",
      content: "Green Gate Residence starts at ₱2,500.",
      boardingHouses: [{ listingId: "bh-1", name: "Green Gate Residence" }],
    },
    now,
    skipMock.client,
  );
  await upsertCachedChatAnswer(
    "hash-ended",
    {
      question: "Q",
      content: "Valid answer",
      events: [
        {
          eventId: "ev-past",
          title: "Ended",
          startTime: "2026-12-04T04:00:00.000Z",
          endTime: "2026-12-04T05:00:00.000Z",
          category: "academic",
        },
      ],
    },
    now,
    skipMock.client,
  );
  assert.equal(skipMock.calls.tables.length, 0);

  // Fails open on DB error and thrown exception
  const dbErrMock = createMockCacheSupabase({ writeError: { message: "rls violation" } });
  await assert.doesNotReject(() =>
    upsertCachedChatAnswer("hash-err", { question: "Q", content: "Answer" }, now, dbErrMock.client),
  );
  const throwMock = createMockCacheSupabase({ throwOnFrom: true });
  await assert.doesNotReject(() =>
    upsertCachedChatAnswer("hash-throw", { question: "Q", content: "Answer" }, now, throwMock.client),
  );
});

test("eventSetHash round-trips through events JSONB sentinel without leaking into hit.events or breaking TTL", async () => {
  const now = new Date("2026-12-04T06:00:00.000Z");
  const evCard = {
    eventId: "ev-soon",
    title: "Book Fair",
    startTime: "2026-12-04T07:00:00.000Z",
    endTime: "2026-12-04T09:30:00.000Z",
    locationId: "fac-lib",
    category: "academic",
    factHash: "ev-hash-soon",
  };

  // 1. With real event cards + eventSetHash: sentinel persisted in DB column, TTL still capped to evCard.endTime
  const withCardsMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer(
    "hash-with-set",
    {
      question: "Events today?",
      content: "Book Fair is at Main Library.",
      events: [evCard],
      eventSetHash: "set-hash-two-events",
      model: "gemini-2.5-flash",
    },
    now,
    withCardsMock.client,
  );
  assert.equal(withCardsMock.calls.upserts.length, 1);
  assert.equal(withCardsMock.calls.upserts[0]?.row.expires_at, "2026-12-04T09:30:00.000Z");
  assert.deepEqual(withCardsMock.calls.upserts[0]?.row.events, [
    evCard,
    { __kind: "prompt_event_set", eventSetHash: "set-hash-two-events" },
  ]);

  const readWithCardsMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-with-set",
      question: "Events today?",
      content: "Book Fair is at Main Library.",
      facilities: null,
      events: withCardsMock.calls.upserts[0]?.row.events,
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });
  const hitWithCards = await getCachedChatAnswer("hash-with-set", readWithCardsMock.client);
  assert.deepEqual(hitWithCards?.events, [evCard]);
  assert.equal(hitWithCards?.eventSetHash, "set-hash-two-events");

  // 2. With 0 event cards + eventSetHash: sentinel persisted, default 24h TTL preserved, hit.events stays undefined
  const emptyCardsMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer(
    "hash-empty-set",
    {
      question: "What campus events are coming up?",
      content: "There are no upcoming campus events this week.",
      eventSetHash: "set-hash-empty",
      model: "gemini-2.5-flash",
    },
    now,
    emptyCardsMock.client,
  );
  assert.equal(emptyCardsMock.calls.upserts.length, 1);
  assert.equal(emptyCardsMock.calls.upserts[0]?.row.expires_at, "2026-12-05T06:00:00.000Z");
  assert.deepEqual(emptyCardsMock.calls.upserts[0]?.row.events, [
    { __kind: "prompt_event_set", eventSetHash: "set-hash-empty" },
  ]);

  const readEmptyCardsMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-empty-set",
      question: "What campus events are coming up?",
      content: "There are no upcoming campus events this week.",
      facilities: null,
      events: emptyCardsMock.calls.upserts[0]?.row.events,
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });
  const hitEmptyCards = await getCachedChatAnswer("hash-empty-set", readEmptyCardsMock.client);
  assert.equal(hitEmptyCards?.events, undefined);
  assert.equal(hitEmptyCards?.eventSetHash, "set-hash-empty");
});

test("promptFacilityDeps round-trips through facilities JSONB sentinel sorted, deduplicated, and stripped from hit.facilities", async () => {
  const now = new Date("2026-12-04T06:00:00.000Z");
  const libCard = {
    facilityId: "fac-lib",
    name: "Main Library",
    factHash: "hash-lib-v1",
  };

  // 1. With facility card + unsorted/duplicate promptFacilityDeps
  const withDepsMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer(
    "hash-fac-deps",
    {
      question: "How do I walk from Registrar to Main Library?",
      content: "Walk north from the Registrar to reach the Main Library.",
      facilities: [libCard],
      promptFacilityDeps: [
        { facilityId: "fac-reg", factHash: "hash-reg-stale" },
        { facilityId: "fac-lib", factHash: "hash-lib-v1" },
        { facilityId: "fac-reg", factHash: "hash-reg-v1" },
      ],
      model: "gemini-2.5-flash",
    },
    now,
    withDepsMock.client,
  );

  assert.equal(withDepsMock.calls.upserts.length, 1);
  assert.deepEqual(withDepsMock.calls.upserts[0]?.row.facilities, [
    libCard,
    {
      __kind: "prompt_facility_deps",
      refs: [
        { facilityId: "fac-lib", factHash: "hash-lib-v1" },
        { facilityId: "fac-reg", factHash: "hash-reg-v1" },
      ],
    },
  ]);

  const readWithDepsMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-fac-deps",
      question: "How do I walk from Registrar to Main Library?",
      content: "Walk north from the Registrar to reach the Main Library.",
      facilities: withDepsMock.calls.upserts[0]?.row.facilities,
      events: null,
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });
  const hitWithDeps = await getCachedChatAnswer("hash-fac-deps", readWithDepsMock.client);
  assert.deepEqual(hitWithDeps?.facilities, [libCard]);
  assert.deepEqual(hitWithDeps?.promptFacilityDeps, [
    { facilityId: "fac-lib", factHash: "hash-lib-v1" },
    { facilityId: "fac-reg", factHash: "hash-reg-v1" },
  ]);

  // 2. With 0 facility cards + promptFacilityDeps: hit.facilities stays undefined while deps survive
  const depOnlyMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer(
    "hash-fac-deps-only",
    {
      question: "Compare Registrar and Library",
      content: "Both are in Upper Campus.",
      promptFacilityDeps: [{ facilityId: "fac-reg", factHash: "hash-reg-v1" }],
      model: "gemini-2.5-flash",
    },
    now,
    depOnlyMock.client,
  );
  assert.deepEqual(depOnlyMock.calls.upserts[0]?.row.facilities, [
    {
      __kind: "prompt_facility_deps",
      refs: [{ facilityId: "fac-reg", factHash: "hash-reg-v1" }],
    },
  ]);

  const readDepOnlyMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-fac-deps-only",
      question: "Compare Registrar and Library",
      content: "Both are in Upper Campus.",
      facilities: depOnlyMock.calls.upserts[0]?.row.facilities,
      events: null,
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });
  const hitDepOnly = await getCachedChatAnswer("hash-fac-deps-only", readDepOnlyMock.client);
  assert.equal(hitDepOnly?.facilities, undefined);
  assert.deepEqual(hitDepOnly?.promptFacilityDeps, [
    { facilityId: "fac-reg", factHash: "hash-reg-v1" },
  ]);

  // 3. With empty promptFacilityDeps: no sentinel written to facilities JSONB
  const emptyDepsMock = createMockCacheSupabase({});
  await upsertCachedChatAnswer(
    "hash-no-deps",
    {
      question: "Where is Main Library?",
      content: "Near the Upper Oval.",
      facilities: [libCard],
      promptFacilityDeps: [],
      model: "gemini-2.5-flash",
    },
    now,
    emptyDepsMock.client,
  );
  assert.deepEqual(emptyDepsMock.calls.upserts[0]?.row.facilities, [libCard]);

  // 4. Unknown/malformed sentinel entries are stripped and never leak into hit.facilities
  const malformedSentinelMock = createMockCacheSupabase({
    row: {
      question_hash: "hash-malformed",
      question: "Where is Main Library?",
      content: "Near the Upper Oval.",
      facilities: [
        libCard,
        { __kind: "prompt_facility_deps", refs: "corrupted" },
        { __kind: "future_meta", extra: true },
      ],
      events: null,
      boarding_houses: null,
      model: "gemini-2.5-flash",
    },
  });
  const hitMalformed = await getCachedChatAnswer("hash-malformed", malformedSentinelMock.client);
  assert.deepEqual(hitMalformed?.facilities, [libCard]);
  assert.equal(hitMalformed?.promptFacilityDeps, undefined);
});
