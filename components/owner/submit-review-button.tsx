"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { submitListingForReview } from "@/app/owner/actions";
import { Button } from "@/components/ui/button";

type SubmitReviewButtonProps = {
  listingId: string;
};

export function SubmitReviewButton({ listingId }: SubmitReviewButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function handleSubmit() {
    setError("");
    startTransition(async () => {
      const result = await submitListingForReview(listingId);
      if (result?.error) {
        setError(result.error);
        toast.error(result.error);
        return;
      }
      if (result?.message) {
        toast.success(result.message);
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="rounded-full"
        disabled={isPending}
        loading={isPending}
        onClick={handleSubmit}
      >
        {!isPending && <Send className="mr-2 h-4 w-4" aria-hidden="true" />}
        {isPending ? "Submitting..." : "Submit for review"}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
