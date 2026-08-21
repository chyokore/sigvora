import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TELEGRAPH_CANONICAL_INTENTS, telegraphGenericMinerDeployableSchema, telegraphOnChainSchema, telegraphYamlAuthSchema } from '../src/telegraph/transport-contracts.js';

const futureSigvora = {
  version: '1', kind: 'miner', id: 9071, slug: 'sigvora', protocol: 'generic',
  name: 'Sigvora Fraud Intelligence', description: 'Fictional bounded fraud-risk analysis.', base_url: 'https://sigvora.example.test',
  auth: { type: 'header', header_name: 'X-Sigvora-Key', env_var: 'SIGVORA_TELEGRAPH_API_KEY' },
  endpoints: [{ path: '/analyze', external_path: '/analyze', method: 'POST', description: 'Analyze submitted text for bounded fraud-risk evidence.', content_type: 'application/json' }],
  semantics: { signal_mapping: { label_field: 'label', confidence_field: 'confidence', reason_field: 'reason' }, supported_intents: ['FRAUD_DETECTION'] },
  on_chain: { transform: 'direct', fields: { strings: [{ index: 0, name: 'label', source_path: 'label' }], integers: [{ index: 0, name: 'confidence_x10000', source_path: 'confidence', multiplier: 10000 }] } },
  docs: { repository: 'https://github.com/chyokore/sigvora' },
} as const;

describe('Phase 5.8.4D.21.6 authoritative canonical intents', () => {
  it('freezes the captured 40-intent H1 set including FRAUD_DETECTION', () => { expect(TELEGRAPH_CANONICAL_INTENTS).toHaveLength(40); expect(TELEGRAPH_CANONICAL_INTENTS).toContain('FRAUD_DETECTION'); });
  it.each(['CUSTOM_FRAUD', 'WEATHER_RISK_ASSESSMENT', 'DEEPFAKE_DETECTION'])('rejects unsupported or stale intent %s', (intent) => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...futureSigvora, semantics: { ...futureSigvora.semantics, supported_intents: [intent] } }).success).toBe(false));
});

describe('Phase 5.8.4D.21.6 deployable Sigvora shape and operations', () => {
  it('accepts the structurally resolved future Sigvora manifest', () => expect(telegraphGenericMinerDeployableSchema.parse(futureSigvora)).toEqual(futureSigvora));
  it.each(['rate_limit_per_sec', 'cache_ttl_sec', 'circuit_threshold', 'circuit_cooldown_seconds'] as const)('accepts optional top-level %s', (field) => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...futureSigvora, [field]: 2 }).success).toBe(true));
  it('rejects obsolete nested operational controls', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...futureSigvora, operational: { rate_limit_per_sec: 2 } }).success).toBe(false));
});

describe('Phase 5.8.4D.21.6 strict auth reconciliation', () => {
  it.each([{ type: 'none' }, { type: 'bearer', env_var: 'FICTIONAL_KEY' }, { type: 'bearer', env_var: 'FICTIONAL_KEY', header_name: 'Authorization' }, { type: 'header', env_var: 'FICTIONAL_KEY' }, { type: 'header', env_var: 'FICTIONAL_KEY', header_name: 'X-Fictional-Key' }])('accepts authoritative auth variant %#', (auth) => expect(telegraphYamlAuthSchema.safeParse(auth).success).toBe(true));
  it.each([{ type: 'none', secret: 'fictional' }, { type: 'header', env_var: 'not-a-variable-name', api_key: 'fictional' }, { type: 'bearer', env_var: 'FICTIONAL_KEY', unknown: true }])('rejects secret or unknown auth fields %#', (auth) => expect(telegraphYamlAuthSchema.safeParse(auth).success).toBe(false));
});

describe('Phase 5.8.4D.21.6 on-chain structure', () => {
  it('accepts direct deterministic fields and all request source families', () => expect(telegraphOnChainSchema.safeParse({ transform: 'direct', fields: { strings: [{ index: 0, name: 'label', source_path: 'label' }] }, request: [{ endpoint: 'analyze', method: 'POST', body: { text: { source: 'strings.0' }, count: { source: 'numbers.1' }, enabled: { source: 'bools.2' } } }] }).success).toBe(true));
  it('accepts LLM prompt and descriptive fields', () => expect(telegraphOnChainSchema.safeParse({ transform: 'llm', prompt_template: 'Extract bounded fields from {raw_response}.', fields: { strings: [{ index: 0, name: 'label', description: 'Bounded label.' }] } }).success).toBe(true));
  it('rejects LLM-only prompt on direct transform', () => expect(telegraphOnChainSchema.safeParse({ transform: 'direct', prompt_template: 'not valid here' }).success).toBe(false));
  it.each([{ transform: 'other' }, { transform: 'direct', unknown: true }, { transform: 'direct', request: [{ endpoint: 'analyze', method: 'POST', body: { text: { source: 'integer.0' } } }] }])('rejects invalid on-chain form %#', (value) => expect(telegraphOnChainSchema.safeParse(value).success).toBe(false));
});

describe('Phase 5.8.4D.21.6 negative deployable matrix', () => {
  it.each([
    ['signal type', { semantics: { ...futureSigvora.semantics, signal_mapping: { ...futureSigvora.semantics.signal_mapping, type: 'fraud' } } }],
    ['signal dot path', { semantics: { ...futureSigvora.semantics, signal_mapping: { ...futureSigvora.semantics.signal_mapping, reason_field: 'analysis.reason' } } }],
    ['HTTP base URL', { base_url: 'http://sigvora.example.test' }],
    ['HTTP endpoint override', { endpoints: [{ ...futureSigvora.endpoints[0], endpoint_base_url: 'http://override.example.test' }] }],
    ['registration wallet', { registration_wallet: '0xfictional' }], ['wallet', { wallet: '0xfictional' }],
    ['fee address', { fee_address: '0xfictional' }], ['YAML hash', { yaml_hash: 'fictional' }], ['YAML URL', { yaml_url: 'https://example.test/miner.yaml' }],
    ['secret value', { secret_value: 'fictional' }], ['private key', { private_key: 'fictional' }], ['seed phrase', { seed_phrase: 'fictional words' }],
    ['timeout', { timeout: 30 }], ['concurrency', { concurrency: 2 }], ['retry', { retry_count: 2 }],
    ['endpoint input schema', { endpoints: [{ ...futureSigvora.endpoints[0], input_schema: {} }] }],
    ['endpoint response schema', { endpoints: [{ ...futureSigvora.endpoints[0], response_schema: {} }] }],
    ['TODO ID', { id: 'TODO_TELEGRAPH_MINER_ID' }], ['TODO host', { base_url: 'https://TODO_DEPLOYED_HOST' }],
  ])('rejects %s', (_name, change) => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...futureSigvora, ...change }).success).toBe(false));
});

describe('Phase 5.8.4D.21.6 endpoint and side-effect preservation', () => {
  it('preserves every authoritative endpoint field', () => expect(telegraphGenericMinerDeployableSchema.safeParse({ ...futureSigvora, endpoints: [{ ...futureSigvora.endpoints[0], endpoint_base_url: 'https://override.example.test', multipart_fields: ['file'], param_map: { incoming: 'upstream' } }] }).success).toBe(true));
  it('contains schemas only and no side-effect implementation', () => { const source = readFileSync('src/telegraph/transport-contracts.ts', 'utf8'); expect(source).not.toMatch(/Fastify|\.listen\s*\(|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|OpenAI|process\.env|privateKey|seedPhrase|signTransaction|registerMiner|deploy/); });
});
