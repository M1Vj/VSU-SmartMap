import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement, forwardRef, useState, type ReactNode } from "react";

let retryOutcome: "ready" | "failed" = "ready";
let retryCalls = 0;
let holdRetry = false;
let releaseRetry: (() => void) | undefined;
let limitStillLoading = false;

mock.module("@/hooks/use-chat", { namedExports: {
  useChat: () => {
    const [verificationStatus, setVerificationStatus] = useState<"pending" | "ready" | "failed">("failed");
    return {
      messages: [], isReady: verificationStatus === "ready", verificationStatus,
      retryVerification: () => {
        retryCalls += 1;
        setVerificationStatus("pending");
        if (holdRetry) {
          releaseRetry = () => setVerificationStatus(retryOutcome);
        } else {
          setTimeout(() => setVerificationStatus(retryOutcome), 0);
        }
      },
      isLoading: false, sendMessage: async () => false, stopGeneration: () => {},
      clearMessages: () => {}, retryLastMessage: async () => false,
    };
  },
} });
mock.module("@/hooks/use-chat-limit", { namedExports: {
  useChatLimit: () => ({ remaining: 5, limit: 10, isLimitReached: false, increment: () => {}, isInitialized: !limitStillLoading }),
} });
mock.module("@/components/ui/scroll-area", { namedExports: {
  ScrollArea: ({ children }: { children: ReactNode }) => createElement("div", null, children),
} });
const MockButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  (props, ref) => createElement("button", { ...props, ref }),
);
MockButton.displayName = "MockButton";
mock.module("@/components/ui/button", { namedExports: { Button: MockButton } });
mock.module("@/components/ui/dialog", { namedExports: {
  Dialog: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  DialogContent: ({ children }: { children: ReactNode }) => createElement("div", null, children),
  DialogDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
  DialogFooter: ({ children }: { children: ReactNode }) => createElement("footer", null, children),
  DialogHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
  DialogTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
} });
for (const name of [
  "./chat-header", "./chat-welcome", "./chat-message", "./chat-facility-cards",
  "./chat-event-cards", "./chat-boarding-house-card", "./typing-indicator",
] as const) {
  mock.module(name, { namedExports: {
    ChatHeader: () => null, ChatWelcome: () => null, ChatMessage: () => null,
    ChatFacilityCards: () => null, ChatEventCards: () => null,
    ChatBoardingHouseCard: () => null, TypingIndicator: () => null,
  } });
}
mock.module("./chat-input", { namedExports: {
  ChatInput: ({ disabled }: { disabled?: boolean }) => createElement("textarea", { id: "chat-message", disabled }),
} });
mock.module("lucide-react", { namedExports: {
  ArrowDown: () => null, Bot: () => null, WifiOff: () => null,
} });

test("retry success hands focus to the composer and repeated failure preserves Retry focus", async (t) => {
  const { JSDOM } = createRequire(import.meta.url)("jsdom");
  const dom = new JSDOM("<main></main>", { url: "https://smartmap.test/", pretendToBeVisual: true });
  const document = dom.window.document as Document;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"] as const) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: key === "window" ? dom.window : key === "document" ? dom.window.document : key === "navigator" ? dom.window.navigator : true,
      configurable: true,
      writable: true,
    });
  }
  const { createRoot } = await import("react-dom/client");
  const { ChatView } = await import("./chat-view");
  const root = createRoot(document.querySelector("main")!);
  const render = async (key: string) => act(async () => root.render(createElement(ChatView, { key })));
  try {
    retryOutcome = "ready";
    retryCalls = 0;
    holdRetry = true;
    await render("success");
    const retry = document.querySelector<HTMLButtonElement>("button");
    const composer = document.getElementById("chat-message") as HTMLTextAreaElement;
    assert.ok(retry);
    retry.focus();
    await act(async () => { retry.click(); });
    assert.equal(retry.getAttribute("aria-disabled"), "true");
    assert.equal(retry.hasAttribute("disabled"), false);
    assert.equal(document.activeElement === retry, true);
    const callsAfterFirstClick = retryCalls;
    retry.click();
    assert.equal(retryCalls, callsAfterFirstClick);
    assert.equal(document.activeElement === retry, true);
    holdRetry = false;
    await act(async () => {
      releaseRetry?.();
      releaseRetry = undefined;
    });
    assert.equal(document.activeElement === composer, true);
    assert.equal(retry.getAttribute("tabindex"), "-1");
    assert.equal(retry.getAttribute("aria-hidden"), "true");

    retryOutcome = "failed";
    await render("failure");
    const retryAgain = [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Retry");
    assert.ok(retryAgain);
    retryAgain.focus();
    await act(async () => {
      retryAgain.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    assert.equal(retryAgain.getAttribute("aria-disabled"), "false");
    assert.equal(retryAgain.hasAttribute("aria-hidden"), false);
    assert.equal(document.activeElement === retryAgain, true);

    limitStillLoading = true;
    retryOutcome = "ready";
    await render("disabled");
    const disabledRetry = [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Retry");
    assert.ok(disabledRetry);
    disabledRetry.focus();
    await act(async () => {
      disabledRetry.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    const fallback = document.querySelector<HTMLElement>('[role="status"][tabindex="-1"]');
    assert.ok(fallback);
    assert.equal(document.activeElement, fallback);
    fallback.focus();
    limitStillLoading = false;
    await render("disabled");
    const enabledComposer = document.getElementById("chat-message");
    assert.equal(document.activeElement === enabledComposer, true);

    limitStillLoading = true;
    await render("disabled");
    const blockedAgain = document.querySelector<HTMLElement>('[role="status"][tabindex="-1"]');
    assert.ok(blockedAgain);
    blockedAgain.focus();
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Elsewhere";
    document.querySelector("main")!.appendChild(elsewhere);
    elsewhere.focus();
    limitStillLoading = false;
    await render("disabled");
    assert.equal(document.activeElement === elsewhere, true);
  } finally {
    limitStillLoading = false;
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
