import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";
import { CHAT_RESET_EVENT, CHAT_RESET_SIGNAL_KEY, clearChatSessionStorage } from "./session";

export type ChatOwner = "anonymous" | `user:${string}`;
type Listener = (owner: ChatOwner | null) => void;
export type ChatVerificationStatus = "pending" | "ready" | "failed";
type StatusListener = (status: ChatVerificationStatus) => void;
export type ChatOwnerWatch = (() => void) & { retryVerification: () => void };
const listeners = new Set<Listener>();
const statusListeners = new Set<StatusListener>();
let verified: ChatOwner | null = null;
let lastConfirmedOwner: ChatOwner | null = null;
let currentStatus: ChatVerificationStatus = "pending";
let stop: (() => void) | undefined;

// The shell and the chat view share one verification. A gap with no subscribers
// invalidates the result, so a later mount cannot inherit an old auth baseline.
export function watchChatOwner(listener: Listener, onStatus?: StatusListener): ChatOwnerWatch {
  listeners.add(listener);
  if (onStatus) statusListeners.add(onStatus);
  if (listeners.size === 1) stop = startWatching();
  else {
    if (verified) listener(verified);
    onStatus?.(currentStatus);
  }
  const unsubscribe = (() => {
    return () => {
      listeners.delete(listener);
      if (onStatus) statusListeners.delete(onStatus);
      if (!listeners.size) {
        stop?.();
        stop = undefined;
        verified = null;
        lastConfirmedOwner = null;
        currentStatus = "pending";
      }
    };
  })() as ChatOwnerWatch;
  unsubscribe.retryVerification = () => {
    if (listeners.size) startRetry?.();
  };
  return unsubscribe;
}

let startRetry: (() => void) | undefined;

function startWatching() {
  let generation = 0;
  let active = true;
  let subscription = 0;
  let unsubscribe: (() => void) | undefined;
  const publishStatus = (status: ChatVerificationStatus) => {
    currentStatus = status;
    for (const listener of statusListeners) listener(status);
  };
  const publish = (owner: ChatOwner | null) => {
    if (verified === owner) return;
    verified = owner;
    for (const listener of listeners) listener(owner);
  };

  function subscribe() {
    const currentSubscription = ++subscription;
    const client = getSupabaseBrowserClient();
    publishStatus("pending");
    if (!client.auth?.onAuthStateChange) { publishStatus("failed"); return; }
    const { data } = client.auth.onAuthStateChange((event: string, session: { user?: { id?: string } } | null) => {
      if (!active || subscription !== currentSubscription) return;
      const version = ++generation;
      const id = session?.user?.id;
      // INITIAL_SESSION with no session can be a transient refresh failure.
      // Verify an anonymous result explicitly before publishing it, and never
      // clear saved chat while identity is uncertain.
      if (event === "INITIAL_SESSION" && session === null) {
        if (lastConfirmedOwner !== null) {
          publish(null);
          publishStatus("failed");
          return;
        }
        // Leave the auth callback before acquiring the Supabase auth lock.
        setTimeout(async () => {
          if (!active || version !== generation) return;
          try {
            const { data, error } = await client.auth.getSession();
            if (!active || version !== generation) return;
            if (error) {
              publishStatus("failed");
              return;
            }
            if (data.session === null) {
              lastConfirmedOwner = "anonymous";
              publish("anonymous");
              publishStatus("ready");
              return;
            }
            // A recovered local session still needs server verification.
            const recoveredId = data.session?.user?.id;
            if (typeof recoveredId !== "string" || !recoveredId.trim()) {
              publishStatus("failed");
              return;
            }
            const result = await client.auth.getUser();
            if (!active || version !== generation) return;
            if (result.error || result.data.user?.id !== recoveredId) {
              publishStatus("failed");
              return;
            }
            lastConfirmedOwner = `user:${recoveredId}`;
            publish(lastConfirmedOwner);
            publishStatus("ready");
          } catch {
            if (active && version === generation) publishStatus("failed");
          }
        }, 0);
        return;
      }
      const next = event === "SIGNED_OUT" && session === null
        ? "anonymous"
        : typeof id === "string" && id.trim()
          ? `user:${id}` as const
          : null;
      const isConfirmedSignOut = event === "SIGNED_OUT" && session === null;
      if (isConfirmedSignOut) {
        publish(null);
        clearChatSessionStorage();
      } else if (verified && !next) {
        // Remove the owner from in-memory access while retaining the encrypted
        // session record for a later successful retry.
        publish(null);
      }
      if (!next) {
        publishStatus("failed");
        return;
      }
      if (next === "anonymous") {
        lastConfirmedOwner = next;
        publish(next);
        publishStatus("ready");
        return;
      }
      if (next === verified) {
        publishStatus("ready");
        return;
      }
      if (verified && next !== verified) publish(null);
      if (event === "SIGNED_IN" && currentStatus === "failed") publishStatus("pending");
      // Leave the auth callback before making another Supabase auth call.
      setTimeout(async () => {
        if (!active || version !== generation) return;
        try {
          const { data, error } = await client.auth.getUser();
          if (active && version === generation && !error && data.user?.id === id) {
            if (lastConfirmedOwner && next !== lastConfirmedOwner) clearChatSessionStorage();
            lastConfirmedOwner = next;
            publish(next);
            publishStatus("ready");
          } else if (active && version === generation) {
            publishStatus("failed");
          }
        } catch {
          if (active && version === generation) publishStatus("failed");
          // Identity remains unknown. Never restore a cached account on error.
        }
      }, 0);
    });
    unsubscribe = () => data.subscription.unsubscribe();
  }

  function reset() {
    generation++;
    publish(null);
    clearChatSessionStorage();
    unsubscribe?.();
    // Subscribe again for a fresh INITIAL_SESSION, including after a reset
    // from a different tab that did not cause a local sign-in event.
    try { subscribe(); } catch { publishStatus("failed"); /* stay unverified */ }
  }
  function storage(event: StorageEvent) {
    if (event.key === CHAT_RESET_SIGNAL_KEY && event.newValue) reset();
  }
  const retry = () => {
    if (verified) { publishStatus("ready"); return; }
    generation++;
    unsubscribe?.();
    try { subscribe(); } catch { publishStatus("failed"); /* stay unverified */ }
  };
  startRetry = retry;
  window.addEventListener("online", retry);
  window.addEventListener("focus", retry);
  window.addEventListener(CHAT_RESET_EVENT, reset);
  window.addEventListener("storage", storage);
  try { subscribe(); } catch { publishStatus("failed"); /* stay unverified */ }
  return () => {
    active = false;
    generation++;
    unsubscribe?.();
    if (startRetry === retry) startRetry = undefined;
    window.removeEventListener("online", retry);
    window.removeEventListener("focus", retry);
    window.removeEventListener(CHAT_RESET_EVENT, reset);
    window.removeEventListener("storage", storage);
  };
}
