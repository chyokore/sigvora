import { THRESHOLDS } from './config.js';
import type { WeightedSignal } from './types.js';

export interface ScoreResult { riskScore: number; positiveWeight: number; counterWeight: number }

export function scoreSignals(signals: WeightedSignal[], counters: WeightedSignal[]): ScoreResult {
  const positiveWeight = signals.reduce((sum, signal) => sum + signal.weight, 0);
  const counterWeight = Math.abs(counters.reduce((sum, signal) => sum + signal.weight, 0));
  const diversityBonus = Math.max(0, new Set(signals.map((signal) => signal.category)).size - 1) * 6;
  const conflictPenalty = signals.length > 0 && counters.length > 0 ? THRESHOLDS.conflictPenalty : 0;
  const riskScore = Math.round(Math.max(0, Math.min(100, positiveWeight + diversityBonus - counterWeight - conflictPenalty)));
  return { riskScore, positiveWeight, counterWeight };
}
