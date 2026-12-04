"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  purgeChatAnswerCache,
  revalidateAiKnowledgeCache,
} from "@/lib/supabase/queries/ai-knowledge.server";
import {
  createAiKnowledgeEntry,
  deleteAiKnowledgeEntry,
  updateAiKnowledgeEntry,
} from "@/lib/supabase/queries/ai-knowledge";
import { assertAdminAction } from "@/lib/auth/server";

type ActionResult<T> = {
  data?: T;
  error?: string;
};

const GENERIC_SAVE_ERROR = "Unable to save knowledge entry. Please try again.";
const GENERIC_DELETE_ERROR = "Unable to delete knowledge entry. Please try again.";

const entryIdSchema = z.string().uuid();

const knowledgeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(200, "Title must be 200 characters or fewer"),
  content: z
    .string()
    .trim()
    .min(10, "Content must be at least 10 characters")
    .max(4000, "Content must be 4000 characters or fewer"),
  keywords: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  source: z.string().trim().max(160).optional().nullable(),
  isActive: z.boolean().default(true),
  priority: z.coerce.number().int().min(0).max(100).default(0),
});

async function requireAdmin() {
  const admin = await assertAdminAction();
  if ("error" in admin) return admin;
  return { client: admin.serviceClient };
}

export async function createAiKnowledgeAction(input: unknown): Promise<ActionResult<unknown>> {
  const admin = await requireAdmin();
  if ("error" in admin) return { error: admin.error };

  const parsed = knowledgeSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "Invalid knowledge entry. Check the title, content, and priority." };
  }

  const result = await createAiKnowledgeEntry(parsed.data, admin.client);
  if (result.error) return { error: GENERIC_SAVE_ERROR };

  await revalidateAiKnowledgeCache();
  await purgeChatAnswerCache(admin.client);
  revalidatePath("/admin/ai-knowledge");
  return { data: result.data };
}

export async function updateAiKnowledgeAction(
  id: string,
  input: unknown
): Promise<ActionResult<unknown>> {
  const admin = await requireAdmin();
  if ("error" in admin) return { error: admin.error };

  const parsedId = entryIdSchema.safeParse(id);
  if (!parsedId.success) {
    return { error: "Invalid knowledge entry ID." };
  }

  const parsed = knowledgeSchema.partial().safeParse(input);
  if (!parsed.success) {
    return { error: "Invalid knowledge entry. Check the title, content, and priority." };
  }

  const result = await updateAiKnowledgeEntry(parsedId.data, parsed.data, admin.client);
  if (result.error) return { error: GENERIC_SAVE_ERROR };

  await revalidateAiKnowledgeCache();
  await purgeChatAnswerCache(admin.client);
  revalidatePath("/admin/ai-knowledge");
  return { data: result.data };
}

export async function deleteAiKnowledgeAction(id: string): Promise<ActionResult<void>> {
  const admin = await requireAdmin();
  if ("error" in admin) return { error: admin.error };

  const parsedId = entryIdSchema.safeParse(id);
  if (!parsedId.success) {
    return { error: "Invalid knowledge entry ID." };
  }

  const result = await deleteAiKnowledgeEntry(parsedId.data, admin.client);
  if (result.error) return { error: GENERIC_DELETE_ERROR };

  await revalidateAiKnowledgeCache();
  await purgeChatAnswerCache(admin.client);
  revalidatePath("/admin/ai-knowledge");
  return {};
}
