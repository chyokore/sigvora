import type { DisagreementDiagnostics } from './disagreement.js';
import type { EvidenceUncertainty } from './uncertainty.js';
import type { EvidenceStrength, HypothesisSupportSummary } from './strength.js';

export const CONFIDENCE_V2_PARAMETERS = {
  baseByStrength: { VERY_LOW: 0.28, LOW: 0.43, MODERATE: 0.64, STRONG: 0.81, VERY_STRONG: 0.91 } satisfies Record<EvidenceStrength, number>,
  independentSupportBonus: 0.035,
  highReliabilityObservedBonus: 0.025,
  protectedDirectBonus: 0.04,
  corroborationBonus: 0.015,
  highUncertaintyPenalty: 0.18,
  mediumUncertaintyPenalty: 0.09,
  contradictionPenalty: 0.12,
  inferenceDependencePenalty: 0.12,
  undeterminedIndependencePenalty: 0.1,
  componentDisagreementPenalty: 0.09,
  duplicateOnlyAgreementPenalty: 0.06,
  weakCoveragePenalty: 0.08,
  unsupportedBoundaryPenalty: 0.07,
  nonProtectedOverrideCap: 0.7,
  likelySafeModerateCap: 0.78,
  confidenceMinimum: 0.05,
  confidenceMaximum: 0.98,
} as const;

export interface ConfidenceV2Input {
  support: HypothesisSupportSummary;
  uncertainty: readonly EvidenceUncertainty[];
  disagreement: DisagreementDiagnostics;
  eligibilityRoute: string | null;
}

export interface ConfidenceV2Result {
  value: number;
  positiveReasonCodes: string[];
  penaltyReasonCodes: string[];
  appliedCap: number | null;
}

export function calculateConfidenceV2(input: ConfidenceV2Input): ConfidenceV2Result {
  const p = CONFIDENCE_V2_PARAMETERS;
  let value = p.baseByStrength[input.support.evidenceStrength];
  const positiveReasonCodes: string[] = [];
  const penaltyReasonCodes: string[] = [];
  const additionalIndependent = Math.max(0, input.support.independentSupportCount - 1);
  if (additionalIndependent > 0) {
    value += Math.min(2, additionalIndependent) * p.independentSupportBonus;
    positiveReasonCodes.push('CONFIDENCE_INDEPENDENT_SUPPORT');
  }
  if (input.support.highReliabilityObservedCount > 0) {
    value += Math.min(2, input.support.highReliabilityObservedCount) * p.highReliabilityObservedBonus;
    positiveReasonCodes.push('CONFIDENCE_HIGH_RELIABILITY_OBSERVED');
  }
  if (input.support.protectedEvidenceIds.length > 0) {
    value += p.protectedDirectBonus;
    positiveReasonCodes.push('CONFIDENCE_PROTECTED_DIRECT');
  }
  if (input.support.corroboratingEvidenceIds.length > 0) {
    value += p.corroborationBonus;
    positiveReasonCodes.push('CONFIDENCE_COMPATIBLE_CORROBORATION');
  }
  for (const item of input.uncertainty) {
    if (item.materiality === 'high') { value -= p.highUncertaintyPenalty; penaltyReasonCodes.push('CONFIDENCE_HIGH_MATERIAL_UNCERTAINTY'); }
    else if (item.materiality === 'medium') { value -= p.mediumUncertaintyPenalty; penaltyReasonCodes.push('CONFIDENCE_MEDIUM_MATERIAL_UNCERTAINTY'); }
  }
  if (input.support.contradictionIds.length > 0) { value -= p.contradictionPenalty; penaltyReasonCodes.push('CONFIDENCE_EVIDENCE_CONTRADICTION'); }
  if (input.support.inferredEvidenceIds.length > 0 && input.support.observedSupportCount === 0) { value -= p.inferenceDependencePenalty; penaltyReasonCodes.push('CONFIDENCE_SEMANTIC_INFERENCE_DEPENDENCE'); }
  if (input.support.undeterminedEvidenceCount > 0) { value -= p.undeterminedIndependencePenalty; penaltyReasonCodes.push('CONFIDENCE_UNDETERMINED_INDEPENDENCE'); }
  if (input.disagreement.codes.includes('COMPONENT_LABEL_DISAGREEMENT')) { value -= p.componentDisagreementPenalty; penaltyReasonCodes.push('CONFIDENCE_COMPONENT_DISAGREEMENT'); }
  if (input.disagreement.codes.includes('DUPLICATE_ONLY_AGREEMENT')) { value -= p.duplicateOnlyAgreementPenalty; penaltyReasonCodes.push('CONFIDENCE_DUPLICATE_ONLY_AGREEMENT'); }
  if (input.support.supportingEvidenceIds.length === 0 && input.support.hypothesis !== 'INSUFFICIENT_EVIDENCE') { value -= p.weakCoveragePenalty; penaltyReasonCodes.push('CONFIDENCE_WEAK_COVERAGE'); }
  if (input.eligibilityRoute === 'weaker_independent_convergence' || input.eligibilityRoute === 'credible_risk_conflict') { value -= p.unsupportedBoundaryPenalty; penaltyReasonCodes.push('CONFIDENCE_NEAR_BOUNDARY'); }
  let appliedCap: number | null = null;
  if (input.disagreement.fusionOverride && input.support.protectedEvidenceIds.length === 0) appliedCap = p.nonProtectedOverrideCap;
  if (input.support.hypothesis === 'LIKELY_SAFE' && input.support.evidenceStrength !== 'STRONG') appliedCap = Math.min(appliedCap ?? 1, p.likelySafeModerateCap);
  if (appliedCap !== null) value = Math.min(value, appliedCap);
  return { value: Number(Math.max(p.confidenceMinimum, Math.min(p.confidenceMaximum, value)).toFixed(2)), positiveReasonCodes, penaltyReasonCodes, appliedCap };
}

