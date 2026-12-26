import assert from "node:assert/strict";
import test, { mock } from "node:test";

type RoleLookupError = {
  code: string;
  message: string;
};

type CookieRecord = {
  name: string;
  value: string;
  [key: string]: unknown;
};

let currentUserId: string | null = "user-1";
let roleError: RoleLookupError | null = null;
let roleRows: Array<{ role: string }> = [];
let clientCalls = 0;
let roleCalls = 0;
let failure: "none" | "constructor" | "get-user" = "none";
let refreshedCookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];

function createCookieJar() {
  const store = new Map<string, CookieRecord>();
  return {
    set(nameOrCookie: string | CookieRecord, value?: string, options?: Record<string, unknown>) {
      if (typeof nameOrCookie === "string") {
        store.set(nameOrCookie, { name: nameOrCookie, value: value ?? "", ...(options ?? {}) });
      } else {
        store.set(nameOrCookie.name, { ...nameOrCookie });
      }
    },
    getAll(): CookieRecord[] {
      return Array.from(store.values());
    },
  };
}

let lastNextResponse: { kind: "next"; cookies: ReturnType<typeof createCookieJar> } | null = null;

mock.module("next/server", {
  namedExports: {
    NextRequest: class MockNextRequest {},
    NextResponse: {
      next() {
        lastNextResponse = { kind: "next", cookies: createCookieJar() };
        return lastNextResponse;
      },
      redirect(url: URL) {
        return { kind: "redirect", pathname: url.pathname, cookies: createCookieJar(), headers: new Headers() };
      },
    },
  },
});

mock.module("@supabase/ssr", {
  namedExports: {
    createServerClient(
      _url: string,
      _key: string,
      options?: {
        cookies?: {
          setAll?: (
            cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }>,
          ) => void;
        };
      },
    ) {
      clientCalls += 1;
      if (failure === "constructor") throw new Error("constructor detail");
      return {
        auth: {
          async getUser() {
            if (failure === "get-user") throw new TypeError("network detail");
            if (refreshedCookiesToSet.length > 0) {
              options?.cookies?.setAll?.(refreshedCookiesToSet);
            }
            return {
              data: {
                user: currentUserId ? {
                  id: currentUserId,
                  app_metadata: {},
                  user_metadata: { role: "admin", roles: ["admin"] },
                } : null,
              },
            };
          },
        },
        from(table: string) {
          roleCalls += 1;
          assert.equal(table, "app_user_roles");
          return {
            select() {
              return this;
            },
            async eq() {
              return { data: roleRows, error: roleError };
            },
          };
        },
      };
    },
  },
});

const middlewareModule = import("./middleware.ts");
const proxyModule = import("../../proxy.ts");

function createRequest(pathname = "/admin") {
  return {
    cookies: {
      getAll() {
        return [];
      },
      set() {},
    },
    nextUrl: {
      pathname,
      clone() {
        return new URL(`https://example.test${pathname}`);
      },
    },
  };
}

