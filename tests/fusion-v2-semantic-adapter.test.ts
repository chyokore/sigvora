import { describe, expect, it } from 'vitest';
import { adaptSemanticAssessment, deduplicateEvidence, evaluateV2Eligibility, selectFinalV2Decision } from '../src/fusion-v2/index.js';
import type { EvidenceClaim } from '../src/fusion-v2/index.js';
import type { ModelAssessment, Signal } from '../src/types.js';

const signal = (code: string, description: string, evidence: string, severity: Signal['severity'] = 'low'): Signal => ({ code, category: 'context', severity, description, evidence });
const assessment = (overrides: Partial<ModelAssessment> = {}): ModelAssessment => ({ suggested_label: 'insufficient_evidence', confidence: 0.9, concise_reason: 'test', additional_signals: [], counter_signals: [], uncertainty: [], ...overrides });
const observedLink = (): EvidenceClaim => ({
  id: 'det:link', kind: 'OBSERVED_RISK_EVIDENCE', identity: { family: 'account_verification_link', action: 'navigate', target: 'account', mechanism: 'link', source: { field: 'content', location: 'input' } }, severity: 'high', claim: 'Account verification link', evidenceExcerpt: 'click link',
  provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false },
});

describe('Fusion V2 semantic assessment adapter', () => {
  it('turns a semantic duplicate into corroboration during canonicalization', () => {
    const adapted = adaptSemanticAssessment(assessment({ additional_signals: [signal('PHISHING_LINK', 'Credential-harvesting account link', 'click link', 'high')] }));
    const set = deduplicateEvidence([observedLink(), ...adapted.claims]);
    expect(set.events).toHaveLength(1);
    expect(set.events[0]?.claims[1]?.kind).toBe('SEMANTIC_CORROBORATION');
  });

  it('keeps genuinely independent semantic evidence as inference', () => {
    const adapted = adaptSemanticAssessment(assessment({ additional_signals: [signal('CRYPTO_PAYMENT', 'Requests a crypto transfer', 'send bitcoin', 'high')] }));
    const set = deduplicateEvidence([observedLink(), ...adapted.claims]);
    expect(set.events).toHaveLength(2);
    expect(set.events[1]?.primaryKind).toBe('SEMANTIC_INFERENCE');
  });

  it('maps no-fraud-indicators language to absence rather than legitimacy', () => {
    const adapted = adaptSemanticAssessment(assessment({ counter_signals: [signal('NO_FRAUD_INDICATORS', 'No fraud indicators are present', 'none')] }));
    expect(adapted.claims[0]?.kind).toBe('ABSENCE_OF_EVIDENCE');
  });

  it('maps a missing URL to uncertainty rather than legitimacy', () => {
    const adapted = adaptSemanticAssessment(assessment({ counter_signals: [signal('NO_URL_PRESENT', 'The URL is missing and cannot be inspected', 'url empty')] }));
    expect(adapted.claims).toHaveLength(0);
    expect(adapted.uncertainty[0]?.type).toBe('destination');
  });

  it('maps strong official guidance to affirmative legitimacy', () => {
    const adapted = adaptSemanticAssessment(assessment({ counter_signals: [signal('OFFICIAL_CHANNEL_GUIDANCE', 'Use the official website', 'official website')] }));
    expect(adapted.claims[0]?.kind).toBe('AFFIRMATIVE_LEGITIMACY_EVIDENCE');
  });

  it('keeps a vague benign interpretation as risk-reducing context', () => {
    const adapted = adaptSemanticAssessment(assessment({ counter_signals: [signal('BENIGN_ROUTINE_REQUEST', 'This could be a legitimate routine request', 'when convenient')] }));
    expect(adapted.claims[0]?.kind).toBe('RISK_REDUCING_CONTEXT');
  });

  it('preserves semantic confidence without decision authority', () => {
    const low = adaptSemanticAssessment(assessment({ confidence: 0.1 }));
    const high = adaptSemanticAssessment(assessment({ confidence: 1 }));
    const decide = (claims: EvidenceClaim[], confidence: number) => { const set = deduplicateEvidence(claims); return selectFinalV2Decision(set, evaluateV2Eligibility(set), { semanticConfidence: confidence }); };
    expect(decide(low.claims, low.metadata.semanticConfidence).confidence).toBe(decide(high.claims, high.metadata.semanticConfidence).confidence);
  });

  it('maps semantic uncertainty into typed uncertainty records', () => {
    const adapted = adaptSemanticAssessment(assessment({ uncertainty: ['Sender identity and surrounding conversation are unknown.'] }));
    expect(adapted.uncertainty[0]).toMatchObject({ type: 'source_identity', materiality: 'high', resolvable: true });
  });
});

