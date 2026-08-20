import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const path = new URL('./phase-5-0-framing-benchmark.json', import.meta.url);
const raw = readFileSync(path, 'utf8');
const benchmark = JSON.parse(raw) as { version: string; cases: Array<{ id: string; text: string }> };

describe('Phase 5.0 framing benchmark integrity', () => {
  it('has the frozen hash', () => expect(createHash('sha256').update(raw).digest('hex')).toBe('0d894697d639dc6d9a8444327de5b0c33608d43e6a5169774bb72c7db3270bb8'));
  it('contains 47 uniquely identified development cases', () => {
    expect(benchmark.cases).toHaveLength(47);
    expect(new Set(benchmark.cases.map((item) => item.id)).size).toBe(47);
  });
  it('contains text and framing annotations only', () => {
    expect(benchmark.version).toBe('phase-5-0-framing-v1');
    expect(raw).not.toMatch(/"(?:fraud|suspicious|likely_safe|riskScore|verdict)"\s*:/);
  });
});
