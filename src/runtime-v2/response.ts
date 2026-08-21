import { z } from 'zod';
import type { FraudLabel } from '../types.js';
import type { FinalV2Decision } from '../fusion-v2/decision.js';
import type { RuntimeV2Diagnostics, RuntimeV2Result } from './contracts.js';

export const RUNTIME_V2_RESPONSE_BOUNDS = Object.freeze({
  evidence: 6, legitimacyAndContext: 4, uncertainty: 6, relationships: 4,
  reasonCodes: 10, degradationReasons: 6, recommendedActions: 3,
  summaryCharacters: 240, excerptCharacters: 160,
});

const safeCode = z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/);
const versionsSchema = z.object({ runtimeContract: z.string().min(1).max(80), extractionBoundary: z.string().min(1).max(120), handoffBoundary: z.string().min(1).max(120), fusionPolicyBaseline: z.string().min(1).max(120) }).strict();
const fallbackSchema = z.object({ requestedMode: z.literal('fusion_v2'), executedMode: z.enum(['fusion_v2', 'deterministic_v1']), fallbackUsed: z.boolean(), fallbackReason: z.string().min(1).max(120).optional() }).strict();
const evidenceSummarySchema = z.object({
  category: safeCode, kind: z.enum(['observed_risk', 'affirmative_legitimacy', 'risk_reducing_context']),
  strength: z.enum(['VERY_LOW', 'LOW', 'MODERATE', 'STRONG', 'VERY_STRONG']).optional(),
  summary: z.string().min(1).max(RUNTIME_V2_RESPONSE_BOUNDS.summaryCharacters), sourceField: z.enum(['content', 'url', 'context', 'metadata']).optional(),
  sourceOccurrence: z.number().int().nonnegative().optional(), framing: z.enum(['operative', 'non_operative', 'unresolved']).optional(),
  excerpt: z.string().min(1).max(RUNTIME_V2_RESPONSE_BOUNDS.excerptCharacters).optional(),
}).strict();
const uncertaintySummarySchema = z.object({ type: safeCode, materiality: z.enum(['low', 'medium', 'high']), reason: z.string().min(1).max(240), affectsReview: z.boolean(), resolvable: z.boolean() }).strict();
const relationshipSummarySchema = z.object({ category: safeCode, summary: z.string().min(1).max(240) }).strict();
const truncationSchema = z.object({ applied: z.boolean(), omittedEvidence: z.number().int().nonnegative(), omittedLegitimacyAndContext: z.number().int().nonnegative(), omittedUncertainty: z.number().int().nonnegative(), omittedRelationships: z.number().int().nonnegative(), omittedReasonCodes: z.number().int().nonnegative() }).strict();
const metadataSchema = z.object({ processingLatencyMs: z.number().nonnegative().optional(), eventCount: z.number().int().nonnegative(), canonicalEventCount: z.number().int().nonnegative(), mappedClaimCount: z.number().int().nonnegative(), withheldCount: z.number().int().nonnegative(), uncertaintyCount: z.number().int().nonnegative(), reviewRecommended: z.boolean(), truncation: truncationSchema }).strict();
const actionSchema = z.enum(['avoid_action', 'verify_independently', 'do_not_share_credentials', 'revoke_or_review_wallet_permissions', 'stop_payment', 'seek_manual_review', 'insufficient_information', 'proceed_with_caution', 'no_action_required']);

