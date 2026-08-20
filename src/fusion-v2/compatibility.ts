import type { CanonicalEvidenceEvent, CanonicalEvidenceSet } from './evidence.js';

export type EvidenceCompatibility = 'recontextualizes' | 'coexists' | 'contradicts' | 'potentially_spoofable';

export interface EvidenceConflict {
  riskEvidenceId: string;
  legitimacyEvidenceId: string;
  compatibility: EvidenceCompatibility;
  reasonCode: string;
}

const affirmativeFamilies = new Set(['official_channel_guidance', 'no_secret_request', 'no_upfront_payment', 'educational_context', 'quoted_example', 'standard_process']);
const educationalFamilies = new Set(['educational_context', 'quoted_example', 'no_secret_request']);

function sameLocation(left: CanonicalEvidenceEvent, right: CanonicalEvidenceEvent): boolean {
  return left.identity.source.field === right.identity.source.field
    && left.identity.source.location !== undefined
    && left.identity.source.location === right.identity.source.location;
}

function isRisk(event: CanonicalEvidenceEvent): boolean {
  return event.primaryKind === 'OBSERVED_RISK_EVIDENCE' || event.primaryKind === 'SEMANTIC_INFERENCE';
}

export function assessCompatibility(risk: CanonicalEvidenceEvent, legitimacy: CanonicalEvidenceEvent): EvidenceConflict {
  const family = legitimacy.identity.family;
  if (educationalFamilies.has(family) && sameLocation(risk, legitimacy)) {
    return { riskEvidenceId: risk.id, legitimacyEvidenceId: legitimacy.id, compatibility: 'recontextualizes', reasonCode: 'EXPLICIT_FRAMING_CHANGES_QUOTED_RISK_MEANING' };
  }
  if (family === 'official_channel_guidance' && risk.identity.family === 'credential_request') {
    return { riskEvidenceId: risk.id, legitimacyEvidenceId: legitimacy.id, compatibility: 'potentially_spoofable', reasonCode: 'OFFICIAL_CLAIM_CANNOT_CANCEL_CREDENTIAL_REQUEST' };
  }
  if (affirmativeFamilies.has(family)) {
    return { riskEvidenceId: risk.id, legitimacyEvidenceId: legitimacy.id, compatibility: 'contradicts', reasonCode: 'LEGITIMACY_AND_RISK_EVIDENCE_CONFLICT' };
  }
  return { riskEvidenceId: risk.id, legitimacyEvidenceId: legitimacy.id, compatibility: 'coexists', reasonCode: 'CONTEXT_DOES_NOT_CHANGE_RISK_MEANING' };
}

export function analyzeCompatibility(set: CanonicalEvidenceSet): EvidenceConflict[] {
  const risks = set.events.filter(isRisk);
  const legitimacy = set.events.filter((event) => event.primaryKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' || event.primaryKind === 'RISK_REDUCING_CONTEXT');
  return risks.flatMap((risk) => legitimacy.map((item) => assessCompatibility(risk, item)));
}

