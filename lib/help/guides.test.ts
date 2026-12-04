import assert from "node:assert/strict";
import test from "node:test";
import { GENERAL_GUIDE, getGuideForPath, getTourRouteKey } from "./guides";

test("dedicated help guides and tour keys exist for schedule and new admin routes", () => {
  const expectedRoutes = [
    { path: "/schedule", titleMatch: /Schedule/i, audience: "student" },
    { path: "/admin/chat-ops", titleMatch: /Chat Operations/i, audience: "admin" },
    { path: "/admin/notifications", titleMatch: /Notifications/i, audience: "admin" },
    { path: "/admin/logs", titleMatch: /Logs/i, audience: "admin" },
  ] as const;

  for (const route of expectedRoutes) {
    const guide = getGuideForPath(route.path);
    assert.notEqual(guide, GENERAL_GUIDE, `${route.path} should have a dedicated guide`);
    assert.equal(guide.audience, route.audience);
    assert.match(guide.title, route.titleMatch);
    assert.ok(guide.sections.length > 0, `${route.path} should have guide sections`);
    assert.ok(
      guide.tourSteps && guide.tourSteps.length > 0,
      `${route.path} should have interactive tour steps`,
    );
    assert.equal(getTourRouteKey(route.path), route.path);
  }
});

test("GENERAL_GUIDE describes Schedule and optional Boarding and Events tabs", () => {
  const fullText = [
    GENERAL_GUIDE.intro,
    ...GENERAL_GUIDE.sections.flatMap((section) => [
      section.heading,
      section.body ?? "",
      ...(section.steps ?? []),
      ...(section.tips ?? []),
    ]),
  ].join(" ");

  assert.match(fullText, /\bSchedule\b/);
  assert.match(fullText, /optional/i);
  assert.match(fullText, /Boarding/i);
  assert.match(fullText, /Events/i);
});