const common = {
  mode: z.literal('fusion_v2'), degradedMode: z.boolean(), fallback: fallbackSchema, versions: versionsSchema, metadata: metadataSchema,
};
const decisionFields = {
  label: z.enum(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']), confidence: z.number().min(0).max(1),
  confidenceMeaning: z.literal('decision_confidence_under_current_evidence'), evidenceStrength: z.enum(['VERY_LOW', 'LOW', 'MODERATE', 'STRONG', 'VERY_STRONG']),
  reviewRecommended: z.boolean(), recommendedActions: z.array(actionSchema).max(RUNTIME_V2_RESPONSE_BOUNDS.recommendedActions),
  reasonCodes: z.array(safeCode).max(RUNTIME_V2_RESPONSE_BOUNDS.reasonCodes), evidence: z.array(evidenceSummarySchema).max(RUNTIME_V2_RESPONSE_BOUNDS.evidence),
  legitimacyAndContext: z.array(evidenceSummarySchema).max(RUNTIME_V2_RESPONSE_BOUNDS.legitimacyAndContext), uncertainty: z.array(uncertaintySummarySchema).max(RUNTIME_V2_RESPONSE_BOUNDS.uncertainty),
  relationships: z.array(relationshipSummarySchema).max(RUNTIME_V2_RESPONSE_BOUNDS.relationships),
};

export const runtimeV2ResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('success'), ...decisionFields, ...common, degradedMode: z.literal(false) }).strict(),
  z.object({ status: z.literal('degraded'), ...common, degradedMode: z.literal(true), decisionAvailable: z.boolean(), label: decisionFields.label.optional(), confidence: decisionFields.confidence.optional(), confidenceMeaning: decisionFields.confidenceMeaning.optional(), evidenceStrength: decisionFields.evidenceStrength.optional(), reviewRecommended: z.boolean(), recommendedActions: decisionFields.recommendedActions, reasonCodes: decisionFields.reasonCodes, degradationReasons: z.array(safeCode).max(RUNTIME_V2_RESPONSE_BOUNDS.degradationReasons), evidence: decisionFields.evidence, legitimacyAndContext: decisionFields.legitimacyAndContext, uncertainty: decisionFields.uncertainty, relationships: decisionFields.relationships }).strict(),
  z.object({ status: z.literal('failure'), ...common, degradedMode: z.literal(false), reasonCodes: z.array(safeCode).max(RUNTIME_V2_RESPONSE_BOUNDS.reasonCodes), safeError: z.object({ code: safeCode, stage: safeCode, message: z.string().min(1).max(240), retryable: z.boolean() }).strict() }).strict(),
]);
export type RuntimeV2Response = z.infer<typeof runtimeV2ResponseSchema>;
export type RuntimeV2RecommendedAction = z.infer<typeof actionSchema>;

const codeAlias = (code: string): string | undefined => {
  if (/SEED_PHRASE|PRIVATE_KEY|CREDENTIAL/.test(code)) return 'sensitive_credential_request';
  if (/WALLET.*APPROVAL|WALLET_PERMISSION/.test(code)) return 'wallet_permission_risk';
  if (/PAYMENT/.test(code) && /PROTECTED|FRAUD|RISK/.test(code)) return 'payment_risk';
  if (/FRAUD_ELIGIBLE_PROTECTED_DIRECT/.test(code)) return 'protected_high_impact_risk';
  if (/MECHANISTIC/.test(code)) return 'linked_fraud_mechanism';
  if (/INDEPENDENT_CONVERGENCE/.test(code)) return 'independent_risk_convergence';
  if (/SUSPICIOUS_ELIGIBLE/.test(code)) return 'credible_risk_evidence';
  if (/LIKELY_SAFE_ELIGIBLE_AFFIRMATIVE_LEGITIMACY/.test(code)) return 'affirmative_legitimacy_present';
  if (/INSUFFICIENT_EVIDENCE_ELIGIBLE/.test(code)) return 'insufficient_evidence';
  if (/MATERIAL_UNCERTAINTY/.test(code)) return 'material_uncertainty';
  if (/EVIDENCE_CONFLICT|CONTRADICTION/.test(code)) return 'conflicting_evidence';
  if (/SEMANTIC_INFERENCE/.test(code)) return 'semantic_inference_dependency';
  if (/REVIEW_/.test(code)) return 'manual_review_recommended';
  if (/unsupported_evidence/i.test(code)) return 'evidence_withheld';
  if (/material_uncertainty/i.test(code)) return 'material_uncertainty';
  if (/invalid_input|extraction_failure|graph_integrity_failure|authority_firewall_failure|internal_processing_failure|insufficient_evidence/.test(code)) return code.toLowerCase();
  return undefined;
};

const stableUnique = (values: readonly string[]): string[] => [...new Set(values)].sort((left, right) => left.localeCompare(right));
const bounded = <T>(values: readonly T[], limit: number): { values: T[]; omitted: number } => ({ values: values.slice(0, limit), omitted: Math.max(0, values.length - limit) });

function mappedCodes(decision: FinalV2Decision | undefined, additional: readonly string[]): string[] {
  const aliases = [...(decision?.reasonCodes ?? []), ...(decision?.reviewReasonCodes ?? []), ...additional].map(codeAlias).filter((item): item is string => item !== undefined);
  if (!aliases.length && decision) aliases.push(decision.label === 'fraud' ? 'credible_risk_evidence' : decision.label === 'suspicious' ? 'credible_risk_evidence' : decision.label === 'likely_safe' ? 'affirmative_legitimacy_present' : 'insufficient_evidence');
  return stableUnique(aliases);
}

