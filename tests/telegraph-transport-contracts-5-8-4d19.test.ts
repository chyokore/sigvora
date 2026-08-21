import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INPUT_LIMITS } from '../src/config.js';
import { analyzeTelegraphRequest } from '../src/telegraph/adapter.js';
import {
  TELEGRAPH_TRANSPORT_BODY_MAX_BYTES,
  TELEGRAPH_TRANSPORT_CONTRACT_VERSION,
  TelegraphTransportContractError,
  assertTelegraphTransportBodySize,
  createTelegraphTransportFailure,
  extractTelegraphAnalysisRequest,
  telegraphGenericMinerDeployableSchema,
  telegraphGenericMinerDraftSchema,
  telegraphTransportFailureSchema,
  telegraphTransportRequestEnvelopeSchema,
  telegraphTransportResponseEnvelopeSchema,
  wrapTelegraphTransportResponse,
} from '../src/telegraph/transport-contracts.js';

const endpoint = { path: '/analyze', external_path: '/v1/telegraph/analyze', method: 'POST' as const };
const onChain = { transform: 'direct' as const };
const auth = { type: 'none' as const };
const draft = {
  status: 'DRAFT' as const, version: '1' as const, kind: 'miner' as const, protocol: 'generic' as const,
  name: 'Sigvora Fraud Intelligence', auth, endpoints: [endpoint], on_chain: onChain,
  intent_resolution: { state: 'UNRESOLVED' as const, requestedIntent: 'FRAUD_DETECTION', blocker: 'SUPPORTED_INTENT_NOT_CONFIRMED' as const },
};
const deployable = {
  version: '1' as const, kind: 'miner' as const, protocol: 'generic' as const, id: 91,
  slug: 'sigvora-fraud-intelligence', name: 'Sigvora Fraud Intelligence', base_url: 'https://sigvora.example',
  auth, endpoints: [endpoint], semantics: { supported_intents: ['CONTENT_VERIFICATION' as const], signal_mapping: { label_field: 'verdict', confidence_field: 'confidence', reason_field: 'reasonCodes.0' } },
  on_chain: onChain,
};

describe('Phase 5.8.4D.19 request contract and extraction', () => {
  it('freezes a separate transport contract version', () => expect(TELEGRAPH_TRANSPORT_CONTRACT_VERSION).toBe('5.8.4D.19'));
  it('accepts a minimal content envelope', () => expect(extractTelegraphAnalysisRequest({ input: { content: 'hello' } })).toEqual({ content: 'hello' }));
  it('accepts a URL envelope without resolving it', () => expect(extractTelegraphAnalysisRequest({ input: { url: 'https://example.test/submitted' } })).toEqual({ url: 'https://example.test/submitted' }));
  it('accepts content plus context', () => expect(extractTelegraphAnalysisRequest({ input: { content: 'hello', context: 'Copied message.' } })).toEqual({ content: 'hello', context: 'Copied message.' }));
  it('retains request ID outside analytical input', () => { const envelope = telegraphTransportRequestEnvelopeSchema.parse({ transport: { requestId: 'req-1' }, input: { content: 'hello' } }); expect(envelope.transport?.requestId).toBe('req-1'); expect(extractTelegraphAnalysisRequest(envelope)).toEqual({ content: 'hello' }); });
  it('retains miner ID outside analytical input', () => { const envelope = telegraphTransportRequestEnvelopeSchema.parse({ transport: { minerId: 91 }, input: { content: 'hello' } }); expect(envelope.transport?.minerId).toBe(91); expect(extractTelegraphAnalysisRequest(envelope)).toEqual({ content: 'hello' }); });
  it('extracts deterministically', () => { const value = { transport: { requestId: 'req-1' }, input: { content: 'hello', context: 'context' } }; expect(JSON.stringify(extractTelegraphAnalysisRequest(value))).toBe(JSON.stringify(extractTelegraphAnalysisRequest(value))); });
  it('passes only the unchanged D.17 keys', () => expect(Object.keys(extractTelegraphAnalysisRequest({ transport: { requestId: 'r', minerId: 1, route: '/analyze' }, input: { content: 'hello', url: 'https://example.test', context: 'context' } }))).toEqual(['content', 'url', 'context']));
  it('preserves every D.17 field limit', () => { expect(extractTelegraphAnalysisRequest({ input: { content: 'x'.repeat(INPUT_LIMITS.content), url: `https://a.co/${'x'.repeat(INPUT_LIMITS.url - 13)}`, context: 'x'.repeat(INPUT_LIMITS.context) } })).toBeDefined(); });
  it('rejects D.17 content overflow', () => expect(() => extractTelegraphAnalysisRequest({ input: { content: 'x'.repeat(INPUT_LIMITS.content + 1) } })).toThrow(TelegraphTransportContractError));
  it('enforces a future HTTP body ceiling by UTF-8 bytes', () => { expect(() => assertTelegraphTransportBodySize('x'.repeat(TELEGRAPH_TRANSPORT_BODY_MAX_BYTES))).not.toThrow(); expect(() => assertTelegraphTransportBodySize('x'.repeat(TELEGRAPH_TRANSPORT_BODY_MAX_BYTES + 1))).toThrowError(expect.objectContaining({ code: 'TRANSPORT_TOO_LARGE' })); });
});

