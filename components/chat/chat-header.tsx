"use client";

import { useEffect, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatManilaCivilDate } from "@/lib/schedule/time";
import type { ChatMessage } from "@/lib/types";

interface ChatHeaderProps {
  onClear: () => void;
  hasMessages: boolean;
  messages?: readonly ChatMessage[];
  onExport?: () => void;
}

export function formatChatExportMarkdown(
  messages: readonly ChatMessage[],
  exportedAt: Date = new Date(),
): string {
  const exportedLabel = Number.isFinite(exportedAt.getTime())
    ? exportedAt.toISOString()
    : new Date().toISOString();

  const header = [
    "# VSU SmartMap Campus Assistant Chat",
    "",
    `Exported: ${exportedLabel}`,
    "",
    "---",
    "",
  ];

  const entries = messages.map((message) => {
    const speaker = message.role === "user" ? "You" : "Campus Assistant";
    const date =
      message.timestamp instanceof Date
        ? message.timestamp
        : new Date(message.timestamp);
    const timestamp = Number.isFinite(date.getTime()) ? ` (${date.toISOString()})` : "";
    const errorPrefix = message.isError ? "_[Error]_\n\n" : "";
    return `## ${speaker}${timestamp}\n\n${errorPrefix}${message.content}`;
  });

  return `${header.join("\n")}${entries.join("\n\n---\n\n")}\n`;
}

export function ChatHeader({
  onClear,
  hasMessages,
  messages,
  onExport,
}: ChatHeaderProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);

  useEffect(() => {
    if (!hasMessages) {
      setConfirmingClear(false);
    }
  }, [hasMessages]);

  const handleExport = () => {
    if (onExport) {
      onExport();
      return;
    }
    if (!messages || messages.length === 0 || typeof document === "undefined") {
      return;
    }
    const markdown = formatChatExportMarkdown(messages);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `vsu-smartmap-chat-${formatManilaCivilDate(new Date())}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const canExport = hasMessages && (Boolean(onExport) || Boolean(messages?.length));

  return (
    <header className="flex min-h-12 items-center justify-between gap-2 border-b px-4 py-2">
      <h1 className="truncate text-lg font-semibold">Campus Assistant</h1>

      {hasMessages && (
        <div className="flex shrink-0 items-center gap-1.5">
          {confirmingClear ? (
            <div
              className="flex items-center gap-1.5"
              role="group"
              aria-label="Confirm clear chat"
            >
              <span className="hidden text-xs text-muted-foreground sm:inline">
                Clear history?
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingClear(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setConfirmingClear(false);
                  onClear();
                }}
              >
                Confirm clear
              </Button>
            </div>
          ) : (
            <>
              {canExport && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleExport}
                  aria-label="Export chat as Markdown"
                >
                  <Download className="h-4 w-4 sm:mr-1.5" aria-hidden />
                  <span className="hidden sm:inline">Export (.md)</span>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingClear(true)}
              >
                <Trash2 className="h-4 w-4 sm:mr-1.5" aria-hidden />
                <span className="hidden sm:inline">Clear chat</span>
                <span className="sr-only sm:hidden">Clear chat</span>
              </Button>
            </>
          )}
        </div>
      )}
    </header>
  );
}
