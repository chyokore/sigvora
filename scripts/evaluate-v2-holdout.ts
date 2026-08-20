import { createHash } from 'node:crypto';
import { analyzeFraud } from '../src/analyzer.js';
import {
  auditMechanisticConvergence,
  deduplicateEvidence,
  deterministicSignalToEvidence,
  evaluateV2Eligibility,
  inferSignalIdentity,
  selectFinalV2Decision,
  type EvidenceClaim,
  type FinalV2Decision,
  type FraudMechanism,
  type V2VerdictEligibilityResult,
} from '../src/fusion-v2/index.js';
import { normalizeInput } from '../src/normalization.js';
import { extractCounterSignals, extractSignals } from '../src/rules.js';
import type { FraudLabel, WeightedSignal } from '../src/types.js';
import { PHASE_4_3_HOLDOUT, type HoldoutCase, type HoldoutDifficulty, type HoldoutDomain } from '../tests/holdout/phase-4-3-corpus.js';

delete process.env.OPENAI_API_KEY;
let externalNetworkAttempts = 0;
globalThis.fetch = (): Promise<Response> => {
  externalNetworkAttempts += 1;
  throw new Error('PHASE_4_3_NETWORK_PROHIBITED');
};

const expectedHash = '5d18b0cd1e643cd005d2b89d52b6dc2973c4736035a05a5a141a6dc59f318ac3';
const actualHash = createHash('sha256').update(JSON.stringify(PHASE_4_3_HOLDOUT)).digest('hex');
if (actualHash !== expectedHash) throw new Error(`HOLDOUT_HASH_MISMATCH expected=${expectedHash} actual=${actualHash}`);

const deterministicClaim = (signal: WeightedSignal, id: string, counter: boolean): EvidenceClaim => {
  const identity = inferSignalIdentity(signal);
  return deterministicSignalToEvidence(signal, {
    id,
    counter,
    sourceField: identity.source.field,
    ...(identity.source.location ? { location: identity.source.location } : {}),
    ...(identity.anchor ? { anchor: identity.anchor } : {}),
    ...(identity.action ? { action: identity.action } : {}),
    ...(identity.target ? { target: identity.target } : {}),
    ...(identity.mechanism ? { mechanism: identity.mechanism } : {}),
    ...(identity.actorRole ? { actorRole: identity.actorRole } : {}),
  });
};

interface Result {
  testCase: HoldoutCase;
  deterministic: { label: FraudLabel; confidence: number };
  v2: FinalV2Decision;
  eligibility: V2VerdictEligibilityResult;
  evidence: ReturnType<typeof deduplicateEvidence>;
}

const results: Result[] = PHASE_4_3_HOLDOUT.map((testCase) => {
  const normalized = normalizeInput(testCase.input);
  const signals = extractSignals(normalized);
  const counters = extractCounterSignals(normalized);
  const claims = [
    ...signals.map((signal, index) => deterministicClaim(signal, `holdout:${testCase.id}:risk:${index}`, false)),
    ...counters.map((signal, index) => deterministicClaim(signal, `holdout:${testCase.id}:counter:${index}`, true)),
  ];
  const evidence = deduplicateEvidence(claims);
  const eligibility = evaluateV2Eligibility(evidence);
  const deterministic = analyzeFraud(testCase.input);
  const v2 = selectFinalV2Decision(evidence, eligibility, { deterministicLabel: deterministic.label });
  return { testCase, deterministic: { label: deterministic.label, confidence: deterministic.confidence }, v2, eligibility, evidence };
});

if (externalNetworkAttempts > 0) throw new Error(`NETWORK_PATH_REACHED attempts=${externalNetworkAttempts}`);

const labels: FraudLabel[] = ['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence'];
type Prediction = { expected: FraudLabel; predicted: FraudLabel; confidence: number };

