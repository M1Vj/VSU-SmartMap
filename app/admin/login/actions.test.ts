import assert from "node:assert/strict";
import test, { mock } from "node:test";

type RoleLookupError = {
  message: string;
};

const user: {
  id: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
} = {
  id: "user-1",
  app_metadata: {},
  user_metadata: {},
};

let roleRows: Array<{ role: string }> = [];
let roleError: RoleLookupError | null = null;
let authError: { message: string } | null = null;
let authUser: typeof user | null = user;
let signInCalls = 0;
let signOutCalls = 0;
let trustedIp: string | null = "203.0.113.5";
let quotaResult = { allowed: true, retryAfterSeconds: 0 };
let quotaCalls: Array<Record<string, unknown>> = [];

const supabase = {
  auth: {
    async signInWithPassword() {
      signInCalls += 1;
      return { data: { user: authError ? null : authUser }, error: authError };
    },
    async signOut() {
      signOutCalls += 1;
    },
  },
  from(table: string) {
    assert.equal(table, "app_user_roles");
    return {
      select() {
        return this;
      },
      async eq(column: string, userId: string) {
        assert.equal(column, "user_id");
        assert.equal(userId, user.id);
        return { data: roleRows, error: roleError };
      },
    };
  },
};

mock.module("@supabase/ssr", {
  namedExports: {
    createServerClient() {
      return supabase;
    },
  },
});

mock.module("next/headers", {
  namedExports: {
    async cookies() {
      return {
        getAll() {
          return [];
        },
        set() {},
      };
    },
    async headers() {
      return new Headers(trustedIp ? { "x-forwarded-for": trustedIp } : {});
    },
  },
});

mock.module("@/lib/security/rate-limit", {
  namedExports: {
    getTrustedClientIp() {
      return trustedIp;
    },
    async consumeRateLimit(input: Record<string, unknown>) {
      quotaCalls.push(input);
      return quotaResult;
    },
  },
});

mock.module("next/navigation", {
  namedExports: {
    redirect(pathname: string): never {
      throw new Error(`redirect:${pathname}`);
    },
  },
});

const actionsModule = import("./actions.ts");

function resetLoginState() {
  roleRows = [];
  roleError = null;
  authError = null;
  authUser = user;
  signInCalls = 0;
  signOutCalls = 0;
  trustedIp = "203.0.113.5";
  quotaResult = { allowed: true, retryAfterSeconds: 0 };
  quotaCalls = [];
  user.id = "user-1";
  user.app_metadata = {};
  user.user_metadata = {};
  delete process.env.BREAK_GLASS_ADMIN_USER_IDS;
}

function createCredentials(email = "admin@example.test", password = "not-a-real-secret") {
  const formData = new FormData();
  formData.set("email", email);
  formData.set("password", password);
  return formData;
}

test("database admin role redirects to the admin console", async () => {
  resetLoginState();
  roleRows = [{ role: "admin" }];
  const { login } = await actionsModule;

  await assert.rejects(login(createCredentials()), /redirect:\/admin/);
  assert.equal(signOutCalls, 0);
  assert.equal(quotaCalls.length, 1);
  assert.equal(quotaCalls[0]?.scope, "auth:admin-login");
  assert.equal(quotaCalls[0]?.subject, "203.0.113.5");
});

test("metadata-only admin is denied with uniform generic error and signed out", async () => {
  resetLoginState();
  user.app_metadata = { role: "admin" };
  user.user_metadata = { role: "admin", roles: ["admin"] };
  const { login } = await actionsModule;

  const result = await login(createCredentials());

  assert.deepEqual(result, { error: "Invalid email or password." });
  assert.equal(signOutCalls, 1);
});

test("role-query error is denied with uniform generic error and signed out", async () => {
  resetLoginState();
  roleError = { message: "role lookup failed" };
  const { login } = await actionsModule;

  const result = await login(createCredentials());

  assert.deepEqual(result, { error: "Invalid email or password." });
  assert.equal(signOutCalls, 1);
});

test("exact break-glass user id redirects to the admin console", async () => {
  resetLoginState();
  user.id = "break-glass-user";
  process.env.BREAK_GLASS_ADMIN_USER_IDS = "other-user,break-glass-user";
  const { login } = await actionsModule;

  try {
    await assert.rejects(login(createCredentials()), /redirect:\/admin/);
    assert.equal(signOutCalls, 0);
  } finally {
    delete process.env.BREAK_GLASS_ADMIN_USER_IDS;
  }
});

test("auth errors, missing user, and invalid inputs all return the same uniform generic error", async () => {
  const { login } = await actionsModule;

  resetLoginState();
  const invalidEmailResult = await login(createCredentials("not-an-email", "secret"));
  assert.deepEqual(invalidEmailResult, { error: "Invalid email or password." });
  assert.equal(signInCalls, 0);

  resetLoginState();
  const emptyPasswordResult = await login(createCredentials("admin@example.test", ""));
  assert.deepEqual(emptyPasswordResult, { error: "Invalid email or password." });
  assert.equal(signInCalls, 0);

  resetLoginState();
  const oversizedPasswordResult = await login(
    createCredentials("admin@example.test", "x".repeat(1025)),
  );
  assert.deepEqual(oversizedPasswordResult, { error: "Invalid email or password." });
  assert.equal(signInCalls, 0);

  resetLoginState();
  authError = { message: "Email not confirmed" };
  const authErrorResult = await login(createCredentials());
  assert.deepEqual(authErrorResult, { error: "Invalid email or password." });
  assert.equal(signInCalls, 1);

  resetLoginState();
  authUser = null;
  const missingUserResult = await login(createCredentials());
  assert.deepEqual(missingUserResult, { error: "Invalid email or password." });
  assert.equal(signInCalls, 1);
});

test("blocks login before touching Supabase when rate limit is exceeded or client IP is unavailable", async () => {
  const { login } = await actionsModule;

  resetLoginState();
  quotaResult = { allowed: false, retryAfterSeconds: 120 };
  const limited = await login(createCredentials());
  assert.deepEqual(limited, { error: "Too many login attempts. Please try again later." });
  assert.equal(signInCalls, 0);

  resetLoginState();
  trustedIp = null;
  const missingIp = await login(createCredentials());
  assert.deepEqual(missingIp, { error: "Too many login attempts. Please try again later." });
  assert.equal(quotaCalls.length, 0);
  assert.equal(signInCalls, 0);
});
