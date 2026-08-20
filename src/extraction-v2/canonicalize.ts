import type { CanonicalCompositeGroup, CanonicalExtractedEvent, CanonicalExtractedRelationship, CanonicalExtractionConflict, CanonicalExtractionGraph, ExtractionIdentityDecision, ExtractionMergeRecord } from './canonical-types.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship, ExtractionFraming } from './types.js';

const normalized = (value?: string): string | undefined => value?.trim().toLowerCase().replace(/\s+/g, ' ');
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
const framingKey = (value: ExtractionFraming): string => JSON.stringify(value);
const sameFraming = (left: ExtractedEvidenceEvent, right: ExtractedEvidenceEvent): boolean => framingKey(left.framing) === framingKey(right.framing);
const spanOverlap = (left: ExtractedEvidenceEvent, right: ExtractedEvidenceEvent): number => {
  if (left.source.field !== right.source.field) return 0;
  const overlap = Math.max(0, Math.min(left.source.originalEnd, right.source.originalEnd) - Math.max(left.source.originalStart, right.source.originalStart));
  const shorter = Math.min(left.source.originalEnd - left.source.originalStart, right.source.originalEnd - right.source.originalStart);
  return shorter > 0 ? overlap / shorter : 0;
};
const compatible = (left?: string, right?: string): boolean => !left || !right || normalized(left) === normalized(right);
const argumentConflict = (left: ExtractedEvidenceEvent, right: ExtractedEvidenceEvent): boolean => !compatible(left.action, right.action) || !compatible(left.target, right.target) || !compatible(left.actor, right.actor) || !compatible(left.actorRole, right.actorRole) || !compatible(left.recipient, right.recipient) || !compatible(left.mechanism, right.mechanism);
const sameBoundary = (left: ExtractedEvidenceEvent, right: ExtractedEvidenceEvent): boolean => left.eventBoundary.segmentIds.join('|') === right.eventBoundary.segmentIds.join('|') && normalized(left.eventBoundary.boundaryText) === normalized(right.eventBoundary.boundaryText);

function values(events: readonly ExtractedEvidenceEvent[], key: 'action' | 'target' | 'actor' | 'actorRole' | 'recipient' | 'mechanism'): string[] {
  return unique(events.map((event) => event[key]).filter((value): value is string => value !== undefined));
}

function canonicalEvent(id: string, observations: ExtractedEvidenceEvent[], status: CanonicalExtractedEvent['identityStatus'], mergeHistory: ExtractionMergeRecord[], diagnostics: string[]): CanonicalExtractedEvent {
  const first = observations[0] as ExtractedEvidenceEvent;
  return {
    canonicalEventId: id, family: first.family, primitiveTypes: unique(observations.map((event) => event.primitiveType ?? 'unspecified')),
    actions: values(observations, 'action'), targets: values(observations, 'target'), actors: values(observations, 'actor'), actorRoles: values(observations, 'actorRole'), recipients: values(observations, 'recipient'), mechanisms: values(observations, 'mechanism'),
    sourceObservationIds: observations.map((event) => event.extractionId), sourceOccurrences: observations.map((event) => event.source), framingProfiles: unique(observations.map((event) => framingKey(event.framing))).map((key) => JSON.parse(key) as ExtractionFraming),
    extractorObservations: observations.map((event) => ({ observationId: event.extractionId, extractorId: event.extractor.extractorId, version: event.extractor.version })), relationshipIds: [], composite: observations.some((event) => event.eventBoundary.composite), identityStatus: status, mergeHistory, diagnostics,
  };
}

