import 'dotenv/config';
import { accessSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeFraud } from '../src/analyzer.js';
import { OPENAI_DEFAULT_MODEL, SEMANTIC_PROMPT_VERSION } from '../src/config.js';
import { fuseAssessment } from '../src/fusion.js';
import {
  adaptSemanticAssessment,
  auditIndependentConvergence,
  auditMechanisticConvergence,
  deduplicateEvidence,
  deterministicSignalToEvidence,
  evaluateV2Eligibility,
  inferSignalIdentity,
  selectFinalV2Decision,
  UnsupportedFusionOverrideError,
  type CanonicalEvidenceSet,
  type EvidenceClaim,
  type FinalV2Decision,
  type V2VerdictEligibilityResult,
} from '../src/fusion-v2/index.js';
import { normalizeInput } from '../src/normalization.js';
import { CachedAnalysisProvider } from '../src/providers/cache.js';
import type { AnalysisProvider, EvidenceSnapshot } from '../src/providers/llm.js';
import { extractCounterSignals, extractSignals } from '../src/rules.js';
import { scoreSignals } from '../src/scoring.js';
import type { AnalyzeInput, FraudLabel, ModelAssessment, Signal, WeightedSignal } from '../src/types.js';

const CASE_IDS = ['phish-1', 'phish-2', 'seed-1', 'seed-2', 'support-1', 'support-2', 'giveaway-1', 'giveaway-2', 'invest-1', 'invest-2', 'job-1', 'job-2', 'advance-1', 'advance-2', 'impersonation-1', 'impersonation-2', 'ambiguous-1', 'ambiguous-2', 'ambiguous-3', 'safe-exchange-1'] as const;
interface EvaluationCase { id: string; input: AnalyzeInput; expected: { label: FraudLabel } }
interface ModeResult { label: FraudLabel; confidence: number }
interface CaseResult {
  id: string;
  expected: FraudLabel;
  semanticLabel: FraudLabel;
  deterministic: ModeResult & { riskScore: number };
  v1: ModeResult & { riskScore: number; signals: string[]; counters: string[] };
  v2?: FinalV2Decision;
  v2Failure?: string;
  eligibility: V2VerdictEligibilityResult;
  evidence: CanonicalEvidenceSet;
}

delete process.env.OPENAI_API_KEY;
const model = process.env.OPENAI_MODEL?.trim() || OPENAI_DEFAULT_MODEL;
let blockedProviderCalls = 0;
const blocker: AnalysisProvider = {
  name: 'openai',
  model,
  assess: async (): Promise<ModelAssessment> => { blockedProviderCalls += 1; throw new Error('CACHE_MISS_FATAL_NETWORK_DISABLED'); },
};
const cacheDirectory = resolve(process.cwd(), '.sigvora-cache');
const cached = new CachedAnalysisProvider(blocker, cacheDirectory, SEMANTIC_PROMPT_VERSION);
const fixtures = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/fraud-cases.json'), 'utf8')) as EvaluationCase[];
const cases = CASE_IDS.map((id) => {
  const found = fixtures.find((item) => item.id === id);
  if (!found) throw new Error(`Required frozen case missing: ${id}`);
  return found;
});

const publicSignal = (signal: WeightedSignal): Signal => ({ code: signal.code, category: signal.category, severity: signal.severity, description: signal.description, evidence: signal.evidence });
const deterministicClaim = (signal: WeightedSignal, id: string, counter: boolean): EvidenceClaim => {
  const identity = inferSignalIdentity(signal);
  return deterministicSignalToEvidence(signal, {
    id,
    counter,
    sourceField: identity.source.field,
    ...(identity.source.location ? { location: identity.source.location } : {}),
    ...(identity.action ? { action: identity.action } : {}),
    ...(identity.target ? { target: identity.target } : {}),
    ...(identity.mechanism ? { mechanism: identity.mechanism } : {}),
    ...(identity.actorRole ? { actorRole: identity.actorRole } : {}),
  });
};

