import type { ExtractedEvidenceEvent, ExtractedRelationship } from '../../src/extraction-v2/index.js';
import { PHASE_5_7_COMPATIBILITY_CASES, type Phase57CompatibilityCase, type Phase57Expected } from './phase-5-7-compatibility-development.js';

type V2Recipe = 'dual_risk_composite' | 'triple_risk_composite' | 'risk_legitimacy_composite' | 'same_family_composite' | 'separate_occurrence_control' | 'composite_helper' | 'composite_framed' | 'composite_relationship_heavy';
const framing = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
const claimId = (index: number): string => `extraction-v2:canonical:event:${index}`;

function event(id: string, primitiveType: NonNullable<ExtractedEvidenceEvent['primitiveType']>, family: ExtractedEvidenceEvent['family'], action: string, target: string, start: number, composite = true, extras: Partial<ExtractedEvidenceEvent> = {}): ExtractedEvidenceEvent {
  const segment = composite ? 'shared-composite' : `separate:${start}`;
  return { extractionId: id, family, proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType, action, target, occurrence: start, source: { field: 'content', segmentId: segment, originalStart: start, originalEnd: start + 10, normalizedStart: start, normalizedEnd: start + 10, evidenceText: `${action} ${target}` }, eventBoundary: { segmentIds: [segment], boundaryText: composite ? 'shared composite statement' : `${action} ${target}`, composite }, observedSeverity: 'high', explicitness: 'explicit', extractor: { layer: 'deterministic', extractorId: id, version: 'phase-5.7-v2', extractionConfidence: 1 }, framing, relationshipCandidateIds: [], ...extras };
}

function relationship(id: string, type: ExtractedRelationship['type'], subject: string, object: string, start: number): ExtractedRelationship {
  return { relationshipId: id, type, subjectEventId: subject, objectEventId: object, evidenceSpanIds: ['shared-composite'], origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: 1, source: { field: 'content', originalStart: start, originalEnd: start + 30, normalizedStart: start, normalizedEnd: start + 30 } };
}

function expected(eventCount: number, claimCount: number, withheld: number, kinds: string[], independence: string[], diagnosticRelationships = 0): Phase57Expected {
  return { extractionEventCount: eventCount, handoffClaimCount: claimCount, withheldEventCount: withheld, fusionEventCount: claimCount, canonicalMembership: Array.from({ length: claimCount }, (_, index) => [claimId(index)]), relationshipTypes: [], independence, uncertaintyCount: 0, claimKinds: kinds, diagnosticRelationshipCount: diagnosticRelationships, provenanceTraceable: true };
}

function build(recipe: V2Recipe, variant: number, recipeIndex: number): Phase57CompatibilityCase {
  const start = 300_000 + recipeIndex * 10_000 + variant * 100;
  const prefix = `v2:${recipe}:${variant}`;
  const payment = event(`${prefix}:payment`, 'payment', 'irreversible_payment', 'pay', 'fee', start);
  const credential = event(`${prefix}:credential`, 'credential', 'credential_request', 'send', 'otp', start + 15);
  let rawEvents: ExtractedEvidenceEvent[] = [payment, credential]; let rawRelationships: ExtractedRelationship[] = [];
  let result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE'], ['undetermined', 'undetermined']);
  if (recipe === 'triple_risk_composite') {
    rawEvents.push(event(`${prefix}:remote`, 'remote_access', 'remote_access', 'give', 'remote access', start + 30));
    result = expected(3, 3, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE'], ['undetermined', 'undetermined', 'undetermined']);
  } else if (recipe === 'risk_legitimacy_composite') {
    rawEvents = [payment, event(`${prefix}:legitimacy`, 'standard_process', 'other', 'state_process', 'employer reimbursement', start + 15, true, { proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' })];
    result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE'], ['undetermined', 'undetermined']);
  } else if (recipe === 'same_family_composite') {
    rawEvents = [payment, event(`${prefix}:payment-two`, 'payment', 'irreversible_payment', 'send', 'crypto', start + 15)];
  } else if (recipe === 'separate_occurrence_control') {
    rawEvents = [event(`${prefix}:payment`, 'payment', 'irreversible_payment', 'pay', 'fee', start, false), event(`${prefix}:credential`, 'credential', 'credential_request', 'send', 'otp', start + 50, false)];
    result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE'], ['independent', 'independent']);
  } else if (recipe === 'composite_helper') {
    rawEvents = [payment, event(`${prefix}:helper`, 'employment', 'other', 'state_employment_process', 'job', start + 15)];
    result = expected(2, 1, 1, ['OBSERVED_RISK_EVIDENCE'], ['independent']);
  } else if (recipe === 'composite_framed') {
    rawEvents = [event(`${prefix}:example`, 'credential', 'credential_request', 'send', 'password', start, true, { framing: { ...framing, quoted: true, quotationDepth: 1, educational: true } }), event(`${prefix}:forwarded`, 'credential', 'credential_request', 'send', 'otp', start + 15, true, { framing: { ...framing, quoted: true, quotationDepth: 1, forwardedAsEvidence: true, speaker: 'support' } })];
    result = expected(2, 2, 0, ['RISK_REDUCING_CONTEXT', 'OBSERVED_RISK_EVIDENCE'], ['undetermined', 'undetermined']);
  } else if (recipe === 'composite_relationship_heavy') {
    const remote = event(`${prefix}:remote`, 'remote_access', 'remote_access', 'give', 'remote access', start + 30); rawEvents = [payment, credential, remote];
    rawRelationships = [relationship(`${prefix}:r1`, 'PREREQUISITE_FOR', payment.extractionId, credential.extractionId, start), relationship(`${prefix}:r2`, 'REQUIRED_FOR', payment.extractionId, remote.extractionId, start + 1), relationship(`${prefix}:r3`, 'DIRECTS_ACTION', credential.extractionId, remote.extractionId, start + 2)];
    result = expected(3, 3, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE'], ['undetermined', 'undetermined', 'undetermined'], 3);
  }
  return { id: `compat-${prefix}`, recipe: recipe as unknown as Phase57CompatibilityCase['recipe'], rawEvents, rawRelationships, expected: result };
}

const recipes: V2Recipe[] = ['dual_risk_composite', 'triple_risk_composite', 'risk_legitimacy_composite', 'same_family_composite', 'separate_occurrence_control', 'composite_helper', 'composite_framed', 'composite_relationship_heavy'];
export const PHASE_5_7_V2_COMPATIBILITY_CASES: Phase57CompatibilityCase[] = [...PHASE_5_7_COMPATIBILITY_CASES, ...recipes.flatMap((recipe, recipeIndex) => Array.from({ length: 5 }, (_, variant) => build(recipe, variant, recipeIndex)))];
