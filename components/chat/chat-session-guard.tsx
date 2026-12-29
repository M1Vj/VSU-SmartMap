"use client";

import { useEffect } from "react";
import { watchChatOwner } from "@/lib/chat/owner";
import { discardForeignChat } from "@/lib/chat/session";

/** Guard tab storage on all student routes, including the first auth callback. */
export function ChatSessionGuard() {
  useEffect(() => watchChatOwner((owner) => {
    if (owner) discardForeignChat(owner);
  }), []);
  return null;
}
