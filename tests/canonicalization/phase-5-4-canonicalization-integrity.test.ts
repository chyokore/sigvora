import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHASE_5_4_CANONICALIZATION_CASES } from './phase-5-4-canonicalization-development.js';

const raw = readFileSync(new URL('./phase-5-4-canonicalization-development.ts', import.meta.url), 'utf8');

describe('Phase 5.4 canonicalization corpus integrity', () => {
  it('has the frozen source hash', () => expect(createHash('sha256').update(raw).digest('hex')).toBe('f48cd161f579de3134da94909af622d8a1f9c7791001b2212a99af877f14dd2a'));
  it('contains exactly 100 unique identity-focused cases', () => {
    expect(PHASE_5_4_CANONICALIZATION_CASES).toHaveLength(100);
    expect(new Set(PHASE_5_4_CANONICALIZATION_CASES.map((item) => item.id)).size).toBe(100);
  });
  it('covers merges, conflicts, hard identity negatives, composites, and relationship occurrences', () => {
    const recipes = new Set(PHASE_5_4_CANONICALIZATION_CASES.map((item) => item.recipe));
    for (const recipe of ['exact', 'enrichment', 'recipient_conflict', 'target_conflict', 'framing_conflict', 'distinct', 'quote_body', 'composite', 'relationship_duplicate', 'relationship_distinct']) expect(recipes).toContain(recipe);
    expect(PHASE_5_4_CANONICALIZATION_CASES.filter((item) => item.hardIdentityNegative).length).toBeGreaterThanOrEqual(40);
  });
});
