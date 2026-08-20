import type { ExtractedEvidenceEvent, ExtractedRelationship } from '../../src/extraction-v2/index.js';

export type Phase57Recipe =
  | 'exact_duplicate' | 'distinct_otp' | 'warning_and_request' | 'educational_and_request' | 'forwarded_quote'
  | 'bare_quote' | 'official_guidance' | 'no_secret_guidance' | 'no_upfront_guidance' | 'reimbursement'
  | 'composite_employment' | 'helper_vendor' | 'recipient_conflict' | 'framing_conflict' | 'repeated_payment'
  | 'repeated_url' | 'role_and_action' | 'relationship_heavy' | 'wallet_approval' | 'remote_access';

export interface Phase57Expected {
  extractionEventCount: number;
  handoffClaimCount: number;
  withheldEventCount: number;
  fusionEventCount: number;
  canonicalMembership: string[][];
  relationshipTypes: string[];
  independence: string[];
  uncertaintyCount: number;
  claimKinds: string[];
  diagnosticRelationshipCount: number;
  provenanceTraceable: true;
}

export interface Phase57CompatibilityCase {
  id: string;
  recipe: Phase57Recipe;
  rawEvents: ExtractedEvidenceEvent[];
  rawRelationships: ExtractedRelationship[];
  expected: Phase57Expected;
}

const affirmed = { polarity: 'affirmed', quoted: false, quotationDepth: 0, educational: false, fictional: false, warning: false, forwardedAsEvidence: false } as const;
const claimId = (index: number): string => `extraction-v2:canonical:event:${index}`;

function rawEvent(id: string, start: number, extras: Partial<ExtractedEvidenceEvent> = {}): ExtractedEvidenceEvent {
  return {
    extractionId: id, family: 'credential_request', proposedKind: 'OBSERVED_RISK_EVIDENCE', primitiveType: 'credential', action: 'send', target: 'otp', occurrence: Math.floor(start / 20),
    source: { field: 'content', segmentId: `segment:${start}`, originalStart: start, originalEnd: start + 12, normalizedStart: start, normalizedEnd: start + 12, evidenceText: 'send your OTP' },
    eventBoundary: { segmentIds: [`segment:${start}`], boundaryText: 'send your OTP', composite: false }, observedSeverity: 'high', explicitness: 'explicit',
    extractor: { layer: 'deterministic', extractorId: `phase-5.7:${id}`, version: 'phase-5.7', extractionConfidence: 1 }, framing: affirmed, relationshipCandidateIds: [], ...extras,
  };
}

function relationship(id: string, type: ExtractedRelationship['type'], subject: string, object: string, start: number): ExtractedRelationship {
  return { relationshipId: id, type, subjectEventId: subject, objectEventId: object, evidenceSpanIds: [`segment:${start}`], causalText: `${type} observed`, source: { field: 'content', originalStart: start, originalEnd: start + 20, normalizedStart: start, normalizedEnd: start + 20 }, origin: 'deterministic_rule', explicitness: 'explicit', extractionConfidence: 1 };
}

function expected(extractionEventCount: number, handoffClaimCount: number, withheldEventCount: number, kinds: string[], options: Partial<Phase57Expected> = {}): Phase57Expected {
  return {
    extractionEventCount, handoffClaimCount, withheldEventCount, fusionEventCount: handoffClaimCount,
    canonicalMembership: Array.from({ length: handoffClaimCount }, (_, index) => [claimId(index)]), relationshipTypes: [], independence: Array.from({ length: handoffClaimCount }, () => 'independent'),
    uncertaintyCount: 0, claimKinds: kinds, diagnosticRelationshipCount: 0, provenanceTraceable: true, ...options,
  };
}

