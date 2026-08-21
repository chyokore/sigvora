import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import {
  safeSerializeFrameworkError,
} from '../src/runtime-v2/http-safe-logger.js';
import {
  assertRuntimeV2DevelopmentAccess,
  RUNTIME_V2_HTTP_DEFAULTS,
  RUNTIME_V2_PRIVATE_RESOURCE_CONTRACT,
} from '../src/runtime-v2/http-config.js';
import { runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';
import type { RuntimeV2Result } from '../src/runtime-v2/contracts.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

const forbidden = /C:\\Users\\Example|\/home\/example|secret\.ts:99|file\.js:12|FAKE-SEED-PHRASE-MARKER|FAKE_PRIVATE_KEY_MARKER|Authorization|Bearer fake-token|Cookie|fake-cookie|synthetic uncontrolled error|stack frame/i;
const dangerousError = () => {
  const cause = new Error('/home/example/private/file.js:12 FAKE_PRIVATE_KEY_MARKER Cookie: fake-cookie');
  const error = new Error('synthetic uncontrolled error C:\\Users\\Example\\secret.ts:99 FAKE-SEED-PHRASE-MARKER Authorization: Bearer fake-token', { cause });
  error.stack = `Error: synthetic uncontrolled error\n at fake (C:\\Users\\Example\\secret.ts:99)\n at fake (/home/example/private/file.js:12)`;
  return error;
};
const loggedApp = (runtimeV2Enabled = true) => {
  const lines: string[] = [];
  const instance = buildApp({ logger: { stream: { write: (line) => lines.push(line) } }, allowEnvironmentProvider: false, runtimeV2Enabled });
  apps.push(instance);
  return { instance, lines };
};
const postRaw = (app: FastifyInstance, payload: string, contentType = 'application/json') => app.inject({ method: 'POST', url: '/v2/fraud/analyze', payload, headers: { 'content-type': contentType, authorization: 'Bearer fake-token', cookie: 'fake-cookie' } });
const expectSafe = (lines: string[]) => expect(lines.join('\n')).not.toMatch(forbidden);

describe('Phase 5.8.4D.15.6 safe framework logging', () => {
  it('allowlists Error serialization and removes paths, stack, cause, messages, credentials, auth, and cookies', () => {
    const serialized = JSON.stringify(safeSerializeFrameworkError(dangerousError()));
    expect(serialized).toBe('{"type":"framework_error","code":"framework_request_error","retryable":false}');
    expect(serialized).not.toMatch(forbidden);
    expect(serialized).not.toMatch(/stack|cause|message/i);
  });

  it('uses the safe serializer in rendered Pino output', async () => {
    const { instance, lines } = loggedApp();
    instance.log.error({ err: dangerousError() }, 'bounded diagnostic');
    await instance.ready();
    expectSafe(lines);
    expect(lines.join('\n')).toContain('framework_request_error');
  });

  it.each([
    ['malformed POST', '{', 'application/json', 400],
    ['empty JSON POST', '', 'application/json', 400],
    ['unsupported media', 'FAKE-SEED-PHRASE-MARKER', 'text/plain', 415],
    ['oversized body', JSON.stringify({ content: 'x'.repeat(RUNTIME_V2_HTTP_DEFAULTS.bodyLimitBytes) }), 'application/json', 413],
    ['prototype poisoning', '{"content":"hello","__proto__":{"polluted":true}}', 'application/json', 400],
    ['constructor poisoning', '{"content":"hello","constructor":{"prototype":{"polluted":true}}}', 'application/json', 400],
    ['prototype property', '{"content":"hello","prototype":{"polluted":true}}', 'application/json', 400],
  ])('logs %s safely', async (_name, payload, contentType, status) => {
    const { instance, lines } = loggedApp();
    expect((await postRaw(instance, payload, contentType)).statusCode).toBe(status);
    expectSafe(lines);
  });

  it('logs empty JSON OPTIONS safely before route ownership', async () => {
    const { instance, lines } = loggedApp();
    const response = await instance.inject({ method: 'OPTIONS', url: '/v2/fraud/analyze', payload: '', headers: { 'content-type': 'application/json', authorization: 'Bearer fake-token', cookie: 'fake-cookie' } });
    expect(response.statusCode).toBe(400);
    expectSafe(lines);
    expect(lines.join('\n')).toContain('fst_err_ctp_empty_json_body');
  });

  it('logs invalid methods and disabled V2 not-found responses safely', async () => {
    const enabled = loggedApp();
    expect((await enabled.instance.inject({ method: 'PUT', url: '/v2/fraud/analyze' })).statusCode).toBe(404);
    expectSafe(enabled.lines);
    const disabled = loggedApp(false);
    expect((await disabled.instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content: 'FAKE-SEED-PHRASE-MARKER' } })).statusCode).toBe(404);
    expectSafe(disabled.lines);
  });

  it('logs an injected parser exception safely', async () => {
    const { instance, lines } = loggedApp();
    instance.addContentTypeParser('application/x-d15-safe', (_request, _payload, done) => done(dangerousError()));
    expect((await postRaw(instance, 'FAKE-SEED-PHRASE-MARKER', 'application/x-d15-safe')).statusCode).toBe(400);
    expectSafe(lines);
  });

  it('keeps synthetic internal route failures safe in logs and responses', async () => {
    const lines: string[] = [];
    const instance = buildApp({ logger: { stream: { write: (line) => lines.push(line) } }, runtimeV2Enabled: true, runtimeV2RouteOptions: { run: () => { throw dangerousError(); } } });
    apps.push(instance);
    const response = await instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content: 'hello' } });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toMatch(forbidden);
    expectSafe(lines);
  });
});