async function withPublicConfig<T>(
  url: string | undefined,
  key: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const priorUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const priorKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  if (key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
  try {
    return await run();
  } finally {
    if (priorUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = priorKey;
  }
}

function resetAuthHarness() {
  clientCalls = 0;
  roleCalls = 0;
  failure = "none";
  currentUserId = null;
  roleError = null;
  roleRows = [];
  refreshedCookiesToSet = [];
  lastNextResponse = null;
}

test("missing or malformed config keeps schedule public without constructing auth", async () => {
  const { updateSession } = await middlewareModule;
  for (const [url, key] of [
    [undefined, undefined],
    ["not-a-url", "key"],
    ["ftp://example.test", "key"],
    ["https://example.test", "   "],
  ] as const) {
    resetAuthHarness();
    const result = await withPublicConfig(url, key, () =>
      updateSession(createRequest("/schedule") as never));
    assert.equal(result, lastNextResponse);
    assert.equal(clientCalls, 0);
    assert.equal(roleCalls, 0);
  }
});

test("invalid config fails closed for protected routes but leaves auth entry routes public", async () => {
  const { updateSession } = await middlewareModule;
  for (const [path, expected] of [
    ["/admin", "/admin/login"],
    ["/owner", "/owner/login"],
  ]) {
    resetAuthHarness();
    const result = await withPublicConfig("bad", "key", () =>
      updateSession(createRequest(path) as never)) as unknown as { kind: string; pathname: string };
    assert.equal(result.kind, "redirect");
    assert.equal(result.pathname, expected);
    assert.equal(clientCalls, 0);
  }
  for (const path of ["/admin/login", "/owner/login", "/owner/apply"]) {
    resetAuthHarness();
    const result = await withPublicConfig("bad", "key", () =>
      updateSession(createRequest(path) as never));
    assert.equal(result, lastNextResponse);
  }
});

for (const failingAt of ["constructor", "get-user"] as const) {
  test(`${failingAt} failure does not 500 public routes and fails closed protected routes`, async () => {
    const { updateSession } = await middlewareModule;
    for (const [path, expected] of [
      ["/schedule", undefined],
      ["/admin", "/admin/login"],
      ["/owner", "/owner/login"],
    ] as const) {
      resetAuthHarness();
      failure = failingAt;
      const result = await withPublicConfig(
        "https://example.test",
        "key",
        () => updateSession(createRequest(path) as never),
      ) as unknown as { kind: string; pathname?: string };
      if (expected) {
        assert.equal(result.kind, "redirect");
        assert.equal(result.pathname, expected);
      } else {
        assert.equal(result, lastNextResponse);
      }
      assert.equal(roleCalls, 0);
    }
  });
}

test("middleware role lookup failure grants no admin role", async () => {
  resetAuthHarness();
  currentUserId = "user-1";
  roleError = {
    code: "PGRST205",
    message: "Could not find the table 'public.app_user_roles' in the schema cache",
  };
  process.env.ALLOW_MISSING_ROLE_TABLE_ADMIN_FALLBACK = "true";
  process.env.ALLOW_LEGACY_USER_METADATA_ROLES = "true";
  const { updateSession } = await middlewareModule;

  try {
    failure = "none";
    const result = await withPublicConfig("https://example.test", "key", () =>
      updateSession(createRequest() as never)) as unknown as { kind: string; pathname: string };
    assert.equal(result.kind, "redirect");
    assert.equal(result.pathname, "/admin/login");
  } finally {
    delete process.env.ALLOW_MISSING_ROLE_TABLE_ADMIN_FALLBACK;
    delete process.env.ALLOW_LEGACY_USER_METADATA_ROLES;
  }
});

test("middleware role lookup failure preserves explicit break-glass admin access", async () => {
  resetAuthHarness();
  currentUserId = "break-glass-user";
  roleError = {
    code: "PGRST205",
    message: "Could not find the table 'public.app_user_roles' in the schema cache",
  };
  process.env.BREAK_GLASS_ADMIN_USER_IDS = currentUserId;
  const { updateSession } = await middlewareModule;

  try {
    failure = "none";
    const result = await withPublicConfig("https://example.test", "key", () =>
      updateSession(createRequest() as never));
    assert.equal(result, lastNextResponse);
  } finally {
    delete process.env.BREAK_GLASS_ADMIN_USER_IDS;
  }
});

test("middleware propagates refreshed Supabase session cookies onto redirect responses", async () => {
  const { updateSession } = await middlewareModule;
  const cases = [
    { pathname: "/admin", roles: [] as Array<{ role: string }>, expectedRedirect: "/admin/login" },
    { pathname: "/owner/login", roles: [{ role: "boarding_house_owner" }], expectedRedirect: "/owner" },
    { pathname: "/owner", roles: [] as Array<{ role: string }>, expectedRedirect: "/owner/apply" },
  ];

  for (const scenario of cases) {
    resetAuthHarness();
    currentUserId = "user-1";
    roleRows = scenario.roles;
    refreshedCookiesToSet = [
      {
        name: "sb-access-token",
        value: "refreshed-access",
        options: { httpOnly: true, path: "/", sameSite: "lax" },
      },
      {
        name: "sb-refresh-token",
        value: "refreshed-refresh",
        options: { httpOnly: true, path: "/", secure: true },
      },
    ];

    const result = await withPublicConfig("https://example.test", "key", () =>
      updateSession(createRequest(scenario.pathname) as never)) as unknown as {
      kind: string;
      pathname: string;
      cookies: ReturnType<typeof createCookieJar>;
    };

    assert.equal(result.kind, "redirect");
    assert.equal(result.pathname, scenario.expectedRedirect);
    assert.deepEqual(result.cookies.getAll(), [
      {
        name: "sb-access-token",
        value: "refreshed-access",
        httpOnly: true,
        path: "/",
        sameSite: "lax",
      },
      {
        name: "sb-refresh-token",
        value: "refreshed-refresh",
        httpOnly: true,
        path: "/",
        secure: true,
      },
    ]);
  }
});

test("proxy config matcher covers /admin/*, /owner/*, and /api/* even with image extensions", async () => {
  const { config } = await proxyModule;
  const matchers = config.matcher;
  assert.ok(Array.isArray(matchers));
  assert.ok(matchers.includes("/admin/:path*"));
  assert.ok(matchers.includes("/owner/:path*"));
  assert.ok(matchers.includes("/api/:path*"));

  const matchesPath = (pathname: string) =>
    matchers.some((pattern) => {
      if (pattern.endsWith("/:path*")) {
        const prefix = pattern.slice(0, -"/:path*".length);
        return pathname === prefix || pathname.startsWith(`${prefix}/`);
      }
      return new RegExp(`^${pattern}$`).test(pathname);
    });

  assert.equal(matchesPath("/admin/suggestions/x.png"), true);
  assert.equal(matchesPath("/owner/listings/hero.webp"), true);
  assert.equal(matchesPath("/api/logs/report.svg"), true);
  assert.equal(matchesPath("/directory"), true);
  assert.equal(matchesPath("/logo.png"), false);
  assert.equal(matchesPath("/_next/static/chunk.js"), false);
  assert.equal(matchesPath("/favicon.ico"), false);
});

test("applySecurityHeaders sets Strict-Transport-Security only in production", async () => {
  const { applySecurityHeaders } = await proxyModule;
  const mutableEnv = process.env as Record<string, string | undefined>;
  const priorNodeEnv = mutableEnv.NODE_ENV;

  try {
    mutableEnv.NODE_ENV = "production";
    const prodHeaders = new Headers();
    applySecurityHeaders(prodHeaders, "testnonce");
    assert.equal(
      prodHeaders.get("strict-transport-security"),
      "max-age=63072000; includeSubDomains; preload",
    );

    mutableEnv.NODE_ENV = "development";
    const devHeaders = new Headers();
    applySecurityHeaders(devHeaders, "testnonce");
    assert.equal(devHeaders.get("strict-transport-security"), null);
  } finally {
    if (priorNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = priorNodeEnv;
  }
});
