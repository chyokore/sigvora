import { canonicalizeExtractionGraph } from '../extraction-v2/canonicalize.js';
import { extractDeterministicEvents, type DeterministicEventExtractionResult } from '../extraction-v2/event-extractor.js';
import { mapCanonicalExtractionToFusion, type ExtractionToFusionHandoff } from '../extraction-v2/handoff.js';
import type { ExtractionSourceInput } from '../extraction-v2/source.js';
import type { CanonicalExtractionGraph } from '../extraction-v2/canonical-types.js';
import { deduplicateEvidence } from '../fusion-v2/deduplication.js';
import { evaluateV2Eligibility } from '../fusion-v2/eligibility.js';
import { selectFinalV2Decision } from '../fusion-v2/decision.js';
import type { CanonicalEvidenceSet } from '../fusion-v2/evidence.js';
import type { V2VerdictEligibilityResult } from '../fusion-v2/eligibility.js';
import {
  assessCanonicalGraphIntegrity, assertNoSilentV1Fallback, validateRuntimeAuthorityFirewall,
  type AuthorityFirewallInput, type AuthorityFirewallReport,
} from './authority-firewall.js';
import {
  RUNTIME_V2_VERSIONS, composeFusionUncertainty,
  type RuntimeV2Diagnostics, type RuntimeV2Failure, type RuntimeV2Input, type RuntimeV2ReasonCode,
  type RuntimeV2Result, type RuntimeV2Stage, type RuntimeV2StageTiming,
} from './contracts.js';

export interface RuntimeV2OrchestratorDependencies {
  extract(input: ExtractionSourceInput): DeterministicEventExtractionResult;
  canonicalize(events: DeterministicEventExtractionResult['events'], relationships: DeterministicEventExtractionResult['relationships']): CanonicalExtractionGraph;
  handoff(graph: CanonicalExtractionGraph, observability: DeterministicEventExtractionResult['framing']['observability']): ExtractionToFusionHandoff;
  firewall(input: AuthorityFirewallInput): AuthorityFirewallReport;
  deduplicate(claims: ExtractionToFusionHandoff['claims']): CanonicalEvidenceSet;
  eligibility(set: CanonicalEvidenceSet, uncertainty: ReturnType<typeof composeFusionUncertainty>, mechanismSupport: ExtractionToFusionHandoff['mechanismSupport']): V2VerdictEligibilityResult;
  decide(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult): ReturnType<typeof selectFinalV2Decision>;
  now(): number;
}

export const DEFAULT_RUNTIME_V2_DEPENDENCIES: RuntimeV2OrchestratorDependencies = Object.freeze({
  extract: extractDeterministicEvents,
  canonicalize: canonicalizeExtractionGraph,
  handoff: mapCanonicalExtractionToFusion,
  firewall: validateRuntimeAuthorityFirewall,
  deduplicate: deduplicateEvidence,
  eligibility: evaluateV2Eligibility,
  decide: (set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult) => selectFinalV2Decision(set, eligibility),
  now: () => performance.now(),
});

const fallback = Object.freeze({ requestedMode: 'fusion_v2' as const, executedMode: 'fusion_v2' as const, fallbackUsed: false });

function emptyDiagnostics(): RuntimeV2Diagnostics {
  return {
    sourceCount: 0, segmentCount: 0, eventCount: 0, relationshipCount: 0, canonicalEventCount: 0,
    mappedClaimCount: 0, withheldCount: 0, withholdingReasons: [], uncertaintyCount: 0,
    materialUncertaintyCount: 0, protectedFindingCount: 0, mechanismCount: 0, reviewReasonCodes: [],
    degraded: false, degradedReasonCodes: [], stageTimings: [],
  };
}

const safeFailure = (reason: RuntimeV2ReasonCode, stage: RuntimeV2Stage, code: string, message: string, diagnostics: RuntimeV2Diagnostics): RuntimeV2Failure => ({
  status: 'failure', reasonCodes: [reason], safeError: { code, stage, message }, diagnostics,
  versions: { ...RUNTIME_V2_VERSIONS }, fallback: { ...fallback },
});

const usable = (value: string | undefined): value is string => typeof value === 'string' && value.trim().length > 0;

function extractionInput(input: RuntimeV2Input): ExtractionSourceInput | undefined {
  if (input.inputVersion !== 'runtime-v2-text-input-v1' || input.sourceSemantics !== 'submitted_text_only') return undefined;
  const adapted: ExtractionSourceInput = {};
  if (usable(input.content)) adapted.content = input.content;
  if (usable(input.url)) adapted.url = input.url;
  if (usable(input.context)) adapted.context = input.context;
  if (usable(input.metadata)) adapted.metadata = input.metadata;
  return Object.keys(adapted).length ? adapted : undefined;
}

