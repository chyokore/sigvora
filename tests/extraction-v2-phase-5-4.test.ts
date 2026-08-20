import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph, extractDeterministicEvents } from '../src/extraction-v2/index.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship } from '../src/extraction-v2/index.js';

const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
function event(id: string, start: number, end: number, extras: Partial<ExtractedEvidenceEvent> = {}): ExtractedEvidenceEvent {
  return { extractionId: id, family: 'credential_request', proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType: 'credential', action: 'send', target: 'otp', source: { field: 'content', segmentId: 'segment:0', originalStart: start, originalEnd: end, normalizedStart: start, normalizedEnd: end, evidenceText: 'send your OTP' }, eventBoundary: { segmentIds: ['segment:0'], boundaryText: 'send your OTP', composite: false }, observedSeverity: 'high', explicitness: 'explicit', extractor: { layer: 'deterministic', extractorId: `extractor:${id}`, version: 'phase-5.4' }, framing, relationshipCandidateIds: [], ...extras };
}
function relationship(id: string, subject: string, object: string, extras: Partial<ExtractedRelationship> = {}): ExtractedRelationship {
  return { relationshipId: id, type: 'REQUESTS', subjectEventId: subject, objectEventId: object, evidenceSpanIds: ['segment:0'], causalText: 'send your OTP', origin: 'deterministic_rule', explicitness: 'explicit', ...extras };
}

