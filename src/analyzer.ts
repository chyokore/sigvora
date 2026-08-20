import { calculateConfidence } from './confidence.js';
import { formatResponse } from './formatter.js';
import { normalizeInput } from './normalization.js';
import { extractCounterSignals, extractSignals } from './rules.js';
import { scoreSignals } from './scoring.js';
import { selectVerdict } from './verdict.js';
import type { AnalysisMode, AnalysisResponse, AnalyzeInput, ModelAssessment, WeightedSignal } from './types.js';
import type { AnalysisProvider } from './providers/llm.js';
import { getValidatedAssessment } from './providers/llm.js';
import { fuseAssessment } from './fusion.js';
import { ENGINE_VERSION, SIGNAL_WEIGHTS as W } from './config.js';

export function analyzeFraud(input: AnalyzeInput): AnalysisResponse {
  const normalized = normalizeInput(input);
  const signals = extractSignals(normalized);
  const counters = extractCounterSignals(normalized);
  const score = scoreSignals(signals, counters);
  const label = selectVerdict(score.riskScore, score.positiveWeight, counters.length > 0);
  const confidence = calculateConfidence(score.positiveWeight, score.counterWeight, signals.length + counters.length);
  return formatResponse(label, confidence, score.riskScore, signals, counters);
}

export async function analyzeFraudHybrid(input: AnalyzeInput, provider: AnalysisProvider): Promise<AnalysisResponse> {
  const normalized = normalizeInput(input);
  const signals = extractSignals(normalized);
  const counters = extractCounterSignals(normalized);
  const score = scoreSignals(signals, counters);
  const publicSignal = (signal: typeof signals[number]) => ({ code: signal.code, category: signal.category, severity: signal.severity, description: signal.description, evidence: signal.evidence });
  const assessment = await getValidatedAssessment(provider, normalized, { signals: signals.map(publicSignal), counterSignals: counters.map(publicSignal), riskScore: score.riskScore });
  const result = fuseAssessment(signals, counters, assessment);
  return { ...result, metadata: { ...result.metadata, provider_used: provider.name, ...(provider.model ? { model: provider.model } : {}) } };
}

function weightedModelSignals(assessment: ModelAssessment): { signals: WeightedSignal[]; counters: WeightedSignal[] } {
  const weight = (severity: WeightedSignal['severity']) => severity === 'high' ? W.modelHighSignal : severity === 'medium' ? W.modelMediumSignal : W.modelLowSignal;
  return { signals: assessment.additional_signals.map((signal) => ({ ...signal, weight: weight(signal.severity) })), counters: assessment.counter_signals.map((signal) => ({ ...signal, weight: -weight(signal.severity) })) };
}

export async function analyzeFraudLlm(input: AnalyzeInput, provider: AnalysisProvider): Promise<AnalysisResponse> {
  const normalized = normalizeInput(input);
  const assessment = await getValidatedAssessment(provider, normalized, { signals: [], counterSignals: [], riskScore: 0 });
  const evidence = weightedModelSignals(assessment);
  const riskByLabel = { fraud: 82, suspicious: 52, likely_safe: 12, insufficient_evidence: 25 } as const;
  const response = formatResponse(assessment.suggested_label, assessment.confidence, riskByLabel[assessment.suggested_label], evidence.signals, evidence.counters);
  return { ...response, reason: assessment.concise_reason, uncertainty: assessment.uncertainty, metadata: { engine_version: ENGINE_VERSION, analysis_mode: 'llm', provider_used: provider.name, ...(provider.model ? { model: provider.model } : {}) } };
}

export async function analyzeByMode(input: AnalyzeInput, mode: AnalysisMode, provider?: AnalysisProvider): Promise<AnalysisResponse> {
  const started = performance.now();
  if (mode === 'deterministic') {
    const result = analyzeFraud(input);
    return { ...result, metadata: { ...result.metadata, analysis_mode: 'deterministic', fallback_used: false, latency_ms: Number((performance.now() - started).toFixed(3)) } };
  }
  if (!provider) throw new Error(`${mode} mode requires a configured semantic provider`);
  try {
    const result = mode === 'llm' ? await analyzeFraudLlm(input, provider) : await analyzeFraudHybrid(input, provider);
    return { ...result, metadata: { ...result.metadata, fallback_used: false, latency_ms: Number((performance.now() - started).toFixed(3)) } };
  } catch (error) {
    if (mode === 'llm') throw error;
    const fallback = analyzeFraud(input);
    return { ...fallback, uncertainty: [...fallback.uncertainty, 'Semantic provider unavailable; deterministic fallback used.'], metadata: { ...fallback.metadata, analysis_mode: 'deterministic_fallback', provider_used: provider.name, ...(provider.model ? { model: provider.model } : {}), fallback_used: true, latency_ms: Number((performance.now() - started).toFixed(3)) } };
  }
}
