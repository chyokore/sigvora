import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTelegraphHttpApp } from '../src/telegraph/http.js';
import { handleTelegraphMinerRequest } from '../src/telegraph/miner-handler.js';
import type { TelegraphAdapterResponse } from '../src/telegraph/contracts.js';
import {
  loadTelegraphProductionConfig,
  parseTelegraphProductionConfig,
  TELEGRAPH_PRODUCTION_CONFIG_ERROR,
  TELEGRAPH_PRODUCTION_CONFIG_VERSION,
  TELEGRAPH_PRODUCTION_HEADER,
} from '../src/telegraph/production-config.js';
import {
  buildTelegraphProductionApp,
  safeProductionCredential,
  startTelegraphProductionServer,
  TELEGRAPH_PRODUCTION_HEALTH,
  TELEGRAPH_PRODUCTION_NOT_READY,
  TELEGRAPH_PRODUCTION_READY,
  TELEGRAPH_PRODUCTION_SERVER_VERSION,
  TELEGRAPH_PRODUCTION_STARTUP_ERROR,
  type TelegraphProductionServerHandle,
} from '../src/telegraph/production-server.js';

const apiKey = 'TEST_AUTH_MARKER_QQQ456_UNIQUE';
const config = { host: '0.0.0.0', port: 49_191, apiKey } as const;
const apps: Array<ReturnType<typeof buildTelegraphProductionApp>> = [];
const handles: TelegraphProductionServerHandle[] = [];
const app = (dependencies: Parameters<typeof buildTelegraphProductionApp>[1] = {}) => {
  const value = buildTelegraphProductionApp(config, dependencies);
  apps.push(value);
  return value;
};
const authorized = { [TELEGRAPH_PRODUCTION_HEADER]: apiKey };

afterEach(async () => {
  await Promise.all(handles.splice(0).map((handle) => handle.close()));
  await Promise.all(apps.splice(0).map((instance) => instance.close()));
  vi.restoreAllMocks();
});

describe('Phase 5.8.4D.23 strict production configuration', () => {
  it('freezes production configuration identity and header', () => { expect(TELEGRAPH_PRODUCTION_CONFIG_VERSION).toBe('5.8.4D.23'); expect(TELEGRAPH_PRODUCTION_SERVER_VERSION).toBe('5.8.4D.23'); expect(TELEGRAPH_PRODUCTION_HEADER).toBe('X-Sigvora-Key'); });
  it.each(['0.0.0.0', '::', '127.0.0.1', 'sigvora.internal', 'service-1'])('accepts explicit valid host %s', (host) => expect(parseTelegraphProductionConfig({ ...config, host }).host).toBe(host));
  it.each([undefined, '', ' ', 'https://example.com', 'host/path', '*.example.com', '-bad.example', 'bad-.example'])('rejects malformed or missing host %#', (host) => expect(() => parseTelegraphProductionConfig({ ...config, host })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_CONFIG_ERROR })));
  it.each([1, 49_191, 65_535])('accepts valid port %i', (port) => expect(parseTelegraphProductionConfig({ ...config, port }).port).toBe(port));
  it.each([undefined, 0, -1, 65_536, 49_191.5, Number.NaN, '49191'])('rejects invalid port %#', (port) => expect(() => parseTelegraphProductionConfig({ ...config, port })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_CONFIG_ERROR })));
  it.each([undefined, '', 'short'])('rejects missing, empty, or undersized API key %#', (value) => expect(() => parseTelegraphProductionConfig({ ...config, apiKey: value })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_CONFIG_ERROR })));
  it('rejects unknown config fields', () => expect(() => parseTelegraphProductionConfig({ ...config, mode: 'private' })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_CONFIG_ERROR })));
  it('loads only dedicated production variables', () => expect(loadTelegraphProductionConfig({ SIGVORA_TELEGRAPH_PRODUCTION_HOST: '0.0.0.0', SIGVORA_TELEGRAPH_PRODUCTION_PORT: '49191', SIGVORA_TELEGRAPH_API_KEY: apiKey, HOST: 'bad.invalid', PORT: '1', OPENAI_API_KEY: 'ignored', SIGVORA_TELEGRAPH_PRIVATE_HOST: '127.0.0.1', SIGVORA_TELEGRAPH_PRIVATE_PORT: '2', SIGVORA_TELEGRAPH_PRIVATE_AUTH_SECRET: 'ignored' })).toEqual(config));
  it.each([{}, { SIGVORA_TELEGRAPH_PRODUCTION_HOST: '0.0.0.0', SIGVORA_TELEGRAPH_API_KEY: apiKey }, { SIGVORA_TELEGRAPH_PRODUCTION_PORT: '49191', SIGVORA_TELEGRAPH_API_KEY: apiKey }, { SIGVORA_TELEGRAPH_PRODUCTION_HOST: '0.0.0.0', SIGVORA_TELEGRAPH_PRODUCTION_PORT: '49191' }])('fails closed instead of using generic/private fallback %#', (environment) => expect(() => loadTelegraphProductionConfig(environment)).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_CONFIG_ERROR })));
});

