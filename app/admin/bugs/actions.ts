"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  BUG_SCREENSHOT_BUCKET,
  getBugScreenshotStoragePath,
  getPrivateBugScreenshotObjectPath,
} from "@/app/admin/bugs/screenshot-path";
import { requireAdminSession } from "@/lib/auth/server";
import { STORAGE_BUCKETS } from "@/lib/constants/storage";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import type { BugStatus } from "@/lib/types/bug-report";

export type BugReportStatus = BugStatus;

type ActionResult = {
  success?: true;
  error?: string;
};

const bugIdSchema = z.string().uuid();
const bugStatusSchema = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]);
const updateBugStatusSchema = z.object({
  bugId: bugIdSchema,
  status: bugStatusSchema,
});

export async function updateBugReportStatusAction(
  bugId: string,
  status: BugReportStatus,
): Promise<ActionResult> {
  await requireAdminSession();

  const parsed = updateBugStatusSchema.safeParse({ bugId, status });
  if (!parsed.success) {
    return { error: "Invalid bug report status update." };
  }

  const adminClient = getSupabaseServiceRoleClient();
  const { data, error } = await adminClient
    .from("bug_reports")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.bugId)
    .select("id")
    .maybeSingle();

  if (error) {
    return { error: "Failed to update bug report status." };
  }

  if (!data) {
    return { error: "Bug report not found." };
  }

  revalidatePath("/admin/bugs");
  revalidatePath("/admin");
  return { success: true };
}

export async function deleteBugReportAction(id: string): Promise<ActionResult> {
  await requireAdminSession();

  const parsedId = bugIdSchema.safeParse(id);
  if (!parsedId.success) {
    return { error: "Invalid bug report ID." };
  }

  const adminClient = getSupabaseServiceRoleClient();
  const { data: report, error: fetchError } = await adminClient
    .from("bug_reports")
    .select("id, screenshot_object_path, screenshot_url")
    .eq("id", parsedId.data)
    .maybeSingle();

  if (fetchError) {
    return { error: "Failed to load bug report." };
  }

  if (!report) {
    return { error: "Bug report not found." };
  }

  const { error: deleteError } = await adminClient
    .from("bug_reports")
    .delete()
    .eq("id", parsedId.data);

  if (deleteError) {
    return { error: "Failed to delete bug report." };
  }

  const privateObjectPath = getPrivateBugScreenshotObjectPath(
    report.screenshot_object_path,
  );
  if (privateObjectPath) {
    try {
      await adminClient.storage
        .from(BUG_SCREENSHOT_BUCKET)
        .remove([privateObjectPath]);
    } catch {
      // Best-effort storage cleanup after row deletion.
    }
  }

  const legacyScreenshotPath = getBugScreenshotStoragePath(report.screenshot_url);
  if (legacyScreenshotPath) {
    try {
      await adminClient.storage
        .from(STORAGE_BUCKETS.facilityImages)
        .remove([legacyScreenshotPath]);
    } catch {
      // Best-effort storage cleanup after row deletion.
    }
  }

  revalidatePath("/admin/bugs");
  revalidatePath("/admin");
  return { success: true };
}
