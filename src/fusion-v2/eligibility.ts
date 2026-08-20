import type { CanonicalEvidenceSet } from './evidence.js';
import { analyzeCompatibility, type EvidenceConflict } from './compatibility.js';
import {
  classifyEvidenceLadder,
  highestLegitimacyLevel,
  highestRiskLevel,
  legitimacyLevelAtLeast,
  riskLevelAtLeast,
  type EventLadderClassification,
  type LegitimacyLadderLevel,
  type RiskLadderLevel,
} from './ladder.js';
import { classifyProtectedEvidence, protectedEvidenceIdSet, type ProtectedEvidenceFinding } from './protected.js';
import { evaluateMechanisticConvergence, type MechanisticConvergenceFinding, type MechanismSupportFact } from './mechanisms.js';
import { hasMaterialFraudUncertainty, hasMaterialSafeUncertainty, type EvidenceUncertainty } from './uncertainty.js';

export interface VerdictEligibility {
  eligible: boolean;
  route: string | null;
  supportingEvidenceIds: string[];
  explanationCode: string;
}

export interface V2VerdictEligibilityResult {
  fraud: VerdictEligibility;
  suspicious: VerdictEligibility;
  likelySafe: VerdictEligibility;
  insufficientEvidence: VerdictEligibility;
  highestRiskLevel: RiskLadderLevel;
  highestLegitimacyLevel: LegitimacyLadderLevel;
  protectedEvidenceIds: string[];
  protectedFindings: ProtectedEvidenceFinding[];
  mechanisticConvergence: MechanisticConvergenceFinding[];
  independentRiskEventIds: string[];
  ladder: EventLadderClassification[];
  uncertainty: EvidenceUncertainty[];
  conflicts: EvidenceConflict[];
}

const isRiskKind = (kind: string): boolean => kind === 'OBSERVED_RISK_EVIDENCE' || kind === 'SEMANTIC_INFERENCE';

