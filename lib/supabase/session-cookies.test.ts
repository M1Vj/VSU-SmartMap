import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { createSessionCookies } from "./session-cookies";

type WriteCookies = (
  cookies: Parameters<SetAllCookies>[0],
  headers?: Record<string, string>,
) => void;

let writeSession: (setAll: WriteCookies) => void;

mock.module("@supabase/ssr", {
  namedExports: {
    createServerClient(_url: string, _key: string, { cookies }: {
      cookies: { getAll(): { name: string; value: string }[]; setAll: WriteCookies };
    }) {
      return {
        from(table: string) {
          assert.equal(table, "app_user_roles");
          return {
            select(column: string) {
              assert.equal(column, "role");
              return {
                async eq(key: string, id: string) {
                  assert.deepEqual([key, id], ["user_id", "owner-id"]);
                  return { data: [{ role: "boarding_house_owner" }], error: null };
                },
              };
            },
          };
        },
        auth: {
          async getUser() {
            const incoming = cookies.getAll().find(({ name }) => name === "sb-session");
            const user = incoming?.value === "owner-session" ? { id: "owner-id" }
              : incoming?.value === "visitor-session" ? { id: "visitor-id" }
              : null;
            writeSession(cookies.setAll);
            return { data: { user } };
          },
          async exchangeCodeForSession() {
            writeSession(cookies.setAll);
            return { error: null };
          },
        },
      };
    },
  },
});
mock.module("next/headers", {
  namedExports: { cookies: async () => ({ getAll: () => [] }) },
});

const proxyModule = import("../../proxy.ts");
const callbackModule = import("../../app/auth/callback/route.ts");
const session = { name: "sb-session", value: "fresh", options: { path: "/", httpOnly: true } };
const cacheHeaders = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

const env = process.env;
test.before(() => {
  process.env = {
    ...env,
    NEXT_PUBLIC_SUPABASE_URL: "https://example.test",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-key",
  };
});
test.after(() => {
  process.env = env;
});

async function request(path: string) {
  const req = new NextRequest(`https://example.test${path}`);
  if (path.startsWith("/auth/callback")) return (await callbackModule).GET(req);
  return (await proxyModule).proxy(req);
}

const routes = [
  ["/", null],
  ["/owner", "https://example.test/owner/login"],
  ["/auth/callback?code=test&next=/owner", "/owner"],
] as const;

function assertCacheHeaders(response: Response, expected = cacheHeaders) {
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(response.headers.get(name), value, name);
  }
}

test("the installed SSR client writes a protected PKCE verifier without a network request", async () => {
  const cookies = createSessionCookies();
  const client = createServerClient("https://example.test", "test-key", {
    cookies: { getAll: () => [], setAll: cookies.setAll },
    global: { fetch: () => assert.fail("unexpected network request") },
  });
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { skipBrowserRedirect: true },
  });
  assert.equal(error, null);
  const response = cookies.apply(NextResponse.next());
  assert.ok(response.cookies.getAll().some(({ name }) => name.endsWith("-code-verifier")));
  assertCacheHeaders(response);
});

test("a public request without auth writes retains its cache policy", async () => {
  writeSession = () => {};
  const response = await request("/schedule");
  assert.equal(response.status, 200);
  for (const name of ["set-cookie", ...Object.keys(cacheHeaders)]) {
    assert.equal(response.headers.has(name), false, name);
  }
});

test("a partial policy cannot make a session cacheable", async () => {
  writeSession = (setAll) => setAll([session], { "Cache-Control": "public, max-age=600" });
  assertCacheHeaders(await request("/"));
});

