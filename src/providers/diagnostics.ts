import { ZodError } from 'zod';

export type ProviderFailurePhase = 'http_request' | 'structured_output_parsing' | 'zod_validation';
export interface SafeProviderDiagnostic {
  error_class: string;
  http_status?: number;
  openai_error_code?: string;
  error_type?: string;
  request_id?: string;
  message: string;
  phase: ProviderFailurePhase;
  retryable: boolean;
}

type ErrorLike = Error & {
  status?: unknown;
  code?: unknown;
  type?: unknown;
  requestID?: unknown;
  request_id?: unknown;
  error?: { code?: unknown; type?: unknown; message?: unknown };
};

const safeString = (value: unknown): string | undefined => typeof value === 'string' && value.length > 0 ? value : undefined;
const sanitizeMessage = (value: string): string => value
  .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
  .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_API_KEY]')
  .replace(/[\r\n]+/g, ' ')
  .slice(0, 500);

export function extractSafeProviderDiagnostic(error: unknown, phase: ProviderFailurePhase): SafeProviderDiagnostic {
  const candidate: ErrorLike = error instanceof Error ? error as ErrorLike : new Error('Unknown provider failure');
  const status = typeof candidate.status === 'number' ? candidate.status : undefined;
  const code = safeString(candidate.code) ?? safeString(candidate.error?.code);
  const type = safeString(candidate.type) ?? safeString(candidate.error?.type);
  const requestId = safeString(candidate.requestID) ?? safeString(candidate.request_id);
  const nestedMessage = safeString(candidate.error?.message);
  const retryable = phase === 'http_request' && (status === undefined || status === 408 || status === 409 || status === 429 || status >= 500);
  return {
    error_class: candidate.constructor.name || candidate.name || 'Error',
    ...(status !== undefined ? { http_status: status } : {}),
    ...(code ? { openai_error_code: code } : {}),
    ...(type ? { error_type: type } : {}),
    ...(requestId ? { request_id: requestId } : {}),
    message: sanitizeMessage(nestedMessage ?? candidate.message ?? 'Unknown provider failure'),
    phase: error instanceof ZodError ? 'zod_validation' : phase,
    retryable,
  };
}

export class OpenAIProviderError extends Error {
  readonly diagnostic: SafeProviderDiagnostic;
  constructor(diagnostic: SafeProviderDiagnostic, options?: ErrorOptions) {
    super(`OpenAI provider failure during ${diagnostic.phase}`, options);
    this.name = 'OpenAIProviderError';
    this.diagnostic = diagnostic;
  }
}