function timed<T>(stage: RuntimeV2Stage, diagnostics: RuntimeV2Diagnostics, dependencies: RuntimeV2OrchestratorDependencies, run: () => T): T {
  const started = dependencies.now();
  try { return run(); }
  finally { diagnostics.stageTimings.push({ stage, durationMs: Number(Math.max(0, dependencies.now() - started).toFixed(3)) }); }
}

function claimSets(graph: CanonicalExtractionGraph, handoff: ExtractionToFusionHandoff): Pick<AuthorityFirewallInput, 'helperClaimIds' | 'unsupportedClaimIds' | 'relationshipDerivedClaimIds' | 'unresolvedIdentityClaimIds' | 'compositeClaimIds'> {
  const claimId = (canonicalEventId: string): string => `extraction-v2:${canonicalEventId}`;
  const helperReasons = new Set(['HELPER_ENDPOINT_ONLY', 'RELATIONSHIP_ONLY_ENTITY']);
  const unsupportedReasons = new Set(['UNSUPPORTED_FAMILY', 'NO_SAFE_SEVERITY_MAPPING', 'MISSING_REQUIRED_ARGUMENT', 'UNMAPPED_CONTEXT']);
  const helperClaimIds = new Set(handoff.diagnostics.withheldEvents.filter((item) => helperReasons.has(item.reasonCode)).map((item) => claimId(item.canonicalEventId)));
  const unsupportedClaimIds = new Set(handoff.diagnostics.withheldEvents.filter((item) => unsupportedReasons.has(item.reasonCode)).map((item) => claimId(item.canonicalEventId)));
  const mappedClaimIds = new Set(handoff.diagnostics.mappedEventIds.map(claimId));
  const relationshipDerivedClaimIds = new Set(handoff.claims.filter((item) => !mappedClaimIds.has(item.id)).map((item) => item.id));
  const unresolvedIdentityClaimIds = new Set(graph.events.filter((item) => item.identityStatus === 'uncertain' || item.identityStatus === 'conflicted').map((item) => claimId(item.canonicalEventId)));
  const compositeClaimIds = new Set(handoff.diagnostics.compositeGroups.flatMap((item) => item.mappedClaimIds));
  return { helperClaimIds, unsupportedClaimIds, relationshipDerivedClaimIds, unresolvedIdentityClaimIds, compositeClaimIds };
}

