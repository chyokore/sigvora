import { isIP } from 'node:net';
import { z } from 'zod';

export const TELEGRAPH_PRODUCTION_CONFIG_VERSION = '5.8.4D.23' as const;
export const TELEGRAPH_PRODUCTION_CONFIG_ERROR = 'SIGVORA_TELEGRAPH_PRODUCTION_CONFIG_ERROR' as const;
export const TELEGRAPH_PRODUCTION_HEADER = 'X-Sigvora-Key' as const;

const hostname = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/;
const productionHostSchema = z.string().min(1).max(253).refine((value) => isIP(value) !== 0 || hostname.test(value), 'A valid explicit production host is required.');

export const telegraphProductionConfigSchema = z.object({
  host: productionHostSchema,
  port: z.number().int().min(1).max(65_535),
  apiKey: z.string().min(16).max(512),
}).strict();
export type TelegraphProductionConfig = z.infer<typeof telegraphProductionConfigSchema>;

export class TelegraphProductionConfigError extends Error {
  readonly code = TELEGRAPH_PRODUCTION_CONFIG_ERROR;
  constructor() {
    super(TELEGRAPH_PRODUCTION_CONFIG_ERROR);
    this.name = 'TelegraphProductionConfigError';
  }
}

export function parseTelegraphProductionConfig(input: unknown): TelegraphProductionConfig {
  const parsed = telegraphProductionConfigSchema.safeParse(input);
  if (!parsed.success) throw new TelegraphProductionConfigError();
  return parsed.data;
}

export function loadTelegraphProductionConfig(environment: Readonly<Record<string, string | undefined>>): TelegraphProductionConfig {
  const host = environment.SIGVORA_TELEGRAPH_PRODUCTION_HOST;
  const portText = environment.SIGVORA_TELEGRAPH_PRODUCTION_PORT;
  const apiKey = environment.SIGVORA_TELEGRAPH_API_KEY;
  if (portText === undefined || !/^[1-9]\d{0,4}$/.test(portText)) throw new TelegraphProductionConfigError();
  return parseTelegraphProductionConfig({ host, port: Number(portText), apiKey });
}
