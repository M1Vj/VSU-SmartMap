"use client";

import { Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePinLaunch } from "./play-from-pin";

export function PlayButton() {
  const launch = usePinLaunch();
  if (!launch) return null;
  return (
    <Button
      type="button"
      aria-haspopup="dialog"
      data-map-control="visca-play"
      data-visca-launch="header"
      className="hidden h-10 gap-1.5 rounded-full px-3 shadow-lg md:inline-flex"
      onClick={() => launch()}
    >
      <Gamepad2 aria-hidden="true" />
      Play
    </Button>
  );
}
