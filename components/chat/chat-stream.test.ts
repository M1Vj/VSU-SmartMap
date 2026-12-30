import assert from "node:assert/strict";
import test, { mock, type TestContext } from "node:test";
import type { ChatState, ChatMessage } from "../../lib/types";

type Frame = Record<string, unknown>;

let state: ChatState | undefined;
let refIndex = 0;
const refs: Array<{ current: unknown }> = [];
let effectIndex = 0;
let pendingEffects: Array<{ index: number; effect: () => void | (() => void) }> = [];
const cleanups: Array<(() => void) | undefined> = [];
const priorEffectDeps: unknown[][] = [];

mock.module("react", {
  namedExports: {
    useCallback: (callback: unknown) => callback,
    useRef(value: unknown) {
      const index = refIndex++;
      return (refs[index] ??= { current: value });
    },
    useState(initial: ChatState) {
      state ??= initial;
      return [state, (next: ChatState | ((previous: ChatState) => ChatState)) => {
        state = typeof next === "function" ? next(state!) : next;
      }];
    },
    useEffect(effect: () => void | (() => void), deps: unknown[]) {
      const index = effectIndex++;
      if (!priorEffectDeps[index] || deps.some((value, j) => !Object.is(value, priorEffectDeps[index][j]))) {
        priorEffectDeps[index] = deps;
        pendingEffects.push({ index, effect });
      }
    },
  },
});

mock.module("@/lib/chat/owner", {
  namedExports: {
    watchChatOwner(callback: (owner: string) => void) {
      callback("anonymous");
      return () => {};
    },
  },
});

const hookModule = import("../../hooks/use-chat.ts");

function render(invokeHook: Awaited<typeof hookModule>["useChat"], options?: { streaming?: boolean }) {
  refIndex = 0;
  effectIndex = 0;
  const hook = invokeHook(options);
  const effects = pendingEffects;
  pendingEffects = [];
  effects.forEach(({ index, effect }) => {
    cleanups[index]?.();
    const cleanup = effect();
    cleanups[index] = typeof cleanup === "function" ? cleanup : undefined;
  });
  if (effects.length) return render(invokeHook, options);
  return hook;
}

function unmount() {
  for (let i = 0; i < cleanups.length; i += 1) {
    cleanups[i]?.();
    cleanups[i] = undefined;
  }
}

function createTestWindow() {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    addEventListener(type: string, listener: EventListener) {
      const entries = listeners.get(type) ?? new Set<EventListener>();
      entries.add(listener);
      listeners.set(type, entries);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
  };
}

type SyntheticResponse =
  | Frame[]
  | { frames: Frame[]; failAfterFrames: true }
  | { rawChunks: Uint8Array[] }
  | { json: Record<string, unknown> };

