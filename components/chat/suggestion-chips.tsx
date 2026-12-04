"use client";

import { ArrowUpRight } from "lucide-react";
import { STARTER_PROMPTS } from "@/lib/constants/chat";

interface SuggestionChipsProps {
  onSelect: (suggestion: string) => void;
  disabled?: boolean;
}

export function SuggestionChips({
  onSelect,
  disabled = false,
}: SuggestionChipsProps) {
  return (
    <div
      className="grid w-full gap-2 sm:grid-cols-2 lg:grid-cols-3"
      role="region"
      aria-label="Suggested questions"
    >
      {STARTER_PROMPTS.map(({ category, question }) => (
        <button
          key={question}
          type="button"
          onClick={() => onSelect(question)}
          disabled={disabled}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="min-w-0 space-y-0.5">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {category}
            </span>
            <span className="block leading-snug">{question}</span>
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
        </button>
      ))}
    </div>
  );
}
