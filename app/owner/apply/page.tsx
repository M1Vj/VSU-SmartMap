import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

import { getAuthorizedSession } from "@/lib/auth/server";
import { canAccessOwnerArea } from "@/lib/auth/roles";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import { OwnerApplicationForm } from "@/components/owner/owner-application-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ApplicationRow = {
  id: string;
  status: "pending" | "approved" | "rejected";
  reviewer_note: string | null;
  created_at: string;
  decided_at: string | null;
};

export default async function OwnerApplyPage() {
  const session = await getAuthorizedSession();
  if (!session) redirect("/owner/login");
  if (canAccessOwnerArea(session.roles)) redirect("/owner");

  const serviceClient = getSupabaseServiceRoleClient();
  const { data: latestApplication } = await serviceClient
    .from("owner_applications")
    .select("id, status, reviewer_note, created_at, decided_at")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const application = latestApplication as ApplicationRow | null;

  return (
    <div className="px-4 py-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <header>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
            Apply as a boarding house owner
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Verification means SmartMap reviewed your identity and authority to manage the listing. It does not mean the university endorses or inspects the property.
          </p>
        </header>

        {application?.status === "pending" && (
          <Card className="border-amber-300 bg-amber-50/70 shadow-sm dark:border-amber-800 dark:bg-amber-950/30">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-amber-950 dark:text-amber-100">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                Application under review
              </CardTitle>
              <Badge className="rounded-full border-transparent bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-100">
                Pending
              </Badge>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-amber-900 dark:text-amber-200">
              <p>
                We received your owner verification application on{" "}
                {new Date(application.created_at).toLocaleDateString("en-PH", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                . An administrator is reviewing your documents and will approve access once verified.
              </p>
              {application.reviewer_note?.trim() ? (
                <p className="rounded-xl border border-amber-300/70 bg-background/70 p-3 text-foreground">
                  <span className="font-semibold">Admin note: </span>
                  {application.reviewer_note}
                </p>
              ) : null}
            </CardContent>
          </Card>
        )}

        {application?.status === "approved" && (
          <Card className="border-emerald-300 bg-emerald-50/70 shadow-sm dark:border-emerald-800 dark:bg-emerald-950/30">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-emerald-950 dark:text-emerald-100">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Application approved
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-emerald-900 dark:text-emerald-200">
              <p>Your owner application was approved. Refresh or open your owner dashboard to manage listings.</p>
              <Button asChild size="sm" className="rounded-full">
                <Link href="/owner">Go to owner dashboard</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {application?.status === "rejected" && (
          <div
            role="alert"
            className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Previous application was rejected
              </p>
              <Badge className="rounded-full border-transparent bg-red-200 text-red-950 dark:bg-red-900 dark:text-red-100">
                Rejected
              </Badge>
            </div>
            <p className="mt-2 leading-relaxed">
              <span className="font-semibold">Reviewer note: </span>
              {application.reviewer_note?.trim()
                ? application.reviewer_note
                : "No specific note was provided. Please double-check your identity document and proof of authority, then submit a new application below."}
            </p>
          </div>
        )}

        {application?.status !== "pending" && application?.status !== "approved" && (
          <OwnerApplicationForm email={session.user.email ?? ""} />
        )}
      </div>
    </div>
  );
}
