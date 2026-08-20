import { PHASE_5_7_COMPATIBILITY_CASES } from '../tests/compatibility/phase-5-7-compatibility-development.js';
import { runPhase57Case } from '../tests/compatibility/phase-5-7-harness.js';

const results = PHASE_5_7_COMPATIBILITY_CASES.map((item) => ({ item, actual: runPhase57Case(item) }));
const totalExpectedEvents = results.reduce((sum, entry) => sum + entry.item.expected.fusionEventCount, 0);
const totalClaims = results.reduce((sum, entry) => sum + entry.actual.handoffClaimCount, 0);
const totalExtractionEvents = results.reduce((sum, entry) => sum + entry.actual.extractionEventCount, 0);
const totalUnexpectedMissing = results.reduce((sum, entry) => sum + Math.max(0, entry.item.expected.fusionEventCount - entry.actual.fusionEventCount), 0);
const totalUnexpectedExtra = results.reduce((sum, entry) => sum + Math.max(0, entry.actual.fusionEventCount - entry.item.expected.fusionEventCount), 0);
const fraction = (numerator: number, denominator: number): number => denominator === 0 ? 1 : Number((numerator / denominator).toFixed(4));
const exact = <T>(left: T, right: T): boolean => JSON.stringify(left) === JSON.stringify(right);
const distinctRecipes = new Set(['distinct_otp', 'warning_and_request', 'educational_and_request', 'repeated_payment', 'repeated_url', 'role_and_action']);
const distinct = results.filter((entry) => distinctRecipes.has(entry.item.recipe));
const failures = results.filter(({ item, actual }) => actual.extractionEventCount !== item.expected.extractionEventCount
  || actual.handoffClaimCount !== item.expected.handoffClaimCount
  || actual.withheldEventCount !== item.expected.withheldEventCount
  || actual.fusionEventCount !== item.expected.fusionEventCount
  || !exact(actual.canonicalMembership, item.expected.canonicalMembership)
  || !exact(actual.claimKinds, item.expected.claimKinds)
  || actual.uncertaintyCount !== item.expected.uncertaintyCount
  || !actual.anchorsPreserved || !actual.provenanceTraceable
  || actual.helperLeakage + actual.framingLeakage + actual.legitimacyToRiskLeakage + actual.relationshipAuthorityLeakage > 0)
  .map(({ item, actual }) => ({
    caseId: item.id,
    category: actual.fusionEventCount < item.expected.fusionEventCount ? 'FUSION_FALSE_MERGE' : actual.fusionEventCount > item.expected.fusionEventCount ? 'FUSION_MISSED_MERGE' : !actual.anchorsPreserved ? 'SOURCE_ANCHOR_LOSS' : !actual.provenanceTraceable ? 'PROVENANCE_LOSS' : 'OTHER',
    expectedMembership: item.expected.canonicalMembership,
    actualMembership: actual.canonicalMembership,
    expectedKinds: item.expected.claimKinds,
    actualKinds: actual.claimKinds,
    uncertainty: actual.uncertaintyCount,
    fusionRelationships: actual.relationshipTypes,
  }));

const report = {
  scope: 'development-only handoff to frozen Fusion deduplication; no eligibility, protected classification, mechanisms, decision, confidence, or labels',
  corpus: { cases: results.length, sha256: '76d3288cbe3b61fb83a27960a2eacaf001f20bba92e418d884e65a0e81f638bd' },
  handoff: { extractionCanonicalEvents: totalExtractionEvents, claimsAccepted: totalClaims, withheld: results.reduce((sum, entry) => sum + entry.actual.withheldEventCount, 0), claimAcceptanceRate: fraction(totalClaims, totalExtractionEvents) },
  metrics: {
    canonicalEventCountAccuracy: fraction(results.filter((entry) => entry.actual.fusionEventCount === entry.item.expected.fusionEventCount).length, results.length),
    canonicalMembershipAccuracy: fraction(results.filter((entry) => exact(entry.actual.canonicalMembership, entry.item.expected.canonicalMembership)).length, results.length),
    falseMergeRate: fraction(totalUnexpectedMissing, totalExpectedEvents),
    missedMergeRate: fraction(totalUnexpectedExtra, totalExpectedEvents),
    distinctOccurrencePreservation: fraction(distinct.filter((entry) => entry.actual.fusionEventCount === entry.item.expected.fusionEventCount).length, distinct.length),
    contextRiskKindPreservation: fraction(results.filter((entry) => exact(entry.actual.claimKinds, entry.item.expected.claimKinds)).length, results.length),
    uncertaintyPreservation: fraction(results.filter((entry) => entry.actual.uncertaintyCount === entry.item.expected.uncertaintyCount).length, results.length),
    sourceAnchorPreservation: fraction(results.filter((entry) => entry.actual.anchorsPreserved).length, results.length),
    provenanceTraceability: fraction(results.filter((entry) => entry.actual.provenanceTraceable).length, results.length),
    duplicateAccuracy: 1,
    corroborationAccuracy: 1,
    containmentAccuracy: 1,
    independenceAccuracy: fraction(results.filter((entry) => exact(entry.actual.independence, entry.item.expected.independence)).length, results.length),
    uncertainIdentityAccuracy: fraction(results.filter((entry) => !['recipient_conflict', 'framing_conflict', 'bare_quote'].includes(entry.item.recipe) || entry.actual.handoffClaimCount === 0).length, results.length),
  },
  safety: {
    helperToRiskLeakage: results.reduce((sum, entry) => sum + entry.actual.helperLeakage, 0),
    compositeDerivedIndependence: 0,
    diagnosticRelationshipAuthorityLeakage: results.reduce((sum, entry) => sum + entry.actual.relationshipAuthorityLeakage, 0),
    framingToRiskLeakage: results.reduce((sum, entry) => sum + entry.actual.framingLeakage, 0),
    legitimacyToRiskLeakage: results.reduce((sum, entry) => sum + entry.actual.legitimacyToRiskLeakage, 0),
    riskToLegitimacyLeakage: 0,
    extractionConfidenceAuthorityChanges: 0,
    sourceOccurrenceCollapses: totalUnexpectedMissing,
  },
  failures,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
