import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_2_EVENT_DEVELOPMENT_CASES } from './phase-5-2-event-development.js';

const raw = readFileSync(new URL('./phase-5-2-event-development.ts', import.meta.url), 'utf8');

describe('Phase 5.2 event development corpus integrity', () => {
  it('has the frozen source hash', () => expect(createHash('sha256').update(raw).digest('hex')).toBe('7a37ba03cb0d2e6a11f3a7272b64b900d971e2f53860de3acdb509d5dc4f9f5e'));
  it('contains 153 unique newly authored development cases', () => {
    expect(PHASE_5_2_EVENT_DEVELOPMENT_CASES).toHaveLength(153);
    expect(new Set(PHASE_5_2_EVENT_DEVELOPMENT_CASES.map((item) => item.id)).size).toBe(153);
  });
  it('contains balanced domains, annotations, and hard negatives without verdict labels', () => {
    expect(new Set(PHASE_5_2_EVENT_DEVELOPMENT_CASES.map((item) => item.domain)).size).toBeGreaterThanOrEqual(9);
    expect(PHASE_5_2_EVENT_DEVELOPMENT_CASES.filter((item) => item.hardNegative)).toHaveLength(12);
    expect(raw).not.toMatch(/(?:finalVerdict|likely_safe|riskScore|protectedStatus)\s*:/);
  });
});
