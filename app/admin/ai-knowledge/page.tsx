import type { Metadata } from "next";
import { AdminBreadcrumbs } from "@/components/admin/admin-breadcrumbs";
import { AiKnowledgeManager } from "@/components/admin/ai-knowledge-manager";
import { requireAdminSession } from "@/lib/auth/server";
import { getAiKnowledgeEntries } from "@/lib/supabase/queries/ai-knowledge";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Knowledge | Campus SmartMap for VSU Admin",
  description: "Organize and manage categorized university facts used by the campus assistant.",
};

export default async function AiKnowledgePage() {
  const session = await requireAdminSession();
  const { data, error } = await getAiKnowledgeEntries({
    client: session.serviceClient,
  });

  if (error) {
    throw new Error(error.message);
  }

  return (
    <div className="space-y-6">
      <AdminBreadcrumbs />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold">AI Knowledge</h1>
          <p className="text-muted-foreground">
            Add and organize trusted university facts by category for the campus assistant.
          </p>
        </div>
      </div>

      <AiKnowledgeManager entries={data ?? []} />
    </div>
  );
}
