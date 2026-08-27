import { createHash, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { buildTelegraphHttpApp, telegraphHttpResponseSchema, type TelegraphHttpDependencies, type TelegraphHttpResponse } from './http.js';
import { TELEGRAPH_HTTP_BODY_LIMIT_BYTES } from './http-config.js';
import {
  adaptTelegraphOnChainRequest,
  TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE,
} from './on-chain-request-adapter.js';
import { createTelegraphTransportFailure, telegraphTransportRequestEnvelopeSchema } from './transport-contracts.js';
import {
  TELEGRAPH_PRODUCTION_HEADER,
  parseTelegraphProductionConfig,
} from './production-config.js';

export const TELEGRAPH_PRODUCTION_SERVER_VERSION = '5.8.4D.23' as const;
export const TELEGRAPH_PRODUCTION_STARTUP_ERROR = 'SIGVORA_TELEGRAPH_PRODUCTION_STARTUP_ERROR' as const;
export const TELEGRAPH_PRODUCTION_HEALTH = Object.freeze({ status: 'ok' as const });
export const TELEGRAPH_PRODUCTION_READY = Object.freeze({ status: 'ready' as const });
export const TELEGRAPH_PRODUCTION_NOT_READY = Object.freeze({ status: 'not_ready' as const });

export interface TelegraphProductionAppDependencies {
  http?: TelegraphHttpDependencies;
  isReady?: () => boolean;
  execute?: (request: unknown) => Promise<TelegraphHttpResponse>;
}

export interface TelegraphProductionServerDependencies extends TelegraphProductionAppDependencies {
  buildApp?: typeof buildTelegraphProductionApp;
  closeExecution?: () => Promise<void>;
}

export interface TelegraphProductionServerHandle {
  app: FastifyInstance;
  host: string;
  port: number;
  close: () => Promise<void>;
}

export class TelegraphProductionServerError extends Error {
  readonly code = TELEGRAPH_PRODUCTION_STARTUP_ERROR;
  constructor() {
    super(TELEGRAPH_PRODUCTION_STARTUP_ERROR);
    this.name = 'TelegraphProductionServerError';
  }
}

export function buildTelegraphProductionApp(
  input: unknown,
  dependencies: TelegraphProductionAppDependencies = {},
): FastifyInstance {
  const config = parseTelegraphProductionConfig(input);
  const app = buildTelegraphHttpApp({ auth: { mode: 'none' } }, dependencies.http);

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    return payload;
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!isAnalyzeRequest(request)) return;
    if (mediaType(request) !== 'application/json') {
      return reply.code(415).send(createTelegraphTransportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request content type is unsupported.'));
    }
    if (!safeProductionCredential(request.headers[TELEGRAPH_PRODUCTION_HEADER.toLowerCase()], config.apiKey)) {
      return reply.code(401).send(createTelegraphTransportFailure('TRANSPORT_UNAUTHORIZED', 'Transport authorization failed.'));
    }
    if (dependencies.execute === undefined) {
      if (!isOnChainAnalyzeRequest(request)) return;
      return reply.code(500).send(createTelegraphTransportFailure('TRANSPORT_INTERNAL_ERROR', 'Transport request could not be completed.'));
    }
    const candidate = isOnChainAnalyzeRequest(request)
      ? safeAdaptOnChainRequest(request.body)
      : request.body;
    const parsed = telegraphTransportRequestEnvelopeSchema.safeParse(candidate);
    if (!parsed.success) {
      return reply.code(400).send(createTelegraphTransportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.'));
    }
    const requestId = parsed.data.transport?.requestId;
    try {
      const response = telegraphHttpResponseSchema.parse(await dependencies.execute(parsed.data));
      const status = 'status' in response && response.status === 'TRANSPORT_FAILURE' ? transportFailureStatus(response.error.code) : 200;
      if (status === 429) reply.header('Retry-After', '1');
      return reply.code(status).send(response);
    } catch (error) {
      const code = executionFailureCode(error);
      const transportCode = code === 'RATE_LIMITED' ? 'TRANSPORT_RATE_LIMITED' : code === 'TIMEOUT' ? 'TRANSPORT_TIMEOUT' : 'TRANSPORT_INTERNAL_ERROR';
      const status = code === 'RATE_LIMITED' ? 429 : code === 'TIMEOUT' || code === 'SHUTDOWN' ? 503 : 500;
      if (status === 429) reply.header('Retry-After', '1');
      const message = status === 429 ? 'Transport request was not admitted.' : code === 'TIMEOUT' ? 'Transport request execution timed out.' : code === 'SHUTDOWN' ? 'Transport request execution is unavailable.' : 'Transport request could not be completed.';
      return reply.code(status).send(createTelegraphTransportFailure(transportCode, message, requestId));
    }
  });

  app.post(TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, { bodyLimit: TELEGRAPH_HTTP_BODY_LIMIT_BYTES }, async (_request, reply) =>
    reply.code(500).send(createTelegraphTransportFailure('TRANSPORT_INTERNAL_ERROR', 'Transport request could not be completed.')),
  );

  app.get('/healthz', async () => TELEGRAPH_PRODUCTION_HEALTH);
  app.get('/readyz', async (_request, reply) => {
    let ready = false;
    try { ready = dependencies.isReady?.() ?? true; } catch { ready = false; }
    return ready ? TELEGRAPH_PRODUCTION_READY : reply.code(503).send(TELEGRAPH_PRODUCTION_NOT_READY);
  });
  return app;
}

