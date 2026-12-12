import { createHash } from "node:crypto";
import sharp from "sharp";
import { inspectSuggestionImage, UploadPolicyError } from "@/lib/uploads/policy";

export const bucket = "campus-photos";
export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export const angles = ["front", "side", "back", "entrance"];
export const reasons = ["Wrong pin", "Duplicate", "Unclear view", "Privacy concern", "Unrelated content", "Rights issue"];
export const noStore = { "cache-control": "private, no-store" };

export function failure(error = "Campus photos are temporarily unavailable.", status = 503) {
  return Response.json({ error }, { status, headers: noStore });
}

export function sameSite(request: Request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

export async function preparePhoto(file: File) {
  if (file.size > 3 * 1024 * 1024) throw new UploadPolicyError("Choose a photo under 3 MB.", 413);
  const { bytes, width, height } = await inspectSuggestionImage(file);
  if (Math.min(width, height) < 480 || Math.max(width, height) < 720) {
    throw new UploadPolicyError("Use a larger photo, at least 720 × 480 in either orientation.");
  }
  // Reduce originals to a metadata-free reference image. Reject near-blank frames,
  // not low-saturation buildings. Deciding whether the subject belongs is human work.
  const photo = sharp(bytes);
  const scan = await photo.clone().resize(64, 64, { fit: "fill" }).greyscale().raw().toBuffer();
  const mean = scan.reduce((sum, n) => sum + n, 0) / scan.length;
  if (scan.reduce((sum, n) => sum + (n - mean) ** 2, 0) < 36 * scan.length) {
    throw new UploadPolicyError("The photo looks blank. Try a well-lit exterior view.");
  }
  const normalized = await photo.resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 }).toBuffer();
  if (normalized.length > 786432) throw new UploadPolicyError("Choose a smaller photo.", 413);
  return { bytes: normalized, fingerprint: createHash("sha256").update(normalized).digest("hex") };
}
