"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  BUG_SCREENSHOT_BUCKET,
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

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const UUID_SOURCE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const UUID_PATTERN = new RegExp(`^${UUID_SOURCE}$`, "i");
const SAFE_LEGACY_WEBP_FILENAME = /^[a-z0-9][a-z0-9._-]*\.webp$/i;
const STORAGE_OBJECT_URL_PREFIX =
  /^\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/;
const REFERENCE_PAGE_SIZE = 200;
const BUG_MIGRATION_CLAIM_LEASE_SECONDS = 900;
const MIGRATION_IN_PROGRESS_ERROR =
  "This bug report has an active screenshot migration in progress. Wait for migration to finish and retry.";

type ClaimedBugReportRow = {
  id: string;
  screenshot_url: string | null;
  screenshot_object_path: string | null;
};

function getRpcErrorInfo(error: unknown): { code: string; message: string } {
  if (!error || typeof error !== "object") {
    return { code: "", message: "" };
  }
  const record = error as { code?: unknown; message?: unknown };
  return {
    code: typeof record.code === "string" ? record.code : "",
    message: typeof record.message === "string" ? record.message : "",
  };
}

function extractClaimedBugReportRow(
  data: unknown,
  expectedBugId: string,
): ClaimedBugReportRow | null {
  const candidate = Array.isArray(data) ? data[0] : data;
  if (!candidate || typeof candidate !== "object") return null;
  const record = candidate as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    record.id.toLowerCase() !== expectedBugId.toLowerCase()
  ) {
    return null;
  }
  return {
    id: record.id,
    screenshot_url:
      typeof record.screenshot_url === "string" ? record.screenshot_url : null,
    screenshot_object_path:
      typeof record.screenshot_object_path === "string"
        ? record.screenshot_object_path
        : null,
  };
}

async function releaseBugScreenshotMigrationClaim(
  adminClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  bugId: string,
  claimToken: string,
): Promise<void> {
  try {
    await adminClient.rpc("release_bug_screenshot_migration", {
      p_bug_id: bugId,
      p_claim_token: claimToken,
    });
  } catch (releaseError) {
    console.warn(
      "Failed to release bug report deletion claim; lease will expire automatically.",
      {
        bugId,
        message:
          releaseError instanceof Error ? releaseError.message : "unknown_error",
      },
    );
  }
}

function isAllowedProjectProtocol(value: URL, project: URL): boolean {
  if (value.protocol === "https:" && project.protocol === "https:") return true;
  if (
    value.protocol === "http:" &&
    project.protocol === "http:" &&
    (project.hostname === "127.0.0.1" || project.hostname === "localhost")
  ) {
    return true;
  }
  return false;
}

