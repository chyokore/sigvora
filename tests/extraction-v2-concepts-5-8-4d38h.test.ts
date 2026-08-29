import { describe, expect, it } from 'vitest';
import { analyzeConcepts } from '../src/extraction-v2/concepts.js';
import { createExtractionSources } from '../src/extraction-v2/normalization.js';
import { segmentSources } from '../src/extraction-v2/segmentation.js';

const concepts = (content: string) => {
  const sources = createExtractionSources({ content });
  return analyzeConcepts(sources, segmentSources(sources));
};

describe('Phase 5.8.4D.38H concept and normalization units', () => {
  it('preserves numeric percentages and original spans', () => {
    const sources = createExtractionSources({ content: 'A fixed 12% weekly yield.' });
    expect(sources[0]?.normalized).toBe('a fixed 12% weekly yield.');
    const annotations = analyzeConcepts(sources, segmentSources(sources));
    expect(annotations.find(({ kind }) => kind === 'return_object')?.source.evidenceText).toBe('yield');
  });
  it('bounds word-number parsing to percentages and recovery quantities', () => {
    expect(concepts('A certain forty percent monthly gain.').some(({ canonicalValue }) => canonicalValue === '40%')).toBe(true);
    expect(concepts('Recite twenty four recovery words.').some(({ kind, canonicalValue }) => kind === 'recovery_secret' && canonicalValue === '24 words')).toBe(true);
    expect(concepts('Forty customers opened tickets.').some(({ canonicalValue }) => canonicalValue === '40')).toBe(false);
  });
  it('keeps concepts span-backed and non-authoritative', () => {
    for (const item of concepts('Please recite the account PIN.')) {
      expect(item.source.originalEnd).toBeGreaterThan(item.source.originalStart);
      expect(item.source.evidenceText).toBeTruthy();
      expect(item.certainty).toBe('certain');
    }
  });
});
