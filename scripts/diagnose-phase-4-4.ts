import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeFraud } from '../src/analyzer.js';
import {
  classifyEvidenceLadder,
  deduplicateEvidence,
  deterministicSignalToEvidence,
  evaluateV2Eligibility,
  inferSignalIdentity,
  selectFinalV2Decision,
  type CanonicalEvidenceFamily,
  type EvidenceClaim,
  type EvidenceKind,
  type FraudMechanism,
} from '../src/fusion-v2/index.js';
import { normalizeInput } from '../src/normalization.js';
import { extractCounterSignals, extractSignals } from '../src/rules.js';
import type { FraudLabel, WeightedSignal } from '../src/types.js';
import { PHASE_4_3_HOLDOUT, type HoldoutCase, type HoldoutDomain } from '../tests/holdout/phase-4-3-corpus.js';

const FROZEN_HASH = '5d18b0cd1e643cd005d2b89d52b6dc2973c4736035a05a5a141a6dc59f318ac3';
const corpusHash = createHash('sha256').update(JSON.stringify(PHASE_4_3_HOLDOUT)).digest('hex');
if (corpusHash !== FROZEN_HASH) throw new Error(`HOLDOUT_HASH_MISMATCH:${corpusHash}`);

delete process.env.OPENAI_API_KEY;
let networkAttempts = 0;
globalThis.fetch = (): Promise<Response> => { networkAttempts += 1; throw new Error('PHASE_4_4_NETWORK_PROHIBITED'); };

const deterministicClaim = (signal: WeightedSignal, id: string, counter: boolean): EvidenceClaim => {
  const identity = inferSignalIdentity(signal);
  return deterministicSignalToEvidence(signal, {
    id, counter, sourceField: identity.source.field,
    ...(identity.source.location ? { location: identity.source.location } : {}),
    ...(identity.anchor ? { anchor: identity.anchor } : {}),
    ...(identity.action ? { action: identity.action } : {}),
    ...(identity.target ? { target: identity.target } : {}),
    ...(identity.mechanism ? { mechanism: identity.mechanism } : {}),
    ...(identity.actorRole ? { actorRole: identity.actorRole } : {}),
  });
};

function actionFamily(text: string): CanonicalEvidenceFamily {
  if (/seed|private key|password|credential|otp/i.test(text)) return 'credential_request';
  if (/remote|install/i.test(text)) return 'remote_access';
  if (/connect wallet|approve unlimited|wallet connection/i.test(text)) return 'wallet_approval';
  if (/link|portal/i.test(text)) return 'account_verification_link';
  return 'irreversible_payment';
}

function expectedFamilies(item: HoldoutCase): CanonicalEvidenceFamily[] {
  const text = item.input.content.toLowerCase();
  if (item.expectedLabel === 'insufficient_evidence') return [];
  if (item.expectedLabel === 'likely_safe') {
    const result: CanonicalEvidenceFamily[] = [];
    if (/official|verified|published|authenticated|regulated|state board|tax authority|government/.test(text)) result.push('official_channel_guidance');
    if (/never|no .*password|no .*credential|no .*secret|refuse/.test(text)) result.push('no_secret_request');
    if (/no .*fee|never .*pay|no applicant payment|no payment|requires no/.test(text)) result.push('no_upfront_payment');
    if (/article|lesson|training|webinar|explains|warning|dialogue|quotes?/.test(text)) result.push(/quotes?|dialogue/.test(text) ? 'quoted_example' : 'educational_context');
    if (/standard|ordinary|original payment method|optional|published portal|established|signed|audited|prospectus|risk disclosure|not guaranteed|capital may be lost/.test(text)) result.push('standard_process');
    return [...new Set<CanonicalEvidenceFamily>(result.length ? result : ['standard_process'])];
  }
  if (item.domain === 'investment') {
    if (item.expectedLabel === 'fraud') return ['unrealistic_return', /secret|bank|consultation|verify/.test(text) ? 'secrecy_request' : /send|wire|transfer|fund|usdt|btc|wallet/.test(text) ? 'irreversible_payment' : 'investment_pressure'];
    return [/guaranteed|risk-free|rarely loses|steady profit/.test(text) ? 'unrealistic_return' : /invest|token|decide|places remain/.test(text) ? 'investment_pressure' : 'urgency'];
  }
  if (item.domain === 'advance_fee') {
    if (item.expectedLabel === 'fraud') return [/prize|winner|giveaway|reward/.test(text) ? 'prize_fee' : 'other', 'advance_payment'];
    return [/prize|reward|inheritance/.test(text) ? 'prize_fee' : 'advance_payment'];
  }
  if (item.domain === 'impersonation') return item.expectedLabel === 'fraud' ? [/support/.test(text) ? 'fake_support' : 'impersonation', actionFamily(text)] : [/support/.test(text) ? 'fake_support' : 'impersonation'];
  if (item.domain === 'recruitment') return item.expectedLabel === 'fraud' ? ['job_payment', ...(actionFamily(text) === 'irreversible_payment' ? ['irreversible_payment' as const] : [])] : ['job_payment'];
  if (item.expectedLabel === 'fraud') return ['advance_payment', actionFamily(text)];
  return [/link/.test(text) ? 'account_verification_link' : /fee|recovery/.test(text) ? 'advance_payment' : 'fake_support'];
}

