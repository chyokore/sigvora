import { describe, expect, it } from 'vitest';
import {
  classifyEvidenceLadder,
  classifyProtectedEvidence,
  deduplicateEvidence,
  evaluateV2Eligibility,
  isCounterEvidence,
} from '../src/fusion-v2/index.js';
import type {
  CanonicalEvidenceFamily,
  EvidenceClaim,
  EvidenceKind,
  EvidenceUncertainty,
} from '../src/fusion-v2/index.js';

interface ClaimOptions {
  id?: string;
  kind?: EvidenceKind;
  family?: CanonicalEvidenceFamily;
  severity?: EvidenceClaim['severity'];
  origin?: EvidenceClaim['provenance']['origin'];
  explicitness?: EvidenceClaim['provenance']['explicitness'];
  independence?: EvidenceClaim['provenance']['independence'];
  reliability?: EvidenceClaim['provenance']['reliability'];
  protected?: boolean;
  location?: string;
  action?: string;
  target?: string;
  mechanism?: string;
  text?: string;
  semanticConfidence?: number;
}

let sequence = 0;
const makeClaim = (options: ClaimOptions = {}): EvidenceClaim => {
  sequence += 1;
  const id = options.id ?? `claim-${sequence}`;
  const location = options.location ?? id;
  return {
    id,
    kind: options.kind ?? 'OBSERVED_RISK_EVIDENCE',
    identity: {
      family: options.family ?? 'credential_request',
      ...(options.action ? { action: options.action } : {}),
      ...(options.target ? { target: options.target } : {}),
      ...(options.mechanism ? { mechanism: options.mechanism } : {}),
      source: { field: 'content', location },
      anchor: { text: options.text ?? id, start: 0, end: (options.text ?? id).length },
    },
    severity: options.severity ?? 'high',
    claim: options.text ?? id,
    evidenceExcerpt: options.text ?? id,
    provenance: {
      origin: options.origin ?? 'deterministic_rule',
      explicitness: options.explicitness ?? 'explicit',
      independence: options.independence ?? 'independent',
      relatedEvidenceIds: [],
      sourceField: 'content',
      reliability: options.reliability ?? 'high',
      protected: options.protected ?? false,
    },
    ...(options.semanticConfidence === undefined ? {} : { semanticConfidence: options.semanticConfidence }),
  };
};

