export function calculateConfidence(positiveWeight: number, counterWeight: number, evidenceCount: number): number {
  const volume = Math.min(1, (positiveWeight + counterWeight) / 75);
  const agreement = positiveWeight + counterWeight === 0 ? 0 : Math.abs(positiveWeight - counterWeight) / (positiveWeight + counterWeight);
  const countFactor = Math.min(1, evidenceCount / 3);
  return Number(Math.max(0.15, Math.min(0.98, 0.2 + volume * 0.42 + agreement * 0.23 + countFactor * 0.13)).toFixed(2));
}
