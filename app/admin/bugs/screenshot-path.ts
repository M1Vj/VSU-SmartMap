import { STORAGE_BUCKETS } from "@/lib/constants/storage";

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const ENCODED_PATH_SEPARATOR_PATTERN = /%(?:2f|5c|00)/i;
const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const STRICT_BUG_REPORT_PATH_PATTERN =
  /^bug-reports\/(?=[0-9a-f-]*[0-9a-f])[0-9a-f-]+\/[^/]+$/i;

function getExpectedSupabaseOrigin(): string | null {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) return null;

  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getBugScreenshotStoragePath(url: string | null): string | null {
  if (!url || typeof url !== "string") return null;
  if (CONTROL_CHAR_PATTERN.test(url) || url.includes("\\")) return null;

  let rawPath: string;
  if (SCHEME_PREFIX_PATTERN.test(url) || url.startsWith("//")) {
    const expectedOrigin = getExpectedSupabaseOrigin();
    if (!expectedOrigin) return null;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return null;
    }

    if (parsedUrl.origin !== expectedOrigin) return null;

    const expectedPrefix = `/storage/v1/object/public/${STORAGE_BUCKETS.facilityImages}/`;
    if (!parsedUrl.pathname.startsWith(expectedPrefix)) return null;

    rawPath = parsedUrl.pathname.slice(expectedPrefix.length);
  } else {
    if (url.startsWith("/") || url.includes("?") || url.includes("#")) {
      return null;
    }
    rawPath = url;
  }

  if (!rawPath || ENCODED_PATH_SEPARATOR_PATTERN.test(rawPath)) {
    return null;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  if (
    !decodedPath ||
    CONTROL_CHAR_PATTERN.test(decodedPath) ||
    decodedPath.includes("\\") ||
    decodedPath.includes("..") ||
    decodedPath.includes("//") ||
    decodedPath.includes("?") ||
    decodedPath.includes("#")
  ) {
    return null;
  }

  const segments = decodedPath.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }

  if (!STRICT_BUG_REPORT_PATH_PATTERN.test(decodedPath)) {
    return null;
  }

  return decodedPath;
}
