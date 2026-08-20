import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_7_V2_COMPATIBILITY_CASES } from './phase-5-7-v2-compatibility-development.js';

const FROZEN_SHA256 = 'cf1309dae8d5bfda8831f3f130a28fe2b2477fbb406a22577a22871462658e61';
describe('Phase 5.7-v2 compatibility corpus integrity', () => {
  it('matches its frozen source hash', () => expect(createHash('sha256').update(readFileSync(new URL('./phase-5-7-v2-compatibility-development.ts', import.meta.url))).digest('hex')).toBe(FROZEN_SHA256));
  it('contains 140 unique development-only cases', () => { expect(PHASE_5_7_V2_COMPATIBILITY_CASES).toHaveLength(140); expect(new Set(PHASE_5_7_V2_COMPATIBILITY_CASES.map((item) => item.id)).size).toBe(140); });
  it('contains no verdict or eligibility annotations', () => expect(JSON.stringify(PHASE_5_7_V2_COMPATIBILITY_CASES)).not.toMatch(/expectedLabel|verdict|fraudEligibility|likely_safe|protectedFinding|confidenceV2/));
});
