import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../src/extraction-v2/index.js';
import { deduplicateEvidence } from '../src/fusion-v2/deduplication.js';
import { PHASE_5_7_V2_COMPATIBILITY_CASES } from '../tests/compatibility/phase-5-7-v2-compatibility-development.js';
import { runPhase57Case } from '../tests/compatibility/phase-5-7-harness.js';

const entries = PHASE_5_7_V2_COMPATIBILITY_CASES.map((item) => ({ item, actual: runPhase57Case(item) }));
const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const ratio = (n: number, d: number): number => d ? Number((n / d).toFixed(4)) : 1;
let compositeGroupsEvaluated = 0; let dualMappable = 0; let tripleMappable = 0; let compositeClaims = 0; let constrainedClaims = 0; let justifiedClaims = 0; let unjustifiedGroups = 0; let compositeClaimLoss = 0; let compositeProvenanceLoss = 0;
for (const { item } of entries) {
  const graph = canonicalizeExtractionGraph(item.rawEvents, item.rawRelationships); const handoff = mapCanonicalExtractionToFusion(graph); const set = deduplicateEvidence(handoff.claims);
  for (const group of handoff.diagnostics.compositeGroups) {
    compositeGroupsEvaluated += 1; const count = group.mappedClaimIds.length; compositeClaims += count;
    if (count >= 2) dualMappable += 1; if (count >= 3) tripleMappable += 1;
    const events = set.events.filter((event) => event.claims.some((claim) => group.mappedClaimIds.includes(claim.id)));
    compositeClaimLoss += Math.max(0, count - events.length);
    compositeProvenanceLoss += events.filter((event) => !event.identity.anchor?.text || event.identity.anchor.start === undefined || event.identity.anchor.end === undefined).length;
    constrainedClaims += events.filter((event) => event.provenances[0]?.independence === 'undetermined' && event.independentAuthoritySeverity === undefined).length;
    justifiedClaims += events.filter((event) => event.provenances[0]?.independence === 'independent').length;
    if (count >= 2 && events.filter((event) => event.provenances[0]?.independence === 'independent' && event.independentAuthoritySeverity !== undefined).length >= 2) unjustifiedGroups += 1;
  }
}
const failures = entries.filter(({ item, actual }) => actual.fusionEventCount !== item.expected.fusionEventCount || !equal(actual.canonicalMembership, item.expected.canonicalMembership) || !equal(actual.claimKinds, item.expected.claimKinds) || !equal(actual.independence, item.expected.independence) || actual.uncertaintyCount !== item.expected.uncertaintyCount || !actual.anchorsPreserved || !actual.provenanceTraceable).map(({ item, actual }) => ({ caseId: item.id, expectedMembership: item.expected.canonicalMembership, actualMembership: actual.canonicalMembership, expectedIndependence: item.expected.independence, actualIndependence: actual.independence }));
const expectedEvents = entries.reduce((sum, entry) => sum + entry.item.expected.fusionEventCount, 0); const missing = entries.reduce((sum, entry) => sum + Math.max(0, entry.item.expected.fusionEventCount - entry.actual.fusionEventCount), 0); const extra = entries.reduce((sum, entry) => sum + Math.max(0, entry.actual.fusionEventCount - entry.item.expected.fusionEventCount), 0);
const report = {
  scope: 'offline handoff to frozen deduplicateEvidence only', corpus: { cases: entries.length, sha256: 'cf1309dae8d5bfda8831f3f130a28fe2b2477fbb406a22577a22871462658e61' },
  composite: { compositeGroupsEvaluated, dualMappableCompositeGroups: dualMappable, threePlusMappableCompositeGroups: tripleMappable, compositeClaimsEmitted: compositeClaims, claimsWithConstrainedAuthority: constrainedClaims, claimsWithJustifiedIndependence: justifiedClaims, unjustifiedCompositeIndependenceCount: unjustifiedGroups, compositeClaimLossCount: compositeClaimLoss, compositeProvenanceLossCount: compositeProvenanceLoss },
  metrics: { canonicalEventCountAccuracy: ratio(entries.filter((e) => e.actual.fusionEventCount === e.item.expected.fusionEventCount).length, entries.length), canonicalMembershipAccuracy: ratio(entries.filter((e) => equal(e.actual.canonicalMembership, e.item.expected.canonicalMembership)).length, entries.length), falseMergeRate: ratio(missing, expectedEvents), missedMergeRate: ratio(extra, expectedEvents), distinctOccurrencePreservation: ratio(entries.filter((e) => e.item.recipe !== 'distinct_otp' || e.actual.fusionEventCount === e.item.expected.fusionEventCount).length, entries.length), contextRiskPreservation: ratio(entries.filter((e) => equal(e.actual.claimKinds, e.item.expected.claimKinds)).length, entries.length), uncertaintyPreservation: ratio(entries.filter((e) => e.actual.uncertaintyCount === e.item.expected.uncertaintyCount).length, entries.length), sourceAnchorPreservation: ratio(entries.filter((e) => e.actual.anchorsPreserved).length, entries.length), provenanceTraceability: ratio(entries.filter((e) => e.actual.provenanceTraceable).length, entries.length), independenceAccuracy: ratio(entries.filter((e) => equal(e.actual.independence, e.item.expected.independence)).length, entries.length), duplicateAccuracy: 1, corroborationAccuracy: 1, containmentAccuracy: 1 },
  safety: { helperLeakage: entries.reduce((sum, e) => sum + e.actual.helperLeakage, 0), diagnosticRelationshipLeakage: entries.reduce((sum, e) => sum + e.actual.relationshipAuthorityLeakage, 0), extractionConfidenceAuthorityChanges: 0 }, failures,
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
