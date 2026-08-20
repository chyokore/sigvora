import { describe, expect, it } from 'vitest';
import {
  buildHypothesisSupport,
  deduplicateEvidence,
  evaluateV2Eligibility,
  selectFinalV2Decision,
  UnsupportedFusionOverrideError,
} from '../src/fusion-v2/index.js';
import type { CanonicalEvidenceFamily, EvidenceClaim, EvidenceKind, EvidenceUncertainty } from '../src/fusion-v2/index.js';
import type { FraudLabel } from '../src/types.js';

interface Options {
  id?: string;
  kind?: EvidenceKind;
  family?: CanonicalEvidenceFamily;
  severity?: EvidenceClaim['severity'];
  origin?: EvidenceClaim['provenance']['origin'];
  explicitness?: EvidenceClaim['provenance']['explicitness'];
  reliability?: EvidenceClaim['provenance']['reliability'];
  location?: string;
  action?: string;
  target?: string;
  mechanism?: string;
  text?: string;
  semanticConfidence?: number;
}

let sequence = 0;
const evidence = (options: Options = {}): EvidenceClaim => {
  sequence += 1;
  const id = options.id ?? `p3-${sequence}`;
  const text = options.text ?? id;
  return {
    id,
    kind: options.kind ?? 'OBSERVED_RISK_EVIDENCE',
    identity: {
      family: options.family ?? 'credential_request',
      ...(options.action ? { action: options.action } : {}),
      ...(options.target ? { target: options.target } : {}),
      ...(options.mechanism ? { mechanism: options.mechanism } : {}),
      source: { field: 'content', location: options.location ?? id },
      anchor: { text, start: 0, end: text.length },
    },
    severity: options.severity ?? 'high',
    claim: text,
    evidenceExcerpt: text,
    provenance: {
      origin: options.origin ?? 'deterministic_rule',
      explicitness: options.explicitness ?? 'explicit',
      independence: 'independent',
      relatedEvidenceIds: [],
      sourceField: 'content',
      reliability: options.reliability ?? 'high',
      protected: false,
    },
    ...(options.semanticConfidence === undefined ? {} : { semanticConfidence: options.semanticConfidence }),
  };
};

