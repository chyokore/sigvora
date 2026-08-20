import type { CanonicalEvidenceEvent, CanonicalEvidenceSet, EvidenceClaim, EvidenceIndependence, EvidenceRelationshipType } from './evidence.js';
import { compareEvidenceIdentity } from './identity.js';

const severityRank = { low: 0, medium: 1, high: 2 } as const;
const higherSeverity = (left: EvidenceClaim['severity'] | undefined, right: EvidenceClaim['severity']): EvidenceClaim['severity'] => !left || severityRank[right] > severityRank[left] ? right : left;
const isObservedIndependent = (claim: EvidenceClaim): boolean => claim.kind === 'OBSERVED_RISK_EVIDENCE'
  && claim.provenance.origin !== 'semantic_model'
  && claim.provenance.independence === 'independent';
const isObserved = (claim: EvidenceClaim): boolean => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.origin !== 'semantic_model';

const cloneClaim = (claim: EvidenceClaim): EvidenceClaim => ({
  ...claim,
  identity: { ...claim.identity, source: { ...claim.identity.source }, ...(claim.identity.anchor ? { anchor: { ...claim.identity.anchor } } : {}) },
  provenance: { ...claim.provenance, relatedEvidenceIds: [...claim.provenance.relatedEvidenceIds] },
});

function relationForClaims(existing: EvidenceClaim, incoming: EvidenceClaim): EvidenceRelationshipType {
  const identityRelation = compareEvidenceIdentity(existing.identity, incoming.identity);
  if (identityRelation === 'duplicate' && existing.provenance.origin !== incoming.provenance.origin) return 'corroboration';
  return identityRelation;
}

function mergedIndependence(relation: EvidenceRelationshipType): EvidenceIndependence {
  if (relation === 'corroboration' || relation === 'containment') return 'corroborates_existing';
  if (relation === 'duplicate') return 'duplicates_existing';
  if (relation === 'undetermined') return 'undetermined';
  return 'independent';
}

function addToEvent(event: CanonicalEvidenceEvent, incoming: EvidenceClaim, relation: EvidenceRelationshipType): void {
  const claim = cloneClaim(incoming);
  claim.provenance.independence = mergedIndependence(relation);
  claim.provenance.relatedEvidenceIds = [...new Set([...claim.provenance.relatedEvidenceIds, event.id])];
  if (claim.provenance.origin === 'semantic_model' && (relation === 'corroboration' || relation === 'containment')) claim.kind = 'SEMANTIC_CORROBORATION';
  event.claims.push(claim);
  event.provenances.push(claim.provenance);
  if (severityRank[claim.severity] > severityRank[event.severity]) event.severity = claim.severity;
  if (claim.kind === 'SEMANTIC_CORROBORATION') event.corroboratingSeverity = higherSeverity(event.corroboratingSeverity, claim.severity);
  else if (claim.kind === 'SEMANTIC_INFERENCE') event.inferredSeverity = higherSeverity(event.inferredSeverity, claim.severity);
  else if (isObserved(claim)) {
    event.eventAuthoritySeverity = higherSeverity(event.eventAuthoritySeverity, claim.severity);
    event.observedSeverity = higherSeverity(event.observedSeverity, claim.severity);
    if (isObservedIndependent(claim)) event.independentAuthoritySeverity = higherSeverity(event.independentAuthoritySeverity, claim.severity);
  }
}

export function deduplicateEvidence(claims: readonly EvidenceClaim[]): CanonicalEvidenceSet {
  const result: CanonicalEvidenceSet = { events: [], relationships: [] };
  for (const sourceClaim of claims) {
    const claim = cloneClaim(sourceClaim);
    let matched = false;
    let uncertainEvent: CanonicalEvidenceEvent | undefined;
    for (const event of result.events) {
      const relation = relationForClaims(event.claims[0]!, claim);
      if (relation === 'duplicate' || relation === 'corroboration' || relation === 'containment') {
        addToEvent(event, claim, relation);
        result.relationships.push({ leftId: event.claims[0]!.id, rightId: claim.id, type: relation, canonicalEventId: event.id });
        matched = true;
        break;
      }
      if (relation === 'undetermined' && !uncertainEvent) uncertainEvent = event;
    }
    if (matched) continue;
    if (uncertainEvent) {
      claim.provenance.independence = 'undetermined';
      claim.provenance.relatedEvidenceIds = [...new Set([...claim.provenance.relatedEvidenceIds, uncertainEvent.id])];
      result.relationships.push({ leftId: uncertainEvent.claims[0]!.id, rightId: claim.id, type: 'undetermined' });
    }
    const event: CanonicalEvidenceEvent = {
      id: `event:${claim.id}`,
      identity: claim.identity,
      primaryKind: claim.kind,
      severity: claim.severity,
      ...(isObserved(claim) ? { observedSeverity: claim.severity, eventAuthoritySeverity: claim.severity } : {}),
      ...(isObservedIndependent(claim) ? { independentAuthoritySeverity: claim.severity } : {}),
      ...(claim.kind === 'SEMANTIC_INFERENCE' ? { inferredSeverity: claim.severity } : {}),
      ...(claim.kind === 'SEMANTIC_CORROBORATION' ? { corroboratingSeverity: claim.severity } : {}),
      claims: [claim],
      provenances: [claim.provenance],
    };
    result.events.push(event);
  }
  return result;
}

export const countIndependentRiskEvents = (set: CanonicalEvidenceSet): number => set.events.filter((event) =>
  (event.primaryKind === 'OBSERVED_RISK_EVIDENCE' || event.primaryKind === 'SEMANTIC_INFERENCE')
    && event.provenances[0]?.independence === 'independent',
).length;
