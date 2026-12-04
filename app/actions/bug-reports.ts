"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { STORAGE_BUCKETS } from "@/lib/constants/storage";
import { consumeRateLimit, getTrustedClientIp } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import { verifyTurnstileToken } from "@/lib/turnstile";
import {
  MAX_IMAGE_BYTES,
  UploadPolicyError,
  inspectSuggestionImage,
} from "@/lib/uploads/policy";

const BUG_REPORT_WINDOW_SECONDS = 60 * 60;
const BUG_REPORT_REQUEST_LIMIT = 10;
const BUG_REPORT_BYTE_LIMIT = MAX_IMAGE_BYTES;
const MAX_JSON_FIELD_LENGTH = 8_192;

const FORGED_FIELDS = [
  "id",
  "status",
  "screenshot_url",
  "screenshotUrl",
  "created_at",
  "updated_at",
] as const;

const GENERIC_SUBMIT_ERROR = "Unable to submit report. Please try again.";
const INVALID_INPUT_ERROR = "Please check the report details and try again.";
const CAPTCHA_ERROR = "Captcha verification failed. Please complete it again.";
const RATE_LIMIT_ERROR = "Too many reports submitted. Please try again later.";

const severitySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

const coordinatesSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  })
  .strict();

const deviceInfoSchema = z
  .object({
    userAgent: z.string().trim().max(512).optional(),
    pathname: z.string().trim().max(500).optional(),
    viewport: z.string().trim().max(64).optional(),
    screen: z.string().trim().max(64).optional(),
    language: z.string().trim().max(64).optional(),
    timestamp: z.string().trim().max(64).optional(),
  })
  .strict();

