import { test, expect, type Page } from "@playwright/test";
import { campusPolygonStyle, compositedPixels, mobileViewport, openMap } from "./map-test-fixtures";

const baseUrl = process.env.MAP_E2E_BASE_URL;

async function firstMarker(page: Page) {
  const markers = page.locator(".leaflet-marker-icon[data-map-item-id]");
  await expect
    .poll(() => markers.count(), { timeout: 15_000 })
    .toBeGreaterThan(0);
  return markers.first();
}

async function markerCenter(page: Page, marker: ReturnType<Page["locator"]>) {
  const box = await marker.boundingBox();
  if (!box) throw new Error("marker is not visible");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("Broad map interaction smoke", () => {
  test.beforeAll(() => {
    if (!baseUrl) {
      throw new Error("MAP_E2E_BASE_URL must point to a running Broad map deployment");
    }
  });

  test("returns keyboard focus to Settings after dismissing Report a Bug", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openMap(page);

    const settings = page.getByRole("button", { name: "Settings", exact: true });
    const reportItem = page.getByRole("menuitem", { name: "Report a Bug", exact: true });
    const report = page.getByRole("dialog", { name: "Report a Bug", exact: true });

    await expect(settings).toBeEnabled();
    await settings.press("Enter");
    await reportItem.press("Enter");
    await expect(report).toBeVisible();
    await report.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
    await expect(report).toHaveCount(0);
    await expect(settings).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(reportItem).toBeVisible();
    await reportItem.press("Enter");
    await expect(report).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(report).toHaveCount(0);
    await expect(settings).toBeFocused();
  });

  test("returns keyboard focus to Settings after a mocked successful Report a Bug submission", async ({ page }) => {
    await page.addInitScript(() => {
      window.turnstile = {
        render: (_container, options) => {
          window.setTimeout(() => options.callback?.("mock-turnstile-token"), 0);
          return "mock-turnstile-widget";
        },
        remove: () => {},
        reset: () => {},
      };
    });
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.headers()["next-action"]) {
        await route.fulfill({
          status: 200,
          headers: { "content-type": "text/x-component" },
          body: '0:{"a":"$undefined"}\n1:{"success":true,"data":{"id":"mock-report"}}\n',
        });
        return;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await openMap(page);
    const settings = page.getByRole("button", { name: "Settings", exact: true });
    await settings.press("Enter");
    await page.getByRole("menuitem", { name: "Report a Bug", exact: true }).press("Enter");
    const report = page.getByRole("dialog", { name: "Report a Bug", exact: true });
    await expect(report).toBeVisible();
    await report.getByLabel("Title").fill("Keyboard focus regression");
    await report.getByLabel("Description").fill("Verify focus returns after a successful mocked submission.");
    await report.getByRole("button", { name: "Submit Report", exact: true }).press("Enter");
    await expect(report).toHaveCount(0);
    await expect(settings).toBeFocused();
  });

  for (const direction of [
    { name: "desktop to compact", from: { width: 1440, height: 900 }, to: { width: 393, height: 844 } },
    { name: "compact to desktop", from: { width: 393, height: 844 }, to: { width: 1440, height: 900 } },
  ]) {
    test(`restores Settings focus after resizing ${direction.name}`, async ({ page }) => {
      await page.setViewportSize(direction.from);
      await openMap(page);

      const settings = page.getByRole("button", { name: "Settings", exact: true });
      const reportItem = page.getByRole("menuitem", { name: "Report a Bug", exact: true });
      const report = page.getByRole("dialog", { name: "Report a Bug", exact: true });
      const focusedReport = report.and(page.locator(":focus-within"));
      const navigationTabs = page.getByRole("menuitem", { name: "Navigation tabs", exact: true });
      const tabsFor = (width: number) =>
        navigationTabs.and(
          page.locator(width <= 767 ? '[aria-expanded="false"]:not([aria-haspopup])' : '[aria-haspopup="menu"]'),
        );

      await expect(settings).toBeEnabled();
      await settings.press("Enter");
      await expect(tabsFor(direction.from.width)).toBeVisible();
      await reportItem.press("Enter");
      await expect(focusedReport).toBeVisible();
      await page.setViewportSize(direction.to);
      // The trigger is aria-hidden while the dialog is modal. Its DOM attribute
      // records the Settings component's rendered layout, not just the viewport.
      await expect(page.locator('button[aria-label="Settings"]')).toHaveAttribute(
        "data-settings-layout",
        direction.to.width <= 767 ? "compact" : "desktop",
      );
      await expect(focusedReport).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(report).toHaveCount(0);
      await expect(settings).toBeVisible();
      await expect(settings).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(reportItem).toBeVisible();
      await expect(tabsFor(direction.to.width)).toBeVisible();
      await reportItem.press("Enter");
      await expect(focusedReport).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(report).toHaveCount(0);
      await expect(settings).toBeFocused();
    });
  }

  test("keeps controls, individual dots, and map interactions working in one session", async ({ page }) => {
    await page.setViewportSize(mobileViewport);
    await openMap(page);

    await expect(page.locator(".leaflet-control-zoom-in")).toBeVisible();
    await expect(page.locator(".leaflet-control-zoom-out")).toBeVisible();
    const marker = await firstMarker(page);
    await expect(marker).toBeVisible();

    const before = await markerCenter(page, marker);
    const map = page.locator(".leaflet-container");
    const mapBox = await map.boundingBox();
    if (!mapBox) throw new Error("map is not visible");

    await page.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(mapBox.x + mapBox.width / 2 + 80, mapBox.y + mapBox.height / 2 + 24, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);

    const after = await markerCenter(page, marker);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(20);

    const beforeWheel = await markerCenter(page, marker);
    await map.hover();
    await page.mouse.wheel(0, -180);

    await expect.poll(
      async () => {
        const afterWheel = await markerCenter(page, marker);
        return Math.hypot(afterWheel.x - beforeWheel.x, afterWheel.y - beforeWheel.y);
      },
      { timeout: 3_000 },
    ).toBeGreaterThan(2);
    await expect(page.locator(".leaflet-marker-icon[data-map-item-id]").first()).toBeVisible();

    await marker.click();
    const popup = page.locator('[data-map-control="marker-popup"]');
    await expect(popup).toBeVisible();
    await expect(popup.locator('[data-map-popup-first-control="true"]')).toBeVisible();
    await expect(popup.locator('[data-map-popup-action="true"]')).toHaveCount(2);

    const markerBox = await marker.boundingBox();
    const tipBox = await page.locator(".leaflet-popup-tip").boundingBox();
    if (!markerBox || !tipBox) throw new Error("popup anchor is not visible");
    const markerX = markerBox.x + markerBox.width / 2;
    const markerY = markerBox.y + markerBox.height / 2;
    const tipX = tipBox.x + tipBox.width / 2;
    const tipY = tipBox.y + tipBox.height / 2;
    expect(Math.hypot(markerX - tipX, markerY - tipY)).toBeLessThan(120);
  });
});

