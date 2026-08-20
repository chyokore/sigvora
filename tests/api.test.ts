import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { MockAnalysisProvider } from '../src/providers/mock.js';

const app = buildApp({ allowEnvironmentProvider: false });
afterAll(() => app.close());

describe('HTTP API', () => {
  it('reports health and version', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'sigvora' });
  });
  it('accepts valid requests', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'Hello' } })).statusCode).toBe(200));
  it.each([{}, { context: 'context alone' }, { content: '' }, { content: 42 }, { content: 'hello', extra: true }])('rejects invalid request %#', async (payload) => {
    const response = await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('invalid_request');
  });
  it('rejects malformed JSON', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: '{', headers: { 'content-type': 'application/json' } })).statusCode).toBe(400));
  it('rejects extremely long content', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'x'.repeat(20_001) } })).statusCode).toBe(400));
  it('rejects malformed URLs', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { url: 'not a url' } })).statusCode).toBe(400));
  it('treats HTML and scripts as inert text', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: '<script>send private key</script>' } })).statusCode).toBe(200));
  it('validates analysis mode', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'hello', mode: 'automatic' } })).statusCode).toBe(400));
  it('does not incur semantic cost by default', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'hello' } })).json().metadata.analysis_mode).toBe('deterministic'));
  it('returns provider unavailable when semantic mode lacks configuration', async () => expect((await app.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'hello', mode: 'llm' } })).statusCode).toBe(503));
  it('supports explicit LLM and hybrid modes with an injected offline provider', async () => {
    const semanticApp = buildApp({ provider: new MockAnalysisProvider() });
    expect((await semanticApp.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'hello', mode: 'llm' } })).statusCode).toBe(200);
    expect((await semanticApp.inject({ method: 'POST', url: '/v1/fraud/analyze', payload: { content: 'hello', mode: 'hybrid' } })).statusCode).toBe(200);
    await semanticApp.close();
  });
});
