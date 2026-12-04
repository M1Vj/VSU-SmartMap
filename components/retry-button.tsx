"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/use-online-status";

export function RetryButton() {
  const isOnline = useOnlineStatus();

  return (
    <Button
      onClick={() => {
        if (window.location.pathname === "/offline") {
          window.location.assign("/");
          return;
        }
        window.location.reload();
      }}
      variant="outline"
      className="gap-2"
      title={isOnline ? "Retry loading the app" : "Try reconnecting now"}
    >
      <RefreshCw className="h-4 w-4" aria-hidden />
      Try Again
    </Button>
  );
}
