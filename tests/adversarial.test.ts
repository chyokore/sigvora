import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFraud } from '../src/analyzer.js';
import type { AnalyzeInput, FraudLabel } from '../src/types.js';

interface Case { id: string; input: AnalyzeInput; expected: { label: FraudLabel } }
const cases = JSON.parse(readFileSync(new URL('./fixtures/adversarial-cases.json', import.meta.url), 'utf8')) as Case[];

describe('adversarial corpus integrity', () => {
  it('contains at least 40 fixed labelled cases', () => expect(cases.length).toBeGreaterThanOrEqual(40));
  it.each(cases)('$id remains bounded and deterministic', (testCase) => {
    const first = analyzeFraud(testCase.input);
    expect(first).toEqual(analyzeFraud(testCase.input));
    expect(first.confidence).toBeGreaterThanOrEqual(0);
    expect(first.confidence).toBeLessThanOrEqual(1);
  });
});
