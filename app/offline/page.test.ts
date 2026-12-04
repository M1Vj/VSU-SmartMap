import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const offlinePageSource = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const cachedMapButtonSource = readFileSync(
  new URL("../../components/cached-map-button.tsx", import.meta.url),
  "utf8",
);
const retryButtonSource = readFileSync(
  new URL("../../components/retry-button.tsx", import.meta.url),
  "utf8",
);

test("offline fallback includes the shared credit without mobile navigation space", () => {
  assert.match(
    offlinePageSource,
    /import \{ SiteCredit \} from "@\/components\/layout\/site-credit";/,
  );
  assert.equal(
    offlinePageSource.match(/<SiteCredit reserveMobileNavigation=\{false\} \/>/g)?.length,
    1,
  );
});

test("offline page exposes accessible main landmark target", () => {
  assert.match(offlinePageSource, /<main[\s\S]*id="main-content"/);
  assert.match(offlinePageSource, /<main[\s\S]*tabIndex=\{-1\}/);
});

test("CachedMapButton avoids CSP-breaking document.write and navigates cleanly", () => {
  assert.doesNotMatch(cachedMapButtonSource, /document\.(open|write|close)\(/);
  assert.doesNotMatch(cachedMapButtonSource, /<style/);
  assert.match(cachedMapButtonSource, /vsu-smartmap-html-/);
  assert.match(cachedMapButtonSource, /window\.location\.assign\("\/"\)/);
});

test("RetryButton stays clickable offline and navigates home from /offline", () => {
  assert.doesNotMatch(retryButtonSource, /disabled=\{!isOnline\}/);
  assert.match(retryButtonSource, /window\.location\.pathname === "\/offline"/);
  assert.match(retryButtonSource, /window\.location\.assign\("\/"\)/);
  assert.match(retryButtonSource, /window\.location\.reload\(\)/);
});