describe('Phase 5.4 extraction graph canonicalization', () => {
  it('merges exact duplicates without discarding observations', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 0, 13)], []);
    expect(graph.events).toHaveLength(1); expect(graph.events[0]?.sourceObservationIds).toEqual(['a', 'b']);
    expect(graph.identityDecisions).toContainEqual(expect.objectContaining({ outcome: 'EXACT_DUPLICATE' }));
  });
  it('merges a contained compatible observation as enrichment', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 0, 24, { recipient: 'support', source: { ...event('x', 0, 24).source, evidenceText: 'send your OTP to support' }, eventBoundary: { segmentIds: ['segment:0'], boundaryText: 'send your OTP to support', composite: false } })], []);
    expect(graph.events).toHaveLength(1); expect(graph.events[0]?.recipients).toEqual(['support']);
    expect(graph.identityDecisions.some((item) => item.outcome === 'CONTAINED_OBSERVATION')).toBe(true);
  });
  it('does not merge conflicting recipients', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13, { recipient: 'recruiter' }), event('b', 0, 13, { recipient: 'employer' })], []);
    expect(graph.events).toHaveLength(2); expect(graph.conflicts).toContainEqual(expect.objectContaining({ type: 'ARGUMENT_CONFLICT' }));
  });
  it('does not merge conflicting framing', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 0, 13, { framing: { ...framing, quoted: true, quotationDepth: 1 } })], []);
    expect(graph.events).toHaveLength(2); expect(graph.conflicts).toContainEqual(expect.objectContaining({ type: 'FRAMING_CONFLICT' }));
  });
  it('preserves repeated identical wording at different locations', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 30, 43, { source: { ...event('x', 30, 43).source, segmentId: 'segment:1' }, eventBoundary: { segmentIds: ['segment:1'], boundaryText: 'send your OTP', composite: false } })], []);
    expect(graph.events).toHaveLength(2); expect(graph.identityDecisions.some((item) => item.outcome === 'DISTINCT_OCCURRENCE')).toBe(true);
  });
  it('preserves quote and body occurrences separately', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 20, 33, { source: { ...event('x', 20, 33).source, segmentId: 'quote:1' }, framing: { ...framing, quoted: true, quotationDepth: 1 }, eventBoundary: { segmentIds: ['quote:1'], boundaryText: '"send your OTP"', composite: false } })], []);
    expect(graph.events).toHaveLength(2);
  });
  it('rewrites valid relationship endpoints', () => {
    const events = [event('a', 0, 13), event('a-duplicate', 0, 13), event('b', 20, 30, { primitiveType: 'role_claim', family: 'impersonation', action: 'assert_role', target: 'support', source: { ...event('x', 20, 30).source, evidenceText: 'support' } })];
    const graph = canonicalizeExtractionGraph(events, [relationship('r', 'a-duplicate', 'b')]);
    expect(graph.relationships[0]?.subjectCanonicalEventId).toBe(graph.events.find((item) => item.sourceObservationIds.includes('a'))?.canonicalEventId);
    expect(graph.integrity.danglingReferenceCount).toBe(0);
  });
  it('deduplicates equivalent relationship observations while retaining provenance', () => {
    const events = [event('a', 0, 13), event('b', 20, 30, { primitiveType: 'role_claim', family: 'impersonation' })];
    const source = { field: 'content', originalStart: 0, originalEnd: 30, normalizedStart: 0, normalizedEnd: 30 } as const;
    const graph = canonicalizeExtractionGraph(events, [relationship('r1', 'a', 'b', { source }), relationship('r2', 'a', 'b', { source })]);
    expect(graph.relationships).toHaveLength(1); expect(graph.relationships[0]?.sourceRelationshipIds).toEqual(['r1', 'r2']);
  });
  it('preserves separate relationship occurrences', () => {
    const events = [event('a', 0, 13), event('b', 20, 30, { primitiveType: 'role_claim', family: 'impersonation' })];
    const graph = canonicalizeExtractionGraph(events, [relationship('r1', 'a', 'b', { source: { field: 'content', originalStart: 0, originalEnd: 30, normalizedStart: 0, normalizedEnd: 30 } }), relationship('r2', 'a', 'b', { source: { field: 'content', originalStart: 50, originalEnd: 80, normalizedStart: 50, normalizedEnd: 80 } })]);
    expect(graph.relationships).toHaveLength(2);
  });
  it('suppresses a rewritten self-edge and records the decision', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 0, 13)], [relationship('r', 'a', 'b')]);
    expect(graph.relationships).toHaveLength(0); expect(graph.conflicts).toContainEqual(expect.objectContaining({ type: 'SELF_EDGE_SUPPRESSED' }));
  });
  it('detects contradictory relationship types without choosing one', () => {
    const events = [event('a', 0, 13), event('b', 20, 30, { primitiveType: 'employment', family: 'other' })];
    const graph = canonicalizeExtractionGraph(events, [relationship('r1', 'a', 'b', { type: 'OPTIONAL_FOR' }), relationship('r2', 'a', 'b', { type: 'REQUIRED_FOR' })]);
    expect(graph.relationships).toHaveLength(2); expect(graph.conflicts).toContainEqual(expect.objectContaining({ type: 'RELATIONSHIP_CONFLICT' }));
  });
  it('creates composite groups without merging constituent primitives', () => {
    const raw = extractDeterministicEvents({ content: 'Pay the fee before receiving the prize.' }); const graph = canonicalizeExtractionGraph(raw.events, raw.relationships);
    expect(graph.compositeGroups.length).toBeGreaterThan(0); expect(graph.compositeGroups[0]?.constituentCanonicalEventIds.length).toBeGreaterThan(1);
  });
  it('retains all framing and extractor observations', () => {
    const graph = canonicalizeExtractionGraph([event('a', 0, 13), event('b', 0, 13, { extractor: { layer: 'deterministic', extractorId: 'extractor:b', version: 'two' } })], []);
    expect(graph.events[0]?.extractorObservations).toHaveLength(2); expect(graph.events[0]?.framingProfiles).toEqual([framing]);
  });
  it('has no verdict, score, authority, or Fusion metadata', () => expect(JSON.stringify(canonicalizeExtractionGraph([event('a', 0, 13)], []))).not.toMatch(/verdict|riskScore|fraudProbability|fusionEligibility|protectedStatus/));
  it('reports zero integrity failures for valid graphs', () => expect(canonicalizeExtractionGraph([event('a', 0, 13)], []).integrity).toEqual({ danglingReferenceCount: 0, duplicateAssignmentCount: 0, integrityFailureCount: 0, issues: [] }));
  it('reports raw dangling relationship endpoints', () => expect(canonicalizeExtractionGraph([event('a', 0, 13)], [relationship('r', 'a', 'missing')]).integrity).toMatchObject({ danglingReferenceCount: 1, integrityFailureCount: 1, issues: ['DANGLING_REFERENCE'] }));
});
