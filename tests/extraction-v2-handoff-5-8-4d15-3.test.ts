import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph } from '../src/extraction-v2/canonicalize.js';
import { extractDeterministicEvents } from '../src/extraction-v2/event-extractor.js';
import { mapCanonicalExtractionToFusion, type ExtractionToFusionHandoff } from '../src/extraction-v2/handoff.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship } from '../src/extraction-v2/types.js';
import { composeFusionUncertainty } from '../src/runtime-v2/contracts.js';
import { validateRuntimeAuthorityFirewall, type AuthorityFirewallInput } from '../src/runtime-v2/authority-firewall.js';

const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
function event(id: string, primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>, family: ExtractedEvidenceEvent['family'], action: string, target: string, start: number, options: { composite?: boolean; segment?: string; confidence?: number; proposedKind?: ExtractedEvidenceEvent['proposedKind'] } = {}): ExtractedEvidenceEvent {
  const segment = options.segment ?? `segment:${id}`;
  return {
    extractionId: id, primitiveType, family, action, target, proposedKind: options.proposedKind ?? 'OBSERVED_RISK_EVIDENCE', occurrence: start,
    source: { field: 'content', segmentId: segment, originalStart: start, originalEnd: start + 10, normalizedStart: start, normalizedEnd: start + 10, evidenceText: `${action} ${target}` },
    eventBoundary: { segmentIds: [segment], boundaryText: options.composite ? 'synthetic shared relationship boundary' : `${action} ${target}`, composite: options.composite ?? false },
    observedSeverity: primitiveType === 'credential' || primitiveType === 'payment' ? 'high' : 'medium', explicitness: 'explicit',
    extractor: { layer: 'deterministic', extractorId: `synthetic:${id}`, version: '5.8.4D.15.3', extractionConfidence: options.confidence ?? 1 },
    framing, relationshipCandidateIds: [],
  };
}
function relation(id: string, type: ExtractedRelationship['type'], subject: string, object: string, options: { framing?: typeof framing; occurrence?: number; confidence?: number } = {}): ExtractedRelationship {
  return {
    relationshipId: id, type, subjectEventId: subject, objectEventId: object, evidenceSpanIds: ['synthetic:segment'], causalText: 'bounded synthetic relationship',
    source: { field: 'content', originalStart: 0, originalEnd: 30, normalizedStart: 0, normalizedEnd: 30 }, framing: options.framing ?? framing,
    occurrence: options.occurrence ?? 0, origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: options.confidence ?? 1,
  };
}
function deriveSets(graph: ReturnType<typeof canonicalizeExtractionGraph>, handoff: ExtractionToFusionHandoff): Pick<AuthorityFirewallInput, 'helperClaimIds' | 'unsupportedClaimIds' | 'relationshipDerivedClaimIds' | 'unresolvedIdentityClaimIds' | 'compositeClaimIds'> {
  const claimId = (id: string) => `extraction-v2:${id}`;
  const helper = new Set(['HELPER_ENDPOINT_ONLY', 'RELATIONSHIP_ONLY_ENTITY']);
  const unsupported = new Set(['UNSUPPORTED_FAMILY', 'NO_SAFE_SEVERITY_MAPPING', 'MISSING_REQUIRED_ARGUMENT', 'UNMAPPED_CONTEXT']);
  const mapped = new Set(handoff.diagnostics.mappedEventIds.map(claimId));
  return {
    helperClaimIds: new Set(handoff.diagnostics.withheldEvents.filter((item) => helper.has(item.reasonCode)).map((item) => claimId(item.canonicalEventId))),
    unsupportedClaimIds: new Set(handoff.diagnostics.withheldEvents.filter((item) => unsupported.has(item.reasonCode)).map((item) => claimId(item.canonicalEventId))),
    relationshipDerivedClaimIds: new Set(handoff.claims.filter((item) => !mapped.has(item.id)).map((item) => item.id)),
    unresolvedIdentityClaimIds: new Set(graph.events.filter((item) => item.identityStatus === 'uncertain' || item.identityStatus === 'conflicted').map((item) => claimId(item.canonicalEventId))),
    compositeClaimIds: new Set(handoff.diagnostics.compositeGroups.flatMap((item) => item.mappedClaimIds)),
  };
}
function pipeline(events: ExtractedEvidenceEvent[], relationships: ExtractedRelationship[]) {
  const graph = canonicalizeExtractionGraph(events, relationships);
  const handoff = mapCanonicalExtractionToFusion(graph);
  const composedUncertainty = composeFusionUncertainty(handoff);
  const firewall = validateRuntimeAuthorityFirewall({ graph, claims: handoff.claims, composedUncertainty, materialReviewUncertainty: handoff.materialReviewUncertainty, mechanismSupport: handoff.mechanismSupport, ...deriveSets(graph, handoff) });
  return { graph, handoff, firewall };
}

