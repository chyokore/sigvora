import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_7_COMPATIBILITY_CASES } from './phase-5-7-compatibility-development.js';

const FROZEN_SHA256 = '76d3288cbe3b61fb83a27960a2eacaf001f20bba92e418d884e65a0e81f638bd';

describe('Phase 5.7 compatibility corpus integrity', () => {
  it('matches the frozen source hash', () => {
    const contents = readFileSync(new URL('./phase-5-7-compatibility-development.ts', import.meta.url));
    expect(createHash('sha256').update(contents).digest('hex')).toBe(FROZEN_SHA256);
  });
  it('contains 100 uniquely identified development cases', () => {
    expect(PHASE_5_7_COMPATIBILITY_CASES).toHaveLength(100);
    expect(new Set(PHASE_5_7_COMPATIBILITY_CASES.map((item) => item.id)).size).toBe(100);
  });
  it('contains no verdict or eligibility annotations', () => {
    expect(JSON.stringify(PHASE_5_7_COMPATIBILITY_CASES)).not.toMatch(/expectedLabel|verdict|fraudEligibility|likely_safe|protectedFinding|confidenceV2/);
  });
});
