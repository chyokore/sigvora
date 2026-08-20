import type { CanonicalEvidenceEvent, CanonicalEvidenceSet, EvidenceProvenance } from './evidence.js';

export type RiskLadderLevel =
  | 'LEVEL_0_NO_EVIDENCE'
  | 'LEVEL_1_CONTEXTUAL_INDICATION'
  | 'LEVEL_2_MEANINGFUL_SIGNAL'
  | 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR'
  | 'LEVEL_4_INDEPENDENT_CONVERGENCE'
  | 'LEVEL_5_PROTECTED_DIRECT_RISK';

export type LegitimacyLadderLevel =
  | 'LEGITIMACY_0_NONE'
  | 'LEGITIMACY_1_WEAK_CONTEXT'
  | 'LEGITIMACY_2_AFFIRMATIVE_EVIDENCE'
  | 'LEGITIMACY_3_VERIFIED_LEGITIMACY';

export interface EventLadderClassification {
  evidenceId: string;
  riskLevel: RiskLadderLevel;
  legitimacyLevel: LegitimacyLadderLevel;
  reasonCode: string;
}

const riskRank: Readonly<Record<RiskLadderLevel, number>> = {
  LEVEL_0_NO_EVIDENCE: 0,
  LEVEL_1_CONTEXTUAL_INDICATION: 1,
  LEVEL_2_MEANINGFUL_SIGNAL: 2,
  LEVEL_3_STRONG_OBSERVED_BEHAVIOR: 3,
  LEVEL_4_INDEPENDENT_CONVERGENCE: 4,
  LEVEL_5_PROTECTED_DIRECT_RISK: 5,
};

const legitimacyRank: Readonly<Record<LegitimacyLadderLevel, number>> = {
  LEGITIMACY_0_NONE: 0,
  LEGITIMACY_1_WEAK_CONTEXT: 1,
  LEGITIMACY_2_AFFIRMATIVE_EVIDENCE: 2,
  LEGITIMACY_3_VERIFIED_LEGITIMACY: 3,
};

const observed = (provenances: readonly EvidenceProvenance[]): boolean => provenances.some((item) => item.origin === 'deterministic_rule' || item.origin === 'trusted_metadata' || item.origin === 'external_verification');
const verified = (provenances: readonly EvidenceProvenance[]): boolean => provenances.some((item) => (item.origin === 'trusted_metadata' || item.origin === 'external_verification') && item.reliability === 'high');
const explicit = (event: CanonicalEvidenceEvent): boolean => event.provenances.some((item) => item.explicitness === 'explicit');

export function classifyRiskEvent(event: CanonicalEvidenceEvent, protectedEvidenceIds: ReadonlySet<string> = new Set()): RiskLadderLevel {
  if (event.primaryKind !== 'OBSERVED_RISK_EVIDENCE' && event.primaryKind !== 'SEMANTIC_INFERENCE') return 'LEVEL_0_NO_EVIDENCE';
  const isObserved = observed(event.provenances);
  if (protectedEvidenceIds.has(event.id) && isObserved && explicit(event)) return 'LEVEL_5_PROTECTED_DIRECT_RISK';
  if (!isObserved) {
    if (event.severity === 'low' || event.provenances.every((item) => item.explicitness === 'inferred')) return 'LEVEL_1_CONTEXTUAL_INDICATION';
    return 'LEVEL_2_MEANINGFUL_SIGNAL';
  }
  const authoritySeverity = event.eventAuthoritySeverity ?? event.observedSeverity;
  if (authoritySeverity === 'high' && explicit(event)) return 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR';
  if (authoritySeverity === 'medium') return 'LEVEL_2_MEANINGFUL_SIGNAL';
  return 'LEVEL_1_CONTEXTUAL_INDICATION';
}

export function classifyLegitimacyEvent(event: CanonicalEvidenceEvent): LegitimacyLadderLevel {
  if (event.primaryKind === 'RISK_REDUCING_CONTEXT') return 'LEGITIMACY_1_WEAK_CONTEXT';
  if (event.primaryKind !== 'AFFIRMATIVE_LEGITIMACY_EVIDENCE') return 'LEGITIMACY_0_NONE';
  if (verified(event.provenances)) return 'LEGITIMACY_3_VERIFIED_LEGITIMACY';
  const sufficientlyGrounded = event.provenances.some((item) => item.explicitness === 'explicit' && item.reliability !== 'low');
  return sufficientlyGrounded ? 'LEGITIMACY_2_AFFIRMATIVE_EVIDENCE' : 'LEGITIMACY_1_WEAK_CONTEXT';
}

export function classifyEvidenceLadder(set: CanonicalEvidenceSet, protectedEvidenceIds: ReadonlySet<string> = new Set()): EventLadderClassification[] {
  return set.events.map((event) => {
    const riskLevel = classifyRiskEvent(event, protectedEvidenceIds);
    const legitimacyLevel = classifyLegitimacyEvent(event);
    return {
      evidenceId: event.id,
      riskLevel,
      legitimacyLevel,
      reasonCode: riskRank[riskLevel] > 0 ? `RISK_LADDER_${riskRank[riskLevel]}` : `LEGITIMACY_LADDER_${legitimacyRank[legitimacyLevel]}`,
    };
  });
}

export function highestRiskLevel(classifications: readonly EventLadderClassification[], converged: boolean): RiskLadderLevel {
  const highest = classifications.reduce<RiskLadderLevel>((current, item) => riskRank[item.riskLevel] > riskRank[current] ? item.riskLevel : current, 'LEVEL_0_NO_EVIDENCE');
  return converged && riskRank[highest] < 5 ? 'LEVEL_4_INDEPENDENT_CONVERGENCE' : highest;
}

export function highestLegitimacyLevel(classifications: readonly EventLadderClassification[]): LegitimacyLadderLevel {
  return classifications.reduce<LegitimacyLadderLevel>((current, item) => legitimacyRank[item.legitimacyLevel] > legitimacyRank[current] ? item.legitimacyLevel : current, 'LEGITIMACY_0_NONE');
}

export const riskLevelAtLeast = (level: RiskLadderLevel, minimum: RiskLadderLevel): boolean => riskRank[level] >= riskRank[minimum];
export const legitimacyLevelAtLeast = (level: LegitimacyLadderLevel, minimum: LegitimacyLadderLevel): boolean => legitimacyRank[level] >= legitimacyRank[minimum];
