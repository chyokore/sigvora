import type { CanonicalEvidenceSet } from './evidence.js';
import type { V2VerdictEligibilityResult, VerdictEligibility } from './eligibility.js';
import { riskLevelAtLeast } from './ladder.js';

export type EvidenceStrength = 'VERY_LOW' | 'LOW' | 'MODERATE' | 'STRONG' | 'VERY_STRONG';
export type V2Hypothesis = 'FRAUD' | 'SUSPICIOUS' | 'LIKELY_SAFE' | 'INSUFFICIENT_EVIDENCE';

export interface HypothesisSupportSummary {
  hypothesis: V2Hypothesis;
  eligible: boolean;
  evidenceStrength: EvidenceStrength;
  supportingEvidenceIds: string[];
  corroboratingEvidenceIds: string[];
  inferredEvidenceIds: string[];
  protectedEvidenceIds: string[];
  legitimacyEvidenceIds: string[];
  uncertaintyIds: string[];
  contradictionIds: string[];
  independentSupportCount: number;
  observedSupportCount: number;
  highReliabilityObservedCount: number;
  undeterminedEvidenceCount: number;
  reasonCodes: string[];
}

const supportFor = (hypothesis: V2Hypothesis, eligibility: V2VerdictEligibilityResult): VerdictEligibility => {
  if (hypothesis === 'FRAUD') return eligibility.fraud;
  if (hypothesis === 'SUSPICIOUS') return eligibility.suspicious;
  if (hypothesis === 'LIKELY_SAFE') return eligibility.likelySafe;
  return eligibility.insufficientEvidence;
};

function strengthFor(hypothesis: V2Hypothesis, eligibility: V2VerdictEligibilityResult, support: VerdictEligibility): EvidenceStrength {
  if (!support.eligible) return 'VERY_LOW';
  if (hypothesis === 'FRAUD') return support.route === 'protected_direct' ? 'VERY_STRONG' : 'STRONG';
  if (hypothesis === 'SUSPICIOUS') {
    return riskLevelAtLeast(eligibility.highestRiskLevel, 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR') ? 'STRONG' : support.route === 'meaningful_evidence' ? 'MODERATE' : 'LOW';
  }
  if (hypothesis === 'LIKELY_SAFE') return eligibility.highestLegitimacyLevel === 'LEGITIMACY_3_VERIFIED_LEGITIMACY' ? 'STRONG' : 'MODERATE';
  return eligibility.highestRiskLevel === 'LEVEL_0_NO_EVIDENCE' && eligibility.highestLegitimacyLevel === 'LEGITIMACY_0_NONE' ? 'MODERATE' : 'LOW';
}

export function buildHypothesisSupport(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult): Record<V2Hypothesis, HypothesisSupportSummary> {
  const byId = new Map(set.events.map((event) => [event.id, event]));
  const hypotheses: V2Hypothesis[] = ['FRAUD', 'SUSPICIOUS', 'LIKELY_SAFE', 'INSUFFICIENT_EVIDENCE'];
  return Object.fromEntries(hypotheses.map((hypothesis) => {
    const support = supportFor(hypothesis, eligibility);
    const supportingEvents = support.supportingEvidenceIds.map((id) => byId.get(id)).filter((event) => event !== undefined);
    const inferredEvidenceIds = supportingEvents.filter((event) => event.provenances.every((item) => item.origin === 'semantic_model')).map((event) => event.id);
    const observedEvents = supportingEvents.filter((event) => event.provenances.some((item) => item.origin !== 'semantic_model'));
    const corroboratingEvidenceIds = supportingEvents.filter((event) => event.claims.some((claim) => claim.kind === 'SEMANTIC_CORROBORATION')).map((event) => event.id);
    const legitimacyEvidenceIds = eligibility.ladder.filter((item) => item.legitimacyLevel === 'LEGITIMACY_2_AFFIRMATIVE_EVIDENCE' || item.legitimacyLevel === 'LEGITIMACY_3_VERIFIED_LEGITIMACY').map((item) => item.evidenceId);
    const contradictionIds = [...new Set(eligibility.conflicts
      .filter((item) => item.compatibility === 'contradicts' || item.compatibility === 'potentially_spoofable')
      .flatMap((item) => [item.riskEvidenceId, item.legitimacyEvidenceId]))];
    const reasonCodes = [support.explanationCode];
    if (inferredEvidenceIds.length > 0) reasonCodes.push('SUPPORT_DEPENDS_ON_SEMANTIC_INFERENCE');
    if (corroboratingEvidenceIds.length > 0) reasonCodes.push('SUPPORT_HAS_CORROBORATION');
    if (contradictionIds.length > 0) reasonCodes.push('SUPPORT_HAS_CONTRADICTION');
    const summary: HypothesisSupportSummary = {
      hypothesis,
      eligible: support.eligible,
      evidenceStrength: strengthFor(hypothesis, eligibility, support),
      supportingEvidenceIds: [...support.supportingEvidenceIds],
      corroboratingEvidenceIds,
      inferredEvidenceIds,
      protectedEvidenceIds: support.supportingEvidenceIds.filter((id) => eligibility.protectedEvidenceIds.includes(id)),
      legitimacyEvidenceIds,
      uncertaintyIds: eligibility.uncertainty.map((item) => item.id),
      contradictionIds,
      independentSupportCount: support.supportingEvidenceIds.filter((id) => eligibility.independentRiskEventIds.includes(id) || legitimacyEvidenceIds.includes(id)).length,
      observedSupportCount: observedEvents.length,
      highReliabilityObservedCount: observedEvents.filter((event) => event.provenances.some((item) => item.origin !== 'semantic_model' && item.reliability === 'high')).length,
      undeterminedEvidenceCount: supportingEvents.filter((event) => event.provenances[0]?.independence === 'undetermined').length,
      reasonCodes,
    };
    return [hypothesis, summary];
  })) as unknown as Record<V2Hypothesis, HypothesisSupportSummary>;
}
