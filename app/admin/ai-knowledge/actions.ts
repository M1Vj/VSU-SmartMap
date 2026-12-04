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
import {
  AI_KNOWLEDGE_CATEGORY_VALUES,
  DEFAULT_AI_KNOWLEDGE_CATEGORY,
} from "@/lib/types/ai-knowledge";

type ActionResult<T> = {
  data?: T;
  error?: string;
};

const GENERIC_SAVE_ERROR = "Unable to save knowledge entry. Please try again.";
const GENERIC_DELETE_ERROR = "Unable to delete knowledge entry. Please try again.";
const INVALID_ENTRY_ERROR =
  "Invalid knowledge entry. Check the title, category, content, and priority.";

const entryIdSchema = z.string().uuid();

const knowledgeBaseFields = {
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(200, "Title must be 200 characters or fewer"),
  category: z.enum(AI_KNOWLEDGE_CATEGORY_VALUES),
  content: z
    .string()
    .trim()
    .min(10, "Content must be at least 10 characters")
    .max(4000, "Content must be 4000 characters or fewer"),
  keywords: z.array(z.string().trim().min(1).max(80)).max(20),
  source: z.string().trim().max(160).optional().nullable(),
  isActive: z.boolean(),
  priority: z.coerce.number().int().min(0).max(100),
};

const knowledgeSchema = z.object({
  ...knowledgeBaseFields,
  category: knowledgeBaseFields.category.default(DEFAULT_AI_KNOWLEDGE_CATEGORY),
  keywords: knowledgeBaseFields.keywords.default([]),
  isActive: knowledgeBaseFields.isActive.default(true),
  priority: knowledgeBaseFields.priority.default(0),
});

const knowledgeUpdateSchema = z.object(knowledgeBaseFields).partial();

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
    return { error: INVALID_ENTRY_ERROR };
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

  const parsed = knowledgeUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: INVALID_ENTRY_ERROR };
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
