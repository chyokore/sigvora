import { describe, expect, it } from 'vitest';
import {
  adaptSemanticAssessment,
  auditIndependentConvergence,
  classifyEvidenceLadder,
  deduplicateEvidence,
  evaluateV2Eligibility,
  getIndependentAuthority,
  selectFinalV2Decision,
} from '../src/fusion-v2/index.js';
import type { EvidenceClaim, EvidenceIdentity } from '../src/fusion-v2/index.js';
import type { ModelAssessment, Signal } from '../src/types.js';

let serial = 0;
const identity = (family: EvidenceIdentity['family'], overrides: Partial<EvidenceIdentity> = {}): EvidenceIdentity => ({ family, source: { field: 'content', location: 'input' }, ...overrides });
const observed = (family: EvidenceIdentity['family'], severity: EvidenceClaim['severity'], id = `observed-${serial++}`, overrides: Partial<EvidenceIdentity> = {}): EvidenceClaim => ({
  id, kind: 'OBSERVED_RISK_EVIDENCE', identity: identity(family, overrides), severity, claim: id, evidenceExcerpt: overrides.anchor?.text ?? id,
  provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false },
});
const semantic = (family: EvidenceIdentity['family'], severity: EvidenceClaim['severity'], id = `semantic-${serial++}`, confidence = 0.9, overrides: Partial<EvidenceIdentity> = {}): EvidenceClaim => ({
  id, kind: 'SEMANTIC_INFERENCE', identity: identity(family, overrides), severity, claim: id, evidenceExcerpt: overrides.anchor?.text ?? id, semanticConfidence: confidence,
  provenance: { origin: 'semantic_model', explicitness: 'strongly_implied', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'medium', protected: false },
});
const signal = (code: string, description: string, evidence: string): Signal => ({ code, category: 'test', severity: 'high', description, evidence });
const assessment = (additionalSignals: Signal[]): ModelAssessment => ({ suggested_label: 'fraud', confidence: 0.99, concise_reason: 'test', additional_signals: additionalSignals, counter_signals: [], uncertainty: [] });

