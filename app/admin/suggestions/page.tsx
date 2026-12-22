import type { Metadata } from "next";
import { AdminBreadcrumbs } from "@/components/admin/admin-breadcrumbs";
import { CampusPhotoReview } from "@/components/admin/campus-photo-review";
import { SuggestionsTable } from "@/components/admin/suggestions/suggestions-table";
import { requireAdminSession } from "@/lib/auth/server";
import { getFacilitiesByIds } from "@/lib/supabase/queries/facilities";
import { getSuggestions } from "@/lib/supabase/queries/suggestions";

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "Suggestions | Campus SmartMap for VSU Admin",
  description: "Review pending facility additions and edits.",
};

export default async function SuggestionsPage() {
  const { serviceClient: client } = await requireAdminSession();

  const { data: suggestions, error } = await getSuggestions({ status: "PENDING", client });

  if (error) {
    throw new Error(error.message);
  }

  const targetIds = Array.from(
    new Set(
      (suggestions ?? [])
        .map((suggestion) => suggestion.targetId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const { data: facilities } = await getFacilitiesByIds({
    ids: targetIds,
    client,
  });

  const facilityNames = Object.fromEntries(
    (facilities ?? []).map((facility) => [facility.id, facility.name]),
  );

  return (
    <div className="space-y-6">
      <AdminBreadcrumbs />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold">Suggestions</h1>
          <p className="text-muted-foreground">Review pending facility additions and edits.</p>
        </div>
      </div>

      <CampusPhotoReview />
      <SuggestionsTable suggestions={suggestions ?? []} facilityNames={facilityNames} />
    </div>
  );
}