function getConfiguredSupabaseUrl(): URL | null {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!configuredUrl) return null;
  try {
    const parsed = new URL(configuredUrl);
    if (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost"))
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function hasUnsafePathSegments(objectPath: string): boolean {
  if (
    !objectPath ||
    CONTROL_CHAR_PATTERN.test(objectPath) ||
    objectPath.includes("\\") ||
    objectPath.includes("..") ||
    objectPath.includes("//")
  ) {
    return true;
  }
  const segments = objectPath.split("/");
  return segments.some(
    (segment) => segment === "" || segment === "." || segment === "..",
  );
}

function getOwnedPrivateBugScreenshotPath(
  objectPath: string | null | undefined,
  bugId: string,
): string | null {
  if (!UUID_PATTERN.test(bugId)) return null;
  const validated = getPrivateBugScreenshotObjectPath(objectPath);
  if (!validated) return null;
  const slashIndex = validated.indexOf("/");
  if (slashIndex < 1) return null;
  const folder = validated.slice(0, slashIndex).toLowerCase();
  return folder === bugId.toLowerCase() ? validated : null;
}

function getOwnedLegacyBugScreenshotPath(
  rawUrl: string | null | undefined,
  bugId: string,
): string | null {
  if (
    typeof rawUrl !== "string" ||
    !rawUrl ||
    !UUID_PATTERN.test(bugId) ||
    CONTROL_CHAR_PATTERN.test(rawUrl) ||
    rawUrl.includes("%") ||
    rawUrl.includes("\\") ||
    rawUrl.includes("..")
  ) {
    return null;
  }

  let objectPath: string;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl) || rawUrl.startsWith("//")) {
    const project = getConfiguredSupabaseUrl();
    if (!project) return null;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    if (
      !isAllowedProjectProtocol(parsed, project) ||
      parsed.origin !== project.origin ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const prefix = `/storage/v1/object/public/${STORAGE_BUCKETS.facilityImages}/`;
    if (!parsed.pathname.startsWith(prefix)) return null;
    objectPath = parsed.pathname.slice(prefix.length);
  } else {
    if (
      rawUrl.startsWith("/") ||
      rawUrl.includes("?") ||
      rawUrl.includes("#") ||
      rawUrl.includes("//")
    ) {
      return null;
    }
    objectPath = rawUrl;
  }

  if (hasUnsafePathSegments(objectPath)) return null;
  const segments = objectPath.split("/");
  if (segments.length !== 3) return null;
  const [rootSegment, folderSegment, fileSegment] = segments;
  if (rootSegment !== "bug-reports") return null;
  if (folderSegment.toLowerCase() !== bugId.toLowerCase()) return null;
  if (!SAFE_LEGACY_WEBP_FILENAME.test(fileSegment)) return null;

  return objectPath;
}

function extractLegacySourcePathForRefCheck(
  rawUrl: string | null | undefined,
): string | null {
  if (typeof rawUrl !== "string" || CONTROL_CHAR_PATTERN.test(rawUrl)) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let bucket: string = STORAGE_BUCKETS.facilityImages;
  let rawObjectPath: string | null = null;

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//")) {
    const project = getConfiguredSupabaseUrl();
    if (!project) return null;
    try {
      const value = new URL(trimmed);
      if (!isAllowedProjectProtocol(value, project) || value.origin !== project.origin) {
        return null;
      }
      const match = STORAGE_OBJECT_URL_PREFIX.exec(value.pathname);
      if (!match) return null;
      bucket = match[1];
      rawObjectPath = match[2];
    } catch {
      return null;
    }
  } else {
    if (trimmed.startsWith("/") || trimmed.includes("//")) return null;
    rawObjectPath = trimmed.split(/[?#]/, 1)[0] ?? null;
  }

  if (bucket !== STORAGE_BUCKETS.facilityImages || !rawObjectPath) return null;

  let objectPath = rawObjectPath;
  if (rawObjectPath.includes("%")) {
    try {
      objectPath = decodeURIComponent(rawObjectPath);
    } catch {
      return null;
    }
  }

  if (hasUnsafePathSegments(objectPath)) return null;
  return objectPath;
}

function isMissingStorageObjectError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  return Boolean(
    record.status === 404 ||
      record.statusCode === 404 ||
      record.statusCode === "404" ||
      (typeof record.code === "string" && record.code.toLowerCase() === "not_found") ||
      (typeof record.message === "string" &&
        record.message.toLowerCase().includes("not found")),
  );
}

async function hasOtherLegacyScreenshotReference(
  adminClient: ReturnType<typeof getSupabaseServiceRoleClient>,
  bugId: string,
  targetLegacyPath: string,
): Promise<{ ok: true; referenced: boolean } | { ok: false }> {
  for (let from = 0; ; from += REFERENCE_PAGE_SIZE) {
    const { data, error } = await adminClient
      .from("bug_reports")
      .select("id, screenshot_url")
      .neq("id", bugId)
      .not("screenshot_url", "is", null)
      .order("id", { ascending: true })
      .range(from, from + REFERENCE_PAGE_SIZE - 1);

    if (error || !Array.isArray(data)) {
      return { ok: false };
    }

    for (const row of data) {
      const refPath = extractLegacySourcePathForRefCheck(row.screenshot_url);
      if (refPath === targetLegacyPath) {
        return { ok: true, referenced: true };
      }
    }

    if (data.length < REFERENCE_PAGE_SIZE) {
      return { ok: true, referenced: false };
    }
  }
}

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
  // 1) Admin auth & input validation
  await requireAdminSession();

  const parsedId = bugIdSchema.safeParse(id);
  if (!parsedId.success) {
    return { error: "Invalid bug report ID." };
  }

  // 2) Acquire shared Postgres row-scoped claim (coordinated with cross-host
  // screenshot migration workers via a 15-minute lease) before any reads/mutations.
  const adminClient = getSupabaseServiceRoleClient();
  const claimToken = randomUUID();
  let claimData: unknown;
  let claimError: unknown;
  try {
    const rpcResult = await adminClient.rpc("claim_bug_report_for_admin_delete", {
      p_bug_id: parsedId.data,
      p_claim_token: claimToken,
      p_lease_seconds: BUG_MIGRATION_CLAIM_LEASE_SECONDS,
    });
    claimData = rpcResult.data;
    claimError = rpcResult.error;
  } catch {
    return {
      error: "Failed to lock bug report for deletion. Please retry.",
    };
  }

  if (claimError) {
    const { code, message } = getRpcErrorInfo(claimError);
    if (
      code === "PT409" ||
      code === "40001" ||
      message.includes("bug_screenshot_migration_in_progress")
    ) {
      return { error: MIGRATION_IN_PROGRESS_ERROR };
    }
    if (code === "P0002" || message.includes("bug_report_not_found")) {
      return { error: "Bug report not found." };
    }
    return {
      error: "Failed to lock bug report for deletion. Please retry.",
    };
  }

  if (
    claimData === null ||
    claimData === undefined ||
    (Array.isArray(claimData) && claimData.length === 0)
  ) {
    return { error: "Bug report not found." };
  }

  const report = extractClaimedBugReportRow(claimData, parsedId.data);
  if (!report) {
    await releaseBugScreenshotMigrationClaim(adminClient, parsedId.data, claimToken);
    return {
      error: "Failed to lock bug report for deletion. Please retry.",
    };
  }

  let deleted = false;
  try {
    // Phase A (100% read-only validation & planning under the shared row claim):
    // 3) Validate private screenshot_object_path strict <bugId>/<uuid>.webp ownership
    const privateObjectPath = getOwnedPrivateBugScreenshotPath(
      report.screenshot_object_path,
      parsedId.data,
    );
    if (report.screenshot_object_path && !privateObjectPath) {
      console.warn(
        "Skipping unowned or malformed private bug screenshot path during deletion.",
        { bugId: parsedId.data },
      );
    }

    // 4) Validate legacy screenshot_url strict bug-reports/<bugId>/<safe>.webp ownership
    const legacyScreenshotPath = getOwnedLegacyBugScreenshotPath(
      report.screenshot_url,
      parsedId.data,
    );
    if (report.screenshot_url && !legacyScreenshotPath) {
      console.warn(
        "Skipping unowned or malformed legacy bug screenshot URL during deletion.",
        { bugId: parsedId.data },
      );
    }

    // 5) Defense-in-depth mid-migration guard (also enforced in claim_bug_report_for_admin_delete)
    const hasNonNullLegacyUrl =
      typeof report.screenshot_url === "string" && report.screenshot_url.length > 0;
    if (privateObjectPath && hasNonNullLegacyUrl) {
      return { error: MIGRATION_IN_PROGRESS_ERROR };
    }

    // 6) Run live paginated cross-row legacy reference check BEFORE any Storage
    // mutation so a reference-check error aborts with zero Storage or DB writes.
    const plannedRemovals: Array<{
      bucket: string;
      path: string;
      failureMessage: string;
    }> = [];

    if (privateObjectPath) {
      plannedRemovals.push({
        bucket: BUG_SCREENSHOT_BUCKET,
        path: privateObjectPath,
        failureMessage:
          "Failed to remove bug report screenshot from storage. The report was preserved so you can retry deletion.",
      });
    }

    if (legacyScreenshotPath) {
      const refCheck = await hasOtherLegacyScreenshotReference(
        adminClient,
        parsedId.data,
        legacyScreenshotPath,
      );
      if (!refCheck.ok) {
        return {
          error:
            "Failed to verify bug screenshot references before deletion. The report was preserved so you can retry deletion.",
        };
      }

      if (refCheck.referenced) {
        console.warn(
          "Skipping legacy bug screenshot removal because another report references the same object.",
          { bugId: parsedId.data },
        );
      } else {
        plannedRemovals.push({
          bucket: STORAGE_BUCKETS.facilityImages,
          path: legacyScreenshotPath,
          failureMessage:
            "Failed to remove legacy bug report screenshot from storage. The report was preserved so you can retry deletion.",
        });
      }
    }

    // Phase B (Mutations — only after ALL Phase A read-only checks succeed):
    // 1) Delete planned owned Storage object(s) strictly BEFORE deleting the DB row
    // so any non-404 removal failure preserves the row and releases the claim for retry.
    for (const removal of plannedRemovals) {
      try {
        const { error: removeError } = await adminClient.storage
          .from(removal.bucket)
          .remove([removal.path]);
        if (removeError && !isMissingStorageObjectError(removeError)) {
          return { error: removal.failureMessage };
        }
      } catch (error) {
        if (!isMissingStorageObjectError(error)) {
          return { error: removal.failureMessage };
        }
      }
    }

    // 2) Delete bug_reports row strictly AFTER Storage cleanup succeeds, bound to our claimToken.
    const { error: deleteError, count: deletedCount } = await adminClient
      .from("bug_reports")
      .delete({ count: "exact" })
      .eq("id", parsedId.data)
      .eq("screenshot_migration_claim_token", claimToken);

    if (deleteError || deletedCount === 0) {
      return { error: "Failed to delete bug report." };
    }

    deleted = true;
  } finally {
    if (!deleted) {
      await releaseBugScreenshotMigrationClaim(adminClient, parsedId.data, claimToken);
    }
  }

  revalidatePath("/admin/bugs");
  revalidatePath("/admin");
  return { success: true };
}
