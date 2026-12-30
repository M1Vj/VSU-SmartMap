"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "@/hooks/use-chat";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatHeader } from "./chat-header";
import { ChatWelcome } from "./chat-welcome";
import { ChatMessage } from "./chat-message";
import { ChatFacilityCards } from "./chat-facility-cards";
import { ChatEventCards } from "./chat-event-cards";
import { ChatBoardingHouseCard } from "./chat-boarding-house-card";
import { ChatInput } from "./chat-input";
import { TypingIndicator } from "./typing-indicator";
import { useChatLimit } from "@/hooks/use-chat-limit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArrowDown, Bot, WifiOff } from "lucide-react";

type OfflineCachedWindow = Window & {
  __VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__?: boolean;
};

const NEAR_BOTTOM_THRESHOLD_PX = 96;

export function isViewportNearBottom(metrics: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): boolean {
  return (
    metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <=
    NEAR_BOTTOM_THRESHOLD_PX
  );
}

export function ChatView() {
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [isAppOffline, setIsAppOffline] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const {
    messages,
    isReady,
    verificationStatus,
    retryVerification,
    isLoading,
    sendMessage,
    stopGeneration,
    clearMessages,
    retryLastMessage,
  } = useChat({ streaming: true });
  const {
    remaining,
    limit,
    isLimitReached,
    increment,
    isInitialized: isLimitInitialized,
  } = useChatLimit();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const endRef = useRef<HTMLDivElement>(null);
  const verificationRetryRef = useRef<HTMLButtonElement>(null);
  const composerFallbackRef = useRef<HTMLDivElement>(null);
  const fallbackHasFocusRef = useRef(false);
  const retryHeldFocusRef = useRef(false);

  const hasMessages = messages.length > 0;
  const isSubmitBlocked =
    !isReady || !isLimitInitialized || isLoading || isLimitReached || isAppOffline;

  useEffect(() => {
    const viewport = scrollContainerRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (!viewport) return;

    const handleScroll = () => {
      const near = isViewportNearBottom(viewport);
      isNearBottomRef.current = near;
      setIsNearBottom(near);
    };

    handleScroll();
    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", handleScroll);
    };
  }, [hasMessages]);

  useEffect(() => {
    if (!hasMessages) {
      isNearBottomRef.current = true;
      setIsNearBottom(true);
      return;
    }
    if (isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isLoading, hasMessages]);

  const handleJumpToLatest = useCallback(() => {
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, []);

  useEffect(() => {
    try {
      const hasSeenDisclaimer = localStorage.getItem("ai-disclaimer-seen");
      if (!hasSeenDisclaimer) {
        // Small delay to ensure UI is ready
        const timer = setTimeout(() => setShowDisclaimer(true), 500);
        return () => clearTimeout(timer);
      }
    } catch {
      // Ignore storage errors in private browsing mode
    }
  }, []);

  useEffect(() => {
    const syncOfflineState = () => {
      const servedFromOfflineCache = Boolean(
        (window as OfflineCachedWindow).__VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__ ||
          document.querySelector('meta[name="vsu-offline-cache"]'),
      );
      setIsAppOffline(!navigator.onLine || servedFromOfflineCache);
    };

    const handleOnline = () => {
      (window as OfflineCachedWindow).__VSU_SMARTMAP_SERVED_FROM_OFFLINE_CACHE__ = false;
      document.querySelector('meta[name="vsu-offline-cache"]')?.remove();
      syncOfflineState();
    };

    syncOfflineState();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", syncOfflineState);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", syncOfflineState);
    };
  }, []);

  const handleDisclaimerConfirm = () => {
    try {
      localStorage.setItem("ai-disclaimer-seen", "true");
    } catch {
      // Ignore storage errors in private browsing mode
    }
    setShowDisclaimer(false);
  };

  const handleVerificationRetry = () => {
    if (verificationStatus === "pending") return;
    retryHeldFocusRef.current = verificationRetryRef.current === document.activeElement;
    retryVerification();
  };

  useEffect(() => {
    if (verificationStatus !== "ready" || !retryHeldFocusRef.current) return;
    retryHeldFocusRef.current = false;
    if (verificationRetryRef.current !== document.activeElement) return;
    const composer = document.getElementById("chat-message") as HTMLTextAreaElement | null;
    if (composer && !composer.disabled) composer.focus();
    else composerFallbackRef.current?.focus();
  }, [verificationStatus]);

  useEffect(() => {
    const trackFallbackFocus = (event: FocusEvent) => {
      fallbackHasFocusRef.current = event.target === composerFallbackRef.current;
    };
    document.addEventListener("focusin", trackFallbackFocus);
    return () => document.removeEventListener("focusin", trackFallbackFocus);
  }, []);

  useEffect(() => {
    if (isSubmitBlocked || !fallbackHasFocusRef.current) return;
    fallbackHasFocusRef.current = false;
    const composer = document.getElementById("chat-message") as HTMLTextAreaElement | null;
    if (composer && !composer.disabled) composer.focus();
  }, [isSubmitBlocked]);

  const handleSendMessage = async (message: string) => {
    if (isSubmitBlocked) return;

    // Charge the allowance only once an answer has arrived. Incrementing first
    // meant six failed requests locked a student out having answered nothing.
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    const answered = await sendMessage(message);
    if (answered) {
      increment();
    }
  };

  // Retries run through the same accounting, otherwise fail-then-retry would be
  // an unmetered path around the daily limit.
  const handleRetry = async () => {
    if (isSubmitBlocked) return;

    isNearBottomRef.current = true;
    setIsNearBottom(true);
    const answered = await retryLastMessage();
    if (answered) {
      increment();
    }
  };

  return (
    <div className="flex h-full flex-col">
      <ChatHeader
        onClear={clearMessages}
        hasMessages={hasMessages}
        messages={messages}
      />

      {isAppOffline && (
        <div
          role="status"
          className="flex items-start gap-2 border-b bg-muted/60 px-4 py-3 text-sm text-muted-foreground"
        >
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            Chat is unavailable offline. You can still read saved conversations, but new
            AI responses require reconnecting to the app.
          </span>
        </div>
      )}

      <div
        role="status"
        aria-live="polite"
        aria-busy={verificationStatus === "pending"}
        className={verificationStatus === "ready"
          ? "sr-only"
          : "flex max-w-full items-center justify-between gap-3 border-b bg-muted/60 px-4 py-3 text-sm text-muted-foreground"}
      >
        <span>
          {verificationStatus === "pending"
            ? "Verifying your account…"
            : verificationStatus === "failed"
              ? "Account verification failed. Retry to enable chat."
              : "Account verified."}
        </span>
        <Button
          ref={verificationRetryRef}
          type="button"
          size="sm"
          variant="secondary"
          aria-disabled={verificationStatus === "pending"}
          className={verificationStatus === "pending" ? "opacity-50 cursor-not-allowed" : undefined}
          tabIndex={verificationStatus === "ready" ? -1 : undefined}
          aria-hidden={verificationStatus === "ready" ? true : undefined}
          aria-busy={verificationStatus === "pending"}
          onClick={handleVerificationRetry}
        >
          {verificationStatus === "pending" ? "Verifying…" : "Retry"}
        </Button>
      </div>

      <div ref={scrollContainerRef} className="relative min-h-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full overflow-hidden">
          {!hasMessages ? (
            <ChatWelcome
              onSuggestionSelect={handleSendMessage}
              disabled={isSubmitBlocked}
            />
          ) : (
            <div
              className="space-y-4 p-4"
              role="log"
              aria-live="polite"
              aria-busy={isLoading}
              aria-label="Chat messages"
            >
              {messages.map((message, index) => {
                const isLastAssistant =
                  message.role === "assistant" && index === messages.length - 1;

                return (
                  <div key={`${message.id}-${index}`} className="space-y-2">
                    <ChatMessage
                      message={message}
                      onRetry={
                        message.isError && isLastAssistant
                          ? handleRetry
                          : undefined
                      }
                      onFollowUp={handleSendMessage}
                      followUpDisabled={isSubmitBlocked}
                      feedbackDisabled={isAppOffline}
                    />
                    {message.facilities && (
                      <div className="ml-11">
                        <ChatFacilityCards matches={message.facilities} />
                      </div>
                    )}
                    {message.events && (
                      <div className="ml-11">
                        <ChatEventCards events={message.events} />
                      </div>
                    )}
                    {message.boardingHouses && (
                      <div className="ml-11 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                        {message.boardingHouses.map((boardingHouse) => (
                          <ChatBoardingHouseCard
                            key={boardingHouse.listingId}
                            boardingHouse={boardingHouse}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {isLoading && <TypingIndicator />}
              <div ref={endRef} />
            </div>
          )}
        </ScrollArea>

        {hasMessages && !isNearBottom && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={handleJumpToLatest}
            aria-label="Jump to latest messages"
            className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 gap-1.5 rounded-full border shadow-md"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden />
            Jump to latest
          </Button>
        )}
      </div>

      <ChatInput
        onSubmit={handleSendMessage}
        onStop={stopGeneration}
        isLoading={isLoading}
        disabled={!isReady || !isLimitInitialized || isLoading || isAppOffline}
        placeholder={isAppOffline ? "Chat is unavailable offline" : !isReady ? "Waiting for account verification…" : undefined}
        remaining={isLimitInitialized ? remaining : undefined}
        limit={limit}
      />
      {isSubmitBlocked && (
        <div
          ref={composerFallbackRef}
          onFocus={() => { fallbackHasFocusRef.current = true; }}
          onBlur={(event) => {
            if (event.relatedTarget) fallbackHasFocusRef.current = false;
          }}
          tabIndex={-1}
          role="status"
          className="px-3 pb-2 text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {isAppOffline
            ? "Chat is unavailable offline. Reconnect to continue."
            : !isLimitInitialized
              ? "Chat allowance is still loading."
              : isLimitReached
                ? "Daily chat limit reached."
                : "Chat is unavailable while your account is being verified."}
        </div>
      )}

      <Dialog open={showDisclaimer} onOpenChange={setShowDisclaimer}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Bot className="h-4 w-4" />
              </div>
              <DialogTitle>AI Assistant Disclaimer</DialogTitle>
            </div>
            <DialogDescription className="pt-2">
              This AI assistant uses advanced language models to help you navigate VSU.
              <br />
              <br />
              <strong>Please note:</strong> While we strive for accuracy, the AI may
              occasionally produce incorrect information. Always verify critical details
              like building locations or office hours with official university sources.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={handleDisclaimerConfirm} className="w-full sm:w-auto">
              I Understand
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
