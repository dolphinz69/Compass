import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { defaultModel } from '../shared/contracts.js';

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export type StructuredModel = <T>(instruction: string, data: unknown, schema: z.ZodType<T>) => Promise<T>;
export const modelId = () => process.env.GEMINI_MODEL?.trim() || defaultModel;
export function geminiClient() {
  if (!process.env.GEMINI_API_KEY) throw new ApiError(503, 'ai_unavailable');
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout: 12_000, retryOptions: { attempts: 1 } } });
}

export function mapModelError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const status = Number((error as { status?: number })?.status);
  if (status === 429) return new ApiError(429, 'quota');
  if ([408, 504].includes(status) || ['AbortError', 'TimeoutError'].includes((error as Error)?.name)) return new ApiError(504, 'timeout');
  if ([401, 403, 404].includes(status)) return new ApiError(503, 'ai_unavailable');
  return new ApiError(503, 'service_unavailable');
}

export const structuredGemini = (createClient: () => GoogleGenAI): StructuredModel => async (instruction, data, schema) => {
  const client = createClient();
  const deadline = AbortSignal.timeout(25_000);
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await client.models.generateContent({
        model: modelId(),
        contents: JSON.stringify(data),
        config: {
          systemInstruction: instruction,
          responseMimeType: 'application/json',
          responseJsonSchema: z.toJSONSchema(schema, { target: 'draft-7' }),
          maxOutputTokens: 5600,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: deadline,
        },
      });
      if (response.candidates?.[0]?.finishReason === 'SAFETY' || response.promptFeedback?.blockReason) {
        throw new ApiError(422, 'content_blocked');
      }
      try {
        return schema.parse(JSON.parse(response.text ?? ''));
      } catch {
        throw new ApiError(502, 'invalid_model_response');
      }
    } catch (error) {
      const mapped = deadline.aborted ? new ApiError(504, 'timeout') : mapModelError(error);
      const retriable = ['service_unavailable', 'timeout', 'invalid_model_response'].includes(mapped.code);
      if (attempt || !retriable || deadline.aborted) throw mapped;
      await new Promise(resolve => setTimeout(resolve, 450));
    }
  }
};

export const callGemini = structuredGemini(geminiClient);


