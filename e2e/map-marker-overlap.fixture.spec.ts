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
  const pins = facilities.map(({ id }) => page.locator(`.leaflet-marker-icon[data-map-item-id="${id}"]`));
  const [a, b] = await Promise.all(pins.map((pin) => pin.boundingBox()));
  if (!a || !b) throw new Error("Both map pins must have rendered bounds");
  expect(Math.abs(a.x - b.x)).toBe(16);
  expect(Math.abs(a.y - b.y)).toBe(9);
  expect([a.width, a.height, b.width, b.height]).toEqual([42, 46, 42, 46]);
  const point = { x: Math.round(a.x + a.width / 2), y: Math.round(a.y + a.height / 2) };
  return {
    markers, pins, point,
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
  await expect(popup.getByRole("button", { name: "Close Fixture Building (ADMIN) popup" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".leaflet-popup")).toHaveCount(0);
  await expect(markers[0]).toBeFocused();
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
  test.use({ viewport: { width: 1363, height: 936 } });

  for (const reopenSelected of [false, true]) {
    test(reopenSelected ? "the chosen selected pin reopens via a neighbor" : "a selected but closed pin cannot reopen before its neighbor is chosen", async ({ page, baseURL }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const { pins, point, chooser, popup } = await openMap(page, baseURL!);
      await page.mouse.click(point.x, point.y);
      await chooser.getByRole("button", { name: names[1], exact: true }).click();
      await expect(popup.getByRole("heading")).toHaveText(statue);

      await popup.getByRole("button", { name: "Details", exact: true }).click();
      const details = page.getByRole("dialog", { name: statue, exact: true });
      await expect(details).toBeVisible();
      await details.getByRole("button", { name: "Close", exact: true }).click();
      await expect(details).toBeHidden();
      await expect(popup).toHaveCount(0);
      const statueInterceptsBuilding = () => pins[0].evaluate((building, statueName) => {
        const b = building.getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
          ?.closest(".leaflet-marker-icon");
        return hit?.getAttribute("title") === statueName;
      }, names[1]);
      // Selection can move the camera. Drive the visible map back to overlap
      // only when needed; the required precondition is the measured hit target.
      if (!await statueInterceptsBuilding()) {
        const mapBox = await page.locator(".leaflet-container").boundingBox();
        if (!mapBox) throw new Error("The map viewport must remain visible");
        await page.mouse.move(mapBox.x + mapBox.width * 0.25, mapBox.y + mapBox.height / 2);
        await page.mouse.wheel(0, 625);
      }
      await expect.poll(statueInterceptsBuilding).toBe(true);

      const a = await pins[0].boundingBox();
      if (!a) throw new Error("The building marker must remain visible after zooming back");
      await page.mouse.click(Math.round(a.x + a.width / 2), Math.round(a.y + a.height / 2));
      await expect(chooser).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(chooser).toBeHidden();
      await expect(page.locator(".leaflet-popup")).toHaveCount(0);
      const x = Math.round(a.x + a.width * (reopenSelected ? 0.9 : 0.5));
      const y = Math.round(a.y + a.height / 2);
      const hitId = await page.evaluate(({ x, y }) =>
        document.elementFromPoint(x, y)?.closest<HTMLElement>(".leaflet-marker-icon")?.dataset.mapItemId, { x, y });
      expect(hitId).toBe(reopenSelected ? facilities[0].id : facilities[1].id);
      await page.mouse.click(x, y);
      await chooser.getByRole("button", { name: names[reopenSelected ? 1 : 0], exact: true }).click();
      await expect(popup).toHaveCount(1);
      await expect(popup.getByRole("heading")).toHaveText(reopenSelected ? statue : building);
    });
  }
});

test("high-zoom labels do not make transparent marker regions clickable", async ({ page, baseURL }) => {
  const { pins, point, chooser, popup } = await openMap(page, baseURL!);
  // Zoom around the pinned locations so both stay in the fixture viewport.
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -625);
  for (const pin of pins) await expect(pin).toHaveClass(/vsu-pin-container/);
  const svg = pins[0].locator(".vsu-pin-with-label > svg");
  await expect(svg).toBeVisible();
  await svg.click();
  await expect(chooser).toBeHidden();
  await expect(popup.getByRole("heading")).toHaveText(building);
});

for (const [i, expected] of [building, statue].entries()) {
  test("Tab reaches " + expected + " with visible focus and the background closes its popup", async ({ page, baseURL }) => {
    const { markers, chooser, popup } = await openMap(page, baseURL!);
    const marker = markers[i];
    for (let step = 0; step < 35; step++) {
      await page.keyboard.press("Tab");
      if (await marker.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(marker).toBeFocused();
    expect(await marker.evaluate((element) => {
      const style = getComputedStyle(element);
      return element.matches(":focus-visible") && (
        (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== "none"
      );
    })).toBe(true);
    await page.keyboard.press(i === 0 ? "Enter" : "Space");
    await expect(chooser).toBeHidden();
    await expect(popup.getByRole("heading")).toHaveText(expected);
    const map = await page.locator(".leaflet-container").boundingBox();
    if (!map) throw new Error("Expected visible map");
    const point = { x: Math.round(map.x + map.width * 0.25), y: Math.round(map.y + map.height * 0.65) };
    expect(await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit?.closest(".leaflet-container")) &&
        !hit?.closest(".leaflet-marker-icon,.leaflet-popup,.leaflet-control,[data-map-control]");
    }, point)).toBe(true);
    await page.mouse.click(point.x, point.y);
    await expect(page.locator(".leaflet-popup")).toHaveCount(0);
  });
}
