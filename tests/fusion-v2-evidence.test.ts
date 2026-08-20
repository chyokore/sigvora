import { describe, expect, it } from 'vitest';
import {
  canonicalFamily,
  compareEvidenceIdentity,
  countIndependentRiskEvents,
  deduplicateEvidence,
  deterministicSignalToEvidence,
  isAffirmativeLegitimacy,
  isCounterEvidence,
  mapDeterministicSignalFamily,
} from '../src/fusion-v2/index.js';
import type { EvidenceClaim, EvidenceIdentity, EvidenceKind } from '../src/fusion-v2/index.js';

const identity = (overrides: Partial<EvidenceIdentity> = {}): EvidenceIdentity => ({
  family: 'account_verification_link',
  action: 'click',
  target: 'account',
  mechanism: 'link',
  source: { field: 'content', location: 'message-1' },
  anchor: { text: 'click this link', start: 0, end: 15 },
  ...overrides,
});

const claim = (id: string, overrides: Partial<EvidenceClaim> = {}): EvidenceClaim => ({
  id,
  kind: 'OBSERVED_RISK_EVIDENCE',
  identity: identity(),
  severity: 'high',
  claim: 'Directs the user to an account verification link',
  evidenceExcerpt: 'click this link',
  provenance: {
    origin: 'deterministic_rule',
    explicitness: 'explicit',
    independence: 'independent',
    relatedEvidenceIds: [],
    sourceField: 'content',
    reliability: 'high',
    protected: false,
  },
  ...overrides,
});

const semantic = (id: string, overrides: Partial<EvidenceClaim> = {}): EvidenceClaim => claim(id, {
  kind: 'SEMANTIC_INFERENCE',
  provenance: {
    origin: 'semantic_model',
    explicitness: 'strongly_implied',
    independence: 'independent',
    relatedEvidenceIds: [],
    sourceField: 'content',
    reliability: 'medium',
    protected: false,
  },
  ...overrides,
});

describe('Fusion V2 evidence identity and provenance', () => {
  it('maps every current deterministic rule code into the controlled taxonomy', () => {
    const codes = ['CREDENTIAL_REQUEST', 'PHISHING_LINK', 'ADVANCE_PAYMENT', 'UNREALISTIC_RETURN', 'URGENCY', 'IMPERSONATION', 'SUSPICIOUS_PAYMENT', 'SECRECY_REQUEST', 'PRIZE_FEE', 'FAKE_SUPPORT', 'JOB_PAYMENT', 'INVESTMENT_PRESSURE', 'NO_SECRET_REQUEST', 'NO_UPFRONT_PAYMENT', 'OFFICIAL_CHANNEL_GUIDANCE', 'EDUCATIONAL_CONTEXT', 'QUOTED_EXAMPLE', 'LEGITIMATE_URGENCY', 'STANDARD_PROCESS'];
    expect(codes.map(mapDeterministicSignalFamily)).not.toContain('other');
  });

  it('deduplicates exact duplicate evidence', () => {
    const set = deduplicateEvidence([claim('det-1'), claim('det-2')]);
    expect(set.events).toHaveLength(1);
    expect(set.events[0]?.claims).toHaveLength(2);
    expect(set.relationships[0]?.type).toBe('duplicate');
  });

  it('normalizes synonymous families before duplicate comparison', () => {
    expect(canonicalFamily('credential-harvesting phishing link')).toBe('account_verification_link');
    const synonym = semantic('sem-1', { identity: { ...identity(), family: canonicalFamily('credential-harvesting phishing link') } });
    expect(deduplicateEvidence([claim('det-1'), synonym]).events).toHaveLength(1);
  });

  it('turns semantic recognition of observed evidence into corroboration', () => {
    const set = deduplicateEvidence([claim('det-1'), semantic('sem-1')]);
    expect(set.events).toHaveLength(1);
    expect(set.events[0]?.claims[1]).toMatchObject({ kind: 'SEMANTIC_CORROBORATION', provenance: { independence: 'corroborates_existing' } });
    expect(countIndependentRiskEvents(set)).toBe(1);
  });

  it('keeps genuinely independent evidence as separate events', () => {
    const payment = semantic('sem-payment', { identity: identity({ family: 'irreversible_payment', action: 'transfer', target: 'bitcoin', mechanism: 'wallet' }) });
    const set = deduplicateEvidence([claim('det-link'), payment]);
    expect(set.events).toHaveLength(2);
    expect(countIndependentRiskEvents(set)).toBe(2);
  });

  it('attaches a broader semantic interpretation as containment rather than independence', () => {
    const broader = semantic('sem-broad', { identity: identity({ family: 'credential_theft_interpretation' }) });
    const set = deduplicateEvidence([claim('det-link'), broader]);
    expect(set.events).toHaveLength(1);
    expect(set.relationships[0]?.type).toBe('containment');
    expect(set.events[0]?.claims[1]?.kind).toBe('SEMANTIC_CORROBORATION');
  });

  it('marks uncertain identity undetermined without granting independence', () => {
    const vagueIdentity: EvidenceIdentity = { family: 'urgency', source: { field: 'content' } };
    const set = deduplicateEvidence([claim('det-1', { identity: vagueIdentity }), semantic('sem-1', { identity: vagueIdentity })]);
    expect(set.events).toHaveLength(2);
    expect(set.events[1]?.provenances[0]?.independence).toBe('undetermined');
    expect(set.relationships[0]?.type).toBe('undetermined');
    expect(countIndependentRiskEvents(set)).toBe(1);
  });

  it('keeps the same family with different targets independent', () => {
    expect(compareEvidenceIdentity(identity({ target: 'account-a' }), identity({ target: 'account-b' }))).toBe('independent');
  });

  it('keeps the same target with different actions independent', () => {
    expect(compareEvidenceIdentity(identity({ action: 'click' }), identity({ action: 'disclose' }))).toBe('independent');
  });

  it('keeps identical wording at different positions as different events', () => {
    const first = claim('first');
    const second = semantic('second', { identity: identity({ anchor: { text: 'click this link', start: 100, end: 115 } }) });
    expect(deduplicateEvidence([first, second]).events).toHaveLength(2);
  });

  it('retains multiple provenance records on one canonical event', () => {
    const set = deduplicateEvidence([claim('det-1'), semantic('sem-1'), semantic('sem-2')]);
    expect(set.events[0]?.provenances).toHaveLength(3);
    expect(set.events[0]?.provenances.map((item) => item.origin)).toEqual(['deterministic_rule', 'semantic_model', 'semantic_model']);
  });
});

