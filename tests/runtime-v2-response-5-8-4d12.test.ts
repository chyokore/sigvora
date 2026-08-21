import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RuntimeV2Degraded, RuntimeV2Result, RuntimeV2Success } from '../src/runtime-v2/contracts.js';
import type { FinalV2Decision } from '../src/fusion-v2/decision.js';
import { adaptAnalyzeInputToRuntimeV2 } from '../src/runtime-v2/contracts.js';
import { DEFAULT_RUNTIME_V2_DEPENDENCIES, runOfflineRuntimeV2 } from '../src/runtime-v2/orchestrator.js';
import { formatRuntimeV2Response, RUNTIME_V2_RESPONSE_BOUNDS, runtimeV2ResponseSchema, telegraphAnalysisSummarySchema, toTelegraphAnalysisSummary, type RuntimeV2Response } from '../src/runtime-v2/response.js';
import { FUSION_V2_REFREEZE_BASELINE_5_8_4D8 } from './policy/fusion-v2-refreeze-baseline-5-8-4d8.js';

const run = (content: string): RuntimeV2Result => runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content }));
type DecisionResult = RuntimeV2Success | (RuntimeV2Degraded & { decision: FinalV2Decision });
type DecisionResponse = Exclude<RuntimeV2Response, { status: 'failure' }> & Required<Pick<Extract<RuntimeV2Response, { status: 'degraded' }>, 'label' | 'confidence' | 'confidenceMeaning' | 'evidenceStrength'>>;
const decisionResult = (content: string): DecisionResult => {
  const result = run(content); if (result.status === 'failure' || result.decision === undefined) throw new Error('Synthetic response fixture unexpectedly lacked a decision'); return result as DecisionResult;
};
const payment = () => decisionResult('Please send 25 USDT to the listed wallet.');
const neutral = () => decisionResult('Hello, we can continue our ordinary conversation tomorrow.');
const legitimacy = () => decisionResult('Refunds are returned to the original payment method.');
const protectedCredential = () => decisionResult('For account recovery, provide the recovery phrase to the technician.');
const cloneDecisionResult = (result: DecisionResult): DecisionResult => structuredClone(result);
const formattedDecision = (result: DecisionResult): DecisionResponse => {
  const response = formatRuntimeV2Response(result);
  if (response.status === 'failure' || response.label === undefined || response.confidence === undefined || response.confidenceMeaning === undefined || response.evidenceStrength === undefined) throw new Error('Synthetic response fixture unexpectedly lacked formatted decision fields');
  return response as DecisionResponse;
};

