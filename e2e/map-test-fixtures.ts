import { expect, errors, type Page } from "@playwright/test";

export const mobileViewport = { width: 390, height: 844 };

export async function openMap(page: Page) {
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".leaflet-control-zoom")).toBeVisible({ timeout: 15_000 });
}

export async function compositedPixels(page: Page, rgb: [number, number, number]) {
  // Screenshot the composited map; the GPU drawing buffer may already be clear.
  let capture: Buffer;
  try {
    capture = await page.locator(".leaflet-container").screenshot({ scale: "css", timeout: 2_000 });
  } catch (error) {
    // A transient compositor timeout should consume a poll, not the test budget.
    if (error instanceof errors.TimeoutError) return 0;
    throw error;
  }
  return page.evaluate(async ({ png, rgb: [red, green, blue] }) => {
    const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not decode the screenshot into a 2D canvas");
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let matches = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (
          Math.abs(pixels[offset] - red) <= 10 &&
          Math.abs(pixels[offset + 1] - green) <= 10 &&
          Math.abs(pixels[offset + 2] - blue) <= 10
        ) matches++;
      }
      return matches;
    } finally {
      bitmap.close();
    }
  }, { png: capture.toString("base64"), rgb });
}

export const campusPolygonStyle = {
  version: 8,
  sources: {
    "smoke-campus": {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Polygon",
          // A closed rectangle large enough to cover the starting campus viewport.
          coordinates: [[
            [124.780, 10.735], [124.805, 10.735], [124.805, 10.755],
            [124.780, 10.755], [124.780, 10.735],
          ]],
        },
      },
    },
  },
  layers: [{
    id: "smoke-campus-fill",
    type: "fill",
    source: "smoke-campus",
    paint: { "fill-color": "#fd00f9" },
  }],
};
