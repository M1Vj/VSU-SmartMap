import assert from "node:assert/strict";
import test, { mock } from "node:test";

const fixtureOrigin = "https://rate-limit-sdk-fixture.invalid";
const fixtureKey = "fictional-service-role-key";
const env = process.env as Record<string, string | undefined>;
const keys = [
  "NODE_ENV", "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY", "ABUSE_RATE_LIMIT_PEPPER",
];
const originalEnv = Object.fromEntries(keys.map((key) => [key, env[key]]));
const requests: Array<{ route: string; body: Record<string, unknown> }> = [];
let unexpectedRequests = 0;
let responseStatus = 200;

const fetchMock = mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin !== fixtureOrigin || url.pathname !== "/rest/v1/rpc/consume_security_rate_limit" ||
      request.method !== "POST" || request.headers.get("apikey") !== fixtureKey) {
    unexpectedRequests += 1;
    throw new Error("Unexpected request in isolated SDK fixture");
  }
  requests.push({ route: url.pathname, body: await request.json() });
  return responseStatus === 200
    ? Response.json([{ allowed: true, retry_after_seconds: 0 }])
    : Response.json({ message: "Synthetic service failure" }, { status: responseStatus });
});

const rateLimit = import("./rate-limit.ts");
const clients = import("../supabase/server-client");

test.beforeEach(() => {
  env.NODE_ENV = "production";
  env.NEXT_PUBLIC_SUPABASE_URL = fixtureOrigin;
  env.SUPABASE_SERVICE_ROLE_KEY = fixtureKey;
  env.ABUSE_RATE_LIMIT_PEPPER = "fixture-pepper";
  responseStatus = 200;
  requests.length = 0;
  unexpectedRequests = 0;
});

test.afterEach(() => {
  assert.equal(unexpectedRequests, 0, "no requests may escape the expected fake transport");
});

test.after(() => {
  fetchMock.mock.restore();
  for (const key of keys) {
    if (originalEnv[key] === undefined) delete env[key];
    else env[key] = originalEnv[key];
  }
});

const input = {
  scope: "test:sdk", subject: "fictional-subject", requestLimit: 3, windowSeconds: 300,
};

test("installed SDK reaches the fake RPC and parses its decision", async () => {
  const { consumeRateLimit } = await rateLimit;
  assert.deepEqual(await consumeRateLimit(input), { allowed: true, retryAfterSeconds: 0 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.body.p_scope, input.scope);
  assert.notEqual(requests[0]?.body.p_subject_hash, input.subject);
});

test("missing server-side configuration stays fail-closed without issuing RPC", async () => {
  const { consumeRateLimit } = await rateLimit;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  assert.deepEqual(await consumeRateLimit(input), { allowed: false, retryAfterSeconds: 300 });
  assert.equal(requests.length, 0);
});

test("installed SDK HTTP error preserves fail-closed response", async () => {
  const { consumeRateLimit } = await rateLimit;
  responseStatus = 503;
  assert.deepEqual(await consumeRateLimit(input), { allowed: false, retryAfterSeconds: 300 });
  assert.equal(requests.length, 1);
});

test("calls with the same fixture configuration reuse the actual SDK client", async () => {
  const { consumeRateLimit } = await rateLimit;
  const { getSupabaseServiceRoleClient } = await clients;
  const client = getSupabaseServiceRoleClient();
  await consumeRateLimit(input);
  await consumeRateLimit(input);
  assert.equal(getSupabaseServiceRoleClient(), client);
  assert.equal(requests.length, 2);
});
