export const SITE_TITLE = "Campus SmartMap for VSU";

export const SITE_DESCRIPTION =
  "Unofficial student-led campus map for Visayas State University, with building search, facility details, events, and walking directions.";

export const DEFAULT_SITE_URL = "https://vsumap.vercel.app";

export const RETIRED_SITE_HOSTS = new Set([
  "vsu-map.fc-ssc.online",
  "vsumap.maba-studio.fun",
]);

const EXPLICIT_HTTP_SCHEME_PATTERN = /^https?:\/\//i;
// Reject scheme-without-// payloads (e.g. https:443, http:3000, javascript:123)
// before allowing bare host:port inputs like localhost:3000.
const SCHEME_WITHOUT_SLASHES_PATTERN =
  /^(?:https?|javascript|data|file|ftp|vbscript|mailto):(?!\/\/)/i;
// Matches any other URI scheme (e.g. ftp://, ws://, mailto:a@b) without
// treating bare host:port values like localhost:3000 or example.com:8443/path as schemes.
const NON_HTTP_OR_MALFORMED_SCHEME_PATTERN =
  /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/;
const DISALLOWED_CONTROL_OR_WHITESPACE_PATTERN = /[\s\u0000-\u001f\u007f]/;

// One origin for metadataBase, robots.txt and the sitemap so canonical URLs,
// the advertised sitemap and og:image never drift across domains.
//
// Explicit NEXT_PUBLIC_SITE_URL wins over VERCEL_PROJECT_PRODUCTION_URL, with
// DEFAULT_SITE_URL as the last resort. Retired domains whose DNS records are no
// longer active, as well as malformed, control-character, userinfo-bearing,
// protocol-relative, or non-http(s) values, are skipped so a stale env var
// cannot turn shared links, sitemap entries, or robots.txt into unreachable or
// spoofed URLs.
export function normalizeSiteOrigin(raw?: string): string | null {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  if (
    !trimmed ||
    /^[/\\]/.test(trimmed) ||
    trimmed.includes("\\") ||
    DISALLOWED_CONTROL_OR_WHITESPACE_PATTERN.test(trimmed)
  ) {
    return null;
  }

  let candidate: string;
  if (EXPLICIT_HTTP_SCHEME_PATTERN.test(trimmed)) {
    candidate = trimmed;
  } else if (
    SCHEME_WITHOUT_SLASHES_PATTERN.test(trimmed) ||
    NON_HTTP_OR_MALFORMED_SCHEME_PATTERN.test(trimmed)
  ) {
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
  if (
    !normalizedHost ||
    normalizedHost.startsWith(".") ||
    RETIRED_SITE_HOSTS.has(normalizedHost)
  ) {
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
