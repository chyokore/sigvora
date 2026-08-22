import { z } from 'zod';
import {
  loadTelegraphProductionConfig,
  TelegraphProductionConfigError,
  telegraphProductionConfigSchema,
} from './production-config.js';

export const TELEGRAPH_RUNTIME_CONFIG_VERSION = '5.8.4D.24' as const;

const strictInteger = (minimum: number, maximum: number) =>
  z.string().regex(/^(?:0|[1-9]\d*)$/).transform(Number).pipe(z.number().int().min(minimum).max(maximum));

export const telegraphProductionExecutionConfigSchema = z.object({
  workerCount: z.number().int().min(1).max(4),
  queueLimit: z.number().int().min(0).max(64),
  analysisTimeoutMs: z.number().int().min(100).max(120_000),
  shutdownGraceMs: z.number().int().min(100).max(30_000),
}).strict();

export const telegraphProductionRuntimeConfigSchema = z.object({
  transport: telegraphProductionConfigSchema,
  execution: telegraphProductionExecutionConfigSchema,
}).strict();
export type TelegraphProductionRuntimeConfig = z.infer<typeof telegraphProductionRuntimeConfigSchema>;

export function loadTelegraphProductionRuntimeConfig(
  environment: Readonly<Record<string, string | undefined>>,
): TelegraphProductionRuntimeConfig {
  try {
    const transport = loadTelegraphProductionConfig(environment);
    const workerCount = strictInteger(1, 4).parse(environment.SIGVORA_TELEGRAPH_WORKER_COUNT);
    const queueLimit = strictInteger(0, 64).parse(environment.SIGVORA_TELEGRAPH_QUEUE_LIMIT);
    const analysisTimeoutMs = strictInteger(100, 120_000).parse(environment.SIGVORA_TELEGRAPH_ANALYSIS_TIMEOUT_MS);
    const shutdownGraceMs = strictInteger(100, 30_000).parse(environment.SIGVORA_TELEGRAPH_SHUTDOWN_GRACE_MS);
    return telegraphProductionRuntimeConfigSchema.parse({
      transport,
      execution: { workerCount, queueLimit, analysisTimeoutMs, shutdownGraceMs },
    });
  } catch {
    throw new TelegraphProductionConfigError();
  }
}
