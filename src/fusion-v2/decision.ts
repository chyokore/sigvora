import type { FraudLabel } from '../types.js';
import { calculateConfidenceV2 } from './confidence-v2.js';
import { analyzeDisagreement, type ComponentLabels, type DisagreementDiagnostics } from './disagreement.js';
import type { CanonicalEvidenceSet } from './evidence.js';
import { riskLevelAtLeast } from './ladder.js';
import type { V2VerdictEligibilityResult, VerdictEligibility } from './eligibility.js';
import { buildHypothesisSupport, type EvidenceStrength, type HypothesisSupportSummary, type V2Hypothesis } from './strength.js';

export interface FinalV2DecisionDiagnostics extends DisagreementDiagnostics {
  semanticConfidence?: number;
  semanticConfidenceRole: 'diagnostic_only';
  componentHypothesisDisplacement?: {
    occurred: true;
    agreedLabel: FraudLabel;
    selectedLabel: FraudLabel;
    cause: 'HARD_ELIGIBILITY_FAILURE' | 'PROTECTED_ALTERNATIVE' | 'MATERIAL_CONTRADICTION' | 'STRONGER_INDEPENDENT_SUPPORT';
    eligibilityFailureCodes: string[];
    supportingEvidenceIds: string[];
  };
}

export interface FinalV2Decision {
  label: FraudLabel;
  confidence: number;
  evidenceStrength: EvidenceStrength;
  eligibilityRoute: string | null;
  supportingEvidenceIds: string[];
  protectedEvidenceIds: string[];
  legitimacyEvidenceIds: string[];
  uncertaintyIds: string[];
  contradictionIds: string[];
  reviewRecommended: boolean;
  reviewReasonCodes: string[];
  reasonCodes: string[];
  diagnostics: FinalV2DecisionDiagnostics;
}

export interface FinalV2DecisionInput extends ComponentLabels {
  semanticConfidence?: number;
}

export class UnsupportedFusionOverrideError extends Error {
  readonly code = 'UNSUPPORTED_FUSION_OVERRIDE';
  constructor(readonly selectedLabel: FraudLabel) {
    super(`Fusion V2 override to ${selectedLabel} lacks independent evidence justification`);
    this.name = 'UnsupportedFusionOverrideError';
  }
}

const hypothesisForLabel: Readonly<Record<FraudLabel, V2Hypothesis>> = {
  fraud: 'FRAUD',
  suspicious: 'SUSPICIOUS',
  likely_safe: 'LIKELY_SAFE',
  insufficient_evidence: 'INSUFFICIENT_EVIDENCE',
};

const eligibilityForLabel = (eligibility: V2VerdictEligibilityResult, label: FraudLabel): VerdictEligibility => {
  if (label === 'fraud') return eligibility.fraud;
  if (label === 'suspicious') return eligibility.suspicious;
  if (label === 'likely_safe') return eligibility.likelySafe;
  return eligibility.insufficientEvidence;
};

function selectEligibleLabel(eligibility: V2VerdictEligibilityResult): FraudLabel {
  if (eligibility.fraud.eligible) return 'fraud';
  if (eligibility.suspicious.eligible) return 'suspicious';
  if (eligibility.likelySafe.eligible) return 'likely_safe';
  if (eligibility.insufficientEvidence.eligible) return 'insufficient_evidence';
  throw new Error('Fusion V2 eligibility contains no selectable verdict');
}