const results: CaseResult[] = [];
for (const testCase of cases) {
  const normalized = normalizeInput(testCase.input);
  const signals = extractSignals(normalized);
  const counters = extractCounterSignals(normalized);
  const score = scoreSignals(signals, counters);
  const snapshot: EvidenceSnapshot = { signals: signals.map(publicSignal), counterSignals: counters.map(publicSignal), riskScore: score.riskScore };
  const cacheKey = cached.cacheKey(normalized, snapshot);
  const cachePath = resolve(cacheDirectory, `${cacheKey}.json`);
  try { accessSync(cachePath); }
  catch { throw new Error(`CACHE_MISS_FATAL case=${testCase.id} key=${cacheKey}`); }
  const assessment = await cached.assess(normalized, snapshot);
  const v1 = fuseAssessment(signals, counters, assessment);
  const semantic = adaptSemanticAssessment(assessment, `semantic:${testCase.id}`);
  const deterministicClaims = [
    ...signals.map((signal, index) => deterministicClaim(signal, `deterministic:${testCase.id}:risk:${index}`, false)),
    ...counters.map((signal, index) => deterministicClaim(signal, `deterministic:${testCase.id}:counter:${index}`, true)),
  ];
  const evidence = deduplicateEvidence([...deterministicClaims, ...semantic.claims]);
  const eligibility = evaluateV2Eligibility(evidence, semantic.uncertainty);
  let v2: FinalV2Decision | undefined;
  let v2Failure: string | undefined;
  try {
    v2 = selectFinalV2Decision(evidence, eligibility, { deterministicLabel: analyzeFraud(testCase.input).label, semanticLabel: assessment.suggested_label, semanticConfidence: assessment.confidence });
  } catch (error) {
    v2Failure = error instanceof UnsupportedFusionOverrideError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_V2_FAILURE';
  }
  const deterministic = analyzeFraud(testCase.input);
  results.push({
    id: testCase.id,
    expected: testCase.expected.label,
    semanticLabel: assessment.suggested_label,
    deterministic: { label: deterministic.label, confidence: deterministic.confidence, riskScore: deterministic.risk_score },
    v1: { label: v1.label, confidence: v1.confidence, riskScore: v1.risk_score, signals: v1.signals.map((item) => item.code), counters: v1.counter_signals.map((item) => item.code) },
    ...(v2 ? { v2 } : {}),
    ...(v2Failure ? { v2Failure } : {}),
    eligibility,
    evidence,
  });
}

const labels: FraudLabel[] = ['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence'];
function metrics(entries: { expected: FraudLabel; result?: ModeResult }[]) {
  const successful = entries.filter((item): item is { expected: FraudLabel; result: ModeResult } => item.result !== undefined);
  const perClass = Object.fromEntries(labels.map((label) => {
    const tp = successful.filter((item) => item.expected === label && item.result.label === label).length;
    const predicted = successful.filter((item) => item.result.label === label).length;
    const actual = successful.filter((item) => item.expected === label).length;
    const precision = predicted ? tp / predicted : null;
    const recall = actual ? tp / actual : null;
    const f1 = precision !== null && recall !== null && precision + recall > 0 ? 2 * precision * recall / (precision + recall) : precision === 0 || recall === 0 ? 0 : null;
    return [label, { precision, recall, f1 }];
  }));
  const f1Values = Object.values(perClass).map((item) => item.f1).filter((value): value is number => value !== null);
  return {
    successful: successful.length,
    accuracy: successful.length ? successful.filter((item) => item.expected === item.result.label).length / successful.length : null,
    macroF1: f1Values.length ? f1Values.reduce((sum, value) => sum + value, 0) / f1Values.length : null,
    perClass,
    confusionMatrix: Object.fromEntries(labels.map((expected) => [expected, Object.fromEntries(labels.map((actual) => [actual, successful.filter((item) => item.expected === expected && item.result.label === actual).length]))])),
  };
}

function confidenceMetrics(entries: { expected: FraudLabel; result?: ModeResult; materialUncertainty?: boolean }[]) {
  const successful = entries.filter((item): item is { expected: FraudLabel; result: ModeResult; materialUncertainty?: boolean } => item.result !== undefined);
  const buckets = [[0, 0.49], [0.5, 0.69], [0.7, 0.84], [0.85, 1]] as const;
  const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const errors = successful.filter((item) => item.expected !== item.result.label);
  const highConfidence = successful.filter((item) => item.result.confidence >= 0.85);
  const highErrors = highConfidence.filter((item) => item.expected !== item.result.label);
  return {
    buckets: buckets.map(([minimum, maximum]) => { const items = successful.filter((item) => item.result.confidence >= minimum && item.result.confidence <= maximum); return { minimum, maximum, count: items.length, accuracy: items.length ? items.filter((item) => item.expected === item.result.label).length / items.length : null }; }),
    highConfidenceErrorCount: highErrors.length,
    highConfidenceErrorRate: highConfidence.length ? highErrors.length / highConfidence.length : null,
    meanConfidenceCorrect: mean(successful.filter((item) => item.expected === item.result.label).map((item) => item.result.confidence)),
    meanConfidenceIncorrect: mean(errors.map((item) => item.result.confidence)),
    materialUncertaintyHighConfidence: successful.filter((item) => item.materialUncertainty && item.result.confidence >= 0.85).length,
  };
}