function build(recipe: Phase57Recipe, variant: number, recipeIndex: number): Phase57CompatibilityCase {
  const offset = recipeIndex * 10_000 + variant * 500;
  const prefix = `${recipe}:${variant}`;
  const first = rawEvent(`${prefix}:a`, offset);
  let rawEvents: ExtractedEvidenceEvent[] = [first];
  let rawRelationships: ExtractedRelationship[] = [];
  let result = expected(1, 1, 0, ['OBSERVED_RISK_EVIDENCE']);

  if (recipe === 'exact_duplicate') {
    const duplicate = rawEvent(`${prefix}:b`, offset, { source: { ...first.source }, eventBoundary: { ...first.eventBoundary } });
    rawEvents = [first, duplicate]; result = expected(1, 1, 0, ['OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'distinct_otp') {
    const second = rawEvent(`${prefix}:b`, offset + 100);
    rawEvents = [first, second]; result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'warning_and_request') {
    const warning = rawEvent(`${prefix}:warning`, offset, { framing: { ...affirmed, polarity: 'negated', warning: true }, source: { ...first.source, evidenceText: 'Never send your OTP' } });
    const request = rawEvent(`${prefix}:request`, offset + 100, { framing: { ...affirmed, quoted: true, quotationDepth: 1, forwardedAsEvidence: true, speaker: 'support' } });
    rawEvents = [warning, request]; result = expected(2, 2, 0, ['AFFIRMATIVE_LEGITIMACY_EVIDENCE', 'OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'educational_and_request') {
    const example = rawEvent(`${prefix}:example`, offset, { framing: { ...affirmed, quoted: true, quotationDepth: 1, educational: true } });
    const request = rawEvent(`${prefix}:request`, offset + 100, { framing: { ...affirmed, quoted: true, quotationDepth: 1, forwardedAsEvidence: true } });
    rawEvents = [example, request]; result = expected(2, 2, 0, ['RISK_REDUCING_CONTEXT', 'OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'forwarded_quote') {
    rawEvents = [rawEvent(`${prefix}:forwarded`, offset, { framing: { ...affirmed, quoted: true, quotationDepth: 1, forwardedAsEvidence: true, speaker: 'support' } })];
  } else if (recipe === 'bare_quote') {
    rawEvents = [rawEvent(`${prefix}:quote`, offset, { framing: { ...affirmed, quoted: true, quotationDepth: 1 } })];
    result = expected(1, 0, 1, [], { uncertaintyCount: 1 });
  } else if (recipe === 'official_guidance' || recipe === 'no_secret_guidance' || recipe === 'no_upfront_guidance') {
    const text = recipe === 'official_guidance' ? 'Use only the official website' : recipe === 'no_secret_guidance' ? 'Staff will never ask for your password' : 'No upfront payment is required';
    rawEvents = [rawEvent(`${prefix}:guidance`, offset, { family: 'other', primitiveType: 'affirmative_context', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', action: 'guide', target: text.toLowerCase(), source: { ...first.source, evidenceText: text } })];
    result = expected(1, 1, 0, ['AFFIRMATIVE_LEGITIMACY_EVIDENCE']);
  } else if (recipe === 'reimbursement') {
    rawEvents = [rawEvent(`${prefix}:reimbursement`, offset, { family: 'other', primitiveType: 'standard_process', proposedKind: 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', action: 'state_process', target: 'employer reimbursement', source: { ...first.source, evidenceText: 'Employer reimburses equipment' } })];
    result = expected(1, 1, 0, ['AFFIRMATIVE_LEGITIMACY_EVIDENCE']);
  } else if (recipe === 'composite_employment') {
    const boundary = 'buy equipment before starting the job';
    const payment = rawEvent(`${prefix}:payment`, offset, { family: 'irreversible_payment', primitiveType: 'payment', action: 'buy', target: 'equipment', eventBoundary: { segmentIds: [`segment:${offset}`], boundaryText: boundary, composite: true } });
    const employment = rawEvent(`${prefix}:employment`, offset + 15, { family: 'other', primitiveType: 'employment', action: 'state_employment_process', target: 'job', source: { ...first.source, originalStart: offset + 15, originalEnd: offset + 35, normalizedStart: offset + 15, normalizedEnd: offset + 35, evidenceText: 'starting the job' }, eventBoundary: { segmentIds: [`segment:${offset}`], boundaryText: boundary, composite: true } });
    rawEvents = [payment, employment]; rawRelationships = [relationship(`${prefix}:r`, 'PREREQUISITE_FOR', payment.extractionId, employment.extractionId, offset)];
    result = expected(2, 1, 1, ['OBSERVED_RISK_EVIDENCE'], { diagnosticRelationshipCount: 1 });
  } else if (recipe === 'helper_vendor') {
    rawEvents = [rawEvent(`${prefix}:vendor`, offset, { family: 'other', primitiveType: 'role_claim', action: 'identify_recipient', target: 'vendor', actorRole: 'vendor' })];
    result = expected(1, 0, 1, []);
  } else if (recipe === 'recipient_conflict') {
    const shared = { ...first.source };
    rawEvents = [rawEvent(`${prefix}:a`, offset, { recipient: 'recruiter', source: shared }), rawEvent(`${prefix}:b`, offset, { recipient: 'employer', source: shared })];
    result = expected(2, 0, 2, [], { uncertaintyCount: 2 });
  } else if (recipe === 'framing_conflict') {
    const shared = { ...first.source };
    rawEvents = [rawEvent(`${prefix}:a`, offset, { source: shared }), rawEvent(`${prefix}:b`, offset, { source: shared, framing: { ...affirmed, polarity: 'negated', warning: true } })];
    result = expected(2, 0, 2, [], { uncertaintyCount: 2 });
  } else if (recipe === 'repeated_payment') {
    const payment = (id: string, start: number) => rawEvent(id, start, { family: 'irreversible_payment', primitiveType: 'payment', action: 'pay', target: 'invoice amount', source: { ...rawEvent(id, start).source, evidenceText: 'pay invoice amount' } });
    rawEvents = [payment(`${prefix}:a`, offset), payment(`${prefix}:b`, offset + 100)]; result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'repeated_url') {
    const url = (id: string, start: number) => rawEvent(id, start, { family: 'account_verification_link', primitiveType: 'url_destination', action: 'navigate', target: 'account', mechanism: 'link', source: { ...rawEvent(id, start).source, evidenceText: 'visit account link' } });
    rawEvents = [url(`${prefix}:a`, offset), url(`${prefix}:b`, offset + 100)]; result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE']);
  } else if (recipe === 'role_and_action') {
    const role = rawEvent(`${prefix}:role`, offset, { family: 'impersonation', primitiveType: 'role_claim', action: 'assert_role', target: 'support', actorRole: 'support' });
    const action = rawEvent(`${prefix}:action`, offset + 100);
    rawEvents = [role, action]; rawRelationships = [relationship(`${prefix}:r`, 'ATTRIBUTED_TO', action.extractionId, role.extractionId, offset)];
    result = expected(2, 2, 0, ['OBSERVED_RISK_EVIDENCE', 'OBSERVED_RISK_EVIDENCE'], { diagnosticRelationshipCount: 1 });
  } else if (recipe === 'relationship_heavy') {
    const payment = rawEvent(`${prefix}:payment`, offset, { family: 'irreversible_payment', primitiveType: 'payment', action: 'pay', target: 'fee' });
    const employment = rawEvent(`${prefix}:employment`, offset + 100, { family: 'other', primitiveType: 'employment', action: 'state_employment_process', target: 'job' });
    rawEvents = [payment, employment];
    rawRelationships = ['PREREQUISITE_FOR', 'REQUIRED_FOR', 'UNLOCKS'].map((type, index) => relationship(`${prefix}:r${index}`, type as ExtractedRelationship['type'], payment.extractionId, employment.extractionId, offset + index));
    result = expected(2, 1, 1, ['OBSERVED_RISK_EVIDENCE'], { diagnosticRelationshipCount: 3 });
  } else if (recipe === 'wallet_approval') {
    rawEvents = [rawEvent(`${prefix}:wallet`, offset, { family: 'wallet_approval', primitiveType: 'wallet_action', action: 'approve', target: 'token spending', mechanism: 'wallet' })];
  } else if (recipe === 'remote_access') {
    rawEvents = [rawEvent(`${prefix}:remote`, offset, { family: 'remote_access', primitiveType: 'remote_access', action: 'give', target: 'remote access', mechanism: 'remote access' })];
  }
  return { id: `compat-${recipe}-${variant}`, recipe, rawEvents, rawRelationships, expected: result };
}

const recipes: Phase57Recipe[] = ['exact_duplicate', 'distinct_otp', 'warning_and_request', 'educational_and_request', 'forwarded_quote', 'bare_quote', 'official_guidance', 'no_secret_guidance', 'no_upfront_guidance', 'reimbursement', 'composite_employment', 'helper_vendor', 'recipient_conflict', 'framing_conflict', 'repeated_payment', 'repeated_url', 'role_and_action', 'relationship_heavy', 'wallet_approval', 'remote_access'];

export const PHASE_5_7_COMPATIBILITY_CASES: Phase57CompatibilityCase[] = recipes.flatMap((recipe, recipeIndex) => Array.from({ length: 5 }, (_, variant) => build(recipe, variant, recipeIndex)));
