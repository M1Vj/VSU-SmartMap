export const SITE_TITLE = "Campus SmartMap for VSU";

export const SITE_DESCRIPTION =
  "Unofficial student-led campus map for Visayas State University, with building search, facility details, events, and walking directions.";

export const DEFAULT_SITE_URL = "https://vsumap.vercel.app";

export const RETIRED_SITE_HOSTS = new Set([
  "vsu-map.fc-ssc.online",
  "vsumap.maba-studio.fun",
]);

const URI_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:/;

// One origin for metadataBase, robots.txt and the sitemap so canonical URLs,
// the advertised sitemap and og:image never drift across domains.
//
// Explicit NEXT_PUBLIC_SITE_URL wins over VERCEL_PROJECT_PRODUCTION_URL, with
// DEFAULT_SITE_URL as the last resort. Retired domains whose DNS records are no
// longer active, as well as malformed or non-http(s) values, are skipped so a
// stale env var cannot turn shared links, sitemap entries, or robots.txt into
// unreachable URLs.
export function normalizeSiteOrigin(raw?: string): string | null {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = URI_SCHEME_PATTERN.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (RETIRED_SITE_HOSTS.has(normalizedHost)) {
    return null;
  }

  return parsed.origin;
}

export function resolveSiteUrl(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): string {
  return (
    normalizeSiteOrigin(env.NEXT_PUBLIC_SITE_URL) ??
    normalizeSiteOrigin(env.VERCEL_PROJECT_PRODUCTION_URL) ??
    DEFAULT_SITE_URL
  );
}

export const SITE_URL = resolveSiteUrl();
