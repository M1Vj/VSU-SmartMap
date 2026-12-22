import { assertAdminAction } from "@/lib/auth/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import { bucket, failure, noStore, uuid } from "@/lib/campus-photos";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const missing = () => failure("Photo unavailable.", 404);
  const { id } = await context.params;
  if (!uuid.test(id)) return missing();
  try {
    const db = getSupabaseServiceRoleClient();
    const { data, error } = await db.from("campus_photos").select("status").eq("id", id).maybeSingle();
    if (error || !data || (data.status !== "approved" &&
        (data.status !== "pending" || "error" in await assertAdminAction()))) return missing();
    const photo = await db.storage.from(bucket).download(id + ".webp");
    if (!photo.data || photo.error) return missing();
    return new Response(photo.data, { headers: {
      ...noStore, "content-type": "image/webp", "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    } });
  } catch { return missing(); }
}
