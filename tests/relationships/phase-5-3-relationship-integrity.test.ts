import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_3_RELATIONSHIP_CASES } from './phase-5-3-relationship-development.js';

const raw = readFileSync(new URL('./phase-5-3-relationship-development.ts', import.meta.url), 'utf8');

describe('Phase 5.3 relationship corpus integrity', () => {
  it('has the frozen source hash', () => expect(createHash('sha256').update(raw).digest('hex')).toBe('d3ee44b787b9f32402c1cfa53ce8b1fb70fe5d407727ba1613d511cf9223eac0'));
  it('contains exactly 120 unique relationship-focused cases', () => {
    expect(PHASE_5_3_RELATIONSHIP_CASES).toHaveLength(120);
    expect(new Set(PHASE_5_3_RELATIONSHIP_CASES.map((item) => item.id)).size).toBe(120);
  });
  it('contains all required families and substantial hard negatives', () => {
    const types = new Set(PHASE_5_3_RELATIONSHIP_CASES.flatMap((item) => item.expected.map((relationship) => relationship.type)));
    for (const type of ['CONTROLLED_BY', 'BENEFITS', 'REIMBURSED_BY', 'OPTIONAL_FOR', 'INDEPENDENT_OF', 'REQUIRED_FOR', 'PAYMENT_FOR', 'PAYMENT_RELEASES', 'ATTRIBUTED_TO', 'SENT_TO', 'UNLOCKS']) expect(types).toContain(type);
    expect(PHASE_5_3_RELATIONSHIP_CASES.filter((item) => item.hardNegative)).toHaveLength(30);
  });
});
