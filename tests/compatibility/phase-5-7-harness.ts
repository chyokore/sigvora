import { canonicalizeExtractionGraph, mapCanonicalExtractionToFusion } from '../../src/extraction-v2/index.js';
import { deduplicateEvidence } from '../../src/fusion-v2/deduplication.js';
import type { CanonicalEvidenceSet } from '../../src/fusion-v2/evidence.js';
import type { Phase57CompatibilityCase } from './phase-5-7-compatibility-development.js';

export interface Phase57CaseResult {
  caseId: string;
  extractionEventCount: number;
  handoffClaimCount: number;
  withheldEventCount: number;
  fusionEventCount: number;
  canonicalMembership: string[][];
  relationshipTypes: string[];
  independence: string[];
  uncertaintyCount: number;
  claimKinds: string[];
  diagnosticRelationshipCount: number;
  anchorsPreserved: boolean;
  provenanceTraceable: boolean;
  helperLeakage: number;
  framingLeakage: number;
  legitimacyToRiskLeakage: number;
  relationshipAuthorityLeakage: number;
  set: CanonicalEvidenceSet;
}

export function runPhase57Case(item: Phase57CompatibilityCase): Phase57CaseResult {
  const graph = canonicalizeExtractionGraph(item.rawEvents, item.rawRelationships);
  const handoff = mapCanonicalExtractionToFusion(graph);
  const set = deduplicateEvidence(handoff.claims);
  const canonicalMembership = set.events.map((event) => event.claims.map((claim) => claim.id).sort()).sort((left, right) => left.join('|').localeCompare(right.join('|')));
  const relationshipTypes = set.relationships.map((relationship) => relationship.type).sort();
  const independence = set.events.map((event) => event.provenances[0]?.independence ?? 'missing');
  const anchorsPreserved = set.events.every((event) => event.identity.source.location !== undefined && event.identity.anchor?.start !== undefined && event.identity.anchor.end !== undefined && event.identity.anchor.text !== undefined);
  const provenanceTraceable = set.events.every((event) => event.claims.every((claim) => {
    const canonicalId = claim.id.replace(/^extraction-v2:/, '');
    const extractionEvent = graph.events.find((candidate) => candidate.canonicalEventId === canonicalId);
    return extractionEvent !== undefined && extractionEvent.sourceObservationIds.every((id) => graph.sourceEvents.some((source) => source.extractionId === id && source.source.segmentId.length > 0));
  }));
  const helperIds = new Set(handoff.diagnostics.withheldEvents.filter((entry) => ['HELPER_ENDPOINT_ONLY', 'RELATIONSHIP_ONLY_ENTITY'].includes(entry.reasonCode)).map((entry) => `extraction-v2:${entry.canonicalEventId}`));
  const helperLeakage = set.events.filter((event) => event.claims.some((claim) => helperIds.has(claim.id) && claim.kind === 'OBSERVED_RISK_EVIDENCE')).length;
  const framingLeakage = item.recipe === 'bare_quote' || item.recipe === 'framing_conflict' ? set.events.filter((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE').length : 0;
  const legitimacyToRiskLeakage = handoff.claims.filter((claim) => claim.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE').filter((claim) => set.events.find((event) => event.claims.some((itemClaim) => itemClaim.id === claim.id))?.primaryKind === 'OBSERVED_RISK_EVIDENCE').length;
  return {
    caseId: item.id, extractionEventCount: graph.canonicalEventCount, handoffClaimCount: handoff.claims.length, withheldEventCount: handoff.diagnostics.withheldEvents.length,
    fusionEventCount: set.events.length, canonicalMembership, relationshipTypes, independence, uncertaintyCount: handoff.uncertainty.length,
    claimKinds: handoff.claims.map((claim) => claim.kind), diagnosticRelationshipCount: handoff.diagnostics.unmappedRelationships.length,
    anchorsPreserved, provenanceTraceable, helperLeakage, framingLeakage, legitimacyToRiskLeakage,
    relationshipAuthorityLeakage: set.relationships.filter((relationship) => !['duplicate', 'corroboration', 'containment', 'independent', 'undetermined'].includes(relationship.type)).length,
    set,
  };
}
