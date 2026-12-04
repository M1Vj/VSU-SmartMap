export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";

import { assertAdminAction } from "@/lib/auth/server";

const BUG_SCREENSHOT_BUCKET = "bug-report-screenshots";
const SIGNED_URL_TTL_SECONDS = 60;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRIVATE_OBJECT_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/i;
const PRIVATE_NO_STORE_HEADERS = {
  "cache-control": "private, no-store",
} as const;

type RouteContext = { params: Promise<{ id: string }> };

function unavailable() {
  return NextResponse.json(
    { error: "Screenshot unavailable." },
    { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
  );
}

function validateSignedUrl(
  rawSignedUrl: string,
  projectUrl: string,
  objectPath: string,
): string | null {
  try {
    const signedUrl = new URL(rawSignedUrl);
    const project = new URL(projectUrl);
    const allowedProtocol =
      (signedUrl.protocol === "https:" && project.protocol === "https:") ||
      (signedUrl.protocol === "http:" &&
        project.protocol === "http:" &&
        (project.hostname === "127.0.0.1" || project.hostname === "localhost"));
    const expectedPath =
      `/storage/v1/object/sign/${BUG_SCREENSHOT_BUCKET}/${objectPath}`;
    if (
      !allowedProtocol ||
      signedUrl.origin !== project.origin ||
      signedUrl.username ||
      signedUrl.password ||
      signedUrl.hash ||
      signedUrl.pathname !== expectedPath
    ) {
      return null;
    }
    return signedUrl.toString();
  } catch {
    return null;
  }
}

export async function GET(_request: Request, context: RouteContext) {
  const admin = await assertAdminAction();
  if ("error" in admin) return unavailable();

  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!projectUrl) return unavailable();

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) return unavailable();

  const { data: report, error: lookupError } = await admin.serviceClient
    .from("bug_reports")
    .select("screenshot_object_path")
    .eq("id", id)
    .maybeSingle();

  if (lookupError || !report) return unavailable();

  const objectPath = report.screenshot_object_path;
  if (
    typeof objectPath !== "string" ||
    !PRIVATE_OBJECT_PATTERN.test(objectPath) ||
    !objectPath.toLowerCase().startsWith(`${id.toLowerCase()}/`)
  ) {
    return unavailable();
  }

  const { data: signed, error: signError } = await admin.serviceClient.storage
    .from(BUG_SCREENSHOT_BUCKET)
    .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

  if (signError || !signed?.signedUrl) return unavailable();

  const verifiedSignedUrl = validateSignedUrl(
    signed.signedUrl,
    projectUrl,
    objectPath,
  );
  if (!verifiedSignedUrl) return unavailable();

  const response = NextResponse.redirect(verifiedSignedUrl, 302);
  response.headers.set("cache-control", "private, no-store");
  return response;
}
