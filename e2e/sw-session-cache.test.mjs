// Standalone loopback fixture. No application server, account or database required.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "@playwright/test";

const worker = readFileSync(new URL("../public/sw.js", import.meta.url));
const legacy = "/boarding-houses/green-gate";
const fresh = "/boarding-houses/oak-tree";

async function startFixture(t, privateShells = false, activeScript = worker) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    function send(type, body, policy = "public, max-age=0") {
      res.writeHead(200, { "Content-Type": type, "Cache-Control": policy });
      res.end(body);
    }
    if (path === "/sw.js") return send("application/javascript", activeScript, "no-store");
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
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--no-proxy-server"],
  });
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
  const seedSentinels = () => page.evaluate(async () => {
    for (const name of ["unrelated", "map-tiles-v2", "map-assets-v1", "vsu-smartmap-v18"]) {
      await (await caches.open(name)).put("/sentinel", new Response("keep"));
    }
  });
  if (activeScript === worker) {
    await seedSentinels();
    await page.evaluate(async (legacy) => {
      for (const [name, type] of [["html", "text/html"], ["rsc", "text/x-component"]]) {
        const cache = await caches.open(`vsu-smartmap-${name}-v18`);
        await (await caches.open(`vsu-smartmap-${name}-v17`)).put("/", new Response("old private"));
        await cache.put("/", new Response("old private", {
          headers: { "Content-Type": type, "X-SmartMap-Anonymous-Shell": "1" },
        }));
        await cache.put(legacy, new Response("old private", {
          headers: { "Content-Type": type, "Cache-Control": "private, no-store" },
        }));
      }
    }, legacy);
  }
  await page.evaluate(async () => {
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
  });
  // The historical worker deletes unrelated caches on its own first activation.
  if (activeScript !== worker) await seedSentinels();
  return {
    page, context, errors, navigate, flight,
    allowPublicShells() { privateShells = false; },
    serveUpdate() { activeScript = worker; },
  };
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
  assert.equal((await page.reload()).status(), 200);
  const show = page.getByRole("button", { name: "Show guest classes" });
  await show.click();
  await page.getByText(/could not be read safely/).waitFor();
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);

  // A pre-scope database must stay untouched, including its version.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("VSUSmartMapDB", 100);
    open.onupgradeneeded = () => open.result.createObjectStore("schedule_courses").put("LEGACY_ONLY", "course");
    open.onsuccess = () => { open.result.close(); resolve(); };
    open.onerror = reject;
  }));
  await page.reload();
  await show.click();
  await page.getByText(/could not be read safely/).waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /LEGACY_ONLY/);
  assert.equal(await page.evaluate(async () => (await indexedDB.databases())[0].version), 100);

  for (const path of ["/", "/offline"]) {
    const tab = await context.newPage();
    const response = await tab.goto(new URL(path, page.url()).href);
    assert.ok(response.fromServiceWorker());
    assert.equal(response.status(), 200);
    const search = tab.getByRole("searchbox");
    await search.fill("cet");
    assert.match(await tab.locator("figcaption").innerText(), /Engineering/);
    await search.fill("no results");
    assert.match(await tab.locator("figcaption").innerText(), /No landmark/);
    await tab.reload();
    assert.equal(await tab.locator("#places button").count(), 7);
    await tab.close();
  }
  assert.doesNotMatch(await page.locator("body").innerText(), /signed-in/);
  await context.setOffline(false);
  allowPublicShells();
  await Promise.all([page.waitForNavigation(), page.getByRole("link", { name: "Reconnect" }).click()]);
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