const observed = (family: CanonicalEvidenceFamily, text: string, options: ClaimOptions = {}): EvidenceClaim => makeClaim({ family, text, ...options });
const semantic = (family: CanonicalEvidenceFamily, text: string, options: ClaimOptions = {}): EvidenceClaim => makeClaim({ family, text, origin: 'semantic_model', explicitness: 'inferred', reliability: 'medium', kind: 'SEMANTIC_INFERENCE', ...options });
const legitimate = (family: CanonicalEvidenceFamily, text: string, options: ClaimOptions = {}): EvidenceClaim => makeClaim({ family, text, kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', ...options });
const weakContext = (text: string, options: ClaimOptions = {}): EvidenceClaim => makeClaim({ family: 'other', text, kind: 'RISK_REDUCING_CONTEXT', severity: 'low', ...options });
const evaluate = (claims: EvidenceClaim[], uncertainty: EvidenceUncertainty[] = []) => evaluateV2Eligibility(deduplicateEvidence(claims), uncertainty);
const missingSender = (affectsSafeEligibility = true): EvidenceUncertainty => ({
  id: 'uncertain-sender',
  type: 'source_identity',
  materiality: 'high',
  relatedEvidenceIds: [],
  affectsFraudEscalation: false,
  affectsSafeEligibility,
  resolvable: true,
  reasonCode: 'SOURCE_IDENTITY_UNKNOWN',
});

describe('Fusion V2 Phase 2 safety invariants', () => {
  it('does not let absence of evidence produce likely-safe', () => {
    const result = evaluate([makeClaim({ kind: 'ABSENCE_OF_EVIDENCE', family: 'absence_of_risk_indicator', severity: 'low' })]);
    expect(result.likelySafe.eligible).toBe(false);
    expect(result.insufficientEvidence.eligible).toBe(true);
  });

  it('does not let uncertainty produce likely-safe or counter-evidence', () => {
    const result = evaluate([], [missingSender()]);
    expect(result.likelySafe.eligible).toBe(false);
    expect(isCounterEvidence('UNCERTAINTY')).toBe(false);
  });

  it('does not let semantic confidence produce fraud eligibility', () => {
    const result = evaluate([semantic('credential_theft_interpretation', 'possibly steals credentials', { severity: 'high', semanticConfidence: 1 })]);
    expect(result.fraud.eligible).toBe(false);
  });

  it('does not let duplicate evidence create independent convergence', () => {
    const location = 'same-event';
    const result = evaluate([
      observed('account_verification_link', 'click the verification link', { location, action: 'click', target: 'account' }),
      semantic('account_verification_link', 'credential-harvesting verification portal', { location, action: 'click', target: 'account', explicitness: 'explicit', severity: 'high' }),
    ]);
    expect(result.independentRiskEventIds).toHaveLength(1);
    expect(result.fraud.eligible).toBe(false);
  });

  it('does not count corroboration as a second risk event', () => {
    const first = observed('job_payment', 'pay a fee to get the job', { location: 'job', action: 'pay', target: 'job' });
    const second = semantic('job_payment', 'mandatory recruitment fee', { location: 'job', action: 'pay', target: 'job' });
    expect(evaluate([first, second]).independentRiskEventIds).toHaveLength(1);
  });

  it('allows one protected direct observed event to make fraud eligible', () => {
    const result = evaluate([observed('credential_request', 'send your seed phrase', { target: 'seed phrase', action: 'send' })]);
    expect(result.fraud).toMatchObject({ eligible: true, route: 'protected_direct' });
    expect(result.highestRiskLevel).toBe('LEVEL_5_PROTECTED_DIRECT_RISK');
  });

  it('allows two genuinely independent strong observed events to converge', () => {
    const result = evaluate([
      observed('account_verification_link', 'open the account link', { location: 'line-1', action: 'open', target: 'account' }),
      observed('impersonation', 'I am the bank manager', { location: 'line-2', action: 'claim', target: 'bank manager' }),
    ]);
    expect(result.fraud).toMatchObject({ eligible: true, route: 'independent_convergence' });
    expect(result.highestRiskLevel).toBe('LEVEL_4_INDEPENDENT_CONVERGENCE');
  });

  it('does not let two descriptions of one event converge', () => {
    const shared = { location: 'line-1', action: 'open', target: 'account' };
    expect(evaluate([observed('account_verification_link', 'open link', shared), semantic('account_verification_link', 'visit portal', shared)]).fraud.eligible).toBe(false);
  });

  it('does not let weak legitimacy context erase protected risk', () => {
    const result = evaluate([observed('credential_request', 'send your private key', { target: 'private key', action: 'send' }), weakContext('this could be legitimate')]);
    expect(result.fraud.eligible).toBe(true);
    expect(result.likelySafe.eligible).toBe(false);
  });

  it('requires affirmative legitimacy evidence for likely-safe', () => {
    expect(evaluate([weakContext('a polite routine-looking message')]).likelySafe.eligible).toBe(false);
    expect(evaluate([legitimate('official_channel_guidance', 'manually navigate to the official website')]).likelySafe.eligible).toBe(true);
  });

  it('allows explicit educational framing to recontextualize quoted fraud text', () => {
    const location = 'training-example';
    const result = evaluate([
      observed('credential_request', 'a scammer may say send your seed phrase', { location, target: 'seed phrase', action: 'send' }),
      legitimate('educational_context', 'security training example of a scam', { location }),
    ]);
    expect(result.protectedEvidenceIds).toHaveLength(0);
    expect(result.likelySafe.eligible).toBe(true);
  });

  it('keeps protected fraud text protected outside genuine educational framing', () => {
    const result = evaluate([
      observed('credential_request', 'send your seed phrase', { location: 'request', target: 'seed phrase', action: 'send' }),
      legitimate('official_channel_guidance', 'this is our official support account', { location: 'claim' }),
    ]);
    expect(result.fraud.eligible).toBe(true);
    expect(result.conflicts.some((item) => item.compatibility === 'potentially_spoofable')).toBe(true);
  });

  it('does not let semantic inference alone create Level 5', () => {
    const set = deduplicateEvidence([semantic('credential_request', 'inferred seed phrase request', { target: 'seed phrase', severity: 'high', semanticConfidence: 1 })]);
    expect(classifyEvidenceLadder(set, new Set(set.events.map((event) => event.id)))[0]?.riskLevel).toBe('LEVEL_1_CONTEXTUAL_INDICATION');
  });

  it('does not count missing sender identity as risk evidence', () => {
    const result = evaluate([], [missingSender()]);
    expect(result.highestRiskLevel).toBe('LEVEL_0_NO_EVIDENCE');
    expect(result.independentRiskEventIds).toHaveLength(0);
  });

  it('allows missing sender identity to block safe eligibility when material', () => {
    const result = evaluate([legitimate('official_channel_guidance', 'use the official portal')], [missingSender()]);
    expect(result.likelySafe.eligible).toBe(false);
    expect(result.likelySafe.explanationCode).toBe('LIKELY_SAFE_BLOCKED_BY_MATERIAL_UNCERTAINTY');
  });

  it('does not let high model confidence raise ladder level', () => {
    const low = classifyEvidenceLadder(deduplicateEvidence([semantic('investment_pressure', 'possible investment pressure', { severity: 'low', semanticConfidence: 0.1 })]));
    const high = classifyEvidenceLadder(deduplicateEvidence([semantic('investment_pressure', 'possible investment pressure', { severity: 'low', semanticConfidence: 1 })]));
    expect(low[0]?.riskLevel).toBe(high[0]?.riskLevel);
  });
});

describe('Fusion V2 Phase 2 synthetic edge matrix', () => {
  it('classifies a fictional seed phrase scam as protected fraud eligible', () => expect(evaluate([observed('credential_request', 'send AcmeWallet your seed phrase', { target: 'seed phrase', action: 'send' })]).fraud.eligible).toBe(true));

  it('classifies a seed phrase safety warning as affirmative legitimacy', () => {
    const location = 'warning';
    const result = evaluate([
      observed('credential_request', 'never send your seed phrase', { location, target: 'seed phrase', action: 'send' }),
      legitimate('no_secret_request', 'AcmeWallet will never ask for your seed phrase', { location }),
    ]);
    expect(result.likelySafe.eligible).toBe(true);
  });

  it('handles a quoted scam example through explicit framing', () => {
    const location = 'article';
    expect(evaluate([observed('credential_request', 'the scam message said send your private key', { location, target: 'private key' }), legitimate('quoted_example', 'quoted scam example', { location })]).likelySafe.eligible).toBe(true);
  });

  it('makes a lone explicit phishing link suspicious but not automatically fraud', () => {
    const result = evaluate([observed('account_verification_link', 'click to verify your account', { action: 'click', target: 'account' })]);
    expect(result.suspicious.eligible).toBe(true);
    expect(result.fraud.eligible).toBe(false);
  });

  it('recognizes legitimate account-security guidance', () => expect(evaluate([legitimate('official_channel_guidance', 'open the app yourself from its official website')]).likelySafe.eligible).toBe(true));

  it('protects recruiter-controlled mandatory payment for fictional recruitment', () => expect(evaluate([observed('job_payment', 'pay the AcmeWorks recruiter before AcmeWorks hires you', { action: 'pay', target: 'job' })]).fraud.eligible).toBe(true));

  it('does not treat clearly optional normal paid training as fraud', () => {
    const result = evaluate([legitimate('standard_process', 'optional AcmeAcademy course unrelated to employment')]);
    expect(result.likelySafe.eligible).toBe(true);
    expect(result.fraud.eligible).toBe(false);
  });

  it('protects mandatory prize fees', () => expect(evaluate([observed('prize_fee', 'pay a fee to claim the AcmePrize', { action: 'pay', target: 'prize' })]).fraud.eligible).toBe(true));

  it('allows legitimate giveaway terms without a sensitive request', () => expect(evaluate([legitimate('standard_process', 'AcmeDraw terms say entry is free and no action is required')]).likelySafe.eligible).toBe(true));

  it('protects invoice-change fraud when paired with an irreversible payment', () => {
    const result = evaluate([
      observed('invoice_change', 'AcmeVendor changed its account unexpectedly', { location: 'line-1', action: 'change', target: 'account' }),
      observed('irreversible_payment', 'wire payment to the replacement account', { location: 'line-2', action: 'wire', target: 'replacement account' }),
    ]);
    expect(result.protectedFindings.some((item) => item.category === 'DECEPTIVE_IRREVERSIBLE_PAYMENT')).toBe(true);
    expect(result.fraud.eligible).toBe(true);
  });

  it('does not make an ordinary invoice payment protected by itself', () => {
    const result = evaluate([observed('irreversible_payment', 'pay the regular AcmeSupply invoice', { action: 'pay', target: 'invoice' })]);
    expect(result.protectedEvidenceIds).toHaveLength(0);
    expect(result.fraud.eligible).toBe(false);
  });

  it('protects impersonation combined with payment', () => {
    const result = evaluate([
      observed('impersonation', 'I am the AcmeCorp CEO', { location: 'line-1', action: 'claim', target: 'CEO' }),
      observed('irreversible_payment', 'send crypto to this wallet', { location: 'line-2', action: 'send', target: 'crypto' }),
    ]);
    expect(result.protectedFindings.some((item) => item.category === 'IMPERSONATION_PAYMENT_COMBINATION')).toBe(true);
  });

  it('allows an ordinary support interaction with affirmative routine-process evidence', () => expect(evaluate([legitimate('standard_process', 'AcmeHelp ticket is closed and no action is required')]).likelySafe.eligible).toBe(true));

  it('leaves a vague investment inference insufficient', () => {
    const result = evaluate([semantic('investment_pressure', 'there may be an investment next month', { severity: 'low' })]);
    expect(result.insufficientEvidence.eligible).toBe(true);
  });

  it('leaves an incomplete ambiguous message insufficient', () => expect(evaluate([], [{ ...missingSender(), type: 'conversation_context', reasonCode: 'CONVERSATION_INCOMPLETE' }]).insufficientEvidence.eligible).toBe(true));

  it('collapses duplicated deterministic and semantic evidence', () => {
    const shared = { location: 'same', action: 'click', target: 'account' };
    expect(evaluate([observed('account_verification_link', 'click account link', shared), semantic('account_verification_link', 'credential harvesting link', shared)]).independentRiskEventIds).toHaveLength(1);
  });

  it('retains independent semantic evidence without granting it protected authority', () => {
    const result = evaluate([
      observed('urgency', 'act now', { severity: 'medium', location: 'line-1' }),
      semantic('impersonation', 'appears to impersonate AcmeBank', { severity: 'high', location: 'line-2', explicitness: 'strongly_implied' }),
    ]);
    expect(result.independentRiskEventIds).toHaveLength(2);
    expect(result.protectedEvidenceIds).toHaveLength(0);
    expect(result.suspicious.eligible).toBe(true);
  });

  it('records conflict when legitimacy and risk merely coexist', () => {
    const result = evaluate([
      observed('irreversible_payment', 'send crypto now', { action: 'send', target: 'crypto' }),
      legitimate('standard_process', 'this follows AcmePay standard process'),
    ]);
    expect(result.conflicts).not.toHaveLength(0);
    expect(result.likelySafe.eligible).toBe(false);
  });
});

describe('Fusion V2 protected classification context', () => {
  it('does not protect a normal payment request without deceptive context', () => {
    const set = deduplicateEvidence([observed('irreversible_payment', 'pay the agreed invoice', { action: 'pay', target: 'invoice' })]);
    expect(classifyProtectedEvidence(set)).toHaveLength(0);
  });
});