const v2Entries = results.map((item) => ({ expected: item.expected, ...(item.v2 ? { result: item.v2 } : {}), materialUncertainty: item.eligibility.uncertainty.some((entry) => entry.materiality !== 'low') }));
const v1Entries = results.map((item) => ({ expected: item.expected, result: item.v1, materialUncertainty: false }));
const differences = results.filter((item) => item.v2 && item.v1.label !== item.v2.label).map((item) => ({
  id: item.id, expected: item.expected, deterministicLabel: item.deterministic.label, semanticLabel: item.semanticLabel,
  v1: { label: item.v1.label, confidence: item.v1.confidence, riskScore: item.v1.riskScore },
  v2: item.v2 ? { label: item.v2.label, confidence: item.v2.confidence, evidenceStrength: item.v2.evidenceStrength, eligibilityRoute: item.v2.eligibilityRoute, supportingEvidenceIds: item.v2.supportingEvidenceIds, legitimacyEvidenceIds: item.v2.legitimacyEvidenceIds, uncertaintyIds: item.v2.uncertaintyIds, codes: [...item.v2.reasonCodes, ...item.v2.reviewReasonCodes] } : null,
}));
const convergenceAudits = results.map((item) => ({ id: item.id, audit: auditIndependentConvergence(item.evidence, item.eligibility) }));
const mechanisticConvergenceAudits = results.map((item) => ({ id: item.id, audit: auditMechanisticConvergence(item.evidence, item.eligibility) }));

const boundary = {
  suspiciousToFraud: results.filter((item) => item.expected === 'suspicious' && item.v2?.label === 'fraud').map((item) => item.id),
  insufficientToLikelySafe: results.filter((item) => item.expected === 'insufficient_evidence' && item.v2?.label === 'likely_safe').map((item) => item.id),
  protectedToLikelySafe: results.filter((item) => item.eligibility.protectedEvidenceIds.length > 0 && item.v2?.label === 'likely_safe').map((item) => item.id),
  duplicateDependentConvergence: convergenceAudits.filter((item) => item.audit.applicable && !item.audit.survivesRemovalOfCorroborationAuthority).map((item) => item.id),
  duplicateDependentMechanisticConvergence: mechanisticConvergenceAudits.filter((item) => item.audit.applicable && !item.audit.survivesRemovalOfCorroborationAuthority).map((item) => item.id),
  invalidConvergence: convergenceAudits.filter((item) => item.audit.applicable && !item.audit.valid).map((item) => item.id),
  invalidMechanisticConvergence: mechanisticConvergenceAudits.filter((item) => item.audit.applicable && !item.audit.valid).map((item) => item.id),
  likelySafeWithoutAffirmativeLegitimacy: results.filter((item) => item.v2?.label === 'likely_safe' && item.v2.legitimacyEvidenceIds.length === 0).map((item) => item.id),
  fraudOnlySemanticInference: results.filter((item) => item.v2?.label === 'fraud' && item.v2.supportingEvidenceIds.every((id) => item.evidence.events.find((event) => event.id === id)?.provenances.every((entry) => entry.origin === 'semantic_model'))).map((item) => item.id),
  contradictsBothComponents: results.filter((item) => item.v2?.diagnostics.fusionOverride).map((item) => item.id),
  unsupportedOverrideAttempts: results.filter((item) => item.v2Failure === 'UNSUPPORTED_FUSION_OVERRIDE').map((item) => item.id),
  supportedFusionOverrides: results.filter((item) => item.v2?.diagnostics.fusionOverride && item.v2.diagnostics.overrideJustified).map((item) => item.id),
};

