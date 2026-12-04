import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

import {
  ensureTurnstileScriptLoaded,
  resetTurnstileScriptLoaderForTests,
  TURNSTILE_SCRIPT_SRC,
} from "./turnstile-widget";

function withDom(run: (window: Window & typeof globalThis) => Promise<void>) {
  return async () => {
    const require = createRequire(import.meta.url);
    const { JSDOM } = require("jsdom") as {
      JSDOM: new (html: string) => { window: Window & typeof globalThis };
    };
    const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>");
    const keys = ["window", "document", "Event", "HTMLScriptElement"] as const;
    const previous = new Map<string, PropertyDescriptor | undefined>();

    for (const key of keys) {
      previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        value: dom.window[key],
        configurable: true,
        writable: true,
      });
    }

    resetTurnstileScriptLoaderForTests();
    try {
      await run(dom.window);
    } finally {
      resetTurnstileScriptLoaderForTests();
      dom.window.close();
      for (const [key, desc] of previous) {
        if (desc) Object.defineProperty(globalThis, key, desc);
        else delete (globalThis as Record<string, unknown>)[key];
      }
    }
  };
}

test(
  "ensureTurnstileScriptLoaded resolves immediately without injecting a script when window.turnstile exists",
  withDom(async (win) => {
    win.turnstile = {
      render: () => "widget-1",
      remove: () => undefined,
      reset: () => undefined,
    };

    await ensureTurnstileScriptLoaded();
    assert.equal(win.document.querySelectorAll("script").length, 0);
  }),
);

test(
  "ensureTurnstileScriptLoaded deduplicates concurrent calls into one async defer script tag",
  withDom(async (win) => {
    const first = ensureTurnstileScriptLoaded();
    const second = ensureTurnstileScriptLoaded();

    const scripts = win.document.querySelectorAll<HTMLScriptElement>("script");
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, TURNSTILE_SCRIPT_SRC);
    assert.equal(scripts[0].async, true);
    assert.equal(scripts[0].defer, true);

    scripts[0].dispatchEvent(new win.Event("load"));
    await Promise.all([first, second]);
    assert.equal(scripts[0].dataset.turnstileLoaded, "true");
  }),
);

test(
  "ensureTurnstileScriptLoaded reuses an existing DOM script instead of appending a duplicate",
  withDom(async (win) => {
    const existing = win.document.createElement("script");
    existing.src = TURNSTILE_SCRIPT_SRC;
    win.document.head.appendChild(existing);

    const pending = ensureTurnstileScriptLoaded();
    assert.equal(win.document.querySelectorAll("script").length, 1);

    existing.dispatchEvent(new win.Event("load"));
    await pending;
  }),
);

test(
  "ensureTurnstileScriptLoaded cleans up failed script elements and recovers on retry",
  withDom(async (win) => {
    const failed = ensureTurnstileScriptLoaded();
    const firstScript = win.document.querySelector<HTMLScriptElement>("script");
    assert.ok(firstScript);

    firstScript.dispatchEvent(new win.Event("error"));
    await assert.rejects(failed, /Failed to load Cloudflare Turnstile script/);
    assert.equal(win.document.querySelectorAll("script").length, 0);

    const retry = ensureTurnstileScriptLoaded();
    const secondScript = win.document.querySelector<HTMLScriptElement>("script");
    assert.ok(secondScript);
    secondScript.dispatchEvent(new win.Event("load"));
    await retry;
  }),
);

test("root layout defers Turnstile off global shell and adds origin resource hints", async () => {
  const layoutSource = await readFile(
    new URL("../../app/layout.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(layoutSource, /challenges\.cloudflare\.com/);
  assert.match(layoutSource, /rel="preconnect"[\s\S]*supabaseOrigin/);
  assert.match(layoutSource, /rel="dns-prefetch"\s+href="https:\/\/tiles\.openfreemap\.org"/);
  assert.match(layoutSource, /rel="dns-prefetch"\s+href="https:\/\/server\.arcgisonline\.com"/);
});

test("SyncProvider dynamically imports sync-queue on idle and cleans up on unmount", async () => {
  const syncSource = await readFile(
    new URL("../providers/sync-provider.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(syncSource, /import\s+[\s\S]*from\s+["']@\/lib\/offline\/sync-queue["']/);
  assert.match(syncSource, /import\(["']@\/lib\/offline\/sync-queue["']\)/);
  assert.match(syncSource, /requestIdleCallback/);
  assert.match(syncSource, /cancelIdleCallback/);
  assert.match(syncSource, /1500/);
});

test("directory and home map pages eliminate cache-hit flash, startup waterfall, and eager modal bundles", async () => {
  const [directorySource, homeSource] = await Promise.all([
    readFile(new URL("../../app/(student)/directory/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../app/(student)/page.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(
    directorySource,
    /if \(cached && cached\.length > 0\)\s*\{\s*setFacilities\(cached\);\s*setIsLoading\(false\);/,
  );

  assert.match(
    homeSource,
    /const \[cached, cachedNav\] = await Promise\.all\(\[\s*getCachedFacilities\(\),\s*getCachedNavigationGraph\(\),?\s*\]\)/,
  );
  assert.match(homeSource, /requestIdleCallback/);
  assert.match(homeSource, /cancelIdleCallback/);
  assert.doesNotMatch(
    homeSource,
    /import\s+\{\s*SuggestAddModal\s*\}\s+from\s+["']@\/components\/suggestions\/suggest-add-modal["']/,
  );
  assert.doesNotMatch(
    homeSource,
    /import\s+\{\s*ReportRouteDialog\s*\}\s+from\s+["']@\/components\/navigation\/report-route-dialog["']/,
  );
  assert.match(homeSource, /const SuggestAddModal = dynamic\(/);
  assert.match(homeSource, /const ReportRouteDialog = dynamic\(/);
  assert.match(homeSource, /\{suggestOpen && \(\s*<SuggestAddModal/);
  assert.match(homeSource, /\{routeReportOpen && \(\s*<ReportRouteDialog/);
});
