"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import type { ChatMessage as ChatMessageType } from "@/lib/types";
import { ChatAvatar } from "./chat-avatar";
import { ChatMarkdown } from "./chat-markdown";
import { ChatTimestamp } from "./chat-timestamp";
import { ChatFeedback } from "./chat-feedback";

interface ChatMessageProps {
  message: ChatMessageType;
  onRetry?: () => void;
  onFollowUp?: (followUp: string) => void;
  followUpDisabled?: boolean;
  feedbackDisabled?: boolean;
}

export function getFollowUpChips(
  message: Pick<ChatMessageType, "followUp" | "followUps">,
): string[] {
  const candidates = [
    ...(Array.isArray(message.followUps) ? message.followUps : []),
    ...(typeof message.followUp === "string" ? [message.followUp] : []),
  ];

  const seen = new Set<string>();
  const chips: string[] = [];
  for (const item of candidates) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push(trimmed);
  }
  return chips;
}

export function ChatMessage({
  message,
  onRetry,
  onFollowUp,
  followUpDisabled = false,
  feedbackDisabled = false,
}: ChatMessageProps) {
  const { role, content, timestamp, isError } = message;
  const isAssistant = role === "assistant";
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!content.trim() || typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      // Clipboard access unavailable or denied
    }
  };

  const feedbackCredentials =
    message.turnId && message.feedbackToken && message.requestId
      ? {
          turnId: message.turnId,
          feedbackToken: message.feedbackToken,
          requestId: message.requestId,
        }
      : undefined;

  const followUpChips = getFollowUpChips(message);

  return (
    <div
      className={`flex gap-3 ${isAssistant ? "flex-row" : "flex-row-reverse"}`}
    >
      <ChatAvatar role={role} />

      <div
        className={`flex max-w-[80%] flex-col gap-1 ${
          isAssistant ? "items-start" : "items-end"
        }`}
      >
        <div
          className={`rounded-2xl px-4 py-2 ${
            isAssistant
              ? "bg-muted text-foreground"
              : "bg-primary text-primary-foreground"
          } ${isError ? "border border-destructive bg-destructive/10 text-destructive" : ""}`}
        >
          {isError && (
            <div className="mb-1 flex items-center gap-1">
              <AlertCircle className="h-4 w-4" />
              <span className="text-xs font-medium">Error</span>
            </div>
          )}
          {isAssistant && !isError ? (
            <ChatMarkdown content={content} />
          ) : (
            <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
              {content}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 px-1">
          <ChatTimestamp date={timestamp} />
          {isAssistant && !isError && content.trim().length > 0 && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label={copied ? "Copied answer" : "Copy answer"}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-primary" aria-hidden />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
          {isError && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="text-xs text-primary hover:underline"
            >
              Retry
            </button>
          )}
        </div>

        {followUpChips.length > 0 && onFollowUp && !isError && (
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Follow-up suggestions"
          >
            {followUpChips.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={followUpDisabled}
                onClick={() => onFollowUp(chip)}
                className="rounded-full border px-3 py-1 text-left text-xs font-medium text-primary transition hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {isAssistant && !isError && feedbackCredentials && (
          <ChatFeedback credentials={feedbackCredentials} disabled={feedbackDisabled} />
        )}
      </div>
    </div>
  );
}