for (const [path, location] of routes) {
  for (const version of ["0.7.0", "0.12.7"]) {
    test(`SSR ${version} protects session cookies on ${path}`, async () => {
      writeSession = (setAll) => {
        if (version === "0.7.0") setAll([session]);
        else setAll([session], cacheHeaders);
      };
      const response = await request(path);
      assert.equal(response.status, location ? 307 : 200);
      assert.equal(response.headers.get("location"), location);
      assert.match(response.headers.get("set-cookie") ?? "", /sb-session=fresh;.*HttpOnly/);
      assertCacheHeaders(response);
    });
  }

  test(`successive writes preserve cookies and supplied cache headers on ${path}`, async () => {
    const supplied = {
      "cache-control": "private, no-store, max-age=0",
      expires: "Thu, 01 Jan 1970 00:00:00 GMT",
      pragma: "No-Cache",
    };
    writeSession = (setAll) => {
      setAll([session], { ...supplied, Location: "/unexpected", "X-Unrelated": "ignored" });
      setAll([{ name: "sb-verifier", value: "", options: { maxAge: 0 } }]);
    };
    const response = await request(path);
    assert.equal(response.headers.get("location"), location);
    assert.equal(response.headers.has("x-unrelated"), false);
    for (const [name, value] of Object.entries(supplied)) {
      assert.equal(response.headers.get(name), value, name);
    }
    assert.equal(response.cookies.get("sb-session")?.httpOnly, true);
    assert.equal(response.cookies.get("sb-verifier")?.maxAge, 0);
    if (path === "/") {
      assert.match(response.headers.get("x-middleware-request-cookie") ?? "", /sb-session=fresh/);
    }
  });

  test(`empty cookie batches leave cache policy untouched on ${path}`, async () => {
    writeSession = (setAll) => setAll([], cacheHeaders);
    const response = await request(path);
    assert.equal(response.headers.get("location"), location);
    for (const name of ["set-cookie", ...Object.keys(cacheHeaders)]) {
      assert.equal(response.headers.has(name), false, name);
    }
  });
}

for (const [path, location] of [
  ["/", null],
  ["/owner", "https://example.test/owner/login"],
  ["/auth/callback?code=test&next=/owner", "/owner/login?error=oauth"],
] as const) {
  test(`auth failures after cookie deletion preserve the cache policy on ${path}`, async () => {
    const headers = { ...cacheHeaders, "Cache-Control": "private, no-store" };
    writeSession = (setAll) => {
      setAll([{ name: "sb-verifier", value: "", options: { maxAge: 0 } }], headers);
      throw new Error("auth rejected");
    };
    const response = await request(path);
    assert.equal(response.status, location ? 307 : 200);
    assert.equal(response.headers.get("location"), location);
    assert.equal(response.cookies.get("sb-verifier")?.maxAge, 0);
    assertCacheHeaders(response, headers);
    if (path === "/") {
      assert.match(response.headers.get("x-middleware-request-cookie") ?? "", /sb-verifier=/);
    }
  });
}

function rotateSession(value: string) {
  return (setAll: WriteCookies) => {
    setAll([session, { name: "sb-verifier", value: "used", options: { path: "/" } }]);
    setAll([{ ...session, value }]);
    setAll([{ name: "sb-verifier", value: "", options: { path: "/", maxAge: 0 } }]);
  };
}

for (const destination of ["/owner", "/", "/schedule", "/boarding-houses/green-gate"]) {
  test(`callback and proxy preserve the last replacement and deletion on ${destination}`, async () => {
    const value = destination === "/owner" ? "owner-session" : "visitor-session";
    writeSession = rotateSession(value);
    const response = await request(`/auth/callback?code=test&next=${encodeURIComponent(destination)}`);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), destination);
    assertCacheHeaders(response);
    const writes = response.headers.getSetCookie();
    assert.equal(writes.length, 2);
    assert.ok(writes.some((line) => line.startsWith(`sb-session=${value};`) && line.includes("HttpOnly")));
    assert.ok(writes.some((line) => /^sb-verifier=;.*Max-Age=0/.test(line)));
    assert.doesNotMatch(writes.join(" "), /fresh|used/);

    const cookie = response.cookies.get("sb-session")!;
    writeSession = rotateSession("refreshed");
    const continuation = new NextRequest(new URL(destination, "https://example.test"), {
      headers: { cookie: `${cookie.name}=${cookie.value}` },
    });
    const continued = await (await proxyModule).proxy(continuation);
    assert.equal(continued.status, 200);
    assert.equal(continued.headers.get("location"), null);
    assert.equal(continued.headers.get("x-middleware-next"), "1");
    assert.equal(
      continued.headers.get("x-middleware-request-cookie"),
      "sb-session=refreshed; sb-verifier=",
    );
    assert.equal(continued.headers.getSetCookie().length, 2);
    assert.equal(continued.cookies.get("sb-verifier")?.maxAge, 0);
    assert.equal(continued.cookies.get("sb-session")?.value, "refreshed");
    assertCacheHeaders(continued);
  });
}
