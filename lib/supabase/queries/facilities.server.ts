import "server-only";

import { unstable_cache, revalidateTag } from "next/cache";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/server-client";
import type { FacilityChatContext } from "./facilities";
import { getFacilitiesForChat, normalizeError } from "./facilities";
import type { PostgrestError } from "@supabase/supabase-js";

type BaseResult<T> = { data: T | null; error: PostgrestError | null };

const getCachedFacilitiesForChat = unstable_cache(
  async (): Promise<FacilityChatContext[]> => {
    const client = getSupabaseServiceRoleClient();
    const { data, error } = await getFacilitiesForChat(client);

    if (error) {
      throw error;
    }
    if (!data) {
      throw new Error("Unable to load facilities");
    }

    return data;
  },
  ["facilities-chat-context"],
  {
    tags: ["facilities"],
    revalidate: 3600,
  }
);

function toPostgrestError(error: unknown): PostgrestError {
  if (error && typeof error === "object" && "message" in error) {
    const candidate = error as Partial<PostgrestError>;
    const normalized = normalizeError({
      name: candidate.name ?? "PostgrestError",
      message: String(candidate.message ?? "Unable to load facilities"),
      details: candidate.details ?? "",
      hint: candidate.hint ?? "",
      code: candidate.code ?? "UNKNOWN",
    });
    if (normalized) return normalized;
  }
  return {
    name: "PostgrestError",
    message: "Unable to request: Unable to load facilities",
    details: "",
    hint: "",
    code: "UNKNOWN",
  };
}

export async function getFacilitiesForChatCached(): Promise<BaseResult<FacilityChatContext[]>> {
  try {
    const data = await getCachedFacilitiesForChat();
    return { data, error: null };
  } catch (error) {
    return { data: null, error: toPostgrestError(error) };
  }
}

export async function revalidateFacilitiesCache() {
  return revalidateTag("facilities", "max");
}
