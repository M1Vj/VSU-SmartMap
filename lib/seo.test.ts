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

test("resolveSiteUrl rejects whitespace, malformed, protocol-relative, backslash, userinfo, dot-only, and non-http(s) values", () => {
  const invalidValues = [
    "   ",
    "\t\n",
    "http://bad host",
    "://broken",
    "//attacker.tld",
    "///attacker.tld",
    "\\\\attacker.tld",
    "https://smartmap.m1vj.com\\@attacker.tld",
    "/just/a/path",
    "https:attacker.tld",
    "http:attacker.tld",
    "https:443",
    "http:3000",
    "javascript:alert(1)",
    "javascript:123",
    "java\tscript:1234",
    "data:text/html,hi",
    "ftp://example.com",
    "https://\t/attacker.tld",
    "https://\n/attacker.tld",
    "https://\r\n/attacker.tld",
    "https://good.com\n.evil.com",
    "https://.smartmap.m1vj.com",
    ".smartmap.m1vj.com",
    "https://smartmap.m1vj.com..",
    "vsu-map.fc-ssc.online@attacker.tld",
    "https://smartmap.m1vj.com@attacker.tld",
    "https://user:pass@smartmap.m1vj.com",
    "https://@smartmap.m1vj.com",
    "https://.",
    "https://..",
    ".",
    "..",
  ];

  for (const invalid of invalidValues) {
    assert.equal(normalizeSiteOrigin(invalid), null, `expected null for ${JSON.stringify(invalid)}`);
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

test("resolveSiteUrl normalises bare hosts, ports, IPv6, punycode, trailing dots, and strips paths/queries/hashes", () => {
  assert.equal(
    resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "example.vercel.app" }),
    "https://example.vercel.app",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "  https://example.test/  " }),
    "https://example.test",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test///" }),
    "https://example.test",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com." }),
    "https://smartmap.m1vj.com",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com/schedule?tab=1#top" }),
    "https://smartmap.m1vj.com",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000" }),
    "http://localhost:3000",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "localhost:3000" }),
    "https://localhost:3000",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "smartmap.m1vj.com:8443/schedule" }),
    "https://smartmap.m1vj.com:8443",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "127.0.0.1:3000" }),
    "https://127.0.0.1:3000",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "[::1]:3000" }),
    "https://[::1]:3000",
  );
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://bücher.example/path" }),
    "https://xn--bcher-kva.example",
  );
});

test("resolveSiteUrl falls back to a host this project actually owns", () => {
  assert.equal(resolveSiteUrl({}), DEFAULT_SITE_URL);
  assert.equal(new URL(DEFAULT_SITE_URL).protocol, "https:");
  assert.equal(
    resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "" }),
    DEFAULT_SITE_URL,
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

test("SITE_URL, sitemap entries, and robots sitemap share a valid non-retired http(s) origin", () => {
  const parsed = new URL(SITE_URL);
  assert.ok(parsed.protocol === "https:" || parsed.protocol === "http:");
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

test("sitemap preserves the seven public URLs without generated modification dates", () => {
  const expectedPaths = ["", "/schedule", "/boarding-houses", "/directory", "/events", "/chat", "/info"];
  const entries = sitemap();

  assert.deepEqual(entries.map(({ url }) => url), expectedPaths.map((path) => `${SITE_URL}${path}`));
  for (const entry of entries) {
    assert.equal(entry.lastModified, undefined, `unexpected lastmod for ${entry.url}`);
  }
});
