export const RUNTIME_V2_HTTP_DEFAULTS = Object.freeze({
  bodyLimitBytes: 128 * 1024,
  maxConcurrency: 2,
  deadlineMs: 2_000,
});

export interface RuntimeV2HttpConfig {
  runtimeV2Enabled: boolean;
  bodyLimitBytes: number;
  maxConcurrency: number;
  deadlineMs: number;
}

function parseBoolean(value: string | undefined): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new Error('SIGVORA_ENABLE_RUNTIME_V2 must be exactly "true" or "false".');
}

function parseBoundedInteger(value: string | undefined, name: string, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

export function loadRuntimeV2HttpConfig(environment: NodeJS.ProcessEnv): RuntimeV2HttpConfig {
  return {
    runtimeV2Enabled: parseBoolean(environment.SIGVORA_ENABLE_RUNTIME_V2),
    bodyLimitBytes: RUNTIME_V2_HTTP_DEFAULTS.bodyLimitBytes,
    maxConcurrency: parseBoundedInteger(environment.SIGVORA_RUNTIME_V2_MAX_CONCURRENCY, 'SIGVORA_RUNTIME_V2_MAX_CONCURRENCY', RUNTIME_V2_HTTP_DEFAULTS.maxConcurrency, 1, 16),
    deadlineMs: parseBoundedInteger(environment.SIGVORA_RUNTIME_V2_DEADLINE_MS, 'SIGVORA_RUNTIME_V2_DEADLINE_MS', RUNTIME_V2_HTTP_DEFAULTS.deadlineMs, 100, 30_000),
  };
}

export function assertRuntimeV2DevelopmentAccess(config: RuntimeV2HttpConfig, environment: NodeJS.ProcessEnv, host: string): void {
  if (!config.runtimeV2Enabled) return;
  const loopbackHosts = new Set(['127.0.0.1', '::1', 'localhost']);
  if (environment.NODE_ENV !== 'development' || !loopbackHosts.has(host.toLowerCase())) {
    throw new Error('Runtime V2 HTTP may only be enabled in development on an explicit loopback host.');
  }
}
