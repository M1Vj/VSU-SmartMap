import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { mock } from "node:test";
import { act, createElement } from "react";

type MockRoom = {
  id: string;
  facility_id: string;
  room_code: string;
  name: string | null;
  description: string | null;
  floor: number | null;
  image_url: string | null;
  image_credit: string | null;
};

let mockRoomResponse: () => Promise<{ data: MockRoom[] | null; error: { message: string } | null }> =
  async () => ({ data: [], error: null });
let mockCachedRoomsResponse: () => Promise<MockRoom[] | null> = async () => null;
let mockRoomParam: string | null = null;

mock.module("next/navigation", {
  namedExports: {
    useSearchParams() {
      return {
        get(key: string) {
          return key === "room" ? mockRoomParam : null;
        },
      };
    },
  },
});

mock.module("next/image", {
  defaultExport: function MockImage({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) {
    return createElement("img", { src, alt, className });
  },
});

mock.module("@/lib/supabase/queries/rooms", {
  namedExports: {
    getRoomsByFacility: async () => mockRoomResponse(),
  },
});

mock.module("@/lib/cache/rooms-cache", {
  namedExports: {
    getCachedRooms: async () => mockCachedRoomsResponse(),
  },
});

mock.module("@/components/ui/image-zoom-dialog", {
  namedExports: {
    ImageZoomDialog({ open, src, alt }: { open: boolean; src: string; alt: string }) {
      return open
        ? createElement("div", { "data-testid": "zoom-dialog", "data-src": src, "data-alt": alt })
        : null;
    },
  },
});

mock.module("@/components/suggestions/suggest-room-modal", {
  namedExports: {
    SuggestRoomModal({
      open,
      roomId,
      initialData,
    }: {
      open: boolean;
      roomId?: string;
      initialData?: { roomCode?: string };
    }) {
      return open
        ? createElement("div", {
            "data-testid": "suggest-room-modal",
            "data-room-id": roomId ?? "",
            "data-room-code": initialData?.roomCode ?? "",
          })
        : null;
    },
  },
});

function setupDom() {
  const require = createRequire(import.meta.url);
  const { JSDOM } = require("jsdom") as {
    JSDOM: new (
      html: string,
      options: { pretendToBeVisual: boolean },
    ) => { window: Window & typeof globalThis };
  };
  const dom = new JSDOM("<main></main>", { pretendToBeVisual: true });
  const globals = [
    "window",
    "document",
    "navigator",
    "Element",
    "HTMLElement",
    "HTMLInputElement",
    "Event",
    "DocumentFragment",
    "MutationObserver",
    "Node",
    "NodeFilter",
  ] as const;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const key of globals) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    });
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

  return {
    dom,
    mount: dom.window.document.querySelector("main")!,
    cleanup() {
      dom.window.close();
      for (const [key, desc] of previous) {
        if (desc) Object.defineProperty(globalThis, key, desc);
        else delete (globalThis as Record<string, unknown>)[key];
      }
      if (previousAct) {
        Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousAct);
      } else {
        delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
      }
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}

const sampleRooms: MockRoom[] = [
  {
    id: "room-1",
    facility_id: "fac-ict",
    room_code: "ICT-101",
    name: "Computer Laboratory 1",
    description: "Main undergraduate programming lab",
    floor: 1,
    image_url: "https://example.test/ict-101.jpg",
    image_credit: "DCST",
  },
  {
    id: "room-2",
    facility_id: "fac-ict",
    room_code: "ICT-204",
    name: "Networking Studio",
    description: "Routing and switching bench room",
    floor: 2,
    image_url: null,
    image_credit: null,
  },
  {
    id: "room-3",
    facility_id: "fac-ict",
    room_code: "ICT-301",
    name: "Faculty Office",
    description: null,
    floor: 3,
    image_url: null,
    image_credit: null,
  },
];

