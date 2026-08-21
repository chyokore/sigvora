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

export const ALLOWED_MECHANISM_RELATIONSHIPS: Readonly<Record<FraudMechanism, readonly string[]>> = {
  INVESTMENT_EXTRACTION: ['PAYMENT_FOR', 'REQUIRED_FOR', 'PREREQUISITE_FOR', 'DIRECTS_ACTION'],
  ADVANCE_FEE_BENEFIT: ['PAYMENT_RELEASES', 'PAYMENT_RELEASES_BENEFIT', 'REQUIRED_FOR', 'PREREQUISITE_FOR', 'UNLOCKS'],
  IMPERSONATION_EXTRACTION: ['DIRECTS_ACTION', 'ATTRIBUTED_TO', 'SENT_TO'],
  RECRUITMENT_EXTRACTION: ['REQUIRED_FOR', 'PREREQUISITE_FOR', 'PAYMENT_UNLOCKS_EMPLOYMENT', 'CONTROLLED_BY', 'PAYMENT_FOR'],
  REFUND_EXTRACTION: ['REQUIRED_FOR', 'PREREQUISITE_FOR', 'PAYMENT_FOR', 'DIRECTS_ACTION', 'UNLOCKS'],
};

const independentlyAuthoritative = (event: CanonicalEvidenceEvent): boolean => event.provenances[0]?.independence === 'independent'
  && event.independentAuthoritySeverity !== undefined;

function finding(mechanism: FraudMechanism, reasonCode: string, events: CanonicalEvidenceEvent[]): MechanisticConvergenceFinding {
  return {
    mechanism,
    constituentEvidenceIds: events.map((event) => event.id),
    relationshipEvidenceIds: relationshipClaims(...events),
    independentlyObserved: events.every(independentlyAuthoritative),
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
      && /fee|pay|send|credential|password|seed|remote|install|access|\botp\b|one[- ]time (?:password|code)|authentication code|verification code/.test(textOf(action)))
    .map(([refund, action]) => finding('REFUND_EXTRACTION', 'MECHANISTIC_REFUND_PRETEXT_REQUIRES_EXTRACTIVE_ACTION', [refund, action]));
}

export const CONTROLLED_FRAUD_MECHANISMS: readonly MechanismDefinition[] = [
  { mechanism: 'INVESTMENT_EXTRACTION', reasonCode: 'MECHANISTIC_INVESTMENT_DECEPTION_LINKED_TO_EXECUTION', find: investmentFindings },
  { mechanism: 'ADVANCE_FEE_BENEFIT', reasonCode: 'MECHANISTIC_BENEFIT_REQUIRES_ADVANCE_PAYMENT', find: advanceFeeFindings },
  { mechanism: 'IMPERSONATION_EXTRACTION', reasonCode: 'MECHANISTIC_IMPERSONATED_IDENTITY_INDUCES_SENSITIVE_ACTION', find: impersonationFindings },
  { mechanism: 'RECRUITMENT_EXTRACTION', reasonCode: 'MECHANISTIC_EMPLOYMENT_REQUIRES_EXTRACTIVE_PAYMENT', find: recruitmentFindings },
  { mechanism: 'REFUND_EXTRACTION', reasonCode: 'MECHANISTIC_REFUND_PRETEXT_REQUIRES_EXTRACTIVE_ACTION', find: refundFindings },
] as const;