test.describe("Directory filter smoke", () => {
  test("Clear filters restores the unfiltered facility count", async ({ page }) => {
    await page.goto("/directory");
    const count = page.getByText(/^Showing ([1-9]\d*) of \1 facilities$/);
    await expect(count).toBeVisible({ timeout: 15_000 });
    const baseline = await count.innerText();

    const search = page.getByRole("combobox", {
      name: "Search buildings or facilities",
      exact: true,
    });
    await page.goto("/directory?category=academic");
    await expect(page.getByRole("region", { name: "Academic", exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Filter directory categories: 1 selected", exact: true }),
    ).toBeVisible();
    const restrictedCount = page.getByText(/^Showing [1-9]\d* of [1-9]\d* facilities$/);
    await expect(restrictedCount).toBeVisible();
    await expect(restrictedCount).not.toHaveText(baseline);

    const noMatch = "zzzxxyy-no-campus-match";
    await search.fill(noMatch);
    await expect(page.getByText("No facilities match your filters.", { exact: true })).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(noMatch);
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();

    const expectReset = async () => {
      await expect(search).toHaveValue("");
      await expect(
        page.getByRole("button", { name: "Filter directory categories: All categories", exact: true }),
      ).toBeVisible();
      await expect(count).toHaveText(baseline);
      await expect.poll(() => {
        const params = new URL(page.url()).searchParams;
        return { query: params.has("q"), category: params.has("category") };
      }).toEqual({ query: false, category: false });
    };
    await expectReset();
    await page.reload();
    await expectReset();

    await page.getByRole("button", {
      name: "Filter directory categories: All categories",
      exact: true,
    }).click();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.getByRole("button", {
      name: "Filter directory categories: No categories",
      exact: true,
    })).toBeVisible();
    await expect(page.getByText("No facilities found.", { exact: true })).toBeVisible();
  });
});

test.describe("MapLibre vector rendering smoke", () => {
  test.use({ serviceWorkers: "block", viewport: mobileViewport });

  test("draws a worker-processed feature from the Vector basemap style", async ({ page, context }) => {
    if (!baseUrl) throw new Error("MAP_E2E_BASE_URL must point to a running map build");
    const appOrigin = new URL(baseUrl).origin;

    // A fresh visitor starts on Satellite. Seed only the app's saved map preference.
    await context.addInitScript((origin) => {
      if (window.location.origin === origin) localStorage.setItem("vsu-map-style", "vector");
    }, appOrigin);
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === appOrigin) return route.continue(); // Real app chunks and worker.
      if (
        url.origin === "https://tiles.openfreemap.org" &&
        ["/styles/liberty", "/styles/dark"].includes(url.pathname)
      ) {
        return route.fulfill({
          json: campusPolygonStyle,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      // Keep external provider traffic out of this browser test.
      return route.abort();
    });

    await openMap(page);
    await expect.poll(() => compositedPixels(page, [253, 0, 249]), {
      timeout: 15_000,
      intervals: [250, 500, 750],
      message: "MapLibre should paint the fixture polygon in a WebGL2-capable browser",
    }).toBeGreaterThan(400);
  });
});

test.describe("MapLibre raster fallback smoke", () => {
  test.use({ serviceWorkers: "block", viewport: mobileViewport });

  const cases = [
    { theme: "light", denyAllWebGL2: true, attribution: "OpenStreetMap",
      tiles: /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/ },
    { theme: "dark", denyAllWebGL2: false, attribution: "CARTO",
      tiles: /^https:\/\/[a-d]\.basemaps\.cartocdn\.com\/dark_all\/\d+\/\d+\/\d+(?:@2x)?\.png$/ },
  ] as const;

  for (const { theme, denyAllWebGL2, attribution, tiles } of cases) {
    test(`draws the ${theme} raster basemap when renderer initialization fails`, async ({ page, context }) => {
      if (!baseUrl) throw new Error("MAP_E2E_BASE_URL must point to a running map build");
      const appOrigin = new URL(baseUrl).origin;
      await context.addInitScript(({ origin, theme, denyAllWebGL2 }) => {
        if (window.location.origin !== origin) return;
        localStorage.setItem("vsu-map-style", "vector");
        localStorage.setItem("theme", theme);
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          kind: string,
          ...options: unknown[]
        ) {
          // Deny either all WebGL2 or only the renderer's required stencil buffer.
          const attributes = options[0] as WebGLContextAttributes | undefined;
          if (kind === "webgl2" && (denyAllWebGL2 || attributes?.stencil)) return null;
          return Reflect.apply(getContext, this, [kind, ...options]);
        } as typeof getContext;
      }, { origin: appOrigin, theme, denyAllWebGL2 });

      const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMUea3GQApgIkn1qIZRDUNKAwCzMQFF9XckQQAAAABJRU5ErkJggg==", "base64");
      await context.route("**/*", (route) => {
        const url = route.request().url();
        if (new URL(url).origin === appOrigin) return route.continue();
        if (!tiles.test(url)) return route.abort();
        return route.fulfill({
          contentType: "image/png",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: tile,
        });
      });

      await openMap(page);
      await expect.poll(() => compositedPixels(page, [20, 235, 38]), {
        timeout: 15_000,
        message: "The raster fixture should be visible in the map",
      }).toBeGreaterThan(400);
      const map = page.locator(".leaflet-container");
      await expect(map.locator(".leaflet-gl-layer")).toHaveCount(0);
      await expect(map.locator(".leaflet-control-attribution")
        .getByRole("link", { name: attribution, exact: true })).toBeVisible();
      await expect(map.getByRole("button", { name: "Zoom in", exact: true })).toBeEnabled();
    });
  }
});


