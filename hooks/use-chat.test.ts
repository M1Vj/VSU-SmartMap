import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { act, createElement } from "react";

import {
  buildChatRequestBody,
  CHAT_CONVERSATION_ID_KEY,
  extractSseDataPayload,
  getOrCreateConversationId,
  parseFollowUps,
  readFeedbackCredentials,
  rotateConversationId,
  useChat,
} from "./use-chat.ts";
import { resetChatSession } from "@/lib/chat/session";

test("getOrCreateConversationId persists and reuses a stable UUID", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const generated = "a285a87d-15a2-4b4d-8685-817eb1495a8a";

  assert.equal(getOrCreateConversationId(storage, () => generated), generated);
  assert.equal(getOrCreateConversationId(storage, () => "should-not-run"), generated);
});

test("getOrCreateConversationId and rotateConversationId survive storage errors", () => {
  const throwingStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";

  assert.equal(getOrCreateConversationId(throwingStorage, () => first), first);
  assert.equal(rotateConversationId(throwingStorage, () => second), second);
  assert.equal(rotateConversationId(null, () => second), second);
});

test("rotateConversationId overwrites stored conversation ID with a fresh UUID", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const first = "a285a87d-15a2-4b4d-8685-817eb1495a8a";
  const second = "b396b98e-26b3-4c5e-9796-928fc2506b9b";

  assert.equal(getOrCreateConversationId(storage, () => first), first);
  assert.equal(rotateConversationId(storage, () => second), second);
  assert.equal(values.get(CHAT_CONVERSATION_ID_KEY), second);
});

test("buildChatRequestBody includes the stable conversation ID", () => {
  assert.deepEqual(
    buildChatRequestBody({
      message: "Where is the library?",
      history: [],
      summary: undefined,
      streaming: true,
      conversationId: "a285a87d-15a2-4b4d-8685-817eb1495a8a",
    }),
    {
      message: "Where is the library?",
      history: [],
      summary: undefined,
      streaming: true,
      conversationId: "a285a87d-15a2-4b4d-8685-817eb1495a8a",
    },
  );
});

test("readFeedbackCredentials accepts only complete string credentials", () => {
  assert.deepEqual(
    readFeedbackCredentials({
      turnId: "turn-1",
      feedbackToken: "token-1",
      requestId: "request-1",
    }),
    { turnId: "turn-1", feedbackToken: "token-1", requestId: "request-1" },
  );
  assert.equal(readFeedbackCredentials({ turnId: "turn-1" }), undefined);
});

test("parseFollowUps extracts and deduplicates followUp and followUps", () => {
  assert.deepEqual(
    parseFollowUps({
      followUp: "  Where is CET? ",
      followUps: ["Where is CET?", "where is cet?", "How far is the Main Library?", "", 123],
    }),
    {
      followUp: "Where is CET?",
      followUps: ["Where is CET?", "How far is the Main Library?"],
    },
  );

  assert.deepEqual(parseFollowUps({ followUp: "   ", followUps: [] }), {
    followUp: null,
  });
  assert.deepEqual(parseFollowUps(null), { followUp: null });
});

test("extractSseDataPayload extracts data lines and ignores [DONE] and comments", () => {
  assert.equal(
    extractSseDataPayload('event: message\ndata: {"type":"chunk","content":"Hi"}'),
    '{"type":"chunk","content":"Hi"}',
  );
  assert.equal(extractSseDataPayload("data: [DONE]"), null);
  assert.equal(extractSseDataPayload(": keep-alive"), null);
});