describe('Fusion V2 Phase 4.1 independent authority', () => {
  it('keeps medium observed authority when high semantic corroboration is attached', () => {
    const shared = { action: 'pay', target: 'crypto', anchor: { text: 'send bitcoin today' } };
    const set = deduplicateEvidence([observed('irreversible_payment', 'medium', 'payment', shared), semantic('irreversible_payment', 'high', 'semantic-payment', 0.99, shared)]);
    expect(set.events[0]).toMatchObject({ severity: 'high', observedSeverity: 'medium', independentAuthoritySeverity: 'medium', corroboratingSeverity: 'high' });
    expect(getIndependentAuthority(set.events[0]!).severity).toBe('medium');
    expect(classifyEvidenceLadder(set)[0]?.riskLevel).toBe('LEVEL_2_MEANINGFUL_SIGNAL');
  });

  it('does not turn two Level-2 duplicate descriptions into convergence', () => {
    const shared = { action: 'pressure', target: 'recipient', anchor: { text: 'act quickly today' } };
    const set = deduplicateEvidence([observed('urgency', 'medium', 'urgency', shared), semantic('urgency', 'medium', 'semantic-urgency', 1, shared)]);
    expect(evaluateV2Eligibility(set).fraud.eligible).toBe(false);
    expect(set.events).toHaveLength(1);
  });

  it('allows two independent Level-3 observed events despite attached corroboration', () => {
    const firstIdentity = { action: 'navigate', target: 'account', anchor: { text: 'open account verification link' } };
    const set = deduplicateEvidence([
      observed('account_verification_link', 'high', 'link', firstIdentity),
      observed('impersonation', 'high', 'impersonation', { action: 'claim_identity', target: 'bank', anchor: { text: 'i am the bank manager' } }),
      semantic('account_verification_link', 'high', 'semantic-link', 0.99, firstIdentity),
    ]);
    const eligibility = evaluateV2Eligibility(set);
    expect(eligibility.fraud).toMatchObject({ eligible: true, route: 'independent_convergence' });
    expect(auditIndependentConvergence(set, eligibility)).toMatchObject({ valid: true, survivesRemovalOfCorroborationAuthority: true });
  });

  it('preserves convergence when corroboration is removed', () => {
    const set = deduplicateEvidence([observed('account_verification_link', 'high'), observed('impersonation', 'high')]);
    const eligibility = evaluateV2Eligibility(set);
    expect(auditIndependentConvergence(set, eligibility)).toMatchObject({ valid: true, survivesRemovalOfCorroborationAuthority: true });
  });

  it('does not promote Level-2 authority when a Level-3 plus linked Level-2 pair uses mechanistic convergence', () => {
    const paymentIdentity = { action: 'pay', target: 'crypto', anchor: { text: 'send bitcoin today' } };
    const set = deduplicateEvidence([
      observed('unrealistic_return', 'high', 'return'),
      observed('irreversible_payment', 'medium', 'payment', paymentIdentity),
      semantic('irreversible_payment', 'high', 'semantic-payment', 1, paymentIdentity),
    ]);
    expect(evaluateV2Eligibility(set).fraud).toMatchObject({ eligible: true, route: 'mechanistic_convergence' });
    expect(classifyEvidenceLadder(set).map((item) => item.riskLevel)).toEqual(['LEVEL_3_STRONG_OBSERVED_BEHAVIOR', 'LEVEL_2_MEANINGFUL_SIGNAL']);
  });

  it('maps guaranteed-return semantic meaning to unrealistic_return', () => {
    const adapted = adaptSemanticAssessment(assessment([signal('GUARANTEED_CRYPTO_PROFIT', 'Guarantees an implausibly high return', 'Double your crypto with guaranteed profit')]));
    expect(adapted.claims[0]?.identity.family).toBe('unrealistic_return');
  });

  it('maps an actual bitcoin payment action to irreversible_payment', () => {
    const adapted = adaptSemanticAssessment(assessment([signal('CRYPTO_PAYMENT', 'Requests a bitcoin transfer', 'Send bitcoin today')]));
    expect(adapted.claims[0]?.identity.family).toBe('irreversible_payment');
  });

  it('merges same-family same-occurrence evidence as corroboration', () => {
    const set = deduplicateEvidence([
      observed('unrealistic_return', 'high', 'det-return', { anchor: { text: 'guaranteed weekly return' } }),
      semantic('unrealistic_return', 'high', 'sem-return', 0.9, { anchor: { text: 'guaranteed 50 percent weekly return' } }),
    ]);
    expect(set.events).toHaveLength(1);
    expect(set.events[0]?.claims[1]?.kind).toBe('SEMANTIC_CORROBORATION');
  });

  it('keeps same-family separate occurrences independent', () => {
    const set = deduplicateEvidence([
      observed('urgency', 'medium', 'first', { anchor: { text: 'act now', start: 0, end: 7 } }),
      semantic('urgency', 'medium', 'second', 0.9, { anchor: { text: 'act now', start: 80, end: 87 } }),
    ]);
    expect(set.events).toHaveLength(2);
  });

  it('keeps ambiguous same-family identity undetermined', () => {
    const set = deduplicateEvidence([observed('urgency', 'medium', 'first'), semantic('urgency', 'medium', 'second')]);
    expect(set.events).toHaveLength(2);
    expect(set.events[1]?.provenances[0]?.independence).toBe('undetermined');
  });

  it('does not let semantic confidence alter authority or convergence', () => {
    const build = (confidence: number) => { const shared = { action: 'pay', target: 'crypto', anchor: { text: 'send bitcoin' } }; const set = deduplicateEvidence([observed('unrealistic_return', 'high'), observed('irreversible_payment', 'medium', 'payment', shared), semantic('irreversible_payment', 'high', `semantic-${confidence}`, confidence, shared)]); return { set, eligibility: evaluateV2Eligibility(set) }; };
    const low = build(0.1); const high = build(1);
    expect(high.eligibility.fraud.eligible).toBe(low.eligibility.fraud.eligible);
    expect(high.set.events[1]?.independentAuthoritySeverity).toBe(low.set.events[1]?.independentAuthoritySeverity);
  });

  it('allows corroboration confidence metadata without changing ladder authority', () => {
    const shared = { action: 'pressure', target: 'recipient', anchor: { text: 'act now today' } };
    const plainSet = deduplicateEvidence([observed('urgency', 'medium', 'plain', shared)]);
    const corroboratedSet = deduplicateEvidence([observed('urgency', 'medium', 'corroborated', shared), semantic('urgency', 'high', 'semantic', 0.99, shared)]);
    const plain = selectFinalV2Decision(plainSet, evaluateV2Eligibility(plainSet));
    const corroborated = selectFinalV2Decision(corroboratedSet, evaluateV2Eligibility(corroboratedSet));
    expect(classifyEvidenceLadder(corroboratedSet)[0]?.riskLevel).toBe('LEVEL_2_MEANINGFUL_SIGNAL');
    expect(corroborated.reasonCodes).toContain('CONFIDENCE_COMPATIBLE_CORROBORATION');
    expect(corroborated.confidence).toBeGreaterThan(plain.confidence);
  });
});