test.describe("MapLibre initial style failure smoke", () => {
  test.use({ serviceWorkers: "block", viewport: mobileViewport });

  const cases = [
    { theme: "light", stylePath: "/styles/liberty", attribution: "OpenStreetMap",
      tiles: /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/ },
    { theme: "dark", stylePath: "/styles/dark", attribution: "CARTO",
      tiles: /^https:\/\/[a-d]\.basemaps\.cartocdn\.com\/dark_all\/\d+\/\d+\/\d+(?:@2x)?\.png$/ },
  ] as const;

  for (const { theme, stylePath, attribution, tiles } of cases) {
    test(`falls back to the ${theme} raster basemap when the initial vector style fails`, async ({ page, context }) => {
      if (!baseUrl) throw new Error("MAP_E2E_BASE_URL must point to a running map build");
      const appOrigin = new URL(baseUrl).origin;
      await context.addInitScript(({ origin, theme }) => {
        if (window.location.origin !== origin) return;
        localStorage.setItem("vsu-map-style", "vector");
        localStorage.setItem("theme", theme);
      }, { origin: appOrigin, theme });

      const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMUea3GQApgIkn1qIZRDUNKAwCzMQFF9XckQQAAAABJRU5ErkJggg==", "base64");
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === appOrigin) return route.continue();
        if (url.origin === "https://tiles.openfreemap.org" && url.pathname === stylePath) {
          // The provider is down for the style document itself, not for a tile.
          return route.fulfill({
            status: 503,
            headers: { "Access-Control-Allow-Origin": "*" },
            body: "style unavailable",
          });
        }
        if (url.pathname.startsWith("/rest/v1/")) {
          // Map rendering does not depend on seeded campus data. Answer the
          // PostgREST reads so an unseeded deployment does not cover the map
          // with its "Unable to load map data" notice.
          if (route.request().method() === "OPTIONS") {
            return route.fulfill({
              status: 204,
              headers: {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
              },
            });
          }
          return route.fulfill({
            json: [],
            headers: { "Access-Control-Allow-Origin": "*" },
          });
        }
        if (!tiles.test(url.toString())) return route.abort();
        return route.fulfill({
          contentType: "image/png",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: tile,
        });
      });

      await openMap(page);
      await expect.poll(() => compositedPixels(page, [20, 235, 38]), {
        timeout: 15_000,
        message: "A failed initial vector style should hand the map to the raster basemap",
      }).toBeGreaterThan(400);
      const map = page.locator(".leaflet-container");
      await expect(map.locator(".leaflet-gl-layer")).toHaveCount(0);
      await expect(map.locator(".leaflet-control-attribution")
        .getByRole("link", { name: attribution, exact: true })).toBeVisible();
      await expect(map.getByRole("button", { name: "Zoom in", exact: true })).toBeEnabled();
    });
  }
});

