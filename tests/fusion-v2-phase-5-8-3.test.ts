import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { auditIndependentConvergence, auditMechanisticConvergence, deduplicateEvidence, evaluateV2Eligibility, selectFinalV2Decision } from '../src/fusion-v2/index.js';
import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../src/extraction-v2/index.js';
import type { EvidenceClaim, EvidenceUncertainty, MechanismSupportFact } from '../src/fusion-v2/index.js';
import type { ExtractedEvidenceEvent, ExtractionObservability } from '../src/extraction-v2/index.js';
import { PHASE_5_8_3_POLICY_CORPUS } from './policy/phase-5-8-3-policy-development.js';

const claim = (id: string, family: EvidenceClaim['identity']['family'], severity: EvidenceClaim['severity'], independence: EvidenceClaim['provenance']['independence']): EvidenceClaim => ({ id, kind: 'OBSERVED_RISK_EVIDENCE', identity: { family, action: family === 'unrealistic_return' ? 'promise' : 'pay', target: family === 'unrealistic_return' ? 'return' : 'investment', source: { field: 'content', location: 'message' }, anchor: { text: id, start: id.length, end: id.length + 5 } }, severity, claim: id, evidenceExcerpt: id, provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence, relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false } });
const support = (ids: string[], extras: Partial<MechanismSupportFact> = {}): MechanismSupportFact => ({ relationshipType: 'PAYMENT_FOR', constituentEvidenceIds: ids, sourceSpan: { field: 'content', start: 0, end: 40 }, sourceOccurrence: 0, explicitness: 'explicit', framingOperative: true, conflictState: 'none', origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: ['relationship:0'], ...extras });
const dependentMechanism = () => {
  const set = deduplicateEvidence([claim('return', 'unrealistic_return', 'high', 'undetermined'), claim('payment', 'irreversible_payment', 'medium', 'undetermined')]);
  const fact = support(set.events.map((event) => event.id));
  const eligibility = evaluateV2Eligibility(set, [], [fact]);
  return { set, fact, eligibility };
};

describe('Phase 5.8.3 mechanistic integrity alignment', () => {
  it('accepts dependent event authority with exact bounded causal support', () => { const x = dependentMechanism(); expect(auditMechanisticConvergence(x.set, x.eligibility, [x.fact])).toMatchObject({ valid: true, everyConstituentHasEventAuthority: true, causalSupportValid: true }); });
  it.each([
    ['missing', () => []],
    ['malformed span', (f: MechanismSupportFact) => [{ ...f, sourceSpan: { field: 'content', start: 4, end: 4 } }]],
    ['unresolved conflict', (f: MechanismSupportFact) => [{ ...f, conflictState: 'conflicted' as const }]],
    ['wrong relationship', (f: MechanismSupportFact) => [{ ...f, relationshipType: 'OPTIONAL_FOR' }]],
    ['missing trace id', (f: MechanismSupportFact) => [{ ...f, extractionRelationshipIds: [] }]],
  ])('rejects %s causal support', (_name, mutate) => { const x = dependentMechanism(); const facts = mutate.length === 0 ? [] : mutate(x.fact); expect(auditMechanisticConvergence(x.set, x.eligibility, facts).valid).toBe(false); });
  it('does not let duplicate ids fill two slots', () => { const x = dependentMechanism(); const bad = { ...x.fact, constituentEvidenceIds: [x.fact.constituentEvidenceIds[0]!, x.fact.constituentEvidenceIds[0]!] }; expect(auditMechanisticConvergence(x.set, x.eligibility, [bad]).valid).toBe(false); });
  it('does not mutate identity, authority, independence, protection, or relationships', () => { const x = dependentMechanism(); const before = JSON.stringify(x.set); auditMechanisticConvergence(x.set, x.eligibility, [x.fact]); expect(JSON.stringify(x.set)).toBe(before); });
  it('preserves strict independent convergence requirements', () => { const set = deduplicateEvidence([claim('a','unrealistic_return','high','independent'), claim('b','credential_request','high','independent')]); const eligibility = evaluateV2Eligibility(set); expect(auditIndependentConvergence(set, eligibility)).toMatchObject({ valid: true, everySupportIndependent: true, excludesUndeterminedEvidence: true }); });
  it('rejects undetermined authority as independent convergence', () => { const set = deduplicateEvidence([claim('a','unrealistic_return','high','undetermined'), claim('b','credential_request','high','undetermined')]); expect(evaluateV2Eligibility(set).fraud.route).not.toBe('independent_convergence'); });
});