async function setupUseChatHarness(
  t: TestContext,
  streaming = true,
  seed?: { legacyMessages?: unknown; sessionMessages?: unknown },
) {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      options: { url: string; pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<main></main>", {
    url: "https://smartmap.test/",
    pretendToBeVisual: true,
  });

  const globals = [
    "window",
    "document",
    "navigator",
    "localStorage",
    "sessionStorage",
    "Element",
    "HTMLElement",
    "DocumentFragment",
    "MutationObserver",
    "Node",
    "NodeFilter",
  ] as const;
  const previousGlobals = new Map<string, PropertyDescriptor | undefined>();
  for (const key of globals) {
    previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
  }
  if (seed?.legacyMessages) {
    dom.window.localStorage.setItem("vsu-smartmap-chat", JSON.stringify(seed.legacyMessages));
  }
  if (seed?.sessionMessages) {
    dom.window.sessionStorage.setItem("vsu-smartmap-chat", JSON.stringify(seed.sessionMessages));
  }
  const previousAct = Object.getOwnPropertyDescriptor(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
  );
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
    value: true,
    configurable: true,
    writable: true,
  });

  const { createRoot } = await import("react-dom/client");
  const mount = document.querySelector("main");
  assert.ok(mount);
  const root = createRoot(mount);

  let latest!: ReturnType<typeof useChat>;
  function Harness() {
    latest = useChat({ streaming });
    return null;
  }

  await act(async () => {
    root.render(createElement(Harness));
  });

  t.after(async () => {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    for (const [key, desc] of previousGlobals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    if (previousAct) {
      Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousAct);
    } else {
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  });

  return {
    get state() {
      return latest;
    },
  };
}

test("useChat ignores legacy origin-wide chat history", async (t) => {
  const harness = await setupUseChatHarness(t, true, {
    legacyMessages: [
      {
        id: "legacy-user",
        role: "user",
        content: "A previous student message",
        timestamp: new Date().toISOString(),
      },
    ],
  });

  assert.deepEqual(harness.state.messages, []);
  assert.doesNotMatch(window.sessionStorage.getItem("vsu-smartmap-chat") ?? "", /previous student/);
});

test("resetChatSession clears active messages and both current and legacy storage", async (t) => {
  const harness = await setupUseChatHarness(t, true, {
    legacyMessages: [{ id: "legacy", role: "user", content: "legacy account", timestamp: new Date().toISOString() }],
    sessionMessages: [{ id: "current", role: "user", content: "current account", timestamp: new Date().toISOString() }],
  });
  window.sessionStorage.setItem(CHAT_CONVERSATION_ID_KEY, "11111111-1111-4111-8111-111111111111");
  window.localStorage.setItem(CHAT_CONVERSATION_ID_KEY, "22222222-2222-4222-8222-222222222222");

  assert.match(harness.state.messages[0]?.content ?? "", /current account/);

  await act(async () => {
    resetChatSession();
    await Promise.resolve();
  });

  assert.deepEqual(harness.state.messages, []);
  assert.equal(window.sessionStorage.getItem("vsu-smartmap-chat"), null);
  assert.equal(window.sessionStorage.getItem(CHAT_CONVERSATION_ID_KEY), null);
  assert.equal(window.localStorage.getItem("vsu-smartmap-chat"), null);
  assert.equal(window.localStorage.getItem(CHAT_CONVERSATION_ID_KEY), null);
});

test("useChat clears in-memory state when another tab broadcasts an account reset", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  window.sessionStorage.setItem("vsu-smartmap-chat", JSON.stringify([{
    id: "current",
    role: "user",
    content: "private account message",
    timestamp: new Date().toISOString(),
  }]));

  await act(async () => {
    window.dispatchEvent(new window.StorageEvent("storage", {
      key: "vsu-smartmap-chat-reset-signal",
      newValue: String(Date.now()),
      storageArea: window.localStorage,
    }));
    await Promise.resolve();
  });

  assert.deepEqual(harness.state.messages, []);
  assert.equal(window.sessionStorage.getItem("vsu-smartmap-chat"), null);
  assert.equal(window.sessionStorage.getItem(CHAT_CONVERSATION_ID_KEY), null);
});

function createControllableSseResponse() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl;
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    response: new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }),
    get cancelled() {
      return cancelled;
    },
    push(data: unknown) {
      if (cancelled) return;
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
    },
    close() {
      if (cancelled) return;
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
    closeRaw() {
      if (cancelled) return;
      controller.close();
    },
  };
}

