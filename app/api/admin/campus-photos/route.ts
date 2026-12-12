import { assertAdminAction } from "@/lib/auth/server";
import { bucket, failure, noStore, reasons, sameSite, uuid } from "@/lib/campus-photos";

export async function GET(request: Request) {
  const admin = await assertAdminAction();
  if ("error" in admin) return failure("Unauthorized.", 403);
  const params = new URL(request.url).searchParams;
  const status = params.get("status");
  const page = Number(params.get("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0 || page > 10000) return failure("Invalid page.", 400);
  if (status !== "pending" && status !== "approved" && status !== "cleanup") return failure("Invalid queue.", 400);
  const query = admin.serviceClient.from("campus_photos")
    .select("id,facility_id,angle,source,created_at,facilities(name)")
    .eq("status", status === "cleanup" ? "rejected" : status);
  if (status === "cleanup") query.eq("cleanup_pending", true);
  const { data, error } = await query.order("created_at", { ascending: status === "pending" })
    .order("id").range(page * 30, page * 30 + 29);
  if (error) return failure();
  return Response.json({ photos: data.map(row => ({
    id: row.id, facilityId: row.facility_id, angle: row.angle, source: row.source,
    createdAt: row.created_at, facilityName: (Array.isArray(row.facilities) ? row.facilities[0] : row.facilities)?.name ?? "Retired pin",
  })) }, { headers: noStore });
}

export async function POST(request: Request) {
  if (!sameSite(request)) return failure("Invalid origin.", 403);
  const admin = await assertAdminAction();
  if ("error" in admin) return failure("Unauthorized.", 403);
  const { id, action, reason, confirmed } = await request.json().catch(() => null) ?? {};
  if (typeof id !== "string" || !uuid.test(id) || !["approve","reject","remove","cleanup"].includes(action)
    || (action === "approve" && confirmed !== true)
    || (["remove","reject"].includes(action) && !reasons.includes(reason))) return failure("Invalid review.", 400);
  const db = admin.serviceClient;
  async function cleanup() {
    // Only called after the row has been hidden and flagged in the same transaction.
    try {
      const removed = await db.storage.from(bucket).remove([id + ".webp"]);
      if (!removed.error) {
        const cleared = await db.from("campus_photos").update({ cleanup_pending: false })
          .eq("id", id).eq("status", "rejected").select("id").maybeSingle();
        if (!cleared.error && cleared.data) return Response.json({ ok: true }, { headers: noStore });
      }
    } catch { /* Preserve the flag for retry after a transport failure. */ }
    return Response.json({ cleanupPending: true, error: "Photo hidden. Retry private file cleanup." },
      { status: 502, headers: noStore });
  }
  if (action === "cleanup") {
    const row = await db.from("campus_photos").select("id").eq("id", id)
      .eq("status", "rejected").eq("cleanup_pending", true).maybeSingle();
    if (row.error) return failure();
    if (!row.data) return failure("No cleanup pending.", 409);
    return cleanup();
  }
  const approved = action === "approve";
  const { data, error } = await db.from("campus_photos").update({
    cleanup_pending: !approved, status: approved ? "approved" : "rejected", reviewed_at: new Date().toISOString(),
    reviewed_by: admin.user.id, reason: approved ? null : reason,
  }).eq("id", id).eq("status", action === "remove" ? "approved" : "pending")
    .or("contributor.is.null,contributor.neq." + admin.user.id).select("id").maybeSingle();
  if (error) return failure();
  if (!data) return failure("Already reviewed or submitted by you.", 409);
  // Hide before deleting. A failed delete never reopens access or restores points.
  if (!approved) return cleanup();
  return Response.json({ ok: true }, { headers: noStore });
}
