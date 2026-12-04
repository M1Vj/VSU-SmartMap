"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";

import { withdrawPendingOwnerApplication } from "@/app/owner/actions";
import { Button } from "@/components/ui/button";

export function WithdrawApplicationButton({
  applicationId,
  label = "Cancel & Re-submit Application",
  variant = "destructive",
}: {
  applicationId: string;
  label?: string;
  variant?: "destructive" | "outline";
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleWithdraw = () => {
    setError(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("applicationId", applicationId);
      const result = await withdrawPendingOwnerApplication(formData);
      if (result?.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="space-y-2">
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <Button
        type="button"
        size="sm"
        variant={variant}
        className="rounded-full"
        disabled={isPending}
        onClick={handleWithdraw}
      >
        <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        {isPending ? "Cancelling..." : label}
      </Button>
    </div>
  );
}
