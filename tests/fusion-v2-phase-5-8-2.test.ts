import { describe, expect, it } from 'vitest';
import { deduplicateEvidence } from '../src/fusion-v2/deduplication.js';
import { evaluateV2Eligibility } from '../src/fusion-v2/eligibility.js';
import { classifyProtectedEvidence } from '../src/fusion-v2/protected.js';
import type { EvidenceClaim } from '../src/fusion-v2/evidence.js';
import type { MechanismSupportFact } from '../src/fusion-v2/mechanisms.js';

function claim(id: string, family: EvidenceClaim['identity']['family'], text: string, severity: EvidenceClaim['severity'], independence: EvidenceClaim['provenance']['independence'] = 'undetermined', kind: EvidenceClaim['kind'] = 'OBSERVED_RISK_EVIDENCE'): EvidenceClaim {
  return { id, kind, identity: { family, action: family === 'credential_request' ? 'send' : family === 'unrealistic_return' ? 'promise' : 'pay', target: family === 'credential_request' ? 'seed phrase' : family === 'unrealistic_return' ? 'guaranteed return' : 'investment', source: { field: 'content', location: 'shared' }, anchor: { text, start: id.length, end: id.length + text.length } }, severity, claim: text, evidenceExcerpt: text, provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence, relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false } };
}
const support = (ids: string[]): MechanismSupportFact => ({ relationshipType: 'PAYMENT_FOR', constituentEvidenceIds: ids, sourceSpan: { field: 'content', start: 0, end: 80 }, sourceOccurrence: 0, explicitness: 'explicit', framingOperative: true, conflictState: 'none', origin: 'deterministic_rule', reliability: 'high', extractionRelationshipIds: ['relationship:investment'] });

describe('Phase 5.8.2 composite-aware Fusion authority', () => {
  it('separates event authority from independent authority', () => {
    const event = deduplicateEvidence([claim('seed', 'credential_request', 'send your seed phrase', 'high')]).events[0];
    expect(event).toMatchObject({ eventAuthoritySeverity: 'high', observedSeverity: 'high' }); expect(event?.independentAuthoritySeverity).toBeUndefined();
  });
  it('preserves protected direct for a constrained seed phrase request', () => {
    const set = deduplicateEvidence([claim('seed', 'credential_request', 'send your seed phrase', 'high')]);
    expect(classifyProtectedEvidence(set)[0]?.category).toBe('SEED_PHRASE_REQUEST'); expect(evaluateV2Eligibility(set).fraud.route).toBe('protected_direct');
  });
  it('does not let constrained strong events enter independent convergence', () => {
    const set = deduplicateEvidence([claim('return', 'unrealistic_return', 'guaranteed 50% returns', 'high'), claim('payment', 'irreversible_payment', 'send $500 for investment', 'medium')]);
    expect(evaluateV2Eligibility(set).fraud.route).not.toBe('independent_convergence'); expect(evaluateV2Eligibility(set).independentRiskEventIds).toHaveLength(0);
  });
  it('allows guarded mechanistic completeness without manufacturing independence', () => {
    const set = deduplicateEvidence([claim('return', 'unrealistic_return', 'guaranteed 50% returns', 'high'), claim('payment', 'irreversible_payment', 'send $500 for investment', 'medium')]);
    const result = evaluateV2Eligibility(set, [], support(set.events.map((event) => event.id)) ? [support(set.events.map((event) => event.id))] : []);
    expect(result.fraud.route).toBe('mechanistic_convergence'); expect(set.events.every((event) => event.independentAuthoritySeverity === undefined)).toBe(true);
  });
  it('rejects dependent mechanism constituents without causal support', () => {
    const set = deduplicateEvidence([claim('return', 'unrealistic_return', 'guaranteed 50% returns', 'high'), claim('payment', 'irreversible_payment', 'send $500 for investment', 'medium')]);
    expect(evaluateV2Eligibility(set).fraud.route).toBeNull();
  });
  it('blocks likely-safe when affirmative legitimacy conflicts with material constrained risk', () => {
    const risk = claim('payment', 'advance_payment', 'pay processing fee for refund', 'medium');
    const legitimacy = claim('legit', 'standard_process', 'refunds return to original card', 'low', 'undetermined', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE');
    expect(evaluateV2Eligibility(deduplicateEvidence([risk, legitimacy])).likelySafe.eligible).toBe(false);
  });
  it('does not let causal support alter identity, severity, or independence', () => {
    const set = deduplicateEvidence([claim('return', 'unrealistic_return', 'guaranteed 50% returns', 'high'), claim('payment', 'irreversible_payment', 'send $500 for investment', 'medium')]);
    const before = set.events.map((event) => ({ identity: event.identity, severity: event.severity, independence: event.provenances[0]?.independence }));
    evaluateV2Eligibility(set, [], [support(set.events.map((event) => event.id))]);
    expect(set.events.map((event) => ({ identity: event.identity, severity: event.severity, independence: event.provenances[0]?.independence }))).toEqual(before);
  });
});
