import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import {
  assertRuntimeV2DevelopmentAccess,
  loadRuntimeV2HttpConfig,
  RUNTIME_V2_HTTP_DEFAULTS,
  RuntimeV2StartupConfigError,
} from '../src/runtime-v2/http-config.js';
import { safeSerializeFrameworkError } from '../src/runtime-v2/http-safe-logger.js';
import { handleStartupFailure, safeStartupFailure } from '../src/startup.js';

const forbidden = /C:\\Users\\|\/home\/|file:\/\/|node_modules|\.ts:\d|\.js:\d|\bat\s|FAKE-SEED|FAKE_API_KEY|Authorization|Cookie|uncontrolled startup|\bmaybe\b|\bseventeen\b/i;
// Combined-suite contention raised observed built-child startup from ~2-4s to
// 6.3s. Keep the child watchdog at 10s so a hang is terminated, and give
// Vitest 15s so that watchdog and its cleanup can complete before test timeout.
const CHILD_WATCHDOG_MS = 10_000;
const CHILD_TEST_TIMEOUT_MS = 15_000;
const apps: ReturnType<typeof buildApp>[] = [];
beforeAll(() => {
  const build = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { cwd: process.cwd(), encoding: 'utf8', timeout: 120_000 });
  expect(build.status, `${build.stdout}\n${build.stderr}`).toBe(0);
}, 120_000);
afterAll(async () => { await Promise.all(apps.map((app) => app.close())); });

function child(environment: Record<string, string>) {
  const result = spawnSync(process.execPath, ['dist/src/server.js'], {
    cwd: process.cwd(), encoding: 'utf8', timeout: CHILD_WATCHDOG_MS,
    env: { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '31979', OPENAI_API_KEY: '', ...environment },
  });
  return { status: result.status, signal: result.signal, error: result.error, stdout: result.stdout, stderr: result.stderr };
}

function expectSafeChild(result: ReturnType<typeof child>) {
  expect(result.status).toBe(1);
  expect(result.signal).toBeNull();
  expect(result.error).toBeUndefined();
  expect(result.stdout).not.toMatch(/Server listening/);
  expect(result.stderr).toContain('SIGVORA_STARTUP_CONFIG_ERROR');
  expect(result.stderr).toContain('Runtime V2 startup configuration is invalid.');
  expect(result.stderr).not.toMatch(forbidden);
  expect(result.stderr.trim().split(/\r?\n/)).toHaveLength(1);
}

describe('Phase 5.8.4D.15.9 typed configuration boundary', () => {
  it('accepts literal false configuration', () => expect(loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'false' }).runtimeV2Enabled).toBe(false));
  it('accepts literal true configuration', () => expect(loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'true' }).runtimeV2Enabled).toBe(true));
  it('throws a typed error for an invalid boolean', () => expect(() => loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'maybe' })).toThrow(RuntimeV2StartupConfigError));
  it('throws a typed error for an unsafe host', () => expect(() => assertRuntimeV2DevelopmentAccess(loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'true' }), { NODE_ENV: 'development' }, '0.0.0.0')).toThrow(RuntimeV2StartupConfigError));
  it('throws a typed error for invalid concurrency', () => expect(() => loadRuntimeV2HttpConfig({ SIGVORA_RUNTIME_V2_MAX_CONCURRENCY: 'seventeen' })).toThrow(RuntimeV2StartupConfigError));
  it('throws a typed error for invalid deadline', () => expect(() => loadRuntimeV2HttpConfig({ SIGVORA_RUNTIME_V2_DEADLINE_MS: '99' })).toThrow(RuntimeV2StartupConfigError));
});

describe.sequential('Phase 5.8.4D.15.9 child-process fail-closed behavior', () => {
  it('sanitizes invalid boolean startup', () => expectSafeChild(child({ SIGVORA_ENABLE_RUNTIME_V2: 'maybe' })), CHILD_TEST_TIMEOUT_MS);
  it('refuses an unsafe host before bind with safe output', () => expectSafeChild(child({ SIGVORA_ENABLE_RUNTIME_V2: 'true', HOST: '0.0.0.0' })), CHILD_TEST_TIMEOUT_MS);
  it('sanitizes invalid concurrency startup', () => expectSafeChild(child({ SIGVORA_ENABLE_RUNTIME_V2: 'false', SIGVORA_RUNTIME_V2_MAX_CONCURRENCY: 'seventeen' })), CHILD_TEST_TIMEOUT_MS);
  it('sanitizes invalid deadline startup', () => expectSafeChild(child({ SIGVORA_ENABLE_RUNTIME_V2: 'false', SIGVORA_RUNTIME_V2_DEADLINE_MS: '99' })), CHILD_TEST_TIMEOUT_MS);
});

