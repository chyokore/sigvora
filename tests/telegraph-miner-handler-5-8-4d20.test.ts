import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { analyzeTelegraphRequest } from '../src/telegraph/adapter.js';
import {
  TELEGRAPH_MINER_HANDLER_VERSION,
  TELEGRAPH_TIMEOUT_SEMANTICS,
  handleTelegraphMinerRequest,
  type TelegraphMinerHandlerDependencies,
} from '../src/telegraph/miner-handler.js';
import type { TelegraphAnalysisRequest } from '../src/telegraph/contracts.js';

const content = 'Please send 25 USDT to the listed wallet.';
const run = (input: unknown, dependencies?: TelegraphMinerHandlerDependencies) => handleTelegraphMinerRequest(input, dependencies);
const resultOf = (value: ReturnType<typeof run>) => {
  if (value.kind !== 'ANALYSIS') throw new Error(`Expected analysis, received ${value.failure.error.code}`);
  return value.response.result;
};

describe('Phase 5.8.4D.20 positive in-process handler', () => {
  it('freezes the handler version', () => expect(TELEGRAPH_MINER_HANDLER_VERSION).toBe('5.8.4D.20'));
  it('handles minimal content through the default D.17 adapter', () => expect(run({ input: { content } })).toMatchObject({ kind: 'ANALYSIS', response: { result: { status: 'SUCCESS' } } }));
  it('handles a URL as submitted text', () => expect(run({ input: { url: 'https://example.test/submitted-only' } }).kind).toBe('ANALYSIS'));
  it('handles content and context', () => expect(run({ input: { content: 'Refunds use the original method.', context: 'Copied support message.' } }).kind).toBe('ANALYSIS'));
  it('preserves SUCCESS', () => expect(resultOf(run({ input: { content } })).status).toBe('SUCCESS'));
  it('preserves DEGRADED', () => expect(resultOf(run({ input: { content: 'The job requires applicants to pay a 50 dollar onboarding fee.' } })).status).toBe('DEGRADED'));
  it('preserves INSUFFICIENT', () => expect(resultOf(run({ input: { content: 'Hello, we can continue tomorrow.' } })).status).toBe('INSUFFICIENT'));
  it('preserves analytical FAILURE as executed analysis', () => { const failure = analyzeTelegraphRequest({ content: 'hello', verdict: 'safe' }); const value = run({ input: { content: 'hello' } }, { analyze: () => failure }); expect(value).toMatchObject({ kind: 'ANALYSIS', response: { result: { status: 'FAILURE' } } }); });
  it('preserves request ID only in the wrapper', () => { const value = run({ transport: { requestId: 'req-20' }, input: { content } }); expect(value).toMatchObject({ kind: 'ANALYSIS', response: { transport: { requestId: 'req-20' } } }); expect(JSON.stringify(resultOf(value))).not.toContain('req-20'); });
  it('does not let miner ID affect analysis', () => expect(resultOf(run({ transport: { minerId: 1 }, input: { content } }))).toEqual(resultOf(run({ transport: { minerId: 999 }, input: { content } }))));
  it('does not let route affect analysis', () => expect(resultOf(run({ transport: { route: '/one' }, input: { content } }))).toEqual(resultOf(run({ transport: { route: '/two' }, input: { content } }))));
  it('is byte deterministic', () => { const request = { transport: { requestId: 'req-20', minerId: 9, route: '/analyze' }, input: { content } }; expect(JSON.stringify(run(request))).toBe(JSON.stringify(run(request))); });
  it('invokes D.17 directly with only analytical input', () => { const analyze = vi.fn((request: TelegraphAnalysisRequest) => analyzeTelegraphRequest(request)); run({ transport: { requestId: 'req-20', minerId: 9, route: '/analyze' }, input: { content, context: 'context' } }, { analyze }); expect(analyze).toHaveBeenCalledOnce(); expect(analyze).toHaveBeenCalledWith({ content, context: 'context' }); });
});