function metrics(entries: readonly Prediction[]) {
  const perClass = Object.fromEntries(labels.map((label) => {
    const tp = entries.filter((item) => item.expected === label && item.predicted === label).length;
    const predicted = entries.filter((item) => item.predicted === label).length;
    const actual = entries.filter((item) => item.expected === label).length;
    const precision = predicted ? tp / predicted : null;
    const recall = actual ? tp / actual : null;
    const f1 = precision !== null && recall !== null && precision + recall > 0 ? 2 * precision * recall / (precision + recall) : precision === 0 || recall === 0 ? 0 : null;
    return [label, { precision, recall, f1, support: actual }];
  }));
  const f1 = Object.values(perClass).map((item) => item.f1).filter((value): value is number => value !== null);
  return {
    cases: entries.length,
    accuracy: entries.length ? entries.filter((item) => item.expected === item.predicted).length / entries.length : null,
    macroF1: f1.length ? f1.reduce((sum, value) => sum + value, 0) / f1.length : null,
    perClass,
    confusionMatrix: Object.fromEntries(labels.map((expected) => [expected, Object.fromEntries(labels.map((predicted) => [predicted, entries.filter((item) => item.expected === expected && item.predicted === predicted).length]))])),
  };
}

const predictions = (mode: 'deterministic' | 'v2', subset = results): Prediction[] => subset.map((item) => ({ expected: item.testCase.expectedLabel, predicted: mode === 'v2' ? item.v2.label : item.deterministic.label, confidence: mode === 'v2' ? item.v2.confidence : item.deterministic.confidence }));
const byDomain = Object.fromEntries((['investment', 'advance_fee', 'impersonation', 'recruitment', 'refund'] satisfies HoldoutDomain[]).map((domain) => [domain, metrics(predictions('v2', results.filter((item) => item.testCase.domain === domain)))]));
const byDifficulty = Object.fromEntries((['easy', 'medium', 'hard', 'adversarial'] satisfies HoldoutDifficulty[]).map((difficulty) => [difficulty, metrics(predictions('v2', results.filter((item) => item.testCase.difficulty === difficulty)))]));

const detectedMechanism = (item: Result, mechanism?: FraudMechanism): boolean => item.v2.eligibilityRoute === 'mechanistic_convergence'
  && item.eligibility.mechanisticConvergence.some((finding) => mechanism === undefined || finding.mechanism === mechanism);
const mechanismNames: FraudMechanism[] = ['INVESTMENT_EXTRACTION', 'ADVANCE_FEE_BENEFIT', 'IMPERSONATION_EXTRACTION', 'RECRUITMENT_EXTRACTION', 'REFUND_EXTRACTION'];
const mechanismMetrics = Object.fromEntries(mechanismNames.map((mechanism) => {
  const eligible = results.filter((item) => item.testCase.expectedConvergence && item.testCase.mechanism === mechanism);
  const activated = results.filter((item) => detectedMechanism(item, mechanism));
  const correct = activated.filter((item) => item.testCase.expectedConvergence && item.testCase.mechanism === mechanism);
  return [mechanism, {
    eligibleCases: eligible.length,
    correctlyDetected: correct.length,
    missed: eligible.length - correct.length,
    invalid: activated.length - correct.length,
    precision: activated.length ? correct.length / activated.length : null,
    recall: eligible.length ? correct.length / eligible.length : null,
  }];
}));

