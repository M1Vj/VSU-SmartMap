import { NextResponse, type NextRequest } from "next/server";

import { assertAdminAction } from "@/lib/auth/server";
import { buildBugIncidentExport, exportBugIncidentsCsv } from "@/lib/observability/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE_NO_STORE_HEADERS = {
  "cache-control": "private, no-store",
} as const;

export async function GET(request: NextRequest) {
  const admin = await assertAdminAction();
  if ("error" in admin) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const format = searchParams.get("format") ?? "json";
  const incidentId = searchParams.get("incidentId") ?? searchParams.get("id");

  if (format === "csv") {
    try {
      const { csv, truncated } = await exportBugIncidentsCsv();
      return new NextResponse(csv, {
        headers: {
          ...PRIVATE_NO_STORE_HEADERS,
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="smartmap-bug-incidents.csv"`,
          ...(truncated ? { "x-export-truncated": "true" } : {}),
        },
      });
    } catch {
      return NextResponse.json(
        { error: "Failed to export incident logs." },
        { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }
  }

  if (!incidentId) {
    return NextResponse.json(
      { error: "incidentId is required for JSON export." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  if (!UUID_PATTERN.test(incidentId)) {
    return NextResponse.json(
      { error: "Invalid incidentId." },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  let exported: Awaited<ReturnType<typeof buildBugIncidentExport>>;
  try {
    exported = await buildBugIncidentExport(incidentId);
  } catch {
    return NextResponse.json(
      { error: "Failed to export incident." },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  if (!exported) {
    return NextResponse.json(
      { error: "Incident not found." },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(exported, {
    headers: {
      ...PRIVATE_NO_STORE_HEADERS,
      "content-disposition": `attachment; filename="smartmap-incident-${incidentId}.json"`,
    },
  });
}
