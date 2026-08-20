import type { CanonicalEvidenceFamily } from '../fusion-v2/taxonomy.js';
import type { ExtractedEvidenceEvent, ExtractedRelationship, ExtractionFraming, SourceSpan } from './types.js';

export const EXTRACTION_IDENTITY_OUTCOMES = ['EXACT_DUPLICATE', 'SAME_OCCURRENCE_ENRICHMENT', 'CONTAINED_OBSERVATION', 'DISTINCT_OCCURRENCE', 'COMPOSITE_CONSTITUENT', 'IDENTITY_UNCERTAIN', 'ARGUMENT_CONFLICT'] as const;
export type ExtractionIdentityOutcome = typeof EXTRACTION_IDENTITY_OUTCOMES[number];

export interface ExtractionIdentityDecision {
  decisionId: string;
  outcome: ExtractionIdentityOutcome;
  observationIds: string[];
  canonicalEventId?: string;
  reasonCode: string;
  supportingSegmentIds: string[];
  supportingSpans: SourceSpan[];
}

export interface ExtractionMergeRecord {
  observationId: string;
  canonicalEventId: string;
  outcome: Extract<ExtractionIdentityOutcome, 'EXACT_DUPLICATE' | 'SAME_OCCURRENCE_ENRICHMENT' | 'CONTAINED_OBSERVATION'>;
  contributedArguments: string[];
}

export interface CanonicalExtractedEvent {
  canonicalEventId: string;
  family: CanonicalEvidenceFamily;
  primitiveTypes: string[];
  actions: string[];
  targets: string[];
  actors: string[];
  actorRoles: string[];
  recipients: string[];
  mechanisms: string[];
  sourceObservationIds: string[];
  sourceOccurrences: SourceSpan[];
  framingProfiles: ExtractionFraming[];
  extractorObservations: Array<{ observationId: string; extractorId: string; version: string }>;
  relationshipIds: string[];
  composite: boolean;
  compositeGroupId?: string;
  identityStatus: 'single' | 'merged' | 'uncertain' | 'conflicted';
  mergeHistory: ExtractionMergeRecord[];
  diagnostics: string[];
}

export interface CanonicalExtractedRelationship {
  canonicalRelationshipId: string;
  type: ExtractedRelationship['type'];
  subjectCanonicalEventId: string;
  objectCanonicalEventId: string;
  sourceRelationshipIds: string[];
  sourceRelationships: ExtractedRelationship[];
  evidenceSpanIds: string[];
  causalTexts: string[];
  framingProfiles: ExtractionFraming[];
  identityStatus: 'single' | 'merged' | 'conflicted';
}

export interface CanonicalCompositeGroup {
  compositeGroupId: string;
  constituentCanonicalEventIds: string[];
  sourceSpan: { field: string; originalStart: number; originalEnd: number };
  segmentIds: string[];
  relationshipIds: string[];
  framingProfiles: ExtractionFraming[];
}

export interface CanonicalExtractionConflict {
  conflictId: string;
  type: 'ARGUMENT_CONFLICT' | 'FRAMING_CONFLICT' | 'RELATIONSHIP_CONFLICT' | 'SELF_EDGE_SUPPRESSED' | 'DANGLING_ENDPOINT';
  observationIds: string[];
  relationshipIds: string[];
  reasonCode: string;
}

export interface CanonicalExtractionGraph {
  events: CanonicalExtractedEvent[];
  relationships: CanonicalExtractedRelationship[];
  compositeGroups: CanonicalCompositeGroup[];
  identityDecisions: ExtractionIdentityDecision[];
  conflicts: CanonicalExtractionConflict[];
  sourceEvents: ExtractedEvidenceEvent[];
  sourceRelationships: ExtractedRelationship[];
  sourceObservationCount: number;
  canonicalEventCount: number;
  sourceRelationshipCount: number;
  canonicalRelationshipCount: number;
  integrity: { danglingReferenceCount: number; duplicateAssignmentCount: number; integrityFailureCount: number; issues: string[] };
}