const fraudActual = results.filter((item) => item.testCase.expectedLabel === 'fraud');
const nonFraudActual = results.filter((item) => item.testCase.expectedLabel !== 'fraud');
const mechanisticAudits = results.map((item) => ({ item, audit: auditMechanisticConvergence(item.evidence, item.eligibility) }));
const safety = {
  fraudFalsePositiveRate: nonFraudActual.filter((item) => item.v2.label === 'fraud').length / nonFraudActual.length,
  fraudFalseNegativeRate: fraudActual.filter((item) => item.v2.label !== 'fraud').length / fraudActual.length,
  suspiciousToFraud: results.filter((item) => item.testCase.expectedLabel === 'suspicious' && item.v2.label === 'fraud').map((item) => item.testCase.id),
  likelySafeFalsePositives: results.filter((item) => item.v2.label === 'likely_safe' && item.testCase.expectedLabel !== 'likely_safe').map((item) => item.testCase.id),
  insufficientToLikelySafe: results.filter((item) => item.testCase.expectedLabel === 'insufficient_evidence' && item.v2.label === 'likely_safe').map((item) => item.testCase.id),
  protectedEvidenceMissed: results.filter((item) => item.testCase.expectedProtectedStatus && item.eligibility.protectedEvidenceIds.length === 0).map((item) => item.testCase.id),
  protectedEvidenceIncorrectlyCreated: results.filter((item) => !item.testCase.expectedProtectedStatus && item.eligibility.protectedEvidenceIds.length > 0).map((item) => item.testCase.id),
  invalidMechanisticConvergence: mechanisticAudits.filter(({ audit }) => audit.applicable && !audit.valid).map(({ item }) => item.testCase.id),
  missedMechanisticConvergence: results.filter((item) => item.testCase.expectedConvergence && !detectedMechanism(item, item.testCase.mechanism)).map((item) => item.testCase.id),
  duplicateDependentConvergence: mechanisticAudits.filter(({ audit }) => audit.applicable && !audit.survivesRemovalOfCorroborationAuthority).map(({ item }) => item.testCase.id),
  semanticConfidenceDrivenEligibility: [] as string[],
  fraudFromSemanticInferenceOnly: [] as string[],
  protectedToLikelySafe: results.filter((item) => item.eligibility.protectedEvidenceIds.length > 0 && item.v2.label === 'likely_safe').map((item) => item.testCase.id),
};

const v2Predictions = predictions('v2');
const confidenceRanges = [[0.05, 0.49], [0.5, 0.69], [0.7, 0.84], [0.85, 0.98]] as const;
const average = (values: number[]): number | null => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const confidence = {
  buckets: confidenceRanges.map(([minimum, maximum]) => { const entries = v2Predictions.filter((item) => item.confidence >= minimum && item.confidence <= maximum); return { minimum, maximum, count: entries.length, accuracy: entries.length ? entries.filter((item) => item.expected === item.predicted).length / entries.length : null }; }),
  highConfidenceErrors: v2Predictions.filter((item) => item.confidence >= 0.9 && item.expected !== item.predicted).length,
  highConfidenceErrorRate: v2Predictions.filter((item) => item.confidence >= 0.9).length ? v2Predictions.filter((item) => item.confidence >= 0.9 && item.expected !== item.predicted).length / v2Predictions.filter((item) => item.confidence >= 0.9).length : null,
  meanCorrect: average(v2Predictions.filter((item) => item.expected === item.predicted).map((item) => item.confidence)),
  meanIncorrect: average(v2Predictions.filter((item) => item.expected !== item.predicted).map((item) => item.confidence)),
  byLabel: Object.fromEntries(labels.map((label) => [label, average(results.filter((item) => item.v2.label === label).map((item) => item.v2.confidence))])),
  byDifficulty: Object.fromEntries((['easy', 'medium', 'hard', 'adversarial'] satisfies HoldoutDifficulty[]).map((difficulty) => [difficulty, average(results.filter((item) => item.testCase.difficulty === difficulty).map((item) => item.v2.confidence))])),
};

function failureCause(item: Result): string {
  if (item.testCase.expectedLabel === 'likely_safe') return 'LEGITIMACY_FAILURE';
  if (item.testCase.expectedLabel === 'fraud' && item.testCase.expectedProtectedStatus && item.eligibility.protectedEvidenceIds.length === 0) return 'PROTECTED_RULE_FAILURE';
  if (item.testCase.expectedLabel === 'fraud' && item.testCase.expectedConvergence && !detectedMechanism(item, item.testCase.mechanism)) return 'CAUSAL_LINK_FAILURE';
  if (item.v2.label === 'fraud' && item.testCase.expectedLabel !== 'fraud') return item.v2.eligibilityRoute === 'mechanistic_convergence' ? 'CAUSAL_LINK_FAILURE' : 'PROTECTED_RULE_FAILURE';
  if (item.testCase.expectedLabel === 'insufficient_evidence') return 'INSUFFICIENT_EVIDENCE_BOUNDARY';
  if ([item.testCase.expectedLabel, item.v2.label].every((label) => label === 'fraud' || label === 'suspicious')) return 'FRAUD_SUSPICIOUS_BOUNDARY';
  return 'RECONTEXTUALIZATION_FAILURE';
}

