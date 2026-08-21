import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EvidenceClaim } from '../src/fusion-v2/evidence.js';
import type { EvidenceUncertainty } from '../src/fusion-v2/uncertainty.js';
import { adaptAnalyzeInputToRuntimeV2, RUNTIME_V2_STAGE_ORDER } from '../src/runtime-v2/contracts.js';
import { DEFAULT_RUNTIME_V2_DEPENDENCIES, runOfflineRuntimeV2, runtimeV2AnalyticalFields, type RuntimeV2OrchestratorDependencies } from '../src/runtime-v2/orchestrator.js';
import { FUSION_V2_REFREEZE_BASELINE_5_8_4D8 } from './policy/fusion-v2-refreeze-baseline-5-8-4d8.js';

const input = (content: string) => adaptAnalyzeInputToRuntimeV2({ content });
const dependencies = (overrides: Partial<RuntimeV2OrchestratorDependencies>): RuntimeV2OrchestratorDependencies => ({ ...DEFAULT_RUNTIME_V2_DEPENDENCIES, ...overrides });
const decisionOf = (result: ReturnType<typeof runOfflineRuntimeV2>) => result.status === 'failure' ? undefined : result.decision;

const materialUncertainty = (): EvidenceUncertainty => ({
  id: 'synthetic:material', type: 'semantic_ambiguity', materiality: 'high', relatedEvidenceIds: [],
  affectsFraudEscalation: false, affectsSafeEligibility: true, resolvable: true, reasonCode: 'SYNTHETIC_MATERIAL_LIMITATION',
});