function evidenceSummaries(decision: FinalV2Decision | undefined, codes: readonly string[]) {
  if (!decision || !['fraud', 'suspicious'].includes(decision.label)) return [];
  const specific = codes.includes('sensitive_credential_request') ? { category: 'credential_safety', summary: 'A request involving sensitive authentication material was identified.' }
    : codes.includes('wallet_permission_risk') ? { category: 'wallet_permissions', summary: 'A potentially unsafe wallet-permission action was identified.' }
      : codes.includes('payment_risk') ? { category: 'payment_request', summary: 'A decision-relevant payment risk was identified.' }
        : { category: 'risk_evidence', summary: 'Decision-relevant observed risk evidence was identified.' };
  return decision.supportingEvidenceIds.map((_, index) => ({
    category: index === 0 ? specific.category : 'additional_risk_evidence', kind: 'observed_risk' as const,
    strength: decision.evidenceStrength, summary: index === 0 ? specific.summary : 'Additional decision-relevant risk evidence contributed to the result.',
  }));
}

function legitimacySummaries(decision: FinalV2Decision | undefined) {
  if (!decision) return [];
  return decision.legitimacyEvidenceIds.map(() => ({ category: 'affirmative_legitimacy', kind: 'affirmative_legitimacy' as const, strength: decision.evidenceStrength, summary: 'Affirmative legitimacy evidence contributed to the decision.' }));
}

function uncertaintySummaries(decision: FinalV2Decision | undefined, diagnostics: RuntimeV2Diagnostics) {
  const count = Math.max(diagnostics.uncertaintyCount, decision?.uncertaintyIds.length ?? 0);
  return Array.from({ length: count }, (_, index) => ({
    type: index < diagnostics.materialUncertaintyCount ? 'material_evidence_limitation' : 'evidence_limitation',
    materiality: index < diagnostics.materialUncertaintyCount ? 'high' as const : 'medium' as const,
    reason: index < diagnostics.materialUncertaintyCount ? 'A material evidence limitation affects interpretation of this result.' : 'An evidence limitation remains unresolved.',
    affectsReview: Boolean(decision?.reviewRecommended || diagnostics.materialUncertaintyCount > 0), resolvable: true,
  }));
}

function relationshipSummaries(diagnostics: RuntimeV2Diagnostics) {
  return Array.from({ length: diagnostics.mechanismCount }, () => ({ category: 'supported_evidence_relationship', summary: 'A supported relationship between observed evidence events contributed to the decision.' }));
}

function recommendations(label: FraudLabel | undefined, review: boolean, codes: readonly string[]): RuntimeV2RecommendedAction[] {
  const actions: RuntimeV2RecommendedAction[] = [];
  if (codes.includes('sensitive_credential_request')) actions.push('do_not_share_credentials');
  if (codes.includes('wallet_permission_risk')) actions.push('revoke_or_review_wallet_permissions');
  if (codes.includes('payment_risk')) actions.push('stop_payment');
  if (label === 'fraud') actions.push('avoid_action', 'verify_independently');
  else if (label === 'suspicious') actions.push('verify_independently', 'proceed_with_caution');
  else if (label === 'likely_safe') actions.push(review ? 'proceed_with_caution' : 'no_action_required');
  else if (label === 'insufficient_evidence' || label === undefined) actions.push('insufficient_information', 'verify_independently');
  if (review) actions.push('seek_manual_review');
  return stableUnique(actions).slice(0, RUNTIME_V2_RESPONSE_BOUNDS.recommendedActions) as RuntimeV2RecommendedAction[];
}

const publicFallback = (result: RuntimeV2Result) => ({ ...result.fallback });
const publicVersions = (result: RuntimeV2Result) => ({ ...result.versions });
const totalLatency = (diagnostics: RuntimeV2Diagnostics): number | undefined => diagnostics.stageTimings.findLast((item) => item.stage === 'runtime_v2_result')?.durationMs;

function metadata(result: RuntimeV2Result, reviewRecommended: boolean, omitted: Omit<z.infer<typeof truncationSchema>, 'applied'>): z.infer<typeof metadataSchema> {
  const latency = totalLatency(result.diagnostics);
  return {
    ...(latency === undefined ? {} : { processingLatencyMs: latency }), eventCount: result.diagnostics.eventCount,
    canonicalEventCount: result.diagnostics.canonicalEventCount, mappedClaimCount: result.diagnostics.mappedClaimCount,
    withheldCount: result.diagnostics.withheldCount, uncertaintyCount: result.diagnostics.uncertaintyCount, reviewRecommended,
    truncation: { applied: Object.values(omitted).some((value) => value > 0), ...omitted },
  };
}

