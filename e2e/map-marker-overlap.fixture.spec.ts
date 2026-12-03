import { expect, test, type Page } from "@playwright/test";

const building = "Fixture Building";
const statue = "Fixture Statue";
const names = [building + " (ADMIN)", statue] as const;
// Synthetic coordinates produce the observed 16x9 CSS-pixel separation at
// zoom 16, without copying live rows or making requests to a real database.
const facilities = [
  {
    id: "fixture-admin", code: "ADMIN", name: building, slug: "fixture-building",
    category: "administrative", latitude: 10.74470, longitude: 124.79228, has_rooms: false,
  },
  {
    id: "fixture-statue", code: null, name: statue, slug: "fixture-statue",
    category: "landmark", latitude: 10.74451, longitude: 124.79194, has_rooms: false,
  },
];

async function openMap(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/rest/v1/")) {
      return route.fulfill({ json: url.pathname === "/rest/v1/facilities" ? facilities : [] });
    }
    return route.continue();
  });
  await page.goto("/");
  const markers = names.map((name) => page.getByRole("button", { name, exact: true }));
  for (const marker of markers) await expect(marker).toBeVisible({ timeout: 25_000 });
  const [a, b] = await Promise.all(markers.map((marker) => marker.boundingBox()));
  if (!a || !b) throw new Error("Both map pins must have rendered bounds");
  expect(Math.abs(a.x - b.x)).toBe(16);
  expect(Math.abs(a.y - b.y)).toBe(9);
  expect([a.width, a.height, b.width, b.height]).toEqual([42, 46, 42, 46]);
  const point = { x: Math.round(a.x + a.width / 2), y: Math.round(a.y + a.height / 2) };
  return {
    markers, point,
    chooser: page.getByRole("dialog", { name: "Choose a map location" }),
    popup: page.locator('[data-map-control="marker-popup"]'),
  };
}

for (const touch of [false, true]) {
  test.describe(touch ? "touch with mobile viewport" : "desktop mouse", () => {
    test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1363, height: 936 } });
    for (const [i, expected] of [building, statue].entries()) {
      test("overlapping pins let the user choose " + expected, async ({ page, baseURL }) => {
        const { point, chooser, popup } = await openMap(page, baseURL!);
        if (touch) await page.touchscreen.tap(point.x, point.y);
        else await page.mouse.click(point.x, point.y);
        await expect(chooser).toBeVisible();
        await expect(popup).toHaveCount(0);
        for (const name of names) await expect(chooser.getByRole("button", { name, exact: true })).toBeVisible();
        const option = chooser.getByRole("button", { name: names[i], exact: true });
        if (touch) await option.tap(); else await option.click();
        await expect(chooser).toBeHidden();
        await expect(popup).toHaveCount(1);
        await expect(popup.getByRole("heading")).toHaveText(expected);
      });
    }
  });
}

test("Escape returns focus without selecting; keyboard activation stays direct", async ({ page, baseURL }) => {
  const { markers, point, chooser, popup } = await openMap(page, baseURL!);
  await page.mouse.click(point.x, point.y);
  await expect(chooser).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser).toBeHidden();
  await expect(popup).toHaveCount(0);
  await expect(markers[1]).toBeFocused();
  await markers[0].press("Enter");
  await expect(chooser).toBeHidden();
  await expect(popup.getByRole("heading")).toHaveText(building);
});

test("keyboard confirmation assigns focus to the chosen marker", async ({ page, baseURL }) => {
  const { markers, point, chooser, popup } = await openMap(page, baseURL!);
  await page.mouse.click(point.x, point.y);
  await chooser.getByRole("button", { name: names[0], exact: true }).press("Enter");
  await expect(chooser).toBeHidden();
  await expect(popup.getByRole("heading")).toHaveText(building);
  await expect(markers[0]).toBeFocused();
});

test.describe("existing selection", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 1363, height: 936 } });

  test("the selected pin cannot hide its neighbor after zooming back", async ({ page, baseURL }) => {
    const { markers, point, chooser, popup } = await openMap(page, baseURL!);
    await page.mouse.click(point.x, point.y);
    await chooser.getByRole("button", { name: names[1], exact: true }).click();
    await expect(popup.getByRole("heading")).toHaveText(statue);

    const horizontalGap = async () => {
      const [a, b] = await Promise.all(markers.map((marker) => marker.boundingBox()));
      return a && b ? Math.abs(a.x - b.x) : null;
    };
    const zoomOut = page.getByRole("button", { name: "Zoom out", exact: true });
    await expect.poll(horizontalGap).toBeGreaterThan(42);
    // The visible zoom control moves by 0.25, from zoom 19 back to 16.
    for (let n = 0; n < 12; n++) {
      const before = await horizontalGap();
      if (before === 16) break;
      await zoomOut.click();
      await expect.poll(horizontalGap).not.toBe(before);
    }
    await expect.poll(horizontalGap).toBe(16);

    const a = await markers[0].boundingBox();
    if (!a) throw new Error("The building marker must remain visible after zooming back");
    await page.mouse.click(Math.round(a.x + a.width / 2), Math.round(a.y + a.height / 2));
    await expect(chooser).toBeVisible();
    await chooser.getByRole("button", { name: names[0], exact: true }).click();
    await expect(popup).toHaveCount(1);
    await expect(popup.getByRole("heading")).toHaveText(building);
  });
});