export function runOfflineRuntimeV2(input: RuntimeV2Input, dependencies: RuntimeV2OrchestratorDependencies = DEFAULT_RUNTIME_V2_DEPENDENCIES): RuntimeV2Result {
  const diagnostics = emptyDiagnostics();
  const totalStarted = dependencies.now();
  let currentStage: RuntimeV2Stage = 'runtime_input';
  const finishTimings = (): void => {
    diagnostics.stageTimings.push({ stage: 'runtime_v2_result', durationMs: Number(Math.max(0, dependencies.now() - totalStarted).toFixed(3)) });
  };
  const fail = (reason: RuntimeV2ReasonCode, stage: RuntimeV2Stage, code: string, message: string): RuntimeV2Failure => {
    finishTimings(); return safeFailure(reason, stage, code, message, diagnostics);
  };

  const adapted = extractionInput(input);
  if (!adapted) return fail('invalid_input', 'runtime_input', 'RUNTIME_V2_INVALID_INPUT', 'No usable submitted textual source was provided.');
  diagnostics.sourceCount = Object.values(adapted).filter(usable).length;
  assertNoSilentV1Fallback(fallback);

  try {
    currentStage = 'extraction_v2';
    const extracted = timed(currentStage, diagnostics, dependencies, () => dependencies.extract(adapted));
    diagnostics.segmentCount = extracted.framing.structuralSegments.length;
    diagnostics.eventCount = extracted.events.length;
    diagnostics.relationshipCount = extracted.relationships.length;

    currentStage = 'canonical_extraction_graph';
    const graph = timed(currentStage, diagnostics, dependencies, () => dependencies.canonicalize(extracted.events, extracted.relationships));
    diagnostics.canonicalEventCount = graph.canonicalEventCount;

    currentStage = 'graph_integrity_gate';
    const graphIssues = timed(currentStage, diagnostics, dependencies, () => assessCanonicalGraphIntegrity(graph));
    if (graphIssues.some((issue) => issue.scope === 'global')) return fail('graph_integrity_failure', currentStage, 'RUNTIME_V2_GRAPH_INTEGRITY_FAILURE', 'Canonical extraction graph failed structural integrity validation.');

    currentStage = 'extraction_to_fusion_handoff';
    const handoff = timed(currentStage, diagnostics, dependencies, () => dependencies.handoff(graph, extracted.framing.observability));
    diagnostics.mappedClaimCount = handoff.claims.length;
    diagnostics.withheldCount = handoff.diagnostics.withheldEvents.length;
    diagnostics.withholdingReasons = [...new Set(handoff.diagnostics.withheldEvents.map((item) => item.reasonCode))];

    currentStage = 'uncertainty_composition';
    const fusionUncertainty = timed(currentStage, diagnostics, dependencies, () => composeFusionUncertainty(handoff));
    diagnostics.uncertaintyCount = fusionUncertainty.length;
    diagnostics.materialUncertaintyCount = handoff.materialReviewUncertainty.length;

    currentStage = 'runtime_authority_firewall';
    const firewall = timed(currentStage, diagnostics, dependencies, () => dependencies.firewall({
      graph, claims: handoff.claims, composedUncertainty: fusionUncertainty,
      materialReviewUncertainty: handoff.materialReviewUncertainty, mechanismSupport: handoff.mechanismSupport,
      ...claimSets(graph, handoff),
    }));
    const firewallReasonCodes = firewall.issues.map((issue) => `FIREWALL_${issue.code}`);
    diagnostics.withholdingReasons = [...new Set([...diagnostics.withholdingReasons, ...firewallReasonCodes])];
    diagnostics.withheldCount += firewall.rejectedClaimIds.length;
    if (!firewall.globallySafe) return fail('authority_firewall_failure', currentStage, 'RUNTIME_V2_AUTHORITY_FIREWALL_FAILURE', 'Runtime authority firewall rejected a global structural condition.');
    const accepted = new Set(firewall.acceptedClaimIds);
    const safeClaims = handoff.claims.filter((claim) => accepted.has(claim.id));

    currentStage = 'evidence_deduplication';
    const canonicalEvidence = timed(currentStage, diagnostics, dependencies, () => dependencies.deduplicate(safeClaims));
    currentStage = 'v2_eligibility';
    const eligibility = timed(currentStage, diagnostics, dependencies, () => dependencies.eligibility(canonicalEvidence, fusionUncertainty, handoff.mechanismSupport));
    diagnostics.protectedFindingCount = eligibility.protectedFindings.length;
    diagnostics.mechanismCount = eligibility.mechanisticConvergence.length;
    currentStage = 'final_v2_decision';
    const decision = timed(currentStage, diagnostics, dependencies, () => dependencies.decide(canonicalEvidence, eligibility));
    diagnostics.reviewReasonCodes = [...decision.reviewReasonCodes];

    const degradedReasonCodes: RuntimeV2ReasonCode[] = [];
    if (handoff.diagnostics.withheldEvents.length > 0 || firewall.rejectedClaimIds.length > 0) degradedReasonCodes.push('unsupported_evidence');
    if (handoff.materialReviewUncertainty.length > 0 || fusionUncertainty.some((item) => item.materiality === 'high')) degradedReasonCodes.push('material_uncertainty');
    diagnostics.degradedReasonCodes = [...new Set(degradedReasonCodes)];
    diagnostics.degraded = diagnostics.degradedReasonCodes.length > 0;
    finishTimings();
    if (diagnostics.degraded) return { status: 'degraded', reasonCodes: diagnostics.degradedReasonCodes, decision, diagnostics, versions: { ...RUNTIME_V2_VERSIONS }, fallback: { ...fallback } };
    return { status: 'success', decision, diagnostics, versions: { ...RUNTIME_V2_VERSIONS }, fallback: { ...fallback } };
  } catch {
    const reason: RuntimeV2ReasonCode = currentStage === 'extraction_v2' ? 'extraction_failure' : 'internal_processing_failure';
    return fail(reason, currentStage, currentStage === 'extraction_v2' ? 'RUNTIME_V2_EXTRACTION_FAILURE' : 'RUNTIME_V2_INTERNAL_PROCESSING_FAILURE', 'Runtime V2 processing failed safely.');
  }
}

export const runtimeV2AnalyticalFields = (result: RuntimeV2Result): Omit<RuntimeV2Result, 'diagnostics'> & { diagnostics: Omit<RuntimeV2Diagnostics, 'stageTimings'> } => {
  const { stageTimings, ...stableDiagnostics } = result.diagnostics;
  void stageTimings;
  return { ...result, diagnostics: stableDiagnostics };
};

export type { RuntimeV2StageTiming };
