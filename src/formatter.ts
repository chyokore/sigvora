import { ENGINE_VERSION } from './config.js';
import { actionFor } from './verdict.js';
import type { AnalysisResponse, FraudLabel, Signal, WeightedSignal } from './types.js';

const publicSignal = (weighted: WeightedSignal): Signal => ({
  code: weighted.code,
  category: weighted.category,
  severity: weighted.severity,
  description: weighted.description,
  evidence: weighted.evidence,
});

export function formatResponse(label: FraudLabel, confidence: number, riskScore: number, signals: WeightedSignal[], counters: WeightedSignal[]): AnalysisResponse {
  const top = [...signals].sort((a, b) => b.weight - a.weight).slice(0, 3).map((signal) => signal.description.toLowerCase());
  const reason = top.length ? `${label === 'fraud' ? 'Strong' : 'Potential'} risk evidence: ${top.join('; ')}.` : counters.length ? 'Safety-oriented context is present and no meaningful fraud evidence was detected.' : 'Not enough decision-relevant evidence was detected for a reliable verdict.';
  const uncertainty = [
    ...(signals.length === 0 ? ['No explicit fraud indicators were detected.'] : []),
    ...(signals.length > 0 && counters.length > 0 ? ['Risk and counter-evidence conflict.'] : []),
    ...(signals.length === 1 ? ['The verdict relies on a single detected indicator.'] : []),
  ];
  return { label, confidence, risk_score: riskScore, reason, signals: signals.map(publicSignal), counter_signals: counters.map(publicSignal), uncertainty, recommended_action: actionFor(label), metadata: { engine_version: ENGINE_VERSION, analysis_mode: 'deterministic_rules' } };
}