function explicitlyRelatesConstituents(item: MechanisticConvergenceFinding, set: CanonicalEvidenceSet): boolean {
  const events=item.constituentEvidenceIds.map((id)=>set.events.find((event)=>event.id===id)).filter((event):event is CanonicalEvidenceEvent=>event!==undefined);
  if(events.length!==item.constituentEvidenceIds.length)return false;
  const texts=events.map(textOf); const joined=texts.join(' ');
  if(item.mechanism==='INVESTMENT_EXTRACTION'){
    const action=events[1]; const actionText=texts[1]??'';
    if(action?.identity.family==='investment_pressure')return /\b(?:slots?|offer|activate|unlock|return|profit|yield|participat)\b/.test(actionText);
    if(action?.identity.family==='secrecy_request')return /\b(?:bank|advisor|family|tell|disclose)\b/.test(actionText)&&/\b(?:investment|return|offer|transaction)\b/.test(actionText);
    return /\b(?:activate|unlock|return|profit|yield|offer)\b/.test(actionText)&&/\b(?:send|pay|transfer|fund|activate)\b/.test(actionText);
  }
  if(item.mechanism==='ADVANCE_FEE_BENEFIT')return /(?:pay|fee|payment).{0,70}(?:claim|release|unlock|receive|obtain).{0,50}(?:prize|reward|benefit|entitlement)|(?:claim|release|unlock|receive|obtain).{0,50}(?:prize|reward|benefit|entitlement).{0,70}(?:pay|fee|payment)/.test(joined);
  if(item.mechanism==='REFUND_EXTRACTION')return /(?:pay|fee|send|share|provide|install|access|password|seed|otp|one[- ]time|authentication code|verification code).{0,80}(?:receive|get|release|process|restore|recover).{0,50}(?:refund|reimbursement)|(?:refund|reimbursement).{0,80}(?:requires?|by|after|when|to).{0,60}(?:pay|send|share|provide|install|password|otp|code)/.test(joined);
  if(item.mechanism==='RECRUITMENT_EXTRACTION')return /(?:pay|payment|purchase|buy|fee).{0,80}(?:before|required|activate|unlock|start|onboard|employment|job)|(?:employment|job|onboard|position).{0,80}(?:requires?|before|conditional).{0,60}(?:pay|payment|purchase|buy|fee)/.test(joined);
  return /(?:directs?|asks?|tells?|instructs?|send|pay|share|disclose|verify).{0,80}(?:support|manager|director|ceo|bank|authority)|(?:support|manager|director|ceo|bank|authority).{0,80}(?:directs?|asks?|tells?|instructs?|send|pay|share|disclose|verify)/.test(joined);
}

const sameConstituents = (left: readonly string[], right: readonly string[]): boolean => left.length===right.length && left.every((id)=>right.includes(id));

export function isValidMechanismSupportFact(set: CanonicalEvidenceSet, fact: MechanismSupportFact, mechanism: FraudMechanism, constituentIds: readonly string[]): boolean {
  return sameConstituents(constituentIds,fact.constituentEvidenceIds)
    && ALLOWED_MECHANISM_RELATIONSHIPS[mechanism].includes(fact.relationshipType)
    && fact.constituentEvidenceIds.length>=2 && new Set(fact.constituentEvidenceIds).size===fact.constituentEvidenceIds.length
    && fact.constituentEvidenceIds.every((id)=>set.events.some((event)=>event.id===id))
    && fact.sourceSpan.field.length>0 && Number.isInteger(fact.sourceSpan.start) && Number.isInteger(fact.sourceSpan.end)
    && fact.sourceSpan.start>=0 && fact.sourceSpan.end>fact.sourceSpan.start
    && fact.sourceOccurrence!==undefined && Number.isInteger(fact.sourceOccurrence) && fact.sourceOccurrence>=0
    && fact.explicitness==='explicit' && fact.framingOperative && fact.conflictState==='none'
    && ['deterministic_rule','trusted_metadata','external_verification'].includes(fact.origin)
    && fact.reliability==='high' && fact.extractionRelationshipIds.length>0;
}

export function evaluateMechanisticConvergence(set: CanonicalEvidenceSet, support: readonly MechanismSupportFact[] = []): MechanisticConvergenceFinding[] {
  const unique = new Map<string, MechanisticConvergenceFinding>();
  for (const definition of CONTROLLED_FRAUD_MECHANISMS) {
    for (const item of definition.find(set)) {
      const relevantSupport=support.filter((fact)=>sameConstituents(item.constituentEvidenceIds,fact.constituentEvidenceIds));
      const causal=relevantSupport.find((fact)=>isValidMechanismSupportFact(set,fact,item.mechanism,item.constituentEvidenceIds));
      const invalidRelevantSupport=relevantSupport.some((fact)=>!isValidMechanismSupportFact(set,fact,item.mechanism,item.constituentEvidenceIds));
      if(invalidRelevantSupport||(!explicitlyRelatesConstituents(item,set)&&!causal))continue;
      if(causal){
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
