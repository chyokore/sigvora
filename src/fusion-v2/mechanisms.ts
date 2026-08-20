import { getIndependentAuthority } from './authority.js';
import type { CanonicalEvidenceEvent, CanonicalEvidenceSet } from './evidence.js';
import { classifyRiskEvent, riskLevelAtLeast } from './ladder.js';

export type FraudMechanism =
  | 'INVESTMENT_EXTRACTION'
  | 'ADVANCE_FEE_BENEFIT'
  | 'IMPERSONATION_EXTRACTION'
  | 'RECRUITMENT_EXTRACTION'
  | 'REFUND_EXTRACTION';

export interface MechanisticConvergenceFinding {
  mechanism: FraudMechanism;
  constituentEvidenceIds: string[];
  relationshipEvidenceIds: string[];
  independentlyObserved: boolean;
  observedConstituents?: true;
  survivesCorroborationRemoval: true;
  reasonCode: string;
}

export interface MechanismSupportFact {
  relationshipType: string;
  constituentEvidenceIds: string[];
  sourceSpan: { field: string; start: number; end: number };
  sourceOccurrence?: number;
  explicitness: 'explicit' | 'strongly_implied' | 'inferred';
  framingOperative: boolean;
  conflictState: 'none' | 'conflicted';
  origin: 'deterministic_rule' | 'trusted_metadata' | 'external_verification';
  reliability: 'low' | 'medium' | 'high';
  extractionRelationshipIds: string[];
}

