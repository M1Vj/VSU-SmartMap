export const CHAT_STORAGE_KEY = "vsu-smartmap-chat";
export const CHAT_CONVERSATION_ID_KEY = "vsu-smartmap-chat-conversation-id";
export const CHAT_RESET_EVENT = "vsu-smartmap:chat-reset";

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
}