test("ContactInfo renders semantic icon rows without excess headings, enforces link safety, and wraps cleanly", async () => {
  const env = setupDom();
  const { createRoot } = await import("react-dom/client");
  const { ContactInfo, formatContactUrlLabel } = await import("./contact-info");
  const root = createRoot(env.mount);

  try {
    assert.equal(
      formatContactUrlLabel("https://www.vsu.edu.ph/about/", "website"),
      "vsu.edu.ph/about",
    );
    assert.equal(
      formatContactUrlLabel("https://www.facebook.com/visayasstateu/", "facebook"),
      "facebook.com/visayasstateu",
    );
    assert.equal(
      formatContactUrlLabel("https://www.facebook.com/profile.php?id=123", "facebook"),
      "Facebook",
    );

    // Unsafe-only / empty input renders nothing.
    await act(async () => {
      root.render(
        createElement(ContactInfo, {
          address: "   ",
          contact: {
            website: "javascript:alert(1)",
            facebook: "data:text/html,<script>alert(1)</script>",
            email: "bad\nemail@vsu.edu.ph",
          },
        }),
      );
    });
    assert.equal(env.mount.innerHTML, "");

    // Valid entries render semantic list rows without excess heading/box clutter.
    await act(async () => {
      root.render(
        createElement(ContactInfo, {
          address: "Visayas State University, Baybay City, Leyte",
          contact: {
            phone: "+63 (53) 565 0600",
            email: "verylongdepartmentcontactaddress@vsu.edu.ph",
            website: "https://www.vsu.edu.ph/about/",
            facebook: "https://www.facebook.com/visayasstateu/",
          },
        }),
      );
    });

    assert.ok(env.mount.querySelector('section[aria-label="Contact information"]'));
    assert.equal(env.mount.querySelectorAll("h1, h2, h3, h4").length, 0);
    assert.equal(env.mount.querySelectorAll("ul > li").length, 5);

    const links = Array.from(env.mount.querySelectorAll("a"));
    assert.equal(links.length, 4);
    assert.equal(links[0]?.getAttribute("href"), "tel:+63 (53) 565 0600");
    assert.equal(links[1]?.getAttribute("href"), "mailto:verylongdepartmentcontactaddress@vsu.edu.ph");
    assert.equal(links[2]?.getAttribute("href"), "https://www.vsu.edu.ph/about/");
    assert.equal(links[2]?.getAttribute("target"), "_blank");
    assert.equal(links[2]?.getAttribute("rel"), "noopener noreferrer");
    assert.match(links[2]?.textContent ?? "", /vsu\.edu\.ph\/about/);
    assert.equal(links[3]?.getAttribute("href"), "https://www.facebook.com/visayasstateu/");
    assert.match(links[3]?.textContent ?? "", /facebook\.com\/visayasstateu/);

    // 320px-safe wrapping classes on text/link elements.
    assert.match(env.mount.innerHTML, /\[overflow-wrap:anywhere\]/);
    assert.match(env.mount.innerHTML, /\bshrink-0\b/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    env.cleanup();
  }
});

test("RoomList supports search, deep-link highlight, suggest-room actions, zoom, and empty/error states", async () => {
  const env = setupDom();
  const { createRoot } = await import("react-dom/client");
  const { RoomList } = await import("./room-list");
  const root = createRoot(env.mount);

  let scrolledCount = 0;
  env.dom.window.HTMLElement.prototype.scrollIntoView = () => {
    scrolledCount += 1;
  };

  try {
    // 1. Loaded multi-room list with highlight, search, suggest room/edit, and zoom.
    mockRoomParam = null;
    mockCachedRoomsResponse = async () => null;
    mockRoomResponse = async () => ({ data: sampleRooms, error: null });

    await act(async () => {
      root.render(
        createElement(RoomList, {
          facilityId: "fac-ict",
          facilityName: "ICT Building",
          facilityCode: "ICT",
          highlightedRoom: "ict204",
        }),
      );
    });

    const heading = env.mount.querySelector("h3");
    assert.equal(heading?.textContent, "Rooms");
    assert.match(heading?.className ?? "", /\btext-sm\b/);
    assert.match(heading?.className ?? "", /\bfont-semibold\b/);

    assert.equal(env.mount.querySelectorAll("ul > li").length, 3);
    assert.equal(env.mount.querySelectorAll('[data-highlighted="true"]').length, 1);
    assert.match(
      env.mount.querySelector('[data-highlighted="true"]')?.textContent ?? "",
      /ICT-204.*Selected room/,
    );
    assert.equal(scrolledCount, 1);

    // Search by normalized code & floor.
    const searchInput = env.mount.querySelector<HTMLInputElement>('input[type="search"]');
    assert.ok(searchInput, "Expected room search input when multiple rooms exist");

    await act(async () => {
      setInputValue(searchInput, "floor 2");
    });
    assert.equal(env.mount.querySelectorAll("ul > li").length, 1);
    assert.match(env.mount.textContent ?? "", /\(1 of 3\)/);
    assert.match(env.mount.textContent ?? "", /Networking Studio/);

    // No-match state offers Clear search.
    await act(async () => {
      setInputValue(searchInput, "nonexistent-room");
    });
    assert.equal(env.mount.querySelectorAll("ul > li").length, 0);
    assert.match(env.mount.textContent ?? "", /No rooms matching/);

    const clearBtn = Array.from(env.mount.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Clear search"),
    );
    assert.ok(clearBtn);
    await act(async () => {
      clearBtn.click();
    });
    assert.equal(env.mount.querySelectorAll("ul > li").length, 3);

    // Suggest edit opens modal with roomId & initialData; Suggest room opens fresh modal.
    const editBtn = Array.from(env.mount.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Suggest edit for ICT-101"),
    );
    assert.ok(editBtn);
    await act(async () => {
      editBtn.click();
    });
    const editModal = env.mount.querySelector('[data-testid="suggest-room-modal"]');
    assert.equal(editModal?.getAttribute("data-room-id"), "room-1");
    assert.equal(editModal?.getAttribute("data-room-code"), "ICT-101");

    const suggestBtn = Array.from(env.mount.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("Suggest room"),
    );
    assert.ok(suggestBtn);
    await act(async () => {
      suggestBtn.click();
    });
    const newModal = env.mount.querySelector('[data-testid="suggest-room-modal"]');
    assert.equal(newModal?.getAttribute("data-room-id"), "");

    // Room thumbnail zoom dialog.
    const zoomBtn = env.mount.querySelector<HTMLButtonElement>(
      'button[aria-label="View photo of Computer Laboratory 1"]',
    );
    assert.ok(zoomBtn);
    await act(async () => {
      zoomBtn.click();
    });
    const zoomDialog = env.mount.querySelector('[data-testid="zoom-dialog"]');
    assert.equal(zoomDialog?.getAttribute("data-src"), "https://example.test/ict-101.jpg");
    assert.equal(zoomDialog?.getAttribute("data-alt"), "Computer Laboratory 1");

    // 2. Empty state retains Suggest room action and muted copy.
    mockRoomResponse = async () => ({ data: [], error: null });
    await act(async () => {
      root.render(
        createElement(RoomList, {
          facilityId: "fac-empty",
          facilityName: "Empty Hall",
        }),
      );
    });
    assert.match(env.mount.textContent ?? "", /No rooms listed yet/);
    assert.equal(env.mount.querySelector('input[type="search"]'), null);

    // 3. Offline cache fallback and uncached error state.
    mockRoomResponse = async () => ({ data: null, error: { message: "Offline" } });
    mockCachedRoomsResponse = async () => [
      { ...sampleRooms[0]!, facility_id: "fac-offline" },
    ];
    await act(async () => {
      root.render(
        createElement(RoomList, {
          facilityId: "fac-offline",
          facilityName: "Offline Hall",
        }),
      );
    });
    assert.equal(env.mount.querySelectorAll("ul > li").length, 1);
    assert.equal(env.mount.querySelector('[role="alert"]'), null);

    mockCachedRoomsResponse = async () => null;
    await act(async () => {
      root.render(
        createElement(RoomList, {
          facilityId: "fac-error",
          facilityName: "Error Hall",
        }),
      );
    });
    assert.match(env.mount.querySelector('[role="alert"]')?.textContent ?? "", /Offline/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    env.cleanup();
  }
});
