import { describe, expect, it } from 'vitest';
import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../../src/extraction-v2/index.js';
import { deduplicateEvidence } from '../../src/fusion-v2/deduplication.js';
import { PHASE_5_7_V2_COMPATIBILITY_CASES } from './phase-5-7-v2-compatibility-development.js';
import { runPhase57Case } from './phase-5-7-harness.js';

describe('Phase 5.7 v2 corrected compatibility corpus', () => {
  it('contains 140 development-only cases', () => expect(PHASE_5_7_V2_COMPATIBILITY_CASES).toHaveLength(140));

  it.each(PHASE_5_7_V2_COMPATIBILITY_CASES)('$id matches corrected compatibility expectations', (item) => {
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
    expect(actual.anchorsPreserved).toBe(true); expect(actual.provenanceTraceable).toBe(true);
  });

  it('causally audits every multi-mapped composite group', () => {
    let audited = 0;
    for (const item of PHASE_5_7_V2_COMPATIBILITY_CASES) {
      const graph = canonicalizeExtractionGraph(item.rawEvents, item.rawRelationships); const handoff = mapCanonicalExtractionToFusion(graph); const set = deduplicateEvidence(handoff.claims);
      for (const group of handoff.diagnostics.compositeGroups.filter((candidate) => candidate.mappedClaimIds.length >= 2)) {
        audited += 1;
        const events = set.events.filter((event) => event.claims.some((claim) => group.mappedClaimIds.includes(claim.id)));
        expect(events).toHaveLength(group.mappedClaimIds.length);
        expect(events.every((event) => event.provenances[0]?.independence === 'undetermined' && event.independentAuthoritySeverity === undefined)).toBe(true);
      }
    }
    expect(audited).toBeGreaterThanOrEqual(30);
  });
});