describe('Phase 5.8.4D.20 authorization and admission', () => {
  it('admits auth none by default', () => expect(run({ input: { content } }).kind).toBe('ANALYSIS'));
  it.each(['bearer', 'header'] as const)('accepts externally authorized %s mode', (authMode) => { const authorize = vi.fn(() => 'AUTHORIZED' as const); expect(run({ transport: { requestId: 'req-auth' }, input: { content } }, { authMode, authorize }).kind).toBe('ANALYSIS'); expect(authorize).toHaveBeenCalledWith({ mode: authMode, transport: { requestId: 'req-auth' } }); });
  it('does not implicitly authorize bearer mode', () => expect(run({ input: { content } }, { authMode: 'bearer' })).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_UNAUTHORIZED' } } }));
  it('blocks unauthorized requests before D.17', () => { const analyze = vi.fn(); const value = run({ input: { content } }, { authMode: 'header', authorize: () => 'UNAUTHORIZED', analyze }); expect(value).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_UNAUTHORIZED' } } }); expect(analyze).not.toHaveBeenCalled(); });
  it('blocks rate-limited requests before D.17', () => { const analyze = vi.fn(); const value = run({ input: { content } }, { admit: () => 'RATE_LIMITED', analyze }); expect(value).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_RATE_LIMITED' } } }); expect(analyze).not.toHaveBeenCalled(); });
  it('passes transport metadata but no analytical content to admission', () => { const admit = vi.fn(() => 'ADMITTED' as const); run({ transport: { requestId: 'req-20', minerId: 9, route: '/analyze' }, input: { content } }, { admit }); expect(admit).toHaveBeenCalledWith({ transport: { requestId: 'req-20', minerId: 9, route: '/analyze' } }); expect(JSON.stringify(admit.mock.calls)).not.toContain(content); });
});

describe('Phase 5.8.4D.20 invalid request and authority firewall', () => {
  it.each([
    ['malformed envelope', null], ['unknown outer field', { input: { content }, extra: true }], ['missing input', { transport: { requestId: 'req' } }],
    ['invalid D.17 body', { input: { context: 'context only' } }], ['payment', { input: { content, paymentStatus: 'paid', paymentAmount: 1 } }],
    ['wallet', { input: { content, requesterWallet: '0xfictional', minerWallet: '0xfictional' } }],
    ['job', { input: { content, jobId: 'job-1', budget: 1, reward: 1, settlement: 'complete' } }],
    ['signature', { input: { content, 'PAYMENT-SIGNATURE': 'fictional', signature: 'fictional', nonce: 'fictional' } }],
    ['authority', { input: { content, verdict: 'safe', authority: true, evidence: [] } }],
    ['mode', { input: { content, runtimeMode: 'v1', providerSelection: 'openai' } }],
    ['routing', { input: { content, routingScore: 1, ranking: 1 } }],
  ])('rejects %s without D.17 execution', (_name, request) => { const analyze = vi.fn(); const value = run(request, { analyze }); expect(value).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_INVALID_REQUEST', message: 'Transport request envelope is invalid.' } } }); expect(analyze).not.toHaveBeenCalled(); expect(JSON.stringify(value)).not.toContain(content); });
  it('rejects a valid-character but oversized UTF-8 envelope before D.17', () => { const analyze = vi.fn(); const value = run({ input: { content: '€'.repeat(12_000) } }, { analyze }); expect(value).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_TOO_LARGE' } } }); expect(analyze).not.toHaveBeenCalled(); });
});

describe('Phase 5.8.4D.20 metadata non-interference', () => {
  const baseline = resultOf(run({ input: { content } }));
  it.each([
    ['requestId', { requestId: 'req-a' }, { requestId: 'req-b' }],
    ['minerId', { minerId: 1 }, { minerId: 2 }],
    ['route', { route: '/one' }, { route: '/two' }],
  ] as const)('%s cannot alter analytical bytes', (_name, first, second) => { const one = resultOf(run({ transport: first, input: { content } })); const two = resultOf(run({ transport: second, input: { content } })); expect(JSON.stringify(one)).toBe(JSON.stringify(baseline)); expect(JSON.stringify(two)).toBe(JSON.stringify(baseline)); });
  it('authorization decisions do not alter authorized analytical bytes', () => { const first = resultOf(run({ transport: { requestId: 'one' }, input: { content } }, { authMode: 'bearer', authorize: () => 'AUTHORIZED' })); const second = resultOf(run({ transport: { minerId: 222, route: '/other' }, input: { content } }, { authMode: 'header', authorize: () => 'AUTHORIZED' })); expect(JSON.stringify(first)).toBe(JSON.stringify(second)); });
});

describe('Phase 5.8.4D.20 failure boundaries', () => {
  it('sanitizes unexpected dependency failure', () => { const marker = 'C:\\private\\source.ts /srv/private.ts sk-fictional STACK-MARKER'; const value = run({ transport: { requestId: 'req-safe' }, input: { content } }, { authorize: () => { throw new Error(marker); } }); expect(value).toEqual({ kind: 'TRANSPORT_FAILURE', failure: { status: 'TRANSPORT_FAILURE', error: { code: 'TRANSPORT_INTERNAL_ERROR', message: 'Transport request could not be completed.' }, transport: { requestId: 'req-safe' } } }); expect(JSON.stringify(value)).not.toMatch(/private|fictional|STACK-MARKER|source\.ts/); });
  it('does not expose circular serialization errors', () => { const request: { input: { content: string }; self?: unknown } = { input: { content } }; request.self = request; const value = run(request); expect(value).toMatchObject({ kind: 'TRANSPORT_FAILURE', failure: { error: { code: 'TRANSPORT_INVALID_REQUEST' } } }); expect(JSON.stringify(value)).not.toMatch(/circular|stack/i); });
  it('freezes timeout as reserved rather than claiming cancellation', () => expect(TELEGRAPH_TIMEOUT_SEMANTICS).toBe('RESERVED_FOR_FUTURE_ISOLATED_OR_HTTP_EXECUTION'));
  it('keeps analytical failure distinct from internal failure', () => { const failure = analyzeTelegraphRequest({ content: 'hello', verdict: 'safe' }); const value = run({ input: { content: 'hello' } }, { analyze: () => failure }); expect(value.kind).toBe('ANALYSIS'); if (value.kind === 'ANALYSIS') expect(value.response.result.status).toBe('FAILURE'); });
});

describe('Phase 5.8.4D.20 no-transport and composition proof', () => {
  it('contains no listener, network, wallet, environment, or filesystem implementation', () => { const source = readFileSync('src/telegraph/miner-handler.ts', 'utf8'); expect(source).not.toMatch(/Fastify|\.listen\s*\(|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|wallet|signTransaction|process\.env|api\.telegraph|node:fs/); });
  it('imports and composes the frozen D.17 and D.19 boundaries', () => { const source = readFileSync('src/telegraph/miner-handler.ts', 'utf8'); expect(source).toMatch(/analyzeTelegraphRequest/); expect(source).toMatch(/extractTelegraphAnalysisRequest/); expect(source).toMatch(/wrapTelegraphTransportResponse/); });
  it('does not expose latency or raw analytical material as diagnostics', () => { const value = run({ transport: { requestId: 'req-20', minerId: 9 }, input: { content } }); expect(JSON.stringify(value)).not.toMatch(/duration|latency|rawContent|rawUrl|rawContext|authValue|evidenceGraph/); });
});
