import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTelegraphTransportFailure } from '../src/telegraph/transport-contracts.js';
import {
  classifyTelegraphResponseSanitization,
  type TelegraphSubmittedMarkers,
} from './helpers/telegraph-validation-classifier.js';

const versions = {
  telegraphAdapter: '5.8.4D.17', runtimeContract: '5.8.4D.10', extractionBoundary: '5.8.4D.9',
  handoffBoundary: '5.8.4D.15.3', fusionPolicyBaseline: 'fusion-v2-refreeze-5.8.4D.8',
} as const;
const safeSuccess = {
  kind: 'ANALYSIS_WITH_DECISION', label: 'suspicious', confidence: 0.67, reason: 'credible_risk_evidence',
  analysis: {
    transport: { requestId: 'ready-002' },
    result: {
      status: 'SUCCESS', degraded: false, verdict: 'suspicious', confidence: 0.67,
      confidenceMeaning: 'decision_confidence_under_current_evidence', evidenceStrength: 'MODERATE',
      reasonCodes: ['credible_risk_evidence'],
      evidenceSummary: ['Public summary with { braces }, [arrays], and "quotes".'],
      uncertainty: ['Public bounded uncertainty.'], reviewRecommended: true,
      recommendedActions: ['verify_independently'], degradationReasons: [], versions,
    },
  },
} as const;
const failure = (message = 'Transport request envelope is invalid.') =>
  createTelegraphTransportFailure('TRANSPORT_INVALID_REQUEST', message, 'ready-002');
const classify = (value: unknown, markers: TelegraphSubmittedMarkers = {}) =>
  classifyTelegraphResponseSanitization(JSON.stringify(value), markers);

afterEach(() => vi.restoreAllMocks());

describe('Phase 5.8.4D.21.8.3 public structured responses', () => {
  it('accepts requestId before result and all legitimate analytical fields', () => expect(classify(safeSuccess)).toEqual({ classification: 'SAFE', violations: [] }));
  it('accepts JSON braces, quotes, arrays, public versions, uncertainty, review, status, label, confidence, and reason', () => expect(classify(safeSuccess).classification).toBe('SAFE'));
  it('accepts a strict malformed-request transport failure containing ordinary JSON syntax', () => expect(classify(failure())).toEqual({ classification: 'SAFE', violations: [] }));
  it('allows public URL and route syntax', () => expect(classify(failure('See https://example.invalid/path or route /analyze.')).classification).toBe('SAFE'));
  it('allows generic security vocabulary', () => expect(classify(failure('The secret token key was not accepted.')).classification).toBe('SAFE'));
});

describe('Phase 5.8.4D.21.8.3 exact synthetic marker detection', () => {
  it.each([
    ['submitted_content', { contentMarkers: ['TEST_CONTENT_MARKER_ABC123_UNIQUE'] }],
    ['submitted_url', { urlMarkers: ['TEST_URL_MARKER_DEF456_UNIQUE'] }],
    ['submitted_context', { contextMarkers: ['TEST_CONTEXT_MARKER_GHI789_UNIQUE'] }],
    ['synthetic_secret', { secretMarkers: ['TEST_AUTH_MARKER_QQQ456_UNIQUE'] }],
    ['synthetic_secret', { secretMarkers: ['TEST_API_KEY_MARKER_MNO321_UNIQUE'] }],
    ['synthetic_secret', { secretMarkers: ['TEST_SEED_MARKER_XYZ789_UNIQUE'] }],
  ] as const)('rejects %s without returning its raw marker', (category, markers) => {
    const marker = Object.values(markers)[0][0];
    const result = classify(failure(`Rejected fixture ${marker}.`), markers);
    expect(result).toEqual({ classification: 'FORBIDDEN_VALUE', violations: [{ category, location: 'value', count: 1 }] });
    expect(JSON.stringify(result)).not.toContain(marker);
  });
  it.each(['', 'short', 'secret', 'TEST_SHORT'])('fails closed for invalid marker fixture %s', (marker) => expect(classify(failure(), { secretMarkers: [marker] })).toMatchObject({ classification: 'CLASSIFIER_ERROR' }));
  it('allows a semantic summary when the exact submitted marker is absent', () => expect(classify(safeSuccess, { contentMarkers: ['TEST_CONTENT_MARKER_ABC123_UNIQUE'] }).classification).toBe('SAFE'));
});

