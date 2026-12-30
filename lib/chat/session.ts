export const CHAT_STORAGE_KEY = "vsu-smartmap-chat";
export const CHAT_CONVERSATION_ID_KEY = "vsu-smartmap-chat-conversation-id";
export const CHAT_RESET_EVENT = "vsu-smartmap:chat-reset";
export const CHAT_RESET_SIGNAL_KEY = "vsu-smartmap-chat-reset-signal";

const CHAT_STORAGE_KEYS = [CHAT_STORAGE_KEY, CHAT_CONVERSATION_ID_KEY] as const;

function clearStorage(storage: Storage | null | undefined) {
  if (!storage) return;
  for (const key of CHAT_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore blocked storage while still clearing any accessible store.
    }
  }
}

export function clearChatSessionStorage() {
  if (typeof window === "undefined") return;

  try {
    clearStorage(window.sessionStorage);
  } catch {
    // Ignore blocked sessionStorage.
  }
  try {
    clearStorage(window.localStorage);
  } catch {
    // Ignore blocked legacy localStorage.
  }
}

export function resetChatSession() {
  if (typeof window === "undefined") return;

  clearChatSessionStorage();
  try {
    window.dispatchEvent(new window.Event(CHAT_RESET_EVENT));
  } catch {
    // Ignore event failures in restricted browser contexts.
  }
  try {
    // Signal other tabs without placing chat content in shared storage.
    window.localStorage.setItem(CHAT_RESET_SIGNAL_KEY, String(Date.now()));
    window.localStorage.removeItem(CHAT_RESET_SIGNAL_KEY);
  } catch {
    // Ignore storage failures in restricted browser contexts.
  }
}

/** Never assign a new owner to a previous session, even if removal is blocked. */
export function discardForeignChat(owner: string) {
  try {
    const storage = window.sessionStorage;
    storage.removeItem(CHAT_CONVERSATION_ID_KEY);
    const raw = storage.getItem(CHAT_STORAGE_KEY);
    if (raw && JSON.parse(raw)?.owner !== owner) clearChatSessionStorage();
  } catch {
    clearChatSessionStorage();
  }
}
