import { createHash, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { buildTelegraphHttpApp, type TelegraphHttpDependencies } from './http.js';
import { createTelegraphTransportFailure } from './transport-contracts.js';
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
}

export interface TelegraphProductionServerDependencies extends TelegraphProductionAppDependencies {
  buildApp?: typeof buildTelegraphProductionApp;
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

  app.addHook('onRequest', async (request, reply) => {
    if (!isAnalyzeRequest(request)) return;
    if (safeProductionCredential(request.headers[TELEGRAPH_PRODUCTION_HEADER.toLowerCase()], config.apiKey)) return;
    await reply.code(401).send(createTelegraphTransportFailure('TRANSPORT_UNAUTHORIZED', 'Transport authorization failed.'));
  });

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
      await app.close();
    },
  };
}

function isAnalyzeRequest(request: FastifyRequest): boolean {
  return request.method === 'POST' && request.url.split('?', 1)[0] === '/analyze';
}
