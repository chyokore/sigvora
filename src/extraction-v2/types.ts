import type { CanonicalEvidenceFamily } from '../fusion-v2/taxonomy.js';

export type ExtractionSourceField = 'content' | 'url' | 'context' | 'metadata';
export type ProposedEvidenceKind = 'OBSERVED_RISK_EVIDENCE' | 'SEMANTIC_INFERENCE' | 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' | 'RISK_REDUCING_CONTEXT';
export type ExtractionExplicitness = 'explicit' | 'strongly_implied' | 'inferred';
export type ExtractionSeverity = 'low' | 'medium' | 'high';
export type ExtractionLayer = 'deterministic' | 'semantic';

export interface SourceSpan {
  field: ExtractionSourceField;
  segmentId: string;
  originalStart: number;
  originalEnd: number;
  normalizedStart: number;
  normalizedEnd: number;
  evidenceText: string;
}

export interface ExtractionFraming {
  polarity: 'affirmed' | 'negated' | 'mixed' | 'undetermined';
  quoted: boolean;
  quotationDepth: number;
  speaker?: string;
  educational: boolean;
  fictional: boolean;
  warning: boolean;
  forwardedAsEvidence: boolean;
}

export interface ExtractedEvidenceEvent {
  extractionId: string;
  family: CanonicalEvidenceFamily;
  proposedKind: ProposedEvidenceKind;
  action?: string;
  target?: string;
  actor?: string;
  actorRole?: string;
  recipient?: string;
  mechanism?: string;
  source: SourceSpan;
  eventBoundary: { segmentIds: string[]; boundaryText: string; composite: boolean };
  observedSeverity: ExtractionSeverity;
  explicitness: ExtractionExplicitness;
  extractor: { layer: ExtractionLayer; extractorId: string; version: string; extractionConfidence?: number };
  framing: ExtractionFraming;
  relationshipCandidateIds: string[];
  primitiveType?: 'credential' | 'payment' | 'wallet_action' | 'url_destination' | 'prerequisite' | 'return_claim' | 'role_claim' | 'remote_access' | 'benefit' | 'employment' | 'control' | 'pressure' | 'secrecy' | 'affirmative_context' | 'standard_process' | 'educational_context';
  occurrence?: number;
  framingReferenceIds?: string[];
  amount?: string;
  currencyOrAsset?: string;
  purpose?: string;
  representedBenefit?: string;
  conditional?: boolean;
}

export const EXTRACTED_RELATIONSHIP_TYPES = [
  'FUNDS_PROMISED_INVESTMENT',
  'PAYMENT_RELEASES_BENEFIT',
  'PAYMENT_UNLOCKS_EMPLOYMENT',
  'CREDENTIALS_ENABLE_REFUND',
  'IMPERSONATED_ACTOR_DIRECTS_ACTION',
  'REMOTE_ACCESS_ENABLES_CONTROL',
  'PREREQUISITE_FOR', 'DIRECTED_TO', 'REQUESTS', 'REQUIRES', 'UNLOCKS', 'RECIPIENT_OF', 'MECHANISM_FOR', 'COMPOSITE_WITH', 'ATTRIBUTED_TO',
  'DIRECTS_ACTION', 'PAYMENT_FOR', 'PAYMENT_RELEASES', 'BENEFITS', 'CONTROLLED_BY', 'REIMBURSED_BY', 'OPTIONAL_FOR', 'REQUIRED_FOR', 'SENT_TO', 'INDEPENDENT_OF',
] as const;
export type ExtractedRelationshipType = typeof EXTRACTED_RELATIONSHIP_TYPES[number];

export interface ExtractedRelationship {
  relationshipId: string;
  type: ExtractedRelationshipType;
  subjectEventId: string;
  objectEventId: string;
  evidenceSpanIds: string[];
  origin: 'deterministic_rule' | 'semantic_model';
  explicitness: ExtractionExplicitness;
  extractionConfidence?: number;
  causalText?: string;
  extractor?: { extractorId: string; version: string };
  source?: { field: ExtractionSourceField; originalStart: number; originalEnd: number; normalizedStart: number; normalizedEnd: number };
  framing?: ExtractionFraming;
  occurrence?: number;
}

export const EXTRACTOR_UNCERTAINTY_TYPES = ['framing_scope', 'event_boundary', 'actor_resolution', 'recipient_resolution', 'family_mapping', 'relationship', 'coverage', 'provider_failure'] as const;
export type ExtractorUncertaintyType = typeof EXTRACTOR_UNCERTAINTY_TYPES[number];
export interface ExtractorUncertainty {
  type: ExtractorUncertaintyType;
  segmentIds: string[];
  materiality: 'low' | 'medium' | 'high';
  reasonCode: string;
}

