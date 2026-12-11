import assert from "node:assert/strict";
import test from "node:test";
import { createServerClient } from "@supabase/ssr";

test("the real SDK stores a fictional login and clears it on local sign-out", async () => {
  const origin = "https://smartmap-session-fixture.invalid";
  const email = "fictional-account@example.invalid";
  const user = { id: "00000000-0000-4000-8000-000000000001", email, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jar = new Map<string, string>();
  const requests: string[] = [];
  function newClient() {
    return createServerClient(origin, "fictional-public-key", {
      global: {
        fetch: async (input, init) => {
          const req = new Request(input, init);
          const url = new URL(req.url);
          assert.equal(url.origin, origin);
          assert.equal(req.method, "POST");
          requests.push(url.pathname);
          if (url.pathname === "/auth/v1/token") {
            assert.equal((await req.json() as {email: string}).email, email);
            return Response.json({ user, access_token: "fixture-session-value", refresh_token: "fixture-refresh-value", expires_in: 3600, token_type: "bearer" });
          }
          assert.equal(url.pathname, "/auth/v1/logout");
          return new Response(null, { status: 204 });
        },
      },
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({name, value})),
        setAll: (changes) => {
          for (const {name, value, options} of changes) {
            if (options.maxAge === 0) jar.delete(name);
            else jar.set(name, value);
          }
        },
      },
    });
  }

  const initial = newClient();
  const login = await initial.auth.signInWithPassword({email, password:"test-only-value"});
  assert.equal(login.error, null);
  assert.equal(login.data.user?.id, user.id);
  assert.ok(jar.size > 0, "sign-in writes the fixture session");
  const following = newClient();
  const read = await following.auth.getSession();
  assert.equal(read.error, null);
  assert.equal(read.data.session?.user.id, user.id);
  assert.deepEqual(requests, ["/auth/v1/token"]);
  const logout = await following.auth.signOut({scope:"local"});
  assert.equal(logout.error, null);
  assert.equal(jar.size, 0, "sign-out removes the fixture session");
  const cleared = await newClient().auth.getSession();
  assert.equal(cleared.error, null);
  assert.equal(cleared.data.session, null);
  assert.deepEqual(requests, ["/auth/v1/token", "/auth/v1/logout"]);
});
