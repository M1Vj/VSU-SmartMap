import { randomUUID } from "node:crypto";
import { getSupabaseServerClient, getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import { angles, bucket, failure, noStore, preparePhoto, sameSite, uuid } from "@/lib/campus-photos";
import { consumeRateLimit, getTrustedClientIp } from "@/lib/security/rate-limit";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { readBoundedRequestBody, UploadPolicyError } from "@/lib/uploads/policy";

export const runtime = "nodejs";

async function account() {
  const { data, error } = await (await getSupabaseServerClient()).auth.getUser();
  return error || data.user?.is_anonymous ? null : data.user;
}

export async function GET(request: Request) {
  const facility = new URL(request.url).searchParams.get("facilityId");
  if (!facility || !uuid.test(facility)) return failure("Choose a SmartMap pin.", 400);
  try {
    const db = getSupabaseServiceRoleClient();
    const [user, gallery] = await Promise.all([
      account(),
      db.from("campus_photos").select("id,angle").eq("facility_id", facility)
        .eq("status", "approved").order("created_at", { ascending: false }).limit(12),
    ]);
    if (gallery.error) return failure();
    const result = { photos: gallery.data, signedIn: !!user, points: 0, mine: [] };
    if (!user) return Response.json(result, { headers: noStore });
    const [mine, credits] = await Promise.all([
      db.from("campus_photos").select("angle,status,reason").eq("contributor", user.id)
        .eq("facility_id", facility).order("created_at", { ascending: false }).limit(12),
      db.from("campus_photos").select("id", { head: true, count: "exact" })
        .eq("contributor", user.id).eq("status", "approved"),
    ]);
    if (mine.error || credits.error) return failure();
    return Response.json({ ...result, mine: mine.data, points: (credits.count ?? 0) * 10 }, { headers: noStore });
  } catch { return failure(); }
}

export async function POST(request: Request) {
  if (!sameSite(request)) return failure("Submit from SmartMap.", 403);
  try {
    const user = await account();
    if (!user) return failure("Sign in to contribute.", 401);
    const ip = getTrustedClientIp(request.headers);
    if (!ip) return failure("Unable to verify request.", 400);
    const limit = await consumeRateLimit({ scope: "public:campus-photos", subject: ip,
      requestLimit: 16, windowSeconds: 900 });
    if (!limit.allowed) return failure("Too many attempts. Try again later.", 429);
    const type = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data;/i.test(type)) return failure("Use the photo form.", 400);
    const raw = await readBoundedRequestBody(request);
    if (raw.length > 3 * 1024 * 1024 + 16384) return failure("Choose a smaller file.", 413);
    const form = await new Response(Uint8Array.from(raw), { headers: { "content-type": type } })
      .formData().catch(() => null);
    const facility = form?.get("facilityId"), angle = form?.get("angle"), source = form?.get("source");
    const file = form?.get("file"), token = form?.get("turnstileToken");
    if (typeof facility !== "string" || !uuid.test(facility) ||
        typeof angle !== "string" || !angles.includes(angle) || !["map", "game"].includes(String(source)) ||
        form?.get("consent") !== "yes" || !(file instanceof File) ||
        typeof token !== "string" || !token || token.length > 4096) return failure("Check your photo and pin.", 400);
    if (!(await verifyTurnstileToken(token)).success) return failure("Verification failed. Try again.", 403);
    const db = getSupabaseServiceRoleClient();
    const pin = await db.from("facilities").select("id").eq("id", facility).maybeSingle();
    if (pin.error) return failure();
    if (!pin.data) return failure("Pin unavailable.", 404);
    const { bytes, fingerprint } = await preparePhoto(file);
    const id = randomUUID(), path = id + ".webp";
    const storage = db.storage.from(bucket);
    const upload = await storage.upload(path, bytes, { contentType: "image/webp", upsert: false, cacheControl: "0" });
    if (upload.error) return failure();
    // A committed row is always backed by an object. Never delete on ambiguous transport failure.
    const { error } = await db.from("campus_photos").insert({
      id, facility_id: facility, angle, source, contributor: user.id, fingerprint, consent_version: "campus-v1",
    });
    if (error) {
      if (error.code) await storage.remove([path]);
      if (error.code === "23505") return failure("This photo or view is already on file.", 409);
      if (error.code === "P0001") return failure("Eight photos per day. Try again tomorrow.", 429);
      return failure();
    }
    return Response.json({ status: "pending" }, { status: 201, headers: noStore });
  } catch (error) {
    return error instanceof UploadPolicyError ? failure(error.message, error.status) : failure();
  }
}
