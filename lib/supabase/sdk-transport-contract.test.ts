import assert from "node:assert/strict";
import test from "node:test";
import { createServerClient } from "@supabase/ssr";

const origin = "https://smartmap-sdk-fixture.invalid";
const email = "fictional-student@example.invalid";

function makeFixture() {
  const cookies = new Map<string, string>();
  const requests: { email?: string; create_user?: boolean }[] = [];
  const client = createServerClient(origin, "fixture-public-key", {
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        assert.equal(url.origin, origin);
        assert.equal(url.pathname, "/auth/v1/otp");
        assert.equal(request.method, "POST");
        requests.push(await request.json() as (typeof requests)[number]);
        return Response.json({});
      },
    },
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (batch) => {
        for (const { name, value } of batch) cookies.set(name, value);
      },
    },
  });
  return { client, requests, cookies };
}

test("real Supabase server client starts signed out without a request", async () => {
  const { client, requests, cookies } = makeFixture();
  const { data, error } = await client.auth.getSession();
  assert.equal(error, null);
  assert.equal(data.session, null);
  assert.equal(requests.length, 0);
  assert.equal(cookies.size, 0);
});

test("real Supabase server client sends a fictional sign-in request through its injected transport", async () => {
  const { client, requests } = makeFixture();
  const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  assert.equal(error, null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.email, email);
  assert.equal(requests[0]?.create_user, false);
});
