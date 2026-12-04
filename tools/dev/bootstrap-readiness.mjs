const RETRYABLE_HTTP_STATUSES = new Set([0, 502, 503, 504, 520, 522, 524]);

const RETRYABLE_ERROR_CODES = new Set([
  "PGRST002",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

const RETRYABLE_MESSAGE_PATTERN =
  /^\{\}$|\(empty JSON response "\{\}"\)|fetch failed|ECONNREFUSED|ECONNRESET|socket hang up/i;

const MAX_CAUSE_DEPTH = 5;

const URL_USERINFO_PATTERN =
  /(?<![a-zA-Z\d+.-])([a-zA-Z][a-zA-Z\d+.-]*:\/\/)([^/\s@]+)(@)/g;
const JWT_PATTERN =
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g;
const AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+([^\s,;&"'}\]]+)/gi;
const SENSITIVE_KEY_PATTERN =
  /(?:apikey|api[_-]?key|authorization|password|passwd|token|secret|anon[_-]?key|publishable[_-]?key|service[_-]?role[_-]?key|pepper)/i;
const SUPABASE_KEY_PATTERN =
  /(?<![A-Za-z0-9_-])sb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g;
const ALREADY_REDACTED_VALUE_PATTERN =
  /^(?:\[REDACTED(?:_[A-Z]+)?\]|"\[REDACTED(?:_[A-Z]+)?\]"|'\[REDACTED(?:_[A-Z]+)?\]'|\\"\[REDACTED(?:_[A-Z]+)?\]\\")$/;

/**
 * Redacts sensitive key-value pairs in a single O(n) pass. Scanning only `key + sep`
 * ensures non-sensitive keys (such as `error:`, `http:`, or `"message":`) never skip
 * over sensitive `key=value` pairs inside their values.
 * @param {string} text
 * @returns {string}
 */
function redactKeyValuePairs(text) {
  const keySep =
    /(?:(\\"|"|')([A-Za-z0-9_-]{2,80})\1|(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{2,80}))(\s*[=:]\s*)/g;
  const valueSticky =
    /\\"[^"\\]*(?:\\(?!")[^"\\]*)*(?:\\")?|"[^"\\]*(?:\\.[^"\\]*)*"?|'[^'\\]*(?:\\.[^'\\]*)*'?|[^\s,;&"'}\]]+/y;

  const parts = [];
  let cursor = 0;
  let match;

  while ((match = keySep.exec(text)) !== null) {
    const keyName = match[2] ?? match[3] ?? "";
    if (!SENSITIVE_KEY_PATTERN.test(keyName)) {
      continue;
    }

    const valueStart = keySep.lastIndex;
    valueSticky.lastIndex = valueStart;
    const valueMatch = valueSticky.exec(text);
    if (!valueMatch) {
      continue;
    }

    const rawValue = valueMatch[0];
    const valueEnd = valueSticky.lastIndex;
    if (ALREADY_REDACTED_VALUE_PATTERN.test(rawValue)) {
      keySep.lastIndex = valueEnd;
      continue;
    }

    let replacement;
    if (rawValue.startsWith('\\"')) {
      const closed = rawValue.length >= 4 && rawValue.endsWith('\\"');
      replacement = closed ? '\\"[REDACTED]\\"' : '\\"[REDACTED]';
    } else if (rawValue.startsWith('"')) {
      const closed = rawValue.length >= 2 && rawValue.endsWith('"');
      replacement = closed ? '"[REDACTED]"' : '"[REDACTED]';
    } else if (rawValue.startsWith("'")) {
      const closed = rawValue.length >= 2 && rawValue.endsWith("'");
      replacement = closed ? "'[REDACTED]'" : "'[REDACTED]";
    } else {
      replacement = "[REDACTED]";
    }

    parts.push(text.slice(cursor, valueStart), replacement);
    cursor = valueEnd;
    keySep.lastIndex = valueEnd;
  }

  if (cursor === 0) {
    return text;
  }
  parts.push(text.slice(cursor));
  return parts.join("");
}

/**
 * @param {string} text
 * @param {{ truncated?: boolean; extraSecrets?: string[] }} [options]
 * @returns {string}
 */
function redactSecrets(text, { truncated = false, extraSecrets = [] } = {}) {
  const withoutUrlsAndAuth = text
    .replace(URL_USERINFO_PATTERN, (_match, scheme, userinfo, at) => {
      const colonIndex = userinfo.indexOf(":");
      if (colonIndex >= 0) {
        return `${scheme}${userinfo.slice(0, colonIndex + 1)}[REDACTED]${at}`;
      }
      return `${scheme}[REDACTED]${at}`;
    })
    .replace(AUTH_SCHEME_PATTERN, "$1 [REDACTED]");

  let redacted = redactKeyValuePairs(withoutUrlsAndAuth)
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(SUPABASE_KEY_PATTERN, "[REDACTED_KEY]");

  if (truncated) {
    redacted = redacted
      .replace(/(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*){0,2}$/, "[REDACTED_JWT]")
      .replace(/(?<![A-Za-z0-9_-])sb_(?:secret|publishable)_[A-Za-z0-9_-]*$/, "[REDACTED_KEY]");
  }

  for (const rawSecret of extraSecrets) {
    if (typeof rawSecret !== "string") {
      continue;
    }
    const secret = rawSecret.trim();
    if (secret.length < 8) {
      continue;
    }
    if (redacted.includes(secret)) {
      redacted = redacted.split(secret).join("[REDACTED_KEY]");
    }
    if (truncated) {
      const maxPrefix = Math.min(secret.length - 1, redacted.length);
      for (let len = maxPrefix; len >= 8; len -= 1) {
        if (redacted.endsWith(secret.slice(0, len))) {
          redacted = `${redacted.slice(0, redacted.length - len)}[REDACTED_KEY]`;
          break;
        }
      }
    }
  }

  return redacted;
}

/**
 * @param {unknown} raw
 * @returns {number | null}
 */
function parseStatusValue(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d{1,3}$/.test(trimmed)) {
      return Number(trimmed);
    }
  }
  return null;
}

/**
 * @param {Record<string, unknown>} error
 * @returns {number | null}
 */
function getNumericStatus(error) {
  return parseStatusValue(error.status) ?? parseStatusValue(error.statusCode);
}

/**
 * @param {string} message
 * @returns {string}
 */
function normalizeDiagnosticMessage(message) {
  const trimmed = message.trim();
  if (trimmed === "{}") {
    return '(empty JSON response "{}")';
  }
  return redactSecrets(trimmed);
}

/**
 * @param {{ code: string; message: string }} info
 * @returns {boolean}
 */
function isRetryableInfo(info) {
  return (
    Boolean(info.code && RETRYABLE_ERROR_CODES.has(info.code)) ||
    Boolean(info.message && RETRYABLE_MESSAGE_PATTERN.test(info.message))
  );
}

/**
 * Extracts code/message from a cause chain or Node 22+ AggregateError.errors,
 * preferring retryable error codes/messages, with cycle protection and bounded depth.
 * @param {unknown} cause
 * @param {Set<object>} [seen]
 * @param {number} [depth]
 * @returns {{ code: string; message: string }}
 */
function extractCauseInfo(cause, seen = new Set(), depth = 0) {
  if (!cause || depth > MAX_CAUSE_DEPTH) {
    return { code: "", message: "" };
  }
  if (typeof cause === "string") {
    return { code: "", message: normalizeDiagnosticMessage(cause) };
  }
  if (typeof cause !== "object") {
    return { code: "", message: "" };
  }
  if (seen.has(cause)) {
    return { code: "", message: "" };
  }
  seen.add(cause);

  const record = /** @type {Record<string, unknown>} */ (cause);
  const code =
    typeof record.code === "string" && record.code.trim()
      ? redactSecrets(record.code.trim())
      : "";
  const message =
    typeof record.message === "string" ? normalizeDiagnosticMessage(record.message) : "";

  const selfInfo = { code, message };
  if (isRetryableInfo(selfInfo)) {
    return selfInfo;
  }

  let fallback = selfInfo;
  const candidates = [];
  if (Array.isArray(record.errors)) {
    candidates.push(...record.errors);
  }
  if (record.cause != null) {
    candidates.push(record.cause);
  }

  for (const nested of candidates) {
    const info = extractCauseInfo(nested, seen, depth + 1);
    if (isRetryableInfo(info)) {
      return { code: info.code, message: info.message || message };
    }
    if (!fallback.code && info.code) {
      fallback = { code: info.code, message: info.message || message };
    } else if (!fallback.message && info.message) {
      fallback = { code: fallback.code, message: info.message };
    }
  }

  return fallback;
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isRetryableSupabaseError(error) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = /** @type {Record<string, unknown>} */ (error);
  const status = getNumericStatus(record);

  if (status !== null && status > 0) {
    return RETRYABLE_HTTP_STATUSES.has(status);
  }

  if (record.name === "AuthRetryableFetchError") {
    return true;
  }

  if (status !== null && RETRYABLE_HTTP_STATUSES.has(status)) {
    return true;
  }

  if (
    (typeof record.code === "string" && RETRYABLE_ERROR_CODES.has(record.code)) ||
    (typeof record.message === "string" &&
      RETRYABLE_MESSAGE_PATTERN.test(record.message.trim()))
  ) {
    return true;
  }

  const causeInfo = extractCauseInfo(record.cause, new Set([record]), 0);
  if (isRetryableInfo(causeInfo)) {
    return true;
  }

  if (Array.isArray(record.errors)) {
    const aggregateInfo = extractCauseInfo({ errors: record.errors }, new Set([record]), 0);
    if (isRetryableInfo(aggregateInfo)) {
      return true;
    }
  }

  return false;
}

/**
 * @param {unknown} error
 * @returns {string}
 */
export function formatBootstrapError(error) {
  if (error === null || error === undefined) {
    return String(error);
  }

  if (typeof error !== "object") {
    const raw = String(error);
    return normalizeDiagnosticMessage(raw) || raw;
  }

  const record = /** @type {Record<string, unknown>} */ (error);
  const name =
    typeof record.name === "string" && record.name.trim()
      ? redactSecrets(record.name.trim())
      : "";
  const status = getNumericStatus(record);
  const code =
    typeof record.code === "string" && record.code.trim()
      ? redactSecrets(record.code.trim())
      : "";
  const message =
    typeof record.message === "string"
      ? normalizeDiagnosticMessage(record.message)
      : "";

  const meta = [];
  if (status !== null) {
    meta.push(`status=${status}`);
  }
  if (code) {
    meta.push(`code=${code}`);
  }

  let header = "";
  if (name && meta.length > 0) {
    header = `${name} (${meta.join(", ")})`;
  } else if (name) {
    header = name;
  } else if (meta.length > 0) {
    header = `(${meta.join(", ")})`;
  }

  const directCauseInfo =
    record.cause != null ? extractCauseInfo(record.cause, new Set([record]), 0) : { code: "", message: "" };
  const errorsInfo = Array.isArray(record.errors)
    ? extractCauseInfo({ errors: record.errors }, new Set([record]), 0)
    : { code: "", message: "" };

  const causeInfo =
    isRetryableInfo(errorsInfo) && !isRetryableInfo(directCauseInfo)
      ? errorsInfo
      : directCauseInfo.code || directCauseInfo.message
        ? directCauseInfo
        : errorsInfo;

  let causeText = "";
  if (causeInfo.code && causeInfo.message) {
    causeText = `${causeInfo.code}: ${causeInfo.message}`;
  } else if (causeInfo.code) {
    causeText = causeInfo.code;
  } else if (causeInfo.message) {
    causeText = causeInfo.message;
  }

  let summary = "";
  if (header && message) {
    summary = `${header}: ${message}`;
  } else if (header) {
    summary = header;
  } else if (message) {
    summary = message;
  } else {
    summary = "(unstructured error object)";
  }

  return causeText ? `${summary} [cause: ${causeText}]` : summary;
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @returns {number}
 */
function defaultNow() {
  return Date.now();
}

export const DEFAULT_BOOTSTRAP_RETRY_OPTIONS = Object.freeze({
  maxAttempts: 30,
  delayMs: 500,
  maxDelayMs: 2_000,
  backoffFactor: 1.5,
  maxElapsedMs: 45_000,
});

export const DEFAULT_AUTH_HEALTH_TIMEOUT_MS = 5_000;
const MAX_HEALTH_ERROR_BODY_BYTES = 8_192;
const MAX_HEALTH_ERROR_MESSAGE_CHARS = 512;

/**
 * Safely cancels a Response body stream so keep-alive sockets are not leaked.
 * @param {Response} response
 * @returns {Promise<void>}
 */
async function cancelResponseBody(response) {
  if (typeof response.body?.cancel === "function") {
    await response.body.cancel().catch(() => {});
  }
}

/**
 * Reads at most `maxBytes` from a Response body without unbounded memory growth.
 * Falls back to `response.text()` for minimal Response mocks lacking a stream reader.
 * @param {Response} response
 * @param {number} [maxBytes]
 * @returns {Promise<{ text: string; truncated: boolean }>}
 */
async function readBoundedResponseText(response, maxBytes = MAX_HEALTH_ERROR_BODY_BYTES) {
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let totalBytes = 0;
    let truncated = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }
        const remaining = maxBytes - totalBytes;
        if (value.byteLength > remaining) {
          if (remaining > 0) {
            text += decoder.decode(value.subarray(0, remaining), { stream: false });
          }
          truncated = true;
          break;
        }
        totalBytes += value.byteLength;
        text += decoder.decode(value, { stream: true });
      }
      if (!truncated) {
        text += decoder.decode();
      }
    } catch {
      text += decoder.decode();
      return { text: text.trim(), truncated: true };
    } finally {
      await reader.cancel().catch(() => {});
    }

    return { text: text.trim(), truncated };
  }

  if (typeof response.text === "function") {
    const raw = (await response.text().catch(() => "")).trim();
    return { text: raw, truncated: false };
  }

  return { text: "", truncated: false };
}

