import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import sitemap from "../app/sitemap.ts";
import robots from "../app/robots.ts";
import {
  DEFAULT_SITE_URL,
  RETIRED_SITE_HOSTS,
  SITE_DESCRIPTION,
  SITE_TITLE,
  SITE_URL,
  normalizeSiteOrigin,
  resolveSiteUrl,
} from "./seo.ts";

test("site search metadata uses the unofficial campus map title and a full search description", () => {
  assert.equal(SITE_TITLE, "Campus SmartMap for VSU");
  assert.notEqual(SITE_TITLE, "Vercel");
  assert.equal(SITE_DESCRIPTION.length >= 120, true);
  assert.equal(SITE_DESCRIPTION.length <= 160, true);
  assert.match(SITE_DESCRIPTION, /Visayas State University/);
  assert.match(SITE_DESCRIPTION, /Unofficial student-led/);
});

test("manifest uses the same public search title and description", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8")) as {
    name: string;
    description: string;
  };

  assert.equal(manifest.name, SITE_TITLE);
  assert.equal(manifest.description, SITE_DESCRIPTION);
});

test("resolveSiteUrl prefers the explicit site URL over the attached domain", () => {
  assert.equal(
    resolveSiteUrl({
      NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com",
      VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
    }),
    "https://smartmap.m1vj.com",
  );
});

test("resolveSiteUrl skips retired hosts and falls through to a reachable origin", () => {
  const retiredVariants = [
    "https://vsu-map.fc-ssc.online",
    "https://vsumap.maba-studio.fun",
    "https://vsu-map.fc-ssc.online.",
    "VSU-MAP.FC-SSC.ONLINE/",
    "https://VSUMAP.MABA-STUDIO.FUN///",
    "vsu-map.fc-ssc.online",
    "vsumap.maba-studio.fun",
  ];

  for (const retired of retiredVariants) {
    assert.equal(normalizeSiteOrigin(retired), null);
    assert.equal(
      resolveSiteUrl({
        NEXT_PUBLIC_SITE_URL: retired,
        VERCEL_PROJECT_PRODUCTION_URL: "smartmap.m1vj.com",
      }),
      "https://smartmap.m1vj.com",
    );
  }

  assert.equal(
    resolveSiteUrl({
      NEXT_PUBLIC_SITE_URL: "https://vsu-map.fc-ssc.online/",
      VERCEL_PROJECT_PRODUCTION_URL: "vsumap.maba-studio.fun",
    }),
    DEFAULT_SITE_URL,
  );
});

test("resolveSiteUrl ignores whitespace-only, malformed, and non-http(s) values without throwing", () => {
  const invalidValues = [
    "   ",
    "\t\n",
    "http://bad host",
    "://broken",
    "javascript:alert(1)",
    "ftp://example.com",
  ];

  for (const invalid of invalidValues) {
    assert.equal(normalizeSiteOrigin(invalid), null);
    assert.equal(
      resolveSiteUrl({
        NEXT_PUBLIC_SITE_URL: invalid,
        VERCEL_PROJECT_PRODUCTION_URL: "smartmap.m1vj.com",
      }),
      "https://smartmap.m1vj.com",
    );
    assert.equal(
      resolveSiteUrl({
        NEXT_PUBLIC_SITE_URL: invalid,
        VERCEL_PROJECT_PRODUCTION_URL: invalid,
      }),
      DEFAULT_SITE_URL,
    );
  }
});

test("resolveSiteUrl normalises a bare host and strips trailing slashes, paths, queries, and hashes", () => {
  assert.equal(
    resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "example.vercel.app" }),
    "https://example.vercel.app",
  );
  assert.equal(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test/" }), "https://example.test");
  assert.equal(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test///" }), "https://example.test");
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com/schedule?tab=1#top" }),
    "https://smartmap.m1vj.com",
  );
  assert.equal(
    normalizeSiteOrigin("smartmap.m1vj.com/events?view=list#today"),
    "https://smartmap.m1vj.com",
  );
});

test("resolveSiteUrl falls back to a host this project actually owns", () => {
  // The previous fallback was vsu-smartmap.vercel.app, which has never been a
  // domain of this project, so the last resort was itself unreachable. It was
  // also duplicated into robots.ts and sitemap.ts, where it outlived the fix.
  assert.equal(resolveSiteUrl({}), "https://vsumap.vercel.app");
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "" }),
    "https://vsumap.vercel.app",
  );
});

test("manifest icon urls are versioned so browsers refresh branded assets", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8")) as {
    icons: Array<{ src: string }>;
  };

  assert.ok(manifest.icons.length > 0);

  for (const icon of manifest.icons) {
    assert.match(icon.src, /\?v=20260709$/);
  }
});

test("SITE_URL, sitemap entries, and robots sitemap share a valid non-retired https origin", () => {
  const parsed = new URL(SITE_URL);
  assert.equal(parsed.protocol, "https:");
  assert.equal(SITE_URL, parsed.origin);
  assert.equal(SITE_URL.endsWith("/"), false);
  assert.equal(RETIRED_SITE_HOSTS.has(parsed.hostname.toLowerCase().replace(/\.+$/, "")), false);

  const entries = sitemap();
  assert.ok(entries.length > 0);
  for (const entry of entries) {
    assert.ok(entry.url.startsWith(SITE_URL));
    assert.equal(new URL(entry.url).origin, SITE_URL);
  }

  assert.equal(robots().sitemap, `${SITE_URL}/sitemap.xml`);
});
