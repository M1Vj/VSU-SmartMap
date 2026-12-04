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
  /^\{\}$|fetch failed|ECONNREFUSED|ECONNRESET|socket hang up/i;

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const SUPABASE_KEY_PATTERN = /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}\b/g;
const CREDENTIAL_PAIR_PATTERN =
  /\b(apikey|api_key|authorization|password|passwd|token|secret|service_role_key)\s*([=:])\s*(["']?)([^\s,;&"'}\]]+)\3/gi;

/**
 * @param {string} text
 * @returns {string}
 */
function redactSecrets(text) {
  return text
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(AUTH_SCHEME_PATTERN, "$1 [REDACTED]")
    .replace(SUPABASE_KEY_PATTERN, "[REDACTED_KEY]")
    .replace(CREDENTIAL_PAIR_PATTERN, "$1$2$3[REDACTED]$3");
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
 * Extracts code/message from a cause object, including Node 22+ AggregateError.errors.
 * @param {unknown} cause
 * @returns {{ code: string; message: string }}
 */
function extractCauseInfo(cause) {
  if (!cause) {
    return { code: "", message: "" };
  }
  if (typeof cause === "string") {
    return { code: "", message: normalizeDiagnosticMessage(cause) };
  }
  if (typeof cause !== "object") {
    return { code: "", message: "" };
  }

  const record = /** @type {Record<string, unknown>} */ (cause);
  const code =
    typeof record.code === "string" && record.code.trim() ? record.code.trim() : "";
  const message =
    typeof record.message === "string" ? normalizeDiagnosticMessage(record.message) : "";

  if (code || message) {
    return { code, message };
  }

  if (Array.isArray(record.errors)) {
    for (const nested of record.errors) {
      const info = extractCauseInfo(nested);
      if (info.code || info.message) {
        return info;
      }
    }
  }

  return { code: "", message: "" };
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

  if (status !== null && status >= 400 && status < 500) {
    return false;
  }

  if (record.name === "AuthRetryableFetchError") {
    return true;
  }

  if (status !== null && RETRYABLE_HTTP_STATUSES.has(status)) {
    return true;
  }

  const causeInfo = extractCauseInfo(record.cause);
  if (
    (typeof record.code === "string" && RETRYABLE_ERROR_CODES.has(record.code)) ||
    (causeInfo.code && RETRYABLE_ERROR_CODES.has(causeInfo.code))
  ) {
    return true;
  }

  if (
    typeof record.message === "string" &&
    RETRYABLE_MESSAGE_PATTERN.test(record.message.trim())
  ) {
    return true;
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

  const causeInfo = extractCauseInfo(record.cause);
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
 * @template T
 * @param {string} label
 * @param {() => Promise<T>} operation
 * @param {{
 *   maxAttempts?: number;
 *   delayMs?: number;
 *   sleep?: (ms: number) => Promise<void>;
 *   onRetry?: (label: string, attempt: number, maxAttempts: number, error: unknown) => void;
 * }} [options]
 * @returns {Promise<T>}
 */
export async function retrySupabaseOperation(
  label,
  operation,
  { maxAttempts = 20, delayMs = 500, sleep = defaultSleep, onRetry = undefined } = {},
) {
  const attempts = Number.isFinite(maxAttempts)
    ? Math.max(1, Math.trunc(maxAttempts))
    : 1;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= attempts || !isRetryableSupabaseError(error)) {
        throw error;
      }
      onRetry?.(label, attempt, attempts, error);
      await sleep(delayMs);
    }
  }

  throw new Error(`Retry loop for ${label} exited unexpectedly.`);
}
