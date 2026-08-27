import type { OutgoingHttpHeaders } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INPUT_LIMITS } from '../src/config.js';
import { TELEGRAPH_HTTP_BODY_LIMIT_BYTES } from '../src/telegraph/http-config.js';
import type { TelegraphHttpResponse } from '../src/telegraph/http.js';
import { TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE } from '../src/telegraph/on-chain-request-adapter.js';
import { TELEGRAPH_PRODUCTION_HEADER } from '../src/telegraph/production-config.js';
import { buildTelegraphProductionApp } from '../src/telegraph/production-server.js';

const apiKey = 'TEST_D29_2A_PRODUCTION_KEY_UNIQUE';
const config = { host: '127.0.0.1', port: 49_196, apiKey } as const;
const authorized = { [TELEGRAPH_PRODUCTION_HEADER]: apiKey };
const apps: Array<ReturnType<typeof buildTelegraphProductionApp>> = [];
const analyticalResponse: TelegraphHttpResponse = {
  kind: 'ANALYSIS_WITH_DECISION', label: 'insufficient_evidence', confidence: 0.4, reason: 'SYNTHETIC',
  analysis: { result: { status: 'INSUFFICIENT', degraded: false, verdict: 'insufficient_evidence', confidence: 0.4, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'LOW', reasonCodes: ['SYNTHETIC'], evidenceSummary: [], uncertainty: [], reviewRecommended: false, recommendedActions: [], degradationReasons: [], versions: { telegraphAdapter: '5.8.4D.17', runtimeContract: 'synthetic', extractionBoundary: 'synthetic', handoffBoundary: 'synthetic', fusionPolicyBaseline: 'synthetic' } } },
};

