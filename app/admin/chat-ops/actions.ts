"use server";

import { revalidatePath } from "next/cache";

import { assertAdminAction } from "@/lib/auth/server";
import { CHAT_OPS_REVIEW_STATUSES } from "@/lib/supabase/queries/chat-ops.server";

type ReviewInput = {
  target: "turn" | "feedback";
  id: string;
  status: string;
  note?: string | null;
  previousNote?: string | null;
};

export async function reviewChatOpsRecordAction(input: ReviewInput): Promise<{ error?: string }> {
  const admin = await assertAdminAction();
  if ("error" in admin) return { error: "Unauthorized" };

  const noteText = typeof input.note === "string" ? input.note.trim() : "";
  if (
    !["turn", "feedback"].includes(input.target) ||
    !input.id || input.id.length > 200 ||
    !(CHAT_OPS_REVIEW_STATUSES as readonly string[]).includes(input.status) ||
    noteText.length > 2000
  ) return { error: "Invalid review update." };

  const cleared = input.status === "unreviewed";
  const updatePayload: Record<string, string | null> = {
    review_status: input.status,
    reviewed_at: cleared ? null : new Date().toISOString(),
    reviewed_by: cleared ? null : admin.user.id,
  };

  if (input.note === null) {
    updatePayload.review_note = null;
  } else if (typeof input.note === "string") {
    if (input.previousNote !== undefined) {
      const previousNoteText = (input.previousNote ?? "").trim();
      if (noteText !== previousNoteText) {
        updatePayload.review_note = noteText || null;
      }
    } else if (noteText.length > 0) {
      updatePayload.review_note = noteText;
    }
  }

  const { error } = await admin.serviceClient
    .from(input.target === "turn" ? "ai_chat_turns" : "ai_chat_feedback")
    .update(updatePayload)
    .eq("id", input.id);

  if (error) return { error: "Review update failed." };
  revalidatePath("/admin/chat-ops");
  return {};
}

export async function reviewChatOpsRecordFormAction(formData: FormData): Promise<void> {
  const rawNote = formData.get("note");
  const rawPreviousNote = formData.get("previousNote");
  await reviewChatOpsRecordAction({
    target: formData.get("target") === "feedback" ? "feedback" : "turn",
    id: String(formData.get("id") ?? ""),
    status: String(formData.get("status") ?? ""),
    note: rawNote === null ? undefined : String(rawNote),
    ...(rawPreviousNote === null ? {} : { previousNote: String(rawPreviousNote) }),
  });
}
