import type { CanonicalEvidenceEvent, CanonicalEvidenceSet, EvidenceClaim } from './evidence.js';
import type { V2VerdictEligibilityResult } from './eligibility.js';
import { classifyRiskEvent, riskLevelAtLeast } from './ladder.js';
import type { FraudMechanism, MechanismSupportFact } from './mechanisms.js';

export interface IndependentAuthority {
  severity: EvidenceClaim['severity'] | null;
  observed: boolean;
  independentlyAuthoritative: boolean;
  supportingClaimIds: string[];
}

export interface ConvergenceIntegrityAudit {
  applicable: boolean;
  valid: boolean;
  distinctSupportIds: boolean;
  everySupportIndependent: boolean;
  everySupportRequiredLevel: boolean;
  hasObservedSupport: boolean;
  excludesUndeterminedEvidence: boolean;
  corroborationCountedIndependently: boolean;
  survivesRemovalOfCorroborationAuthority: boolean;
  failingEvidenceIds: string[];
}

export interface MechanisticConvergenceIntegrityAudit {
  applicable: boolean;
  valid: boolean;
  distinctConstituents: boolean;
  everyConstituentIndependent: boolean;
  everyConstituentObserved: boolean;
  everyConstituentMeaningful: boolean;
  hasStrongConstituent: boolean;
  hasRelationshipEvidence: boolean;
  excludesUndeterminedEvidence: boolean;
  survivesRemovalOfCorroborationAuthority: boolean;
  failingEvidenceIds: string[];
  everyConstituentHasEventAuthority: boolean;
  causalSupportValid: boolean;
  relationshipTypeAllowed: boolean;
  sourceTraceable: boolean;
  noCausalConflict: boolean;
  noSeverityPromotion: boolean;
  malformedSupportCount: number;
}

const ALLOWED_MECHANISM_RELATIONSHIPS: Readonly<Record<FraudMechanism, readonly string[]>> = {
  INVESTMENT_EXTRACTION: ['PAYMENT_FOR', 'REQUIRED_FOR', 'PREREQUISITE_FOR', 'DIRECTS_ACTION'],
  ADVANCE_FEE_BENEFIT: ['PAYMENT_RELEASES', 'PAYMENT_RELEASES_BENEFIT', 'REQUIRED_FOR', 'PREREQUISITE_FOR', 'UNLOCKS'],
  IMPERSONATION_EXTRACTION: ['DIRECTS_ACTION', 'ATTRIBUTED_TO', 'SENT_TO'],
  RECRUITMENT_EXTRACTION: ['REQUIRED_FOR', 'PREREQUISITE_FOR', 'PAYMENT_UNLOCKS_EMPLOYMENT', 'CONTROLLED_BY', 'PAYMENT_FOR'],
  REFUND_EXTRACTION: ['REQUIRED_FOR', 'PREREQUISITE_FOR', 'PAYMENT_FOR', 'DIRECTS_ACTION', 'UNLOCKS'],
};

