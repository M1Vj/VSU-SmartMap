import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { STARTER_PROMPTS, SUGGESTED_QUESTIONS } from "../../lib/constants/chat.ts";
import { ChatBoardingHouseCard } from "./chat-boarding-house-card.tsx";
import { ChatEventCard, formatChatEventTime } from "./chat-event-card.tsx";
import { ChatEventCards } from "./chat-event-cards.tsx";
import { ChatHeader, formatChatExportMarkdown } from "./chat-header.tsx";
import { ChatInput } from "./chat-input.tsx";
import { ChatMessage, getFollowUpChips } from "./chat-message.tsx";
import { isViewportNearBottom } from "./chat-view.tsx";
import { SuggestionChips } from "./suggestion-chips.tsx";

test("ChatEventCards avoids CSP-violating style jsx and uses no-scrollbar", async () => {
  const source = await readFile(new URL("./chat-event-cards.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<style\s+jsx/);
  assert.match(source, /\bno-scrollbar\b/);

  const markup = renderToStaticMarkup(
    createElement(ChatEventCards, {
      events: [
        {
          eventId: "evt-1",
          title: "VSU Anniversary",
          startTime: "2026-04-27T01:00:00.000Z",
          endTime: "2026-04-27T04:00:00.000Z",
          locationId: "upper-oval",
          locationText: "Upper Oval",
          category: "cultural",
        },
      ],
    }),
  );
  assert.match(markup, /\bno-scrollbar\b/);
  assert.doesNotMatch(markup, /<style\b/);
});

test("formatChatEventTime formats in Asia/Manila and guards invalid dates", () => {
  // 2026-04-10T16:30:00Z is 2026-04-11 00:30 AM in Asia/Manila
  const now = new Date("2026-04-10T16:30:00.000Z");

  assert.equal(
    formatChatEventTime("2026-04-11T01:00:00.000Z", "2026-04-11T03:30:00.000Z", now),
    "Today, 9:00 AM - 11:30 AM",
  );
  assert.equal(
    formatChatEventTime("2026-04-12T06:00:00.000Z", "2026-04-12T08:00:00.000Z", now),
    "Tomorrow, 2:00 PM - 4:00 PM",
  );
  assert.equal(
    formatChatEventTime("2026-04-20T00:00:00.000Z", "2026-04-20T02:00:00.000Z", now),
    "Apr 20, 8:00 AM - 10:00 AM",
  );
  assert.equal(formatChatEventTime("not-a-date", "2026-04-20T02:00:00.000Z", now), "Schedule TBA");
  assert.equal(
    formatChatEventTime("2026-04-11T01:00:00.000Z", "bad-end", now),
    "Today, 9:00 AM",
  );
});

test("ChatEventCard renders shrink-0, View Event link, and optional View on Map link", () => {
  const withLocation = renderToStaticMarkup(
    createElement(ChatEventCard, {
      event: {
        eventId: "evt-1",
        title: "CET Tech Fair",
        startTime: "2026-04-27T01:00:00.000Z",
        endTime: "2026-04-27T04:00:00.000Z",
        locationId: "fac-cet",
        locationText: "CET Building",
        category: "academic",
      },
    }),
  );

  assert.match(withLocation, /\bshrink-0\b/);
  assert.match(withLocation, /href="\/events\?q=CET%20Tech%20Fair"/);
  assert.match(withLocation, />View Event</);
  assert.match(withLocation, /href="\/\?facility=fac-cet"/);
  assert.match(withLocation, />View on Map</);

  const withoutLocation = renderToStaticMarkup(
    createElement(ChatEventCard, {
      event: {
        eventId: "evt-2",
        title: "Online Orientation",
        startTime: "2026-04-27T01:00:00.000Z",
        endTime: "2026-04-27T04:00:00.000Z",
        category: "other",
      },
    }),
  );

  assert.match(withoutLocation, />View Event</);
  assert.doesNotMatch(withoutLocation, />View on Map</);
});

test("ChatBoardingHouseCard renders shrink-0, View Details, and View on Map links", () => {
  const markup = renderToStaticMarkup(
    createElement(ChatBoardingHouseCard, {
      boardingHouse: {
        listingId: "bh-42",
        name: "Pangasugan Dorm",
        slug: "pangasugan-dorm",
        priceMin: 2000,
        priceMax: 2800,
        availableSlots: 3,
        walkingMinutesToCampusGate: 7,
      },
    }),
  );

  assert.match(markup, /\bshrink-0\b/);
  assert.match(markup, /href="\/boarding-houses\/pangasugan-dorm"/);
  assert.match(markup, />View Details</);
  assert.match(markup, /href="\/\?boarding=1&amp;boardingHouse=bh-42"/);
  assert.match(markup, />View on Map</);
});

test("ChatFacilityCard wires explicit Navigate, View on Map, and More Info actions", async () => {
  const source = await readFile(new URL("./chat-facility-card.tsx", import.meta.url), "utf8");
  assert.match(source, /startFacilityNavigation\(facility\)/);
  assert.match(source, /createFacilitySelectionRequest\(facility\)/);
  assert.match(source, /Navigate/);
  assert.match(source, /View on Map/);
  assert.match(source, /More Info/);
  assert.match(source, /\bshrink-0\b/);
});

test("ChatMessage wraps long tokens, renders copy action, and deduplicates follow-up chips", () => {
  assert.deepEqual(
    getFollowUpChips({
      followUp: "Show food stalls?",
      followUps: ["Where is CET?", "show food stalls?", "Library hours?"],
    }),
    ["Where is CET?", "show food stalls?", "Library hours?"],
  );

  const userMarkup = renderToStaticMarkup(
    createElement(ChatMessage, {
      message: {
        id: "u1",
        role: "user",
        content: "https://example.com/very-long-unbreakable-token-without-spaces",
        timestamp: new Date("2026-04-10T00:00:00.000Z"),
      },
    }),
  );
  assert.match(userMarkup, /\[overflow-wrap:anywhere\]/);
  assert.doesNotMatch(userMarkup, /aria-label="Copy answer"/);

  const assistantMarkup = renderToStaticMarkup(
    createElement(ChatMessage, {
      message: {
        id: "a1",
        role: "assistant",
        content: "CET is near the main road.",
        timestamp: new Date("2026-04-10T00:00:00.000Z"),
        followUp: "Show nearby food stalls?",
        followUps: ["Where is the Registrar?", "Show nearby food stalls?"],
      },
      onFollowUp: () => {},
    }),
  );
  assert.match(assistantMarkup, /aria-label="Copy answer"/);
  assert.match(assistantMarkup, />Where is the Registrar\?</);
  assert.match(assistantMarkup, />Show nearby food stalls\?</);
  assert.equal(assistantMarkup.match(/Show nearby food stalls\?/g)?.length, 1);
});

test("ChatHeader exports clean Markdown and requires confirmation before clear", async () => {
  const markdown = formatChatExportMarkdown(
    [
      {
        id: "1",
        role: "user",
        content: "Where is CET?",
        timestamp: new Date("2026-04-10T01:00:00.000Z"),
      },
      {
        id: "2",
        role: "assistant",
        content: "CET is along the main campus avenue.",
        timestamp: new Date("2026-04-10T01:00:05.000Z"),
      },
    ],
    new Date("2026-04-10T02:00:00.000Z"),
  );

  assert.match(markdown, /^# VSU SmartMap Campus Assistant Chat/);
  assert.match(markdown, /## You \(2026-04-10T01:00:00\.000Z\)\n\nWhere is CET\?/);
  assert.match(
    markdown,
    /## Campus Assistant \(2026-04-10T01:00:05\.000Z\)\n\nCET is along the main campus avenue\./,
  );

  const markup = renderToStaticMarkup(
    createElement(ChatHeader, {
      onClear: () => {},
      hasMessages: true,
      messages: [
        {
          id: "1",
          role: "user",
          content: "Hi",
          timestamp: new Date("2026-04-10T01:00:00.000Z"),
        },
      ],
    }),
  );
  assert.match(markup, /aria-label="Export chat as Markdown"/);
  assert.match(markup, /Clear chat/);

  const source = await readFile(new URL("./chat-header.tsx", import.meta.url), "utf8");
  assert.match(source, /confirmingClear/);
  assert.match(source, /Confirm clear/);
});

test("ChatInput supports enterKeyHint, IME composition guard, and Stop generating control", async () => {
  const source = await readFile(new URL("./chat-input.tsx", import.meta.url), "utf8");
  assert.match(source, /!e\.nativeEvent\.isComposing/);
  assert.match(source, /enterKeyHint="send"/);

  const loadingMarkup = renderToStaticMarkup(
    createElement(ChatInput, {
      onSubmit: () => {},
      onStop: () => {},
      isLoading: true,
    }),
  );
  assert.match(loadingMarkup, /aria-label="Stop generating"/);
  assert.doesNotMatch(loadingMarkup, /Send message/);

  const idleMarkup = renderToStaticMarkup(
    createElement(ChatInput, {
      onSubmit: () => {},
      onStop: () => {},
      isLoading: false,
    }),
  );
  assert.match(idleMarkup, /Send message/);
  assert.doesNotMatch(idleMarkup, /Stop generating/);
});

test("Starter prompts deduplicate CET and surface 6 categorized prompts", () => {
  const cetQuestions = SUGGESTED_QUESTIONS.filter((q) => /\bCET\b/i.test(q));
  assert.equal(cetQuestions.length, 1);

  assert.equal(STARTER_PROMPTS.length, 6);
  const categories = new Set(STARTER_PROMPTS.map((p) => p.category));
  for (const expected of ["Locations", "Rooms", "Dining & CR", "Events", "Boarding Houses"]) {
    assert.ok(categories.has(expected), `Missing category ${expected}`);
  }

  const markup = renderToStaticMarkup(
    createElement(SuggestionChips, { onSelect: () => {} }),
  );
  assert.equal(markup.match(/<button\b/g)?.length, 6);
  for (const prompt of STARTER_PROMPTS) {
    const escapedCategory = prompt.category.replace(/&/g, "&amp;");
    assert.ok(markup.includes(escapedCategory), prompt.category);
  }
});

test("ChatView near-bottom helper, online cache reset, and prop wiring", async () => {
  assert.equal(
    isViewportNearBottom({ scrollHeight: 1000, scrollTop: 550, clientHeight: 400 }),
    true,
  );
  assert.equal(
    isViewportNearBottom({ scrollHeight: 1000, scrollTop: 200, clientHeight: 400 }),
    false,
  );

  const source = await readFile(new URL("./chat-view.tsx", import.meta.url), "utf8");
  assert.match(source, /__VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__\s*=\s*false/);
  assert.match(source, /isInitialized:\s*isLimitInitialized/);
  assert.match(source, /onStop=\{stopGeneration\}/);
  assert.match(source, /onFollowUp=\{handleSendMessage\}/);
  assert.match(source, /Jump to latest/);
});