/**
 * @param {number | undefined} value
 * @param {number} fallback
 * @param {number} [min]
 * @returns {number}
 */
function sanitizeNonNegativeInt(value, fallback, min = 0) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.trunc(value));
}

/**
 * @param {number | undefined} value
 * @param {number} fallback
 * @returns {number}
 */
function sanitizeBackoffFactor(value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return 1;
  }
  return value;
}

/**
 * Computes the bounded backoff delay for the given 1-based failed attempt.
 * @param {number} attempt
 * @param {number} baseDelayMs
 * @param {number} maxDelayMs
 * @param {number} backoffFactor
 * @returns {number}
 */
function computeRetryDelayMs(attempt, baseDelayMs, maxDelayMs, backoffFactor) {
  if (baseDelayMs === 0) {
    return 0;
  }
  const scaled = baseDelayMs * backoffFactor ** (attempt - 1);
  if (!Number.isFinite(scaled)) {
    return maxDelayMs;
  }
  return Math.min(maxDelayMs, Math.round(scaled));
}

/**
 * @param {string} baseUrl
 * @returns {string}
 */
function buildAuthHealthUrl(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error("Invalid Supabase base URL for auth health probe.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Supabase auth health probe requires an http(s) base URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Supabase auth health probe URL must not embed credentials.");
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = `${normalizedPath}/auth/v1/health`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

/**
 * @template T
 * @param {string} label
 * @param {(context: { attempt: number; maxAttempts: number; remainingMs: number }) => Promise<T>} operation
 * @param {{
 *   maxAttempts?: number;
 *   delayMs?: number;
 *   maxDelayMs?: number;
 *   backoffFactor?: number;
 *   maxElapsedMs?: number;
 *   minAttemptBudgetMs?: number;
 *   sleep?: (ms: number) => Promise<void>;
 *   now?: () => number;
 *   onRetry?: (
 *     label: string,
 *     attempt: number,
 *     maxAttempts: number,
 *     error: unknown,
 *     nextDelayMs: number,
 *   ) => void;
 * }} [options]
 * @returns {Promise<T>}
 */
export async function retrySupabaseOperation(
  label,
  operation,
  {
    maxAttempts = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxAttempts,
    delayMs = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.delayMs,
    maxDelayMs = undefined,
    backoffFactor = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.backoffFactor,
    maxElapsedMs = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxElapsedMs,
    minAttemptBudgetMs = 0,
    sleep = defaultSleep,
    now = defaultNow,
    onRetry = undefined,
  } = {},
) {
  const attempts = sanitizeNonNegativeInt(
    maxAttempts,
    DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxAttempts,
    1,
  );
  const baseDelayMs = sanitizeNonNegativeInt(
    delayMs,
    DEFAULT_BOOTSTRAP_RETRY_OPTIONS.delayMs,
    0,
  );
  const factor = sanitizeBackoffFactor(
    backoffFactor,
    DEFAULT_BOOTSTRAP_RETRY_OPTIONS.backoffFactor,
  );
  const defaultCap = Math.max(baseDelayMs, DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxDelayMs);
  const capDelayMs =
    maxDelayMs === undefined
      ? defaultCap
      : Math.max(baseDelayMs, sanitizeNonNegativeInt(maxDelayMs, defaultCap, 0));
  const budgetMs = sanitizeNonNegativeInt(
    maxElapsedMs,
    DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxElapsedMs,
    0,
  );
  const minHeadroomMs = sanitizeNonNegativeInt(minAttemptBudgetMs, 0, 0);

  const startedAt = now();

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const elapsedBeforeAttempt = Math.max(0, now() - startedAt);
    const remainingBeforeAttempt = Math.max(0, budgetMs - elapsedBeforeAttempt);

    try {
      return await operation({
        attempt,
        maxAttempts: attempts,
        remainingMs: remainingBeforeAttempt,
      });
    } catch (error) {
      if (attempt >= attempts || !isRetryableSupabaseError(error)) {
        throw error;
      }

      const elapsedMs = Math.max(0, now() - startedAt);
      const remainingMs = budgetMs - elapsedMs;
      const nextDelayMs = computeRetryDelayMs(attempt, baseDelayMs, capDelayMs, factor);
      if (
        remainingMs <= 0 ||
        nextDelayMs >= remainingMs ||
        remainingMs - nextDelayMs < minHeadroomMs
      ) {
        throw error;
      }

      onRetry?.(label, attempt, attempts, error, nextDelayMs);
      await sleep(nextDelayMs);

      if (budgetMs > 0) {
        const postSleepRemainingMs = budgetMs - Math.max(0, now() - startedAt);
        if (postSleepRemainingMs <= 0 || postSleepRemainingMs < minHeadroomMs) {
          throw error;
        }
      }
    }
  }

  throw new Error(`Retry loop for ${label} exited unexpectedly.`);
}

