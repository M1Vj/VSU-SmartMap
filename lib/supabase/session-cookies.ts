import type { SetAllCookies } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";

const NO_STORE = "private, no-cache, no-store, must-revalidate, max-age=0";

// Supabase may write multiple batches before we know whether to redirect.
export function createSessionCookies(request?: NextRequest) {
  const pending: Parameters<SetAllCookies>[0] = [];
  const cache = new Headers();

  function setAll(cookies: typeof pending, headers?: Record<string, string>) {
    if (cookies.length === 0) return;
    for (const { name, value } of cookies) request?.cookies.set(name, value);
    pending.push(...cookies);

    // Older SSR releases supply cookies only. Never forward unrelated headers.
    for (const [name, value] of Object.entries(headers ?? {})) {
      if (["cache-control", "expires", "pragma"].includes(name.toLowerCase())) {
        cache.set(name, value);
      }
    }
  }

  function apply(response: NextResponse) {
    if (pending.length === 0) return response;
    for (const { name, value, options } of pending) {
      response.cookies.set(name, value, options);
    }
    const policy = cache.get("cache-control");
    response.headers.set(
      "Cache-Control",
      policy && /(?:^|,)\s*no-store\s*(?:,|$)/i.test(policy) ? policy : NO_STORE,
    );
    response.headers.set("Expires", cache.get("expires") || "0");
    response.headers.set("Pragma", cache.get("pragma") || "no-cache");
    return response;
  }

  return { setAll, apply };
}
