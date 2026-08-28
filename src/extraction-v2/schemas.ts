import { z } from 'zod';
import { CANONICAL_EVIDENCE_FAMILIES } from '../fusion-v2/taxonomy.js';
import { EXTRACTED_RELATIONSHIP_TYPES, EXTRACTOR_UNCERTAINTY_TYPES } from './types.js';

const id = z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/);
const bounded = z.string().min(1).max(500);
const confidence = z.number().min(0).max(1);
const span = z.object({
  field: z.enum(['content', 'url', 'context', 'metadata']), segmentId: id,
  originalStart: z.number().int().nonnegative(), originalEnd: z.number().int().nonnegative(),
  normalizedStart: z.number().int().nonnegative(), normalizedEnd: z.number().int().nonnegative(),
  evidenceText: z.string().max(10_000),
}).strict().superRefine((value, context) => {
  if (value.originalEnd < value.originalStart) context.addIssue({ code: 'custom', message: 'originalEnd must not precede originalStart' });
  if (value.normalizedEnd < value.normalizedStart) context.addIssue({ code: 'custom', message: 'normalizedEnd must not precede normalizedStart' });
});

export const extractedEvidenceEventSchema = z.object({
  extractionId: id,
  family: z.enum(CANONICAL_EVIDENCE_FAMILIES),
  proposedKind: z.enum(['OBSERVED_RISK_EVIDENCE', 'SEMANTIC_INFERENCE', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', 'RISK_REDUCING_CONTEXT']),
  action: bounded.optional(), target: bounded.optional(), actor: bounded.optional(), actorRole: bounded.optional(), recipient: bounded.optional(), mechanism: bounded.optional(),
  source: span,
  eventBoundary: z.object({ segmentIds: z.array(id).min(1).max(100), boundaryText: z.string().max(20_000), composite: z.boolean() }).strict(),
  observedSeverity: z.enum(['low', 'medium', 'high']), explicitness: z.enum(['explicit', 'strongly_implied', 'inferred']),
  extractor: z.object({ layer: z.enum(['deterministic', 'semantic']), extractorId: id, version: z.string().min(1).max(80), extractionConfidence: confidence.optional() }).strict(),
  framing: z.object({ polarity: z.enum(['affirmed', 'negated', 'mixed', 'undetermined']), quoted: z.boolean(), quotationDepth: z.number().int().nonnegative().max(32), speaker: bounded.optional(), educational: z.boolean(), fictional: z.boolean(), warning: z.boolean(), forwardedAsEvidence: z.boolean() }).strict(),
  relationshipCandidateIds: z.array(id).max(100),
  primitiveType: z.enum(['credential', 'payment', 'wallet_action', 'url_destination', 'prerequisite', 'return_claim', 'role_claim', 'remote_access', 'benefit', 'employment', 'control', 'pressure', 'secrecy', 'affirmative_context', 'standard_process', 'educational_context']).optional(),
  occurrence: z.number().int().nonnegative().optional(), framingReferenceIds: z.array(id).max(100).optional(),
  amount: z.string().min(1).max(80).optional(), currencyOrAsset: z.string().min(1).max(80).optional(), purpose: bounded.optional(), representedBenefit: bounded.optional(), conditional: z.boolean().optional(),
}).strict();

export const extractedRelationshipSchema = z.object({
  relationshipId: id, type: z.enum(EXTRACTED_RELATIONSHIP_TYPES), subjectEventId: id, objectEventId: id,
  evidenceSpanIds: z.array(id).min(1).max(100), origin: z.enum(['deterministic_rule', 'semantic_model']),
  explicitness: z.enum(['explicit', 'strongly_implied', 'inferred']), extractionConfidence: confidence.optional(),
  causalText: z.string().min(1).max(10_000).optional(), extractor: z.object({ extractorId: id, version: z.string().min(1).max(80) }).strict().optional(),
  source: z.object({ field: z.enum(['content', 'url', 'context', 'metadata']), originalStart: z.number().int().nonnegative(), originalEnd: z.number().int().nonnegative(), normalizedStart: z.number().int().nonnegative(), normalizedEnd: z.number().int().nonnegative() }).strict().optional(),
  framing: z.object({ polarity: z.enum(['affirmed', 'negated', 'mixed', 'undetermined']), quoted: z.boolean(), quotationDepth: z.number().int().nonnegative().max(32), speaker: bounded.optional(), educational: z.boolean(), fictional: z.boolean(), warning: z.boolean(), forwardedAsEvidence: z.boolean() }).strict().optional(), occurrence: z.number().int().nonnegative().optional(),
}).strict().refine((value) => value.subjectEventId !== value.objectEventId, { message: 'relationship endpoints must be distinct' });

const extractorUncertaintySchema = z.object({ type: z.enum(EXTRACTOR_UNCERTAINTY_TYPES), segmentIds: z.array(id).max(100), materiality: z.enum(['low', 'medium', 'high']), reasonCode: z.string().min(1).max(120).regex(/^[A-Z0-9_]+$/) }).strict();
export const extractionObservabilitySchema = z.object({
  extractionCoverage: z.enum(['complete', 'partial', 'unknown']), parsingConfidence: confidence,
  unresolvedSpanCount: z.number().int().nonnegative(), unresolvedSegmentIds: z.array(id).max(1_000),
  semanticExtractionAttempted: z.boolean(), semanticExtractionOutcome: z.enum(['not_needed', 'success', 'timeout', 'rate_limited', 'refusal', 'malformed', 'unavailable']),
  unsupportedPatternDetected: z.boolean(), unsupportedPatternClasses: z.array(z.string().min(1).max(120)).max(100), extractorUncertainty: z.array(extractorUncertaintySchema).max(1_000),
}).strict().superRefine((value, context) => {
  if (value.unresolvedSpanCount !== value.unresolvedSegmentIds.length) context.addIssue({ code: 'custom', message: 'unresolvedSpanCount must match unresolvedSegmentIds length' });
  if (!value.semanticExtractionAttempted && value.semanticExtractionOutcome !== 'not_needed') context.addIssue({ code: 'custom', message: 'semantic outcome requires an attempted extraction' });
});

export const structuralSegmentSchema = z.object({
  id, kind: z.enum(['field', 'paragraph', 'sentence', 'clause', 'markdown_blockquote', 'fenced_code', 'inline_code', 'json_region', 'html_region', 'url', 'quoted_region']),
  field: z.enum(['content', 'url', 'context', 'metadata']), parentId: id.optional(),
  originalStart: z.number().int().nonnegative(), originalEnd: z.number().int().nonnegative(), normalizedStart: z.number().int().nonnegative(), normalizedEnd: z.number().int().nonnegative(),
  originalText: z.string(), normalizedText: z.string(), quoted: z.boolean(), quotationDepth: z.number().int().nonnegative().max(32),
  url: z.object({ raw: z.string().max(4_096), scheme: z.string().max(32).optional(), hostname: z.string().max(255).optional(), path: z.string().max(4_096).optional(), query: z.string().max(4_096).optional(), fragment: z.string().max(4_096).optional(), valid: z.boolean() }).strict().optional(),
}).strict().superRefine((value, context) => {
  if (value.originalEnd < value.originalStart || value.normalizedEnd < value.normalizedStart) context.addIssue({ code: 'custom', message: 'segment spans must be ordered' });
});

const framingNodeSchema = z.object({ id, type: z.enum(['segment', 'quoted_region', 'speaker', 'event', 'negation_marker', 'educational_context', 'warning_context', 'forwarding_context', 'assessment_request']), segmentId: id.optional(), label: bounded.optional() }).strict();
const framingEdgeSchema = z.object({ id, type: z.enum(['negates', 'quotes', 'attributes_to', 'educationally_frames', 'warns_against', 'fictionally_frames', 'forwards_as_real_message', 'assesses_payload', 'contains_example']), fromNodeId: id, toNodeId: id, mechanicallyObserved: z.boolean(), provenanceSegmentIds: z.array(id).max(100).optional() }).strict();
export const framingGraphSchema = z.object({ nodes: z.array(framingNodeSchema).max(10_000), edges: z.array(framingEdgeSchema).max(20_000) }).strict();