test("useChat streams SSE chunk -> final and hydrates cards, followUps, and credentials", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  const sse = createControllableSseResponse();

  t.mock.method(globalThis, "fetch", async () => sse.response);

  let sendPromise!: Promise<boolean>;
  await act(async () => {
    sendPromise = harness.state.sendMessage("Where is the Main Library?");
  });

  assert.equal(harness.state.isLoading, true);
  assert.equal(harness.state.messages[0]?.role, "user");
  assert.equal(harness.state.messages[0]?.content, "Where is the Main Library?");

  await act(async () => {
    sse.push({ type: "chunk", content: "Main Library " });
    await Promise.resolve();
  });
  assert.equal(harness.state.messages[1]?.content, "Main Library ");

  await act(async () => {
    sse.push({ type: "chunk", content: "is near Upper Oval." });
    sse.push({
      type: "final",
      content: "Main Library is near Upper Oval.",
      facilities: [
        {
          facility: { id: "fac-lib", name: "Main Library", category: "library" },
          matchReason: "exact",
          confidence: 1,
        },
      ],
      followUp: "Are there CRs near Main Library?",
      followUps: ["Are there CRs near Main Library?", "How do I walk to Main Library?"],
      turnId: "turn-1",
      feedbackToken: "fb-token-1",
      requestId: "req-1",
    });
    sse.close();
    const ok = await sendPromise;
    assert.equal(ok, true);
  });

  assert.equal(harness.state.isLoading, false);
  assert.equal(harness.state.error, null);
  const reply = harness.state.messages[1];
  assert.equal(reply?.content, "Main Library is near Upper Oval.");
  assert.equal(reply?.facilities?.[0]?.facility.id, "fac-lib");
  assert.equal(reply?.followUp, "Are there CRs near Main Library?");
  assert.deepEqual(reply?.followUps, [
    "Are there CRs near Main Library?",
    "How do I walk to Main Library?",
  ]);
  assert.equal(reply?.turnId, "turn-1");
  assert.equal(reply?.feedbackToken, "fb-token-1");
  assert.equal(reply?.requestId, "req-1");
});

test("useChat handles SSE error frames and allows retryLastMessage to recover", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  let attempt = 0;

  t.mock.method(globalThis, "fetch", async () => {
    attempt += 1;
    const sse = createControllableSseResponse();
    if (attempt === 1) {
      sse.push({ type: "error", error: "Temporary AI failure" });
      sse.close();
    } else {
      sse.push({ type: "chunk", content: "Recovered answer" });
      sse.push({ type: "final", content: "Recovered answer" });
      sse.close();
    }
    return sse.response;
  });

  await act(async () => {
    const firstResult = await harness.state.sendMessage("Where is CET?");
    assert.equal(firstResult, false);
  });

  assert.equal(harness.state.isLoading, false);
  assert.equal(harness.state.error, "Temporary AI failure");
  assert.equal(harness.state.messages.at(-1)?.isError, true);
  assert.equal(harness.state.messages.at(-1)?.content, "Temporary AI failure");

  await act(async () => {
    const retryResult = await harness.state.retryLastMessage();
    assert.equal(retryResult, true);
  });

  assert.equal(attempt, 2);
  assert.equal(harness.state.isLoading, false);
  assert.equal(harness.state.error, null);
  assert.equal(harness.state.messages.some((m) => m.isError), false);
  assert.equal(harness.state.messages.at(-1)?.content, "Recovered answer");
});

test("useChat stopGeneration aborts in-flight stream and cleans up empty assistant placeholder", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  let capturedSignal: AbortSignal | undefined;

  t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
    capturedSignal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  });

  let pending!: Promise<boolean>;
  await act(async () => {
    pending = harness.state.sendMessage("Where is the Registrar?");
  });

  assert.equal(harness.state.isLoading, true);
  assert.equal(capturedSignal?.aborted, false);

  await act(async () => {
    harness.state.stopGeneration();
    const resolved = await pending;
    assert.equal(resolved, false);
  });

  assert.equal(capturedSignal?.aborted, true);
  assert.equal(harness.state.isLoading, false);
  assert.equal(harness.state.error, null);
  assert.equal(harness.state.messages.length, 1);
  assert.equal(harness.state.messages[0]?.role, "user");
});

