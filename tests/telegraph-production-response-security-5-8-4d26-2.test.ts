import type { OutgoingHttpHeaders } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TELEGRAPH_HTTP_BODY_LIMIT_BYTES } from '../src/telegraph/http-config.js';
import type { TelegraphHttpResponse } from '../src/telegraph/http.js';
import { TELEGRAPH_PRODUCTION_HEADER } from '../src/telegraph/production-config.js';
import { buildTelegraphProductionApp } from '../src/telegraph/production-server.js';

const apiKey = 'TEST_D26_2_PRODUCTION_KEY_UNIQUE';
const config = { host: '127.0.0.1', port: 49_195, apiKey } as const;
const authorized = { [TELEGRAPH_PRODUCTION_HEADER]: apiKey };
const apps: Array<ReturnType<typeof buildTelegraphProductionApp>> = [];
const response: TelegraphHttpResponse = {
  kind: 'ANALYSIS_WITH_DECISION', label: 'insufficient_evidence', confidence: 0.4,
  analysis: { result: { status: 'INSUFFICIENT', degraded: false, verdict: 'insufficient_evidence', confidence: 0.4, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'LOW', reasonCodes: ['SYNTHETIC'], evidenceSummary: [], uncertainty: [], reviewRecommended: false, recommendedActions: [], degradationReasons: [], versions: { telegraphAdapter: '5.8.4D.17', runtimeContract: 'synthetic', extractionBoundary: 'synthetic', handoffBoundary: 'synthetic', fusionPolicyBaseline: 'synthetic' } } },
};

const app = (execute = vi.fn(async () => response), ready = true) => {
  const instance = buildTelegraphProductionApp(config, { execute, isReady: () => ready });
  apps.push(instance);
  return { instance, execute };
};

const expectSecurityHeaders = (headers: OutgoingHttpHeaders) => {
  expect(headers['cache-control']).toBe('no-store');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['access-control-allow-origin']).toBeUndefined();
  expect(headers['access-control-allow-credentials']).toBeUndefined();
  expect(headers['content-encoding']).toBeUndefined();
};

afterEach(async () => { await Promise.all(apps.splice(0).map((instance) => instance.close())); vi.restoreAllMocks(); });

describe('Phase 5.8.4D.26.2 production response security', () => {
  it.each([['health', '/healthz', 200, { status: 'ok' }], ['ready', '/readyz', 200, { status: 'ready' }]])('decorates the %s probe without changing its body', async (_name, url, status, body) => {
    const result = await app().instance.inject({ method: 'GET', url });
    expect(result.statusCode).toBe(status); expect(result.json()).toEqual(body); expectSecurityHeaders(result.headers);
  });

  it('decorates not-ready without changing its status or body', async () => {
    const result = await app(undefined, false).instance.inject({ method: 'GET', url: '/readyz' });
    expect(result.statusCode).toBe(503); expect(result.json()).toEqual({ status: 'not_ready' }); expectSecurityHeaders(result.headers);
  });

  it('preserves successful analytical response bytes while adding only response headers', async () => {
    const { instance, execute } = app();
    const result = await instance.inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Synthetic.' } } });
    expect(result.statusCode).toBe(200); expect(result.body).toBe(JSON.stringify(response)); expect(execute).toHaveBeenCalledOnce(); expectSecurityHeaders(result.headers);
  });

  it.each([['missing', {}], ['wrong', { [TELEGRAPH_PRODUCTION_HEADER]: 'TEST_D26_2_WRONG_KEY_UNIQUE' }]])('decorates %s authentication failure without admission', async (_name, headers) => {
    const { instance, execute } = app(); const result = await instance.inject({ method: 'POST', url: '/analyze', headers, payload: { input: { content: 'TEST_D26_2_SECRET_BODY_UNIQUE' } } });
    expect(result.statusCode).toBe(401); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(result.headers); expect(result.body).not.toMatch(/TEST_D26_2_(?:PRODUCTION_KEY|WRONG_KEY|SECRET_BODY)/);
  });

  it.each([
    ['malformed JSON', '{', 'application/json', 400],
    ['strict-invalid envelope', JSON.stringify({ input: { content: 'Synthetic.', paymentStatus: 'TEST_D26_2_PAYMENT_UNIQUE' } }), 'application/json', 400],
    ['unsupported media', 'TEST_D26_2_MEDIA_UNIQUE', 'text/plain', 415],
    ['oversized body', JSON.stringify({ input: { content: 'x'.repeat(TELEGRAPH_HTTP_BODY_LIMIT_BYTES) } }), 'application/json', 413],
  ])('decorates %s while preserving early rejection', async (_name, payload, contentType, status) => {
    const { instance, execute } = app(); const result = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': contentType }, payload });
    expect(result.statusCode).toBe(status); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(result.headers); expect(result.body).not.toMatch(/TEST_D26_2_(?:PAYMENT|MEDIA)/);
  });

  it.each([
    ['queue rejection', Object.assign(new Error('synthetic'), { code: 'RATE_LIMITED' }), 429],
    ['worker failure', new Error('C:\\private\\source.ts /srv/private TEST_D26_2_STACK_UNIQUE'), 500],
    ['worker timeout', Object.assign(new Error('synthetic'), { code: 'TIMEOUT' }), 503],
  ])('decorates %s without changing transport status', async (_name, error, status) => {
    const execute = vi.fn(async () => { throw error; }); const result = await app(execute).instance.inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Synthetic.' } } });
    expect(result.statusCode).toBe(status); expectSecurityHeaders(result.headers); expect(result.body).not.toMatch(/private|source\.ts|TEST_D26_2_STACK|stack/i);
  });

  it.each([['unknown route', 'GET', '/unknown-d26-2'], ['unsupported method', 'GET', '/analyze']] as const)('decorates bounded %s without replacing Fastify routing', async (_name, method, url) => {
    const result = await app().instance.inject({ method, url });
    expect(result.statusCode).toBe(404); expectSecurityHeaders(result.headers); expect(result.body).not.toMatch(/stack|node_modules|[A-Z]:\\|\/srv\//i);
  });
});
