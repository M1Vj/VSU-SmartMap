import test from "node:test";
import assert from "node:assert/strict";

import {
  buildRetrievalQuery,
  compactFacilitiesForPrompt,
  selectFacilitiesForChatContext,
  tokenizeForRetrieval,
} from "./context-selection.ts";
import type { FacilityChatContext } from "@/lib/supabase/queries/facilities.ts";

const facilities: FacilityChatContext[] = [
  {
    id: "admin",
    name: "Administration Building",
    code: "ADMIN",
    category: "administrative",
    description: "Registrar and central administration offices.",
  },
  {
    id: "dmath",
    name: "Department of Mathematics",
    code: "DMATH",
    category: "academic",
    description: "Mathematics classrooms.",
    rooms: [{ roomCode: "DMath-LecR3", name: "Lecture Room 3" }],
  },
  {
    id: "da",
    name: "Department of Agronomy",
    code: "DA",
    category: "academic",
    description: "Agronomy classrooms.",
    rooms: [{ roomCode: "DA Rm-203 / SMART ROOM", name: "Smart Room" }],
  },
  {
    id: "dpss",
    name: "Department of Pest Science",
    code: "DPSS",
    category: "academic",
    description: "Pest science classrooms.",
    rooms: [{ roomCode: "DPSS-9C", name: "Room 9C" }],
  },
  {
    id: "ict",
    name: "ICT Building",
    code: "ICT",
    category: "academic",
    description: "Computer laboratories and classrooms.",
    rooms: [{ roomCode: "ICT101", name: "Computer Laboratory 1" }],
  },
  {
    id: "food",
    name: "Food Stall",
    category: "dining",
    description: "Meals, snacks, and drinks.",
  },
  {
    id: "utility",
    name: "Public Comfort Room near Gym",
    category: "utility",
    description: "Comfort room and restroom facility.",
  },
];

test("tokenizeForRetrieval expands common campus aliases", () => {
  assert.deepEqual(tokenizeForRetrieval("Saan CR near gym?").sort(), [
    "bathroom",
    "comfort",
    "cr",
    "gym",
    "gymnasium",
    "restroom",
    "sports",
    "toilet",
    "utility",
  ]);
});

test("selectFacilitiesForChatContext prioritizes room-code parent buildings", () => {
  const selected = selectFacilitiesForChatContext(facilities, "Where is ICT101?");

  assert.equal(selected[0].id, "ict");
});

test("exact real room-code shapes select only their canonical parent as strongest context", () => {
  assert.deepEqual(
    selectFacilitiesForChatContext(facilities, "Where is DMath-LecR3?").map(({ id }) => id),
    ["dmath"],
  );
  assert.deepEqual(
    selectFacilitiesForChatContext(facilities, "How do I get to DA Rm-203?").map(({ id }) => id),
    ["da"],
  );
});

test("unknown room codes keep only plausible code context and never substitute a similar room", () => {
  const selected = selectFacilitiesForChatContext(facilities, "Where is DPSS-9D?");
  assert.deepEqual(selected.map(({ id }) => id), ["dpss"]);
  assert.equal(selected[0]?.rooms?.some(({ roomCode }) => roomCode === "DPSS-9D"), false);
});

test("generic location words do not flood context and the default remains bounded", () => {
  assert.deepEqual(tokenizeForRetrieval("Find this VSU campus room building"), []);
  assert.deepEqual(selectFacilitiesForChatContext(facilities, "Find this VSU campus room building"), []);
  const many = Array.from({ length: 20 }, (_, index): FacilityChatContext => ({
    id: `food-${index}`,
    name: `Food Stall ${index}`,
    category: "dining",
    description: "Meals and snacks.",
  }));
  assert.equal(selectFacilitiesForChatContext(many, "canteen").length, 12);
});

test("selectFacilitiesForChatContext includes category matches from local terms", () => {
  const selected = selectFacilitiesForChatContext(facilities, "Asa kainan?");

  assert.equal(selected[0].id, "food");
});

