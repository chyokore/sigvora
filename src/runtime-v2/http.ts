import { z } from 'zod';
import { INPUT_LIMITS } from '../config.js';
import type { RuntimeV2Input, RuntimeV2Result } from './contracts.js';
import { adaptAnalyzeInputToRuntimeV2 } from './contracts.js';
import { runtimeV2ResponseSchema, type RuntimeV2Response } from './response.js';

export const RUNTIME_V2_HTTP_RESPONSE_SCHEMA_VERSION = 'runtime-v2-http-5.8.4D.14' as const;
export const RUNTIME_V2_COMBINED_TEXT_LIMIT = INPUT_LIMITS.content + INPUT_LIMITS.url + INPUT_LIMITS.context;

const optionalText = (maximum: number) => z.string().max(maximum).optional();
export const runtimeV2HttpRequestSchema = z.object({
  content: optionalText(INPUT_LIMITS.content),
  url: optionalText(INPUT_LIMITS.url).refine((value) => {
    if (value === undefined) return true;
    try { return ['http:', 'https:'].includes(new URL(value).protocol); }
    catch { return false; }
  }, 'URL must use valid HTTP or HTTPS syntax.'),
  context: optionalText(INPUT_LIMITS.context),
}).strict().superRefine((value, context) => {
  const contentUsable = value.content?.trim().length;
  const urlUsable = value.url?.trim().length;
  if (!contentUsable && !urlUsable) context.addIssue({ code: 'custom', message: 'At least content or url must contain usable text.' });
  const combined = (value.content?.length ?? 0) + (value.url?.length ?? 0) + (value.context?.length ?? 0);
  if (combined > RUNTIME_V2_COMBINED_TEXT_LIMIT) context.addIssue({ code: 'custom', message: 'Combined submitted text exceeds the allowed limit.' });
});

export type RuntimeV2HttpRequest = z.infer<typeof runtimeV2HttpRequestSchema>;

export function adaptRuntimeV2HttpRequest(value: RuntimeV2HttpRequest): RuntimeV2Input {
  return adaptAnalyzeInputToRuntimeV2({
    ...(value.content === undefined ? {} : { content: value.content }),
    ...(value.url === undefined ? {} : { url: value.url }),
    ...(value.context === undefined ? {} : { context: value.context }),
  });
}

export function runtimeV2HttpStatus(result: RuntimeV2Result): number {
  if (result.status !== 'failure') return 200;
  return result.reasonCodes.includes('invalid_input') ? 400 : 500;
}

export function externalizeRuntimeV2Response(response: RuntimeV2Response): RuntimeV2Response {
  const withoutExcerpt = <T extends { excerpt?: string | undefined }>(item: T): Omit<T, 'excerpt'> => {
    const copy = { ...item };
    delete copy.excerpt;
    return copy;
  };
  const withoutExcerpts = {
    ...response,
    ...('evidence' in response ? { evidence: response.evidence.map(withoutExcerpt) } : {}),
    ...('legitimacyAndContext' in response ? { legitimacyAndContext: response.legitimacyAndContext.map(withoutExcerpt) } : {}),
  };
  return runtimeV2ResponseSchema.parse(withoutExcerpts);
}