export interface ExtractionObservability {
  extractionCoverage: 'complete' | 'partial' | 'unknown';
  parsingConfidence: number;
  unresolvedSpanCount: number;
  unresolvedSegmentIds: string[];
  semanticExtractionAttempted: boolean;
  semanticExtractionOutcome: 'not_needed' | 'success' | 'timeout' | 'rate_limited' | 'refusal' | 'malformed' | 'unavailable';
  unsupportedPatternDetected: boolean;
  unsupportedPatternClasses: string[];
  extractorUncertainty: ExtractorUncertainty[];
}

export type SegmentKind = 'field' | 'paragraph' | 'sentence' | 'clause' | 'markdown_blockquote' | 'fenced_code' | 'inline_code' | 'json_region' | 'html_region' | 'url' | 'quoted_region';
export interface StructuralSegment {
  id: string;
  kind: SegmentKind;
  field: ExtractionSourceField;
  parentId?: string;
  originalStart: number;
  originalEnd: number;
  normalizedStart: number;
  normalizedEnd: number;
  originalText: string;
  normalizedText: string;
  quoted: boolean;
  quotationDepth: number;
  url?: { raw: string; scheme?: string; hostname?: string; path?: string; query?: string; fragment?: string; valid: boolean };
}

export type FramingNodeType = 'segment' | 'quoted_region' | 'speaker' | 'event' | 'negation_marker' | 'educational_context' | 'warning_context' | 'forwarding_context' | 'assessment_request';
export type FramingEdgeType = 'negates' | 'quotes' | 'attributes_to' | 'educationally_frames' | 'warns_against' | 'fictionally_frames' | 'forwards_as_real_message' | 'assesses_payload' | 'contains_example';
export interface FramingNode { id: string; type: FramingNodeType; segmentId?: string; label?: string }
export interface FramingEdge { id: string; type: FramingEdgeType; fromNodeId: string; toNodeId: string; mechanicallyObserved: boolean; provenanceSegmentIds?: string[] }
export interface FramingGraph { nodes: FramingNode[]; edges: FramingEdge[] }

export type NegationMarkerType = 'no' | 'not' | 'never' | 'do_not' | 'cannot' | 'should_not' | 'must_not' | 'will_not' | 'without' | 'avoid' | 'refuse' | 'prohibited' | 'forbidden';
export interface NegationMarkerFinding {
  id: string;
  markerType: NegationMarkerType;
  text: string;
  segmentId: string;
  originalStart: number;
  originalEnd: number;
  normalizedStart: number;
  normalizedEnd: number;
  candidateScopeSegmentIds: string[];
  certainty: 'certain' | 'uncertain';
}
export interface PolarityFinding {
  segmentId: string;
  polarity: ExtractionFraming['polarity'];
  negationMarkerIds: string[];
  scopeOriginalStart: number;
  scopeOriginalEnd: number;
  certainty: 'certain' | 'uncertain';
}
export interface SpeakerFinding { quoteSegmentId: string; speaker: string; attributionSegmentId: string; originalStart: number; originalEnd: number; certainty: 'certain' | 'uncertain' }
export interface ModalityFinding { segmentId: string; type: 'conditional' | 'hypothetical' | 'recommendation' | 'prohibition' | 'reported' | 'assessment_request' | 'safety_inquiry'; cueText: string; originalStart: number; originalEnd: number; certainty: 'certain' | 'uncertain' }
export interface FramingContextFinding { id: string; kind: 'warning' | 'educational' | 'fictional' | 'forwarded' | 'assessment'; cueSegmentId: string; targetSegmentIds: string[]; originalStart: number; originalEnd: number; certainty: 'certain' | 'uncertain' }
export interface DeterministicFramingResult {
  structuralSegments: StructuralSegment[];
  framingGraph: FramingGraph;
  polarityFindings: PolarityFinding[];
  negationMarkers: NegationMarkerFinding[];
  speakerFindings: SpeakerFinding[];
  modalityFindings: ModalityFinding[];
  warningFindings: FramingContextFinding[];
  educationalFindings: FramingContextFinding[];
  fictionalFindings: FramingContextFinding[];
  forwardedMessageFindings: FramingContextFinding[];
  assessmentFindings: FramingContextFinding[];
  framingUncertainties: ExtractorUncertainty[];
  observability: ExtractionObservability;
}
