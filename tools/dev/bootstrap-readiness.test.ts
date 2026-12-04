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

test("isRetryableSupabaseError handles numeric-string statuses and AggregateError causes", () => {
  assert.equal(isRetryableSupabaseError({ status: "401", message: "{}" }), false);
  assert.equal(isRetryableSupabaseError({ status: "403", message: "fetch failed" }), false);
  assert.equal(isRetryableSupabaseError({ statusCode: "422", message: "{}" }), false);
  assert.equal(isRetryableSupabaseError({ status: "502", message: "Bad Gateway" }), true);
  assert.equal(isRetryableSupabaseError({ statusCode: "503", message: "Unavailable" }), true);

  const aggCause = new AggregateError(
    [
      Object.assign(new Error("connect ECONNREFUSED ::1:57321"), {
        code: "ECONNREFUSED",
      }),
    ],
    "",
  );
  const dualStackErr = Object.assign(new TypeError("network error"), {
    cause: aggCause,
  });
  assert.equal(isRetryableSupabaseError(dualStackErr), true);
  assert.equal(
    formatBootstrapError(dualStackErr),
    "TypeError: network error [cause: ECONNREFUSED: connect ECONNREFUSED ::1:57321]",
  );
});

test("formatBootstrapError redacts secrets and never dumps unstructured objects", () => {
  const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature12345";
  const secretErr = new Error(
    `Request failed with Authorization: Bearer ${jwt} apikey=sb_secret_supersecretvalue password=LocalSmartMap123!`,
  );
  const formatted = formatBootstrapError(secretErr);
  assert.equal(formatted.includes(jwt), false);
  assert.equal(formatted.includes("sb_secret_supersecretvalue"), false);
  assert.equal(formatted.includes("LocalSmartMap123!"), false);
  assert.match(formatted, /\[REDACTED/);

  const unstructured = {
    headers: {
      Authorization: `Bearer ${jwt}`,
      apikey: "sb_secret_supersecretvalue",
    },
    password: "LocalSmartMap123!",
  };
  assert.equal(formatBootstrapError(unstructured), "(unstructured error object)");

  const jsonBodyErr = new Error(
    'Body: {"password": "LocalSmartMap123!", "apikey": "my_secret_key_99", "token":"tok_abc12345","service_role_key":"srk_987654321"}',
  );
  const formattedJson = formatBootstrapError(jsonBodyErr);
  assert.equal(formattedJson.includes("LocalSmartMap123!"), false);
  assert.equal(formattedJson.includes("my_secret_key_99"), false);
  assert.equal(formattedJson.includes("tok_abc12345"), false);
  assert.equal(formattedJson.includes("srk_987654321"), false);

  const envHeaderErr = new Error(
    'SUPABASE_SERVICE_ROLE_KEY=supersecret999 access_token=tok_xyz123 x-api-key: rawsecretvalue123 password="my secret pass 123" postgres://postgres:dbpass99@127.0.0.1:54322/postgres',
  );
  const formattedEnv = formatBootstrapError(envHeaderErr);
  assert.equal(formattedEnv.includes("supersecret999"), false);
  assert.equal(formattedEnv.includes("tok_xyz123"), false);
  assert.equal(formattedEnv.includes("rawsecretvalue123"), false);
  assert.equal(formattedEnv.includes("my secret pass 123"), false);
  assert.equal(formattedEnv.includes("dbpass99"), false);

  const jwtWithTrailingHyphen = `${jwt}-`;
  assert.equal(
    formatBootstrapError(new Error(`token ${jwtWithTrailingHyphen}`)),
    "Error: token [REDACTED_JWT]",
  );
  assert.equal(
    formatBootstrapError("apikey=sb_secret_1234567890"),
    "apikey=[REDACTED]",
  );

  const suffixedAndEdgeErr = new Error(
    'SECRET_KEY=raw_sec_1 TURNSTILE_SECRET_KEY=raw_turnstile_2 NEXT_PUBLIC_SUPABASE_ANON_KEY=raw_anon_3 ABUSE_RATE_LIMIT_PEPPER=raw_pep_4 Authorization: Bearer abcd {"password": "my \\"secret\\" pass"} https://ghp_secretToken12345@github.com/org/repo',
  );
  const formattedSuffixed = formatBootstrapError(suffixedAndEdgeErr);
  for (const leaked of [
    "raw_sec_1",
    "raw_turnstile_2",
    "raw_anon_3",
    "raw_pep_4",
    "abcd",
    'my \\"secret\\" pass',
    "ghp_secretToken12345",
  ]) {
    assert.equal(formattedSuffixed.includes(leaked), false, `should redact ${leaked}`);
  }

  const wrappedCases = [
    [
      "error: password=secret_after_colon",
      ["secret_after_colon"],
    ],
    [
      "GET http://127.0.0.1:57321/auth/v1/user?apikey=raw_api_secret_123&token=tok_xyz999",
      ["raw_api_secret_123", "tok_xyz999"],
    ],
    [
      '{"message": "Failed with password=LocalSmartMap123! and SECRET_KEY=raw_sec_9"}',
      ["LocalSmartMap123!", "raw_sec_9"],
    ],
    [
      'detail="SUPABASE_SERVICE_ROLE_KEY=supersecret999"',
      ["supersecret999"],
    ],
    [
      '{\\"password\\":\\"EscapedSecret99\\"}',
      ["EscapedSecret99"],
    ],
    [
      '{"password": "TruncatedSecret12345',
      ["TruncatedSecret12345"],
    ],
    [
      "secret='truncated_sq_secret_888",
      ["truncated_sq_secret_888"],
    ],
    [
      "Authorization: Bearer tok!secret#123",
      ["tok!secret#123"],
    ],
    [
      `token=${jwt}:LEAKED_SECOND_SECRET`,
      ["LEAKED_SECOND_SECRET"],
    ],
    [
      `{"token": "${jwt} LEAKED_SUFFIX"}`,
      ["LEAKED_SUFFIX"],
    ],
    [
      '{"password": "[REDACTED]RealPassword999"}',
      ["RealPassword999"],
    ],
  ] as const;

  for (const [raw, forbidden] of wrappedCases) {
    const out = formatBootstrapError(new Error(raw));
    for (const secret of forbidden) {
      assert.equal(out.includes(secret), false, `should redact ${secret} in ${out}`);
    }
  }
});

test("formatBootstrapError runs in linear time on large adversarial payloads", () => {
  const payloads = [
    "a".repeat(50_000),
    '"password": "' + "x".repeat(50_000),
    '\\"password\\":\\"' + "\\".repeat(20_000),
    "token_".repeat(5_000),
    "a-".repeat(20_000),
    "eyJ" + "a".repeat(20_000) + "." + "b".repeat(20_000),
    "token=[REDACTED/".repeat(4_000),
  ];

  const startedAt = performance.now();
  for (const payload of payloads) {
    formatBootstrapError(new Error(payload));
  }
  const elapsedMs = performance.now() - startedAt;
  assert.ok(elapsedMs < 250, `redaction took too long: ${elapsedMs.toFixed(1)}ms`);
});

test("isRetryableSupabaseError and formatBootstrapError handle non-empty, top-level, nested, and cyclic AggregateError", () => {
  const nonEmptyMsgAgg = Object.assign(new TypeError("net"), {
    cause: new AggregateError(
      [Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })],
      "All attempts failed",
    ),
  });
  assert.equal(isRetryableSupabaseError(nonEmptyMsgAgg), true);
  assert.match(formatBootstrapError(nonEmptyMsgAgg), /ECONNREFUSED/);

  const mixedAgg = Object.assign(new TypeError("net"), {
    cause: new AggregateError(
      [
        Object.assign(new Error("ipv6"), { code: "ENETUNREACH" }),
        Object.assign(new Error("ipv4"), { code: "ECONNREFUSED" }),
      ],
      "",
    ),
  });
  assert.equal(isRetryableSupabaseError(mixedAgg), true);

  const nestedCause = Object.assign(new Error("outer"), {
    cause: Object.assign(new Error("mid"), {
      cause: Object.assign(new Error("inner"), { code: "ECONNREFUSED" }),
    }),
  });
  assert.equal(isRetryableSupabaseError(nestedCause), true);

  const nestedMessageCause = Object.assign(new Error("outer"), {
    cause: Object.assign(new Error("mid"), {
      cause: new Error("socket hang up"),
    }),
  });
  assert.equal(isRetryableSupabaseError(nestedMessageCause), true);

  const messageOnlyNonEmptyAgg = new AggregateError(
    [new Error("first fail"), new Error("socket hang up")],
    "All attempts failed",
  );
  assert.equal(isRetryableSupabaseError(messageOnlyNonEmptyAgg), true);

  const aggWithNonRetryableCauseAndRetryableError = Object.assign(
    new AggregateError(
      [Object.assign(new Error("refused"), { code: "ECONNREFUSED" })],
      "agg",
    ),
    { cause: new Error("outer-cause-only") },
  );
  assert.equal(isRetryableSupabaseError(aggWithNonRetryableCauseAndRetryableError), true);
  assert.match(formatBootstrapError(aggWithNonRetryableCauseAndRetryableError), /ECONNREFUSED/);

  const messageOnlyCause = Object.assign(new Error("request failed"), {
    cause: new Error("socket hang up"),
  });
  assert.equal(isRetryableSupabaseError(messageOnlyCause), true);

  const emptyJsonCause = Object.assign(new Error("outer"), {
    cause: new Error("{}"),
  });
  assert.equal(isRetryableSupabaseError(emptyJsonCause), true);

  const topLevelAgg = new AggregateError(
    [Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })],
    "",
  );
  assert.equal(isRetryableSupabaseError(topLevelAgg), true);
  assert.match(formatBootstrapError(topLevelAgg), /ECONNREFUSED/);

  const cyclic = new AggregateError([], "cyclic");
  cyclic.errors.push(cyclic);
  assert.equal(isRetryableSupabaseError(cyclic), false);
  assert.equal(formatBootstrapError(cyclic), "AggregateError: cyclic");
});

test("retrySupabaseOperation guards against non-finite maxAttempts", async () => {
  let calls = 0;
  const result = await retrySupabaseOperation(
    "nan-attempts",
    async () => {
      calls += 1;
      return "ok";
    },
    { maxAttempts: Number.NaN },
  );
  assert.equal(result, "ok");
  assert.equal(calls, 1);
});
