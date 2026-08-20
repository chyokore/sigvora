import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../../src/extraction-v2/index.js';
import { deduplicateEvidence } from '../../src/fusion-v2/deduplication.js';
import type { EvidenceClaim } from '../../src/fusion-v2/evidence.js';
import type { ExtractedEvidenceEvent } from '../../src/extraction-v2/index.js';
import { PHASE_5_7_COMPATIBILITY_CASES } from './phase-5-7-compatibility-development.js';
import { runPhase57Case } from './phase-5-7-harness.js';

describe('Phase 5.7 frozen Fusion canonicalization compatibility corpus', () => {
  it('contains exactly 100 development-only cases', () => expect(PHASE_5_7_COMPATIBILITY_CASES).toHaveLength(100));

  it.each(PHASE_5_7_COMPATIBILITY_CASES)('$id matches its handoff and canonicalization contract', (item) => {
    const actual = runPhase57Case(item);
    expect(actual.extractionEventCount).toBe(item.expected.extractionEventCount);
    expect(actual.handoffClaimCount).toBe(item.expected.handoffClaimCount);
    expect(actual.withheldEventCount).toBe(item.expected.withheldEventCount);
    expect(actual.fusionEventCount).toBe(item.expected.fusionEventCount);
    expect(actual.canonicalMembership).toEqual(item.expected.canonicalMembership);
    expect(actual.relationshipTypes).toEqual(item.expected.relationshipTypes);
    expect(actual.independence).toEqual(item.expected.independence);
    expect(actual.uncertaintyCount).toBe(item.expected.uncertaintyCount);
    expect(actual.claimKinds).toEqual(item.expected.claimKinds);
    expect(actual.diagnosticRelationshipCount).toBe(item.expected.diagnosticRelationshipCount);
    expect(actual.anchorsPreserved).toBe(true);
    expect(actual.provenanceTraceable).toBe(item.expected.provenanceTraceable);
    expect(actual.helperLeakage + actual.framingLeakage + actual.legitimacyToRiskLeakage + actual.relationshipAuthorityLeakage).toBe(0);
  });
});