function hasResolvedNonOperativeContext(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult): boolean {
  const qualifying = set.events.some((event) => event.claims.some((claim) => {
    const trustedExplicit = claim.provenance.origin !== 'semantic_model' && claim.provenance.explicitness === 'explicit' && claim.provenance.reliability !== 'low';
    if (!trustedExplicit) return false;
    if (claim.kind === 'RISK_REDUCING_CONTEXT' && claim.identity.family === 'educational_context') return true;
    if (claim.kind === 'RISK_REDUCING_CONTEXT' && claim.identity.family === 'quoted_example') return /fiction|example|illustrat|non[- ]operative|hypothetical/.test(`${claim.claim} ${claim.evidenceExcerpt ?? ''}`.toLowerCase());
    return claim.kind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' && ['no_secret_request', 'no_upfront_payment'].includes(claim.identity.family);
  }));
  if (!qualifying) return false;
  const materialRisk = eligibility.ladder.some((item) => riskLevelAtLeast(item.riskLevel, 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const materialUncertainty = eligibility.uncertainty.some((item) => item.materiality !== 'low' || item.affectsFraudEscalation || item.affectsSafeEligibility);
  const materialConflict = eligibility.conflicts.some((item) => item.compatibility !== 'recontextualizes');
  const semanticDependence = set.events.some((event) => event.claims.some((claim) => claim.kind === 'SEMANTIC_INFERENCE'));
  return !materialRisk && eligibility.protectedEvidenceIds.length === 0 && eligibility.mechanisticConvergence.length === 0
    && eligibility.fraud.route !== 'independent_convergence' && !materialUncertainty && !materialConflict && !semanticDependence;
}

function reviewReasons(set: CanonicalEvidenceSet, support: HypothesisSupportSummary, diagnostics: DisagreementDiagnostics, eligibility: V2VerdictEligibilityResult): string[] {
  const reasons: string[] = [];
  const protectedDirect = support.protectedEvidenceIds.length > 0;
  if (eligibility.uncertainty.some((item) => item.materiality === 'high' || (!protectedDirect && item.materiality === 'medium'))) reasons.push('REVIEW_MATERIAL_UNCERTAINTY');
  if (support.inferredEvidenceIds.length > 0 && support.observedSupportCount === 0) reasons.push('REVIEW_SEMANTIC_INFERENCE_DEPENDENCE');
  if (support.contradictionIds.length > 0) reasons.push('REVIEW_EVIDENCE_CONFLICT');
  if (diagnostics.codes.includes('COMPONENT_LABEL_DISAGREEMENT')) reasons.push('REVIEW_COMPONENT_DISAGREEMENT');
  if (diagnostics.fusionOverride) reasons.push('REVIEW_FUSION_OVERRIDE');
  if (support.hypothesis === 'SUSPICIOUS' && support.evidenceStrength === 'STRONG') reasons.push('REVIEW_STRONG_INCOMPLETE_FRAUD_MECHANISM');
  if (support.hypothesis === 'INSUFFICIENT_EVIDENCE' && set.events.some((event) => ['credential_request', 'wallet_approval', 'irreversible_payment', 'advance_payment', 'job_payment', 'remote_access'].includes(event.identity.family))) reasons.push('REVIEW_HIGH_IMPACT_INCOMPLETE_EVIDENCE');
  if ((support.evidenceStrength === 'LOW' || support.evidenceStrength === 'VERY_LOW') && !hasResolvedNonOperativeContext(set, eligibility)) reasons.push('REVIEW_WEAK_EVIDENCE');
  return [...new Set(reasons)];
}

export function selectFinalV2Decision(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult, input: FinalV2DecisionInput = {}): FinalV2Decision {
  const supports = buildHypothesisSupport(set, eligibility);
  const label = selectEligibleLabel(eligibility);
  if (!eligibilityForLabel(eligibility, label).eligible) throw new Error('Selected Fusion V2 verdict is not eligible');
  const hypothesis = hypothesisForLabel[label];
  const support = supports[hypothesis];
  const hasMaterialConflict = eligibility.conflicts.some((item) => item.compatibility === 'contradicts' || item.compatibility === 'potentially_spoofable');
  const agreedComponentLabel = input.deterministicLabel !== undefined && input.deterministicLabel === input.semanticLabel ? input.deterministicLabel : undefined;
  const agreedEligibility = agreedComponentLabel ? eligibilityForLabel(eligibility, agreedComponentLabel) : undefined;
  const diagnostics = analyzeDisagreement(set, label, support, input, hasMaterialConflict, {
    agreedHypothesisIneligible: agreedEligibility?.eligible === false,
    selectedHasProtectedEvidence: support.protectedEvidenceIds.length > 0,
    strongerIndependentAlternative: support.independentSupportCount >= 2,
  });
  if (diagnostics.fusionOverride && !diagnostics.overrideJustified) throw new UnsupportedFusionOverrideError(label);
  const selectedEligibility = eligibilityForLabel(eligibility, label);
  const confidence = calculateConfidenceV2({ support, uncertainty: eligibility.uncertainty, disagreement: diagnostics, eligibilityRoute: selectedEligibility.route });
  const reviewReasonCodes = reviewReasons(set, support, diagnostics, eligibility);
  const displacement = diagnostics.fusionOverride && agreedComponentLabel ? {
    occurred: true as const,
    agreedLabel: agreedComponentLabel,
    selectedLabel: label,
    cause: (agreedEligibility?.eligible === false ? 'HARD_ELIGIBILITY_FAILURE' : support.protectedEvidenceIds.length > 0 ? 'PROTECTED_ALTERNATIVE' : hasMaterialConflict ? 'MATERIAL_CONTRADICTION' : 'STRONGER_INDEPENDENT_SUPPORT') as 'HARD_ELIGIBILITY_FAILURE' | 'PROTECTED_ALTERNATIVE' | 'MATERIAL_CONTRADICTION' | 'STRONGER_INDEPENDENT_SUPPORT',
    eligibilityFailureCodes: agreedEligibility?.eligible === false ? [agreedEligibility.explanationCode] : [],
    supportingEvidenceIds: [...support.supportingEvidenceIds],
  } : undefined;
  return {
    label,
    confidence: confidence.value,
    evidenceStrength: support.evidenceStrength,
    eligibilityRoute: selectedEligibility.route,
    supportingEvidenceIds: [...support.supportingEvidenceIds],
    protectedEvidenceIds: [...support.protectedEvidenceIds],
    legitimacyEvidenceIds: [...support.legitimacyEvidenceIds],
    uncertaintyIds: [...support.uncertaintyIds],
    contradictionIds: [...support.contradictionIds],
    reviewRecommended: reviewReasonCodes.length > 0,
    reviewReasonCodes,
    reasonCodes: [...new Set([...support.reasonCodes, ...diagnostics.codes, ...confidence.positiveReasonCodes, ...confidence.penaltyReasonCodes])],
    diagnostics: {
      ...diagnostics,
      ...(input.semanticConfidence === undefined ? {} : { semanticConfidence: input.semanticConfidence }),
      semanticConfidenceRole: 'diagnostic_only',
      ...(displacement ? { componentHypothesisDisplacement: displacement } : {}),
    },
  };
}
