import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleTelegraphMinerRequest } from '../src/telegraph/miner-handler.js';
import { projectFraudDetectionSignals } from '../src/telegraph/fraud-detection-signal-projection.js';
import { TELEGRAPH_PRODUCTION_HEADER } from '../src/telegraph/production-config.js';
import type { TelegraphAdapterResponse } from '../src/telegraph/contracts.js';
import { loadTelegraphProductionRuntimeConfig } from '../src/telegraph/production-runtime-config.js';
import { buildTelegraphProductionApp } from '../src/telegraph/production-server.js';
import {
  createTelegraphProductionWorkerPool,
  TELEGRAPH_PRODUCTION_TIMEOUT_SEMANTICS,
  TelegraphProductionExecutionError,
  type TelegraphWorkerLike,
} from '../src/telegraph/production-worker-pool.js';
import type { TelegraphWorkerRequest } from '../src/telegraph/production-worker-contract.js';
import type { TelegraphProductionEvent } from '../src/telegraph/production-observability.js';

const apiKey = 'D24_TEST_AUTH_MARKER_123456';
const transport = { host: '127.0.0.1', port: 49_192, apiKey } as const;
const poolConfig = { workerCount: 1, queueLimit: 1, analysisTimeoutMs: 100, shutdownGraceMs: 100 } as const;
const request = (content = 'Hello, we can continue tomorrow.', requestId?: string) => ({
  ...(requestId === undefined ? {} : { transport: { requestId } }), input: { content },
});
const direct = (value: ReturnType<typeof request>) => {
  const result = handleTelegraphMinerRequest(value, { authMode: 'none', authorize: () => 'AUTHORIZED', admit: () => 'ADMITTED' });
  return result.kind === 'TRANSPORT_FAILURE' ? result.failure : projectFraudDetectionSignals(result);
};
const directFromAnalysis = (analysis: TelegraphAdapterResponse) => {
  const result = handleTelegraphMinerRequest(request('Synthetic.'), { authMode: 'none', authorize: () => 'AUTHORIZED', admit: () => 'ADMITTED', analyze: () => analysis });
  return result.kind === 'TRANSPORT_FAILURE' ? result.failure : projectFraudDetectionSignals(result);
};

class FakeWorker extends EventEmitter implements TelegraphWorkerLike {
  readonly isOnline: boolean = true;
  readonly posted: unknown[] = [];
  terminated = 0;
  postMessage(value: unknown): void { this.posted.push(value); }
  async terminate(): Promise<number> { this.terminated += 1; this.emit('exit', 1); return 1; }
  respond(response = direct(request())): void {
    const sent = this.posted.at(-1) as TelegraphWorkerRequest;
    this.emit('message', { kind: 'RESULT', jobId: sent.jobId, response });
  }
  malformed(): void { this.emit('message', { kind: 'RESULT', jobId: 'job-999', response: { unsafe: true } }); }
  crash(marker = 'C:\\private\\source.ts /srv/private STACK TEST_SEED_MARKER'): void { this.emit('error', new Error(marker)); }
}
class OfflineFakeWorker extends FakeWorker {
  override readonly isOnline: boolean = false;
  online(): void { this.emit('online'); }
}

const resources: Array<{ close(): Promise<void> }> = [];
afterEach(async () => { await Promise.all(resources.splice(0).map((resource) => resource.close())); vi.restoreAllMocks(); });