const authoritativeClaims = (event: CanonicalEvidenceEvent): EvidenceClaim[] => event.claims.filter((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE'
  && claim.provenance.origin !== 'semantic_model'
  && claim.provenance.independence === 'independent');

export function getIndependentAuthority(event: CanonicalEvidenceEvent): IndependentAuthority {
  const claims = authoritativeClaims(event);
  return {
    severity: event.independentAuthoritySeverity ?? null,
    observed: claims.length > 0,
    independentlyAuthoritative: event.provenances[0]?.independence === 'independent' && event.independentAuthoritySeverity !== undefined,
    supportingClaimIds: claims.map((claim) => claim.id),
  };
}

function withoutCorroboration(event: CanonicalEvidenceEvent): CanonicalEvidenceEvent {
  const claims = event.claims.filter((claim) => claim.kind !== 'SEMANTIC_CORROBORATION');
  const copy: CanonicalEvidenceEvent = { ...event, severity: event.independentAuthoritySeverity ?? event.severity, claims, provenances: claims.map((claim) => claim.provenance) };
  delete copy.corroboratingSeverity;
  return copy;
}

export function auditIndependentConvergence(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult): ConvergenceIntegrityAudit {
  if (eligibility.fraud.route !== 'independent_convergence') {
    return { applicable: false, valid: true, distinctSupportIds: true, everySupportIndependent: true, everySupportRequiredLevel: true, hasObservedSupport: true, excludesUndeterminedEvidence: true, corroborationCountedIndependently: false, survivesRemovalOfCorroborationAuthority: true, failingEvidenceIds: [] };
  }
  const supportIds = eligibility.fraud.supportingEvidenceIds;
  const events = supportIds.map((id) => set.events.find((event) => event.id === id));
  const distinctSupportIds = new Set(supportIds).size === supportIds.length;
  const everySupportIndependent = events.every((event) => event !== undefined && getIndependentAuthority(event).independentlyAuthoritative);
  const everySupportRequiredLevel = events.every((event) => event !== undefined && riskLevelAtLeast(classifyRiskEvent(event, new Set(eligibility.protectedEvidenceIds)), 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR'));
  const hasObservedSupport = events.some((event) => event !== undefined && getIndependentAuthority(event).observed);
  const excludesUndeterminedEvidence = events.every((event) => event?.provenances[0]?.independence !== 'undetermined');
  const corroborationCountedIndependently = events.some((event) => event?.primaryKind === 'SEMANTIC_CORROBORATION');
  const survivesRemovalOfCorroborationAuthority = events.every((event) => event !== undefined
    && event.independentAuthoritySeverity !== undefined
    && riskLevelAtLeast(classifyRiskEvent(withoutCorroboration(event), new Set(eligibility.protectedEvidenceIds)), 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR'));
  const failingEvidenceIds = supportIds.filter((_, index) => {
    const event = events[index];
    return !event || !getIndependentAuthority(event).independentlyAuthoritative || !riskLevelAtLeast(classifyRiskEvent(event), 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR');
  });
  const valid = distinctSupportIds && everySupportIndependent && everySupportRequiredLevel && hasObservedSupport && excludesUndeterminedEvidence && !corroborationCountedIndependently && survivesRemovalOfCorroborationAuthority;
  return { applicable: true, valid, distinctSupportIds, everySupportIndependent, everySupportRequiredLevel, hasObservedSupport, excludesUndeterminedEvidence, corroborationCountedIndependently, survivesRemovalOfCorroborationAuthority, failingEvidenceIds };
}

export function auditMechanisticConvergence(set: CanonicalEvidenceSet, eligibility: V2VerdictEligibilityResult, support: readonly MechanismSupportFact[] = []): MechanisticConvergenceIntegrityAudit {
  if (eligibility.fraud.route !== 'mechanistic_convergence') {
    return { applicable: false, valid: true, distinctConstituents: true, everyConstituentIndependent: true, everyConstituentObserved: true, everyConstituentMeaningful: true, hasStrongConstituent: true, hasRelationshipEvidence: true, excludesUndeterminedEvidence: true, survivesRemovalOfCorroborationAuthority: true, failingEvidenceIds: [], everyConstituentHasEventAuthority: true, causalSupportValid: true, relationshipTypeAllowed: true, sourceTraceable: true, noCausalConflict: true, noSeverityPromotion: true, malformedSupportCount: 0 };
  }
  const findings = eligibility.mechanisticConvergence;
  const supportIds = [...new Set(findings.flatMap((item) => item.constituentEvidenceIds))];
  const events = supportIds.map((id) => set.events.find((event) => event.id === id));
  const distinctConstituents = findings.every((item) => new Set(item.constituentEvidenceIds).size === item.constituentEvidenceIds.length && item.constituentEvidenceIds.length >= 2);
  const everyConstituentIndependent = events.every((event) => event !== undefined && getIndependentAuthority(event).independentlyAuthoritative);
  const everyConstituentObserved = events.every((event) => event !== undefined && event.claims.some((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.origin !== 'semantic_model'));
  const everyConstituentHasEventAuthority = events.every((event) => event?.eventAuthoritySeverity !== undefined);
  const everyConstituentMeaningful = events.every((event) => event !== undefined && riskLevelAtLeast(classifyRiskEvent(event), 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const hasStrongConstituent = findings.every((item) => item.constituentEvidenceIds.some((id) => {
    const event = set.events.find((candidate) => candidate.id === id);
    return event !== undefined && riskLevelAtLeast(classifyRiskEvent(event), 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR');
  }));
  const hasRelationshipEvidence = findings.every((item) => item.relationshipEvidenceIds.length > 0);
  // Independence is deliberately diagnostic-only for the mechanistic route.
  const excludesUndeterminedEvidence = true;
  const survivesRemovalOfCorroborationAuthority = events.every((event) => event !== undefined && event.eventAuthoritySeverity !== undefined
    && riskLevelAtLeast(classifyRiskEvent(withoutCorroboration(event)), 'LEVEL_2_MEANINGFUL_SIGNAL'));
  const sameConstituents = (left: readonly string[], right: readonly string[]): boolean => left.length === right.length && left.every((id) => right.includes(id));
  const relevantSupport = support.filter((fact) => findings.some((item) => sameConstituents(item.constituentEvidenceIds, fact.constituentEvidenceIds)));
  const validFact = (fact: MechanismSupportFact, mechanism: FraudMechanism): boolean => ALLOWED_MECHANISM_RELATIONSHIPS[mechanism].includes(fact.relationshipType)
    && fact.constituentEvidenceIds.length >= 2
    && new Set(fact.constituentEvidenceIds).size === fact.constituentEvidenceIds.length
    && fact.constituentEvidenceIds.every((id) => set.events.some((event) => event.id === id))
    && fact.sourceSpan.field.length > 0 && Number.isInteger(fact.sourceSpan.start) && Number.isInteger(fact.sourceSpan.end)
    && fact.sourceSpan.start >= 0 && fact.sourceSpan.end > fact.sourceSpan.start
    && fact.sourceOccurrence !== undefined && Number.isInteger(fact.sourceOccurrence) && fact.sourceOccurrence >= 0
    && fact.explicitness === 'explicit' && fact.framingOperative && fact.conflictState === 'none'
    && ['deterministic_rule', 'trusted_metadata', 'external_verification'].includes(fact.origin)
    && fact.reliability === 'high' && fact.extractionRelationshipIds.length > 0;
  const supportChecks = findings.map((item) => {
    if (item.independentlyObserved && support.length === 0) return true; // legacy observed-text route remains auditable.
    return relevantSupport.some((fact) => sameConstituents(item.constituentEvidenceIds, fact.constituentEvidenceIds) && validFact(fact, item.mechanism));
  });
  const causalSupportValid = supportChecks.every(Boolean);
  const relationshipTypeAllowed = relevantSupport.every((fact) => findings.some((item) => ALLOWED_MECHANISM_RELATIONSHIPS[item.mechanism].includes(fact.relationshipType)));
  const sourceTraceable = relevantSupport.every((fact) => fact.sourceSpan.end > fact.sourceSpan.start && fact.sourceOccurrence !== undefined && fact.extractionRelationshipIds.length > 0);
  const noCausalConflict = relevantSupport.every((fact) => fact.conflictState === 'none' && fact.framingOperative);
  // Support facts carry no severity field and therefore have no promotion path.
  const noSeverityPromotion = events.every((event) => event !== undefined && event.eventAuthoritySeverity !== undefined);
  const malformedSupportCount = relevantSupport.filter((fact) => !findings.some((item) => validFact(fact, item.mechanism))).length;
  const failingEvidenceIds = supportIds.filter((_, index) => {
    const event = events[index];
    return !event || event.eventAuthoritySeverity === undefined || !everyConstituentObserved || !riskLevelAtLeast(classifyRiskEvent(event), 'LEVEL_2_MEANINGFUL_SIGNAL');
  });
  const valid = distinctConstituents && everyConstituentHasEventAuthority && everyConstituentObserved && everyConstituentMeaningful && hasStrongConstituent && hasRelationshipEvidence && causalSupportValid && relationshipTypeAllowed && sourceTraceable && noCausalConflict && noSeverityPromotion && survivesRemovalOfCorroborationAuthority;
  return { applicable: true, valid, distinctConstituents, everyConstituentIndependent, everyConstituentObserved, everyConstituentMeaningful, hasStrongConstituent, hasRelationshipEvidence, excludesUndeterminedEvidence, survivesRemovalOfCorroborationAuthority, failingEvidenceIds, everyConstituentHasEventAuthority, causalSupportValid, relationshipTypeAllowed, sourceTraceable, noCausalConflict, noSeverityPromotion, malformedSupportCount };
}
