import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { metadata as geoDebugMetadata } from "@/app/geo-debug/layout";
import nextConfig from "@/next.config";
import { isAdminNavItemActive } from "@/components/admin/admin-sidebar";

test("sitemap includes /boarding-houses and /schedule and omits /geo-debug", () => {
  const urls = sitemap().map((entry) => new URL(entry.url).pathname);
  assert.ok(urls.includes("/"));
  assert.ok(urls.includes("/schedule"));
  assert.ok(urls.includes("/boarding-houses"));
  assert.ok(urls.includes("/directory"));
  assert.ok(urls.includes("/events"));
  assert.ok(urls.includes("/chat"));
  assert.ok(urls.includes("/info"));
  assert.equal(
    urls.some((pathname) => pathname === "/geo-debug" || pathname.startsWith("/geo-debug/")),
    false,
  );
});

test("robots disallows /admin/, /owner/, /api/, and /offline while allowing /geo-debug to be crawled for noindex", async () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
  const allowed = Array.isArray(rules?.allow)
    ? rules.allow
    : rules?.allow
      ? [rules.allow]
      : [];
  const disallowed = Array.isArray(rules?.disallow)
    ? rules.disallow
    : rules?.disallow
      ? [rules.disallow]
      : [];

  assert.equal(rules?.userAgent, "*");
  assert.ok(allowed.includes("/"));
  assert.ok(disallowed.includes("/admin/"));
  assert.ok(disallowed.includes("/owner/"));
  assert.ok(disallowed.includes("/api/"));
  assert.ok(disallowed.includes("/offline"));
  assert.equal(
    disallowed.some((entry) => entry === "/geo-debug" || entry.startsWith("/geo-debug/")),
    false,
  );
  assert.match(String(result.sitemap ?? ""), /\/sitemap\.xml$/);

  assert.deepEqual(geoDebugMetadata.robots, {
    index: false,
    follow: false,
  });

  const configuredHeaders = await nextConfig.headers?.();
  const geoDebugHeaderRule = configuredHeaders?.find(
    (entry) => entry.source === "/geo-debug/:path*",
  );
  assert.ok(geoDebugHeaderRule, "expected X-Robots-Tag header rule for /geo-debug/:path*");
  assert.deepEqual(geoDebugHeaderRule.headers, [
    {
      key: "X-Robots-Tag",
      value: "noindex, nofollow",
    },
  ]);
});