test("buildRetrievalQuery includes recent user turns and summary", () => {
  assert.match(
    buildRetrievalQuery("near there?", {
      conversationHistory: [
        { role: "user", content: "Where is the gym?" },
        { role: "assistant", content: "I found it." },
      ],
      summary: "Earlier: user asked about comfort rooms.",
    }),
    /near there\?.*Where is the gym\?.*comfort rooms/
  );
});

test("selectFacilitiesForChatContext scores current query ahead of history while preserving follow-up context", () => {
  const selected = selectFacilitiesForChatContext(facilities, "Where is the canteen?", 12, {
    conversationHistory: [{ role: "user", content: "Where is DMath-LecR3?" }],
    summary: "User previously asked about Department of Mathematics and DMath-LecR3.",
  });

  assert.equal(selected[0]?.id, "food");

  const pronounFollowUp = selectFacilitiesForChatContext(facilities, "near there?", 12, {
    conversationHistory: [{ role: "user", content: "Where is DMath-LecR3?" }],
  });
  assert.equal(pronounFollowUp[0]?.id, "dmath");
});

test("multi-intent queries reserve slots for non-strong matches alongside exact landmark matches", () => {
  const campusFacilities: FacilityChatContext[] = [
    ...facilities,
    {
      id: "main-lib",
      name: "Main Library",
      code: "LIB",
      category: "library",
      description: "Central university library.",
    },
    {
      id: "cr-lib",
      name: "Public Comfort Room near Main Library",
      category: "utility",
      description: "Restroom beside the library.",
    },
  ];

  const selected = selectFacilitiesForChatContext(campusFacilities, "CR near Main Library", 12);
  const ids = selected.map(({ id }) => id);
  assert.equal(ids[0], "main-lib");
  assert.ok(ids.includes("cr-lib"), `expected cr-lib in ${ids.join(",")}`);
  assert.ok(ids.includes("utility"), `expected utility CR in ${ids.join(",")}`);

  const manyStrong: FacilityChatContext[] = [
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `lib-${idx}`,
      name: `Main Library`,
      category: "library" as const,
      description: `Wing ${idx}`,
    })),
    {
      id: "cr-only",
      name: "Public Comfort Room",
      category: "utility",
      description: "Restroom facility.",
    },
  ];
  const capped = selectFacilitiesForChatContext(manyStrong, "CR near Main Library", 6);
  assert.equal(capped.length, 6);
  assert.ok(capped.some(({ id }) => id === "cr-only"), "non-strong CR must have reserved slot");
});

test("stop words never trigger exactFacilityCode matching", () => {
  const stopCodeFacilities: FacilityChatContext[] = [
    "IT", "IS", "IN", "AT", "TO", "ON", "OR", "AS", "BY", "OF", "IF",
    "SA", "NG", "BA", "KO", "MY", "ME", "DO", "WE", "HE", "SO", "NO",
    "UP", "GO", "AN", "BE",
  ].map((code) => ({
    id: `fac-${code.toLowerCase()}`,
    name: `Office ${code}`,
    code,
    category: "office",
  }));

  assert.deepEqual(
    selectFacilitiesForChatContext(
      stopCodeFacilities,
      "Where is it in or at to on as by of if sa ng ba ko my me do we he so no up go an be?",
    ),
    [],
  );
});

test("compactFacilitiesForPrompt hoists query-matched rooms before slicing to 18", () => {
  const rooms = Array.from({ length: 24 }, (_, idx) => ({
    roomCode: `ENG-${101 + idx}`,
    name: `Engineering Room ${101 + idx}`,
  }));
  const engFacility: FacilityChatContext = {
    id: "eng",
    name: "College of Engineering",
    code: "ENG",
    category: "academic",
    rooms,
  };

  const [withQuery] = compactFacilitiesForPrompt([engFacility], "Where is ENG-123?");
  assert.equal(withQuery.rooms?.length, 18);
  assert.equal(withQuery.rooms?.[0]?.roomCode, "ENG-123");

  const [withoutQuery] = compactFacilitiesForPrompt([engFacility]);
  assert.equal(withoutQuery.rooms?.length, 18);
  assert.equal(withoutQuery.rooms?.[0]?.roomCode, "ENG-101");
});