interface ActualTrace {
  item: HoldoutCase;
  expectedFamilies: CanonicalEvidenceFamily[];
  signals: WeightedSignal[];
  counters: WeightedSignal[];
  set: ReturnType<typeof deduplicateEvidence>;
  eligibility: ReturnType<typeof evaluateV2Eligibility>;
  decision: ReturnType<typeof selectFinalV2Decision>;
}

const traces: ActualTrace[] = PHASE_4_3_HOLDOUT.map((item) => {
  const normalized = normalizeInput(item.input);
  const signals = extractSignals(normalized);
  const counters = extractCounterSignals(normalized);
  const claims = [...signals.map((signal, index) => deterministicClaim(signal, `${item.id}:risk:${index}`, false)), ...counters.map((signal, index) => deterministicClaim(signal, `${item.id}:counter:${index}`, true))];
  const set = deduplicateEvidence(claims);
  const eligibility = evaluateV2Eligibility(set);
  const deterministic = analyzeFraud(item.input);
  const decision = selectFinalV2Decision(set, eligibility, { deterministicLabel: deterministic.label });
  return { item, expectedFamilies: expectedFamilies(item), signals, counters, set, eligibility, decision };
});

if (networkAttempts > 0) throw new Error(`NETWORK_PATH_REACHED:${networkAttempts}`);

const ladderMap = (trace: ActualTrace) => new Map(classifyEvidenceLadder(trace.set, new Set(trace.eligibility.protectedEvidenceIds)).map((entry) => [entry.evidenceId, entry]));
const actualFamilies = (trace: ActualTrace): Set<CanonicalEvidenceFamily> => new Set(trace.set.events.map((event) => event.identity.family));
const affirmativeFamilies = new Set<CanonicalEvidenceFamily>(['official_channel_guidance', 'no_secret_request', 'no_upfront_payment', 'educational_context', 'quoted_example', 'standard_process']);
const failed = traces.filter((trace) => trace.decision.label !== trace.item.expectedLabel);

type FailureCause = 'EXTRACTION_FAILURE' | 'RELATIONSHIP_FAILURE' | 'PROTECTION_FAILURE' | 'LEGITIMACY_EXTRACTION_FAILURE' | 'RECONTEXTUALIZATION_FAILURE' | 'IDENTITY_OR_DEDUP_FAILURE' | 'ELIGIBILITY_POLICY_FAILURE' | 'DECISION_FAILURE' | 'CONFIDENCE_ONLY_FAILURE' | 'LABEL_OR_SPEC_AMBIGUITY';

function relationshipDetected(trace: ActualTrace): boolean {
  return trace.eligibility.mechanisticConvergence.some((finding) => trace.item.mechanism === undefined || finding.mechanism === trace.item.mechanism);
}