test("root layout configures media-query themeColor, interactiveWidget, gated SpeedInsights, and no global canonical", () => {
  const layoutSource = readFileSync(
    new URL("../app/layout.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(layoutSource, /canonical:/);
  assert.match(layoutSource, /interactiveWidget:\s*"resizes-content"/);
  assert.match(layoutSource, /prefers-color-scheme:\s*light[\s\S]*#166534/);
  assert.match(layoutSource, /prefers-color-scheme:\s*dark[\s\S]*#121b15/);
  assert.match(
    layoutSource,
    /shouldEnableVercelAnalytics\s*&&\s*<SpeedInsights \/>/,
  );
});

test("global shell, skip link, theme icons, info page, and error pages meet accessibility contracts", () => {
  const headerSource = readFileSync(
    new URL("./app-header.tsx", import.meta.url),
    "utf8",
  );
  const skipLinkSource = readFileSync(
    new URL("./skip-link.tsx", import.meta.url),
    "utf8",
  );
  const settingsSource = readFileSync(
    new URL("./layout/settings-dropdown.tsx", import.meta.url),
    "utf8",
  );
  const themeSwitcherSource = readFileSync(
    new URL("./theme-switcher.tsx", import.meta.url),
    "utf8",
  );
  const infoSource = readFileSync(
    new URL("../app/(student)/info/page.tsx", import.meta.url),
    "utf8",
  );
  const notFoundSource = readFileSync(
    new URL("../app/not-found.tsx", import.meta.url),
    "utf8",
  );
  const errorSource = readFileSync(
    new URL("../app/error.tsx", import.meta.url),
    "utf8",
  );
  const globalErrorSource = readFileSync(
    new URL("../app/global-error.tsx", import.meta.url),
    "utf8",
  );
  const geoDebugLayoutSource = readFileSync(
    new URL("../app/geo-debug/layout.tsx", import.meta.url),
    "utf8",
  );
  const geoDebugPageSource = readFileSync(
    new URL("../app/geo-debug/page.tsx", import.meta.url),
    "utf8",
  );

  // AppHeader
  assert.match(headerSource, /pt-\[env\(safe-area-inset-top,0px\)\]/);
  assert.doesNotMatch(headerSource, /flex flex-col leading-none hidden sm:flex/);
  assert.match(headerSource, /hidden flex-col leading-none sm:flex/);
  assert.doesNotMatch(headerSource, /className="mx-4 max-w-md/);
  assert.match(headerSource, /matchedRoomCode/);
  assert.match(headerSource, /params\.set\("room",\s*matchedRoomCode\)/);
  assert.match(headerSource, /Clear event search/);

  // SkipLink above AppHeader (z-[1200])
  assert.match(skipLinkSource, /focus:z-\[5000\]/);

  // Sun/Moon relative container & Theme label spacing
  assert.match(settingsSource, /className="relative mr-2 inline-flex/);
  assert.doesNotMatch(settingsSource, /<span className="ml-2">Theme<\/span>/);
  assert.match(themeSwitcherSource, /className="relative inline-flex/);

  // InfoPage semantics & formatted labels
  assert.doesNotMatch(infoSource, /<main\b/);
  assert.doesNotMatch(infoSource, /\*\*(Location Data|Chat History|Cookies)\*\*/);
  assert.match(infoSource, /<strong>Location Data<\/strong>:/);
  assert.match(infoSource, /<strong>Chat History<\/strong>:/);
  assert.match(infoSource, /<strong>Cookies<\/strong>:/);

  // Error & 404 boundaries
  assert.match(notFoundSource, /<Button asChild>/);
  assert.doesNotMatch(notFoundSource, /<Link[^>]*>\s*<Button/);
  assert.match(notFoundSource, /id="main-content"/);
  assert.match(notFoundSource, /tabIndex=\{-1\}/);
  assert.match(notFoundSource, /min-h-dvh/);

  assert.match(errorSource, /id="main-content"/);
  assert.match(errorSource, /tabIndex=\{-1\}/);
  assert.match(errorSource, /min-h-dvh/);
  assert.match(errorSource, /<h1\b/);
  assert.doesNotMatch(errorSource, /<h2\b/);

  assert.match(globalErrorSource, /id="main-content"/);
  assert.match(globalErrorSource, /tabIndex=\{-1\}/);
  assert.match(globalErrorSource, /min-h-dvh/);
  assert.doesNotMatch(globalErrorSource, /\bh-screen\b/);
  assert.match(globalErrorSource, /<h1\b/);
  assert.doesNotMatch(globalErrorSource, /<h2\b/);

  // Geo-debug SEO & landmark contract
  assert.match(geoDebugLayoutSource, /index:\s*false/);
  assert.match(geoDebugLayoutSource, /follow:\s*false/);
  assert.match(geoDebugPageSource, /id="main-content"/);
  assert.match(geoDebugPageSource, /tabIndex=\{-1\}/);
  assert.match(geoDebugPageSource, /outline-none/);
});

test("admin sidebar matches nested routes, restores close button, and admin header refreshes on logout", () => {
  assert.equal(isAdminNavItemActive("/admin", "/admin"), true);
  assert.equal(isAdminNavItemActive("/admin/facilities", "/admin"), false);
  assert.equal(isAdminNavItemActive("/admin/facilities", "/admin/facilities"), true);
  assert.equal(isAdminNavItemActive("/admin/facilities/123/rooms", "/admin/facilities"), true);
  assert.equal(isAdminNavItemActive("/admin/facilities-extra", "/admin/facilities"), false);

  const sidebarSource = readFileSync(
    new URL("./admin/admin-sidebar.tsx", import.meta.url),
    "utf8",
  );
  const adminHeaderSource = readFileSync(
    new URL("./admin/admin-header.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(sidebarSource, /<h1\b/);
  assert.doesNotMatch(sidebarSource, /\[&>button\]:hidden/);
  assert.match(sidebarSource, /motion-reduce:animate-none/);
  assert.doesNotMatch(sidebarSource, /System Operational/);

  assert.match(adminHeaderSource, /router\.refresh\(\)/);
  assert.match(adminHeaderSource, /onAuthStateChange/);
  assert.doesNotMatch(adminHeaderSource, /useEffect\(\(\) => \{[\s\S]*?resetChatSession\(\);[\s\S]*?\}, \[\]\)/);

  const ownerShellSource = readFileSync(
    new URL("./owner/owner-console-shell.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(ownerShellSource, /if \(!isLoginRoute && userEmail\) resetChatSession\(\);/);
  assert.match(ownerShellSource, /resolvedAccountRef/);
});