describe('Fusion V2 Phase 1 invariants', () => {
  it('does not count duplicate or corroborating evidence as independent events', () => {
    const set = deduplicateEvidence([claim('det-1'), semantic('sem-1'), semantic('sem-2')]);
    expect(countIndependentRiskEvents(set)).toBe(1);
  });

  it('ignores high semantic confidence when resolving identity', () => {
    const low = deduplicateEvidence([claim('det'), semantic('low', { semanticConfidence: 0.1 })]);
    const high = deduplicateEvidence([claim('det'), semantic('high', { semanticConfidence: 0.99 })]);
    expect(low.events).toHaveLength(1);
    expect(high.events).toHaveLength(1);
    expect(low.relationships[0]?.type).toBe(high.relationships[0]?.type);
  });

  it('keeps absence of evidence distinct from affirmative legitimacy evidence', () => {
    const absence: EvidenceKind = 'ABSENCE_OF_EVIDENCE';
    expect(isAffirmativeLegitimacy(absence)).toBe(false);
    expect(isCounterEvidence(absence)).toBe(false);
  });

  it('does not classify uncertainty as counter-evidence', () => {
    expect(isCounterEvidence('UNCERTAINTY')).toBe(false);
  });

  it('does not use wording differences alone to establish independence', () => {
    const differentlyWorded = semantic('sem', { claim: 'A credential-harvesting phishing destination is presented', evidenceExcerpt: 'verify through the portal' });
    const set = deduplicateEvidence([claim('det'), differentlyWorded]);
    expect(set.events).toHaveLength(1);
    expect(set.relationships[0]?.type).toBe('corroboration');
  });

  it('adapts deterministic counters without changing their V1 signal representation', () => {
    const adapted = deterministicSignalToEvidence({ code: 'OFFICIAL_CHANNEL_GUIDANCE', category: 'verification', severity: 'low', description: 'Use an official channel', evidence: 'official website' }, { id: 'counter-1', counter: true });
    expect(adapted.kind).toBe('AFFIRMATIVE_LEGITIMACY_EVIDENCE');
    expect(adapted.provenance).toMatchObject({ origin: 'deterministic_rule', protected: false });
  });
});
