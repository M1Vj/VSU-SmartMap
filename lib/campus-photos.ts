import { createHash } from "node:crypto";
import sharp from "sharp";
import { normalizeSiteOrigin, resolveSiteUrl } from "@/lib/seo";
import {
  SHARP_IMAGE_INPUT_OPTIONS,
  UploadPolicyError,
  validateSourceImage,
} from "@/lib/uploads/policy";

export const bucket = "campus-photos";
export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export const angles = ["front", "side", "back", "entrance"];
export const reasons = ["Wrong pin", "Duplicate", "Unclear view", "Privacy concern", "Unrelated content", "Rights issue"];
export const noStore = { "cache-control": "private, no-store" };
export const maxPhotoInputBytes = 3 * 1024 * 1024;
export const maxPhotoMultipartBytes = maxPhotoInputBytes + 16 * 1024;
export const maxPhotoOutputBytes = 768 * 1024;

export function failure(error = "Campus photos are temporarily unavailable.", status = 503) {
  return Response.json({ error }, { status, headers: noStore });
}

function parseExactOrigin(raw: string | null): string | null {
  if (!raw || !/^https?:\/\//i.test(raw) || /[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username ||
      parsed.password ||
      parsed.origin !== raw
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function parseTrustedPreviewOrigin(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const hasHttps = /^https:\/\//i.test(trimmed);
  if (!hasHttps && trimmed.includes(":")) return null;
  const host = hasHttps ? trimmed.slice("https://".length) : trimmed;
  if (!host || host.length > 253 || /[/?#@:\\*]/.test(host) || !host.includes(".")) {
    return null;
  }
  const labels = host.split(".");
  const tld = labels[labels.length - 1].toLowerCase();
  if (
    labels.some((label) => !DNS_LABEL.test(label)) ||
    /^\d+$/.test(tld) ||
    tld === "localhost"
  ) {
    return null;
  }
  const origin = normalizeSiteOrigin(`https://${host}`);
  if (!origin || !origin.startsWith("https://")) return null;
  return parseExactOrigin(origin);
}

// Non-preview requests match only the repo's trusted canonical origin configuration when present
// or in production. Vercel preview deployments (VERCEL_ENV=preview) accept only the exact HTTPS
// origins of this deployment's VERCEL_URL and VERCEL_BRANCH_URL and fail closed when absent/invalid.
// Never derive expected origins from Host, X-Forwarded-Host, X-Forwarded-Proto, or Forwarded headers.
// Non-preview local/test runs without canonical site env vars fall back to request.url's origin.
export function trustedOrigins(
  request: Request,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): string[] {
  if (env.VERCEL_ENV?.trim().toLowerCase() === "preview") {
    const origins = new Set<string>();
    for (const raw of [env.VERCEL_URL, env.VERCEL_BRANCH_URL]) {
      const origin = parseTrustedPreviewOrigin(raw);
      if (origin) origins.add(origin);
    }
    return [...origins];
  }
  const configured =
    normalizeSiteOrigin(env.NEXT_PUBLIC_SITE_URL) ??
    normalizeSiteOrigin(env.VERCEL_PROJECT_PRODUCTION_URL);
  if (configured) return [configured];
  if (env.NODE_ENV === "production") return [resolveSiteUrl(env)];
  try {
    const origin = parseExactOrigin(new URL(request.url).origin);
    return origin ? [origin] : [];
  } catch {
    return [];
  }
}

export function trustedOrigin(
  request: Request,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): string | null {
  return trustedOrigins(request, env)[0] ?? null;
}

export function sameSite(
  request: Request,
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite.trim().toLowerCase() !== "same-origin") {
    return false;
  }
  const origin = parseExactOrigin(request.headers.get("origin"));
  if (!origin) return false;
  return trustedOrigins(request, env).includes(origin);
}

export async function preparePhoto(file: File) {
  const { bytes, width, height } = await validateSourceImage(file, {
    maxInputBytes: maxPhotoInputBytes,
    tooLargeMessage: "Choose a photo under 3 MB.",
  });
  if (Math.min(width, height) < 480 || Math.max(width, height) < 720) {
    throw new UploadPolicyError("Use a larger photo, at least 720 × 480 in either orientation.");
  }
  // Reduce originals to a metadata-free reference image in a single resize + WebP pass.
  // Flatten alpha only on the luminance scan so transparent frames cannot bypass blank rejection.
  // Reject near-blank frames, not low-saturation buildings. Deciding whether the subject belongs is human work.
  const photo = sharp(bytes, SHARP_IMAGE_INPUT_OPTIONS).rotate();
  let scan: Buffer;
  try {
    scan = await photo
      .clone()
      .flatten({ background: "#ffffff" })
      .resize(64, 64, { fit: "fill" })
      .greyscale()
      .raw()
      .toBuffer();
  } catch {
    throw new UploadPolicyError("File is not a valid supported image.");
  }
  if (scan.length === 0) {
    throw new UploadPolicyError("File is not a valid supported image.");
  }
  const mean = scan.reduce((sum, n) => sum + n, 0) / scan.length;
  if (scan.reduce((sum, n) => sum + (n - mean) ** 2, 0) < 36 * scan.length) {
    throw new UploadPolicyError("The photo looks blank. Try a well-lit exterior view.");
  }
  let normalized: Buffer;
  try {
    normalized = await photo
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    throw new UploadPolicyError("File is not a valid supported image.");
  }
  if (normalized.byteLength < 1) {
    throw new UploadPolicyError("File is not a valid supported image.");
  }
  if (normalized.byteLength > maxPhotoOutputBytes) {
    throw new UploadPolicyError("Choose a smaller photo.", 413);
  }
  return { bytes: normalized, fingerprint: createHash("sha256").update(normalized).digest("hex") };
}
