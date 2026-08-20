import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface FixtureCase { id: string }
const read = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const standardBytes = read('fraud-cases.json');
const adversarialBytes = read('adversarial-cases.json');
const standard = JSON.parse(standardBytes.toString()) as FixtureCase[];
const adversarial = JSON.parse(adversarialBytes.toString()) as FixtureCase[];
const manifest = JSON.parse(read('benchmark-manifest.json').toString()) as { standardCount: number; adversarialCount: number; standardSha256: string; adversarialSha256: string };
const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex');

describe('frozen Milestone 2 benchmark integrity', () => {
  it('matches frozen counts and checksums', () => {
    expect(standard).toHaveLength(manifest.standardCount);
    expect(adversarial).toHaveLength(manifest.adversarialCount);
    expect(hash(standardBytes)).toBe(manifest.standardSha256);
    expect(hash(adversarialBytes)).toBe(manifest.adversarialSha256);
  });
  it('contains globally unique stable IDs', () => {
    const ids = [...standard, ...adversarial].map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('does not expose fixture IDs to runtime source', () => {
    const runtimeFiles = ['analyzer.ts', 'fusion.ts', 'rules.ts'];
    for (const file of runtimeFiles) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
      for (const fixture of [...standard, ...adversarial]) expect(source).not.toContain(fixture.id);
    }
  });
});