describe('Phase 5.7 targeted identity compatibility', () => {
  const base = (): EvidenceClaim => ({
    id: 'a', kind: 'OBSERVED_RISK_EVIDENCE', identity: { family: 'credential_request', action: 'send', target: 'otp', source: { field: 'content', location: 'segment:1' }, anchor: { text: 'send otp', start: 0, end: 8, occurrence: 0 } },
    severity: 'high', claim: 'send otp', evidenceExcerpt: 'send otp', provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false },
  });

  it('merges an exact same-origin duplicate without independent inflation', () => {
    const duplicate = { ...base(), id: 'b', identity: { ...base().identity, source: { ...base().identity.source }, anchor: { ...base().identity.anchor } }, provenance: { ...base().provenance, relatedEvidenceIds: [] } };
    const set = deduplicateEvidence([base(), duplicate]);
    expect(set.events).toHaveLength(1); expect(set.relationships).toContainEqual(expect.objectContaining({ type: 'duplicate' })); expect(set.events[0]?.claims[1]?.provenance.independence).toBe('duplicates_existing');
  });

  it('converts equivalent non-semantic cross-origin support to corroboration without a second event', () => {
    const support: EvidenceClaim = { ...base(), id: 'verified', provenance: { ...base().provenance, origin: 'external_verification', relatedEvidenceIds: [] } };
    const set = deduplicateEvidence([base(), support]);
    expect(set.events).toHaveLength(1); expect(set.relationships[0]?.type).toBe('corroboration'); expect(set.events[0]?.claims[1]?.provenance.independence).toBe('corroborates_existing'); expect(set.events[0]?.independentAuthoritySeverity).toBe('high');
  });

  it('treats a controlled broader identity as containment without independence', () => {
    const broader: EvidenceClaim = { ...base(), id: 'broader', identity: { ...base().identity, family: 'credential_theft_interpretation' }, provenance: { ...base().provenance, origin: 'external_verification', relatedEvidenceIds: [] } };
    const set = deduplicateEvidence([base(), broader]);
    expect(set.events).toHaveLength(1); expect(set.relationships[0]?.type).toBe('containment'); expect(set.events[0]?.claims[1]?.provenance.independence).toBe('corroborates_existing');
  });

  it('preserves two identical phrases at different source occurrences', () => {
    const second: EvidenceClaim = { ...base(), id: 'second', identity: { ...base().identity, source: { field: 'content', location: 'segment:2' }, anchor: { ...base().identity.anchor, start: 30, end: 38, occurrence: 1 } }, provenance: { ...base().provenance, relatedEvidenceIds: [] } };
    expect(deduplicateEvidence([base(), second]).events).toHaveLength(2);
  });

  it('does not merge risk and legitimacy wording for the same target', () => {
    const legitimacy: EvidenceClaim = { ...base(), id: 'warning', kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', identity: { ...base().identity, family: 'no_secret_request', source: { field: 'content', location: 'warning' }, anchor: { text: 'never send otp', start: 20, end: 34, occurrence: 1 } }, severity: 'low', provenance: { ...base().provenance, relatedEvidenceIds: [] } };
    const set = deduplicateEvidence([base(), legitimacy]);
    expect(set.events).toHaveLength(2); expect(set.events.map((event) => event.primaryKind)).toEqual(['OBSERVED_RISK_EVIDENCE', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE']);
  });

  it('does not let diagnostic causal relationship count alter Fusion output', () => {
    const corpusCase = PHASE_5_7_COMPATIBILITY_CASES.find((item) => item.recipe === 'relationship_heavy');
    if (!corpusCase) throw new Error('relationship-heavy fixture missing');
    const graph = canonicalizeExtractionGraph(corpusCase.rawEvents, corpusCase.rawRelationships);
    const withRelationships = deduplicateEvidence(mapCanonicalExtractionToFusion(graph).claims);
    const oneRelationship = deduplicateEvidence(mapCanonicalExtractionToFusion({ ...graph, relationships: graph.relationships.slice(0, 1), sourceRelationships: graph.sourceRelationships.slice(0, 1), sourceRelationshipCount: 1, canonicalRelationshipCount: 1 }).claims);
    expect(withRelationships.events.map((event) => ({ identity: event.identity, severity: event.severity }))).toEqual(oneRelationship.events.map((event) => ({ identity: event.identity, severity: event.severity })));
    expect(withRelationships.relationships).toEqual(oneRelationship.relationships);
  });

  it.each([
    ['credential_request', 'credential', 'send', 'seed phrase'],
    ['account_verification_link', 'url_destination', 'navigate', 'account'],
    ['irreversible_payment', 'payment', 'pay', 'invoice amount'],
    ['advance_payment', 'prerequisite', 'pay', 'release fee'],
    ['prize_fee', 'prerequisite', 'pay', 'prize'],
    ['job_payment', 'payment', 'pay', 'job onboarding'],
    ['unrealistic_return', 'return_claim', 'promise', 'guaranteed return'],
    ['investment_pressure', 'pressure', 'pressure', 'invest now'],
    ['urgency', 'pressure', 'pressure', 'act today'],
    ['wallet_approval', 'wallet_action', 'approve', 'token spending'],
    ['remote_access', 'remote_access', 'give', 'remote access'],
    ['fake_support', 'role_claim', 'assert_role', 'support'],
  ] as const)('preserves a stable anchored identity for mapped risk family %s', (family, primitiveType, action, target) => {
    const fixture = PHASE_5_7_COMPATIBILITY_CASES[0]?.rawEvents[0];
    if (!fixture) throw new Error('base fixture missing');
    const raw: ExtractedEvidenceEvent = { ...fixture, extractionId: `family:${family}`, family, primitiveType, action, target, source: { ...fixture.source, evidenceText: `${action} ${target}` }, eventBoundary: { ...fixture.eventBoundary, boundaryText: `${action} ${target}` } };
    const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph([raw], []));
    const set = deduplicateEvidence(handoff.claims);
    expect(set.events).toHaveLength(1); expect(set.events[0]?.identity).toMatchObject({ family, action, target, source: { field: 'content' }, anchor: { start: expect.any(Number), end: expect.any(Number) } });
  });

  it('keeps same-span different-family claims separate', () => {
    const first = base();
    const payment: EvidenceClaim = { ...base(), id: 'payment', identity: { ...base().identity, family: 'irreversible_payment', action: 'pay', target: 'fee' }, severity: 'medium', provenance: { ...base().provenance, relatedEvidenceIds: [] } };
    expect(deduplicateEvidence([first, payment]).events).toHaveLength(2);
  });

  it('withholds same-span conflicting mechanisms before Fusion', () => {
    const corpusBase = PHASE_5_7_COMPATIBILITY_CASES[0]?.rawEvents[0];
    if (!corpusBase) throw new Error('base fixture missing');
    const left = { ...corpusBase, extractionId: 'mechanism:left', mechanism: 'wallet' };
    const right = { ...corpusBase, extractionId: 'mechanism:right', mechanism: 'link' };
    const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph([left, right], []));
    expect(handoff.claims).toHaveLength(0); expect(handoff.uncertainty.every((item) => item.type === 'evidence_conflict')).toBe(true);
  });

  it('keeps identical payment wording for different represented benefits distinct by occurrence', () => {
    const first: EvidenceClaim = { ...base(), id: 'refund-payment', identity: { ...base().identity, family: 'advance_payment', action: 'pay', target: 'fee', source: { field: 'content', location: 'refund' }, anchor: { text: 'pay fee', start: 0, end: 7, occurrence: 0 } }, severity: 'medium' };
    const second: EvidenceClaim = { ...first, id: 'prize-payment', identity: { ...first.identity, source: { field: 'content', location: 'prize' }, anchor: { text: 'pay fee', start: 30, end: 37, occurrence: 1 } }, provenance: { ...first.provenance, relatedEvidenceIds: [] } };
    expect(deduplicateEvidence([first, second]).events).toHaveLength(2);
  });

  it('preserves canonical authority when extraction and relationship confidence vary', () => {
    const corpusCase = PHASE_5_7_COMPATIBILITY_CASES.find((item) => item.recipe === 'relationship_heavy');
    if (!corpusCase) throw new Error('relationship-heavy fixture missing');
    const vary = (confidence: number) => {
      const events = corpusCase.rawEvents.map((event) => ({ ...event, extractor: { ...event.extractor, extractionConfidence: confidence } }));
      const relationships = corpusCase.rawRelationships.map((relationship) => ({ ...relationship, extractionConfidence: confidence }));
      const handoff = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(events, relationships));
      return deduplicateEvidence(handoff.claims).events.map((event) => ({ identity: event.identity, primaryKind: event.primaryKind, severity: event.severity, authority: event.independentAuthoritySeverity }));
    };
    expect(vary(0.01)).toEqual(vary(0.99));
  });
});