describe('Phase 5.8.4D.15.9 bounded failure output', () => {
  it('formats known errors with safe categorized metadata', () => expect(safeStartupFailure(new RuntimeV2StartupConfigError('internal detail'))).toEqual({ code: 'SIGVORA_STARTUP_CONFIG_ERROR', message: 'Runtime V2 startup configuration is invalid.', subsystem: 'runtime_v2_http' }));
  it('formats unknown errors with only a static internal category', () => {
    const cause = new Error('/home/example/private/file.js:12 FAKE_API_KEY Cookie');
    const error = new Error('uncontrolled startup C:\\Users\\Example\\secret.ts:99 Authorization', { cause });
    error.stack = 'Error: uncontrolled startup\n at fake (C:\\Users\\Example\\secret.ts:99)';
    expect(safeStartupFailure(error)).toEqual({ code: 'SIGVORA_STARTUP_INTERNAL_ERROR', message: 'Sigvora failed to start.' });
  });
  it('writes one bounded line and sets exit code 1 for unknown failures', () => {
    const lines: string[] = []; let exitCode = 0;
    handleStartupFailure(new Error('uncontrolled startup /home/example/private/file.js:12 FAKE-SEED'), { write: (line) => lines.push(line), setExitCode: (code) => { exitCode = code; } });
    expect(exitCode).toBe(1); expect(lines).toHaveLength(1); expect(lines[0]).toContain('SIGVORA_STARTUP_INTERNAL_ERROR'); expect(lines[0]).not.toMatch(forbidden);
  });
});

describe('Phase 5.8.4D.15.9 preservation', () => {
  it('keeps successful disabled and enabled loopback access semantics', () => {
    expect(() => assertRuntimeV2DevelopmentAccess(loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'false' }), {}, '0.0.0.0')).not.toThrow();
    expect(() => assertRuntimeV2DevelopmentAccess(loadRuntimeV2HttpConfig({ SIGVORA_ENABLE_RUNTIME_V2: 'true' }), { NODE_ENV: 'development' }, '127.0.0.1')).not.toThrow();
  });
  it('preserves V1 offline API behavior', async () => {
    const app = buildApp({ allowEnvironmentProvider: false }); apps.push(app);
    const response = await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'Hello' } });
    expect(response.statusCode).toBe(200); expect(response.json().metadata.analysis_mode).toBe('deterministic');
  });
  it('leaves the D.15.6 safe Error serializer unchanged', () => expect(safeSerializeFrameworkError(new Error('secret'))).toEqual({ type: 'framework_error', code: 'framework_request_error', retryable: false }));
  it('leaves body-limit defaults unchanged', () => expect(RUNTIME_V2_HTTP_DEFAULTS.bodyLimitBytes).toBe(128 * 1024));
  it('does not introduce request-ID changes', () => {
    const appSource = readFileSync('src/app.ts', 'utf8');
    const routeSource = readFileSync('src/routes/v2-fraud.ts', 'utf8');
    expect(appSource).not.toMatch(/reply\.header\(['"]x-request-id/);
    expect(routeSource.match(/reply\.header\('x-request-id'/g)).toHaveLength(2);
  });
  it('does not introduce body draining or parser overrides', () => {
    const sources = `${readFileSync('src/app.ts', 'utf8')}\n${readFileSync('src/routes/v2-fraud.ts', 'utf8')}`;
    expect(sources).not.toMatch(/addContentTypeParser|request\.raw\.resume|drain/i);
  });
  it('protects every fallible server setup step inside bootstrap', () => {
    const source = readFileSync('src/server.ts', 'utf8');
    const bootstrapBody = source.slice(source.indexOf('export async function bootstrap'));
    expect(bootstrapBody.indexOf('loadRuntimeV2HttpConfig')).toBeGreaterThan(0);
    expect(source).toContain('void bootstrap().catch(handleStartupFailure)');
  });
});
