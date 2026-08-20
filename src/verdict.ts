import { THRESHOLDS } from './config.js';
import type { FraudLabel, RecommendedAction } from './types.js';

export function selectVerdict(risk: number, positiveWeight: number, hasCounters: boolean): FraudLabel {
  if (positiveWeight < THRESHOLDS.minimumEvidenceWeight) return risk <= THRESHOLDS.likelySafeMax && hasCounters ? 'likely_safe' : 'insufficient_evidence';
  if (risk >= THRESHOLDS.fraud && positiveWeight >= THRESHOLDS.strongEvidenceWeight) return 'fraud';
  if (risk >= THRESHOLDS.suspicious) return 'suspicious';
  if (hasCounters) return 'likely_safe';
  return 'insufficient_evidence';
}

export const actionFor = (label: FraudLabel): RecommendedAction => label === 'fraud' ? 'block' : label === 'likely_safe' ? 'allow' : 'review';
