"use client";

import { useEffect } from "react";

import { resetChatSession } from "@/lib/chat/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";

type AuthSession = { user?: { id?: string } } | null;

/** Keeps chat storage clean while the student shell is mounted, even off /chat. */
export function ChatSessionGuard() {
  useEffect(() => {
    try {
      const client = getSupabaseBrowserClient() as {
        auth?: {
          onAuthStateChange?: (
            callback: (_event: string, session: AuthSession) => void,
          ) => { data?: { subscription?: { unsubscribe?: () => void } } };
        };
      };
      if (!client.auth?.onAuthStateChange) return;

      let currentUserId: string | null | undefined;
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        const nextUserId = session?.user?.id ?? null;
        if (currentUserId !== undefined && currentUserId !== nextUserId) {
          resetChatSession();
        }
        currentUserId = nextUserId;
      });

      return () => data?.subscription?.unsubscribe?.();
    } catch {
      return;
    }
  }, []);

  return null;
}
