"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import { prepareChatContextPayload, truncateHistory } from "@/lib/ai/history";
import type {
  BoardingHouseMatch,
  ChatFeedbackCredentials,
  ChatMessage,
  ChatState,
  FacilityMatch,
  EventMatch,
} from "@/lib/types";
import {
  CHAT_CONVERSATION_ID_KEY,
  CHAT_RESET_EVENT,
  CHAT_RESET_SIGNAL_KEY,
  CHAT_STORAGE_KEY,
  clearChatSessionStorage,
} from "@/lib/chat/session";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";

export { CHAT_CONVERSATION_ID_KEY } from "@/lib/chat/session";

type StorageLike = Pick<Storage, "getItem" | "setItem"> & {
  removeItem?: Storage["removeItem"];
};

type TrackedChatMessage = ChatMessage & {
  isStreaming?: boolean;
  isAborted?: boolean;
};

type TrackedChatState = Omit<ChatState, "messages"> & {
  messages: TrackedChatMessage[];
};

function isPersistableMessage(message: TrackedChatMessage): boolean {
  return !message.isStreaming && !message.isAborted;
}

function stripTransientFlags(message: TrackedChatMessage): TrackedChatMessage {
  const { isStreaming: _streaming, isAborted: _aborted, ...clean } = message;
  void _streaming;
  void _aborted;
  return clean;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMessageId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getSafeChatStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    // Chat history is intentionally tab-scoped. Origin-wide localStorage can
    // expose one student's conversation when a shared browser changes users.
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function getOrCreateConversationId(
  storage: StorageLike | null,
  createUuid: () => string = createMessageId,
): string {
  let stored: string | null = null;
  if (storage) {
    try {
      stored = storage.getItem(CHAT_CONVERSATION_ID_KEY);
    } catch {
      stored = null;
    }
  }
  if (UUID_PATTERN.test(stored ?? "")) {
    return stored!;
  }
  return rotateConversationId(storage, createUuid);
}

export function rotateConversationId(
  storage: StorageLike | null,
  createUuid: () => string = createMessageId,
): string {
  const conversationId = createUuid();
  if (storage) {
    try {
      storage.setItem(CHAT_CONVERSATION_ID_KEY, conversationId);
    } catch {
      // Ignore storage errors (private browsing / quota exceeded)
    }
  }
  return conversationId;
}

export function buildChatRequestBody(input: {
  message: string;
  history: ReturnType<typeof prepareChatContextPayload>["history"];
  summary: ReturnType<typeof prepareChatContextPayload>["summary"];
  streaming: boolean;
  conversationId: string;
}) {
  return input;
}

export function readFeedbackCredentials(payload: unknown): ChatFeedbackCredentials | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const { turnId, feedbackToken, requestId } = payload as Record<string, unknown>;
  return typeof turnId === "string" &&
    typeof feedbackToken === "string" &&
    typeof requestId === "string"
    ? { turnId, feedbackToken, requestId }
    : undefined;
}

export function parseFollowUps(payload: unknown): {
  followUp: string | null;
  followUps?: string[];
} {
  if (!payload || typeof payload !== "object") {
    return { followUp: null };
  }
  const record = payload as { followUp?: unknown; followUps?: unknown };
  const followUp =
    typeof record.followUp === "string" && record.followUp.trim()
      ? record.followUp.trim()
      : null;

  const seen = new Set<string>();
  const followUps: string[] = [];
  if (Array.isArray(record.followUps)) {
    for (const item of record.followUps) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      followUps.push(trimmed);
    }
  }

  return {
    followUp,
    ...(followUps.length > 0 ? { followUps } : {}),
  };
}

export function extractSseDataPayload(block: string): string | null {
  const dataLines = block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());

  if (dataLines.length === 0) return null;
  const payloadRaw = dataLines.join("\n").trim();
  if (!payloadRaw || payloadRaw === "[DONE]") return null;
  return payloadRaw;
}

function applyTruncation(messages: TrackedChatMessage[]): TrackedChatMessage[] {
  return truncateHistory(messages).messages as TrackedChatMessage[];
}

function loadMessagesFromStorage(): TrackedChatMessage[] {
  const storage = getSafeChatStorage();
  if (!storage) return [];
  try {
    const stored = storage.getItem(CHAT_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return (parsed as TrackedChatMessage[])
      .filter((msg) => msg && isPersistableMessage(msg))
      .map((msg) => ({
        ...stripTransientFlags(msg),
        timestamp: new Date(msg.timestamp),
      }));
  } catch {
    return [];
  }
}

function saveMessagesToStorage(messages: TrackedChatMessage[]) {
  const storage = getSafeChatStorage();
  if (!storage) return;
  try {
    const persistable = messages
      .filter(isPersistableMessage)
      .map(stripTransientFlags);
    storage.setItem(CHAT_STORAGE_KEY, JSON.stringify(persistable));
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      console.warn("Chat history storage quota exceeded");
    }
  }
}

