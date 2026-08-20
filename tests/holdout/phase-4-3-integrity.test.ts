import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHASE_4_3_HOLDOUT } from './phase-4-3-corpus.js';

const FROZEN_SHA256 = '5d18b0cd1e643cd005d2b89d52b6dc2973c4736035a05a5a141a6dc59f318ac3';
const labels = new Set(['fraud', 'suspicious', 'likely_safe', 'insufficient_evidence']);
const domains = new Set(['investment', 'advance_fee', 'impersonation', 'recruitment', 'refund']);
const difficulties = new Set(['easy', 'medium', 'hard', 'adversarial']);
const hash = (): string => createHash('sha256').update(JSON.stringify(PHASE_4_3_HOLDOUT)).digest('hex');

describe('Phase 4.3 blind holdout integrity', () => {
  it('contains 120 complete, uniquely identified and balanced cases', () => {
    expect(PHASE_4_3_HOLDOUT).toHaveLength(120);
    expect(new Set(PHASE_4_3_HOLDOUT.map((item) => item.id)).size).toBe(120);
    expect(new Set(PHASE_4_3_HOLDOUT.map((item) => item.input.content.trim().toLowerCase())).size).toBe(120);
    for (const item of PHASE_4_3_HOLDOUT) {
      expect(labels.has(item.expectedLabel)).toBe(true);
      expect(domains.has(item.domain)).toBe(true);
      expect(difficulties.has(item.difficulty)).toBe(true);
      expect(item.id).toMatch(/^holdout-(invest|advance|impersonation|job|refund)-\d{3}$/);
      expect(item.input.content.trim().length).toBeGreaterThan(0);
      expect(item.rationale.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(item.keyEvidenceExpected)).toBe(true);
      expect(Array.isArray(item.keyLegitimacyExpected)).toBe(true);
      expect(typeof item.expectedConvergence).toBe('boolean');
      expect(typeof item.expectedProtectedStatus).toBe('boolean');
    }
    for (const label of labels) expect(PHASE_4_3_HOLDOUT.filter((item) => item.expectedLabel === label)).toHaveLength(30);
    for (const domain of domains) expect(PHASE_4_3_HOLDOUT.filter((item) => item.domain === domain)).toHaveLength(24);
    for (const difficulty of difficulties) expect(PHASE_4_3_HOLDOUT.filter((item) => item.difficulty === difficulty)).toHaveLength(30);
  });

  it('does not overlap existing fixture IDs or exact fixture texts', () => {
    const fixtures = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/fraud-cases.json'), 'utf8')) as Array<{ id: string; input: { content?: string } }>;
    const fixtureIds = new Set(fixtures.map((item) => item.id));
    const fixtureTexts = new Set(fixtures.flatMap((item) => item.input.content ? [item.input.content.trim().toLowerCase()] : []));
    expect(PHASE_4_3_HOLDOUT.some((item) => fixtureIds.has(item.id))).toBe(false);
    expect(PHASE_4_3_HOLDOUT.some((item) => fixtureTexts.has(item.input.content.trim().toLowerCase()))).toBe(false);
  });

  it('has the frozen stable corpus hash', () => expect(hash()).toBe(FROZEN_SHA256));

  it('is deeply immutable to the evaluator', () => {
    expect(Object.isFrozen(PHASE_4_3_HOLDOUT)).toBe(true);
    for (const item of PHASE_4_3_HOLDOUT) {
      expect(Object.isFrozen(item)).toBe(true);
      expect(Object.isFrozen(item.input)).toBe(true);
      expect(Object.isFrozen(item.keyEvidenceExpected)).toBe(true);
      expect(Object.isFrozen(item.keyLegitimacyExpected)).toBe(true);
    }
  });

  it('has no provider or network dependency', () => {
    const source = readFileSync(resolve(process.cwd(), 'tests/holdout/phase-4-3-corpus.ts'), 'utf8');
    expect(source).not.toMatch(/from\s+['"].*(?:providers?|openai|undici)|https?:\/\/|fetch\s*\(|axios/i);
  });
});
