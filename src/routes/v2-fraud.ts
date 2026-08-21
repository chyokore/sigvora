import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import type { RuntimeV2Result } from '../runtime-v2/contracts.js';
import { RUNTIME_V2_HTTP_DEFAULTS } from '../runtime-v2/http-config.js';
import {
  RUNTIME_V2_HTTP_RESPONSE_SCHEMA_VERSION, adaptRuntimeV2HttpRequest, externalizeRuntimeV2Response,
  runtimeV2HttpRequestSchema, runtimeV2HttpStatus,
} from '../runtime-v2/http.js';
import { runOfflineRuntimeV2 } from '../runtime-v2/orchestrator.js';
import { formatRuntimeV2Response } from '../runtime-v2/response.js';

export interface RuntimeV2SafeLog {
  requestId: string;
  method: string;
  route: string;
  status: number;
  latencyMs: number;
  fields: { content: boolean; url: boolean; context: boolean };
  lengths: { content: number; url: number; context: number };
  eventCount?: number;
  canonicalEventCount?: number;
  degraded?: boolean;
  failureCode?: string;
  versions?: RuntimeV2Result['versions'];
}

export interface RuntimeV2RouteOptions {
  maxConcurrency?: number;
  deadlineMs?: number;
  run?: (input: Parameters<typeof runOfflineRuntimeV2>[0]) => RuntimeV2Result | Promise<RuntimeV2Result>;
  onSafeLog?: (entry: RuntimeV2SafeLog) => void;
}

const route = '/v2/fraud/analyze';
const safeError = (requestId: string, code: string, message: string, retryable: boolean) => ({
  requestId, error: { code, message, stage: 'http_boundary', retryable },
});
const mediaType = (request: FastifyRequest): string => request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
const statusCodeOf = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  return typeof error.statusCode === 'number' ? error.statusCode : undefined;
};

export const registerRuntimeV2Route: FastifyPluginAsync<RuntimeV2RouteOptions> = async (app, options) => {
  const maxConcurrency = options.maxConcurrency ?? RUNTIME_V2_HTTP_DEFAULTS.maxConcurrency;
  const deadlineMs = options.deadlineMs ?? RUNTIME_V2_HTTP_DEFAULTS.deadlineMs;
  const run = options.run ?? runOfflineRuntimeV2;
  // This guard bounds genuinely asynchronous injected runners. The default
  // deterministic runner is synchronous main-thread CPU work, so request
  // callbacks cannot overlap and this counter must not be represented as
  // enforceable CPU-concurrency control for that execution model.
  let active = 0;

  app.setErrorHandler((error, request, reply) => {
    reply.header('x-request-id', request.id);
    if (statusCodeOf(error) === 413) return reply.status(413).send(safeError(request.id, 'request_body_too_large', 'Request body exceeds the allowed limit.', false));
    if (statusCodeOf(error) === 415) return reply.status(415).send(safeError(request.id, 'unsupported_content_type', 'Content-Type must be application/json.', false));
    return reply.status(400).send(safeError(request.id, 'malformed_request', 'Request body could not be parsed safely.', false));
  });

  app.post(route, { bodyLimit: RUNTIME_V2_HTTP_DEFAULTS.bodyLimitBytes }, async (request, reply) => {
    const started = performance.now();
    reply.header('x-request-id', request.id);
    reply.header('x-sigvora-response-schema-version', RUNTIME_V2_HTTP_RESPONSE_SCHEMA_VERSION);
    if (mediaType(request) !== 'application/json') return reply.status(415).send(safeError(request.id, 'unsupported_content_type', 'Content-Type must be application/json.', false));

    let parsed;
    try { parsed = runtimeV2HttpRequestSchema.parse(request.body); }
    catch (error) {
      if (error instanceof ZodError) return reply.status(400).send(safeError(request.id, 'invalid_request', 'Request validation failed.', false));
      return reply.status(400).send(safeError(request.id, 'invalid_request', 'Request validation failed.', false));
    }
    if (active >= maxConcurrency) {
      reply.header('retry-after', '1');
      return reply.status(429).send(safeError(request.id, 'runtime_v2_capacity_exhausted', 'Runtime V2 development capacity is currently exhausted.', true));
    }

    const fields = { content: parsed.content !== undefined, url: parsed.url !== undefined, context: parsed.context !== undefined };
    const lengths = { content: parsed.content?.length ?? 0, url: parsed.url?.length ?? 0, context: parsed.context?.length ?? 0 };
    let result: RuntimeV2Result;
    active += 1;
    try { result = await run(adaptRuntimeV2HttpRequest(parsed)); }
    catch {
      const latencyMs = Number((performance.now() - started).toFixed(3));
      const entry: RuntimeV2SafeLog = { requestId: request.id, method: request.method, route, status: 500, latencyMs, fields, lengths, failureCode: 'runtime_v2_internal_failure' };
      options.onSafeLog?.(entry);
      request.log.error(entry, 'Runtime V2 request failed safely');
      return reply.status(500).send(safeError(request.id, 'runtime_v2_internal_failure', 'Runtime V2 processing could not complete safely.', false));
    }
    finally { active -= 1; }

    const latencyMs = Number((performance.now() - started).toFixed(3));
    // Post-execution classification only: synchronous work has already
    // completed here and was neither interrupted nor hard-cancelled.
    if (latencyMs > deadlineMs) {
      const entry: RuntimeV2SafeLog = { requestId: request.id, method: request.method, route, status: 503, latencyMs, fields, lengths, failureCode: 'runtime_v2_deadline_exceeded', versions: result.versions };
      options.onSafeLog?.(entry);
      request.log.warn(entry, 'Runtime V2 request exceeded its development deadline');
      return reply.status(503).send(safeError(request.id, 'runtime_v2_deadline_exceeded', 'Runtime V2 exceeded its deterministic request deadline.', true));
    }

    const status = runtimeV2HttpStatus(result);
    const response = externalizeRuntimeV2Response(formatRuntimeV2Response(result));
    const entry: RuntimeV2SafeLog = {
      requestId: request.id, method: request.method, route, status, latencyMs, fields, lengths,
      eventCount: result.diagnostics.eventCount, canonicalEventCount: result.diagnostics.canonicalEventCount,
      degraded: result.status === 'degraded', ...(result.status === 'failure' ? { failureCode: response.status === 'failure' ? response.safeError.code : 'runtime_processing_failure' } : {}),
      versions: result.versions,
    };
    options.onSafeLog?.(entry);
    request.log.info(entry, 'Runtime V2 request completed');
    return reply.status(status).send(response);
  });
};
