import { describe, expect, it } from 'vitest';
import { normalizeInput } from '../src/normalization.js';

describe('normalization', () => {
  it('normalizes Unicode, casing, whitespace, and zero-width characters', () => {
    expect(normalizeInput({ content: '  ＳＥＮＤ\u200B   NOW  ' }).text).toBe('send now');
  });
  it('reduces excessive punctuation without removing meaning', () => expect(normalizeInput({ content: 'URGENT!!!!!' }).text).toBe('urgent!!'));
  it('handles common leetspeak conservatively', () => expect(normalizeInput({ content: 's33d phr@se' }).text).toBe('seed phrase'));
  it('normalizes URL casing while never fetching it', () => expect(normalizeInput({ url: 'HTTPS://EXAMPLE.TEST/Path' }).url).toBe('https://example.test/path'));
});
