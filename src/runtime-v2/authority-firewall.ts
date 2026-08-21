import type { CanonicalExtractionGraph } from '../extraction-v2/canonical-types.js';
import type { ExtractionToFusionHandoff } from '../extraction-v2/handoff.js';
import type { EvidenceClaim } from '../fusion-v2/evidence.js';
import type { MechanismSupportFact } from '../fusion-v2/mechanisms.js';
import type { EvidenceUncertainty } from '../fusion-v2/uncertainty.js';

export type FirewallScope = 'claim' | 'global';
export interface AuthorityFirewallIssue {
  scope: FirewallScope;
  code: string;
  claimId?: string;
  mechanismIndex?: number;
}
export interface AuthorityFirewallReport {
  acceptedClaimIds: string[];
  rejectedClaimIds: string[];
  issues: AuthorityFirewallIssue[];
  globallySafe: boolean;
}

export interface AuthorityFirewallInput {
  graph: CanonicalExtractionGraph;
  claims: readonly EvidenceClaim[];
  composedUncertainty: readonly EvidenceUncertainty[];
  materialReviewUncertainty: readonly EvidenceUncertainty[];
  mechanismSupport: readonly MechanismSupportFact[];
  helperClaimIds?: ReadonlySet<string>;
  unsupportedClaimIds?: ReadonlySet<string>;
  relationshipDerivedClaimIds?: ReadonlySet<string>;
  unresolvedIdentityClaimIds?: ReadonlySet<string>;
  compositeClaimIds?: ReadonlySet<string>;
}

const AUTHORITATIVE_RISK_FAMILIES = new Set([
  'credential_request', 'account_verification_link', 'advance_payment', 'unrealistic_return', 'urgency', 'impersonation',
  'irreversible_payment', 'secrecy_request', 'prize_fee', 'fake_support', 'job_payment', 'investment_pressure',
  'wallet_approval', 'remote_access', 'invoice_change',
]);
const SIDECAR_KEYS = new Set(['relationshipType', 'constituentEvidenceIds', 'sourceSpan', 'sourceOccurrence', 'explicitness', 'framingOperative', 'conflictState', 'origin', 'reliability', 'extractionRelationshipIds']);

const authoritative = (claim: EvidenceClaim): boolean => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.independence === 'independent';
const validAnchor = (claim: EvidenceClaim): boolean => {
  const anchor = claim.identity.anchor;
  return Boolean(claim.identity.source.location)
    && claim.identity.source.field === claim.provenance.sourceField
    && anchor !== undefined
    && Number.isInteger(anchor.start) && Number.isInteger(anchor.end)
    && (anchor.start as number) >= 0 && (anchor.end as number) > (anchor.start as number);
};

export function assessCanonicalGraphIntegrity(graph: CanonicalExtractionGraph): AuthorityFirewallIssue[] {
  const issues: AuthorityFirewallIssue[] = [];
  if (graph.integrity.integrityFailureCount > 0 || graph.integrity.danglingReferenceCount > 0 || graph.integrity.duplicateAssignmentCount > 0) issues.push({ scope: 'global', code: 'GRAPH_REPORTED_INTEGRITY_FAILURE' });
  const eventIds = graph.events.map((event) => event.canonicalEventId);
  if (eventIds.some((id) => !id.trim()) || new Set(eventIds).size !== eventIds.length) issues.push({ scope: 'global', code: 'IMPOSSIBLE_CANONICAL_EVENT_ID' });
  const relationshipIds = graph.relationships.map((item) => item.canonicalRelationshipId);
  if (relationshipIds.some((id) => !id.trim()) || new Set(relationshipIds).size !== relationshipIds.length) issues.push({ scope: 'global', code: 'IMPOSSIBLE_CANONICAL_RELATIONSHIP_ID' });
  const eventIdSet = new Set(eventIds);
  if (graph.relationships.some((item) => !eventIdSet.has(item.subjectCanonicalEventId) || !eventIdSet.has(item.objectCanonicalEventId) || item.subjectCanonicalEventId === item.objectCanonicalEventId)) issues.push({ scope: 'global', code: 'MALFORMED_RELATIONSHIP_ENDPOINT' });
  if (graph.sourceEvents.some((event) => event.source.originalStart < 0 || event.source.originalEnd <= event.source.originalStart || event.source.normalizedStart < 0 || event.source.normalizedEnd <= event.source.normalizedStart)) issues.push({ scope: 'global', code: 'INVALID_SOURCE_SPAN' });
  if (graph.events.some((event) => event.sourceObservationIds.some((id) => !graph.sourceEvents.some((source) => source.extractionId === id)))) issues.push({ scope: 'global', code: 'UNRESOLVED_PROVENANCE_REFERENCE' });
  if (graph.events.some((event) => event.sourceOccurrences.some((occurrence) => !graph.sourceEvents.some((source) => event.sourceObservationIds.includes(source.extractionId)
    && source.source.field === occurrence.field && source.source.originalStart === occurrence.originalStart && source.source.originalEnd === occurrence.originalEnd)))) issues.push({ scope: 'global', code: 'PROVENANCE_SOURCE_MISMATCH' });
  if (graph.canonicalEventCount !== graph.events.length || graph.canonicalRelationshipCount !== graph.relationships.length || graph.sourceObservationCount !== graph.sourceEvents.length || graph.sourceRelationshipCount !== graph.sourceRelationships.length) issues.push({ scope: 'global', code: 'GRAPH_COUNT_MISMATCH' });
  return issues;
}