test("useChat protects against out-of-order responses when a newer message aborts an earlier request", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  const firstSse = createControllableSseResponse();
  const secondSse = createControllableSseResponse();
  let callCount = 0;
  let firstSignal: AbortSignal | undefined;

  t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
    callCount += 1;
    if (callCount === 1) {
      firstSignal = init?.signal ?? undefined;
      return firstSse.response;
    }
    return secondSse.response;
  });

  let firstPromise!: Promise<boolean>;
  await act(async () => {
    firstPromise = harness.state.sendMessage("First question");
  });

  let secondPromise!: Promise<boolean>;
  await act(async () => {
    secondPromise = harness.state.sendMessage("Second question");
  });

  assert.equal(firstSignal?.aborted, true);

  // Late frames arriving from the superseded first stream must be ignored
  await act(async () => {
    firstSse.push({ type: "chunk", content: "Stale first chunk" });
    firstSse.push({ type: "final", content: "Stale first final" });
    firstSse.close();
    const firstResult = await firstPromise;
    assert.equal(firstResult, false);
  });

  await act(async () => {
    secondSse.push({ type: "chunk", content: "Fresh second answer" });
    secondSse.push({ type: "final", content: "Fresh second answer" });
    secondSse.close();
    const secondResult = await secondPromise;
    assert.equal(secondResult, true);
  });

  assert.equal(harness.state.isLoading, false);
  assert.equal(
    harness.state.messages.some((m) => m.content.includes("Stale first")),
    false,
  );
  assert.equal(harness.state.messages.at(-1)?.content, "Fresh second answer");
});

test("useChat stopGeneration mid-stream never persists partial assistant text to sessionStorage or sends it in history", async (t) => {
  const harness = await setupUseChatHarness(t, true);
  const firstSse = createControllableSseResponse();
  const secondSse = createControllableSseResponse();
  const capturedBodies: Array<{
    message: string;
    history: Array<{ role: string; content: string }>;
    summary?: string;
  }> = [];
  let callCount = 0;

  t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
    callCount += 1;
    if (typeof init?.body === "string") {
      capturedBodies.push(JSON.parse(init.body));
    }
    return callCount === 1 ? firstSse.response : secondSse.response;
  });

  let firstPromise!: Promise<boolean>;
  await act(async () => {
    firstPromise = harness.state.sendMessage("Where is the Main Library?");
  });

  await act(async () => {
    firstSse.push({ type: "chunk", content: "Partial unverified text" });
    await Promise.resolve();
  });

  assert.equal(harness.state.isLoading, true);
  assert.equal(harness.state.messages[1]?.content, "Partial unverified text");
  assert.equal(
    (harness.state.messages[1] as { isStreaming?: boolean } | undefined)?.isStreaming,
    true,
  );
  const storedWhileStreaming = sessionStorage.getItem("vsu-smartmap-chat") ?? "";
  assert.equal(storedWhileStreaming.includes("Partial unverified text"), false);

  await act(async () => {
    harness.state.stopGeneration();
    const firstResult = await firstPromise;
    assert.equal(firstResult, false);
  });

  assert.equal(harness.state.isLoading, false);
  assert.equal(
    harness.state.messages.some((m) => m.content.includes("Partial unverified text")),
    false,
  );
  const storedAfterStop = sessionStorage.getItem("vsu-smartmap-chat") ?? "";
  assert.equal(storedAfterStop.includes("Partial unverified text"), false);

  let secondPromise!: Promise<boolean>;
  await act(async () => {
    secondPromise = harness.state.sendMessage("Where is CET?");
  });
  await act(async () => {
    secondSse.push({ type: "chunk", content: "CET is on Lower Campus." });
    secondSse.push({ type: "final", content: "CET is on Lower Campus." });
    secondSse.close();
    const secondResult = await secondPromise;
    assert.equal(secondResult, true);
  });

  assert.equal(capturedBodies.length, 2);
  const secondHistory = capturedBodies[1]?.history ?? [];
  assert.equal(
    secondHistory.some((entry) => entry.content.includes("Partial unverified text")),
    false,
  );
  assert.equal(
    (capturedBodies[1]?.summary ?? "").includes("Partial unverified text"),
    false,
  );
});
