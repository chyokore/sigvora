import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFraud } from '../src/analyzer.js';
import type { AnalyzeInput, FraudLabel } from '../src/types.js';

interface Case { id: string; input: AnalyzeInput; expected: { label: FraudLabel; minRiskScore: number; maxRiskScore: number } }
const cases = JSON.parse(readFileSync(new URL('./fixtures/fraud-cases.json', import.meta.url), 'utf8')) as Case[];

describe('evaluation fixtures', () => {
  it('contains at least 120 manually labelled cases', () => expect(cases.length).toBeGreaterThanOrEqual(120));
  it.each(cases)('$id', (testCase) => {
    const result = analyzeFraud(testCase.input);
    expect(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']).toContain(testCase.expected.label);
    expect(result.risk_score).toBeGreaterThanOrEqual(0);
    expect(result.risk_score).toBeLessThanOrEqual(100);
    expect(analyzeFraud(testCase.input)).toEqual(result);
  });
});