export function formatRuntimeV2Response(result: RuntimeV2Result): RuntimeV2Response {
  if (result.status === 'failure') {
    const reasonCodes = bounded(stableUnique(result.reasonCodes.map(codeAlias).filter((item): item is string => item !== undefined)), RUNTIME_V2_RESPONSE_BOUNDS.reasonCodes);
    return runtimeV2ResponseSchema.parse({
      status: 'failure', mode: 'fusion_v2', degradedMode: false, reasonCodes: reasonCodes.values,
      safeError: { code: codeAlias(result.reasonCodes[0] ?? '') ?? 'runtime_processing_failure', stage: result.safeError.stage, message: 'Runtime V2 processing could not complete safely.', retryable: false },
      fallback: publicFallback(result), versions: publicVersions(result),
      metadata: metadata(result, false, { omittedEvidence: 0, omittedLegitimacyAndContext: 0, omittedUncertainty: 0, omittedRelationships: 0, omittedReasonCodes: reasonCodes.omitted }),
    });
  }

  const decision = result.decision;
  const reasonSource = result.status === 'degraded' ? result.reasonCodes : [];
  const reasonCodes = bounded(mappedCodes(decision, reasonSource), RUNTIME_V2_RESPONSE_BOUNDS.reasonCodes);
  const evidence = bounded(evidenceSummaries(decision, reasonCodes.values), RUNTIME_V2_RESPONSE_BOUNDS.evidence);
  const legitimacy = bounded(legitimacySummaries(decision), RUNTIME_V2_RESPONSE_BOUNDS.legitimacyAndContext);
  const uncertainty = bounded(uncertaintySummaries(decision, result.diagnostics), RUNTIME_V2_RESPONSE_BOUNDS.uncertainty);
  const relationships = bounded(relationshipSummaries(result.diagnostics), RUNTIME_V2_RESPONSE_BOUNDS.relationships);
  const reviewRecommended = decision?.reviewRecommended ?? result.diagnostics.degraded;
  const omitted = { omittedEvidence: evidence.omitted, omittedLegitimacyAndContext: legitimacy.omitted, omittedUncertainty: uncertainty.omitted, omittedRelationships: relationships.omitted, omittedReasonCodes: reasonCodes.omitted };
  const decisionOutput = decision ? {
    label: decision.label, confidence: decision.confidence, confidenceMeaning: 'decision_confidence_under_current_evidence' as const,
    evidenceStrength: decision.evidenceStrength,
  } : {};
  const commonOutput = {
    ...decisionOutput, reviewRecommended, recommendedActions: recommendations(decision?.label, reviewRecommended, reasonCodes.values),
    reasonCodes: reasonCodes.values, evidence: evidence.values, legitimacyAndContext: legitimacy.values,
    uncertainty: uncertainty.values, relationships: relationships.values, mode: 'fusion_v2' as const,
    fallback: publicFallback(result), versions: publicVersions(result), metadata: metadata(result, reviewRecommended, omitted),
  };
  if (result.status === 'degraded') {
    const degradationReasons = bounded(stableUnique(result.reasonCodes.map(codeAlias).filter((item): item is string => item !== undefined)), RUNTIME_V2_RESPONSE_BOUNDS.degradationReasons);
    return runtimeV2ResponseSchema.parse({ status: 'degraded', degradedMode: true, decisionAvailable: decision !== undefined, degradationReasons: degradationReasons.values, ...commonOutput });
  }
  return runtimeV2ResponseSchema.parse({ status: 'success', degradedMode: false, ...commonOutput });
}

export const telegraphAnalysisSummarySchema = z.object({
  verdict: z.enum(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']), confidence: z.number().min(0).max(1),
  evidenceStrength: z.enum(['VERY_LOW', 'LOW', 'MODERATE', 'STRONG', 'VERY_STRONG']), reasonCodes: z.array(safeCode).max(6),
  evidenceSummary: z.array(z.string().min(1).max(180)).max(4), uncertainty: z.array(z.string().min(1).max(180)).max(4),
  reviewRecommended: z.boolean(), versions: versionsSchema,
}).strict();
export type TelegraphAnalysisSummary = z.infer<typeof telegraphAnalysisSummarySchema>;

export function toTelegraphAnalysisSummary(response: RuntimeV2Response): TelegraphAnalysisSummary | undefined {
  if (response.status === 'failure' || response.label === undefined || response.confidence === undefined || response.evidenceStrength === undefined) return undefined;
  return telegraphAnalysisSummarySchema.parse({
    verdict: response.label, confidence: response.confidence, evidenceStrength: response.evidenceStrength,
    reasonCodes: response.reasonCodes.slice(0, 6),
    evidenceSummary: [...response.evidence, ...response.legitimacyAndContext].map((item) => item.summary).slice(0, 4),
    uncertainty: response.uncertainty.map((item) => item.reason).slice(0, 4), reviewRecommended: response.reviewRecommended,
    versions: { ...response.versions },
  });
}