export function canonicalizeExtractionGraph(sourceEvents: readonly ExtractedEvidenceEvent[], sourceRelationships: readonly ExtractedRelationship[]): CanonicalExtractionGraph {
  const groups: ExtractedEvidenceEvent[][] = [];
  const decisions: ExtractionIdentityDecision[] = [];
  const conflicts: CanonicalExtractionConflict[] = [];
  const decision = (outcome: ExtractionIdentityDecision['outcome'], observations: ExtractedEvidenceEvent[], canonicalEventId: string | undefined, reasonCode: string): void => { decisions.push({ decisionId: `identity:${decisions.length}`, outcome, observationIds: observations.map((event) => event.extractionId), ...(canonicalEventId ? { canonicalEventId } : {}), reasonCode, supportingSegmentIds: unique(observations.map((event) => event.source.segmentId)), supportingSpans: observations.map((event) => event.source) }); };

  for (const observation of sourceEvents) {
    let merged = false;
    for (const group of groups) {
      const anchor = group[0] as ExtractedEvidenceEvent;
      const mechanicallyAnchored = observation.source.field === anchor.source.field && observation.source.segmentId === anchor.source.segmentId && spanOverlap(observation, anchor) >= 0.8 && observation.family === anchor.family && observation.primitiveType === anchor.primitiveType;
      if (!mechanicallyAnchored) continue;
      if (!sameFraming(observation, anchor)) {
        decision('IDENTITY_UNCERTAIN', [anchor, observation], undefined, 'FRAMING_SCOPE_CONFLICT');
        conflicts.push({ conflictId: `conflict:${conflicts.length}`, type: 'FRAMING_CONFLICT', observationIds: [anchor.extractionId, observation.extractionId], relationshipIds: [], reasonCode: 'OVERLAPPING_OBSERVATIONS_DIFFER_IN_FRAMING' });
        continue;
      }
      if (argumentConflict(observation, anchor)) {
        decision('ARGUMENT_CONFLICT', [anchor, observation], undefined, 'INCOMPATIBLE_ARGUMENTS');
        conflicts.push({ conflictId: `conflict:${conflicts.length}`, type: 'ARGUMENT_CONFLICT', observationIds: [anchor.extractionId, observation.extractionId], relationshipIds: [], reasonCode: 'OVERLAPPING_OBSERVATIONS_HAVE_CONFLICTING_ARGUMENTS' });
        continue;
      }
      group.push(observation); merged = true; break;
    }
    if (!merged) groups.push([observation]);
  }

  const canonicalEvents = groups.map((group, index) => {
    const id = `canonical:event:${index}`; const first = group[0] as ExtractedEvidenceEvent; const history: ExtractionMergeRecord[] = [];
    if (group.length > 1) for (const observation of group.slice(1)) {
      const exact = observation.source.originalStart === first.source.originalStart && observation.source.originalEnd === first.source.originalEnd && sameBoundary(observation, first);
      const contained = !exact && (observation.source.originalStart >= first.source.originalStart && observation.source.originalEnd <= first.source.originalEnd || first.source.originalStart >= observation.source.originalStart && first.source.originalEnd <= observation.source.originalEnd);
      const outcome = exact ? 'EXACT_DUPLICATE' : contained ? 'CONTAINED_OBSERVATION' : 'SAME_OCCURRENCE_ENRICHMENT';
      const contributedArguments = ['action', 'target', 'actor', 'actorRole', 'recipient', 'mechanism'].filter((key) => observation[key as keyof ExtractedEvidenceEvent] !== undefined && first[key as keyof ExtractedEvidenceEvent] === undefined);
      history.push({ observationId: observation.extractionId, canonicalEventId: id, outcome, contributedArguments }); decision(outcome, [first, observation], id, exact ? 'IDENTICAL_SOURCE_ANCHOR' : contained ? 'CONTAINED_COMPATIBLE_SOURCE_ANCHOR' : 'OVERLAPPING_COMPATIBLE_SOURCE_ANCHOR');
    }
    return canonicalEvent(id, group, group.length > 1 ? 'merged' : 'single', history, []);
  });
  const assignment = new Map(canonicalEvents.flatMap((event) => event.sourceObservationIds.map((observationId) => [observationId, event.canonicalEventId] as const)));
  for (const conflict of conflicts.filter((item) => item.type === 'ARGUMENT_CONFLICT' || item.type === 'FRAMING_CONFLICT')) {
    for (const observationId of conflict.observationIds) {
      const canonical = canonicalEvents.find((event) => event.canonicalEventId === assignment.get(observationId));
      if (!canonical) continue;
      canonical.identityStatus = conflict.type === 'ARGUMENT_CONFLICT' ? 'conflicted' : 'uncertain';
      canonical.diagnostics.push(conflict.reasonCode);
    }
  }

  for (let leftIndex = 0; leftIndex < sourceEvents.length; leftIndex += 1) for (let rightIndex = leftIndex + 1; rightIndex < sourceEvents.length; rightIndex += 1) {
    const left = sourceEvents[leftIndex]; const right = sourceEvents[rightIndex]; if (!left || !right || assignment.get(left.extractionId) === assignment.get(right.extractionId)) continue;
    if (left.family === right.family && left.primitiveType === right.primitiveType && normalized(left.action) === normalized(right.action) && normalized(left.target) === normalized(right.target)) decision('DISTINCT_OCCURRENCE', [left, right], undefined, left.source.segmentId !== right.source.segmentId ? 'DISTINCT_STRUCTURAL_OCCURRENCE' : 'NON_OVERLAPPING_SOURCE_LOCATION');
    if ((left.eventBoundary.composite || right.eventBoundary.composite) && sameBoundary(left, right)) decision('COMPOSITE_CONSTITUENT', [left, right], undefined, 'DISTINCT_PRIMITIVES_SHARED_COMPOSITE_BOUNDARY');
  }

  const relationshipBuckets = new Map<string, ExtractedRelationship[]>();
  for (const relationship of sourceRelationships) {
    const subject = assignment.get(relationship.subjectEventId); const object = assignment.get(relationship.objectEventId);
    if (!subject || !object) { conflicts.push({ conflictId: `conflict:${conflicts.length}`, type: 'DANGLING_ENDPOINT', observationIds: [], relationshipIds: [relationship.relationshipId], reasonCode: 'RAW_ENDPOINT_NOT_ASSIGNED' }); continue; }
    if (subject === object) { conflicts.push({ conflictId: `conflict:${conflicts.length}`, type: 'SELF_EDGE_SUPPRESSED', observationIds: [relationship.subjectEventId, relationship.objectEventId], relationshipIds: [relationship.relationshipId], reasonCode: 'CANONICALIZATION_CREATED_SELF_EDGE' }); continue; }
    const span = relationship.source ? `${relationship.source.field}:${relationship.source.originalStart}:${relationship.source.originalEnd}` : relationship.evidenceSpanIds.join('|');
    const key = `${relationship.type}:${subject}:${object}:${span}:${relationship.framing ? framingKey(relationship.framing) : ''}`;
    relationshipBuckets.set(key, [...(relationshipBuckets.get(key) ?? []), relationship]);
  }
  const canonicalRelationships: CanonicalExtractedRelationship[] = [...relationshipBuckets.values()].map((raw, index) => {
    const first = raw[0] as ExtractedRelationship; const subject = assignment.get(first.subjectEventId) as string; const object = assignment.get(first.objectEventId) as string;
    return { canonicalRelationshipId: `canonical:relationship:${index}`, type: first.type, subjectCanonicalEventId: subject, objectCanonicalEventId: object, sourceRelationshipIds: raw.map((item) => item.relationshipId), sourceRelationships: raw, evidenceSpanIds: unique(raw.flatMap((item) => item.evidenceSpanIds)), causalTexts: unique(raw.map((item) => item.causalText).filter((value): value is string => value !== undefined)), framingProfiles: unique(raw.map((item) => item.framing).filter((value): value is ExtractionFraming => value !== undefined).map(framingKey)).map((key) => JSON.parse(key) as ExtractionFraming), identityStatus: raw.length > 1 ? 'merged' : 'single' };
  });
  for (const relationship of canonicalRelationships) { canonicalEvents.find((event) => event.canonicalEventId === relationship.subjectCanonicalEventId)?.relationshipIds.push(relationship.canonicalRelationshipId); canonicalEvents.find((event) => event.canonicalEventId === relationship.objectCanonicalEventId)?.relationshipIds.push(relationship.canonicalRelationshipId); }

  const opposite = new Map<string, CanonicalExtractedRelationship[]>();
  for (const relationship of canonicalRelationships) { const key = `${relationship.subjectCanonicalEventId}:${relationship.objectCanonicalEventId}`; opposite.set(key, [...(opposite.get(key) ?? []), relationship]); }
  for (const relationships of opposite.values()) {
    const types = new Set(relationships.map((item) => item.type));
    if ((types.has('OPTIONAL_FOR') && types.has('REQUIRED_FOR')) || (types.has('CONTROLLED_BY') && types.has('INDEPENDENT_OF'))) conflicts.push({ conflictId: `conflict:${conflicts.length}`, type: 'RELATIONSHIP_CONFLICT', observationIds: [], relationshipIds: relationships.map((item) => item.canonicalRelationshipId), reasonCode: 'CONTRADICTORY_RELATIONSHIP_TYPES' });
  }

  const compositeBuckets = new Map<string, CanonicalExtractedEvent[]>();
  for (const event of canonicalEvents.filter((item) => item.composite)) { const span = event.sourceOccurrences[0]; const raw = sourceEvents.find((item) => event.sourceObservationIds.includes(item.extractionId)); if (!span || !raw) continue; const key = `${span.field}:${raw.eventBoundary.segmentIds.join('|')}:${normalized(raw.eventBoundary.boundaryText)}`; compositeBuckets.set(key, [...(compositeBuckets.get(key) ?? []), event]); }
  const compositeGroups: CanonicalCompositeGroup[] = [...compositeBuckets.values()].filter((items) => items.length > 1).map((items, index) => {
    const spans = items.flatMap((item) => item.sourceOccurrences); const id = `canonical:composite:${index}`; for (const item of items) item.compositeGroupId = id;
    return { compositeGroupId: id, constituentCanonicalEventIds: items.map((item) => item.canonicalEventId), sourceSpan: { field: spans[0]?.field ?? 'content', originalStart: Math.min(...spans.map((item) => item.originalStart)), originalEnd: Math.max(...spans.map((item) => item.originalEnd)) }, segmentIds: unique(spans.map((item) => item.segmentId)), relationshipIds: unique(items.flatMap((item) => item.relationshipIds)), framingProfiles: unique(items.flatMap((item) => item.framingProfiles).map(framingKey)).map((key) => JSON.parse(key) as ExtractionFraming) };
  });
  const issues: string[] = [];
  const duplicateCanonicalEventIds = canonicalEvents.length - new Set(canonicalEvents.map((event) => event.canonicalEventId)).size;
  const duplicateCanonicalRelationshipIds = canonicalRelationships.length - new Set(canonicalRelationships.map((relationship) => relationship.canonicalRelationshipId)).size;
  if (duplicateCanonicalEventIds) issues.push('DUPLICATE_CANONICAL_EVENT_ID');
  if (duplicateCanonicalRelationshipIds) issues.push('DUPLICATE_CANONICAL_RELATIONSHIP_ID');
  const assignmentCounts = new Map<string, number>();
  for (const event of canonicalEvents) for (const observationId of event.sourceObservationIds) assignmentCounts.set(observationId, (assignmentCounts.get(observationId) ?? 0) + 1);
  const duplicateAssignmentCount = [...assignmentCounts.values()].filter((count) => count > 1).length;
  const missingAssignmentCount = sourceEvents.filter((event) => assignmentCounts.get(event.extractionId) !== 1).length;
  if (duplicateAssignmentCount) issues.push('DUPLICATE_RAW_OBSERVATION_ASSIGNMENT');
  if (missingAssignmentCount) issues.push('MISSING_RAW_OBSERVATION_ASSIGNMENT');
  const danglingRelationshipEndpoints = canonicalRelationships.filter((relationship) => !canonicalEvents.some((event) => event.canonicalEventId === relationship.subjectCanonicalEventId) || !canonicalEvents.some((event) => event.canonicalEventId === relationship.objectCanonicalEventId)).length;
  const danglingCompositeMembers = compositeGroups.reduce((count, group) => count + group.constituentCanonicalEventIds.filter((id) => !canonicalEvents.some((event) => event.canonicalEventId === id)).length, 0);
  const danglingObservationReferences = canonicalEvents.reduce((count, event) => count + event.sourceObservationIds.filter((id) => !sourceEvents.some((source) => source.extractionId === id)).length, 0);
  const lostRelationshipProvenance = canonicalRelationships.reduce((count, relationship) => count + relationship.sourceRelationshipIds.filter((id) => !sourceRelationships.some((source) => source.relationshipId === id)).length, 0);
  const rawDanglingEndpoints = conflicts.filter((conflict) => conflict.type === 'DANGLING_ENDPOINT').length;
  const invalidSpans = sourceEvents.filter((event) => event.source.originalEnd < event.source.originalStart || event.source.normalizedEnd < event.source.normalizedStart).length;
  const danglingReferenceCount = danglingRelationshipEndpoints + danglingCompositeMembers + danglingObservationReferences + lostRelationshipProvenance + rawDanglingEndpoints;
  if (danglingReferenceCount) issues.push('DANGLING_REFERENCE');
  if (invalidSpans) issues.push('INVALID_SOURCE_SPAN');
  const integrityFailureCount = duplicateCanonicalEventIds + duplicateCanonicalRelationshipIds + duplicateAssignmentCount + missingAssignmentCount + danglingReferenceCount + invalidSpans;
  return { events: canonicalEvents, relationships: canonicalRelationships, compositeGroups, identityDecisions: decisions, conflicts, sourceEvents: [...sourceEvents], sourceRelationships: [...sourceRelationships], sourceObservationCount: sourceEvents.length, canonicalEventCount: canonicalEvents.length, sourceRelationshipCount: sourceRelationships.length, canonicalRelationshipCount: canonicalRelationships.length, integrity: { danglingReferenceCount, duplicateAssignmentCount, integrityFailureCount, issues } };
}