describe('Phase 5.8.4D.19 payment and authority firewall', () => {
  it.each([
    ['wallet', { requesterWallet: '0xfictional', minerWallet: '0xfictional' }],
    ['payment', { paymentAmount: 1, paymentAsset: 'USDC', paymentNetwork: 'base', paymentStatus: 'paid' }],
    ['x402 proof', { paymentProof: 'fictional-proof' }], ['transaction', { transactionHash: '0xfictional', chainId: 8453 }],
    ['reward', { minerReward: 1 }], ['job', { jobId: 'job-1', lifecycleState: 'FUNDED', jobBudget: 1 }],
    ['retry', { retryCount: 2 }], ['routing', { routingScore: 1, telegraphRanking: 1 }],
    ['signature', { signature: 'fictional-signature' }], ['nonce', { nonce: 'fictional-nonce' }],
    ['auth timestamp', { authTimestamp: '2026-08-21T00:00:00Z' }], ['authorization', { authorization: 'Bearer fictional' }],
    ['registration', { registrationId: 'registration-1' }], ['identities', { requesterIdentity: 'a', providerIdentity: 'b', evaluatorIdentity: 'c' }],
  ])('rejects %s metadata in analytical input', (_name, metadata) => expect(() => extractTelegraphAnalysisRequest({ input: { content: 'hello', ...metadata } })).toThrowError(expect.objectContaining({ code: 'TRANSPORT_INVALID_REQUEST' })));
  it.each(['verdict', 'riskScore', 'authority', 'protectedState', 'independence', 'graph', 'evidence', 'mechanismSupport', 'providerSelection', 'runtimeMode', 'v1Mode'])('rejects analytical control %s', (field) => expect(() => extractTelegraphAnalysisRequest({ input: { content: 'hello', [field]: true } })).toThrow(TelegraphTransportContractError));
  it('rejects firewall metadata at the outer envelope too', () => expect(() => extractTelegraphAnalysisRequest({ input: { content: 'hello' }, paymentStatus: 'paid' })).toThrow(TelegraphTransportContractError));
  it('does not concatenate correlation metadata into context', () => expect(extractTelegraphAnalysisRequest({ transport: { requestId: 'must-not-appear', route: '/route' }, input: { content: 'hello' } })).toEqual({ content: 'hello' }));
});

describe('Phase 5.8.4D.19 response preservation', () => {
  const responses = [
    analyzeTelegraphRequest({ content: 'Please send 25 USDT to the listed wallet.' }),
    analyzeTelegraphRequest({ content: 'The job requires applicants to pay a 50 dollar onboarding fee.' }),
    analyzeTelegraphRequest({ content: 'Hello, we can continue tomorrow.' }),
    analyzeTelegraphRequest({ content: 'hello', verdict: 'safe' }),
  ];
  it.each(responses.map((response) => [response.status, response] as const))('preserves D.17 %s unchanged', (_status, response) => expect(wrapTelegraphTransportResponse(response, { requestId: 'req-1' }).result).toEqual(response));
  it('keeps request ID outside result', () => { const response = responses[0]!; const wrapped = wrapTelegraphTransportResponse(response, { requestId: 'req-1' }); expect(wrapped.transport?.requestId).toBe('req-1'); expect(JSON.stringify(wrapped.result)).not.toContain('req-1'); });
  it('preserves verdict, confidence, and reasons', () => { const response = responses[0]!; const result = wrapTelegraphTransportResponse(response).result; expect(result).toMatchObject({ status: response.status, reasonCodes: response.reasonCodes }); if ('verdict' in response) expect(result).toMatchObject({ verdict: response.verdict, confidence: response.confidence }); });
  it('is byte deterministic', () => { const response = responses[0]!; expect(JSON.stringify(wrapTelegraphTransportResponse(response, { requestId: 'req-1' }))).toBe(JSON.stringify(wrapTelegraphTransportResponse(response, { requestId: 'req-1' }))); });
  it('strictly validates the wrapper', () => expect(() => telegraphTransportResponseEnvelopeSchema.parse({ result: responses[0], payment: {} })).toThrow());
});