const app = (execute = vi.fn(async () => analyticalResponse), ready = true) => {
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

describe('Phase 5.8.4D.29.2A flat on-chain request adapter', () => {
  it('adapts a valid authenticated flat request into the canonical worker envelope', async () => {
    const { instance, execute } = app();
    const payload = { content: 'Synthetic.', url: 'https://example.invalid/item', context: 'Submitted context.' };
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload });
    expect(response.statusCode).toBe(200); expect(response.json()).toEqual(analyticalResponse);
    expect(execute).toHaveBeenCalledOnce(); expect(execute).toHaveBeenCalledWith({ input: payload });
  });

  it('preserves analytical equivalence between nested and flat routes', async () => {
    const { instance, execute } = app(); const input = { content: 'Equivalent synthetic input.', context: 'Context.' };
    const nested = await instance.inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input } });
    const flat = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload: input });
    expect(nested.statusCode).toBe(200); expect(flat.statusCode).toBe(200); expect(flat.body).toBe(nested.body);
    expect(execute.mock.calls).toEqual([[{ input }], [{ input }]]);
  });

  it.each([
    ['missing', {}],
    ['wrong', { [TELEGRAPH_PRODUCTION_HEADER]: 'TEST_D29_2A_WRONG_KEY_UNIQUE' }],
    ['bearer only', { authorization: `Bearer ${apiKey}` }],
    ['payment signature only', { 'payment-signature': apiKey }],
  ])('rejects %s authentication with zero worker execution', async (_name, headers) => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers, payload: { content: 'TEST_D29_2A_BODY_MARKER' } });
    expect(response.statusCode).toBe(401); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(response.headers);
    expect(response.body).not.toMatch(/TEST_D29_2A_(?:BODY_MARKER|PRODUCTION_KEY|WRONG_KEY)/);
  });

  it('rejects malformed JSON safely before execution', async () => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: { ...authorized, 'content-type': 'application/json' }, payload: '{TEST_D29_2A_MALFORMED' });
    expect(response.statusCode).toBe(400); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(response.headers);
    expect(response.body).not.toMatch(/TEST_D29_2A|SyntaxError|Unexpected token|JSON\.parse|stack|node_modules/i);
  });

  it.each(['text/plain', 'application/xml'])('rejects unsupported %s before execution', async (contentType) => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: { ...authorized, 'content-type': contentType }, payload: 'TEST_D29_2A_MEDIA_MARKER' });
    expect(response.statusCode).toBe(415); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(response.headers); expect(response.body).not.toContain('TEST_D29_2A_MEDIA_MARKER');
  });

  it('rejects an oversized body before execution', async () => {
    const { instance, execute } = app(); const payload = JSON.stringify({ content: 'x'.repeat(TELEGRAPH_HTTP_BODY_LIMIT_BYTES) });
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: { ...authorized, 'content-type': 'application/json' }, payload });
    expect(response.statusCode).toBe(413); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(response.headers);
  });

  it.each([
    ['unknown root field', { content: 'Synthetic.', unknown: true }],
    ['payment field', { content: 'Synthetic.', paymentStatus: 'TEST_D29_2A_PAYMENT_MARKER' }],
    ['nested input', { input: { content: 'Synthetic.' } }],
    ['array root', ['Synthetic.']],
    ['invalid content type', { content: ['Synthetic.'] }],
    ['invalid URL', { url: 'not a url' }],
    ['empty analytical input', { context: 'Context alone is insufficient.' }],
  ])('rejects %s as a strict invalid flat request', async (_name, payload) => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload });
    expect(response.statusCode).toBe(400); expect(execute).not.toHaveBeenCalled(); expectSecurityHeaders(response.headers);
    expect(response.body).not.toMatch(/TEST_D29_2A_PAYMENT_MARKER|stack|node_modules|[A-Z]:\\|\/srv\//i);
  });

  it.each([
    ['content', { content: 'x'.repeat(INPUT_LIMITS.content) }],
    ['url', { url: `https://example.invalid/${'x'.repeat(INPUT_LIMITS.url - 24)}` }],
    ['context with content', { content: 'x', context: 'x'.repeat(INPUT_LIMITS.context) }],
  ])('accepts the existing maximum %s limit', async (_name, payload) => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload });
    expect(response.statusCode).toBe(200); expect(execute).toHaveBeenCalledOnce();
  });

  it.each([
    ['content', { content: 'x'.repeat(INPUT_LIMITS.content + 1) }],
    ['context', { content: 'x', context: 'x'.repeat(INPUT_LIMITS.context + 1) }],
  ])('rejects values over the existing %s limit', async (_name, payload) => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload });
    expect(response.statusCode).toBe(400); expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    ['queue rejection', Object.assign(new Error('synthetic'), { code: 'RATE_LIMITED' }), 429],
    ['timeout', Object.assign(new Error('synthetic'), { code: 'TIMEOUT' }), 503],
    ['worker failure', new Error('C:\\private\\source.ts /srv/private TEST_D29_2A_STACK_MARKER ENV=private'), 500],
  ])('preserves bounded %s semantics and sanitization', async (_name, error, status) => {
    const execute = vi.fn(async () => { throw error; }); const { instance } = app(execute);
    const response = await instance.inject({ method: 'POST', url: TELEGRAPH_ON_CHAIN_ANALYZE_ROUTE, headers: authorized, payload: { content: 'Synthetic.' } });
    expect(response.statusCode).toBe(status); expectSecurityHeaders(response.headers);
    expect(response.body).not.toMatch(/private|source\.ts|TEST_D29_2A_STACK|ENV=|stack|node_modules/i);
    if (status === 429) expect(response.headers['retry-after']).toBe('1');
  });

  it('keeps existing /analyze behavior unchanged', async () => {
    const { instance, execute } = app(); const payload = { input: { content: 'Nested synthetic.' } };
    const response = await instance.inject({ method: 'POST', url: '/analyze', headers: authorized, payload });
    expect(response.statusCode).toBe(200); expect(execute).toHaveBeenCalledWith(payload); expect(response.body).toBe(JSON.stringify(analyticalResponse));
  });

  it.each([['health', '/healthz', 200, { status: 'ok' }], ['ready', '/readyz', 200, { status: 'ready' }]])('preserves %s', async (_name, url, status, body) => {
    const response = await app().instance.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(status); expect(response.json()).toEqual(body); expectSecurityHeaders(response.headers);
  });

  it('keeps unknown routes bounded and introduces no CORS or compression', async () => {
    const response = await app().instance.inject({ method: 'POST', url: '/analyze/on-chain/unknown', headers: authorized, payload: { content: 'Synthetic.' } });
    expect(response.statusCode).toBe(404); expectSecurityHeaders(response.headers); expect(response.body).not.toMatch(/stack|node_modules|[A-Z]:\\|\/srv\//i);
  });
});
