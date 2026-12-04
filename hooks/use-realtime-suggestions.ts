import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Suggestion, SuggestionRow } from "@/lib/types/suggestion";
import { toSuggestion } from "@/lib/supabase/queries/suggestions";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";

export function useRealtimeSuggestions(initialSuggestions: Suggestion[]) {
  const router = useRouter();
  const [suggestions, setSuggestions] = useState<Suggestion[]>(() =>
    initialSuggestions.filter((s) => s.status === "PENDING"),
  );
  const pendingIdsRef = useRef<Set<string>>(
    new Set(initialSuggestions.filter((s) => s.status === "PENDING").map((s) => s.id)),
  );

  // Sync with server data when it changes (e.g. after a router refresh)
  useEffect(() => {
    const pending = initialSuggestions.filter((s) => s.status === "PENDING");
    pendingIdsRef.current = new Set(pending.map((s) => s.id));
    setSuggestions(pending);
  }, [initialSuggestions]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("suggestions-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "suggestions",
        },
        (payload: RealtimePostgresChangesPayload<SuggestionRow>) => {
          if (payload.eventType === "INSERT") {
            const newSuggestion = toSuggestion(payload.new as SuggestionRow);
            if (newSuggestion.status !== "PENDING") {
              return;
            }
            pendingIdsRef.current.add(newSuggestion.id);
            setSuggestions((prev) =>
              prev.some((s) => s.id === newSuggestion.id)
                ? prev
                : [newSuggestion, ...prev],
            );
            router.refresh();
          } else if (payload.eventType === "UPDATE") {
            const updatedSuggestion = toSuggestion(payload.new as SuggestionRow);
            if (updatedSuggestion.status !== "PENDING") {
              if (!pendingIdsRef.current.has(updatedSuggestion.id)) {
                return;
              }
              pendingIdsRef.current.delete(updatedSuggestion.id);
              setSuggestions((prev) =>
                prev.filter((s) => s.id !== updatedSuggestion.id),
              );
              router.refresh();
            } else {
              pendingIdsRef.current.add(updatedSuggestion.id);
              setSuggestions((prev) =>
                prev.some((s) => s.id === updatedSuggestion.id)
                  ? prev.map((s) =>
                      s.id === updatedSuggestion.id ? updatedSuggestion : s,
                    )
                  : [updatedSuggestion, ...prev],
              );
              router.refresh();
            }
          } else if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id?: string }).id;
            if (!deletedId || !pendingIdsRef.current.has(deletedId)) {
              return;
            }
            pendingIdsRef.current.delete(deletedId);
            setSuggestions((prev) => prev.filter((s) => s.id !== deletedId));
            router.refresh();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [router]);

  return { suggestions };
}
