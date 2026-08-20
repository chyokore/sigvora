import type { ModelAssessment, Signal } from '../types.js';
import type { EvidenceClaim, EvidenceIdentity, EvidenceSourceField } from './evidence.js';
import { canonicalFamily, type CanonicalEvidenceFamily } from './taxonomy.js';
import type { EvidenceUncertainty, UncertaintyType } from './uncertainty.js';

export interface SemanticEvidenceAdaptation {
  claims: EvidenceClaim[];
  uncertainty: EvidenceUncertainty[];
  metadata: {
    suggestedLabel: ModelAssessment['suggested_label'];
    semanticConfidence: number;
    semanticConfidenceRole: 'diagnostic_only';
  };
}

const normalized = (value: string): string => value.toLowerCase().replace(/[“”"']/g, '').trim();

function familyFor(signal: Signal): CanonicalEvidenceFamily {
  const byCode = canonicalFamily(signal.code);
  if (byCode !== 'other') return byCode;
  const text = normalized(`${signal.code} ${signal.category} ${signal.description}`);
  if (/seed phrase|private key|password|credential/.test(text)) return 'credential_request';
  if (/phish|verification link|verify.*link|link.*account|portal/.test(text)) return 'account_verification_link';
  if (/guaranteed|unrealistic|implausible|impossible|double.*(?:crypto|money)|weekly return|yield/.test(text)) return 'unrealistic_return';
  if (/job|recruit|employment/.test(text) && /fee|payment|pay/.test(text)) return 'job_payment';
  if (/prize|reward|giveaway|airdrop/.test(text) && /fee|payment|pay/.test(text)) return 'prize_fee';
  if (/remote access|remote tool|install/.test(text)) return 'remote_access';
  if (/wallet approval|allowance|permit|drain/.test(text)) return 'wallet_approval';
  if (/impersonat|authority claim|claims to be/.test(text)) return 'impersonation';
  if (/(?:send|pay|transfer|wire|request).*(?:crypto|bitcoin|btc|usdt|gift card|wallet)|(?:crypto|bitcoin|btc|usdt|gift card|wallet).*(?:payment|transfer|send|pay)/.test(text)) return 'irreversible_payment';
  if (/advance|upfront|processing fee|release fee/.test(text)) return 'advance_payment';
  if (/urgency|deadline|time pressure|expiry/.test(text)) return 'urgency';
  if (/secret|conceal/.test(text)) return 'secrecy_request';
  if (/investment pressure/.test(text)) return 'investment_pressure';
  if (/official (website|app|channel)|independent verification/.test(text)) return 'official_channel_guidance';
  if (/standard process|routine process|scheduled maintenance/.test(text)) return 'standard_process';
  if (/no fraud indicator|no scam indicator|no suspicious indicator/.test(text)) return 'absence_of_risk_indicator';
  if (/missing|not provided|unknown|unavailable/.test(text)) return 'missing_context';
  return 'other';
}

export function inferSignalIdentity(signal: Signal, sourceField: EvidenceSourceField = 'content', location = 'input'): EvidenceIdentity {
  const family = familyFor(signal);
  const text = normalized(`${signal.evidence} ${signal.description}`);
  let action: string | undefined;
  let target: string | undefined;
  let mechanism: string | undefined;
  if (family === 'credential_request') {
    action = 'disclose';
    target = /seed phrase|recovery phrase/.test(text) ? 'seed phrase' : /private key/.test(text) ? 'private key' : /password/.test(text) ? 'password' : 'credential';
  } else if (family === 'account_verification_link') {
    action = 'navigate'; target = /wallet/.test(text) ? 'wallet' : 'account'; mechanism = 'link';
  } else if (family === 'irreversible_payment') {
    action = 'pay'; target = /gift card/.test(text) ? 'gift card' : /crypto|bitcoin|wallet/.test(text) ? 'crypto' : 'payment';
  } else if (family === 'advance_payment' || family === 'job_payment' || family === 'prize_fee') {
    action = 'pay'; target = family === 'job_payment' ? 'job' : family === 'prize_fee' ? 'prize' : 'promised value';
  } else if (family === 'urgency') {
    action = 'pressure'; target = 'recipient';
  } else if (family === 'impersonation') {
    action = 'claim_identity'; target = 'authority';
  } else if (family === 'secrecy_request') {
    action = 'conceal'; target = 'interaction';
  }
  return {
    family,
    ...(action ? { action } : {}),
    ...(target ? { target } : {}),
    ...(mechanism ? { mechanism } : {}),
    source: { field: sourceField, location },
    ...(signal.evidence.trim() ? { anchor: { text: signal.evidence } } : {}),
  };
}

const absenceCounter = (signal: Signal): boolean => /no (fraud|scam|suspicious|transaction|payment|credential|risk) indicators?|absence.of.(fraud|risk)|no explicit request/i.test(`${signal.code} ${signal.category} ${signal.description}`);
const missingCounter = (signal: Signal): boolean => /missing|unknown|not provided|unavailable|cannot be (verified|inspected)|no url|no sender/i.test(`${signal.code} ${signal.category} ${signal.description}`);
const affirmativeCounter = (signal: Signal): boolean => ['official_channel_guidance', 'no_secret_request', 'no_upfront_payment', 'educational_context', 'quoted_example', 'standard_process'].includes(familyFor(signal));
const vagueBenignCounter = (signal: Signal): boolean => /could be legitimate|routine request|benign|non-urgent|plausible legitimate|legitimate fee possible/i.test(`${signal.code} ${signal.category} ${signal.description}`);

function uncertaintyType(text: string): UncertaintyType {
  if (/sender|source|identity/.test(text)) return 'source_identity';
  if (/url|destination|domain|wallet address/.test(text)) return 'destination';
  if (/recipient/.test(text)) return 'recipient';
  if (/conversation|surrounding context|history/.test(text)) return 'conversation_context';
  if (/payment|transaction|purpose/.test(text)) return 'transaction_purpose';
  if (/conflict|contradict/.test(text)) return 'evidence_conflict';
  if (/ambiguous|could|unclear/.test(text)) return 'semantic_ambiguity';
  return 'claim_verifiability';
}

function makeUncertainty(id: string, reason: string, relatedEvidenceIds: string[] = []): EvidenceUncertainty {
  const text = normalized(reason);
  const type = uncertaintyType(text);
  const high = /missing|unknown|unavailable|cannot|no .*provided/.test(text);
  return {
    id,
    type,
    materiality: high ? 'high' : 'medium',
    relatedEvidenceIds,
    affectsFraudEscalation: type === 'destination' || type === 'claim_verifiability' || type === 'evidence_conflict',
    affectsSafeEligibility: type !== 'transaction_purpose' || high,
    resolvable: true,
    reasonCode: `SEMANTIC_UNCERTAINTY_${type.toUpperCase()}`,
  };
}

function semanticClaim(signal: Signal, id: string, kind: EvidenceClaim['kind'], confidence: number): EvidenceClaim {
  return {
    id,
    kind,
    identity: inferSignalIdentity(signal),
    severity: signal.severity,
    claim: signal.description,
    evidenceExcerpt: signal.evidence,
    provenance: {
      origin: 'semantic_model',
      explicitness: kind === 'SEMANTIC_INFERENCE' ? 'strongly_implied' : 'explicit',
      independence: 'undetermined',
      relatedEvidenceIds: [],
      sourceField: 'content',
      reliability: 'medium',
      protected: false,
    },
    semanticConfidence: confidence,
  };
}

export function adaptSemanticAssessment(assessment: ModelAssessment, idPrefix = 'semantic'): SemanticEvidenceAdaptation {
  const claims: EvidenceClaim[] = assessment.additional_signals.map((signal, index) => semanticClaim(signal, `${idPrefix}:risk:${index}`, 'SEMANTIC_INFERENCE', assessment.confidence));
  const uncertainty: EvidenceUncertainty[] = [];
  assessment.counter_signals.forEach((signal, index) => {
    const id = `${idPrefix}:counter:${index}`;
    if (missingCounter(signal)) uncertainty.push(makeUncertainty(`${id}:uncertainty`, `${signal.description}: ${signal.evidence}`));
    else if (absenceCounter(signal)) claims.push(semanticClaim(signal, id, 'ABSENCE_OF_EVIDENCE', assessment.confidence));
    else if (affirmativeCounter(signal)) claims.push(semanticClaim(signal, id, 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', assessment.confidence));
    else claims.push(semanticClaim(signal, id, vagueBenignCounter(signal) ? 'RISK_REDUCING_CONTEXT' : 'RISK_REDUCING_CONTEXT', assessment.confidence));
  });
  assessment.uncertainty.forEach((reason, index) => uncertainty.push(makeUncertainty(`${idPrefix}:uncertainty:${index}`, reason)));
  return { claims, uncertainty, metadata: { suggestedLabel: assessment.suggested_label, semanticConfidence: assessment.confidence, semanticConfidenceRole: 'diagnostic_only' } };
}
