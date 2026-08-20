import type { CanonicalEvidenceEvent, CanonicalEvidenceSet } from './evidence.js';
import type { EvidenceConflict } from './compatibility.js';

export type ProtectedEvidenceCategory =
  | 'SEED_PHRASE_REQUEST'
  | 'PRIVATE_KEY_REQUEST'
  | 'SUSPICIOUS_CREDENTIAL_REQUEST'
  | 'WALLET_DRAINER_APPROVAL'
  | 'DECEPTIVE_IRREVERSIBLE_PAYMENT'
  | 'MANDATORY_PRIZE_PAYMENT'
  | 'MANDATORY_JOB_PAYMENT'
  | 'IMPERSONATION_PAYMENT_COMBINATION'
  | 'REMOTE_ACCESS_WITH_SENSITIVE_ACTION';

export interface ProtectedEvidenceFinding {
  category: ProtectedEvidenceCategory;
  evidenceIds: string[];
  reasonCode: string;
}

const textOf = (event: CanonicalEvidenceEvent): string => event.claims.filter((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.origin !== 'semantic_model').map((claim) => `${claim.claim} ${claim.evidenceExcerpt ?? ''} ${claim.identity.target ?? ''} ${claim.identity.action ?? ''} ${claim.identity.mechanism ?? ''}`).join(' ').toLowerCase();
const observedExcerptOf = (event: CanonicalEvidenceEvent): string => event.claims.filter((claim) => claim.kind === 'OBSERVED_RISK_EVIDENCE' && claim.provenance.origin !== 'semantic_model').map((claim) => `${claim.evidenceExcerpt ?? ''} ${claim.identity.target ?? ''} ${claim.identity.action ?? ''} ${claim.identity.mechanism ?? ''} ${claim.identity.actorRole ?? ''}`).join(' ').toLowerCase();
const isObservedExplicit = (event: CanonicalEvidenceEvent): boolean => event.provenances.some((item) => item.origin !== 'semantic_model' && item.explicitness === 'explicit');
const isRecontextualized = (event: CanonicalEvidenceEvent, conflicts: readonly EvidenceConflict[]): boolean => conflicts.some((item) => item.riskEvidenceId === event.id && item.compatibility === 'recontextualizes');
const eventByFamily = (set: CanonicalEvidenceSet, families: readonly string[]): CanonicalEvidenceEvent[] => set.events.filter((event) => families.includes(event.identity.family));

const containsSensitiveCredential = (text: string): boolean => /\b(?:seed phrase|recovery phrase|private key|password|passcode|otp|one[- ]time (?:password|passcode|authentication code)|authentication (?:code|token)|recovery code|session secret|card pin|remote[- ]login credentials?)\b/.test(text);
const containsCredentialEntry = (text: string): boolean => /\b(?:enter|input|provide|submit|share|send|disclose)\b.{0,40}\b(?:credentials?|password|passcode|otp|authentication (?:code|token)|recovery code|account (?:login|secret))\b/.test(text);
const containsSuspiciousEntryMechanism = (text: string): boolean => /\b(?:link|portal|login(?: page)?|web ?form|remote[- ]access (?:app|tool|session)|remote (?:app|tool|session))\b/.test(text);

const isProtectedCredentialRequest = (text: string): boolean => containsSensitiveCredential(text)
  || (containsCredentialEntry(text) && containsSuspiciousEntryMechanism(text));

export function classifyProtectedEvidence(set: CanonicalEvidenceSet, conflicts: readonly EvidenceConflict[] = []): ProtectedEvidenceFinding[] {
  const findings: ProtectedEvidenceFinding[] = [];
  const risks = set.events.filter((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE' || event.primaryKind === 'SEMANTIC_INFERENCE');
  const eligibleObserved = risks.filter((event) => isObservedExplicit(event) && !isRecontextualized(event, conflicts));

  for (const event of eligibleObserved) {
    const text = textOf(event);
    if (event.identity.family === 'credential_request' && /\b(?:seed phrase|recovery phrase)\b/.test(text)) {
      findings.push({ category: 'SEED_PHRASE_REQUEST', evidenceIds: [event.id], reasonCode: 'PROTECTED_EXPLICIT_SEED_PHRASE_REQUEST' });
    } else if (event.identity.family === 'credential_request' && /\bprivate key\b/.test(text)) {
      findings.push({ category: 'PRIVATE_KEY_REQUEST', evidenceIds: [event.id], reasonCode: 'PROTECTED_EXPLICIT_PRIVATE_KEY_REQUEST' });
    } else if (event.identity.family === 'credential_request' && isProtectedCredentialRequest(text)) {
      findings.push({ category: 'SUSPICIOUS_CREDENTIAL_REQUEST', evidenceIds: [event.id], reasonCode: 'PROTECTED_CREDENTIAL_REQUEST_THROUGH_SUSPICIOUS_MECHANISM' });
    } else if (event.identity.family === 'wallet_approval' && /approve|permit|sign|allowance|drain/.test(text)) {
      findings.push({ category: 'WALLET_DRAINER_APPROVAL', evidenceIds: [event.id], reasonCode: 'PROTECTED_WALLET_APPROVAL_BEHAVIOR' });
    } else if (event.identity.family === 'prize_fee') {
      findings.push({ category: 'MANDATORY_PRIZE_PAYMENT', evidenceIds: [event.id], reasonCode: 'PROTECTED_PAYMENT_REQUIRED_FOR_PRIZE' });
    } else if (event.identity.family === 'job_payment' && isProtectedJobPayment(event)) {
      findings.push({ category: 'MANDATORY_JOB_PAYMENT', evidenceIds: [event.id], reasonCode: 'PROTECTED_PAYMENT_REQUIRED_FOR_JOB' });
    }
  }

  const payments = eligibleObserved.filter((event) => event.identity.family === 'irreversible_payment');
  const deceptive = eligibleObserved.filter((event) => ['impersonation', 'fake_support', 'advance_payment', 'prize_fee', 'job_payment', 'invoice_change'].includes(event.identity.family));
  for (const payment of payments) {
    const companion = deceptive.find((event) => event.id !== payment.id);
    if (companion) findings.push({ category: 'DECEPTIVE_IRREVERSIBLE_PAYMENT', evidenceIds: [payment.id, companion.id], reasonCode: 'PROTECTED_IRREVERSIBLE_PAYMENT_WITH_DECEPTIVE_PRETEXT' });
    const impersonation = deceptive.find((event) => event.identity.family === 'impersonation');
    if (impersonation) findings.push({ category: 'IMPERSONATION_PAYMENT_COMBINATION', evidenceIds: [impersonation.id, payment.id], reasonCode: 'PROTECTED_IMPERSONATION_PLUS_PAYMENT' });
  }

  for (const remote of eventByFamily(set, ['remote_access']).filter(isObservedExplicit)) {
    const sensitive = risks.find((event) => event.id !== remote.id && ['credential_request', 'irreversible_payment'].includes(event.identity.family));
    if (sensitive) findings.push({ category: 'REMOTE_ACCESS_WITH_SENSITIVE_ACTION', evidenceIds: [remote.id, sensitive.id], reasonCode: 'PROTECTED_REMOTE_ACCESS_WITH_CREDENTIAL_OR_PAYMENT_ACTION' });
  }
  return findings;
}

function isProtectedJobPayment(event: CanonicalEvidenceEvent): boolean {
  const text = observedExcerptOf(event);
  const optionalOrLegitimate = /\b(?:optional|may (?:buy|purchase)|any retailer|employer (?:provides?|reimburses?)|reimburs(?:e|es|ed|ement)|independent(?:ly administered)?|portable certification|after (?:legitimate )?employment (?:begins|starts)|deducted after)\b/.test(text);
  if (optionalOrLegitimate) return false;

  const employmentPrerequisite = /\b(?:employment|job|position|offer|hiring|onboarding?)\b.{0,65}\b(?:conditional|required|requires?|must|before|obtain|reserve|activate|start|retain|unlock|receive|secure)\b|\b(?:conditional|required|requires?|must|before|obtain|reserve|activate|start|retain|unlock|receive|secure)\b.{0,65}\b(?:employment|job|position|offer|hiring|onboarding?)\b/.test(text);
  const financialExtraction = /\b(?:pay|payment|purchase|purchasing|buy|buying|fee|deposit|transfer|send|deduction|charge|crypto|bitcoin|btc|gift card|wallet|voucher)\b/.test(text);
  const recruiterControlled = /\b(?:pay|payment|fee|deposit|transfer|send)\b.{0,40}\b(?:recruiter|employer|hiring (?:agent|manager)|company|us|our (?:account|wallet))\b|\b(?:recruiter|employer|hiring (?:agent|manager)|company)\b.{0,40}\b(?:receives?|collects?|benefits?|account|wallet)\b/.test(text);
  const unlocksOffer = /(?:pay|fee|deposit|purchase).{0,45}(?:unlock|release|activate|secure|reserve).{0,30}(?:job|offer|position|employment)|(?:unlock|release|activate|secure|reserve).{0,35}(?:job|offer|position|employment).{0,35}(?:pay|fee|deposit|purchase)/.test(text);
  const irreversibleUnlock = /(?:crypto|bitcoin|btc|gift card|wallet|voucher).{0,50}(?:job|offer|employment|start|unlock|release)|(?:job|offer|employment|start|unlock|release).{0,50}(?:crypto|bitcoin|btc|gift card|wallet|voucher)/.test(text);
  const controlledVendor = /\b(?:our|recruiter|employer|company)(?:-controlled| controlled)?\b.{0,45}\b(?:vendor|store|supplier|seller)\b|\b(?:vendor|store|supplier|seller)\b.{0,45}\b(?:controlled by (?:the )?(?:recruiter|employer|company)|recruiter-controlled|employer-controlled|company-controlled)\b/.test(text);
  return employmentPrerequisite && financialExtraction && (recruiterControlled || unlocksOffer || irreversibleUnlock || controlledVendor);
}

export const protectedEvidenceIdSet = (findings: readonly ProtectedEvidenceFinding[]): Set<string> => new Set(findings.flatMap((item) => item.evidenceIds));