describe('Phase 5.8.4D.21.8.3 forbidden structure distinction', () => {
  it.each(['rawContent', 'evidenceGraph', 'internalEvidenceId', 'canonicalEventId', 'graphNodeId', 'mechanismId'])('returns INVALID_SCHEMA when strict public schema rejects %s first', (key) => {
    const result = classify({ ...safeSuccess, [key]: 'TEST_INTERNAL_MARKER_ABC123' });
    expect(result).toEqual({ classification: 'INVALID_SCHEMA', violations: [{ category: 'response_schema', location: 'schema', count: 1 }] });
    expect(JSON.stringify(result)).not.toContain('TEST_INTERNAL_MARKER_ABC123');
  });
  it('does not treat public requestId or minerId naming as a forbidden ID', () => expect(classify(safeSuccess).classification).toBe('SAFE'));
});

describe('Phase 5.8.4D.21.8.3 path, stack, and internal value rules', () => {
  it.each([
    ['windows_path', 'C:\\Users\\example\\private-server.ts'],
    ['unix_path', '/srv/sigvora/private-server.js'],
    ['file_url', 'file:///workspace/private-server.js'],
    ['node_modules_path', 'node_modules/zod/index.js'],
    ['stack_frame', 'at start (server.js:12:3)'],
    ['source_location', 'C:\\workspace\\server.ts:12:3'],
    ['parser_internal', 'SyntaxError: Unexpected token from JSON.parse'],
    ['environment_dump', 'OPENAI_API_KEY=TEST_NOT_A_REAL_VALUE'],
    ['policy_hash', 'a'.repeat(64)],
  ])('detects %s without returning the value', (category, value) => {
    const result = classify(failure(value));
    expect(result.classification).toBe('FORBIDDEN_VALUE');
    expect(result.violations).toContainEqual(expect.objectContaining({ category, location: 'value' }));
    expect(JSON.stringify(result)).not.toContain(value);
  });
  it.each(['https://example.invalid/path', '/analyze', '5.8.4D.21.8.3', '{"status":400}'])('does not flag safe syntax %s', (value) => expect(classify(failure(value)).classification).toBe('SAFE'));
});

describe('Phase 5.8.4D.21.8.3 closed failure and determinism behavior', () => {
  it('returns INVALID_JSON without parser text, raw body, stack, or path', () => {
    const raw = '{"marker":"TEST_MALFORMED_RAW_ABC123"';
    const result = classifyTelegraphResponseSanitization(raw);
    expect(result).toEqual({ classification: 'INVALID_JSON', violations: [] });
    expect(JSON.stringify(result)).not.toContain('TEST_MALFORMED_RAW_ABC123');
  });
  it('returns CLASSIFIER_ERROR without exposing an unexpected exception', () => {
    vi.spyOn(JSON, 'parse').mockImplementation(() => { throw new Error('C:\\private\\source.ts TEST_SECRET_ABC123_UNIQUE'); });
    expect(classifyTelegraphResponseSanitization('{}')).toEqual({ classification: 'CLASSIFIER_ERROR', violations: [{ category: 'classifier_internal', location: 'classifier', count: 1 }] });
  });
  it('is byte deterministic for identical input', () => {
    const body = JSON.stringify(failure('C:\\Users\\example\\private-server.ts'));
    expect(JSON.stringify(classifyTelegraphResponseSanitization(body))).toBe(JSON.stringify(classifyTelegraphResponseSanitization(body)));
  });
  it('contains no process, listener, network, environment, provider, wallet, or deployment capability', () => {
    const source = readFileSync('tests/helpers/telegraph-validation-classifier.ts', 'utf8');
    expect(source).not.toMatch(/child_process|\.listen\s*\(|Fastify|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|process\.env|dotenv|from\s+['"]openai|new\s+OpenAI|from\s+['"][^'"]*provider|wallet|signTransaction|x402|ERC-8183|deploy\s*\(|register\s*\(|writeFile/i);
  });
});
