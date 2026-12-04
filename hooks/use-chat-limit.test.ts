import assert from "node:assert/strict";
import test, { mock, type TestContext } from "node:test";

let stateIndex = 0;
const states: unknown[] = [];
let refIndex = 0;
const refs: Array<{ current: unknown }> = [];
let effectIndex = 0;
let pendingEffects: Array<() => void> = [];
const priorEffectDeps: unknown[][] = [];

mock.module("react", {
  namedExports: {
    useCallback: (callback: unknown) => callback,
    useRef(value: unknown) {
      const index = refIndex++;
      return (refs[index] ??= { current: value });
    },
    useState(initial: unknown) {
      const index = stateIndex++;
      if (!(index in states)) {
        states[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown) => {
        states[index] =
          typeof next === "function"
            ? (next as (prev: unknown) => unknown)(states[index])
            : next;
      };
      return [states[index], setState];
    },
    useEffect(effect: () => void, deps: unknown[]) {
      const index = effectIndex++;
      if (
        !priorEffectDeps[index] ||
        deps.some((value, j) => !Object.is(value, priorEffectDeps[index][j]))
      ) {
        priorEffectDeps[index] = deps;
        pendingEffects.push(effect);
      }
    },
  },
});

const limitModule = import("./use-chat-limit.ts");

function renderHook<T>(invoke: () => T): T {
  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  const result = invoke();
  const effects = pendingEffects;
  pendingEffects = [];
  effects.forEach((effect) => effect());
  return result;
}

function resetHookState(t: TestContext, initialStorage?: Map<string, string>) {
  states.length = 0;
  refs.length = 0;
  priorEffectDeps.length = 0;
  pendingEffects = [];

  const saved = initialStorage ?? new Map<string, string>();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value);
      },
    },
    configurable: true,
  });

  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (oldStorage) Object.defineProperty(globalThis, "localStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });

  return saved;
}

test("getChatLimitStorageKey uses Asia/Manila civil date across UTC midnight boundary", async () => {
  const { getChatLimitStorageKey, CHAT_LIMIT_STORAGE_PREFIX } = await limitModule;

  // 15:59:59 UTC is 23:59:59 in Asia/Manila (same date)
  assert.equal(
    getChatLimitStorageKey(new Date("2026-04-10T15:59:59.000Z")),
    `${CHAT_LIMIT_STORAGE_PREFIX}2026-04-10`,
  );

  // 16:00:00 UTC is 00:00:00 next day in Asia/Manila (rolls over!)
  assert.equal(
    getChatLimitStorageKey(new Date("2026-04-10T16:00:00.000Z")),
    `${CHAT_LIMIT_STORAGE_PREFIX}2026-04-11`,
  );
});

test("parseStoredChatCount recovers cleanly from NaN, negative, and corrupted values", async () => {
  const { parseStoredChatCount } = await limitModule;

  assert.equal(parseStoredChatCount(null), 0);
  assert.equal(parseStoredChatCount(undefined), 0);
  assert.equal(parseStoredChatCount(""), 0);
  assert.equal(parseStoredChatCount("NaN"), 0);
  assert.equal(parseStoredChatCount("-3"), 0);
  assert.equal(parseStoredChatCount("3.5"), 0);
  assert.equal(parseStoredChatCount("abc"), 0);
  assert.equal(parseStoredChatCount("12px"), 0);
  assert.equal(parseStoredChatCount("0"), 0);
  assert.equal(parseStoredChatCount("4"), 4);
  assert.equal(parseStoredChatCount("  6  "), 6);
});

test("readChatLimitCount and writeChatLimitCount handle storage failures safely", async () => {
  const { readChatLimitCount, writeChatLimitCount } = await limitModule;
  const throwingStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };

  assert.equal(readChatLimitCount(throwingStorage), 0);
  assert.equal(readChatLimitCount(null), 0);
  assert.doesNotThrow(() => writeChatLimitCount(throwingStorage, 3));
  assert.doesNotThrow(() => writeChatLimitCount(null, 3));
});

test("useChatLimit recovers corrupted stored count, uses functional updates, and enforces limit", async (t) => {
  const { useChatLimit, getChatLimitStorageKey, DAILY_CHAT_LIMIT } = await limitModule;
  const todayKey = getChatLimitStorageKey();
  const saved = resetHookState(t, new Map([[todayKey, "not-a-number"]]));

  // Initial render + mount effect
  renderHook(useChatLimit);
  const initialized = renderHook(useChatLimit);
  assert.equal(initialized.isInitialized, true);
  assert.equal(initialized.count, 0);
  assert.equal(initialized.remaining, DAILY_CHAT_LIMIT);
  assert.equal(initialized.isLimitReached, false);

  // Two back-to-back calls on the same render closure must both increment (functional updater)
  initialized.increment();
  initialized.increment();

  const afterTwo = renderHook(useChatLimit);
  assert.equal(afterTwo.count, 2);
  assert.equal(afterTwo.remaining, DAILY_CHAT_LIMIT - 2);
  assert.equal(saved.get(todayKey), "2");

  // Push to limit
  for (let i = 0; i < DAILY_CHAT_LIMIT - 2; i += 1) {
    afterTwo.increment();
  }
  const atLimit = renderHook(useChatLimit);
  assert.equal(atLimit.count, DAILY_CHAT_LIMIT);
  assert.equal(atLimit.remaining, 0);
  assert.equal(atLimit.isLimitReached, true);
  assert.equal(saved.get(todayKey), String(DAILY_CHAT_LIMIT));
});
