import { errors, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { campusPolygonStyle, compositedPixels, mobileViewport, openMap } from "./map-test-fixtures";

test.use({ serviceWorkers: "block", viewport: mobileViewport, colorScheme: "light" });

const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMUea3GQApgIkn1qIZRDUNKAwCzMQFF9XckQQAAAABJRU5ErkJggg==", "base64");
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

function isVectorStyle(url: URL) {
  return url.origin === "https://tiles.openfreemap.org" &&
    ["/styles/liberty", "/styles/dark"].includes(url.pathname);
}

async function mockMap(context: BrowserContext, page: Page, denyWebGL = false) {
  const baseUrl = process.env.MAP_E2E_BASE_URL;
  if (!baseUrl) throw new Error("MAP_E2E_BASE_URL must point to a running map build");
  const origin = new URL(baseUrl).origin;
  await context.addInitScript(({ origin, denyWebGL }) => {
    if (location.origin !== origin) return;
    if (!localStorage.getItem("vsu-map-style")) localStorage.setItem("vsu-map-style", "vector");
    Reflect.set(window, "smartMapTestDocument", crypto.randomUUID());
    if (!denyWebGL) return;

    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement, kind: string, ...args: unknown[]
    ) {
      if (kind === "webgl2") {
        const attempts = Number(Reflect.get(window, "smartMapTestWebglAttempts") ?? 0);
        Reflect.set(window, "smartMapTestWebglAttempts", attempts + 1);
        return null;
      }
      return Reflect.apply(getContext, this, [kind, ...args]);
    } as typeof getContext;
  }, { origin, denyWebGL });

  let styleAvailable = false;
  const styleRequests: string[] = [];
  const styleStatuses: number[] = [];
  page.on("request", (request) => {
    if (isVectorStyle(new URL(request.url()))) styleRequests.push(request.url());
  });
  page.on("response", (response) => {
    if (isVectorStyle(new URL(response.url()))) styleStatuses.push(response.status());
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (isVectorStyle(url)) {
      return styleAvailable
        ? route.fulfill({ status: 200, json: campusPolygonStyle, headers: corsHeaders })
        : route.fulfill({ status: 503, body: "style unavailable", headers: corsHeaders });
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      if (route.request().method() === "OPTIONS") {
        return route.fulfill({
          status: 204,
          headers: {
            ...corsHeaders,
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "GET,OPTIONS",
          },
        });
      }
      return route.fulfill({ json: [], headers: corsHeaders });
    }
    if (["tile.openstreetmap.org", "server.arcgisonline.com"].includes(url.hostname)) {
      return route.fulfill({ contentType: "image/png", headers: corsHeaders, body: tile });
    }
    return route.abort();
  });
  return {
    styleRequests,
    styleStatuses,
    restoreStyle: () => { styleAvailable = true; },
  };
}

function attribution(page: Page, name: string) {
  return page.locator(".leaflet-control-attribution").getByRole("link", { name, exact: true });
}

async function expectRaster(page: Page) {
  await expect.poll(() => compositedPixels(page, [20, 235, 38]), { timeout: 10_000 })
    .toBeGreaterThan(400);
  await expect(attribution(page, "OpenStreetMap")).toBeVisible();
  await expect(page.locator(".leaflet-gl-layer")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toBeEnabled();
}

async function expectVector(page: Page) {
  await expect.poll(() => compositedPixels(page, [253, 0, 249]), { timeout: 10_000 })
    .toBeGreaterThan(400);
  await expect(attribution(page, "OpenFreeMap")).toBeVisible();
}

async function selectMapStyle(page: Page, style: "Satellite" | "Vector") {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name: "Map Style" }).press("ArrowRight");
  await page.getByRole("menuitemradio", { name: style, exact: true }).click();
}

async function reselectVector(page: Page) {
  await selectMapStyle(page, "Satellite");
  await expect(attribution(page, "Esri")).toBeVisible();
  await selectMapStyle(page, "Vector");
}

test("recovers the Vector basemap in the same document after an initial style 503", async ({ context, page }) => {
  const { styleRequests, styleStatuses, restoreStyle } = await mockMap(context, page);
  await openMap(page);
  await expectRaster(page);
  expect(styleRequests).toHaveLength(1);
  expect(styleStatuses).toEqual([503]);
  const readDocumentToken = () => page.evaluate(() => Reflect.get(window, "smartMapTestDocument"));
  const documentToken = await readDocumentToken();
  expect(documentToken).toBeTruthy();

  restoreStyle();
  await reselectVector(page);
  expect(await readDocumentToken()).toBe(documentToken);
  // Preserve the reload control even when the in-document assertion fails.
  await expect.soft.poll(() => ({ requests: styleRequests.length, statuses: styleStatuses }), {
    timeout: 4_000,
    message: "Vector re-selection should make a fresh style request and receive 200",
  }).toEqual({ requests: 2, statuses: [503, 200] });
  if (styleStatuses.length === 1) {
    await expectRaster(page);
    await expect(attribution(page, "OpenFreeMap")).toHaveCount(0);
    expect(await compositedPixels(page, [253, 0, 249])).toBeLessThan(400);
  } else {
    await expectVector(page);
  }

  const beforeReload = styleStatuses.length;
  const requestsBeforeReload = styleRequests.length;
  await page.reload({ waitUntil: "domcontentloaded" });
  const reloadedDocumentToken = await readDocumentToken();
  expect(reloadedDocumentToken).toBeTruthy();
  expect(reloadedDocumentToken).not.toBe(documentToken);
  await expectVector(page);
  expect(styleRequests).toHaveLength(requestsBeforeReload + 1);
  expect(styleStatuses.slice(beforeReload)).toEqual([200]);
});

test("returns to raster after one retry while the style provider is down", async ({ context, page }) => {
  const { styleRequests, styleStatuses } = await mockMap(context, page);
  await openMap(page);
  await expectRaster(page);
  expect(styleStatuses).toEqual([503]);

  await reselectVector(page);
  await expect.poll(() => styleStatuses).toEqual([503, 503]);
  await expectRaster(page);
  await expect(page.getByRole("status").filter({
    hasText: "Vector basemap unavailable; showing a map fallback.",
  })).toBeVisible();

  await Promise.all([
    expect(page.waitForRequest((request) => isVectorStyle(new URL(request.url())), {
      timeout: 1_000,
    })).rejects.toThrow(errors.TimeoutError),
    page.evaluate(() => window.dispatchEvent(new Event("online"))),
  ]);
  expect(styleRequests).toHaveLength(2);
});

test("keeps raster fallback without retrying an unavailable WebGL renderer", async ({ context, page }) => {
  const { styleRequests } = await mockMap(context, page, true);
  await openMap(page);
  await expectRaster(page);
  const readWebglAttempts = () => page.evaluate(
    () => Number(Reflect.get(window, "smartMapTestWebglAttempts") ?? 0),
  );
  const attempts = await readWebglAttempts();
  expect(attempts).toBeGreaterThan(0);
  expect(styleRequests).toHaveLength(0);

  await reselectVector(page);
  await expectRaster(page);
  expect(await readWebglAttempts()).toBe(attempts);
  expect(styleRequests).toHaveLength(0);
});