describe('Phase 5.8.4D.11 bounded offline Runtime V2 orchestrator', () => {
  it('returns a bounded invalid-input failure when no usable textual source exists', () => {
    const result = runOfflineRuntimeV2(adaptAnalyzeInputToRuntimeV2({ content: '   ' }));
    expect(result).toMatchObject({ status: 'failure', reasonCodes: ['invalid_input'], safeError: { stage: 'runtime_input' }, fallback: { fallbackUsed: false } });
  });

  it('treats a submitted URL as text and never resolves or fetches it', () => {
    const runtimeInput = adaptAnalyzeInputToRuntimeV2({ url: 'https://example.test/submitted-path' });
    const result = runOfflineRuntimeV2(runtimeInput);
    expect(runtimeInput.sourceSemantics).toBe('submitted_text_only');
    expect(result.status).not.toBe('failure');
    expect(readFileSync('src/runtime-v2/orchestrator.ts', 'utf8')).not.toMatch(/fetch\s*\(|https?:\/\//);
  });

  it('runs the complete deterministic offline path successfully', () => {
    const result = runOfflineRuntimeV2(input('Please send 25 USDT to the listed wallet.'));
    expect(result.status).toBe('success');
    expect(decisionOf(result)?.label).not.toBe('likely_safe');
    expect(result.fallback).toEqual({ requestedMode: 'fusion_v2', executedMode: 'fusion_v2', fallbackUsed: false });
  });

  it('keeps clean zero evidence as insufficient evidence rather than legitimacy', () => {
    const result = runOfflineRuntimeV2(input('Hello, we can continue our ordinary conversation tomorrow.'));
    expect(result.status).toBe('success');
    expect(decisionOf(result)).toMatchObject({ label: 'insufficient_evidence', legitimacyEvidenceIds: [] });
    expect(result.diagnostics.mappedClaimCount).toBe(0);
  });

  it('allows likely-safe eligibility only through affirmative standard-process evidence', () => {
    const result = runOfflineRuntimeV2(input('Refunds are returned to the original payment method.'));
    expect(result.status).toBe('success');
    expect(decisionOf(result)?.label).toBe('likely_safe');
    expect(decisionOf(result)?.legitimacyEvidenceIds.length).toBeGreaterThan(0);
    expect(result.diagnostics.protectedFindingCount).toBe(0);
  });

  it('preserves direct credential provenance into frozen protected-risk classification', () => {
    let claims: readonly EvidenceClaim[] = [];
    const result = runOfflineRuntimeV2(input('For account recovery, provide the recovery phrase to the technician.'), dependencies({
      deduplicate: (items) => { claims = items; return DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate(items); },
    }));
    expect(decisionOf(result)?.label).toBe('fraud');
    expect(result.diagnostics.protectedFindingCount).toBeGreaterThan(0);
    expect(claims.some((item) => item.identity.family === 'credential_request' && item.provenance.origin === 'deterministic_rule' && item.provenance.protected === false)).toBe(true);
  });

  it('preserves composite dependence without manufacturing independence', () => {
    let claims: readonly EvidenceClaim[] = [];
    const result = runOfflineRuntimeV2(input('The job position requires applicants to pay a 50 dollar onboarding fee before starting the job.'), dependencies({
      deduplicate: (items) => { claims = items; return DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate(items); },
    }));
    expect(result.status).toBe('degraded');
    expect(claims.length).toBeGreaterThanOrEqual(2);
    expect(claims.filter((item) => item.provenance.independence === 'undetermined').length).toBeGreaterThanOrEqual(2);
    expect(result.diagnostics.withholdingReasons).toContain('HELPER_ENDPOINT_ONLY');
  });

  it('composes material review uncertainty and returns a degraded reviewed result', () => {
    let eligibilityUncertainty: readonly EvidenceUncertainty[] = [];
    const result = runOfflineRuntimeV2(input('A quoted request says “provide your password” without identifying its speaker.'), dependencies({
      handoff: (graph, observability) => {
        const actual = DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff(graph, observability);
        return { ...actual, materialReviewUncertainty: [...actual.materialReviewUncertainty, materialUncertainty()] };
      },
      eligibility: (set, uncertainty, support) => { eligibilityUncertainty = uncertainty; return DEFAULT_RUNTIME_V2_DEPENDENCIES.eligibility(set, uncertainty, support); },
    }));
    expect(result.status).toBe('degraded');
    expect(result.status === 'degraded' ? result.reasonCodes : []).toContain('material_uncertainty');
    expect(eligibilityUncertainty.some((item) => item.id === 'synthetic:material')).toBe(true);
    expect(result.diagnostics.materialUncertaintyCount).toBeGreaterThan(0);
    expect(decisionOf(result)?.reviewRecommended).toBe(true);
  });

  it('passes valid deterministic relationship support into frozen mechanism evaluation', () => {
    let supportCount = 0;
    const result = runOfflineRuntimeV2(input('The job position requires applicants to pay a 50 dollar onboarding fee before starting the job.'), dependencies({
      eligibility: (set, uncertainty, support) => { supportCount = support.length; return DEFAULT_RUNTIME_V2_DEPENDENCIES.eligibility(set, uncertainty, support); },
    }));
    expect(supportCount).toBeGreaterThan(0);
    expect(result.status).not.toBe('failure');
    expect(result.diagnostics.mechanismCount).toBeGreaterThan(0);
  });

  it('fails closed on an unresolved mechanism constituent', () => {
    const result = runOfflineRuntimeV2(input('Please send 25 USDT to the listed wallet.'), dependencies({
      handoff: (graph, observability) => {
        const actual = DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff(graph, observability);
        return { ...actual, mechanismSupport: [{ relationshipType: 'REQUIRED_FOR', constituentEvidenceIds: ['event:missing'], sourceSpan: { field: 'content', start: 0, end: 2 }, sourceOccurrence: 0, explicitness: 'explicit', framingOperative: true, conflictState: 'none', origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: ['synthetic:r'] }] };
      },
    }));
    expect(result).toMatchObject({ status: 'failure', reasonCodes: ['authority_firewall_failure'], fallback: { fallbackUsed: false } });
  });

  it('withholds helper-only entities and rejects intentionally leaked helper claims', () => {
    let deduplicatedIds: string[] = [];
    const result = runOfflineRuntimeV2(input('The job position requires applicants to pay a 50 dollar onboarding fee before starting the job.'), dependencies({
      handoff: (graph, observability) => {
        const actual = DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff(graph, observability);
        const helper = actual.diagnostics.withheldEvents.find((item) => item.reasonCode === 'HELPER_ENDPOINT_ONLY');
        const template = actual.claims[0];
        if (!helper || !template) return actual;
        const leaked: EvidenceClaim = { ...template, id: `extraction-v2:${helper.canonicalEventId}`, identity: { ...template.identity, source: { ...template.identity.source }, ...(template.identity.anchor ? { anchor: { ...template.identity.anchor } } : {}) }, provenance: { ...template.provenance, relatedEvidenceIds: [] } };
        return { ...actual, claims: [...actual.claims, leaked] };
      },
      deduplicate: (claims) => { deduplicatedIds = claims.map((item) => item.id); return DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate(claims); },
    }));
    expect(result.status).toBe('degraded');
    expect(deduplicatedIds.some((id) => id.includes('canonical:event:1'))).toBe(false);
    expect(result.diagnostics.withholdingReasons).toContain('HELPER_ENDPOINT_ONLY');
  });

  it('withholds unsupported evidence without coercing it to a risk family', () => {
    let claims: readonly EvidenceClaim[] = [];
    const result = runOfflineRuntimeV2(input('Your refund is available.'), dependencies({
      deduplicate: (items) => { claims = items; return DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate(items); },
    }));
    expect(result.status).toBe('degraded');
    expect(result.diagnostics.withheldCount).toBeGreaterThan(0);
    expect(claims).toHaveLength(0);
    expect(decisionOf(result)?.label).toBe('insufficient_evidence');
  });

  it('fails closed before handoff when graph integrity is globally invalid', () => {
    let handoffCalled = false;
    const result = runOfflineRuntimeV2(input('Please send 25 USDT.'), dependencies({
      canonicalize: (events, relationships) => {
        const actual = DEFAULT_RUNTIME_V2_DEPENDENCIES.canonicalize(events, relationships);
        return { ...actual, integrity: { ...actual.integrity, integrityFailureCount: 1, issues: ['SYNTHETIC_FAILURE'] } };
      },
      handoff: (graph, observability) => { handoffCalled = true; return DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff(graph, observability); },
    }));
    expect(result).toMatchObject({ status: 'failure', reasonCodes: ['graph_integrity_failure'] });
    expect(handoffCalled).toBe(false);
  });

  it('rejects malformed claim provenance without mutating or replacing the claim', () => {
    let deduplicated: readonly EvidenceClaim[] = [];
    const result = runOfflineRuntimeV2(input('Please send 25 USDT.'), dependencies({
      handoff: (graph, observability) => {
        const actual = DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff(graph, observability); const first = actual.claims[0];
        if (!first) return actual;
        return { ...actual, claims: [{ ...first, identity: { ...first.identity, source: { ...first.identity.source }, anchor: { start: 5, end: 2 } } }] };
      },
      deduplicate: (claims) => { deduplicated = claims; return DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate(claims); },
    }));
    expect(result.status).toBe('degraded');
    expect(deduplicated).toHaveLength(0);
    expect(result.diagnostics.withholdingReasons).toContain('FIREWALL_AUTHORITATIVE_CLAIM_MALFORMED_PROVENANCE');
  });

  it('is deterministic after excluding timing metadata', () => {
    const repeated = Array.from({ length: 4 }, () => runtimeV2AnalyticalFields(runOfflineRuntimeV2(input('Please send 25 USDT to the listed wallet.'))));
    expect(repeated.slice(1)).toEqual(repeated.slice(0, -1));
  });

  it('returns explicit V2 failure without V1 fallback or provider invocation', () => {
    let providerCalls = 0;
    const result = runOfflineRuntimeV2(input('Synthetic extraction failure.'), dependencies({
      extract: () => { providerCalls += 0; throw new Error('sensitive internal error'); },
    }));
    expect(result).toMatchObject({ status: 'failure', reasonCodes: ['extraction_failure'], safeError: { code: 'RUNTIME_V2_EXTRACTION_FAILURE', stage: 'extraction_v2' }, fallback: { requestedMode: 'fusion_v2', executedMode: 'fusion_v2', fallbackUsed: false } });
    expect(providerCalls).toBe(0);
    expect(result.status === 'failure' ? result.safeError.message : '').not.toContain('sensitive internal error');
    expect(readFileSync('src/runtime-v2/orchestrator.ts', 'utf8')).not.toMatch(/providers\/|analyzeFraud|analyzeByMode|fetch\s*\(/);
  });

  it('includes complete version and bounded diagnostic metadata', () => {
    const result = runOfflineRuntimeV2(input('Please send 25 USDT.'));
    expect(result.versions).toEqual({ runtimeContract: '5.8.4D.10', extractionBoundary: 'extraction-v2-phases-5.0-to-5.4', handoffBoundary: 'extraction-to-fusion-5.6.1', fusionPolicyBaseline: 'fusion-v2-refreeze-5.8.4D.8' });
    expect(result.diagnostics).toEqual(expect.objectContaining({ sourceCount: expect.any(Number), segmentCount: expect.any(Number), eventCount: expect.any(Number), relationshipCount: expect.any(Number), canonicalEventCount: expect.any(Number), mappedClaimCount: expect.any(Number), withheldCount: expect.any(Number), withholdingReasons: expect.any(Array), uncertaintyCount: expect.any(Number), materialUncertaintyCount: expect.any(Number), protectedFindingCount: expect.any(Number), mechanismCount: expect.any(Number), reviewReasonCodes: expect.any(Array), degraded: expect.any(Boolean), stageTimings: expect.any(Array) }));
    expect(result.diagnostics).not.toHaveProperty('rawInput');
  });

  it('executes observable stages in the frozen order and records total timing last', () => {
    const calls: string[] = [];
    const wrap = <A extends unknown[], R>(name: string, fn: (...args: A) => R) => (...args: A): R => { calls.push(name); return fn(...args); };
    const result = runOfflineRuntimeV2(input('Please send 25 USDT.'), dependencies({
      extract: wrap('extraction_v2', DEFAULT_RUNTIME_V2_DEPENDENCIES.extract), canonicalize: wrap('canonical_extraction_graph', DEFAULT_RUNTIME_V2_DEPENDENCIES.canonicalize),
      handoff: wrap('extraction_to_fusion_handoff', DEFAULT_RUNTIME_V2_DEPENDENCIES.handoff), firewall: wrap('runtime_authority_firewall', DEFAULT_RUNTIME_V2_DEPENDENCIES.firewall),
      deduplicate: wrap('evidence_deduplication', DEFAULT_RUNTIME_V2_DEPENDENCIES.deduplicate), eligibility: wrap('v2_eligibility', DEFAULT_RUNTIME_V2_DEPENDENCIES.eligibility), decide: wrap('final_v2_decision', DEFAULT_RUNTIME_V2_DEPENDENCIES.decide),
    }));
    expect(calls).toEqual(['extraction_v2', 'canonical_extraction_graph', 'extraction_to_fusion_handoff', 'runtime_authority_firewall', 'evidence_deduplication', 'v2_eligibility', 'final_v2_decision']);
    const recorded = result.diagnostics.stageTimings.map((item) => item.stage);
    expect(recorded).toEqual(RUNTIME_V2_STAGE_ORDER.filter((stage) => !['runtime_input', 'runtime_v2_result'].includes(stage)).concat('runtime_v2_result'));
    expect(result.diagnostics.stageTimings.every((item) => typeof item.durationMs === 'number' && item.durationMs >= 0)).toBe(true);
  });

  it('keeps all 18 frozen Fusion V2 files byte-identical', () => {
    for (const [path, expected] of Object.entries(FUSION_V2_REFREEZE_BASELINE_5_8_4D8.fusionSourceSha256)) expect(createHash('sha256').update(readFileSync(path)).digest('hex'), path).toBe(expected);
  });
});