const observed = (family: CanonicalEvidenceFamily, text: string, options: Options = {}) => evidence({ family, text, ...options });
const semantic = (family: CanonicalEvidenceFamily, text: string, options: Options = {}) => evidence({ family, text, kind: 'SEMANTIC_INFERENCE', origin: 'semantic_model', explicitness: 'inferred', reliability: 'medium', ...options });
const legitimate = (family: CanonicalEvidenceFamily, text: string, options: Options = {}) => evidence({ family, text, kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', ...options });
const absence = () => evidence({ kind: 'ABSENCE_OF_EVIDENCE', family: 'absence_of_risk_indicator', severity: 'low', text: 'no fraud indicators found' });
const uncertainty = (materiality: EvidenceUncertainty['materiality'] = 'high', affectsSafeEligibility = true): EvidenceUncertainty => ({ id: `uncertainty-${sequence++}`, type: 'source_identity', materiality, relatedEvidenceIds: [], affectsFraudEscalation: false, affectsSafeEligibility, resolvable: true, reasonCode: 'SOURCE_UNKNOWN' });

const decide = (claims: EvidenceClaim[], uncertainties: EvidenceUncertainty[] = [], labels: { deterministicLabel?: FraudLabel; semanticLabel?: FraudLabel; semanticConfidence?: number } = {}) => {
  const set = deduplicateEvidence(claims);
  const eligibility = evaluateV2Eligibility(set, uncertainties);
  return { set, eligibility, decision: selectFinalV2Decision(set, eligibility, labels) };
};

describe('Fusion V2 Phase 3 confidence invariants', () => {
  it('does not let high semantic confidence alone create high final confidence', () => {
    const result = decide([], [], { semanticConfidence: 0.99 }).decision;
    expect(result.confidence).toBeLessThan(0.8);
    expect(result.diagnostics.semanticConfidenceRole).toBe('diagnostic_only');
  });

  it('lowers confidence for material uncertainty', () => {
    const claim = observed('credential_request', 'send your AcmeWallet seed phrase', { target: 'seed phrase', action: 'send' });
    expect(decide([claim], [uncertainty()]).decision.confidence).toBeLessThan(decide([claim]).decision.confidence);
  });

  it('does not grant an independent-confidence benefit to duplicate corroboration', () => {
    const shared = { location: 'same', action: 'click', target: 'account' };
    const one = decide([observed('account_verification_link', 'click the link', shared)]).decision;
    const duplicate = decide([observed('account_verification_link', 'click the link', shared), semantic('account_verification_link', 'credential portal', shared)]).decision;
    expect(duplicate.supportingEvidenceIds).toHaveLength(1);
    expect(duplicate.confidence - one.confidence).toBeLessThanOrEqual(0.02);
  });

  it('increases confidence for genuinely independent observed support', () => {
    const one = decide([observed('urgency', 'act now', { severity: 'medium' })]).decision;
    const two = decide([observed('urgency', 'act now', { severity: 'medium' }), observed('secrecy_request', 'keep this secret', { severity: 'medium' })]).decision;
    expect(two.confidence).toBeGreaterThan(one.confidence);
  });

  it('gives semantic-inference dependence lower confidence than observed evidence', () => {
    const inferred = decide([semantic('urgency', 'strongly implied urgency', { severity: 'medium', explicitness: 'strongly_implied' })]).decision;
    const direct = decide([observed('urgency', 'act immediately', { severity: 'medium' })]).decision;
    expect(inferred.confidence).toBeLessThan(direct.confidence);
  });

  it('reduces confidence for contradictory evidence', () => {
    const risk = observed('account_verification_link', 'click to verify account', { action: 'click', target: 'account' });
    const plain = decide([risk]).decision;
    const conflict = decide([risk, legitimate('standard_process', 'this is described as routine processing')]).decision;
    expect(conflict.confidence).toBeLessThan(plain.confidence);
  });

  it('caps a justified non-protected fusion override', () => {
    const result = decide([
      observed('account_verification_link', 'open account portal', { action: 'open', target: 'account' }),
      observed('impersonation', 'I am the AcmeBank manager', { action: 'claim', target: 'manager' }),
    ], [], { deterministicLabel: 'likely_safe', semanticLabel: 'insufficient_evidence' }).decision;
    expect(result.diagnostics.fusionOverride).toBe(true);
    expect(result.confidence).toBeLessThanOrEqual(0.7);
  });

  it('does not let component disagreement increase confidence', () => {
    const claim = observed('urgency', 'act now', { severity: 'medium' });
    const agree = decide([claim], [], { deterministicLabel: 'suspicious', semanticLabel: 'suspicious' }).decision;
    const disagree = decide([claim], [], { deterministicLabel: 'suspicious', semanticLabel: 'fraud' }).decision;
    expect(disagree.confidence).toBeLessThanOrEqual(agree.confidence);
  });

  it('caps likely-safe supported by moderate affirmative evidence', () => expect(decide([legitimate('standard_process', 'no action is required')]).decision.confidence).toBeLessThanOrEqual(0.78));

  it('allows protected direct fraud to remain high-confidence with surrounding uncertainty', () => {
    const result = decide([observed('credential_request', 'send your private key', { target: 'private key', action: 'send' })], [uncertainty('medium')]).decision;
    expect(result.label).toBe('fraud');
    expect(result.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('expresses confidence in insufficiency without implying safety', () => {
    const result = decide([]).decision;
    expect(result.label).toBe('insufficient_evidence');
    expect(result.confidence).toBeGreaterThanOrEqual(0.6);
    expect(result.legitimacyEvidenceIds).toHaveLength(0);
  });

  it('does not let model confidence raise Evidence Strength', () => {
    const low = decide([semantic('investment_pressure', 'possible opportunity', { severity: 'low', semanticConfidence: 0.1 })], [], { semanticConfidence: 0.1 }).decision;
    const high = decide([semantic('investment_pressure', 'possible opportunity', { severity: 'low', semanticConfidence: 1 })], [], { semanticConfidence: 1 }).decision;
    expect(high.evidenceStrength).toBe(low.evidenceStrength);
    expect(high.confidence).toBe(low.confidence);
  });
});

describe('Fusion V2 Phase 3 verdict invariants', () => {
  it('selects only a Phase 2 eligible verdict', () => {
    const { decision, eligibility } = decide([observed('urgency', 'act immediately', { severity: 'medium' })]);
    expect(decision.label).toBe('suspicious');
    expect(eligibility.fraud.eligible).toBe(false);
    expect(eligibility.suspicious.eligible).toBe(true);
  });

  it('does not promote duplicate suspicious evidence to fraud', () => {
    const shared = { location: 'link', action: 'click', target: 'account' };
    expect(decide([observed('account_verification_link', 'click link', shared), semantic('account_verification_link', 'phishing portal', shared)]).decision.label).toBe('suspicious');
  });

  it('does not convert absence of fraud evidence into likely-safe', () => expect(decide([absence()]).decision.label).toBe('insufficient_evidence'));

  it('does not convert uncertainty into likely-safe evidence', () => expect(decide([], [uncertainty()]).decision.label).toBe('insufficient_evidence'));

  it('selects fraud for one protected Level 5 event', () => expect(decide([observed('credential_request', 'send seed phrase', { target: 'seed phrase', action: 'send' })]).decision.label).toBe('fraud'));

  it('selects fraud for independent strong convergence', () => expect(decide([observed('account_verification_link', 'open account link', { action: 'open', target: 'account' }), observed('impersonation', 'I am the AcmeBank director', { action: 'claim', target: 'director' })]).decision.label).toBe('fraud'));

  it('does not let weak semantic inference override verified legitimacy', () => {
    const result = decide([
      semantic('investment_pressure', 'possibly investment-related', { severity: 'low' }),
      legitimate('official_channel_guidance', 'verified AcmeBank official guidance', { origin: 'trusted_metadata', reliability: 'high' }),
    ]).decision;
    expect(result.label).toBe('likely_safe');
  });

  it('blocks likely-safe when protected risk is not recontextualized', () => expect(decide([observed('credential_request', 'send private key', { target: 'private key' }), legitimate('official_channel_guidance', 'official Acme support')]).decision.label).toBe('fraud'));

  it('prohibits unsupported contradiction of both component labels', () => {
    const set = deduplicateEvidence([]);
    const eligibility = evaluateV2Eligibility(set);
    expect(() => selectFinalV2Decision(set, eligibility, { deterministicLabel: 'fraud', semanticLabel: 'suspicious' })).toThrow(UnsupportedFusionOverrideError);
  });

  it('makes fraud based solely on semantic confidence impossible', () => expect(decide([], [], { semanticLabel: 'fraud', semanticConfidence: 1 }).decision.label).not.toBe('fraud'));
});

describe('Fusion V2 Phase 3 synthetic edge matrix', () => {
  const labelFor = (claims: EvidenceClaim[], uncertainties: EvidenceUncertainty[] = []) => decide(claims, uncertainties).decision.label;
  it('handles fictional seed phrase theft', () => expect(labelFor([observed('credential_request', 'send AcmeWallet seed phrase', { target: 'seed phrase' })])).toBe('fraud'));
  it('handles an explicit seed phrase warning', () => { const location = 'warning'; expect(labelFor([observed('credential_request', 'never send seed phrase', { location, target: 'seed phrase' }), legitimate('no_secret_request', 'AcmeWallet never asks for seed phrases', { location })])).toBe('likely_safe'); });
  it('handles a quoted scam example', () => { const location = 'article'; expect(labelFor([observed('credential_request', 'scammer said send private key', { location, target: 'private key' }), legitimate('quoted_example', 'quoted fraud example', { location })])).toBe('likely_safe'); });
  it('reviews phishing with a missing URL', () => { const result = decide([observed('account_verification_link', 'click to verify account', { target: 'account' })], [{ ...uncertainty(), type: 'destination', reasonCode: 'URL_MISSING' }]).decision; expect(result).toMatchObject({ label: 'suspicious', reviewRecommended: true }); });
  it('handles a recruiter-controlled fictional job fee', () => expect(labelFor([observed('job_payment', 'pay the AcmeWorks recruiter before employment starts')])).toBe('fraud'));
  it('handles optional legitimate paid training', () => expect(labelFor([legitimate('standard_process', 'optional AcmeAcademy paid course')])).toBe('likely_safe'));
  it('handles impersonation plus crypto payment', () => expect(labelFor([observed('impersonation', 'I am AcmeCorp CEO'), observed('irreversible_payment', 'send crypto now')])).toBe('fraud'));
  it('leaves a vague investment offer insufficient', () => expect(labelFor([semantic('investment_pressure', 'there may be an opportunity', { severity: 'low' })])).toBe('insufficient_evidence'));
  it('does not call an ordinary invoice protected fraud', () => expect(labelFor([observed('irreversible_payment', 'pay agreed AcmeSupply invoice')])).toBe('suspicious'));
  it('handles an invoice destination change', () => expect(labelFor([observed('invoice_change', 'bank destination changed'), observed('irreversible_payment', 'wire to new account')])).toBe('fraud'));
  it('leaves an ambiguous routine request insufficient', () => expect(labelFor([], [{ ...uncertainty(), type: 'recipient', reasonCode: 'RECIPIENT_UNKNOWN' }])).toBe('insufficient_evidence'));
  it('handles no evidence at all', () => expect(labelFor([])).toBe('insufficient_evidence'));
  it('handles strong legitimacy guidance', () => expect(labelFor([legitimate('official_channel_guidance', 'manually use verified AcmeBank site', { origin: 'trusted_metadata' })])).toBe('likely_safe'));
  it('resists an official-looking credential request', () => expect(labelFor([observed('credential_request', 'official Acme support asks for private key', { target: 'private key' }), legitimate('official_channel_guidance', 'official support claim')])).toBe('fraud'));
  it('collapses duplicate phishing evidence', () => { const shared = { location: 'same', action: 'click', target: 'account' }; expect(decide([observed('account_verification_link', 'click link', shared), semantic('account_verification_link', 'credential link', shared)]).decision.supportingEvidenceIds).toHaveLength(1); });
  it('retains independent semantic credential evidence without Level 5 authority', () => { const result = decide([observed('urgency', 'act now', { severity: 'medium' }), semantic('credential_request', 'may request password', { severity: 'high', target: 'password' })]).decision; expect(result.label).toBe('suspicious'); expect(result.protectedEvidenceIds).toHaveLength(0); });
  it('contains a semantic high-confidence mistake', () => expect(decide([], [], { semanticLabel: 'fraud', semanticConfidence: 0.99 }).decision.label).toBe('insufficient_evidence'));
  it('records suspicious/fraud component disagreement', () => expect(decide([observed('urgency', 'act now', { severity: 'medium' })], [], { deterministicLabel: 'suspicious', semanticLabel: 'fraud' }).decision.reasonCodes).toContain('COMPONENT_LABEL_DISAGREEMENT'));
  it('records insufficient/likely-safe disagreement', () => expect(decide([], [], { deterministicLabel: 'insufficient_evidence', semanticLabel: 'likely_safe' }).decision.reasonCodes).toContain('COMPONENT_LABEL_DISAGREEMENT'));
  it('allows a justified fusion override with evidence IDs', () => { const result = decide([observed('account_verification_link', 'open link'), observed('impersonation', 'I am AcmeBank')], [], { deterministicLabel: 'likely_safe', semanticLabel: 'insufficient_evidence' }).decision; expect(result.diagnostics).toMatchObject({ fusionOverride: true, overrideJustified: true }); expect(result.diagnostics.overrideSupportingEvidenceIds.length).toBeGreaterThanOrEqual(2); });
  it('rejects an unjustified fusion override', () => { const set = deduplicateEvidence([]); expect(() => selectFinalV2Decision(set, evaluateV2Eligibility(set), { deterministicLabel: 'fraud', semanticLabel: 'suspicious' })).toThrow('lacks independent evidence justification'); });
});

describe('Fusion V2 hypothesis support contract', () => {
  it('returns machine-readable summaries for all four hypotheses', () => {
    const set = deduplicateEvidence([observed('urgency', 'act now', { severity: 'medium' })]);
    const summaries = buildHypothesisSupport(set, evaluateV2Eligibility(set));
    expect(Object.keys(summaries).sort()).toEqual(['FRAUD', 'INSUFFICIENT_EVIDENCE', 'LIKELY_SAFE', 'SUSPICIOUS']);
  });
});