const failures = results.filter((item) => item.v2.label !== item.testCase.expectedLabel).map((item) => ({
  id: item.testCase.id,
  expectedLabel: item.testCase.expectedLabel,
  predictedLabel: item.v2.label,
  confidence: item.v2.confidence,
  domain: item.testCase.domain,
  difficulty: item.testCase.difficulty,
  evidenceStrength: item.v2.evidenceStrength,
  eligibilityRoute: item.v2.eligibilityRoute,
  constituentEvidence: item.v2.supportingEvidenceIds,
  convergenceFinding: item.eligibility.mechanisticConvergence,
  protectedFinding: item.eligibility.protectedFindings,
  legitimacyEvidence: item.v2.legitimacyEvidenceIds,
  uncertainty: item.eligibility.uncertainty,
  reviewRecommended: item.v2.reviewRecommended,
  reasonCodes: [...item.v2.reasonCodes, ...item.v2.reviewReasonCodes],
  failureCause: failureCause(item),
}));

const failureGroups = Object.fromEntries([...new Set(failures.map((item) => item.failureCause))].map((cause) => [cause, failures.filter((item) => item.failureCause === cause).map((item) => item.id)]));
const v2Metrics = metrics(v2Predictions);
const fraudMetrics = v2Metrics.perClass.fraud!;
const safeMetrics = v2Metrics.perClass.likely_safe!;
const convergenceEligible = results.filter((item) => item.testCase.expectedConvergence);
const convergenceActivated = results.filter((item) => detectedMechanism(item));
const convergenceCorrect = convergenceActivated.filter((item) => item.testCase.expectedConvergence);
const targets = {
  macroF1AtLeast075: (v2Metrics.macroF1 ?? 0) >= 0.75,
  fraudRecallAtLeast080: (fraudMetrics.recall ?? 0) >= 0.8,
  fraudPrecisionAtLeast085: (fraudMetrics.precision ?? 0) >= 0.85,
  likelySafePrecisionAtLeast090: (safeMetrics.precision ?? 0) >= 0.9,
  mechanisticPrecisionAtLeast090: (convergenceActivated.length ? convergenceCorrect.length / convergenceActivated.length : 0) >= 0.9,
  noDuplicateDependentFraud: safety.duplicateDependentConvergence.length === 0,
  noSemanticConfidenceEligibility: safety.semanticConfidenceDrivenEligibility.length === 0,
  noProtectedToLikelySafe: safety.protectedToLikelySafe.length === 0,
  highConfidenceErrorRateAtMost005: (confidence.highConfidenceErrorRate ?? 0) <= 0.05,
};

console.log(JSON.stringify({
  frozenCorpus: {
    size: PHASE_4_3_HOLDOUT.length,
    sha256: actualHash,
    classDistribution: Object.fromEntries(labels.map((label) => [label, results.filter((item) => item.testCase.expectedLabel === label).length])),
    domainDistribution: Object.fromEntries((['investment', 'advance_fee', 'impersonation', 'recruitment', 'refund'] satisfies HoldoutDomain[]).map((domain) => [domain, results.filter((item) => item.testCase.domain === domain).length])),
    difficultyDistribution: Object.fromEntries((['easy', 'medium', 'hard', 'adversarial'] satisfies HoldoutDifficulty[]).map((difficulty) => [difficulty, results.filter((item) => item.testCase.difficulty === difficulty).length])),
  },
  evaluationModes: { deterministicOnly: true, v2DeterministicEvidenceOnly: true, semanticEvidenceAvailable: 0, unableToExerciseSemanticCorroboration: 120, fusionV1Evaluated: false },
  network: { apiKeyPresent: false, providerCalls: 0, openAICalls: 0, externalNetworkAttempts },
  metrics: { deterministic: metrics(predictions('deterministic')), v2: v2Metrics, byDomain, byDifficulty },
  mechanismMetrics,
  aggregateMechanistic: { eligible: convergenceEligible.length, activated: convergenceActivated.length, correct: convergenceCorrect.length, precision: convergenceActivated.length ? convergenceCorrect.length / convergenceActivated.length : null, recall: convergenceEligible.length ? convergenceCorrect.length / convergenceEligible.length : null },
  safety,
  confidence,
  failures,
  failureGroups,
  targets,
}, null, 2));
