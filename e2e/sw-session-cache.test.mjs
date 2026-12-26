// Standalone loopback fixture. No application server, account or database required.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "@playwright/test";

const worker = readFileSync(new URL("../public/sw.js", import.meta.url));
const legacy = "/boarding-houses/green-gate";
const fresh = "/boarding-houses/oak-tree";

async function startFixture(t, privateShells = false) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    function send(type, body, policy = "public, max-age=0") {
      res.writeHead(200, { "Content-Type": type, "Cache-Control": policy });
      res.end(body);
    }
    if (path === "/sw.js") return send("application/javascript", worker, "no-store");
    if (path === "/manifest.json") return send("application/json", "{}");
    if (path.startsWith("/icons/")) return send("image/png", "icon");
    if (path === "/_next/static/app.js") return send("application/javascript", "window.chunkLoaded=true");
    if (path.endsWith(".js") || path === "/favicon.ico") return res.writeHead(404).end();

    // A cookie-dependent response can look public. The worker cannot see HttpOnly cookies.
    const label = (req.headers.cookie ? "signed-in" : "public") + path;
    const policy = privateShells || path === "/chat" ? "private, no-store" : "public, max-age=3600";
    res.setHeader("Vary", "RSC, Next-Router-State-Tree");
    if (req.headers.rsc === "1") return send("text/x-component", label, policy);
    send("text/html", `<html><head><script src="/_next/static/app.js"></script></head><body>${label}</body></html>`, policy);
  });
  server.listen(0, "127.0.0.1");
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  t.after(() => browser.close());
  const context = await browser.newContext(privateShells ? { viewport: { width: 390, height: 844 } } : {});
  await context.addCookies([{ name: "synthetic", value: "yes", url: origin, httpOnly: true }]);
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const navigate = async (path) => {
    const response = await page.goto(origin + path);
    assert.equal(response.fromServiceWorker(), true);
    return page.locator("body").innerText();
  };
  const flight = (path) => page.evaluate(async (path) => {
    const response = await fetch(path + "?_rsc=token", { headers: { RSC: "1" } });
    return [response.status, await response.text()];
  }, path);

  await page.goto(origin + "/setup");
  await page.evaluate(async (legacy) => {
    for (const [name, type] of [["html", "text/html"], ["rsc", "text/x-component"]]) {
      const cache = await caches.open(`vsu-smartmap-${name}-v18`);
      await cache.put(legacy, new Response("old private", {
        headers: { "Content-Type": type, "Cache-Control": "private, no-store" },
      }));
    }
    for (const name of ["unrelated", "map-tiles-v2", "map-assets-v1", "vsu-smartmap-v18"]) {
      await (await caches.open(name)).put("/sentinel", new Response("keep"));
    }
    const registration = await navigator.serviceWorker.register("/sw.js?offline=1");
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Worker did not take control")), 15_000);
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          clearTimeout(timeout);
          resolve();
        }, { once: true });
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "redundant") reject(new Error("Worker failed to install"));
        });
      });
    }
  }, legacy);
  return { page, context, errors, navigate, flight, allowPublicShells() { privateShells = false; } };
}

test("a signed-out browser never replays signed-in HTML or Flight", { timeout: 30_000 }, async (t) => {
  const { context, page, errors, navigate, flight } = await startFixture(t);
  for (const path of [fresh, "/chat", "/schedule"]) {
    assert.equal(await navigate(path), "signed-in" + path);
    assert.deepEqual(await flight(path), [200, "signed-in" + path]);
  }
  await context.clearCookies();
  assert.equal(await navigate("/boarding-houses"), "public/boarding-houses");
  const bodies = await page.evaluate(async () => {
    const bodies = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const response of await cache.matchAll()) bodies.push(await response.text());
    }
    return bodies;
  });
  assert.equal(bodies.filter((body) => body === "keep").length, 4);
  assert.doesNotMatch(bodies.join(" "), /signed-in|old private/);

  await context.setOffline(true);
  for (const path of [legacy, fresh, "/chat"]) {
    assert.equal(await navigate(path), "public/offline");
    assert.deepEqual(await flight(path), [503, ""]);
  }
  for (const path of ["/", "/directory", "/schedule", "/boarding-houses", "/offline"]) {
    assert.equal(await navigate(path), "public" + path);
  }
  assert.deepEqual(await flight("/schedule"), [200, "public/schedule"]);
  assert.equal(await page.evaluate(() => window.chunkLoaded), true);
  await context.setOffline(false);
  assert.equal(await navigate(fresh), "public" + fresh);
  assert.deepEqual(errors, []);
});

test("no-store shells allow installation, offline retry and recovery", { timeout: 30_000 }, async (t) => {
  const { context, page, navigate, errors, allowPublicShells } = await startFixture(t, true);
  assert.equal(await navigate("/schedule"), "signed-in/schedule");
  assert.equal(await page.evaluate(async () => {
    const cache = await caches.open("vsu-smartmap-html-v18");
    return (await cache.keys()).length;
  }), 0);

  await context.clearCookies();
  await context.setOffline(true);
  assert.equal((await page.reload()).status(), 503);
  assert.doesNotMatch(await page.locator("body").innerText(), /signed-in/);
  await context.setOffline(false);
  allowPublicShells();
  await Promise.all([page.waitForNavigation(), page.getByRole("link", { name: "Try again" }).click()]);
  assert.equal(await page.locator("body").innerText(), "public/schedule");
  await navigate("/");
  await navigate("/offline");
  await navigate("/directory");
  await context.setOffline(true);
  assert.equal(await navigate("/schedule"), "public/schedule");
  assert.equal(await navigate(fresh), "public/offline");
  assert.equal(await navigate("/?facility=test"), "public/");
  assert.deepEqual(errors, []);
});
