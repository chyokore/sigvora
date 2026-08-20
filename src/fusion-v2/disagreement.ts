import type { FraudLabel } from '../types.js';
import type { CanonicalEvidenceSet } from './evidence.js';
import type { HypothesisSupportSummary } from './strength.js';

export type DisagreementCode =
  | 'COMPONENT_LABEL_DISAGREEMENT'
  | 'DUPLICATE_ONLY_AGREEMENT'
  | 'FUSION_OVERRIDE'
  | 'SEMANTIC_INFERENCE_DEPENDENCE'
  | 'MATERIAL_EVIDENCE_CONFLICT';

export interface ComponentLabels {
  deterministicLabel?: FraudLabel;
  semanticLabel?: FraudLabel;
}

export interface DisagreementDiagnostics {
  deterministicLabel?: FraudLabel;
  semanticLabel?: FraudLabel;
  componentAgreement: boolean | null;
  fusionOverride: boolean;
  overrideJustified: boolean;
  overrideSupportingEvidenceIds: string[];
  codes: DisagreementCode[];
}

export interface DisplacementContext {
  agreedHypothesisIneligible: boolean;
  selectedHasProtectedEvidence: boolean;
  strongerIndependentAlternative: boolean;
}

export function analyzeDisagreement(set: CanonicalEvidenceSet, selectedLabel: FraudLabel, support: HypothesisSupportSummary, labels: ComponentLabels = {}, hasMaterialConflict = false, displacement: DisplacementContext = { agreedHypothesisIneligible: false, selectedHasProtectedEvidence: false, strongerIndependentAlternative: false }): DisagreementDiagnostics {
  const bothPresent = labels.deterministicLabel !== undefined && labels.semanticLabel !== undefined;
  const componentAgreement = bothPresent ? labels.deterministicLabel === labels.semanticLabel : null;
  const fusionOverride = bothPresent && selectedLabel !== labels.deterministicLabel && selectedLabel !== labels.semanticLabel;
  const duplicateOnlyAgreement = componentAgreement === true && set.events.some((event) => event.claims.some((claim) => claim.kind === 'SEMANTIC_CORROBORATION')) && support.independentSupportCount <= 1;
  const dualAgreementJustified = displacement.agreedHypothesisIneligible || displacement.selectedHasProtectedEvidence || hasMaterialConflict || displacement.strongerIndependentAlternative;
  const overrideJustified = !fusionOverride || (componentAgreement === true
    ? dualAgreementJustified
    : support.protectedEvidenceIds.length > 0 || support.independentSupportCount >= 2 || hasMaterialConflict);
  const codes: DisagreementCode[] = [];
  if (componentAgreement === false) codes.push('COMPONENT_LABEL_DISAGREEMENT');
  if (duplicateOnlyAgreement) codes.push('DUPLICATE_ONLY_AGREEMENT');
  if (fusionOverride) codes.push('FUSION_OVERRIDE');
  if (support.inferredEvidenceIds.length > 0 && support.observedSupportCount === 0) codes.push('SEMANTIC_INFERENCE_DEPENDENCE');
  if (hasMaterialConflict) codes.push('MATERIAL_EVIDENCE_CONFLICT');
  return {
    ...(labels.deterministicLabel ? { deterministicLabel: labels.deterministicLabel } : {}),
    ...(labels.semanticLabel ? { semanticLabel: labels.semanticLabel } : {}),
    componentAgreement,
    fusionOverride,
    overrideJustified,
    overrideSupportingEvidenceIds: fusionOverride && overrideJustified ? [...support.supportingEvidenceIds] : [],
    codes,
  };
}
