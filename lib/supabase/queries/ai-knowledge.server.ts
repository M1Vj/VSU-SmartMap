import "server-only";

import { revalidateTag, unstable_cache, updateTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { QueryError } from "./query-error";
import type { AiKnowledgeChatContext } from "@/lib/types/ai-knowledge";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import {
  clampAiKnowledgeLimit,
  getAiKnowledgeForChat,
  normalizeError,
} from "./ai-knowledge";

type BaseResult<T> = { data: T | null; error: QueryError | null };

const getCachedAiKnowledgeForChat = unstable_cache(
  async (query: string, limit = 5): Promise<AiKnowledgeChatContext[]> => {
    const client = getSupabaseServiceRoleClient();
    const { data, error } = await getAiKnowledgeForChat({
      query,
      limit: clampAiKnowledgeLimit(limit),
      client,
    });

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error("Unable to load AI knowledge");
    }

    return data;
  },
  ["ai-knowledge-chat-context"],
  {
    tags: ["ai-knowledge"],
    revalidate: 3600,
  }
);

function toPostgrestError(error: unknown): QueryError {
  if (error && typeof error === "object" && "message" in error) {
    const candidate = error as Partial<QueryError>;
    const normalized = normalizeError({
      name: candidate.name ?? "PostgrestError",
      message: String(candidate.message ?? "Unable to load AI knowledge"),
      details: candidate.details ?? "",
      hint: candidate.hint ?? "",
      code: candidate.code ?? "UNKNOWN",
    });
    if (normalized) return normalized;
  }
  return {
    name: "PostgrestError",
    message: "Unable to request: Unable to load AI knowledge",
    details: "",
    hint: "",
    code: "UNKNOWN",
  };
}

export async function getAiKnowledgeForChatCached(params: {
  query: string;
  limit?: number;
}): Promise<BaseResult<AiKnowledgeChatContext[]>> {
  try {
    const data = await getCachedAiKnowledgeForChat(
      params.query,
      clampAiKnowledgeLimit(params.limit)
    );
    return { data, error: null };
  } catch (error) {
    return { data: null, error: toPostgrestError(error) };
  }
}

export async function revalidateAiKnowledgeCache(): Promise<void> {
  try {
    updateTag("ai-knowledge");
  } catch {
    revalidateTag("ai-knowledge", "max");
  }
}

export async function purgeChatAnswerCache(client?: SupabaseClient): Promise<void> {
  try {
    const supabase = client ?? getSupabaseServiceRoleClient();
    const { error } = await supabase
      .from("chat_answer_cache")
      .delete()
      .neq("question_hash", "");
    if (error) {
      console.warn("[ai-knowledge] Failed to purge chat_answer_cache:", error.message);
    }
  } catch (error) {
    console.warn(
      "[ai-knowledge] Failed to purge chat_answer_cache:",
      error instanceof Error ? error.message : "unknown error"
    );
  }
}