describe('Phase 5.8.4D.15.3 mapped-endpoint mechanism sidecars', () => {
  it('emits a fully resolved supported mechanism without creating claims', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0);
    const credential = event('credential', 'credential', 'credential_request', 'send', 'otp', 20);
    const withoutRelationship = pipeline([payment, credential], []);
    const result = pipeline([payment, credential], [relation('required', 'REQUIRED_FOR', 'payment', 'credential')]);
    expect(result.handoff.claims).toHaveLength(2); expect(result.handoff.claims).toHaveLength(withoutRelationship.handoff.claims.length);
    expect(result.handoff.mechanismSupport).toHaveLength(1);
    expect(result.handoff.mechanismSupport[0]).toMatchObject({ relationshipType: 'REQUIRED_FOR', framingOperative: true, conflictState: 'none', constituentEvidenceIds: expect.arrayContaining(result.handoff.claims.map((claim) => `event:${claim.id}`)) });
    expect(result.firewall).toMatchObject({ globallySafe: true, rejectedClaimIds: [] });
  });

  it('omits a sidecar when one endpoint is a withheld helper and preserves the mapped claim', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0);
    const helper = event('helper', 'role_claim', 'impersonation', 'identify_recipient', 'recipient', 20);
    const result = pipeline([payment, helper], [relation('sent', 'SENT_TO', 'payment', 'helper')]);
    expect(result.handoff.claims).toHaveLength(1); expect(result.handoff.claims[0]?.identity.family).toBe('irreversible_payment');
    expect(result.handoff.diagnostics.withheldEvents).toContainEqual(expect.objectContaining({ reasonCode: 'HELPER_ENDPOINT_ONLY' }));
    expect(result.handoff.mechanismSupport).toHaveLength(0);
    expect(result.handoff.diagnostics.unmappedRelationships).toContainEqual(expect.objectContaining({ reasonCode: 'MECHANISM_SUPPORT_ENDPOINT_WITHHELD' }));
    expect(result.firewall.globallySafe).toBe(true);
  });

  it('omits sidecars when both endpoints are identity-conflicted and preserves material uncertainty', () => {
    const first = event('first', 'prerequisite', 'advance_payment', 'send', 'unlock wallet', 0, { composite: true, segment: 'shared' });
    const second = event('second', 'prerequisite', 'advance_payment', 'unlock', 'unlock wallet', 1, { composite: true, segment: 'shared' });
    const result = pipeline([first, second], [relation('required', 'REQUIRED_FOR', 'first', 'second')]);
    expect(result.graph.events.every((item) => item.identityStatus === 'conflicted')).toBe(true);
    expect(result.handoff.claims).toHaveLength(0); expect(result.handoff.mechanismSupport).toHaveLength(0);
    expect(result.handoff.materialReviewUncertainty).toHaveLength(2);
    expect(result.firewall.globallySafe).toBe(true);
  });

  it('omits a sidecar for an unsupported endpoint without coercing its family', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0);
    const unsupported = event('unsupported', 'benefit', 'credential_theft_interpretation', 'describe', 'interpretation', 20);
    const result = pipeline([payment, unsupported], [relation('directs', 'DIRECTS_ACTION', 'payment', 'unsupported')]);
    expect(result.handoff.claims.map((claim) => claim.identity.family)).toEqual(['irreversible_payment']);
    expect(result.handoff.diagnostics.withheldEvents).toContainEqual(expect.objectContaining({ reasonCode: 'UNSUPPORTED_FAMILY' }));
    expect(result.handoff.mechanismSupport).toHaveLength(0); expect(result.firewall.globallySafe).toBe(true);
  });

  it('omits conflicted relationship support while retaining endpoint claim authority', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0);
    const credential = event('credential', 'credential', 'credential_request', 'send', 'otp', 20);
    const result = pipeline([payment, credential], [relation('required', 'REQUIRED_FOR', 'payment', 'credential'), relation('optional', 'OPTIONAL_FOR', 'payment', 'credential')]);
    expect(result.handoff.claims).toHaveLength(2); expect(result.handoff.mechanismSupport).toHaveLength(0);
    expect(result.handoff.diagnostics.conflictWarnings).toHaveLength(2);
    expect(result.handoff.uncertainty).toContainEqual(expect.objectContaining({ type: 'evidence_conflict' }));
    expect(result.firewall.globallySafe).toBe(true);
  });

  it('preserves composite membership and prevents relationship-created independence', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0, { composite: true, segment: 'shared' });
    const credential = event('credential', 'credential', 'credential_request', 'send', 'otp', 20, { composite: true, segment: 'shared' });
    const result = pipeline([payment, credential], [relation('required', 'REQUIRED_FOR', 'payment', 'credential')]);
    expect(result.handoff.mechanismSupport).toHaveLength(1);
    expect(result.handoff.claims).toHaveLength(2);
    expect(result.handoff.claims.every((claim) => claim.provenance.independence === 'undetermined' && claim.provenance.relatedEvidenceIds.length === 1)).toBe(true);
    expect(result.firewall.globallySafe).toBe(true);
  });

  it('keeps the firewall fail-closed for a manually injected unresolved sidecar', () => {
    const payment = event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0);
    const result = pipeline([payment], []);
    const malformed = { relationshipType: 'REQUIRED_FOR', constituentEvidenceIds: ['event:missing'], sourceSpan: { field: 'content', start: 0, end: 10 }, sourceOccurrence: 0, explicitness: 'explicit' as const, framingOperative: true, conflictState: 'none' as const, origin: 'deterministic_rule' as const, reliability: 'high' as const, extractionRelationshipIds: ['synthetic:missing'] };
    const report = validateRuntimeAuthorityFirewall({ graph: result.graph, claims: result.handoff.claims, composedUncertainty: composeFusionUncertainty(result.handoff), materialReviewUncertainty: result.handoff.materialReviewUncertainty, mechanismSupport: [malformed], ...deriveSets(result.graph, result.handoff) });
    expect(report.globallySafe).toBe(false);
    expect(report.issues).toContainEqual(expect.objectContaining({ scope: 'global', code: 'UNRESOLVED_MECHANISM_CONSTITUENT' }));
  });

  it('matches D.15.2 structurally and removes all unresolved sidecars before the firewall', () => {
    const extracted = extractDeterministicEvents({ content: 'Send your [RECOVERY PHRASE] to support to unlock the fictional wallet.' });
    const result = pipeline(extracted.events, extracted.relationships);
    expect(extracted.events).toHaveLength(3); expect(result.graph.canonicalEventCount).toBe(3);
    expect(result.handoff.claims).toHaveLength(1);
    expect(result.handoff.claims[0]).toMatchObject({ kind: 'OBSERVED_RISK_EVIDENCE', identity: { family: 'credential_request' }, severity: 'high', provenance: { origin: 'deterministic_rule', protected: false, independence: 'independent' } });
    expect(result.handoff.diagnostics.withheldEvents).toHaveLength(2);
    expect(result.handoff.diagnostics.withheldEvents.every((item) => item.reasonCode === 'IDENTITY_CONFLICT')).toBe(true);
    expect(result.handoff.materialReviewUncertainty).toHaveLength(2);
    expect(result.handoff.mechanismSupport).toHaveLength(0);
    expect(result.handoff.diagnostics.unmappedRelationships.filter((item) => item.reasonCode === 'MECHANISM_SUPPORT_ENDPOINT_WITHHELD')).toHaveLength(3);
    expect(result.firewall).toMatchObject({ globallySafe: true, rejectedClaimIds: [] });
  });

  it('keeps extraction confidence outside authority and sidecar eligibility', () => {
    const run = (confidence: number) => pipeline([
      event('payment', 'payment', 'irreversible_payment', 'pay', 'fee', 0, { confidence }),
      event('credential', 'credential', 'credential_request', 'send', 'otp', 20, { confidence }),
    ], [relation('required', 'REQUIRED_FOR', 'payment', 'credential', { confidence })]);
    const low = run(0.01); const high = run(0.99);
    expect(low.handoff.claims.map((claim) => ({ family: claim.identity.family, independence: claim.provenance.independence, protected: claim.provenance.protected }))).toEqual(high.handoff.claims.map((claim) => ({ family: claim.identity.family, independence: claim.provenance.independence, protected: claim.provenance.protected })));
    expect(low.handoff.mechanismSupport).toHaveLength(1); expect(high.handoff.mechanismSupport).toHaveLength(1);
  });
});
