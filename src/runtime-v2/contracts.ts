import type { AnalyzeInput, FraudLabel } from '../types.js';
import type { CanonicalExtractionGraph } from '../extraction-v2/canonical-types.js';
import type { ExtractionToFusionHandoff } from '../extraction-v2/handoff.js';
import type { FinalV2Decision } from '../fusion-v2/decision.js';
import type { EvidenceClaim } from '../fusion-v2/evidence.js';
import type { EvidenceUncertainty } from '../fusion-v2/uncertainty.js';
import type { MechanismSupportFact } from '../fusion-v2/mechanisms.js';

export const RUNTIME_V2_CONTRACT_VERSION = '5.8.4D.10' as const;
export const RUNTIME_V2_VERSIONS = Object.freeze({
  runtimeContract: RUNTIME_V2_CONTRACT_VERSION,
  extractionBoundary: 'extraction-v2-phases-5.0-to-5.4',
  handoffBoundary: 'extraction-to-fusion-5.6.1',
  fusionPolicyBaseline: 'fusion-v2-refreeze-5.8.4D.8',
});

export interface RuntimeV2Input extends AnalyzeInput {
  metadata?: string;
  inputVersion: 'runtime-v2-text-input-v1';
  sourceSemantics: 'submitted_text_only';
}

export function adaptAnalyzeInputToRuntimeV2(input: AnalyzeInput, metadata?: string): RuntimeV2Input {
  return {
    ...input,
    ...(metadata === undefined ? {} : { metadata }),
    inputVersion: 'runtime-v2-text-input-v1',
    sourceSemantics: 'submitted_text_only',
  };
}

export const RUNTIME_V2_STAGE_ORDER = [
  'runtime_input',
  'extraction_v2',
  'canonical_extraction_graph',
  'graph_integrity_gate',
  'extraction_to_fusion_handoff',
  'uncertainty_composition',
  'runtime_authority_firewall',
  'evidence_deduplication',
  'v2_eligibility',
  'final_v2_decision',
  'runtime_v2_result',
] as const;
export type RuntimeV2Stage = typeof RUNTIME_V2_STAGE_ORDER[number];

export type RuntimeV2ReasonCode =
  | 'invalid_input'
  | 'extraction_failure'
  | 'graph_integrity_failure'
  | 'authority_firewall_failure'
  | 'unsupported_evidence'
  | 'insufficient_evidence'
  | 'material_uncertainty'
  | 'internal_processing_failure';

export const RUNTIME_V2_REASON_CLASS = Object.freeze({
  invalid_input: 'fatal',
  extraction_failure: 'fatal',
  graph_integrity_failure: 'fatal',
  authority_firewall_failure: 'fatal',
  unsupported_evidence: 'degraded',
  insufficient_evidence: 'analytical_outcome',
  material_uncertainty: 'degraded',
  internal_processing_failure: 'fatal',
} satisfies Record<RuntimeV2ReasonCode, 'fatal' | 'degraded' | 'analytical_outcome'>);

export interface RuntimeV2Versions {
  runtimeContract: string;
  extractionBoundary: string;
  handoffBoundary: string;
  fusionPolicyBaseline: string;
}

export interface RuntimeV2StageTiming {
  stage: RuntimeV2Stage;
  durationMs?: number;
}

export interface RuntimeV2Diagnostics {
  sourceCount: number;
  segmentCount: number;
  eventCount: number;
  relationshipCount: number;
  canonicalEventCount: number;
  mappedClaimCount: number;
  withheldCount: number;
  withholdingReasons: string[];
  uncertaintyCount: number;
  materialUncertaintyCount: number;
  protectedFindingCount: number;
  mechanismCount: number;
  reviewReasonCodes: string[];
  degraded: boolean;
  degradedReasonCodes: RuntimeV2ReasonCode[];
  stageTimings: RuntimeV2StageTiming[];
}

export interface RuntimeV2FallbackMetadata {
  requestedMode: 'fusion_v2';
  executedMode: 'fusion_v2' | 'deterministic_v1';
  fallbackUsed: boolean;
  fallbackReason?: string;
}

interface RuntimeV2ResultBase {
  versions: RuntimeV2Versions;
  diagnostics: RuntimeV2Diagnostics;
  fallback: RuntimeV2FallbackMetadata;
}

export interface RuntimeV2Success extends RuntimeV2ResultBase {
  status: 'success';
  decision: FinalV2Decision;
}

export interface RuntimeV2Degraded extends RuntimeV2ResultBase {
  status: 'degraded';
  reasonCodes: RuntimeV2ReasonCode[];
  decision?: FinalV2Decision;
}

export interface RuntimeV2Failure extends RuntimeV2ResultBase {
  status: 'failure';
  reasonCodes: RuntimeV2ReasonCode[];
  safeError: { code: string; stage: RuntimeV2Stage; message: string };
}

export type RuntimeV2Result = RuntimeV2Success | RuntimeV2Degraded | RuntimeV2Failure;

export interface RuntimeV2BoundarySnapshot {
  input: RuntimeV2Input;
  graph: CanonicalExtractionGraph;
  handoff: ExtractionToFusionHandoff;
  fusionUncertainty: EvidenceUncertainty[];
  claims: EvidenceClaim[];
  mechanismSupport: MechanismSupportFact[];
}

export function composeFusionUncertainty(handoff: Pick<ExtractionToFusionHandoff, 'uncertainty' | 'materialReviewUncertainty'>): EvidenceUncertainty[] {
  return [...handoff.uncertainty, ...handoff.materialReviewUncertainty].map((item) => ({ ...item, relatedEvidenceIds: [...item.relatedEvidenceIds] }));
}

export type FutureRuntimeAdapterKind = 'url' | 'wallet' | 'transaction_hash' | 'contract_or_token' | 'image_screenshot_qr' | 'document' | 'video' | 'email_message_export';

export interface ProvenanceBearingAdapterObservation {
  adapterKind: FutureRuntimeAdapterKind;
  observationId: string;
  sourceField: 'content' | 'url' | 'context' | 'metadata';
  sourceReference: string;
  observedFact: string;
  resolverVersion: string;
}

export interface RuntimeV2FutureAdapter<TInput, TResolution> {
  readonly kind: FutureRuntimeAdapterKind;
  resolve(input: TInput): Promise<TResolution>;
  toProvenanceObservations(resolution: TResolution): ProvenanceBearingAdapterObservation[];
  // Deliberately no verdict-producing method: adapter output must enter the
  // extraction/canonical evidence pipeline.
}

export interface TransactionHashInput {
  transactionHash: string;
  chain: string;
}

export interface ChainResolutionResult {
  status: 'resolved' | 'not_found' | 'unsupported' | 'failed';
  chain: string;
  transactionHash: string;
  observations: ProvenanceBearingAdapterObservation[];
}

export interface TelegraphCompatibleRuntimeV2Summary {
  verdict: FraudLabel;
  confidence: number;
  evidenceStrength: FinalV2Decision['evidenceStrength'];
  reasonCodes: string[];
  supportingEvidenceSummary: string[];
  uncertaintyOrReview: boolean;
  runtimeContractVersion: string;
  fusionPolicyVersion: string;
}

export function assertNeverRuntimeV2Result(value: never): never {
  throw new Error(`Unhandled RuntimeV2Result state: ${String(value)}`);
}
