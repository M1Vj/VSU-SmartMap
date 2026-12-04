const HTTP_URL_REGEX = /^https?:\/\//i;

/**
 * Returns true when `url` is a valid http(s) URL safe to pass to `next/image`.
 */
export function isHttpImageUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && HTTP_URL_REGEX.test(url);
}

/**
 * Signed Supabase storage URLs rotate per request and contain a short-lived token,
 * so Next.js image optimization shouldn't cache/proxy them. Also treats `blob:`
 * local previews as unoptimized.
 */
export function isSignedSupabaseUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith("blob:")) return true;
  return (
    url.includes("/storage/v1/object/sign/") ||
    /[?&]token=/i.test(url)
  );
}
