import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleTelegraphMinerRequest } from '../src/telegraph/miner-handler.js';
import { TELEGRAPH_HTTP_BODY_LIMIT_BYTES } from '../src/telegraph/http-config.js';
import type { TelegraphHttpResponse } from '../src/telegraph/http.js';
import { TELEGRAPH_PRODUCTION_HEADER } from '../src/telegraph/production-config.js';
import { buildTelegraphProductionApp } from '../src/telegraph/production-server.js';

const apiKey = 'TEST_D25_1_PRODUCTION_KEY_UNIQUE';
const config = { host: '127.0.0.1', port: 49_194, apiKey } as const;
const authorized = { [TELEGRAPH_PRODUCTION_HEADER]: apiKey };
const apps: Array<ReturnType<typeof buildTelegraphProductionApp>> = [];
const syntheticResponse: TelegraphHttpResponse = { kind: 'ANALYSIS_WITH_DECISION', label: 'insufficient_evidence', confidence: 0.4, analysis: { result: { status: 'INSUFFICIENT', degraded: false, verdict: 'insufficient_evidence', confidence: 0.4, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'LOW', reasonCodes: ['SYNTHETIC'], evidenceSummary: [], uncertainty: [], reviewRecommended: false, recommendedActions: [], degradationReasons: [], versions: { telegraphAdapter: '5.8.4D.17', runtimeContract: 'synthetic', extractionBoundary: 'synthetic', handoffBoundary: 'synthetic', fusionPolicyBaseline: 'synthetic' } } } };
const app = (execute = vi.fn(async () => syntheticResponse)) => {
  const invokeHandler = vi.fn(handleTelegraphMinerRequest);
  const instance = buildTelegraphProductionApp(config, { execute, http: { invokeHandler } });
  apps.push(instance);
  return { instance, execute, invokeHandler };
};

afterEach(async () => { await Promise.all(apps.splice(0).map((instance) => instance.close())); vi.restoreAllMocks(); });

describe('Phase 5.8.4D.25.1 production media ordering', () => {
  it.each(['text/plain', 'application/xml'])('rejects %s with 415 before admission or analytics', async (contentType) => {
    const { instance, execute, invokeHandler } = app();
    const marker = 'TEST_UNSUPPORTED_MEDIA_SECRET_D25_1';
    const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': contentType }, payload: marker });
    expect(response.statusCode).toBe(415);
    expect(response.json()).toMatchObject({ status: 'TRANSPORT_FAILURE', error: { code: 'TRANSPORT_INVALID_REQUEST', message: 'Transport request content type is unsupported.' } });
    expect(response.body).not.toMatch(/TEST_UNSUPPORTED|D25_1_PRODUCTION_KEY|stack|node_modules|[A-Z]:\\|\/srv\//i);
    expect(execute).not.toHaveBeenCalled(); expect(invokeHandler).not.toHaveBeenCalled();
  });

  it('freezes media classification before authentication', async () => {
    const { instance, execute } = app();
    const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { 'content-type': 'text/plain' }, payload: 'TEST_NO_AUTH_UNSUPPORTED_D25_1' });
    expect(response.statusCode).toBe(415); expect(execute).not.toHaveBeenCalled();
  });

  it('preserves application/json with charset and valid authentication', async () => {
    const { instance, execute, invokeHandler } = app();
    const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'application/json; charset=utf-8' }, payload: JSON.stringify({ input: { content: 'Synthetic.' } }) });
    expect(response.statusCode).toBe(200); expect(execute).toHaveBeenCalledOnce(); expect(invokeHandler).not.toHaveBeenCalled();
  });

  it.each([
    ['strict-invalid envelope', JSON.stringify({ input: { content: 'Hello.' }, unknown: true })],
    ['array root', '[]'],
    ['missing input', JSON.stringify({ transport: { requestId: 'missing-input' } })],
    ['forbidden payment metadata', JSON.stringify({ input: { content: 'Hello.', paymentStatus: 'TEST_PAYMENT_D25_1' } })],
  ])('keeps %s at 400 with zero admission', async (_name, payload) => {
    const { instance, execute } = app(); const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'application/json' }, payload });
    expect(response.statusCode).toBe(400); expect(execute).not.toHaveBeenCalled();
  });

  it('keeps malformed application/json at 400 with no parser leakage', async () => {
    const { instance, execute } = app(); const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'application/json' }, payload: '{' });
    expect(response.statusCode).toBe(400); expect(response.body).not.toMatch(/SyntaxError|Unexpected token|JSON\.parse|stack|node_modules/i); expect(execute).not.toHaveBeenCalled();
  });

  it.each([['missing', {}], ['wrong', { [TELEGRAPH_PRODUCTION_HEADER]: 'TEST_WRONG_AUTH_D25_1' }]])('keeps %s JSON authentication at 401', async (_name, headers) => {
    const { instance, execute } = app(); const response = await instance.inject({ method: 'POST', url: '/analyze', headers, payload: { input: { content: 'Hello.' } } });
    expect(response.statusCode).toBe(401); expect(execute).not.toHaveBeenCalled(); expect(response.body).not.toMatch(/TEST_WRONG|D25_1_PRODUCTION_KEY/i);
  });

  it('keeps oversized JSON at 413 before admission', async () => {
    const { instance, execute } = app(); const payload = JSON.stringify({ input: { content: 'x'.repeat(TELEGRAPH_HTTP_BODY_LIMIT_BYTES) } });
    const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'application/json' }, payload });
    expect(response.statusCode).toBe(413); expect(execute).not.toHaveBeenCalled();
  });

  it('keeps oversized supported-parser text at 413 before media rejection', async () => {
    const { instance, execute } = app(); const response = await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'text/plain' }, payload: 'x'.repeat(TELEGRAPH_HTTP_BODY_LIMIT_BYTES + 1) });
    expect(response.statusCode).toBe(413); expect(execute).not.toHaveBeenCalled();
  });

  it('leaves the app usable after unsupported media', async () => {
    const { instance, execute } = app();
    expect((await instance.inject({ method: 'POST', url: '/analyze', headers: { ...authorized, 'content-type': 'text/plain' }, payload: 'TEST_FIRST_D25_1' })).statusCode).toBe(415);
    expect((await instance.inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Hello.' } } })).statusCode).toBe(200); expect(execute).toHaveBeenCalledOnce();
  });
});
