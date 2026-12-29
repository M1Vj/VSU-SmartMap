import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";
import { CHAT_RESET_EVENT, CHAT_RESET_SIGNAL_KEY, clearChatSessionStorage } from "./session";

export type ChatOwner = "anonymous" | `user:${string}`;
type Listener = (owner: ChatOwner | null) => void;
const listeners = new Set<Listener>();
let verified: ChatOwner | null = null;
let stop: (() => void) | undefined;

// The shell and the chat view share one verification. A gap with no subscribers
// invalidates the result, so a later mount cannot inherit an old auth baseline.
export function watchChatOwner(listener: Listener) {
  listeners.add(listener);
  if (listeners.size === 1) stop = startWatching();
  else if (verified) listener(verified);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
      verified = null;
    }
  };
}

function startWatching() {
  let generation = 0;
  let active = true;
  let subscription = 0;
  let unsubscribe: (() => void) | undefined;
  const publish = (owner: ChatOwner | null) => {
    if (verified === owner) return;
    verified = owner;
    for (const listener of listeners) listener(owner);
  };

  function subscribe() {
    const currentSubscription = ++subscription;
    const client = getSupabaseBrowserClient();
    if (!client.auth?.onAuthStateChange) return;
    const { data } = client.auth.onAuthStateChange((event: string, session: { user?: { id?: string } } | null) => {
      if (!active || subscription !== currentSubscription) return;
      const version = ++generation;
      const id = session?.user?.id;
      const next = session === null && (event === "INITIAL_SESSION" || event === "SIGNED_OUT")
        ? "anonymous" : typeof id === "string" && id.trim() ? `user:${id}` as const : null;
      if (verified && next !== verified) {
        publish(null);
        clearChatSessionStorage();
      }
      if (!next || next === verified) return;
      if (next === "anonymous") {
        publish(next);
        return;
      }
      // Leave the auth callback before making another Supabase auth call.
      setTimeout(async () => {
        if (!active || version !== generation) return;
        try {
          const { data, error } = await client.auth.getUser();
          if (active && version === generation && !error && data.user?.id === id) publish(next);
        } catch {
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
    try { subscribe(); } catch { /* stay unverified */ }
  }
  function storage(event: StorageEvent) {
    if (event.key === CHAT_RESET_SIGNAL_KEY && event.newValue) reset();
  }
  const retry = () => {
    if (verified) return;
    generation++;
    unsubscribe?.();
    try { subscribe(); } catch { /* stay unverified */ }
  };
  window.addEventListener("online", retry);
  window.addEventListener("focus", retry);
  window.addEventListener(CHAT_RESET_EVENT, reset);
  window.addEventListener("storage", storage);
  try { subscribe(); } catch { /* stay unverified */ }
  return () => {
    active = false;
    generation++;
    unsubscribe?.();
    window.removeEventListener("online", retry);
    window.removeEventListener("focus", retry);
    window.removeEventListener(CHAT_RESET_EVENT, reset);
    window.removeEventListener("storage", storage);
  };
}