describe('Phase 5.8.4D.23 constant-time production authentication', () => {
  it('accepts the exact fictional production credential', () => expect(safeProductionCredential(apiKey, apiKey)).toBe(true));
  it.each([undefined, '', 'TEST_AUTH_MARKER_WRONG456_UNIQUE', ['TEST_AUTH_MARKER_QQQ456_UNIQUE']])('rejects malformed credential %#', (candidate) => expect(safeProductionCredential(candidate, apiKey)).toBe(false));
  it('uses Node digest and timing-safe primitives rather than direct credential equality', () => { const source = readFileSync('src/telegraph/production-server.ts', 'utf8'); expect(source).toMatch(/createHash\('sha256'\)/); expect(source).toMatch(/timingSafeEqual/); expect(source).not.toMatch(/candidate\s*===\s*expected|candidateValue\s*===\s*expected/); });
});

describe('Phase 5.8.4D.23 authentication firewall and analysis', () => {
  it.each([
    ['missing', {}], ['wrong', { 'X-Sigvora-Key': 'TEST_AUTH_MARKER_WRONG456_UNIQUE' }], ['empty', { 'X-Sigvora-Key': '' }],
    ['bearer substitute', { Authorization: `Bearer ${apiKey}` }], ['payment substitute', { 'PAYMENT-SIGNATURE': apiKey }],
  ])('returns 401 and invokes D.20 zero times for %s authentication', async (_name, headers) => {
    const invokeHandler = vi.fn(handleTelegraphMinerRequest);
    const response = await app({ http: { invokeHandler } }).inject({ method: 'POST', url: '/analyze', headers, payload: { input: { content: 'Hello.' } } });
    expect(response.statusCode).toBe(401); expect(response.json()).toMatchObject({ status: 'TRANSPORT_FAILURE', error: { code: 'TRANSPORT_UNAUTHORIZED', message: 'Transport authorization failed.' } }); expect(invokeHandler).not.toHaveBeenCalled(); expect(response.body).not.toContain(apiKey);
  });
  it('does not treat secret-like request content as authentication', async () => { const invokeHandler = vi.fn(handleTelegraphMinerRequest); const response = await app({ http: { invokeHandler } }).inject({ method: 'POST', url: '/analyze', payload: { input: { content: apiKey } } }); expect(response.statusCode).toBe(401); expect(invokeHandler).not.toHaveBeenCalled(); expect(response.body).not.toContain(apiKey); });
  it('executes the existing analytical stack once with the correct header', async () => { const invokeHandler = vi.fn(handleTelegraphMinerRequest); const response = await app({ http: { invokeHandler } }).inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Hello, we can continue tomorrow.' } } }); expect(response.statusCode).toBe(200); expect(invokeHandler).toHaveBeenCalledOnce(); expect(response.json()).toMatchObject({ kind: 'ANALYSIS_WITH_DECISION', label: 'insufficient_evidence' }); expect(response.body).not.toContain(apiKey); });
});

describe('Phase 5.8.4D.23 fixed health and readiness probes', () => {
  it('serves unauthenticated fixed health without analysis', async () => { const invokeHandler = vi.fn(handleTelegraphMinerRequest); const response = await app({ http: { invokeHandler } }).inject({ method: 'GET', url: '/healthz?noise=TEST_ENV_MARKER' }); expect(response.statusCode).toBe(200); expect(response.json()).toEqual(TELEGRAPH_PRODUCTION_HEALTH); expect(invokeHandler).not.toHaveBeenCalled(); expect(response.body).not.toMatch(/TEST_ENV_MARKER|host|port|secret|config|version|path|stack/i); });
  it('serves unauthenticated fixed readiness without analysis', async () => { const invokeHandler = vi.fn(handleTelegraphMinerRequest); const response = await app({ http: { invokeHandler } }).inject({ method: 'GET', url: '/readyz' }); expect(response.statusCode).toBe(200); expect(response.json()).toEqual(TELEGRAPH_PRODUCTION_READY); expect(invokeHandler).not.toHaveBeenCalled(); });
  it('fails readiness closed with a fixed response when the bounded readiness dependency says no', async () => { const response = await app({ isReady: () => false }).inject({ method: 'GET', url: '/readyz' }); expect(response.statusCode).toBe(503); expect(response.json()).toEqual(TELEGRAPH_PRODUCTION_NOT_READY); });
  it('sanitizes a readiness dependency exception', async () => { const response = await app({ isReady: () => { throw new Error('C:\\private\\source.ts /srv/private TEST_SEED_MARKER_XYZ'); } }).inject({ method: 'GET', url: '/readyz' }); expect(response.statusCode).toBe(503); expect(response.json()).toEqual(TELEGRAPH_PRODUCTION_NOT_READY); expect(response.body).not.toMatch(/private|source|TEST_SEED|stack/i); });
  it.each(['/healthz', '/readyz'])('rejects POST to probe %s', async (url) => { const response = await app().inject({ method: 'POST', url, headers: authorized, payload: { secret: apiKey } }); expect(response.statusCode).toBe(404); expect(response.body).not.toContain(apiKey); });
});

describe('Phase 5.8.4D.23 exact analytical preservation', () => {
  const common = { evidenceSummary: ['synthetic summary'], uncertainty: ['synthetic uncertainty'], reviewRecommended: false, recommendedActions: ['verify_independently'] as Array<'verify_independently'>, degradationReasons: [], versions: { telegraphAdapter: '5.8.4D.17' as const, runtimeContract: 'synthetic', extractionBoundary: 'synthetic', handoffBoundary: 'synthetic', fusionPolicyBaseline: 'synthetic' } };
  const cases: Array<[string, TelegraphAdapterResponse, Record<string, unknown>]> = [
    ['SUCCESS', { status: 'SUCCESS', degraded: false, verdict: 'fraud', confidence: 0.91, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'STRONG', reasonCodes: ['PUBLIC_SUCCESS'], ...common }, { kind: 'ANALYSIS_WITH_DECISION', label: 'fraud', confidence: 0.91, reason: 'PUBLIC_SUCCESS', analysis: { result: { status: 'SUCCESS' } } }],
    ['INSUFFICIENT', { status: 'INSUFFICIENT', degraded: false, verdict: 'insufficient_evidence', confidence: 0.41, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'LOW', reasonCodes: ['PUBLIC_INSUFFICIENT'], ...common }, { kind: 'ANALYSIS_WITH_DECISION', label: 'insufficient_evidence', confidence: 0.41, reason: 'PUBLIC_INSUFFICIENT', analysis: { result: { status: 'INSUFFICIENT' } } }],
    ['DEGRADED decision', { status: 'DEGRADED', degraded: true, verdict: 'suspicious', confidence: 0.62, confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'MODERATE', reasonCodes: ['PUBLIC_DEGRADED'], ...common, degradationReasons: ['MATERIAL_UNCERTAINTY'] }, { kind: 'ANALYSIS_WITH_DECISION', label: 'suspicious', confidence: 0.62, reason: 'PUBLIC_DEGRADED', analysis: { result: { status: 'DEGRADED' } } }],
    ['DEGRADED no decision', { status: 'DEGRADED', degraded: true, reasonCodes: ['MATERIAL_UNCERTAINTY'], ...common, degradationReasons: ['MATERIAL_UNCERTAINTY'] }, { kind: 'ANALYSIS_WITHOUT_DECISION', analysis: { result: { status: 'DEGRADED' } } }],
    ['FAILURE', { status: 'FAILURE', degraded: false, reasonCodes: ['INVALID_INPUT'], evidenceSummary: [], uncertainty: [], reviewRecommended: true, recommendedActions: [], degradationReasons: [], versions: common.versions, safeFailure: { code: 'INVALID_INPUT', message: 'The request could not be analyzed.' } }, { kind: 'ANALYTICAL_FAILURE', analysis: { result: { status: 'FAILURE' } } }],
  ];
  it.each(cases)('preserves %s projection', async (_name, analysis, expected) => { const response = await app({ http: { handlerDependencies: { analyze: () => analysis } } }).inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Synthetic.' } } }); expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject(expected); });
});

describe('Phase 5.8.4D.23 startup, sanitization, and source boundaries', () => {
  it('sanitizes arbitrary analytical dependency failures', async () => { const marker = 'C:\\private\\source.ts /srv/private sk-fictional TEST_SEED_MARKER_XYZ PATH=private'; const response = await app({ http: { invokeHandler: () => { throw new Error(marker); } } }).inject({ method: 'POST', url: '/analyze', headers: authorized, payload: { input: { content: 'Hello.' } } }); expect(response.statusCode).toBe(500); expect(response.body).not.toMatch(/private|source\.ts|sk-fictional|TEST_SEED|PATH=|stack/i); });
  it('awaits explicit host/port and exposes deterministic idempotent close without a real bind', async () => { const built = buildTelegraphHttpApp(); const listen = vi.spyOn(built, 'listen').mockResolvedValue(); vi.spyOn(built.server, 'address').mockReturnValue({ address: '0.0.0.0', family: 'IPv4', port: 49_191 }); const buildApp = vi.fn(() => built); const handle = await startTelegraphProductionServer(config, { buildApp }); handles.push(handle); expect(buildApp).toHaveBeenCalledWith(config, expect.any(Object)); expect(listen).toHaveBeenCalledWith({ host: '0.0.0.0', port: 49_191 }); await handle.close(); await expect(handle.close()).resolves.toBeUndefined(); });
  it('returns only a safe startup code for arbitrary listen failure', async () => { const built = buildTelegraphHttpApp(); vi.spyOn(built, 'listen').mockRejectedValue(new Error('C:\\private\\source.ts /srv/private sk-fictional STACK')); await expect(startTelegraphProductionServer(config, { buildApp: () => built })).rejects.toEqual(expect.objectContaining({ code: TELEGRAPH_PRODUCTION_STARTUP_ERROR, message: TELEGRAPH_PRODUCTION_STARTUP_ERROR })); });
  it('keeps private and production modules structurally separate', () => { const production = ['src/telegraph/production-config.ts', 'src/telegraph/production-server.ts', 'src/telegraph/production-server-cli.ts'].map((path) => readFileSync(path, 'utf8')).join('\n'); const privateSource = ['src/telegraph/private-server.ts', 'src/telegraph/private-server-cli.ts'].map((path) => readFileSync(path, 'utf8')).join('\n'); expect(production).not.toMatch(/private-server/); expect(privateSource).not.toMatch(/production-(?:config|server)/); });
  it('contains no provider, V1, outbound network, wallet, payment, registration, deployment, worker, queue, or rate implementation', () => { const source = ['src/telegraph/production-config.ts', 'src/telegraph/production-server.ts', 'src/telegraph/production-server-cli.ts'].map((path) => readFileSync(path, 'utf8')).join('\n'); expect(source).toMatch(/buildTelegraphHttpApp/); expect(source).not.toMatch(/OpenAI|providers?\/|analyzer\.js|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|wallet|signTransaction|x402|ERC-8183|registerMiner|deploy\s*\(|worker_threads|Worker\s*\(|queue|rateLimit|dotenv|\.env['"]/i); });
});
