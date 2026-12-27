"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";
import type { OAuthNext } from "@/lib/auth/oauth-return";
import { resetChatSession } from "@/lib/chat/session";

export async function signInWithGoogle(next: OAuthNext): Promise<void> {
  resetChatSession();
  const supabase = getSupabaseBrowserClient();
  const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  resetChatSession();
  const supabase = getSupabaseBrowserClient();
  await supabase.auth.signOut();
}