describe('Phase 5.8.4D.24 strict runtime configuration', () => {
  const environment = {
    SIGVORA_TELEGRAPH_PRODUCTION_HOST: transport.host,
    SIGVORA_TELEGRAPH_PRODUCTION_PORT: String(transport.port),
    SIGVORA_TELEGRAPH_API_KEY: apiKey,
    SIGVORA_TELEGRAPH_WORKER_COUNT: '2',
    SIGVORA_TELEGRAPH_QUEUE_LIMIT: '4',
    SIGVORA_TELEGRAPH_ANALYSIS_TIMEOUT_MS: '1000',
    SIGVORA_TELEGRAPH_SHUTDOWN_GRACE_MS: '500',
  };
  it('requires and parses only dedicated bounded execution values', () => expect(loadTelegraphProductionRuntimeConfig({ ...environment, WORKER_COUNT: '99', QUEUE_LIMIT: '99' })).toEqual({ transport, execution: { workerCount: 2, queueLimit: 4, analysisTimeoutMs: 1000, shutdownGraceMs: 500 } }));
  it.each(['SIGVORA_TELEGRAPH_WORKER_COUNT', 'SIGVORA_TELEGRAPH_QUEUE_LIMIT', 'SIGVORA_TELEGRAPH_ANALYSIS_TIMEOUT_MS', 'SIGVORA_TELEGRAPH_SHUTDOWN_GRACE_MS'] as const)('fails closed when %s is missing', (key) => { const value: Record<string, string | undefined> = { ...environment }; delete value[key]; expect(() => loadTelegraphProductionRuntimeConfig(value)).toThrowError('SIGVORA_TELEGRAPH_PRODUCTION_CONFIG_ERROR'); });
  it.each([
    ['SIGVORA_TELEGRAPH_WORKER_COUNT', '0'], ['SIGVORA_TELEGRAPH_WORKER_COUNT', '5'], ['SIGVORA_TELEGRAPH_WORKER_COUNT', '1.5'],
    ['SIGVORA_TELEGRAPH_QUEUE_LIMIT', '-1'], ['SIGVORA_TELEGRAPH_QUEUE_LIMIT', '65'],
    ['SIGVORA_TELEGRAPH_ANALYSIS_TIMEOUT_MS', '99'], ['SIGVORA_TELEGRAPH_ANALYSIS_TIMEOUT_MS', '120001'],
    ['SIGVORA_TELEGRAPH_SHUTDOWN_GRACE_MS', '99'], ['SIGVORA_TELEGRAPH_SHUTDOWN_GRACE_MS', '30001'],
  ])('rejects invalid bounded setting %s=%s', (key, value) => expect(() => loadTelegraphProductionRuntimeConfig({ ...environment, [key]: value })).toThrowError('SIGVORA_TELEGRAPH_PRODUCTION_CONFIG_ERROR'));
});

describe('Phase 5.8.4D.24 bounded FIFO admission', () => {
  it('caps active work, preserves FIFO, rejects overflow, and never starts rejected work', async () => {
    const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const first = pool.execute(request('first')); const second = pool.execute(request('second'));
    await expect(pool.execute(request('rejected'))).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(pool.activeCount).toBe(1); expect(pool.queuedCount).toBe(1); expect(pool.admissionCount).toBe(2); expect(workers[0]?.posted).toHaveLength(1);
    expect(JSON.stringify(workers[0]?.posted)).not.toContain(apiKey);
    workers[0]!.respond(); await first; expect((workers[0]!.posted[1] as TelegraphWorkerRequest).request.input.content).toBe('second');
    workers[0]!.respond(); await second; expect(pool.activeCount).toBe(0); expect(pool.queuedCount).toBe(0);
  });
  it('supports a zero-length queue and bounded configured concurrency', async () => {
    const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool({ ...poolConfig, workerCount: 2, queueLimit: 0 }, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const first = pool.execute(request('one')); const second = pool.execute(request('two'));
    await expect(pool.execute(request('three'))).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(pool.activeCount).toBe(2); workers[0]!.respond(); workers[1]!.respond(); await Promise.all([first, second]);
  });
});

describe('Phase 5.8.4D.24 timeout, crash, replacement, and message isolation', () => {
  it('hard-terminates an overdue worker, replaces it, and does not retry the job', async () => {
    vi.useFakeTimers(); const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const overdue = pool.execute(request('overdue')).catch((error: unknown) => error); await vi.advanceTimersByTimeAsync(101);
    await expect(overdue).resolves.toMatchObject({ code: 'TIMEOUT' }); expect(workers[0]?.terminated).toBe(1); expect(workers).toHaveLength(2); expect(workers[0]?.posted).toHaveLength(1);
    const next = pool.execute(request('next')); workers[1]!.respond(); await expect(next).resolves.toEqual(direct(request())); vi.useRealTimers();
  });
  it('bounds queue wait separately from active execution', async () => {
    vi.useFakeTimers(); const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const running = pool.execute(request('running')).catch((error: unknown) => error); const queued = pool.execute(request('queued')).catch((error: unknown) => error); await vi.advanceTimersByTimeAsync(101);
    await expect(running).resolves.toMatchObject({ code: 'TIMEOUT' }); expect(workers[1]?.posted).toHaveLength(1); await vi.advanceTimersByTimeAsync(101);
    await expect(queued).resolves.toMatchObject({ code: 'TIMEOUT' }); expect(TELEGRAPH_PRODUCTION_TIMEOUT_SEMANTICS).toMatch(/separately/); vi.useRealTimers();
  });
  it('sanitizes a crash, replaces capacity, and remains usable', async () => {
    const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const failed = pool.execute(request('crash')); workers[0]!.crash(); await expect(failed).rejects.toEqual(new TelegraphProductionExecutionError('INTERNAL'));
    expect(pool.isReady()).toBe(true); const next = pool.execute(request('next')); workers[1]!.respond(); await expect(next).resolves.toEqual(direct(request()));
  });
  it('reports not-ready while replacement capacity is not yet online', async () => {
    const first = new FakeWorker(); const replacement = new OfflineFakeWorker(); let created = 0;
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => created++ === 0 ? first : replacement }); resources.push(pool);
    const failed = pool.execute(request()).catch((error: unknown) => error); first.crash(); await failed;
    expect(pool.isReady()).toBe(false); replacement.online(); expect(pool.isReady()).toBe(true);
  });
  it('rejects malformed or stale worker output and never resolves a newer job', async () => {
    const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const failed = pool.execute(request()); workers[0]!.malformed(); await expect(failed).rejects.toMatchObject({ code: 'INTERNAL' }); expect(workers).toHaveLength(2);
  });
});