/**
 * Probes Supabase Auth (`/auth/v1/health`) with bounded backoff until it
 * responds 2xx, preventing cold post-reset 502s from exhausting admin user
 * bootstrap steps. Fails fast on permanent 3xx/4xx/500 errors, disables
 * redirect following, and redacts any secrets echoed in error bodies.
 * @param {string} baseUrl
 * @param {{
 *   apiKey?: string;
 *   fetchImpl?: typeof fetch;
 *   requestTimeoutMs?: number;
 *   maxAttempts?: number;
 *   delayMs?: number;
 *   maxDelayMs?: number;
 *   backoffFactor?: number;
 *   maxElapsedMs?: number;
 *   sleep?: (ms: number) => Promise<void>;
 *   now?: () => number;
 *   onRetry?: (
 *     label: string,
 *     attempt: number,
 *     maxAttempts: number,
 *     error: unknown,
 *     nextDelayMs: number,
 *   ) => void;
 * }} [options]
 * @returns {Promise<void>}
 */
export async function waitForSupabaseAuthReady(
  baseUrl,
  {
    apiKey = undefined,
    fetchImpl = globalThis.fetch,
    requestTimeoutMs = DEFAULT_AUTH_HEALTH_TIMEOUT_MS,
    maxAttempts = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxAttempts,
    delayMs = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.delayMs,
    maxDelayMs = undefined,
    backoffFactor = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.backoffFactor,
    maxElapsedMs = DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxElapsedMs,
    sleep = defaultSleep,
    now = defaultNow,
    onRetry = undefined,
  } = {},
) {
  const healthUrl = buildAuthHealthUrl(baseUrl);
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is unavailable for Supabase auth health probe.");
  }

  const perRequestTimeoutMs =
    typeof requestTimeoutMs === "number" &&
    Number.isFinite(requestTimeoutMs) &&
    requestTimeoutMs > 0
      ? Math.max(1, Math.trunc(requestTimeoutMs))
      : DEFAULT_AUTH_HEALTH_TIMEOUT_MS;
  const budgetMs = sanitizeNonNegativeInt(
    maxElapsedMs,
    DEFAULT_BOOTSTRAP_RETRY_OPTIONS.maxElapsedMs,
    0,
  );
  const minAttemptBudgetMs =
    budgetMs > 0
      ? Math.min(perRequestTimeoutMs, 250, Math.max(1, Math.trunc(budgetMs / 4)))
      : 0;

  /** @type {Record<string, string>} */
  const headers = { Accept: "application/json" };
  const trimmedApiKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (trimmedApiKey) {
    headers.apikey = trimmedApiKey;
  }
  const extraSecrets = trimmedApiKey ? [trimmedApiKey] : [];

  await retrySupabaseOperation(
    "auth health (/auth/v1/health)",
    async ({ remainingMs }) => {
      const effectiveTimeoutMs =
        budgetMs > 0 && remainingMs > 0
          ? Math.max(1, Math.min(perRequestTimeoutMs, remainingMs))
          : perRequestTimeoutMs;

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, effectiveTimeoutMs);

      try {
        const response = await fetchImpl(healthUrl, {
          method: "GET",
          headers,
          redirect: "manual",
          signal: controller.signal,
        });

        if (
          response.type === "opaqueredirect" ||
          (response.status >= 300 && response.status < 400)
        ) {
          await cancelResponseBody(response);
          throw Object.assign(
            new Error(
              `Auth health probe received unexpected redirect (HTTP ${response.status || "opaque"})`,
            ),
            {
              name: "AuthHealthCheckError",
              status: response.status || 302,
            },
          );
        }

        if (response.ok) {
          await cancelResponseBody(response);
          return;
        }

        const { text: rawBody, truncated } = await readBoundedResponseText(response);
        const sanitizedBody = rawBody
          ? redactSecrets(rawBody, { truncated, extraSecrets }).slice(
              0,
              MAX_HEALTH_ERROR_MESSAGE_CHARS,
            )
          : "";
        const errorMessage = sanitizedBody || `HTTP ${response.status}`;

        throw Object.assign(new Error(errorMessage), {
          name: "AuthHealthCheckError",
          status: response.status,
        });
      } catch (error) {
        if (
          timedOut &&
          !(error && typeof error === "object" && "name" in error && error.name === "AuthHealthCheckError")
        ) {
          throw Object.assign(
            new Error(`Auth health probe timed out after ${effectiveTimeoutMs}ms`),
            {
              name: "AuthHealthTimeoutError",
              code: "ETIMEDOUT",
            },
          );
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    {
      maxAttempts,
      delayMs,
      maxDelayMs,
      backoffFactor,
      maxElapsedMs,
      minAttemptBudgetMs,
      sleep,
      now,
      onRetry,
    },
  );
}
