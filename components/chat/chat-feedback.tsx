"use client";

import { useEffect, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import type { ChatFeedbackCredentials } from "@/lib/types/chat";

export const FEEDBACK_REASONS = [
  "incorrect",
  "outdated",
  "wrong_location",
  "unhelpful",
  "unsafe",
  "other",
] as const;

type FeedbackReason = (typeof FEEDBACK_REASONS)[number];
type FeedbackInput =
  | { rating: "positive" }
  | { rating: "negative"; reason: FeedbackReason; comment?: string };

type OfflineCachedWindow = Window & {
  __VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__?: boolean;
};

export async function submitChatFeedback(
  credentials: ChatFeedbackCredentials,
  input: FeedbackInput,
  fetcher: typeof fetch = fetch,
) {
  const response = await fetcher("/api/chat/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...credentials, ...input }),
  });

  if (!response.ok) throw new Error("Unable to save feedback.");
}

export function ChatFeedback({
  credentials,
  disabled: externalDisabled = false,
}: {
  credentials: ChatFeedbackCredentials;
  disabled?: boolean;
}) {
  const [rating, setRating] = useState<"positive" | "negative" | null>(null);
  const [reason, setReason] = useState<FeedbackReason | null>(null);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncOffline = () => {
      const servedFromOfflineCache = Boolean(
        (window as OfflineCachedWindow).__VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__ ||
          document.querySelector('meta[name="vsu-offline-cache"]'),
      );
      setIsOffline(!navigator.onLine || servedFromOfflineCache);
    };

    const handleOnline = () => {
      document.querySelector('meta[name="vsu-offline-cache"]')?.remove();
      syncOffline();
    };

    syncOffline();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", syncOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", syncOffline);
    };
  }, []);

  const offlineOrDisabled = isOffline || externalDisabled;
  const disabled = offlineOrDisabled || status === "saving" || status === "saved";

  const save = async (input: FeedbackInput) => {
    if (offlineOrDisabled) return;
    setStatus("saving");
    try {
      await submitChatFeedback(credentials, input);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  };

  const choosePositive = () => {
    if (disabled) return;
    setRating("positive");
    void save({ rating: "positive" });
  };

  const chooseNegative = () => {
    if (disabled) return;
    setRating("negative");
    setStatus("idle");
  };

  const retry = () => {
    if (offlineOrDisabled || status === "saving") return;
    if (rating === "positive") void save({ rating: "positive" });
    if (rating === "negative" && reason) {
      void save({ rating: "negative", reason, comment: comment.trim() || undefined });
    }
  };

  return (
    <div className="w-full px-1 text-xs" aria-label="Response feedback">
      <div className="flex items-center gap-1">
        <span className="text-muted-foreground">Helpful?</span>
        <button
          type="button"
          aria-label="Helpful response"
          aria-pressed={rating === "positive"}
          disabled={disabled}
          onClick={choosePositive}
          className={`rounded p-1 transition disabled:cursor-not-allowed disabled:opacity-50 ${
            rating === "positive"
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Not helpful response"
          aria-pressed={rating === "negative"}
          disabled={disabled}
          onClick={chooseNegative}
          className={`rounded p-1 transition disabled:cursor-not-allowed disabled:opacity-50 ${
            rating === "negative"
              ? "bg-destructive/15 text-destructive"
              : "text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
        {status === "saved" && <span role="status">Saved</span>}
        {status === "saving" && <span role="status">Saving…</span>}
        {offlineOrDisabled && status !== "saved" && (
          <span className="text-muted-foreground">Offline</span>
        )}
      </div>

      {rating === "negative" && status !== "saved" && (
        <div className="mt-1.5 max-w-sm space-y-2">
          <div className="flex flex-wrap gap-1" aria-label="Feedback reason">
            {FEEDBACK_REASONS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={reason === item}
                disabled={offlineOrDisabled || status === "saving"}
                onClick={() => setReason(item)}
                className={`rounded-full border px-2 py-0.5 capitalize transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  reason === item
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-muted"
                }`}
              >
                {item.replace("_", " ")}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="sr-only">Optional feedback comment</span>
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              disabled={offlineOrDisabled || status === "saving"}
              maxLength={500}
              rows={2}
              placeholder="Optional comment"
              className="w-full resize-none rounded-md border bg-background px-2 py-1.5 text-base sm:text-xs disabled:cursor-not-allowed disabled:opacity-50"
            />
          </label>
          <button
            type="button"
            disabled={!reason || offlineOrDisabled || status === "saving"}
            onClick={() => {
              if (reason && !offlineOrDisabled) {
                void save({
                  rating: "negative",
                  reason,
                  comment: comment.trim() || undefined,
                });
              }
            }}
            className="rounded-md bg-primary px-2.5 py-1 text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            Submit
          </button>
        </div>
      )}

      {status === "error" && (
        <div className="mt-1 flex items-center gap-2 text-destructive" role="alert">
          <span>Couldn&apos;t save feedback.</span>
          <button
            type="button"
            disabled={offlineOrDisabled}
            onClick={retry}
            className="underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