const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
const extracted = (family: ExtractedEvidenceEvent['family'], primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>): ExtractedEvidenceEvent => ({ extractionId: 'e', family, proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType, action: 'send', target: family === 'credential_request' ? 'seed phrase' : 'value', source: { field: 'content', segmentId: 's', originalStart: 0, originalEnd: 16, normalizedStart: 0, normalizedEnd: 16, evidenceText: 'send seed phrase' }, eventBoundary: { segmentIds: ['s'], boundaryText: 'send seed phrase', composite: false }, observedSeverity: 'high', explicitness: 'explicit', extractor: { layer: 'deterministic', extractorId: 'test', version: '5.8.3' }, framing, relationshipCandidateIds: [] });
const observability = (coverage: 'partial'|'unknown'): ExtractionObservability => ({ extractionCoverage: coverage, parsingConfidence: 0.5, unresolvedSpanCount: 1, unresolvedSegmentIds: ['s'], semanticExtractionAttempted: false, semanticExtractionOutcome: 'not_needed', unsupportedPatternDetected: false, unsupportedPatternClasses: [], extractorUncertainty: [] });

describe('Phase 5.8.3 material diagnostic bridge', () => {
  it('bridges material partial coverage into uncertainty, review, confidence, and safe blocking', () => {
    const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph([extracted('credential_request','credential')], []), observability('partial'));
    expect(handoff.materialReviewUncertainty).toContainEqual(expect.objectContaining({ type: 'extraction_coverage', affectsSafeEligibility: true }));
    const legitimacy = { ...claim('legit','standard_process','low','independent'), kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' as const };
    const set = deduplicateEvidence([legitimacy]); const eligibility = evaluateV2Eligibility(set, handoff.materialReviewUncertainty); const decision = selectFinalV2Decision(set, eligibility);
    expect(eligibility.likelySafe.eligible).toBe(false); expect(decision.reviewRecommended).toBe(true); expect(decision.reasonCodes).toContain('CONFIDENCE_HIGH_MATERIAL_UNCERTAINTY');
  });
  it('ignores harmless partial coverage without a material surface', () => {
    const benign = extracted('educational_context','educational_context');
    const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph([benign], []), observability('partial'));
    expect(handoff.diagnostics.materialLimitations).toHaveLength(0); expect(handoff.materialReviewUncertainty).toHaveLength(0);
  });
  it('coverage uncertainty cannot become evidence or protected authority', () => { const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph([extracted('credential_request','credential')], []), observability('unknown')); expect(handoff.claims.filter((item) => item.id.includes('coverage'))).toHaveLength(0); expect(handoff.claims.every((item) => !item.provenance.protected)).toBe(true); });
  it('diagnostic count alone cannot change confidence', () => { const set = deduplicateEvidence([claim('risk','urgency','medium','independent')]); const u: EvidenceUncertainty = { id:'u', type:'conversation_context', materiality:'low', relatedEvidenceIds:[], affectsFraudEscalation:false, affectsSafeEligibility:false, resolvable:true, reasonCode:'NOISE' }; const one = selectFinalV2Decision(set,evaluateV2Eligibility(set,[u])).confidence; const many = selectFinalV2Decision(set,evaluateV2Eligibility(set,[u,{...u,id:'u2'}])).confidence; expect(many).toBe(one); });
});

describe('Phase 5.8.3 frozen policy corpus', () => {
  it('contains the complete annotated 60-case matrix', () => { expect(PHASE_5_8_3_POLICY_CORPUS).toHaveLength(60); expect(PHASE_5_8_3_POLICY_CORPUS.every((item) => Object.keys(item.expected).length === 10)).toBe(true); });
  it('has stable unique identities and preserved safety annotations', () => { expect(new Set(PHASE_5_8_3_POLICY_CORPUS.map((item) => item.id)).size).toBe(60); expect(PHASE_5_8_3_POLICY_CORPUS.every((item) => item.expected.safetyInvariant === 'preserved')).toBe(true); });
  it('freezes the policy corpus hash', () => { const hash = createHash('sha256').update(JSON.stringify(PHASE_5_8_3_POLICY_CORPUS)).digest('hex'); expect(hash).toBe('6ab48821ada5dfe8a2b8631c16a94aae46d238ade77bf3a4f6ff931ac023a328'); });
});
