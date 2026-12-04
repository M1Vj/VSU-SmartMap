"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatManilaCivilDate } from "@/lib/schedule/time";

export const DAILY_CHAT_LIMIT = 6;
export const CHAT_LIMIT_STORAGE_PREFIX = "vsu_chat_limit_";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function getChatLimitStorageKey(now: Date = new Date()): string {
  return `${CHAT_LIMIT_STORAGE_PREFIX}${formatManilaCivilDate(now)}`;
}

export function parseStoredChatCount(raw: string | null | undefined): number {
  if (typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return 0;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed) || parsed < 0) return 0;
  return parsed;
}

export function readChatLimitCount(
  storage: StorageLike | null,
  now: Date = new Date(),
): number {
  if (!storage) return 0;
  try {
    return parseStoredChatCount(storage.getItem(getChatLimitStorageKey(now)));
  } catch {
    return 0;
  }
}

export function writeChatLimitCount(
  storage: StorageLike | null,
  count: number,
  now: Date = new Date(),
): void {
  if (!storage) return;
  const safeCount =
    Number.isFinite(count) && !Number.isNaN(count) && count > 0
      ? Math.floor(count)
      : 0;
  try {
    storage.setItem(getChatLimitStorageKey(now), String(safeCount));
  } catch {
    // Ignore storage errors (private mode / quota exceeded)
  }
}

function getSafeLocalStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function useChatLimit() {
  const [count, setCount] = useState(0);
  const [isInitialized, setIsInitialized] = useState(false);
  const activeDateKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const now = new Date();
    activeDateKeyRef.current = getChatLimitStorageKey(now);
    const storedCount = readChatLimitCount(getSafeLocalStorage(), now);
    setCount(storedCount);
    setIsInitialized(true);
  }, []);

  const increment = useCallback(() => {
    const now = new Date();
    const todayKey = getChatLimitStorageKey(now);
    const storage = getSafeLocalStorage();

    setCount((prev) => {
      const base =
        activeDateKeyRef.current && activeDateKeyRef.current !== todayKey
          ? readChatLimitCount(storage, now)
          : prev;
      activeDateKeyRef.current = todayKey;
      const safePrev =
        Number.isFinite(base) && !Number.isNaN(base) && base >= 0
          ? Math.floor(base)
          : 0;
      const next = safePrev + 1;
      writeChatLimitCount(storage, next, now);
      return next;
    });
  }, []);

  return {
    count,
    limit: DAILY_CHAT_LIMIT,
    remaining: Math.max(0, DAILY_CHAT_LIMIT - count),
    isLimitReached: count >= DAILY_CHAT_LIMIT,
    increment,
    isInitialized,
  };
}