test.describe("MapLibre late tile failure smoke", () => {
  test.use({ serviceWorkers: "block", viewport: mobileViewport });

  test("keeps the vector basemap when only a vector tile fails after the style loads", async ({ page, context }) => {
    if (!baseUrl) throw new Error("MAP_E2E_BASE_URL must point to a running map build");
    const appOrigin = new URL(baseUrl).origin;

    const fixtureStyle = {
      version: 8,
      sources: {
        openmaptiles: {
          type: "vector",
          tiles: ["https://tiles.openfreemap.org/fixture/{z}/{x}/{y}.pbf"],
          minzoom: 0,
          maxzoom: 22,
        },
      },
      layers: [
        {
          id: "smoke-campus-background",
          type: "background",
          paint: { "background-color": "#fd00f9" },
        },
      ],
    };

    await context.addInitScript((origin) => {
      if (window.location.origin === origin) localStorage.setItem("vsu-map-style", "vector");
    }, appOrigin);
    const rasterRequests: string[] = [];
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === appOrigin) return route.continue();
      if (
        url.origin === "https://tiles.openfreemap.org" &&
        ["/styles/liberty", "/styles/dark"].includes(url.pathname)
      ) {
        return route.fulfill({
          json: fixtureStyle,
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      if (url.origin === "https://tiles.openfreemap.org") {
        // Style JSON loads fine; every vector tile in it fails.
        return route.fulfill({
          status: 503,
          headers: { "Access-Control-Allow-Origin": "*" },
          body: "tile unavailable",
        });
      }
        if (url.pathname.startsWith("/rest/v1/")) {
          // Map rendering does not depend on seeded campus data. Answer the
          // PostgREST reads so an unseeded deployment does not cover the map
          // with its "Unable to load map data" notice.
          if (route.request().method() === "OPTIONS") {
            return route.fulfill({
              status: 204,
              headers: {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
              },
            });
          }
          return route.fulfill({
            json: [],
            headers: { "Access-Control-Allow-Origin": "*" },
          });
        }
      if (/(^|\.)(tile\.openstreetmap\.org|basemaps\.cartocdn\.com)$/.test(url.hostname)) {
        rasterRequests.push(url.toString());
      }
      return route.abort();
    });

    await openMap(page);
    await expect.poll(() => compositedPixels(page, [253, 0, 249]), {
      timeout: 15_000,
      message: "The vector style should render even while its tiles fail",
    }).toBeGreaterThan(400);
    const map = page.locator(".leaflet-container");
    await expect(map.locator(".leaflet-gl-layer")).toHaveCount(1);
    await expect(map.locator(".leaflet-control-attribution")
      .getByRole("link", { name: "OpenFreeMap", exact: true })).toBeVisible();
    // Let the failing tile requests surface before asserting the map stayed put.
    await page.waitForTimeout(2_000);
    await expect(map.locator(".leaflet-gl-layer")).toHaveCount(1);
    expect(rasterRequests).toEqual([]);
  });
});
