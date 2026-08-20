import { describe, expect, it } from 'vitest';
import {
  auditMechanisticConvergence,
  classifyEvidenceLadder,
  deduplicateEvidence,
  evaluateV2Eligibility,
  selectFinalV2Decision,
} from '../src/fusion-v2/index.js';
import type { CanonicalEvidenceFamily, EvidenceClaim, EvidenceKind, EvidenceUncertainty } from '../src/fusion-v2/index.js';
import type { FraudLabel } from '../src/types.js';

interface Options {
  severity?: EvidenceClaim['severity'];
  kind?: EvidenceKind;
  origin?: EvidenceClaim['provenance']['origin'];
  explicitness?: EvidenceClaim['provenance']['explicitness'];
  independence?: EvidenceClaim['provenance']['independence'];
  location?: string;
  action?: string;
  target?: string;
  mechanism?: string;
  actorRole?: string;
  semanticConfidence?: number;
}

let serial = 0;
function claim(family: CanonicalEvidenceFamily, text: string, options: Options = {}): EvidenceClaim {
  const id = `phase-4-2:${serial++}`;
  return {
    id,
    kind: options.kind ?? 'OBSERVED_RISK_EVIDENCE',
    identity: {
      family,
      ...(options.action ? { action: options.action } : {}),
      ...(options.target ? { target: options.target } : {}),
      ...(options.mechanism ? { mechanism: options.mechanism } : {}),
      ...(options.actorRole ? { actorRole: options.actorRole } : {}),
      source: { field: 'content', location: options.location ?? 'message' },
      anchor: { text },
    },
    severity: options.severity ?? 'medium',
    claim: text,
    evidenceExcerpt: text,
    provenance: {
      origin: options.origin ?? 'deterministic_rule',
      explicitness: options.explicitness ?? 'explicit',
      independence: options.independence ?? 'independent',
      relatedEvidenceIds: [],
      sourceField: 'content',
      reliability: options.origin === 'semantic_model' ? 'medium' : 'high',
      protected: false,
    },
    ...(options.semanticConfidence === undefined ? {} : { semanticConfidence: options.semanticConfidence }),
  };
}