describe('Phase 5.8.4D.24 shutdown and readiness', () => {
  it('closes admission, rejects queued work, terminates overdue active work, and becomes not ready', async () => {
    vi.useFakeTimers(); const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool({ ...poolConfig, analysisTimeoutMs: 1_000 }, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } });
    const active = pool.execute(request('active')).catch((error: unknown) => error); const queued = pool.execute(request('queued')).catch((error: unknown) => error); const closing = pool.close();
    expect(pool.isReady()).toBe(false); await expect(queued).resolves.toMatchObject({ code: 'SHUTDOWN' }); await vi.advanceTimersByTimeAsync(101); await closing;
    await expect(active).resolves.toMatchObject({ code: 'SHUTDOWN' }); expect(workers.every((worker) => worker.terminated === 1)).toBe(true); await expect(pool.execute(request())).rejects.toMatchObject({ code: 'SHUTDOWN' }); vi.useRealTimers();
  });
});

describe('Phase 5.8.4D.24 production HTTP ordering and bounded failures', () => {
  it('keeps unauthorized and malformed requests outside admission', async () => {
    const execute = vi.fn(async () => direct(request())); const app = buildTelegraphProductionApp(transport, { execute, isReady: () => true }); resources.push(app);
    expect((await app.inject({ method: 'POST', url: '/analyze', payload: request() })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/analyze', headers: { [TELEGRAPH_PRODUCTION_HEADER]: apiKey }, payload: { invalid: true } })).statusCode).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
  it('routes valid authenticated work only through the asynchronous execution boundary', async () => {
    const invokeHandler = vi.fn(handleTelegraphMinerRequest); const execute = vi.fn(async () => direct(request()));
    const app = buildTelegraphProductionApp(transport, { http: { invokeHandler }, execute }); resources.push(app);
    const response = await app.inject({ method: 'POST', url: '/analyze', headers: { [TELEGRAPH_PRODUCTION_HEADER]: apiKey }, payload: request() });
    expect(response.statusCode).toBe(200); expect(execute).toHaveBeenCalledOnce(); expect(invokeHandler).not.toHaveBeenCalled();
  });
  it.each(['x'.repeat(32_769), '😀'.repeat(9_000)])('rejects oversized authenticated input before admission', async (content) => {
    const execute = vi.fn(async () => direct(request())); const app = buildTelegraphProductionApp(transport, { execute }); resources.push(app);
    const response = await app.inject({ method: 'POST', url: '/analyze', headers: { [TELEGRAPH_PRODUCTION_HEADER]: apiKey }, payload: request(content) });
    expect(response.statusCode).toBe(413); expect(execute).not.toHaveBeenCalled();
  });
  it('maps saturation and timeout without changing analytical failures', async () => {
    for (const [code, status] of [['RATE_LIMITED', 429], ['TIMEOUT', 503], ['INTERNAL', 500]] as const) {
      const app = buildTelegraphProductionApp(transport, { execute: async () => { throw new TelegraphProductionExecutionError(code); } }); resources.push(app);
      const response = await app.inject({ method: 'POST', url: '/analyze', headers: { [TELEGRAPH_PRODUCTION_HEADER]: apiKey }, payload: request() });
      expect(response.statusCode).toBe(status); expect(response.json()).toMatchObject({ status: 'TRANSPORT_FAILURE' }); if (status === 429) expect(response.headers['retry-after']).toBe('1');
    }
  });
  it('ties readiness to execution health while preserving fixed liveness', async () => {
    let ready = true; const app = buildTelegraphProductionApp(transport, { execute: async () => direct(request()), isReady: () => ready }); resources.push(app);
    expect((await app.inject({ method: 'GET', url: '/healthz' })).json()).toEqual({ status: 'ok' }); expect((await app.inject({ method: 'GET', url: '/readyz' })).json()).toEqual({ status: 'ready' });
    ready = false; const response = await app.inject({ method: 'GET', url: '/readyz' }); expect(response.statusCode).toBe(503); expect(response.json()).toEqual({ status: 'not_ready' });
  });
});

describe('Phase 5.8.4D.24 observability, isolation, and real analytical preservation', () => {
  it('emits allowlisted data without client IDs, content, secrets, paths, stacks, or evidence', async () => {
    const events: TelegraphProductionEvent[] = []; const workers: FakeWorker[] = [];
    const pool = createTelegraphProductionWorkerPool(poolConfig, { observe: (event) => events.push(event as TelegraphProductionEvent), workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } }); resources.push(pool);
    const marker = 'C:\\private\\source.ts /srv/private sk-fictional SEED PHRASE EVIDENCE_GRAPH'; const result = pool.execute(request(marker, 'CLIENT_MARKER')); workers[0]!.respond(); await result;
    const rendered = JSON.stringify(events); expect(rendered).not.toMatch(/CLIENT_MARKER|private|source\.ts|sk-fictional|SEED PHRASE|EVIDENCE_GRAPH|Hello/i); expect(rendered).toMatch(/request-1/);
  });
  it('keeps the worker entry free of production secret and external capabilities', () => {
    const source = readFileSync('src/telegraph/production-worker.ts', 'utf8');
    expect(source).not.toMatch(/SIGVORA_TELEGRAPH_API_KEY|process\.env|workerData|OpenAI|providers?\/|fetch\s*\(|https?\.request|WebSocket|\bRPC\b|wallet|signTransaction|x402|ERC-8183|register|deploy/i);
    expect(source).toMatch(/handleTelegraphMinerRequest/); expect(source).toMatch(/projectFraudDetectionSignals/);
  });
  it('preserves real built-worker analytical bytes deterministically', async () => {
    const entry = new URL('../dist/src/telegraph/production-worker.js', import.meta.url);
    const pool = createTelegraphProductionWorkerPool({ ...poolConfig, analysisTimeoutMs: 5_000 }, { workerFactory: () => new Worker(entry, { env: {} }) }); resources.push(pool);
    const expected = direct(request());
    await expect(pool.execute(request())).resolves.toEqual(expected);
    await expect(pool.execute(request())).resolves.toEqual(expected);
  });
  it('preserves all frozen public analytical state shapes through the execution boundary', async () => {
    const common = { evidenceSummary: ['synthetic'], uncertainty: [], reviewRecommended: false, recommendedActions: ['verify_independently'] as Array<'verify_independently'>, degradationReasons: [], versions: { telegraphAdapter: '5.8.4D.17' as const, runtimeContract: 'synthetic', extractionBoundary: 'synthetic', handoffBoundary: 'synthetic', fusionPolicyBaseline: 'synthetic' } };
    const states: TelegraphAdapterResponse[] = [
      { status: 'SUCCESS', degraded: false, verdict: 'fraud', confidence: 0.9, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'STRONG', reasonCodes: ['SUCCESS'], ...common },
      { status: 'INSUFFICIENT', degraded: false, verdict: 'insufficient_evidence', confidence: 0.4, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'LOW', reasonCodes: ['INSUFFICIENT'], ...common },
      { status: 'DEGRADED', degraded: true, verdict: 'suspicious', confidence: 0.6, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'MODERATE', reasonCodes: ['DEGRADED'], ...common, degradationReasons: ['MATERIAL_UNCERTAINTY'] },
      { status: 'DEGRADED', degraded: true, reasonCodes: ['MATERIAL_UNCERTAINTY'], ...common, degradationReasons: ['MATERIAL_UNCERTAINTY'] },
      { status: 'FAILURE', degraded: false, reasonCodes: ['INVALID_INPUT'], evidenceSummary: [], uncertainty: [], reviewRecommended: true, recommendedActions: [], degradationReasons: [], versions: common.versions, safeFailure: { code: 'INVALID_INPUT', message: 'The request could not be analyzed.' } },
    ];
    for (const state of states) {
      const workers: FakeWorker[] = []; const pool = createTelegraphProductionWorkerPool(poolConfig, { workerFactory: () => { const value = new FakeWorker(); workers.push(value); return value; } });
      const expected = directFromAnalysis(state); const result = pool.execute(request()); workers[0]!.respond(expected); await expect(result).resolves.toEqual(expected); await pool.close();
    }
  });
});
