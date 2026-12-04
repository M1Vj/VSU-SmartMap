import { BlockedReason, FinishReason, type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  attachGenerationErrorUsage,
  IncompleteChatGenerationError,
  type TokenUsageMetadata,
} from './chat-fallback';
import { LocationResponseSchema, type LocationResponse } from './schemas/location';

const { $schema: _draftMarker, ...geminiResponseSchema } = z.toJSONSchema(
  LocationResponseSchema,
  {
    target: 'draft-7',
    override: ({ jsonSchema }) => {
      // Gemini's JSON-schema subset does not advertise string length limits.
      // The real application schema still enforces them on the returned JSON.
      delete jsonSchema.maxLength;
      delete jsonSchema.minLength;
    },
  },
);

const blockedFinishReasons = new Set([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
]);

function extractUsageMetadata(
  raw: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  } | null | undefined,
): TokenUsageMetadata | undefined {
  if (!raw) return undefined;
  const usage: TokenUsageMetadata = {};
  if (typeof raw.promptTokenCount === 'number' && Number.isFinite(raw.promptTokenCount)) {
    usage.promptTokenCount = raw.promptTokenCount;
  }
  if (typeof raw.candidatesTokenCount === 'number' && Number.isFinite(raw.candidatesTokenCount)) {
    usage.candidatesTokenCount = raw.candidatesTokenCount;
  }
  if (typeof raw.totalTokenCount === 'number' && Number.isFinite(raw.totalTokenCount)) {
    usage.totalTokenCount = raw.totalTokenCount;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
}

export type GenerateLocationResult = {
  data: LocationResponse;
  usageMetadata?: TokenUsageMetadata;
};

export async function generateLocationWithMetadata(
  sdk: GoogleGenAI,
  model: string,
  prompt: string,
  options: { signal?: AbortSignal; systemInstruction?: string } = {},
): Promise<GenerateLocationResult> {
  const { signal, systemInstruction } = options;
  signal?.throwIfAborted();
  const response = await sdk.models.generateContent({
    model,
    contents: prompt,
    config: {
      ...(systemInstruction ? { systemInstruction } : {}),
      // Keep provider-default sampling: newer Gemini generations ignore or reject sampling controls.
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      responseJsonSchema: geminiResponseSchema,
      // A continuation would make another wire request outside the app's budget.
      automaticContinuation: false,
      abortSignal: signal,
    },
  });
  signal?.throwIfAborted();
  const usageMetadata = extractUsageMetadata(response.usageMetadata);
  const withUsage = <T extends Error>(error: T): T => {
    if (usageMetadata) attachGenerationErrorUsage(error, usageMetadata);
    return error;
  };
  const promptBlock = response.promptFeedback?.blockReason;
  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason;
  if (
    (promptBlock && promptBlock !== BlockedReason.BLOCKED_REASON_UNSPECIFIED) ||
    (finishReason && blockedFinishReasons.has(finishReason))
  ) {
    throw withUsage(new Error('Generation blocked.'));
  }
  if (
    finishReason === FinishReason.MAX_TOKENS ||
    finishReason === FinishReason.CONTINUATION ||
    (!finishReason && candidate?.continuationToken)
  ) {
    throw withUsage(new IncompleteChatGenerationError());
  }
  const text = response.text;
  if (!text?.trim()) throw withUsage(new Error('AI failed to generate a response'));
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw withUsage(new Error('AI response validation failed: expected JSON'));
  }
  const parsed = LocationResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw withUsage(new Error('AI response validation failed: invalid location data'));
  }
  return {
    data: parsed.data,
    ...(usageMetadata ? { usageMetadata } : {}),
  };
}

export async function generateLocation(
  sdk: GoogleGenAI,
  model: string,
  prompt: string,
  signal?: AbortSignal,
  systemInstruction?: string,
): Promise<LocationResponse> {
  const { data } = await generateLocationWithMetadata(sdk, model, prompt, {
    signal,
    systemInstruction,
  });
  return data;
}
