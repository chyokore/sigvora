import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../src/extraction-v2/index.js';
import { deduplicateEvidence } from '../src/fusion-v2/deduplication.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship } from '../src/extraction-v2/index.js';

const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
function event(id: string, primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>, family: ExtractedEvidenceEvent['family'], action: string, target: string, start: number, composite = true, extras: Partial<ExtractedEvidenceEvent> = {}): ExtractedEvidenceEvent {
  return { extractionId: id, family, proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType, action, target, occurrence: start, source: { field: 'content', segmentId: composite ? 'shared' : `segment:${start}`, originalStart: start, originalEnd: start + 10, normalizedStart: start, normalizedEnd: start + 10, evidenceText: `${action} ${target}` }, eventBoundary: { segmentIds: [composite ? 'shared' : `segment:${start}`], boundaryText: composite ? 'pay fee and send otp before continuing' : `${action} ${target}`, composite }, observedSeverity: 'high', explicitness: 'explicit', extractor: { layer: 'deterministic', extractorId: id, version: '5.6.1', extractionConfidence: 1 }, framing, relationshipCandidateIds: [], ...extras };
}
const relation = (id: string, type: ExtractedRelationship['type'], subject: string, object: string): ExtractedRelationship => ({ relationshipId: id, type, subjectEventId: subject, objectEventId: object, evidenceSpanIds: ['shared'], origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: 1, source: { field: 'content', originalStart: 0, originalEnd: 30, normalizedStart: 0, normalizedEnd: 30 } });
const run = (events: ExtractedEvidenceEvent[], relationships: ExtractedRelationship[] = []) => {
  const graph = canonicalizeExtractionGraph(events, relationships); const handoff = mapCanonicalExtractionToFusion(graph); return { graph, handoff, set: deduplicateEvidence(handoff.claims) };
};

describe('Phase 5.6.1 composite-aware handoff authority', () => {
  it('keeps dual-mappable payment and credential constituents distinct but non-independent', () => {
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('credential', 'credential', 'credential_request', 'send', 'otp', 15)]);
    expect(result.handoff.claims).toHaveLength(2); expect(result.handoff.claims.every((claim) => claim.provenance.independence === 'undetermined')).toBe(true);
    expect(result.set.events).toHaveLength(2); expect(result.set.events.every((item) => item.independentAuthoritySeverity === undefined)).toBe(true);
  });

  it('constrains all three mappable constituents in one composite', () => {
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('credential', 'credential', 'credential_request', 'send', 'otp', 15), event('remote', 'remote_access', 'remote_access', 'give', 'remote access', 30)]);
    expect(result.handoff.claims).toHaveLength(3); expect(result.handoff.claims.every((claim) => claim.provenance.independence === 'undetermined')).toBe(true);
  });

  it('constrains same-family constituents without merging their identities', () => {
    const result = run([event('first-payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('second-payment', 'payment', 'irreversible_payment', 'send', 'crypto', 15)]);
    expect(result.handoff.claims).toHaveLength(2); expect(result.set.events).toHaveLength(2); expect(result.set.events.every((item) => item.provenances[0]?.independence === 'undetermined')).toBe(true);
  });

  it('leaves separate non-composite occurrences independently authoritative', () => {
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0, false), event('credential', 'credential', 'credential_request', 'send', 'otp', 50, false)]);
    expect(result.handoff.claims.every((claim) => claim.provenance.independence === 'independent')).toBe(true); expect(result.set.events.every((item) => item.independentAuthoritySeverity !== undefined)).toBe(true);
  });

  it('constrains distinct raw constituent observations sharing one composite occurrence', () => {
    const result = run([event('payment-observation', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('credential-observation', 'credential', 'credential_request', 'send', 'otp', 15)]);
    expect(result.graph.canonicalEventCount).toBe(2); expect(result.handoff.claims.map((claim) => claim.provenance.independence)).toEqual(['undetermined', 'undetermined']);
  });

  it('withholds a composite helper and leaves the sole mapped payment authority unchanged', () => {
    const helper = event('helper', 'employment', 'other', 'state_employment_process', 'job', 15);
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), helper]);
    expect(result.handoff.claims).toHaveLength(1); expect(result.handoff.claims[0]?.provenance.independence).toBe('independent'); expect(result.handoff.diagnostics.withheldEvents).toContainEqual(expect.objectContaining({ reasonCode: 'HELPER_ENDPOINT_ONLY' }));
  });

  it('preserves risk and legitimacy kinds while constraining shared composite authority', () => {
    const legitimacy = event('reimbursement', 'standard_process', 'other', 'state_process', 'employer reimbursement', 15, true, { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' });
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), legitimacy]);
    expect(result.handoff.claims.map((claim) => claim.kind)).toEqual(['OBSERVED_RISK_EVIDENCE', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE']); expect(result.handoff.claims.every((claim) => claim.provenance.independence === 'undetermined')).toBe(true);
  });

  it('is invariant to extraction confidence', () => {
    const make = (confidence: number) => run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0, true, { extractor: { layer: 'deterministic', extractorId: 'payment', version: '5.6.1', extractionConfidence: confidence } }), event('credential', 'credential', 'credential_request', 'send', 'otp', 15, true, { extractor: { layer: 'deterministic', extractorId: 'credential', version: '5.6.1', extractionConfidence: confidence } })]).set.events.map((item) => ({ family: item.identity.family, independence: item.provenances[0]?.independence, authority: item.independentAuthoritySeverity }));
    expect(make(0.01)).toEqual(make(0.99));
  });

  it('is invariant to diagnostic causal relationship count', () => {
    const events = [event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('credential', 'credential', 'credential_request', 'send', 'otp', 15)];
    const one = run(events, [relation('r1', 'PREREQUISITE_FOR', 'payment', 'credential')]);
    const many = run(events, [relation('r1', 'PREREQUISITE_FOR', 'payment', 'credential'), relation('r2', 'REQUIRED_FOR', 'payment', 'credential'), relation('r3', 'UNLOCKS', 'payment', 'credential')]);
    expect(many.set.events.map((item) => ({ family: item.identity.family, independence: item.provenances[0]?.independence, authority: item.independentAuthoritySeverity }))).toEqual(one.set.events.map((item) => ({ family: item.identity.family, independence: item.provenances[0]?.independence, authority: item.independentAuthoritySeverity })));
  });

  it('records composite IDs, peers, source span, and authority consequence', () => {
    const result = run([event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0), event('credential', 'credential', 'credential_request', 'send', 'otp', 15)]);
    expect(result.handoff.diagnostics.compositeGroups[0]).toMatchObject({ compositeGroupId: 'canonical:composite:0', mappedClaimIds: ['extraction-v2:canonical:event:0', 'extraction-v2:canonical:event:1'], sharedSourceSpan: { field: 'content', originalStart: 0, originalEnd: 25 }, authorityConsequence: 'COMPOSITE_AUTHORITY_CONSTRAINED' });
    expect(result.handoff.diagnostics.authorityWarnings.filter((item) => item.startsWith('COMPOSITE_AUTHORITY_CONSTRAINED:'))).toHaveLength(2);
  });
});