export function evaluateV2Eligibility(set: CanonicalEvidenceSet, uncertainty: readonly EvidenceUncertainty[] = [], mechanismSupport: readonly MechanismSupportFact[] = []): V2VerdictEligibilityResult {
  const conflicts = analyzeCompatibility(set);
  const recontextualizedIds = new Set(conflicts.filter((item) => item.compatibility === 'recontextualizes').map((item) => item.riskEvidenceId));
  const protectedFindings = classifyProtectedEvidence(set, conflicts);
  const protectedIds = protectedEvidenceIdSet(protectedFindings);
  const ladder = classifyEvidenceLadder(set, protectedIds).map((item) => recontextualizedIds.has(item.evidenceId) ? { ...item, riskLevel: 'LEVEL_0_NO_EVIDENCE' as const, reasonCode: 'RISK_RECONTEXTUALIZED_BY_EXPLICIT_FRAMING' } : item);
  const eventById = new Map(set.events.map((event) => [event.id, event]));
  const independentlyAuthoritative = ladder.filter((item) => {
    const event = eventById.get(item.evidenceId);
    return event !== undefined && isRiskKind(event.primaryKind) && event.provenances[0]?.independence === 'independent' && !recontextualizedIds.has(event.id);
  });
  const strongIndependent = independentlyAuthoritative.filter((item) => riskLevelAtLeast(item.riskLevel, 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR'));
  const observedStrong = strongIndependent.filter((item) => eventById.get(item.evidenceId)?.provenances.some((entry) => entry.origin !== 'semantic_model'));
  const convergence = strongIndependent.length >= 2 && observedStrong.length >= 1;
  const mechanisticConvergence = evaluateMechanisticConvergence(set, mechanismSupport).filter((finding) => {
    if (finding.constituentEvidenceIds.some((id) => recontextualizedIds.has(id))) return false;
    return !conflicts.some((conflict) => finding.constituentEvidenceIds.includes(conflict.riskEvidenceId)
      && (conflict.compatibility === 'contradicts' || conflict.compatibility === 'potentially_spoofable'));
  });
  const hasMechanisticConvergence = mechanisticConvergence.length > 0;
  const directProtected = ladder.find((item) => item.riskLevel === 'LEVEL_5_PROTECTED_DIRECT_RISK' && !recontextualizedIds.has(item.evidenceId));
  const fraudBlockedByUncertainty = hasMaterialFraudUncertainty(uncertainty) && !directProtected;
  const fraudEligible = Boolean(directProtected) || ((convergence || hasMechanisticConvergence) && !fraudBlockedByUncertainty);
  const fraudSupport = directProtected
    ? [directProtected.evidenceId]
    : convergence
      ? strongIndependent.map((item) => item.evidenceId)
      : hasMechanisticConvergence
        ? [...new Set(mechanisticConvergence.flatMap((item) => item.constituentEvidenceIds))]
        : [];

  const materialObserved = ladder.filter((item) => {
    const event = eventById.get(item.evidenceId);
    return event !== undefined && isRiskKind(event.primaryKind) && event.eventAuthoritySeverity !== undefined && !recontextualizedIds.has(event.id);
  });
  const meaningful = materialObserved.filter((item) => riskLevelAtLeast(item.riskLevel, 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const weaker = independentlyAuthoritative.filter((item) => item.riskLevel === 'LEVEL_1_CONTEXTUAL_INDICATION');
  const hasEvidenceConflict = conflicts.some((item) => item.compatibility !== 'recontextualizes');
  const credibleWeakConflict = hasEvidenceConflict && weaker.some((item) => eventById.get(item.evidenceId)?.provenances.some((entry) => entry.origin !== 'semantic_model'));
  const suspiciousEligible = !fraudEligible && (meaningful.length > 0 || weaker.length >= 2 || credibleWeakConflict);
  const suspiciousSupport = meaningful.length ? meaningful.map((item) => item.evidenceId) : weaker.map((item) => item.evidenceId);

  const legitimacyLevel = highestLegitimacyLevel(ladder);
  const affirmativeIds = ladder.filter((item) => legitimacyLevelAtLeast(item.legitimacyLevel, 'LEGITIMACY_2_AFFIRMATIVE_EVIDENCE')).map((item) => item.evidenceId);
  const unresolvedRisk = materialObserved.some((item) => riskLevelAtLeast(item.riskLevel, 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const ladderById = new Map(ladder.map((item) => [item.evidenceId, item]));
  const safeBlockedByConflict = conflicts.some((item) => (item.compatibility === 'contradicts' || item.compatibility === 'potentially_spoofable')
    && riskLevelAtLeast(ladderById.get(item.riskEvidenceId)?.riskLevel ?? 'LEVEL_0_NO_EVIDENCE', 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const safeEligible = affirmativeIds.length > 0 && !unresolvedRisk && protectedIds.size === 0 && !hasMaterialSafeUncertainty(uncertainty) && !safeBlockedByConflict;
  const insufficientEligible = !fraudEligible && !suspiciousEligible && !safeEligible;

  return {
    fraud: {
      eligible: fraudEligible,
      route: directProtected ? 'protected_direct' : convergence && !fraudBlockedByUncertainty ? 'independent_convergence' : hasMechanisticConvergence && !fraudBlockedByUncertainty ? 'mechanistic_convergence' : null,
      supportingEvidenceIds: fraudSupport,
      explanationCode: directProtected ? 'FRAUD_ELIGIBLE_PROTECTED_DIRECT' : convergence && !fraudBlockedByUncertainty ? 'FRAUD_ELIGIBLE_INDEPENDENT_CONVERGENCE' : hasMechanisticConvergence && !fraudBlockedByUncertainty ? 'FRAUD_ELIGIBLE_MECHANISTIC_CONVERGENCE' : fraudBlockedByUncertainty ? 'FRAUD_ESCALATION_RESTRICTED_BY_MATERIAL_UNCERTAINTY' : 'FRAUD_NOT_ELIGIBLE',
    },
    suspicious: {
      eligible: suspiciousEligible,
      route: meaningful.length ? 'meaningful_evidence' : weaker.length >= 2 ? 'weaker_independent_convergence' : credibleWeakConflict ? 'credible_risk_conflict' : null,
      supportingEvidenceIds: suspiciousEligible ? suspiciousSupport : [],
      explanationCode: suspiciousEligible ? 'SUSPICIOUS_ELIGIBLE_CREDIBLE_RISK' : 'SUSPICIOUS_NOT_ELIGIBLE',
    },
    likelySafe: {
      eligible: safeEligible,
      route: safeEligible ? 'affirmative_legitimacy' : null,
      supportingEvidenceIds: safeEligible ? affirmativeIds : [],
      explanationCode: safeEligible ? 'LIKELY_SAFE_ELIGIBLE_AFFIRMATIVE_LEGITIMACY' : affirmativeIds.length === 0 ? 'LIKELY_SAFE_REQUIRES_AFFIRMATIVE_LEGITIMACY' : hasMaterialSafeUncertainty(uncertainty) ? 'LIKELY_SAFE_BLOCKED_BY_MATERIAL_UNCERTAINTY' : 'LIKELY_SAFE_BLOCKED_BY_RISK_OR_CONFLICT',
    },
    insufficientEvidence: {
      eligible: insufficientEligible,
      route: insufficientEligible ? 'no_eligible_risk_or_legitimacy_verdict' : null,
      supportingEvidenceIds: [],
      explanationCode: insufficientEligible ? 'INSUFFICIENT_EVIDENCE_ELIGIBLE' : 'INSUFFICIENT_EVIDENCE_NOT_ELIGIBLE',
    },
    highestRiskLevel: highestRiskLevel(ladder, convergence || hasMechanisticConvergence),
    highestLegitimacyLevel: legitimacyLevel,
    protectedEvidenceIds: [...protectedIds],
    protectedFindings,
    mechanisticConvergence,
    independentRiskEventIds: independentlyAuthoritative.map((item) => item.evidenceId),
    ladder,
    uncertainty: uncertainty.map((item) => ({ ...item, relatedEvidenceIds: [...item.relatedEvidenceIds] })),
    conflicts,
  };
}
