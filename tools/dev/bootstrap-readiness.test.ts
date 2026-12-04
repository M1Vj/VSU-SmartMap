import assert from "node:assert/strict";
import test from "node:test";

import {
  formatBootstrapError,
  isRetryableSupabaseError,
  retrySupabaseOperation,
} from "./bootstrap-readiness.mjs";

function makeError(
  message: string,
  extra: Record<string, unknown> = {},
): Error & Record<string, unknown> {
  return Object.assign(new Error(message), extra);
}

test("isRetryableSupabaseError detects transient auth, gateway, PostgREST, and network errors", () => {
  for (const status of [0, 502, 503, 504]) {
    const authErr = makeError("{}", {
      name: "AuthRetryableFetchError",
      status,
    });
    assert.equal(
      isRetryableSupabaseError(authErr),
      true,
      `expected AuthRetryableFetchError with status ${status} to be retryable`,
    );
  }

  for (const status of [520, 522, 524]) {
    assert.equal(
      isRetryableSupabaseError({ statusCode: status, message: "gateway timeout" }),
      true,
      `expected statusCode ${status} to be retryable`,
    );
  }

  assert.equal(
    isRetryableSupabaseError({
      code: "PGRST002",
      message: "Could not query the database for the schema cache.",
    }),
    true,
  );

  const fetchErr = Object.assign(new TypeError("fetch failed"), {
    cause: { code: "ECONNREFUSED", message: "connect ECONNREFUSED 127.0.0.1:57321" },
  });
  assert.equal(isRetryableSupabaseError(fetchErr), true);

  for (const code of [
    "ECONNRESET",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
  ]) {
    assert.equal(
      isRetryableSupabaseError({ cause: { code }, message: "network hiccup" }),
      true,
      `expected cause.code ${code} to be retryable`,
    );
  }

  assert.equal(
    isRetryableSupabaseError(new Error("socket hang up")),
    true,
  );
});

test("isRetryableSupabaseError rejects permanent 4xx, constraint, and non-object errors", () => {
  assert.equal(isRetryableSupabaseError(null), false);
  assert.equal(isRetryableSupabaseError(undefined), false);
  assert.equal(isRetryableSupabaseError("fetch failed"), false);

  for (const status of [400, 401, 403, 404, 422]) {
    assert.equal(
      isRetryableSupabaseError(makeError("{}", { status })),
      false,
      `expected permanent status ${status} with "{}" message not to retry`,
    );
    assert.equal(
      isRetryableSupabaseError(
        makeError("{}", { name: "AuthRetryableFetchError", status }),
      ),
      false,
      `expected permanent status ${status} even on AuthRetryableFetchError not to retry`,
    );
  }

  assert.equal(
    isRetryableSupabaseError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "app_user_roles_pkey"',
    }),
    false,
  );

  assert.equal(
    isRetryableSupabaseError({
      code: "23503",
      message: 'insert or update on table "app_user_roles" violates foreign key constraint',
    }),
    false,
  );
});

test("retrySupabaseOperation succeeds on first attempt with zero sleeps", async () => {
  let calls = 0;
  const sleeps: number[] = [];

  const result = await retrySupabaseOperation(
    "listUsers",
    async () => {
      calls += 1;
      return { ok: true };
    },
    {
      maxAttempts: 5,
      delayMs: 250,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  );

  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
});

test("retrySupabaseOperation recovers after transient 502 AuthRetryableFetchError failures", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const retries: Array<{ label: string; attempt: number; maxAttempts: number }> = [];

  const result = await retrySupabaseOperation(
    "createUser(admin@smartmap.example)",
    async () => {
      calls += 1;
      if (calls < 3) {
        throw makeError("{}", {
          name: "AuthRetryableFetchError",
          status: 502,
        });
      }
      return "created";
    },
    {
      maxAttempts: 5,
      delayMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onRetry: (label, attempt, maxAttempts) => {
        retries.push({ label, attempt, maxAttempts });
      },
    },
  );

  assert.equal(result, "created");
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [100, 100]);
  assert.deepEqual(retries, [
    { label: "createUser(admin@smartmap.example)", attempt: 1, maxAttempts: 5 },
    { label: "createUser(admin@smartmap.example)", attempt: 2, maxAttempts: 5 },
  ]);
});

test("retrySupabaseOperation fails fast on non-retryable 400 error", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const permanent = makeError("Invalid email address", {
    name: "AuthApiError",
    status: 400,
  });

  await assert.rejects(
    () =>
      retrySupabaseOperation(
        "createUser(bad)",
        async () => {
          calls += 1;
          throw permanent;
        },
        {
          maxAttempts: 5,
          delayMs: 100,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        },
      ),
    (err) => err === permanent,
  );

  assert.equal(calls, 1);
  assert.deepEqual(sleeps, []);
});

test("retrySupabaseOperation throws last error after exhausting maxAttempts", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const errors = [
    makeError("{}", { name: "AuthRetryableFetchError", status: 502 }),
    makeError("{}", { name: "AuthRetryableFetchError", status: 503 }),
    makeError("{}", { name: "AuthRetryableFetchError", status: 504 }),
  ];

  await assert.rejects(
    () =>
      retrySupabaseOperation(
        "listUsers(page=1)",
        async () => {
          const nextError = errors[calls];
          calls += 1;
          throw nextError;
        },
        {
          maxAttempts: 3,
          delayMs: 50,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
        },
      ),
    (err) => err === errors[2],
  );

  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [50, 50]);
});

test("formatBootstrapError preserves diagnostic fields and expands empty JSON messages", () => {
  const emptyJsonErr = makeError("{}", {
    name: "AuthRetryableFetchError",
    status: 502,
  });
  const formattedEmpty = formatBootstrapError(emptyJsonErr);
  assert.match(formattedEmpty, /AuthRetryableFetchError/);
  assert.match(formattedEmpty, /status=502/);
  assert.match(formattedEmpty, /\(empty JSON response "\{\}"\)/);

  const postgrestErr = {
    name: "PostgrestError",
    status: 503,
    code: "PGRST002",
    message: "Schema cache unavailable",
  };
  assert.equal(
    formatBootstrapError(postgrestErr),
    "PostgrestError (status=503, code=PGRST002): Schema cache unavailable",
  );

  const networkErr = Object.assign(new TypeError("fetch failed"), {
    cause: {
      code: "ECONNREFUSED",
      message: "connect ECONNREFUSED 127.0.0.1:57321",
    },
  });
  assert.equal(
    formatBootstrapError(networkErr),
    "TypeError: fetch failed [cause: ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:57321]",
  );

  assert.equal(formatBootstrapError("unexpected string"), "unexpected string");
  assert.equal(formatBootstrapError("{}"), '(empty JSON response "{}")');
  assert.equal(formatBootstrapError(null), "null");
});