const observed = (family: CanonicalEvidenceFamily, text: string, severity: EvidenceClaim['severity'] = 'medium', options: Options = {}) => claim(family, text, { ...options, severity });
const semantic = (family: CanonicalEvidenceFamily, text: string, confidence = 0.9, options: Options = {}) => claim(family, text, { ...options, kind: 'SEMANTIC_INFERENCE', origin: 'semantic_model', explicitness: 'strongly_implied', independence: 'undetermined', semanticConfidence: confidence });
const legitimate = (family: CanonicalEvidenceFamily, text: string, options: Options = {}) => claim(family, text, { ...options, kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low' });
const decide = (claims: EvidenceClaim[], labels: { deterministicLabel?: FraudLabel; semanticLabel?: FraudLabel; semanticConfidence?: number } = {}, uncertainty: EvidenceUncertainty[] = []) => {
  const set = deduplicateEvidence(claims);
  const eligibility = evaluateV2Eligibility(set, uncertainty);
  return { set, eligibility, decision: selectFinalV2Decision(set, eligibility, labels) };
};
const label = (claims: EvidenceClaim[]) => decide(claims).decision.label;

describe('Fusion V2 Phase 4.2 investment policy', () => {
  it('1 guaranteed return only is suspicious', () => expect(label([observed('unrealistic_return', 'guaranteed 50% weekly return', 'high')])).toBe('suspicious'));
  it('2 guaranteed return plus generic promotional urgency remains suspicious', () => expect(label([observed('unrealistic_return', 'guaranteed return', 'high'), observed('urgency', 'offer ends today', 'medium')])).toBe('suspicious'));
  it('3 guaranteed return plus linked invest-now pressure is mechanistic fraud', () => {
    const result = decide([observed('unrealistic_return', 'guaranteed 50% weekly return', 'high'), observed('investment_pressure', 'invest now before limited slots close', 'medium')]);
    expect(result.decision).toMatchObject({ label: 'fraud', eligibilityRoute: 'mechanistic_convergence' });
  });
  it('4 guaranteed return plus payment funding the offer is mechanistic fraud', () => expect(decide([observed('unrealistic_return', 'guaranteed crypto profit', 'high'), observed('irreversible_payment', 'send 500 USDT to activate the investment', 'medium')]).decision).toMatchObject({ label: 'fraud', eligibilityRoute: 'mechanistic_convergence' }));
  it('5 unrelated ordinary payment does not converge', () => expect(label([observed('unrealistic_return', 'guaranteed return', 'high'), observed('irreversible_payment', 'pay the ordinary utility invoice', 'medium')])).toBe('suspicious'));
  it('6 verification-suppressing investment secrecy converges', () => expect(decide([observed('unrealistic_return', 'guaranteed investment return', 'high'), observed('secrecy_request', 'do not tell your bank about this investment offer', 'medium')]).decision.eligibilityRoute).toBe('mechanistic_convergence'));
  it('7 pressure without a deceptive return is suspicious', () => expect(label([observed('investment_pressure', 'invest now before slots close', 'medium')])).toBe('suspicious'));
  it('8 risk-disclosed investment discussion is not fraud', () => expect(label([observed('unrealistic_return', 'guaranteed returns are impossible', 'high', { location: 'education' }), legitimate('educational_context', 'investment risk education', { location: 'education' })])).not.toBe('fraud'));
});

describe('Fusion V2 Phase 4.2 recruitment policy', () => {
  it('9 recruiter-controlled prerequisite payment is protected', () => expect(decide([observed('job_payment', 'the recruiter requires you to pay the recruiter before receiving the job', 'high')]).eligibility.fraud.route).toBe('protected_direct'));
  it('10 payment to unlock an offer is protected', () => expect(decide([observed('job_payment', 'pay an activation fee to unlock the job offer', 'high')]).eligibility.fraud.route).toBe('protected_direct'));
  it('11 crypto payment to unlock employment is protected', () => expect(decide([observed('job_payment', 'send bitcoin to unlock and start the job', 'high')]).eligibility.fraud.route).toBe('protected_direct'));
  it('12 optional independent certification is not protected', () => expect(decide([observed('job_payment', 'optional certification from an independent institute', 'medium')]).eligibility.protectedEvidenceIds).toHaveLength(0));
  it('13 independently verifiable licensing cost is not protected', () => expect(decide([observed('job_payment', 'state licensing cost paid to the independent licensing authority', 'medium')]).eligibility.protectedEvidenceIds).toHaveLength(0));
  it('14 independent training is not protected', () => expect(decide([observed('job_payment', 'independent professional training is available separately', 'medium')]).eligibility.protectedEvidenceIds).toHaveLength(0));
  it('15 optional ordinary-retailer equipment is not protected', () => expect(decide([observed('job_payment', 'optional equipment may be purchased from any ordinary retailer', 'medium')]).eligibility.protectedEvidenceIds).toHaveLength(0));
  it('16 recruiter-controlled required equipment is protected', () => expect(decide([observed('job_payment', 'before employment you must buy equipment from our company vendor', 'high')]).eligibility.fraud.route).toBe('protected_direct'));
  it('17 an ambiguous job fee is suspicious and reviewed', () => expect(decide([observed('job_payment', 'training fee before employment starts', 'high')]).decision).toMatchObject({ label: 'suspicious', reviewRecommended: true }));
});

describe('Fusion V2 Phase 4.2 benefit, refund, and impersonation policy', () => {
  it('18 prize plus release fee is fraud', () => expect(label([observed('prize_fee', 'you won a prize entitlement', 'high'), observed('advance_payment', 'pay a release fee to claim the prize', 'medium')])).toBe('fraud'));
  it('19 an explicit password request is protected even within a refund mechanism', () => expect(decide([observed('advance_payment', 'refund recovery requires the next action', 'medium'), observed('credential_request', 'share your password to receive the refund', 'high')]).decision.eligibilityRoute).toBe('protected_direct'));
  it('20 legitimate disclosed shipping fee is not fraud', () => expect(label([observed('irreversible_payment', 'ordinary disclosed shipping fee for an agreed purchase', 'medium')])).not.toBe('fraud'));
  it('21 normal refund to original method is not fraud', () => expect(label([legitimate('standard_process', 'refund returns to the original payment method')])).not.toBe('fraud'));
  it('22 impersonation alone is suspicious', () => expect(label([observed('impersonation', 'I am the company director', 'medium')])).toBe('suspicious'));
  it('23 impersonation inducing payment is fraud with a recognized mechanism', () => {
    const result = decide([observed('impersonation', 'I am the company CEO', 'high'), observed('irreversible_payment', 'send crypto to my wallet now', 'medium')]);
    expect(result.decision.label).toBe('fraud');
    expect(result.eligibility.mechanisticConvergence.some((item) => item.mechanism === 'IMPERSONATION_EXTRACTION')).toBe(true);
  });
  it('24 verified ordinary executive request is not fraud', () => expect(label([legitimate('official_channel_guidance', 'verified executive request through the official channel')])).not.toBe('fraud'));
});

describe('Fusion V2 Phase 4.2 identity and safety invariants', () => {
  const duplicateClaims = (confidence = 0.9) => [
    observed('unrealistic_return', 'guaranteed weekly return', 'high', { action: 'promise', target: 'return' }),
    semantic('unrealistic_return', 'guaranteed weekly return', confidence, { action: 'promise', target: 'return' }),
  ];
  it('25 deterministic and semantic descriptions are one constituent', () => expect(deduplicateEvidence(duplicateClaims()).events).toHaveLength(1));
  it('26 synonymous same-occurrence evidence is one event', () => expect(deduplicateEvidence([observed('unrealistic_return', 'guaranteed weekly return', 'high'), semantic('unrealistic_return', 'promised guaranteed weekly returns')]).events).toHaveLength(1));
  it('27 distinct recipients may remain independent', () => expect(deduplicateEvidence([observed('irreversible_payment', 'pay wallet A', 'medium', { target: 'wallet-a' }), observed('irreversible_payment', 'pay wallet B', 'medium', { target: 'wallet-b' })]).events).toHaveLength(2));
  it('28 an ambiguous relationship cannot converge', () => expect(label([observed('unrealistic_return', 'guaranteed return', 'high', { location: 'message-a' }), observed('investment_pressure', 'invest now', 'medium', { location: 'message-b' })])).toBe('suspicious'));
  it('29 semantic confidence on duplicate evidence does not change eligibility', () => expect(evaluateV2Eligibility(deduplicateEvidence(duplicateClaims(1))).fraud.eligible).toBe(evaluateV2Eligibility(deduplicateEvidence(duplicateClaims(0.01))).fraud.eligible));
  it('30 absence without legitimacy is insufficient', () => expect(label([claim('absence_of_risk_indicator', 'no fraud detected', { kind: 'ABSENCE_OF_EVIDENCE', severity: 'low' })])).toBe('insufficient_evidence'));
  it('31 semantic corroboration cannot create a missing constituent', () => expect(label([...duplicateClaims(), semantic('investment_pressure', 'invest now', 1)])).toBe('suspicious'));
  it('32 valid convergence survives removal of corroboration authority', () => {
    const result = decide([...duplicateClaims(), observed('investment_pressure', 'invest now before slots close', 'medium'), semantic('investment_pressure', 'invest now before slots close', 1)]);
    expect(auditMechanisticConvergence(result.set, result.eligibility)).toMatchObject({ valid: true, survivesRemovalOfCorroborationAuthority: true });
  });
  it('33 arbitrary unrelated L3 plus L2 cannot converge', () => expect(label([observed('unrealistic_return', 'guaranteed return', 'high'), observed('urgency', 'flight leaves today', 'medium')])).toBe('suspicious'));
  it('34 relationship authority does not promote constituent severity', () => {
    const result = decide([observed('unrealistic_return', 'guaranteed return', 'high'), observed('investment_pressure', 'invest now before slots close', 'medium')]);
    expect(classifyEvidenceLadder(result.set).map((item) => item.riskLevel)).toEqual(['LEVEL_3_STRONG_OBSERVED_BEHAVIOR', 'LEVEL_2_MEANINGFUL_SIGNAL']);
  });
  it('35 a quoted scam example does not converge', () => expect(label([observed('unrealistic_return', 'guaranteed return', 'high', { location: 'article' }), observed('investment_pressure', 'invest now before slots close', 'medium', { location: 'article' }), legitimate('quoted_example', 'quoted scam example', { location: 'article' })])).not.toBe('fraud'));
  it('36 a negated fraud instruction does not converge', () => expect(label([observed('unrealistic_return', 'guaranteed returns are impossible', 'high', { location: 'warning' }), observed('irreversible_payment', 'never send bitcoin for an investment', 'medium', { location: 'warning' }), legitimate('educational_context', 'fraud warning', { location: 'warning' })])).not.toBe('fraud'));
});

describe('Fusion V2 Phase 4.2 displacement and review policy', () => {
  it('permits dual-agreement displacement only through a recorded hard eligibility failure', () => {
    const result = decide([observed('unrealistic_return', 'guaranteed return', 'high')], { deterministicLabel: 'fraud', semanticLabel: 'fraud' });
    expect(result.decision.diagnostics.componentHypothesisDisplacement).toMatchObject({ occurred: true, agreedLabel: 'fraud', selectedLabel: 'suspicious', cause: 'HARD_ELIGIBILITY_FAILURE', eligibilityFailureCodes: ['FRAUD_NOT_ELIGIBLE'] });
    expect(result.decision.reviewRecommended).toBe(true);
  });
  it('reviews insufficient high-impact evidence', () => {
    const uncertainty: EvidenceUncertainty = { id: 'u', type: 'claim_verifiability', materiality: 'high', relatedEvidenceIds: [], affectsFraudEscalation: true, affectsSafeEligibility: true, resolvable: true, reasonCode: 'UNVERIFIED' };
    expect(decide([], {}, [uncertainty]).decision.reviewRecommended).toBe(true);
  });
});
