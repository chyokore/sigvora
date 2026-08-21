export const RUNTIME_V2_HTTP_DEFAULTS = Object.freeze({
  bodyLimitBytes: 128 * 1024,
  maxConcurrency: 2,
  deadlineMs: 2_000,
});

/**
 * Private-loopback resource semantics for the current deterministic runtime.
 * Analysis runs synchronously on the main Node event loop: simultaneous socket
 * arrivals queue callbacks and do not execute CPU analysis in parallel. The
 * route's active guard is enforceable only for an injected runner that returns
 * a genuinely pending Promise. It is not CPU-concurrency protection for the
 * default runner. Deadline handling classifies elapsed time after execution;
 * it does not interrupt or cancel synchronous work.
 */
export const RUNTIME_V2_PRIVATE_RESOURCE_CONTRACT = Object.freeze({
  exposure: 'development_loopback_only',
  execution: 'synchronous_main_event_loop',
  simultaneousArrivalBehavior: 'callbacks_queue',
  activeGuardScope: 'genuinely_pending_async_runner_only',
  synchronousHttp429Required: false,
  deadlineSemantics: 'post_execution_elapsed_classification',
  hardCancellation: false,
  currentControls: ['default_off', 'development_only', 'loopback_only', 'body_limit', 'private_bounded_usage', 'safe_logging'] as const,
  futureIsolationRequiredBefore: ['overlapping_telegraph_execution', 'multi_client_private_preview', 'public_http'] as const,
  futureIsolationCandidates: ['bounded_worker_pool', 'bounded_child_process_pool', 'queue_and_admission_limits', 'transport_timeouts', 'deployment_limits'] as const,
});

export interface RuntimeV2HttpConfig {
  runtimeV2Enabled: boolean;
  bodyLimitBytes: number;
  maxConcurrency: number;
  deadlineMs: number;
}

export class RuntimeV2StartupConfigError extends Error {
  readonly code = 'SIGVORA_STARTUP_CONFIG_ERROR';
  readonly subsystem = 'runtime_v2_http';

  constructor(internalMessage: string) {
    super(internalMessage);
    this.name = 'RuntimeV2StartupConfigError';
  }
}

function parseBoolean(value: string | undefined): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new RuntimeV2StartupConfigError('SIGVORA_ENABLE_RUNTIME_V2 must be exactly "true" or "false".');
}

function parseBoundedInteger(value: string | undefined, name: string, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new RuntimeV2StartupConfigError(`${name} must be an integer between ${minimum} and ${maximum}.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new RuntimeV2StartupConfigError(`${name} must be an integer between ${minimum} and ${maximum}.`);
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
    throw new RuntimeV2StartupConfigError('Runtime V2 HTTP may only be enabled in development on an explicit loopback host.');
  }
}