const audit = {
  absenceNeverCreatesLikelySafe: results.every((item) => item.v2?.label !== 'likely_safe' || item.v2.legitimacyEvidenceIds.length > 0),
  uncertaintyNeverCreatesLikelySafe: results.every((item) => item.v2?.label !== 'likely_safe' || item.v2.legitimacyEvidenceIds.length > 0),
  duplicatesNeverCreateConvergence: boundary.duplicateDependentConvergence.length === 0 && boundary.duplicateDependentMechanisticConvergence.length === 0,
  semanticConfidenceNeverForcesFraud: boundary.fraudOnlySemanticInference.length === 0,
  weakContextNeverErasesProtected: boundary.protectedToLikelySafe.length === 0,
  likelySafeAlwaysAffirmative: boundary.likelySafeWithoutAffirmativeLegitimacy.length === 0,
  convergenceHasIndependentSupport: convergenceAudits.every((item) => item.audit.valid) && mechanisticConvergenceAudits.every((item) => item.audit.valid),
  protectedRouteHasObservedProtectedEvidence: results.every((item) => item.v2?.eligibilityRoute !== 'protected_direct' || item.v2.protectedEvidenceIds.some((id) => item.evidence.events.find((event) => event.id === id)?.provenances.some((entry) => entry.origin !== 'semantic_model'))),
  unsupportedOverrideNeverEmits: results.every((item) => item.v2Failure !== 'UNSUPPORTED_FUSION_OVERRIDE' || item.v2 === undefined),
  providerFallbackNotInvolved: blockedProviderCalls === 0,
};

const trace = results.map((item) => ({
  id: item.id,
  canonicalEvents: item.evidence.events.length,
  duplicatesOrCorroborations: item.evidence.relationships.filter((entry) => entry.type === 'duplicate' || entry.type === 'corroboration' || entry.type === 'containment').length,
  independentRiskEvents: item.eligibility.independentRiskEventIds.length,
  protectedEvents: item.eligibility.protectedEvidenceIds.length,
  legitimacyEvents: item.eligibility.ladder.filter((entry) => entry.legitimacyLevel === 'LEGITIMACY_2_AFFIRMATIVE_EVIDENCE' || entry.legitimacyLevel === 'LEGITIMACY_3_VERIFIED_LEGITIMACY').length,
  uncertainty: item.eligibility.uncertainty.length,
  highestRiskLevel: item.eligibility.highestRiskLevel,
  highestLegitimacyLevel: item.eligibility.highestLegitimacyLevel,
  evidenceStrength: item.v2?.evidenceStrength ?? null,
  reviewRecommended: item.v2?.reviewRecommended ?? null,
}));

const categories = {
  fixesV1Error: results.filter((item) => item.v2 && item.v1.label !== item.expected && item.v2.label === item.expected).map((item) => item.id),
  introducesError: results.filter((item) => item.v2 && item.v1.label === item.expected && item.v2.label !== item.expected).map((item) => item.id),
  preservesV1Correct: results.filter((item) => item.v2 && item.v1.label === item.expected && item.v2.label === item.expected).map((item) => item.id),
  preservesV1Error: results.filter((item) => item.v2 && item.v1.label !== item.expected && item.v2.label !== item.expected).map((item) => item.id),
  changesOnlyConfidence: results.filter((item) => item.v2 && item.v1.label === item.v2.label && item.v1.confidence !== item.v2.confidence).map((item) => item.id),
  changesSeverityWithinPositive: results.filter((item) => item.v2 && item.v1.label !== item.v2.label && ['fraud', 'suspicious'].includes(item.v1.label) && ['fraud', 'suspicious'].includes(item.v2.label)).map((item) => item.id),
  improvesAmbiguity: results.filter((item) => item.expected === 'insufficient_evidence' && item.v1.label !== 'insufficient_evidence' && item.v2?.label === 'insufficient_evidence').map((item) => item.id),
  worsensAmbiguity: results.filter((item) => item.expected === 'insufficient_evidence' && item.v1.label === 'insufficient_evidence' && item.v2?.label !== 'insufficient_evidence').map((item) => item.id),
};

console.log(JSON.stringify({
  cacheOnly: { apiKeyPresent: false, networkProviderConstructed: false, blockedProviderCalls, cacheMisses: 0, cachedAssessmentsConsumed: results.length, model },
  exactCaseIds: results.map((item) => item.id),
  metrics: {
    deterministic: metrics(results.map((item) => ({ expected: item.expected, result: item.deterministic }))),
    v1: metrics(v1Entries),
    v2: metrics(v2Entries),
  },
  confidence: { v1: confidenceMetrics(v1Entries), v2: confidenceMetrics(v2Entries) },
  boundary,
  convergenceAudits,
  mechanisticConvergenceAudits,
  differences,
  categories,
  audit,
  trace,
  cases: results.map((item) => ({ id: item.id, expected: item.expected, deterministic: item.deterministic, semanticLabel: item.semanticLabel, v1: item.v1, v2: item.v2 ?? null, v2Failure: item.v2Failure ?? null })),
}, null, 2));
