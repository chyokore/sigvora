import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  TELEGRAPH_HTTP_BODY_LIMIT_BYTES,
  TELEGRAPH_HTTP_DEFAULT_CONFIG,
  TELEGRAPH_HTTP_ROUTE,
  type TelegraphHttpAuthConfig,
  type TelegraphHttpConfig,
} from './http-config.js';
import {
  handleTelegraphMinerRequest,
  type TelegraphMinerHandlerDependencies,
  type TelegraphMinerHandlerResult,
} from './miner-handler.js';
import {
  projectFraudDetectionSignals,
  telegraphFraudDetectionSignalProjectionSchema,
} from './fraud-detection-signal-projection.js';
import {
  createTelegraphTransportFailure,
  telegraphTransportFailureSchema,
  telegraphTransportRequestEnvelopeSchema,
  type TelegraphTransportFailureCode,
} from './transport-contracts.js';

export const telegraphHttpResponseSchema = z.union([
  telegraphFraudDetectionSignalProjectionSchema,
  telegraphTransportFailureSchema,
]);
export type TelegraphHttpResponse = z.infer<typeof telegraphHttpResponseSchema>;

export interface TelegraphHttpDependencies {
  invokeHandler?: (request: unknown, dependencies?: TelegraphMinerHandlerDependencies) => TelegraphMinerHandlerResult;
  handlerDependencies?: Pick<TelegraphMinerHandlerDependencies, 'analyze'>;
}

export function buildTelegraphHttpApp(
  config: TelegraphHttpConfig = TELEGRAPH_HTTP_DEFAULT_CONFIG,
  dependencies: TelegraphHttpDependencies = {},
): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: TELEGRAPH_HTTP_BODY_LIMIT_BYTES });
  const invokeHandler = dependencies.invokeHandler ?? handleTelegraphMinerRequest;

  app.setErrorHandler((error, _request, reply) => {
    const status = safeParserStatus(error);
    const code = status === 413 ? 'TRANSPORT_TOO_LARGE' : status === 500 ? 'TRANSPORT_INTERNAL_ERROR' : 'TRANSPORT_INVALID_REQUEST';
    const message = code === 'TRANSPORT_TOO_LARGE'
      ? 'Transport request exceeds the allowed body size.'
      : code === 'TRANSPORT_INTERNAL_ERROR'
        ? 'Transport request could not be completed.'
        : status === 415 ? 'Transport request content type is unsupported.' : 'Transport request envelope is invalid.';
    return reply.code(status).send(transportFailure(code, message));
  });

  app.post(TELEGRAPH_HTTP_ROUTE, { bodyLimit: TELEGRAPH_HTTP_BODY_LIMIT_BYTES }, async (request, reply) => {
    if (mediaType(request) !== 'application/json') {
      return reply.code(415).send(transportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request content type is unsupported.'));
    }

    const parsed = telegraphTransportRequestEnvelopeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send(transportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.'));
    const requestId = parsed.data.transport?.requestId;

    if (!authorized(request, config.auth)) {
      return reply.code(401).send(transportFailure('TRANSPORT_UNAUTHORIZED', 'Transport authorization failed.', requestId));
    }
    if ((config.admit?.(parsed.data.transport ?? {}) ?? 'ADMITTED') !== 'ADMITTED') {
      reply.header('Retry-After', '1');
      return reply.code(429).send(transportFailure('TRANSPORT_RATE_LIMITED', 'Transport request was not admitted.', requestId));
    }

    try {
      const result = invokeHandler(parsed.data, {
        ...dependencies.handlerDependencies,
        authMode: 'none',
        authorize: () => 'AUTHORIZED',
        admit: () => 'ADMITTED',
      });
      if (result.kind === 'TRANSPORT_FAILURE') {
        return reply.code(transportStatus(result.failure.error.code)).send(telegraphTransportFailureSchema.parse(result.failure));
      }
      return reply.code(200).send(projectFraudDetectionSignals(result));
    } catch {
      return reply.code(500).send(transportFailure('TRANSPORT_INTERNAL_ERROR', 'Transport request could not be completed.', requestId));
    }
  });

  return app;
}

function authorized(request: FastifyRequest, auth: TelegraphHttpAuthConfig): boolean {
  if (auth.mode === 'none') return true;
  if (auth.mode === 'bearer') return request.headers.authorization === `Bearer ${auth.secret}`;
  const value = request.headers[auth.headerName.toLowerCase()];
  return typeof value === 'string' && value === auth.secret;
}

function mediaType(request: FastifyRequest): string {
  return request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function safeParserStatus(error: unknown): 400 | 413 | 415 | 500 {
  const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error ? error.statusCode : undefined;
  if (statusCode === 413) return 413;
  if (statusCode === 415) return 415;
  if (statusCode === 400) return 400;
  return 500;
}

function transportStatus(code: TelegraphTransportFailureCode): 400 | 401 | 413 | 429 | 500 | 503 {
  return {
    TRANSPORT_INVALID_REQUEST: 400,
    TRANSPORT_UNAUTHORIZED: 401,
    TRANSPORT_TOO_LARGE: 413,
    TRANSPORT_RATE_LIMITED: 429,
    TRANSPORT_TIMEOUT: 503,
    TRANSPORT_INTERNAL_ERROR: 500,
  }[code] as 400 | 401 | 413 | 429 | 500 | 503;
}

function transportFailure(code: TelegraphTransportFailureCode, message: string, requestId?: string): TelegraphHttpResponse {
  return telegraphTransportFailureSchema.parse(createTelegraphTransportFailure(code, message, requestId));
}
