export const SITE_TITLE = "Campus SmartMap for VSU";

export const SITE_DESCRIPTION =
  "Unofficial student-led campus map for Visayas State University, with building search, facility details, events, and walking directions.";

export const DEFAULT_SITE_URL = "https://vsumap.vercel.app";

export const RETIRED_SITE_HOSTS = new Set([
  "vsu-map.fc-ssc.online",
  "vsumap.maba-studio.fun",
]);

const EXPLICIT_HTTP_SCHEME_PATTERN = /^https?:\/\//i;
// Matches any URI scheme (e.g. javascript:, ftp://, https:foo) without treating
// bare host:port values like localhost:3000 or example.com:8443/path as schemes.
const NON_HTTP_OR_MALFORMED_SCHEME_PATTERN =
  /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/;

// One origin for metadataBase, robots.txt and the sitemap so canonical URLs,
// the advertised sitemap and og:image never drift across domains.
//
// Explicit NEXT_PUBLIC_SITE_URL wins over VERCEL_PROJECT_PRODUCTION_URL, with
// DEFAULT_SITE_URL as the last resort. Retired domains whose DNS records are no
// longer active, as well as malformed, userinfo-bearing, protocol-relative, or
// non-http(s) values, are skipped so a stale env var cannot turn shared links,
// sitemap entries, or robots.txt into unreachable or spoofed URLs.
export function normalizeSiteOrigin(raw?: string): string | null {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed || /^[/\\]/.test(trimmed) || trimmed.includes("\\")) {
    return null;
  }

  let candidate: string;
  if (EXPLICIT_HTTP_SCHEME_PATTERN.test(trimmed)) {
    candidate = trimmed;
  } else if (NON_HTTP_OR_MALFORMED_SCHEME_PATTERN.test(trimmed)) {
    return null;
  } else {
    candidate = `https://${trimmed}`;
  }

  const schemeEnd = candidate.indexOf("://");
  const authority = candidate.slice(schemeEnd + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.includes("@")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (parsed.hostname.includes("..")) {
    return null;
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!normalizedHost || RETIRED_SITE_HOSTS.has(normalizedHost)) {
    return null;
  }

  return `${parsed.protocol}//${normalizedHost}${parsed.port ? `:${parsed.port}` : ""}`;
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