describe('Phase 5.8.4D.15.6 truthful private resource contract', () => {
  it('documents synchronous serial execution and private-loopback controls', () => {
    expect(RUNTIME_V2_PRIVATE_RESOURCE_CONTRACT).toMatchObject({
      execution: 'synchronous_main_event_loop', simultaneousArrivalBehavior: 'callbacks_queue',
      activeGuardScope: 'genuinely_pending_async_runner_only', synchronousHttp429Required: false,
      exposure: 'development_loopback_only', hardCancellation: false,
    });
  });

  it('preserves 429 capacity enforcement for a genuinely pending async runner', async () => {
    let release!: (result: RuntimeV2Result) => void;
    const pending = new Promise<RuntimeV2Result>((resolve) => { release = resolve; });
    const instance = buildApp({ runtimeV2Enabled: true, runtimeV2RouteOptions: { maxConcurrency: 1, run: () => pending } }); apps.push(instance);
    const first = instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content: 'first' } });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content: 'second' } });
    expect(second.statusCode).toBe(429); expect(second.headers['retry-after']).toBe('1');
    release(runOfflineRuntimeV2({ content: 'first', inputVersion: 'runtime-v2-text-input-v1', sourceSemantics: 'submitted_text_only' }));
    expect((await first).statusCode).toBe(200);
  });

  it('does not falsely claim 429 protection for sequential synchronous execution', async () => {
    const instance = buildApp({ runtimeV2Enabled: true, runtimeV2RouteOptions: { maxConcurrency: 1 } }); apps.push(instance);
    const statuses = [];
    for (const content of ['one', 'two', 'three']) statuses.push((await instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content } })).statusCode);
    expect(statuses).toEqual([200, 200, 200]);
  });

  it('classifies deadline only after completed work and makes no cancellation claim', async () => {
    let completed = false;
    const result = runOfflineRuntimeV2({ content: 'hello', inputVersion: 'runtime-v2-text-input-v1', sourceSemantics: 'submitted_text_only' });
    const instance = buildApp({ runtimeV2Enabled: true, runtimeV2RouteOptions: { deadlineMs: 1, run: async () => { await new Promise((resolve) => setTimeout(resolve, 5)); completed = true; return result; } } }); apps.push(instance);
    const response = await instance.inject({ method: 'POST', url: '/v2/fraud/analyze', payload: { content: 'hello' } });
    expect(response.statusCode).toBe(503); expect(completed).toBe(true);
    expect(response.body).not.toMatch(/cancel|interrupt|preempt/i);
    expect(RUNTIME_V2_PRIVATE_RESOURCE_CONTRACT.deadlineSemantics).toBe('post_execution_elapsed_classification');
  });

  it('preserves loopback/development gating', () => {
    const config = { runtimeV2Enabled: true, bodyLimitBytes: 1, maxConcurrency: 1, deadlineMs: 100 };
    expect(() => assertRuntimeV2DevelopmentAccess(config, { NODE_ENV: 'development' }, '127.0.0.1')).not.toThrow();
    expect(() => assertRuntimeV2DevelopmentAccess(config, { NODE_ENV: 'development' }, '0.0.0.0')).toThrow();
  });
});

describe('Phase 5.8.4D.15.6 response and analytical preservation', () => {
  it('retains V1 lifecycle logging and response shape', async () => {
    const { instance, lines } = loggedApp();
    const response = await instance.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'Hello' } });
    expect(response.statusCode).toBe(200); expect(response.json().metadata.analysis_mode).toBe('deterministic');
    expect(lines.join('\n')).toMatch(/incoming request|request completed/);
  });

  it('keeps the V2 response identical with logging enabled or disabled', async () => {
    const quiet = buildApp({ runtimeV2Enabled: true }); apps.push(quiet);
    const logged = loggedApp().instance;
    const payload = { content: 'Hello, this is an ordinary fictional message.' };
    const left = (await quiet.inject({ method: 'POST', url: '/v2/fraud/analyze', payload })).json();
    const right = (await logged.inject({ method: 'POST', url: '/v2/fraud/analyze', payload })).json();
    delete left.metadata.processingLatencyMs; delete right.metadata.processingLatencyMs;
    expect(right).toEqual(left);
  });
});