test("cold no-store tabs expose only explicitly requested, unambiguous guest classes", { timeout: 30_000 }, async (t) => {
  const { context, page, flight } = await startFixture(t, true);
  await context.clearCookies();
  await page.evaluate(async () => {
    const open = indexedDB.open("VSUSmartMapDB", 110);
    open.onupgradeneeded = () => {
      const db = open.result;
      const scoped = db.createObjectStore("schedule_scoped_courses", { keyPath: "key" });
      scoped.createIndex("scope", "scope");
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const course = {
        id, code: "BIO 101", title: "Guest botany", color: "blue", notes: "private notes",
        createdAt: now, updatedAt: now,
        meetings: [{ id: crypto.randomUUID(), days: [2, 4], startMinute: 510, endMinute: 600, locationLabel: "Lab A" }],
      };
      scoped.put({ key: "guest|" + id, scope: "guest", id, course });
      const account = "user:" + crypto.randomUUID();
      scoped.put({ key: account + "|" + id, scope: account, id, course: { ...course, title: "ACCOUNT_ONLY" } });
      db.createObjectStore("schedule_courses", { keyPath: "id" }).put({ ...course, title: "LEGACY_ONLY" });
    };
    await new Promise((resolve, reject) => {
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = reject;
    });
  });
  await context.setOffline(true);
  assert.deepEqual(await flight("/schedule"), [503, ""]);
  const tab = await context.newPage();
  tab.setDefaultTimeout(3_000);
  const url = new URL("/schedule", page.url()).href;
  const response = await tab.goto(url);
  assert.equal(response.status(), 200);
  assert.ok(response.fromServiceWorker());
  const body = () => tab.locator("body").innerText();
  const show = tab.getByRole("button", { name: "Show guest classes" });
  assert.doesNotMatch(await body(), /Guest botany|ACCOUNT_ONLY|LEGACY_ONLY/);
  await show.click();
  await tab.getByText("Tue · 08:30 – 10:00").waitFor();
  assert.match(await body(), /Thu · 08:30 – 10:00/);
  assert.match(await body(), /Guest botany/);
  assert.doesNotMatch(await body(), /private notes|ACCOUNT_ONLY|LEGACY_ONLY/);
  await tab.getByRole("button", { name: "Hide classes" }).click();
  assert.doesNotMatch(await body(), /Guest botany/);

  // Scope alone is insufficient. A mismatched key must fail the whole read.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("VSUSmartMapDB");
    open.onerror = reject;
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("schedule_scoped_courses", "readwrite");
      const store = tx.objectStore("schedule_scoped_courses");
      const lookup = store.index("scope").get("guest");
      lookup.onsuccess = () => store.put({ ...lookup.result, key: "user:ambiguous|" + lookup.result.id });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = reject;
    };
  }));
  await tab.reload();
  await show.click();
  await tab.getByText(/could not be read safely/).waitFor();
  assert.doesNotMatch(await body(), /Guest botany|ACCOUNT_ONLY|LEGACY_ONLY/);
});

// Supply the historical script separately so the app never ships a vulnerable worker.
test("accepting an update retires entries written by a controlling v18 worker", {
  skip: !process.env.SMARTMAP_OLD_SW && "Set SMARTMAP_OLD_SW to public/sw.js from a23363b5",
  timeout: 45_000,
}, async (t) => {
  const previous = readFileSync(process.env.SMARTMAP_OLD_SW);
  assert.equal(createHash("sha256").update(previous).digest("hex"),
    "f902ef79b2326b559a02c10290c415c72b732ec12c781ff5f79e882d259e5fe5");
  const { context, page, navigate, flight, serveUpdate, errors } = await startFixture(t, true, previous);
  // Keep this tab and its controller alive across logout, installation and activation.
  assert.equal(await navigate(legacy), "signed-in" + legacy);
  assert.deepEqual(await flight(legacy), [200, "signed-in" + legacy]);
  await page.waitForFunction(async (path) =>
    !!await (await caches.open("vsu-smartmap-html-v18")).match(path), legacy);
  await page.evaluate(() => { window.original = navigator.serviceWorker.controller; });
  const probe = await context.newPage();
  probe.on("pageerror", (error) => errors.push(error.message));
  const url = page.url();
  const documentBody = async () => {
    const response = await probe.goto(url);
    assert.ok(response.fromServiceWorker());
    return [response.status(), await probe.locator("body").innerText()];
  };
  await context.clearCookies();
  serveUpdate();
  await page.evaluate(async () => {
    window.registration = await navigator.serviceWorker.ready;
    await window.registration.update();
  });
  // Retain the exact waiting worker, just like the app's update action.
  const waiting = await page.waitForFunction(() => {
    const worker = window.registration.waiting;
    return worker?.state === "installed" && worker;
  });

  // Negative control. Merely installing the fix cannot change the active worker.
  await context.setOffline(true);
  assert.deepEqual(await documentBody(), [200, "signed-in" + legacy]);
  assert.deepEqual(await flight(legacy), [200, "signed-in" + legacy]);
  await page.evaluate(async (worker) => {
    if (navigator.serviceWorker.controller !== window.original) throw Error("Premature activation");
    const changed = new Promise((resolve) =>
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
    worker.postMessage({ type: "SKIP_WAITING" });
    await changed;
  }, waiting);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== window.original &&
    navigator.serviceWorker.controller?.state === "activated");
  const [status, body] = await documentBody();
  assert.equal(status, 503);
  assert.match(body, /Try again/);
  assert.doesNotMatch(body, /signed-in/);
  assert.deepEqual(await flight(legacy), [503, ""]);
  await page.evaluate(async () => {
    for (const name of ["vsu-smartmap-html-v18", "vsu-smartmap-rsc-v18"]) {
      if ((await (await caches.open(name)).keys()).length) throw Error("Legacy entries survived");
    }
    for (const name of ["unrelated", "map-tiles-v2", "map-assets-v1", "vsu-smartmap-v18"]) {
      const entry = await (await caches.open(name)).match("/sentinel");
      if (await entry?.text() !== "keep") throw Error("Lost " + name);
    }
  });
  await context.setOffline(false);
  assert.deepEqual(await documentBody(), [200, "public" + legacy]);
  assert.deepEqual(await flight(legacy), [200, "public" + legacy]);
  assert.deepEqual(errors, []);
});