export interface MechanismDefinition {
  mechanism: FraudMechanism;
  reasonCode: string;
  find(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[];
}

const textOf = (event: CanonicalEvidenceEvent): string => event.claims
  .filter((claim) => claim.provenance.origin !== 'semantic_model')
  .map((claim) => `${claim.claim} ${claim.evidenceExcerpt ?? ''} ${claim.identity.action ?? ''} ${claim.identity.target ?? ''} ${claim.identity.mechanism ?? ''} ${claim.identity.actorRole ?? ''}`)
  .join(' ')
  .toLowerCase();

const observedEvent = (event: CanonicalEvidenceEvent): boolean => event.eventAuthoritySeverity !== undefined
  && event.claims.some((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.origin !== 'semantic_model' && claim.provenance.explicitness === 'explicit');

const eligibleEvents = (set: CanonicalEvidenceSet): CanonicalEvidenceEvent[] => set.events.filter(observedEvent);
const levelAtLeast = (event: CanonicalEvidenceEvent, level: 'LEVEL_2_MEANINGFUL_SIGNAL' | 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR'): boolean => riskLevelAtLeast(classifyRiskEvent(event), level);
const sameSource = (left: CanonicalEvidenceEvent, right: CanonicalEvidenceEvent): boolean => left.identity.source.field === right.identity.source.field
  && left.identity.source.location !== undefined
  && left.identity.source.location === right.identity.source.location;
const relationshipClaims = (...events: CanonicalEvidenceEvent[]): string[] => [...new Set(events.flatMap((event) => event.claims
  .filter((claim) => claim.provenance.origin !== 'semantic_model')
  .map((claim) => claim.id)))];

function finding(mechanism: FraudMechanism, reasonCode: string, events: CanonicalEvidenceEvent[]): MechanisticConvergenceFinding {
  return {
    mechanism,
    constituentEvidenceIds: events.map((event) => event.id),
    relationshipEvidenceIds: relationshipClaims(...events),
    independentlyObserved: events.every((event) => getIndependentAuthority(event).independentlyAuthoritative),
    observedConstituents: true,
    survivesCorroborationRemoval: true,
    reasonCode,
  };
}

function pairs(set: CanonicalEvidenceSet, firstFamilies: readonly string[], secondFamilies: readonly string[]): Array<[CanonicalEvidenceEvent, CanonicalEvidenceEvent]> {
  const events = eligibleEvents(set);
  return events.flatMap((left) => firstFamilies.includes(left.identity.family)
    ? events.filter((right) => right.id !== left.id && secondFamilies.includes(right.identity.family)).map((right) => [left, right] as [CanonicalEvidenceEvent, CanonicalEvidenceEvent])
    : []);
}

function investmentFindings(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[] {
  return pairs(set, ['unrealistic_return'], ['investment_pressure', 'irreversible_payment', 'advance_payment', 'secrecy_request'])
    .filter(([promise, action]) => levelAtLeast(promise, 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR') && levelAtLeast(action, 'LEVEL_2_MEANINGFUL_SIGNAL'))
    .filter(([promise, action]) => {
      if (!sameSource(promise, action)) return false;
      const text = textOf(action);
      if (action.identity.family === 'investment_pressure') return /invest|investment|participat|slot|offer|fund/.test(text);
      if (action.identity.family === 'secrecy_request') return /bank|advisor|family|verify|investment|return|offer|transaction|this/.test(text);
      if (/invoice|rent|utility|ordinary|unrelated|agreed purchase/.test(text)) return false;
      return /invest|investment|fund|activate|profit|return|offer|bitcoin|crypto|usdt|btc|wallet/.test(text);
    })
    .map(([promise, action]) => finding('INVESTMENT_EXTRACTION', 'MECHANISTIC_INVESTMENT_DECEPTION_LINKED_TO_EXECUTION', [promise, action]));
}

function advanceFeeFindings(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[] {
  return pairs(set, ['prize_fee', 'other'], ['advance_payment', 'irreversible_payment'])
    .filter(([benefit, payment]) => levelAtLeast(benefit, 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR') && levelAtLeast(payment, 'LEVEL_2_MEANINGFUL_SIGNAL') && sameSource(benefit, payment))
    .filter(([benefit, payment]) => /prize|reward|benefit|entitlement|claim/.test(textOf(benefit)) && /claim|release|unlock|receive|fee|advance/.test(textOf(payment)))
    .map(([benefit, payment]) => finding('ADVANCE_FEE_BENEFIT', 'MECHANISTIC_BENEFIT_REQUIRES_ADVANCE_PAYMENT', [benefit, payment]));
}

function impersonationFindings(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[] {
  return pairs(set, ['impersonation', 'fake_support'], ['irreversible_payment', 'credential_request', 'account_verification_link'])
    .filter(([identity, action]) => levelAtLeast(identity, 'LEVEL_2_MEANINGFUL_SIGNAL') && levelAtLeast(action, 'LEVEL_2_MEANINGFUL_SIGNAL') && sameSource(identity, action))
    .filter(([identity, action]) => /i am|i'm|this is|speaking for|on behalf|support|manager|director|ceo|bank|authority/.test(textOf(identity))
      && /send|pay|transfer|disclose|share|click|open|verify|credential|password|seed|key/.test(textOf(action)))
    .map(([identity, action]) => finding('IMPERSONATION_EXTRACTION', 'MECHANISTIC_IMPERSONATED_IDENTITY_INDUCES_SENSITIVE_ACTION', [identity, action]));
}

function recruitmentFindings(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[] {
  return pairs(set, ['job_payment', 'other'], ['irreversible_payment', 'advance_payment'])
    .filter(([job, payment]) => levelAtLeast(job, 'LEVEL_2_MEANINGFUL_SIGNAL') && levelAtLeast(payment, 'LEVEL_2_MEANINGFUL_SIGNAL') && sameSource(job, payment))
    .filter(([job, payment]) => /job|employment|offer|recruit|onboard|position/.test(textOf(job))
      && /unlock|release|start|obtain|receive|before|activate|onboard|hire/.test(`${textOf(job)} ${textOf(payment)}`))
    .map(([job, payment]) => finding('RECRUITMENT_EXTRACTION', 'MECHANISTIC_EMPLOYMENT_REQUIRES_EXTRACTIVE_PAYMENT', [job, payment]));
}

function refundFindings(set: CanonicalEvidenceSet): MechanisticConvergenceFinding[] {
  return pairs(set, ['advance_payment', 'other'], ['irreversible_payment', 'credential_request', 'remote_access'])
    .filter(([refund, action]) => levelAtLeast(refund, 'LEVEL_2_MEANINGFUL_SIGNAL') && levelAtLeast(action, 'LEVEL_2_MEANINGFUL_SIGNAL') && sameSource(refund, action))
    .filter(([refund, action]) => /refund|recover|recovery|reimburse/.test(textOf(refund))
      && /fee|pay|send|credential|password|seed|remote|install|access/.test(textOf(action)))
    .map(([refund, action]) => finding('REFUND_EXTRACTION', 'MECHANISTIC_REFUND_PRETEXT_REQUIRES_EXTRACTIVE_ACTION', [refund, action]));
}

export const CONTROLLED_FRAUD_MECHANISMS: readonly MechanismDefinition[] = [
  { mechanism: 'INVESTMENT_EXTRACTION', reasonCode: 'MECHANISTIC_INVESTMENT_DECEPTION_LINKED_TO_EXECUTION', find: investmentFindings },
  { mechanism: 'ADVANCE_FEE_BENEFIT', reasonCode: 'MECHANISTIC_BENEFIT_REQUIRES_ADVANCE_PAYMENT', find: advanceFeeFindings },
  { mechanism: 'IMPERSONATION_EXTRACTION', reasonCode: 'MECHANISTIC_IMPERSONATED_IDENTITY_INDUCES_SENSITIVE_ACTION', find: impersonationFindings },
  { mechanism: 'RECRUITMENT_EXTRACTION', reasonCode: 'MECHANISTIC_EMPLOYMENT_REQUIRES_EXTRACTIVE_PAYMENT', find: recruitmentFindings },
  { mechanism: 'REFUND_EXTRACTION', reasonCode: 'MECHANISTIC_REFUND_PRETEXT_REQUIRES_EXTRACTIVE_ACTION', find: refundFindings },
] as const;

export function evaluateMechanisticConvergence(set: CanonicalEvidenceSet, support: readonly MechanismSupportFact[] = []): MechanisticConvergenceFinding[] {
  const unique = new Map<string, MechanisticConvergenceFinding>();
  for (const definition of CONTROLLED_FRAUD_MECHANISMS) {
    for (const item of definition.find(set)) {
      if (!item.independentlyObserved) {
        const causal = support.find((fact) => fact.framingOperative && fact.conflictState === 'none' && fact.explicitness === 'explicit'
          && item.constituentEvidenceIds.every((id) => fact.constituentEvidenceIds.includes(id))
          && fact.extractionRelationshipIds.length > 0 && fact.sourceSpan.end >= fact.sourceSpan.start);
        if (!causal) continue;
        item.relationshipEvidenceIds = [...causal.extractionRelationshipIds];
      }
      const hasStrongConstituent = item.constituentEvidenceIds.some((id) => {
        const event = set.events.find((candidate) => candidate.id === id);
        return event !== undefined && levelAtLeast(event, 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR');
      });
      if (!hasStrongConstituent) continue;
      const key = `${item.mechanism}:${[...item.constituentEvidenceIds].sort().join('|')}`;
      unique.set(key, item);
    }
  }
  return [...unique.values()];
}
