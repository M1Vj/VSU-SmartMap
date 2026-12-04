import type { Metadata } from "next";

import { AdminBreadcrumbs } from "@/components/admin/admin-breadcrumbs";
import { BugReportsTable } from "@/components/admin/bugs/bug-reports-table";
import { requireAdminSession } from "@/lib/auth/server";
import type { BugReport } from "@/lib/types/bug-report";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bug Reports | Campus SmartMap for VSU Admin",
  description: "View and manage bug reports submitted by users.",
};

export default async function BugReportsPage() {
  const session = await requireAdminSession();

  const { data, error } = await session.serviceClient
    .from("bug_reports")
    .select("*")
    .order("created_at", { ascending: false });

  const initialReports = (data ?? []) as BugReport[];
  const initialError = error ? "Failed to load bug reports." : null;

  return (
    <div className="space-y-6">
      <AdminBreadcrumbs />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold">Bug Reports</h1>
          <p className="text-muted-foreground">
            View and manage bug reports submitted by users.
          </p>
        </div>
      </div>
      <BugReportsTable
        initialReports={initialReports}
        initialError={initialError}
      />
    </div>
  );
}
