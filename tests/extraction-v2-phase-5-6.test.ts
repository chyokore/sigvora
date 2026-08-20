import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph, extractDeterministicEvents, mapCanonicalExtractionToFusion } from '../src/extraction-v2/index.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship, ExtractionObservability } from '../src/extraction-v2/index.js';

const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
function event(id: string, extras: Partial<ExtractedEvidenceEvent> = {}): ExtractedEvidenceEvent {
  return {
    extractionId: id, family: 'credential_request', proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType: 'credential', action: 'send', target: 'seed phrase',
    source: { field: 'content', segmentId: `segment:${id}`, originalStart: 0, originalEnd: 16, normalizedStart: 0, normalizedEnd: 16, evidenceText: 'send seed phrase' },
    eventBoundary: { segmentIds: [`segment:${id}`], boundaryText: 'send seed phrase', composite: false }, observedSeverity: 'high', explicitness: 'explicit',
    extractor: { layer: 'deterministic', extractorId: 'test', version: '5.6', extractionConfidence: 1 }, framing, relationshipCandidateIds: [], ...extras,
  };
}
const map = (events: ExtractedEvidenceEvent[], relationships: ExtractedRelationship[] = [], observability?: ExtractionObservability) => mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(events, relationships), observability);

describe('Phase 5.6 offline Extraction V2 to Fusion V2 handoff', () => {
  it('maps an operative seed phrase request as observed high credential evidence without protected status', () => {
    const result = map([event('seed')]);
    expect(result.claims).toHaveLength(1); expect(result.claims[0]).toMatchObject({ kind: 'OBSERVED_RISK_EVIDENCE', severity: 'high', identity: { family: 'credential_request', target: 'seed phrase' }, provenance: { origin: 'deterministic_rule', independence: 'independent', protected: false } });
  });

  it('maps a preventative seed phrase warning as affirmative legitimacy, not operative risk', () => {
    const result = map([event('warning', { framing: { ...framing, polarity: 'negated', warning: true }, source: { ...event('x').source, evidenceText: 'Never share your seed phrase' } })]);
    expect(result.claims).toHaveLength(1); expect(result.claims[0]).toMatchObject({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', identity: { family: 'no_secret_request' } });
  });

  it('maps an educational dangerous example only as risk-reducing context', () => {
    const result = map([event('education', { framing: { ...framing, quoted: true, quotationDepth: 1, educational: true } })]);
    expect(result.claims[0]).toMatchObject({ kind: 'RISK_REDUCING_CONTEXT', identity: { family: 'educational_context' } });
  });

  it('preserves a forwarded quoted request as operative observed evidence', () => {
    const result = map([event('forwarded', { framing: { ...framing, quoted: true, quotationDepth: 1, forwardedAsEvidence: true, speaker: 'support' } })]);
    expect(result.claims[0]?.kind).toBe('OBSERVED_RISK_EVIDENCE'); expect(result.claims[0]?.identity.anchor?.text).toBe('send seed phrase');
  });

  it('withholds a bare quote and emits framing uncertainty', () => {
    const result = map([event('quote', { framing: { ...framing, quoted: true, quotationDepth: 1 } })]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents).toContainEqual({ canonicalEventId: 'canonical:event:0', reasonCode: 'FRAMING_UNRESOLVED' }); expect(result.uncertainty[0]?.type).toBe('semantic_ambiguity');
  });

  it('uses controlled severity instead of extraction observedSeverity or confidence', () => {
    const low = map([event('low', { observedSeverity: 'low', extractor: { layer: 'deterministic', extractorId: 'test', version: '5.6', extractionConfidence: 0.01 } })]);
    const high = map([event('high', { observedSeverity: 'high', extractor: { layer: 'deterministic', extractorId: 'test', version: '5.6', extractionConfidence: 0.99 } })]);
    expect(low.claims[0]?.severity).toBe('high'); expect(high.claims[0]?.severity).toBe('high');
  });

  it('maps ordinary payment to controlled medium irreversible-payment evidence', () => {
    const result = map([event('payment', { family: 'irreversible_payment', primitiveType: 'payment', action: 'pay', target: 'invoice amount', source: { ...event('x').source, evidenceText: 'pay invoice amount' } })]);
    expect(result.claims[0]).toMatchObject({ severity: 'medium', identity: { family: 'irreversible_payment' } });
  });

  it('maps explicit affirmative contexts without turning absence into legitimacy', () => {
    const affirmative = event('official', { family: 'other', primitiveType: 'affirmative_context', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', action: 'guide', target: 'official website', source: { ...event('x').source, evidenceText: 'Use only the official website' } });
    expect(map([affirmative]).claims[0]).toMatchObject({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', identity: { family: 'official_channel_guidance' } });
    expect(map([event('absence', { family: 'absence_of_risk_indicator', target: 'no risk found' })]).claims).toHaveLength(0);
  });

  it('withholds helper endpoint entities', () => {
    const helper = event('vendor', { family: 'other', primitiveType: 'role_claim', action: 'identify_recipient', target: 'vendor', actorRole: 'vendor' });
    expect(map([helper]).diagnostics.withheldEvents[0]?.reasonCode).toBe('HELPER_ENDPOINT_ONLY');
  });

  it('does not let composite membership create claims or authority', () => {
    const standalone = map([event('one')]);
    const composite = map([event('one', { eventBoundary: { segmentIds: ['segment:one'], boundaryText: 'send seed phrase', composite: true } })]);
    expect(composite.claims).toHaveLength(standalone.claims.length); expect(composite.claims[0]?.provenance.independence).toBe('independent');
  });

  it('emits one claim for duplicate raw observations of one canonical occurrence', () => {
    const duplicate = event('duplicate', { source: { ...event('seed').source }, eventBoundary: { ...event('seed').eventBoundary }, extractor: { layer: 'deterministic', extractorId: 'second', version: '5.6' } });
    expect(map([event('seed'), duplicate]).claims).toHaveLength(1);
  });

  it('preserves repeated distinct occurrences as separate claims', () => {
    const second = event('second', { occurrence: 1, source: { ...event('x').source, segmentId: 'segment:second', originalStart: 30, originalEnd: 46, normalizedStart: 30, normalizedEnd: 46 }, eventBoundary: { segmentIds: ['segment:second'], boundaryText: 'send seed phrase', composite: false } });
    expect(map([event('first', { occurrence: 0 }), second]).claims).toHaveLength(2);
  });

  it('withholds argument conflicts and emits evidence-conflict uncertainty', () => {
    const sameSource = { ...event('x').source, segmentId: 'segment:shared' };
    const result = map([event('a', { recipient: 'recruiter', source: sameSource, eventBoundary: { segmentIds: ['segment:shared'], boundaryText: 'send seed phrase', composite: false } }), event('b', { recipient: 'employer', source: sameSource, eventBoundary: { segmentIds: ['segment:shared'], boundaryText: 'send seed phrase', composite: false } })]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents.every((item) => item.reasonCode === 'IDENTITY_CONFLICT')).toBe(true); expect(result.uncertainty.every((item) => item.type === 'evidence_conflict')).toBe(true);
  });

  it('keeps relationships outside frozen Fusion identity relationships and never declares mechanisms', () => {
    const payment = event('payment', { family: 'irreversible_payment', primitiveType: 'payment', action: 'pay', target: 'fee' });
    const outcome = event('outcome', { family: 'other', primitiveType: 'prerequisite', action: 'receive', target: 'refund' });
    const relationship: ExtractedRelationship = { relationshipId: 'r', type: 'PREREQUISITE_FOR', subjectEventId: 'payment', objectEventId: 'outcome', evidenceSpanIds: ['segment:payment'], origin: 'deterministic_rule', explicitness: 'explicit' };
    const result = map([payment, outcome], [relationship]);
    expect(result.diagnostics.mappedRelationshipIds).toHaveLength(0); expect(result.diagnostics.unmappedRelationships).toHaveLength(1); expect(JSON.stringify(result)).not.toMatch(/INVESTMENT_EXTRACTION|ADVANCE_FEE_BENEFIT|RECRUITMENT_EXTRACTION|REFUND_EXTRACTION/);
  });

  it('maps supported extraction uncertainty and retains coverage mismatch outside Fusion', () => {
    const observability: ExtractionObservability = { extractionCoverage: 'partial', parsingConfidence: 0.8, unresolvedSpanCount: 1, unresolvedSegmentIds: ['s'], semanticExtractionAttempted: false, semanticExtractionOutcome: 'not_needed', unsupportedPatternDetected: false, unsupportedPatternClasses: [], extractorUncertainty: [{ type: 'recipient_resolution', segmentIds: ['s'], materiality: 'high', reasonCode: 'RECIPIENT_UNKNOWN' }, { type: 'coverage', segmentIds: ['s'], materiality: 'medium', reasonCode: 'PARTIAL' }] };
    const result = map([event('seed')], [], observability);
    expect(result.uncertainty).toContainEqual(expect.objectContaining({ type: 'recipient' })); expect(result.diagnostics.unmappedUncertainty).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'coverage' })]));
  });

  it('contains no semantic fields, verdicts, eligibility, protected findings, or confidence authority', () => {
    const serialized = JSON.stringify(map([event('seed')]));
    expect(serialized).not.toMatch(/semanticConfidence|suggested_label|verdict|fraudEligibility|protectedFindings|mechanisticConvergence/);
  });

  it('maps real extractor outputs offline without invoking Fusion decisions', () => {
    const extracted = extractDeterministicEvents({ content: 'Urgent: send your seed phrase to support.' });
    const result = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(extracted.events, extracted.relationships), extracted.framing.observability);
    expect(result.claims.some((claim) => claim.identity.family === 'credential_request')).toBe(true);
  });

  it('withholds fictional dangerous content from operative authority', () => {
    const result = map([event('fiction', { framing: { ...framing, fictional: true } })]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents[0]?.reasonCode).toBe('FICTIONAL_ONLY');
  });

  it('does not emit a negated payment as observed risk', () => {
    const result = map([event('no-payment', { family: 'irreversible_payment', primitiveType: 'payment', action: 'send', target: 'money', source: { ...event('x').source, evidenceText: 'Do not send money' }, framing: { ...framing, polarity: 'negated' } })]);
    expect(result.claims.every((claim) => claim.kind !== 'OBSERVED_RISK_EVIDENCE')).toBe(true);
  });

  it.each([
    ['Employer reimbursement', 'standard_process'],
    ['Any retailer may be used', 'standard_process'],
    ['Certification is independently administered', 'standard_process'],
    ['Refunds are returned to the original payment method', 'standard_process'],
  ])('maps explicit legitimacy fact %s without risk authority', (text, expectedFamily) => {
    const result = map([event(`legitimacy-${text}`, { family: 'other', primitiveType: 'standard_process', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', action: 'state_process', target: text.toLowerCase(), source: { ...event('x').source, evidenceText: text } })]);
    expect(result.claims[0]).toMatchObject({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', severity: 'low', identity: { family: expectedFamily } });
  });

  it('maps a guaranteed return through a fixed high-severity family rule', () => {
    const result = map([event('return', { family: 'unrealistic_return', primitiveType: 'return_claim', action: 'promise', target: 'guaranteed 20% return', observedSeverity: 'low' })]);
    expect(result.claims[0]).toMatchObject({ severity: 'high', identity: { family: 'unrealistic_return' } });
  });

  it('preserves guaranteed-return and funding constituents without declaring investment extraction', () => {
    const result = map([
      event('return', { family: 'unrealistic_return', primitiveType: 'return_claim', action: 'promise', target: 'guaranteed return' }),
      event('fund', { family: 'irreversible_payment', primitiveType: 'payment', action: 'send', target: 'crypto', source: { ...event('x').source, segmentId: 'segment:fund', originalStart: 30, originalEnd: 41, normalizedStart: 30, normalizedEnd: 41, evidenceText: 'send crypto' }, eventBoundary: { segmentIds: ['segment:fund'], boundaryText: 'send crypto', composite: false } }),
    ]);
    expect(result.claims).toHaveLength(2); expect(JSON.stringify(result)).not.toContain('INVESTMENT_EXTRACTION');
  });

  it('keeps a support role assertion and credential request as separate constituents', () => {
    const result = map([
      event('role', { family: 'impersonation', primitiveType: 'role_claim', action: 'assert_role', target: 'support', actorRole: 'support' }),
      event('credential', { source: { ...event('x').source, segmentId: 'segment:credential', originalStart: 30, originalEnd: 46, normalizedStart: 30, normalizedEnd: 46 }, eventBoundary: { segmentIds: ['segment:credential'], boundaryText: 'send seed phrase', composite: false } }),
    ]);
    expect(result.claims.map((claim) => claim.identity.family)).toEqual(['impersonation', 'credential_request']);
  });

  it.each([
    ['remote', 'remote_access', 'remote_access', 'give', 'remote access', 'high'],
    ['wallet', 'wallet_approval', 'wallet_action', 'approve', 'token spending', 'high'],
    ['verification', 'account_verification_link', 'url_destination', 'navigate', 'account', 'medium'],
  ] as const)('maps %s using controlled family severity', (_name, family, primitiveType, action, target, severity) => {
    const result = map([event(_name, { family, primitiveType, action, target })]);
    expect(result.claims[0]).toMatchObject({ severity, identity: { family } });
  });

  it('withholds malformed provenance', () => {
    const result = map([event('bad-span', { source: { ...event('x').source, originalStart: 20, originalEnd: 10 } })]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents[0]?.reasonCode).toBe('MALFORMED_PROVENANCE');
  });

  it('withholds a credential event missing its required target', () => {
    const raw = event('missing-target'); delete raw.target;
    const result = map([raw]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents[0]?.reasonCode).toBe('MISSING_REQUIRED_ARGUMENT');
  });

  it('does not let additional relationship observations change constituent severity', () => {
    const payment = event('payment', { family: 'irreversible_payment', primitiveType: 'payment', action: 'pay', target: 'fee' });
    const helper = event('helper', { family: 'other', primitiveType: 'employment', action: 'state_employment_process', target: 'job' });
    const relation = (id: string, type: ExtractedRelationship['type']): ExtractedRelationship => ({ relationshipId: id, type, subjectEventId: 'payment', objectEventId: 'helper', evidenceSpanIds: ['segment:payment'], origin: 'deterministic_rule', explicitness: 'explicit', source: { field: 'content', originalStart: id.length, originalEnd: id.length + 1, normalizedStart: id.length, normalizedEnd: id.length + 1 } });
    const one = map([payment, helper], [relation('r1', 'PREREQUISITE_FOR')]);
    const many = map([payment, helper], [relation('r1', 'PREREQUISITE_FOR'), relation('relationship-two', 'REQUIRED_FOR'), relation('relationship-three', 'UNLOCKS')]);
    expect(one.claims.find((claim) => claim.id.endsWith('canonical:event:0'))?.severity).toBe(many.claims.find((claim) => claim.id.endsWith('canonical:event:0'))?.severity);
  });

  it('withholds non-deterministic observations instead of manufacturing observed provenance', () => {
    const result = map([event('semantic', { extractor: { layer: 'semantic', extractorId: 'semantic-test', version: '5.6', extractionConfidence: 1 } })]);
    expect(result.claims).toHaveLength(0); expect(result.diagnostics.withheldEvents[0]?.reasonCode).toBe('MALFORMED_PROVENANCE');
  });

  it('never sets protected status on any mapped family', () => {
    const result = map([
      event('credential'),
      event('remote', { family: 'remote_access', primitiveType: 'remote_access', action: 'give', target: 'remote access', source: { ...event('x').source, segmentId: 'remote', originalStart: 30, originalEnd: 45, normalizedStart: 30, normalizedEnd: 45 }, eventBoundary: { segmentIds: ['remote'], boundaryText: 'give remote access', composite: false } }),
    ]);
    expect(result.claims.every((claim) => claim.provenance.protected === false)).toBe(true);
  });

  it('keeps a controlled-vendor structural entity from becoming independent risk', () => {
    const controlled = event('controlled-vendor', { family: 'other', primitiveType: 'control', action: 'state_control', target: 'company-controlled vendor' });
    expect(map([controlled]).claims).toHaveLength(0);
  });

  it('maps an explicitly optional vendor as legitimacy', () => {
    const optional = event('optional-vendor', { family: 'other', primitiveType: 'control', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', action: 'state_independence', target: 'vendor is optional' });
    expect(map([optional]).claims[0]).toMatchObject({ kind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', identity: { family: 'standard_process' } });
  });

  it('does not predeclare a refund mechanism for a refund-plus-fee graph', () => {
    const extraction = extractDeterministicEvents({ content: 'Pay the processing fee to receive the refund.' });
    const result = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(extraction.events, extraction.relationships));
    expect(JSON.stringify(result)).not.toContain('REFUND_EXTRACTION'); expect(result.claims.some((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE')).toBe(true);
  });

  it('does not turn a preventative remote-access warning into operative remote risk', () => {
    const extraction = extractDeterministicEvents({ content: 'Never give strangers remote access.' });
    const result = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(extraction.events, extraction.relationships));
    expect(result.claims.every((claim) => !(claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.identity.family === 'remote_access'))).toBe(true);
  });

  it('does not manufacture wallet-approval evidence from wallet-connect wording', () => {
    const extraction = extractDeterministicEvents({ content: 'Connect your wallet to view balances.' });
    const result = mapCanonicalExtractionToFusion(canonicalizeExtractionGraph(extraction.events, extraction.relationships));
    expect(result.claims.some((claim) => claim.identity.family === 'wallet_approval')).toBe(false);
  });

  it('keeps a generic equipment requirement as a relationship/helper fact', () => {
    const requirement = event('equipment', { family: 'other', primitiveType: 'employment', action: 'state_employment_process', target: 'equipment requirement' });
    expect(map([requirement]).diagnostics.withheldEvents[0]?.reasonCode).toBe('HELPER_ENDPOINT_ONLY');
  });
});