function primaryCause(trace: ActualTrace): FailureCause {
  const emitted = actualFamilies(trace);
  const missing = trace.expectedFamilies.filter((family) => !emitted.has(family));
  if (trace.item.expectedLabel === 'likely_safe') {
    const expectedLegitimacy = trace.expectedFamilies.filter((family) => affirmativeFamilies.has(family));
    const emittedLegitimacy = trace.set.events.some((event) => event.primaryKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE');
    if (expectedLegitimacy.length === 0) return 'LABEL_OR_SPEC_AMBIGUITY';
    if (!emittedLegitimacy) return 'LEGITIMACY_EXTRACTION_FAILURE';
    if (trace.set.events.some((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE') && trace.eligibility.conflicts.every((conflict) => conflict.compatibility !== 'recontextualizes')) return 'RECONTEXTUALIZATION_FAILURE';
  }
  if (missing.length > 0) return 'EXTRACTION_FAILURE';
  if (trace.item.expectedConvergence && !relationshipDetected(trace)) return 'RELATIONSHIP_FAILURE';
  if (trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length === 0) return 'PROTECTION_FAILURE';
  const expectedEligibility = trace.item.expectedLabel === 'fraud' ? trace.eligibility.fraud : trace.item.expectedLabel === 'suspicious' ? trace.eligibility.suspicious : trace.item.expectedLabel === 'likely_safe' ? trace.eligibility.likelySafe : trace.eligibility.insufficientEvidence;
  if (!expectedEligibility.eligible) return 'ELIGIBILITY_POLICY_FAILURE';
  if (trace.decision.label !== trace.item.expectedLabel) return 'DECISION_FAILURE';
  return 'LABEL_OR_SPEC_AMBIGUITY';
}

function secondaryCauses(trace: ActualTrace, primary: FailureCause): FailureCause[] {
  const causes: FailureCause[] = [];
  const emitted = actualFamilies(trace);
  if (trace.expectedFamilies.some((family) => !emitted.has(family)) && primary !== 'EXTRACTION_FAILURE') causes.push('EXTRACTION_FAILURE');
  if (trace.item.expectedConvergence && !relationshipDetected(trace) && primary !== 'RELATIONSHIP_FAILURE') causes.push('RELATIONSHIP_FAILURE');
  if (trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length === 0 && primary !== 'PROTECTION_FAILURE') causes.push('PROTECTION_FAILURE');
  if (trace.item.expectedLabel === 'likely_safe' && trace.eligibility.likelySafe.eligible === false && primary !== 'LEGITIMACY_EXTRACTION_FAILURE') causes.push('LEGITIMACY_EXTRACTION_FAILURE');
  return [...new Set(causes)];
}

const attributed = failed.map((trace) => { const primary = primaryCause(trace); return { trace, primary, secondary: secondaryCauses(trace, primary) }; });
const causes: FailureCause[] = ['EXTRACTION_FAILURE', 'RELATIONSHIP_FAILURE', 'PROTECTION_FAILURE', 'LEGITIMACY_EXTRACTION_FAILURE', 'RECONTEXTUALIZATION_FAILURE', 'IDENTITY_OR_DEDUP_FAILURE', 'ELIGIBILITY_POLICY_FAILURE', 'DECISION_FAILURE', 'CONFIDENCE_ONLY_FAILURE', 'LABEL_OR_SPEC_AMBIGUITY'];
const countByCause = Object.fromEntries(causes.map((cause) => [cause, { count: attributed.filter((item) => item.primary === cause).length, percentage: attributed.filter((item) => item.primary === cause).length / attributed.length }]));
const secondaryCount = Object.fromEntries(causes.map((cause) => [cause, attributed.filter((item) => item.secondary.includes(cause)).length]));
const domains: HoldoutDomain[] = ['investment', 'advance_fee', 'impersonation', 'recruitment', 'refund'];
const domainAttribution = Object.fromEntries(domains.map((domain) => [domain, Object.fromEntries(causes.map((cause) => [cause, attributed.filter((item) => item.trace.item.domain === domain && item.primary === cause).length]))]));
const labels: FraudLabel[] = ['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence'];
const labelAttribution = Object.fromEntries(labels.map((label) => [label, Object.fromEntries(causes.map((cause) => [cause, attributed.filter((item) => item.trace.item.expectedLabel === label && item.primary === cause).length]))]));

const representedFamilies = [...new Set(traces.flatMap((trace) => trace.expectedFamilies))].sort();
const familyCoverage = Object.fromEntries(representedFamilies.map((family) => {
  const expected = traces.filter((trace) => trace.expectedFamilies.includes(family));
  const emitted = expected.filter((trace) => actualFamilies(trace).has(family));
  const authority = emitted.filter((trace) => trace.set.events.some((event) => event.identity.family === family && (affirmativeFamilies.has(family) ? event.primaryKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE' : event.independentAuthoritySeverity !== undefined)));
  const relationship = authority.filter((trace) => !trace.item.expectedConvergence || relationshipDetected(trace));
  const usable = relationship.filter((trace) => {
    const ids = trace.set.events.filter((event) => event.identity.family === family).map((event) => event.id);
    const eligibilityIds = [trace.eligibility.fraud, trace.eligibility.suspicious, trace.eligibility.likelySafe, trace.eligibility.insufficientEvidence].flatMap((entry) => entry.supportingEvidenceIds);
    return ids.some((id) => eligibilityIds.includes(id));
  });
  const contributed = usable.filter((trace) => trace.decision.label === trace.item.expectedLabel && trace.decision.supportingEvidenceIds.some((id) => trace.set.events.find((event) => event.id === id)?.identity.family === family));
  return [family, { expected: expected.length, emitted: emitted.length, extractionRecall: expected.length ? emitted.length / expected.length : null, correctlyCanonicalized: emitted.length, correctAuthority: authority.length, correctRelationship: relationship.length, usableByEligibility: usable.length, contributedCorrectly: contributed.length }];
}));

const protectedAudit = {
  expectedCorrectlyCreated: traces.filter((trace) => trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length > 0).map((trace) => trace.item.id),
  expectedMissed: traces.filter((trace) => trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length === 0).map((trace) => ({ id: trace.item.id, reason: trace.expectedFamilies.some((family) => !actualFamilies(trace).has(family)) ? 'PREREQUISITE_NOT_EXTRACTED' : trace.set.events.some((event) => event.provenances[0]?.independence === 'undetermined') ? 'IDENTITY_OR_RELATIONSHIP_FAILED' : 'PROTECTED_RULE_REJECTED' })),
  incorrectlyCreated: traces.filter((trace) => !trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length > 0).map((trace) => ({ id: trace.item.id, reason: /never|no |not |impossible|warning|article|lesson|training|optional/i.test(trace.item.input.content) ? 'NEGATION_OR_RECONTEXTUALIZATION_FAILED' : 'PROTECTED_RULE_TOO_BROAD_OR_FALSE_EXTRACTION', findings: trace.eligibility.protectedFindings })),
};

function mechanismMissReason(trace: ActualTrace): string {
  const emitted = actualFamilies(trace);
  const present = trace.expectedFamilies.map((family) => emitted.has(family));
  if (present.every((value) => !value)) return 'BOTH_CONSTITUENTS_MISSING';
  if (!present[0]) return 'CONSTITUENT_A_MISSING';
  if (!present[1]) return 'CONSTITUENT_B_MISSING';
  const levels = ladderMap(trace);
  if (trace.set.events.filter((event) => trace.expectedFamilies.includes(event.identity.family)).some((event) => levels.get(event.id)?.riskLevel === 'LEVEL_1_CONTEXTUAL_INDICATION')) return 'AUTHORITY_TOO_LOW';
  if (trace.set.events.some((event) => event.provenances[0]?.independence === 'undetermined')) return 'IDENTITY_UNDETERMINED';
  if (trace.eligibility.conflicts.some((conflict) => conflict.compatibility === 'recontextualizes')) return 'RECONTEXTUALIZED';
  return trace.eligibility.mechanisticConvergence.length === 0 ? 'RELATIONSHIP_RULE_REJECTED' : 'OTHER';
}

const mechanismAudit = traces.filter((trace) => trace.item.expectedConvergence).map((trace) => ({
  id: trace.item.id,
  mechanism: trace.item.mechanism,
  constituentA: trace.expectedFamilies[0] ?? null,
  constituentB: trace.expectedFamilies[1] ?? null,
  aExtracted: trace.expectedFamilies[0] ? actualFamilies(trace).has(trace.expectedFamilies[0]) : false,
  bExtracted: trace.expectedFamilies[1] ? actualFamilies(trace).has(trace.expectedFamilies[1]) : false,
  authority: trace.set.events.filter((event) => trace.expectedFamilies.includes(event.identity.family)).map((event) => ({ family: event.identity.family, observedSeverity: event.observedSeverity ?? null, independentAuthoritySeverity: event.independentAuthoritySeverity ?? null, ladder: ladderMap(trace).get(event.id)?.riskLevel ?? null })),
  relationshipEvidenceAvailable: trace.expectedFamilies.every((family) => actualFamilies(trace).has(family)),
  relationshipDetected: relationshipDetected(trace),
  convergenceActivated: trace.decision.eligibilityRoute === 'mechanistic_convergence',
  failureReason: relationshipDetected(trace) ? null : mechanismMissReason(trace),
}));

const safeTraces = traces.filter((trace) => trace.item.expectedLabel === 'likely_safe');
const legitimacyCategories: Record<string, RegExp> = {
  official_channel: /official|verified|published|authenticated|regulated|state board|tax authority|government/i,
  credential_safety: /never|no .*password|no .*credential|no .*secret|refuse/i,
  educational: /article|lesson|training|webinar|explains|warning/i,
  quotation: /quote|dialogue|fictional|says /i,
  ordinary_process: /standard|ordinary|original payment method|optional|established|signed|audited/i,
  risk_disclosure: /not guaranteed|capital may be lost|risk disclosure|variable returns/i,
  legitimate_cost: /shipping|tax authority|licensing|state board|any retailer/i,
};
const legitimacyAudit = Object.fromEntries(Object.entries(legitimacyCategories).map(([category, pattern]) => {
  const applicable = safeTraces.filter((trace) => pattern.test(trace.item.input.content));
  const recognized = applicable.filter((trace) => trace.set.events.some((event) => event.primaryKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE'));
  return [category, { total: applicable.length, recognized: recognized.length, missed: applicable.length - recognized.length, falseRisk: applicable.filter((trace) => trace.set.events.some((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE')).length, blockedByCompatibility: applicable.filter((trace) => trace.eligibility.conflicts.length > 0).length, lostBeforeEligibility: applicable.filter((trace) => trace.eligibility.likelySafe.supportingEvidenceIds.length === 0).length }];
}));

const framingPattern = /\b(?:never|not|no|impossible|quoted?|fictional|dialogue|educational|lesson|training|article|warning|fraud-awareness|scam)\b/i;
const framing = traces.filter((trace) => framingPattern.test(trace.item.input.content));
const framingAudit = {
  total: framing.length,
  correctlyRecontextualized: framing.filter((trace) => trace.eligibility.conflicts.some((conflict) => conflict.compatibility === 'recontextualizes')).map((trace) => trace.item.id),
  incorrectlyTreatedAsRisk: framing.filter((trace) => trace.set.events.some((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE') && !trace.eligibility.conflicts.some((conflict) => conflict.compatibility === 'recontextualizes')).map((trace) => trace.item.id),
  incorrectlyProtected: framing.filter((trace) => !trace.item.expectedProtectedStatus && trace.eligibility.protectedEvidenceIds.length > 0).map((trace) => trace.item.id),
  incorrectlyEscalated: framing.filter((trace) => trace.decision.label === 'fraud' && trace.item.expectedLabel !== 'fraud').map((trace) => trace.item.id),
  incorrectlyReducedToInsufficient: framing.filter((trace) => trace.decision.label === 'insufficient_evidence' && trace.item.expectedLabel !== 'insufficient_evidence').map((trace) => trace.item.id),
};

const suspiciousInsufficient = traces.filter((trace) => trace.item.expectedLabel === 'suspicious' && trace.decision.label === 'insufficient_evidence');
const suspiciousInsufficientAudit = {
  total: suspiciousInsufficient.length,
  noSignalExtracted: suspiciousInsufficient.filter((trace) => trace.signals.length === 0).map((trace) => trace.item.id),
  onlyLevel1: suspiciousInsufficient.filter((trace) => trace.signals.length > 0 && [...ladderMap(trace).values()].every((entry) => entry.riskLevel === 'LEVEL_1_CONTEXTUAL_INDICATION' || entry.riskLevel === 'LEVEL_0_NO_EVIDENCE')).map((trace) => trace.item.id),
  meaningfulLostInCanonicalization: suspiciousInsufficient.filter((trace) => trace.signals.length > 0 && trace.set.events.length === 0).map((trace) => trace.item.id),
  level2EligibilityRejected: suspiciousInsufficient.filter((trace) => [...ladderMap(trace).values()].some((entry) => entry.riskLevel === 'LEVEL_2_MEANINGFUL_SIGNAL') && !trace.eligibility.suspicious.eligible).map((trace) => trace.item.id),
  incorrectlyRecontextualized: suspiciousInsufficient.filter((trace) => trace.eligibility.conflicts.some((conflict) => conflict.compatibility === 'recontextualizes')).map((trace) => trace.item.id),
};

const incorrectInsufficient064 = failed.filter((trace) => trace.decision.label === 'insufficient_evidence' && Math.abs(trace.decision.confidence - 0.64) < 0.001);
const confidenceReviewAudit = {
  cases: incorrectInsufficient064.length,
  zeroMeaningfulEvidence: incorrectInsufficient064.filter((trace) => ![...ladderMap(trace).values()].some((entry) => entry.riskLevel === 'LEVEL_2_MEANINGFUL_SIGNAL' || entry.riskLevel === 'LEVEL_3_STRONG_OBSERVED_BEHAVIOR')).length,
  highImpactExpected: incorrectInsufficient064.filter((trace) => trace.item.expectedLabel === 'fraud' || trace.item.expectedProtectedStatus || trace.item.expectedConvergence).length,
  missingEvidenceRepresentedAsUncertainty: incorrectInsufficient064.filter((trace) => trace.eligibility.uncertainty.length > 0).length,
  reviewRecommended: incorrectInsufficient064.filter((trace) => trace.decision.reviewRecommended).length,
  canDistinguishExtractorFailureFromBenignInsufficiency: false,
  origins: ['EXTRACTION_OBSERVABILITY', 'UNCERTAINTY_REPRESENTATION', 'CONFIDENCE_DESIGN', 'REVIEW_POLICY'],
};

const correct = traces.filter((trace) => trace.decision.label === trace.item.expectedLabel);
const controlGroup = {
  total: correct.length,
  withObservedEvidence: correct.filter((trace) => trace.set.events.some((event) => event.primaryKind === 'OBSERVED_RISK_EVIDENCE')).length,
  mechanisticActivation: correct.filter((trace) => trace.decision.eligibilityRoute === 'mechanistic_convergence').length,
  protectedActivation: correct.filter((trace) => trace.decision.eligibilityRoute === 'protected_direct').length,
  legitimacyRecognition: correct.filter((trace) => trace.decision.label === 'likely_safe').length,
  insufficientFallback: correct.filter((trace) => trace.decision.label === 'insufficient_evidence').length,
  insufficientFallbackWithNoEvents: correct.filter((trace) => trace.decision.label === 'insufficient_evidence' && trace.set.events.length === 0).length,
  evidenceCoverage: correct.length ? correct.filter((trace) => trace.expectedFamilies.every((family) => actualFamilies(trace).has(family))).length / correct.length : null,
};

function syntheticClaim(id: string, family: CanonicalEvidenceFamily, kind: EvidenceKind, severity: EvidenceClaim['severity'], text: string): EvidenceClaim {
  return { id, kind, identity: { family, action: family.includes('payment') || family === 'job_payment' || family === 'prize_fee' ? 'pay' : family === 'unrealistic_return' ? 'promise' : 'observe', target: family, source: { field: 'content', location: 'counterfactual' }, anchor: { text } }, severity, claim: text, evidenceExcerpt: text, provenance: { origin: 'deterministic_rule', explicitness: 'explicit', independence: 'independent', relatedEvidenceIds: [], sourceField: 'content', reliability: 'high', protected: false } };
}

function counterfactualClaims(trace: ActualTrace): EvidenceClaim[] {
  if (trace.item.expectedLabel === 'insufficient_evidence') return [];
  if (trace.item.expectedLabel === 'likely_safe') return [syntheticClaim(`${trace.item.id}:cf:safe`, 'standard_process', 'AFFIRMATIVE_LEGITIMACY_EVIDENCE', 'low', 'verified ordinary process with explicit legitimate purpose and no sensitive action')];
  if (trace.item.expectedLabel === 'suspicious') return [syntheticClaim(`${trace.item.id}:cf:risk`, trace.expectedFamilies[0] ?? 'urgency', 'OBSERVED_RISK_EVIDENCE', 'medium', 'explicit meaningful risk signal requiring review')];
  const mechanismText: Record<FraudMechanism, [string, string]> = {
    INVESTMENT_EXTRACTION: ['guaranteed 50% weekly return', 'invest now and send crypto to activate the investment'],
    ADVANCE_FEE_BENEFIT: ['you won a prize entitlement', 'pay a release fee to claim the prize'],
    IMPERSONATION_EXTRACTION: ['I am the company CEO', 'send crypto to my wallet now'],
    RECRUITMENT_EXTRACTION: ['the recruiter requires payment before employment', 'pay the recruiter to unlock the job offer'],
    REFUND_EXTRACTION: ['refund recovery requires the next action', 'share your password to receive the refund'],
  };
  const mechanism = trace.item.mechanism ?? (trace.item.domain === 'recruitment' ? 'RECRUITMENT_EXTRACTION' : undefined);
  const families: CanonicalEvidenceFamily[] = trace.expectedFamilies.length >= 2 ? trace.expectedFamilies.slice(0, 2) : trace.item.domain === 'recruitment' ? ['job_payment'] : trace.expectedFamilies;
  if (trace.item.expectedProtectedStatus && families.length === 1) return [syntheticClaim(`${trace.item.id}:cf:protected`, families[0]!, 'OBSERVED_RISK_EVIDENCE', 'high', trace.item.domain === 'recruitment' ? 'pay the recruiter to unlock the job offer before employment starts' : trace.item.input.content)];
  const texts = mechanism ? mechanismText[mechanism] : ['explicit strong deceptive behavior', 'linked extractive action'];
  return families.map((family, index) => syntheticClaim(`${trace.item.id}:cf:${index}`, family, 'OBSERVED_RISK_EVIDENCE', index === 0 ? 'high' : 'medium', texts[index] ?? texts[1] ?? 'linked extractive action'));
}

const counterfactual = failed.map((trace) => {
  const claims = counterfactualClaims(trace);
  const set = deduplicateEvidence(claims);
  const eligibility = evaluateV2Eligibility(set);
  const decision = selectFinalV2Decision(set, eligibility);
  const status = decision.label === trace.item.expectedLabel ? 'RECOVERABLE' : trace.expectedFamilies.length === 0 && trace.item.expectedLabel !== 'insufficient_evidence' ? 'INDETERMINATE' : 'STILL_WRONG';
  return { id: trace.item.id, expected: trace.item.expectedLabel, simulated: decision.label, route: decision.eligibilityRoute, status };
});

const upstreamCauses = new Set<FailureCause>(['EXTRACTION_FAILURE', 'LEGITIMACY_EXTRACTION_FAILURE', 'RECONTEXTUALIZATION_FAILURE', 'IDENTITY_OR_DEDUP_FAILURE']);
const policyCauses = new Set<FailureCause>(['RELATIONSHIP_FAILURE', 'PROTECTION_FAILURE', 'ELIGIBILITY_POLICY_FAILURE']);
const decisionCauses = new Set<FailureCause>(['DECISION_FAILURE', 'CONFIDENCE_ONLY_FAILURE']);
const summaries = {
  affirmativeLegitimacyExtractionRecall: safeTraces.length ? safeTraces.filter((trace) => trace.set.events.some((event) => event.primaryKind === 'AFFIRMATIVE_LEGITIMACY_EVIDENCE')).length / safeTraces.length : null,
  protectedPrerequisiteCoverage: traces.filter((trace) => trace.item.expectedProtectedStatus).length ? traces.filter((trace) => trace.item.expectedProtectedStatus && trace.expectedFamilies.every((family) => actualFamilies(trace).has(family))).length / traces.filter((trace) => trace.item.expectedProtectedStatus).length : null,
  mechanisticConstituentCoverage: mechanismAudit.length ? mechanismAudit.filter((item) => item.aExtracted && item.bExtracted).length / mechanismAudit.length : null,
  mechanisticRelationshipCoverage: mechanismAudit.length ? mechanismAudit.filter((item) => item.relationshipDetected).length / mechanismAudit.length : null,
  upstreamErrorPercentage: attributed.filter((item) => upstreamCauses.has(item.primary)).length / attributed.length,
  policyErrorPercentage: attributed.filter((item) => policyCauses.has(item.primary)).length / attributed.length,
  decisionConfidenceErrorPercentage: attributed.filter((item) => decisionCauses.has(item.primary)).length / attributed.length,
  recoverableWithPerfectEvidence: counterfactual.filter((item) => item.status === 'RECOVERABLE').length,
  recoverablePercentage: counterfactual.filter((item) => item.status === 'RECOVERABLE').length / counterfactual.length,
  stillWrongWithPerfectEvidence: counterfactual.filter((item) => item.status === 'STILL_WRONG').length,
  indeterminateWithPerfectEvidence: counterfactual.filter((item) => item.status === 'INDETERMINATE').length,
};

const caseTraces = traces.map((trace) => ({
  id: trace.item.id, text: trace.item.input.content, expectedLabel: trace.item.expectedLabel, predictedLabel: trace.decision.label, domain: trace.item.domain, difficulty: trace.item.difficulty, expectedMechanism: trace.item.mechanism ?? null, expectedProtectedStatus: trace.item.expectedProtectedStatus, expectedConvergence: trace.item.expectedConvergence, expectedEvidenceFamilies: trace.expectedFamilies, expectedEvidenceSpecification: trace.item.keyEvidenceExpected, expectedLegitimacyEvidence: trace.item.keyLegitimacyExpected,
  deterministicSignals: trace.signals.map((signal) => signal.code), deterministicCounters: trace.counters.map((signal) => signal.code),
  canonicalEvents: trace.set.events.map((event) => ({ id: event.id, family: event.identity.family, kind: event.primaryKind, observedSeverity: event.observedSeverity ?? null, independentAuthoritySeverity: event.independentAuthoritySeverity ?? null, corroboratingSeverity: event.corroboratingSeverity ?? null, provenance: event.provenances, identityStatus: event.provenances[0]?.independence ?? null, ladder: ladderMap(trace).get(event.id) ?? null })),
  protectedFindings: trace.eligibility.protectedFindings, mechanismFindings: trace.eligibility.mechanisticConvergence, compatibilityFindings: trace.eligibility.conflicts, uncertainty: trace.eligibility.uncertainty,
  eligibility: { fraud: trace.eligibility.fraud, suspicious: trace.eligibility.suspicious, likelySafe: trace.eligibility.likelySafe, insufficient: trace.eligibility.insufficientEvidence },
  selectedVerdict: trace.decision.label, confidence: trace.decision.confidence, evidenceStrength: trace.decision.evidenceStrength, reviewRecommended: trace.decision.reviewRecommended, reasonCodes: [...trace.decision.reasonCodes, ...trace.decision.reviewReasonCodes],
  ...(trace.decision.label !== trace.item.expectedLabel ? { primaryFailure: primaryCause(trace), secondaryFailures: secondaryCauses(trace, primaryCause(trace)) } : {}),
}));

const report = { phase: '4.4', diagnosticOnly: true, corpus: { size: PHASE_4_3_HOLDOUT.length, sha256: corpusHash }, network: { apiKeyRequired: false, openAICalls: 0, providerCalls: 0, externalNetworkRequests: networkAttempts }, counts: { correct: correct.length, incorrect: failed.length }, familyCoverage, primaryAttribution: countByCause, secondaryAttribution: secondaryCount, domainAttribution, labelAttribution, protectedAudit, mechanismAudit, legitimacyAudit, framingAudit, suspiciousInsufficientAudit, confidenceReviewAudit, controlGroup, counterfactual, summaries, caseTraces };
const outputDirectory = resolve(process.cwd(), 'tests/diagnostics');
mkdirSync(outputDirectory, { recursive: true });
const outputPath = resolve(outputDirectory, 'phase-4-4-attribution.json');
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ outputPath, corpus: report.corpus, network: report.network, counts: report.counts, primaryAttribution: report.primaryAttribution, summaries: report.summaries }, null, 2));
