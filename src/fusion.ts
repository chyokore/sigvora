import { SIGNAL_WEIGHTS as W } from './config.js';
import { calculateConfidence } from './confidence.js';
import { formatResponse } from './formatter.js';
import { scoreSignals } from './scoring.js';
import { selectVerdict } from './verdict.js';
import type { AnalysisResponse, ModelAssessment, WeightedSignal } from './types.js';

export function fuseAssessment(deterministicSignals: WeightedSignal[], deterministicCounters: WeightedSignal[], assessment: ModelAssessment): AnalysisResponse {
  const weightFor = (severity: WeightedSignal['severity']) => severity === 'high' ? W.modelHighSignal : severity === 'medium' ? W.modelMediumSignal : W.modelLowSignal;
  const modelSignals: WeightedSignal[] = assessment.additional_signals.map((signal) => ({ ...signal, weight: weightFor(signal.severity) }));
  const modelCounters: WeightedSignal[] = assessment.counter_signals.map((signal) => ({ ...signal, weight: -weightFor(signal.severity) }));
  const signals = [...deterministicSignals, ...modelSignals];
  const counters = [...deterministicCounters, ...modelCounters];
  const score = scoreSignals(signals, counters);
  const hasHighDeterministic = deterministicSignals.some((signal) => signal.severity === 'high');
  const hasSemanticEvidence = assessment.additional_signals.length > 0;
  const hasSemanticCounters = assessment.counter_signals.length > 0;
  let adjustedRisk = score.riskScore;
  let verdictWeight = score.positiveWeight;
  if (assessment.confidence >= 0.7 && hasSemanticEvidence && assessment.suggested_label === 'fraud') {
    adjustedRisk = Math.max(adjustedRisk, assessment.confidence >= 0.85 ? 76 : 68);
    verdictWeight += 35;
  } else if (assessment.confidence >= 0.65 && hasSemanticEvidence && assessment.suggested_label === 'suspicious') {
    adjustedRisk = Math.max(adjustedRisk, 44);
    verdictWeight += 16;
  } else if (assessment.confidence >= 0.7 && hasSemanticCounters && assessment.suggested_label === 'likely_safe' && !hasHighDeterministic) {
    adjustedRisk = Math.min(adjustedRisk, 20);
  }
  const label = selectVerdict(adjustedRisk, verdictWeight, counters.length > 0);
  const evidenceConfidence = calculateConfidence(score.positiveWeight, score.counterWeight, signals.length + counters.length);
  const confidence = Number(Math.min(0.98, evidenceConfidence * 0.75 + assessment.confidence * 0.25).toFixed(2));
  const response = formatResponse(label, confidence, adjustedRisk, signals, counters);
  return { ...response, uncertainty: [...new Set([...response.uncertainty, ...assessment.uncertainty])], metadata: { ...response.metadata, analysis_mode: 'hybrid_validated_provider' } };
}