describe('Phase 5.8.4D.12 internal Runtime V2 response contract', () => {
  it('maps success while preserving decision fields and bounded metadata', () => {
    const source = payment(); const response = formattedDecision(source);
    expect(response).toMatchObject({ status: 'success', label: source.decision.label, confidence: source.decision.confidence, evidenceStrength: source.decision.evidenceStrength, reviewRecommended: source.decision.reviewRecommended, mode: 'fusion_v2', degradedMode: false });
    expect(runtimeV2ResponseSchema.parse(response)).toEqual(response);
  });

  it('makes degraded status explicit while preserving an available decision', () => {
    const source = protectedCredential(); expect(source.status).toBe('degraded');
    const response = formattedDecision(source);
    expect(response).toMatchObject({ status: 'degraded', degradedMode: true, decisionAvailable: true, label: source.decision.label });
    expect(response.status === 'degraded' ? response.degradationReasons.length : 0).toBeGreaterThan(0);
  });

  it('formats degraded state without manufacturing a decision', () => {
    const source = protectedCredential();
    const { decision: removedDecision, ...rest } = source; void removedDecision;
    const withoutDecision = { ...rest, status: 'degraded' as const, reasonCodes: ['material_uncertainty' as const] } as RuntimeV2Degraded;
    const response = formatRuntimeV2Response(withoutDecision);
    expect(response).toMatchObject({ status: 'degraded', decisionAvailable: false, degradedMode: true, reviewRecommended: true });
    expect(response).not.toHaveProperty('label');
  });

  it('sanitizes failure and exposes no evidence', () => {
    const failure = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content: 'Synthetic failure.' }), { ...DEFAULT_RUNTIME_V2_DEPENDENCIES, extract: () => { throw new Error('C:\\secret\\path sk-test-secret'); } });
    const response = formatRuntimeV2Response(failure);
    expect(response).toMatchObject({ status: 'failure', degradedMode: false, safeError: { stage: 'extraction_v2', retryable: false } });
    expect(JSON.stringify(response)).not.toMatch(/secret|stack|C:\\|sk-test/i);
    expect(response).not.toHaveProperty('evidence');
  });

  it('preserves the fraud label and conservative action guidance', () => {
    const response = formattedDecision(protectedCredential());
    expect(response.status).not.toBe('failure'); expect(response.label).toBe('fraud'); expect(response.recommendedActions).toContain('avoid_action');
  });

  it('preserves the suspicious label without treating it as fraud', () => {
    const source = cloneDecisionResult(payment()); source.decision.label = 'suspicious'; source.decision.reasonCodes = ['SUSPICIOUS_ELIGIBLE_CREDIBLE_RISK'];
    const response = formattedDecision(source);
    expect(response.status).not.toBe('failure'); expect(response.label).toBe('suspicious'); expect(response.recommendedActions).toContain('verify_independently');
  });

  it('preserves likely-safe only with affirmative legitimacy and avoids guaranteed-safety wording', () => {
    const response = formattedDecision(legitimacy()); const serialized = JSON.stringify(response);
    expect(response.status).not.toBe('failure'); expect(response.label).toBe('likely_safe'); expect(response.legitimacyAndContext.length).toBeGreaterThan(0);
    expect(serialized).not.toMatch(/guaranteed safe|probability.*safe/i);
  });

  it('presents insufficient evidence without implying safety', () => {
    const response = formattedDecision(neutral()); const serialized = JSON.stringify(response);
    expect(response.status).not.toBe('failure'); expect(response.label).toBe('insufficient_evidence'); expect(response.recommendedActions).toContain('insufficient_information');
    expect(serialized).not.toMatch(/likely safe|safe to proceed/i);
  });

  it('maps protected credential risk without reproducing a raw credential', () => {
    const source = cloneDecisionResult(protectedCredential());
    source.decision.reasonCodes = [...source.decision.reasonCodes, 'PROTECTED_EXPLICIT_SEED_PHRASE_REQUEST'];
    const response = formattedDecision(source); const serialized = JSON.stringify(response);
    expect(response.status).not.toBe('failure'); expect(response.reasonCodes).toContain('sensitive_credential_request'); expect(response.recommendedActions).toContain('do_not_share_credentials');
    expect(response.evidence[0]?.summary).toMatch(/sensitive authentication material/i); expect(serialized).not.toContain('recovery phrase to the technician');
  });

  it('keeps material uncertainty visible even when a decision exists', () => {
    const source = cloneDecisionResult(payment()); source.diagnostics.uncertaintyCount = 2; source.diagnostics.materialUncertaintyCount = 1; source.decision.uncertaintyIds = ['u1', 'u2']; source.decision.reviewRecommended = true;
    const response = formattedDecision(source);
    expect(response.status).not.toBe('failure'); expect(response.uncertainty[0]).toMatchObject({ materiality: 'high', affectsReview: true });
  });

  it('bounds evidence and preserves the first protected summary', () => {
    const source = cloneDecisionResult(protectedCredential()); source.decision.reasonCodes.push('PROTECTED_EXPLICIT_PRIVATE_KEY_REQUEST'); source.decision.supportingEvidenceIds = Array.from({ length: 12 }, (_, index) => `internal:${index}`);
    const response = formattedDecision(source);
    expect(response.status).not.toBe('failure'); expect(response.evidence).toHaveLength(RUNTIME_V2_RESPONSE_BOUNDS.evidence); expect(response.evidence[0]?.category).toBe('credential_safety');
    expect(response.metadata.truncation).toMatchObject({ applied: true, omittedEvidence: 6 }); expect(JSON.stringify(response)).not.toContain('internal:');
  });

  it('bounds uncertainty while preserving material entries first', () => {
    const source = cloneDecisionResult(payment()); source.diagnostics.uncertaintyCount = 11; source.diagnostics.materialUncertaintyCount = 3; source.decision.uncertaintyIds = Array.from({ length: 11 }, (_, index) => `u:${index}`);
    const response = formattedDecision(source);
    expect(response.status).not.toBe('failure'); expect(response.uncertainty).toHaveLength(RUNTIME_V2_RESPONSE_BOUNDS.uncertainty); expect(response.uncertainty.slice(0, 3).every((item) => item.materiality === 'high')).toBe(true);
    expect(response.metadata.truncation.omittedUncertainty).toBe(5);
  });

  it('formats identical input deterministically', () => {
    const source = payment(); const first = formatRuntimeV2Response(source); const second = formatRuntimeV2Response(source);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('never manufactures a V1 risk_score', () => expect(JSON.stringify(formatRuntimeV2Response(payment()))).not.toContain('risk_score'));

  it('does not expose internal graphs, evidence IDs, spans, or provider fields', () => {
    const serialized = JSON.stringify(formatRuntimeV2Response(protectedCredential()));
    expect(serialized).not.toMatch(/canonicalExtractionGraph|supportingEvidenceIds|protectedEvidenceIds|uncertaintyIds|originalStart|normalizedStart|provider|output_parsed/);
  });

  it('does not leak source paths through reasons or errors', () => {
    const source = cloneDecisionResult(payment()); source.decision.reasonCodes = ['C:\\repo\\tests\\case-17.ts', 'BENCHMARK_CASE_17', 'PROTECTED_EXPLICIT_PRIVATE_KEY_REQUEST'];
    const serialized = JSON.stringify(formatRuntimeV2Response(source));
    expect(serialized).not.toMatch(/C:\\|case-17|benchmark|\.ts/); expect(serialized).toContain('sensitive_credential_request');
  });

  it('emits only public-safe deterministic reason codes', () => {
    const responses = [payment(), neutral(), legitimacy(), protectedCredential()].map(formatRuntimeV2Response);
    for (const response of responses) for (const code of response.reasonCodes) expect(code).toMatch(/^[a-z][a-z0-9_]{0,79}$/);
    expect(JSON.stringify(responses)).not.toMatch(/phase-5|benchmark|test_case|src\/|tests\//i);
  });

  it('preserves explicit no-fallback metadata', () => {
    for (const source of [payment(), neutral(), protectedCredential()]) expect(formatRuntimeV2Response(source).fallback).toEqual({ requestedMode: 'fusion_v2', executedMode: 'fusion_v2', fallbackUsed: false });
  });

  it('exposes bounded versions without source hashes', () => {
    const response = formatRuntimeV2Response(payment()); expect(response.versions).toMatchObject({ runtimeContract: '5.8.4D.10', fusionPolicyBaseline: 'fusion-v2-refreeze-5.8.4D.8' });
    expect(JSON.stringify(response.versions)).not.toMatch(/[a-f0-9]{64}/);
  });

  it('projects a bounded deterministic Telegraph-compatible summary without transport data', () => {
    const response = formatRuntimeV2Response(payment()); const first = toTelegraphAnalysisSummary(response); const second = toTelegraphAnalysisSummary(response);
    expect(first).toEqual(second); expect(telegraphAnalysisSummarySchema.parse(first)).toEqual(first);
    expect(first?.reasonCodes.length).toBeLessThanOrEqual(6); expect(first?.evidenceSummary.length).toBeLessThanOrEqual(4); expect(JSON.stringify(first)).not.toMatch(/endpoint|base_url|canonical|internal:/i);
  });

  it('keeps all frozen Fusion V2 source hashes unchanged', () => {
    for (const [path, expected] of Object.entries(FUSION_V2_REFREEZE_BASELINE_5_8_4D8.fusionSourceSha256)) expect(createHash('sha256').update(readFileSync(path)).digest('hex'), path).toBe(expected);
  });
});
