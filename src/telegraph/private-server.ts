import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { buildTelegraphHttpApp } from './http.js';
import type { TelegraphHttpConfig } from './http-config.js';

export const TELEGRAPH_PRIVATE_SERVER_VERSION = '5.8.4D.21.8.1' as const;
export const TELEGRAPH_PRIVATE_CONFIG_ERROR = 'SIGVORA_TELEGRAPH_PRIVATE_CONFIG_ERROR' as const;
export const TELEGRAPH_PRIVATE_STARTUP_ERROR = 'SIGVORA_TELEGRAPH_PRIVATE_STARTUP_ERROR' as const;
export const TELEGRAPH_PRIVATE_LOOPBACK_HOSTS = ['127.0.0.1', '::1', 'localhost'] as const;

const privateAuthSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('none') }).strict(),
  z.object({ mode: z.literal('bearer'), secret: z.string().min(1).max(512) }).strict(),
  z.object({ mode: z.literal('header'), headerName: z.string().min(1).max(128), secret: z.string().min(1).max(512) }).strict(),
]);

export const telegraphPrivateServerConfigSchema = z.object({
  host: z.enum(TELEGRAPH_PRIVATE_LOOPBACK_HOSTS).default('127.0.0.1'),
  port: z.number().int().min(1).max(65_535),
  auth: privateAuthSchema.default({ mode: 'none' }),
}).strict();
export type TelegraphPrivateServerConfig = z.infer<typeof telegraphPrivateServerConfigSchema>;

export interface TelegraphPrivateServerHandle {
  app: FastifyInstance;
  host: TelegraphPrivateServerConfig['host'];
  port: number;
  close: () => Promise<void>;
}

export interface TelegraphPrivateServerDependencies {
  buildApp?: (config: TelegraphHttpConfig) => FastifyInstance;
}

export class TelegraphPrivateServerError extends Error {
  readonly code: typeof TELEGRAPH_PRIVATE_CONFIG_ERROR | typeof TELEGRAPH_PRIVATE_STARTUP_ERROR;
  constructor(code: TelegraphPrivateServerError['code']) {
    super(code);
    this.name = 'TelegraphPrivateServerError';
    this.code = code;
  }
}

export function parseTelegraphPrivateServerConfig(input: unknown): TelegraphPrivateServerConfig {
  const parsed = telegraphPrivateServerConfigSchema.safeParse(input);
  if (!parsed.success) throw new TelegraphPrivateServerError(TELEGRAPH_PRIVATE_CONFIG_ERROR);
  return parsed.data;
}

export function loadTelegraphPrivateServerConfig(environment: Readonly<Record<string, string | undefined>>): TelegraphPrivateServerConfig {
  const host = environment.SIGVORA_TELEGRAPH_PRIVATE_HOST ?? '127.0.0.1';
  const portText = environment.SIGVORA_TELEGRAPH_PRIVATE_PORT;
  const mode = environment.SIGVORA_TELEGRAPH_PRIVATE_AUTH_MODE ?? 'none';
  if (portText === undefined || !/^[1-9]\d{0,4}$/.test(portText)) throw new TelegraphPrivateServerError(TELEGRAPH_PRIVATE_CONFIG_ERROR);
  const auth = mode === 'none'
    ? { mode }
    : mode === 'bearer'
      ? { mode, secret: environment.SIGVORA_TELEGRAPH_PRIVATE_AUTH_SECRET }
      : mode === 'header'
        ? { mode, headerName: environment.SIGVORA_TELEGRAPH_PRIVATE_AUTH_HEADER, secret: environment.SIGVORA_TELEGRAPH_PRIVATE_AUTH_SECRET }
        : { mode };
  return parseTelegraphPrivateServerConfig({ host, port: Number(portText), auth });
}

export async function startTelegraphPrivateServer(
  input: unknown,
  dependencies: TelegraphPrivateServerDependencies = {},
): Promise<TelegraphPrivateServerHandle> {
  const config = parseTelegraphPrivateServerConfig(input);
  const app = (dependencies.buildApp ?? buildTelegraphHttpApp)({ auth: config.auth });
  try {
    await app.listen({ host: config.host, port: config.port });
    const address = app.server.address() as AddressInfo | null;
    if (address === null || address.port !== config.port) throw new Error('unavailable');
  } catch {
    await app.close().catch(() => undefined);
    throw new TelegraphPrivateServerError(TELEGRAPH_PRIVATE_STARTUP_ERROR);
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
