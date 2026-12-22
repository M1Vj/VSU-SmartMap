import { updateSession } from "@/lib/supabase/middleware";
import { NextRequest } from "next/server";

function buildContentSecurityPolicy(nonce: string): string {
  // React reconstructs server component stacks with eval in next dev only.
  const debugSources = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}'${debugSources} https://challenges.cloudflare.com https://va.vercel-scripts.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com https://vitals.vercel-insights.com https://va.vercel-scripts.com https://api.geoapify.com https://api.openrouteservice.org https://routing.openstreetmap.de https://server.arcgisonline.com https://tiles.openfreemap.org https://*.openfreemap.org https://tile.openstreetmap.org https://*.openstreetmap.org https://*.basemaps.cartocdn.com",
    "frame-src https://challenges.cloudflare.com",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function applySecurityHeaders(headers: Headers, nonce: string): void {
  headers.set("content-security-policy", buildContentSecurityPolicy(nonce));
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set(
    "permissions-policy",
    "camera=(), geolocation=(self), microphone=(), payment=(), usb=()",
  );
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (process.env.NODE_ENV === "production") {
    headers.set(
      "strict-transport-security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
}

function generateCspNonce(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(16)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function proxy(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const nonce = generateCspNonce();
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);
  // Next.js reads the nonce for its inline bootstrap and flight scripts from
  // the request's CSP header, so the renderer and the response share one
  // per-request value.
  headers.set("content-security-policy", buildContentSecurityPolicy(nonce));
  const forwardedRequest = new NextRequest(request, { headers });
  const response = await updateSession(forwardedRequest);
  response.headers.set("x-request-id", requestId);
  applySecurityHeaders(response.headers, nonce);
  return response;
}

export const config = {
  matcher: [
    /*
     * Always run proxy/middleware on privileged and API route trees even when
     * the path ends with an image-like extension (e.g. /admin/suggestions/x.png).
     */
    "/admin/:path*",
    "/owner/:path*",
    "/api/:path*",
    /*
     * Match all other request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images - .svg, .png, .jpg, .jpeg, .gif, .webp
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
