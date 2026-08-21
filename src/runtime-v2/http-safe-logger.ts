import type { FastifyRequest } from 'fastify';

export interface SafeFrameworkError {
  type: 'framework_error';
  code: string;
  statusCode?: number;
  retryable: boolean;
}

export interface SafeV2FrameworkLog {
  requestId: string;
  method: string;
  route: 'runtime_v2_analyze' | 'runtime_v2_unknown';
  status?: number;
  errorCode?: string;
  retryable?: boolean;
  latencyMs?: number;
}

const safeErrorCodes = new Set([
  'FST_ERR_CTP_BODY_TOO_LARGE',
  'FST_ERR_CTP_EMPTY_JSON_BODY',
  'FST_ERR_CTP_INVALID_JSON_BODY',
  'FST_ERR_CTP_INVALID_MEDIA_TYPE',
]);

function property(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null && name in value
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

export function safeFrameworkErrorCode(error: unknown): string {
  const code = property(error, 'code');
  return typeof code === 'string' && safeErrorCodes.has(code) ? code.toLowerCase() : 'framework_request_error';
}

export function safeSerializeFrameworkError(error: unknown): SafeFrameworkError {
  const statusCode = property(error, 'statusCode');
  return {
    type: 'framework_error',
    code: safeFrameworkErrorCode(error),
    ...(typeof statusCode === 'number' && statusCode >= 400 && statusCode <= 599 ? { statusCode } : {}),
    retryable: false,
  };
}

export function isRuntimeV2Path(request: FastifyRequest): boolean {
  return (request.raw.url ?? '').split('?', 1)[0]?.startsWith('/v2/') ?? false;
}

export function safeRuntimeV2Route(request: FastifyRequest): SafeV2FrameworkLog['route'] {
  return (request.raw.url ?? '').split('?', 1)[0] === '/v2/fraud/analyze'
    ? 'runtime_v2_analyze'
    : 'runtime_v2_unknown';
}

export function safeV2FrameworkLog(
  request: FastifyRequest,
  status: number | undefined,
  error?: unknown,
  latencyMs?: number,
): SafeV2FrameworkLog {
  return {
    requestId: request.id,
    method: request.method,
    route: safeRuntimeV2Route(request),
    ...(status === undefined ? {} : { status }),
    ...(error === undefined ? {} : { errorCode: safeFrameworkErrorCode(error), retryable: false }),
    ...(latencyMs === undefined ? {} : { latencyMs: Number(latencyMs.toFixed(3)) }),
  };
}
