"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { assertAdminAction } from "@/lib/auth/server";
import { notifyOwnerApplicationApproved } from "@/lib/notifications/service";
import { revalidateBoardingHousesCache } from "@/lib/supabase/queries/boarding-houses.server";

export type ModerationResult = {
  error?: string;
  message?: string;
};

const ADMIN_PATH = "/admin/boarding-houses";
const REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"] as const;
const reportStatusSchema = z.enum(REPORT_STATUSES);

const MISSING_REVISION_ERROR =
  "Missing listing revision token. Reload the queue and review the latest version before applying a decision.";
const INVALID_REVISION_ERROR =
  "Invalid listing revision timestamp. Reload the queue and review the latest version before applying a decision.";
const STALE_LISTING_REVIEW_ERROR =
  "This listing changed while your review was open. Reload the queue to inspect the latest version before trying again.";

export async function approveOwnerApplicationResult(formData: FormData): Promise<ModerationResult> {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing application id." };

  const { error } = await admin.serviceClient.rpc("approve_owner_application", {
    p_application_id: id,
    p_reviewer_id: admin.user.id,
    p_reviewer_note: null,
  });

  if (error) return { error: error.message };

  await notifyOwnerApplicationApproved({
    applicationId: id,
    reviewerEmail: admin.user.email,
    client: admin.serviceClient,
  });

  revalidatePath(ADMIN_PATH);
  revalidatePath("/admin/notifications");
  revalidatePath("/owner");
  return { message: "Owner application approved." };
}

export async function rejectOwnerApplicationResult(formData: FormData): Promise<ModerationResult> {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing application id." };

  const reviewerNote = String(formData.get("reviewerNote") ?? "").trim() || null;
  const { data, error } = await admin.serviceClient
    .from("owner_applications")
    .update({
      status: "rejected",
      reviewer_id: admin.user.id,
      reviewer_note: reviewerNote,
      decided_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "Owner application not found or already processed." };

  revalidatePath(ADMIN_PATH);
  revalidatePath("/owner");
  return { message: "Owner application rejected." };
}

async function moderateListingResult(
  formData: FormData,
  action: "publish" | "reject" | "unpublish" | "suspend",
  successMessage: string,
): Promise<ModerationResult> {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing listing id." };

  const rawExpectedUpdatedAt = formData.get("expectedUpdatedAt");
  const expectedUpdatedAt =
    typeof rawExpectedUpdatedAt === "string" ? rawExpectedUpdatedAt.trim() : "";
  if (!expectedUpdatedAt) {
    return { error: MISSING_REVISION_ERROR };
  }
  if (Number.isNaN(Date.parse(expectedUpdatedAt))) {
    return { error: INVALID_REVISION_ERROR };
  }

  const { data: listingRow, error: lookupError } = await admin.serviceClient
    .from("boarding_house_listings")
    .select("id, slug")
    .eq("id", id)
    .maybeSingle();

  if (lookupError) return { error: lookupError.message };
  if (!listingRow) return { error: "Listing not found." };

  const note = String(formData.get("note") ?? "").trim() || null;

  const { error } = await admin.serviceClient.rpc("moderate_boarding_house_listing", {
    p_listing_id: id,
    p_action: action,
    p_actor_id: admin.user.id,
    p_note: note,
    p_expected_updated_at: expectedUpdatedAt,
  });

  if (error) {
    const rpcCode = (error as { code?: string | null }).code;
    if (
      rpcCode === "PT409" ||
      rpcCode === "40001" ||
      error.message?.includes("Listing changed while review was open")
    ) {
      return { error: STALE_LISTING_REVIEW_ERROR };
    }
    if (error.message?.includes("Missing listing review revision token")) {
      return { error: MISSING_REVISION_ERROR };
    }
    return { error: error.message };
  }

  await revalidateBoardingHousesCache();
  revalidatePath(ADMIN_PATH);
  revalidatePath("/boarding-houses");
  if (typeof listingRow.slug === "string" && listingRow.slug) {
    revalidatePath(`/boarding-houses/${listingRow.slug}`);
  }
  revalidatePath("/owner");
  revalidatePath("/");
  return { message: successMessage };
}

export async function publishBoardingHouseListingResult(formData: FormData): Promise<ModerationResult> {
  return moderateListingResult(formData, "publish", "Listing published.");
}

export async function rejectBoardingHouseListingResult(formData: FormData): Promise<ModerationResult> {
  return moderateListingResult(formData, "reject", "Listing rejected.");
}

export async function unpublishBoardingHouseListingResult(formData: FormData): Promise<ModerationResult> {
  return moderateListingResult(formData, "unpublish", "Listing unpublished.");
}

export async function suspendBoardingHouseListingResult(formData: FormData): Promise<ModerationResult> {
  return moderateListingResult(formData, "suspend", "Listing suspended.");
}

export async function updateBoardingHouseReportResult(formData: FormData): Promise<ModerationResult> {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: admin.error };

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return { error: "Missing report id." };

  const rawStatus = formData.get("status");
  const parsedStatus = reportStatusSchema.safeParse(
    typeof rawStatus === "string" ? rawStatus.trim() : rawStatus,
  );
  if (!parsedStatus.success) {
    return { error: "Invalid report status." };
  }
  const status = parsedStatus.data;

  const reviewerNote = String(formData.get("reviewerNote") ?? "").trim() || null;
  const { data, error } = await admin.serviceClient
    .from("boarding_house_reports")
    .update({
      status,
      reviewer_id: admin.user.id,
      reviewer_note: reviewerNote,
      resolved_at: ["resolved", "dismissed"].includes(status) ? new Date().toISOString() : null,
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "Report not found." };

  revalidatePath(ADMIN_PATH);
  return { message: "Report updated." };
}

// Void-returning form-action bindings. The *Result functions above carry the
// typed {error?, message?} contract for programmatic callers; these wrappers
// log failures so they are not silently swallowed when wired to <form action>.
function logFailure(result: ModerationResult): void {
  if (result.error) {
    console.error(`[boarding-houses] moderation failed: ${result.error}`);
  }
}

export async function approveOwnerApplication(formData: FormData): Promise<void> {
  logFailure(await approveOwnerApplicationResult(formData));
}

export async function rejectOwnerApplication(formData: FormData): Promise<void> {
  logFailure(await rejectOwnerApplicationResult(formData));
}

export async function publishBoardingHouseListing(formData: FormData): Promise<void> {
  logFailure(await publishBoardingHouseListingResult(formData));
}

export async function rejectBoardingHouseListing(formData: FormData): Promise<void> {
  logFailure(await rejectBoardingHouseListingResult(formData));
}

export async function unpublishBoardingHouseListing(formData: FormData): Promise<void> {
  logFailure(await unpublishBoardingHouseListingResult(formData));
}

export async function suspendBoardingHouseListing(formData: FormData): Promise<void> {
  logFailure(await suspendBoardingHouseListingResult(formData));
}

export async function updateBoardingHouseReport(formData: FormData): Promise<void> {
  logFailure(await updateBoardingHouseReportResult(formData));
}