function setup(t: TestContext, responses: SyntheticResponse[]) {
  state = undefined;
  refs.length = 0;
  priorEffectDeps.length = 0;
  pendingEffects = [];
  cleanups.length = 0;

  const saved = new Map<string, string>();
  const requests: Array<{
    history: Array<{ role: string; content: string }>;
    conversationId: string;
  }> = [];
  const signals: AbortSignal[] = [];
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "window", { value: createTestWindow(), configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
    configurable: true,
  });
  Object.defineProperty(globalThis.window, "sessionStorage", {
    value: globalThis.sessionStorage,
    configurable: true,
  });
  t.after(() => {
    unmount();
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (oldStorage) Object.defineProperty(globalThis, "sessionStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(input, "/api/chat");
    const response = responses[requests.length];
    assert.ok(response, "an unexpected request was made");
    requests.push(JSON.parse(String(init.body)));
    if (init.signal) signals.push(init.signal);

    if (!Array.isArray(response) && "json" in response) {
      return new Response(JSON.stringify(response.json), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!Array.isArray(response) && "rawChunks" in response) {
      let chunkIndex = 0;
      return new Response(
        new ReadableStream(
          {
            pull(controller) {
              if (chunkIndex < response.rawChunks.length) {
                controller.enqueue(response.rawChunks[chunkIndex++]);
              } else {
                controller.close();
              }
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    }

    const frames = Array.isArray(response) ? response : response.frames;
    let index = 0;
    return new Response(new ReadableStream({
      pull(controller) {
        if (index < frames.length) {
          controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(frames[index++]) + "\n\n"));
        } else if (Array.isArray(response)) {
          controller.close();
        } else {
          controller.error(new Error("Synthetic transport closed after final"));
        }
      },
    }, { highWaterMark: 0 }), { headers: { "Content-Type": "text/event-stream" } });
  });
  const storedAssistant = () => ((JSON.parse(saved.get("vsu-smartmap-chat") ?? "{}").messages ?? []) as ChatMessage[])
    .filter((message) => message.role === "assistant");
  return { requests, signals, saved, storedAssistant };
}

const partial = { type: "chunk", content: "Synthetic partial campus answer" };
const final = {
  type: "final",
  content: "Synthetic completed campus answer",
  turnId: "test-turn",
  requestId: "test-request",
  feedbackToken: "test-feedback",
  facilities: [{ facilityId: "test-library", name: "Synthetic Library" }],
  followUp: "Show nearby food stalls?",
  followUps: ["Show nearby food stalls?", "Where is the Registrar?"],
};

test("chat stream EOF without a final frame is a retryable failure", async (t) => {
  const { useChat } = await hookModule;
  const { storedAssistant } = setup(t, [[partial]]);
  assert.equal(await render(useChat).sendMessage("Find the synthetic library"), false);
  const rendered = render(useChat);
  assert.equal(rendered.isLoading, false);
  assert.equal(storedAssistant().length, 1);
  assert.equal(storedAssistant()[0].isError, true);
  assert.doesNotMatch(storedAssistant()[0].content, /partial campus answer/);
});

test("stream error replaces partial output; one successful retry stores only the final answer", async (t) => {
  const { useChat } = await hookModule;
  const { requests, storedAssistant } = setup(t, [[partial, { type: "error", error: "Synthetic interruption" }], [partial, final]]);
  assert.equal(await render(useChat).sendMessage("Find the synthetic library"), false);
  const afterError = render(useChat);
  assert.equal(storedAssistant().length, 1);
  assert.equal(storedAssistant()[0].isError, true);
  assert.equal(await afterError.retryLastMessage(), true);
  render(useChat);
  assert.deepEqual(requests[1].history, []);
  const messages = storedAssistant();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].content, final.content);
  assert.deepEqual(messages[0].facilities, final.facilities);
  assert.equal(messages[0].followUp, final.followUp);
  assert.deepEqual(messages[0].followUps, final.followUps);
  assert.equal(messages[0].turnId, final.turnId);
  assert.equal(messages[0].requestId, final.requestId);
  assert.equal(messages[0].feedbackToken, final.feedbackToken);
});

test("malformed final does not confirm a partial reply", async (t) => {
  const { useChat } = await hookModule;
  const { storedAssistant } = setup(t, [[partial, { type: "final" }]]);
  assert.equal(await render(useChat).sendMessage("Find the synthetic library"), false);
  render(useChat);
  assert.equal(storedAssistant().length, 1);
  assert.equal(storedAssistant()[0].isError, true);
});

test("a valid final frame is terminal even if the transport later fails", async (t) => {
  const { useChat } = await hookModule;
  const { storedAssistant } = setup(t, [{ frames: [partial, final], failAfterFrames: true }]);
  assert.equal(await render(useChat).sendMessage("Find the synthetic library"), true);
  render(useChat);
  assert.equal(storedAssistant().length, 1);
  assert.equal(storedAssistant()[0].content, final.content);
  assert.equal(storedAssistant()[0].turnId, final.turnId);
});

test("a whitespace-only final does not turn the preceding chunk into a completed reply", async (t) => {
  const { useChat } = await hookModule;
  const { storedAssistant } = setup(t, [[partial, { type: "final", content: "   " }]]);
  assert.equal(await render(useChat).sendMessage("Find the synthetic library"), false);
  render(useChat);
  assert.equal(storedAssistant().length, 1);
  assert.equal(storedAssistant()[0].isError, true);
  assert.doesNotMatch(storedAssistant()[0].content, /partial campus answer/);
});

test("normalizes CRLF SSE delimiters and flushes trailing final payload without trailing newlines", async (t) => {
  const { useChat } = await hookModule;
  const enc = new TextEncoder();
  const crlfStream = {
    rawChunks: [
      enc.encode(`data: ${JSON.stringify(partial)}\r`),
      enc.encode(`\n\r\ndata: ${JSON.stringify({
        type: "final",
        content: "Final answer via CRLF without trailing delimiter — ₱2,500",
        followUp: "Show boarding houses?",
        followUps: ["Show boarding houses?", "Show map?"],
      })}`),
    ],
  };

  const { storedAssistant } = setup(t, [crlfStream]);
  assert.equal(await render(useChat).sendMessage("Boarding houses?"), true);
  render(useChat);
  const assistants = storedAssistant();
  assert.equal(assistants.length, 1);
  assert.equal(assistants[0].content, "Final answer via CRLF without trailing delimiter — ₱2,500");
  assert.equal(assistants[0].followUp, "Show boarding houses?");
  assert.deepEqual(assistants[0].followUps, ["Show boarding houses?", "Show map?"]);
});

test("non-streaming JSON response parses both followUp and followUps", async (t) => {
  const { useChat } = await hookModule;
  const { storedAssistant } = setup(t, [
    {
      json: {
        content: "Main Library is near the Upper Oval.",
        followUp: "Directions to Main Library?",
        followUps: ["Directions to Main Library?", "Library hours?"],
      },
    },
  ]);

  assert.equal(await render(useChat, { streaming: false }).sendMessage("Main Library?"), true);
  render(useChat, { streaming: false });
  const assistants = storedAssistant();
  assert.equal(assistants.length, 1);
  assert.equal(assistants[0].followUp, "Directions to Main Library?");
  assert.deepEqual(assistants[0].followUps, ["Directions to Main Library?", "Library hours?"]);
});

test("clearMessages rotates the stored conversation ID for subsequent requests", async (t) => {
  const { useChat } = await hookModule;
  const { requests, saved } = setup(t, [[final], [final]]);

  assert.equal(await render(useChat).sendMessage("First question"), true);
  render(useChat);
  const firstConversationId = JSON.parse(saved.get("vsu-smartmap-chat")!).conversationId;
  assert.ok(firstConversationId);
  assert.equal(requests[0].conversationId, firstConversationId);

  render(useChat).clearMessages();
  const rotatedConversationId = JSON.parse(saved.get("vsu-smartmap-chat")!).conversationId;
  assert.ok(rotatedConversationId);
  assert.notEqual(rotatedConversationId, firstConversationId);

  assert.equal(await render(useChat).sendMessage("Fresh topic"), true);
  assert.equal(requests[1].conversationId, rotatedConversationId);
});

test("stale aborted request does not clobber newer request state or leave empty placeholder", async (t) => {
  const { useChat } = await hookModule;
  state = undefined;
  refs.length = 0;
  priorEffectDeps.length = 0;
  pendingEffects = [];
  cleanups.length = 0;

  const saved = new Map<string, string>();
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "window", { value: createTestWindow(), configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
    configurable: true,
  });
  Object.defineProperty(globalThis.window, "sessionStorage", {
    value: globalThis.sessionStorage,
    configurable: true,
  });

  t.after(() => {
    unmount();
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (oldStorage) Object.defineProperty(globalThis, "sessionStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });

  let callCount = 0;
  let resolveSecond!: (value: Response) => void;
  let releaseLockCalled = false;

  t.mock.method(globalThis, "fetch", async (_input: string, init: RequestInit) => {
    callCount += 1;
    if (callCount === 1) {
      const stream = new ReadableStream({
        pull() {
          return new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => {
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          });
        },
      });
      const origGetReader = stream.getReader.bind(stream);
      stream.getReader = (() => {
        const reader = origGetReader();
        const origRelease = reader.releaseLock.bind(reader);
        reader.releaseLock = () => {
          releaseLockCalled = true;
          return origRelease();
        };
        return reader;
      }) as typeof stream.getReader;
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
    }

    return new Promise<Response>((resolve) => {
      resolveSecond = resolve;
    });
  });

  const hook1 = render(useChat);
  const firstPromise = hook1.sendMessage("Slow first query");
  await new Promise((r) => setTimeout(r, 10));

  // Start second request while first is still streaming its empty placeholder
  const hook2 = render(useChat);
  const secondPromise = hook2.sendMessage("Fast second query");

  const firstResult = await firstPromise;
  assert.equal(firstResult, false);
  assert.equal(releaseLockCalled, true);

  // Newer request MUST still be loading and have no empty assistant placeholder
  const midRender = render(useChat);
  assert.equal(midRender.isLoading, true);
  assert.equal(
    midRender.messages.some((m) => m.role === "assistant" && !m.content.trim()),
    false,
  );

  // Now finish second request
  resolveSecond(
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              `data: ${JSON.stringify({ type: "final", content: "Second answer" })}\n\n`,
            ),
          );
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    ),
  );

  assert.equal(await secondPromise, true);
  const doneRender = render(useChat);
  assert.equal(doneRender.isLoading, false);
  assert.equal(doneRender.messages.at(-1)?.content, "Second answer");
});

test("stopGeneration and unmount abort active requests cleanly", async (t) => {
  const { useChat } = await hookModule;
  state = undefined;
  refs.length = 0;
  priorEffectDeps.length = 0;
  pendingEffects = [];
  cleanups.length = 0;

  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "window", { value: createTestWindow(), configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    configurable: true,
  });
  Object.defineProperty(globalThis.window, "sessionStorage", {
    value: globalThis.sessionStorage,
    configurable: true,
  });

  t.after(() => {
    unmount();
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (oldStorage) Object.defineProperty(globalThis, "sessionStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });

  const signals: AbortSignal[] = [];
  t.mock.method(globalThis, "fetch", async (_input: string, init: RequestInit) => {
    if (init.signal) signals.push(init.signal);
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  });

  // Test stopGeneration
  const hook = render(useChat);
  const p1 = hook.sendMessage("In-flight request");
  render(useChat).stopGeneration();
  assert.equal(signals[0]?.aborted, true);
  assert.equal(await p1, false);
  assert.equal(render(useChat).isLoading, false);

  // Test unmount cleanup
  const p2 = render(useChat).sendMessage("Unmount request");
  unmount();
  assert.equal(signals[1]?.aborted, true);
  assert.equal(await p2, false);
});
