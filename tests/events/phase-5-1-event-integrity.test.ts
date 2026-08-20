import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const path = new URL('./phase-5-1-event-development.json', import.meta.url);
const raw = readFileSync(path, 'utf8');
const corpus = JSON.parse(raw) as { version: string; cases: Array<{ id: string; expected: unknown[]; hardNegative?: boolean }> };

describe('Phase 5.1 event development corpus integrity', () => {
  it('has the frozen hash', () => expect(createHash('sha256').update(raw).digest('hex')).toBe('229daabedd4efec6ca3535bf3d707a226fbdad0e7a40a154b33672b61f642715'));
  it('contains 46 uniquely identified newly authored cases', () => {
    expect(corpus.cases).toHaveLength(46);
    expect(new Set(corpus.cases.map((item) => item.id)).size).toBe(46);
    expect(corpus.cases.filter((item) => item.hardNegative)).toHaveLength(11);
  });
  it('contains extraction annotations without fraud verdicts', () => {
    expect(corpus.version).toBe('phase-5.1-v1');
    expect(raw).not.toMatch(/"(?:fraud|suspicious|likely_safe|riskScore|verdict|protected)"\s*:/);
  });
});