describe('Phase 5.8.4D.19 bounded transport failures', () => {
  it.each([
    ['TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.'],
    ['TRANSPORT_TOO_LARGE', 'Transport request exceeds the allowed body size.'],
    ['TRANSPORT_UNAUTHORIZED', 'Transport authorization failed.'],
    ['TRANSPORT_TIMEOUT', 'Transport request timed out.'],
    ['TRANSPORT_INTERNAL_ERROR', 'Transport request could not be completed.'],
  ] as const)('represents %s safely', (code, message) => expect(telegraphTransportFailureSchema.parse(createTelegraphTransportFailure(code, message, 'req-1'))).toEqual({ status: 'TRANSPORT_FAILURE', error: { code, message }, transport: { requestId: 'req-1' } }));
  it('rejects raw stack/path material through its message bound', () => expect(() => createTelegraphTransportFailure('TRANSPORT_INTERNAL_ERROR', 'x'.repeat(181))).toThrow());
  it('keeps transport failure distinct from D.17 FAILURE', () => { const analytical = responsesFailure(); const transport = createTelegraphTransportFailure('TRANSPORT_INVALID_REQUEST', 'Transport request envelope is invalid.'); expect(transport.status).toBe('TRANSPORT_FAILURE'); expect(analytical.status).toBe('FAILURE'); });
});

function responsesFailure() { return analyzeTelegraphRequest({ content: 'hello', verdict: 'safe' }); }

describe('Phase 5.8.4D.19 YAML planning and deployable schemas', () => {
  it('accepts a valid unresolved draft', () => expect(telegraphGenericMinerDraftSchema.parse(draft).intent_resolution.state).toBe('UNRESOLVED'));
  it('requires a numeric ID for deployable config', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, id: 'TODO_TELEGRAPH_MINER_ID' }).success).toBe(false));
  it('requires non-placeholder HTTPS base_url', () => { expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, base_url: 'http://localhost:3000' }).success).toBe(false); expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, base_url: 'https://TODO_DEPLOYED_HOST' }).success).toBe(false); });
  it('requires protocol generic', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, protocol: 'bittensor' }).success).toBe(false));
  it('requires auth', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, auth: undefined }).success).toBe(false));
  it('requires top-level endpoints', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, endpoints: undefined }).success).toBe(false));
  it('requires semantics.supported_intents', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, semantics: {} }).success).toBe(false));
  it('rejects unsupported old top-level intents shape', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, intents: [{ name: 'FRAUD_DETECTION' }] }).success).toBe(false));
  it('requires a slug', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, slug: undefined }).success).toBe(false));
  it('rejects unsupported signal_mapping.type', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, semantics: { ...deployable.semantics, signal_mapping: { type: 'fraud', label_field: 'verdict' } } }).success).toBe(false));
  it('does not treat FRAUD_DETECTION as canonical', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, semantics: { supported_intents: ['FRAUD_DETECTION'] } }).success).toBe(false));
  it('prevents unresolved intent from becoming deployable', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, semantics: undefined, intent_resolution: draft.intent_resolution }).success).toBe(false));
  it('requires an on_chain model without choosing a transaction contract', () => { expect(telegraphGenericMinerDeployableSchema.safeParse({ ...deployable, on_chain: undefined }).success).toBe(false); expect(telegraphGenericMinerDeployableSchema.parse(deployable).on_chain).toEqual({ transform: 'direct' }); });
  it('permits only label, confidence, and reason signal mappings', () => expect(telegraphGenericMinerDeployableSchema.parse(deployable).semantics.signal_mapping).toEqual({ label_field: 'verdict', confidence_field: 'confidence', reason_field: 'reasonCodes.0' }));
});

describe('Phase 5.8.4D.19 existing manifest and no-transport proof', () => {
  it('keeps the existing manifest as an unmodified non-deployable draft', () => { const source = readFileSync('telegraph/sigvora-miner.yaml', 'utf8'); expect(source).toContain('TODO_TELEGRAPH_MINER_ID'); expect(source).toContain('TODO_DEPLOYED_SIGVORA_HOST'); expect(source).toMatch(/^intents:/m); expect(source).not.toMatch(/^endpoints:/m); expect(source).not.toMatch(/^slug:/m); expect(source).not.toMatch(/^auth:/m); });
  it('contains no transport implementation or side-effect dependency', () => { const source = readFileSync('src/telegraph/transport-contracts.ts', 'utf8'); expect(source).not.toMatch(/Fastify|\.listen\s*\(|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|process\.env|node:fs|privateKey|seedPhrase|signTransaction|PAYMENT-SIGNATURE/); });
  it('documents x402 and ERC-8183 as pre-adapter boundaries only', () => { const source = readFileSync('src/telegraph/transport-contracts.ts', 'utf8'); expect(source).toMatch(/Future x402 and ERC-8183 layers may authorize invocation/); expect(source).toMatch(/never enter Runtime V2/); });
});
