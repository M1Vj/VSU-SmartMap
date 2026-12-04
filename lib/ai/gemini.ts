import { GoogleGenAI } from '@google/genai';
import { apiKeyManager } from './api-key-manager';
import {
  attachGenerationErrorMetadata,
  attachGenerationErrorUsage,
  getGenerationErrorMetadata,
  getGenerationErrorUsage,
  getProviderErrorStatus,
  type GenerationRunMetadata,
  type TokenUsageMetadata,
} from './chat-fallback';
import { getChatModelIds } from './model-policy';

export { DEFAULT_CHAT_MODEL_IDS, getChatModelIds } from './model-policy';
export {
  attachGenerationErrorMetadata,
  attachGenerationErrorUsage,
  getGenerationErrorMetadata,
  type GenerationRunMetadata,
  type TokenUsageMetadata,
} from './chat-fallback';

export const CHAT_MODEL_IDS = getChatModelIds();
export const CHAT_MODEL_ID = CHAT_MODEL_IDS[0];

const CHAT_ATTEMPT_BUDGET = 6;
const MAX_CACHED_CLIENTS = 64;
const sdkClientCache = new Map<string, GoogleGenAI>();

class ChatAttemptBudgetError extends Error {
  constructor() {
    super('Max retries exceeded for Gemini operation');
    this.name = 'ChatAttemptBudgetError';
  }
}

export function createGenerationRunMetadata(
  selectedModel: string,
  remainingAttempts: number,
  usageMetadata?: TokenUsageMetadata,
): GenerationRunMetadata {
  return {
    selectedModel,
    attemptCount: Math.max(0, Math.min(CHAT_ATTEMPT_BUDGET, CHAT_ATTEMPT_BUDGET - remainingAttempts)),
    ...(usageMetadata ? { usageMetadata } : {}),
  };
}

export function getCachedGeminiClient(apiKey: string): GoogleGenAI {
  const existing = sdkClientCache.get(apiKey);
  if (existing) return existing;

  if (sdkClientCache.size >= MAX_CACHED_CLIENTS) {
    const oldestKey = sdkClientCache.keys().next().value;
    if (oldestKey !== undefined) {
      sdkClientCache.delete(oldestKey);
    }
  }

  const client = new GoogleGenAI({
    apiKey,
    enterprise: false,
    apiVersion: 'v1beta',
    httpOptions: {
      // Preserve the Developer API destination for the selected key.
      baseUrl: 'https://generativelanguage.googleapis.com/',
      retryOptions: { attempts: 1 },
    },
  });
  sdkClientCache.set(apiKey, client);
  return client;
}

export function clearGeminiClientCache(): void {
  sdkClientCache.clear();
}

export function shouldTryNextChatModel(error: unknown): boolean {
  const status = getProviderErrorStatus(error);
  // A quota error does not establish capacity on another model or credential.
  return status === 404 || status === 503;
}

function getCredentialFailureKind(error: unknown, status: number): 'rpm' | 'rpd' {
  if (status === 401 || status === 403) return 'rpd';
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown })?.message === 'string'
        ? (error as { message: string }).message
        : '';
  return /perday|per day|daily/i.test(message) ? 'rpd' : 'rpm';
}

export async function runWithKeyRotation<T>(
  operation: (sdk: GoogleGenAI, modelId: string) => Promise<T>,
  options: {
    signal?: AbortSignal;
    onSuccess?: (metadata: GenerationRunMetadata) => void;
    onFailure?: (metadata: GenerationRunMetadata) => void;
  } = {},
): Promise<T> {
  let lastError: unknown;
  let lastModelId = CHAT_MODEL_IDS[0] ?? '';
  let remainingAttempts = CHAT_ATTEMPT_BUDGET;

  for (const modelId of CHAT_MODEL_IDS) {
    options.signal?.throwIfAborted();
    if (remainingAttempts === 0) {
      const budgetError = new ChatAttemptBudgetError();
      const metadata = createGenerationRunMetadata(lastModelId, 0);
      attachGenerationErrorMetadata(budgetError, metadata);
      options.onFailure?.(metadata);
      throw budgetError;
    }

    const apiKey = apiKeyManager.getNextKey();
    const sdk = getCachedGeminiClient(apiKey);
    lastModelId = modelId;
    remainingAttempts--;
    try {
      const result = await operation(sdk, modelId);
      options.signal?.throwIfAborted();
      options.onSuccess?.(createGenerationRunMetadata(modelId, remainingAttempts));
      return result;
    } catch (error: unknown) {
      if (options.signal?.aborted) {
        const abortReason = options.signal.reason ?? error;
        const metadata = createGenerationRunMetadata(modelId, remainingAttempts);
        attachGenerationErrorMetadata(abortReason, metadata);
        options.onFailure?.(metadata);
        options.signal.throwIfAborted();
      }
      lastError = error;

      const status = getProviderErrorStatus(error);
      if (status === 429 || status === 401 || status === 403) {
        apiKeyManager.markKeyFailed(apiKey, getCredentialFailureKind(error, status));
      }

      if (
        !shouldTryNextChatModel(error) ||
        modelId === CHAT_MODEL_IDS[CHAT_MODEL_IDS.length - 1]
      ) {
        const usage = getGenerationErrorUsage(error);
        const metadata = createGenerationRunMetadata(modelId, remainingAttempts, usage);
        attachGenerationErrorMetadata(error, metadata);
        options.onFailure?.(metadata);
        throw error;
      }

      console.warn(`Gemini model ${modelId} failed, retrying with fallback model...`);
    }
  }

  throw lastError;
}