export function safeProductionCredential(candidate: string | string[] | undefined, expected: string): boolean {
  const candidateValue = typeof candidate === 'string' ? candidate : '';
  const candidateDigest = createHash('sha256').update(candidateValue, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  const matches = timingSafeEqual(candidateDigest, expectedDigest);
  return typeof candidate === 'string' && candidate.length > 0 && matches;
}

export async function startTelegraphProductionServer(
  input: unknown,
  dependencies: TelegraphProductionServerDependencies = {},
): Promise<TelegraphProductionServerHandle> {
  const config = parseTelegraphProductionConfig(input);
  const app = (dependencies.buildApp ?? buildTelegraphProductionApp)(config, dependencies);
  try {
    await app.listen({ host: config.host, port: config.port });
    const address = app.server.address() as AddressInfo | null;
    if (address === null || address.port !== config.port) throw new Error('unavailable');
  } catch {
    await dependencies.closeExecution?.().catch(() => undefined);
    await app.close().catch(() => undefined);
    throw new TelegraphProductionServerError();
  }
  let closed = false;
  return {
    app,
    host: config.host,
    port: config.port,
    close: async () => {
      if (closed) return;
      closed = true;
      await dependencies.closeExecution?.().catch(() => undefined);
      await app.close();
    },
  };
}

function executionFailureCode(error: unknown): 'RATE_LIMITED' | 'TIMEOUT' | 'INTERNAL' | 'SHUTDOWN' {
  if (typeof error !== 'object' || error === null || !('code' in error)) return 'INTERNAL';
  const code = error.code;
  return code === 'RATE_LIMITED' || code === 'TIMEOUT' || code === 'SHUTDOWN' ? code : 'INTERNAL';
}

function transportFailureStatus(code: string): 400 | 401 | 413 | 429 | 500 | 503 {
  if (code === 'TRANSPORT_INVALID_REQUEST') return 400;
  if (code === 'TRANSPORT_UNAUTHORIZED') return 401;
  if (code === 'TRANSPORT_TOO_LARGE') return 413;
  if (code === 'TRANSPORT_RATE_LIMITED') return 429;
  if (code === 'TRANSPORT_TIMEOUT') return 503;
  return 500;
}

function isAnalyzeRequest(request: FastifyRequest): boolean {
  if (request.method !== 'POST') return false;
  const path = request.url.split('?', 1)[0];
  return path === '/analyze' || path === TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE;
}

function isOnChainAnalyzeRequest(request: FastifyRequest): boolean {
  return request.url.split('?', 1)[0] === TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE;
}

function safeAdaptOnChainRequest(body: unknown): unknown {
  try { return adaptTelegraphOnChainRequest(body); }
  catch { return undefined; }
}

function mediaType(request: FastifyRequest): string {
  return request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}