export function validateRuntimeAuthorityFirewall(input: AuthorityFirewallInput): AuthorityFirewallReport {
  const issues = assessCanonicalGraphIntegrity(input.graph);
  const rejected = new Set<string>();
  const reject = (claim: EvidenceClaim, code: string): void => { rejected.add(claim.id); issues.push({ scope: 'claim', code, claimId: claim.id }); };

  for (const claim of input.claims) {
    if (!validAnchor(claim)) reject(claim, authoritative(claim) ? 'AUTHORITATIVE_CLAIM_MALFORMED_PROVENANCE' : 'CLAIM_MALFORMED_PROVENANCE');
    if (claim.provenance.origin === 'semantic_model' && (claim.kind === 'OBSERVED_RISK_EVIDENCE' || claim.provenance.independence === 'independent')) reject(claim, 'SEMANTIC_AUTHORITY_MASQUERADE');
    if (claim.semanticConfidence !== undefined && authoritative(claim)) reject(claim, 'CONFIDENCE_AUTHORITY_LEAKAGE');
    if (claim.kind === 'OBSERVED_RISK_EVIDENCE' && !AUTHORITATIVE_RISK_FAMILIES.has(claim.identity.family)) reject(claim, 'UNSUPPORTED_RISK_FAMILY');
    if (input.helperClaimIds?.has(claim.id)) reject(claim, 'HELPER_ENTITY_LEAKAGE');
    if (input.unsupportedClaimIds?.has(claim.id)) reject(claim, 'UNSUPPORTED_MAPPING_LEAKAGE');
    if (input.relationshipDerivedClaimIds?.has(claim.id)) reject(claim, 'RELATIONSHIP_CREATED_EVENT_AUTHORITY');
    if (input.unresolvedIdentityClaimIds?.has(claim.id) && authoritative(claim)) reject(claim, 'UNRESOLVED_IDENTITY_AUTHORITY');
    if (input.compositeClaimIds?.has(claim.id) && claim.provenance.independence === 'independent') reject(claim, 'COMPOSITE_CREATED_INDEPENDENCE');
    if (claim.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' && claim.identity.family === 'absence_of_risk_indicator') reject(claim, 'ABSENCE_OF_EVIDENCE_AS_LEGITIMACY');
  }

  const uncertaintyIds = new Set(input.composedUncertainty.map((item) => item.id));
  for (const item of input.materialReviewUncertainty) if (!uncertaintyIds.has(item.id)) issues.push({ scope: 'global', code: 'MATERIAL_REVIEW_UNCERTAINTY_DISCARDED' });

  const canonicalIds = new Set(input.claims.map((claim) => `event:${claim.id}`));
  input.mechanismSupport.forEach((fact, mechanismIndex) => {
    if (Object.keys(fact).some((key) => !SIDECAR_KEYS.has(key))) issues.push({ scope: 'global', code: 'MECHANISM_SIDECAR_MUTATION_FIELD', mechanismIndex });
    if (fact.constituentEvidenceIds.some((id) => !canonicalIds.has(id))) issues.push({ scope: 'global', code: 'UNRESOLVED_MECHANISM_CONSTITUENT', mechanismIndex });
  });

  return {
    acceptedClaimIds: input.claims.filter((claim) => !rejected.has(claim.id)).map((claim) => claim.id),
    rejectedClaimIds: [...rejected],
    issues,
    globallySafe: !issues.some((issue) => issue.scope === 'global'),
  };
}

export function assertNoSilentV1Fallback(fallback: { requestedMode: string; executedMode: string; fallbackUsed: boolean; fallbackReason?: string }): void {
  if (fallback.requestedMode === 'fusion_v2' && fallback.executedMode !== 'fusion_v2' && (!fallback.fallbackUsed || !fallback.fallbackReason)) throw new Error('Runtime V2 fallback must be explicit');
}

export function zeroEvidenceOutcome(handoff: Pick<ExtractionToFusionHandoff, 'claims' | 'uncertainty' | 'materialReviewUncertainty'>): 'insufficient_evidence' | 'affirmative_legitimacy_present' | 'material_uncertainty' {
  if (handoff.materialReviewUncertainty.length > 0 || handoff.uncertainty.some((item) => item.materiality !== 'low')) return 'material_uncertainty';
  if (handoff.claims.some((claim) => claim.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE')) return 'affirmative_legitimacy_present';
  return 'insufficient_evidence';
}