function clearMessagesFromStorage() {
  const storage = getSafeChatStorage();
  if (!storage) return;
  try {
    storage.removeItem?.(CHAT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface UseChatOptions {
  streaming?: boolean;
}

export function useChat({ streaming = true }: UseChatOptions = {}) {
  const [state, setState] = useState<TrackedChatState>({
    messages: [],
    isLoading: false,
    error: null,
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const initialized = useRef(false);
  const conversationIdRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const skipNextPersistRef = useRef(false);

  useEffect(() => {
    if (!initialized.current) {
      conversationIdRef.current = getOrCreateConversationId(getSafeChatStorage());
      const storedMessages = loadMessagesFromStorage();
      if (storedMessages.length > 0) {
        setState((prev) => ({ ...prev, messages: storedMessages }));
      }
      initialized.current = true;
    }
  }, []);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleSessionReset = () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      conversationIdRef.current = null;
      skipNextPersistRef.current = true;
      clearChatSessionStorage();
      setState({ messages: [], isLoading: false, error: null });
    };

    const handleCrossTabReset = (event: StorageEvent) => {
      if (
        event.storageArea === window.localStorage &&
        event.key === CHAT_RESET_SIGNAL_KEY &&
        event.newValue
      ) {
        handleSessionReset();
      }
    };

    window.addEventListener(CHAT_RESET_EVENT, handleSessionReset);
    window.addEventListener("storage", handleCrossTabReset);
    return () => {
      window.removeEventListener(CHAT_RESET_EVENT, handleSessionReset);
      window.removeEventListener("storage", handleCrossTabReset);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    try {
      const client = getSupabaseBrowserClient() as {
        auth?: {
          onAuthStateChange?: (
            callback: (event: string, session: { user?: { id?: string } } | null) => void,
          ) => { data?: { subscription?: { unsubscribe?: () => void } } };
        };
      };
      if (!client.auth?.onAuthStateChange) return;

      let currentUserId: string | null | undefined;
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        const nextUserId = session?.user?.id ?? null;
        if (currentUserId !== undefined && currentUserId !== nextUserId) {
          requestIdRef.current += 1;
          abortControllerRef.current?.abort();
          abortControllerRef.current = null;
          conversationIdRef.current = null;
          skipNextPersistRef.current = true;
          clearChatSessionStorage();
          setState({ messages: [], isLoading: false, error: null });
        }
        currentUserId = nextUserId;
      });

      return () => data?.subscription?.unsubscribe?.();
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    if (initialized.current && !state.isLoading) {
      saveMessagesToStorage(state.messages);
    }
  }, [state.messages, state.isLoading]);

  const executeRequest = useCallback(
    async (
      content: string,
      baseMessages: TrackedChatMessage[],
      userMessage: TrackedChatMessage,
      requestId: number,
      controller: AbortController,
    ) => {
      const assistantId = createMessageId();
      const eligibleBaseMessages = baseMessages.filter(isPersistableMessage);
      const messagesWithUser = applyTruncation([...eligibleBaseMessages, userMessage]);
      const contextPayload = prepareChatContextPayload(eligibleBaseMessages);

      const isCurrentRequest = () => requestIdRef.current === requestId;

      setState({
        messages: messagesWithUser,
        isLoading: true,
        error: null,
      });

      const addAssistantPlaceholder = () => {
        if (!isCurrentRequest()) return;
        setState((prev) => ({
          ...prev,
          messages: applyTruncation([
            ...prev.messages,
            {
              id: assistantId,
              role: "assistant",
              content: "",
              timestamp: new Date(),
              isStreaming: true,
            },
          ]),
        }));
      };

      const updateAssistantMessage = (
        updater: (message: TrackedChatMessage) => TrackedChatMessage
      ) => {
        if (!isCurrentRequest()) return;
        setState((prev) => ({
          ...prev,
          messages: prev.messages.map((message) =>
            message.id === assistantId ? updater(message) : message
          ),
        }));
      };

      try {
        const conversationId =
          conversationIdRef.current ??
          (conversationIdRef.current = getOrCreateConversationId(getSafeChatStorage()));

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            buildChatRequestBody({
              message: content,
              history: contextPayload.history,
              summary: contextPayload.summary,
              streaming,
              conversationId,
            }),
          ),
          signal: controller.signal,
        });

        if (!isCurrentRequest()) return false;

        if (!res.ok) {
          const maybeError = await res.json().catch(() => null);
          const message = maybeError?.error || `Request failed: ${res.status}`;
          throw new Error(message);
        }

        if (streaming && res.body) {
          addAssistantPlaceholder();

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let fullContent = "";
          let receivedFinal = false;
          let resolvedFinalContent = "";
          let facilities: FacilityMatch[] | undefined;
          let events: EventMatch[] | undefined;
          let boardingHouses: BoardingHouseMatch[] | undefined;
          let followUp: string | null = null;
          let followUps: string[] | undefined;
          let feedbackCredentials: ChatFeedbackCredentials | undefined;

          const processSseBlock = (block: string) => {
            if (!isCurrentRequest()) return;
            const payloadRaw = extractSseDataPayload(block);
            if (!payloadRaw) return;

            let payload: unknown;
            try {
              payload = JSON.parse(payloadRaw);
            } catch {
              return;
            }

            if (!payload || typeof payload !== "object") return;
            const type = (payload as { type?: string }).type;

            if (
              type === "chunk" &&
              typeof (payload as { content?: unknown }).content === "string"
            ) {
              fullContent += (payload as { content: string }).content;
              updateAssistantMessage((message) => ({
                ...message,
                content: fullContent,
              }));
            } else if (type === "final") {
              const finalContent = (payload as { content?: unknown }).content;
              if (typeof finalContent !== "string" || !finalContent.trim()) return;
              receivedFinal = true;
              resolvedFinalContent = finalContent;

              const maybeFacilities = (payload as {
                facilities?: FacilityMatch[];
              }).facilities;
              facilities = Array.isArray(maybeFacilities)
                ? maybeFacilities
                : undefined;

              const maybeEvents = (payload as {
                events?: EventMatch[];
              }).events;
              events = Array.isArray(maybeEvents) ? maybeEvents : undefined;

              const maybeBoardingHouses = (payload as {
                boardingHouses?: BoardingHouseMatch[];
              }).boardingHouses;
              boardingHouses = Array.isArray(maybeBoardingHouses)
                ? maybeBoardingHouses
                : undefined;

              const parsedFollowUps = parseFollowUps(payload);
              followUp = parsedFollowUps.followUp;
              followUps = parsedFollowUps.followUps;
              feedbackCredentials = readFeedbackCredentials(payload);

              updateAssistantMessage((message) => ({
                ...stripTransientFlags(message),
                content: finalContent,
                facilities,
                events,
                boardingHouses,
                followUp,
                followUps,
                ...feedbackCredentials,
              }));
            } else if (
              type === "error" &&
              (payload as { error?: unknown }).error
            ) {
              const message =
                typeof (payload as { error?: unknown }).error === "string"
                  ? (payload as { error: string }).error
                  : "Chat failed";
              throw new Error(message);
            }
          };

          const cancelReaderOnAbort = () => {
            void reader.cancel().catch(() => {});
          };
          controller.signal.addEventListener("abort", cancelReaderOnAbort, { once: true });

          try {
            while (!receivedFinal) {
              const { done, value } = await reader.read();
              if (!isCurrentRequest()) return false;

              if (done) {
                buffer = (buffer + decoder.decode()).replace(/\r\n/g, "\n");
                for (const block of buffer.split("\n\n")) {
                  if (receivedFinal || !isCurrentRequest()) break;
                  processSseBlock(block);
                }
                break;
              }

              buffer = (buffer + decoder.decode(value, { stream: true })).replace(
                /\r\n/g,
                "\n",
              );
              const blocks = buffer.split("\n\n");
              buffer = blocks.pop() ?? "";

              for (const block of blocks) {
                if (receivedFinal || !isCurrentRequest()) break;
                processSseBlock(block);
              }
            }
          } finally {
            controller.signal.removeEventListener("abort", cancelReaderOnAbort);
            reader.releaseLock();
          }

          if (!isCurrentRequest()) {
            setState((prev) => ({
              ...prev,
              messages: prev.messages.filter(
                (message) =>
                  !(
                    message.id === assistantId &&
                    (message.isStreaming || !message.content.trim())
                  ),
              ),
            }));
            return false;
          }

          if (!receivedFinal) {
            throw new Error("The reply was interrupted. Please try again.");
          }

          setState((prev) => ({
            ...prev,
            isLoading: false,
            messages: prev.messages.map((message) =>
              message.id === assistantId
                ? {
                    ...stripTransientFlags(message),
                    content: resolvedFinalContent,
                    facilities,
                    events,
                    boardingHouses,
                    followUp,
                    followUps,
                    ...feedbackCredentials,
                  }
                : message,
            ),
          }));
          return true;
        }

        const data = (await res.json()) as {
          content?: string;
          facilities?: FacilityMatch[];
          events?: EventMatch[];
          boardingHouses?: BoardingHouseMatch[];
          followUp?: string | null;
          followUps?: string[];
          turnId?: string;
          feedbackToken?: string;
          requestId?: string;
          error?: string;
        };

        if (!isCurrentRequest()) return false;

        if (data.error) {
          throw new Error(data.error);
        }

        const parsedFollowUps = parseFollowUps(data);

        const assistantMessage: ChatMessage = {
          id: assistantId,
          role: "assistant",
          content: data.content || "No response",
          timestamp: new Date(),
          facilities: data.facilities,
          events: data.events,
          boardingHouses: data.boardingHouses,
          followUp: parsedFollowUps.followUp,
          followUps: parsedFollowUps.followUps,
          ...readFeedbackCredentials(data),
        };

        setState((prev) => ({
          ...prev,
          messages: applyTruncation([...prev.messages, assistantMessage]),
          isLoading: false,
        }));
        return true;
      } catch (err) {
        const isCurrent = isCurrentRequest();
        if ((err instanceof Error && err.name === "AbortError") || !isCurrent) {
          setState((prev) => ({
            ...prev,
            messages: prev.messages.filter(
              (message) =>
                !(
                  message.id === assistantId &&
                  (message.isStreaming || !message.content.trim())
                ),
            ),
            ...(isCurrent ? { isLoading: false } : {}),
          }));
          return false;
        }

        const errorMessage =
          err instanceof Error ? err.message : "Something went wrong";

        const errorAssistant: ChatMessage = {
          id: assistantId,
          role: "assistant",
          content: errorMessage,
          timestamp: new Date(),
          isError: true,
        };

        setState((prev) => ({
          ...prev,
          messages: applyTruncation([
            ...prev.messages.filter((message) => message.id !== assistantId),
            errorAssistant,
          ]),
          isLoading: false,
          error: errorMessage,
        }));
        return false;
      }
    },
    [streaming],
  );

  const sendMessage = useCallback(
    // Resolves true only when an answer actually arrived. The daily allowance
    // is charged against this, so a failed or aborted request must not count.
    async (content: string): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed) return false;

      const requestId = ++requestIdRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const userMessage: ChatMessage = {
        id: createMessageId(),
        role: "user",
        content: trimmed,
        timestamp: new Date(),
      };

      return executeRequest(trimmed, state.messages, userMessage, requestId, controller);
    },
    [state.messages, executeRequest],
  );

  const stopGeneration = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setState((prev) => ({
      ...prev,
      isLoading: false,
      messages: prev.messages.filter(
        (message) =>
          !(
            message.role === "assistant" &&
            !message.isError &&
            (message.isStreaming || !message.content.trim())
          ),
      ),
    }));
  }, []);

  const clearMessages = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearMessagesFromStorage();
    conversationIdRef.current = rotateConversationId(getSafeChatStorage());
    setState({
      messages: [],
      isLoading: false,
      error: null,
    });
  }, []);

  // Also resolves true only on a delivered answer, so a retry is charged
  // against the daily allowance exactly like a first attempt. Discarding this
  // result would make fail-then-retry an unlimited free path.
  const retryLastMessage = useCallback(async (): Promise<boolean> => {
    const lastUserMessage = [...state.messages]
      .reverse()
      .find((message) => message.role === "user");

    if (!lastUserMessage) return false;

    const cleanedMessages = state.messages.filter(
      (msg) =>
        !(msg.role === "assistant" && msg.isError) &&
        isPersistableMessage(msg) &&
        msg.id !== lastUserMessage.id,
    );

    const requestId = ++requestIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMessage: ChatMessage = {
      id: createMessageId(),
      role: "user",
      content: lastUserMessage.content,
      timestamp: new Date(),
    };

    return executeRequest(
      lastUserMessage.content,
      cleanedMessages,
      userMessage,
      requestId,
      controller,
    );
  }, [state.messages, executeRequest]);

  return {
    messages: state.messages,
    isLoading: state.isLoading,
    error: state.error,
    sendMessage,
    stopGeneration,
    clearMessages,
    retryLastMessage,
  };
}