const userDetailsSchema = z
  .object({
    report_type: z.enum(["bug", "navigation"]).optional(),
    category: z.string().trim().max(100).nullable().optional(),
    issue_type: z
      .enum(["incorrect_path", "missing_path", "closed_path", "accessibility", "other"])
      .nullable()
      .optional(),
    from_text: z.string().trim().max(200).nullable().optional(),
    to_text: z.string().trim().max(200).nullable().optional(),
    mode: z.enum(["walking", "driving"]).nullable().optional(),
    destination_id: z.string().trim().max(128).nullable().optional(),
    start: coordinatesSchema.nullable().optional(),
    end: coordinatesSchema.nullable().optional(),
    route_index: z.number().int().min(0).max(50).nullable().optional(),
    route_count: z.number().int().min(0).max(50).nullable().optional(),
    total_distance_meters: z.number().finite().min(0).max(1_000_000).nullable().optional(),
    reporter_email: z.string().trim().email().max(254).nullable().optional(),
    reporter_contact: z.string().trim().max(200).nullable().optional(),
    page_url: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const bugReportSubmissionSchema = z
  .object({
    title: z.string().trim().min(5).max(240),
    description: z.string().trim().min(10).max(5_000),
    severity: severitySchema.default("LOW"),
    turnstileToken: z.string().trim().min(1).max(4_096),
    turnstileIdempotencyKey: z.string().trim().min(1).max(128).optional(),
    deviceInfo: deviceInfoSchema.nullable().optional(),
    userDetails: userDetailsSchema.nullable().optional(),
  })
  .strict();

export type SubmitBugReportResult =
  | { success: true; data: { id: string } }
  | { success: false; error: string; captchaError?: boolean };

function readOptionalString(
  formData: FormData,
  key: string,
): { ok: true; value: string | undefined } | { ok: false } {
  const entry = formData.get(key);
  if (entry === null) return { ok: true, value: undefined };
  if (typeof entry !== "string") return { ok: false };
  const trimmed = entry.trim();
  return { ok: true, value: trimmed.length > 0 ? trimmed : undefined };
}

function readOptionalJsonObject(
  formData: FormData,
  key: string,
): { ok: true; value: Record<string, unknown> | undefined } | { ok: false } {
  const raw = readOptionalString(formData, key);
  if (!raw.ok) return { ok: false };
  if (raw.value === undefined) return { ok: true, value: undefined };
  if (raw.value.length > MAX_JSON_FIELD_LENGTH) return { ok: false };

  try {
    const parsed: unknown = JSON.parse(raw.value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

export async function submitBugReportAction(
  formData: FormData,
): Promise<SubmitBugReportResult> {
  if (!(formData instanceof FormData)) {
    return { success: false, error: INVALID_INPUT_ERROR };
  }

  for (const field of FORGED_FIELDS) {
    if (formData.has(field)) {
      return { success: false, error: INVALID_INPUT_ERROR };
    }
  }

  const titleField = readOptionalString(formData, "title");
  const descriptionField = readOptionalString(formData, "description");
  const severityField = readOptionalString(formData, "severity");
  const turnstileTokenField = readOptionalString(formData, "turnstileToken");
  const turnstileIdempotencyKeyField = readOptionalString(
    formData,
    "turnstileIdempotencyKey",
  );
  const deviceInfoField = readOptionalJsonObject(formData, "deviceInfo");
  const userDetailsField = readOptionalJsonObject(formData, "userDetails");

  if (
    !titleField.ok ||
    !descriptionField.ok ||
    !severityField.ok ||
    !turnstileTokenField.ok ||
    !turnstileIdempotencyKeyField.ok ||
    !deviceInfoField.ok ||
    !userDetailsField.ok
  ) {
    return { success: false, error: INVALID_INPUT_ERROR };
  }

  const screenshotEntry = formData.get("screenshot");
  let screenshotFile: File | null = null;
  if (screenshotEntry !== null) {
    if (!(screenshotEntry instanceof File)) {
      return { success: false, error: INVALID_INPUT_ERROR };
    }
    if (screenshotEntry.size > 0) {
      if (screenshotEntry.size > MAX_IMAGE_BYTES) {
        return { success: false, error: "Image is too large." };
      }
      screenshotFile = screenshotEntry;
    }
  }

  const parsed = bugReportSubmissionSchema.safeParse({
    title: titleField.value ?? "",
    description: descriptionField.value ?? "",
    severity: severityField.value ?? "LOW",
    turnstileToken: turnstileTokenField.value ?? "",
    turnstileIdempotencyKey: turnstileIdempotencyKeyField.value,
    deviceInfo: deviceInfoField.value,
    userDetails: userDetailsField.value,
  });

  if (!parsed.success) {
    return { success: false, error: INVALID_INPUT_ERROR };
  }

  let uploadedPath: string | null = null;
  let serviceClient: ReturnType<typeof getSupabaseServiceRoleClient> | null = null;

  try {
    const verification = await verifyTurnstileToken(
      parsed.data.turnstileToken,
      parsed.data.turnstileIdempotencyKey,
    );
    if (!verification.success) {
      return { success: false, error: CAPTCHA_ERROR, captchaError: true };
    }

    const requestHeaders = await headers();
    const ip = getTrustedClientIp(requestHeaders);
    if (!ip) {
      return { success: false, error: GENERIC_SUBMIT_ERROR };
    }

    const quota = await consumeRateLimit({
      scope: "public:bug-report",
      subject: ip,
      requestLimit: BUG_REPORT_REQUEST_LIMIT,
      byteLimit: BUG_REPORT_BYTE_LIMIT,
      windowSeconds: BUG_REPORT_WINDOW_SECONDS,
      costBytes: screenshotFile ? screenshotFile.size : 0,
    });
    if (!quota.allowed) {
      return { success: false, error: RATE_LIMIT_ERROR };
    }

    const inspectedScreenshot = screenshotFile
      ? await inspectSuggestionImage(screenshotFile)
      : null;

    const reportId = randomUUID();
    serviceClient = getSupabaseServiceRoleClient();
    let screenshotUrl: string | null = null;

    if (inspectedScreenshot) {
      const uploadId = randomUUID();
      const objectPath = `bug-reports/${reportId}/${uploadId}.${inspectedScreenshot.format}`;

      const { error: uploadError } = await serviceClient.storage
        .from(STORAGE_BUCKETS.facilityImages)
        .upload(objectPath, inspectedScreenshot.bytes, {
          upsert: false,
          contentType: inspectedScreenshot.contentType,
          cacheControl: "3600",
        });

      if (uploadError) {
        return { success: false, error: GENERIC_SUBMIT_ERROR };
      }

      uploadedPath = objectPath;

      const { data: publicUrlData } = serviceClient.storage
        .from(STORAGE_BUCKETS.facilityImages)
        .getPublicUrl(objectPath);

      if (!publicUrlData?.publicUrl) {
        await serviceClient.storage
          .from(STORAGE_BUCKETS.facilityImages)
          .remove([objectPath])
          .catch(() => {});
        uploadedPath = null;
        return { success: false, error: GENERIC_SUBMIT_ERROR };
      }

      screenshotUrl = publicUrlData.publicUrl;
    }

    const { error: insertError } = await serviceClient.from("bug_reports").insert({
      id: reportId,
      title: parsed.data.title,
      description: parsed.data.description,
      severity: parsed.data.severity,
      status: "OPEN",
      screenshot_url: screenshotUrl,
      device_info: parsed.data.deviceInfo ?? null,
      user_details: parsed.data.userDetails ?? null,
    });

    if (insertError) {
      if (uploadedPath) {
        try {
          await serviceClient.storage
            .from(STORAGE_BUCKETS.facilityImages)
            .remove([uploadedPath]);
        } catch {
          // Best-effort cleanup of orphaned screenshot.
        }
        uploadedPath = null;
      }
      return { success: false, error: GENERIC_SUBMIT_ERROR };
    }

    revalidatePath("/admin/bugs");
    revalidatePath("/admin");
    return { success: true, data: { id: reportId } };
  } catch (error) {
    if (uploadedPath && serviceClient) {
      try {
        await serviceClient.storage
          .from(STORAGE_BUCKETS.facilityImages)
          .remove([uploadedPath]);
      } catch {
        // Best-effort cleanup of orphaned screenshot.
      }
    }
    if (error instanceof UploadPolicyError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: GENERIC_SUBMIT_ERROR };
  }
}
